import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { envelope, mailbox } from "../../dist/esm/index.js";
import {
  CAPABILITY_ORDER,
  canonicalizeCapabilities,
  evaluateCapabilities,
} from "../../dist/esm/internal/capability-gate.js";
import {
  deriveEnvelopeKernel,
} from "../../dist/esm/internal/envelope-kernel.js";
import {
  createPreparedSubmission,
  preparedSubmissionMetadata,
} from "../../dist/esm/internal/prepared-submission.js";

const require = createRequire(import.meta.url);
const cjsGate = require("../../dist/cjs/internal/capability-gate.js");
const cjsEnvelope = require("../../dist/cjs/internal/envelope-kernel.js");
const cjsPrepared = require("../../dist/cjs/internal/prepared-submission.js");
const encoder = new TextEncoder();

function derivedEnvelope(overrides = {}) {
  return deriveEnvelopeKernel({
    from: mailbox("sender@example.com"),
    to: [mailbox("recipient@example.com")],
    cc: [],
    bcc: [],
    messageRequires: [],
    ...overrides,
  });
}

function serialization(overrides = {}) {
  const bytes = encoder.encode("Date: Thu, 01 Jan 2026 00:00:00 +0000\r\n\r\nHello.\r\n");
  return {
    messageId: "mp-000001@example.com",
    projection: "transmitted",
    bytes,
    structure: { contentType: "text/plain", encoding: "7bit" },
    requires: [],
    signed: false,
    ...overrides,
  };
}

function allCapabilities(overrides = {}) {
  return {
    rawMime: true,
    customEnvelope: true,
    bccWithoutHeader: true,
    perRecipientResults: "atSubmission",
    idempotencyKeys: { maxLength: 256, ttlSeconds: 86_400 },
    preservesMessageId: true,
    smtpUtf8: true,
    eightBitMime: true,
    chunking: true,
    dsn: true,
    scheduledSend: true,
    tags: true,
    ...overrides,
  };
}

