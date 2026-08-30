/**
 * The capability representation adapter.
 *
 * Two vocabularies name the same eight semantic capabilities:
 *
 * - the **TypeScript** representation — the camelCase `Capability` union of Product Doctrine §20.1,
 *   which is what `@mailphase/message` exports and what application code writes;
 * - the **protocol / corpus** representation — the SMTP extension keywords used by §6.2, §7.5,
 *   §9.3, §9.4 and by the frozen 70-case conformance catalog, which is what a language-neutral
 *   corpus must use because `SMTPUTF8` is the protocol's own name for the thing.
 *
 * Six of the eight are spelled identically in both. Exactly two differ, and they differ because a
 * registered SMTP extension keyword has a canonical form that no language's naming convention gets
 * to overrule: `SMTPUTF8` (RFC 6531) and `8BITMIME` (RFC 6152).
 *
 * This adapter is the whole of the resolution of `CONTRADICTION-001`. It is an
 * **implementation-governance** decision, not a product-semantic one: nothing about what Mailphase
 * *does* changed, the corpus was not rewritten, and the doctrine's protocol examples were not
 * rewritten. See `docs/implementation-decisions/0001-capability-representation.md`.
 *
 * It lives in `tools/` and not in `@mailphase/conformance`, because that package is data and must
 * stay data (§23.1). A corpus that shipped executable mapping logic would be an implementation of
 * itself.
 */

/**
 * Every capability, in both representations. Exhaustive by construction and asserted exhaustive
 * against the compiled `Capability` union by `test/capability-map.test.mjs`.
 */
export const CAPABILITY_REPRESENTATIONS = Object.freeze([
  { typescript: "rawMime", corpus: "rawMime", differs: false },
  { typescript: "customEnvelope", corpus: "customEnvelope", differs: false },
  { typescript: "bccWithoutHeader", corpus: "bccWithoutHeader", differs: false },
  {
    typescript: "smtpUtf8",
    corpus: "SMTPUTF8",
    differs: true,
    extension: "RFC 6531 — the SMTPUTF8 SMTP extension keyword",
  },
  {
    typescript: "eightBitMime",
    corpus: "8BITMIME",
    differs: true,
    extension: "RFC 6152 — the 8BITMIME SMTP extension keyword",
  },
  { typescript: "dsn", corpus: "dsn", differs: false },
  { typescript: "idempotencyKeys", corpus: "idempotencyKeys", differs: false },
  { typescript: "scheduledSend", corpus: "scheduledSend", differs: false },
]);

/** The TypeScript literals, in §20.1 order. */
export const TYPESCRIPT_CAPABILITIES = Object.freeze(
  CAPABILITY_REPRESENTATIONS.map((c) => c.typescript),
);

/** The corpus symbols, in the same order. */
export const CORPUS_CAPABILITIES = Object.freeze(CAPABILITY_REPRESENTATIONS.map((c) => c.corpus));

/** Only the pairs whose two representations differ. These are the ones that needed a decision. */
export const DIFFERING_REPRESENTATIONS = Object.freeze(
  CAPABILITY_REPRESENTATIONS.filter((c) => c.differs),
);

const TO_CORPUS = new Map(CAPABILITY_REPRESENTATIONS.map((c) => [c.typescript, c.corpus]));
const FROM_CORPUS = new Map(CAPABILITY_REPRESENTATIONS.map((c) => [c.corpus, c.typescript]));

/**
 * TypeScript literal → corpus symbol.
 * @throws on an unknown capability, because a silent pass-through would let a typo travel.
 */
export function toCorpusSymbol(capability) {
  const symbol = TO_CORPUS.get(capability);
  if (symbol === undefined) {
    throw new Error(
      `unknown TypeScript capability "${capability}"; the frozen §20.1 union is ${TYPESCRIPT_CAPABILITIES.join(", ")}`,
    );
  }
  return symbol;
}

/**
 * Corpus symbol → TypeScript literal.
 * @throws on an unknown symbol.
 */
export function fromCorpusSymbol(symbol) {
  const capability = FROM_CORPUS.get(symbol);
  if (capability === undefined) {
    throw new Error(
      `unknown corpus capability symbol "${symbol}"; the corpus uses ${CORPUS_CAPABILITIES.join(", ")}`,
    );
  }
  return capability;
}

/** Map a whole requirement set, preserving order. */
export const toCorpusSymbols = (capabilities) => capabilities.map(toCorpusSymbol);

/** Map a whole corpus requirement set, preserving order. */
export const fromCorpusSymbols = (symbols) => symbols.map(fromCorpusSymbol);
