import assert from "node:assert/strict";
import test from "node:test";
import { InvalidAddressError } from "../../dist/esm/index.js";
import { normalizeAddrSpec } from "../../dist/esm/internal/address-parser.js";
import { normalizeDomain } from "../../dist/esm/internal/idna.js";

test("U-labels convert to A-labels and A-labels round-trip to the same interpretation", () => {
  const unicode = normalizeDomain("BÜCHER.example");
  const ascii = normalizeDomain("xn--bcher-kva.example");
  assert.deepEqual(unicode, {
    uLabel: "bücher.example",
    aLabel: "xn--bcher-kva.example",
    international: true,
  });
  assert.deepEqual(ascii, unicode);
  assert.deepEqual(normalizeDomain("bu\u0308cher.example"), unicode);
});

test("mixed ASCII/non-ASCII domains retain one U-label and A-label pair", () => {
  assert.deepEqual(normalizeDomain("Shop.BÜCHER.Example"), {
    uLabel: "shop.bücher.example",
    aLabel: "shop.xn--bcher-kva.example",
    international: true,
  });
});

test("invalid IDNA labels are rejected without tolerant mapping", () => {
  for (const domain of [
    "-bad.example",
    "bad-.example",
    "bad..example",
    ".bad.example",
    "bad.example.",
    `${"a".repeat(64)}.example`,
    "has_underscore.example",
    "snowman☃.example",
    "xn--.example",
    "xn--not-valid-.example",
  ]) {
    assert.throws(() => normalizeDomain(domain), InvalidAddressError, domain);
  }
});

test("SMTPUTF8 metadata depends on the local-part, not a U-label domain", () => {
  const domainOnly = normalizeAddrSpec("user@bücher.example");
  assert.equal(domainOnly.requiresSmtpUtf8, false);
  assert.equal(domainOnly.domain.aLabel, "xn--bcher-kva.example");

  const unicodeLocal = normalizeAddrSpec("jörg@example.com");
  assert.equal(unicodeLocal.requiresSmtpUtf8, true);

  const mixed = [normalizeAddrSpec("ascii@example.com"), normalizeAddrSpec("受信@example.com")];
  assert.equal(mixed.some((address) => address.requiresSmtpUtf8), true);
});
