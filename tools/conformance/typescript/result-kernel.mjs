/**
 * Non-normative SendResult-kernel observations over existing serialization cases whose authored
 * requirements legitimately reach the future pre-I/O capability gate. These observations do not
 * claim SMTP classification or change the authored serialize operation.
 */

import { envelope } from "../../../packages/message/dist/esm/index.js";
import { evaluateCapabilities } from "../../../packages/message/dist/esm/internal/capability-gate.js";
import { createCapabilityRefusalResult } from "../../../packages/message/dist/esm/internal/result-kernel.js";
import { fromCorpusSymbols, toCorpusSymbols } from "./capability-map.mjs";

export const RESULT_KERNEL_CASE_IDS = Object.freeze(["bcc.01", "eai.02", "cte.06"]);

function mailboxAddress(input) {
  if (typeof input === "string") {
    const angle = input.lastIndexOf("<");
    return angle < 0 ? input : input.slice(angle + 1, input.lastIndexOf(">"));
  }
  if (typeof input?.address === "string") return input.address;
  if (typeof input?.raw === "string") return mailboxAddress(input.raw);
  throw new TypeError("Authored mailbox has no address");
}

function list(input) {
  if (input === undefined) return [];
  return (Array.isArray(input) ? input : [input]).map(mailboxAddress);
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

export function exerciseResultKernel(testCase) {
  if (!RESULT_KERNEL_CASE_IDS.includes(testCase.id)) {
    throw new Error(`${testCase.id}: no SendResult-kernel observation`);
  }
  const required = fromCorpusSymbols(testCase.expect.requires ?? []);
  const capabilities = allCapabilities(Object.fromEntries(required.map((capability) => [capability, false])));
  const assessment = evaluateCapabilities(required, capabilities);
  const forwardPaths = [
    ...list(testCase.input.to),
    ...list(testCase.input.cc),
    ...list(testCase.input.bcc),
  ];
  const submission = {
    messageId: `mp-000001@${testCase.context?.domain ?? "example.com"}`,
    envelope: envelope({
      reversePath: null,
      forwardPaths: forwardPaths.length === 0 ? ["recipient@example.com"] : forwardPaths,
    }),
  };
  let byteMaterializations = 0;
  Object.defineProperties(submission, {
    bytes: { get() { byteMaterializations += 1; throw new Error("must not read bytes"); } },
    stream: { get() { byteMaterializations += 1; throw new Error("must not open streams"); } },
  });
  const result = createCapabilityRefusalResult({
    submission,
    assessment,
    transport: { name: "conformance-observation" },
    timing: {
      startedAt: "2026-08-31T00:00:00.000Z",
      endedAt: "2026-08-31T00:00:00.000Z",
      ms: 0,
    },
  });

  return Object.freeze({
    caseId: testCase.id,
    authoredOperation: testCase.operation,
    phase: "sendResultKernel",
    sendResultKernel: Object.freeze({
      status: "evaluated",
      kind: result.kind,
      reason: result.reason,
      diagnosticsPhase: result.diagnostics.phase,
      missingCapabilities: toCorpusSymbols(result.diagnostics.missingCapabilities ?? []),
      retry: Object.freeze({
        action: result.retry.action,
        scope: result.retry.scope,
        recipients: Object.freeze([...result.retry.recipients]),
      }),
      recipientStatuses: Object.freeze(result.recipients.map((outcome) => outcome.status)),
      byteMaterializations,
    }),
    smtpResultClassifier: Object.freeze({
      status: "notEvaluated",
      reason: "SMTP protocol classification is not implemented",
    }),
    publicTransport: Object.freeze({
      status: "notEvaluated",
      reason: "no Transport runtime is implemented",
    }),
    fullAuthoredCase: Object.freeze({
      status: "notEvaluated",
      reason: "the result-kernel observation does not replace the authored serialize operation",
    }),
  });
}
