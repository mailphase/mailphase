# @mailphase/message

> **Status: frozen contracts plus the Milestones 3A–5C message, envelope, submission, and result safety foundation.**
> The narrow public address/Content-ID and explicit-envelope APIs, with their programmer-error
> hierarchy, are real runtime behavior. The context-independent message validator, serializer,
> MIME, whole-message, envelope-derivation, PreparedSubmission, capability-gate, and SendResult kernels are internal groundwork, not new public
> helper APIs. There is still no `compose()`, `revise()`, `Message` construction, public
> `serialize()`, public `deriveEnvelope(Message)`, public `prepared()`, transport, or placeholder for
> any of them.

The dependency root of the Mailphase product topology (Product Doctrine §4.1, §4.2). Every other
first-party package depends on this one and on nothing else of ours, and this one depends on
nothing at all — **zero runtime dependencies, permanently**.

It owns the shared types as well as the message model, including the `Transport`, `SendResult`,
`RetryGuidance` and `TransportCapabilities` contracts. That is deliberate: it is what lets a
third-party transport author take exactly one dependency, and it is why the root is named for the
message rather than called `core`.

## Runtime API now implemented

The package currently implements exactly:

```ts
mailbox(address, name?)
parseMailbox(input)
parseMailboxList(input)
envelopeMailbox(address)
contentId(token)
contentId.random()
cidUrl(id)
envelope({ reversePath, forwardPaths, dsn? })
assertAccepted(result)
describeResult(result)
isRetryable(result)
```

Mailphase intentionally accepts a **narrower language than RFC 5322**. An addr-spec uses a dot-atom
local-part by default. The reader accepts `local@domain`, `Display Name <local@domain>`, quoted
display names, and comma-separated lists of those forms. Groups, comments, route syntax, address
literals, folding, tolerant repair, leading `-`, CR, LF, and NUL are deliberately rejected.
Quoted local-parts remain off in every public function above; the internal future-composition
kernel can enable them through the same grammar, but `compose()` does not exist yet.

`HeaderMailbox` is not `EnvelopeMailbox`: the former may contain a display name, while the latter
is only an `AddrSpec`. `envelopeMailbox("Dana <dana@example.com>")` fails instead of discarding
`Dana`. `ReversePath` includes `null` for SMTP `<>`; public `envelope()` preserves that explicit
null and refuses `""` or `"<>"` as alternate spellings.

Internationalized domains retain a validated Unicode U-label and ASCII A-label interpretation.
A U-label domain alone therefore does **not** require SMTPUTF8. A non-ASCII local-part does, and
the parser records that fact as internal metadata for the future message layer. Local-part case is
preserved; domain case is canonicalized. The dependency-free IDNA2008 core and the conservative
refusal of ContextJ/ContextO/right-to-left labels are documented in
[implementation decision 0003](../../docs/implementation-decisions/0003-idna2008-web-platform-profile.md).

`ContentId` stores one bare token. The internal MIME part writer adds `<...>`; `cidUrl()` adds
`cid:` and RFC 2392 escaping. Wrapped tokens and already-prefixed `cid:` values are rejected so the
same identity cannot enter through multiple representations. Random IDs use Web Crypto, never
`node:crypto`.

Invalid syntax throws `InvalidAddressError` with `MP_INVALID_ADDRESS`. CR/LF/NUL address injection
throws `HeaderInjectionError` with `MP_HEADER_INJECTION`. Early rejection is defense in depth: the
common header writer independently enforces the final emission-time invariant immediately before
bytes. Full mailbox serialization has not yet been connected to that writer.

## Internal message-safety kernel now implemented

The future `compose()` implementation now has one internal, context-independent path for:

- enabling the frozen quoted-local-part subset through `allowQuotedLocalPart`, while every public
  address function above retains the default-off policy;
- validating custom field names and values, rejecting the frozen reserved-header set
  case-insensitively, and validating structured `List-*` values including HTTPS-only one-click;
- rejecting empty message shapes, inline resources without HTML, ambiguous `Source` objects,
  invalid stream sizes, missing inline CIDs, unsafe filenames, and malformed explicit media types;
