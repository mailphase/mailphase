import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createRequire } from "node:module";
import { mailbox } from "../../dist/esm/index.js";
import { assembleMime } from "../../dist/esm/internal/mime-assembly.js";
import {
  formatDateValue,
  serializeWholeMessage,
} from "../../dist/esm/internal/whole-message.js";

const require = createRequire(import.meta.url);
const cjsWhole = require("../../dist/cjs/internal/whole-message.js");
const decoder = new TextDecoder();

function boundaryProvider() {
  let value = 0;
  return Object.freeze({ newBoundary: () => `--mp-b${value++}` });
}

function mime(input = { text: "Hello." }) {
  const result = assembleMime({ ...input, boundaryProvider: boundaryProvider() });
  assert.equal(result.status, "success");
  return result;
}

function model(overrides = {}) {
  return {
    date: new Date("2026-01-01T00:00:00Z"),
    timezone: "utc",
    from: mailbox("sender@example.com"),
    to: [mailbox("recipient@example.com")],
    messageId: "mp-000001@example.com",
    subject: "Test",
    mime: mime(),
    projection: "transmitted",
    ...overrides,
  };
}

function successful(input) {
  const result = serializeWholeMessage(input);
  assert.equal(result.status, "success");
  return result;
}

function text(result) {
  return decoder.decode(result.bytes);
}

test("text-only whole-message bytes equal the committed canonical golden", () => {
  const result = successful(model());
  const golden = readFileSync("conformance/v1/goldens/mime.01.eml");
  assert.deepEqual(result.bytes, Uint8Array.from(golden));
  assert.equal(result.size, golden.byteLength);
  assert.deepEqual(result.requires, []);
  assert.equal(result.messageId, "mp-000001@example.com");
});

test("canonical header order includes every typed family and preserves custom insertion/repetition", () => {
  const result = successful(model({
    sender: mailbox("agent@example.com"),
    replyTo: [mailbox("first@example.com"), mailbox("second@example.com")],
    to: [mailbox("one@example.com"), mailbox("two@example.com")],
    cc: [mailbox("cc@example.com")],
    bcc: [mailbox("hidden@example.com")],
    inReplyTo: "parent@example.com",
    references: ["r1@example.com", "r2@example.com"],
    list: {
      unsubscribe: {
        url: "https://example.com/u/a",
        mailto: "unsubscribe@example.com",
        oneClick: true,
      },
      id: "news.example.com",
      help: "https://example.com/help",
      subscribe: "mailto:subscribe@example.com",
      post: "mailto:list@example.com",
      owner: "mailto:owner@example.com",
      archive: "https://example.com/archive",
    },
    autoSubmitted: "auto-generated",
    priority: "high",
    customHeaders: [
      { name: "X-First", value: { kind: "unstructured", values: ["one", "two"] } },
      { name: "X-Number", value: { kind: "number", value: 42 } },
      { name: "X-Date", value: { kind: "date", epochMilliseconds: 0 } },
      { name: "X-Thread", value: { kind: "messageIds", values: ["x@example.com", "y@example.com"] } },
    ],
  }));
  const rendered = text(result);
  const ordered = [
    "Date:", "From:", "Sender:", "Reply-To:", "To:", "Cc:", "Message-ID:",
    "In-Reply-To:", "References:", "Subject:", "MIME-Version:", "Content-Type:",
    "Content-Transfer-Encoding:", "List-Unsubscribe:", "List-Unsubscribe-Post:",
    "List-ID:", "List-Help:", "List-Subscribe:", "List-Post:", "List-Owner:",
    "List-Archive:", "Auto-Submitted:", "X-Priority:", "Importance:", "Priority:",
    "X-First:", "X-Number:", "X-Date:", "X-Thread:",
  ];
  let cursor = -1;
  for (const field of ordered) {
    const next = rendered.indexOf(`\r\n${field}`, cursor);
    const position = field === "Date:" ? rendered.indexOf(field) : next;
    assert.ok(position > cursor, `${field} is in canonical order`);
    cursor = position;
  }
  assert.equal((rendered.match(/^X-First:/gmu) ?? []).length, 2);
  assert.equal((rendered.match(/^X-Thread:/gmu) ?? []).length, 2);
  assert.match(rendered, /^X-Thread: <x@example\.com>$/mu);
  assert.doesNotMatch(rendered, /^Bcc:/mu);
});

