import { encodeBase64Value } from "./base64.js";

const ENCODER = new TextEncoder();
const PREFIX_LENGTH = "=?UTF-8?B?".length;
const SUFFIX_LENGTH = "?=".length;
const MAX_WORD_LENGTH = 75;
const MAX_PAYLOAD_LENGTH = MAX_WORD_LENGTH - PREFIX_LENGTH - SUFFIX_LENGTH;

export type EncodedWordPosition = "unstructured" | "phrase";

function qLiteral(byte: number, position: EncodedWordPosition): boolean {
  if (position === "phrase") {
    return (
      (byte >= 0x41 && byte <= 0x5a) ||
      (byte >= 0x61 && byte <= 0x7a) ||
      (byte >= 0x30 && byte <= 0x39) ||
      byte === 0x21 || byte === 0x2a || byte === 0x2b || byte === 0x2d || byte === 0x2f
    );
  }
  return byte >= 0x21 && byte <= 0x7e && byte !== 0x3d && byte !== 0x3f && byte !== 0x5f;
}

function qEncodeBytes(bytes: Uint8Array, position: EncodedWordPosition): string {
  let output = "";
  for (const byte of bytes) {
    if (byte === 0x20) output += "_";
    else if (qLiteral(byte, position)) output += String.fromCharCode(byte);
    else output += `=${byte.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return output;
}

function characters(input: string): readonly string[] {
  return Object.freeze([...input]);
}

function chunkEncoded(
  input: string,
  encode: (bytes: Uint8Array) => string,
): readonly string[] {
  const points = characters(input);
  const chunks: string[] = [];
  let index = 0;

  while (index < points.length) {
    let end = index;
    let payload = "";
    while (end < points.length) {
      const candidate = points.slice(index, end + 1).join("");
      const encoded = encode(ENCODER.encode(candidate));
      if (encoded.length > MAX_PAYLOAD_LENGTH) break;
      payload = encoded;
      end += 1;
    }
    if (end === index) {
      throw new TypeError("A Unicode character cannot fit inside one RFC 2047 encoded-word");
    }
    chunks.push(payload);
    index = end;
  }

  return Object.freeze(chunks);
}

function wordsFor(
  input: string,
  encoding: "B" | "Q",
  position: EncodedWordPosition,
): readonly string[] {
  const payloads = encoding === "B"
    ? chunkEncoded(input, encodeBase64Value)
    : chunkEncoded(input, (bytes) => qEncodeBytes(bytes, position));
  return Object.freeze(payloads.map((payload) => `=?UTF-8?${encoding}?${payload}?=`));
}

function serializedLength(words: readonly string[]): number {
  // Adjacent words are separated by CRLF SP by the common header writer.
  return words.reduce((total, word) => total + word.length, 0) + Math.max(0, words.length - 1) * 3;
}

export type EncodedWords = {
  readonly encoding: "B" | "Q";
  readonly words: readonly string[];
};

/** UTF-8 RFC 2047 words, with deterministic B/Q selection and Unicode-safe chunking. */
export function encodeWords(
  input: string,
  position: EncodedWordPosition = "unstructured",
): EncodedWords {
  const b = wordsFor(input, "B", position);
  const q = wordsFor(input, "Q", position);
  const selected = serializedLength(q) <= serializedLength(b)
    ? { encoding: "Q" as const, words: q }
    : { encoding: "B" as const, words: b };

  for (const word of selected.words) {
    if (word.length > MAX_WORD_LENGTH) throw new TypeError("Encoded-word exceeds 75 characters");
  }
  return Object.freeze(selected);
}

export function needsEncodedWord(input: string): boolean {
  return /[^\x09\x20-\x7e]/u.test(input);
}