- applying the calendar defaults `filename: "invite.ics"` and `attachCopy: true`; and
- deterministically analyzing only `htmlWithoutText`, `inlineWithoutReference`,
  `referenceWithoutInline`, `duplicateRecipient`, `attachmentWithoutFilename`,
  `calendarWithoutText`, and `listUnsubscribeWithoutOneClick`.

These validators and analyzers are deliberately not exported. They validate semantic structure but
do not emit a header, read a file, invoke a stream factory, fetch a URL, infer a media type, or
create a `Message`. CR/LF/NUL rejection remains defense in depth; the downstream byte
writer must repeat the safety check at emission.

The runtime error hierarchy now also includes `ReservedHeaderError` (`MP_RESERVED_HEADER`),
`OrphanedInlineError` (`MP_ORPHANED_INLINE`), `EmptyMessageError` (`MP_EMPTY_MESSAGE`), and
`InvalidListUnsubscribeError` (`MP_INVALID_LIST_UNSUBSCRIBE`).

## Public envelope construction and internal derivation kernel now implemented

`envelope()` constructs a normalized, deeply immutable SMTP envelope independently of all visible
message headers. Forward paths use the same narrow addr-spec grammar as `envelopeMailbox()`, retain
first-seen order, and de-duplicate with a case-sensitive local-part and case-insensitive domain.
The function refuses a display name and throws `NoRecipientsError` (`MP_NO_RECIPIENTS`) when the
final path set is empty. Its stable code is recorded in
[implementation decision 0011](../../docs/implementation-decisions/0011-no-recipients-error-code.md).

DSN request metadata is cloned, validated, and frozen without interpreting ORCPT associations or
emitting SMTP parameters. Unicode local-parts add `smtpUtf8`; Unicode domains with an equivalent
A-label do not. A DSN request adds `dsn`. No transport capability is added merely because it might
be supported.

The future Message adapter has one internal derivation kernel. Its reverse-path precedence is an
explicit override (including `null`), then `Sender`, then `From`; its default forward paths are
`to`, then `cc`, then `bcc`; and an explicit recipient override replaces that set rather than
merging. Header arrays are never rewritten. Hidden non-enumerable provenance distinguishes derived,
override-derived, and explicit envelopes so later preparation can enforce `customEnvelope` without
widening the public `Envelope` contract or misusing `Envelope.requires`.

Public `deriveEnvelope(Message)` remains absent because the Message runtime remains blocked by
`CONTRADICTION-003`. SMTP DSN command emission remains later work.

## Internal PreparedSubmission and capability-gate kernel now implemented

The internal 5B layer accepts only an explicit already-serialized `transmitted` view plus an
immutable runtime `Envelope`. It copies the canonical bytes once, returns a fresh `Uint8Array` from
every `bytes()` call, creates a fresh Web `ReadableStream` on every `stream()` call, and never sees a
`Message` or performs serialization. Archival projection is refused synchronously from its
structural projection tag before bytes are inspected; see
[implementation decision 0012](../../docs/implementation-decisions/0012-prepared-projection-identity.md).

Requirements are aggregated once in the frozen capability order. Signed state adds `rawMime`;
override-derived and explicit envelope provenance add `customEnvelope`; DSN, SMTPUTF8, 8BITMIME and
Bcc requirements survive their earlier layers; and an idempotency key adds the sole soft requirement
`idempotencyKeys`. Provenance remains hidden and `Envelope.requires` is not misused to carry it.

One exhaustive internal evaluator maps every `Capability` to the exact `TransportCapabilities`
field, separates missing hard requirements from unsupported soft idempotency, and has no access to
submission bytes. The result kernel maps a hard refusal to the frozen `NotSent` /
`capabilityUnsatisfied` shape without performing I/O or silently discarding an idempotency key.

An explicitly supplied `StructuredProjection` is deeply cloned and protected from mutation. When it
is absent, it stays absent: the kernel never parses MIME to fabricate provider fields. Public
`prepared()` remains absent until the runtime `SerializedMessage` exists, and no Transport is
implemented.

