import assert from "node:assert/strict";
import test from "node:test";
import { contentId, EmptyMessageError, OrphanedInlineError } from "../../dist/esm/index.js";
import {
  assembleMime,
  collapseMimeLevel,
  deriveMimeTree,
  serializeCalendarLeaf,
} from "../../dist/esm/internal/mime-assembly.js";
import {
  normalizeAttachment,
  normalizeCalendarPart,
  normalizeInlineResource,
} from "../../dist/esm/internal/content-validation.js";

const decoder = new TextDecoder();

function boundaries(values = []) {
  const calls = [];
  let index = 0;
  return {
    calls,
    newBoundary(path) {
      calls.push([...path]);
      return values[index] ?? `--mp-b${index++}`;
    },
  };
}

function inline(token = "logo@example.com") {
  return normalizeInlineResource({
    source: { bytes: new Uint8Array([0x00, 0x01, 0x02]) },
    cid: token,
    mediaType: "image/png",
  });
}

function attachment(filename = "report.bin", mediaType = "application/octet-stream") {
  return normalizeAttachment({
    source: { bytes: new Uint8Array([0x6d, 0x70]) },
    filename,
    mediaType,
  });
}

function labels(result) {
  assert.equal(result.status, "ready");
  const walk = (node) => node.children === undefined
    ? node.label
    : [node.label, ...node.children.map(walk)];
  return walk(result.shape);
}

test("canonical unblocked MIME shapes follow the frozen derivation table", () => {
  const provider = boundaries();
  const a = attachment();
  const i = inline();
  const vectors = [
    [{ text: "text" }, "text/plain"],
    [{ html: "html" }, "text/html"],
    [{ text: "text", html: "html" }, ["multipart/alternative", "text/plain", "text/html"]],
    [{ html: "html", inline: [i] }, ["multipart/related", "text/html", "image/png"]],
    [{ text: "text", html: "html", inline: [i] }, [
      "multipart/alternative", "text/plain", ["multipart/related", "text/html", "image/png"],
    ]],
    [{ text: "text", attachments: [a] }, ["multipart/mixed", "text/plain", "application/octet-stream"]],
    [{ html: "html", inline: [i], attachments: [a] }, [
      "multipart/mixed", ["multipart/related", "text/html", "image/png"], "application/octet-stream",
    ]],
    [{ text: "text", html: "html", inline: [i], attachments: [a] }, [
      "multipart/mixed",
      ["multipart/alternative", "text/plain", ["multipart/related", "text/html", "image/png"]],
      "application/octet-stream",
    ]],
    [{ attachments: [a, attachment("second.bin")] }, [
      "multipart/mixed", "application/octet-stream", "application/octet-stream",
    ]],
  ];
  for (const [input, expected] of vectors) {
    assert.deepEqual(labels(deriveMimeTree({ ...input, boundaryProvider: provider })), expected);
  }
});

test("empty levels and one-child levels collapse recursively", () => {
  const only = deriveMimeTree({ attachments: [attachment()], boundaryProvider: boundaries() });
  assert.equal(only.status, "ready");
  assert.equal(only.root.kind, "leaf");
  assert.equal(only.shape.label, "application/octet-stream");

  assert.equal(collapseMimeLevel("mixed", []), undefined);
  const leaf = only.root;
  assert.equal(collapseMimeLevel("mixed", [undefined, leaf]), leaf);
  const two = collapseMimeLevel("mixed", [leaf, leaf]);
  assert.equal(two.kind, "multipart");
  assert.ok(Object.isFrozen(two));
  assert.ok(Object.isFrozen(two.children));
});

