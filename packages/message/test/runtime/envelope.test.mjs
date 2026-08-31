import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import {
  envelope,
  envelopeMailbox,
  mailbox,
  MailphaseError,
  MessageError,
  NoRecipientsError,
} from "../../dist/esm/index.js";
import {
  deriveEnvelopeKernel,
  envelopeProvenance,
} from "../../dist/esm/internal/envelope-kernel.js";

const require = createRequire(import.meta.url);
const cjs = require("../../dist/cjs/index.js");
const cjsKernel = require("../../dist/cjs/internal/envelope-kernel.js");

function base(overrides = {}) {
  return {
    from: mailbox("visible@example.com", "Visible Author"),
    to: [mailbox("to@example.com")],
    cc: [],
    bcc: [],
    messageRequires: [],
    ...overrides,
  };
}

function thrown(operation) {
  try {
    operation();
  } catch (error) {
    return error;
  }
  assert.fail("expected an error");
}

test("public envelope constructs normalized, de-duplicated, deeply immutable values", () => {
  const forwardPaths = ["a@EXAMPLE.com", "a@example.com", "A@example.com", "b@example.com"];
  const notify = ["failure", "delay"];
  const orcpt = { "a@example.com": "rfc822;a@example.com", "b@example.com": "rfc822;b@example.com" };
  const value = envelope({
    reversePath: envelopeMailbox("bounce@example.com"),
    forwardPaths,
    dsn: { notify, envelopeId: "job-812", returnFull: true, orcpt },
  });

  assert.equal(value.reversePath, "bounce@example.com");
  assert.deepEqual(value.forwardPaths, ["a@example.com", "A@example.com", "b@example.com"]);
  assert.deepEqual(value.requires, ["dsn"]);
  assert.deepEqual(value.dsn, {
    notify: ["failure", "delay"],
    envelopeId: "job-812",
    returnFull: true,
    orcpt: { "a@example.com": "rfc822;a@example.com", "b@example.com": "rfc822;b@example.com" },
  });
  assert.equal(envelopeProvenance(value), "explicit");
  assert.deepEqual(Object.keys(value), ["reversePath", "forwardPaths", "requires", "dsn"]);
  assert.equal("provenance" in value, false);
  assert.equal(value.requires.includes("customEnvelope"), false);

  forwardPaths.push("attacker@example.com");
  notify.push("success");
  orcpt["a@example.com"] = "changed";
  assert.deepEqual(value.forwardPaths, ["a@example.com", "A@example.com", "b@example.com"]);
  assert.deepEqual(value.dsn.notify, ["failure", "delay"]);
  assert.equal(value.dsn.orcpt["a@example.com"], "rfc822;a@example.com");
  assert.ok(Object.isFrozen(value));
  assert.ok(Object.isFrozen(value.forwardPaths));
  assert.ok(Object.isFrozen(value.requires));
  assert.ok(Object.isFrozen(value.dsn));
  assert.ok(Object.isFrozen(value.dsn.notify));
  assert.ok(Object.isFrozen(value.dsn.orcpt));
  assert.throws(() => value.forwardPaths.push("x@example.com"), TypeError);
  assert.throws(() => { value.dsn.orcpt["x@example.com"] = "rfc822;x@example.com"; }, TypeError);
  assert.throws(() => { value.provenance = "derived"; }, TypeError);
  assert.equal(envelopeProvenance(value), "explicit");
});

test("NoRecipientsError is the stable programmer error under ESM and CommonJS", () => {
  for (const runtime of [
    { envelope, NoRecipientsError, MailphaseError, MessageError },
    cjs,
  ]) {
    const error = thrown(() => runtime.envelope({ reversePath: null, forwardPaths: [] }));
    assert.equal(error.name, "NoRecipientsError");
    assert.equal(error.code, "MP_NO_RECIPIENTS");
    assert.ok(error instanceof Error);
    assert.ok(error instanceof runtime.MailphaseError);
    assert.ok(error instanceof runtime.MessageError);
    assert.ok(error instanceof runtime.NoRecipientsError);
  }

  assert.throws(
    () => deriveEnvelopeKernel(base({ override: { to: [] } })),
    (error) => error instanceof NoRecipientsError && error.code === "MP_NO_RECIPIENTS",
  );
});

