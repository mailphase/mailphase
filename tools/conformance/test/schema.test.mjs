/**
 * The v1 schemas, and the small validator that enforces them.
 *
 * A schema is a validation artifact, never a semantic authority: it constrains shape, and it may
 * not invent product behaviour absent from the Product Doctrine or the case definitions. These
 * tests check that the validator is honest about its own coverage, and that the schemas reject
 * the malformed documents they are supposed to reject.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { DEFAULT_CORPUS_DIR, loadCorpus } from "../lib/corpus.mjs";
import { unsupportedKeywords, validate } from "../lib/json-schema.mjs";

const caseSchema = JSON.parse(readFileSync(join(DEFAULT_CORPUS_DIR, "schema", "conformance-case-v1.schema.json"), "utf8"));
const obsSchema = JSON.parse(readFileSync(join(DEFAULT_CORPUS_DIR, "schema", "observation-v1.schema.json"), "utf8"));

test("both schemas stay inside the keyword subset the validator implements", () => {
  assert.deepEqual(unsupportedKeywords(caseSchema), []);
  assert.deepEqual(unsupportedKeywords(obsSchema), []);
});

test("every authored case validates structurally", () => {
  const corpus = loadCorpus();
  for (const c of corpus.cases) {
    assert.deepEqual(validate(c, caseSchema, c.id), [], `${c.id} failed structural validation`);
  }
});

const validCase = () => JSON.parse(readFileSync(join(DEFAULT_CORPUS_DIR, "cases", "mime.01.json"), "utf8"));

test("the case schema rejects an unknown top-level property", () => {
  const c = { ...validCase(), somethingNew: true };
  assert.match(validate(c, caseSchema).join("\n"), /unexpected property "somethingNew"/);
});

test("the case schema rejects an id outside the frozen prefixes", () => {
  const c = { ...validCase(), id: "smtp.01", category: "mime" };
  assert.match(validate(c, caseSchema).join("\n"), /does not match/);
});

test("the case schema requires at least one doctrine reference", () => {
  const c = { ...validCase(), doctrineReferences: [] };
  assert.match(validate(c, caseSchema).join("\n"), /fewer than minItems 1/);
});

test("the case schema rejects an error expectation carrying a golden", () => {
  const c = validCase();
  c.expect = { outcome: "error", errorCode: "MP_ORPHANED_INLINE", golden: "goldens/mime.01.eml" };
  assert.ok(validate(c, caseSchema).length > 0);
});

test("the case schema rejects a lowercase or unprefixed error code", () => {
  const c = validCase();
  c.expect = { outcome: "error", errorCode: "OrphanedInlineError" };
  assert.match(validate(c, caseSchema).join("\n"), /\$\.expect: matched 0 of the oneOf alternatives/);
  // The pattern is what refuses it; check that directly too, so the reason is not hidden
  // behind the oneOf.
  assert.match(
    validate("OrphanedInlineError", caseSchema.$defs.errorExpectation.properties.errorCode).join("\n"),
    /does not match/,
  );
});

test("the case schema rejects a host filesystem path as an attachment source", () => {
  const c = validCase();
  c.input.attachments = [{ source: { file: "/etc/passwd" }, filename: "x.txt" }];
  assert.ok(validate(c, caseSchema).length > 0);
});

test("the case schema rejects an unresolved marker that is not a recorded identifier", () => {
  const c = { ...validCase(), unresolved: ["we-will-figure-it-out"] };
  assert.match(validate(c, caseSchema).join("\n"), /does not match/);
});

test("the case schema rejects an alternative expectation with a single branch", () => {
  const c = validCase();
  c.expect = { anyOf: [{ outcome: "error", errorCode: "MP_BOUNDARY_COLLISION" }] };
  assert.ok(validate(c, caseSchema).length > 0);
});

test("the observation schema accepts a minimal well-formed bundle", () => {
  const bundle = {
    observationFormatVersion: "1.0.0",
    corpusVersion: 1,
    producer: { name: "example-runner", version: "1.0.0", language: "rust" },
    observations: [{ caseId: "mime.01", status: "success", artifact: { encoding: "base64", bytes: "" } }],
  };
  assert.deepEqual(validate(bundle, obsSchema), []);
});

test("the observation schema rejects a status outside success and error", () => {
  const bundle = {
    observationFormatVersion: "1.0.0",
    corpusVersion: 1,
    producer: { name: "r", version: "1" },
    observations: [{ caseId: "mime.01", status: "skipped" }],
  };
  assert.match(validate(bundle, obsSchema).join("\n"), /is not one of/);
});

test("the observation schema rejects raw bytes that are not base64", () => {
  const bundle = {
    observationFormatVersion: "1.0.0",
    corpusVersion: 1,
    producer: { name: "r", version: "1" },
    observations: [{ caseId: "mime.01", status: "success", artifact: { encoding: "base64", bytes: "not base64!" } }],
  };
  assert.match(validate(bundle, obsSchema).join("\n"), /does not match/);
});

test("the observation schema rejects an observation-format version it does not know", () => {
  const bundle = {
    observationFormatVersion: "2.0.0",
    corpusVersion: 1,
    producer: { name: "r", version: "1" },
    observations: [{ caseId: "mime.01", status: "success" }],
  };
  assert.match(validate(bundle, obsSchema).join("\n"), /expected const "1\.0\.0"/);
});

test("the validator itself rejects and accepts the primitives the schemas rely on", () => {
  assert.deepEqual(validate(5, { type: "integer" }), []);
  assert.match(validate(5.5, { type: "integer" }).join(), /expected type integer/);
  assert.deepEqual(validate(["a", "b"], { type: "array", uniqueItems: true }), []);
  assert.match(validate(["a", "a"], { type: "array", uniqueItems: true }).join(), /duplicate item/);
  assert.match(validate({ a: 1 }, { type: "object", required: ["b"] }).join(), /missing required property "b"/);
  assert.deepEqual(validate("x", {}), [], "an empty schema accepts anything");
  assert.match(
    validate({ a: 1, b: 2 }, { oneOf: [{ required: ["a"] }, { required: ["b"] }] }).join(),
    /matched 2 of the oneOf alternatives/,
  );
});