async function readStream(stream) {
  const reader = stream.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

test("only transmitted projection can be prepared, before bytes are inspected", () => {
  let byteReads = 0;
  const archival = {
    messageId: "mp-000001@example.com",
    projection: "archival",
    get bytes() {
      byteReads += 1;
      throw new Error("archival bytes must not be touched");
    },
  };
  assert.throws(
    () => createPreparedSubmission(archival, derivedEnvelope()),
    (error) => error instanceof TypeError && /transmitted/.test(error.message),
  );
  assert.equal(byteReads, 0);
});

test("bytes() returns fresh exact copies and owns caller input", async () => {
  const input = serialization();
  const expected = input.bytes.slice();
  const submission = createPreparedSubmission(input, derivedEnvelope());
  input.bytes.fill(0);

  const first = await submission.bytes();
  const second = await submission.bytes();
  assert.deepEqual(first, expected);
  assert.deepEqual(second, expected);
  assert.notStrictEqual(first, second);
  first.fill(0xff);
  assert.deepEqual(await submission.bytes(), expected);
  assert.equal(submission.size, expected.byteLength);
  assert.equal(submission.messageId, "mp-000001@example.com");
  assert.ok(Object.isFrozen(submission));
});

test("stream() creates independent replayable streams with cancellation isolation", async () => {
  const submission = createPreparedSubmission(serialization(), derivedEnvelope());
  const expected = await submission.bytes();
  const left = submission.stream();
  const right = submission.stream();
  assert.notStrictEqual(left, right);
  assert.deepEqual(await Promise.all([readStream(left), readStream(right)]), [expected, expected]);

  const cancelled = submission.stream();
  await cancelled.getReader().cancel("test cancellation");
  assert.deepEqual(await readStream(submission.stream()), expected);

  const chunkReader = submission.stream().getReader();
  const chunk = await chunkReader.read();
  assert.equal(chunk.done, false);
  chunk.value.fill(0);
  assert.deepEqual(await readStream(submission.stream()), expected);
});

test("known bytes always report exact size, including when input size is omitted", () => {
  const withoutHint = serialization();
  const submission = createPreparedSubmission(withoutHint, derivedEnvelope());
  assert.equal(submission.size, withoutHint.bytes.byteLength);
  assert.doesNotThrow(() => createPreparedSubmission(
    serialization({ size: withoutHint.bytes.byteLength }),
    derivedEnvelope(),
  ));
  assert.throws(
    () => createPreparedSubmission(serialization({ size: 1 }), derivedEnvelope()),
    /canonical byte length/,
  );
});

test("the exact immutable Envelope is preserved without recipient rewriting", () => {
  const delivery = envelope({
    reversePath: null,
    forwardPaths: ["hidden@example.com"],
    dsn: { notify: ["failure"] },
  });
  const submission = createPreparedSubmission(serialization(), delivery);
  assert.strictEqual(submission.envelope, delivery);
  assert.deepEqual(submission.envelope.forwardPaths, ["hidden@example.com"]);
  assert.equal(submission.envelope.reversePath, null);
  assert.ok(Object.isFrozen(submission.envelope));
  assert.throws(
    () => createPreparedSubmission(serialization(), {
      reversePath: null, forwardPaths: ["forged@example.com"], requires: [],
    }),
    /Mailphase runtime/,
  );
});

test("serialization structure and supplied StructuredProjection are cloned and deeply immutable", () => {
  const child = { contentType: "text/plain", encoding: "7bit" };
  const structure = { contentType: "multipart/mixed", encoding: "7bit", children: [child] };
  const date = new Date("2026-01-01T00:00:00Z");
  const headerArray = ["one", "two"];
  const to = [{ address: "recipient@example.com", name: "Recipient" }];
  const attachment = {
    filename: "report.txt",
    mediaType: "text/plain",
    contentBase64: "SGVsbG8=",
    disposition: "attachment",
  };
  const structured = {
    from: { address: "sender@example.com" },
    to,
    cc: [],
    bcc: [],
    subject: "Subject",
    text: "Hello.",
    headers: { "X-Date": date, "X-Values": headerArray, "X-Number": 7 },
    attachments: [attachment],
  };
  const submission = createPreparedSubmission(serialization({ structure, structured }), derivedEnvelope());
  const metadata = preparedSubmissionMetadata(submission);

  child.encoding = "base64";
  structure.children.push({ contentType: "text/html", encoding: "7bit" });
  date.setUTCFullYear(2030);
  headerArray.push("three");
  to[0].address = "changed@example.com";
  attachment.filename = "changed.txt";

  assert.deepEqual(metadata.structure.children, [{ contentType: "text/plain", encoding: "7bit" }]);
  assert.equal(submission.structured.to[0].address, "recipient@example.com");
  assert.deepEqual(submission.structured.headers["X-Values"], ["one", "two"]);
  assert.equal(submission.structured.headers["X-Date"].getTime(), Date.parse("2026-01-01T00:00:00Z"));
  assert.equal(submission.structured.attachments[0].filename, "report.txt");
  assert.ok(Object.isFrozen(metadata));
  assert.ok(Object.isFrozen(metadata.structure));
  assert.ok(Object.isFrozen(metadata.structure.children));
  assert.ok(Object.isFrozen(submission.structured));
  assert.ok(Object.isFrozen(submission.structured.headers));
  assert.ok(Object.isFrozen(submission.structured.attachments));
  assert.throws(() => submission.structured.to.push(mailbox("x@example.com")), TypeError);
  assert.throws(() => submission.structured.headers["X-Date"].setTime(0), TypeError);
  assert.equal("structure" in submission, false);
  assert.equal(metadata.projection, "transmitted");
});

test("absence of StructuredProjection stays absent and is never reconstructed from MIME", () => {
  const submission = createPreparedSubmission(serialization(), derivedEnvelope());
  assert.equal(submission.structured, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(submission, "structured"), false);
});

test("requirements aggregate every source once in canonical order", () => {
  const delivery = derivedEnvelope({
    to: [mailbox("jörg@example.com")],
    messageRequires: ["smtpUtf8", "dsn"],
    override: { dsn: { notify: "never" } },
  });
  const submission = createPreparedSubmission(
    serialization({
      requires: ["scheduledSend", "smtpUtf8", "eightBitMime", "bccWithoutHeader", "eightBitMime"],
      signed: true,
    }),
    delivery,
    { idempotencyKey: "job-812" },
  );
  assert.deepEqual(submission.requires, [
    "rawMime", "customEnvelope", "bccWithoutHeader", "smtpUtf8", "eightBitMime",
    "dsn", "idempotencyKeys", "scheduledSend",
  ]);
  assert.equal(submission.signed, true);
  assert.equal(submission.idempotencyKey, "job-812");
  assert.ok(Object.isFrozen(submission.requires));
});

test("envelope provenance controls customEnvelope without changing Envelope.requires", () => {
  const normal = derivedEnvelope();
  const overridden = derivedEnvelope({ override: { from: "bounce@example.com" } });
  const explicit = envelope({ reversePath: null, forwardPaths: ["recipient@example.com"] });
  assert.deepEqual(createPreparedSubmission(serialization(), normal).requires, []);
  assert.deepEqual(createPreparedSubmission(serialization(), overridden).requires, ["customEnvelope"]);
  assert.deepEqual(createPreparedSubmission(serialization(), explicit).requires, ["customEnvelope"]);
  assert.deepEqual(normal.requires, []);
  assert.deepEqual(overridden.requires, []);
  assert.deepEqual(explicit.requires, []);
});

test("DSN, SMTPUTF8 and 8BITMIME requirements survive preparation", () => {
  const delivery = envelope({
    reversePath: null,
    forwardPaths: ["jörg@example.com"],
    dsn: { notify: ["failure"] },
  });
  const submission = createPreparedSubmission(
    serialization({ requires: ["eightBitMime"] }),
    delivery,
  );
  assert.deepEqual(submission.requires, ["customEnvelope", "smtpUtf8", "eightBitMime", "dsn"]);
});

test("idempotency is preserved as the only soft requirement without invented limits", () => {
  const options = { idempotencyKey: "" };
  const submission = createPreparedSubmission(serialization(), derivedEnvelope(), options);
  options.idempotencyKey = "changed";
  assert.equal(submission.idempotencyKey, "");
  assert.deepEqual(submission.requires, ["idempotencyKeys"]);
  assert.throws(
    () => createPreparedSubmission(serialization(), derivedEnvelope(), { idempotencyKey: "bad\rkey" }),
    TypeError,
  );
});

test("capability classification is exact and every hard requirement can independently refuse", () => {
  const hard = [
    "rawMime", "customEnvelope", "bccWithoutHeader", "smtpUtf8", "eightBitMime", "dsn", "scheduledSend",
  ];
  assert.deepEqual(CAPABILITY_ORDER, [
    "rawMime", "customEnvelope", "bccWithoutHeader", "smtpUtf8", "eightBitMime",
    "dsn", "idempotencyKeys", "scheduledSend",
  ]);
  for (const capability of hard) {
    const assessment = evaluateCapabilities([capability], allCapabilities({ [capability]: false }));
    assert.deepEqual(assessment, {
      canSubmit: false,
      missingHard: [capability],
      unsupportedSoft: [],
    }, capability);
    assert.ok(Object.isFrozen(assessment));
    assert.ok(Object.isFrozen(assessment.missingHard));
  }
  assert.deepEqual(evaluateCapabilities(hard, allCapabilities()), {
    canSubmit: true, missingHard: [], unsupportedSoft: [],
  });
});

test("multiple hard failures remain canonical and unrelated metadata cannot satisfy them", () => {
  const assessment = evaluateCapabilities(
    ["dsn", "rawMime", "smtpUtf8", "rawMime"],
    allCapabilities({
      rawMime: false,
      smtpUtf8: false,
      dsn: false,
      perRecipientResults: "perMessage",
      preservesMessageId: true,
      chunking: true,
      tags: true,
    }),
  );
  assert.deepEqual(assessment, {
    canSubmit: false,
    missingHard: ["rawMime", "smtpUtf8", "dsn"],
    unsupportedSoft: [],
  });
});

test("unsupported idempotency alone remains submit-capable and visible", () => {
  assert.deepEqual(evaluateCapabilities(["idempotencyKeys"], allCapabilities({ idempotencyKeys: false })), {
    canSubmit: true,
    missingHard: [],
    unsupportedSoft: ["idempotencyKeys"],
  });
  assert.deepEqual(evaluateCapabilities(
    ["idempotencyKeys"],
    allCapabilities({ idempotencyKeys: { maxLength: 1, ttlSeconds: 1 } }),
  ), {
    canSubmit: true, missingHard: [], unsupportedSoft: [],
  });
});

test("signed raw-MIME conflict refuses without any byte or stream materialization", () => {
  const submission = createPreparedSubmission(serialization({ signed: true }), derivedEnvelope());
  let materializations = 0;
  const byteBoundary = {
    requires: submission.requires,
    bytes() { materializations += 1; throw new Error("must not materialize"); },
    stream() { materializations += 1; throw new Error("must not stream"); },
  };
  const assessment = evaluateCapabilities(byteBoundary.requires, allCapabilities({ rawMime: false }));
  assert.deepEqual(assessment, {
    canSubmit: false,
    missingHard: ["rawMime"],
    unsupportedSoft: [],
  });
  assert.equal(materializations, 0);
});

test("unknown capabilities are refused rather than silently classified", () => {
  assert.throws(() => canonicalizeCapabilities(["futureCapability"]), /Unknown capability/);
  assert.throws(() => evaluateCapabilities(["futureCapability"], allCapabilities()), /Unknown capability/);
});

test("ESM and CommonJS kernels are behaviorally equivalent", async () => {
  const input = serialization({ signed: true, requires: ["eightBitMime"] });
  const delivery = derivedEnvelope({ override: { from: null } });
  const cjsDelivery = cjsEnvelope.deriveEnvelopeKernel({
    from: mailbox("sender@example.com"),
    to: [mailbox("recipient@example.com")],
    cc: [], bcc: [], messageRequires: [], override: { from: null },
  });
  const esm = createPreparedSubmission(input, delivery, { idempotencyKey: "stable-key" });
  const cjs = cjsPrepared.createPreparedSubmission(input, cjsDelivery, { idempotencyKey: "stable-key" });
  assert.deepEqual({
    messageId: cjs.messageId,
    envelope: cjs.envelope,
    requires: cjs.requires,
    size: cjs.size,
    signed: cjs.signed,
    idempotencyKey: cjs.idempotencyKey,
  }, {
    messageId: esm.messageId,
    envelope: esm.envelope,
    requires: esm.requires,
    size: esm.size,
    signed: esm.signed,
    idempotencyKey: esm.idempotencyKey,
  });
  assert.deepEqual(await cjs.bytes(), await esm.bytes());
  assert.deepEqual(await readStream(cjs.stream()), await readStream(esm.stream()));
  assert.deepEqual(
    cjsGate.evaluateCapabilities(cjs.requires, allCapabilities({ rawMime: false })),
    evaluateCapabilities(esm.requires, allCapabilities({ rawMime: false })),
  );
});
