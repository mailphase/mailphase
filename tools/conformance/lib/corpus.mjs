/**
 * Load and validate the language-neutral conformance corpus.
 *
 * The corpus directory is the authority. This module reads it, checks it against the v1
 * structural schemas, and then applies the semantic checks that a structural schema cannot
 * express (counts, identity, reference integrity, byte integrity of goldens).
 *
 * Nothing here knows what Mailphase does. It knows what a well-formed corpus looks like.
 */

import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validate } from "./json-schema.mjs";

const here = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(here, "..", "..", "..");
export const DEFAULT_CORPUS_DIR = join(REPO_ROOT, "conformance", "v1");

/** The frozen shape of corpus v1 (Product Doctrine §23.2). Drift from this is a failure. */
export const FROZEN_CASE_COUNT = 70;
export const FROZEN_CATEGORY_COUNTS = Object.freeze({
  mime: 12, bcc: 5, uni: 6, file: 6, cid: 4, fold: 5, eol: 3,
  cte: 6, eai: 3, addr: 6, inj: 5, bnd: 2, mid: 3, dkim: 4,
});

export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function listFiles(dir) {
  try {
    return readdirSync(dir).filter((n) => statSync(join(dir, n)).isFile()).sort();
  } catch {
    return [];
  }
}

/** Every expectation alternative a case declares, flattened. */
export function alternatives(expect) {
  return Array.isArray(expect?.anyOf) ? expect.anyOf : [expect];
}

/**
 * Golden byte integrity, per conformance/v1/README.md. These are the properties every
 * authored golden must have to be a legal RFC 5322 message at all; a golden that Git,
 * an editor or a careless commit has damaged fails here rather than silently becoming
 * the new expectation.
 */
export function checkGoldenBytes(name, bytes) {
  const problems = [];
  for (let i = 0; i < bytes.length; i += 1) {
    if (bytes[i] === 0x0a && (i === 0 || bytes[i - 1] !== 0x0d)) {
      problems.push(`${name}: bare LF at offset ${i} (line endings must be CRLF, doctrine §9.1)`);
      break;
    }
    if (bytes[i] === 0x0d && bytes[i + 1] !== 0x0a) {
      problems.push(`${name}: bare CR at offset ${i} (a bare CR is never emitted, doctrine §9.1)`);
      break;
    }
  }
  if (bytes.length === 0) {
    problems.push(`${name}: empty golden`);
  } else if (!(bytes[bytes.length - 2] === 0x0d && bytes[bytes.length - 1] === 0x0a)) {
    problems.push(`${name}: does not end with CRLF`);
  }
  let lineStart = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    if (bytes[i] === 0x0a) {
      const len = i - 1 - lineStart;
      if (len > 998) {
        problems.push(`${name}: line at offset ${lineStart} is ${len} octets, over the 998 hard limit (doctrine §6.6)`);
      }
      lineStart = i + 1;
    }
  }
  return problems;
}

/**
 * Read the corpus at `dir` and report everything wrong with it.
 * @returns {{dir:string, catalog:object, cases:object[], goldens:Map<string,Buffer>,
 *            fixtures:Map<string,Buffer>, caseBytes:Map<string,Buffer>, errors:string[]}}
 */