> A transport receives prepared bytes and an envelope. It never receives a Message and never gets
> permission to serialize one.

## Total SendResult runtime and public helpers now implemented

One internal constructor now creates every frozen result variant from explicit outcome facts:

- `Accepted` requires every envelope recipient to be accepted, includes `acceptedAt`, and says
  **accepted for delivery**—never delivered;
- `PartiallyAccepted` derives its accepted, rejected and deferred projections in envelope order,
  and its retry subset contains deferred recipients only;
- `NotSent` guarantees zero downstream copies while preserving any RCPT-stage facts already
  learned, including positive replies before an all-or-nothing abort; and
- `CompletionUnknown` is a first-class value with `retryMayDuplicate`, explicit at-risk recipients,
  byte/timing facts, concrete mitigations, and the frozen §17.4 explanation.

Every result is deeply immutable and contains exactly one `RecipientOutcome` for each envelope
forward path. The generic kernel does not inspect protocol text, retry, read a clock, or perform I/O.
The future SMTP/provider classifier remains responsible for turning protocol facts into these
explicit constructor inputs.

`toJSON()` is synchronous and returns a fresh queue-safe `SendRecord`: it omits arbitrary causes and
provider bodies, contains no message body or credential fields, and replaces every recipient
reference with `sha256(lowercased addr-spec)[0:16]` using a portable synchronous SHA-256
implementation. Plaintext recipient opt-in remains blocked because the frozen parameterless API
has no owner for `logRecipients`; see
[implementation decision 0014](../../docs/implementation-decisions/0014-send-record-recipient-logging-gap.md).

The public helpers preserve the value-first model:

```ts
isRetryable(result) // true only for retry.action === "retry"
assertAccepted(result) // narrows, or throws SendFailedError (MP_SEND_FAILED)
describeResult(result) // deterministic and never claims delivery
```

In particular, `isRetryable(completionUnknown) === false`: automatically retrying
`retryMayDuplicate` would erase the distinction the result model exists to preserve.
`assertAccepted()` is the only opt-in exception path; transport outcomes themselves still resolve
as values. The error code decision is recorded in
[implementation decision 0015](../../docs/implementation-decisions/0015-send-failed-error-code.md).

The doctrine currently conflicts on whether future SMTP `CompletionUnknown` results preserve known
RCPT-stage `accepted` statuses or rewrite them to `unknown`. The generic kernel preserves whichever
status the caller explicitly supplies and chooses neither SMTP mapping; see
[implementation decision 0013](../../docs/implementation-decisions/0013-completion-unknown-recipient-status-blocker.md).
No SMTP/provider classifier, automatic retry, observer runtime, transcript runtime, or testing
transport is implemented.

## Internal serializer safety and encoding kernel now implemented

The dependency-free serializer kernel proves these low-level invariants independently of MIME-tree
assembly:

- one final-authority header byte writer creates every structural CRLF itself, measures physical
  lines in UTF-8 octets, folds greedily only at formatter-authorized boundaries, and refuses an
  unbreakable line above 998 octets;
- UTF-8 RFC 2047 encoded-words are limited to 75 characters, split only between Unicode
  characters, and choose B or Q by shorter serialized output with Q winning ties;
- textual bodies normalize CRLF, LF and lone CR to platform-independent CRLF with deterministic
  terminal behavior;
- the default transfer policy selects 7bit for safe short text, quoted-printable for non-ASCII or
  overlong text, and MIME Base64 for binary bytes; `preferEightBit` uses 8bit only when legal and
  records the `eightBitMime` requirement; and
- quoted-printable and Base64 physical lines stay within 76 characters with deterministic CRLF.

Input validation catches mistakes early; the header writer independently enforces safety again at
byte emission and does not trust validated objects. Tests deliberately forge hostile internal
values corresponding to every `inj.01`–`inj.05` origin and prove the common writer refuses them.

These facilities are internal. They do not construct canonical whole-message headers, filenames,
sources, or `SerializedMessage` values. Milestone 4A's only public value was
`UnfoldableHeaderError` with `MP_UNFOLDABLE_HEADER`.

