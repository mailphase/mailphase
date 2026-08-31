import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  ENVELOPE_KERNEL_CASE_IDS,
  exerciseEnvelopeKernel,
} from "../envelope-kernel.mjs";

function load(id) {
  return JSON.parse(readFileSync(join("conformance/v1/cases", `${id}.json`), "utf8"));
}

test("Bcc cases retain all delivery recipients while transmitted bytes remain private", () => {
  const expected = {
    "bcc.01": ["recipient@example.com", "cc@example.com", "bcc@example.com"],
    "bcc.02": ["bcc@example.com"],
    "bcc.03": ["bcc@example.com"],
  };
  for (const id of Object.keys(expected)) {
    const observation = exerciseEnvelopeKernel(load(id));
    assert.equal(observation.envelopeKernel.status, "evaluated", id);
    assert.deepEqual(observation.envelopeKernel.forwardPaths, expected[id], id);
    assert.deepEqual(observation.envelopeKernel.requires, ["bccWithoutHeader"], id);
    assert.equal(observation.envelopeKernel.transmittedBccAbsent, true, id);
    assert.equal(observation.envelopeKernel.provenance, "derived", id);
    assert.equal(observation.publicDeriveEnvelope.status, "notEvaluated", id);
  }
});

test("EAI cases derive SMTPUTF8 from envelope local-parts, never U-label domains alone", () => {
  for (const id of ["eai.01", "eai.02", "eai.03"]) {
    const testCase = load(id);
    const observation = exerciseEnvelopeKernel(testCase);
    assert.deepEqual(observation.envelopeKernel.requires, testCase.expect.requires, id);
    assert.equal(observation.publicDeriveEnvelope.status, "notEvaluated", id);
  }
});

test("the non-normative adapter inventory is exact and deterministic", () => {
  assert.deepEqual(ENVELOPE_KERNEL_CASE_IDS, [
    "bcc.01", "bcc.02", "bcc.03", "eai.01", "eai.02", "eai.03",
  ]);
  for (const id of ENVELOPE_KERNEL_CASE_IDS) {
    const testCase = load(id);
    assert.deepEqual(exerciseEnvelopeKernel(testCase), exerciseEnvelopeKernel(testCase), id);
  }
});
