import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import * as esm from "../../dist/esm/index.js";

const require = createRequire(import.meta.url);
const cjs = require("../../dist/cjs/index.js");

function thrown(value) {
  try {
    value();
  } catch (error) {
    return error;
  }
  assert.fail("expected an error");
}

test("error names, codes and prototype chains survive both builds", () => {
  for (const runtime of [esm, cjs]) {
    const invalid = thrown(() => runtime.envelopeMailbox("not an address"));
    assert.equal(invalid.name, "InvalidAddressError");
    assert.equal(invalid.code, "MP_INVALID_ADDRESS");
    assert.ok(invalid instanceof Error);
    assert.ok(invalid instanceof runtime.MailphaseError);
    assert.ok(invalid instanceof runtime.MessageError);
    assert.ok(invalid instanceof runtime.InvalidAddressError);

    const injection = thrown(() => runtime.mailbox("x@example.com", "x\ry"));
    assert.equal(injection.name, "HeaderInjectionError");
    assert.equal(injection.code, "MP_HEADER_INJECTION");
    assert.ok(injection instanceof Error);
    assert.ok(injection instanceof runtime.MailphaseError);
    assert.ok(injection instanceof runtime.MessageError);
    assert.ok(injection instanceof runtime.HeaderInjectionError);

    for (const [Constructor, code, args] of [
      [runtime.ReservedHeaderError, "MP_RESERVED_HEADER", ["Bcc", "bcc"]],
      [runtime.OrphanedInlineError, "MP_ORPHANED_INLINE", []],
      [runtime.EmptyMessageError, "MP_EMPTY_MESSAGE", []],
      [runtime.InvalidListUnsubscribeError, "MP_INVALID_LIST_UNSUBSCRIBE", []],
      [runtime.UnfoldableHeaderError, "MP_UNFOLDABLE_HEADER", ["Subject", 999]],
      [runtime.BoundaryCollisionError, "MP_BOUNDARY_COLLISION", ["--mp-b0"]],
      [runtime.NoRecipientsError, "MP_NO_RECIPIENTS", []],
    ]) {
      const error = new Constructor(...args);
      assert.equal(error.name, Constructor.name);
      assert.equal(error.code, code);
      assert.ok(error instanceof Error);
      assert.ok(error instanceof runtime.MailphaseError);
      assert.ok(error instanceof runtime.MessageError);
      assert.ok(error instanceof Constructor);
    }

    const result = Object.freeze({ kind: "notSent" });
    const failed = new runtime.SendFailedError(result);
    assert.equal(failed.name, "SendFailedError");
    assert.equal(failed.code, "MP_SEND_FAILED");
    assert.strictEqual(failed.result, result);
    assert.ok(failed instanceof Error);
    assert.ok(failed instanceof runtime.MailphaseError);
    assert.ok(!(failed instanceof runtime.MessageError));
    assert.ok(failed instanceof runtime.SendFailedError);
    assert.throws(() => { failed.result = Object.freeze({ kind: "accepted" }); }, TypeError);
  }
});

test("ESM and CommonJS expose the same authorized runtime surface and behavior", () => {
  const expected = [
    "BoundaryCollisionError",
    "EmptyMessageError", "HeaderInjectionError", "InvalidAddressError",
    "InvalidListUnsubscribeError", "MailphaseError", "MessageError",
    "NoRecipientsError",
    "OrphanedInlineError", "ReservedHeaderError",
    "SendFailedError",
    "UnfoldableHeaderError",
    "assertAccepted", "cidUrl", "contentId", "describeResult", "envelope", "envelopeMailbox",
    "isRetryable", "mailbox", "parseMailbox", "parseMailboxList",
  ];
  assert.deepEqual(Object.keys(esm).sort(), expected);
  assert.deepEqual(Object.keys(cjs).filter((name) => name !== "__esModule").sort(), expected);
  assert.deepEqual(esm.parseMailbox('"Doe, Dana" <dana@example.com>'), cjs.parseMailbox('"Doe, Dana" <dana@example.com>'));
  assert.equal(esm.cidUrl(esm.contentId("a%b?c@example.com")), cjs.cidUrl(cjs.contentId("a%b?c@example.com")));
});

test("fixed-seed adversarial injection probes are reproducible", () => {
  let state = 0x4d503341;
  const next = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state >>> 0;
  };
  const controls = ["\r", "\n", "\0"];
  const base = "local.part+tag@example.com";

  for (let iteration = 0; iteration < 512; iteration += 1) {
    const position = next() % (base.length + 1);
    const control = controls[next() % controls.length];
    const input = `${base.slice(0, position)}${control}${base.slice(position)}`;
    const error = thrown(() => esm.envelopeMailbox(input));
    assert.equal(error.code, "MP_HEADER_INJECTION", `seed iteration ${iteration}`);
  }
});
