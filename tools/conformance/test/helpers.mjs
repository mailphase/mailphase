/**
 * Helpers for the falsification self-tests.
 *
 * `syntheticBundle()` builds an observation bundle that mirrors the authored corpus exactly.
 *
 * READ THIS BEFORE USING IT ANYWHERE ELSE: a synthetic bundle is not evidence that any
 * implementation conforms. There is no implementation. It exists solely as a control, so that
 * deliberately corrupting it demonstrates that the comparator *rejects* wrong observations. A
 * mechanism that cannot fail cannot be an authority, and this is how the repository proves that
 * its authority mechanism can fail.
 */

import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { alternatives, DEFAULT_CORPUS_DIR, loadCorpus } from "../lib/corpus.mjs";

export { DEFAULT_CORPUS_DIR, loadCorpus };

/** Deep clone through JSON: bundles are plain data by construction. */
export const clone = (value) => JSON.parse(JSON.stringify(value));

export function observationFor(corpus, testCase, altIndex = 0) {
  const alt = alternatives(testCase.expect)[altIndex];
  if (alt.outcome === "error") {
    return { caseId: testCase.id, status: "error", errorCode: alt.errorCode };
  }
  const observation = {
    caseId: testCase.id,
    status: "success",
    warnings: [...alt.warnings.required],
    requires: [...alt.requires],
  };
  if (alt.golden) {
    observation.artifact = {
      encoding: "base64",
      bytes: readFileSync(join(corpus.dir, alt.golden)).toString("base64"),
    };
  }
  if (alt.invariants?.length) {
    observation.invariants = alt.invariants.map((inv) => {
      const reported = { name: inv.name, holds: true };
      if (inv.expectedFixture !== undefined) {
        reported.value = readFileSync(join(corpus.dir, inv.expectedFixture)).toString("base64");
      } else if (inv.expected !== undefined) {
        reported.value = clone(inv.expected);
      }
      return reported;
    });
  }
  return observation;
}

export function syntheticBundle(corpus) {
  return {
    observationFormatVersion: "1.0.0",
    corpusVersion: 1,
    producer: { name: "corpus-self-test", version: "0.0.0", language: "none" },
    observations: corpus.cases.map((c) => observationFor(corpus, c)),
  };
}

export function findObservation(bundle, caseId) {
  const found = bundle.observations.find((o) => o.caseId === caseId);
  if (!found) throw new Error(`self-test bug: no observation for ${caseId}`);
  return found;
}

/** Flip one bit of a base64-encoded artifact, leaving its length unchanged. */
export function corruptOneByte(observation, offset = 0) {
  const bytes = Buffer.from(observation.artifact.bytes, "base64");
  bytes[offset] = bytes[offset] ^ 0x20;
  observation.artifact.bytes = bytes.toString("base64");
}

/**
 * Copy the corpus somewhere disposable, let a test damage it, then hand the loaded result to
 * `use`. The copy is always removed, so a corpus-drift test can never leave a corpus lying
 * around that some later run might mistake for authority.
 */
export function withScratchCorpus(mutate, use) {
  const dir = mkdtempSync(join(tmpdir(), "mailphase-corpus-"));
  try {
    cpSync(DEFAULT_CORPUS_DIR, dir, { recursive: true });
    mutate({
      dir,
      writeCase: (name, doc) => writeFileSync(join(dir, "cases", name), `${JSON.stringify(doc, null, 2)}\n`),
      readCase: (name) => JSON.parse(readFileSync(join(dir, "cases", name), "utf8")),
      removeCase: (name) => unlinkSync(join(dir, "cases", name)),
    });
    return use(loadCorpus(dir), dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
