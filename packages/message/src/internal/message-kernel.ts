import type { HeaderMailbox } from "../address.js";
import type { Warning } from "../message.js";
import { EmptyMessageError, OrphanedInlineError } from "../errors.js";
import {
  assertNoAddressInjection,
  readHeaderMailbox,
  type AddressParserOptions,
} from "./address-parser.js";
import {
  normalizeAttachment,
  normalizeCalendarPart,
  normalizeInlineResource,
  type NormalizedAttachment,
  type NormalizedCalendarPart,
  type NormalizedInlineResource,
} from "./content-validation.js";
import {
  normalizeCustomHeaders,
  validateUnstructuredHeaderValue,
  type NormalizedCustomHeader,
} from "./header-validation.js";
import { isHttpsUrl, normalizeListHeaders, type NormalizedListHeaders } from "./list-validation.js";
import { assertExactKeys, expectRecord } from "./safety.js";

export type NormalizedMessageKernel = {
  readonly from: HeaderMailbox;
  readonly sender?: HeaderMailbox;
  readonly replyTo: readonly HeaderMailbox[];
  readonly to: readonly HeaderMailbox[];
  readonly cc: readonly HeaderMailbox[];
  readonly bcc: readonly HeaderMailbox[];
  readonly subject?: string;
  readonly text?: string;
  readonly html?: string;
  readonly calendar?: NormalizedCalendarPart;
  readonly attachments: readonly NormalizedAttachment[];
  readonly inline: readonly NormalizedInlineResource[];
  readonly headers: readonly NormalizedCustomHeader[];
  readonly list?: NormalizedListHeaders;
  readonly warnings: readonly Warning[];
  readonly allowQuotedLocalPart: boolean;
};

export type BodyShape = {
  readonly hasText: boolean;
  readonly hasHtml: boolean;
  readonly hasCalendar: boolean;
  readonly hasAttachments: boolean;
};

function normalizeMailboxInput(value: unknown, options: AddressParserOptions, field: string): HeaderMailbox {
  if (typeof value === "string") return readHeaderMailbox(value, options);
  const mailbox = expectRecord(value, field);
  assertExactKeys(mailbox, ["address", "name"], field);
  if (typeof mailbox["address"] !== "string") throw new TypeError(`${field}.address must be a string`);
  const normalized = readHeaderMailbox(mailbox["address"], options);
  if (mailbox["name"] === undefined) return normalized;
  if (typeof mailbox["name"] !== "string") throw new TypeError(`${field}.name must be a string`);
  assertNoAddressInjection(mailbox["name"]);
  return Object.freeze({ address: normalized.address, name: mailbox["name"] });
}

function normalizeMailboxList(
  value: unknown,
  options: AddressParserOptions,
  field: string,
): readonly HeaderMailbox[] {
  if (value === undefined) return Object.freeze([]);
  const values = Array.isArray(value) ? value : [value];
  return Object.freeze(values.map((mailbox, index) =>
    normalizeMailboxInput(mailbox, options, `${field}[${index}]`),
  ));
}

function optionalBodyString(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new TypeError(`${field} must be a string`);
  return value;
}

function normalizeArray<T>(
  value: unknown,
  field: string,
  normalize: (item: unknown) => T,
): readonly T[] {
  if (value === undefined) return Object.freeze([]);
  if (!Array.isArray(value)) throw new TypeError(`${field} must be an array`);
  return Object.freeze(value.map(normalize));
}

export function validateBodyShape(input: {
  readonly text: string | undefined;
  readonly html: string | undefined;
  readonly calendar: NormalizedCalendarPart | undefined;
  readonly attachments: readonly NormalizedAttachment[];
  readonly inline: readonly NormalizedInlineResource[];
}): BodyShape {
  const hasText = input.text !== undefined;
  const hasHtml = input.html !== undefined;
  const hasCalendar = input.calendar !== undefined;
  const hasAttachments = input.attachments.length > 0;

  if (input.inline.length > 0 && !hasHtml) throw new OrphanedInlineError();
  if (!hasText && !hasHtml && !hasCalendar && !hasAttachments) throw new EmptyMessageError();
  return Object.freeze({ hasText, hasHtml, hasCalendar, hasAttachments });
}

function addressComparisonKey(mailbox: HeaderMailbox): string {
  const separator = mailbox.address.lastIndexOf("@");
  const localPart = mailbox.address.slice(0, separator);
  const domain = mailbox.address.slice(separator + 1).toLowerCase();
  return `${localPart}@${domain}`;
}

