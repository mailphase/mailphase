import assert from "node:assert/strict";
import test from "node:test";
import { cidUrl, contentId } from "../../dist/esm/index.js";

test("ContentId stores one bare representation and cidUrl applies RFC 2392 escaping", () => {
  const ordinary = contentId("logo@example.com");
  assert.equal(ordinary, "logo@example.com");
  assert.equal(cidUrl(ordinary), "cid:logo@example.com");

  const escaped = contentId("a%b?c@example.com");
  assert.equal(cidUrl(escaped), "cid:a%25b%3Fc@example.com");
  assert.equal(decodeURIComponent(cidUrl(escaped).slice(4)), escaped);
});

test("ambiguous and unsafe Content-ID representations are rejected", () => {
  for (const token of ["", "<logo@example.com>", "cid:logo@example.com", "logo\r@example.com", "logo\n@example.com", "logo\0@example.com", "logo id@example.com"]) {
    assert.throws(() => contentId(token), TypeError, JSON.stringify(token));
  }
});

test("contentId.random uses high-entropy Web Crypto bytes and returns valid bare IDs", () => {
  const first = contentId.random();
  const second = contentId.random();
  for (const id of [first, second]) {
    assert.ok(id.length > 40);
    assert.doesNotMatch(id, /[<>]/);
    assert.doesNotMatch(id, /^cid:/i);
    assert.equal(contentId(id), id);
    assert.equal(decodeURIComponent(cidUrl(id).slice(4)), id);
  }
  assert.notEqual(first, second);
});
