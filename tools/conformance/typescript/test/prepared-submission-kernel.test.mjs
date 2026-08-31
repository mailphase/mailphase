import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  PREPARED_SUBMISSION_CASE_IDS,
  exercisePreparedSubmissionKernel,
} from "../prepared-submission-kernel.mjs";

function load(id) {
  return JSON.parse(readFileSync(join("conformance/v1/cases", `${id}.json`), "utf8"));
}

test("existing Bcc, SMTPUTF8 and 8BITMIME requirements survive preparation", async () => {
  const expected = {
    "bcc.01": ["bccWithoutHeader"],
    "eai.02": ["SMTPUTF8"],
    "cte.06": ["8BITMIME"],
  };
  for (const [id, requirements] of Object.entries(expected)) {
    const observation = await exercisePreparedSubmissionKernel(load(id));
    assert.equal(observation.preparedSubmissionKernel.status, "evaluated", id);
    assert.equal(observation.preparedSubmissionKernel.exactByteReplay, true, id);
    assert.deepEqual(observation.preparedSubmissionKernel.requires, requirements, id);
    assert.equal(observation.publicPrepared.status, "notEvaluated", id);
    assert.equal(observation.fullAuthoredCase.status, "notEvaluated", id);
  }
});

test("dkim.04 observes exact-byte replay without claiming signing or transport conformance", async () => {
  const observation = await exercisePreparedSubmissionKernel(load("dkim.04"));
  assert.equal(observation.preparedSubmissionKernel.status, "evaluated");
  assert.equal(observation.preparedSubmissionKernel.exactByteReplay, true);
  assert.deepEqual(observation.preparedSubmissionKernel.requires, []);
  assert.equal(observation.publicPrepared.status, "notEvaluated");
  assert.equal(observation.fullAuthoredCase.status, "notEvaluated");
  assert.match(observation.fullAuthoredCase.reason, /signing and transport submission are absent/);
});

test("the implementation observation inventory is exact and deterministic", async () => {
  assert.deepEqual(PREPARED_SUBMISSION_CASE_IDS, ["bcc.01", "eai.02", "cte.06", "dkim.04"]);
  for (const id of PREPARED_SUBMISSION_CASE_IDS) {
    const testCase = load(id);
    assert.deepEqual(
      await exercisePreparedSubmissionKernel(testCase),
      await exercisePreparedSubmissionKernel(testCase),
      id,
    );
  }
});
