/**
 * Whole-message-kernel adapter for Milestone 4C.
 *
 * The adapter supplies every identity/time value explicitly from authored fixture data. It does
 * not call compose, mint a Product Message-ID, or expose public serialize. Complete golden bytes
 * are compared only when every prerequisite is authoritative and in-memory.
 */

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readHeaderMailbox } from "../../../packages/message/dist/esm/internal/address-parser.js";
import {
  normalizeAttachment,
  normalizeInlineResource,
} from "../../../packages/message/dist/esm/internal/content-validation.js";
import { normalizeListHeaders } from "../../../packages/message/dist/esm/internal/list-validation.js";
import { assembleMime } from "../../../packages/message/dist/esm/internal/mime-assembly.js";
import { serializeWholeMessage } from "../../../packages/message/dist/esm/internal/whole-message.js";
import { toCorpusSymbols } from "./capability-map.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const CORPUS_ROOT = resolve(here, "..", "..", "..", "conformance", "v1");

export const WHOLE_MESSAGE_CASE_IDS = Object.freeze([
  "mime.01", "mime.02", "mime.03", "mime.04", "mime.05", "mime.06", "mime.09", "mime.10",
  "bcc.01", "bcc.02", "bcc.03", "bcc.04",
  "uni.01", "uni.02", "uni.03", "uni.04", "uni.05", "uni.06",
  "fold.01", "fold.02", "fold.04", "fold.05",
  "eol.01", "eol.02", "eol.03",
  "cte.01", "cte.02", "cte.03", "cte.05", "cte.06",
  "eai.01", "eai.02", "eai.03",
  "addr.01", "addr.02", "addr.04",
  "mid.02", "bnd.01", "dkim.03",
]);

function source(input) {
  if (typeof input?.fixture === "string") {
    return { bytes: Uint8Array.from(readFileSync(join(CORPUS_ROOT, input.fixture))) };
  }
  if (typeof input?.text === "string") return { text: input.text };
  if (typeof input?.base64 === "string") return { bytes: Uint8Array.from(Buffer.from(input.base64, "base64")) };
  if (Array.isArray(input?.bytes)) return { bytes: Uint8Array.from(input.bytes) };
  throw new TypeError("Whole-message adapter supports authored in-memory sources only");
}

function mailbox(input, allowQuotedLocalPart) {
  if (typeof input === "string") return readHeaderMailbox(input, { allowQuotedLocalPart });
  if (typeof input?.raw === "string") return readHeaderMailbox(input.raw, { allowQuotedLocalPart });
  if (typeof input?.address !== "string") throw new TypeError("Authored mailbox has no address");
  const normalized = readHeaderMailbox(input.address, { allowQuotedLocalPart });
  return Object.freeze({
    address: normalized.address,
    ...(input.name === undefined ? {} : { name: input.name }),
  });
}

function mailboxList(input, allowQuotedLocalPart) {
  if (input === undefined) return Object.freeze([]);
  const values = Array.isArray(input) ? input : [input];
  return Object.freeze(values.map((value) => mailbox(value, allowQuotedLocalPart)));
}

function mimeInput(testCase) {
  const input = testCase.input;
  let counter = 0;
  return {
    ...(input.text === undefined ? {} : { text: input.text }),
    ...(input.html === undefined ? {} : { html: input.html }),
    // Calendar placement remains blocked before this adapter attempts normalization.
    inline: Object.freeze((input.inline ?? []).map((resource) => normalizeInlineResource({
      ...resource,
      source: source(resource.source),
    }))),
    attachments: Object.freeze((input.attachments ?? []).map((attachment) => normalizeAttachment({
      ...attachment,
      source: source(attachment.source),
    }))),
    transferEncoding: testCase.context?.transferEncoding === "preferEightBit"
      ? "preferEightBit"
      : "sevenBitSafe",
    boundaryProvider: Object.freeze({ newBoundary: () => `--mp-b${counter++}` }),
  };
}

function normalizedCustomHeaders(input) {
  if (input === undefined) return Object.freeze([]);
  return Object.freeze(Object.entries(input).map(([name, value]) => {
    if (typeof value === "number") {
      return Object.freeze({ name, value: Object.freeze({ kind: "number", value }) });
    }
    const values = Array.isArray(value) ? value : [value];
    if (!values.every((item) => typeof item === "string")) {
      throw new TypeError("The v1 whole-message adapter has no authored tagged custom value for this case");
    }
    return Object.freeze({
      name,
      value: Object.freeze({ kind: "unstructured", values: Object.freeze([...values]) }),
    });
  }));
}

