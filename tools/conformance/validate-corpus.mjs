#!/usr/bin/env node
/**
 * Validate the authored conformance corpus against its own v1 schemas and its frozen shape.
 *
 * This is the check that answers "is the authority intact?". It runs before anything else in CI
 * and needs no dependencies, no network and no Mailphase code.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_CORPUS_DIR, loadCorpus } from "./lib/corpus.mjs";
import { unsupportedKeywords, validate } from "./lib/json-schema.mjs";

const dir = process.argv[2] ? process.argv[2] : DEFAULT_CORPUS_DIR;

const failures = [];

// The validator implements a subset of JSON Schema. A schema that reaches beyond it would be
// silently under-enforced, so that is a hard failure rather than a warning.
for (const name of ["conformance-case-v1.schema.json", "observation-v1.schema.json"]) {
  const schema = JSON.parse(readFileSync(join(dir, "schema", name), "utf8"));
  const unsupported = unsupportedKeywords(schema);
  if (unsupported.length) {
    failures.push(`schema/${name}: uses keyword(s) this validator does not implement: ${unsupported.join(", ")}`);
  }
}

const corpus = loadCorpus(dir);
failures.push(...corpus.errors);

// Cross-check the manifest's recorded hashes against the bytes actually in the repository.
let manifest = null;
try {
  manifest = JSON.parse(readFileSync(join(dir, "manifest.generated.json"), "utf8"));
} catch {
  failures.push("manifest.generated.json is missing or unreadable — run `pnpm run conformance:manifest`");
}

if (manifest) {
  const { sha256 } = await import("./lib/corpus.mjs");
  const checkEntry = (e, label) => {
    let bytes;
    try {
      bytes = readFileSync(join(dir, e.path));
    } catch {
      failures.push(`${label}: manifest references missing file ${e.path}`);
      return;
    }
    if (bytes.length !== e.bytes || sha256(bytes) !== e.sha256) {
      failures.push(`${label}: ${e.path} does not match its manifest hash — authored bytes changed without regeneration`);
    }
  };
  for (const e of manifest.goldens ?? []) checkEntry(e, "manifest.goldens");
  for (const e of manifest.fixtures ?? []) checkEntry(e, "manifest.fixtures");
  for (const e of manifest.schemas ?? []) checkEntry(e, "manifest.schemas");
  if (manifest.catalog) checkEntry(manifest.catalog, "manifest.catalog");
  for (const c of manifest.cases ?? []) checkEntry(c.definition, `manifest.cases.${c.id}`);
  if (manifest.caseCount !== corpus.cases.length) {
    failures.push(`manifest.caseCount ${manifest.caseCount} disagrees with the ${corpus.cases.length} authored cases`);
  }
}

const unresolved = corpus.cases.filter((c) => c.unresolved?.length);
const counts = Object.entries(corpus.counts).sort().map(([k, v]) => `${k} ${v}`).join(", ");

if (failures.length) {
  console.error("conformance corpus validation FAILED\n");
  for (const f of failures) console.error(`  - ${f}`);
  console.error(`\n${failures.length} problem(s).`);
  process.exit(1);
}

console.log(`conformance corpus v1 OK`);
console.log(`  cases      ${corpus.cases.length}`);
console.log(`  categories ${counts}`);
console.log(`  goldens    ${corpus.goldens.size}`);
console.log(`  fixtures   ${corpus.fixtures.size}`);
if (unresolved.length) {
  console.log(`  unresolved ${unresolved.length} case(s) depend on a recorded open question in CONTRADICTIONS.md:`);
  for (const c of unresolved) console.log(`             ${c.id} -> ${c.unresolved.join(", ")}`);
}
