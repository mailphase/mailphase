import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { exerciseResultKernel, RESULT_KERNEL_CASE_IDS } from "../result-kernel.mjs";

function load(id) {
  return JSON.parse(readFileSync(join("conformance/v1/cases", `${id}.json`), "utf8"));
}

test("Bcc, SMTPUTF8 and 8BITMIME requirements reach the shared capability-refusal result", () => {
  const expected = {
    "bcc.01": ["bccWithoutHeader"],
    "eai.02": ["SMTPUTF8"],
    "cte.06": ["8BITMIME"],
  };
  for (const [id, missing] of Object.entries(expected)) {
    const observation = exerciseResultKernel(load(id));
    assert.equal(observation.sendResultKernel.status, "evaluated", id);
    assert.equal(observation.sendResultKernel.kind, "notSent", id);
    assert.equal(observation.sendResultKernel.reason, "capabilityUnsatisfied", id);
    assert.equal(observation.sendResultKernel.diagnosticsPhase, "capability", id);
    assert.deepEqual(observation.sendResultKernel.missingCapabilities, missing, id);
    assert.deepEqual(observation.sendResultKernel.retry, {
      action: "doNotRetry", scope: "message", recipients: [],
    }, id);
    assert.ok(observation.sendResultKernel.recipientStatuses.every((status) => status === "rejected"), id);
    assert.equal(observation.sendResultKernel.byteMaterializations, 0, id);
    assert.equal(observation.smtpResultClassifier.status, "notEvaluated", id);
    assert.equal(observation.publicTransport.status, "notEvaluated", id);
    assert.equal(observation.fullAuthoredCase.status, "notEvaluated", id);
  }
});

test("the result-kernel implementation observation inventory is exact and deterministic", () => {
  assert.deepEqual(RESULT_KERNEL_CASE_IDS, ["bcc.01", "eai.02", "cte.06"]);
  for (const id of RESULT_KERNEL_CASE_IDS) {
    const authored = load(id);
    assert.deepEqual(exerciseResultKernel(authored), exerciseResultKernel(authored), id);
  }
});
