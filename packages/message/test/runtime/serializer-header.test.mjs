import assert from "node:assert/strict";
import test from "node:test";
import {
  HeaderInjectionError,
  UnfoldableHeaderError,
} from "../../dist/esm/index.js";
import { encodeWords } from "../../dist/esm/internal/encoded-word.js";
import {
  formatStructuredTokenList,
  formatUnstructuredHeader,
  writeHeader,
} from "../../dist/esm/internal/header-writer.js";

const decoder = new TextDecoder();
const text = (bytes) => decoder.decode(bytes);

function capture(operation, Constructor) {
  try {
    operation();
  } catch (error) {
    assert.ok(error instanceof Constructor, `${error?.constructor?.name} should be ${Constructor.name}`);
    return error;
  }
  assert.fail(`expected ${Constructor.name}`);
}

function physicalLines(bytes) {
  const decoded = text(bytes);
  assert.match(decoded, /\r\n$/u);
  assert.doesNotMatch(decoded.replaceAll("\r\n", ""), /[\r\n]/u);
  return decoded.slice(0, -2).split("\r\n");
}

test("RFC 2047 chooses the shorter encoding and ties choose Q", () => {
  assert.deepEqual(encodeWords("Café"), {
    encoding: "B",
    words: ["=?UTF-8?B?Q2Fmw6k=?="],
  });
  assert.deepEqual(encodeWords("éab"), {
    encoding: "Q",
    words: ["=?UTF-8?Q?=C3=A9ab?="],
  });
  assert.deepEqual(encodeWords("hello world", "phrase"), {
    encoding: "Q",
    words: ["=?UTF-8?Q?hello_world?="],
  });
});

test("encoded words are UTF-8, at most 75 characters, and split only between characters", () => {
  const input = "零一二三四五六七八九零一二三四五六七八九";
  const encoded = encodeWords(input);
  assert.equal(encoded.encoding, "B");
  assert.deepEqual(encoded.words, [
    "=?UTF-8?B?6Zu25LiA5LqM5LiJ5Zub5LqU5YWt5LiD5YWr5Lmd6Zu25LiA5LqM5LiJ5Zub?=",
    "=?UTF-8?B?5LqU5YWt5LiD5YWr5Lmd?=",
  ]);
  assert.deepEqual(encoded.words.map((word) => word.length), [72, 32]);
  assert.ok(encoded.words.every((word) => word.length <= 75));

  const emoji = encodeWords("🙂".repeat(24));
  assert.ok(emoji.words.length > 1);
  assert.ok(emoji.words.every((word) => word.length <= 75));
  assert.deepEqual(encodeWords("🙂".repeat(24)), emoji);
});

test("pure ASCII stays ordinary while phrase encoding remains reusable", () => {
  assert.equal(
    text(writeHeader("Subject", formatUnstructuredHeader("ordinary ASCII"))),
    "Subject: ordinary ASCII\r\n",
  );
  assert.equal(
    text(writeHeader("Subject", formatUnstructuredHeader("ordinary\tFWS"))),
    "Subject: ordinary\tFWS\r\n",
  );
  assert.equal(
    text(writeHeader("To", formatUnstructuredHeader("Doe, Jane", "phrase"))),
    "To: Doe, Jane\r\n",
  );
  const unicode = writeHeader("To", formatUnstructuredHeader("Zoë", "phrase"));
  assert.match(text(unicode), /^To: =\?UTF-8\?[BQ]\?.+\?=\r\n$/u);
});

test("unstructured folding is greedy at legal FWS with a single-space continuation", () => {
  const subject = "Your monthly account statement for December is ready and the itemised charges for every project workspace in your organisation are now available to download from the billing console";
  const bytes = writeHeader("Subject", formatUnstructuredHeader(subject));
  assert.equal(text(bytes), [
    "Subject: Your monthly account statement for December is ready and the itemised",
    " charges for every project workspace in your organisation are now available to",
    " download from the billing console",
    "",
  ].join("\r\n"));
  assert.ok(physicalLines(bytes).every((line) => new TextEncoder().encode(line).byteLength <= 78));
});

