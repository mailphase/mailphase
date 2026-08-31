import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { loadCorpus, REPO_ROOT } from "../../lib/corpus.mjs";
import {
  MIME_PRIMITIVE_CASE_IDS,
  exerciseMimePrimitive,
} from "../mime-primitives.mjs";

const corpus = loadCorpus();
const byId = new Map(corpus.cases.map((testCase) => [testCase.id, testCase]));

function observedBytes(observation, field = "partSerialization") {
  return Buffer.from(observation[field].bytesBase64, "base64");
}

function golden(testCase) {
  return readFileSync(join(REPO_ROOT, "conformance", "v1", testCase.expect.golden));
}

function mimeFragment(testCase) {
  const bytes = golden(testCase);
  const start = bytes.indexOf(Buffer.from("Content-Type: "));
  assert.notEqual(start, -1, `${testCase.id}: no top-level MIME fragment`);
  return bytes.subarray(start);
}

function calendarFragment(testCase) {
  const bytes = golden(testCase);
  const start = bytes.indexOf(Buffer.from("Content-Type: text/calendar;"));
  assert.notEqual(start, -1, `${testCase.id}: no calendar leaf`);
  const delimiter = bytes.indexOf(Buffer.from("\r\n----mp-"), start);
  assert.notEqual(delimiter, -1, `${testCase.id}: no delimiter after calendar leaf`);
  return bytes.subarray(start, delimiter + 2);
}

test("the adapter covers the complete Milestone 4B primitive set", () => {
  assert.deepEqual(MIME_PRIMITIVE_CASE_IDS, [
    "mime.01", "mime.02", "mime.03", "mime.04", "mime.05", "mime.06",
    "mime.07", "mime.08", "mime.09", "mime.10", "mime.11", "mime.12",
    "cid.01", "cid.02", "bnd.01", "bnd.02",
  ]);
  for (const id of MIME_PRIMITIVE_CASE_IDS) assert.ok(byId.has(id), id);
});

test("unblocked in-memory MIME fragments equal authoritative golden suffixes", () => {
  for (const id of ["mime.01", "mime.02", "mime.03", "mime.04", "mime.05", "cid.01", "cid.02"]) {
    const testCase = byId.get(id);
    const observation = exerciseMimePrimitive(testCase);
    assert.equal(observation.treeDerivation.status, "evaluated", id);
    assert.equal(observation.partSerialization.status, "evaluated", id);
    assert.equal(observation.partSerialization.outcome, "success", id);
    assert.deepEqual(observedBytes(observation), mimeFragment(testCase), id);
    assert.equal(observation.partSerialization.byteLength, observation.partSerialization.size, id);
  }
});

test("attachment shapes evaluate while missing media-type inference remains an authority gap", () => {
  for (const id of ["mime.06", "mime.07", "mime.08", "mime.11", "bnd.01"]) {
    const observation = exerciseMimePrimitive(byId.get(id));
    assert.equal(observation.treeDerivation.status, "evaluated", id);
    assert.equal(observation.partSerialization.status, "notEvaluated", id);
    assert.equal(observation.partSerialization.reason, "authorityGap", id);
    assert.equal(observation.partSerialization.authority, "AUTHORITY-GAP-001", id);
  }
});

test("calendar leaves match authority but mime.09 and mime.10 tree placement stays blocked", () => {
  for (const id of ["mime.09", "mime.10"]) {
    const testCase = byId.get(id);
    const observation = exerciseMimePrimitive(testCase);
    assert.deepEqual(observation.treeDerivation, {
      status: "blocked",
      blocker: "calendarTree",
      authority: "CONTRADICTION-005",
    }, id);
    assert.equal(observation.partSerialization.status, "notEvaluated", id);
    assert.equal(observation.partSerialization.reason, "calendarTreeBlocked", id);
    assert.equal(observation.calendarLeaf.status, "evaluated", id);
    assert.deepEqual(observedBytes(observation, "calendarLeaf"), calendarFragment(testCase), id);
  }
});

test("mime.12 and bnd.02 exercise their frozen programmer-error branches", () => {
  const orphaned = exerciseMimePrimitive(byId.get("mime.12"));
  assert.equal(orphaned.treeDerivation.outcome, "error");
  assert.equal(orphaned.treeDerivation.errorCode, "MP_ORPHANED_INLINE");
  assert.equal(orphaned.partSerialization.errorCode, "MP_ORPHANED_INLINE");

  const collision = exerciseMimePrimitive(byId.get("bnd.02"));
  assert.equal(collision.treeDerivation.outcome, "success");
  assert.equal(collision.partSerialization.outcome, "error");
  assert.equal(collision.partSerialization.errorCode, "MP_BOUNDARY_COLLISION");
});

test("all MIME observations are deterministic and never claim full serialization", () => {
  for (const id of MIME_PRIMITIVE_CASE_IDS) {
    const first = exerciseMimePrimitive(byId.get(id));
    assert.deepEqual(exerciseMimePrimitive(byId.get(id)), first, id);
    assert.equal(first.phase, "mimePrimitive", id);
    assert.equal(first.fullMessageSerialization.status, "notEvaluated", id);
    assert.doesNotMatch(JSON.stringify(first), /fullMessageSerialization":\{"status":"(?:passed|evaluated)|conform(?:ant|ance)/iu, id);
  }
});
