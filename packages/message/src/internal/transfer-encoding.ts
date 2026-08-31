import type { Capability } from "../capability.js";
import { encodeBase64Value } from "./base64.js";

const ENCODER = new TextEncoder();
const CR = 0x0d;
const LF = 0x0a;
const EQUALS = 0x3d;

export type TransferEncoding = "7bit" | "quoted-printable" | "8bit" | "base64";

export type EncodedLeaf = {
  readonly encoding: TransferEncoding;
  readonly bytes: Uint8Array;
  readonly requires: readonly Capability[];
};

export type LeafInput =
  | { readonly kind: "text"; readonly value: string; readonly preference?: "sevenBitSafe" | "preferEightBit" }
  | { readonly kind: "binary"; readonly value: Uint8Array };

/** Normalize CRLF, LF and lone CR to CRLF, preserving logical lines and ensuring a terminal CRLF. */
export function normalizeTextBody(input: string): Uint8Array {
  let normalized = "";
  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    if (character === "\r") {
      if (input[index + 1] === "\n") index += 1;
      normalized += "\r\n";
    } else if (character === "\n") {
      normalized += "\r\n";
    } else {
      normalized += character;
    }
  }
  if (!normalized.endsWith("\r\n")) normalized += "\r\n";
  return ENCODER.encode(normalized);
}

function assertNormalizedLineEndings(input: Uint8Array): void {
  for (let index = 0; index < input.byteLength; index += 1) {
    const byte = input[index];
    if (byte === CR) {
      if (input[index + 1] !== LF) throw new TypeError("Transfer encoder received a bare CR");
      index += 1;
    } else if (byte === LF) {
      throw new TypeError("Transfer encoder received a bare LF");
    }
  }
}

function qpUnit(byte: number, trailingWhitespace: boolean): string {
  if (
    !trailingWhitespace &&
    ((byte >= 0x21 && byte <= 0x3c) || (byte >= 0x3e && byte <= 0x7e) || byte === 0x20 || byte === 0x09)
  ) {
    return String.fromCharCode(byte);
  }
  return `=${byte.toString(16).toUpperCase().padStart(2, "0")}`;
}

function wrapQuotedPrintable(units: readonly string[]): readonly string[] {
  const lines: string[] = [];
  let index = 0;
  while (index < units.length) {
    const remainingLength = units.slice(index).reduce((total, unit) => total + unit.length, 0);
    if (remainingLength <= 76) {
      lines.push(units.slice(index).join(""));
      break;
    }

    let length = 0;
    let end = index;
    while (end < units.length && length + (units[end]?.length ?? 0) <= 75) {
      length += units[end]?.length ?? 0;
      end += 1;
    }
    if (end === index) throw new TypeError("Quoted-printable unit cannot fit before a soft break");
    lines.push(`${units.slice(index, end).join("")}=`);
    index = end;
  }
  if (units.length === 0) lines.push("");
  return Object.freeze(lines);
}

function encodeQpLogicalLine(line: Uint8Array): readonly string[] {
  let trailingStart = line.byteLength;
  while (trailingStart > 0 && (line[trailingStart - 1] === 0x20 || line[trailingStart - 1] === 0x09)) {
    trailingStart -= 1;
  }
  const units = [...line].map((byte, index) => qpUnit(byte, index >= trailingStart));
  return wrapQuotedPrintable(units);
}

/** RFC 2045 quoted-printable for already-normalized textual bytes. */
export function encodeQuotedPrintable(input: Uint8Array): Uint8Array {
  assertNormalizedLineEndings(input);
  const physical: string[] = [];
  let start = 0;
  for (let index = 0; index < input.byteLength; index += 1) {
    if (input[index] !== CR) continue;
    const logical = input.slice(start, index);
    physical.push(...encodeQpLogicalLine(logical));
    index += 1;
    start = index + 1;
  }
  if (start < input.byteLength) physical.push(...encodeQpLogicalLine(input.slice(start)));
  return ENCODER.encode(`${physical.join("\r\n")}\r\n`);
}

/** Standard MIME Base64, wrapped at 76 columns with deterministic terminal CRLF. */
export function encodeMimeBase64(input: Uint8Array): Uint8Array {
  const encoded = encodeBase64Value(input);
  const lines: string[] = [];
  for (let offset = 0; offset < encoded.length; offset += 76) {
    lines.push(encoded.slice(offset, offset + 76));
  }
  if (lines.length === 0) lines.push("");
  return ENCODER.encode(`${lines.join("\r\n")}\r\n`);
}

function textLineLengths(input: Uint8Array): readonly number[] {
  const lengths: number[] = [];
  let length = 0;
  for (let index = 0; index < input.byteLength; index += 1) {
    if (input[index] === CR) {
      lengths.push(length);
      length = 0;
      index += 1;
    } else {
      length += 1;
    }
  }
  return Object.freeze(lengths);
}

function hasEightBit(input: Uint8Array): boolean {
  return input.some((byte) => byte >= 0x80);
}

function isSevenBitSafe(input: Uint8Array): boolean {
  return input.every((byte) => byte === CR || byte === LF || (byte > 0 && byte < 0x80));
}

export function encodeTextLeaf(
  input: string,
  preference: "sevenBitSafe" | "preferEightBit" = "sevenBitSafe",
): EncodedLeaf {
  const normalized = normalizeTextBody(input);
  const linesFit = textLineLengths(normalized).every((length) => length <= 998);
  const eightBit = hasEightBit(normalized);

  if (isSevenBitSafe(normalized) && linesFit) {
    return Object.freeze({
      encoding: "7bit" as const,
      bytes: normalized,
      requires: Object.freeze([]),
    });
  }
  if (preference === "preferEightBit" && eightBit && linesFit && !normalized.includes(0)) {
    return Object.freeze({
      encoding: "8bit" as const,
      bytes: normalized,
      requires: Object.freeze(["eightBitMime" as const]),
    });
  }
  return Object.freeze({
    encoding: "quoted-printable" as const,
    bytes: encodeQuotedPrintable(normalized),
    requires: Object.freeze([]),
  });
}

export function encodeBinaryLeaf(input: Uint8Array): EncodedLeaf {
  return Object.freeze({
    encoding: "base64" as const,
    bytes: encodeMimeBase64(input),
    requires: Object.freeze([]),
  });
}

/** Pure direct-source leaf encoding. File and stream source consumption intentionally lives later. */
export function encodeLeaf(input: LeafInput): EncodedLeaf {
  return input.kind === "text"
    ? encodeTextLeaf(input.value, input.preference)
    : encodeBinaryLeaf(input.value);
}
