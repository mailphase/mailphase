# Unresolved questions in the authority

The Product Doctrine is frozen and this milestone treats it as authority. Materializing the frozen
70-case catalog into concrete bytes exercised the doctrine far harder than reading it does, and it
surfaced places where the authority disagrees with itself or does not say enough.

**None of these was resolved when the corpus was authored.** Resolving a contradiction in the
product doctrine is a product decision, and the milestone that found them had no mandate to make
one. Each is recorded with its exact citations, the readings it admits, what the corpus did to
avoid depending on it where that was possible, and what must happen before the question can be
closed.

Entries are closed by *adding* a dated `RESOLVED` section, never by editing or deleting the record
that opened them. One entry — `CONTRADICTION-001` — has been closed that way; every other entry
stands exactly as first written. Milestone 5C adds one result-model contradiction and one
recipient-logging authority gap without changing any earlier record.

Cases that depend on an entry name it in their `unresolved` field, which
`tools/conformance/validate-corpus.mjs` reports on every run. The identifier is stable, and it
stays on the case after the entry is resolved, because the reason the corpus reads the way it does
is what a future reader needs.

| ID | Kind | Blocks | Cases affected |
|---|---|---|---|
| `CONTRADICTION-001` | Doctrine contradicts doctrine | **RESOLVED 2026-08-30** — see below | `uni.06`, `cte.06`, `eai.02`, `eai.03` |
| `CONTRADICTION-002` | Doctrine contradicts doctrine | the ASCII-fallback derivation | none (avoided by fixture choice) |
| `CONTRADICTION-003` | Doctrine contradicts doctrine | `compose()` and the Message-ID lifecycle | `mid.*` and every composed message with no explicit `messageId` |
| `CONTRADICTION-004` | Doctrine contradicts doctrine | context-dependent warning ownership | warning analysis requiring serialization context or bytes |
| `CONTRADICTION-005` | Doctrine contradicts doctrine | default calendar MIME-tree placement and attach-copy behavior | `mime.09`, `mime.10` |
| `CONTRADICTION-006` | Doctrine contradicts doctrine | deterministic serialization with `timezone: "local"` | whole-message serialization in local-timezone mode |
| `CONTRADICTION-007` | Doctrine contradicts doctrine | canonical SMTP-to-`CompletionUnknown` recipient-status mapping | future SMTP post-dot ambiguity classification |
| `AUTHORITY-GAP-001` | Frozen authority omits required data | the §8.6 media-type inference table | attachments without explicit `mediaType` |
| `AUTHORITY-GAP-002` | Frozen authority omits required bytes | the wire representation of `list.post: false` | messages using that List field value |
| `AUTHORITY-GAP-003` | Frozen types erase a semantic distinction | normalization of custom-header `string` versus branded `MessageId` | future `compose()` normalization of typed custom Message-ID values |
| `AUTHORITY-GAP-004` | Frozen authority provides no option owner | plaintext recipient opt-in for parameterless `SendResult.toJSON()` | queue-safe result records with `logRecipients: true` |
| `CORPUS-AMBIGUITY-001` | Doctrine under-specifies | every multipart golden | none (a reading was taken and recorded) |
| `CORPUS-AMBIGUITY-002` | Catalog and doctrine may disagree | a warning expectation | `bcc.03` |
| `CORPUS-AMBIGUITY-004` | Doctrine under-specifies | a parameter expectation | `file.05` |
| `CORPUS-AMBIGUITY-005` | Doctrine under-specifies | the default `h=` list | none (avoided by fixture choice) |
| `CORPUS-GAP-001` | Frozen catalog under-covers | nothing in v1 | none |
| `CORPUS-GAP-002` | Doctrine under-specifies | a permitted alternative | `bnd.02` |

---

## CONTRADICTION-001 — the capability tokens are spelled two different ways

**Status: RESOLVED 2026-08-30**, as an implementation-governance decision. Neither authority was
rewritten. The full original record follows unchanged, because the reasoning that surfaced the
contradiction is worth as much as the decision that closed it; the resolution is the last
subsection.

---

### The original record, Milestone 1 (unchanged)

**Status: OPEN. Must be closed before `@mailphase/message`'s `Capability` type is authored.**

The doctrine spells the two extension-derived capabilities two different ways, in five places.

*Spelled as SMTP extension keywords:*

