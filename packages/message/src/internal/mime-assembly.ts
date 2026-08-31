import type { ContentId } from "../address.js";
import type { Capability } from "../capability.js";
import { contentId } from "../content-id.js";
import { BoundaryCollisionError, EmptyMessageError, OrphanedInlineError } from "../errors.js";
import type { MimeNode } from "../serialization.js";
import type {
  NormalizedAttachment,
  NormalizedCalendarPart,
  NormalizedInlineResource,
  NormalizedSource,
} from "./content-validation.js";
import { validateMediaType } from "./content-validation.js";
import {
  formatStructuredTokenList,
  formatUnstructuredHeader,
  writeHeader,
} from "./header-writer.js";
import {
  encodeBinaryLeaf,
  encodeTextLeaf,
  type EncodedLeaf,
} from "./transfer-encoding.js";

const ENCODER = new TextEncoder();
const BOUNDARY = /^[0-9A-Za-z'()+_,\-.\/:=? ]{1,70}$/;
const SAFE_ASCII_FILENAME = /^[A-Za-z0-9._-]+$/;
const CALENDAR_METHODS = new Set([
  "REQUEST", "REPLY", "CANCEL", "PUBLISH", "COUNTER", "DECLINECOUNTER",
]);

export type MimeBoundaryProvider = {
  newBoundary(path: readonly number[]): string;
};

export type MimeAssemblyInput = {
  readonly text?: string;
  readonly html?: string;
  readonly calendar?: NormalizedCalendarPart;
  readonly inline?: readonly NormalizedInlineResource[];
  readonly attachments?: readonly NormalizedAttachment[];
  readonly transferEncoding?: "sevenBitSafe" | "preferEightBit";
  readonly boundaryProvider: MimeBoundaryProvider;
};

export type MimeLeafRole = "text" | "html" | "calendar" | "inline" | "attachment";

export type DerivedMimeLeaf = {
  readonly kind: "leaf";
  readonly role: MimeLeafRole;
  readonly contentType?: string;
  readonly text?: string;
  readonly source?: NormalizedSource;
  readonly disposition?: "attachment" | "inline";
  readonly cid?: ContentId;
  readonly filename?: string;
  readonly description?: string;
};

export type DerivedMimeMultipart = {
  readonly kind: "multipart";
  readonly subtype: "alternative" | "related" | "mixed";
  readonly children: readonly DerivedMimePart[];
};

export type DerivedMimePart = DerivedMimeLeaf | DerivedMimeMultipart;

export type MimeTreeShape = {
  readonly kind: "leaf" | "multipart";
  readonly label: string;
  readonly children?: readonly MimeTreeShape[];
};

export type MimeAssemblyBlocker =
  | { readonly kind: "calendarTree"; readonly authority: "CONTRADICTION-005" }
  | { readonly kind: "mediaTypeAuthorityGap"; readonly authority: "AUTHORITY-GAP-001" }
  | { readonly kind: "filenamePolicy"; readonly authority: "CONTRADICTION-002" | "CORPUS-AMBIGUITY-004" }
  | { readonly kind: "sourceIo"; readonly sourceKind: "file" | "stream" };

export type MimeDerivationResult =
  | { readonly status: "ready"; readonly root: DerivedMimePart; readonly shape: MimeTreeShape }
  | { readonly status: "blocked"; readonly blocker: MimeAssemblyBlocker };

export type MimeAssemblySuccess = {
  readonly status: "success";
  readonly bytes: Uint8Array;
  readonly structure: MimeNode;
  readonly requires: readonly Capability[];
  /** Exact for current in-memory sources; future unknown-length source results may omit it. */
  readonly size?: number;
};

export type MimeAssemblyResult =
  | MimeAssemblySuccess
  | {
    readonly status: "blocked";
    readonly blocker: MimeAssemblyBlocker;
    readonly shape?: MimeTreeShape;
  };

type SerializedEntity = {
  readonly bytes: Uint8Array;
  readonly structure: MimeNode;
  readonly requires: readonly Capability[];
};

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const length = parts.reduce((total, part) => total + part.byteLength, 0);
  const output = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function ascii(input: string): Uint8Array {
  return ENCODER.encode(input);
}

function atomicHeader(field: string, value: string): Uint8Array {
  return writeHeader(field, formatStructuredTokenList([value]));
}

function structuredHeader(field: string, tokens: readonly string[]): Uint8Array {
  return writeHeader(field, formatStructuredTokenList(tokens));
}

function freezeShape(part: DerivedMimePart): MimeTreeShape {
  if (part.kind === "leaf") {
    return Object.freeze({ kind: "leaf" as const, label: part.contentType ?? part.role });
  }
  return Object.freeze({
    kind: "multipart" as const,
    label: `multipart/${part.subtype}`,
    children: Object.freeze(part.children.map(freezeShape)),
  });
}

function leaf(input: Omit<DerivedMimeLeaf, "kind">): DerivedMimeLeaf {
  return Object.freeze({ kind: "leaf" as const, ...input });
}

/** Collapse empty and one-child composite levels recursively before any byte emission. */
export function collapseMimeLevel(
  subtype: DerivedMimeMultipart["subtype"],
  children: readonly (DerivedMimePart | undefined)[],
): DerivedMimePart | undefined {
  const present = children.filter((child): child is DerivedMimePart => child !== undefined);
  if (present.length === 0) return undefined;
  if (present.length === 1) return present[0];
  return Object.freeze({
    kind: "multipart" as const,
    subtype,
    children: Object.freeze([...present]),
  });
}

function inlineLeaf(resource: NormalizedInlineResource): DerivedMimeLeaf {
  return leaf({
    role: "inline",
    ...(resource.mediaType === undefined ? {} : { contentType: resource.mediaType }),
    source: resource.source,
    disposition: "inline",
    cid: resource.cid,
    ...(resource.filename === undefined ? {} : { filename: resource.filename }),
  });
}

function attachmentLeaf(attachment: NormalizedAttachment): DerivedMimeLeaf {
  return leaf({
    role: "attachment",
    ...(attachment.mediaType === undefined ? {} : { contentType: attachment.mediaType }),
    source: attachment.source,
    disposition: attachment.disposition,
    ...(attachment.filename === undefined ? {} : { filename: attachment.filename }),
    ...(attachment.description === undefined ? {} : { description: attachment.description }),
  });
}

/**
 * Derive the frozen §7.2 tree for every unblocked content shape.
 *
 * Calendar placement deliberately stops at CONTRADICTION-005. The calendar leaf formatter below
 * remains independently testable, but this function will not choose between alternative-only and
 * an outer mixed attach-copy tree.
 */
export function deriveMimeTree(input: MimeAssemblyInput): MimeDerivationResult {
  if (input.calendar !== undefined) {
    return Object.freeze({
      status: "blocked" as const,
      blocker: Object.freeze({ kind: "calendarTree" as const, authority: "CONTRADICTION-005" as const }),
    });
  }

  const inline = Object.freeze([...(input.inline ?? [])]);
  const attachments = Object.freeze([...(input.attachments ?? [])]);
  if (inline.length > 0 && input.html === undefined) throw new OrphanedInlineError();

  const text = input.text === undefined
    ? undefined
    : leaf({ role: "text", contentType: "text/plain", text: input.text });
  const html = input.html === undefined
    ? undefined
    : leaf({ role: "html", contentType: "text/html", text: input.html });
  const related = html === undefined
    ? undefined
    : collapseMimeLevel("related", [html, ...inline.map(inlineLeaf)]);
  const body = collapseMimeLevel("alternative", [text, related]);
  const root = collapseMimeLevel("mixed", [body, ...attachments.map(attachmentLeaf)]);
  if (root === undefined) throw new EmptyMessageError();

  return Object.freeze({ status: "ready" as const, root, shape: freezeShape(root) });
}

function sourceBlocker(part: DerivedMimePart): MimeAssemblyBlocker | undefined {
  if (part.kind === "multipart") {
    for (const child of part.children) {
      const blocked = sourceBlocker(child);
      if (blocked !== undefined) return blocked;
    }
    return undefined;
  }
  if (part.role !== "attachment" && part.role !== "inline") return undefined;
  if (part.contentType === undefined) {
    return Object.freeze({
      kind: "mediaTypeAuthorityGap" as const,
      authority: "AUTHORITY-GAP-001" as const,
    });
  }
  if (part.filename !== undefined && !isSettledAsciiFilename(part.filename) && !/[\u0000-\u001f\u007f]/u.test(part.filename)) {
    const dot = part.filename.lastIndexOf(".");
    const base = dot > 0 ? part.filename.slice(0, dot) : part.filename;
    return Object.freeze({
      kind: "filenamePolicy" as const,
      authority: SAFE_ASCII_FILENAME.test(part.filename) && base.length > 64
        ? "CORPUS-AMBIGUITY-004" as const
        : "CONTRADICTION-002" as const,
    });
  }
  if (part.source?.kind === "file" || part.source?.kind === "stream") {
    return Object.freeze({ kind: "sourceIo" as const, sourceKind: part.source.kind });
  }
  return undefined;
}

function isSettledAsciiFilename(filename: string): boolean {
  if (!SAFE_ASCII_FILENAME.test(filename)) return false;
  const dot = filename.lastIndexOf(".");
  const base = dot > 0 ? filename.slice(0, dot) : filename;
  const extension = dot > 0 ? filename.slice(dot + 1) : "";
  return base.length > 0 && base.length <= 64 && extension.length <= 10;
}

function contentTypeTokens(
  mediaType: string,
  options: {
    readonly charset?: boolean;
    readonly boundary?: string;
    readonly relatedRoot?: boolean;
    readonly method?: string;
    readonly filename?: string;
  } = {},
): readonly string[] {
  const parameters: string[] = [];
  if (options.method !== undefined) parameters.push(`method=${options.method}`);
  if (options.charset === true) parameters.push("charset=UTF-8");
  if (options.boundary !== undefined) parameters.push(`boundary="${options.boundary}"`);
  if (options.relatedRoot === true) parameters.push('type="text/html"');
  if (options.filename !== undefined) parameters.push(`name="${options.filename}"`);
  if (parameters.length === 0) return Object.freeze([mediaType]);
  return Object.freeze([
    `${mediaType};`,
    ...parameters.map((parameter, index) => index === parameters.length - 1 ? parameter : `${parameter};`),
  ]);
}

function frozenNode(input: {
  readonly contentType: string;
  readonly disposition?: "attachment" | "inline";
  readonly cid?: ContentId;
  readonly filename?: string;
  readonly encoding: string;
  readonly children?: readonly MimeNode[];
}): MimeNode {
  return Object.freeze({
    contentType: input.contentType,
    ...(input.disposition === undefined ? {} : { disposition: input.disposition }),
    ...(input.cid === undefined ? {} : { cid: input.cid }),
    ...(input.filename === undefined ? {} : { filename: input.filename }),
    encoding: input.encoding,
    ...(input.children === undefined ? {} : { children: Object.freeze([...input.children]) }),
  });
}

function requirementUnion(children: readonly SerializedEntity[]): readonly Capability[] {
  const required: Capability[] = [];
  for (const capability of ["eightBitMime"] as const) {
    if (children.some((child) => child.requires.includes(capability))) required.push(capability);
  }
  return Object.freeze(required);
}

function textEntity(
  contentType: string,
  body: string,
  preference: "sevenBitSafe" | "preferEightBit",
  options: { readonly method?: string } = {},
): SerializedEntity {
  const encoded = encodeTextLeaf(body, preference);
  const renderedType = contentTypeTokens(contentType, {
    charset: true,
    ...(options.method === undefined ? {} : { method: options.method }),
  });
  // All caller-controlled material reaches the final writer before any bytes can be returned.
  const typeHeader = structuredHeader("Content-Type", renderedType);
  validateMediaType(contentType, "MIME content type");
  if (options.method !== undefined && !CALENDAR_METHODS.has(options.method)) {
    throw new TypeError("calendar.method is not one of the frozen v1 methods");
  }
  const bytes = concat([
    typeHeader,
    atomicHeader("Content-Transfer-Encoding", encoded.encoding),
    ascii("\r\n"),
    encoded.bytes,
  ]);
  return Object.freeze({
    bytes,
    structure: frozenNode({ contentType, encoding: encoded.encoding }),
    requires: encoded.requires,
  });
}

function sourceBytes(source: NormalizedSource): Uint8Array {
  if (source.kind === "bytes") return source.bytes;
  if (source.kind === "text") return ENCODER.encode(source.text);
  throw new TypeError(`MIME source ${source.kind} requires a later source-consumption milestone`);
}

function resourceEncoding(
  source: NormalizedSource,
  contentType: string,
  preference: "sevenBitSafe" | "preferEightBit",
): EncodedLeaf {
  if (source.kind === "text" && contentType.toLowerCase().startsWith("text/")) {
    return encodeTextLeaf(source.text, preference);
  }
  return encodeBinaryLeaf(sourceBytes(source));
}

function resourceEntity(
  part: DerivedMimeLeaf,
  preference: "sevenBitSafe" | "preferEightBit",
): SerializedEntity {
  if (part.contentType === undefined || part.source === undefined || part.disposition === undefined) {
    throw new TypeError("Attachment and inline leaves require content type, source, and disposition");
  }
  const textual = part.source.kind === "text" && part.contentType.toLowerCase().startsWith("text/");
  const renderedType = contentTypeTokens(part.contentType, {
    ...(textual ? { charset: true } : {}),
    ...(part.filename === undefined ? {} : { filename: part.filename }),
  });
  const renderedDisposition = part.filename === undefined
    ? Object.freeze([part.disposition])
    : Object.freeze([`${part.disposition};`, `filename="${part.filename}"`]);
  const encoded = resourceEncoding(part.source, part.contentType, preference);

  const headers: Uint8Array[] = [
    structuredHeader("Content-Type", renderedType),
    atomicHeader("Content-Transfer-Encoding", encoded.encoding),
    structuredHeader("Content-Disposition", renderedDisposition),
  ];
  validateMediaType(part.contentType, "MIME content type");
  if (part.cid !== undefined) {
    const rendered = `<${String(part.cid)}>`;
    headers.push(atomicHeader("Content-ID", rendered));
    contentId(String(part.cid));
  }
  if (part.description !== undefined) {
    headers.push(writeHeader("Content-Description", formatUnstructuredHeader(part.description)));
  }
  headers.push(ascii("\r\n"), encoded.bytes);

  return Object.freeze({
    bytes: concat(headers),
    structure: frozenNode({
      contentType: part.contentType,
      disposition: part.disposition,
      ...(part.cid === undefined ? {} : { cid: part.cid }),
      ...(part.filename === undefined ? {} : { filename: part.filename }),
      encoding: encoded.encoding,
    }),
    requires: encoded.requires,
  });
}

/** Format a calendar leaf without selecting its blocked final tree position. */
export function serializeCalendarLeaf(
  calendar: NormalizedCalendarPart,
  preference: "sevenBitSafe" | "preferEightBit" = "sevenBitSafe",
): MimeAssemblySuccess {
  const entity = textEntity("text/calendar", calendar.content, preference, { method: calendar.method });
  return Object.freeze({
    status: "success" as const,
    bytes: entity.bytes,
    structure: entity.structure,
    requires: entity.requires,
    size: entity.bytes.byteLength,
  });
}

function validateBoundary(boundary: unknown): string {
  if (typeof boundary !== "string" || !BOUNDARY.test(boundary) || boundary.endsWith(" ")) {
    throw new TypeError("MIME boundary must be 1-70 RFC bchars and may not end in space");
  }
  return boundary;
}

function startsWithAt(input: Uint8Array, marker: Uint8Array, offset: number): boolean {
  if (offset + marker.byteLength > input.byteLength) return false;
  for (let index = 0; index < marker.byteLength; index += 1) {
    if (input[offset + index] !== marker[index]) return false;
  }
  return true;
}

function collides(boundary: string, child: Uint8Array): boolean {
  const marker = ascii(`--${boundary}`);
  for (let offset = 0; offset < child.byteLength; offset += 1) {
    const lineStart = offset === 0 || (child[offset - 2] === 0x0d && child[offset - 1] === 0x0a);
    if (lineStart && startsWithAt(child, marker, offset)) return true;
  }
  return false;
}

function allocateBoundary(
  provider: MimeBoundaryProvider,
  path: readonly number[],
  allocated: Set<string>,
): string {
  const boundary = validateBoundary(provider.newBoundary(Object.freeze([...path])));
  if (allocated.has(boundary)) throw new BoundaryCollisionError(boundary);
  allocated.add(boundary);
  return boundary;
}

function serializePart(
  part: DerivedMimePart,
  path: readonly number[],
  provider: MimeBoundaryProvider,
  allocated: Set<string>,
  preference: "sevenBitSafe" | "preferEightBit",
): SerializedEntity {
  if (part.kind === "leaf") {
    if ((part.role === "text" || part.role === "html") && part.contentType !== undefined && part.text !== undefined) {
      return textEntity(part.contentType, part.text, preference);
    }
    return resourceEntity(part, preference);
  }

  // Allocation is deliberately pre-order: parent before children, exactly once per multipart.
  const boundary = allocateBoundary(provider, path, allocated);
  const children = part.children.map((child, index) =>
    serializePart(child, Object.freeze([...path, index]), provider, allocated, preference));
  for (const child of children) {
    if (collides(boundary, child.bytes)) throw new BoundaryCollisionError(boundary);
  }

  const mediaType = `multipart/${part.subtype}`;
  const headerValue = contentTypeTokens(mediaType, {
    boundary,
    relatedRoot: part.subtype === "related",
  });
  const body: Uint8Array[] = [];
  for (const child of children) body.push(ascii(`--${boundary}\r\n`), child.bytes);
  body.push(ascii(`--${boundary}--\r\n`));

  const bytes = concat([
    structuredHeader("Content-Type", headerValue),
    atomicHeader("Content-Transfer-Encoding", "7bit"),
    ascii("\r\n"),
    ...body,
  ]);
  return Object.freeze({
    bytes,
    structure: frozenNode({
      contentType: mediaType,
      encoding: "7bit",
      children: children.map((child) => child.structure),
    }),
    requires: requirementUnion(children),
  });
}

/** Assemble a complete MIME entity fragment, not a whole RFC 5322 message. */
export function assembleMime(input: MimeAssemblyInput): MimeAssemblyResult {
  const derived = deriveMimeTree(input);
  if (derived.status === "blocked") return derived;
  const blocked = sourceBlocker(derived.root);
  if (blocked !== undefined) {
    return Object.freeze({ status: "blocked" as const, blocker: blocked, shape: derived.shape });
  }
  const entity = serializePart(
    derived.root,
    Object.freeze([]),
    input.boundaryProvider,
    new Set<string>(),
    input.transferEncoding ?? "sevenBitSafe",
  );
  return Object.freeze({
    status: "success" as const,
    bytes: entity.bytes,
    structure: entity.structure,
    requires: entity.requires,
    size: entity.bytes.byteLength,
  });
}