function blocked(caseId, reason, authority) {
  return Object.freeze({
    caseId,
    authoredOperation: "serialize",
    phase: "wholeMessageKernel",
    wholeMessageKernel: Object.freeze({
      status: "blocked",
      reason,
      ...(authority === undefined ? {} : { authority }),
    }),
    publicSerialize: Object.freeze({ status: "notEvaluated", reason: "compose, Message and public serialize are absent" }),
  });
}

function exactBytes(result, testCase) {
  if (testCase.expect.golden === undefined) return undefined;
  const expected = Uint8Array.from(readFileSync(join(CORPUS_ROOT, testCase.expect.golden)));
  const actual = result.bytes;
  return Object.freeze({
    golden: testCase.expect.golden,
    matches: Buffer.compare(Buffer.from(actual), Buffer.from(expected)) === 0,
    expectedLength: expected.byteLength,
  });
}

export function exerciseWholeMessageKernel(testCase) {
  if (!WHOLE_MESSAGE_CASE_IDS.includes(testCase.id)) {
    throw new Error(`${testCase.id}: no whole-message-kernel adapter`);
  }
  if (testCase.input.calendar !== undefined) {
    return blocked(testCase.id, "calendarTree", "CONTRADICTION-005");
  }

  const allowQuotedLocalPart = testCase.input.allowQuotedLocalPart === true;
  const mime = assembleMime(mimeInput(testCase));
  if (mime.status === "blocked") {
    return blocked(testCase.id, mime.blocker.kind, mime.blocker.authority);
  }

  const contextDomain = testCase.context?.domain ?? "example.com";
  const messageId = testCase.input.messageId ?? `mp-000001@${contextDomain}`;
  const result = serializeWholeMessage({
    date: new Date(testCase.context?.at ?? "2026-01-01T00:00:00Z"),
    timezone: testCase.context?.timezone ?? "utc",
    from: mailbox(testCase.input.from, allowQuotedLocalPart),
    ...(testCase.input.sender === undefined ? {} : { sender: mailbox(testCase.input.sender, allowQuotedLocalPart) }),
    replyTo: mailboxList(testCase.input.replyTo, allowQuotedLocalPart),
    to: mailboxList(testCase.input.to, allowQuotedLocalPart),
    cc: mailboxList(testCase.input.cc, allowQuotedLocalPart),
    bcc: mailboxList(testCase.input.bcc, allowQuotedLocalPart),
    undisclosedRecipients: testCase.input.undisclosedRecipients === true,
    allowQuotedLocalPart,
    messageId,
    ...(testCase.input.inReplyTo === undefined ? {} : { inReplyTo: testCase.input.inReplyTo }),
    references: Object.freeze([...(testCase.input.references ?? [])]),
    ...(testCase.input.subject === undefined ? {} : { subject: testCase.input.subject }),
    ...(testCase.input.list === undefined ? {} : { list: normalizeListHeaders(testCase.input.list) }),
    ...(testCase.input.autoSubmitted === undefined ? {} : { autoSubmitted: testCase.input.autoSubmitted }),
    ...(testCase.input.priority === undefined ? {} : { priority: testCase.input.priority }),
    customHeaders: normalizedCustomHeaders(testCase.input.headers),
    mime,
    projection: testCase.operation === "toEml.archival" ? "archival" : "transmitted",
  });

  if (result.status === "blocked") {
    return blocked(testCase.id, result.blocker.kind, result.blocker.authority);
  }
  return Object.freeze({
    caseId: testCase.id,
    authoredOperation: testCase.operation,
    phase: "wholeMessageKernel",
    wholeMessageKernel: Object.freeze({
      status: "evaluated",
      outcome: "success",
      bytesBase64: Buffer.from(result.bytes).toString("base64"),
      byteLength: result.size,
      requires: toCorpusSymbols(result.requires),
      projection: result.projection,
      ...(exactBytes(result, testCase) === undefined ? {} : { exactGolden: exactBytes(result, testCase) }),
    }),
    publicSerialize: Object.freeze({ status: "notEvaluated", reason: "compose, Message and public serialize are absent" }),
  });
}
