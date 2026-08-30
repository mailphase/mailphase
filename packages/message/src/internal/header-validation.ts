import { ReservedHeaderError } from "../errors.js";
import { assertHeaderSafe, expectRecord } from "./safety.js";

const FIELD_NAME = /^[\x21-\x39\x3b-\x7e]+$/;

const RESERVED = Object.freeze([
  ["from", "from"],
  ["sender", "sender"],
  ["reply-to", "replyTo"],
  ["to", "to"],
  ["cc", "cc"],
  ["bcc", "bcc"],
  ["subject", "subject"],
  ["date", "date"],
  ["message-id", "messageId"],
  ["in-reply-to", "inReplyTo"],
  ["references", "references"],
  ["mime-version", undefined],
  ["content-type", "mediaType/content fields"],
  ["content-transfer-encoding", undefined],
  ["content-disposition", "attachment disposition"],
  ["content-id", "inline cid"],
  ["return-path", "envelope"],
  ["received", undefined],
  ["dkim-signature", undefined],
  ["list-unsubscribe", "list.unsubscribe"],
  ["list-unsubscribe-post", "list.unsubscribe.oneClick"],
] as const);

const RESERVED_BY_LOWER_NAME = new Map<string, string | undefined>(RESERVED);

export const RESERVED_HEADER_NAMES = Object.freeze([
  "From", "Sender", "Reply-To", "To", "Cc", "Bcc", "Subject", "Date", "Message-ID",
  "In-Reply-To", "References", "MIME-Version", "Content-Type", "Content-Transfer-Encoding",
  "Content-Disposition", "Content-ID", "Return-Path", "Received", "DKIM-Signature",
  "List-Unsubscribe", "List-Unsubscribe-Post",
]);

export type NormalizedCustomHeader = {
  readonly name: string;
  readonly lookupName: string;
  readonly value: NormalizedHeaderValue;
};

export type NormalizedHeaderValue =
  | string
  | number
  | readonly string[]
  | { readonly kind: "date"; readonly epochMilliseconds: number };

export function validateUnstructuredHeaderValue(field: string, value: unknown): string {
  if (typeof value !== "string") throw new TypeError(`${field} must be a string`);
  assertHeaderSafe(value, field);
  return value;
}

function normalizeHeaderValue(field: string, value: unknown): NormalizedHeaderValue {
  if (typeof value === "string") {
    assertHeaderSafe(value, field);
    return value;
  }
  if (typeof value === "number") return value;
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) throw new TypeError(`${field} contains an invalid Date`);
    return Object.freeze({ kind: "date", epochMilliseconds: value.getTime() });
  }
  if (Array.isArray(value)) {
    const normalized = value.map((item) => {
      if (typeof item !== "string") throw new TypeError(`${field} array values must be strings`);
      assertHeaderSafe(item, field);
      return item;
    });
    return Object.freeze(normalized);
  }
  throw new TypeError(`${field} has an unsupported custom-header value`);
}

export function normalizeCustomHeaders(input: unknown): readonly NormalizedCustomHeader[] {
  if (input === undefined) return Object.freeze([]);
  const headers = expectRecord(input, "headers");
  const normalized: NormalizedCustomHeader[] = [];

  for (const [name, value] of Object.entries(headers)) {
    assertHeaderSafe(name, "Custom header name");
    if (!FIELD_NAME.test(name)) throw new TypeError(`Invalid custom header name ${JSON.stringify(name)}`);
    const lookupName = name.toLowerCase();
    if (RESERVED_BY_LOWER_NAME.has(lookupName)) {
      throw new ReservedHeaderError(name, RESERVED_BY_LOWER_NAME.get(lookupName));
    }
    normalized.push(Object.freeze({
      name,
      lookupName,
      value: normalizeHeaderValue(`Header ${name}`, value),
    }));
  }

  return Object.freeze(normalized);
}
