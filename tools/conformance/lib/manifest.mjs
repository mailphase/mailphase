/**
 * Build the generated corpus manifest.
 *
 * The manifest is a *derived* artifact: it restates, in one place and with hashes, what the
 * authored corpus already says. It may never be the reason something is true. Its only jobs are
 * to let a consumer verify that a checkout's bytes are the bytes the corpus intends, and to make
 * accidental edits to authored authority visible as a diff.
 *
 * Generation is deterministic: unchanged authored authority produces byte-identical output.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { alternatives, sha256 } from "./corpus.mjs";

export const GENERATION_FORMAT_VERSION = "1.0.0";

const GENERATED_MARKER =
  "GENERATED FILE — DO NOT EDIT. Produced by tools/conformance/generate-manifest.mjs from the " +
  "authored authority in conformance/v1/. Regenerate with `pnpm run conformance:manifest`. " +
  "This manifest is derived; conformance/v1/cases, goldens and fixtures are the authority.";

function entry(corpusDir, relPath) {
  const bytes = readFileSync(join(corpusDir, relPath));
  return { path: relPath, bytes: bytes.length, sha256: sha256(bytes) };
}

function sortedByPath(list) {
  return [...list].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/**
 * @param {ReturnType<import("./corpus.mjs").loadCorpus>} corpus
 * @returns {object} a plain, deterministically ordered manifest object
 */
export function buildManifest(corpus) {
  const { dir, cases, goldens, fixtures } = corpus;

  const observationSchema = JSON.parse(
    readFileSync(join(dir, "schema", "observation-v1.schema.json"), "utf8"),
  );

  const categoryCounts = {};
  for (const category of Object.keys(corpus.counts).sort()) {
    categoryCounts[category] = corpus.counts[category];
  }

  const caseEntries = cases.map((c) => {
    const goldenPaths = new Set();
    const fixturePaths = new Set();
    const invariantNames = new Set();

    const collectFixtures = (node) => {
      if (Array.isArray(node)) return node.forEach(collectFixtures);
      if (!node || typeof node !== "object") return;
      for (const [key, value] of Object.entries(node)) {
        if (key === "fixture" && typeof value === "string") fixturePaths.add(value);
        else collectFixtures(value);
      }
    };
    collectFixtures(c.input);

    for (const alt of alternatives(c.expect)) {
      if (alt.golden) goldenPaths.add(alt.golden);
      for (const inv of alt.invariants ?? []) {
        invariantNames.add(inv.name);
        if (inv.expectedFixture) fixturePaths.add(inv.expectedFixture);
      }
    }

    return {
      id: c.id,
      category: c.category,
      operation: c.operation,
      definition: entry(dir, `cases/${c.id}.json`),
      goldens: sortedByPath([...goldenPaths].map((p) => entry(dir, p))),
      fixtures: sortedByPath([...fixturePaths].map((p) => entry(dir, p))),
      invariants: [...invariantNames].sort(),
      unresolved: [...(c.unresolved ?? [])].sort(),
    };
  });

  return {
    _generated: GENERATED_MARKER,
    generationFormatVersion: GENERATION_FORMAT_VERSION,
    corpusVersion: 1,
    caseFormatVersion: "1.0.0",
    observationFormatVersion: observationSchema.properties.observationFormatVersion.const,
    schemaVersion: "conformance-case-v1",
    schemas: sortedByPath([
      entry(dir, "schema/conformance-case-v1.schema.json"),
      entry(dir, "schema/observation-v1.schema.json"),
    ]),
    catalog: entry(dir, "catalog/conformance-corpus.json"),
    caseCount: cases.length,
    categoryCounts,
    cases: caseEntries,
    goldens: sortedByPath([...goldens.keys()].map((p) => entry(dir, p))),
    fixtures: sortedByPath([...fixtures.keys()].map((p) => entry(dir, p))),
  };
}

/** The manifest's canonical on-disk text. */
export function renderManifest(manifest) {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}
