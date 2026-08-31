/**
 * Non-normative envelope-kernel observations over cases whose semantics already imply an SMTP
 * envelope. No corpus expectation is changed or extended, and public deriveEnvelope remains absent.
 */

import { readHeaderMailbox } from "../../../packages/message/dist/esm/internal/address-parser.js";
import {
  deriveEnvelopeKernel,
  envelopeProvenance,
} from "../../../packages/message/dist/esm/internal/envelope-kernel.js";
import { toCorpusSymbols } from "./capability-map.mjs";
import { exerciseWholeMessageKernel } from "./whole-message-kernel.mjs";

export const ENVELOPE_KERNEL_CASE_IDS = Object.freeze([
  "bcc.01", "bcc.02", "bcc.03",
  "eai.01", "eai.02", "eai.03",
]);

function mailbox(input, allowQuotedLocalPart) {
  if (typeof input === "string") return readHeaderMailbox(input, { allowQuotedLocalPart });
  if (typeof input?.raw === "string") return readHeaderMailbox(input.raw, { allowQuotedLocalPart });
  if (typeof input?.address !== "string") throw new TypeError("Authored mailbox has no address");
  const parsed = readHeaderMailbox(input.address, { allowQuotedLocalPart });
  return Object.freeze({ address: parsed.address, ...(input.name === undefined ? {} : { name: input.name }) });
}

function list(input, allowQuotedLocalPart) {
  if (input === undefined) return Object.freeze([]);
  const values = Array.isArray(input) ? input : [input];
  return Object.freeze(values.map((value) => mailbox(value, allowQuotedLocalPart)));
}

export function exerciseEnvelopeKernel(testCase) {
  if (!ENVELOPE_KERNEL_CASE_IDS.includes(testCase.id)) {
    throw new Error(`${testCase.id}: no envelope-kernel observation`);
  }
  const allowQuotedLocalPart = testCase.input.allowQuotedLocalPart === true;
  const bcc = list(testCase.input.bcc, allowQuotedLocalPart);
  const envelope = deriveEnvelopeKernel({
    from: mailbox(testCase.input.from, allowQuotedLocalPart),
    ...(testCase.input.sender === undefined ? {} : { sender: mailbox(testCase.input.sender, allowQuotedLocalPart) }),
    to: list(testCase.input.to, allowQuotedLocalPart),
    cc: list(testCase.input.cc, allowQuotedLocalPart),
    bcc,
    messageRequires: bcc.length === 0 ? Object.freeze([]) : Object.freeze(["bccWithoutHeader"]),
    allowQuotedLocalPart,
  });
  const whole = exerciseWholeMessageKernel(testCase);
  const transmittedBccAbsent = whole.wholeMessageKernel.status !== "evaluated"
    ? undefined
    : !Buffer.from(whole.wholeMessageKernel.bytesBase64, "base64").toString("utf8").includes("\r\nBcc:");

  return Object.freeze({
    caseId: testCase.id,
    authoredOperation: testCase.operation,
    phase: "envelopeKernel",
    envelopeKernel: Object.freeze({
      status: "evaluated",
      reversePath: envelope.reversePath,
      forwardPaths: Object.freeze([...envelope.forwardPaths]),
      requires: toCorpusSymbols(envelope.requires),
      provenance: envelopeProvenance(envelope),
      ...(transmittedBccAbsent === undefined ? {} : { transmittedBccAbsent }),
    }),
    publicDeriveEnvelope: Object.freeze({
      status: "notEvaluated",
      reason: "runtime Message and public deriveEnvelope are blocked by CONTRADICTION-003",
    }),
  });
}