test("mailbox formatting quotes punctuation, RFC-2047 encodes Unicode and preserves addr-spec semantics", () => {
  const result = successful(model({
    from: mailbox("sender@bücher.example", "Zoë Sender"),
    to: [
      mailbox("Jane@example.com", "Doe, Jane"),
      mailbox("jörg@example.com", 'Jane "JJ" Doe'),
    ],
  }));
  const rendered = text(result);
  assert.match(rendered, /^From: =\?UTF-8\?[BQ]\?.+\?= <sender@xn--bcher-kva\.example>$/mu);
  assert.match(rendered, /^To: "Doe, Jane" <Jane@example\.com>, "Jane \\"JJ\\" Doe"/mu);
  assert.match(rendered, /jörg@example\.com/mu);
  assert.deepEqual(result.requires, ["smtpUtf8"]);
});

test("Date formatting is locale-free for UTC and explicit minute offsets", () => {
  const instant = new Date("2026-01-01T00:00:00Z");
  assert.equal(formatDateValue(instant, "utc"), "Thu, 01 Jan 2026 00:00:00 +0000");
  assert.equal(formatDateValue(instant, 0), "Thu, 01 Jan 2026 00:00:00 +0000");
  assert.equal(formatDateValue(instant, 330), "Thu, 01 Jan 2026 05:30:00 +0530");
  assert.equal(formatDateValue(instant, 345), "Thu, 01 Jan 2026 05:45:00 +0545");
  assert.equal(formatDateValue(instant, -210), "Wed, 31 Dec 2025 20:30:00 -0330");
  assert.equal(formatDateValue(instant, -765), "Wed, 31 Dec 2025 11:15:00 -1245");
  assert.throws(() => formatDateValue(new Date(Number.NaN), "utc"), TypeError);
  assert.throws(() => formatDateValue(instant, 1.5), TypeError);
});

test("local timezone and List-Post false stop only their affected modes", () => {
  assert.deepEqual(serializeWholeMessage(model({ timezone: "local" })), {
    status: "blocked",
    blocker: { kind: "localTimezone", authority: "CONTRADICTION-006" },
  });
  assert.deepEqual(serializeWholeMessage(model({ list: { post: false } })), {
    status: "blocked",
    blocker: { kind: "listPostFalse", authority: "AUTHORITY-GAP-002" },
  });
});

test("priority and Auto-Submitted emit only the frozen value sets", () => {
  const high = text(successful(model({ priority: "high" })));
  assert.match(high, /\r\nX-Priority: 1\r\nImportance: High\r\nPriority: urgent\r\n/u);
  const low = text(successful(model({ priority: "low" })));
  assert.match(low, /\r\nX-Priority: 5\r\nImportance: Low\r\nPriority: non-urgent\r\n/u);
  const normal = text(successful(model({ priority: "normal" })));
  assert.doesNotMatch(normal, /\r\n(?:X-Priority|Importance|Priority):/u);
  for (const value of ["auto-generated", "auto-replied", "auto-notified"]) {
    assert.match(text(successful(model({ autoSubmitted: value }))), new RegExp(`^Auto-Submitted: ${value}$`, "mu"));
  }
  assert.throws(() => serializeWholeMessage(model({ priority: "urgent" })), TypeError);
  assert.throws(() => serializeWholeMessage(model({ autoSubmitted: "auto-forwarded" })), TypeError);
});

test("empty Subject is emitted without fabricated whitespace while absent Subject is omitted", () => {
  const empty = text(successful(model({ subject: "" })));
  assert.match(empty, /^Subject:\r$/mu);
  assert.doesNotMatch(empty, /^Subject: \r$/mu);
  const absent = { ...model() };
  delete absent.subject;
  assert.doesNotMatch(text(successful(absent)), /^Subject:/mu);
});

