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
  }
});

test("ESM and CommonJS expose the same authorized runtime surface and behavior", () => {
  const expected = [
    "HeaderInjectionError", "InvalidAddressError", "MailphaseError", "MessageError",
    "cidUrl", "contentId", "envelopeMailbox", "mailbox", "parseMailbox", "parseMailboxList",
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
