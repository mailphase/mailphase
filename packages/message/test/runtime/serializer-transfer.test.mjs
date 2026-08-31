import assert from "node:assert/strict";
import test from "node:test";
import {
  encodeBinaryLeaf,
  encodeLeaf,
  encodeMimeBase64,
  encodeQuotedPrintable,
  encodeTextLeaf,
  normalizeTextBody,
} from "../../dist/esm/internal/transfer-encoding.js";

const decoder = new TextDecoder();
const encoder = new TextEncoder();
const text = (bytes) => decoder.decode(bytes);

function assertOnlyCrlf(value) {
  assert.doesNotMatch(value.replaceAll("\r\n", ""), /[\r\n]/u);
}

test("text normalization handles every newline form and deterministic termination", () => {
  const vectors = new Map([
    ["", "\r\n"],
    ["one", "one\r\n"],
    ["one\n", "one\r\n"],
    ["one\r", "one\r\n"],
    ["one\r\n", "one\r\n"],
    ["one\n\ntwo\rthree\r\n\r\nfour", "one\r\n\r\ntwo\r\nthree\r\n\r\nfour\r\n"],
    ["one\r\n\r\n", "one\r\n\r\n"],
  ]);
  for (const [input, expected] of vectors) {
    const normalized = text(normalizeTextBody(input));
    assert.equal(normalized, expected, JSON.stringify(input));
    assertOnlyCrlf(normalized);
  }
});

test("quoted-printable matches UTF-8 vectors and uses uppercase escapes", () => {
  assert.equal(text(encodeTextLeaf("Café déjà vu").bytes), "Caf=C3=A9 d=C3=A9j=C3=A0 vu\r\n");
  assert.equal(text(encodeTextLeaf("日本語").bytes), "=E6=97=A5=E6=9C=AC=E8=AA=9E\r\n");
  assert.equal(
    text(encodeQuotedPrintable(normalizeTextBody("equals= space \t\nnext"))),
    "equals=3D space=20=09\r\nnext\r\n",
  );
});

test("quoted-printable packs exact 75/76/77-column boundaries", () => {
  assert.equal(text(encodeQuotedPrintable(normalizeTextBody("a".repeat(75)))), `${"a".repeat(75)}\r\n`);
  assert.equal(text(encodeQuotedPrintable(normalizeTextBody("a".repeat(76)))), `${"a".repeat(76)}\r\n`);
  assert.equal(
    text(encodeQuotedPrintable(normalizeTextBody("a".repeat(77)))),
    `${"a".repeat(75)}=\r\naa\r\n`,
  );
  const long = text(encodeQuotedPrintable(normalizeTextBody("日本語".repeat(100))));
  assertOnlyCrlf(long);
  for (const line of long.split("\r\n").slice(0, -1)) {
    assert.ok(line.length <= 76, line.length);
    if (!line.endsWith("=")) assert.doesNotMatch(line, /=[0-9A-F]$/u);
  }
});

test("quoted-printable refuses non-normalized newline bytes", () => {
  assert.throws(() => encodeQuotedPrintable(encoder.encode("bare\nline")), /bare LF/u);
  assert.throws(() => encodeQuotedPrintable(encoder.encode("bare\rline")), /bare CR/u);
});

test("MIME Base64 handles block and padding boundaries without Node APIs", () => {
  const vectors = [
    [new Uint8Array(), "\r\n"],
    [new Uint8Array([0]), "AA==\r\n"],
    [new Uint8Array([0, 1]), "AAE=\r\n"],
    [new Uint8Array([0, 1, 2]), "AAEC\r\n"],
  ];
  for (const [input, expected] of vectors) assert.equal(text(encodeMimeBase64(input)), expected);

  assert.equal(text(encodeMimeBase64(new Uint8Array(57))), `${"A".repeat(76)}\r\n`);
  assert.equal(
    text(encodeMimeBase64(new Uint8Array(58))),
    `${"A".repeat(76)}\r\nAA==\r\n`,
  );
});

test("transfer selection is seven-bit safe by default", () => {
  const ascii = encodeTextLeaf("Plain ASCII body.");
  assert.equal(ascii.encoding, "7bit");
  assert.deepEqual(ascii.requires, []);
  assert.equal(text(ascii.bytes), "Plain ASCII body.\r\n");

  for (const input of ["Café déjà vu", "日本語"]) {
    const encoded = encodeTextLeaf(input);
    assert.equal(encoded.encoding, "quoted-printable");
    assert.deepEqual(encoded.requires, []);
    assert.ok(encoded.bytes.every((byte) => byte < 0x80));
  }

  assert.equal(encodeTextLeaf("a".repeat(998)).encoding, "7bit");
  const long = encodeTextLeaf("a".repeat(999));
  assert.equal(long.encoding, "quoted-printable");
  for (const line of text(long.bytes).split("\r\n").slice(0, -1)) assert.ok(line.length <= 76);
  assert.equal(encodeTextLeaf("nul\0body").encoding, "quoted-printable");
});

test("preferEightBit reports the TypeScript capability without relaxing line limits", () => {
  const preferred = encodeTextLeaf("Café déjà vu", "preferEightBit");
  assert.equal(preferred.encoding, "8bit");
  assert.deepEqual(preferred.requires, ["eightBitMime"]);
  assert.equal(text(preferred.bytes), "Café déjà vu\r\n");

  const ascii = encodeTextLeaf("plain", "preferEightBit");
  assert.equal(ascii.encoding, "7bit");
  assert.deepEqual(ascii.requires, []);

  const overlong = encodeTextLeaf(`${"a".repeat(999)}é`, "preferEightBit");
  assert.equal(overlong.encoding, "quoted-printable");
  assert.deepEqual(overlong.requires, []);
});

test("binary leaves always use MIME Base64", () => {
  const bytes = Uint8Array.from({ length: 256 }, (_, index) => index);
  const encoded = encodeBinaryLeaf(bytes);
  assert.equal(encoded.encoding, "base64");
  assert.deepEqual(encoded.requires, []);
  assertOnlyCrlf(text(encoded.bytes));
  for (const line of text(encoded.bytes).split("\r\n").slice(0, -1)) assert.ok(line.length <= 76);
  assert.deepEqual(encodeLeaf({ kind: "binary", value: bytes }), encoded);
});

test("all transfer primitives are byte-deterministic", () => {
  const operations = [
    () => normalizeTextBody("one\ntwo\rthree"),
    () => encodeQuotedPrintable(normalizeTextBody("Café ".repeat(100))),
    () => encodeMimeBase64(Uint8Array.from({ length: 257 }, (_, index) => index & 0xff)),
    () => encodeLeaf({ kind: "text", value: "日本語", preference: "sevenBitSafe" }).bytes,
  ];
  for (const operation of operations) {
    const first = operation();
    for (let iteration = 0; iteration < 10; iteration += 1) assert.deepEqual(operation(), first);
  }
});
