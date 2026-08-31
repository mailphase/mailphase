import assert from "node:assert/strict";
import test from "node:test";
import { HeaderInjectionError, contentId } from "../../dist/esm/index.js";
import { assembleMime } from "../../dist/esm/internal/mime-assembly.js";
import {
  normalizeAttachment,
  normalizeInlineResource,
} from "../../dist/esm/internal/content-validation.js";

const decoder = new TextDecoder();

function provider() {
  let index = 0;
  return { newBoundary: () => `--mp-b${index++}` };
}

function inline() {
  return normalizeInlineResource({
    source: { bytes: new Uint8Array([0, 1, 2]) },
    cid: "logo@example.com",
    mediaType: "image/png",
  });
}

function attachment(options = {}) {
  return normalizeAttachment({
    source: options.source ?? { bytes: new Uint8Array([0x6d, 0x70]) },
    mediaType: options.mediaType ?? "application/octet-stream",
    filename: options.filename ?? "report.bin",
    description: options.description,
    disposition: options.disposition,
  });
}

function successful(input) {
  const result = assembleMime({ ...input, boundaryProvider: input.boundaryProvider ?? provider() });
  assert.equal(result.status, "success");
  return result;
}

function assertCrlfOnly(value) {
  assert.doesNotMatch(value.replaceAll("\r\n", ""), /[\r\n]/u);
}

test("MIME part headers, CID brackets, Base64 and multipart layout are canonical", () => {
  const result = successful({ html: '<img src="cid:logo@example.com">', inline: [inline()] });
  const text = decoder.decode(result.bytes);
  assert.equal(text, [
    'Content-Type: multipart/related; boundary="--mp-b0"; type="text/html"',
    "Content-Transfer-Encoding: 7bit",
    "",
    "----mp-b0",
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: 7bit",
    "",
    '<img src="cid:logo@example.com">',
    "----mp-b0",
    "Content-Type: image/png",
    "Content-Transfer-Encoding: base64",
    "Content-Disposition: inline",
    "Content-ID: <logo@example.com>",
    "",
    "AAEC",
    "----mp-b0--",
    "",
  ].join("\r\n"));
  assertCrlfOnly(text);
  assert.equal(result.structure.children[1].cid, contentId("logo@example.com"));
  assert.doesNotMatch(String(result.structure.children[1].cid), /[<>]|^cid:/u);
  assert.equal(result.size, result.bytes.byteLength);
});

test("text leaves integrate 7bit, quoted-printable and preferEightBit requirements", () => {
  const ascii = successful({ text: "plain" });
  assert.equal(ascii.structure.encoding, "7bit");
  assert.deepEqual(ascii.requires, []);
  assert.match(decoder.decode(ascii.bytes), /\r\n\r\nplain\r\n$/u);

  const qp = successful({ text: "Café" });
  assert.equal(qp.structure.encoding, "quoted-printable");
  assert.deepEqual(qp.requires, []);
  assert.match(decoder.decode(qp.bytes), /Caf=C3=A9\r\n$/u);

  const eight = successful({ text: "Café", transferEncoding: "preferEightBit" });
  assert.equal(eight.structure.encoding, "8bit");
  assert.deepEqual(eight.requires, ["eightBitMime"]);

  const nested = successful({
    text: "plain",
    html: "Café",
    transferEncoding: "preferEightBit",
  });
  assert.deepEqual(nested.requires, ["eightBitMime"]);
});

test("safe ASCII attachment metadata uses the committed MIME part order", () => {
  const result = successful({
    attachments: [attachment({
      filename: "report.bin",
      description: "Binary report",
      disposition: "inline",
    })],
  });
  assert.equal(decoder.decode(result.bytes), [
    'Content-Type: application/octet-stream; name="report.bin"',
    "Content-Transfer-Encoding: base64",
    'Content-Disposition: inline; filename="report.bin"',
    "Content-Description: Binary report",
    "",
    "bXA=",
    "",
  ].join("\r\n"));
  assert.deepEqual(result.structure, {
    contentType: "application/octet-stream",
    disposition: "inline",
    filename: "report.bin",
    encoding: "base64",
  });
});

test("text attachment sources use the text transfer kernel while bytes stay binary", () => {
  const textAttachment = successful({
    attachments: [attachment({
      source: { text: "Second attachment." },
      mediaType: "text/plain",
      filename: "notes.txt",
    })],
  });
  assert.equal(textAttachment.structure.encoding, "7bit");
  assert.match(
    decoder.decode(textAttachment.bytes),
    /^Content-Type: text\/plain; charset=UTF-8; name="notes\.txt"\r\n/u,
  );
  assert.match(decoder.decode(textAttachment.bytes), /Second attachment\.\r\n$/u);
});

test("MimeNode reporting is deeply frozen and cannot alter emitted bytes", () => {
  const result = successful({ text: "text", html: "html", inline: [inline()], attachments: [attachment()] });
  const before = result.bytes.slice();
  const visit = (node) => {
    assert.ok(Object.isFrozen(node));
    if (node.children !== undefined) {
      assert.ok(Object.isFrozen(node.children));
      for (const child of node.children) visit(child);
    }
  };
  visit(result.structure);
  assert.throws(() => { result.structure.contentType = "hostile/type"; }, TypeError);
  assert.throws(() => { result.structure.children.push({}); }, TypeError);
  assert.deepEqual(result.bytes, before);
});

test("hostile MIME metadata is refused even when validation is deliberately bypassed", () => {
  const hostile = [
    { mediaType: "application/octet-stream\r\nX-Evil: yes", filename: "safe.bin" },
    { mediaType: "application/octet-stream", filename: "safe\r\nX-Evil.bin" },
    { mediaType: "application/octet-stream", filename: "safe.bin", description: "safe\nX-Evil" },
  ];
  for (const probe of hostile) {
    const forged = {
      source: { kind: "bytes", bytes: new Uint8Array([1]) },
      disposition: "attachment",
      ...probe,
    };
    assert.throws(
      () => assembleMime({ attachments: [forged], boundaryProvider: provider() }),
      (error) => error instanceof HeaderInjectionError && error.code === "MP_HEADER_INJECTION",
    );
  }
});

test("identical in-memory input produces identical bytes, structure, requirements and size", () => {
  const input = { text: "text", html: "Café", inline: [inline()], attachments: [attachment()] };
  const first = successful(input);
  for (let iteration = 0; iteration < 20; iteration += 1) {
    const next = successful(input);
    assert.deepEqual(next.bytes, first.bytes);
    assert.deepEqual(next.structure, first.structure);
    assert.deepEqual(next.requires, first.requires);
    assert.equal(next.size, first.size);
  }
});
