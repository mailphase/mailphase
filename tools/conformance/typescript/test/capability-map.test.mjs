/**
 * The capability representation adapter, and the corpus cases it has to keep faithful.
 *
 * `CONTRADICTION-001` was closed by admitting that both spellings are right in their own domain and
 * writing the mapping down, rather than by rewriting either authority. The tests below are what
 * make that a resolution instead of a claim: they assert the mapping is total, injective, and
 * exhaustive against the *compiled* `Capability` union, and that the four frozen corpus cases whose
 * expectations depend on it still mean what they meant before.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  CAPABILITY_REPRESENTATIONS,
  CORPUS_CAPABILITIES,
  DIFFERING_REPRESENTATIONS,
  TYPESCRIPT_CAPABILITIES,
  fromCorpusSymbol,
  fromCorpusSymbols,
  toCorpusSymbol,
  toCorpusSymbols,
} from "../capability-map.mjs";
import { DEFAULT_CORPUS_DIR, alternatives, loadCorpus } from "../../lib/corpus.mjs";
import {
  createMessageProgram,
  loadTypeScript,
  unionMembers,
} from "../../../workspace/lib/typescript-surface.mjs";

test("the two representations differ in exactly two places, and both are SMTP extension keywords", () => {
  assert.deepEqual(
    DIFFERING_REPRESENTATIONS.map((c) => [c.typescript, c.corpus]),
    [
      ["smtpUtf8", "SMTPUTF8"],
      ["eightBitMime", "8BITMIME"],
    ],
  );
  for (const c of DIFFERING_REPRESENTATIONS) {
    assert.match(c.extension, /^RFC \d+ —/, "a differing spelling must cite the extension it names");
  }
  const identical = CAPABILITY_REPRESENTATIONS.filter((c) => !c.differs);
  assert.equal(identical.length, 6);
  for (const c of identical) assert.equal(c.typescript, c.corpus);
});

test("the mapping round-trips in both directions for every capability", () => {
  for (const { typescript, corpus } of CAPABILITY_REPRESENTATIONS) {
    assert.equal(toCorpusSymbol(typescript), corpus);
    assert.equal(fromCorpusSymbol(corpus), typescript);
    assert.equal(fromCorpusSymbol(toCorpusSymbol(typescript)), typescript);
    assert.equal(toCorpusSymbol(fromCorpusSymbol(corpus)), corpus);
  }
});

test("the mapping is injective in both directions", () => {
  assert.equal(new Set(TYPESCRIPT_CAPABILITIES).size, TYPESCRIPT_CAPABILITIES.length);
  assert.equal(new Set(CORPUS_CAPABILITIES).size, CORPUS_CAPABILITIES.length);
});

test("sets map as a whole, preserving order", () => {
  assert.deepEqual(toCorpusSymbols(["smtpUtf8", "dsn", "eightBitMime"]), ["SMTPUTF8", "dsn", "8BITMIME"]);
  assert.deepEqual(fromCorpusSymbols(["SMTPUTF8", "dsn", "8BITMIME"]), ["smtpUtf8", "dsn", "eightBitMime"]);
  assert.deepEqual(toCorpusSymbols([]), []);
});

test("an unknown token is refused rather than passed through", () => {
  // A silent pass-through is how a typo becomes a permanent expectation.
  assert.throws(() => toCorpusSymbol("SMTPUTF8"), /unknown TypeScript capability "SMTPUTF8"/);
  assert.throws(() => fromCorpusSymbol("smtpUtf8"), /unknown corpus capability symbol "smtpUtf8"/);
  assert.throws(() => toCorpusSymbol("chunking"), /unknown TypeScript capability/);
  assert.throws(() => fromCorpusSymbol("CHUNKING"), /unknown corpus capability symbol/);
});

test("the mapping is exhaustive against the compiled Capability union", () => {
  // Read from the type checker, not from the source text: if someone adds a member to the union,
  // this fails until the mapping names it.
  const ts = loadTypeScript();
  const program = createMessageProgram(ts);
  const compiled = unionMembers(ts, program, "Capability");
  assert.deepEqual([...compiled].sort(), [...TYPESCRIPT_CAPABILITIES].sort());
});

test("every capability the frozen corpus requires maps to a TypeScript capability", () => {
  const corpus = loadCorpus();
  assert.deepEqual(corpus.errors, []);

  const seen = new Set();
  for (const c of corpus.cases) {
    for (const alt of alternatives(c.expect)) {
      for (const symbol of alt.requires ?? []) {
        seen.add(symbol);
        assert.doesNotThrow(
          () => fromCorpusSymbol(symbol),
          `case ${c.id} requires "${symbol}", which the adapter does not know`,
        );
      }
    }
  }
  // The corpus only ever needed these two; the assertion records that fact so that a third one
  // appearing is a deliberate change rather than a surprise.
  assert.deepEqual([...seen].sort(), ["8BITMIME", "SMTPUTF8", "bccWithoutHeader"]);
});

test("the four cases named by CONTRADICTION-001 keep their meaning under the mapping", () => {
  const corpus = loadCorpus();
  const byId = new Map(corpus.cases.map((c) => [c.id, c]));

  /** The corpus symbols a case requires, on its single expectation. */
  const requires = (id) => {
    const c = byId.get(id);
    assert.ok(c, `case ${id} is missing from the corpus`);
    const alts = alternatives(c.expect);
    assert.equal(alts.length, 1);
    return alts[0].requires;
  };

  assert.deepEqual(requires("uni.06"), ["SMTPUTF8"]);
  assert.deepEqual(fromCorpusSymbols(requires("uni.06")), ["smtpUtf8"]);

  assert.deepEqual(requires("cte.06"), ["8BITMIME"]);
  assert.deepEqual(fromCorpusSymbols(requires("cte.06")), ["eightBitMime"]);

  assert.deepEqual(requires("eai.02"), ["SMTPUTF8"]);
  assert.deepEqual(fromCorpusSymbols(requires("eai.02")), ["smtpUtf8"]);

  assert.deepEqual(requires("eai.03"), ["SMTPUTF8"]);
  assert.deepEqual(fromCorpusSymbols(requires("eai.03")), ["smtpUtf8"]);

  // And the case that deliberately requires nothing still requires nothing.
  assert.deepEqual(requires("uni.05"), []);
  assert.deepEqual(requires("eai.01"), []);
});