## Internal MIME tree and multipart assembly kernel now implemented

The next internal layer now derives and emits every unblocked §7.2 shape for in-memory content:

- `related` stays inside `alternative`, ordinary attachments stay at the outermost `mixed`, and
  empty or one-child multipart levels collapse recursively;
- alternatives retain the fixed `text → html` order, while inline-resource and attachment
  collections retain caller order;
- text, HTML, inline, and explicit-media-type attachment entities reuse the serializer transfer
  kernel, and every MIME header passes through the same final-authority header writer;
- `Content-ID` is emitted with brackets while the stored `ContentId` remains bare;
- multipart boundaries are supplied by deterministic tree paths, validated, kept unique, and
  checked against fully encoded child material before emission; and
- the returned internal report uses the frozen public `MimeNode` shape and is deeply immutable.

For all-in-memory fragments, `size` is exact and `preferEightBit` requirements are aggregated once
as `eightBitMime`. File and stream sources are never consumed here. Missing attachment media types
remain `AUTHORITY-GAP-001`, and only safe ASCII filenames needed by unambiguous MIME fixtures are
passed through; no filename profile, fallback, or truncation behavior is implemented.

Calendar leaf formatting is implemented, but final calendar placement is not. Section 7.2's
alternative-only row conflicts with §7.4's default attach-copy mixed tree, so both `mime.09` and
`mime.10` remain blocked by
[implementation decision 0006](../../docs/implementation-decisions/0006-calendar-attach-copy-blocker.md).

Boundary collisions take the error branch explicitly permitted by `bnd.02` and throw the new
public `BoundaryCollisionError` (`MP_BOUNDARY_COLLISION`). The decision is recorded in
[implementation decision 0007](../../docs/implementation-decisions/0007-boundary-collision-policy.md).
The MIME functions themselves remain internal and cannot be imported through the package exports
map; there is still no public `serialize()` or `SerializedMessage` runtime.

## Internal whole-message serialization and projection kernel now implemented

The internal 4C layer accepts an explicit already-normalized model containing its Date,
Message-ID, timezone policy, mailboxes, headers and completed MIME result. It never reads a clock,
mints an identity, chooses a compose-time default, or re-derives MIME. It now provides:

- the exact §9.5 top-level order for Date, address, identity/threading, Subject, MIME, List,
  Auto-Submitted, priority and insertion-ordered custom fields;
- safe mailbox-list rendering with quoted ASCII phrases, RFC 2047 Unicode display names, A-label
  domains and message-wide `smtpUtf8` detection;
- deterministic UTC and numeric-offset Date formatting without locale APIs;
- transmitted projection that cannot emit `Bcc`, including the Bcc-only and explicit
  `undisclosed-recipients:;` forms, plus the corpus-authored archival Bcc placement after `Cc`;
- exact integration of the 4B MIME root, canonical unique requirement aggregation, exact in-memory
  byte size, and cloned byte ownership; and
- complete byte-for-byte comparison against every eligible committed whole-message golden while
  continuing to report public `serialize` as `notEvaluated`.

Input validation still is not trusted as the emission boundary: every whole-message field is
rendered through the common 4A writer, and tests deliberately bypass earlier validators with
hostile metadata.

Three narrowly isolated modes remain blocked rather than guessed. `timezone: "local"` cannot meet
the cross-platform determinism claim without more context
([decision 0008](../../docs/implementation-decisions/0008-local-timezone-determinism-blocker.md));
`list.post: false` has no frozen bytes
([decision 0009](../../docs/implementation-decisions/0009-list-post-false-authority-gap.md)); and
the branded `MessageId` member of `HeaderValue` is erased at runtime, so future public input
normalization needs a reified representation
([decision 0010](../../docs/implementation-decisions/0010-custom-header-message-id-reification-gap.md)).
The explicit normalized 4C kernel supports tagged Message-ID custom values without making that
upstream choice.

## Implementation blocker: Message-ID lifecycle

