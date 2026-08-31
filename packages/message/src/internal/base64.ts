const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Dependency-free RFC 4648 Base64 without MIME line wrapping. */
export function encodeBase64Value(input: Uint8Array): string {
  let output = "";
  for (let offset = 0; offset < input.byteLength; offset += 3) {
    const first = input[offset] ?? 0;
    const hasSecond = offset + 1 < input.byteLength;
    const hasThird = offset + 2 < input.byteLength;
    const second = input[offset + 1] ?? 0;
    const third = input[offset + 2] ?? 0;
    const value = (first << 16) | (second << 8) | third;

    output += ALPHABET[(value >>> 18) & 0x3f] ?? "";
    output += ALPHABET[(value >>> 12) & 0x3f] ?? "";
    output += hasSecond ? (ALPHABET[(value >>> 6) & 0x3f] ?? "") : "=";
    output += hasThird ? (ALPHABET[value & 0x3f] ?? "") : "=";
  }
  return output;
}
