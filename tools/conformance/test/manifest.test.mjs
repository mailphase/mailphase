/**
 * The generated manifest is derived, deterministic, and complete.
 *
 * "Derived" is the load-bearing word: nothing here may become a reason something is true. These
 * tests check that the manifest faithfully restates the authored corpus and that regenerating it
 * from unchanged authority is byte-identical.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { DEFAULT_CORPUS_DIR, loadCorpus, sha256 } from "../lib/corpus.mjs";
import { buildManifest, renderManifest } from "../lib/manifest.mjs";

const corpus = loadCorpus();
const committed = readFileSync(join(DEFAULT_CORPUS_DIR, "manifest.generated.json"), "utf8");

test("regeneration produces no diff", () => {
  assert.equal(renderManifest(buildManifest(corpus)), committed);
});

test("generation is deterministic across runs", () => {
  const a = renderManifest(buildManifest(loadCorpus()));
  const b = renderManifest(buildManifest(loadCorpus()));
  assert.equal(a, b);
});

test("the manifest carries a generated-file marker", () => {
  const manifest = JSON.parse(committed);
  assert.match(manifest._generated, /GENERATED FILE — DO NOT EDIT/);
  assert.match(manifest._generated, /conformance\/v1\/cases, goldens and fixtures are the authority/);
});

test("the manifest records the versions the corpus is compatibility-sensitive about", () => {
  const manifest = JSON.parse(committed);
  assert.equal(manifest.corpusVersion, 1);
  assert.equal(manifest.caseFormatVersion, "1.0.0");
  assert.equal(manifest.observationFormatVersion, "1.0.0");
  assert.equal(manifest.generationFormatVersion, "1.0.0");
  assert.equal(manifest.schemaVersion, "conformance-case-v1");
});

test("the manifest covers every case, golden and fixture", () => {
  const manifest = JSON.parse(committed);
  assert.equal(manifest.caseCount, corpus.cases.length);
  assert.deepEqual(manifest.cases.map((c) => c.id), corpus.cases.map((c) => c.id));
  assert.deepEqual(manifest.goldens.map((g) => g.path), [...corpus.goldens.keys()].sort());
  assert.deepEqual(manifest.fixtures.map((f) => f.path), [...corpus.fixtures.keys()].sort());
  assert.equal(manifest.goldens.length, 52);
  assert.equal(manifest.fixtures.length, 5);
});

test("every recorded hash matches the bytes in the repository", () => {
  const manifest = JSON.parse(committed);
  const entries = [
    manifest.catalog,
    ...manifest.schemas,
    ...manifest.goldens,
    ...manifest.fixtures,
    ...manifest.cases.map((c) => c.definition),
  ];
  assert.ok(entries.length >= 130);
  for (const e of entries) {
    const bytes = readFileSync(join(DEFAULT_CORPUS_DIR, e.path));
    assert.equal(bytes.length, e.bytes, `${e.path} byte count`);
    assert.equal(sha256(bytes), e.sha256, `${e.path} sha256`);
  }
});

test("manifest ordering is deterministic, not filesystem-dependent", () => {
  const manifest = JSON.parse(committed);
  const sorted = (xs) => [...xs].sort();
  assert.deepEqual(manifest.cases.map((c) => c.id), sorted(manifest.cases.map((c) => c.id)));
  assert.deepEqual(manifest.goldens.map((g) => g.path), sorted(manifest.goldens.map((g) => g.path)));
  assert.deepEqual(manifest.fixtures.map((f) => f.path), sorted(manifest.fixtures.map((f) => f.path)));
  assert.deepEqual(Object.keys(manifest.categoryCounts), sorted(Object.keys(manifest.categoryCounts)));
});

test("the frozen catalog is preserved byte-for-byte as provenance", () => {
  const catalog = JSON.parse(readFileSync(join(DEFAULT_CORPUS_DIR, "catalog", "conformance-corpus.json"), "utf8"));
  assert.equal(catalog.caseCount, 70);
  assert.equal(catalog.corpusVersion, 1);
  assert.equal(catalog.frozenBy, "mailphase-product-doctrine.md §23.2");
  assert.equal(catalog.cases.length, 70);
  assert.equal(
    JSON.parse(committed).catalog.sha256,
    sha256(readFileSync(join(DEFAULT_CORPUS_DIR, "catalog", "conformance-corpus.json"))),
  );
});