`compose()` remains absent because the frozen doctrine simultaneously requires it to be pure and
context-free, requires it to mint a random/time-derived Message-ID through a serialization context
it does not receive, and requires two independent compositions to serialize identically. No local
interpretation was invented. See
[implementation decision 0002](../../docs/implementation-decisions/0002-message-id-lifecycle-blocker.md).

Two other authority limits are preserved rather than guessed:

- context-dependent warnings cannot be assigned to context-free `compose()` under the current
  doctrine; see [implementation decision 0004](../../docs/implementation-decisions/0004-warning-lifecycle-blocker.md);
- the frozen media-type extension table is absent from the supplied authority, so explicit media
  types are preserved and syntax-checked while inference remains unimplemented; see
  [implementation decision 0005](../../docs/implementation-decisions/0005-media-type-table-authority-gap.md).
- default calendar attach-copy placement conflicts with the frozen derivation table; see
  [implementation decision 0006](../../docs/implementation-decisions/0006-calendar-attach-copy-blocker.md).

Together with the Message-ID blocker and the dependency-free IDNA profile in
[implementation decision 0003](../../docs/implementation-decisions/0003-idna2008-web-platform-profile.md),
these are the implementation decisions currently constraining the message layer.

## The semantic boundaries this package exists to make mechanical

Mailphase's design is a set of distinctions that other libraries collapse. The type system is where
they stop being documentation and start being enforced.

### `MessageInput` → `Message` → `SerializedMessage` → `PreparedSubmission`

Four types, three arrows, and no shortcuts between them.

| Type | What it is | Why it is not the next one |
|---|---|---|
| `MessageInput` | what a caller writes | un-validated, un-normalized, and ergonomic — addresses are strings |
| `Message` | the intended composed, immutable, branded value | runtime construction is blocked until the Message-ID lifecycle contradiction is resolved |
| `SerializedMessage` | bytes, plus the tree that was built and what it requires | produced **once**, as a pure function of `(Message, SerializationContext)` |
| `PreparedSubmission` | bytes plus envelope plus requirements | the only thing a transport ever sees |

These are contract boundaries; the three transformations are not implemented yet. The last
boundary is the load-bearing one. `PreparedSubmission` has **no `message` field**, so a
transport cannot re-serialize. That is not a style preference: re-serialization at submit time is
how DKIM signatures get invalidated, and how two transports produce different bytes for one logical
message. `compose → serialize (once) → sign → submit` is enforced by there being no other path.

There is also no mutable builder. A message that can change after serialization is the mechanism
behind the DKIM-invalidation class of bugs; one that can change after envelope derivation is the
mechanism behind Bcc leaks. Immutability removes both categories rather than documenting them.

### Message headers ≠ SMTP envelope

`HeaderMailbox` may carry a display name. `EnvelopeMailbox` is a bare `AddrSpec` — there is nowhere
for a display name to go, because `MAIL FROM` and `RCPT TO` have nowhere to put one.

`ReversePath` is `EnvelopeMailbox | null`, and the `null` is the whole reason a plain string cannot
model the sender: RFC 3464 §2 requires DSNs to use `MAIL FROM:<>`, and `<>` is simultaneously a
legal envelope sender and an illegal `From:`.

Headers and envelope are computed **independently**. `To:` and `Cc:` render what the caller wrote,
including duplicates; the envelope is de-duplicated. They are different authorities with different
purposes — the header is a display of intent, the envelope is a delivery instruction — and silently
rewriting one to match the other would change the message's visible content.

> Message headers and SMTP envelope are independent authorities. Mailphase does not rewrite one to
> make it resemble the other.

Bcc recipients reach the envelope and never the transmitted bytes. There is no option that changes
that, so there is no field here that could turn it off.

### Submission acceptance ≠ delivery

No type in this package has a field called `delivered`, and no result variant implies delivery.
RFC 5321 §4.1.1.4 says a `250` means the receiver *"takes full responsibility"* — a custody
receipt, not a delivery report. The vocabulary is `acceptedForDelivery`, and "delivered" is banned
in code, docs and CLI output.

### Transport outcomes are values, not exceptions

