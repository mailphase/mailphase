#!/usr/bin/env node
/**
 * Generate conformance/v1/manifest.generated.json from the authored corpus.
 *
 * With `--check`, verify that regeneration produces no diff instead of writing. CI runs the
 * `--check` form, so that no job ever modifies a committed file and so that a manifest which has
 * drifted from the authority it describes fails loudly.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_CORPUS_DIR, loadCorpus } from "./lib/corpus.mjs";
import { buildManifest, renderManifest } from "./lib/manifest.mjs";

const args = process.argv.slice(2);
const checkOnly = args.includes("--check");
const dir = args.find((a) => !a.startsWith("--")) ?? DEFAULT_CORPUS_DIR;

const corpus = loadCorpus(dir);
if (corpus.errors.length) {
  console.error("refusing to generate a manifest for an invalid corpus:\n");
  for (const e of corpus.errors) console.error(`  - ${e}`);
  process.exit(1);
}

const target = join(dir, "manifest.generated.json");
const rendered = renderManifest(buildManifest(corpus));

if (!checkOnly) {
  writeFileSync(target, rendered);
  console.log(`wrote ${target} (${corpus.cases.length} cases, ${corpus.goldens.size} goldens, ${corpus.fixtures.size} fixtures)`);
  process.exit(0);
}

let current = null;
try {
  current = readFileSync(target, "utf8");
} catch {
  console.error(`${target} does not exist. Run \`pnpm run conformance:manifest\`.`);
  process.exit(1);
}

if (current !== rendered) {
  console.error("generated manifest is out of date with the authored corpus.");
  console.error("Run `pnpm run conformance:manifest` and commit the result.\n");
  const a = current.split("\n");
  const b = rendered.split("\n");
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    if (a[i] !== b[i]) {
      console.error(`  first difference at line ${i + 1}:`);
      console.error(`    committed:  ${a[i] ?? "<end of file>"}`);
      console.error(`    regenerated:${b[i] ?? "<end of file>"}`);
      break;
    }
  }
  process.exit(1);
}

console.log("generated manifest is up to date (regeneration produces no diff)");
