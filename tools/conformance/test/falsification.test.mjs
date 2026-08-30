/**
 * Falsification self-test.
 *
 * Purpose, stated plainly so it is never misread: these tests prove that the corpus and the
 * comparator can REJECT an incorrect observation. They say nothing whatsoever about whether
 * Mailphase conforms to anything — no Mailphase runtime code exists at this milestone. An
 * authority that cannot fail an implementation is decoration, and this file is the evidence that
 * this one can.
 *
 * Sentinels 1-6 live here (single-observation and bundle-level rejection). Sentinels 7-8, which
 * concern the corpus itself rather than an observation, live in corpus-integrity.test.mjs.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { compareBundle } from "../lib/compare.mjs";
import { clone, corruptOneByte, findObservation, loadCorpus, syntheticBundle } from "./helpers.mjs";

const corpus = loadCorpus();
assert.equal(corpus.errors.length, 0, `corpus must be valid before self-testing:\n${corpus.errors.join("\n")}`);

const CONTROL = syntheticBundle(corpus);

/** Every rejection test is meaningless unless the unperturbed control passes. */
test("control: an observation bundle that mirrors the corpus passes", () => {
  const report = compareBundle(corpus, clone(CONTROL));
  assert.deepEqual(report.bundleErrors, []);
  assert.equal(report.failed, 0, JSON.stringify(report.results.filter((r) => !r.passed), null, 2));
  assert.equal(report.observed, 70);
  assert.equal(report.ok, true);
});

function expectFailure(mutate, caseId, matcher) {
  const bundle = clone(CONTROL);
  mutate(bundle);
  const report = compareBundle(corpus, bundle);
  assert.equal(report.ok, false, "the comparator accepted an observation it must reject");
  if (caseId) {
    const result = report.results.find((r) => r.caseId === caseId);
    assert.ok(result, `no result for ${caseId}`);
    assert.equal(result.passed, false, `${caseId} was accepted`);
    if (matcher) assert.match(result.failures.join("\n"), matcher);
  }
  return report;
}

test("sentinel 1: one changed byte in a golden comparison fails", () => {
  const report = expectFailure(
    (b) => corruptOneByte(findObservation(b, "mime.01"), 0),
    "mime.01",
    /golden mismatch against goldens\/mime\.01\.eml: first difference at byte 0/,
  );
  assert.equal(report.failed, 1, "exactly the corrupted case must fail");
});

test("sentinel 1b: a truncated artifact fails", () => {
  expectFailure((b) => {
    const o = findObservation(b, "mime.03");
    const bytes = Buffer.from(o.artifact.bytes, "base64");
    o.artifact.bytes = bytes.subarray(0, bytes.length - 2).toString("base64");
  }, "mime.03", /golden mismatch/);
});

test("sentinel 1c: a missing artifact where a golden is expected fails", () => {
  expectFailure((b) => { delete findObservation(b, "mime.06").artifact; },
    "mime.06", /emitted no byte artifact/);
});

test("sentinel 2: a wrong Mailphase error code fails", () => {
  expectFailure((b) => { findObservation(b, "mime.12").errorCode = "MP_HEADER_INJECTION"; },
    "mime.12", /expected error code MP_ORPHANED_INLINE, observed MP_HEADER_INJECTION/);
});

test("sentinel 2b: succeeding where the corpus requires refusal fails", () => {
  expectFailure((b) => {
    const o = findObservation(b, "inj.02");
    delete o.errorCode;
    o.status = "success";
    o.warnings = [];
    o.requires = [];
  }, "inj.02", /expected the implementation to refuse with MP_HEADER_INJECTION/);
});

test("sentinel 2c: refusing where the corpus requires success fails", () => {
  expectFailure((b) => {
    const o = findObservation(b, "mime.01");
    delete o.artifact;
    delete o.warnings;
    delete o.requires;
    o.status = "error";
    o.errorCode = "MP_EMPTY_MESSAGE";
  }, "mime.01", /expected success, observed error MP_EMPTY_MESSAGE/);
});

test("sentinel 3: a required warning omitted by an observation fails", () => {
  expectFailure((b) => { findObservation(b, "mime.02").warnings = []; },
    "mime.02", /missing required warning\(s\): htmlWithoutText/);
});

test("sentinel 3b: an extra warning fails where the expected set is exhaustive", () => {
  expectFailure((b) => { findObservation(b, "mime.01").warnings = ["largeMessage"]; },
    "mime.01", /unexpected warning\(s\): largeMessage/);
});

