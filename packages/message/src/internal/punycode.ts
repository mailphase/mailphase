/* RFC 3492 Punycode, kept internal so IDNA validation cannot be bypassed. */

const BASE = 36;
const T_MIN = 1;
const T_MAX = 26;
const SKEW = 38;
const DAMP = 700;
const INITIAL_BIAS = 72;
const INITIAL_N = 128;
const DELIMITER = "-";

function adapt(deltaValue: number, pointCount: number, firstTime: boolean): number {
  let delta = firstTime ? Math.floor(deltaValue / DAMP) : Math.floor(deltaValue / 2);
  delta += Math.floor(delta / pointCount);

  let k = 0;
  const threshold = Math.floor(((BASE - T_MIN) * T_MAX) / 2);
  while (delta > threshold) {
    delta = Math.floor(delta / (BASE - T_MIN));
    k += BASE;
  }

  return Math.floor(k + ((BASE - T_MIN + 1) * delta) / (delta + SKEW));
}

function encodeDigit(value: number): string {
  return String.fromCharCode(value + 22 + 75 * Number(value < 26));
}

function decodeDigit(character: string): number {
  const code = character.codePointAt(0);
  if (code === undefined) return BASE;
  if (code >= 48 && code <= 57) return code - 22;
  if (code >= 65 && code <= 90) return code - 65;
  if (code >= 97 && code <= 122) return code - 97;
  return BASE;
}

function checked(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError("Punycode arithmetic overflow");
  }
  return value;
}

export function encodePunycode(input: string): string {
  const codePoints = Array.from(input, (character) => character.codePointAt(0) ?? 0);
  let output = "";

  for (const point of codePoints) {
    if (point < 0x80) output += String.fromCodePoint(point);
  }

  const basicLength = output.length;
  let handled = basicLength;
  if (basicLength > 0 && handled < codePoints.length) output += DELIMITER;

  let n = INITIAL_N;
  let delta = 0;
  let bias = INITIAL_BIAS;

  while (handled < codePoints.length) {
    let next = Number.POSITIVE_INFINITY;
    for (const point of codePoints) {
      if (point >= n && point < next) next = point;
    }
    if (!Number.isFinite(next)) throw new RangeError("Invalid Punycode input");

    delta = checked(delta + checked((next - n) * (handled + 1)));
    n = next;

    for (const point of codePoints) {
      if (point < n) delta = checked(delta + 1);
      if (point !== n) continue;

      let q = delta;
      for (let k = BASE; ; k += BASE) {
        const t = k <= bias ? T_MIN : k >= bias + T_MAX ? T_MAX : k - bias;
        if (q < t) break;
        output += encodeDigit(t + ((q - t) % (BASE - t)));
        q = Math.floor((q - t) / (BASE - t));
      }
      output += encodeDigit(q);
      bias = adapt(delta, handled + 1, handled === basicLength);
      delta = 0;
      handled += 1;
    }

    delta = checked(delta + 1);
    n = checked(n + 1);
  }

  return output;
}

export function decodePunycode(input: string): string {
  const output: number[] = [];
  const delimiter = input.lastIndexOf(DELIMITER);
  let cursor = 0;

  if (delimiter >= 0) {
    for (const character of input.slice(0, delimiter)) {
      const point = character.codePointAt(0);
      if (point === undefined || point >= 0x80) throw new RangeError("Invalid Punycode basic point");
      output.push(point);
    }
    cursor = delimiter + 1;
  }

  let n = INITIAL_N;
  let index = 0;
  let bias = INITIAL_BIAS;

  while (cursor < input.length) {
    const oldIndex = index;
    let weight = 1;

    for (let k = BASE; ; k += BASE) {
      if (cursor >= input.length) throw new RangeError("Truncated Punycode input");
      const digit = decodeDigit(input[cursor] ?? "");
      cursor += 1;
      if (digit >= BASE) throw new RangeError("Invalid Punycode digit");
      index = checked(index + checked(digit * weight));
      const t = k <= bias ? T_MIN : k >= bias + T_MAX ? T_MAX : k - bias;
      if (digit < t) break;
      weight = checked(weight * (BASE - t));
    }

    const outputLength = output.length + 1;
    bias = adapt(index - oldIndex, outputLength, oldIndex === 0);
    n = checked(n + Math.floor(index / outputLength));
    if (n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) {
      throw new RangeError("Invalid Unicode scalar in Punycode input");
    }
    index %= outputLength;
    output.splice(index, 0, n);
    index += 1;
  }

  return String.fromCodePoint(...output);
}