- §6.2: a non-ASCII local-part "adds `"SMTPUTF8"` to `message.requires`".
- §7.5: `s.requires; // Capability[]  e.g. ["SMTPUTF8"]`.
- §9.3: `transferEncoding: "preferEightBit"` … "adding `"8BITMIME"` to `requires`".
- §9.4: "carried as `requires: ["SMTPUTF8"]`".
- The frozen catalog: `uni.05` `requires:[]`, `uni.06` `requires:[SMTPUTF8]`, `cte.06`
  `requires:[8BITMIME]`, `eai.02`/`eai.03` `requires:[SMTPUTF8]`.

*Spelled as camelCase TypeScript identifiers:*

- §20.1: "`Capability` … is the smaller, frozen set: `"rawMime" | "customEnvelope" |
  "bccWithoutHeader" | "smtpUtf8" | "eightBitMime" | "dsn" | "idempotencyKeys" | "scheduledSend"`".

The six other members of that union appear nowhere else, so `bccWithoutHeader`, `rawMime` and the
rest are uncontested. Only `smtpUtf8`/`SMTPUTF8` and `eightBitMime`/`8BITMIME` conflict.

**What the corpus does.** It uses the SMTP extension keyword where one exists (`SMTPUTF8`,
`8BITMIME`) and the §20.1 identifier otherwise (`bccWithoutHeader`). Three reasons, none of which
is a product decision:

1. the frozen catalog — the direct authority for these cases — uses the keywords;
2. four behavioural sections use the keywords against one type declaration that uses identifiers;
3. the corpus is language-neutral by construction, and an SMTP extension keyword is the
   language-neutral name of an SMTP extension, while a camelCase TypeScript identifier is a
   language binding.

**What this does not decide.** It does not decide what the TypeScript `Capability` union spells
its members. That is a public-contract question, and this milestone authors no public contracts.
Whoever authors it must either reconcile §20.1 with §6.2/§7.5/§9.3/§9.4, or define an explicit
mapping between corpus tokens and language identifiers — and if the latter, the mapping belongs in
the corpus so that every language implements the same one.

### RESOLVED — 2026-08-30

**The decision.** Both spellings are correct, each in its own domain, and neither authority moves.

- The **TypeScript** public API uses the §20.1 union exactly:
  `"rawMime" | "customEnvelope" | "bccWithoutHeader" | "smtpUtf8" | "eightBitMime" | "dsn" |
  "idempotencyKeys" | "scheduledSend"`. That is what `@mailphase/message` exports and what
  application code writes.
- The **language-neutral corpus** keeps `SMTPUTF8` and `8BITMIME`, because those are the SMTP
  extension keywords registered by RFC 6531 and RFC 6152 — the protocol's own names — and a corpus
  that a Rust or Python implementation must read has no business carrying one language's naming
  convention.
- An explicit, exhaustive mapping between them lives in
  `tools/conformance/typescript/capability-map.mjs`. Six of the eight capabilities are spelled
  identically; exactly two differ, and the mapping is injective in both directions.

**Why this is governance and not a product change.** Nothing about what Mailphase *does* changed.
No case expectation changed, no golden changed, and no sentence of the Product Doctrine was
rewritten — including its protocol examples in §6.2, §7.5, §9.3 and §9.4, which continue to say
`SMTPUTF8`. What changed is that the repository now states, in one place, which representation
belongs in which domain, so that neither can silently drift into the other.

**What enforces it.** `tools/conformance/typescript/test/capability-map.test.mjs` asserts that the
mapping round-trips, that it is exhaustive against the *compiled* `Capability` union rather than
against source text, that every capability symbol appearing anywhere in the frozen 70 cases maps,
that `uni.06`, `cte.06`, `eai.02` and `eai.03` keep their meaning under it, and that the corpus was
not camelCased. `tools/workspace/check-public-signatures.mjs` fails if a member is added to the
union without a mapping entry.

**Why the four cases keep their `unresolved` marker.** The marker records *why the corpus spells
these two capabilities the way it does*. That reason did not evaporate when TypeScript made its
own choice — it is exactly what a future reader needs in order to understand the mapping, and a
future non-TypeScript implementation will meet the same question. The marker now points at a
resolved entry rather than an open one, and `validate-corpus.mjs` continues to report it on every
run.

**Rationale, recorded in full:** `docs/implementation-decisions/0001-capability-representation.md`.

**What is still open.** Nothing, for this entry. Note that this resolution closes only the
representation question. It says nothing about the seven other entries in this file, and
`CORPUS-AMBIGUITY-001`, `-002`, `-004`, `-005`, `CORPUS-GAP-001`, `-002` and `CONTRADICTION-002`
remain exactly as recorded.

---

## CONTRADICTION-002 — the ASCII-fallback derivation cannot produce its own worked example

**Status: OPEN. Does not block v1 bytes as authored, but will bite the first `März`.**

§8.4 states the derivation as: "1. Unicode-normalize to **NFC**, then drop combining marks."

The same section's closing paragraph states the intended worst case: a legacy client showing
"`Rechnung_Marz_2026.pdf` instead of `Rechnung März 2026.pdf`".

These cannot both hold. NFC composes `a`+`¨` into the precomposed `ä` (U+00E4), which is not a
combining mark and therefore survives step 1; step 3 then replaces it, giving
`Rechnung_M_rz_2026.pdf`. Producing `Marz` requires **NFD** — decompose, then drop the combining
diaeresis.

Both readings are defensible: NFD-then-strip is the standard way to fold diacritics and matches the
worked example, while NFC is what the numbered rule says and is what "table-free, no locale
dependence, deterministic on every platform" argues for in the surrounding prose (NFD-then-strip is
also table-free, so that argument does not settle it).

**What the corpus does.** It refuses to pick. `file.02`, `file.03` and `file.04` use
`invoice-日本-2026.pdf`, whose characters have no canonical decomposition, so the ASCII fallback is
`invoice-_-2026.pdf` under either reading and the goldens are correct either way. The frozen
catalog asks only for "non-ASCII filename", so this is a fixture choice, not a reinterpretation.

**What must happen.** The doctrine must say NFC or NFD in §8.4 step 1 and fix whichever of the two
statements is wrong. A corpus case that actually discriminates the two readings should be added at
that point — as a *new* case id, per §23.3, never by editing one of the 70.

---

## CONTRADICTION-003 — a pure context-free `compose()` cannot mint the required Message-ID

**Status: OPEN. Blocks `compose()` and `revise()` runtime implementation.**

The frozen doctrine requires all of the following, but they cannot hold together:

1. §5.1 says `compose(input)` is **pure**, synchronous, total-or-throwing, resolves defaults, and
   has the public signature `compose(input: MessageInput): Message` with no context parameter.
2. §5.2, §5.3 and §18.4 say an absent `messageId` is **minted at `compose()`**, not at send, and is
   stable across retries.
3. §5.2 says the absent value comes from `SerializationContext.newMessageId()`.
4. §9.1 supplies a `SerializationContext` to `serialize()`, not to `compose()`. The frozen §24.1
   public signatures preserve that separation: `compose(input)` takes no context while
   `serialize(message, context?)` does.
5. §9.1 defines the default generator as a UUIDv7 token at the `From` domain, using system time and
   cryptographic randomness. Calling such a generator is observable nondeterminism and therefore
   cannot occur inside a pure function.
6. §24.5's deterministic example performs two independent compositions and requires identical
   bytes:

   ```ts
   const a = await serialize(compose(input), ctx);
   const b = await serialize(compose(input), ctx);
   assert.deepEqual(a.bytesSync, b.bytesSync);
   ```

   If each `compose(input)` mints a fresh random Message-ID, the two `Message` values differ before
   the shared serialization context is used and the example cannot be byte-identical.

**Why this is a contradiction rather than an implementation detail.** Every obvious implementation
choice contradicts a frozen clause: adding a context argument changes §24.1; minting during
serialization contradicts compose-time stability; hashing content invents a new ID policy; hidden
global deterministic state is neither pure nor injectable; random compose-time minting contradicts
purity and the deterministic example; changing `mid.*` or the example rewrites authority to suit
code.

**What this milestone does.** It implements address and identity primitives that do not depend on
the Message-ID lifecycle. It does not implement `compose()`, `revise()`, Message construction,
Message-ID generation, or Message-ID warning behavior. No `mid.*` case, authored case, catalog
entry, or golden is changed.

**What must happen.** Product stewardship must amend the Product Doctrine so one coherent owner
and injection point for Message-ID generation is frozen. Only then may `compose()` be implemented.
The implementation decision record is
`docs/implementation-decisions/0002-message-id-lifecycle-blocker.md`.

---

## CONTRADICTION-004 — `compose()` cannot compute every frozen warning without serialization context

**Status: OPEN. Blocks context-dependent warning computation.**

§5.3 says normalization performed by `compose()` is exhaustive and that **warnings are computed**
there. §5.4 likewise says `compose()` returns `message.warnings`. But three warnings in §5.4 require
information that a context-free `compose(input)` does not have:

1. `nonAsciiFilenameCompat` depends on
   `SerializationContext.filenameEncoding === "strict"` (§5.4, §8.4, §9.1).
2. `largeMessage` depends on the final serialized size (§5.4, §8.7), which does not exist before
   source consumption, transfer encoding, MIME derivation and byte serialization.
3. `dateFarFromNow` compares the supplied date with `now()`, which §9.1 places on
   `SerializationContext`; the frozen `compose(input)` signature accepts no context.

Moving those warnings silently to `serialize()`, adding a context to `compose()`, guessing a
filename profile, estimating bytes, or reading ambient time would select between frozen clauses.
Milestone 3B therefore implements only warnings whose complete inputs are already available. It
does not implement these three, does not alter `Warning`, and does not claim a complete warning
lifecycle.

Product stewardship must assign context-dependent warnings to a lifecycle phase and reconcile
§5.3, §5.4, §8.7, §9.1 and the public signatures. The implementation record is
`docs/implementation-decisions/0004-warning-lifecycle-blocker.md`.

---

## CONTRADICTION-005 — the default calendar tree both has and lacks an attachment copy

**Status: OPEN. Blocks final calendar tree placement and calendar attach-copy serialization.**

Product Doctrine §7.2 row 9 freezes this input and structure:

```text
text + html + calendar
→ multipart/alternative[
    text/plain,
    text/html,
    text/calendar
  ]