test("reverse-path precedence is explicit override, Sender, then From, preserving null", () => {
  const sender = deriveEnvelopeKernel(base({ sender: mailbox("submitter@example.com") }));
  assert.equal(sender.reversePath, "submitter@example.com");

  const custom = deriveEnvelopeKernel(base({
    sender: mailbox("submitter@example.com"),
    override: { from: "bounces+u812@mail.acme.com" },
  }));
  assert.equal(custom.reversePath, "bounces+u812@mail.acme.com");
  assert.equal(envelopeProvenance(custom), "derivedWithOverride");
  assert.equal(custom.requires.includes("customEnvelope"), false);

  const nullPath = deriveEnvelopeKernel(base({
    sender: mailbox("submitter@example.com"),
    override: { from: null },
  }));
  assert.equal(nullPath.reversePath, null);

  const from = deriveEnvelopeKernel(base());
  assert.equal(from.reversePath, "visible@example.com");
  assert.equal(envelopeProvenance(from), "derived");
});

test("derived recipients are to, then cc, then bcc; first occurrence wins without rewriting headers", () => {
  const to = [mailbox("a@EXAMPLE.com"), mailbox("A@example.com")];
  const cc = [mailbox("a@example.com"), mailbox("b@example.com")];
  const bcc = [mailbox("b@EXAMPLE.com"), mailbox("hidden@example.com")];
  const snapshots = [to.slice(), cc.slice(), bcc.slice()];
  const value = deriveEnvelopeKernel(base({ to, cc, bcc, messageRequires: ["bccWithoutHeader"] }));
  assert.deepEqual(value.forwardPaths, ["a@example.com", "A@example.com", "b@example.com", "hidden@example.com"]);
  assert.deepEqual(value.requires, ["bccWithoutHeader"]);
  assert.deepEqual(to, snapshots[0]);
  assert.deepEqual(cc, snapshots[1]);
  assert.deepEqual(bcc, snapshots[2]);
});

test("override.to replaces every visible and Bcc recipient instead of merging", () => {
  const value = deriveEnvelopeKernel(base({
    to: [mailbox("a@example.com")],
    cc: [mailbox("b@example.com")],
    bcc: [mailbox("c@example.com")],
    override: { to: ["x@example.com", "x@EXAMPLE.com", "X@example.com"] },
  }));
  assert.deepEqual(value.forwardPaths, ["x@example.com", "X@example.com"]);
  assert.equal(envelopeProvenance(value), "derivedWithOverride");
});

test("SMTPUTF8 is intrinsic to local parts while U-label domains remain equivalent", () => {
  const international = envelope({ reversePath: null, forwardPaths: ["jörg@example.com"] });
  assert.deepEqual(international.requires, ["smtpUtf8"]);

  const domainOnly = envelope({ reversePath: null, forwardPaths: ["user@bücher.example"] });
  assert.deepEqual(domainOnly.requires, []);
  assert.deepEqual(domainOnly.forwardPaths, ["user@bücher.example"]);

  const reverse = envelope({ reversePath: "séndér@example.com", forwardPaths: ["user@example.com"] });
  assert.deepEqual(reverse.requires, ["smtpUtf8"]);
});

test("incoming requirements and DSN requirements are unique and canonically ordered", () => {
  const value = deriveEnvelopeKernel(base({
    to: [mailbox("jörg@example.com")],
    messageRequires: ["eightBitMime", "bccWithoutHeader", "smtpUtf8", "eightBitMime"],
    override: { dsn: { notify: "never" } },
  }));
  assert.deepEqual(value.requires, ["bccWithoutHeader", "smtpUtf8", "eightBitMime", "dsn"]);
  assert.equal(value.dsn.notify, "never");
});

