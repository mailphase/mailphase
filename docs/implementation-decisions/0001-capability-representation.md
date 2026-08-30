# 0001 — Capability representation: protocol names and TypeScript names

- **Status:** accepted
- **Date:** 2026-08-30
- **Milestone:** 2 — the `@mailphase/message` TypeScript contract system
- **Closes:** `conformance/v1/CONTRADICTIONS.md` → `CONTRADICTION-001`
- **Kind:** implementation governance. **Not** a product-semantic change.

## The question

Mailphase names eight capabilities a message can require of a transport. The frozen authority spells
two of them in two different ways, and Milestone 1 recorded the disagreement rather than guessing
past it.

The SMTP extension keywords appear in four behavioural sections of the Product Doctrine and in the
frozen conformance catalog:

- §6.2 — a non-ASCII local-part "adds `"SMTPUTF8"` to `message.requires`"
- §7.5 — `s.requires; // Capability[]  e.g. ["SMTPUTF8"]`
- §9.3 — `preferEightBit` … "adding `"8BITMIME"` to `requires`"
- §9.4 — "carried as `requires: ["SMTPUTF8"]`"
- the catalog — `uni.06` `requires:[SMTPUTF8]`, `cte.06` `requires:[8BITMIME]`, and `eai.02`/`eai.03`

The camelCase identifiers appear in exactly one place — the TypeScript type declaration in §20.1:

```ts
type Capability =
  | "rawMime" | "customEnvelope" | "bccWithoutHeader" | "smtpUtf8"
  | "eightBitMime" | "dsn" | "idempotencyKeys" | "scheduledSend";
```

The other six members appear nowhere else and are uncontested. Only `smtpUtf8`/`SMTPUTF8` and
`eightBitMime`/`8BITMIME` conflict.

## The decision

**Both are correct, in different domains, and neither authority is rewritten.**

| Domain | Representation | Example |
|---|---|---|
| TypeScript public API | the §20.1 camelCase union | `const caps: Capability[] = ["smtpUtf8"]` |
| Protocol and language-neutral corpus | the registered SMTP extension keyword | `"requires": ["SMTPUTF8"]` |

An explicit, exhaustive mapping connects them:

```
smtpUtf8      ↔  SMTPUTF8       (RFC 6531)
eightBitMime  ↔  8BITMIME       (RFC 6152)
```

The remaining six — `rawMime`, `customEnvelope`, `bccWithoutHeader`, `dsn`, `idempotencyKeys`,
`scheduledSend` — are spelled identically in both, because they name Mailphase concepts rather than
registered protocol extensions.

The mapping lives in `tools/conformance/typescript/capability-map.mjs`. It is total, injective in
both directions, and it **throws on an unknown token in either direction** rather than passing it
through — a silent pass-through is how a typo becomes a permanent expectation.

## Why

**The two spellings are not a mistake to be corrected; they are two naming systems meeting.**
`SMTPUTF8` is not "`smtpUtf8` written wrongly". It is the keyword a server puts in its `EHLO`
response, registered by RFC 6531, and it has a canonical form that no language's naming convention
gets to overrule. `smtpUtf8` is not "`SMTPUTF8` written wrongly" either: it is the identifier a
TypeScript union member should have, in a codebase where every other literal is camelCase.

Four reasons to keep both rather than force one:

1. **The corpus must be readable by implementations that are not TypeScript.** §23.1 and §3.5 are
   explicit that the corpus is data precisely so that a future Rust, Python or Go Mailphase is "the
   same product" by passing the same JSON. A corpus carrying one language's casing convention would
   be exporting a binding, not a specification. The protocol's own name is the neutral one.
2. **The doctrine's TypeScript declaration is the TypeScript authority.** §20.1 is the type, and
   §24.1 freezes the exported name. Overruling §20.1 from prose examples would be reading the
   doctrine against its own type declarations.
3. **Nothing about behaviour is at stake.** Both spellings denote the same requirement, computed by
   the same rule in §20.2, checked at the same moment before I/O in §20.4. There is no message that
   would serialize differently, no capability check that would decide differently, and no golden
   byte anywhere in the corpus that moves.
4. **Rewriting either authority would have cost more than the mapping.** Camel-casing the corpus
   would have meant editing frozen cases — which §23.3 forbids and which Milestone 1 was explicitly
   told not to do. Rewriting §20.1 would have meant editing a frozen doctrine to suit an
   implementation, which inverts the authority order the whole repository is built on.

**Why an adapter rather than a convention.** A documented convention ("just uppercase it") would
fail on `eightBitMime` → `8BITMIME`, which is not a casing transform at all: the digit moves to the
front and the word boundaries disappear. Any rule general enough to cover both would be a rule
nobody could apply confidently to the *next* capability. Eight explicit rows can be read in ten
seconds and cannot be misapplied.

## Where it is not

- **Not in `@mailphase/conformance`.** That package is data and stays data (§23.1). Shipping
  executable mapping logic inside the corpus package would make the corpus an implementation of
  itself, which is the one thing its shape exists to prevent.
- **Not in `@mailphase/message`.** The runtime package has no reason to know that a corpus exists.
  It exports `Capability`; the repository's tooling is what compares that to a corpus expectation.
- **Not in the corpus data.** No case gained a second spelling, an alias field, or a mapping table.
  The corpus says what it always said.

## What enforces it

`tools/conformance/typescript/test/capability-map.test.mjs`:

- the mapping round-trips for all eight capabilities, in both directions;
- it is injective in both directions;
- it is **exhaustive against the compiled `Capability` union** — read through the TypeScript type
  checker, not from source text, so adding a union member fails the build until the mapping names it;
- every capability symbol appearing anywhere in the frozen 70 cases maps to a known capability, and
  the set of symbols the corpus actually uses is asserted, so a third one appearing is a deliberate
  change rather than a surprise;
- `uni.06`, `cte.06`, `eai.02` and `eai.03` keep their exact meaning under the mapping;
- the corpus catalog and case files were **not** camelCased.

`tools/workspace/check-public-signatures.mjs` fails if the union and the mapping drift apart in
either direction.

## Consequences

- `Capability`'s literal values are compatibility-sensitive from this milestone onward. Changing one
  is a breaking change to the TypeScript API even though the corpus would not move.
- The corpus's capability symbols are compatibility-sensitive in the same way, independently.
- A future capability that names a registered protocol extension should get an explicit row here
  with its RFC cited, exactly as these two have. A future capability that names a Mailphase concept
  needs no row beyond the identity one.
- The four affected cases keep their `CONTRADICTION-001` marker. It now points at a resolved entry.
  The marker is the corpus's record of *why* it spells these two the way it does, and that reason is
  what the next reader — quite possibly writing the Rust implementation — will need.

## What this does not decide

This closes the representation question only. The seven other entries in
`conformance/v1/CONTRADICTIONS.md` are untouched: `CONTRADICTION-002` (NFC versus NFD in the
ASCII-filename fallback), `CORPUS-AMBIGUITY-001` (whether `--mp-b0` is a boundary value or a
delimiter line), `-002`, `-004`, `-005`, and `CORPUS-GAP-001` and `-002` all stand exactly as first
recorded, and none of them is resolved by this milestone.