function hasDuplicateRecipient(
  to: readonly HeaderMailbox[],
  cc: readonly HeaderMailbox[],
  bcc: readonly HeaderMailbox[],
): boolean {
  const seen = new Set<string>();
  for (const mailbox of [...to, ...cc, ...bcc]) {
    const key = addressComparisonKey(mailbox);
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

function cidReferences(html: string | undefined): ReadonlySet<string> {
  const references = new Set<string>();
  if (html === undefined) return references;
  const pattern = /cid:([^\s"'<>()[\]{}]+)/giu;
  for (const match of html.matchAll(pattern)) {
    const encoded = match[1];
    if (encoded === undefined || encoded.length === 0) continue;
    try {
      references.add(decodeURIComponent(encoded));
    } catch {
      references.add(encoded);
    }
  }
  return references;
}

function warning(code: Warning["code"]): Warning {
  return Object.freeze({ code });
}

export function analyzeContextIndependentWarnings(input: {
  readonly text: string | undefined;
  readonly html: string | undefined;
  readonly calendar: NormalizedCalendarPart | undefined;
  readonly attachments: readonly NormalizedAttachment[];
  readonly inline: readonly NormalizedInlineResource[];
  readonly to: readonly HeaderMailbox[];
  readonly cc: readonly HeaderMailbox[];
  readonly bcc: readonly HeaderMailbox[];
  readonly list: NormalizedListHeaders | undefined;
}): readonly Warning[] {
  const warnings: Warning[] = [];
  const references = cidReferences(input.html);
  const declared = new Set(input.inline.map((resource) => resource.cid as string));

  if (input.html !== undefined && input.text === undefined) warnings.push(warning("htmlWithoutText"));
  if (input.inline.some((resource) => !references.has(resource.cid))) {
    warnings.push(warning("inlineWithoutReference"));
  }
  if ([...references].some((reference) => !declared.has(reference))) {
    warnings.push(warning("referenceWithoutInline"));
  }
  if (hasDuplicateRecipient(input.to, input.cc, input.bcc)) {
    warnings.push(warning("duplicateRecipient"));
  }
  if (input.attachments.some((attachment) => attachment.filename === undefined)) {
    // The supplied authority defines no filename inference rule. Until it does, an absent filename
    // has no authoritative inferable value and therefore meets the frozen warning condition.
    warnings.push(warning("attachmentWithoutFilename"));
  }
  if (input.calendar !== undefined && input.text === undefined) {
    warnings.push(warning("calendarWithoutText"));
  }
  const unsubscribe = input.list?.unsubscribe;
  if (
    unsubscribe?.url !== undefined &&
    isHttpsUrl(unsubscribe.url) &&
    unsubscribe.oneClick !== true
  ) {
    warnings.push(warning("listUnsubscribeWithoutOneClick"));
  }

  return Object.freeze(warnings);
}

/**
 * Context-independent validation/analysis for the future `compose()` implementation.
 *
 * This deliberately does not create a `Message`, mint an ID, infer a media type, use time, inspect
 * bytes, or compute any warning blocked by implementation decisions 0002–0005.
 */
export function validateMessageInputKernel(input: unknown): NormalizedMessageKernel {
  const message = expectRecord(input, "message input");
  if (message["allowQuotedLocalPart"] !== undefined && typeof message["allowQuotedLocalPart"] !== "boolean") {
    throw new TypeError("allowQuotedLocalPart must be a boolean");
  }
  const allowQuotedLocalPart = message["allowQuotedLocalPart"] === true;
  const addressOptions = Object.freeze({ allowQuotedLocalPart });
  if (message["from"] === undefined) throw new TypeError("from is required");
  const from = normalizeMailboxInput(message["from"], addressOptions, "from");
  const sender = message["sender"] === undefined
    ? undefined
    : normalizeMailboxInput(message["sender"], addressOptions, "sender");
  const replyTo = normalizeMailboxList(message["replyTo"], addressOptions, "replyTo");
  const to = normalizeMailboxList(message["to"], addressOptions, "to");
  const cc = normalizeMailboxList(message["cc"], addressOptions, "cc");
  const bcc = normalizeMailboxList(message["bcc"], addressOptions, "bcc");

  const subject = message["subject"] === undefined
    ? undefined
    : validateUnstructuredHeaderValue("subject", message["subject"]);
  const text = optionalBodyString(message["text"], "text");
  const html = optionalBodyString(message["html"], "html");
  const calendar = message["calendar"] === undefined ? undefined : normalizeCalendarPart(message["calendar"]);
  const attachments = normalizeArray(message["attachments"], "attachments", normalizeAttachment);
  const inline = normalizeArray(message["inline"], "inline", normalizeInlineResource);
  const headers = normalizeCustomHeaders(message["headers"]);
  const list = normalizeListHeaders(message["list"]);

  validateBodyShape({ text, html, calendar, attachments, inline });
  const warnings = analyzeContextIndependentWarnings({
    text, html, calendar, attachments, inline, to, cc, bcc, list,
  });

  return Object.freeze({
    from,
    ...(sender === undefined ? {} : { sender }),
    replyTo,
    to,
    cc,
    bcc,
    ...(subject === undefined ? {} : { subject }),
    ...(text === undefined ? {} : { text }),
    ...(html === undefined ? {} : { html }),
    ...(calendar === undefined ? {} : { calendar }),
    attachments,
    inline,
    headers,
    ...(list === undefined ? {} : { list }),
    warnings,
    allowQuotedLocalPart,
  });
}
