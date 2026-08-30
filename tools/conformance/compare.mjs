#!/usr/bin/env node
/**
 * Compare an implementation's observation bundle against the authored corpus.
 *
 *   node tools/conformance/compare.mjs <observation.json> [--corpus <dir>] [--allow-partial]
 *                                      [--json] [--report <path>]
 *
 * The bundle is validated against observation-v1.schema.json first: a malformed bundle is a
 * failure of the runner, not a conformance result, and the two are never conflated.
 *
 * Exit status is 0 only when every observed case conforms and the bundle itself is well formed.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_CORPUS_DIR, loadCorpus } from "./lib/corpus.mjs";
import { compareBundle, renderReport } from "./lib/compare.mjs";
import { validate } from "./lib/json-schema.mjs";

const args = process.argv.slice(2);
function flagValue(name, fallback) {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}

const bundlePath = args.find((a) => !a.startsWith("--") && args[args.indexOf(a) - 1] !== "--corpus"
  && args[args.indexOf(a) - 1] !== "--report");
const corpusDir = flagValue("--corpus", DEFAULT_CORPUS_DIR);
const allowPartial = args.includes("--allow-partial");
const asJson = args.includes("--json");
const reportPath = flagValue("--report", null);

if (!bundlePath) {
  console.error("usage: compare.mjs <observation.json> [--corpus <dir>] [--allow-partial] [--json] [--report <path>]");
  process.exit(2);
}

const corpus = loadCorpus(corpusDir);
if (corpus.errors.length) {
  console.error("the corpus itself is invalid; fix it before judging an implementation:\n");
  for (const e of corpus.errors) console.error(`  - ${e}`);
  process.exit(2);
}

const bundle = JSON.parse(readFileSync(bundlePath, "utf8"));
const schema = JSON.parse(readFileSync(join(corpusDir, "schema", "observation-v1.schema.json"), "utf8"));
const schemaErrors = validate(bundle, schema, "observation");
if (schemaErrors.length) {
  console.error(`${bundlePath} is not a valid observation-v1 document:\n`);
  for (const e of schemaErrors) console.error(`  - ${e}`);
  process.exit(2);
}

const report = compareBundle(corpus, bundle, { requireComplete: !allowPartial });

if (reportPath) writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(asJson ? JSON.stringify(report, null, 2) : renderReport(report));
process.exit(report.ok ? 0 : 1);
