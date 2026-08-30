import assert from "node:assert/strict";
import test from "node:test";
import { loadCorpus } from "../../lib/corpus.mjs";
import {
  ADDRESS_IDENTITY_PRIMITIVE_CASE_IDS,
  exerciseAddressIdentityPrimitive,
} from "../address-identity-primitives.mjs";

const corpus = loadCorpus();
const byId = new Map(corpus.cases.map((testCase) => [testCase.id, testCase]));

test("the adapter exercises exactly the address/identity primitive case set", () => {
  assert.deepEqual(ADDRESS_IDENTITY_PRIMITIVE_CASE_IDS, [
    "addr.01", "addr.02", "addr.03", "addr.04", "addr.05", "addr.06",
    "inj.01", "uni.05", "uni.06", "eai.01", "eai.02", "eai.03",
    "cid.01", "cid.02",
  ]);
  for (const id of ADDRESS_IDENTITY_PRIMITIVE_CASE_IDS) assert.ok(byId.has(id), id);
});

test("address rejections preserve the corpus's frozen machine error codes", () => {
  for (const id of ["addr.03", "addr.05", "addr.06", "inj.01"]) {
    const testCase = byId.get(id);
    const observation = exerciseAddressIdentityPrimitive(testCase);
    assert.equal(observation.primitive.outcome, "error", id);
    assert.equal(observation.primitive.errorCode, testCase.expect.errorCode, id);
  }
});

test("accepted address prerequisites normalize without claiming serialized conformance", () => {
  for (const id of ["addr.01", "addr.02", "addr.04"]) {
    const observation = exerciseAddressIdentityPrimitive(byId.get(id));
    assert.equal(observation.primitive.outcome, "success", id);
    assert.equal(observation.phase, "addressIdentityPrimitive");
    assert.equal(observation.authoredOperation, "serialize");
    assert.equal(observation.fullCaseStatus, "notEvaluated");
  }
});

test("U-label and SMTPUTF8 prerequisite cases preserve their frozen requirement sets", () => {
  for (const id of ["uni.05", "uni.06", "eai.01", "eai.02", "eai.03"]) {
    const testCase = byId.get(id);
    const observation = exerciseAddressIdentityPrimitive(testCase);
    assert.deepEqual(observation.primitive.requires, testCase.expect.requires, id);
    assert.equal(observation.fullCaseStatus, "notEvaluated", id);
  }

  const uLabel = exerciseAddressIdentityPrimitive(byId.get("eai.01"));
  assert.equal(uLabel.primitive.addresses[0].aLabelDomain, "xn--bcher-kva.example");
  assert.equal(uLabel.primitive.addresses[0].requiresSmtpUtf8, false);

  const mixed = exerciseAddressIdentityPrimitive(byId.get("eai.03"));
  assert.deepEqual(mixed.primitive.addresses.map((a) => a.requiresSmtpUtf8), [false, true]);
});

test("Content-ID prerequisites preserve bare-token and percent-escaping semantics", () => {
  const ordinary = exerciseAddressIdentityPrimitive(byId.get("cid.01"));
  assert.equal(ordinary.primitive.contentId, "logo@example.com");
  assert.equal(ordinary.primitive.cidUrl, "cid:logo@example.com");

  const escaped = exerciseAddressIdentityPrimitive(byId.get("cid.02"));
  assert.equal(escaped.primitive.contentId, "a%b?c@example.com");
  assert.equal(escaped.primitive.cidUrl, "cid:a%25b%3Fc@example.com");
  assert.equal(escaped.fullCaseStatus, "notEvaluated");
});

test("addr.04 uses the internal policy while public readers retain their default", () => {
  const observation = exerciseAddressIdentityPrimitive(byId.get("addr.04"));
  assert.equal(observation.primitive.outcome, "success");
  assert.equal(observation.primitive.value.address, '\"weird name\"@example.com');
  assert.equal(observation.fullCaseStatus, "notEvaluated");
});

test("no primitive observation falsely claims a whole authored serialize case passed", () => {
  for (const id of ADDRESS_IDENTITY_PRIMITIVE_CASE_IDS) {
    const observation = exerciseAddressIdentityPrimitive(byId.get(id));
    assert.equal(observation.fullCaseStatus, "notEvaluated", id);
    assert.doesNotMatch(JSON.stringify(observation), /conform(?:ant|ance)|fullCaseStatus":"passed"/i);
  }
});