test("transmitted, Bcc-only, undisclosed and archival projections obey the frozen privacy matrix", () => {
  const bcc = [mailbox("bcc@example.com")];
  const transmitted = successful(model({ bcc }));
  assert.doesNotMatch(text(transmitted), /^Bcc:/mu);
  assert.deepEqual(transmitted.requires, ["bccWithoutHeader"]);

  const bccOnlyInput = model({ to: [], bcc });
  assert.doesNotMatch(text(successful(bccOnlyInput)), /^(To|Bcc):/mu);
  assert.match(
    text(successful({ ...bccOnlyInput, undisclosedRecipients: true })),
    /^To: undisclosed-recipients:;$/mu,
  );

  const archival = successful(model({
    cc: [mailbox("cc@example.com")], bcc, projection: "archival",
  }));
  const archivalText = text(archival);
  assert.match(archivalText, /^Bcc: bcc@example\.com$/mu);
  assert.ok(archivalText.indexOf("\r\nCc:") < archivalText.indexOf("\r\nBcc:"));
  assert.ok(archivalText.indexOf("\r\nBcc:") < archivalText.indexOf("\r\nMessage-ID:"));
  assert.equal(archival.projection, "archival");

  assert.throws(
    () => serializeWholeMessage(model({
      customHeaders: [{ name: "bCc", value: { kind: "unstructured", values: ["leak@example.com"] } }],
    })),
    { code: "MP_RESERVED_HEADER" },
  );
});

test("MIME body bytes are not reserialized and whole-message requirements are unique/canonical", () => {
  const preferred = mime({ text: "Café", transferEncoding: "preferEightBit" });
  const result = successful(model({
    from: mailbox("jörg@example.com"),
    mime: preferred,
    requirements: ["eightBitMime", "smtpUtf8", "eightBitMime"],
  }));
  assert.deepEqual(result.requires, ["smtpUtf8", "eightBitMime"]);
  const mimeBytes = preferred.bytes;
  const separator = decoder.decode(mimeBytes).indexOf("\r\n\r\n");
  const expectedBody = mimeBytes.slice(separator + 4);
  const whole = result.bytes;
  assert.deepEqual(whole.slice(whole.byteLength - expectedBody.byteLength), expectedBody);
});

test("canonical byte ownership survives mutation of every caller-visible Uint8Array", () => {
  const assembled = mime({ text: "immutable" });
  const result = successful(model({ mime: assembled }));
  const expected = result.bytes;
  assembled.bytes.fill(0x78);
  const view = result.bytes;
  view.fill(0x79);
  assert.deepEqual(result.bytes, expected);
  assert.notDeepEqual(result.bytes, view);
  assert.equal(Object.isFrozen(result), true);
});

test("final writer still rejects hostile whole-message metadata and every line respects 998 octets", () => {
  for (const hostile of [
    { subject: "safe\rinjected" },
    { customHeaders: [{ name: "X-Test", value: { kind: "unstructured", values: ["safe\ninjected"] } }] },
    { from: { address: "sender@example.com", name: "safe\rname" } },
    { list: { help: "https://example.com/\nInjected" } },
    { messageId: "safe@example.com\r\nBcc: leak@example.com" },
  ]) {
    assert.throws(() => serializeWholeMessage(model(hostile)), { code: "MP_HEADER_INJECTION" });
  }
  const long = successful(model({ subject: "word ".repeat(240).trim() }));
  for (const line of text(long).split("\r\n")) {
    assert.ok(new TextEncoder().encode(line).byteLength <= 998);
  }
});

test("ESM and CommonJS kernels produce identical repeated bytes", () => {
  const input = model({ subject: "Café reliability report", bcc: [mailbox("bcc@example.com")] });
  const expected = successful(input).bytes;
  for (let iteration = 0; iteration < 10; iteration += 1) {
    assert.deepEqual(successful(input).bytes, expected);
    const cjs = cjsWhole.serializeWholeMessage(input);
    assert.equal(cjs.status, "success");
    assert.deepEqual(cjs.bytes, expected);
  }
});
