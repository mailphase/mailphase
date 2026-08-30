# Contributing to Mailphase

Thank you for wanting to help. Mailphase is unusual in one way that shapes everything below: **the
product is written down and frozen before the code exists.** `research/mailphase-product-doctrine.md`
is the specification, and `conformance/v1/` is what decides whether an implementation matches it.

Contributions that improve the code are welcome. Contributions that quietly change what Mailphase
*does* are not, however well-intentioned — that is a doctrine change, and it goes through a
different door.

## Before anything else

- Node ≥ 22 and pnpm (pinned by `packageManager` in the root `package.json`).
- `pnpm install --frozen-lockfile` then `pnpm run verify`. The bootstrap suite has no external
  dependencies and needs no network.
- Work on `dev`. `main` is the stable branch and is not written to directly.

## The authority order, and why it is not negotiable

```
Product Doctrine  →  authored conformance cases + goldens  →  public TypeScript contracts  →  runtime
```

If you find yourself changing something at one level to make something at a lower level pass, stop:
you are inverting the order. The usual signs are "I updated the golden so the test goes green" and
"the schema now allows what the code produces".

Generated files — `conformance/v1/manifest.generated.json` and anything else marked as generated —
are derived. Never hand-edit one; regenerate it.

## Rules with no exceptions

1. **Never edit a golden to make code pass.** A golden is expected data authored from the doctrine.
   If an implementation disagrees with a golden, the implementation is wrong until the doctrine
   says otherwise.
2. **Never generate a golden by running the behaviour it tests.** That asserts only that the code
   agrees with itself. There is no "regenerate all goldens" path in this repository and there must
   never be one. An external tool may be used to *inspect* syntax; it may not become the source of
   expected bytes.
3. **Never rename, renumber, collapse or reinterpret a conformance case id.** Ids are a
   compatibility surface. A changed expectation is a new id plus a deprecation of the old one
   (doctrine §23.3).
4. **Never add a raw-header, raw-MIME or "just this once" escape hatch.** Doctrine §6.4 explains at
   length why the hard part of this product is refusing to add one for years. That refusal is
   frozen in the doctrine rather than left to a maintainer's judgement, on purpose.
5. **Never give `@mailphase/message` a runtime dependency.** Zero, permanently (doctrine §3.4).
6. **Never commit an observation bundle.** Observations are evidence about one run of one
   implementation. They are git-ignored, and committing one would let evidence masquerade as
   authority.
7. **No CI job may modify a committed file.** Checks verify; they do not fix.

## When the authority does not settle something

This will happen. The honest response is to record it, not to guess past it.

- If a conformance case appears to contradict the Product Doctrine, **do not resolve it locally.**
  Add an entry to `conformance/v1/CONTRADICTIONS.md` with exact citations, the readings it admits,
  and what must happen to close it. Give it a stable identifier and name that identifier in the
  affected cases' `unresolved` field. The corpus validator reports these on every run so they
  cannot quietly become permanent.
- If the doctrine is merely *silent* about an emission detail and a golden has to say something,
  add a rule to `conformance/v1/DERIVATION.md` marked **[C]** — chosen by the corpus. That marks it
  as authored test authority rather than product doctrine, so a future reader can re-open it
  knowingly.
- Where a fixture choice can make a question moot, prefer that: it is better for a golden to be
  correct under both readings than to pick one silently. `CONTRADICTION-002` and
  `CORPUS-AMBIGUITY-005` are handled that way.

## Adding or changing a conformance case

The initial 70 are frozen for v1. Beyond that:

- A bug report that changes emitted bytes **must** add a case in the same pull request
  (doctrine §23.3).
- A new case needs a case definition in `conformance/v1/cases/`, an authored golden if it expects
  bytes, at least one `doctrineReferences` entry saying which section governs the expectation, and
  a regenerated manifest.
- Goldens are CRLF-exact. `.gitattributes` stops Git translating them and `.editorconfig` stops
  editors trimming them; do not defeat either. If your editor rewrites a `.eml`, that is a bug in
  your setup, not in the golden.
- Run `pnpm run conformance:validate` and `pnpm run conformance:manifest`, and commit the manifest.

## Adding code

Not yet — this repository is at its bootstrap milestone and the package shells are intentionally
empty. When implementation begins:

- Author the public TypeScript contracts of doctrine §24 **before** any runtime behaviour, and
  demonstrate them against the corpus **after**.
- Every exported name must be traceable to a doctrine section. An export with no doctrine reference
  is a defect, not a feature.
- Respect the frozen package boundaries. `tools/workspace/check-dependency-policy.mjs` will refuse
  a manifest that widens one, and that refusal is the point.

## Commits and pull requests

- Focused commits with intelligible messages. One concern per commit.
- Do not commit build output, package-manager stores, temporary observations, or secrets.
- A pull request that changes emitted bytes must say so in its title and must explain which doctrine
  section authorizes the change.
- CI must be green from a clean checkout.

## Reporting a security issue

Please do not open a public issue for a vulnerability. Mailphase exists partly because header and
command injection keep shipping in this category; a report about one deserves a private channel
first.
