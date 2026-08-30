import type { ContentId } from "../address.js";
import type { CalendarPart } from "../content.js";
import { contentId } from "../content-id.js";
import { assertExactKeys, assertHeaderSafe, expectRecord } from "./safety.js";

const MEDIA_TOKEN = "[A-Za-z0-9!#$%&'*+.^_`{|}~-]+";
const MEDIA_TYPE = new RegExp(`^${MEDIA_TOKEN}/${MEDIA_TOKEN}$`);
const CALENDAR_METHODS = new Set([
  "REQUEST", "REPLY", "CANCEL", "PUBLISH", "COUNTER", "DECLINECOUNTER",
]);

export type NormalizedSource =
  | { readonly kind: "bytes"; readonly bytes: Uint8Array }
  | { readonly kind: "text"; readonly text: string; readonly charset: "utf-8" }
  | { readonly kind: "file"; readonly file: string }
  | { readonly kind: "stream"; readonly stream: () => ReadableStream<Uint8Array>; readonly size?: number };

export type NormalizedAttachment = {
  readonly source: NormalizedSource;
  readonly filename?: string;
  readonly mediaType?: string;
  readonly disposition: "attachment" | "inline";
  readonly description?: string;
};

export type NormalizedInlineResource = {
  readonly source: NormalizedSource;
  readonly cid: ContentId;
  readonly mediaType?: string;
  readonly filename?: string;
};

export type NormalizedCalendarPart = {
  readonly method: CalendarPart["method"];
  readonly content: string;
  readonly filename: string;
  readonly attachCopy: boolean;
};

function safeOptionalString(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new TypeError(`${field} must be a string`);
  assertHeaderSafe(value, field);
  return value;
}

export function validateMediaType(value: unknown, field = "mediaType"): string {
  if (typeof value !== "string") throw new TypeError(`${field} must be a string`);
  assertHeaderSafe(value, field);
  if (!MEDIA_TYPE.test(value)) {
    throw new TypeError(`${field} must be a bare type/subtype with no parameters`);
  }
  return value;
}

export function normalizeSource(input: unknown): NormalizedSource {
  const source = expectRecord(input, "source");
  const variants = ["bytes", "text", "file", "stream"].filter((key) =>
    Object.prototype.hasOwnProperty.call(source, key),
  );
  if (variants.length !== 1) {
    throw new TypeError("source must contain exactly one of bytes, text, file, or stream");
  }

  switch (variants[0]) {
    case "bytes": {
      assertExactKeys(source, ["bytes"], "source.bytes");
      if (!(source["bytes"] instanceof Uint8Array)) throw new TypeError("source.bytes must be Uint8Array");
      const stable = source["bytes"].slice();
      return Object.freeze({
        kind: "bytes" as const,
        get bytes(): Uint8Array {
          return stable.slice();
        },
      });
    }
    case "text": {
      assertExactKeys(source, ["text", "charset"], "source.text");
      if (typeof source["text"] !== "string") throw new TypeError("source.text must be a string");
      if (source["charset"] !== undefined && source["charset"] !== "utf-8") {
        throw new TypeError('source.text charset must be "utf-8"');
      }
      return Object.freeze({ kind: "text", text: source["text"], charset: "utf-8" });
    }
    case "file": {
      assertExactKeys(source, ["file"], "source.file");
      if (typeof source["file"] !== "string") throw new TypeError("source.file must be a string");
      return Object.freeze({ kind: "file", file: source["file"] });
    }
    case "stream": {
      assertExactKeys(source, ["stream", "size"], "source.stream");
      if (typeof source["stream"] !== "function") throw new TypeError("source.stream must be a factory function");
      if (
        source["size"] !== undefined &&
        (typeof source["size"] !== "number" || !Number.isFinite(source["size"]) ||
          !Number.isInteger(source["size"]) || source["size"] < 0)
      ) {
        throw new TypeError("source.stream size must be a non-negative finite integer");
      }
      const stream = source["stream"] as () => ReadableStream<Uint8Array>;
      return Object.freeze({
        kind: "stream",
        stream,
        ...(source["size"] === undefined ? {} : { size: source["size"] }),
      });
    }
    default:
      throw new TypeError("Unknown source variant");
  }
}

export function normalizeAttachment(input: unknown): NormalizedAttachment {
  const attachment = expectRecord(input, "attachment");
  assertExactKeys(
    attachment,
    ["source", "filename", "mediaType", "disposition", "description"],
    "attachment",
  );
  if (!("source" in attachment)) throw new TypeError("attachment.source is required");
  const source = normalizeSource(attachment["source"]);
  const filename = safeOptionalString(attachment["filename"], "attachment.filename");
  const mediaType = attachment["mediaType"] === undefined
    ? undefined
    : validateMediaType(attachment["mediaType"], "attachment.mediaType");
  if (
    attachment["disposition"] !== undefined &&
    attachment["disposition"] !== "attachment" &&
    attachment["disposition"] !== "inline"
  ) {
    throw new TypeError('attachment.disposition must be "attachment" or "inline"');
  }
  const description = safeOptionalString(attachment["description"], "attachment.description");

  return Object.freeze({
    source,
    ...(filename === undefined ? {} : { filename }),
    ...(mediaType === undefined ? {} : { mediaType }),
    disposition: attachment["disposition"] ?? "attachment",
    ...(description === undefined ? {} : { description }),
  });
}

export function normalizeInlineResource(input: unknown): NormalizedInlineResource {
  const inline = expectRecord(input, "inline resource");
  assertExactKeys(inline, ["source", "cid", "mediaType", "filename"], "inline resource");
  if (!("source" in inline)) throw new TypeError("inline resource.source is required");
  if (typeof inline["cid"] !== "string") throw new TypeError("inline resource.cid is required");
  const source = normalizeSource(inline["source"]);
  const cid = contentId(inline["cid"]);
  const mediaType = inline["mediaType"] === undefined
    ? undefined
    : validateMediaType(inline["mediaType"], "inline resource.mediaType");
  const filename = safeOptionalString(inline["filename"], "inline resource.filename");

  return Object.freeze({
    source,
    cid,
    ...(mediaType === undefined ? {} : { mediaType }),
    ...(filename === undefined ? {} : { filename }),
  });
}

export function normalizeCalendarPart(input: unknown): NormalizedCalendarPart {
  const calendar = expectRecord(input, "calendar");
  assertExactKeys(calendar, ["method", "content", "filename", "attachCopy"], "calendar");
  if (typeof calendar["method"] !== "string" || !CALENDAR_METHODS.has(calendar["method"])) {
    throw new TypeError("calendar.method is not one of the frozen v1 methods");
  }
  if (typeof calendar["content"] !== "string") throw new TypeError("calendar.content must be a string");
  const filename = safeOptionalString(calendar["filename"], "calendar.filename") ?? "invite.ics";
  if (calendar["attachCopy"] !== undefined && typeof calendar["attachCopy"] !== "boolean") {
    throw new TypeError("calendar.attachCopy must be a boolean");
  }

  return Object.freeze({
    method: calendar["method"] as CalendarPart["method"],
    content: calendar["content"],
    filename,
    attachCopy: calendar["attachCopy"] ?? true,
  });
}