export function loadCorpus(dir = DEFAULT_CORPUS_DIR, { expectFrozenCounts = true } = {}) {
  const errors = [];
  const caseSchema = readJson(join(dir, "schema", "conformance-case-v1.schema.json"));

  // --- authored case definitions ------------------------------------------------
  const caseFiles = listFiles(join(dir, "cases")).filter((n) => n.endsWith(".json"));
  const cases = [];
  const caseBytes = new Map();
  const seen = new Map();

  for (const file of caseFiles) {
    const path = join(dir, "cases", file);
    const bytes = readFileSync(path);
    let doc;
    try {
      doc = JSON.parse(bytes.toString("utf8"));
    } catch (e) {
      errors.push(`cases/${file}: not valid JSON — ${e.message}`);
      continue;
    }
    for (const problem of validate(doc, caseSchema, `cases/${file}`)) errors.push(problem);
    if (typeof doc.id !== "string") continue;

    if (seen.has(doc.id)) {
      errors.push(`duplicate case id "${doc.id}": declared by cases/${seen.get(doc.id)} and cases/${file}`);
      continue;
    }
    seen.set(doc.id, file);

    if (file !== `${doc.id}.json`) {
      errors.push(`cases/${file}: file name must be "${doc.id}.json" so that identity is visible on disk`);
    }
    if (doc.category !== doc.id.split(".")[0]) {
      errors.push(`${doc.id}: category "${doc.category}" does not match the id prefix`);
    }
    caseBytes.set(doc.id, bytes);
    cases.push(doc);
  }

  cases.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  // --- counts -------------------------------------------------------------------
  if (expectFrozenCounts && cases.length !== FROZEN_CASE_COUNT) {
    errors.push(`case-count drift: found ${cases.length}, the frozen corpus is ${FROZEN_CASE_COUNT} (doctrine §23.2)`);
  }
  const counts = {};
  for (const c of cases) counts[c.category] = (counts[c.category] ?? 0) + 1;
  if (expectFrozenCounts) {
    for (const [category, expected] of Object.entries(FROZEN_CATEGORY_COUNTS)) {
      const actual = counts[category] ?? 0;
      if (actual !== expected) {
        errors.push(`category-count drift: "${category}" has ${actual} cases, the frozen corpus has ${expected}`);
      }
    }
    for (const category of Object.keys(counts)) {
      if (!(category in FROZEN_CATEGORY_COUNTS)) {
        errors.push(`unknown category "${category}": the frozen corpus defines exactly ${Object.keys(FROZEN_CATEGORY_COUNTS).join(", ")}`);
      }
    }
  }

  // --- goldens and fixtures -----------------------------------------------------
  const goldens = new Map();
  for (const name of listFiles(join(dir, "goldens"))) {
    goldens.set(`goldens/${name}`, readFileSync(join(dir, "goldens", name)));
  }
  const fixtures = new Map();
  for (const name of listFiles(join(dir, "fixtures"))) {
    fixtures.set(`fixtures/${name}`, readFileSync(join(dir, "fixtures", name)));
  }

  for (const [name, bytes] of goldens) {
    if (!name.endsWith(".eml")) {
      errors.push(`${name}: goldens must be .eml files`);
      continue;
    }
    for (const problem of checkGoldenBytes(name, bytes)) errors.push(problem);
  }

  // --- reference integrity ------------------------------------------------------
  const referencedGoldens = new Set();
  const referencedFixtures = new Set();

  const noteFixture = (ref, where) => {
    if (ref.includes("://") || ref.includes("..")) {
      errors.push(`${where}: "${ref}" is not a corpus-relative reference (no remote URLs, no traversal)`);
      return;
    }
    referencedFixtures.add(ref);
    if (!fixtures.has(ref)) errors.push(`${where}: missing fixture "${ref}"`);
  };

  const walkSources = (node, where) => {
    if (Array.isArray(node)) {
      node.forEach((n, i) => walkSources(n, `${where}[${i}]`));
      return;
    }
    if (!node || typeof node !== "object") return;
    for (const [key, value] of Object.entries(node)) {
      if (key === "source" && value && typeof value === "object") {
        const keys = Object.keys(value);
        if (keys.length !== 1 || !["fixture", "text", "base64"].includes(keys[0])) {
          errors.push(`${where}.source: a source is exactly one of fixture, text or base64 — no paths, no URLs`);
        } else if (keys[0] === "fixture") {
          noteFixture(value.fixture, `${where}.source`);
        }
      } else {
        walkSources(value, `${where}.${key}`);
      }
    }
  };

  for (const c of cases) {
    walkSources(c.input, `${c.id}.input`);

    for (const alt of alternatives(c.expect)) {
      if (alt.outcome === "error") {
        if (c.operation === "invariant") {
          errors.push(`${c.id}: an "invariant" case cannot expect an error outcome`);
        }
        continue;
      }
      if (alt.golden) {
        if (c.operation === "invariant") {
          errors.push(`${c.id}: an "invariant" case must not carry a golden`);
        }
        if (alt.golden !== `goldens/${c.id}.eml`) {
          errors.push(`${c.id}: golden must be "goldens/${c.id}.eml", found "${alt.golden}"`);
        }
        referencedGoldens.add(alt.golden);
        if (!goldens.has(alt.golden)) errors.push(`${c.id}: missing golden "${alt.golden}"`);
      }
      if (c.operation === "invariant" && !(alt.invariants?.length > 0)) {
        errors.push(`${c.id}: an "invariant" case must declare at least one named invariant`);
      }
      if (!alt.golden && !(alt.invariants?.length > 0) && alt.requires.length === 0
          && alt.warnings.required.length === 0 && alt.warnings.exhaustive === false) {
        errors.push(`${c.id}: a success expectation that asserts nothing is not an expectation`);
      }
      if (alt.warnings?.exhaustive === false && !(c.unresolved?.length > 0)) {
        errors.push(`${c.id}: a non-exhaustive warning set must name the unresolved question in "unresolved"`);
      }
      for (const inv of alt.invariants ?? []) {
        if (inv.expectedFixture) noteFixture(inv.expectedFixture, `${c.id}.invariant.${inv.name}`);
        if (inv.expected !== undefined && inv.expectedFixture !== undefined) {
          errors.push(`${c.id}.invariant.${inv.name}: declare either "expected" or "expectedFixture", not both`);
        }
      }
    }

    if (Array.isArray(c.expect?.anyOf)) {
      const kinds = new Set(c.expect.anyOf.map((a) => a.outcome));
      if (kinds.size < 2) {
        errors.push(`${c.id}: an alternative expectation whose branches share one outcome is not an alternative`);
      }
    }
  }

  for (const name of goldens.keys()) {
    if (!referencedGoldens.has(name)) errors.push(`orphan golden: ${name} is referenced by no case`);
  }
  for (const name of fixtures.keys()) {
    if (!referencedFixtures.has(name)) errors.push(`orphan fixture: ${name} is referenced by no case`);
  }

  // --- catalog provenance -------------------------------------------------------
  let catalog = null;
  try {
    catalog = readJson(join(dir, "catalog", "conformance-corpus.json"));
  } catch (e) {
    errors.push(`catalog/conformance-corpus.json: unreadable — ${e.message}`);
  }
  if (catalog) {
    const catalogIds = (catalog.cases ?? []).map((c) => c.id);
    if (catalog.caseCount !== cases.length) {
      errors.push(`catalog declares caseCount ${catalog.caseCount} but ${cases.length} cases are materialized`);
    }
    const materialized = new Set(cases.map((c) => c.id));
    for (const id of catalogIds) {
      if (!materialized.has(id)) errors.push(`frozen catalog case "${id}" has no materialized definition`);
    }
    for (const id of materialized) {
      if (!catalogIds.includes(id)) errors.push(`case "${id}" is not in the frozen catalog — the 70 are frozen`);
    }
    for (const category of Object.keys(catalog.categories ?? {})) {
      if (!(category in FROZEN_CATEGORY_COUNTS)) {
        errors.push(`catalog declares category "${category}" which is not in the frozen set`);
      }
    }
  }

  return { dir, catalog, cases, goldens, fixtures, caseBytes, counts, errors };
}