test("the frozen corpus was not rewritten to accommodate TypeScript", () => {
  // The resolution's whole claim is that neither authority moved. If a future change were to
  // camelCase the corpus, this is where it would be caught.
  const catalog = JSON.parse(
    readFileSync(join(DEFAULT_CORPUS_DIR, "catalog", "conformance-corpus.json"), "utf8"),
  );
  const uni06 = catalog.cases.find((c) => c.id === "uni.06");
  const cte06 = catalog.cases.find((c) => c.id === "cte.06");
  assert.equal(uni06.expect, "golden+requires:[SMTPUTF8]");
  assert.equal(cte06.expect, "golden+requires:[8BITMIME]");

  const raw = readFileSync(join(DEFAULT_CORPUS_DIR, "cases", "uni.06.json"), "utf8");
  assert.match(raw, /"SMTPUTF8"/);
  assert.doesNotMatch(raw, /"smtpUtf8"/);
});

test("the four affected cases still carry their CONTRADICTION-001 marker", () => {
  // The marker stays: the corpus's own record of *why* it spells these two the way it does is not
  // erased by the TypeScript side having made its choice. `CONTRADICTIONS.md` now carries a dated
  // RESOLVED section rather than a deletion.
  const corpus = loadCorpus();
  const marked = corpus.cases
    .filter((c) => (c.unresolved ?? []).includes("CONTRADICTION-001"))
    .map((c) => c.id)
    .sort();
  assert.deepEqual(marked, ["cte.06", "eai.02", "eai.03", "uni.06"]);

  const contradictions = readFileSync(join(DEFAULT_CORPUS_DIR, "CONTRADICTIONS.md"), "utf8");
  assert.match(contradictions, /## CONTRADICTION-001/);
  assert.match(contradictions, /RESOLVED/);
  assert.match(contradictions, /0001-capability-representation\.md/);
});
