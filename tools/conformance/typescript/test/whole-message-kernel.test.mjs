import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  exerciseWholeMessageKernel,
  WHOLE_MESSAGE_CASE_IDS,
} from "../whole-message-kernel.mjs";

const CASE_ROOT = "conformance/v1/cases";

function load(id) {
  return JSON.parse(readFileSync(join(CASE_ROOT, `${id}.json`), "utf8"));
}

const FULL_GOLDEN_MATCHES = Object.freeze([
  "mime.01", "mime.02", "mime.03", "mime.04", "mime.05",
  "bcc.01", "bcc.02", "bcc.03", "bcc.04",
  "uni.01", "uni.02", "uni.03", "uni.04", "uni.05", "uni.06",
  "fold.01", "fold.02", "fold.04", "fold.05",
  "eol.01", "eol.02", "eol.03",
  "cte.01", "cte.02", "cte.03", "cte.05", "cte.06",
  "addr.01", "addr.02", "addr.04", "mid.02", "dkim.03",
]);

test("eligible whole-message kernels match complete committed goldens byte-for-byte", () => {
  for (const id of FULL_GOLDEN_MATCHES) {
    const observation = exerciseWholeMessageKernel(load(id));
    assert.equal(observation.wholeMessageKernel.status, "evaluated", id);
    assert.equal(observation.wholeMessageKernel.exactGolden.matches, true, id);
    assert.equal(
      observation.wholeMessageKernel.byteLength,
      observation.wholeMessageKernel.exactGolden.expectedLength,
      id,
    );
    assert.equal(observation.publicSerialize.status, "notEvaluated", id);
  }
});

test("requirement-only EAI cases evaluate without pretending a golden exists", () => {
  for (const id of ["eai.01", "eai.02", "eai.03"]) {
    const testCase = load(id);
    const observation = exerciseWholeMessageKernel(testCase);
    assert.equal(observation.wholeMessageKernel.status, "evaluated", id);
    assert.deepEqual(observation.wholeMessageKernel.requires, testCase.expect.requires, id);
    assert.equal(observation.wholeMessageKernel.exactGolden, undefined, id);
    assert.equal(observation.publicSerialize.status, "notEvaluated", id);
  }
});

test("calendar and missing media-type authority remain named blockers", () => {
  for (const id of ["mime.09", "mime.10"]) {
    const observation = exerciseWholeMessageKernel(load(id));
    assert.deepEqual(observation.wholeMessageKernel, {
      status: "blocked", reason: "calendarTree", authority: "CONTRADICTION-005",
    });
  }
  for (const id of ["mime.06", "bnd.01"]) {
    const observation = exerciseWholeMessageKernel(load(id));
    assert.equal(observation.wholeMessageKernel.status, "blocked", id);
    assert.equal(observation.wholeMessageKernel.reason, "mediaTypeAuthorityGap", id);
    assert.equal(observation.wholeMessageKernel.authority, "AUTHORITY-GAP-001", id);
  }
});

test("adapter inventory is explicit and every observation keeps public serialize notEvaluated", () => {
  assert.equal(new Set(WHOLE_MESSAGE_CASE_IDS).size, WHOLE_MESSAGE_CASE_IDS.length);
  for (const id of WHOLE_MESSAGE_CASE_IDS) {
    const observation = exerciseWholeMessageKernel(load(id));
    assert.equal(observation.caseId, id);
    assert.equal(observation.phase, "wholeMessageKernel");
    assert.equal(observation.publicSerialize.status, "notEvaluated");
  }
});
