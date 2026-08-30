/**
 * Corpus-level falsification: sentinels 7 and 8, plus the byte-integrity guarantees the goldens
 * depend on.
 *
 * These tests damage a *copy* of the corpus and assert that the loader refuses it. As with the
 * observation sentinels, they prove that the mechanism can fail; they prove nothing about any
 * implementation.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  DEFAULT_CORPUS_DIR, FROZEN_CASE_COUNT, FROZEN_CATEGORY_COUNTS, checkGoldenBytes, loadCorpus,
} from "../lib/corpus.mjs";
import { withScratchCorpus } from "./helpers.mjs";

test("the committed corpus is valid", () => {
  const corpus = loadCorpus();
  assert.deepEqual(corpus.errors, []);
  assert.equal(corpus.cases.length, FROZEN_CASE_COUNT);
  assert.deepEqual(
    Object.fromEntries(Object.keys(FROZEN_CATEGORY_COUNTS).sort().map((k) => [k, corpus.counts[k]])),
    Object.fromEntries(Object.keys(FROZEN_CATEGORY_COUNTS).sort().map((k) => [k, FROZEN_CATEGORY_COUNTS[k]])),
  );
});

test("sentinel 7: duplicate case ids fail", () => {
  withScratchCorpus(({ readCase, writeCase }) => {
    const original = readCase("mime.01.json");
    writeCase("mime.02.json", { ...original, id: "mime.01" });
  }, (corpus) => {
    assert.match(corpus.errors.join("\n"), /duplicate case id "mime\.01"/);
  });
});

test("sentinel 8: case-count drift fails", () => {
  withScratchCorpus(({ removeCase }) => removeCase("cte.05.json"), (corpus) => {
    const text = corpus.errors.join("\n");
    assert.match(text, /case-count drift: found 69, the frozen corpus is 70/);
    assert.match(text, /category-count drift: "cte" has 5 cases, the frozen corpus has 6/);
    assert.match(text, /frozen catalog case "cte\.05" has no materialized definition/);
  });
});

test("sentinel 8b: a case outside the frozen categories fails", () => {
  withScratchCorpus(({ readCase, writeCase }) => {
    const original = readCase("mime.01.json");
    writeCase("smtp.01.json", { ...original, id: "smtp.01", category: "smtp" });
  }, (corpus) => {
    // The id pattern itself refuses an unfrozen prefix, which is the strongest form of this check.
    assert.match(corpus.errors.join("\n"), /does not match/);
  });
});

test("a renamed case id fails, because ids are immutable", () => {
  withScratchCorpus(({ readCase, writeCase, removeCase }) => {
    const original = readCase("mid.02.json");
    removeCase("mid.02.json");
    writeCase("mid.04.json", { ...original, id: "mid.04" });
  }, (corpus) => {
    const text = corpus.errors.join("\n");
    assert.match(text, /case "mid\.04" is not in the frozen catalog/);
    assert.match(text, /frozen catalog case "mid\.02" has no materialized definition/);
  });
});

test("a case referencing a golden that does not exist fails", () => {
  withScratchCorpus(({ readCase, writeCase }) => {
    const c = readCase("mime.01.json");
    c.expect.golden = "goldens/does-not-exist.eml";
    writeCase("mime.01.json", c);
  }, (corpus) => {
    const text = corpus.errors.join("\n");
    assert.match(text, /golden must be "goldens\/mime\.01\.eml"/);
    assert.match(text, /orphan golden: goldens\/mime\.01\.eml is referenced by no case/);
  });
});

test("a case referencing a fixture that does not exist fails", () => {
  withScratchCorpus(({ readCase, writeCase }) => {
    const c = readCase("cte.04.json");
    c.input.attachments[0].source = { fixture: "fixtures/absent.bin" };
    writeCase("cte.04.json", c);
  }, (corpus) => {
    assert.match(corpus.errors.join("\n"), /missing fixture "fixtures\/absent\.bin"/);
  });
});

test("a remote URL content dependency fails", () => {
  withScratchCorpus(({ readCase, writeCase }) => {
    const c = readCase("cte.04.json");
    c.input.attachments[0].source = { fixture: "https://example.com/octets.bin" };
    writeCase("cte.04.json", c);
  }, (corpus) => {
    // The schema's `source` pattern refuses it, and the semantic walk refuses it again.
    assert.match(corpus.errors.join("\n"), /does not match|not a corpus-relative reference/);
  });
});

test("an expectation that asserts nothing fails", () => {
  withScratchCorpus(({ readCase, writeCase }) => {
    writeCase("eai.01.json", {
      ...readCase("eai.01.json"),
      expect: { outcome: "success", warnings: { required: [], exhaustive: false }, requires: [] },
      unresolved: ["CONTRADICTION-001"],
    });
  }, (corpus) => {
    assert.match(corpus.errors.join("\n"), /a success expectation that asserts nothing is not an expectation/);
  });
});

test("a non-exhaustive warning set must cite a recorded open question", () => {
  withScratchCorpus(({ readCase, writeCase }) => {
    const c = readCase("bcc.03.json");
    delete c.unresolved;
    writeCase("bcc.03.json", c);
  }, (corpus) => {
    assert.match(corpus.errors.join("\n"), /non-exhaustive warning set must name the unresolved question/);
  });
});

test("golden byte integrity: CRLF, terminal CRLF and the 998-octet hard limit", () => {
  assert.deepEqual(checkGoldenBytes("x", Buffer.from("Subject: a\r\n\r\nb\r\n")), []);

  assert.match(checkGoldenBytes("x", Buffer.from("a\nb\r\n"))[0], /bare LF/);
  assert.match(checkGoldenBytes("x", Buffer.from("a\rb\r\n"))[0], /bare CR/);
  assert.match(checkGoldenBytes("x", Buffer.from("a\r\nb"))[0], /does not end with CRLF/);
  assert.match(checkGoldenBytes("x", Buffer.from(""))[0], /empty golden/);
  assert.match(
    checkGoldenBytes("x", Buffer.from(`${"y".repeat(999)}\r\n`))[0],
    /is 999 octets, over the 998 hard limit/,
  );
});

test("every committed golden is byte-clean", () => {
  const corpus = loadCorpus();
  for (const [name, bytes] of corpus.goldens) {
    assert.deepEqual(checkGoldenBytes(name, bytes), [], `${name} is damaged`);
  }
});

test("the boundary-condition goldens are exactly at their limits", () => {
  const line = (id, index) =>
    readFileSync(join(DEFAULT_CORPUS_DIR, "goldens", `${id}.eml`)).toString("binary")
      .split("\r\n")[index];

  assert.equal(line("fold.04", 4).length, 78, "fold.04 pins the 78-octet soft limit exactly");
  assert.equal(line("fold.05", 4).length, 998, "fold.05 pins the 998-octet hard limit exactly");
  assert.equal(line("uni.04", 4).length, 78, "uni.04's first Subject line is exactly at the soft limit");
});
