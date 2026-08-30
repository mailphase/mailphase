/**
 * The conformance comparator.
 *
 * Consumes an authored case (plus its golden) and an implementation's observation, and returns a
 * deterministic pass/fail report.
 *
 * Two rules govern this file:
 *
 *  1. It never manufactures an expectation. Everything it compares against comes from the
 *     authored corpus. There is no "update the golden" path here, and there must never be one.
 *  2. It is repository tooling, not part of `@mailphase/conformance`. The published package is
 *     data only, so that shipping the corpus can never ship an implementation.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { alternatives } from "./corpus.mjs";

/** Set difference helpers producing sorted, deterministic output. */
function missing(required, observed) {
  const have = new Set(observed);
  return required.filter((x) => !have.has(x)).sort();
}
function unexpected(allowed, observed) {
  const ok = new Set(allowed);
  return observed.filter((x) => !ok.has(x)).sort();
}

function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  if (typeof a === "object") {
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    return ka.length === kb.length && ka.every((k, i) => k === kb[i]) && ka.every((k) => deepEqual(a[k], b[k]));
  }
  return false;
}

/** Where two byte strings first differ, described for a human. */
function describeByteDifference(expected, actual) {
  if (expected.length !== actual.length) {
    const limit = Math.min(expected.length, actual.length);
    for (let i = 0; i < limit; i += 1) {
      if (expected[i] !== actual[i]) return firstDiff(expected, actual, i);
    }
    return `byte length differs: expected ${expected.length}, observed ${actual.length}`;
  }
  for (let i = 0; i < expected.length; i += 1) {
    if (expected[i] !== actual[i]) return firstDiff(expected, actual, i);
  }
  return "bytes are identical";
}

function firstDiff(expected, actual, i) {
  const line = expected.subarray(0, i).toString("utf8").split("\r\n").length;
  const hex = (b) => (b === undefined ? "<end>" : `0x${b.toString(16).padStart(2, "0")}`);
  return `first difference at byte ${i} (line ${line}): expected ${hex(expected[i])}, observed ${hex(actual[i])}`;
}

/**
 * Compare one observation against one authored expectation alternative.
 * @returns {string[]} failure reasons; empty means this alternative is satisfied.
 */
function compareAlternative(corpusDir, testCase, alt, observation) {
  const failures = [];

  if (alt.outcome === "error") {
    if (observation.status !== "error") {
      failures.push(`expected the implementation to refuse with ${alt.errorCode}, but it reported success`);
      return failures;
    }
    if (observation.errorCode !== alt.errorCode) {
      failures.push(`expected error code ${alt.errorCode}, observed ${observation.errorCode ?? "<none>"}`);
    }
    return failures;
  }

  if (observation.status !== "success") {
    failures.push(`expected success, observed error ${observation.errorCode ?? "<unspecified>"}`);
    return failures;
  }

  if (alt.golden) {
    const expected = readFileSync(join(corpusDir, alt.golden));
    if (!observation.artifact) {
      failures.push(`expected the golden ${alt.golden}, but the observation emitted no byte artifact`);
    } else {
      const actual = Buffer.from(observation.artifact.bytes, "base64");
      if (!expected.equals(actual)) {
        failures.push(`golden mismatch against ${alt.golden}: ${describeByteDifference(expected, actual)}`);
      }
    }
  }

  const observedWarnings = observation.warnings ?? [];
  const missingWarnings = missing(alt.warnings.required, observedWarnings);
  if (missingWarnings.length) {
    failures.push(`missing required warning(s): ${missingWarnings.join(", ")}`);
  }
  if (alt.warnings.exhaustive) {
    const extra = unexpected(alt.warnings.required, observedWarnings);
    if (extra.length) failures.push(`unexpected warning(s): ${extra.join(", ")}`);
  }

  const observedRequires = observation.requires ?? [];
  const missingCaps = missing(alt.requires, observedRequires);
  const extraCaps = unexpected(alt.requires, observedRequires);
  if (missingCaps.length) failures.push(`missing required capability requirement(s): ${missingCaps.join(", ")}`);
  if (extraCaps.length) failures.push(`unexpected capability requirement(s): ${extraCaps.join(", ")}`);

  for (const inv of alt.invariants ?? []) {
    const observed = (observation.invariants ?? []).find((o) => o.name === inv.name);
    if (!observed) {
      failures.push(`invariant "${inv.name}" was not reported`);
      continue;
    }
    if (observed.holds !== true) {
      failures.push(`invariant "${inv.name}" does not hold${observed.detail ? `: ${observed.detail}` : ""}`);
      continue;
    }
    if (inv.expectedFixture !== undefined) {
      const expected = readFileSync(join(corpusDir, inv.expectedFixture)).toString("base64");
      if (observed.value !== expected) {
        failures.push(`invariant "${inv.name}" reported a value that does not match ${inv.expectedFixture}`);
      }
    } else if (inv.expected !== undefined && !deepEqual(observed.value, inv.expected)) {
      failures.push(
        `invariant "${inv.name}" reported ${JSON.stringify(observed.value)}, expected ${JSON.stringify(inv.expected)}`,
      );
    }
  }

  return failures;
}

