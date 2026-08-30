#!/usr/bin/env node
/**
 * Stage the language-neutral conformance corpus into this package's publishable
 * payload.
 *
 * The repository's top-level `conformance/` directory is the source of authority.
 * `packages/conformance/corpus/` is a byte-for-byte derived copy that exists only so
 * that the corpus can be delivered through the npm registry to consumers who have no
 * checkout. It is git-ignored: it must never be edited, and it must never be the thing
 * a maintainer reads when deciding what Mailphase does.
 *
 * This script copies bytes. It does not transform, reformat, minify or regenerate
 * anything, because every byte under `conformance/v1/` is authored authority.
 */

import { cpSync, mkdirSync, rmSync, existsSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const packageDir = resolve(here, "..");
const repoRoot = resolve(packageDir, "..", "..");

const source = join(repoRoot, "conformance", "v1");
const target = join(packageDir, "corpus", "v1");

if (!existsSync(source)) {
  console.error(`stage-corpus: missing corpus authority at ${source}`);
  process.exit(1);
}

rmSync(join(packageDir, "corpus"), { recursive: true, force: true });
mkdirSync(dirname(target), { recursive: true });
cpSync(source, target, { recursive: true, preserveTimestamps: false });

writeFileSync(
  join(packageDir, "corpus", "README.md"),
  [
    "# Derived corpus payload",
    "",
    "**This directory is generated. Do not edit it and do not cite it as authority.**",
    "",
    "It is a byte-for-byte copy of the repository's `conformance/v1/` directory, staged here",
    "by `scripts/stage-corpus.mjs` so that `@mailphase/conformance` can deliver the corpus",
    "through a package registry.",
    "",
    "The authority is `conformance/v1/` in the `mailphase/mailphase` repository.",
    "",
  ].join("\n"),
);

console.log(`stage-corpus: staged ${source} -> ${target}`);
