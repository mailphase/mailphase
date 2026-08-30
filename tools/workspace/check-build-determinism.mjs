#!/usr/bin/env node
/**
 * Prove that unchanged contracts and the pinned compiler emit byte-identical declarations.
 *
 * The lockfile makes the compiler version reproducible; this gate proves the remaining claim.
 * It runs the ordinary build twice and compares the complete `dist/types` file set, byte length
 * and SHA-256 digest. The second build is left in place for the signature and resolution gates.
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { MESSAGE_PACKAGE } from "./lib/typescript-surface.mjs";

const buildScript = join(MESSAGE_PACKAGE, "scripts", "build.mjs");
const typesDir = join(MESSAGE_PACKAGE, "dist", "types");

function snapshotDeclarations() {
  const snapshot = new Map();
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      const bytes = readFileSync(full);
      snapshot.set(relative(typesDir, full).replaceAll("\\", "/"), {
        bytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      });
    }
  };
  walk(typesDir);
  return snapshot;
}

function build() {
  execFileSync(process.execPath, [buildScript], {
    cwd: MESSAGE_PACKAGE,
    stdio: ["ignore", "ignore", "inherit"],
  });
}

function compare(first, second) {
  const problems = [];
  const paths = new Set([...first.keys(), ...second.keys()]);
  for (const path of [...paths].sort()) {
    const a = first.get(path);
    const b = second.get(path);
    if (!a) problems.push(`${path}: appeared only in the second declaration build`);
    else if (!b) problems.push(`${path}: disappeared from the second declaration build`);
    else if (a.bytes !== b.bytes || a.sha256 !== b.sha256) {
      problems.push(
        `${path}: declaration bytes changed between identical builds ` +
          `(${a.bytes} bytes ${a.sha256} -> ${b.bytes} bytes ${b.sha256})`,
      );
    }
  }
  return problems;
}

build();
const first = snapshotDeclarations();
build();
const second = snapshotDeclarations();
const problems = compare(first, second);

if (problems.length) {
  console.error("declaration determinism FAILED\n");
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}

const bytes = [...second.values()].reduce((sum, file) => sum + file.bytes, 0);
console.log(`declaration determinism OK (${second.size} files, ${bytes} bytes, two identical builds)`);
