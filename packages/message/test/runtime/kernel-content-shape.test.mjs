import assert from "node:assert/strict";
import test from "node:test";
import {
  EmptyMessageError,
  HeaderInjectionError,
  InvalidAddressError,
  OrphanedInlineError,
  parseMailbox,
} from "../../dist/esm/index.js";
import {
  normalizeAttachment,
  normalizeCalendarPart,
  normalizeInlineResource,
  normalizeSource,
  validateMediaType,
} from "../../dist/esm/internal/content-validation.js";
import { validateMessageInputKernel } from "../../dist/esm/internal/message-kernel.js";

const baseMessage = Object.freeze({ from: "sender@example.com", text: "" });

function capture(operation, Constructor) {
  try {
    operation();
  } catch (error) {
    assert.ok(error instanceof Constructor, `${error?.constructor?.name} should be ${Constructor.name}`);
    return error;
  }
  assert.fail(`expected ${Constructor.name}`);
}

test("empty-message presence treats an empty text string as content", () => {
  const normalized = validateMessageInputKernel(baseMessage);
  assert.equal(normalized.text, "");
  assert.equal(Object.isFrozen(normalized), true);

  for (const input of [
    { from: "sender@example.com" },
    { from: "sender@example.com", attachments: [] },
  ]) {
    const error = capture(() => validateMessageInputKernel(input), EmptyMessageError);
    assert.equal(error.code, "MP_EMPTY_MESSAGE");
  }
});

test("inline resources require HTML and never receive a synthesized CID", () => {
  const resource = { source: { bytes: new Uint8Array() }, cid: "logo@example.com" };
  const error = capture(
    () => validateMessageInputKernel({ ...baseMessage, inline: [resource] }),
    OrphanedInlineError,
  );
  assert.equal(error.code, "MP_ORPHANED_INLINE");
  assert.throws(
    () => normalizeInlineResource({ source: { bytes: new Uint8Array() } }),
    TypeError,
  );

  const normalized = normalizeInlineResource(resource);
  assert.equal(normalized.cid, "logo@example.com");
  assert.equal(Object.isFrozen(normalized), true);
});

test("quoted local-parts use the existing grammar only when message policy enables them", () => {
  assert.throws(() => parseMailbox('"weird name"@example.com'), InvalidAddressError);
  assert.throws(
    () => validateMessageInputKernel({
      from: "sender@example.com",
      to: ['"weird name"@example.com'],
      text: "Hello",
    }),
    InvalidAddressError,
  );
  const normalized = validateMessageInputKernel({
    from: "sender@example.com",
    to: ['"weird name"@example.com'],
    text: "Hello",
    allowQuotedLocalPart: true,
  });
  assert.equal(normalized.to[0].address, '"weird name"@example.com');
  for (const character of ["<", ">", ";", ",", "\\", '"', "\r", "\n", "\0"]) {
    assert.throws(() => validateMessageInputKernel({
      from: "sender@example.com",
      to: [`"bad${character}local"@example.com`],
      text: "Hello",
      allowQuotedLocalPart: true,
    }));
  }
});

test("Source normalization accepts exactly one frozen variant and never consumes it", () => {
  const original = new Uint8Array([1, 2, 3]);
  const bytes = normalizeSource({ bytes: original });
  original[0] = 9;
  assert.deepEqual(bytes.bytes, new Uint8Array([1, 2, 3]));
  const firstRead = bytes.bytes;
  firstRead[1] = 9;
  assert.deepEqual(bytes.bytes, new Uint8Array([1, 2, 3]));
  assert.equal(Object.isFrozen(bytes), true);

  assert.deepEqual(normalizeSource({ text: "hello" }), {
    kind: "text", text: "hello", charset: "utf-8",
  });
  assert.deepEqual(normalizeSource({ text: "hello", charset: "utf-8" }), {
    kind: "text", text: "hello", charset: "utf-8",
  });
  assert.throws(() => normalizeSource({ text: "hello", charset: "latin1" }), TypeError);

  const file = normalizeSource({ file: "https://example.com/report.pdf" });
  assert.deepEqual(file, { kind: "file", file: "https://example.com/report.pdf" });

  let calls = 0;
  const factory = () => {
    calls += 1;
    return new ReadableStream();
  };
  const stream = normalizeSource({ stream: factory, size: 0 });
  assert.equal(calls, 0);
  assert.equal(stream.stream, factory);
  assert.equal(stream.size, 0);

  for (const source of [
    null,
    {},
    { bytes: new Uint8Array(), text: "ambiguous" },
    { url: "https://example.com/a.pdf" },
    { bytes: new Uint8Array(), extra: true },
    { stream: new ReadableStream() },
  ]) {
    assert.throws(() => normalizeSource(source), TypeError);
  }
  for (const size of [-1, Number.NaN, Infinity, -Infinity, 1.5, "4"]) {
    assert.throws(() => normalizeSource({ stream: factory, size }), TypeError, String(size));
    assert.equal(calls, 0);
  }
});

