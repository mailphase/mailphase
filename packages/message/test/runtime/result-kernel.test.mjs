import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import {
  assertAccepted,
  describeResult,
  envelope,
  isRetryable,
  MailphaseError,
  SendFailedError,
} from "../../dist/esm/index.js";
import { evaluateCapabilities } from "../../dist/esm/internal/capability-gate.js";
import {
  COMPLETION_UNKNOWN_TEXT,
  createCapabilityRefusalResult,
  createSendResult,
} from "../../dist/esm/internal/result-kernel.js";
import { recipientReference, sha256Hex } from "../../dist/esm/internal/sha256.js";

const require = createRequire(import.meta.url);
const cjs = require("../../dist/cjs/index.js");
const cjsKernel = require("../../dist/cjs/internal/result-kernel.js");

const STARTED = "2026-08-31T12:00:00.000Z";
const ENDED = "2026-08-31T12:00:01.250Z";
const ACCEPTED_AT = "2026-08-31T12:00:01.200Z";
const DOT_SENT = "2026-08-31T12:00:00.600Z";
const MESSAGE_ID = "mp-000001@example.com";

function delivery(paths = ["alice@example.com", "bob@example.com", "carol@example.com"]) {
  return envelope({ reversePath: "sender@example.com", forwardPaths: paths });
}

function common(overrides = {}) {
  return {
    messageId: MESSAGE_ID,
    transport: { name: "smtp", id: "provider-812" },
    envelope: delivery(),
    diagnostics: { phase: "endOfData", code: 250, enhancedStatus: "2.0.0", text: "Queued" },
    timing: { startedAt: STARTED, endedAt: ENDED, ms: 1250 },
    security: { tls: "starttls", version: "TLSv1.3", cipher: "TEST", verified: true },
    transcriptRef: "transcript-812",
    ...overrides,
  };
}

function outcome(mailbox, status, overrides = {}) {
  return { mailbox, status, ...overrides };
}

function accepted(overrides = {}) {
  return createSendResult({
    ...common(),
    kind: "accepted",
    reason: "accepted",
    retry: { action: "doNotRetry", scope: "message", recipients: [] },
    acceptedAt: ACCEPTED_AT,
    ...overrides,
  });
}

function partial(overrides = {}) {
  return createSendResult({
    ...common(),
    kind: "partiallyAccepted",
    reason: "partiallyAccepted",
    recipients: [
      outcome("alice@example.com", "accepted", { code: 250, text: "OK" }),
      outcome("bob@example.com", "rejected", { code: 550, enhancedStatus: "5.1.1", text: "No user" }),
      outcome("carol@example.com", "deferred", { code: 451, enhancedStatus: "4.7.1", text: "Later" }),
    ],
    retry: { action: "retry", scope: "message", recipients: ["carol@example.com"] },
    acceptedAt: ACCEPTED_AT,
    ...overrides,
  });
}

function ambiguous(overrides = {}) {
  return createSendResult({
    ...common(),
    kind: "completionUnknown",
    reason: "completionUnknown",
    recipients: [
      outcome("alice@example.com", "unknown"),
      outcome("bob@example.com", "unknown"),
      outcome("carol@example.com", "rejected", { code: 550, text: "No user" }),
    ],
    retry: {
      action: "retryMayDuplicate",
      scope: "message",
      recipients: ["alice@example.com", "bob@example.com"],
      mitigations: [{ kind: "idempotencyUnsupported", transport: "smtp" }],
    },
    diagnostics: { phase: "endOfData", text: "No final reply for alice@example.com" },
    dotSentAt: DOT_SENT,
    waitedMs: 600_000,
    bytesWritten: 4096,
    recipientsAtRisk: ["alice@example.com", "bob@example.com"],
    ...overrides,
  });
}

