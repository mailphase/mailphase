#!/usr/bin/env node
/**
 * Build `@mailphase/message` into its three published forms: ESM, CommonJS and declarations.
 *
 * Deliberately just `tsc`, three times, plus two `package.json` markers. No bundler, no task
 * runner, no code generator — the package is a type contract layer, and a build that needs a
 * toolchain to produce it would be a build nobody can audit.
 *
 * ## Why CommonJS is compiled from a staged copy
 *
 * TypeScript decides a source file's module format from the nearest `package.json` to the
 * **source**, not from the output directory. Since `@mailphase/message` is `"type": "module"`, a
 * NodeNext build of `src/` is always ESM.
 *
 * The obvious workaround — `module: CommonJS` with `moduleResolution: node10` — is deprecated in
 * TypeScript 6 and would need `ignoreDeprecations` to stay quiet. So instead the sources are
 * staged into a directory that declares `"type": "commonjs"`, and NodeNext does the right thing on
 * its own. That is the same mechanism Node itself uses, applied at build time, and it needs no
 * deprecated option and no per-file `.cts` renaming.
 *
 * The staged copy is deleted afterwards; it is an intermediate, never an artifact.
 */

import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const packageDir = resolve(here, "..");
const dist = join(packageDir, "dist");

/**
 * Resolve the compiler from the workspace's own dependency graph.
 *
 * Deliberately not from PATH and not from a global install: the build must use the exact version
 * the lockfile pins, so that a declaration file is a function of the repository rather than of
 * whoever ran the build.
 */
const require = createRequire(join(packageDir, "package.json"));
let tsc;
let tsVersion;
try {
  tsc = require.resolve("typescript/lib/tsc.js");
  tsVersion = require("typescript/package.json").version;
} catch {
  console.error(
    "build: TypeScript is not installed.\n" +
      "       `@mailphase/message` builds with the compiler version pinned in pnpm-lock.yaml.\n" +
      "       Run `pnpm install --frozen-lockfile` at the repository root.",
  );
  process.exit(1);
}

function tsCompile(configName, label) {
  process.stdout.write(`  ${label.padEnd(14)} `);
  execFileSync(process.execPath, [tsc, "-p", join(packageDir, configName)], {
    cwd: packageDir,
    stdio: ["ignore", "inherit", "inherit"],
  });
  process.stdout.write("ok\n");
}

console.log(`building @mailphase/message with TypeScript ${tsVersion}`);
rmSync(dist, { recursive: true, force: true });

// ── ESM ────────────────────────────────────────────────────────────────────────────────────────
tsCompile("tsconfig.esm.json", "esm");

// ── CommonJS, from a staged copy that declares itself CommonJS ─────────────────────────────────
const staged = join(dist, ".cjs-src");
mkdirSync(staged, { recursive: true });
cpSync(join(packageDir, "src"), join(staged, "src"), { recursive: true });
writeFileSync(
  join(staged, "package.json"),
  `${JSON.stringify({ name: "@mailphase/message-cjs-stage", type: "commonjs", private: true }, null, 2)}\n`,
);
try {
  tsCompile("tsconfig.cjs.json", "cjs");
} finally {
  rmSync(staged, { recursive: true, force: true });
}
// Tell Node that everything under dist/cjs is CommonJS, whatever the package root says.
writeFileSync(
  join(dist, "cjs", "package.json"),
  `${JSON.stringify({ type: "commonjs" }, null, 2)}\n`,
);

// ── declarations ───────────────────────────────────────────────────────────────────────────────
tsCompile("tsconfig.types.json", "types");

console.log("build complete: dist/esm, dist/cjs, dist/types");
