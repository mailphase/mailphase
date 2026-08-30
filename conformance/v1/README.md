# Mailphase conformance corpus, v1

**This directory is the byte authority for what Mailphase emits.**

It is data. There is no JavaScript here, no build step, and no dependency on any language or
toolchain. A Rust, Python, Go or JVM implementation of Mailphase consumes exactly these files, and
is "the same product" precisely when it passes them — which is the entire reason the corpus exists
as data rather than as a test suite (Product Doctrine §23.1, §3.5).

At this milestone **no Mailphase runtime code exists**, in this repository or anywhere else. The
corpus is the specification that future code must satisfy; it is not a record of anything any code
has done.

## Layout

```
conformance/v1/
├── catalog/conformance-corpus.json   the frozen 70-case catalog, preserved verbatim as provenance
├── cases/<case-id>.json              70 authored, executable case definitions
├── goldens/<case-id>.eml             52 authored exact-byte expectations
├── fixtures/                         attachment and canonicalization fixtures (inputs, not expectations)
├── schema/conformance-case-v1.schema.json    structural schema for a case
├── schema/observation-v1.schema.json         structural schema for what a runner reports
├── manifest.generated.json           derived: counts and SHA-256 of every authored byte
├── DERIVATION.md                     why each golden says what it says, rule by rule
├── CONTRADICTIONS.md                 what the authority does not settle, and what the corpus did about it
└── README.md
```

`catalog/` is provenance. `cases/`, `goldens/` and `fixtures/` are the authority.
`manifest.generated.json` is derived and may never be the reason something is true.

## The 70 cases

| Prefix | n | What it pins |
|---|--:|---|
| `mime.` | 12 | the §7.2 derivation table, row by row |
| `bcc.` | 5 | envelope-only Bcc and the two projections |
| `uni.` | 6 | encoded-words, folding and internationalized addresses |
| `file.` | 6 | attachment filename encoding across all three profiles |
| `cid.` | 4 | Content-ID and `cid:` URLs |
| `fold.` | 5 | the 78 and 998 limits, including both boundary conditions |
| `eol.` | 3 | line-ending normalization |
| `cte.` | 6 | transfer-encoding selection |
| `eai.` | 3 | SMTPUTF8 requirement detection |
| `addr.` | 6 | the narrow address grammar |
| `inj.` | 5 | CRLF injection — all five must refuse |
| `bnd.` | 2 | boundary generation |
| `mid.` | 3 | Message-ID identity |
| `dkim.` | 4 | signing-sensitive serialization |
| | **70** | |

Case ids are immutable and are part of the compatibility surface. They are never renamed,
renumbered, collapsed or reinterpreted. A changed expectation is a **new** id plus a deprecation of
the old one (Product Doctrine §23.3).

## The deterministic context

Every case is executed under

```json
{ "at": "2026-01-01T00:00:00Z", "domain": "example.com" }
```

unless the case's own `context` overrides a value. That context fixes the clock, mints Message-IDs
from a counter as `mp-000001@example.com`, and generates boundaries in traversal order. Its
remaining fields take their frozen defaults: `transferEncoding: "sevenBitSafe"`,
`filenameEncoding: "compat"`, `timezone: "utc"`.

## Running the corpus from another language

Nothing below requires Node, npm or a JavaScript parser at runtime — only a JSON reader.

1. **Read the cases.** Each `cases/<id>.json` is a self-contained document: `input` is a
   language-neutral `MessageInput`, `context` is the serialization context, `expect` is what must
   be true. Addresses appear either structurally (`{"address": …, "name": …}`) or as a string for
   the narrow reader (`{"raw": …}`); attachment content appears as a corpus-relative `fixture`
   reference, inline `text`, or inline `base64`. There are no host paths, no URLs, no class names
   and no functions anywhere in a case.

2. **Execute the `operation`.**
   - `serialize` — compose the input, serialize under the context, and observe the **transmitted**
     bytes.
   - `toEml.archival` — the same, then take the archival projection.
   - `invariant` — do not compare bytes; evaluate the named invariants in `expect.invariants`.

3. **Emit an observation bundle** conforming to `schema/observation-v1.schema.json`: one entry per
   case carrying the case id, `success` or `error`, the emitted byte artifact (base64), the stable
   `MP_*` error code if it refused, every warning code, every computed capability, and a
   `{name, holds, value?}` record for each named invariant. Bytes travel base64 inside the
   document so the format carries no dependence on your filesystem.

4. **Judge it.** Either implement the comparison yourself against the rules below, or run this
   repository's comparator, which is the reference:

   ```
   node tools/conformance/compare.mjs my-runner.observation.json
   ```

   The comparator lives in `tools/`, deliberately **not** in `@mailphase/conformance`, so that
   consuming the corpus can never drag in an implementation of it.

### Comparison rules

- **Golden** — the emitted artifact must equal the golden byte for byte. Not "semantically
  equivalent"; equal.
- **Error** — the implementation must refuse, with exactly the stable `MP_*` code named.
- **Warnings** — every code in `expect.warnings.required` must be present. When
  `expect.warnings.exhaustive` is `true` (the normal case) no other warning may be present. Where
  it is `false`, the case names the open question in `unresolved` and `CONTRADICTIONS.md` explains
  why.
- **Capabilities** — `expect.requires` is the exact set. Missing and extra are both failures.
- **Invariants** — each named invariant must be reported and must hold. Where the case supplies
  `expected` or `expectedFixture`, the reported value must match it.
- **Alternatives** — where `expect` is `{"anyOf": [...]}` the frozen catalog explicitly permits
  more than one correct outcome. Passing any branch passes the case. Exactly one case uses this:
  `bnd.02`.

## Integrity

`manifest.generated.json` records the SHA-256 and byte length of every case definition, golden,
fixture, schema and the catalog. Verify a checkout against it before trusting it. Regenerate it
with `pnpm run conformance:manifest`; CI runs `--check`, which fails if regeneration would produce
a diff.

Goldens are CRLF-exact and are protected from Git's end-of-line translation by the repository's
`.gitattributes`. Every golden is verified on every run to contain no bare CR or LF, to end with
CRLF, and to hold no line over the 998-octet hard limit.

## Rules that keep this a specification

- **Goldens are authored, never generated.** There is no "regenerate the goldens from the
  implementation" path in this repository, and there must never be one. A golden produced by
  running the behaviour it is meant to test asserts only that the code agrees with itself.
- **Observations are evidence, never authority.** They are git-ignored and never committed. An
  implementation that disagrees with a golden is wrong until the doctrine says otherwise.
- **The authority order is fixed.** Product Doctrine → authored cases and goldens → public
  TypeScript contracts → runtime. Generated manifests, schemas and reports are derived artifacts
  and never override authored authority.
- **A schema constrains shape, not meaning.** Neither schema in `schema/` may invent behaviour that
  the Product Doctrine and the case definitions do not already fix.
- **Changing emitted bytes changes the corpus in the same change.** A bug report that changes what
  Mailphase emits must add a case in the same pull request (Product Doctrine §23.3), and changing
  bytes the corpus already covers is a **major** version change (§9.6).

## Before you trust a golden

Read `DERIVATION.md`. It marks every emission rule as fixed by the doctrine **[D]**, fixed by a
standard **[N]**, or **chosen by this corpus [C]** because the doctrine is silent. There are 19
**[C]** rules and they are all listed. Then read `CONTRADICTIONS.md`, which records the places
where the authority disagrees with itself — those are not settled here, and seven cases carry an
`unresolved` marker pointing at one.
