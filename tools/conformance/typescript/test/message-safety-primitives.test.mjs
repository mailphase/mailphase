import assert from "node:assert/strict";
import test from "node:test";
import { loadCorpus } from "../../lib/corpus.mjs";
import {
  MESSAGE_SAFETY_PRIMITIVE_CASE_IDS,
  exerciseMessageSafetyPrimitive,
} from "../message-safety-primitives.mjs";

const corpus = loadCorpus();
const byId = new Map(corpus.cases.map((testCase) => [testCase.id, testCase]));

test("the adapter exercises exactly the Milestone 3B primitive case set", () => {
  assert.deepEqual(MESSAGE_SAFETY_PRIMITIVE_CASE_IDS, [
    "bcc.05", "mime.12", "cid.03", "cid.04",
    "inj.02", "inj.03", "inj.04", "inj.05",
  ]);
  for (const id of MESSAGE_SAFETY_PRIMITIVE_CASE_IDS) assert.ok(byId.has(id), id);
});

test("reserved-header, orphan-inline and injection prerequisites preserve machine codes", () => {
  for (const id of ["bcc.05", "mime.12", "inj.02", "inj.03", "inj.04", "inj.05"]) {
    const testCase = byId.get(id);
    const observation = exerciseMessageSafetyPrimitive(testCase);
    assert.equal(observation.phase, "messageSafetyPrimitive", id);
    assert.equal(observation.primitive.outcome, "error", id);
    assert.equal(observation.primitive.errorCode, testCase.expect.errorCode, id);
    assert.equal(observation.fullCaseStatus, "notEvaluated", id);
  }
});

test("CID warning prerequisites match the frozen exhaustive warning sets", () => {
  for (const id of ["cid.03", "cid.04"]) {
    const testCase = byId.get(id);
    const observation = exerciseMessageSafetyPrimitive(testCase);
    assert.equal(observation.primitive.outcome, "success", id);
    assert.deepEqual(observation.primitive.warnings, testCase.expect.warnings.required, id);
    assert.equal(testCase.expect.warnings.exhaustive, true, id);
    assert.equal(observation.fullCaseStatus, "notEvaluated", id);
  }
});

test("no safety observation falsely claims full serialize conformance", () => {
  for (const id of MESSAGE_SAFETY_PRIMITIVE_CASE_IDS) {
    const observation = exerciseMessageSafetyPrimitive(byId.get(id));
    assert.equal(observation.authoredOperation, "serialize", id);
    assert.equal(observation.fullCaseStatus, "notEvaluated", id);
    assert.doesNotMatch(JSON.stringify(observation), /conform(?:ant|ance)|fullCaseStatus":"passed/i);
  }
});