test("attachment fields, filenames and explicit media types are structurally validated", () => {
  const attachment = normalizeAttachment({
    source: { text: "report" },
    filename: "report.txt",
    mediaType: "application/vnd.example+json",
    description: "Report",
  });
  assert.equal(attachment.disposition, "attachment");
  assert.equal(attachment.mediaType, "application/vnd.example+json");
  assert.equal(Object.isFrozen(attachment), true);
  assert.equal(Object.isFrozen(attachment.source), true);

  assert.equal(validateMediaType("x-example/thing+json"), "x-example/thing+json");
  for (const value of ["", "text", "/plain", "text/", "text/plain; charset=utf-8", "text /plain"] ) {
    assert.throws(() => validateMediaType(value), TypeError, value);
  }
  for (const control of ["\r", "\n", "\0"]) {
    const error = capture(
      () => normalizeAttachment({ source: { text: "x" }, filename: `re${control}port.txt` }),
      HeaderInjectionError,
    );
    assert.equal(error.code, "MP_HEADER_INJECTION");
    capture(() => validateMediaType(`text/plain${control}`), HeaderInjectionError);
  }
  assert.throws(() => normalizeAttachment({ filename: "x" }), TypeError);
  assert.throws(() => normalizeAttachment({ source: { text: "x" }, disposition: "form-data" }), TypeError);
  assert.throws(() => normalizeAttachment({ source: { text: "x" }, raw: "unsafe" }), TypeError);
});

test("calendar defaults are context-independent and the method set is exact", () => {
  const normalized = normalizeCalendarPart({ method: "REQUEST", content: "BEGIN:VCALENDAR" });
  assert.deepEqual(normalized, {
    method: "REQUEST",
    content: "BEGIN:VCALENDAR",
    filename: "invite.ics",
    attachCopy: true,
  });
  assert.equal(Object.isFrozen(normalized), true);

  for (const method of ["REQUEST", "REPLY", "CANCEL", "PUBLISH", "COUNTER", "DECLINECOUNTER"]) {
    assert.equal(normalizeCalendarPart({ method, content: "opaque" }).method, method);
  }
  for (const method of ["request", "ADD", "", 4]) {
    assert.throws(() => normalizeCalendarPart({ method, content: "opaque" }), TypeError);
  }
  assert.throws(() => normalizeCalendarPart({ method: "REQUEST", content: 4 }), TypeError);
  assert.deepEqual(
    normalizeCalendarPart({ method: "REPLY", content: "opaque", filename: "reply.ics", attachCopy: false }),
    { method: "REPLY", content: "opaque", filename: "reply.ics", attachCopy: false },
  );
});

test("the normalized kernel graph resists mutation", () => {
  const normalized = validateMessageInputKernel({
    from: "Sender <sender@example.com>",
    to: ["recipient@example.com"],
    html: '<img src="cid:logo@example.com">',
    inline: [{ source: { bytes: new Uint8Array([1]) }, cid: "logo@example.com" }],
    attachments: [{ source: { text: "report" }, filename: "report.txt" }],
    headers: { "X-Test": ["one", "two"] },
  });
  assert.equal(Object.isFrozen(normalized.from), true);
  assert.equal(Object.isFrozen(normalized.to), true);
  assert.equal(Object.isFrozen(normalized.inline), true);
  assert.equal(Object.isFrozen(normalized.attachments), true);
  assert.equal(Object.isFrozen(normalized.headers), true);
  assert.equal(Object.isFrozen(normalized.headers[0].value), true);
  assert.equal(Object.isFrozen(normalized.warnings), true);
  assert.throws(() => { normalized.from.name = "Attacker"; }, TypeError);
  assert.throws(() => { normalized.to.push({ address: "other@example.com" }); }, TypeError);
  assert.throws(() => { normalized.attachments[0].filename = "changed.txt"; }, TypeError);
  assert.throws(() => { normalized.headers[0].value.push("three"); }, TypeError);
});
