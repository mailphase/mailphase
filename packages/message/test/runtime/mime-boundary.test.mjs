import assert from "node:assert/strict";
import test from "node:test";
import { BoundaryCollisionError } from "../../dist/esm/index.js";
import { assembleMime } from "../../dist/esm/internal/mime-assembly.js";
import { normalizeAttachment, normalizeInlineResource } from "../../dist/esm/internal/content-validation.js";

function resource() {
  return normalizeInlineResource({
    source: { bytes: new Uint8Array([0, 1, 2]) },
    cid: "logo@example.com",
    mediaType: "image/png",
  });
}

function attachment() {
  return normalizeAttachment({
    source: { bytes: new Uint8Array([3, 4, 5]) },
    filename: "report.bin",
    mediaType: "application/octet-stream",
  });
}

function capture(operation) {
  try {
    operation();
  } catch (error) {
    return error;
  }
  assert.fail("expected an error");
}

test("multipart boundaries are allocated once in deterministic pre-order tree paths", () => {
  const calls = [];
  let counter = 0;
  const result = assembleMime({
    text: "text",
    html: "html",
    inline: [resource()],
    attachments: [attachment()],
    boundaryProvider: {
      newBoundary(path) {
        assert.ok(Object.isFrozen(path));
        calls.push([...path]);
        return `--mp-b${counter++}`;
      },
    },
  });
  assert.equal(result.status, "success");
  assert.deepEqual(calls, [[], [0], [0, 1]]);
  const text = new TextDecoder().decode(result.bytes);
  for (const boundary of ["--mp-b0", "--mp-b1", "--mp-b2"]) {
    assert.match(text, new RegExp(`boundary="${boundary}"`, "u"));
    assert.match(text, new RegExp(`--${boundary}--\\r\\n`, "u"));
  }
});

test("invalid and overlength boundary values are rejected before emission", () => {
  for (const invalid of ["", "ends ", "has\ttab", "has\rcr", 'has"quote', "x".repeat(71)]) {
    assert.throws(
      () => assembleMime({
        text: "text",
        html: "html",
        boundaryProvider: { newBoundary: () => invalid },
      }),
      /boundary must be 1-70 RFC bchars/u,
    );
  }
  const exact = assembleMime({
    text: "text",
    html: "html",
    boundaryProvider: { newBoundary: () => "x".repeat(70) },
  });
  assert.equal(exact.status, "success");
  const headerBlock = new TextDecoder().decode(exact.bytes).split("\r\n\r\n", 1)[0];
  const contentTypeLines = headerBlock.split("\r\n").filter((line, index) => index === 0 || line.startsWith(" "));
  assert.equal(contentTypeLines.length, 2);
  assert.ok(new TextEncoder().encode(contentTypeLines[0]).byteLength <= 78);
  assert.match(contentTypeLines[1], /^ boundary="x{70}"$/u);
  assert.ok(new TextEncoder().encode(contentTypeLines[1]).byteLength <= 998);
});

test("peer and nested boundaries can never be reused", () => {
  const error = capture(() => assembleMime({
    text: "text",
    html: "html",
    inline: [resource()],
    attachments: [attachment()],
    boundaryProvider: { newBoundary: () => "--same" },
  }));
  assert.ok(error instanceof BoundaryCollisionError);
  assert.equal(error.code, "MP_BOUNDARY_COLLISION");
});

test("bnd.02 takes the frozen permitted collision-error branch", () => {
  const error = capture(() => assembleMime({
    text: "----mp-b0",
    html: "<p>Hello.</p>",
    boundaryProvider: { newBoundary: () => "--mp-b0" },
  }));
  assert.ok(error instanceof BoundaryCollisionError);
  assert.equal(error.name, "BoundaryCollisionError");
  assert.equal(error.code, "MP_BOUNDARY_COLLISION");
  assert.match(error.message, /--mp-b0/u);
});

test("delimiter prefixes and collisions inside nested multiparts are refused", () => {
  const prefix = capture(() => assembleMime({
    text: "----mp-b0-suffix",
    html: "html",
    boundaryProvider: { newBoundary: () => "--mp-b0" },
  }));
  assert.ok(prefix instanceof BoundaryCollisionError);

  let counter = 0;
  const nested = capture(() => assembleMime({
    text: "plain",
    html: "----mp-b1",
    inline: [resource()],
    boundaryProvider: { newBoundary: () => `--mp-b${counter++}` },
  }));
  assert.ok(nested instanceof BoundaryCollisionError);
  assert.match(nested.message, /--mp-b1/u);
});

test("multipart layout has no preamble, epilogue, or newline drift", () => {
  const result = assembleMime({
    text: "text",
    html: "html",
    boundaryProvider: { newBoundary: () => "--mp-b0" },
  });
  assert.equal(result.status, "success");
  const text = new TextDecoder().decode(result.bytes);
  const body = text.slice(text.indexOf("\r\n\r\n") + 4);
  assert.ok(body.startsWith("----mp-b0\r\n"));
  assert.ok(body.endsWith("----mp-b0--\r\n"));
  assert.doesNotMatch(text.replaceAll("\r\n", ""), /[\r\n]/u);
  assert.equal((text.match(/----mp-b0--\r\n/gu) ?? []).length, 1);
});