test("sentinel 3c: an extra warning is tolerated only where the corpus records an open question", () => {
  const bundle = clone(CONTROL);
  findObservation(bundle, "bcc.03").warnings = ["bccOnlyNoVisibleRecipients"];
  const report = compareBundle(corpus, bundle);
  assert.equal(report.ok, true, "bcc.03 deliberately does not assert its warning set exhaustively");
  const bcc03 = corpus.cases.find((c) => c.id === "bcc.03");
  assert.deepEqual(bcc03.unresolved, ["CORPUS-AMBIGUITY-002"],
    "a non-exhaustive warning set must be justified by a recorded open question");
});

test("sentinel 4: a wrong capability requirement fails", () => {
  expectFailure((b) => { findObservation(b, "uni.06").requires = ["8BITMIME"]; },
    "uni.06", /missing required capability requirement\(s\): SMTPUTF8[\s\S]*unexpected capability requirement\(s\): 8BITMIME/);
});

test("sentinel 4b: inventing a requirement where the corpus expects none fails", () => {
  expectFailure((b) => { findObservation(b, "eai.01").requires = ["SMTPUTF8"]; },
    "eai.01", /unexpected capability requirement\(s\): SMTPUTF8/);
});

test("sentinel 5: a false invariant fails", () => {
  expectFailure((b) => { findObservation(b, "mid.01").invariants[0].holds = false; },
    "mid.01", /invariant "messageIdStableAcrossSerializations" does not hold/);
});

test("sentinel 5b: an unreported invariant fails", () => {
  expectFailure((b) => { findObservation(b, "dkim.04").invariants = []; },
    "dkim.04", /invariant "submissionBytesIdenticalToPreparedBytes" was not reported/);
});

test("sentinel 5c: an invariant whose value disagrees with the authored expectation fails", () => {
  expectFailure((b) => {
    const inv = findObservation(b, "dkim.03").invariants[0];
    inv.value = inv.value.filter((h) => h !== "List-Unsubscribe-Post");
  }, "dkim.03", /invariant "dkimDefaultSignedHeaderList" reported/);
});

test("sentinel 5d: an invariant whose bytes disagree with the authored fixture fails", () => {
  expectFailure((b) => {
    const inv = findObservation(b, "dkim.02").invariants
      .find((i) => i.name === "dkimRelaxedBodyCanonicalization");
    inv.value = Buffer.from("wrong canonicalization\r\n").toString("base64");
  }, "dkim.02", /does not match fixtures\/dkim\.02\.relaxed-body\.txt/);
});

test("sentinel 6: an unknown case id fails", () => {
  const report = expectFailure((b) => {
    b.observations.push({ caseId: "mime.99", status: "error", errorCode: "MP_INVENTED" });
  });
  assert.match(report.bundleErrors.join("\n"), /unknown case id "mime\.99": it is not in corpus v1/);
});

test("sentinel 6b: a missing case id fails a complete run", () => {
  const report = expectFailure((b) => {
    b.observations = b.observations.filter((o) => o.caseId !== "dkim.02");
  });
  assert.match(report.bundleErrors.join("\n"), /missing observation for case "dkim\.02"/);
});

test("sentinel 6c: a duplicated observation for one case fails", () => {
  const report = expectFailure((b) => {
    b.observations.push(clone(findObservation(b, "cte.01")));
  });
  assert.match(report.bundleErrors.join("\n"), /duplicate observation for case "cte\.01"/);
});

test("an alternative expectation passes on either branch, and only on a real branch", () => {
  const bnd02 = corpus.cases.find((c) => c.id === "bnd.02");
  assert.equal(bnd02.expect.anyOf.length, 2, "bnd.02 must preserve the catalog's permitted choice");

  // Branch 1: refusal with the boundary-collision code.
  const refusing = clone(CONTROL);
  const report1 = compareBundle(corpus, refusing);
  assert.equal(report1.results.find((r) => r.caseId === "bnd.02").passed, true);

  // Branch 2: success carrying the named invariant instead of a golden.
  const regenerating = clone(CONTROL);
  const o = findObservation(regenerating, "bnd.02");
  delete o.errorCode;
  o.status = "success";
  o.warnings = [];
  o.requires = [];
  o.invariants = [{ name: "generatedBoundaryAbsentFromAllPartContent", holds: true }];
  assert.equal(compareBundle(corpus, regenerating).results.find((r) => r.caseId === "bnd.02").passed, true);

  // Neither branch: a colliding boundary emitted anyway.
  const colliding = clone(regenerating);
  findObservation(colliding, "bnd.02").invariants[0].holds = false;
  const report3 = compareBundle(corpus, colliding);
  const bnd = report3.results.find((r) => r.caseId === "bnd.02");
  assert.equal(bnd.passed, false);
  assert.equal(bnd.alternativesTried, 2);
  assert.match(bnd.failures.join("\n"), /alternative 1:[\s\S]*alternative 2:/);
});
