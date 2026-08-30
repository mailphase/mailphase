#!/usr/bin/env node
/**
 * Pack every workspace package and inspect what would actually ship.
 *
 * The question this answers is narrow and important: does `@mailphase/conformance` ship the
 * language-neutral corpus and nothing else? A corpus package that accidentally carried research
 * prose, repository tooling, workspace internals, implementation source or a stray observation
 * would stop being a neutral authority and start being an artefact of one repository's habits.
 *
 * Nothing is published here. `pnpm pack` writes a tarball to a temporary directory, this script
 * reads it, and the tarball is deleted.
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { packageFiles } from "./lib/tar.mjs";
import { readWorkspace, REPO_ROOT } from "./lib/policy.mjs";

/**
 * Run the pinned workspace package manager without relying on Node to execute a `.cmd` shim.
 *
 * `execFileSync("pnpm", …)` is correct on POSIX. On Windows, pnpm is conventionally a
 * `pnpm.cmd` shim and `execFileSync` does not dispatch batch files through `cmd.exe`, so the same
 * check failed with `ENOENT` even though `pnpm` worked at the interactive prompt. Every argument
 * below is repository-owned (package names and fixed flags), never user input.
 */
function pnpm(args, options) {
  if (process.platform === "win32") {
    execFileSync(process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", "pnpm", ...args], options);
    return;
  }
  execFileSync("pnpm", args, options);
}

/** Paths that must never appear in any published tarball. */
const FORBIDDEN_PATTERNS = [
  [/^research\//, "research prose (the doctrine and dossiers stay in the repository)"],
  [/^tools\//, "repository tooling"],
  [/^packages\//, "workspace internals"],
  [/(^|\/)node_modules\//, "installed dependencies"],
  [/^pnpm-workspace\.yaml$/, "workspace internals"],
  [/^pnpm-lock\.yaml$/, "workspace internals"],
  [/^tsconfig(\.|$)/, "workspace internals"],
  [/(^|\/)\.git(\/|$)/, "version-control internals"],
  [/(^|\/)\.env($|\.)/, "credentials"],
  [/(^|\/)(id_rsa|id_ed25519|.*\.pem|.*\.key|\.?npmrc)$/, "credentials"],
  [/\.observation\.json$/, "a temporary conformance observation"],
  [/(^|\/)observations\//, "temporary conformance observations"],
];

/** Per-package expectations. */
const EXPECTED = {
  "@mailphase/conformance": {
    mustInclude: [
      "package.json", "README.md", "LICENSE",
      "corpus/README.md",
      "corpus/v1/README.md",
      "corpus/v1/DERIVATION.md",
      "corpus/v1/CONTRADICTIONS.md",
      "corpus/v1/catalog/conformance-corpus.json",
      "corpus/v1/manifest.generated.json",
      "corpus/v1/schema/conformance-case-v1.schema.json",
      "corpus/v1/schema/observation-v1.schema.json",
      "corpus/v1/cases/mime.01.json",
      "corpus/v1/goldens/mime.01.eml",
      "corpus/v1/fixtures/logo.png",
    ],
    counts: { "corpus/v1/cases/": 70, "corpus/v1/goldens/": 52, "corpus/v1/fixtures/": 5 },
    // Data only: no executable logic may ship with the corpus (Product Doctrine §23.1).
    mustNotMatch: [/\.(m|c)?js$/, /\.ts$/, /\.sh$/, /\.py$/],
  },
  "@mailphase/message": {
    // The contract package ships its build output, not its sources: `dist/types` for the
    // declarations, and an ESM and a CommonJS entry so that both halves of the ecosystem resolve
    // it (Product Doctrine §3.4).
    mustInclude: [
      "package.json", "README.md", "LICENSE",
      "dist/types/index.d.ts",
      "dist/esm/index.js",
      "dist/esm/index.d.ts",
      "dist/cjs/index.js",
      "dist/cjs/index.d.ts",
      // The marker that makes `dist/cjs` CommonJS despite the package being `"type": "module"`.
      "dist/cjs/package.json",
    ],
    allowedPaths: ["package.json", "README.md", "LICENSE"],
    allowedPrefixes: ["dist/"],
    // Sources, tests, build scripts and compiler configuration are repository material, not
    // published material. `.test-d.ts` fixtures in particular would ship deliberate type errors.
    mustNotMatch: [/^src\//, /^test\//, /^scripts\//, /^tsconfig/, /\.test-d\.ts$/, /\.map$/],
  },
  default: {
    allowedPaths: ["package.json", "README.md", "LICENSE"],
    allowedPrefixes: ["src/"],
  },
};

export function verifyPackages() {
  const failures = [];
  const summaries = [];

  for (const { manifest } of readWorkspace()) {
    const name = manifest.name;
    const out = mkdtempSync(join(tmpdir(), "mailphase-pack-"));
    try {
      pnpm(["--filter", name, "pack", "--pack-destination", out], {
        cwd: REPO_ROOT,
        stdio: ["ignore", "pipe", "pipe"],
      });
      const tarballs = readdirSync(out).filter((f) => f.endsWith(".tgz"));
      if (tarballs.length !== 1) {
        failures.push(`${name}: expected exactly one tarball, produced ${tarballs.length}`);
        continue;
      }

      const files = packageFiles(readFileSync(join(out, tarballs[0])));

      for (const file of files) {
        for (const [pattern, why] of FORBIDDEN_PATTERNS) {
          if (pattern.test(file)) failures.push(`${name}: would publish ${file} — ${why}`);
        }
      }

      const spec = EXPECTED[name] ?? EXPECTED.default;
      for (const required of spec.mustInclude ?? []) {
        if (!files.includes(required)) failures.push(`${name}: tarball is missing ${required}`);
      }
      for (const [prefix, expected] of Object.entries(spec.counts ?? {})) {
        const actual = files.filter((f) => f.startsWith(prefix)).length;
        if (actual !== expected) {
          failures.push(`${name}: expected ${expected} files under ${prefix}, found ${actual}`);
        }
      }
      for (const pattern of spec.mustNotMatch ?? []) {
        const offenders = files.filter((f) => pattern.test(f));
        if (offenders.length) {
          failures.push(`${name}: ships executable content, which a data-only package may not: ${offenders.join(", ")}`);
        }
      }
      if (spec.allowedPaths || spec.allowedPrefixes) {
        for (const file of files) {
          const allowed = (spec.allowedPaths ?? []).includes(file)
            || (spec.allowedPrefixes ?? []).some((p) => file.startsWith(p));
          if (!allowed) failures.push(`${name}: unexpected packed file ${file}`);
        }
      }

      summaries.push(`  ${name.padEnd(24)} ${String(files.length).padStart(4)} files`);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  }

  // The corpus staging directory is derived and git-ignored; leave no trace behind.
  rmSync(join(REPO_ROOT, "packages", "conformance", "corpus"), { recursive: true, force: true });

  return { failures, summaries };
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const { failures, summaries } = verifyPackages();
  if (failures.length) {
    console.error("package content verification FAILED\n");
    for (const f of failures) console.error(`  - ${f}`);
    console.error(`\n${failures.length} problem(s).`);
    process.exit(1);
  }
  console.log("package content verification OK (nothing was published)");
  for (const s of summaries) console.log(s);
}