/**
 * Compare a whole observation bundle against a loaded corpus.
 *
 * @param {ReturnType<import("./corpus.mjs").loadCorpus>} corpus
 * @param {object} bundle a document valid against observation-v1.schema.json
 * @param {{requireComplete?: boolean}} options requireComplete demands an observation for every
 *        case in the corpus. A partial run is legitimate during development and is reported as
 *        such; it is never reported as conformance.
 */
export function compareBundle(corpus, bundle, { requireComplete = true } = {}) {
  const byId = new Map(corpus.cases.map((c) => [c.id, c]));
  const results = [];
  const bundleErrors = [];

  const seen = new Set();
  for (const observation of bundle.observations ?? []) {
    if (seen.has(observation.caseId)) {
      bundleErrors.push(`duplicate observation for case "${observation.caseId}"`);
      continue;
    }
    seen.add(observation.caseId);

    const testCase = byId.get(observation.caseId);
    if (!testCase) {
      bundleErrors.push(`unknown case id "${observation.caseId}": it is not in corpus v1`);
      continue;
    }

    const alts = alternatives(testCase.expect);
    const attempts = alts.map((alt) => compareAlternative(corpus.dir, testCase, alt, observation));
    const passed = attempts.some((f) => f.length === 0);

    results.push({
      caseId: testCase.id,
      category: testCase.category,
      passed,
      alternativesTried: alts.length,
      failures: passed ? [] : attempts.flatMap((f, i) => (alts.length > 1 ? f.map((m) => `alternative ${i + 1}: ${m}`) : f)),
    });
  }

  if (requireComplete) {
    for (const c of corpus.cases) {
      if (!seen.has(c.id)) bundleErrors.push(`missing observation for case "${c.id}"`);
    }
  }

  results.sort((a, b) => (a.caseId < b.caseId ? -1 : a.caseId > b.caseId ? 1 : 0));
  bundleErrors.sort();

  const failed = results.filter((r) => !r.passed);
  return {
    corpusVersion: 1,
    observationFormatVersion: bundle.observationFormatVersion,
    producer: bundle.producer,
    total: corpus.cases.length,
    observed: results.length,
    passed: results.length - failed.length,
    failed: failed.length,
    bundleErrors,
    results,
    ok: failed.length === 0 && bundleErrors.length === 0,
  };
}

/** A stable, human-readable rendering of a comparison report. */
export function renderReport(report) {
  const lines = [];
  lines.push(`conformance corpus v1 — ${report.observed}/${report.total} cases observed`);
  if (report.producer) {
    lines.push(`producer: ${report.producer.name} ${report.producer.version}` +
      (report.producer.language ? ` (${report.producer.language})` : ""));
  }
  for (const error of report.bundleErrors) lines.push(`  bundle: ${error}`);
  for (const r of report.results) {
    if (r.passed) continue;
    lines.push(`  FAIL ${r.caseId}`);
    for (const f of r.failures) lines.push(`         ${f}`);
  }
  lines.push(report.ok
    ? `PASS — ${report.passed} cases conform`
    : `FAIL — ${report.failed} case(s) do not conform, ${report.bundleErrors.length} bundle problem(s)`);
  return lines.join("\n");
}