```ts
type SendResult = Accepted | PartiallyAccepted | NotSent | CompletionUnknown;
```

Anything the network or a server did is a returned value. Anything the programmer did wrong throws.
A `switch` on `kind` with a `never` check in the default branch is a compile-time totality proof.

`CompletionUnknown` is the reason this matters. It means the terminating `CRLF.CRLF` reached the
socket and no reply came back — the message may or may not have been accepted. It is a **first-class
value, never an exception**, and that is the anti-blind-retry mechanism made structural rather than
advisory: the dominant idiom in this ecosystem is `try { await send() } catch { throw }` inside a
job that retries on throw, and because Mailphase never throws for an outcome, that idiom *cannot*
blind-retry an ambiguous send. To retry, code has to read `result.retry.action` — and the string it
reads is `"retryMayDuplicate"`.

Which is why `RetryGuidance.action` has three values and not a boolean:

```ts
"doNotRetry" | "retry" | "retryMayDuplicate"
```

A boolean `retryable` cannot hold the difference between "safe to retry" and "retrying may deliver
a second copy". There is deliberately no such field, and a negative type test asserts it stays
absent.

### Message requirements ≠ transport capabilities

`Capability` is what a message *requires* — a small closed union of string literals, computed at
serialization and never guessed. `TransportCapabilities` is what a transport *can do* — a rich
record, because several of its answers are not booleans: `perRecipientResults` has three
meaningfully different values, and `idempotencyKeys` carries limits when it is supported.
Flattening the second into the first would lose exactly the information the capability check exists
to use.

## Capability spellings: two representations, one meaning

`Capability` uses camelCase literals — `"smtpUtf8"`, `"eightBitMime"`. That is the **TypeScript**
representation, frozen by Product Doctrine §20.1.

The language-neutral conformance corpus in `conformance/v1/` names the same two capabilities
`SMTPUTF8` and `8BITMIME`. That is the **protocol** representation: they are the SMTP extension
keywords registered by RFC 6531 and RFC 6152, and a corpus that a future Rust or Python
implementation must read has no business carrying one language's naming convention.

Six of the eight capabilities are spelled identically. Exactly two differ, and the explicit mapping
between them lives in `tools/conformance/typescript/capability-map.mjs`. Neither authority was
rewritten to accommodate the other — see
`docs/implementation-decisions/0001-capability-representation.md`.

## Runtime support

Frozen by §3.4: Node ≥ 22, and additionally Deno, Bun, Cloudflare Workers and browsers.

That is enforced, not asserted. The package compiles with `types: []` and
`lib: ["ES2022", "WebWorker"]`, so an ambient `@types/node` anywhere in the workspace cannot make
`Buffer` or `process` compile here, and `document` is not available either. The declaration output
is then audited with the TypeScript AST for `any`, for `node:` module specifiers, for `Buffer` and
for `NodeJS.*`. A second AST gate audits runtime sources for Node built-in imports and globals — see
`tools/workspace/check-public-signatures.mjs` and `tools/workspace/check-runtime-portability.mjs`.

Dual ESM + CJS ship through an `exports` map, and both are resolved from a real external consumer
on every run by `tools/workspace/check-package-resolution.mjs`.

## What is exported

Exactly the 43 shared type names frozen in Product Doctrine §24.1 plus 22 authorized runtime
exports: ten address/Content-ID/envelope/result functions and twelve error classes. Internal parsers,
serializer encoders, MIME/whole-message/envelope derivation, preparation, capability evaluation,
result construction, recipient hashing, provenance, header writing, IDNA, Punycode, normalizers,
warning analysis and SMTPUTF8 metadata are
not re-exported, and the `exports` map allows no package deep import. A compiler-backed gate fails
if a name goes missing or an extra one appears.

## Authority

```
Product Doctrine  →  authored conformance cases + goldens  →  public TypeScript contracts  →  runtime
```

These contracts answer to the doctrine and to the corpus, in that order. The corpus must be able to
contradict this package — types are never generated from it, and it is never regenerated from them.

## Licence

MIT — see `LICENSE`.