test("portable synchronous SHA-256 and recipient references match fixed vectors", () => {
  assert.equal(sha256Hex(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  assert.equal(sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(recipientReference("Alice@EXAMPLE.com"), "ff8d9819fc0e12bf");
});

test("Accepted synthesizes one accepted outcome per forward path and never claims delivery", () => {
  const result = accepted();
  assert.equal(result.kind, "accepted");
  assert.equal(result.reason, "accepted");
  assert.equal(result.acceptedAt, ACCEPTED_AT);
  assert.deepEqual(result.recipients.map(({ mailbox, status }) => ({ mailbox, status })), [
    { mailbox: "alice@example.com", status: "accepted" },
    { mailbox: "bob@example.com", status: "accepted" },
    { mailbox: "carol@example.com", status: "accepted" },
  ]);
  assert.deepEqual(result.retry, { action: "doNotRetry", scope: "message", recipients: [] });
  assert.equal(describeResult(result), "smtp: accepted for delivery for 3 recipient(s).");
  assert.equal(/\bdelivered\b/iu.test(describeResult(result)), false);
  assert.equal(isRetryable(result), false);
  assert.doesNotThrow(() => assertAccepted(result));

  assert.equal(accepted({ reason: "idempotentReplay" }).reason, "idempotentReplay");
  assert.throws(() => accepted({ reason: "transportError" }), /Accepted reason/);
  assert.throws(() => accepted({
    recipients: [
      outcome("alice@example.com", "accepted"),
      outcome("bob@example.com", "rejected"),
      outcome("carol@example.com", "accepted"),
    ],
  }), /every recipient/);
});

test("PartiallyAccepted derives exact envelope-ordered projections and retries deferred only", () => {
  const result = partial();
  assert.deepEqual(result.accepted, ["alice@example.com"]);
  assert.deepEqual(result.rejected.map((item) => item.mailbox), ["bob@example.com"]);
  assert.deepEqual(result.deferred.map((item) => item.mailbox), ["carol@example.com"]);
  assert.deepEqual(result.retry.recipients, ["carol@example.com"]);
  assert.equal(result.rejected[0].code, 550);
  assert.equal(result.deferred[0].enhancedStatus, "4.7.1");
  assert.equal(describeResult(result),
    "smtp: partially accepted for delivery: 1 accepted, 1 rejected, 1 deferred; retry guidance: retry.");
  assert.equal(isRetryable(result), true);

  const permanentOnly = partial({
    envelope: delivery(["alice@example.com", "bob@example.com"]),
    recipients: [outcome("alice@example.com", "accepted"), outcome("bob@example.com", "rejected")],
    retry: { action: "doNotRetry", scope: "message", recipients: [] },
  });
  assert.deepEqual(permanentOnly.deferred, []);
  assert.equal(permanentOnly.retry.action, "doNotRetry");

  assert.throws(() => partial({
    retry: { action: "retry", scope: "message", recipients: ["bob@example.com", "carol@example.com"] },
  }), /deferred subset/);
  assert.throws(() => partial({
    recipients: [
      outcome("alice@example.com", "accepted"),
      outcome("bob@example.com", "accepted"),
      outcome("carol@example.com", "accepted"),
    ],
    retry: { action: "doNotRetry", scope: "message", recipients: [] },
  }), /accepted and rejected or deferred/);
});

test("NotSent fills pre-RCPT statuses from retry action and permits learned accepted outcomes", () => {
  const retry = createSendResult({
    ...common(), kind: "notSent", reason: "connectionFailed",
    retry: { action: "retry", scope: "transport", recipients: [
      "alice@example.com", "bob@example.com", "carol@example.com",
    ] },
    diagnostics: { phase: "connect", text: "connection refused" },
  });
  assert.deepEqual(retry.recipients.map((item) => item.status), ["deferred", "deferred", "deferred"]);
  assert.equal(isRetryable(retry), true);

  const permanent = createSendResult({
    ...common(), kind: "notSent", reason: "authenticationFailed",
    retry: { action: "doNotRetry", scope: "transport", recipients: [] },
    diagnostics: { phase: "auth", code: 535, text: "Bad credentials" },
  });
  assert.deepEqual(permanent.recipients.map((item) => item.status), ["rejected", "rejected", "rejected"]);

  const allOrNothing = createSendResult({
    ...common(), kind: "notSent", reason: "allRecipientsRejected",
    recipients: [
      outcome("alice@example.com", "accepted", { code: 250, text: "OK before RSET" }),
      outcome("bob@example.com", "rejected", { code: 550, text: "No" }),
      outcome("carol@example.com", "deferred", { code: 451, text: "Later" }),
    ],
    retry: { action: "doNotRetry", scope: "message", recipients: [] },
    diagnostics: { phase: "rcptTo" },
  });
  assert.deepEqual(allOrNothing.recipients.map((item) => item.status), ["accepted", "rejected", "deferred"]);
  assert.equal(describeResult(permanent),
    "smtp: not sent (authenticationFailed); retry guidance: doNotRetry.");
});

test("recipient completeness and unknown-status ownership are runtime invariants", () => {
  const base = {
    ...common(), kind: "notSent", reason: "transportError",
    retry: { action: "doNotRetry", scope: "message", recipients: [] },
  };
  assert.throws(() => createSendResult({ ...base, recipients: [] }), /exactly one outcome/);
  assert.throws(() => createSendResult({ ...base, recipients: [
    outcome("bob@example.com", "rejected"),
    outcome("alice@example.com", "rejected"),
    outcome("carol@example.com", "rejected"),
  ] }), /envelope order/);
  assert.throws(() => createSendResult({ ...base, recipients: [
    outcome("alice@example.com", "unknown"),
    outcome("bob@example.com", "rejected"),
    outcome("carol@example.com", "rejected"),
  ] }), /reserved for CompletionUnknown/);
});

test("CompletionUnknown freezes all special facts and exact doctrine explanation", () => {
  const result = ambiguous();
  const expected = COMPLETION_UNKNOWN_TEXT + "alice@example.com, bob@example.com.";
  assert.equal(result.reason, "completionUnknown");
  assert.equal(result.retry.action, "retryMayDuplicate");
  assert.equal(result.retry.scope, "message");
  assert.equal(result.dotSentAt, DOT_SENT);
  assert.equal(result.waitedMs, 600_000);
  assert.equal(result.bytesWritten, 4096);
  assert.deepEqual(result.recipientsAtRisk, ["alice@example.com", "bob@example.com"]);
  assert.equal(result.explanation, expected);
  assert.equal(describeResult(result), expected);
  assert.deepEqual(result.retry.mitigations, [
    { kind: "reuseMessageId", messageId: MESSAGE_ID },
    { kind: "idempotencyUnsupported", transport: "smtp" },
  ]);
  assert.equal(isRetryable(result), false);

  assert.throws(() => ambiguous({ recipientsAtRisk: ["bob@example.com", "alice@example.com"] }),
    /envelope order/);
  assert.throws(() => ambiguous({ recipientsAtRisk: [] }), /non-empty at-risk/);
  assert.throws(() => ambiguous({ waitedMs: -1 }), /non-negative integer/);
  assert.throws(() => ambiguous({ bytesWritten: Number.POSITIVE_INFINITY }), /non-negative integer/);
  assert.throws(() => ambiguous({ retry: {
    action: "retry", scope: "message", recipients: ["alice@example.com", "bob@example.com"],
  } }), /requires message-scoped retryMayDuplicate/);
});

test("CompletionUnknown preserves explicitly supplied known RCPT statuses without choosing SMTP policy", () => {
  const known = ambiguous({
    recipients: [
      outcome("alice@example.com", "accepted", { code: 250, text: "Recipient OK" }),
      outcome("bob@example.com", "accepted", { code: 250, text: "Recipient OK" }),
      outcome("carol@example.com", "rejected", { code: 550, text: "No user" }),
    ],
  });
  assert.deepEqual(known.recipients.map((item) => item.status), ["accepted", "accepted", "rejected"]);
  assert.deepEqual(ambiguous().recipients.map((item) => item.status), ["unknown", "unknown", "rejected"]);
});

test("retry guidance validates timestamp, subset order, mitigation ownership and immutable canonicalization", () => {
  assert.throws(() => createSendResult({
    ...common(), kind: "notSent", reason: "transientRejection",
    retry: { action: "retry", scope: "message", notBefore: "tomorrow", recipients: ["alice@example.com"] },
  }), /ISO-8601/);
  assert.throws(() => createSendResult({
    ...common(), kind: "notSent", reason: "transientRejection",
    retry: { action: "retry", scope: "message", recipients: ["bob@example.com", "alice@example.com"] },
  }), /envelope order/);
  assert.throws(() => accepted({
    retry: { action: "doNotRetry", scope: "message", recipients: [], mitigations: [] },
  }), /mitigations exist only/);
  assert.throws(() => ambiguous({ retry: {
    action: "retryMayDuplicate", scope: "message",
    recipients: ["alice@example.com", "bob@example.com"],
    mitigations: [{ kind: "reuseMessageId", messageId: "wrong@example.com" }],
  } }), /result Message-ID/);
});

test("capability refusal maps to NotSent without touching bytes or transport I/O", () => {
  const required = ["rawMime", "smtpUtf8", "idempotencyKeys"];
  const assessment = evaluateCapabilities(required, {
    rawMime: false,
    customEnvelope: true,
    bccWithoutHeader: true,
    perRecipientResults: "atSubmission",
    idempotencyKeys: false,
    preservesMessageId: true,
    smtpUtf8: false,
    eightBitMime: true,
    chunking: true,
    dsn: true,
    scheduledSend: true,
    tags: true,
  });
  let byteReads = 0;
  const submission = {
    messageId: MESSAGE_ID,
    envelope: delivery(),
    bytes() { byteReads += 1; throw new Error("must not read bytes"); },
    stream() { byteReads += 1; throw new Error("must not open streams"); },
  };
  const result = createCapabilityRefusalResult({
    submission,
    assessment,
    transport: { name: "provider" },
    timing: { startedAt: STARTED, endedAt: STARTED, ms: 0 },
  });
  assert.equal(byteReads, 0);
  assert.equal(result.kind, "notSent");
  assert.equal(result.reason, "capabilityUnsatisfied");
  assert.deepEqual(result.diagnostics, {
    phase: "capability", missingCapabilities: ["rawMime", "smtpUtf8"],
  });
  assert.deepEqual(result.retry, { action: "doNotRetry", scope: "message", recipients: [] });
  assert.deepEqual(result.recipients.map((item) => item.status), ["rejected", "rejected", "rejected"]);
  assert.throws(() => createCapabilityRefusalResult({
    submission, assessment: { canSubmit: true, missingHard: [], unsupportedSoft: [] },
    transport: { name: "provider" }, timing: { startedAt: STARTED, endedAt: STARTED, ms: 0 },
  }), /missing hard capability/);
});

test("toJSON is synchronous, deterministic, fresh, queue-safe and hashes every recipient reference", () => {
  const result = ambiguous({ messageIdAsSent: "provider-rewrite@example.com" });
  const first = result.toJSON();
  const second = result.toJSON();
  assert.deepEqual(first, second);
  assert.notStrictEqual(first, second);
  assert.notStrictEqual(first.recipients, second.recipients);
  assert.equal(first.mailphase, 1);
  assert.equal(first.messageId, MESSAGE_ID);
  assert.equal(first.messageIdAsSent, "provider-rewrite@example.com");
  assert.deepEqual(first.transport, { name: "smtp", id: "provider-812" });
  assert.equal(first.envelope.reversePath, "sender@example.com");
  assert.deepEqual(first.envelope.forwardPaths, [
    "ff8d9819fc0e12bf", "5ff860bf1190596c", recipientReference("carol@example.com"),
  ]);
  assert.equal(first.recipients[0].mailbox, "ff8d9819fc0e12bf");
  assert.deepEqual(first.retry.recipients, ["ff8d9819fc0e12bf", "5ff860bf1190596c"]);
  assert.deepEqual(first.recipientsAtRisk, ["ff8d9819fc0e12bf", "5ff860bf1190596c"]);
  assert.match(first.explanation, /ff8d9819fc0e12bf, 5ff860bf1190596c\.$/u);
  assert.equal(first.diagnostics.text, "No final reply for ff8d9819fc0e12bf");
  assert.equal("cause" in first.diagnostics, false);
  assert.equal("provider" in first.diagnostics, false);
  const serialized = JSON.stringify(first);
  for (const address of result.envelope.forwardPaths) assert.equal(serialized.includes(address), false);
  assert.equal(serialized.includes("credentials"), false);
  assert.equal(serialized.includes("body"), false);

  first.recipients[0].mailbox = "changed";
  first.retry.recipients.push("changed");
  first.timing.ms = 99;
  assert.deepEqual(result.toJSON(), second);
});

test("raw diagnostics survive live results while arbitrary causes and provider bodies stay out of records", () => {
  const cause = new Error("socket reset");
  const providerBody = { requestId: "abc", nested: [1, { status: "queued" }] };
  const result = createSendResult({
    ...common({
      diagnostics: {
        phase: "providerResponse", code: 503, enhancedStatus: "4.3.0", text: "Unavailable",
        provider: { status: 503, body: providerBody }, cause,
      },
    }),
    kind: "notSent", reason: "transportError",
    retry: { action: "retry", scope: "transport", recipients: [
      "alice@example.com", "bob@example.com", "carol@example.com",
    ] },
  });
  providerBody.requestId = "changed";
  providerBody.nested[1].status = "changed";
  assert.equal(result.diagnostics.code, 503);
  assert.equal(result.diagnostics.enhancedStatus, "4.3.0");
  assert.equal(result.diagnostics.text, "Unavailable");
  assert.equal(result.diagnostics.provider.status, 503);
  assert.equal(result.diagnostics.provider.body.requestId, "abc");
  assert.equal(result.diagnostics.provider.body.nested[1].status, "queued");
  assert.strictEqual(result.diagnostics.cause, cause);
  assert.equal("provider" in result.toJSON().diagnostics, false);
  assert.equal("cause" in result.toJSON().diagnostics, false);
});

test("timing and variant timestamp facts are validated without hidden clock access", () => {
  assert.throws(() => accepted({ timing: { startedAt: "invalid", endedAt: ENDED, ms: 1 } }), /ISO-8601/);
  assert.throws(() => accepted({ timing: { startedAt: STARTED, endedAt: ENDED, ms: -1 } }), /finite and non-negative/);
  assert.throws(() => accepted({ acceptedAt: "2026-08-31" }), /ISO-8601/);
  assert.throws(() => ambiguous({ dotSentAt: "now" }), /ISO-8601/);
});

test("all live semantic result state is deeply immutable and isolated from caller inputs", () => {
  const recipients = [
    outcome("alice@example.com", "accepted"),
    outcome("bob@example.com", "rejected"),
    outcome("carol@example.com", "deferred"),
  ];
  const retryRecipients = ["carol@example.com"];
  const providerBody = { status: "original" };
  const result = partial({
    recipients,
    retry: { action: "retry", scope: "message", recipients: retryRecipients },
    diagnostics: { phase: "rcptTo", provider: { status: 200, body: providerBody } },
  });
  recipients[0].status = "rejected";
  retryRecipients.push("alice@example.com");
  providerBody.status = "changed";
  assert.deepEqual(result.recipients.map((item) => item.status), ["accepted", "rejected", "deferred"]);
  assert.deepEqual(result.retry.recipients, ["carol@example.com"]);
  assert.equal(result.diagnostics.provider.body.status, "original");
  for (const value of [
    result, result.transport, result.envelope, result.recipients, result.recipients[0], result.retry,
    result.retry.recipients, result.diagnostics, result.diagnostics.provider,
    result.diagnostics.provider.body, result.timing, result.security, result.accepted, result.rejected,
    result.deferred,
  ]) assert.ok(Object.isFrozen(value));
  assert.throws(() => result.recipients.push(outcome("x@example.com", "accepted")), TypeError);
  assert.throws(() => { result.timing.ms = 1; }, TypeError);
});

test("assertAccepted is the only opt-in exception path and SendFailedError retains the result", () => {
  const result = partial();
  let error;
  try {
    assertAccepted(result);
  } catch (caught) {
    error = caught;
  }
  assert.ok(error instanceof Error);
  assert.ok(error instanceof MailphaseError);
  assert.ok(error instanceof SendFailedError);
  assert.equal(error.name, "SendFailedError");
  assert.equal(error.code, "MP_SEND_FAILED");
  assert.strictEqual(error.result, result);
});

test("ESM and CommonJS expose equivalent result helpers, errors and internal kernel behavior", () => {
  const input = {
    ...common(), kind: "notSent", reason: "connectionFailed",
    retry: { action: "retry", scope: "transport", recipients: [
      "alice@example.com", "bob@example.com", "carol@example.com",
    ] },
    diagnostics: { phase: "connect", code: 421, text: "Try later" },
  };
  const esm = createSendResult(input);
  const cjsResult = cjsKernel.createSendResult({ ...input, envelope: cjs.envelope({
    reversePath: "sender@example.com",
    forwardPaths: ["alice@example.com", "bob@example.com", "carol@example.com"],
  }) });
  assert.deepEqual(cjsResult.toJSON(), esm.toJSON());
  assert.equal(cjs.describeResult(cjsResult), describeResult(esm));
  assert.equal(cjs.isRetryable(cjsResult), isRetryable(esm));
  let error;
  try { cjs.assertAccepted(cjsResult); } catch (caught) { error = caught; }
  assert.ok(error instanceof cjs.MailphaseError);
  assert.ok(error instanceof cjs.SendFailedError);
  assert.equal(error.code, "MP_SEND_FAILED");
  assert.strictEqual(error.result, cjsResult);
});