test("inline and attachment order is stable while semantic body order is fixed", () => {
  const firstInline = inline("first@example.com");
  const secondInline = inline("second@example.com");
  const firstAttachment = attachment("first.bin");
  const secondAttachment = attachment("second.bin");
  const derived = deriveMimeTree({
    html: "html",
    text: "text",
    inline: [secondInline, firstInline],
    attachments: [secondAttachment, firstAttachment],
    boundaryProvider: boundaries(),
  });
  assert.equal(derived.status, "ready");
  const mixed = derived.root;
  assert.equal(mixed.kind, "multipart");
  const alternative = mixed.children[0];
  assert.equal(alternative.kind, "multipart");
  assert.equal(alternative.children[0].contentType, "text/plain");
  const related = alternative.children[1];
  assert.equal(related.kind, "multipart");
  assert.equal(related.children[0].contentType, "text/html");
  assert.deepEqual(related.children.slice(1).map((part) => part.cid), [
    contentId("second@example.com"), contentId("first@example.com"),
  ]);
  assert.deepEqual(mixed.children.slice(1).map((part) => part.filename), ["second.bin", "first.bin"]);
});

test("invalid shapes retain the existing programmer errors", () => {
  assert.throws(
    () => deriveMimeTree({ text: "x", inline: [inline()], boundaryProvider: boundaries() }),
    (error) => error instanceof OrphanedInlineError && error.code === "MP_ORPHANED_INLINE",
  );
  assert.throws(
    () => deriveMimeTree({ boundaryProvider: boundaries() }),
    (error) => error instanceof EmptyMessageError && error.code === "MP_EMPTY_MESSAGE",
  );
});

test("calendar tree placement is blocked while its leaf formatter is exact", () => {
  const calendar = normalizeCalendarPart({
    method: "REQUEST",
    content: "BEGIN:VCALENDAR\nEND:VCALENDAR\n",
    attachCopy: false,
  });
  const derived = deriveMimeTree({ text: "x", html: "y", calendar, boundaryProvider: boundaries() });
  assert.deepEqual(derived, {
    status: "blocked",
    blocker: { kind: "calendarTree", authority: "CONTRADICTION-005" },
  });
  const leaf = serializeCalendarLeaf(calendar);
  assert.equal(leaf.status, "success");
  assert.equal(decoder.decode(leaf.bytes), [
    "Content-Type: text/calendar; method=REQUEST; charset=UTF-8",
    "Content-Transfer-Encoding: 7bit",
    "",
    "BEGIN:VCALENDAR",
    "END:VCALENDAR",
    "",
  ].join("\r\n"));
  assert.equal(leaf.structure.contentType, "text/calendar");
  assert.equal(leaf.size, leaf.bytes.byteLength);
});

test("missing media authority and source IO are reported without invention or consumption", () => {
  let streamCalls = 0;
  const missing = normalizeAttachment({ source: { bytes: new Uint8Array([1]) }, filename: "report.pdf" });
  const noInference = assembleMime({ text: "x", attachments: [missing], boundaryProvider: boundaries() });
  assert.equal(noInference.status, "blocked");
  assert.deepEqual(noInference.blocker, {
    kind: "mediaTypeAuthorityGap",
    authority: "AUTHORITY-GAP-001",
  });
  assert.equal(noInference.shape.label, "multipart/mixed");

  const streamed = normalizeAttachment({
    source: { stream: () => { streamCalls += 1; return new ReadableStream(); }, size: 5 },
    mediaType: "application/octet-stream",
  });
  const noRead = assembleMime({ attachments: [streamed], boundaryProvider: boundaries() });
  assert.equal(noRead.status, "blocked");
  assert.deepEqual(noRead.blocker, { kind: "sourceIo", sourceKind: "stream" });
  assert.equal(streamCalls, 0);
});

test("unsettled filename profiles and long-name truncation remain blocked", () => {
  for (const [filename, authority] of [
    ["März.pdf", "CONTRADICTION-002"],
    [`${"a".repeat(65)}.txt`, "CORPUS-AMBIGUITY-004"],
  ]) {
    const result = assembleMime({
      attachments: [attachment(filename)],
      boundaryProvider: boundaries(),
    });
    assert.equal(result.status, "blocked", filename);
    assert.deepEqual(result.blocker, { kind: "filenamePolicy", authority }, filename);
  }
});
