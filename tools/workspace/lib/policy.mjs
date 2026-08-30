/**
 * The frozen workspace dependency policy.
 *
 * Product Doctrine §4.1 and §4.2 fix the package topology: one dependency root, satellites that
 * depend on it and on nothing else of ours, a data-only corpus package, a thin facade, and no
 * cycles, ever. This module states that shape as data and checks the workspace against it, so
 * that a later milestone cannot quietly widen a boundary by editing one manifest.
 */

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(here, "..", "..", "..");
export const PACKAGES_DIR = join(REPO_ROOT, "packages");

/** name -> the exact set of Mailphase dependencies that package may declare. */
export const FROZEN_TOPOLOGY = Object.freeze({
  "@mailphase/message": [],
  "@mailphase/smtp": ["@mailphase/message"],
  "@mailphase/dkim": ["@mailphase/message"],
  "@mailphase/testing": ["@mailphase/message"],
  "@mailphase/resend": ["@mailphase/message"],
  "@mailphase/conformance": [],
  mailphase: ["@mailphase/message", "@mailphase/smtp"],
});

/** Packages that must declare no runtime dependency of any kind, first-party or otherwise. */
export const ZERO_DEPENDENCY_PACKAGES = Object.freeze(["@mailphase/message", "@mailphase/conformance"]);

const RUNTIME_DEPENDENCY_FIELDS = ["dependencies", "peerDependencies", "optionalDependencies"];

export function readWorkspace() {
  const dirs = readdirSync(PACKAGES_DIR).filter((d) => existsSync(join(PACKAGES_DIR, d, "package.json")));
  return dirs.sort().map((dir) => ({
    dir,
    path: join(PACKAGES_DIR, dir),
    manifest: JSON.parse(readFileSync(join(PACKAGES_DIR, dir, "package.json"), "utf8")),
  }));
}

function runtimeDeps(manifest) {
  const all = {};
  for (const field of RUNTIME_DEPENDENCY_FIELDS) {
    for (const [name, spec] of Object.entries(manifest[field] ?? {})) all[name] = { field, spec };
  }
  return all;
}

const isMailphase = (name) => name === "mailphase" || name.startsWith("@mailphase/");

/** @returns {string[]} one message per policy violation; empty means the workspace conforms. */
export function checkPolicy(packages = readWorkspace()) {
  const problems = [];
  const byName = new Map();

  for (const p of packages) {
    if (byName.has(p.manifest.name)) {
      problems.push(`duplicate package name "${p.manifest.name}"`);
    }
    byName.set(p.manifest.name, p);
  }

  const expected = Object.keys(FROZEN_TOPOLOGY).sort();
  const actual = [...byName.keys()].sort();
  if (JSON.stringify(expected) !== JSON.stringify(actual)) {
    problems.push(`workspace package set drift.\n      expected: ${expected.join(", ")}\n      found:    ${actual.join(", ")}`);
  }

  // Lockstep versioning (§4.2 rule 6).
  const versions = new Set(packages.map((p) => p.manifest.version));
  if (versions.size > 1) {
    problems.push(`packages must release in lockstep on one version; found ${[...versions].sort().join(", ")}`);
  }

  for (const p of packages) {
    const { name } = p.manifest;
    const allowed = FROZEN_TOPOLOGY[name];
    if (!allowed) continue;

    const deps = runtimeDeps(p.manifest);
    const mailphaseDeps = Object.keys(deps).filter(isMailphase).sort();
    if (JSON.stringify(mailphaseDeps) !== JSON.stringify([...allowed].sort())) {
      problems.push(
        `${name}: Mailphase dependencies must be exactly [${allowed.join(", ") || "none"}], found [${mailphaseDeps.join(", ") || "none"}]`,
      );
    }

    for (const [dep, { field, spec }] of Object.entries(deps)) {
      if (isMailphase(dep) && !spec.startsWith("workspace:")) {
        problems.push(`${name}: ${field}["${dep}"] must use a workspace: protocol specifier, found "${spec}"`);
      }
      if (dep === name) problems.push(`${name}: depends on itself`);
    }

    if (ZERO_DEPENDENCY_PACKAGES.includes(name)) {
      const foreign = Object.entries(deps).filter(([dep]) => !isMailphase(dep));
      if (foreign.length) {
        problems.push(`${name}: must have zero runtime dependencies, found ${foreign.map(([d]) => d).join(", ")}`);
      }
      for (const field of RUNTIME_DEPENDENCY_FIELDS) {
        if (field !== "dependencies" && p.manifest[field] !== undefined) {
          problems.push(`${name}: must not declare ${field}`);
        }
      }
    }

    if (p.manifest.private !== true) {
      problems.push(`${name}: must stay private until release work begins; nothing is published in this milestone`);
    }
    if (p.manifest.license !== "MIT") {
      problems.push(`${name}: licence must be MIT (Product Doctrine §3.4)`);
    }
    if (p.manifest.engines?.node !== ">=22") {
      problems.push(`${name}: engines.node must be ">=22" (Product Doctrine §3.4)`);
    }
    for (const required of ["README.md", "LICENSE"]) {
      if (!existsSync(join(p.path, required))) problems.push(`${name}: missing ${required}`);
    }
  }

  // `@mailphase/conformance` is data. Executable logic there would make the corpus an
  // implementation, which is precisely what §23.1 forbids.
  const conformance = byName.get("@mailphase/conformance");
  if (conformance) {
    if (existsSync(join(conformance.path, "src"))) {
      problems.push("@mailphase/conformance: must contain no source directory; it ships data only");
    }
    const files = conformance.manifest.files ?? [];
    for (const forbidden of ["scripts", "src", "lib", "dist"]) {
      if (files.includes(forbidden)) {
        problems.push(`@mailphase/conformance: "files" must not stage ${forbidden}/`);
      }
    }
  }

  problems.push(...findCycles(byName));
  return problems;
}

/** Depth-first cycle detection over the first-party dependency graph. */
export function findCycles(byName) {
  const problems = [];
  const state = new Map();
  const stack = [];

  const visit = (name) => {
    if (state.get(name) === "done") return;
    if (state.get(name) === "open") {
      problems.push(`dependency cycle: ${[...stack.slice(stack.indexOf(name)), name].join(" -> ")}`);
      return;
    }
    state.set(name, "open");
    stack.push(name);
    const pkg = byName.get(name);
    for (const dep of Object.keys(runtimeDeps(pkg?.manifest ?? {}))) {
      if (isMailphase(dep) && byName.has(dep)) visit(dep);
    }
    stack.pop();
    state.set(name, "done");
  };

  for (const name of byName.keys()) visit(name);
  return problems;
}
