import assert from "node:assert/strict";
import test from "node:test";
import {
  HeaderInjectionError,
  InvalidAddressError,
  envelopeMailbox,
  mailbox,
  parseMailbox,
  parseMailboxList,
} from "../../dist/esm/index.js";
import { normalizeAddrSpec } from "../../dist/esm/internal/address-parser.js";

const invalid = (value) => assert.throws(value, InvalidAddressError);

function thrown(value, constructor) {
  try {
    value();
  } catch (error) {
    assert.ok(error instanceof constructor);
    return error;
  }
  assert.fail(`expected ${constructor.name}`);
}

test("the narrow reader accepts the three frozen familiar mailbox forms", () => {
  assert.deepEqual(parseMailbox("dana@example.com"), { address: "dana@example.com" });
  assert.deepEqual(parseMailbox("Dana Example <dana@example.com>"), {
    address: "dana@example.com",
    name: "Dana Example",
  });
  assert.deepEqual(parseMailbox('"Doe, Dana" <dana@example.com>'), {
    address: "dana@example.com",
    name: "Doe, Dana",
  });
});

test("list parsing splits only grammar-level commas", () => {
  assert.deepEqual(
    parseMailboxList('"Doe, Dana" <dana@example.com>, sam@example.com, Zoë <zoe@example.com>'),
    [
      { address: "dana@example.com", name: "Doe, Dana" },
      { address: "sam@example.com" },
      { address: "zoe@example.com", name: "Zoë" },
    ],
  );
  assert.deepEqual(parseMailbox('"Doe, \\"Dana\\"" <dana@example.com>'), {
    address: "dana@example.com",
    name: 'Doe, "Dana"',
  });
  invalid(() => parseMailbox('"unterminated <dana@example.com>'));
  invalid(() => parseMailboxList("dana@example.com,"));
});

test("construction and parsing use the same addr-spec interpretation", () => {
  assert.deepEqual(mailbox("Dana@BÜCHER.example", "Dana"), {
    address: "Dana@bücher.example",
    name: "Dana",
  });
  assert.deepEqual(parseMailbox("Dana@BÜCHER.example"), { address: "Dana@bücher.example" });
  assert.equal(envelopeMailbox("Dana@BÜCHER.example"), "Dana@bücher.example");
  invalid(() => envelopeMailbox("Dana <dana@example.com>"));
});

test("local-part dot-atom boundaries and case preservation are enforced", () => {
  assert.equal(envelopeMailbox("Case.Sensitive+tag@example.com"), "Case.Sensitive+tag@example.com");
  for (const value of [
    ".dana@example.com",
    "dana.@example.com",
    "da..na@example.com",
    "-dana@example.com",
    "dana example@example.com",
    "dana@@example.com",
    " dana@example.com",
    "dana@example.com ",
  ]) {
    invalid(() => envelopeMailbox(value));
    invalid(() => parseMailbox(value));
  }
});

test("the 64-octet local and 254-octet addr-spec limits are exact", () => {
  const domainOfLength = (length) => {
    const labels = [];
    let remaining = length;
    while (remaining > 0) {
      const size = Math.min(63, remaining);
      labels.push("d".repeat(size));
      remaining -= size;
      if (remaining > 0) remaining -= 1;
    }
    return labels.join(".");
  };

  assert.equal(envelopeMailbox(`${"l".repeat(64)}@example.com`).length, 76);
  invalid(() => envelopeMailbox(`${"l".repeat(65)}@example.com`));

  const exactly254 = `${"l".repeat(64)}@${domainOfLength(189)}`;
  const exactly255 = `${"l".repeat(64)}@${domainOfLength(190)}`;
  assert.equal(new TextEncoder().encode(exactly254).byteLength, 254);
  assert.equal(envelopeMailbox(exactly254), exactly254);
  assert.equal(new TextEncoder().encode(exactly255).byteLength, 255);
  invalid(() => envelopeMailbox(exactly255));
});

test("quoted local-parts are off publicly and use the same internal grammar when later enabled", () => {
  invalid(() => parseMailbox('"weird name"@example.com'));
  assert.equal(
    normalizeAddrSpec('"weird name"@example.com', { allowQuotedLocalPart: true }).address,
    '"weird name"@example.com',
  );
  for (const character of ["<", ">", ";", ",", "\\", '"']) {
    invalid(() =>
      normalizeAddrSpec(`"bad${character}local"@example.com`, { allowQuotedLocalPart: true }),
    );
  }
});

test("groups, comments, routes, literals and tolerant repair are refused", () => {
  for (const value of [
    "Friends: dana@example.com;",
    "Dana (work) <dana@example.com>",
    "@old.example:dana@example.com",
    "dana@[192.0.2.1]",
    "Dana < dana@example.com >",
    "Dana <dana@example.com> trailing",
  ]) {
    invalid(() => parseMailbox(value));
  }
});

test("CR, LF and NUL are security errors at every public address boundary", () => {
  const probes = [
    () => mailbox("da\rna@example.com"),
    () => mailbox("dana@exam\nple.com"),
    () => mailbox("dana@example.com", "Da\0na"),
    () => parseMailbox("Dana\r <dana@example.com>"),
    () => parseMailboxList("dana@example.com,\nsam@example.com"),
    () => envelopeMailbox("dana@example.com\0"),
  ];
  for (const probe of probes) {
    const error = thrown(probe, HeaderInjectionError);
    assert.equal(error.code, "MP_HEADER_INJECTION");
  }
});

test("returned mailbox values and list arrays are frozen at runtime", () => {
  const built = mailbox("dana@example.com", "Dana");
  const parsed = parseMailbox("Dana <dana@example.com>");
  const list = parseMailboxList("dana@example.com, sam@example.com");
  assert.equal(Object.isFrozen(built), true);
  assert.equal(Object.isFrozen(parsed), true);
  assert.equal(Object.isFrozen(list), true);
  assert.equal(Object.isFrozen(list[0]), true);
  assert.throws(() => { built.name = "Changed"; }, TypeError);
  assert.throws(() => { parsed.address = "attacker@example.com"; }, TypeError);
  assert.throws(() => { list.push(mailbox("third@example.com")); }, TypeError);
  assert.throws(() => { list[0].address = "attacker@example.com"; }, TypeError);
});