```

Product Doctrine §7.4 separately freezes `calendar.attachCopy` with a default of `true`, and says
that Mailphase emits `text/calendar` inside the alternative **plus**, when `attachCopy` is true, a
separate `application/ics` attachment at the outer `multipart/mixed` level. Applying that default
to the §7.2 row 9 input requires an outer mixed level and an attachment that row 9 does not contain.

The authored corpus preserves both observable shapes rather than resolving the default conflict:

- `mime.09` is `text + html + calendar`, explicitly sets `attachCopy: false`, and expects only the
  alternative tree.
- `mime.10` is `text + html + calendar + attachments`, explicitly sets `attachCopy: true`, and
  expects an outer mixed tree containing the `application/ics` copy before caller attachments.

Those cases demonstrate the two explicit settings, but they cannot decide what the doctrine's
default means for the row 9 input. The row itself names no `attachCopy: false` condition, while
§7.4 makes the omitted value true.

Milestone 4B implements the context-independent `text/calendar; method=<METHOD>; charset=UTF-8`
leaf formatter. It does not select a final calendar tree, change the default, condition attach-copy
behavior on ordinary attachments, change `mime.09`, or treat the corpus's explicit false value as
an amendment to §7.2. Both `mime.09` and `mime.10` remain blocked at calendar-tree placement and
their full authored serialization cases remain not evaluated.

Product stewardship must make §7.2 and §7.4 state one consistent default tree before calendar
placement is implemented. The implementation record is
`docs/implementation-decisions/0006-calendar-attach-copy-blocker.md`.

---

## AUTHORITY-GAP-001 — the frozen media-type inference table is absent

**Status: OPEN. Blocks attachment media-type inference.**

§5.3 requires `compose()` to infer missing attachment media types through §8.6. Section 8.6 freezes
a dependency-free, embedded, approximately 120-entry extension table, says it is seeded from IANA
at v1, and says the package reference documents it in full. No such table appears in the Product
Doctrine, conformance cases, catalog, goldens, implementation decisions, deep research or dossiers
supplied to this repository.

Reconstructing it from memory, the host OS, `mime-db`, another package, current IANA data or a live
registry would make external mutable data—not the frozen product authority—the v1 API. Milestone
3B therefore validates and preserves an explicitly supplied `mediaType`, but does not infer a
missing one and does not claim §8.6 complete. Unknown syntactically valid explicit types remain
valid; there is no content sniffing.

Product stewardship must supply the complete, versioned v1 extension table before inference can
be implemented. The implementation record is
`docs/implementation-decisions/0005-media-type-table-authority-gap.md`.

---

## CORPUS-AMBIGUITY-001 — is `--mp-b0` the boundary value or the delimiter line?

**Status: a reading was taken and is recorded. It affects every multipart golden.**

§9.1: `newBoundary(path: readonly number[]): string` … `defaultContext()` supplies "`newBoundary` =
`--mp` + 24 hex characters from a CSPRNG".
§9.2 and §22.1: `deterministicContext` "generates boundaries `--mp-b0`, `--mp-b1`, … in traversal
order". The frozen catalog's `bnd.01` note repeats "`--mp-b0, --mp-b1 ...`".

Reading (A): the boundary **value** is `--mp-b0`, so a delimiter line is `--` + value = `----mp-b0`.
Reading (B): `--mp-b0` is the **delimiter line**, so the value is `mp-b0`.

**The corpus takes reading (A)**, for the reason in `DERIVATION.md` rule C1: the same sentences give
the Message-ID as the bare token `mp-000001@example.com`, matching §9.1's explicit "bare token, no
angle brackets", so both are quoted in the form the context function *returns*. §9.1 also describes
`newBoundary` as returning a string and spells its `--mp` prefix as part of that string.

If reading (B) is what was meant, every multipart golden changes by exactly two hyphens per
delimiter line and the fix is mechanical. Recording it here is cheaper than discovering it later
from a diff.

---

## CORPUS-AMBIGUITY-002 — does `undisclosedRecipients` suppress `bccOnlyNoVisibleRecipients`?

**Status: OPEN. `bcc.03` deliberately does not assert its warning set exhaustively.**

§5.4's firing condition is mechanical: "`bcc` non-empty, `to` and `cc` empty". With
`undisclosedRecipients: true` the `to` **field** is still empty — only the emitted header is
synthesized — so the condition is still satisfied and the warning still fires.

§12.4 reads the other way by arrangement: it introduces the warning while describing the default
(no `To:` synthesized), then offers `undisclosedRecipients` as what "callers who want the
traditional placeholder" set. The frozen catalog sharpens the suggestion: `bcc.02` is
`golden+warning:bccOnlyNoVisibleRecipients` and `bcc.03` is bare `golden`.

The catalog's own preamble says `+warning:X` means "the warning must **also** be present" — an
additive assertion, not an exhaustive one — so bare `golden` does not actually assert the warning's
absence, and the contrast is suggestive rather than decisive.

**What the corpus does.** `bcc.03` asserts its golden bytes and its capability requirement exactly,
and marks its warning set non-exhaustive with this identifier. An implementation passes `bcc.03`
whether or not it emits the warning. That is a deliberately weaker expectation than every other
case, and `tools/conformance/validate-corpus.mjs` reports it on every run so it cannot be forgotten.

**What must happen.** §5.4's firing condition should say whether it reads the field or the emitted
header. Then `bcc.03`'s warning set becomes exhaustive.

---

## CORPUS-AMBIGUITY-004 — does the 64-character truncation reach `filename*`?

**Status: OPEN. `file.05` asserts one reading; the alternative is one line of diff.**

§8.4 step 6, "Truncate the base name to 64 characters, preserving the extension", sits inside a
numbered list introduced as "**The ASCII-fallback derivation**". The frozen catalog's note on
`file.05` is "base truncated to 64, extension preserved" and does not say which parameter.

Reading (A): only the ASCII fallback is truncated; `filename*` carries the untruncated original,
because RFC 6266 §4.3 (which §8.4 cites) calls `filename*` "the more expressive" parameter and the
fallback the legacy one.
Reading (B): both are truncated, so the two parameters never disagree.

**What the corpus does.** `file.05` takes reading (A): `filename="<64 a's>.txt"` and
`filename*=UTF-8''<296 a's>.txt`. It is marked unresolved.