test("DSN normalization validates shape and preserves ORCPT data without interpreting it", () => {
  const valid = [
    { notify: [] },
    { notify: ["success", "failure", "delay", "success"] },
    { notify: "never" },
    { envelopeId: "" },
    { returnFull: false },
    { orcpt: { UnmatchedKey: "opaque-value", "a@EXAMPLE.com": "rfc822;Elsewhere@example.com" } },
  ];
  for (const dsn of valid) {
    const value = envelope({ reversePath: null, forwardPaths: ["a@example.com"], dsn });
    assert.deepEqual(value.requires, ["dsn"]);
  }

  for (const dsn of [
    { notify: "failure" },
    { notify: ["never"] },
    { notify: ["unknown"] },
    { returnFull: "true" },
    { envelopeId: 42 },
    { orcpt: [] },
    { orcpt: { a: 42 } },
    { extra: true },
  ]) {
    assert.throws(() => envelope({ reversePath: null, forwardPaths: ["a@example.com"], dsn }), TypeError);
  }

  for (const control of ["\r", "\n", "\0"]) {
    assert.throws(
      () => envelope({ reversePath: null, forwardPaths: ["a@example.com"], dsn: { envelopeId: `id${control}x` } }),
      TypeError,
    );
    assert.throws(
      () => envelope({
        reversePath: null,
        forwardPaths: ["a@example.com"],
        dsn: { orcpt: Object.fromEntries([[`a${control}x`, "value"]]) },
      }),
      TypeError,
    );
    assert.throws(
      () => envelope({ reversePath: null, forwardPaths: ["a@example.com"], dsn: { orcpt: { a: `v${control}x` } } }),
      TypeError,
    );
  }
});

test("envelope paths use the existing default narrow grammar with no display-name repair", () => {
  for (const invalid of [
    "", "<>", "Dana <dana@example.com>", '"quoted"@example.com', "-bad@example.com",
    "user@[192.0.2.1]", "a..b@example.com",
  ]) {
    assert.throws(() => envelope({ reversePath: null, forwardPaths: [invalid] }));
  }
  for (const control of ["\r", "\n", "\0"]) {
    const error = thrown(() => envelope({ reversePath: null, forwardPaths: [`a${control}x@example.com`] }));
    assert.equal(error.code, "MP_HEADER_INJECTION");
  }
  assert.throws(() => envelope({ reversePath: "<>", forwardPaths: ["a@example.com"] }));
  assert.throws(() => envelope({ reversePath: "", forwardPaths: ["a@example.com"] }));
});

test("the internal message policy may enable quoted locals without creating a second grammar", () => {
  const quoted = mailbox("sender@example.com");
  const value = deriveEnvelopeKernel({
    from: quoted,
    to: [{ address: '"weird name"@example.com' }],
    cc: [], bcc: [], messageRequires: [], allowQuotedLocalPart: true,
  });
  assert.deepEqual(value.forwardPaths, ['"weird name"@example.com']);
  assert.throws(() => deriveEnvelopeKernel({
    from: quoted,
    to: [{ address: '"weird name"@example.com' }],
    cc: [], bcc: [], messageRequires: [],
  }));
});

test("ESM and CommonJS construction and derivation are equivalent and deterministic", () => {
  const explicitInput = { reversePath: null, forwardPaths: ["a@EXAMPLE.com", "a@example.com", "B@example.com"] };
  assert.deepEqual(envelope(explicitInput), cjs.envelope(explicitInput));

  const input = base({
    sender: mailbox("submitter@example.com"),
    bcc: [mailbox("hidden@example.com")],
    messageRequires: ["bccWithoutHeader"],
  });
  const first = deriveEnvelopeKernel(input);
  for (let iteration = 0; iteration < 10; iteration += 1) {
    assert.deepEqual(deriveEnvelopeKernel(input), first);
    assert.deepEqual(cjsKernel.deriveEnvelopeKernel(input), first);
  }
});
