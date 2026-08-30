import assert from "node:assert/strict";
import test from "node:test";
import {
  HeaderInjectionError,
  InvalidListUnsubscribeError,
  ReservedHeaderError,
} from "../../dist/esm/index.js";
import {
  RESERVED_HEADER_NAMES,
  normalizeCustomHeaders,
  validateUnstructuredHeaderValue,
} from "../../dist/esm/internal/header-validation.js";
import { normalizeListHeaders } from "../../dist/esm/internal/list-validation.js";

function capture(operation, Constructor) {
  try {
    operation();
  } catch (error) {
    assert.ok(error instanceof Constructor, `${error?.constructor?.name} should be ${Constructor.name}`);
    return error;
  }
  assert.fail(`expected ${Constructor.name}`);
}

test("every frozen custom-header reservation is case-insensitive", () => {
  for (const canonical of RESERVED_HEADER_NAMES) {
    for (const spelling of new Set([canonical, canonical.toLowerCase(), canonical.toUpperCase()])) {
      const error = capture(() => normalizeCustomHeaders({ [spelling]: "value" }), ReservedHeaderError);
      assert.equal(error.code, "MP_RESERVED_HEADER", spelling);
      assert.match(error.message, new RegExp(spelling.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"));
    }
  }
});

test("custom field names use one strict ASCII field-name grammar", () => {
  for (const name of ["", "X Bad", "X:Bad", "X\tBad", "X\u007fBad", "X-Ünicode"]) {
    assert.throws(() => normalizeCustomHeaders({ [name]: "value" }), TypeError, JSON.stringify(name));
  }
  for (const name of ["X\rBad", "X\nBad", "X\0Bad"]) {
    const error = capture(() => normalizeCustomHeaders({ [name]: "value" }), HeaderInjectionError);
    assert.equal(error.code, "MP_HEADER_INJECTION");
  }
  assert.deepEqual(normalizeCustomHeaders({ "X-Campaign-Id": "spring" }), [{
    name: "X-Campaign-Id",
    lookupName: "x-campaign-id",
    value: "spring",
  }]);
});

test("subject and every custom-header value path reject CR, LF and NUL", () => {
  for (const control of ["\r", "\n", "\0"]) {
    for (const value of [`${control}value`, `val${control}ue`, `value${control}`]) {
      for (const operation of [
        () => validateUnstructuredHeaderValue("subject", value),
        () => normalizeCustomHeaders({ "X-Test": value }),
        () => normalizeCustomHeaders({ "X-Test": ["safe", value] }),
      ]) {
        const error = capture(operation, HeaderInjectionError);
        assert.equal(error.code, "MP_HEADER_INJECTION");
      }
    }
  }

  const instant = new Date("2026-01-01T00:00:00.000Z");
  const normalized = normalizeCustomHeaders({ "X-Date": instant, "X-Count": 4 });
  assert.deepEqual(normalized[0].value, {
    kind: "date",
    epochMilliseconds: instant.getTime(),
  });
  assert.equal(Object.isFrozen(normalized[0].value), true);
  assert.equal(normalized[1].value, 4);
  assert.throws(() => normalizeCustomHeaders({ "X-Date": new Date(Number.NaN) }), TypeError);
});

test("structured List fields reject injection and enforce explicit HTTPS one-click", () => {
  const injectionInputs = [
    { unsubscribe: { url: "https://example.test/u\r\nX-Bad: yes" } },
    { unsubscribe: { mailto: "mailto:list@example.test\nX-Bad: yes" } },
    { id: "list.example\0bad" },
    { help: "https://example.test/help\r" },
    { subscribe: "mailto:list@example.test\n" },
    { post: "mailto:list@example.test\r" },
    { owner: "mailto:owner@example.test\n" },
    { archive: "https://example.test/archive\0" },
  ];
  for (const input of injectionInputs) {
    const error = capture(() => normalizeListHeaders(input), HeaderInjectionError);
    assert.equal(error.code, "MP_HEADER_INJECTION");
  }

  for (const unsubscribe of [
    { oneClick: true },
    { mailto: "mailto:list@example.test", oneClick: true },
    { url: "http://example.test/u", oneClick: true },
    { url: "not a url", oneClick: true },
  ]) {
    const error = capture(
      () => normalizeListHeaders({ unsubscribe }),
      InvalidListUnsubscribeError,
    );
    assert.equal(error.code, "MP_INVALID_LIST_UNSUBSCRIBE");
  }

  const normalized = normalizeListHeaders({
    unsubscribe: {
      url: "https://example.test/u",
      mailto: "mailto:list@example.test",
      oneClick: true,
    },
    post: false,
  });
  assert.equal(Object.isFrozen(normalized), true);
  assert.equal(Object.isFrozen(normalized.unsubscribe), true);
  assert.throws(() => { normalized.unsubscribe.url = "https://attacker.test"; }, TypeError);
  assert.throws(() => normalizeListHeaders({ unsubscribe: {}, extra: true }), TypeError);
});

test("fixed-seed header-safety probes are reproducible", () => {
  let state = 0x4d503342;
  const next = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state >>> 0;
  };
  const controls = ["\r", "\n", "\0"];
  const base = "campaign-safe-value";

  for (let iteration = 0; iteration < 384; iteration += 1) {
    const position = next() % (base.length + 1);
    const control = controls[next() % controls.length];
    const value = `${base.slice(0, position)}${control}${base.slice(position)}`;
    const error = capture(() => normalizeCustomHeaders({ "X-Probe": value }), HeaderInjectionError);
    assert.equal(error.code, "MP_HEADER_INJECTION", `seed iteration ${iteration}`);
  }
});