**What must happen.** §8.4 should say whether truncation is a property of the fallback or of the
emitted filename generally.

---

## CORPUS-AMBIGUITY-005 — does the default `h=` name headers the message does not have?

**Status: OPEN. Avoided by fixture choice; nothing in v1 depends on it.**

§10.3 gives the default `h=` as an unconditional list — "`From, Sender, Reply-To, To, Cc, Subject,
Date, Message-ID, MIME-Version, Content-Type, Content-Transfer-Encoding`" — "plus `List-Unsubscribe`
and `List-Unsubscribe-Post` **whenever present**". Only the last two are conditioned on presence,
which reads as though the base list is not.

Naming an absent header in `h=` is a real and deliberate technique (it prevents a relay from adding
one), so the unconditional reading is not a slip. But the doctrine never says so, and the opposite
reading — filter the base list to headers the message actually has — is the more common behaviour.

**What the corpus does.** `dkim.02` and `dkim.03` carry every header of the base list, so their
expectations are identical under both readings.

**What must happen.** §10.3 should say. A discriminating case should then be added under a new id.

---

## CORPUS-GAP-001 — the frozen 70 contains no single-attachment collapse case

**Status: recorded. Not fixable in v1 without breaking the frozen count.**

§7.2 states "Empty levels always collapse — a multipart with one child is replaced by that child,
recursively, before emission", and §23.2 lists the `mime.` category as "one per row of §7.2, plus
empty-level collapse, plus `OrphanedInlineError`" — but §7.2 has exactly 12 rows and the category
has exactly 12 cases, so there is no case left over to exercise the collapse.

The natural collapse case is row 11 with a single attachment, where `M[ attachment ]` becomes the
attachment itself and the message has no multipart wrapper at all. `mime.11` uses two attachments
so that the row it is named for is what it actually tests.

Adding a case would change the frozen 70, which this milestone may not do. The gap is recorded so
that the next corpus revision adds it under a new id rather than rewriting `mime.11`.

---

## CORPUS-GAP-002 — the regenerated boundary is unspecified

**Status: recorded. `bnd.02` preserves the catalog's permitted choice instead of inventing bytes.**

The frozen catalog gives `bnd.02` the expectation `golden|throws:MP_BOUNDARY_COLLISION` with the
note "regenerate or fail; never emit a colliding boundary". The doctrine does not say what boundary
a regeneration produces: `deterministicContext` generates `--mp-b0`, `--mp-b1`, … in traversal
order, and nothing defines the successor of a rejected boundary.

Authoring a golden for the regenerating branch would therefore mean inventing implementation
behaviour, which this milestone must not do.

**What the corpus does.** `bnd.02` keeps both branches. The refusing branch expects
`MP_BOUNDARY_COLLISION`. The regenerating branch expects success carrying the named invariant
`generatedBoundaryAbsentFromAllPartContent` — which is exactly what the catalog's "never emit a
colliding boundary" asserts — and no golden. The comparator passes on either branch and fails when
neither holds, which `falsification.test.mjs` demonstrates.

**What must happen.** If a future doctrine revision specifies the regeneration sequence, the
alternative can collapse to a single golden under a new case id.

---

## CONTRADICTION-006 — `timezone: "local"` cannot satisfy cross-platform determinism

**Status: OPEN. Blocks only whole-message serialization with the local-timezone mode.**

§9.1 freezes `SerializationContext.timezone` as `"utc" | "local" | number`. Section 9.2 then
requires byte-identical output on every supported runtime and platform when all context fields are
equal. A context whose `timezone` field equals `"local"` does not contain a numeric UTC offset or
time-zone identifier. The same instant can therefore render with different clock fields and zone
offsets on hosts in Chicago, Berlin and UTC even though the `Message`, callback results and every
context field are equal.

Reading the process timezone would violate the stated pure input boundary and the cross-platform
claim. Treating `"local"` as UTC, capturing a hidden offset, or using a platform time-zone database
would silently redefine either the mode or the determinism guarantee.

**What Milestone 4C does.** UTC and explicit numeric-minute offsets are deterministic and are
implemented. The internal whole-message kernel returns this blocker for `"local"`; it does not
consult host locale or timezone state.

**What must happen.** Product authority must either supply the local offset as explicit context,
weaken the cross-platform claim for this mode, or remove/redefine `"local"`.

---

## AUTHORITY-GAP-002 — `list.post: false` has no frozen wire representation

**Status: OPEN. Blocks only emission of that List field value.**

§6.5 freezes `list.post?: string | false`, but specifies wire bytes only for
`List-Unsubscribe` and `List-Unsubscribe-Post`. Neither the doctrine, authored cases, goldens nor
DERIVATION.md says whether `false` emits `List-Post: NO`, omits the field, or uses another
representation. Choosing one would create product bytes from convention rather than authority.

**What Milestone 4C does.** String-valued `List-Post` and every other authored List value are
emitted. `post: false` returns this blocker and performs no serialization.

**What must happen.** Product authority must freeze the exact field-body bytes and add a
discriminating conformance case.

---

## AUTHORITY-GAP-003 — custom-header strings erase the branded Message-ID distinction

**Status: OPEN. Blocks future public-input normalization, not the explicitly normalized byte
kernel.**

§6.4 and the public contract distinguish `string` from branded `MessageId` inside `HeaderValue` so
that one is unstructured while the other uses Message-ID formatting. `MessageId` is a branded
TypeScript `string`; its brand does not exist at runtime. Consequently a value typed as
`MessageId` and an identical ordinary string are observably the same value when `compose()` later
receives the `headers` record. Syntax guessing would reinterpret ordinary strings, while treating
all strings as unstructured would discard the promised typed form.

**What Milestone 4C does.** Its internal already-normalized model has explicit `unstructured`,
`date`, `number` and `messageIds` variants and serializes each deterministically. It does not guess
which variant a bare runtime string was intended to be. Public `compose()` remains blocked by
`CONTRADICTION-003` independently.

**What must happen.** Product authority must provide a runtime-reified Message-ID value or choose
an unambiguous custom-header representation before public normalization is implemented.

---

## CONTRADICTION-007 — `CompletionUnknown` both preserves and erases known RCPT replies

**Status: OPEN. Blocks only the SMTP-specific mapping of RCPT-stage recipient outcomes into
`CompletionUnknown`.**

Product Doctrine §15.2 freezes the general recipient-outcome rule: a recipient status is what the
server actually said about that recipient, and `accepted`, `rejected` and `deferred` are used when
a per-recipient reply was read. An SMTP recipient that returned `250` at `RCPT TO` therefore has a
known `accepted` state even if the server later fails to reply after the terminating dot.

Product Doctrine §15.5's frozen `CompletionUnknown` JSON example instead renders every at-risk
recipient with `status: "unknown"`. SMTP must have accepted each such recipient at `RCPT TO` before
the client could transmit DATA, so that example replaces known per-recipient replies with an
epistemic message-level state.

Those readings cannot both govern the same SMTP result. Preserving `accepted` follows §15.2's
general rule and keeps the actual server reply; rewriting it to `unknown` follows the only authored
`CompletionUnknown` record example and may better communicate downstream uncertainty.

**What Milestone 5C does.** The generic result kernel can represent `CompletionUnknown` and
preserves the explicit status supplied by its future transport caller. It accepts `unknown` only
for this result variant, but it does not rewrite a supplied RCPT-stage `accepted` status to
`unknown` and does not claim which status an SMTP classifier must supply. Tests establish that
both states are representable without selecting a canonical SMTP mapping.

**What must happen.** Product authority must state whether §15.2 or the §15.5 example controls the
SMTP post-dot mapping. The future SMTP classifier remains blocked on that one decision. The
implementation record is
`docs/implementation-decisions/0013-completion-unknown-recipient-status-blocker.md`.

---

## AUTHORITY-GAP-004 — parameterless `toJSON()` has no owner for `logRecipients`

**Status: OPEN. Blocks only plaintext-recipient result records; the safe hashed default is fully
specified and implemented.**

Product Doctrine §§15.2, 15.5 and 17.5 freeze `result.toJSON()` as synchronous and parameterless.
Section 21.4 says recipient addresses appear only when `logRecipients: true`, and §26.3 assigns
`MAILPHASE_LOG_RECIPIENTS` to events, but no `SendResult`, `toJSON()`, `Transport`, result-helper or
constructor signature supplies that option. No frozen authority says whether result records read
an environment variable, capture an observer setting, or receive policy at construction time.

Adding a `toJSON(options)` parameter would change §24.1, reading mutable global state would make a
result's record nondeterministic, and placing the option on an unrelated public contract would
invent API. Milestone 5C therefore implements only the authoritative safe default:
`sha256(lowercased addr-spec)[0:16]` replaces every recipient address occurrence in the record.

**What must happen.** Product authority must assign `logRecipients` to a public lifecycle owner
before plaintext-recipient result records can exist. The implementation record is
`docs/implementation-decisions/0014-send-record-recipient-logging-gap.md`.
