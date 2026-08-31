import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { loadCorpus, REPO_ROOT } from "../../lib/corpus.mjs";
import {
  SERIALIZER_PRIMITIVE_CASE_IDS,
  exerciseSerializerPrimitive,
} from "../serializer-primitives.mjs";

const corpus = loadCorpus();
const byId = new Map(corpus.cases.map((testCase) => [testCase.id, testCase]));

function observedBytes(observation) {
  return Buffer.from(observation.primitive.bytesBase64, "base64");
}

function golden(testCase) {
  return readFileSync(join(REPO_ROOT, "conformance", "v1", testCase.expect.golden));
}

function headerFragment(testCase, field) {
  const bytes = golden(testCase);
  const prefix = Buffer.from(`${field}: `);
  const start = bytes.indexOf(prefix);
  assert.notEqual(start, -1, `${testCase.id}: ${field} header absent`);
  let end = bytes.indexOf(Buffer.from("\r\n"), start) + 2;
  while (bytes[end] === 0x20 || bytes[end] === 0x09) {
    end = bytes.indexOf(Buffer.from("\r\n"), end) + 2;
  }
  return bytes.subarray(start, end);
}

function messageBody(testCase) {
  const bytes = golden(testCase);
  const separator = bytes.indexOf(Buffer.from("\r\n\r\n"));
  assert.notEqual(separator, -1, `${testCase.id}: body separator absent`);
  return bytes.subarray(separator + 4);
}

function binaryPayload(testCase) {
  const bytes = golden(testCase);
  const marker = Buffer.from("Content-Transfer-Encoding: base64\r\n");
  const encoding = bytes.indexOf(marker);
  assert.notEqual(encoding, -1);
  const start = bytes.indexOf(Buffer.from("\r\n\r\n"), encoding) + 4;
  const end = bytes.indexOf(Buffer.from("\r\n----mp-"), start);
  assert.notEqual(end, -1);
  return Buffer.concat([bytes.subarray(start, end), Buffer.from("\r\n")]);
}

test("the adapter covers exactly the frozen Milestone 4A primitive set", () => {
  assert.deepEqual(SERIALIZER_PRIMITIVE_CASE_IDS, [
    "uni.01", "uni.03", "uni.04",
    "fold.01", "fold.02", "fold.03", "fold.04", "fold.05",
    "eol.01", "eol.02", "eol.03",
    "cte.01", "cte.02", "cte.03", "cte.04", "cte.05", "cte.06",
    "inj.01", "inj.02", "inj.03", "inj.04", "inj.05",
  ]);
  for (const id of SERIALIZER_PRIMITIVE_CASE_IDS) assert.ok(byId.has(id), id);
});

test("encoded-word and folding primitives equal authoritative golden header fragments", () => {
  for (const id of ["uni.01", "uni.03", "uni.04", "fold.01", "fold.02", "fold.04", "fold.05"]) {
    const testCase = byId.get(id);
    const observation = exerciseSerializerPrimitive(testCase);
    const field = id === "fold.02" ? "References" : "Subject";
    assert.equal(observation.primitive.outcome, "success", id);
    assert.deepEqual(observedBytes(observation), headerFragment(testCase, field), id);
  }
});

test("fold.03 preserves the frozen hard-limit error", () => {
  const testCase = byId.get("fold.03");
  const observation = exerciseSerializerPrimitive(testCase);
  assert.equal(observation.primitive.outcome, "error");
  assert.equal(observation.primitive.errorCode, testCase.expect.errorCode);
});

test("EOL primitives equal complete authoritative golden bodies", () => {
  for (const id of ["eol.01", "eol.02", "eol.03"]) {
    const testCase = byId.get(id);
    const observation = exerciseSerializerPrimitive(testCase);
    assert.deepEqual(observedBytes(observation), messageBody(testCase), id);
  }
});

test("transfer primitives equal authoritative payloads and requirements", () => {
  for (const id of ["cte.01", "cte.02", "cte.03", "cte.04", "cte.05", "cte.06"]) {
    const testCase = byId.get(id);
    const observation = exerciseSerializerPrimitive(testCase);
    const expected = id === "cte.04" ? binaryPayload(testCase) : messageBody(testCase);
    assert.deepEqual(observedBytes(observation), expected, id);
    assert.deepEqual(observation.primitive.requires, testCase.expect.requires, id);
  }
  assert.equal(exerciseSerializerPrimitive(byId.get("cte.01")).primitive.encoding, "7bit");
  assert.equal(exerciseSerializerPrimitive(byId.get("cte.02")).primitive.encoding, "quoted-printable");
  assert.equal(exerciseSerializerPrimitive(byId.get("cte.04")).primitive.encoding, "base64");
  assert.equal(exerciseSerializerPrimitive(byId.get("cte.06")).primitive.encoding, "8bit");
});

test("all five injection cases are independently refused at final header emission", () => {
  for (const id of ["inj.01", "inj.02", "inj.03", "inj.04", "inj.05"]) {
    const testCase = byId.get(id);
    const observation = exerciseSerializerPrimitive(testCase);
    assert.equal(observation.primitive.outcome, "error", id);
    assert.equal(observation.primitive.errorCode, testCase.expect.errorCode, id);
  }
});

test("primitive observations are deterministic and never claim full serialization", () => {
  for (const id of SERIALIZER_PRIMITIVE_CASE_IDS) {
    const first = exerciseSerializerPrimitive(byId.get(id));
    const second = exerciseSerializerPrimitive(byId.get(id));
    assert.deepEqual(second, first, id);
    assert.equal(first.phase, "serializerPrimitive", id);
    assert.equal(first.fullCaseStatus, "notEvaluated", id);
    assert.doesNotMatch(JSON.stringify(first), /fullCaseStatus":"passed|conform(?:ant|ance)/iu, id);
  }
});
