import type { HeaderMailbox, MessageId } from "../address.js";
import type { Capability } from "../capability.js";
import type { ListHeaders } from "../content.js";
import type { MimeNode } from "../serialization.js";
import { normalizeAddrSpec } from "./address-parser.js";
import { encodeWords, needsEncodedWord } from "./encoded-word.js";
import { ReservedHeaderError } from "../errors.js";
import { RESERVED_HEADER_NAMES } from "./header-validation.js";
import {
  formatStructuredTokenList,
  formatUnstructuredHeader,
  writeHeader,
  type FormattedHeaderValue,
  type HeaderBoundary,
  type HeaderPart,
} from "./header-writer.js";
import type { MimeAssemblyBlocker, MimeAssemblyResult, MimeAssemblySuccess } from "./mime-assembly.js";

const ENCODER = new TextEncoder();
const CRLF = ENCODER.encode("\r\n");
const MIME_SEPARATOR = ENCODER.encode("\r\n\r\n");
const PHRASE_ATOM = /^[A-Za-z0-9!#$%&'*+\-/=?^_`{|}~]+(?: [A-Za-z0-9!#$%&'*+\-/=?^_`{|}~]+)*$/;
const MESSAGE_ID = /^[^<>\s@]+@[^<>\s@]+$/u;
const HEADER_INJECTION = /[\r\n\0]/u;
const RESERVED_CUSTOM_HEADERS = new Set(RESERVED_HEADER_NAMES.map((name) => name.toLowerCase()));
const CAPABILITY_ORDER: readonly Capability[] = Object.freeze([
  "rawMime", "customEnvelope", "bccWithoutHeader", "smtpUtf8", "eightBitMime",
  "dsn", "idempotencyKeys", "scheduledSend",
]);

export type WholeMessageProjection = "transmitted" | "archival";

export type NormalizedWholeHeaderValue =
  | { readonly kind: "unstructured"; readonly values: readonly string[] }
  | { readonly kind: "number"; readonly value: number }
  | { readonly kind: "date"; readonly epochMilliseconds: number }
  | { readonly kind: "messageIds"; readonly values: readonly MessageId[] };

export type NormalizedWholeCustomHeader = {
  readonly name: string;
  readonly value: NormalizedWholeHeaderValue;
};

export type WholeMessageInput = {
  readonly date: Date;
  readonly timezone: "utc" | "local" | number;
  readonly from: HeaderMailbox;
  readonly sender?: HeaderMailbox;
  readonly replyTo?: readonly HeaderMailbox[];
  readonly to?: readonly HeaderMailbox[];
  readonly cc?: readonly HeaderMailbox[];
  readonly bcc?: readonly HeaderMailbox[];
  readonly undisclosedRecipients?: boolean;
  readonly allowQuotedLocalPart?: boolean;
  readonly messageId: MessageId;
  readonly inReplyTo?: MessageId;
  readonly references?: readonly MessageId[];
  readonly subject?: string;
  readonly list?: ListHeaders;
  readonly autoSubmitted?: "auto-generated" | "auto-replied" | "auto-notified";
  readonly priority?: "high" | "normal" | "low";
  readonly customHeaders?: readonly NormalizedWholeCustomHeader[];
  readonly mime: MimeAssemblyResult;
  readonly requirements?: readonly Capability[];
  readonly projection: WholeMessageProjection;
};

export type WholeMessageBlocker =
  | MimeAssemblyBlocker
  | { readonly kind: "localTimezone"; readonly authority: "CONTRADICTION-006" }
  | { readonly kind: "listPostFalse"; readonly authority: "AUTHORITY-GAP-002" };

export type WholeMessageSuccess = {
  readonly status: "success";
  /** A fresh clone on every access; mutating one view cannot alter the canonical serialization. */
  readonly bytes: Uint8Array;
  readonly structure: MimeNode;
  readonly requires: readonly Capability[];
  readonly size: number;
  readonly projection: WholeMessageProjection;
  readonly messageId: MessageId;
};

export type WholeMessageResult = WholeMessageSuccess | {
  readonly status: "blocked";
  readonly blocker: WholeMessageBlocker;
};

type MimeRoot = {
  readonly headerBytes: Uint8Array;
  readonly bodyBytes: Uint8Array;
};

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const size = parts.reduce((total, part) => total + part.byteLength, 0);
  const output = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function indexOfBytes(input: Uint8Array, needle: Uint8Array): number {
  outer: for (let offset = 0; offset <= input.byteLength - needle.byteLength; offset += 1) {
    for (let index = 0; index < needle.byteLength; index += 1) {
      if (input[offset + index] !== needle[index]) continue outer;
    }
    return offset;
  }
  return -1;
}

function splitMimeRoot(mime: MimeAssemblySuccess): MimeRoot {
  // The MIME kernel owns these bytes. We split only its one top-level header/body separator so
  // List/priority/custom fields can retain §9.5 order; neither header nor body is reserialized.
  const bytes = mime.bytes.slice();
  const separator = indexOfBytes(bytes, MIME_SEPARATOR);
  if (separator < 0) throw new TypeError("MIME root has no header/body separator");
  return Object.freeze({
    headerBytes: bytes.slice(0, separator + CRLF.byteLength),
    bodyBytes: bytes.slice(separator + MIME_SEPARATOR.byteLength),
  });
}

function boundary(kind: "optional" | "required-fold", fws = " "): HeaderBoundary {
  return kind === "required-fold"
    ? Object.freeze({ kind })
    : Object.freeze({ kind, fws });
}

function part(text: string, boundaryBefore?: HeaderBoundary): HeaderPart {
  return Object.freeze({ text, ...(boundaryBefore === undefined ? {} : { boundaryBefore }) });
}

function formatted(
  mode: FormattedHeaderValue["mode"],
  source: readonly string[],
  parts: readonly HeaderPart[],
): FormattedHeaderValue {
  return Object.freeze({ mode, source: Object.freeze([...source]), parts: Object.freeze([...parts]) });
}

function messageIdToken(value: MessageId): string {
  const token = String(value);
  // Let the final writer classify hostile control bytes as MP_HEADER_INJECTION. Syntactic failures
  // that cannot inject remain ordinary programmer errors.
  if (!MESSAGE_ID.test(token) && !HEADER_INJECTION.test(token)) {
    throw new TypeError("Message-ID must be a bare id-left@id-right token");
  }
  return `<${token}>`;
}

function emittedAddrSpec(mailbox: HeaderMailbox, allowQuotedLocalPart: boolean): {
  readonly text: string;
  readonly requiresSmtpUtf8: boolean;
} {
  const normalized = normalizeAddrSpec(String(mailbox.address), { allowQuotedLocalPart });
  return Object.freeze({
    text: `${normalized.localPart}@${normalized.domain.aLabel}`,
    requiresSmtpUtf8: normalized.requiresSmtpUtf8,
  });
}

function quotedPhrase(value: string): string {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

function mailboxParts(mailbox: HeaderMailbox, allowQuotedLocalPart: boolean): {
  readonly source: readonly string[];
  readonly parts: readonly HeaderPart[];
  readonly requiresSmtpUtf8: boolean;
} {
  const address = emittedAddrSpec(mailbox, allowQuotedLocalPart);
  if (mailbox.name === undefined) {
    return Object.freeze({
      source: Object.freeze([String(mailbox.address)]),
      parts: Object.freeze([part(address.text)]),
      requiresSmtpUtf8: address.requiresSmtpUtf8,
    });
  }

  const name = mailbox.name;
  if (needsEncodedWord(name)) {
    const words = encodeWords(name, "phrase").words;
    const pieces = words.map((word, index) => part(
      word,
      index === 0 ? undefined : boundary("required-fold"),
    ));
    pieces.push(part(`<${address.text}>`, boundary("optional")));
    return Object.freeze({
      source: Object.freeze([name, String(mailbox.address)]),
      parts: Object.freeze(pieces),
      requiresSmtpUtf8: address.requiresSmtpUtf8,
    });
  }

  const phrase = PHRASE_ATOM.test(name) ? name : quotedPhrase(name);
  return Object.freeze({
    source: Object.freeze([name, String(mailbox.address)]),
    parts: Object.freeze([part(`${phrase} <${address.text}>`)]),
    requiresSmtpUtf8: address.requiresSmtpUtf8,
  });
}

export function formatMailboxHeader(
  field: string,
  mailboxes: readonly HeaderMailbox[],
  allowQuotedLocalPart = false,
): { readonly bytes: Uint8Array; readonly requiresSmtpUtf8: boolean } {
  if (mailboxes.length === 0) throw new TypeError(`${field} requires at least one mailbox`);
  const sources: string[] = [];
  const parts: HeaderPart[] = [];
  let requiresSmtpUtf8 = false;

  mailboxes.forEach((mailbox, mailboxIndex) => {
    const rendered = mailboxParts(mailbox, allowQuotedLocalPart);
    sources.push(...rendered.source);
    requiresSmtpUtf8 ||= rendered.requiresSmtpUtf8;
    rendered.parts.forEach((piece, partIndex) => {
      if (mailboxIndex > 0 && partIndex === 0) {
        const previous = parts.at(-1);
        if (previous === undefined) throw new TypeError("Missing prior mailbox part");
        parts[parts.length - 1] = part(`${previous.text},`, previous.boundaryBefore);
        parts.push(part(piece.text, boundary("optional")));
      } else {
        parts.push(piece);
      }
    });
  });

  const value = formatted("structured-token-list", sources, parts);
  return Object.freeze({ bytes: writeHeader(field, value), requiresSmtpUtf8 });
}

const WEEKDAYS = Object.freeze(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);
const MONTHS = Object.freeze(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]);

function two(value: number): string {
  return value.toString().padStart(2, "0");
}

/** Deterministic RFC 5322 Date body for UTC or an explicit east-of-UTC offset in minutes. */
export function formatDateValue(date: Date, timezone: "utc" | number): string {
  const epoch = date.getTime();
  if (!Number.isFinite(epoch)) throw new TypeError("Date header requires a valid Date");
  const offset = timezone === "utc" ? 0 : timezone;
  if (!Number.isInteger(offset) || offset < -1439 || offset > 1439) {
    throw new TypeError("Date timezone offset must be an integer from -1439 to 1439 minutes");
  }
  const local = new Date(epoch + offset * 60_000);
  const year = local.getUTCFullYear();
  if (year < 1900 || year > 9999) throw new TypeError("Date year must be four digits and at least 1900");
  const sign = offset < 0 ? "-" : "+";
  const absolute = Math.abs(offset);
  return `${WEEKDAYS[local.getUTCDay()]}, ${two(local.getUTCDate())} ${MONTHS[local.getUTCMonth()]} ${year} ` +
    `${two(local.getUTCHours())}:${two(local.getUTCMinutes())}:${two(local.getUTCSeconds())} ` +
    `${sign}${two(Math.floor(absolute / 60))}${two(absolute % 60)}`;
}

function atomic(field: string, value: string): Uint8Array {
  return writeHeader(field, formatStructuredTokenList([value]));
}

function listValue(field: string, value: string): Uint8Array {
  return atomic(field, `<${value}>`);
}

function listHeaders(list: ListHeaders | undefined): Uint8Array[] | WholeMessageBlocker {
  if (list === undefined) return [];
  if (list.post === false) {
    return Object.freeze({ kind: "listPostFalse" as const, authority: "AUTHORITY-GAP-002" as const });
  }
  const output: Uint8Array[] = [];
  const unsubscribe = list.unsubscribe;
  if (unsubscribe !== undefined && (unsubscribe.url !== undefined || unsubscribe.mailto !== undefined)) {
    const values: string[] = [];
    if (unsubscribe.url !== undefined) values.push(`<${unsubscribe.url}>`);
    if (unsubscribe.mailto !== undefined) {
      values.push(`<${/^mailto:/iu.test(unsubscribe.mailto) ? unsubscribe.mailto : `mailto:${unsubscribe.mailto}`}>`);
    }
    const pieces = values.map((value, index) => part(
      index === 0 ? value : value,
      index === 0 ? undefined : boundary("optional"),
    ));
    for (let index = 0; index < pieces.length - 1; index += 1) {
      pieces[index] = part(`${pieces[index]?.text ?? ""},`, pieces[index]?.boundaryBefore);
    }
    output.push(writeHeader(
      "List-Unsubscribe",
      formatted("structured-token-list", values, pieces),
    ));
    if (unsubscribe.oneClick === true) {
      output.push(atomic("List-Unsubscribe-Post", "List-Unsubscribe=One-Click"));
    }
  }
  if (list.id !== undefined) output.push(listValue("List-ID", list.id));
  if (list.help !== undefined) output.push(listValue("List-Help", list.help));
  if (list.subscribe !== undefined) output.push(listValue("List-Subscribe", list.subscribe));
  if (typeof list.post === "string") output.push(listValue("List-Post", list.post));
  if (list.owner !== undefined) output.push(listValue("List-Owner", list.owner));
  if (list.archive !== undefined) output.push(listValue("List-Archive", list.archive));
  return output;
}

function customHeaderBytes(
  headers: readonly NormalizedWholeCustomHeader[],
  timezone: "utc" | number,
): Uint8Array[] {
  const output: Uint8Array[] = [];
  for (const header of headers) {
    if (RESERVED_CUSTOM_HEADERS.has(header.name.toLowerCase())) {
      throw new ReservedHeaderError(header.name);
    }
    switch (header.value.kind) {
      case "unstructured":
        for (const value of header.value.values) {
          output.push(writeHeader(header.name, formatUnstructuredHeader(value)));
        }
        break;
      case "number":
        if (!Number.isFinite(header.value.value)) throw new TypeError(`${header.name} number must be finite`);
        output.push(writeHeader(header.name, formatUnstructuredHeader(String(header.value.value))));
        break;
      case "date":
        output.push(atomic(header.name, formatDateValue(new Date(header.value.epochMilliseconds), timezone)));
        break;
      case "messageIds":
        for (const value of header.value.values) output.push(atomic(header.name, messageIdToken(value)));
        break;
      default: {
        const exhaustive: never = header.value;
        throw new TypeError(`Unknown normalized custom-header value ${String(exhaustive)}`);
      }
    }
  }
  return output;
}

function priorityHeaders(priority: WholeMessageInput["priority"]): Uint8Array[] {
  if (priority === undefined || priority === "normal") return [];
  if (priority === "high") {
    return [atomic("X-Priority", "1"), atomic("Importance", "High"), atomic("Priority", "urgent")];
  }
  if (priority === "low") {
    return [atomic("X-Priority", "5"), atomic("Importance", "Low"), atomic("Priority", "non-urgent")];
  }
  throw new TypeError("priority must be high, normal or low");
}

function requirementUnion(
  input: WholeMessageInput,
  addressRequiresSmtpUtf8: boolean,
): readonly Capability[] {
  const required = new Set<Capability>([...(input.requirements ?? []), ...(
    input.mime.status === "success" ? input.mime.requires : []
  )]);
  if (addressRequiresSmtpUtf8) required.add("smtpUtf8");
  if ((input.bcc?.length ?? 0) > 0) required.add("bccWithoutHeader");
  return Object.freeze(CAPABILITY_ORDER.filter((capability) => required.has(capability)));
}

function frozenResult(
  canonicalBytes: Uint8Array,
  input: WholeMessageInput,
  mime: MimeAssemblySuccess,
  requires: readonly Capability[],
): WholeMessageSuccess {
  const stored = canonicalBytes.slice();
  const result = {
    status: "success" as const,
    get bytes(): Uint8Array { return stored.slice(); },
    structure: mime.structure,
    requires,
    size: stored.byteLength,
    projection: input.projection,
    messageId: input.messageId,
  };
  return Object.freeze(result);
}

/**
 * Assemble exact RFC 5322 bytes from an explicit, already-normalized model.
 *
 * This kernel has no defaults, clock, ID generator, source reader or public Message dependency.
 */
export function serializeWholeMessage(input: WholeMessageInput): WholeMessageResult {
  if (input.timezone === "local") {
    return Object.freeze({
      status: "blocked" as const,
      blocker: Object.freeze({ kind: "localTimezone" as const, authority: "CONTRADICTION-006" as const }),
    });
  }
  if (input.mime.status === "blocked") {
    return Object.freeze({ status: "blocked" as const, blocker: input.mime.blocker });
  }
  const renderedList = listHeaders(input.list);
  if (!Array.isArray(renderedList)) {
    return Object.freeze({ status: "blocked" as const, blocker: renderedList });
  }

  const allowQuoted = input.allowQuotedLocalPart === true;
  const headers: Uint8Array[] = [];
  let requiresSmtpUtf8 = false;
  headers.push(atomic("Date", formatDateValue(input.date, input.timezone)));

  const addMailboxes = (field: string, mailboxes: readonly HeaderMailbox[]): void => {
    const rendered = formatMailboxHeader(field, mailboxes, allowQuoted);
    headers.push(rendered.bytes);
    requiresSmtpUtf8 ||= rendered.requiresSmtpUtf8;
  };

  addMailboxes("From", [input.from]);
  if (input.sender !== undefined) addMailboxes("Sender", [input.sender]);
  if ((input.replyTo?.length ?? 0) > 0) addMailboxes("Reply-To", input.replyTo ?? []);
  if ((input.to?.length ?? 0) > 0) addMailboxes("To", input.to ?? []);
  else if (input.undisclosedRecipients === true) headers.push(atomic("To", "undisclosed-recipients:;"));
  if ((input.cc?.length ?? 0) > 0) addMailboxes("Cc", input.cc ?? []);
  if (input.projection === "archival" && (input.bcc?.length ?? 0) > 0) {
    addMailboxes("Bcc", input.bcc ?? []);
  } else {
    // Bcc never enters transmitted bytes, but its address semantics still affect SMTPUTF8.
    for (const mailbox of input.bcc ?? []) {
      requiresSmtpUtf8 ||= emittedAddrSpec(mailbox, allowQuoted).requiresSmtpUtf8;
    }
  }

  headers.push(atomic("Message-ID", messageIdToken(input.messageId)));
  if (input.inReplyTo !== undefined) headers.push(atomic("In-Reply-To", messageIdToken(input.inReplyTo)));
  if ((input.references?.length ?? 0) > 0) {
    headers.push(writeHeader(
      "References",
      formatStructuredTokenList((input.references ?? []).map(messageIdToken)),
    ));
  }
  if (input.subject !== undefined) headers.push(writeHeader("Subject", formatUnstructuredHeader(input.subject)));

  const mime = input.mime;
  const root = splitMimeRoot(mime);
  headers.push(atomic("MIME-Version", "1.0"), root.headerBytes);
  headers.push(...renderedList);
  if (input.autoSubmitted !== undefined) {
    if (!(["auto-generated", "auto-replied", "auto-notified"] as const).includes(input.autoSubmitted)) {
      throw new TypeError("autoSubmitted has an unsupported value");
    }
    headers.push(atomic("Auto-Submitted", input.autoSubmitted));
  }
  headers.push(...priorityHeaders(input.priority));
  headers.push(...customHeaderBytes(input.customHeaders ?? [], input.timezone));

  const bytes = concat([...headers, CRLF, root.bodyBytes]);
  return frozenResult(bytes, input, mime, requirementUnion(input, requiresSmtpUtf8));
}
