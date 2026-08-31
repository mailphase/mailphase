import { HeaderInjectionError, UnfoldableHeaderError } from "../errors.js";
import { encodeWords, needsEncodedWord, type EncodedWordPosition } from "./encoded-word.js";

const ENCODER = new TextEncoder();
const FIELD_NAME = /^[\x21-\x39\x3b-\x7e]+$/;
const SOFT_LIMIT = 78;
const HARD_LIMIT = 998;

export type HeaderBoundary =
  | { readonly kind: "optional"; readonly fws: string }
  | { readonly kind: "required-fold" };

export type HeaderPart = {
  readonly text: string;
  readonly boundaryBefore?: HeaderBoundary;
};

export type FormattedHeaderValue = {
  readonly mode: "unstructured" | "structured-token-list";
  readonly source: readonly string[];
  readonly parts: readonly HeaderPart[];
};

function byteLength(value: string): number {
  return ENCODER.encode(value).byteLength;
}

function injection(field: string, value: string, index: number): never {
  const offset = byteLength(value.slice(0, index));
  const point = value.codePointAt(index) ?? 0;
  throw new HeaderInjectionError(
    `Header ${JSON.stringify(field)} contains forbidden U+${point.toString(16).toUpperCase().padStart(4, "0")} at UTF-8 byte offset ${offset}`,
  );
}

function assertLegalHeaderText(field: string, value: string): void {
  for (let index = 0; index < value.length; index += 1) {
    const point = value.codePointAt(index);
    if (point === undefined) continue;
    if ((point <= 0x1f && point !== 0x09) || (point >= 0x7f && point <= 0x9f)) {
      injection(field, value, index);
    }
    if (point > 0xffff) index += 1;
  }
}

function assertFieldName(field: string): void {
  if (!FIELD_NAME.test(field)) {
    for (let index = 0; index < field.length; index += 1) {
      const point = field.codePointAt(index) ?? 0;
      if (point <= 0x1f || point === 0x7f) injection(field, field, index);
      if (point > 0xffff) index += 1;
    }
    throw new TypeError(`Invalid header field name ${JSON.stringify(field)}`);
  }
}

function assertBoundary(field: string, boundary: HeaderBoundary): void {
  if (boundary.kind === "required-fold") return;
  if (boundary.kind !== "optional" || boundary.fws.length === 0) {
    throw new TypeError(`Header ${JSON.stringify(field)} has an invalid fold boundary`);
  }
  for (let index = 0; index < boundary.fws.length; index += 1) {
    const character = boundary.fws[index];
    if (character !== " " && character !== "\t") {
      if (character === "\r" || character === "\n" || character === "\0") {
        injection(field, boundary.fws, index);
      }
      throw new TypeError(`Header ${JSON.stringify(field)} has invalid folding whitespace`);
    }
  }
}

function frozenPart(text: string, boundaryBefore?: HeaderBoundary): HeaderPart {
  return Object.freeze({ text, ...(boundaryBefore === undefined ? {} : { boundaryBefore }) });
}

/** Format an unstructured or phrase value without emitting bytes. */
export function formatUnstructuredHeader(
  input: string,
  position: EncodedWordPosition = "unstructured",
): FormattedHeaderValue {
  if (needsEncodedWord(input)) {
    const encoded = encodeWords(input, position);
    return Object.freeze({
      mode: "unstructured" as const,
      source: Object.freeze([input]),
      parts: Object.freeze(encoded.words.map((word, index) => frozenPart(
        word,
        index === 0 ? undefined : Object.freeze({ kind: "required-fold" as const }),
      ))),
    });
  }

  const parts: HeaderPart[] = [];
  const pattern = /[ \t]+/gu;
  let start = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(input)) !== null) {
    if (match.index > start || parts.length === 0) {
      parts.push(frozenPart(input.slice(start, match.index)));
    }
    const nextStart = match.index + match[0].length;
    if (nextStart < input.length) {
      parts.push(frozenPart(
        input.slice(nextStart).split(/[ \t]/u, 1)[0] ?? "",
        Object.freeze({ kind: "optional" as const, fws: match[0] }),
      ));
      pattern.lastIndex = nextStart + (parts.at(-1)?.text.length ?? 0);
      start = pattern.lastIndex;
    } else {
      parts.push(frozenPart("", Object.freeze({ kind: "optional" as const, fws: match[0] })));
      start = nextStart;
    }
  }
  if (parts.length === 0) parts.push(frozenPart(input));
  else if (start < input.length) parts.push(frozenPart(input.slice(start)));

  return Object.freeze({
    mode: "unstructured" as const,
    source: Object.freeze([input]),
    parts: Object.freeze(parts),
  });
}

/** Format an ordered structured token list. Legal folds exist between tokens only. */
export function formatStructuredTokenList(tokens: readonly string[]): FormattedHeaderValue {
  if (tokens.length === 0) throw new TypeError("A structured header token list cannot be empty");
  return Object.freeze({
    mode: "structured-token-list" as const,
    source: Object.freeze([...tokens]),
    parts: Object.freeze(tokens.map((token, index) => frozenPart(
      token,
      index === 0 ? undefined : Object.freeze({ kind: "optional" as const, fws: " " }),
    ))),
  });
}

/**
 * The single final authority for header field bytes.
 *
 * CRLF is created only here, for legal folds and the terminating field line. Earlier validation is
 * intentionally not trusted: source values, rendered parts and fold metadata are all rechecked.
 */
export function writeHeader(field: string, value: FormattedHeaderValue): Uint8Array {
  assertFieldName(field);
  if (!Array.isArray(value.source) || !Array.isArray(value.parts) || value.parts.length === 0) {
    throw new TypeError(`Header ${JSON.stringify(field)} has no formatted value parts`);
  }
  for (const source of value.source) {
    if (typeof source !== "string") throw new TypeError("Header source values must be strings");
    assertLegalHeaderText(field, source);
  }

  const lines: string[] = [];
  // An explicitly empty unstructured value is distinct from an absent field. Emit `Field:` with
  // no fabricated field-body whitespace; every non-empty value retains the canonical single SP.
  let line = `${field}${value.parts[0]?.text === "" ? ":" : ": "}`;

  for (let index = 0; index < value.parts.length; index += 1) {
    const part = value.parts[index];
    if (typeof part?.text !== "string") throw new TypeError("Header parts must contain text");
    assertLegalHeaderText(field, part.text);
    const boundary = part.boundaryBefore;

    if (index === 0) {
      if (boundary !== undefined) throw new TypeError("The first header part cannot have a boundary");
      line += part.text;
      const octets = byteLength(line);
      if (octets > HARD_LIMIT) throw new UnfoldableHeaderError(field, octets);
      continue;
    }

    if (boundary === undefined) throw new TypeError("Every later header part requires a boundary");
    assertBoundary(field, boundary);
    if (boundary.kind === "required-fold") {
      lines.push(line);
      line = ` ${part.text}`;
    } else {
      const candidate = `${line}${boundary.fws}${part.text}`;
      if (byteLength(candidate) <= SOFT_LIMIT) line = candidate;
      else {
        lines.push(line);
        line = ` ${part.text}`;
      }
    }

    const octets = byteLength(line);
    if (octets > HARD_LIMIT) throw new UnfoldableHeaderError(field, octets);
  }

  lines.push(line);
  for (const physical of lines) {
    const octets = byteLength(physical);
    if (octets > HARD_LIMIT) throw new UnfoldableHeaderError(field, octets);
  }
  return ENCODER.encode(`${lines.join("\r\n")}\r\n`);
}
