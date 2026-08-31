/**
 * Non-normative PreparedSubmission-kernel observations over existing cases whose requirements or
 * byte-preservation invariant legitimately cross the future transport boundary. No authored
 * operation is reclassified as public prepared() conformance.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readHeaderMailbox } from "../../../packages/message/dist/esm/internal/address-parser.js";
import { deriveEnvelopeKernel } from "../../../packages/message/dist/esm/internal/envelope-kernel.js";
import { createPreparedSubmission } from "../../../packages/message/dist/esm/internal/prepared-submission.js";
import { fromCorpusSymbols, toCorpusSymbols } from "./capability-map.mjs";

export const PREPARED_SUBMISSION_CASE_IDS = Object.freeze([
  "bcc.01", "eai.02", "cte.06", "dkim.04",
]);

function mailbox(input) {
  if (typeof input === "string") return readHeaderMailbox(input);
  if (typeof input?.address === "string") return readHeaderMailbox(input.address);
  if (typeof input?.raw === "string") return readHeaderMailbox(input.raw);
  throw new TypeError("Authored mailbox has no address");
}

function list(input) {
  if (input === undefined) return Object.freeze([]);
  return Object.freeze((Array.isArray(input) ? input : [input]).map(mailbox));
}

function caseBytes(testCase) {
  const golden = testCase.expect.golden;
  if (typeof golden === "string") return Uint8Array.from(readFileSync(join("conformance/v1", golden)));
  if (testCase.id === "dkim.04") {
    // Same deterministic text-message shape; only byte replay, not a signature, is observed here.
    return Uint8Array.from(readFileSync("conformance/v1/goldens/mime.01.eml"));
  }
  return new TextEncoder().encode(`prepared prerequisite ${testCase.id}\r\n`);
}

export async function exercisePreparedSubmissionKernel(testCase) {
  if (!PREPARED_SUBMISSION_CASE_IDS.includes(testCase.id)) {
    throw new Error(`${testCase.id}: no PreparedSubmission-kernel observation`);
  }
  const bcc = list(testCase.input.bcc);
  const delivery = deriveEnvelopeKernel({
    from: mailbox(testCase.input.from),
    ...(testCase.input.sender === undefined ? {} : { sender: mailbox(testCase.input.sender) }),
    to: list(testCase.input.to),
    cc: list(testCase.input.cc),
    bcc,
    messageRequires: bcc.length === 0 ? Object.freeze([]) : Object.freeze(["bccWithoutHeader"]),
  });
  const canonical = caseBytes(testCase);
  const submission = createPreparedSubmission({
    messageId: `mp-000001@${testCase.context?.domain ?? "example.com"}`,
    projection: "transmitted",
    bytes: canonical,
    structure: Object.freeze({ contentType: "text/plain", encoding: "7bit" }),
    requires: fromCorpusSymbols(testCase.expect.requires ?? []),
    signed: false,
  }, delivery);
  const replay = await submission.bytes();

  return Object.freeze({
    caseId: testCase.id,
    authoredOperation: testCase.operation,
    phase: "preparedSubmissionKernel",
    preparedSubmissionKernel: Object.freeze({
      status: "evaluated",
      exactByteReplay: Buffer.compare(Buffer.from(replay), Buffer.from(canonical)) === 0,
      byteLength: replay.byteLength,
      envelopeForwardPaths: Object.freeze([...submission.envelope.forwardPaths]),
      requires: toCorpusSymbols(submission.requires),
    }),
    publicPrepared: Object.freeze({
      status: "notEvaluated",
      reason: "runtime SerializedMessage and public prepared are absent",
    }),
    fullAuthoredCase: Object.freeze({
      status: "notEvaluated",
      reason: testCase.id === "dkim.04"
        ? "signing and transport submission are absent; only exact-byte replay was evaluated"
        : "the PreparedSubmission observation does not replace the authored serialize operation",
    }),
  });
}