test("structured token lists fold between message IDs and nowhere inside them", () => {
  const references = Array.from({ length: 8 }, (_, index) => `<mp-r${index + 1}@example.com>`);
  const bytes = writeHeader("References", formatStructuredTokenList(references));
  assert.equal(text(bytes), [
    "References: <mp-r1@example.com> <mp-r2@example.com> <mp-r3@example.com>",
    " <mp-r4@example.com> <mp-r5@example.com> <mp-r6@example.com>",
    " <mp-r7@example.com> <mp-r8@example.com>",
    "",
  ].join("\r\n"));
  for (const reference of references) assert.equal(text(bytes).includes(reference), true);
});

test("soft and hard octet boundaries are exact", () => {
  const exact78 = "This Subject header line is exactly seventy-eight octets long overall";
  const line78 = physicalLines(writeHeader("Subject", formatUnstructuredHeader(exact78)));
  assert.equal(line78.length, 1);
  assert.equal(new TextEncoder().encode(line78[0]).byteLength, 78);

  const line998 = physicalLines(writeHeader("Subject", formatUnstructuredHeader("x".repeat(989))));
  assert.equal(line998.length, 1);
  assert.equal(new TextEncoder().encode(line998[0]).byteLength, 998);

  const error = capture(
    () => writeHeader("Subject", formatUnstructuredHeader("x".repeat(990))),
    UnfoldableHeaderError,
  );
  assert.equal(error.code, "MP_UNFOLDABLE_HEADER");
  assert.match(error.message, /Subject.*999 octets/u);
});

test("encoded-word adjacency uses a required fold and never splits UTF-8", () => {
  const value = "零一二三四五六七八九零一二三四五六七八九";
  const bytes = writeHeader("Subject", formatUnstructuredHeader(value));
  const lines = physicalLines(bytes);
  assert.equal(new TextEncoder().encode(lines[0]).byteLength, 81);
  assert.equal(lines[1].startsWith(" =?UTF-8?B?"), true);
  assert.equal(text(writeHeader("Subject", formatUnstructuredHeader(value))), text(bytes));
});

test("the final writer independently rejects every injection-origin class", () => {
  const probes = [
    ["To", "Ja\rne"],
    ["Subject", "Hello\ninjected"],
    ["X-Campaign-Id", "spring\r\nX-Injected: yes"],
    ["Content-Disposition", "attachment; filename=\"re\rport.pdf\""],
    ["List-Unsubscribe", "<https://example.test/u\r\nX-Injected: yes>"],
  ];

  for (const [field, hostile] of probes) {
    // Deliberately bypass every Milestone 3A/3B validator and hand the writer a forged object.
    const forged = {
      mode: "unstructured",
      source: [hostile],
      parts: [{ text: "apparently-safe-rendered-token" }],
    };
    const error = capture(() => writeHeader(field, forged), HeaderInjectionError);
    assert.equal(error.code, "MP_HEADER_INJECTION", field);
    assert.match(error.message, new RegExp(field, "u"));
    assert.match(error.message, /UTF-8 byte offset \d+/u);
  }
});

test("rendered tokens, fold metadata and field names have no trusted bypass", () => {
  for (const hostile of ["safe\runsafe", "safe\nunsafe", "safe\0unsafe", "safe\u0007unsafe"]) {
    const forged = { mode: "unstructured", source: ["safe"], parts: [{ text: hostile }] };
    assert.equal(capture(() => writeHeader("X-Test", forged), HeaderInjectionError).code, "MP_HEADER_INJECTION");
  }
  const badFold = {
    mode: "structured-token-list",
    source: ["one", "two"],
    parts: [
      { text: "one" },
      { text: "two", boundaryBefore: { kind: "optional", fws: "\r\n " } },
    ],
  };
  assert.equal(capture(() => writeHeader("X-Test", badFold), HeaderInjectionError).code, "MP_HEADER_INJECTION");
  assert.equal(
    capture(
      () => writeHeader("X-Test\r\nInjected", formatUnstructuredHeader("value")),
      HeaderInjectionError,
    ).code,
    "MP_HEADER_INJECTION",
  );
});

test("header primitives are byte-deterministic across repeated runs", () => {
  const vectors = [
    ["Subject", formatUnstructuredHeader("Café")],
    ["Subject", formatUnstructuredHeader("one two three ".repeat(20).trim())],
    ["References", formatStructuredTokenList(["<a@example.test>", "<b@example.test>"])],
  ];
  for (const [field, value] of vectors) {
    const first = writeHeader(field, value);
    for (let iteration = 0; iteration < 10; iteration += 1) {
      assert.deepEqual(writeHeader(field, value), first);
    }
  }
});
