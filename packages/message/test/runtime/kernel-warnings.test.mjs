import assert from "node:assert/strict";
import test from "node:test";
import { validateMessageInputKernel } from "../../dist/esm/internal/message-kernel.js";

const codes = (input) => validateMessageInputKernel(input).warnings.map((warning) => warning.code);

test("CID warning analysis compares bare Content-IDs to actual cid URLs", () => {
  assert.deepEqual(codes({
    from: "sender@example.com",
    html: "<p>Hello.</p>",
    inline: [{ source: { bytes: new Uint8Array() }, cid: "logo@example.com" }],
  }), ["htmlWithoutText", "inlineWithoutReference"]);

  assert.deepEqual(codes({
    from: "sender@example.com",
    html: '<img src="cid:missing@example.com">',
  }), ["htmlWithoutText", "referenceWithoutInline"]);

  assert.deepEqual(codes({
    from: "sender@example.com",
    text: "fallback",
    html: '<img src="cid:a%25b%3Fc@example.com">',
    inline: [{ source: { bytes: new Uint8Array() }, cid: "a%b?c@example.com" }],
  }), []);

  assert.deepEqual(codes({
    from: "sender@example.com",
    text: "fallback",
    html: '<img src="https://example.test/not-a-cid">',
  }), []);
});

test("duplicate recipients compare local-parts case-sensitively and domains case-insensitively", () => {
  assert.deepEqual(codes({
    from: "sender@example.com",
    text: "hello",
    to: ["Case@EXAMPLE.com"],
    cc: ["Case@example.COM"],
  }), ["duplicateRecipient"]);

  assert.deepEqual(codes({
    from: "sender@example.com",
    text: "hello",
    to: ["Case@example.com"],
    cc: ["case@example.com"],
  }), []);

  for (const [first, second] of [
    ["to", "cc"], ["to", "bcc"], ["cc", "bcc"], ["to", "to"], ["cc", "cc"], ["bcc", "bcc"],
  ]) {
    const input = { from: "sender@example.com", text: "hello" };
    input[first] = ["same@Example.com"];
    input[second] = first === second
      ? ["same@Example.com", "same@example.COM"]
      : ["same@example.COM"];
    assert.deepEqual(codes(input), ["duplicateRecipient"], `${first}/${second}`);
  }
});

test("all context-independent warnings are deterministic and ordered", () => {
  const input = {
    from: "sender@example.com",
    to: ["same@example.com"],
    bcc: ["same@EXAMPLE.com"],
    html: '<img src="cid:missing@example.com">',
    inline: [{ source: { text: "x" }, cid: "unused@example.com" }],
    attachments: [{ source: { bytes: new Uint8Array() } }],
    calendar: { method: "REQUEST", content: "opaque" },
    list: { unsubscribe: { url: "https://example.test/u" } },
  };
  const expected = [
    "htmlWithoutText",
    "inlineWithoutReference",
    "referenceWithoutInline",
    "duplicateRecipient",
    "attachmentWithoutFilename",
    "calendarWithoutText",
    "listUnsubscribeWithoutOneClick",
  ];
  assert.deepEqual(codes(input), expected);
  assert.deepEqual(codes(input), expected);
  assert.equal(Object.isFrozen(validateMessageInputKernel(input).warnings), true);
});

test("one-click, filenames and text suppress only their corresponding warnings", () => {
  assert.deepEqual(codes({
    from: "sender@example.com",
    text: "fallback",
    html: "<p>Hello</p>",
    attachments: [{ source: { text: "x" }, filename: "report.txt" }],
    calendar: { method: "PUBLISH", content: "opaque" },
    list: { unsubscribe: { url: "https://example.test/u", oneClick: true } },
  }), []);

  assert.deepEqual(codes({
    from: "sender@example.com",
    text: "hello",
    list: { unsubscribe: { mailto: "mailto:list@example.test" } },
  }), []);
});

test("blocked warning categories are not guessed by the context-free analyzer", () => {
  const observed = codes({
    from: "sender@example.com",
    bcc: ["hidden@example.com"],
    text: "hello",
    attachments: [{ source: { text: "x" }, filename: "résumé.pdf" }],
    date: new Date("2100-01-01T00:00:00Z"),
    messageId: "id@other.example",
    undisclosedRecipients: true,
  });
  for (const blocked of [
    "messageIdDomainMismatch",
    "nonAsciiFilenameCompat",
    "bccOnlyNoVisibleRecipients",
    "largeMessage",
    "dateFarFromNow",
  ]) {
    assert.equal(observed.includes(blocked), false, blocked);
  }
});
