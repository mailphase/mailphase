# Mailphase — Product Doctrine, UX Specification, and Implementation Gate

**Status: FROZEN.** This document is the product. Implementation may begin against it without inventing behavior.
**Compiled:** 2026-08-30
**Supersedes:** the open decisions listed in *Mailphase — Deep Research Report* §21 ("Decisions We Should Not Make Yet"). Every one of those twenty items is closed below; §36 records where each was closed.
**Corpus:** `research/mailphase-deep-research.md` and `research/dossiers/*` (~119,000 words, 795 URLs). New primary-source research performed for this phase is marked **[NEW]**.

---

## How to read this document

### Evidence grading (unchanged from the corpus)

| Mark | Meaning |
|---|---|
| **[N]** | Normative standard text |
| **[D]** | Documented implementation behavior |
| **[E]** | Empirical evidence — issue, advisory, incident, measured statistic |
| **[I]** | Inference drawn from the marked material |
| **[U]** | Unverified or contested — **never** the sole basis of a frozen decision |

A **frozen decision** may rest on `[I]`, but where it does, the inference and its alternative are both stated, so a future reader can re-open the decision knowingly rather than accidentally. No `[U]` item is load-bearing anywhere in this document. Where an unresolved `[U]` touched a decision, the decision was designed to be **correct under both outcomes** (see §8.4, the filename-encoding policy) rather than deferred.

### The design law this document serves

> Make ordinary email feel ordinary. Make dangerous states difficult or impossible to express. Make unavoidable uncertainty impossible to mistake for success or failure.

Three corollaries used throughout as tie-breakers:

1. **Cost asymmetry.** A safety property that costs the ordinary caller nothing is adopted. A safety property that taxes every call site is redesigned until it doesn't, or dropped.
2. **Outcomes are values; mistakes are exceptions.** Anything the network or a server did is a returned value. Anything the programmer did wrong throws.
3. **Silence is the enemy.** Where Mailphase cannot do what was asked, it refuses loudly and early. It never degrades quietly.

---

# 1. Executive Verdict

**STRONG GO — PRODUCT FROZEN.** The full gate is in §35.

Research I concluded *GO WITH REVISED SCOPE* and left twenty open decisions. This phase closes all twenty, and in doing so found that three of them were not really open — they were the same decision wearing different clothes:

- *Does the message layer ship separately?* — yes, and it is the **root** package, not a satellite (§4).
- *Is serialization capability-dependent?* — **no**, and making it capability-independent by default collapses four other open questions at once (§9.3). This is the single most consequential decision in this document.
- *What is the default post-dot timeout?* — the conflict between correctness and expectation dissolves once you notice that **every pre-dot phase is safe to shorten and only the post-dot read is not** (§14.6).

The product is now:

> **Mailphase** is a TypeScript library that composes email correct by construction, serializes it to bytes you can reproduce exactly, and reports what the server actually did with it — including when it cannot know.

Two packages carry that: `@mailphase/message` (compose, serialize, envelope — zero dependencies, runs anywhere) and `@mailphase/smtp` (submit, with a total typed outcome). A facade, a signer, a testing kit, one reference provider adapter, a cross-language conformance corpus, and a four-command CLI complete v1.

**The wedge is frozen as TypeScript/Node application and platform developers** — not Rust — for reasons given in §3, the strongest of which is that the incumbent shipped three injection advisories in 2026 in exactly the vulnerability class Mailphase eliminates structurally, while directing all of its TypeScript users to a community-maintained type package that 48% of its installs already pull.

**What changed from Research I's recommendation:** Research I leaned toward "TypeScript for market, Rust for enforcement" and declined to choose. This phase chooses TypeScript and demonstrates that the enforcement claim survives the choice, because Mailphase's safety guarantees are **emission-time invariants**, not type-system theorems (§6.3). That was the load-bearing uncertainty, and it is resolved.

---

# 2. Frozen Primary User

**The primary user is the TypeScript or JavaScript developer who sends transactional email from a service they operate, and who is on the hook when it goes wrong.**

Concretely — a backend or platform engineer at a company with:

- a Node.js service (Express/Fastify/Nest/Next route handlers, or a worker) that sends receipts, password resets, invitations, notifications, digests;
- either an SMTP relay (their own, their employer's, Microsoft 365, Google Workspace, SES SMTP, Postmark SMTP) **or** a provider HTTP API, and frequently both across environments;
- an existing job runner (BullMQ, Sidekiq-equivalent, Cloud Tasks, SQS consumers) that already owns retry;
- a CI pipeline where email behavior is currently untested or tested by eyeballing Mailhog;
- and at least one of these three scars: mail that silently didn't arrive, mail that arrived twice, or an attachment whose filename turned into `ATT00001.dat`.

**Explicit secondary users**, served but never at the primary's expense:

- The **standalone composer**: someone who needs correct MIME bytes and will submit them elsewhere (Gmail API `users.messages.send`, SES `SendRawEmail`, a queue, a file). This user installs `@mailphase/message` alone. The corpus measured this population at roughly one in five consumers of the best MIME library in .NET **[E]**, and it is why the message package is the dependency root rather than a satellite.
- The **library author** writing a transport for a provider Mailphase does not ship.

**Explicit non-users in v1** — people whose needs are legitimate and whom Mailphase will not serve, so that the ones above are served well:

- anyone who needs to **parse** email (inbound, bounces, `.eml` ingestion);
- anyone who wants a **templating or HTML-email framework** (react-email and MJML exist and are funded);
- anyone who wants **delivery or inbox-placement guarantees** (structurally impossible; §32);
- anyone who wants a **queue, scheduler, or mail server**;
- Rust, Python, Go, JVM, .NET and PHP developers **in v1** (§3.5 states the gate for language two).

---

# 3. Frozen First Language

**TypeScript, targeting Node.js first, with `@mailphase/message` runtime-agnostic.**

## 3.1 The comparison, decided

Scored 1–5 (5 = most favourable). Evidence is from the Research I corpus unless marked **[NEW]**.

| Criterion | A: Rust / infra dev | B: TypeScript / app dev | C: Go |
|---|:--:|:--:|:--:|
| Market size | 2 — lettre 5.4M downloads/90d | **5** — nodemailer 22.3M/week; the category's centre of gravity | 2 |
| Incumbent strength (lower = better opportunity) | 2 — lettre is healthy and growing (33.8% of lifetime downloads in one quarter) | **4** — Nodemailer is well-maintained but has *specific, current, structural* gaps (below) | **5** — star leader dead since 2016, stdlib formally frozen |
| Migration friction | 3 — small ecosystem, few call sites to move | **4** — `send(message)` object literal is directly preservable | 3 |
| Language fit for safety invariants | **5** — enums, exhaustive `match`, ownership | 4 — discriminated unions + exhaustiveness; invariants enforced at emission, not by types (§6.3) | 2 — no sum types, `error` is an interface |
| Distribution | 3 — crates.io | **5** — npm, plus `npx` for the CLI with zero install | 3 |
| Testing ergonomics | 4 | **5** — vitest/node:test, snapshot tooling, fast CI | 4 |
| Async model | 2 — runtime fragmentation (tokio vs async-std) is a real feature-flag tax **[E: lettre's matrix]** | **5** — one async model, universally understood | 4 |
| Provider-API usage by this population | 2 | **5** — `resend` alone at 10.4M/week | 3 |
| SMTP usage by this population | **5** | **5** — nodemailer is 82% of the summed provider-SDK download volume | 4 |
| Ability to differentiate | **5** | 4 | **5** |
| Likelihood users actually switch | 2 — lettre users are already correctness-minded and served | **4** — a typed result and first-party types are visible, immediate wins | 2 — small pool |
| Long-term maintainability | 4 | 3 — ESM/CJS and multi-runtime churn is a real ongoing tax | 4 |
| **Total (60 max)** | **39** | **53** | **41** |

## 3.2 The four findings that decided it

**[E] The incumbent's 2026 advisory record is the wedge.** Three Nodemailer advisories in 2026 — `GHSA-vvjj-xcjg-gr5g` (the `name` parameter bypasses the CRLF validation that `envelope.from`/`envelope.to` receive), `GHSA-268h-hp4c-crq3` (`List-*` comment sub-fields skip the normal header-building path), and a third in `jsonTransport` — are all instances of the exact failure shape Mailphase eliminates: *per-field validation missed a field*. This is not a historical argument about PHP in 2016. It is the current state of the library 22 million weekly installs depend on, and the fix Mailphase offers is categorical rather than incremental.

**[E] The typing gap is measured, not asserted.** Nodemailer's README states that for TypeScript you must "directly contact the authors of the type definitions", and `registry.npmjs.org` shows no `types` field. `@types/nodemailer` pulls 10,754,346 weekly downloads against nodemailer's 22,281,685 — **48% of installs also install community-maintained types**. A first-party, exhaustively-typed API is a benefit this population can see in the first thirty seconds.

**[E] The result type is worst exactly here.** Nodemailer's `info` object has a *different shape per transport*: SMTP returns `accepted`/`rejected`/`rejectedErrors`/`response`; the sendmail transport returns no `accepted` or `rejected` at all; SES returns `raw`; stream/JSON return `message`. Total rejection throws `EENVELOPE` while partial rejection succeeds — two code paths for one concept. Errors are a flat string enum on `err.code` (21 values), so there is no `instanceof` narrowing and no structured "is this retryable". A total, transport-independent result is a large, obvious improvement in precisely this ecosystem.

**[I] The safety claim does not require Rust.** Mailphase's guarantees are enforced where bytes are produced, not where types are declared (§6.3). A cast or an `any` cannot smuggle a CRLF past the serializer, because the serializer validates what it is about to emit rather than trusting what it was given. This was the one belief that made Rust look necessary, and it is false. What Rust would buy is compile-time *exhaustiveness* over the result union — and TypeScript's discriminated unions with a `never` check deliver that too, at slightly lower assurance and much lower adoption cost.

## 3.3 What is given up by not choosing Rust

Stated plainly rather than minimized: no ownership-based guarantee that a `SerializedMessage` is not mutated after signing (TypeScript gets `Object.freeze` plus opaque branded types, which is weaker); no compile-time totality for the encoder; no single-binary CLI; and the corpus's cleanest structural gap — lettre aborting the whole transaction on the first refused recipient, with no hook — goes unaddressed for another release cycle.

## 3.4 Runtime and toolchain support, frozen

| | Frozen |
|---|---|
| Node.js | Active LTS and Maintenance LTS lines at each release, plus Current. At v1: **Node ≥ 22**. **[NEW/U]** exact EOL dates were ambiguous on the fetched page; the *policy* is frozen, the version list is refreshed per release. Note Node moves to an annual major cycle from v27 **[NEW/D]**. |
| `@mailphase/message` | Additionally Deno, Bun, Cloudflare Workers, and browsers. **No `node:` imports.** Crypto via WebCrypto. |
| `@mailphase/smtp` | Node, Deno, Bun (requires TCP + TLS). Not Workers. |
| Module format | **Dual ESM + CJS** via an `exports` map, for every package. **[I]** emailjs's ESM-only posture at 0.2% of Nodemailer's volume is the cautionary datum; CJS is still the majority of the installed base. |
| TypeScript | ≥ 5.0, `strict: true`. **No `any` in any public signature.** Types are first-party and shipped in-package; `@types/mailphase` must never need to exist. |
| Bundled deps | `@mailphase/message`: **zero runtime dependencies**, permanently. Others: zero except the platform. |
| Licence | MIT. **[I]** matching the incumbent's permissiveness removes a needless adoption question. |

## 3.5 The gate for language two

Language two is **not** scheduled. It unlocks only when all three hold, measured six months after v1:

1. `@mailphase/message` exceeds **250,000 downloads/month** (≈ 1.3× the standalone-MIME share that `mimetext` demonstrates exists in this ecosystem at 1.8M/week **[E]**, discounted for a new entrant);
2. the conformance corpus (§23) is green in CI and has absorbed at least **20 externally-reported cases**;
3. at least one **third-party** transport has been published against the public `Transport` contract.

If those hold, the ordering is **Rust** (highest enforcement, and the corpus's clearest structural gap), then Python. Until then, cross-language equivalence is preserved by the corpus being **data, not code** — which is the entire reason §23 exists in the shape it does.

---

# 4. Product Topology

**Frozen: Model C — an independently consumable message product with transport satellites, one dependency root, no cycles, and a facade.**

## 4.1 The units

| Package | Contains | Depends on | Independently installable |
|---|---|---|:--:|
| **`@mailphase/message`** | `Message`, `MessageInput`, address types, header model, MIME builder, serializer, `Envelope` + derivation, warnings, **and the `Transport` / `SendResult` / `RetryGuidance` / `TransportCapabilities` contract types (types only, no transport code)** | nothing | **Yes — the standalone MIME product** |
| **`@mailphase/smtp`** | SMTP client, TLS, SASL, pooling, per-phase timeouts, capability negotiation | `@mailphase/message` | Yes |
| **`@mailphase/dkim`** | DKIM signer (relaxed/relaxed, rsa-sha256, ed25519-sha256) | `@mailphase/message` | Yes |
| **`@mailphase/testing`** | memory transport, scripted transport, in-process fake SMTP server, deterministic context, assertion helpers, golden-file helpers | `@mailphase/message` | Yes |
| **`@mailphase/resend`** | the one reference HTTP provider adapter | `@mailphase/message` | Yes |
| **`@mailphase/conformance`** | the corpus as **data** (JSON case specs + `.eml` goldens) — no executable logic | nothing | Yes |
| **`mailphase`** | facade: re-exports `message` + `smtp`, provides `createMailer`, and ships the **CLI** as its `bin` | `@mailphase/message`, `@mailphase/smtp` | Yes |

## 4.2 The rules, frozen

1. **`@mailphase/message` is the only dependency root.** Every other package depends on it and on nothing else of ours. There are no cycles, ever.
2. **The message package owns all shared types**, including the transport contract. **[I]** This is the decision that lets a third-party transport author take exactly one dependency, and it is why the root is named for the message rather than called `core`: the package's primary identity is the standalone MIME product the market has already been measured to want (`symfony/mime` exceeding `symfony/mailer` by 311M installs; MimeKit exceeding MailKit by ~50M **[E]**).
3. **Transport can be omitted completely.** `@mailphase/message` never imports a socket, never performs I/O, and has no network capability. It is usable in a browser or a Worker.
4. **The facade is real but thin.** `mailphase` adds `createMailer` and the CLI and re-exports. It contains no unique logic. A user who outgrows it drops to the two packages with no rewrite.
5. **Provider adapters are first-party but optional and few.** Exactly **one** ships in v1 (`@mailphase/resend`). The `Transport` contract is public, documented, and versioned from day one so that adapters can live anywhere. **[E]** The corpus's clearest finding about provider abstractions is that they leak in four predictable places and that first-party breadth becomes a maintenance treadmill; one reference adapter proves the contract without starting the treadmill.
6. **Version policy:** all first-party packages release in lockstep on a single semver line. `@mailphase/message`'s serialized output is governed by an additional, stricter rule in §9.6.

## 4.3 Why Resend is the reference adapter, and not SES or Postmark

**[I]** Resend is the *hardest* adapter to write correctly, which is exactly what a reference implementation should prove. It accepts **no raw MIME** **[D]**, so it forces the architecture to answer the question that would otherwise be quietly deferred: what happens when a transport cannot consume our bytes? The answer (§19.3: a declared `rawMime: false` capability, a structured projection, and a hard refusal when DKIM signing was requested) is the part of the design most likely to rot if it is not exercised in v1. Resend also has the only idempotency mechanism in the surveyed field that survives an SMTP submission (`Resend-Idempotency-Key`) **[D]**, which exercises the retry vocabulary end-to-end.

SES (raw MIME, no idempotency) and Postmark (per-message batch results) are the two strongest **MAY SHIP** candidates and their capability tables are pre-written in §19.5 so that whoever writes them has nothing to invent.

## 4.4 Deliberately not decided here

Source-folder layout, monorepo tooling, whether packages share a build pipeline, and internal module boundaries. Those are §36.

---

# 5. Message Model

## 5.1 Lifecycle, frozen

**Plain input object → `compose()` → immutable `Message`.**

There is no mutable builder object. `compose(input)` is a pure, synchronous, total-or-throwing function: it validates, normalizes, resolves defaults, computes warnings, and returns a deeply frozen value. `Message` has no setters. To change a message, call `compose()` again, optionally with `revise(message, patch)` which is sugar for `compose({...message.input, ...patch})`.

**[I]** Rationale for rejecting the mutable-builder pattern that Nodemailer, PHPMailer and Jakarta all use: a message that can change after serialization is the mechanism behind the DKIM-invalidation class of bugs, and a message that can change after envelope derivation is the mechanism behind Bcc leaks. Immutability removes both categories rather than documenting them. The cost — one extra call for the "modify then send" case — is paid by a minority of call sites.

`Message` is **structurally opaque and branded**: consumers read it through accessors, and `Object.freeze` is applied to the value and its arrays. It carries the normalized input so that `revise()` and `toJSON()` are exact.

## 5.2 Field table, frozen

`R` = required, `O` = optional. "Validated" = the earliest point at which an invalid value is rejected.

| Field | R/O | Cardinality | Type | Validated | Deterministic | Notes |
|---|:--:|---|---|---|:--:|---|
| `from` | **R** | exactly 1 | `HeaderMailbox` | compose | yes | A mailbox-**list** is legal per RFC 5322 §3.6 but DMARC rejects it **[N: RFC 7489 §6.6.1]**. Frozen: **single mailbox only**, unrepresentable otherwise. |
| `sender` | O | 0–1 | `HeaderMailbox` | compose | yes | Emitted as `Sender:`. Also the default envelope reverse-path when present (§11.2). |
| `replyTo` | O | 0–n | `HeaderMailbox[]` | compose | yes | |
| `to` | O | 0–n | `Recipient[]` | compose | yes | |
| `cc` | O | 0–n | `Recipient[]` | compose | yes | |
| `bcc` | O | 0–n | `Recipient[]` | compose | yes | **Never serialized into transmitted bytes** (§12). |
| `subject` | O | 0–1 | `string` | compose | yes | Absent ⇒ header omitted. Empty string ⇒ `Subject:` with empty value (legal, and distinct from absent). |
| `date` | O | 0–1 | `Date` | compose | injectable | Absent ⇒ supplied by `SerializationContext.now()` at serialize time. |
| `messageId` | O | 0–1 | `MessageId` | compose | injectable | **Minted at `compose()`**, not at send (§18.4). Absent ⇒ `SerializationContext.newMessageId()`. |
| `inReplyTo` | O | 0–1 | `MessageId` | compose | yes | |
| `references` | O | 0–n | `MessageId[]` | compose | yes | |
| `text` | O | 0–1 | `string` | compose | yes | |
| `html` | O | 0–1 | `string` | compose | yes | Never sanitized, never rewritten (§29). |
| `calendar` | O | 0–1 | `CalendarPart` | compose | yes | `{ method, content, filename? }` (§7.4). |
| `inline` | O | 0–n | `InlineResource[]` | compose | yes | Each has a required `cid`. |
| `attachments` | O | 0–n | `Attachment[]` | compose | yes | |
| `headers` | O | 0–n | `Record<string, HeaderValue>` | compose | yes | Non-reserved names only (§6.4). Insertion order preserved. |
| `list` | O | 0–1 | `ListHeaders` | compose | yes | Structured `List-*` (§6.5). |
| `priority` | O | 0–1 | `"high" \| "normal" \| "low"` | compose | yes | Emits the frozen triple in §6.6. |
| `autoSubmitted` | O | 0–1 | `"auto-generated" \| "auto-replied" \| "auto-notified"` | compose | yes | RFC 3834. |
| `envelope` | O | 0–1 | `EnvelopeOverride` | compose | yes | Overrides derivation (§11.3). |
| `idempotencyKey` | O | 0–1 | `string` | compose | yes | Carried to transports that declare support; ignored with a **warning** otherwise (§20.4). |

**Body requirement, frozen:** at least one of `text`, `html`, `calendar`, `attachments` must be present. A message with none throws `EmptyMessageError`. **[I]** A body-less message is legal per RFC 5322 but is never what an application meant; the failure is far more likely a bug than an intention, and the escape (`text: ""`) is one character.

**Not fields, deliberately:**

- **`raw`** — a pre-built MIME string. Nodemailer has it; it is a bypass of every guarantee in §6 and §9. **Permanently excluded** (§29).
- **`attachment.raw`** — same reasoning, same exclusion.
- **`alternatives`** — an open list of extra alternative parts. v1 supports the three named slots (`text`, `html`, `calendar`) and nothing else (§7.3); a general alternatives list is post-v1 (§30).
- **`xMailer`** — Nodemailer sets `X-Mailer` by default **[D]**. Mailphase **never emits `X-Mailer`**, and there is no option to enable it. **[I]** The hidden-defaults theme ranks 3rd in the pain corpus at 20/25; adding an unrequested identifying header to every message a user sends is exactly that failure, and anyone who wants it can set it through `headers`.
- **auto-generated plain text from HTML** — Resend does this **[D]**. Mailphase does not, ever. It is a silent content transformation. HTML-only messages emit the `htmlWithoutText` **warning** instead (§5.4).

## 5.3 Normalization performed by `compose()`, frozen and exhaustive

Exactly these transformations happen, and nothing else. Anything not listed here is passed through unchanged.

1. Address strings are parsed by the narrow reader (§6.2) into `HeaderMailbox` values.
2. Recipient lists are **de-duplicated by addr-spec, case-sensitively on the local-part and case-insensitively on the domain**, first occurrence wins, across `to`/`cc`/`bcc` **for envelope derivation only** — the header lists retain what the caller wrote (§11.4).
3. Header names are canonicalized to their conventional capitalization for emission; lookup is case-insensitive.
4. Domains containing non-ASCII are recorded in both U-label and A-label form; which is emitted is decided at serialize time (§6.6).
5. `messageId` is minted if absent.
6. Media types are inferred for attachments lacking one, by the frozen extension table (§8.6).
7. Warnings are computed.

No trimming, no case-folding of local-parts, no HTML rewriting, no CSS inlining, no text generation, no header sorting beyond the canonical emission order in §9.5.

## 5.4 Warnings — frozen list

`compose()` returns `message.warnings: Warning[]`. Warnings never block. They are surfaced by the CLI (`render --check`), by `@mailphase/testing` assertions, and to the observer (§21). **[I]** This is how Mailphase delivers lint value derived from the pain corpus without hidden behavior — it tells you, and does nothing.

| Code | Fires when | Corpus origin |
|---|---|---|
| `htmlWithoutText` | `html` present, `text` absent | multipart/alternative expectations |
| `inlineWithoutReference` | an `inline` resource's `cid` does not appear as `cid:<id>` in `html` | **[E]** the #1 inline-image bug; orphaned parts render as attachments |
| `referenceWithoutInline` | `html` references a `cid:` with no matching `inline` resource | same |
| `messageIdDomainMismatch` | Message-ID domain ≠ `from` domain | **[E]** Django Trac #6989, open 18 years — hostname-derived IDs marked as spam |
| `nonAsciiFilenameCompat` | an attachment filename needs RFC 2231 and the context is `filenameEncoding: "strict"` | **[E]** Mozilla 309566, Outlook `ATT00XXX` |
| `bccOnlyNoVisibleRecipients` | `bcc` non-empty, `to` and `cc` empty | §12.4 |
| `duplicateRecipient` | the same addr-spec appears in more than one of to/cc/bcc | envelope de-dup is silent otherwise |
| `attachmentWithoutFilename` | an attachment has no filename and no inferable one | |
| `largeMessage` | serialized size > 10 MB | **[I]** base64 inflation ≈ 1.37× on the wire; Gmail's 25 MB ceiling implies ~18 MB raw |
| `dateFarFromNow` | supplied `date` differs from `now()` by > 24h | |
| `calendarWithoutText` | `calendar` present, `text` absent | **[E]** SwiftMailer #901 / Mozilla 505024 divergence |
| `listUnsubscribeWithoutOneClick` | `list.unsubscribe` set with an HTTPS URL but no `oneClick` | **[N]** RFC 8058 |

---

# 6. Address and Header Safety Doctrine

## 6.1 The distinct types, frozen

The corpus's rule — *do not represent semantically different things as one string for convenience* — is applied literally. Four types, not one.

```ts
/** Appears in header fields. May carry a display name. */
type HeaderMailbox = { readonly address: AddrSpec; readonly name?: string };

/** Appears in MAIL FROM / RCPT TO. Never carries a display name. */
type EnvelopeMailbox = AddrSpec;                       // branded string

/** MAIL FROM only. `null` is the null reverse-path `<>`. */
type ReversePath = EnvelopeMailbox | null;

/** A header mailbox plus the header field it appears in. */
type Recipient = { readonly mailbox: HeaderMailbox; readonly role: "to" | "cc" | "bcc" };
```

`AddrSpec` is a **branded string** (`string & { readonly __addrSpec: unique symbol }`) constructible only through `mailbox()` / `parseMailbox()` / `compose()`. **[I]** Branding is a convenience for callers, not a security boundary — §6.3 explains where the actual boundary is.

`ReversePath = null` is the reason a plain string cannot model the sender: **[N]** RFC 3464 §2 requires DSNs to use `MAIL FROM:<>`, and `<>` is simultaneously a legal envelope sender and an illegal `From:`. A single sender string cannot express a bounce.

## 6.2 The accepted address grammar — frozen, and deliberately narrower than RFC 5322

**[N]** RFC 5322 permits addresses that **[E]** CVE-2015-8476 describes as unsafe in one sentence: *"valid email addresses may contain line breaks."* PHPMailer concluded in 2016 that safety *"requires breaking RFC compliance for sender addresses."* Mailphase makes that a published policy rather than an accident.

**Accepted by `mailbox()` and `parseMailbox()`:**

```
address     = local "@" domain
local       = dot-atom                       ; RFC 5322 atext, dots between atoms, no leading/trailing/double dot
              / quoted-string                ; ONLY when policy.allowQuotedLocalPart === true
domain      = dot-atom-domain                ; labels of [A-Za-z0-9] and '-', not leading/trailing '-'
              / u-label-domain               ; non-ASCII labels, IDNA2008-normalized
input forms = "local@domain"
              / "Display Name <local@domain>"
              / "\"Quoted, Display\" <local@domain>"
              / comma-separated lists of the above
```

**Rejected, always, with no policy that enables it:**

| Rejected | Because |
|---|---|
| CR, LF, NUL anywhere in an address or display name | **[E]** the entire envelope-injection class |
| `<`, `>`, `;`, `,`, `\`, or `"` inside a *local-part* even when quoted | **[E]** go-mail #495 (2025): `"foo@psres.net> ORCPT=admin@admin.com"@test.com` parsed with the wrong domain and misrouted; Go's stdlib shared the bug |
| a leading `-` in any address used on a command line | **[E]** the sendmail argument-injection bug, rediscovered six times in ten years |
| group syntax (`group: a@b, c@d;`) | **[N]** RFC 6854 marks it Limited Use and SHOULD NOT generate; **[N]** DMARC alignment breaks. The one useful case is served by an explicit flag (§12.4) |
| address literals (`user@[192.0.2.1]`) | **[I]** deliverability-hostile and an injection surface; no evidenced application need |
| comments (`a@b (comment)`), obsolete syntax, folding inside an address | parser-differential surface **[E]** *Composition Kills* |
| local-part > 64 octets | **[N]** RFC 821 §4.5.3, verified verbatim |
| total address > 254 octets | **[U]** derived, not confirmed in RFC 5321; frozen anyway as a defensive bound and documented as such |

**Quoted local-parts are off by default.** `allowQuotedLocalPart: true` is a message-policy flag that widens acceptance to `quoted-string` local-parts **while keeping every character in the table above rejected**. **[E]** The quoted local-part is the universal blind spot — Nodemailer 2025, MimeKit 2026 and Symfony 2026 each shipped an advisory there in a single year.

**Internationalization, frozen:**

- Non-ASCII **domain**: normalized per IDNA2008; both U-label and A-label retained. Serialization emits the A-label unless SMTPUTF8 is available and the message already requires it. This is not a downgrade of anything — an A-label domain is exactly equivalent.
- Non-ASCII **local-part**: retained as UTF-8 and adds `"SMTPUTF8"` to `message.requires`. **[N]** RFC 6530 §6/§7.1 and RFC 6531 §3.2 specify no in-transit downgrade, by design. If the transport does not offer SMTPUTF8, the send fails as `notSent { reason: "capabilityUnsatisfied" }` **before any network I/O** (§20.4). Mailphase never transliterates, never punycodes a local-part, and never sends a message it knows the peer cannot carry.

**Parsing vs construction use the same acceptance rules.** There is exactly one grammar. **[I]** The corpus's parser-differential findings are about *disagreement*; a library that is lenient when reading and strict when writing has created a differential inside itself. The narrow reader in §6.2 exists solely to accept the familiar `"Name <a@b>"` string form, and it accepts precisely the language `mailbox()` produces.

## 6.3 Where safety is actually enforced — the load-bearing paragraph

**Every guarantee in this document is enforced at emission, by the serializer, immediately before bytes are produced — not by the type system and not at the API boundary.**

**[E]** This is dictated by Jakarta Mail CVE-2025-7962, in which the address contained no CR/LF at validation time and the library *manufactured* them during Unicode-to-ASCII conversion afterwards. No boundary validator could have caught it.

Concretely, the serializer's header writer is a **total function** with one invariant:

> Every octet written into a header field is drawn from the set legal for its position, and the only CR LF sequences emitted are those the writer itself produces as folds followed by WSP or as the field terminator.

If a value reaching the writer cannot satisfy that, the writer **throws `HeaderInjectionError`** naming the field and byte offset. It never strips, never escapes-and-continues, never substitutes. **[I]** Stripping is what PHP's `mail()` does to `$to` and `$subject`, and it silently changes the caller's data; rejection is louder and cannot be wrong.

This has three consequences that make TypeScript sufficient (§3.2):

1. A cast, an `any`, a `JSON.parse`, or a third-party object cannot smuggle a CRLF into output, because the check happens on the octets, not on the type.
2. The check is one code path with no bypass, so it cannot develop the coverage gaps that produced four advisories in 2026 alone.
3. It is testable exhaustively — §23's `injection` category is the acceptance criterion.

## 6.4 Custom headers and the raw-header question — frozen

**There is no raw-header escape hatch in Mailphase v1, and none is planned.**

Arbitrary **custom** headers are fully supported through `headers`:

```ts
headers: {
  "X-Campaign-Id": "spring-2026",
  "X-PM-Message-Stream": "outbound",     // provider-specific: expressible, not special-cased
  "Precedence": "bulk",
}
```

Values are `string | number | Date | MessageId | MessageId[]`. Encoding (encoded-words where needed, folding, charset) is performed by the writer. CR/LF in a value throws.

**Reserved names — settable only through their typed fields, never through `headers`:**

`From`, `Sender`, `Reply-To`, `To`, `Cc`, `Bcc`, `Subject`, `Date`, `Message-ID`, `In-Reply-To`, `References`, `MIME-Version`, `Content-Type`, `Content-Transfer-Encoding`, `Content-Disposition`, `Content-ID`, `Return-Path`, `Received`, `DKIM-Signature`, `List-Unsubscribe`, `List-Unsubscribe-Post`.

Attempting any of these throws `ReservedHeaderError`, whose message names the field to use instead. **[E]** `Bcc` is on this list for a specific reason: jordan-wright/email's `Headers.Add("Bcc")` adds a *visible* Bcc header and the issue is still open.

**Parameter names are never caller-supplied.** `Content-Type` and `Content-Disposition` parameters are generated exclusively by Mailphase from typed fields (media type, charset, filename, cid, method). **[E]** This closes Symfony CVE-2026-45070 structurally: that advisory exists because a library *"validates and properly encodes parameter values, but does not validate parameter names."* Mailphase has no code path in which a caller supplies a parameter name.

**Why no escape hatch at all.** **[E]** Four 2026 advisories — Nodemailer's `raw`, its `List-*` comment path, its `jsonTransport`, and Symfony's parameter names — are all *second paths around a control that was itself correct*. **[I]** The hard part of this product is not writing the encoder; it is refusing, for years, to add the hatch every user eventually asks for. Freezing "no hatch" now, in the product doctrine rather than in a maintainer's judgement, is the mechanism for that refusal. The pressure valve is `transportOptions` (§19.4) — typed, per-adapter, and unable to touch the message bytes.

## 6.5 Structured `List-*` headers — frozen

```ts
list?: {
  unsubscribe?: { url?: string; mailto?: string; oneClick?: boolean };
  id?: string;
  help?: string; subscribe?: string; post?: string | false; owner?: string; archive?: string;
}
```

`oneClick: true` requires an **HTTPS** `url` and emits both headers **[N: RFC 8058 §3.1, §5]**:

```
List-Unsubscribe: <https://…>, <mailto:…>
List-Unsubscribe-Post: List-Unsubscribe=One-Click
```

**[N]** RFC 8058 §3.1: the field *"MUST contain one HTTPS URI"* and senders *"MUST NOT return an HTTPS redirect"*. §4: both headers *"MUST be covered by the signature and included in the 'h=' tag of a valid DKIM-Signature"* — so `@mailphase/dkim`'s default `h=` list includes them whenever present (§10.4). A non-HTTPS URL with `oneClick: true` throws `InvalidListUnsubscribeError`.

## 6.6 Frozen emission details

- **Encoded-words** (RFC 2047) are used only where legal: `Subject`, display names, and other unstructured/phrase positions. **Never** in an `addr-spec`, never in a `quoted-string`, never in a parameter value **[N: RFC 2047 §5]**.
- Encoded-words are chunked to ≤75 characters **on character boundaries before encoding**, never splitting a multi-octet character **[N: RFC 2047 §2]**. **[E]** Mozilla 1532668 is the failure this prevents.
- Charset for encoded-words is always `UTF-8` in v1; the encoding (`B` or `Q`) is chosen by whichever is shorter, deterministically, ties going to `Q`.
- **Folding**: soft limit 78, hard limit 998 **[N: RFC 5322 §2.1.1]**. Folds are inserted only at legal FWS positions. A value that cannot be folded below 998 without breaking the grammar (e.g. a single 1,200-octet unbroken token in a structured field) throws `UnfoldableHeaderError` rather than emitting an over-long line.
- `priority: "high"` emits exactly `X-Priority: 1`, `Importance: High`, `Priority: urgent`; `"low"` emits `X-Priority: 5`, `Importance: Low`, `Priority: non-urgent`; `"normal"` emits nothing. Frozen so output is predictable.
- Duplicate header names: permitted only for `Comments`, `Keywords`, and `X-*`/other optional fields **[N: RFC 5322 §3.6]**. `headers` is a record, so duplicates are expressed as `headers: { "X-Tag": ["a", "b"] }` — an array value emits repeated fields, in order.

---

# 7. MIME Composition Doctrine

## 7.1 The chosen UX: **infer and report**

Frozen. The caller supplies `text`, `html`, `calendar`, `inline[]`, `attachments[]`. Mailphase derives the canonical tree. `serialize()` returns `structure: MimeNode` — a readable tree of what was actually built — and the CLI prints it.

**Rejected alternatives, with reasons:**

- *Fully inferred with no report* (Nodemailer, PHPMailer, go-mail). **[E]** Spring documents that the structure choice has known client consequences — `MIXED_RELATED` is *"arguably the most correct MIME structure"* and simultaneously *"Does not work properly on Mac Mail"*; `RELATED` is *"the 'Microsoft multipart mode'"* that *"Does not work properly on Lotus Notes."* A library that makes this choice invisibly has hidden a compatibility decision from the person who owns the consequence.
- *Explicit tree required* (lettre). **[E]** lettre panics at runtime if you omit the multipart kind (#796), and the pain corpus ranks MIME nesting 3rd at 20/25 with the complaint *"Multipart hierarchy is god damn wrong"* appearing across six projects in five languages. Requiring every caller to be a MIME expert maximizes exactly the errors the product exists to prevent.

**[I]** Infer-and-report is untested as a shipped design — no surveyed library does it. That is a risk, and it is accepted: the reporting half costs almost nothing to build and can be ignored by callers who don't care.

## 7.2 The derivation table — frozen and exhaustive

`A` = `multipart/alternative`, `R` = `multipart/related`, `M` = `multipart/mixed`. Leaves are content types. **Empty levels always collapse** — a multipart with one child is replaced by that child, recursively, before emission.

| # | Inputs | Emitted structure |
|---:|---|---|
| 1 | `text` | `text/plain` |
| 2 | `html` | `text/html` |
| 3 | `text` + `html` | `A[ text/plain, text/html ]` |
| 4 | `html` + `inline` | `R[ text/html, inline… ]` |
| 5 | `text` + `html` + `inline` | `A[ text/plain, R[ text/html, inline… ] ]` |
| 6 | `text` + `attachments` | `M[ text/plain, attachments… ]` |
| 7 | `html` + `inline` + `attachments` | `M[ R[ text/html, inline… ], attachments… ]` |
| 8 | `text` + `html` + `inline` + `attachments` | `M[ A[ text/plain, R[ text/html, inline… ] ], attachments… ]` |
| 9 | `text` + `html` + `calendar` | `A[ text/plain, text/html, text/calendar ]` |
| 10 | `text` + `html` + `calendar` + `attachments` | `M[ A[ text/plain, text/html, text/calendar ], .ics attachment, attachments… ]` |
| 11 | `attachments` only | `M[ attachments… ]` |
| 12 | `inline` with no `html` | **throws** `OrphanedInlineError` |

**The three rules these encode:**

1. **`related` nests inside `alternative`, never the reverse** — HTML plus its resources is one compound alternative. Inverting orphans the images.
2. **`alternative` children are ordered least-to-most faithful** and the order is fixed by the type, not by call order: `text` → `html` → `calendar`. **[N]** RFC 2046 §5.1.4: receiving agents *"pick and display the last format they are capable of displaying."* **[E]** Mozilla 574989 is the case where Thunderbird was correct and the sender had inverted the order. In Mailphase this is **unrepresentable**: there is no list to get wrong.
3. **Attachments are always at the outermost `mixed` level**, never inside `related` or `alternative`.

**[N]** Composite parts are always `7bit`/`8bit`/`binary` — never base64 or quoted-printable (RFC 2045 §6; **[U]** the corpus disagrees between §6.2 and §6.4 for the section number — the rule is verified, the citation is not, and nothing here depends on the number).

## 7.3 Additional alternatives — not in v1

A general `alternatives: [{ mediaType, content }]` list is **post-v1** (§30). v1 has exactly three named body slots. **[I]** The evidenced needs are text, HTML and calendar; AMP for Email is real but its required part ordering could not be verified from a primary source in this phase, and freezing an unverifiable ordering would violate this document's own standard.

## 7.4 Calendar parts — frozen

```ts
calendar?: {
  method: "REQUEST" | "REPLY" | "CANCEL" | "PUBLISH" | "COUNTER" | "DECLINECOUNTER";
  content: string;                 // the VCALENDAR text
  filename?: string;               // default "invite.ics"
  attachCopy?: boolean;            // default true
}
```

Emitted as `text/calendar; method=<METHOD>; charset=UTF-8` inside the alternative, **plus** (when `attachCopy`, the default) a separate `application/ics` attachment at the mixed level.

**[E]** The two forces: SwiftMailer #901 shows that stripping the `method` parameter breaks Outlook; Mozilla 505024 shows that `text/calendar` inside `multipart/alternative` *"leaves no trace whatsoever"* in Thunderbird (open 7+ years, closed WORKSFORME). **[I]** The duplicate `.ics` attachment is the compromise that serves both, and it is explicitly an inference, switchable with one flag, and warned about via `calendarWithoutText` when no plain-text alternative exists.

## 7.5 What the caller can inspect

```ts
const s = await serialize(msg);
s.structure;   // MimeNode tree: { contentType, disposition?, cid?, filename?, encoding, children? }
s.requires;    // Capability[]  e.g. ["SMTPUTF8"]
s.size;        // number | undefined (undefined when a stream source has no declared size)
```

`structure` is data, not a handle: mutating it does nothing. There is no API to replace the derived tree in v1.

---

# 8. Attachment and Inline-Resource Doctrine

## 8.1 The types, frozen

```ts
type Source =
  | { readonly bytes: Uint8Array }
  | { readonly text: string; readonly charset?: "utf-8" }
  | { readonly file: string }                                       // Node/Deno/Bun only
  | { readonly stream: () => ReadableStream<Uint8Array>; readonly size?: number };

type Attachment = {
  readonly source: Source;
  readonly filename?: string;
  readonly mediaType?: string;          // inferred from filename when absent
  readonly disposition?: "attachment" | "inline";   // default "attachment"
  readonly description?: string;
};

type InlineResource = {
  readonly source: Source;
  readonly cid: ContentId;              // REQUIRED
  readonly mediaType?: string;
  readonly filename?: string;
};
```

**The stream source is a factory, not a stream.** This is a deliberate, load-bearing decision: a `ReadableStream` instance is single-use, so a library that accepts one cannot re-serialize for a retry, cannot sign and then send, and cannot produce a golden file twice. Accepting `() => ReadableStream` makes every source **replayable**, which is what §9's determinism claim and §10's signing order both depend on. A caller with only a one-shot stream must materialize it themselves — an explicit, visible cost instead of a silent breakage.

## 8.2 Content-ID and `cid:` — the bracket rule made unrepresentable

**[N]** RFC 2392: the `cid:` URL carries **no** angle brackets; the `Content-ID` header does. **[E]** Getting this wrong is the single most common inline-image bug, and its symptom is doubly confusing — the image fails to render *and* appears as an extra attachment.

Frozen: `ContentId` is a **branded type** produced only by `contentId()` or `contentId.random()`. It stores the bare token. The serializer emits `Content-ID: <token>`; the helper `cidUrl(id)` emits `cid:token` with correct percent-escaping **[N: RFC 2392 §2]**. A caller who writes `cid:` by hand into HTML is caught by the `inlineWithoutReference` / `referenceWithoutInline` warnings (§5.4), which compare the HTML's `cid:` references against the declared resources.

## 8.3 Content-Disposition

Emitted always: `attachment` for attachments, `inline` for inline resources. **[N]** RFC 2183 §2 makes it advisory — *"the MUA may use whatever presentation method it deems suitable"* — and §2.8 treats unrecognized types as `attachment`. Mailphase therefore documents that `inline` is a request, never a guarantee, and **must not** be described as "displays inline" anywhere in its docs (§32.3).

## 8.4 Filename encoding — **frozen, and the Research I blocker is closed**

**The question:** does current Outlook / Microsoft 365 accept RFC 2231 `filename*`? Research I flagged this as the single highest-value gap because it decides whether Mailphase ships deliberate non-conformance by default.

**What was found this phase [NEW]:**

- **[E]** Microsoft's own Beta Channel release note of **5 June 2020**: *"Fixed an issue where Outlook could not parse RFC2231 encoded long file names."* Outlook therefore **did not** support RFC 2231 parameter-value continuations before mid-2020. The same techcommunity thread (reported 9 October 2020) documents that the fix introduced a **regression** garbling RFC 2231 filenames in Office 2019 builds 2006–2008, with the reporter rolling back to build 12827.20470 to recover.
- **[D]** **[NEW]** MS-OXCMAIL's *File Name* section — Microsoft's own protocol specification for how Exchange and Outlook map MIME to messages — specifies the reader's precedence order (`Content-Disposition` `filename`, then `Content-Type` `name`, then mac-binhex40, then uuencode, then `Content-Description`) and **does not mention RFC 2231 or RFC 2047 at all**. It also specifies removal or replacement of control characters and of `"` `/` `:` `<` `>` `|` `\`.
- **[D]** MimeKit models the fork as a first-class `ParameterEncodingMethod` option and documents: *"The MIME specifications specify that the proper method for encoding Content-Type and Content-Disposition parameter values is the method described in rfc2231. However, it is common for some older email clients to improperly encode using the method described in rfc2047 instead."*
- **[N]** **[NEW]** RFC 6266 §4.3 supplies the pattern and the precedence rule that MIME never wrote down: *"when both 'filename' and 'filename\*' are present in a single header field value, recipients SHOULD pick 'filename\*' and ignore 'filename'"*, and *"senders can avoid special-casing specific user agents by sending both the more expressive 'filename\*' parameter, and the 'filename' parameter as fallback for legacy recipients."*

**The frozen policy — `filenameEncoding`, default `"compat"`:**

| Profile | Emits | For |
|---|---|---|
| **`"compat"` (default)** | `Content-Disposition: attachment; filename="<ascii-fallback>"; filename*=UTF-8''<pct-encoded>` **and** `Content-Type: …; name="<ascii-fallback>"` | Everyone. **Fully RFC-conformant** — no RFC 2047 anywhere — and degrades to a readable ASCII name on any client that ignores `filename*`. |
| `"strict"` | `filename*=UTF-8''…` only | Senders who know their audience and want minimal headers |
| `"legacy"` | RFC 2047 encoded-word in `filename=` and `name=`, plus `filename*` | Senders who have **measured** that their recipients need it. Documented as non-conformant **[N: RFC 2047 §5]** |

**The ASCII-fallback derivation is frozen and table-free** (no transliteration tables, no locale dependence, therefore deterministic on every platform):

1. Unicode-normalize to NFC, then drop combining marks.
2. Remove the MS-OXCMAIL-listed invalid characters: U+0000–U+001F, `"`, `/`, `:`, `<`, `>`, `|`, `\`, plus U+007F.
3. Replace every run of remaining non-`[A-Za-z0-9._-]` characters, and every space run, with a single `_`.
4. Preserve the final extension if it is ASCII and ≤ 10 characters.
5. If the base name is now empty, use `attachment` (or `attachment-<n>` for the nth unnamed attachment in the message).
6. Truncate the base name to 64 characters, preserving the extension.

**[I]** This resolves the Research I blocker without needing the unanswerable question answered: `"compat"` is correct whether or not current Outlook parses RFC 2231, because the worst case is a legacy client showing `Rechnung_Marz_2026.pdf` instead of `Rechnung März 2026.pdf` — never `ATT00001.dat`, and never a literal `=?utf-8?B?…?=`. The `nonAsciiFilenameCompat` warning tells the sender when the fallback differs from their filename.

## 8.5 Path and URL loading — frozen

**Mailphase never fetches a remote URL. Ever.** There is no `href`, no `path: "https://…"`, no `attachDataUrls`. **[E]** Nodemailer accepts `path` values that are *"a file path, URL, or data URI"* and streams HTTP(S) URLs, gated by an undocumented `disableUrlAccess` flag — that is a server-side-request-forgery surface reachable from message data, and its control is not documented on the attachments page.

`{ file: path }` reads the local filesystem, and only in runtimes that have one. It is opt-in per attachment, resolves symlinks, and rejects paths that escape a configured `attachmentRoot` when one is set. Callers who want remote content fetch it themselves and pass `{ bytes }` or `{ stream }`.

## 8.6 Media-type inference — frozen

When `mediaType` is absent and a filename is present, the type is looked up in a **frozen, embedded, ~120-entry extension table** (documented in full in `@mailphase/message`'s reference, seeded from the IANA registry at v1). Unknown extension ⇒ `application/octet-stream`. No content sniffing, ever — sniffing is a parser, and parsers create differentials.

Mailphase performs **no** attachment-safety filtering: no extension blocklists, no RTLO detection, no zip-bomb checks. **[I]** Per the corpus's Tier-3 analysis, an attacker sends attachments with their own client; blocking `.exe` in a *sending* library protects nobody and breaks legitimate senders.

## 8.7 Size

`serialize()` reports `size` when every source has a known length. **[I, arithmetic]** base64 inflates by 33.3% plus ~2.6% for 76-character line breaks ≈ **1.37× on the wire**; the `largeMessage` warning fires above 10 MB serialized. When the SMTP peer advertises `SIZE` and the known size exceeds it, the send fails as `notSent` **before `DATA`** rather than after the whole upload — the corpus's specific complaint about **[N]** RFC 1870's non-binding estimate.

---

# 9. Deterministic Serialization Specification

## 9.1 The context, frozen

```ts
interface SerializationContext {
  now(): Date;
  newMessageId(hint: { fromDomain: string }): string;    // bare token, no angle brackets
  newBoundary(path: readonly number[]): string;          // path = tree position, e.g. [0,1]
  readonly transferEncoding: "sevenBitSafe" | "preferEightBit";   // default "sevenBitSafe"
  readonly filenameEncoding: "compat" | "strict" | "legacy";      // default "compat"
  readonly timezone: "utc" | "local" | number;                    // default "utc"; number = minutes
  readonly attachmentRoot?: string;
}
```

Frozen and **not configurable**, because variation here has no legitimate use and every value is a correctness question rather than a preference: line ending is always **CRLF**; charset is always **UTF-8**; the soft/hard fold limits are always **78 / 998**; header order is always the canonical order in §9.5.

`defaultContext()` supplies: system clock; `newMessageId` = a UUIDv7 hex token `@` the `from` domain; `newBoundary` = `--mp` + 24 hex characters from a CSPRNG.

**[E]** Message-ID domain choice is not cosmetic: Django Trac #6989 has been open **18 years** over IDs like `<…@star-wars-reference>` being marked as spam. Mailphase derives the domain from `From` by default and warns (`messageIdDomainMismatch`) when an explicitly supplied ID disagrees. **[E]** Jakarta's #595 — millisecond-timestamp IDs that *"can collide across processes"* — is why the default is UUIDv7 rather than time-plus-random.

## 9.2 The determinism claim, stated exactly

> For a given `Message` value `m` and a `SerializationContext` `c`, `serialize(m, c)` produces byte-identical output on every supported runtime and every supported platform, provided that (a) `c.now()`, `c.newMessageId()` and `c.newBoundary()` return the same values in the same order, (b) all other fields of `c` are equal, and (c) every attachment `Source` yields identical bytes on each read.

Consequences that are also frozen:

- Serialization is a **pure function** of `(Message, SerializationContext)` and performs no I/O other than reading declared sources.
- Serializing the same message twice with `defaultContext()` yields **different** bytes (different Message-ID if unset, different boundaries) — and that is correct, not a defect.
- Serializing the same **`Message`** twice — where the Message-ID was minted at `compose()` — yields the same Message-ID both times. This is what makes retry-safe deduplication possible (§18.4).
- `deterministicContext()` in `@mailphase/testing` fixes the clock at a supplied instant, mints `mp-000001@<domain>`-style IDs from a counter, and generates boundaries `--mp-b0`, `--mp-b1`, … in traversal order. Golden files are therefore stable across machines and years.

## 9.3 Capability-independent serialization — the decision that collapses four others

**Frozen: the default `transferEncoding: "sevenBitSafe"` produces bytes valid for *every* SMTP peer, so serialization does not depend on session capabilities.**

Text parts use quoted-printable when they contain non-ASCII or lines that would exceed 998 octets, `7bit` otherwise; binary parts use base64 at 76 columns. The output contains no 8-bit octets and no over-long lines, so 8BITMIME is never *required* — it is at most an optimization.

**[I]** Four Research I problems dissolve at once:

1. *"The builder is blind to the session it feeds"* (the corpus's stated gap) stops mattering, because the bytes are universally valid.
2. **DKIM can be signed before connecting** (§10), because the bytes do not change based on EHLO.
3. The **same bytes** can go to SMTP, to a file, or to a provider that accepts raw MIME — with an identical Message-ID and an identical signature.
4. A retry to a *different* transport cannot produce different bytes, so receiver-side deduplication by Message-ID still works.

The cost is real and bounded: quoted-printable on non-ASCII text is roughly 1.1–1.4× versus 8-bit for Latin-script content and worse for CJK. `transferEncoding: "preferEightBit"` is available, and choosing it makes serialization capability-dependent, which **[N]** RFC 6152 permits and Mailphase then handles by adding `"8BITMIME"` to `requires` and refusing peers that lack it. The default is the safe one because **[N]** RFC 6152 §3 also notes that 8BITMIME does *not* relax the 998-octet line limit, so the caller who thinks "8-bit means I can stop worrying" is wrong in a way that only shows up on some servers.

## 9.4 SMTPUTF8 is the one true exception

**[N]** RFC 6530/6531 forbid in-transit downgrade. A non-ASCII local-part therefore makes the message permanently dependent on peer capability. This is carried as `requires: ["SMTPUTF8"]` and checked before I/O (§20.4). It is the only case where a message's bytes cannot be sent everywhere, and Mailphase makes it a loud, early, typed refusal rather than a runtime surprise.

## 9.5 Canonical header order, frozen

```
Date, From, Sender, Reply-To, To, Cc, Message-ID, In-Reply-To, References,
Subject, MIME-Version, Content-Type, Content-Transfer-Encoding,
List-Unsubscribe, List-Unsubscribe-Post, [other List-*],
Auto-Submitted, X-Priority, Importance, Priority,
[custom headers, in the caller's insertion order]
```

`Bcc` never appears (§12). `Return-Path` and `Received` are never generated by Mailphase — they belong to receivers **[N: RFC 5321 §4.4]**. A `DKIM-Signature` is **prepended** above `Date` by the signer.

## 9.6 Output stability policy — a stricter rule than semver

**The serialized bytes for a given `(Message, SerializationContext)` are a compatibility surface.** Frozen policy:

- A change to emitted bytes for any input that the conformance corpus covers is a **major** version change, even if the TypeScript types are unchanged.
- A change to emitted bytes for an input the corpus does **not** cover is a **minor** change and obliges a new corpus case in the same release.
- Bug fixes that change bytes to correct a standards violation are **major**, and ship with the old behavior available for one major cycle under a named context flag.

**[I]** No surveyed library makes any such promise. It is cheap to make, it is what golden-file testing actually requires, and it is a claim competitors cannot retrofit.

---

# 10. DKIM and the Signing Boundary

## 10.1 The order, frozen and enforced

```
compose  →  serialize (once)  →  sign the exact bytes  →  submit the exact bytes
```

**[N]** RFC 6376 §3.4 (canonicalization over the serialized message) and §5.4 (`From` MUST be signed) make this order mandatory. **[E]** PHPMailer #1285 is the live incident when it is violated in a subtler way: `preSend()` set LF line endings for the sendmail path, DKIM hashed LF, the wire carried CRLF, and every signature failed. Mailphase's always-CRLF rule (§9.1) removes that failure mode entirely.

**Enforcement is structural, not documentary.** A transport receives a `PreparedSubmission` containing bytes it may only transmit. There is no API by which a transport can re-serialize a message, and `PreparedSubmission.bytes` is not derived from the `Message` at submit time. A transport that *cannot* transmit given bytes (because the provider takes structured fields) must declare `rawMime: false`, and Mailphase then **refuses to send a signed submission through it** (§19.3) rather than letting the provider rebuild and invalidate the signature.

## 10.2 v1 scope: interface **and** implementation

Frozen: v1 ships both the `Signer` interface and `@mailphase/dkim`.

```ts
interface Signer {
  readonly name: string;
  sign(submission: PreparedSubmission): Promise<PreparedSubmission>;   // returns bytes with headers prepended
}
```

`@mailphase/dkim` supports:

- canonicalization **`relaxed/relaxed`** only (the deployed default; `simple` is available for the header side only where a receiver demands it);
- **`rsa-sha256`** and **`ed25519-sha256`** **[N: RFC 8463]**;
- multiple keys per message (rotation, subdomains);
- WebCrypto, so it runs wherever `@mailphase/message` runs.

**[I]** Signing is bounded work — canonicalize, hash, sign — and is entirely different from *verification*, which is the hard, adversarial, parser-shaped half. Verification is permanently out of scope (§29). Shipping the signer is justified by **[E]** OpenDKIM having *"laid dormant since 2015"* and being unable to do RFC 8463 Ed25519: the canonical implementation of email's most security-critical mechanism stopped a decade ago, and a modern, tested, correct signer is genuinely useful.

## 10.3 Default `h=` list, frozen

`From, Sender, Reply-To, To, Cc, Subject, Date, Message-ID, MIME-Version, Content-Type, Content-Transfer-Encoding` plus `List-Unsubscribe` and `List-Unsubscribe-Post` **whenever present** **[N: RFC 8058 §4]**, plus any header the caller names.

**Not signed by default:** nothing that a submission server is entitled to rewrite beyond what alignment requires. **[N]** RFC 6409 §8.3 says an MSA **SHOULD** add or replace `Message-ID` and §8.2 that it **MAY** correct `Date`. **[D]** Nodemailer excludes both from DKIM *"because SES may modify these headers."* Mailphase's position: they **are** signed by default (they are in the list above), because most submission paths do not rewrite them and signing them is stronger — and `dkim({ skipHeaders: ["Message-ID", "Date"] })` is a documented one-liner for paths that do. The `messageIdRewritten` observability event (§21.3) fires when the transport reports back an ID different from the one signed, so the user finds out from data rather than from a DMARC report.

## 10.4 Oversized-message signing

Signing requires reading the body once. Because every `Source` is replayable (§8.1), the signer streams the body through the hash without materializing it, then the transport streams it again. Messages with a non-replayable source cannot exist, so there is no failure case.

---

# 11. Envelope Doctrine

## 11.1 The type, frozen

```ts
interface Envelope {
  readonly reversePath: ReversePath;              // EnvelopeMailbox | null  (null ⇒ <>)
  readonly forwardPaths: readonly EnvelopeMailbox[];   // ≥1, de-duplicated, order preserved
  readonly requires: readonly Capability[];
  readonly dsn?: {
    readonly notify?: readonly ("success" | "failure" | "delay")[] | "never";
    readonly envelopeId?: string;
    readonly returnFull?: boolean;                // RET=FULL vs RET=HDRS
    readonly orcpt?: Readonly<Record<string, string>>;
  };
}
```

`Envelope` is constructed only by `deriveEnvelope()` or `envelope()`, both of which **reject an empty `forwardPaths`** with `NoRecipientsError`. An empty recipient set is therefore not representable in a submission — a submission with nobody to deliver to is a programmer error, not an outcome.

## 11.2 Default derivation, frozen

```
reversePath   = override.from  ??  message.sender  ??  message.from        (addr-spec only)
forwardPaths  = addrSpecs(to) ∪ addrSpecs(cc) ∪ addrSpecs(bcc)             (de-duplicated, first-seen order)
requires      = union of the message's requirements
```

**[N]** RFC 6409 treats `Sender:` as the identity of the actual submitter, which is precisely the party bounces should reach; hence `sender` outranks `from`. **[I]** This differs from Nodemailer, which uses `from` unless `envelope` is given, and the difference is documented in the migration guide (§31.4) as a behavior change.

Display names are dropped in the envelope by type, not by convention: `EnvelopeMailbox` has no name field.

## 11.3 Overrides

```ts
envelope: {
  from?: string | null,            // null ⇒ <>, for bounce/DSN senders
  to?: string[],                   // replaces the derived forward paths entirely
  dsn?: { … }
}
```

Overriding `to` replaces the derived set completely — it does not merge. **[I]** Nodemailer merges cc/bcc into the envelope `to` **[D]**; merging is the behavior that makes "why did this person get it?" hard to answer. Replacement is explicit and auditable, and the `SendResult` always reports the envelope actually used.

## 11.4 Headers and envelope are computed independently

`To:` and `Cc:` headers render **what the caller wrote**, including duplicates. The envelope is de-duplicated. **[I]** These are different authorities with different purposes: the header is a display of intent, the envelope is a delivery instruction. Silently rewriting the header to match a de-duplicated envelope would change the message's visible content.

## 11.5 DSN requests

Frozen: **request-side DSN parameters ship in v1**, gated on the `DSN` capability **[N: RFC 3461]**. Consuming DSNs requires parsing and is permanently out of v1 (§29). Mailphase documents plainly that `NOTIFY=SUCCESS` is a request to a chain that **[N]** RFC 3461 §5.2.2 forbids relaying to non-DSN-capable hops, and that a `relayed` action means *"I lost track"*.

---

# 12. Bcc Doctrine

**[N]** RFC 5322 §3.6.3 defines three conformant strategies and mandates none. **[E]** The corpus ranks Bcc joint-first on severity × recurrence (25/25) because both polarities of the bug ship in the wild: lettre exposed the full Bcc list to all recipients for roughly three years (#309 → #623, #622 titled *"Full bcc list is visible to all recipients"*), while MailKit receives the opposite complaint (#360, *"BCC is always removed"*).

## 12.1 The canonical strategy, frozen

**Strategy 1 — the `Bcc` field is removed entirely from transmitted bytes; Bcc recipients exist only in the envelope.**

This is the default, and there is no option that changes it for a transmitted message. Accidental disclosure is therefore not a configuration mistake anyone can make.

## 12.2 The two projections, modelled deliberately

The corpus's instruction — *if `.eml` serialization and sending require different projections, model that deliberately* — is honoured with two named projections that are visible in the API:

| Projection | Produced by | `Bcc:` header | Use |
|---|---|:--:|---|
| **`transmitted`** | `serialize()`, and everything that submits | **absent** | The bytes that go on the wire. The only projection a transport can ever receive. |
| **`archival`** | `serialized.toEml({ projection: "archival" })` | **present**, listing the Bcc mailboxes | The sender's own record: a sent-items folder, an audit log, a compliance archive |

`toEml()` defaults to `transmitted`. `archival` must be named explicitly, and the archival bytes are **not** valid input to any transport — `PreparedSubmission` can only be built from a transmitted serialization. **[I]** This is the difference between an audit trail and a privacy incident, and making the dangerous one require a word to be typed is the whole design.

## 12.3 Behaviour matrix, frozen

| Case | Headers emitted | Envelope forward paths |
|---|---|---|
| `to` + `cc` + `bcc` | `To:`, `Cc:` | to ∪ cc ∪ bcc |
| `bcc` only | *(none — see §12.4)* | bcc |
| caller sets `headers: { Bcc: … }` | **`ReservedHeaderError` at `compose()`** | — |
| `.eml` export, default | `To:`, `Cc:` | n/a |
| `.eml` export, `archival` | `To:`, `Cc:`, **`Bcc:`** | n/a |
| SMTP submission | transmitted bytes | `RCPT TO` per forward path |
| HTTP provider submission | provider must declare `bccWithoutHeader: true` (§20.2), else the send is **refused** | mapped to the provider's bcc field |

## 12.4 Bcc-only messages

Frozen: **no `To:` header is synthesized by default.** A `To:`-less message is legal **[N: RFC 5322 §3.6]**, and fabricating `To: undisclosed-recipients:;` is both group syntax that **[N]** RFC 6854 marks Limited Use and a silent content addition. The `bccOnlyNoVisibleRecipients` warning fires.

Callers who want the traditional placeholder set it explicitly:

```ts
undisclosedRecipients: true    // emits exactly: To: undisclosed-recipients:;
```

**[U]** Whether omitting `To:` measurably affects spam scoring at major providers is unverified in the corpus, and the doctrine therefore does not claim either way — it gives the caller the switch and the warning.

## 12.5 Per-recipient Bcc copies (RFC 5322 strategy 2) — not supported

Sending each Bcc recipient a separate copy that retains their own `Bcc:` line turns one message into N, which breaks single-serialization, breaks one-Message-ID-per-message, and multiplies the DKIM signature. Callers who need it compose N messages. **[I]** Permanently excluded unless evidence of real demand appears (§30 lists it as post-v1 *only* under that condition).

---

# 13. Transport Abstraction

## 13.1 What the normal caller writes

```ts
const result = await mailer.send({ from, to, subject, text });
```

Frozen: **`mailer.send(...)` is the normal path**, and it accepts either a `MessageInput` object literal or an already-composed `Message`. The internal model has fifteen SMTP phases; the caller drives none of them.

**[I]** This is the correction Research I's falsification section demanded. Fifteen of sixteen SMTP phases are unambiguous **[N: RFC 2821 §4.2.1 — 4yz and 5yz both mean "the requested action did not occur"]**; exposing all of them to make one honest is a tax on every call site for a benefit at one. The explicitness lives in the **returned value**, where it costs nothing until inspected.

## 13.2 The explicit path, for the cases that need it

```ts
const message   = compose({ … });                       // sync, pure
const serialized= await serialize(message, ctx);        // pure, replayable
const signed    = await dkim.sign(serialized);          // exact bytes in, exact bytes out
const envelope  = deriveEnvelope(message);
const submission= prepared(signed, envelope);
const result    = await transport.submit(submission);
```

Needed for: external signing, storing bytes before sending, sending the same bytes to two transports, golden-file testing, and submitting through something Mailphase does not know about.

## 13.3 What a transport consumes, frozen

```ts
interface PreparedSubmission {
  readonly messageId: MessageId;              // stable across retries
  readonly envelope: Envelope;
  readonly requires: readonly Capability[];
  readonly bytes: () => Promise<Uint8Array>;  // materialize
  readonly stream: () => ReadableStream<Uint8Array>;  // fresh each call
  readonly size?: number;
  readonly signed: boolean;
  readonly structured?: StructuredProjection; // for transports with rawMime: false
  readonly idempotencyKey?: string;
}
```

**Frozen: transports consume `PreparedSubmission`, never `Message`.** The reasons are structural rather than stylistic:

1. A transport that received a `Message` could serialize it itself, which is how signatures get invalidated and how two transports produce different bytes for one logical message.
2. `PreparedSubmission` is replayable, so a retry sends identical bytes.
3. It carries `requires`, so capability checking happens once, in one place, before I/O.

`StructuredProjection` is the provider-neutral field view (`from`, `to`, `cc`, `bcc`, `subject`, `text`, `html`, `headers`, `attachments` with base64 content and content-ids) used *only* by transports that declare `rawMime: false`. It is derived from the same `Message`, so it cannot drift, and it is `undefined` when the message contains something no structured API can express.

## 13.4 The `Transport` contract, frozen

```ts
interface Transport {
  readonly name: string;                       // "smtp", "resend", "memory", …
  readonly capabilities: TransportCapabilities;        // static declaration
  probe?(): Promise<TransportCapabilities>;            // live negotiation (SMTP EHLO)
  submit(submission: PreparedSubmission, options?: SubmitOptions): Promise<SendResult>;
  close(): Promise<void>;
}
```

**Rules a conforming transport MUST obey**, and which `@mailphase/testing` verifies for third parties via `assertConformingTransport()`:

1. `submit` **never rejects for a transport outcome**. Network failures, TLS failures, auth failures, 4xx, 5xx and timeouts are all returned as `SendResult`. It may reject only for programmer error (`ConfigurationError`) or a bug.
2. `submit` never mutates or re-serializes the bytes.
3. It never invents per-recipient results, Message-IDs, idempotency, or delivery state (§19.2).
4. It reports `capabilities` truthfully, and `probe()` may only *narrow* the static declaration.
5. It is safe to call concurrently, or it declares `maxConcurrency`.

## 13.5 The `Mailer`

```ts
const mailer = createMailer({
  transport,
  defaults?: Partial<MessageInput>,     // e.g. { from, replyTo, headers }
  context?: SerializationContext,
  signer?: Signer,
  policy?: { recipients?: "bestEffort" | "allOrNothing" },
  observer?: Observer,
});
```

`mailer.send()` performs: apply defaults → `compose` → `serialize` → `sign` (if a signer is configured) → `deriveEnvelope` → capability check → `transport.submit`. `mailer.close()` releases pooled connections. **[E]** lettre's documented complaint — *"connection reuse is not possible if the SmtpTransport instance is dropped after every email send"* — is answered by making the `Mailer` the long-lived object and saying so in the first paragraph of the docs.

---

# 14. SMTP Capability Doctrine

## 14.1 Connection security, frozen

| URL scheme | Default TLS mode | Port default |
|---|---|---|
| `smtps://` | **implicit TLS** | 465 |
| `smtp://` | **STARTTLS required** — failure to negotiate is fatal | 587 |

`tls` may be set explicitly to `"implicit" | "required" | "opportunistic" | "disabled"`.

- **`"opportunistic"` and `"disabled"` require `allowInsecure: true`** unless the host resolves to loopback. **[I]** This keeps `mailphase → Mailpit on localhost:1025` frictionless while making a cleartext production relay a deliberate, greppable act. **[N]** RFC 3207 §6 documents STARTTLS's own strippability; **[N]** the current IETF Applicability Statement (`draft-ietf-emailcore-as-30`, §2.4, revised four days before this document) puts STARTTLS support at **MUST** for senders and receivers.
- **Certificate verification is on.** Disabling requires the deliberately ugly `insecureSkipVerify: true`, and `pinnedCertificates: string[]` (SHA-256 SPKI) is offered as the better answer for self-signed relays.
- **The effective security state is observable**, always, on every result: `result.security = { tls: "implicit"|"starttls"|"none", version, cipher, verified: boolean, peerSubject }`. **[E]** RUSTSEC-2026-0141 — an inverted boolean that silently disabled hostname verification in lettre for four years at CVSS 9.1, affecting the *strict* configuration — proves the requirement is not a good default but **observability of what actually happened**.
- **The read buffer is discarded at the TLS boundary.** **[E]** CVE-2026-41319 (MailKit) is the STARTTLS command-injection class recurring five years after the USENIX paper devoted to it. `@mailphase/testing`'s conformance suite includes the injection case.

## 14.2 Authentication, frozen

- Mechanisms: `PLAIN`, `LOGIN`, `XOAUTH2`. Selection order: `XOAUTH2` when a token provider is configured, else `PLAIN`, else `LOGIN`.
- **AUTH is never attempted on an unencrypted connection** unless `allowInsecure: true` and the host is loopback.
- **The mechanism set is extensible by consumers**: `auth: { mechanisms: [customMechanism] }`. **[N]** The IANA SASL registry lists `LOGIN` as OBSOLETE (referencing an expired draft) and `XOAUTH2` as **OBSOLETE with reference "N/A"**, while RFC 7628's `OAUTHBEARER` is largely unaccepted. The mechanism you need is unstandardized and the standardized one is undeployed, so a closed mechanism set would be wrong on arrival.
- `XOAUTH2` takes a `getToken()` callback and emits a `tokenRefreshed` observer event; Mailphase **never persists tokens**. **[D]** This mirrors Nodemailer's design, which the corpus judged good.
- `CRAM-MD5` and `DIGEST-MD5` are not shipped **[N: both OBSOLETE/LIMITED in the registry]**; a consumer can add them.

## 14.3 Extension handling, frozen

| Extension | Behaviour |
|---|---|
| `8BITMIME` | Not required by default (§9.3). With `preferEightBit`, added to `requires` and enforced. |
| `SMTPUTF8` | Required whenever a non-ASCII local-part is present. Absent ⇒ refuse before I/O **[N: no downgrade]**. |
| `PIPELINING` | Used when advertised, with **[N]** RFC 2920's grouping rules. **All replies in a group are read and checked**, never assumed. **[E]** SwiftMailer #1265 — a mishandled DATA rejection corrupted session state and the *next* message failed with `503` — is why any protocol anomaly **discards the connection** instead of returning it to the pool. |
| `SIZE` | If advertised and the known size exceeds it, fail before `DATA` (§8.7). Mailphase sends `SIZE=` on `MAIL FROM` when the size is known. |
| `DSN` | Envelope `dsn` parameters emitted when advertised; silently *not* emitted when unavailable **only if** the caller did not request them, else refuse. |
| `ENHANCEDSTATUSCODES` | Enhanced codes parsed from replies whenever present, advertised or not. |
| `CHUNKING`/`BDAT` | **Not implemented in v1** (§30). |

## 14.4 Missing capability ⇒ refusal before I/O

Frozen: the capability check runs against `submission.requires` **before the socket opens**, and yields `notSent { reason: "capabilityUnsatisfied" }` with the missing list in diagnostics and `retry: { action: "doNotRetry" }`. For SMTP, where capabilities are only known after EHLO, the check runs immediately after EHLO and the session is closed with `QUIT` before `MAIL FROM`. **Nothing is ever partially transmitted to discover a capability gap.**

## 14.5 Pooling, frozen

Default **off**. `pool: { maxConnections: 5, maxMessages: 100, idleTimeoutMs: 30_000 }` when enabled.

**[I]** Off by default because the corpus documents pool-lifetime pain in serverless and request-scoped contexts, and because a transport that holds no socket when idle is impossible to leak. Long-lived services opt in with one line, and the docs put that line in the first example for services.

Frozen pool rules: a connection is discarded (not returned) after any protocol anomaly, after a `421`, after `maxMessages`, and after `idleTimeoutMs`. `RSET` is issued between messages; a failed `RSET` discards.

## 14.6 Timeouts — the Research I open decision, closed

**Frozen default profile `"responsive"`:**

| Phase | Mailphase default | RFC 5321 §4.5.3.2 **[U — values from the fetched ToC, corroborated by RFC 1123 §5.3.2 and by Postfix/Exim defaults]** |
|---|---:|---:|
| TCP connect | 10 s | (unspecified) |
| 220 greeting | 30 s | 5 min |
| EHLO / STARTTLS / AUTH / MAIL / RCPT / RSET | 30 s | 5 min |
| DATA initiation (`354`) | 60 s | 2 min |
| data block write | 60 s | 3 min |
| **end-of-data reply (post-dot)** | **600 s** | **10 min** |
| QUIT | 5 s | 5 min |

**The principle that resolves the conflict:** *every pre-dot phase is safe to shorten, because every pre-dot failure is `NOT SENT` with zero copies downstream. Only the post-dot read is unsafe to shorten, because shortening it manufactures `CompletionUnknown`.* **[I]** Mailphase therefore shortens exactly the phases where shortening cannot hurt, and keeps the one phase where it can at the standard's value.

**[E]** This is a direct correction of the field: lettre defaults to 60 s and MailKit to 120 s, applied uniformly to the final read — 10× and 5× shorter than the recommendation — and Postfix implements `smtp_data_done_timeout` at 600 s precisely because the alternative is duplicate mail.

`timeouts: "rfc"` uses the standard's values throughout; `timeouts: { …ms }` sets any phase individually. Setting `endOfData` below 600 s emits a **configuration warning** naming the duplicate-rate consequence, because the doctrine's job is to make sure nobody does that by accident.

---

# 15. The Total Send-Result Model

## 15.1 Four variants, and why not six

```ts
type SendResult = Accepted | PartiallyAccepted | NotSent | CompletionUnknown;
```

Research I proposed six variants (adding `Refused` and `Deferred`). Frozen at **four**, because *epistemic state* and *what to do next* are orthogonal, and conflating them makes both harder to use:

- The **variant** answers *what happened to the message*.
- **`result.retry`** answers *what the caller should do*, and is present on **every** variant including `accepted`.
- **`result.reason`** answers *why*, from a frozen enum.

**[I]** The practical payoff: a job wrapper reads `result.retry.action` unconditionally and never has to enumerate variants; a business-logic caller switches on `result.kind` and never has to reason about SMTP codes. Both audiences get a one-line idiom. With six variants the queue wrapper would have to know that `Deferred` and some `NotAttempted` are retryable and `Refused` is not — re-deriving, at every call site, a classification the library already made.

## 15.2 Common shape, frozen — present on all four variants

```ts
interface SendResultBase {
  readonly kind: "accepted" | "partiallyAccepted" | "notSent" | "completionUnknown";
  readonly messageId: MessageId;             // what was composed
  readonly messageIdAsSent?: MessageId;      // if the transport reports a rewrite
  readonly transport: { readonly name: string; readonly id?: string };  // provider's own id
  readonly envelope: Envelope;               // exactly what was used
  readonly recipients: readonly RecipientOutcome[];   // one per forward path, always
  readonly reason: Reason;
  readonly retry: RetryGuidance;
  readonly diagnostics: Diagnostics;
  readonly timing: { readonly startedAt: string; readonly endedAt: string; readonly ms: number };
  readonly security?: TlsState;
  readonly transcriptRef?: string;
  toJSON(): SendRecord;                       // stable, redacted, queue-safe
}

interface RecipientOutcome {
  readonly mailbox: EnvelopeMailbox;
  readonly status: "accepted" | "rejected" | "deferred" | "unknown";
  readonly code?: number;                     // 250, 550, 452 …
  readonly enhancedStatus?: string;           // "5.1.1"
  readonly text?: string;                     // server text, verbatim
}

interface Diagnostics {
  readonly phase: Phase;
  readonly code?: number;
  readonly enhancedStatus?: string;
  readonly text?: string;
  readonly missingCapabilities?: readonly Capability[];
  readonly provider?: { readonly status: number; readonly body?: unknown };
  readonly cause?: unknown;                   // the underlying network error, unredacted for logs
}

type Phase =
  | "configuration" | "serialization" | "capability"
  | "connect" | "greeting" | "ehlo" | "starttls" | "auth"
  | "mailFrom" | "rcptTo" | "data" | "content" | "endOfData" | "quit"
  | "providerRequest" | "providerResponse";
```

**Three frozen guarantees about this shape:**

1. **`recipients` is always fully populated**, one entry per envelope forward path, on every variant. The rule is: *a recipient's status is what the server said about that recipient; when the server said nothing about it, the status mirrors the message-level outcome.* Concretely — `"accepted"` and `"rejected"` and `"deferred"` are used only where a per-recipient reply was actually read; **`"unknown"` is reserved exclusively for `completionUnknown`**; and a failure before the transaction reached `RCPT TO` yields `"deferred"` when `retry.action` is `"retry"` and `"rejected"` when it is `"doNotRetry"`.
2. **The raw code, the enhanced status, and the server's text always survive.** **[E]** MailKit lost `ReplyText` in 4.4.0 and issue #1748 (29 comments, open) asks for it back so users can stop *"parsing exception messages"*; Symfony's #40414 shows a `TransportException` reporting *"got an empty response"* while the server had said `421 4.7.0 Try again later, closing connection. (EHLO)`. Mailphase never discards what the server said.
3. **No field is named `delivered`, and no variant implies delivery.** The accepted-state vocabulary is `acceptedForDelivery`. **[N]** RFC 5321 §4.1.1.4: the 250 means the receiver *"takes full responsibility"* — a custody receipt, not a delivery report.

## 15.3 The variants

```ts
interface Accepted extends SendResultBase {
  kind: "accepted";
  readonly acceptedAt: string;
  // every recipients[].status === "accepted"
}

interface PartiallyAccepted extends SendResultBase {
  kind: "partiallyAccepted";
  readonly acceptedAt: string;
  readonly accepted: readonly EnvelopeMailbox[];
  readonly rejected: readonly RecipientOutcome[];   // 5yz
  readonly deferred: readonly RecipientOutcome[];   // 4yz
}

interface NotSent extends SendResultBase {
  kind: "notSent";
  // zero copies exist downstream — this is a guarantee, not an estimate
}

interface CompletionUnknown extends SendResultBase {
  kind: "completionUnknown";
  readonly dotSentAt: string;
  readonly waitedMs: number;
  readonly bytesWritten: number;
  readonly recipientsAtRisk: readonly EnvelopeMailbox[];
  readonly explanation: string;                     // frozen text, §17.4
}
```

## 15.4 The `Reason` enum, frozen

`accepted` · `partiallyAccepted` · `allRecipientsRejected` · `permanentRejection` · `policyRejection` · `messageTooLarge` · `senderRejected` · `authenticationFailed` · `capabilityUnsatisfied` · `configurationError` · `tlsFailed` · `connectionFailed` · `timeout` · `transientRejection` · `greylisted` · `rateLimited` · `quotaExhausted` · `cancelled` · `completionUnknown` · `idempotentReplay` · `idempotencyConflict` · `transportError`

Adding a member is a **minor** version change; removing or repurposing one is **major**.

## 15.5 `toJSON()` — the queue-safe record

Frozen shape, because it is what survives into job state and into logs, and because §25's `mailphase explain` consumes it:

```json
{
  "mailphase": 1,
  "kind": "completionUnknown",
  "reason": "completionUnknown",
  "messageId": "0192f3c1-...@example.com",
  "transport": { "name": "smtp", "id": null },
  "envelope": { "reversePath": "app@example.com", "forwardPaths": ["a@x.com","b@y.com"] },
  "recipients": [
    { "mailbox": "a@x.com", "status": "unknown" },
    { "mailbox": "b@y.com", "status": "unknown" }
  ],
  "retry": {
    "action": "retryMayDuplicate", "scope": "message",
    "recipients": ["a@x.com","b@y.com"],
    "mitigations": [{ "kind": "reuseMessageId", "messageId": "0192f3c1-...@example.com" },
                    { "kind": "idempotencyUnsupported", "transport": "smtp" }]
  },
  "diagnostics": { "phase": "endOfData", "code": null, "text": null },
  "timing": { "startedAt": "2026-08-30T09:12:44.101Z", "endedAt": "2026-08-30T09:22:44.—", "ms": 600002 },
  "security": { "tls": "starttls", "version": "TLSv1.3", "verified": true },
  "dotSentAt": "2026-08-30T09:12:44.930Z", "waitedMs": 600000, "bytesWritten": 48211
}
```

Credentials never appear. Recipient addresses appear **only** when `logRecipients: true`; otherwise each is replaced by `sha256(lowercased addr-spec)[0:16]` so that correlation still works without storing PII (§21.4).

---

# 16. Partial-Acceptance Doctrine

## 16.1 The policy, frozen

```ts
policy: { recipients: "bestEffort" | "allOrNothing" }   // default: "bestEffort"
```

Settable on the mailer and overridable per send. **The choice exists because both are legitimate; the default is `bestEffort`.**

- **`bestEffort`** — continue to `DATA` if at least one `RCPT TO` was accepted. Result is `partiallyAccepted`.
- **`allOrNothing`** — on the first refusal, `RSET`, close cleanly, transmit nothing. Result is `notSent`, with `recipients` showing exactly who was accepted and who was refused, so the caller can decide.

## 16.2 Why `bestEffort` is the default — the three scenarios

**Scenario 1 — password reset, one recipient.** Identical under both policies. The modal send is unaffected, so the default cannot be justified from it.

**Scenario 2 — deployment notification to five engineers, one of whom left and whose address now 550s.**
- `bestEffort`: four engineers are notified; the result says exactly who was not and why. Correct.
- `allOrNothing`: nobody is notified. Worse, the natural response — retry — fails identically forever, and the outage notification never lands. **[E]** This is the behaviour of lettre, MailKit and Go's `net/smtp` today.

**Scenario 3 — invoice to a customer, cc their accountant, where the accountant's mailbox is full and returns `452`.**
- `bestEffort`: the customer gets the invoice; the accountant is in `deferred`; `retry.recipients` names the accountant alone. Retrying only that recipient is safe and correct.
- `allOrNothing`: nobody gets the invoice. The caller may prefer this — hence the switch.

**[I]** `bestEffort` fails toward *partial delivery with a truthful report*; `allOrNothing` fails toward *total non-delivery*. Given a result type that tells the truth, the first is strictly more recoverable. The choice would be different in a library whose result type was a boolean — which is precisely why the incumbents that abort chose as they did.

## 16.3 What is never done

- **Partial acceptance is never an exception and never a rejected promise.** **[E]** Jakarta Mail with `sendpartial=true` and PHPMailer both *deliver to the good addresses and then throw* — carrying `getValidSentAddresses()` inside the exception. Any `catch { retry(); }` then re-sends to everyone already served, deterministically, on every list containing one bad address. The corpus judges this a more common source of duplicate mail than the protocol's own ambiguity, and Mailphase makes it structurally impossible by returning values.
- **The whole recipient set is never retried after a partial acceptance.** `retry.recipients` contains **only** the `4yz` subset. Permanently-refused recipients are excluded, and accepted recipients are excluded.
- **Per-recipient *delivery* status is never claimed.** **[N]** RFC 2033 §4.2 gives per-recipient post-DATA replies to LMTP precisely because LMTP has no queue; SMTP's single post-DATA reply is transaction-level. Mailphase's per-recipient data is `RCPT`-stage acceptance, and the field is named `acceptedForDelivery`.

## 16.4 `452 Too many recipients`

Treated as a **transaction-level limit, not a bad address**. Frozen behaviour: the accepted prefix proceeds to `DATA`, and the remainder is returned as `deferred` with `retry.action: "retry"` and `retry.recipients` = the remainder, so the caller (or a helper) can split. **Mailphase does not automatically split a send into multiple transactions in v1** — that would turn one message into several without the caller's knowledge, and the duplicate-accounting question belongs to whoever owns retry (§30 lists an explicit `split()` helper as post-v1).

---

# 17. CompletionUnknown Doctrine

## 17.1 It is a value, never an exception

Frozen. `mailer.send()` and `transport.submit()` **resolve** with `kind: "completionUnknown"`. They never reject.

**[I]** This is the anti-blind-retry mechanism, and it is structural rather than advisory: the dominant retry idiom in this ecosystem is `try { await send() } catch { throw }` inside a job that retries on throw. Because Mailphase never throws for an outcome, that idiom **cannot** blind-retry an ambiguous send. To retry, code must read `result.retry.action` — at which point the string it reads is `"retryMayDuplicate"`.

## 17.2 When it is produced

Exactly one condition, and it is worth stating narrowly so that nothing else is misfiled here: **the terminating `CRLF.CRLF` was written to the socket and no final reply was read** — because of a read timeout, a connection reset, a clean FIN with no reply, or process death. **[N]** RFC 1047: *"If the communications link fails during this synchronization gap, then the message has been duplicated. Both mailers have active copies."*

Everything before the dot is `notSent`. Any explicit reply code, at any phase, is `accepted`, `partiallyAccepted` or `notSent`. **[N]** Codes never create ambiguity.

## 17.3 What it carries

`messageId` (stable, minted at compose — the deduplication key), `envelope`, `recipientsAtRisk`, `dotSentAt`, `waitedMs`, `bytesWritten`, `security`, and `retry` with `action: "retryMayDuplicate"` plus a `mitigations` list naming, concretely, what is available on this transport: `reuseMessageId` always; `idempotencyKey` when the transport declares support; `idempotencyUnsupported` naming the transport when it does not.

## 17.4 The frozen diagnostic text

Because this string will be read by an on-call engineer at 03:00 who has never read this document:

> The message was fully transmitted and the server did not reply before the timeout. It may or may not have been accepted. Retrying will deliver a second copy if the server did accept it. The Message-ID is stable, so a receiver that deduplicates by Message-ID will suppress the copy; most do not. Recipients at risk: `<list>`.

`describeResult(result)` returns it. `mailphase explain` prints it (§25.5). The docs never soften it.

## 17.5 What must survive into job state

Frozen: `result.toJSON()` is sufficient and is documented as **the** thing to persist. It contains everything a later decision needs — the Message-ID to reuse, the exact recipients at risk, the phase, the timings, and the retry guidance — and contains no credentials and, by default, no plaintext addresses.

## 17.6 The honest limits

**[U]** Gmail, Outlook and Yahoo deduplication behaviour is unverified in both directions and Mailphase claims nothing about it. **[D]** Real deduplication that Mailphase can name: Cyrus `duplicatesuppression` on a *"message-id/mailbox pair"*, and Sieve's `duplicate` test (RFC 7352) with roughly a 7-day window — both keyed on Message-ID, both defeated by regenerating it. That is the entire justification for minting the ID at `compose()` (§9.2).

---

# 18. Retry-Guidance Model

## 18.1 Mailphase classifies; it never retries

Frozen: **there is no retry loop, no backoff scheduler, and no queue in Mailphase, in v1 or ever** (§29). **[E]** Every ecosystem already has a retry owner, Django's own documentation directs users to *"offload email sending to asynchronous task queues"*, and a library that retries will fight the job runner for state.

The residual gap the corpus identified is real and is what Mailphase fills: **job runners retry *exceptions*, and SMTP failures are structured and expected.** Sidekiq's stated doctrine is that *"retries are for unexpected errors."* Nobody exports the classification as data. Mailphase does.

## 18.2 The vocabulary, frozen

```ts
type RetryGuidance = {
  readonly action: "doNotRetry" | "retry" | "retryMayDuplicate";
  readonly scope: "message" | "transport";
  readonly notBefore?: string;                     // ISO-8601, when the server or provider said so
  readonly recipients: readonly EnvelopeMailbox[]; // exactly who to retry; [] for doNotRetry
  readonly mitigations?: readonly Mitigation[];    // only on retryMayDuplicate
};
```

Three actions, not four. The brief's `RetrySafe` and `RetryAfterBackoff` are the same action differing only in whether `notBefore` is present, and collapsing them removes a distinction consumers would otherwise have to re-derive.

**`scope` is the SES lesson made portable.** **[D]** SES's `BulkEmailEntryResult` enum is the only vendor-published taxonomy that separates per-message failure from *account-level* failure that should stop the queue. `scope: "transport"` means **pause the worker, not just this job** — emitted for `421`, `ACCOUNT_THROTTLED`, provider `429` without a per-message cause, quota exhaustion, and repeated auth failure.

## 18.3 The complete mapping, frozen

| Condition | `kind` | `reason` | `action` | `scope` | `notBefore` | `recipients` |
|---|---|---|---|---|---|---|
| DNS / connect failure | `notSent` | `connectionFailed` | `retry` | `transport` | — | all |
| TLS handshake / verification failure | `notSent` | `tlsFailed` | `doNotRetry` | `transport` | — | — |
| `421` at any phase | `notSent` | `transientRejection` | `retry` | **`transport`** | +5 min | all |
| AUTH `535` | `notSent` | `authenticationFailed` | `doNotRetry` | `transport` | — | — |
| AUTH `454` | `notSent` | `transientRejection` | `retry` | `transport` | +1 min | all |
| `MAIL FROM` 5yz | `notSent` | `senderRejected` | `doNotRetry` | `message` | — | — |
| `MAIL FROM`/`RCPT` 4yz (all) | `notSent` | `transientRejection` | `retry` | `message` | +5 min **[N: RFC 1123 §5.3.1.1 recommends ≥30 min for MTA relay; 5 min is the app-submission default, documented as a deviation]** | the 4yz set |
| all recipients 5yz | `notSent` | `allRecipientsRejected` | `doNotRetry` | `message` | — | — |
| greylisted (`450`/`451` with greylist text or `4.7.1`) | `notSent` | `greylisted` | `retry` | `message` | **+5 min** | all |
| **some accepted, some 5yz** | `partiallyAccepted` | `partiallyAccepted` | `doNotRetry` | `message` | — | — |
| **some accepted, some 4yz** | `partiallyAccepted` | `partiallyAccepted` | `retry` | `message` | +5 min | **only the 4yz set** |
| `452` too many recipients | `partiallyAccepted` | `partiallyAccepted` | `retry` | `message` | — | the untried remainder |
| `DATA` refused 5yz | `notSent` | `policyRejection` | `doNotRetry` | `message` | — | — |
| size exceeds `SIZE` | `notSent` | `messageTooLarge` | `doNotRetry` | `message` | — | — |
| final reply 4yz after content | `notSent` | `transientRejection` | `retry` | `message` | +5 min | all |
| final reply 5yz after content | `notSent` | `policyRejection` | `doNotRetry` | `message` | — | — |
| **post-dot silence** | `completionUnknown` | `completionUnknown` | **`retryMayDuplicate`** | `message` | — | recipients at risk |
| write error before the dot | `notSent` | `connectionFailed` | `retry` | `message` | — | all |
| capability missing | `notSent` | `capabilityUnsatisfied` | `doNotRetry` | `message` | — | — |
| cancelled before the dot | `notSent` | `cancelled` | `retry` | `message` | — | all |
| **cancelled after the dot** | `completionUnknown` | `completionUnknown` | `retryMayDuplicate` | `message` | — | at risk |
| provider `429` with `Retry-After` | `notSent` | `rateLimited` | `retry` | `transport` | from header | all |
| provider quota exhausted | `notSent` | `quotaExhausted` | `doNotRetry` | **`transport`** | — | — |
| provider 5xx / malformed response after request sent | `completionUnknown` | `completionUnknown` | `retryMayDuplicate` | `message` | — | all |
| provider idempotency conflict (409, in flight) | `notSent` | `idempotencyConflict` | `retry` | `message` | +10 s | all |
| provider idempotent replay (original returned) | `accepted` | `idempotentReplay` | `doNotRetry` | `message` | — | — |

**[E]** The `provider 5xx / malformed response` row is `aws-sdk-js` #1913 made explicit: *"if for any reason there is an error while parsing the XML response… the retry mechanism causes the API call to be executed multiple times… even though the initial call was successful."* An HTTP transport is in exactly the same epistemic position as an SMTP client after the dot, and Mailphase reports it identically.

## 18.4 Idempotency

- The **Message-ID is minted at `compose()`** and is stable across every retry of that `Message` — the universal fallback correlation key, and the only key the deduplication mechanisms that actually exist can use (§17.6).
- `idempotencyKey` on the message is passed to transports declaring `idempotencyKeys` support. **[D]** Resend accepts `Idempotency-Key` (≤256 chars, 24 h TTL) over HTTP **and** `Resend-Idempotency-Key` as an email header over SMTP — the only mechanism found anywhere that survives an SMTP submission.
- Transports that do **not** support it emit an `idempotencyIgnored` warning event and set `mitigations: [{ kind: "idempotencyUnsupported", transport }]`. **They never silently drop it, and they never fabricate it** (§19.2).

## 18.5 How a queue consumes this — the frozen idiom

```ts
// BullMQ / any job runner
const result = await mailer.send(input);
await job.updateData({ ...job.data, lastResult: result.toJSON() });

switch (result.retry.action) {
  case "doNotRetry":
    return result.kind;                          // success or a permanent failure; do not throw
  case "retry":
    if (result.retry.scope === "transport") await worker.rateLimit(60_000);
    throw new RetryableSendError(result);        // the runner's own backoff applies
  case "retryMayDuplicate":
    await deadLetter(result.toJSON());           // human or policy decision, never automatic
    return "unknown";
}
```

Frozen guidance, stated in the docs in these words: **never map `retryMayDuplicate` to an automatic retry.** Mailphase ships `@mailphase/testing`'s `completionUnknown` injector specifically so that a team can prove their queue does the right thing before it happens in production.

Documented adapters for BullMQ, and documented recipes for Celery-style and Sidekiq-style runners consuming the JSON record, ship as **documentation**, not code (§28).

---

# 19. Provider Integration Doctrine

## 19.1 v1 scope, frozen

**SMTP (first-party, core) + exactly one reference HTTP adapter (`@mailphase/resend`) + a public, documented, versioned `Transport` contract.**

Rejected: *SMTP only* (leaves the capability model unexercised and the structured projection unbuilt, which is the part most likely to rot); *first-party adapters for the field* (**[E]** the corpus shows provider abstractions leak in four predictable places and that breadth is a maintenance treadmill — Symfony had to re-open its abstraction for `TagHeader`, `MetadataHeader`, then a Postmark-specific `MessageStreamHeader`); *interface only* (an unproven contract).

Resend is the reference **because it is the hardest case** (§4.3): it accepts no raw MIME, so it forces the structured projection to exist and forces the signing-conflict refusal to be real code rather than a paragraph.

## 19.2 The four things an adapter may never fabricate

Frozen, and enforced by `assertConformingTransport()` in `@mailphase/testing`:

1. **Per-recipient acceptance.** If the provider returns one status for the request, every `RecipientOutcome` reflects that one status. An adapter may not report `accepted` per recipient because the request returned 202. **[D]** SendGrid returns `202` with an empty body; Microsoft Graph returns `202` *"doesn't return anything in the response body"*.
2. **A Message-ID.** If the provider assigns its own and does not report it, `messageIdAsSent` is `undefined` — not the composed one, and not invented.
3. **Idempotency.** If the provider has none, the capability says `false` and the key is reported as ignored.
4. **Delivery state.** No adapter may map a provider's "queued" to anything but acceptance.

## 19.3 The signing conflict, made explicit

If a `Signer` is configured and the transport declares `rawMime: false`, the send fails **before any request** with:

```
notSent { reason: "capabilityUnsatisfied",
          diagnostics: { phase: "capability", missingCapabilities: ["rawMime"] } }
retry:   { action: "doNotRetry", scope: "message" }
```

and an error message that names the conflict in words: *"a DKIM signature was produced but transport `resend` cannot transmit raw MIME; the provider will re-serialize and the signature would be invalid. Remove the signer, or use a transport with `rawMime: true`."*

**[I]** This is the single clearest demonstration of why the capability model earns its cost. Every incumbent in this situation either silently drops the signature, silently sends an invalid one, or has no concept of the problem.

## 19.4 The escape valve: `transportOptions`

Provider-specific features live in a typed, per-adapter options bag attached to the send, **never** in message headers:

```ts
await mailer.send(input, {
  transportOptions: { tags: ["welcome"], scheduledAt: "2026-09-01T10:00:00Z" }   // typed by the adapter
});
```

`transportOptions` is typed by the transport's own generic parameter, so an option that a transport does not understand is a **compile error**, and at runtime an unknown key is a **refusal**, never a silent drop.

**[E]** This is the deliberate inverse of Symfony's documented behaviour — *"If a transport doesn't support these features, they are converted to custom headers (e.g. `X-Tag`, `X-Metadata-Color`)"* — where the same code silently produces a real provider tag or an inert header depending on the DSN. Mailphase copies **Anymail's** posture instead: raise `AnymailUnsupportedFeature`-style refusals, because loud beats silent.

## 19.5 Pre-written capability tables for the MAY-SHIP adapters

So that whoever writes them invents nothing. All values **[D]**, observed 2026-08-30 in the corpus.

| Capability | `smtp` | `resend` (v1) | `ses` (may ship) | `postmark` (may ship) |
|---|---|---|---|---|
| `rawMime` | ✅ | ❌ | ✅ (`Content.Raw`) | ❌ |
| `customEnvelope` | ✅ | ❌ | partial | ❌ |
| `bccWithoutHeader` | ✅ | ✅ (bcc field) | ✅ | ✅ |
| `perRecipientResults` | `atSubmission` | `none` | `none` (`SendBulkEmail`: `perMessage`) | `perMessage` (batch) |
| `idempotencyKeys` | via `Resend-Idempotency-Key` only on Resend's relay; otherwise `false` | `{256, 86400}` | **`false`** — no token of any kind exists for SES sends | **`false`** — *"Postmark does not currently support an idempotency key feature"* |
| `preservesMessageId` | ⚠️ MSA may rewrite **[N: RFC 6409 §8.3]** | ❌ | ❌ | ⚠️ unless `X-PM-KeepID: true` |
| `smtpUtf8` / `eightBitMime` | negotiated | ❌ / n/a | n/a | n/a |
| `dsn` | negotiated | ❌ | ❌ | ❌ |
| `scheduledSend` | ❌ | ✅ (`scheduled_at`) | ❌ | ❌ |
| `maxMessageBytes` | server `SIZE` | 40 MB after base64 | 40 MB after base64 (v2) | 50 MB batch payload |
| `maxRecipients` | server policy | 50 | 50 | 50 per field |
| `tags` | ❌ | ✅ | ✅ (as "tags"/metadata) | ✅ (1 only; >1 refused) |

**[D]** Two capability *cliffs* worth encoding as refusals when those adapters are written: SES templated sends lose *"Attachments and inline images"* and *"Alternative parts"*; Resend's batch endpoint does not support attachments. In both cases the adapter must refuse, not degrade.

---

# 20. Capability-Negotiation Model

## 20.1 The type, frozen

```ts
interface TransportCapabilities {
  readonly rawMime: boolean;
  readonly customEnvelope: boolean;
  readonly bccWithoutHeader: boolean;
  readonly perRecipientResults: "none" | "atSubmission" | "perMessage";
  readonly idempotencyKeys: false | { readonly maxLength: number; readonly ttlSeconds: number };
  readonly preservesMessageId: boolean;
  readonly smtpUtf8: boolean;
  readonly eightBitMime: boolean;
  readonly chunking: boolean;
  readonly dsn: boolean;
  readonly scheduledSend: boolean;
  readonly tags: boolean;
  readonly maxMessageBytes?: number;
  readonly maxRecipients?: number;
  readonly maxConcurrency?: number;
}
```

`Capability` (what a *message* requires) is the smaller, frozen set: `"rawMime" | "customEnvelope" | "bccWithoutHeader" | "smtpUtf8" | "eightBitMime" | "dsn" | "idempotencyKeys" | "scheduledSend"`.

## 20.2 Where requirements come from

Computed at serialization, never guessed: non-ASCII local-part ⇒ `smtpUtf8`; `preferEightBit` with 8-bit content ⇒ `eightBitMime`; a `Signer` was applied ⇒ `rawMime`; `envelope` override ⇒ `customEnvelope`; `bcc` present ⇒ `bccWithoutHeader`; `envelope.dsn` ⇒ `dsn`; `idempotencyKey` set ⇒ `idempotencyKeys` (as a *soft* requirement — see below); `scheduledAt` in transport options ⇒ `scheduledSend`.

## 20.3 Hard versus soft requirements

Frozen distinction, because collapsing it would make Mailphase either uselessly strict or quietly unsafe:

- **Hard** requirements make the send **fail**: `rawMime`, `smtpUtf8`, `eightBitMime`, `customEnvelope`, `bccWithoutHeader`, `dsn`, `scheduledSend`. Each is a case where proceeding would either produce a wrong message or silently drop something the caller asked for.
- **Soft**: `idempotencyKeys` alone. Proceeding without it is *less safe* but still correct, and refusing would make an idempotency-aware application unable to use SMTP at all. The key is reported as ignored, and the resulting `retry.mitigations` say so.

## 20.4 The failure, frozen

Hard requirement unmet ⇒ `notSent { reason: "capabilityUnsatisfied" }`, `diagnostics.phase: "capability"`, `diagnostics.missingCapabilities: [...]`, `retry: { action: "doNotRetry", scope: "message" }`, **and no bytes on any wire**. For SMTP, where capabilities are known only after `EHLO`, the check runs immediately after `EHLO` and the session is closed with `QUIT`.

## 20.5 Static declaration vs live probe

`capabilities` is a static, honest, conservative declaration. `probe()` (SMTP only in v1) performs a connection and `EHLO` and returns the **intersection** of the declaration with what the server advertised — it may narrow, never widen. `mailphase capabilities` (§25.4) is a thin wrapper over `probe()`, and it is the command that answers "is my SMTP config right?" without sending anything.

---

# 21. Observability Specification

## 21.1 The interface, frozen

```ts
interface Observer {
  onEvent(event: MailphaseEvent): void;      // synchronous, must not throw, must not block
}
```

One interface, no logger adapters, no transitive dependency on any logging library. `@mailphase/otel` (post-v1, §30) maps events to OpenTelemetry; users who want pino, winston or `console` write four lines.

## 21.2 The event catalogue, frozen

| Event | Emitted when | Key attributes |
|---|---|---|
| `compose.completed` | `compose()` returns | `messageId`, `warnings[]`, recipient counts by role |
| `serialize.completed` | bytes produced | `messageId`, `bytes`, `partCount`, `requires[]`, `structureDigest` |
| `sign.completed` | a signer ran | `messageId`, `algorithm`, `domain`, `selector`, `headerCount` |
| `submit.started` | before any I/O | `messageId`, `transport`, `recipientCount` |
| `smtp.phase` | each SMTP phase transition | `phase`, `ms`, `code?`, `enhancedStatus?` |
| `smtp.capabilities` | after `EHLO` | advertised extension list |
| `smtp.security` | after TLS | `tls`, `version`, `cipher`, `verified`, `peerSubject` |
| `smtp.recipient` | each `RCPT` reply | `status`, `code`, `enhancedStatus`, recipient ref |
| `transport.request` | HTTP adapters | `method`, `host`, `path`, `attempt` |
| `submit.completed` | a result exists | the full `SendRecord` (§15.5) |
| `warning` | any message or config warning | `code`, `detail` |
| `idempotencyIgnored` | key set, transport unsupported | `transport` |
| `messageIdRewritten` | transport reports a different ID | `composed`, `asSent` |
| `connection.discarded` | pool discards after an anomaly | `reason` |
| `tokenRefreshed` | XOAUTH2 refresh | `expiresAt` |

## 21.3 Spans

`mailphase.send` (root, per send) → children `mailphase.serialize`, `mailphase.sign`, `mailphase.submit` → for SMTP, one child span per phase named `smtp.<phase>`. Frozen attribute names: `mailphase.message_id`, `mailphase.transport`, `mailphase.recipients.count`, `mailphase.result.kind`, `mailphase.result.reason`, `mailphase.retry.action`, `smtp.code`, `smtp.enhanced_status`, `smtp.phase`.

**[I]** `mailphase.result.kind` and `mailphase.retry.action` as first-class span attributes are the point: they make "how many sends this week were `completionUnknown`?" a dashboard query rather than a log-grep, which is the observability gap the corpus attributes to provider HTTP APIs winning.

## 21.4 Redaction guarantees — absolute

Frozen, and stated as product guarantees rather than defaults:

1. **No configuration of Mailphase can cause an AUTH credential, an OAuth token, or an API key to be emitted to any observer, transcript, log, span or error message.** Redaction happens **inside the SASL state machine and inside the HTTP request builder**, above the logging layer, so a logger cannot see what it is not given. **[E]** This is the corpus's direct lesson: lettre's connection layer writes the base64 AUTH payload at DEBUG through an escaper that only handles CR/LF; Jakarta's `mail.debug` dumps unredacted to stdout; `smtplib.set_debuglevel(1)` logs *"all messages sent to and received from the server"*; MailKit alone ships `RedactSecrets = true`.
2. **Recipient addresses are not logged by default.** Each is `sha256(lowercase(addrSpec))[0:16]`. `logRecipients: true` opts in.
3. **Message bodies are never emitted.** The transcript's `DATA` phase records byte counts, not content.

## 21.5 Transcripts

```ts
transcript: "off" | "redacted"          // default "off"
```

**There is no `"full"` mode.** A redacted transcript records every command and reply line with AUTH payloads replaced by `<redacted>` and the `DATA` content replaced by `<N bytes>`. `transcriptRef` on the result points at it (an in-memory ring buffer by default, sized at 64 entries; a sink can be supplied).

**[I]** Offering a mode that logs credentials — even opt-in, even well-named — would recreate the exact defect the corpus documents in four ecosystems. The debugging need it serves is met by the redacted transcript in every case the corpus contains.

---

# 22. Testing Experience

## 22.1 The frozen public testing API

```ts
import {
  memoryTransport, scriptedTransport, fakeSmtpServer,
  deterministicContext, assertConformingTransport,
} from "@mailphase/testing";
```

### `memoryTransport()`

```ts
const t = memoryTransport();
const mailer = createMailer({ transport: t });
await mailer.send({ … });

t.sent;                    // readonly SentRecord[]
t.sent[0].bytes;           // Uint8Array — the exact wire bytes
t.sent[0].text;            // the same, decoded, for eyeballing
t.sent[0].message;         // the composed Message (structured assertions)
t.sent[0].envelope;        // reversePath + forwardPaths
t.sent[0].structure;       // the MIME tree
t.sent[0].result;          // the SendResult returned
t.reset();
```

**[E]** Nothing in the surveyed field gives both typed structure and exact bytes: framework fakes (Django's `mail.outbox`, Laravel's `Mail::fake()`) expose objects; fake SMTP servers expose bytes. Having both in one record is the smallest change that makes MIME regressions testable in ordinary unit tests.

### `scriptedTransport(script)` — outcome injection

```ts
const t = scriptedTransport([
  { result: "accepted" },
  { result: "partiallyAccepted", reject: { "bad@example.com": 550 } },
  { result: "completionUnknown" },
  { result: "notSent", reason: "greylisted", code: 451 },
]);
```

Every variant of §15, every `reason` of §15.4, and every row of the §18.3 mapping table is injectable by name. **CI can prove that a queue does not blind-retry `completionUnknown`** — which is the single most valuable test this product enables, and it is one line to write.

### `fakeSmtpServer(options)` — in-process protocol fake

```ts
const server = await fakeSmtpServer({
  greeting: "220 fake ESMTP",
  ehlo: ["PIPELINING", "8BITMIME", "STARTTLS", "SIZE 10485760"],
  requireStartTls: true,
  auth: { PLAIN: { user: "u", pass: "p" } },
  rcpt: { "bad@example.com": { code: 550, text: "5.1.1 no such user" },
          "full@example.com": { code: 452, text: "4.2.2 over quota" } },
  dataTermination: "silence",        // ← produces CompletionUnknown deterministically
});
```

**Frozen decision: Mailphase ships its own in-process fake *and* documents Mailpit for end-to-end use.** Both, layered, because they answer different questions:

- The in-process fake exercises the **real SMTP client code path** — TLS negotiation, pipelining, per-phase timeouts, and above all post-dot silence — deterministically, in-memory, in milliseconds, in CI, on every platform. **[E]** Mailpit is the only external tool in the corpus with fault injection ("Chaos"), and its cross-language integration is an *unofficial* Testcontainers module; whether it can inject post-dot silence deterministically is unverified **[U]**.
- Mailpit remains the recommended tool for looking at rendered mail during development, and `@mailphase/testing` ships a documented `mailpit()` helper that points a transport at a running instance.

### `deterministicContext(options)`

```ts
const ctx = deterministicContext({ at: "2026-01-01T00:00:00Z", domain: "example.com" });
```

Fixed clock; `mp-000001@example.com`, `mp-000002@…` Message-IDs; `--mp-b0`, `--mp-b1`, … boundaries in traversal order. Golden files are stable across machines, platforms and years.

### Golden-file helpers

```ts
await expectGolden(serialized, "fixtures/welcome.eml");     // writes with MAILPHASE_UPDATE_GOLDEN=1
diffEml(actualBytes, expectedBytes);                        // header-aware diff, not a byte dump
```

## 22.2 Framework-agnostic by construction

Every helper returns plain data and throws plain `Error`s. There is no Jest, vitest, mocha or `node:test` dependency, and no matcher registration. Documented recipes exist for each.

---

# 23. Conformance and Golden Corpus

## 23.1 What it is, and why it is data

`@mailphase/conformance` ships **JSON case specifications plus `.eml` goldens, and no executable code**. Each case is `{ id, category, input: MessageInput, context: SerializationContext-spec, expect: { golden?: path, throws?: ErrorCode, warnings?: Code[], requires?: Capability[] } }`.

**[I]** Two payoffs justify the shape. First, it is the acceptance criterion for v1 — the implementation is done when the corpus is green. Second, it is how cross-language equivalence survives without shared code: a future Rust or Python Mailphase is "the same product" precisely when it passes the same JSON, which is the only mechanism the corpus found that could have prevented the incumbents' divergence in the first place.

## 23.2 The initial corpus — 70 cases, frozen for v1

| Category | ID prefix | n | Representative cases |
|---|---|:--:|---|
| Multipart nesting | `mime.` | 12 | one per row of §7.2, plus empty-level collapse, plus `OrphanedInlineError` |
| Bcc | `bcc.` | 5 | to+cc+bcc transmitted; bcc-only (warning); `undisclosedRecipients`; archival projection; `headers.Bcc` throws |
| Unicode headers | `uni.` | 6 | non-ASCII subject; display name with comma; CJK subject at the 75-char encoded-word boundary; a subject that must fold; U-label domain; non-ASCII local-part ⇒ `requires: ["SMTPUTF8"]` |
| Attachment filenames | `file.` | 6 | ASCII; non-ASCII in `compat`; the same in `strict`; the same in `legacy`; a 300-char filename; a filename containing `"`, `/` and control characters |
| Content-ID / inline | `cid.` | 4 | correct cid round-trip; `cid:` needing percent-escaping; `inlineWithoutReference` warning; `referenceWithoutInline` warning |
| Header folding | `fold.` | 5 | long Subject; long `References` list; a long unstructured value with no fold point ⇒ `UnfoldableHeaderError`; exactly 78; exactly 998 |
| Line endings | `eol.` | 3 | LF in a text body normalized to CRLF; CR alone in a body; a body ending without a newline |
| Transfer encodings | `cte.` | 6 | pure ASCII ⇒ `7bit`; Latin-1 text ⇒ QP; CJK text ⇒ QP; binary ⇒ base64 at 76 cols; a 1,200-octet single line ⇒ QP soft breaks; `preferEightBit` with 8-bit content ⇒ `requires: ["8BITMIME"]` |
| SMTPUTF8 | `eai.` | 3 | U-label domain only (no requirement); non-ASCII local-part (requirement); mixed |
| Address quoting | `addr.` | 6 | comma in display name; quoted display name; quoted local-part rejected by default; the same accepted under policy; `>` inside a quoted local-part rejected **always**; leading `-` rejected |
| CRLF injection | `inj.` | 5 | CR in a display name; LF in a subject; CRLF in a custom header value; CR in a filename; CRLF in a `List-Unsubscribe` URL — **all five must throw** |
| Boundary generation | `bnd.` | 2 | deterministic boundaries in traversal order; a body containing the boundary string ⇒ regeneration or `BoundaryCollisionError` |
| Message-ID | `mid.` | 3 | minted at compose and stable across two serializations; supplied ID preserved; domain-mismatch warning |
| DKIM-sensitive serialization | `dkim.` | 4 | byte-identical output across two runs; relaxed/relaxed canonicalization vector; signature covers `List-Unsubscribe` when present; signed bytes unchanged by the transport |
| **Total** | | **70** | |

## 23.3 Governance, frozen

- A bug report that changes emitted bytes **must** add a case in the same pull request.
- Cases are versioned with the corpus and never silently edited; a changed expectation is a new case ID plus a deprecation of the old one, with the version at which behaviour changed.
- External contributors may submit cases; the §3.5 gate for language two counts them.

---

# 24. Complete Public API (TypeScript)

Every exported name in v1 appears below. Nothing is left for the implementation team to name.

## 24.1 `@mailphase/message`

```ts
// ── composition ────────────────────────────────────────────────────────────
export function compose(input: MessageInput): Message;
export function revise(message: Message, patch: Partial<MessageInput>): Message;

// ── addresses ──────────────────────────────────────────────────────────────
export function mailbox(address: string, name?: string): HeaderMailbox;
export function parseMailbox(input: string): HeaderMailbox;          // narrow reader, §6.2
export function parseMailboxList(input: string): HeaderMailbox[];
export function envelopeMailbox(address: string): EnvelopeMailbox;

// ── content ids ────────────────────────────────────────────────────────────
export function contentId(token: string): ContentId;
export namespace contentId { export function random(): ContentId; }
export function cidUrl(id: ContentId): string;                        // "cid:token"

// ── serialization ──────────────────────────────────────────────────────────
export function serialize(message: Message, context?: SerializationContext): Promise<SerializedMessage>;
export function defaultContext(overrides?: Partial<SerializationContext>): SerializationContext;

// ── envelope & submission ──────────────────────────────────────────────────
export function deriveEnvelope(message: Message, override?: EnvelopeOverride): Envelope;
export function envelope(spec: { reversePath: ReversePath; forwardPaths: string[]; dsn?: Dsn }): Envelope;
export function prepared(serialized: SerializedMessage, envelope: Envelope,
                         opts?: { idempotencyKey?: string }): PreparedSubmission;

// ── results ────────────────────────────────────────────────────────────────
export function assertAccepted(result: SendResult): asserts result is Accepted;
export function describeResult(result: SendResult): string;
export function isRetryable(result: SendResult): boolean;             // retry.action === "retry"

// ── types ──────────────────────────────────────────────────────────────────
export type {
  MessageInput, Message, SerializedMessage, MimeNode, PreparedSubmission, StructuredProjection,
  HeaderMailbox, EnvelopeMailbox, ReversePath, Recipient, AddrSpec, ContentId, MessageId,
  Attachment, InlineResource, Source, CalendarPart, ListHeaders, HeaderValue,
  Envelope, EnvelopeOverride, Dsn, SerializationContext,
  Transport, TransportCapabilities, Capability, SubmitOptions,
  SendResult, Accepted, PartiallyAccepted, NotSent, CompletionUnknown,
  RecipientOutcome, Diagnostics, Phase, Reason, RetryGuidance, Mitigation, SendRecord,
  Observer, MailphaseEvent, Warning, TlsState,
};

// ── errors (thrown only for programmer error) ──────────────────────────────
export class MailphaseError extends Error { readonly code: string }
export class MessageError extends MailphaseError {}
export class InvalidAddressError extends MessageError {}
export class ReservedHeaderError extends MessageError {}
export class HeaderInjectionError extends MessageError {}
export class UnfoldableHeaderError extends MessageError {}
export class InvalidFilenameError extends MessageError {}
export class OrphanedInlineError extends MessageError {}
export class EmptyMessageError extends MessageError {}
export class NoRecipientsError extends MessageError {}
export class InvalidListUnsubscribeError extends MessageError {}
export class BoundaryCollisionError extends MessageError {}
export class ConfigurationError extends MailphaseError {}
export class SendFailedError extends MailphaseError { readonly result: SendResult }
```

**Frozen posture:** `compose`, `mailbox`, `deriveEnvelope`, `prepared` and the helpers are **synchronous**; `serialize`, `sign`, `submit` and `send` are **async**. Error `code` values are stable machine strings (`MP_HEADER_INJECTION`, `MP_RESERVED_HEADER`, …) and are part of the compatibility surface.

## 24.2 `mailphase` (facade)

```ts
export function createMailer(options: MailerOptions): Mailer;

interface MailerOptions {
  transport: Transport;
  defaults?: Partial<MessageInput>;
  context?: SerializationContext;
  signer?: Signer;
  policy?: { recipients?: "bestEffort" | "allOrNothing" };
  observer?: Observer;
}

interface Mailer {
  send(input: MessageInput | Message, options?: SendOptions): Promise<SendResult>;
  prepare(input: MessageInput | Message): Promise<PreparedSubmission>;
  probe(): Promise<TransportCapabilities>;
  close(): Promise<void>;
}

interface SendOptions {
  signal?: AbortSignal;
  policy?: { recipients?: "bestEffort" | "allOrNothing" };
  transportOptions?: unknown;      // typed by the transport's generic parameter
  idempotencyKey?: string;
}
```

Re-exports everything from `@mailphase/message` and `@mailphase/smtp`.

## 24.3 `@mailphase/smtp`

```ts
export function smtp(options: SmtpOptions | string): Transport;   // string = a DSN (§26)

interface SmtpOptions {
  url?: string;
  host?: string; port?: number;
  tls?: "implicit" | "required" | "opportunistic" | "disabled";
  allowInsecure?: boolean;
  insecureSkipVerify?: boolean;
  pinnedCertificates?: string[];              // sha256 SPKI, base64
  auth?: { user: string; pass: string }
        | { type: "xoauth2"; user: string; getToken: () => Promise<string> }
        | { mechanisms: SaslMechanism[] };
  timeouts?: "responsive" | "rfc" | Partial<Record<Phase, number>>;
  pool?: false | { maxConnections?: number; maxMessages?: number; idleTimeoutMs?: number };
  transcript?: "off" | "redacted";
  localName?: string;                          // EHLO name; default the OS hostname
  observer?: Observer;
}
export interface SaslMechanism { readonly name: string; step(challenge: Uint8Array | null): Promise<Uint8Array | null>; }
```

## 24.4 `@mailphase/dkim`

```ts
export function dkim(options: {
  domain: string; selector: string; privateKey: CryptoKey | string;
  algorithm?: "rsa-sha256" | "ed25519-sha256";
  headers?: string[]; skipHeaders?: string[];
  canonicalization?: "relaxed/relaxed" | "simple/relaxed";
}): Signer;
export interface Signer { readonly name: string; sign(s: PreparedSubmission): Promise<PreparedSubmission>; }
```

## 24.5 The fourteen worked examples

### 1. Minimal send

```ts
import { createMailer, smtp } from "mailphase";

const mailer = createMailer({ transport: smtp(process.env.MAILPHASE_TRANSPORT!) });

const result = await mailer.send({
  from: "Acme <no-reply@acme.com>",
  to: "dana@example.com",
  subject: "Your receipt",
  text: "Thanks for your order.",
});

if (result.kind !== "accepted") console.error(describeResult(result));
```

### 2. HTML + plain text

```ts
await mailer.send({
  from: "Acme <no-reply@acme.com>",
  to: ["dana@example.com", "Sam Reyes <sam@example.com>"],
  subject: "Your receipt",
  text: "Thanks for your order. View it at https://acme.com/o/812",
  html: "<p>Thanks for your order. <a href='https://acme.com/o/812'>View it</a>.</p>",
});
// structure: multipart/alternative[ text/plain, text/html ]  — ordering enforced by type
```

### 3. Attachment

```ts
await mailer.send({
  from: "billing@acme.com", to: "dana@example.com",
  subject: "Invoice 812", text: "Attached.",
  attachments: [
    { source: { file: "/srv/invoices/812.pdf" }, filename: "Rechnung März 2026.pdf" },
  ],
});
// Content-Disposition: attachment; filename="Rechnung_Marz_2026.pdf"; filename*=UTF-8''Rechnung%20M%C3%A4rz%202026.pdf
```

### 4. Inline image

```ts
import { contentId, cidUrl } from "mailphase";

const logo = contentId.random();
await mailer.send({
  from: "news@acme.com", to: "dana@example.com", subject: "March update",
  text: "Plain-text version.",
  html: `<img src="${cidUrl(logo)}" alt="Acme"><p>Hello!</p>`,
  inline: [{ cid: logo, source: { file: "./logo.png" } }],
});
// multipart/alternative[ text/plain, multipart/related[ text/html, image/png ] ]
```

### 5. Bcc

```ts
const r = await mailer.send({
  from: "hr@acme.com", to: "team@acme.com",
  bcc: ["audit@acme.com", "legal@acme.com"],
  subject: "Policy update", text: "…",
});

r.envelope.forwardPaths;   // ["team@acme.com","audit@acme.com","legal@acme.com"]
// transmitted bytes contain no Bcc header — no option changes this

const archive = (await mailer.prepare({ /* same input */ }));   // for a sent-items record:
const eml = (await serialize(compose(input))).toEml({ projection: "archival" });  // includes Bcc:
```

### 6. Custom envelope sender (bounce address / VERP)

```ts
await mailer.send({
  from: "Acme <no-reply@acme.com>",
  to: "dana@example.com",
  subject: "Newsletter", html: "…",
  envelope: { from: "bounces+u812@mail.acme.com" },     // MAIL FROM; SPF authenticates this
});

// A DSN/bounce sender uses the null reverse-path:
await mailer.send({ …, envelope: { from: null } });     // MAIL FROM:<>
```

### 7. SMTP with authentication and explicit TLS

```ts
const transport = smtp({
  host: "smtp.acme.com", port: 587,
  tls: "required",                       // STARTTLS; failure is fatal
  auth: { user: process.env.SMTP_USER!, pass: process.env.SMTP_PASS! },
  pool: { maxConnections: 5, maxMessages: 100 },
  timeouts: "responsive",
});
const mailer = createMailer({ transport });
// … and on shutdown:
await mailer.close();
```

XOAUTH2 for Microsoft 365 or Google Workspace:

```ts
auth: { type: "xoauth2", user: "svc@acme.com", getToken: () => tokenStore.fresh() }
```

### 8. Provider transport

```ts
import { resend } from "@mailphase/resend";

const mailer = createMailer({ transport: resend({ apiKey: process.env.RESEND_API_KEY! }) });

const r = await mailer.send({ from: "…", to: "…", subject: "…", html: "…",
                              idempotencyKey: `order-812-receipt` });
r.transport;            // { name: "resend", id: "3f1c…" }
r.recipients[0].status; // "accepted" — reflecting the request-level result, not invented per recipient
```

### 9. Deterministic serialization

```ts
import { compose, serialize } from "@mailphase/message";
import { deterministicContext } from "@mailphase/testing";

const ctx = deterministicContext({ at: "2026-01-01T00:00:00Z", domain: "acme.com" });
const a = await serialize(compose(input), ctx);
const b = await serialize(compose(input), ctx);
assert.deepEqual(a.bytesSync, b.bytesSync);        // byte-identical, on any platform
await expectGolden(a, "fixtures/receipt.eml");
```

### 10. Partial recipient acceptance

```ts
const r = await mailer.send({ from: "ops@acme.com",
  to: ["a@example.com", "gone@example.com", "full@example.com"],
  subject: "Deploy complete", text: "…" });

if (r.kind === "partiallyAccepted") {
  r.accepted;                       // ["a@example.com"]
  r.rejected;                       // [{ mailbox: "gone@example.com", code: 550, enhancedStatus: "5.1.1", … }]
  r.deferred;                       // [{ mailbox: "full@example.com", code: 452, enhancedStatus: "4.2.2", … }]
  r.retry.recipients;               // ["full@example.com"]   ← only the deferred set
  r.retry.action;                   // "retry"
}
```

With `policy: { recipients: "allOrNothing" }` the same call returns `notSent` and transmits nothing.

### 11. CompletionUnknown

```ts
const r = await mailer.send(input);     // resolves; never rejects

switch (r.kind) {
  case "accepted":
  case "partiallyAccepted":
    await markSent(r.messageId); break;

  case "notSent":
    if (r.retry.action === "retry") throw new RetryableSendError(r);
    await markPermanentFailure(r.toJSON()); break;

  case "completionUnknown":
    // r.retry.action === "retryMayDuplicate"
    await quarantine(r.toJSON());       // human or policy decision — never an automatic retry
    logger.warn(describeResult(r));
    break;
}
```

### 12. Testing

```ts
import { memoryTransport, scriptedTransport, deterministicContext } from "@mailphase/testing";

test("welcome mail nests MIME correctly and hides Bcc", async () => {
  const t = memoryTransport();
  const mailer = createMailer({ transport: t, context: deterministicContext({ at: T0, domain: "acme.com" }) });

  await sendWelcome(mailer, user);

  const sent = t.sent[0];
  expect(sent.structure.contentType).toBe("multipart/alternative");
  expect(sent.envelope.forwardPaths).toContain("audit@acme.com");
  expect(sent.text).not.toContain("Bcc:");
  await expectGolden(sent, "fixtures/welcome.eml");
});

test("the queue does not blind-retry an ambiguous send", async () => {
  const t = scriptedTransport([{ result: "completionUnknown" }]);
  const outcome = await runJob(createMailer({ transport: t }), input);
  expect(outcome).toBe("quarantined");
  expect(t.sent).toHaveLength(1);
});
```

### 13. Custom headers

```ts
await mailer.send({
  from: "news@acme.com", to: "dana@example.com", subject: "March update", html: "…",
  headers: { "X-Campaign-Id": "spring-2026", "X-PM-Message-Stream": "broadcast" },
  list: { unsubscribe: { url: "https://acme.com/u/812", mailto: "u@acme.com", oneClick: true },
          id: "news.acme.com" },
  priority: "low",
});

// headers: { Bcc: "…" }        → throws ReservedHeaderError
// headers: { "X-A": "a\r\nB: b" } → throws HeaderInjectionError
```

### 14. Advanced MIME: a calendar invitation

```ts
await mailer.send({
  from: "calendar@acme.com", to: "dana@example.com",
  subject: "Invitation: Design review",
  text: "Design review, Tue 10:00. Details attached.",
  html: "<p>Design review, Tue 10:00.</p>",
  calendar: { method: "REQUEST", content: icsText, filename: "design-review.ics" },
});
// multipart/mixed[ multipart/alternative[ text/plain, text/html, text/calendar; method=REQUEST ],
//                  application/ics attachment ]
```

---

# 25. CLI Decision and Command Catalog

## 25.1 The decision: **yes, a CLI ships — four commands, no more**

Frozen. **[I]** The justification is not "libraries usually have one". Each retained command answers a question that the library cannot answer for a user who is not currently writing code:

- *"Is my SMTP configuration actually right?"* — the corpus ranks provider quirks and TLS/port confusion at 16 and 12 on severity × recurrence, and this is the question behind both. Answering it without sending mail, from a deploy script, is real value.
- *"What bytes does this produce?"* — the debugging question that currently requires writing a program.
- *"What does this job record mean?"* — asked at 03:00 by someone who did not write the sending code.

Commands considered and **rejected**: `compose` (interactive; a form is a worse editor than an editor), `inspect` (requires a parser; post-v1), `validate` (subsumed by `render --check`), `test` (the test framework's job), `serve` (Mailpit exists and is better).

## 25.2 Catalog

| Command | Purpose | V1/Future | Input | Output | Exit semantics |
|---|---|:--:|---|---|---|
| `mailphase capabilities <dsn>` | Connect, `EHLO`, report extensions + effective TLS + auth mechanisms. **Sends no mail.** | **V1** | DSN argument or `MAILPHASE_TRANSPORT` | Human table, or `--json` `TransportCapabilities` + advertised list + `TlsState` | `0` reachable · `1` usage/config · `3` transient · `2` permanent |
| `mailphase render [file]` | Compose + serialize a message spec to `.eml` on stdout; `--check` prints warnings and the MIME tree without bytes | **V1** | JSON `MessageInput` on stdin or a path | `.eml` bytes on stdout; tree/warnings on stderr; `--json` emits `{structure, warnings, requires, size}` | `0` ok · `1` usage · `2` invalid message (with error `code`) |
| `mailphase send [file]` | Compose, serialize, submit; print the `SendRecord` | **V1** | JSON `MessageInput` or `--eml <path>` | `--json` `SendRecord` on stdout; human summary on stderr | `0` accepted · `4` partiallyAccepted · `2` notSent permanent · `3` notSent transient · `5` completionUnknown · `1` usage/config |
| `mailphase explain [file]` | Turn a `SendRecord` into prose: what happened, what it means, what to do | **V1** | `SendRecord` JSON on stdin or a path | Human explanation; `--json` echoes with an added `guidance` string | `0` always (it is a reader) · `1` unparseable input |
| `mailphase inspect <eml>` | Parse and explain an existing message | Future | requires the parser | | |
| `mailphase verify <eml>` | Verify DKIM/SPF/DMARC alignment | Future | requires verification | | |
| `mailphase lint <eml \| spec>` | Bulk-sender conformance (SPF/DKIM/DMARC alignment, RFC 8058 one-click) | Future | | | |

## 25.3 Frozen conventions for every command

- **Machine output is `--json`, always on stdout, always one JSON document, never interleaved with human text.** Human-readable output goes to stderr so that `mailphase send --json | jq` is safe.
- **stdin is the default input** when no path is given and stdin is not a TTY.
- **Exit codes are the §25.2 table and are a compatibility surface.** They are chosen so a deploy script can branch: `0` success, `1` "you configured it wrong", `2` "it will never work", `3` "try later", `4` "some recipients", `5` "nobody knows".
- **Credentials never appear in `argv`.** There is no `--password`. Credentials come from the DSN in `MAILPHASE_TRANSPORT`, from `--transport-env NAME`, or from an interactive prompt when stdin is a TTY. `--help` says so.
- `--transcript redacted` prints the redacted protocol transcript to stderr. There is no flag that prints credentials.
- `--timeouts`, `--tls`, `--insecure-skip-verify` mirror the library options; `--insecure-skip-verify` prints a warning line to stderr every time.
- The CLI is `mailphase`'s `bin`, so `npx mailphase capabilities smtp://…` works with no install.

## 25.4 `capabilities` — the flagship

```console
$ npx mailphase capabilities smtp://relay.acme.com:587
relay.acme.com:587
  TLS         STARTTLS · TLSv1.3 · verified ✓ · CN=relay.acme.com
  AUTH        PLAIN, LOGIN, XOAUTH2
  Extensions  PIPELINING 8BITMIME SMTPUTF8 SIZE=52428800 ENHANCEDSTATUSCODES DSN
  Mailphase   rawMime ✓ · customEnvelope ✓ · bccWithoutHeader ✓ · perRecipientResults atSubmission
              idempotencyKeys ✗ · dsn ✓ · smtpUtf8 ✓
  Round trip  84 ms
```

## 25.5 `explain` — the 03:00 command

```console
$ mailphase explain < job-4711.json
completionUnknown — the message was fully transmitted and the server did not reply
before the 600s timeout. It may or may not have been accepted.

  Message-ID   0192f3c1-…@acme.com   (stable; reuse it if you retry)
  Transport    smtp · relay.acme.com:587 · TLSv1.3 verified
  Phase        endOfData, 600.0s after the terminating dot
  At risk      2 recipients (hashed: 9f2c…, 41ab…)

Guidance: retrying will deliver a second copy if the server did accept it. This
transport does not support idempotency keys. A receiver that deduplicates by
Message-ID will suppress the copy; most do not. Do not retry automatically.
```

---

# 26. Configuration and Environment UX

## 26.1 The decision, frozen

**Code-first, with a DSN for transports and environment variables for credentials. No configuration file format is invented, in v1 or later** (§29).

**[I]** Symfony's DSN is the one configuration idea in the corpus that demonstrably solved a real deployment problem (per-environment transport selection) and was widely copied. A bespoke `mailphase.config.yaml` would add a parser, a schema, a merge order and a discovery rule — four new failure modes — for a problem twelve lines of TypeScript already solve.

## 26.2 The DSN grammar, frozen

```
smtp://[user[:pass]@]host[:port][?param=value&…]
smtps://[user[:pass]@]host[:port][?…]           # implicit TLS, default port 465
resend://:API_KEY@                              # provider adapters register their own scheme
```

| Parameter | Values | Default |
|---|---|---|
| `tls` | `implicit` `required` `opportunistic` `disabled` | by scheme |
| `allowInsecure` | `true` `false` | `false` |
| `insecureSkipVerify` | `true` `false` | `false` |
| `auth` | `auto` `plain` `login` `xoauth2` | `auto` |
| `timeouts` | `responsive` `rfc` | `responsive` |
| `pool` | `false` or an integer (max connections) | `false` |
| `poolMaxMessages` | integer | `100` |
| `transcript` | `off` `redacted` | `off` |
| `localName` | hostname for `EHLO` | OS hostname |
| `recipients` | `bestEffort` `allOrNothing` | `bestEffort` |

`smtp("smtp://user:pass@host:587?pool=5&recipients=allOrNothing")` and the options object are exactly equivalent; the DSN parser produces `SmtpOptions` and nothing else. An unknown parameter is a **`ConfigurationError`**, never ignored.

## 26.3 Environment variables, frozen

| Variable | Meaning |
|---|---|
| `MAILPHASE_TRANSPORT` | the DSN; the default for the library's `smtp()` when called with no argument and for every CLI command |
| `MAILPHASE_FROM` | default `from` for the CLI |
| `MAILPHASE_TRANSCRIPT` | `off` \| `redacted` |
| `MAILPHASE_LOG_RECIPIENTS` | `true` opts into plaintext addresses in events (§21.4) |
| `MAILPHASE_UPDATE_GOLDEN` | `1` rewrites golden files in `@mailphase/testing` |

No other environment variable is read, ever. **[I]** An exhaustive, short list is itself a security property: there is no environment variable that changes TLS behaviour, because a deployment should not be able to weaken transport security without a code change.

## 26.4 The canonical service setup

```ts
// mailer.ts — the one long-lived object
import { createMailer, smtp } from "mailphase";
import { dkim } from "@mailphase/dkim";

export const mailer = createMailer({
  transport: smtp(process.env.MAILPHASE_TRANSPORT ?? "smtp://localhost:1025?tls=disabled"),
  defaults: { from: "Acme <no-reply@acme.com>" },
  signer: process.env.DKIM_KEY
    ? dkim({ domain: "acme.com", selector: "s1", privateKey: process.env.DKIM_KEY })
    : undefined,
  observer: { onEvent: (e) => log.debug(e) },
});

process.on("beforeExit", () => mailer.close());
```

---

# 27. Canonical Terminology

Frozen. These words appear in the API, the docs, the CLI and the error messages, and nowhere is a synonym used.

| Term | Means | Never called |
|---|---|---|
| **Message** | the immutable composed semantic message | "mail", "email object", "MimeMessage" |
| **MessageInput** | the plain object a caller passes to `compose`/`send` | "options", "mailOptions" |
| **SerializedMessage** | bytes + structure + requirements, produced once | "raw", "rendered" |
| **PreparedSubmission** | serialized bytes + envelope + requirements, ready for a transport | "job", "payload" |
| **Envelope** | reverse path + forward paths — the SMTP-level addressing | "recipients", "smtp options" |
| **HeaderMailbox / EnvelopeMailbox** | an address in a header / an address in a command | "address" for both |
| **Transport** | the thing that submits a `PreparedSubmission` | "transporter", "mailer", "sender", "client" |
| **Mailer** | the configured facade that composes, serializes, signs and submits | "client", "service" |
| **SendResult** | the total outcome value | "info", "response", "status" |
| **RecipientOutcome** | one recipient's status within a result | "rejection", "error" |
| **CompletionUnknown** | the post-dot silence state | "timeout", "failure", "error" |
| **RetryGuidance** | the machine-readable advice attached to every result | "retry policy" (Mailphase has no policy — it has advice) |
| **Capability** | something a transport can or cannot do | "feature", "support" |
| **acceptedForDelivery** | what an accepted result means | **"delivered"** — banned in code, docs, and CLI output |

**"Mailphase" itself** is retained. **[I]** It names the product's distinguishing idea — that sending mail has *phases* with different epistemic status, and that the boundary between them is where the truth lives. The name is already in use across three repositories, and no evidence in this phase argues for a change.

---

# 28. Exact v1 Feature List

## 28.1 MUST SHIP

**`@mailphase/message`**

1. `compose()` with the §5.2 field set, §5.3 normalization, §5.4 warnings.
2. The four address types, the §6.2 grammar, the narrow string reader, IDNA handling, SMTPUTF8 requirement detection.
3. Typed custom headers, the reserved-name list, structured `List-*`, `priority`, `autoSubmitted`. **No raw-header hatch.**
4. The §7.2 MIME derivation table including calendar parts and empty-level collapse; `structure` reporting.
5. Attachments and inline resources with replayable `Source` factories, `ContentId` branding, `cidUrl()`, the §8.4 filename policy with all three profiles, the frozen media-type table.
6. `serialize()` with the §9.1 context, the §9.2 determinism claim, `sevenBitSafe` default, canonical header order, correct encoded-word chunking, correct folding.
7. `toEml()` with the two projections.
8. `Envelope`, `deriveEnvelope()`, overrides, null reverse-path, DSN parameters.
9. `PreparedSubmission` and `StructuredProjection`.
10. The complete result vocabulary as **types**: `SendResult`, `RecipientOutcome`, `RetryGuidance`, `Diagnostics`, `Reason`, `Phase`, `Capability`, `TransportCapabilities`, `Transport`.
11. `assertAccepted`, `describeResult`, `isRetryable`, `toJSON`.
12. The error hierarchy with stable `code` values.
13. **Zero runtime dependencies. ESM + CJS. Node, Deno, Bun, Workers, browser.**

**`@mailphase/smtp`**

14. Full client: connect, greeting, EHLO, STARTTLS, AUTH (PLAIN/LOGIN/XOAUTH2 + pluggable), MAIL, RCPT, DATA, content, dot, QUIT, RSET.
15. §14.1 TLS defaults, cert verification, pinning, `TlsState` on every result.
16. §14.3 extension handling: PIPELINING with full reply checking, SIZE, SMTPUTF8, 8BITMIME, DSN, enhanced status codes.
17. §14.6 per-phase timeouts, both profiles, the 600 s post-dot floor and its warning.
18. §14.5 pooling with anomaly-discard.
19. The complete §18.3 mapping to results and retry guidance, including `completionUnknown`.
20. Redacted transcripts; credential redaction inside the SASL machine.
21. `probe()`.

**`@mailphase/dkim`** — 22. relaxed/relaxed, rsa-sha256, ed25519-sha256, multi-key, the §10.3 default `h=` list, streaming body hash.

**`@mailphase/testing`** — 23. `memoryTransport` (bytes **and** structure), `scriptedTransport` (every variant and reason), `fakeSmtpServer` (including `dataTermination: "silence"`), `deterministicContext`, `expectGolden`, `diffEml`, `assertConformingTransport`, `mailpit()` helper.

**`@mailphase/resend`** — 24. The reference adapter: honest capabilities, structured projection, signing-conflict refusal, idempotency support, `transportOptions` typing.

**`@mailphase/conformance`** — 25. The 70 cases of §23.2 as JSON + goldens.

**`mailphase`** — 26. `createMailer`, re-exports, and the four CLI commands of §25.2 with the frozen exit codes.

**Documentation** — 27. Getting started; the migration guide of §31; a "what a result means" page; a queue-integration page with BullMQ code and Celery/Sidekiq recipes; the capability tables; the security model; the determinism and output-stability policy.

## 28.2 MAY SHIP in v1 (if they cost nothing and delay nothing)

- `@mailphase/ses` and `@mailphase/postmark` (capability tables pre-written in §19.5).
- A `sendmail`-binary transport — **only** with `--` argument termination and no shell **[E: the six-times-rediscovered injection]**.
- `@mailphase/otel`.
- `parseMailboxList` tolerance for a small set of additional legacy input shapes, behind a policy flag.

## 28.3 WILL NOT SHIP in v1

MIME parsing · bounce/DSN ingestion · IMAP/POP/inbound anything · templating or HTML frameworks · CSS inlining · queue or retry execution · scheduling · DKIM **verification** · SPF/DMARC evaluation · deliverability scoring · a webhook server · a config-file format · a raw-header hatch · arbitrary explicit MIME trees · general `alternatives` lists · AMP parts · BDAT/CHUNKING · automatic recipient splitting · per-recipient Bcc copies · HTML sanitization · attachment safety filtering · remote URL fetching · a second language.

---

# 29. Permanent Non-Goals

Distinguished from §30 by being **excluded on principle, not on sequencing**. Each has a reason that will not change with adoption.

| Non-goal | Why, permanently |
|---|---|
| **Delivery guarantees / "exactly once"** | **[N]** Custody transfers at the final 250; **[N]** RFC 1047's race is unclosable. Claiming otherwise would be false. |
| **Deliverability / inbox placement** | Receiver-defined and unobservable by a sender. Google's rules make success a Postmaster Tools spam-rate figure **[E]**; nothing in a library moves it. |
| **Retry execution, queueing, scheduling, workflow** | Every ecosystem has an owner; a competing loop fights it for state (§18.1). |
| **Being an MTA, a mail server, or a hosted service** | Crossing that line is what turned every prior "explicit outcomes" project into a server (§12.3 of the corpus). Mailphase is a library. |
| **HTML sanitization** | A sanitizer is a parser, and the corpus's central security finding is that new parsers create new differentials. Type-separating text and HTML and refusing to interpret either is safer. |
| **Attachment safety filtering** | An attacker uses their own client; blocking extensions in a *sending* library protects nobody and breaks legitimate senders. |
| **Fetching remote URLs** | An SSRF surface reachable from message data (§8.5). |
| **A raw-header or raw-MIME hatch** | It is the second path around every control (§6.4). This is the one that will be asked for most; it is frozen hardest. |
| **A configuration file format** | Four new failure modes for a problem twelve lines of code solve (§26.1). |
| **Templating / HTML email frameworks** | Owned by funded incumbents (MJML→Sinch, react-email→Resend) **[E]**. Mailphase consumes their output. |
| **`X-Mailer` or any unrequested identifying header** | The hidden-defaults failure, ranked 3rd in the pain corpus. |

---

# 30. Allowed Future Scope

Post-v1, permitted, and ordered by evidential support. Each carries the gate that opens it.

| # | Scope | Gate |
|---:|---|---|
| 1 | **MIME parsing** (`@mailphase/parse`) — round-trip guarantees, `.eml` resend, `mailphase inspect` | v1 corpus green and stable for two quarters; the largest single scope increase in the category and the one the graveyard most supports deferring |
| 2 | **Bounce/DSN ingestion and correlation** — the honest "did it arrive", built on parsing, correlating to the shipped Message-ID **[N: RFC 3461]** | requires #1 |
| 3 | **More provider adapters** | user pull, one at a time, each with a published capability table |
| 4 | **A second language** | the three conditions of §3.5 |
| 5 | **`@mailphase/otel`** | trivial; slipped to post-v1 only to protect the v1 date |
| 6 | **RFC 8058 / bulk-sender conformance linting** (`mailphase lint`) | validated by nothing in the corpus today; clear demand |
| 7 | **General `alternatives` list and AMP parts** | verified evidence of AMP part ordering from a primary source |
| 8 | **BDAT/CHUNKING** **[N: RFC 3030]** | a user who can measure the benefit |
| 9 | **`split()` helper** for `452`-driven recipient batching | demand after v1's manual path proves annoying |
| 10 | **DKIM verification, SPF/DMARC evaluation** | only as a separate product with a separate name; never inside the sending path |
| 11 | **Per-recipient Bcc copies (RFC 5322 strategy 2)** | evidence of real demand, which the corpus does not contain |

---

# 31. Migration from the Incumbent

## 31.1 The mapping table (Nodemailer → Mailphase)

| Nodemailer | Mailphase | Notes |
|---|---|---|
| `nodemailer.createTransport(opts)` | `createMailer({ transport: smtp(opts) })` | the Mailer is the long-lived object |
| `transporter.sendMail(msg)` | `mailer.send(msg)` | **returns** instead of throwing on transport outcomes |
| `info.accepted` / `info.rejected` | `result.recipients`, `result.accepted`, `result.rejected`, `result.deferred` | shape is identical across transports |
| `info.messageId` | `result.messageId` (+ `messageIdAsSent`) | stable, minted at compose |
| `info.response` | `result.diagnostics.text` (+ `.code`, `.enhancedStatus`) | the code survives |
| `err.code === "EENVELOPE"` | `result.kind === "notSent" && result.reason === "allRecipientsRejected"` | no longer an exception |
| `from`, `to`, `cc`, `bcc`, `subject`, `text`, `html` | identical | |
| `attachments: [{ filename, content, path, cid }]` | `attachments: [{ filename, source: { bytes \| file \| stream } }]`, `inline: [{ cid, source }]` | inline is a separate array with a required `cid` |
| `attachments[].path: "https://…"` | **no equivalent** | fetch it yourself (§8.5) |
| `alternatives: [...]` | `calendar` only in v1 | general list is post-v1 |
| `raw`, `attachments[].raw` | **no equivalent, permanently** | §6.4 |
| `envelope: { from, to }` | `envelope: { from, to }` | **does not merge cc/bcc**; replaces |
| `messageId`, `date` | identical | |
| `headers` | identical, minus the reserved names | |
| `list: { unsubscribe }` | `list: { unsubscribe: { url, mailto, oneClick } }` | RFC 8058 enforced |
| `priority` | identical | frozen emitted triple |
| `dkim: {...}` on the transport | `signer: dkim({...})` on the Mailer | signing moves before submission by construction |
| `pool`, `maxConnections`, `maxMessages` | `pool: { maxConnections, maxMessages }` | off by default |
| `secure: true` | `tls: "implicit"` (or `smtps://`) | |
| `requireTLS: true` | `tls: "required"` — **and this is the default for `smtp://`** | |
| `tls: { rejectUnauthorized: false }` | `insecureSkipVerify: true` | ugly on purpose; `pinnedCertificates` is offered first |
| `connectionTimeout`, `greetingTimeout`, `socketTimeout` | `timeouts: "responsive" \| "rfc" \| { [phase]: ms }` | per phase |
| `logger`, `debug` | `observer`, `transcript: "redacted"` | **no mode logs credentials** |
| `xMailer` | **no equivalent** | set it via `headers` if you want it |
| `jsonTransport`, `streamTransport` | `memoryTransport()` | gives bytes **and** structure |
| Ethereal (`createTestAccount`) | `fakeSmtpServer()` / `mailpit()` | hermetic and offline by default |
| `@types/nodemailer` | **not needed** | types are first-party |

## 31.2 Side-by-side

```ts
// Nodemailer
const t = nodemailer.createTransport({ host, port: 587, secure: false, requireTLS: true, auth });
try {
  const info = await t.sendMail({ from, to, subject, text, html });
  if (info.rejected.length) log.warn("some rejected", info.rejected);
} catch (err) {
  if (err.code === "EENVELOPE") { /* all rejected */ }
  throw err;                                    // ← retries an ambiguous send
}

// Mailphase
const mailer = createMailer({ transport: smtp({ host, port: 587, tls: "required", auth }) });
const r = await mailer.send({ from, to, subject, text, html });
switch (r.retry.action) {
  case "doNotRetry":        return r.kind;
  case "retry":             throw new RetryableSendError(r);
  case "retryMayDuplicate": return quarantine(r.toJSON());   // ← the bug above, now unwritable
}
```

## 31.3 Easy migrations

Object-literal message fields, SMTP configuration, attachments from bytes or a file path, inline images (with the `cid` moved into an `inline` array), custom headers, DKIM, pooling, priority, `List-*`.

## 31.4 Behaviour-changing migrations — documented, each with a reason

1. **`send()` no longer throws for transport outcomes.** Existing `try/catch` retry wrappers must move to `result.retry.action`. This is the point of the product; the migration guide leads with it.
2. **Envelope sender defaults to `sender ?? from`, not `from`.** Affects anyone who sets a `Sender:` header **[N: RFC 6409]**.
3. **`envelope.to` replaces rather than merges cc/bcc.**
4. **`smtp://` requires STARTTLS by default.** A relay that does not offer it now fails instead of sending in cleartext.
5. **Certificate verification cannot be disabled by a nested option object**; it needs `insecureSkipVerify: true`.
6. **No `X-Mailer` header is emitted.**
7. **No plain-text part is generated from HTML** — a warning is emitted instead.
8. **Non-ASCII filenames emit both `filename` and `filename*`** by default (§8.4).
9. **Pooling is off by default.**
10. **Bcc cannot be set through `headers`** — it throws.

## 31.5 Unsafe incumbent behaviours deliberately not reproduced

- `raw` and `attachments[].raw` — a bypass of every serialization guarantee.
- Fetching `path`/`href` HTTP(S) URLs from message data.
- `debug: true` logging the AUTH exchange **[E: no documented redaction]**.
- A result shape that varies by transport.
- `tls: { rejectUnauthorized: false }` as a nested, easily-copied option — it is the dominant published remedy in this ecosystem **[E]**, and Mailphase makes it conspicuous instead.
- Generating the Message-ID at send time rather than at composition.

---

# 32. Product Positioning

## 32.1 The one sentence

> **Mailphase composes email that is correct by construction, serializes it to bytes you can reproduce exactly, and tells you what the server actually did with it — including when it cannot know.**

## 32.2 The three supporting claims, and what backs each

| Claim | Backing |
|---|---|
| *"Header and command injection are not possible."* | A total encoder with an emission-time invariant and no raw path (§6.3, §6.4). Falsifiable by the `inj.` corpus category. |
| *"The same message serializes to the same bytes."* | §9.2's stated claim, §9.6's stability policy, the `dkim.` and `bnd.` corpus categories. |
| *"A send result can never be mistaken for delivery, and an ambiguous send can never be silently retried."* | The four-variant total result, `acceptedForDelivery` naming, outcomes-as-values (§17.1). |

## 32.3 What Mailphase must never claim

Frozen, and enforced in docs review:

- **"Guaranteed delivery"**, "reliable delivery", "never lose an email" — **[N]** custody transfers at the 250.
- **"Exactly once"** — **[N]** RFC 1047. Mailphase's honest claim is *"at-least-once, with the ambiguity named."*
- **"Deliverability"** improvements, inbox placement, spam-score reduction.
- **"RFC-perfect"** or "fully RFC 5322 compliant" — Mailphase deliberately accepts **less** than RFC 5322 (§6.2) and, in the default filename profile, emits a compatibility fallback. Both are documented positions, not conformance claims.
- **"Renders inline in every client"** — **[N]** RFC 2183 makes disposition advisory.
- **"Works with every mail client"** — the corpus is a catalogue of why nothing does.
- **"Replaces Nodemailer"** as a first line — it is a different trade, and the migration guide says exactly what changes.

---

# 33. The Strongest Falsification Case, and the Answer

## 33.1 Steelman

> **The incumbents are excellent and free.** Nodemailer has one open issue at 17.6k stars and is MIT-0. MimeKit and MailKit have 12 and 9 open issues against 570M downloads. These are among the best-maintained libraries in any category, and their maintainers already made the modularity choice Mailphase markets as insight — deliberately, as a stated position.
>
> **Superior libraries in this category fail economically.** The graveyard holds a Rust library that stated this exact thesis, shipped it, ran it in production at its sponsor, and whose repository now 404s. It lost funding, not an argument. MJML belongs to Sinch; react-email belongs to Resend; the best MIME library in the world is supported by seventeen people paying five to ten dollars a month. The money in email funds the funnel, not the runtime.
>
> **Typed results may not drive adoption.** Upyo already ships discriminated-union send results, cross-runtime, with pool, retry, mock and OpenTelemetry packages, and has 18,928 downloads a month against Nodemailer's 84 million — a ratio of 1:4,460. The idea has been tested in market and the market did not move.
>
> **Deterministic MIME has no measured demand.** The pain corpus found *no complaint corpus at all* for it, across four search formulations. It is a solution the author finds elegant.
>
> **Structural safety is invisible.** Users cannot see a vulnerability that did not happen. The 2026 Nodemailer advisories were patched in days and nobody switched libraries over them.
>
> **Provider APIs are eating the interesting part.** What HTTP APIs actually won is *observability* — Postmark's own documentation lists immediate success/error, synchronous bounce notification, batch and retry-friendliness as its advantages. Those are exactly Mailphase's differentiators, and a provider can answer "did it arrive?" with an event stream while a library structurally cannot.
>
> **Standalone MIME may already be solved.** The 751M and 310M install figures that justify the message-first topology are for `symfony/mime` and MimeKit — two mature, free, well-maintained libraries that already serve that market. A third entrant in a solved niche is not an opportunity.
>
> **One language never becomes category-defining.** The category is seven ecosystems; a TypeScript-only library is a Node library, and Node already has one everyone uses.

## 33.2 The answer, point by point

**On incumbent excellence.** Accepted, and it changed the plan: Mailphase does not claim the incumbents are bad. It claims one specific thing is structurally wrong in all of them — per-field validation — and that claim is not rhetorical. **[E]** Nodemailer shipped **three** advisories of exactly that shape in 2026, in a library with one open issue and an excellent maintainer. That is the proof that the defect is architectural rather than a quality problem: excellence does not fix it, because the failure mode is *forgetting a field*, and no amount of care makes a coverage problem monotone. A total encoder does.

**On economics.** This is the strongest point and it is not fully answerable; it is *scoped for*. The response is structural: (a) the message package has zero dependencies and can be maintained by one person indefinitely; (b) the conformance corpus is data, so knowledge survives maintainer turnover in a way code review does not; (c) v1 excludes the parser, which is where the unbounded adversarial cost lives. **[E]** Every graveyard entry had broader scope than §28.1, and none died of the narrow part. Mailphase should be built as a maintainer project with a fundable adjacency, not as a startup — §36 records that the sustainability model must be chosen before the repository is created, because it is the variable that most reliably predicted death in the corpus.

**On Upyo.** Upyo is real evidence and it is not dismissed. But three differences are material: it offers typed results **without** the MIME half (no parsing *or* composition depth), so a user gains a result type and loses nothing they had — a weak trade; it has no migration story from Nodemailer; and it has no distribution beyond its README. Mailphase's bet is that a typed result is not by itself a reason to switch, and that *correct MIME + first-party types + a truthful result + a testing kit* is. That bet is falsifiable, and §18.5 of this document plus §3.5's gate make it falsifiable **on a schedule**.

**On determinism.** Conceded, and demoted accordingly. §16.22 of the corpus recommended treating it as internal, and this document does: determinism is justified as a **DKIM and retry-correctness property** and as the thing that makes the conformance corpus possible. It appears in §32.2 as a supporting claim, never as the headline. If it turns out to sell, that is upside not counted on.

**On invisibility.** Partly conceded. The mitigation is that the safety story is told through a *visible* artifact: the corpus's `inj.` category is a public, runnable list of five inputs that must throw, and the docs show what other libraries do with them. Invisible safety plus a visible test is materially more persuasive than invisible safety alone.

**On providers winning observability.** Conceded and scoped for: Mailphase does not compete on "did it arrive?" and never claims to (§32.3). It competes on the layer the provider does not own — *what you sent* and *what the submission actually returned*. And the population that uses provider APIs still composes MIME, still needs `filename*`, still needs Bcc to not leak, and increasingly runs both an SMTP path and an API path in different environments — which is exactly what the capability model serves.

**On standalone MIME being solved.** In PHP and .NET, yes — which is precisely why Mailphase is not being built there. In TypeScript it is **not** solved: the compose-only options are `mimetext` (1.8M/week, 120 stars, no transport, no envelope model, no result type) and Nodemailer's internal `mailcomposer`. The 751M/310M figures are cited as evidence that *the demand shape exists*, not that the niche is empty in this ecosystem.

**On one language.** Accepted as a real limitation, and it is why §3.5 exists as a dated, measurable gate rather than an aspiration, and why the conformance corpus is data rather than code. **[E]** Every successful library in the corpus is single-language and usually single-maintainer; every cross-language ambition in the graveyard is dead. Building for seven ecosystems first is the failure mode, not the goal.

## 33.3 What would actually falsify Mailphase after v1

Stated in advance so the project can be honest with itself:

1. `@mailphase/message` below 250,000 downloads/month at six months (§3.5) — the standalone-MIME thesis failed.
2. Fewer than five external conformance cases contributed in a year — nobody is depending on the byte-level behaviour.
3. More than two requests per quarter for a raw-header hatch from serious users — the safety model is too strict for real work.
4. Any user-visible incident traced to `bestEffort` partial acceptance — the default is wrong.
5. A Nodemailer release that adds first-party types and a total result — the wedge closes, and Mailphase should say so publicly rather than compete on smaller ground.

---

# 34. Final Opportunity Assessment

Research I scored the category at a mean of 6.3/10. This phase re-scores the **frozen product**, which is a different and narrower thing.

| # | Dimension | R-I | Now | Why it moved |
|---:|---|:--:|:--:|---|
| 1 | Inherited market | 9 | **8** | Unchanged in size; discounted for choosing one ecosystem |
| 2 | Pain severity × recurrence | 7 | **7** | Unchanged |
| 3 | Fragmentation | 8 | **8** | Unchanged |
| 4 | Successor gap | 6 | **7** | The 2026 advisory record and the measured typing gap are sharper than Research I credited |
| 5 | Migration feasibility | 5 | **7** | A concrete, tested mapping table now exists (§31); the incumbent's shape is directly preservable |
| 6 | Production v1 in six months | 4 | **7** | Scope is now bounded and enumerated (§28); parsing, a second language and adapter breadth are out |
| 7 | Security/correctness differentiation | 8 | **9** | The emission-time invariant is now specified and falsifiable via the corpus |
| 8 | Observability differentiation | 7 | **7** | Unchanged |
| 9 | Multilingual feasibility | 4 | **6** | The corpus-as-data mechanism makes language two tractable without making it a v1 cost |
| 10 | Category recognition | 5 | **5** | Unchanged and honestly still the weakest score |
| | **Mean** | **6.3** | **7.1** | |

The two dimensions that moved most (#6 and #9) are the two that Research I said were about ambition rather than the problem. Freezing the scope fixed them. #10 did not move, and no amount of doctrine will move it — distribution and writing will, or nothing will.

---

# 35. Final Decision Gate

## **STRONG GO — PRODUCT FROZEN**

The philosophy, user, language, topology, semantics, API, CLI, configuration, testing, conformance criteria, v1 boundary, non-goals and positioning are frozen by this document. Implementation may begin immediately.

The gate was not *HOLD*, and the reason is worth recording: the one named external question that could have justified it — whether current Outlook accepts RFC 2231 `filename*` — was resolved far enough to freeze a policy (§8.4), and the policy chosen is **correct under both possible answers**, so the residual uncertainty no longer touches a product decision. **[NEW]** Microsoft's own June 2020 fix note establishes that Outlook could not parse RFC 2231 continuations before mid-2020 and regressed shortly after; **[N]** RFC 6266 §4.3 supplies the dual-parameter pattern and the precedence rule; the frozen `compat` profile is fully conformant, never emits RFC 2047 in a parameter, and degrades to a readable ASCII name rather than `ATT00001.dat`.

There is no Mailphase Research III for product design.

---

# 36. Remaining Questions

Per the decision standard, this section may contain only repository structure, internal boundaries invisible to the public product, and implementation choices whose alternatives preserve the frozen behaviour exactly. It does.

## 36.1 Repository and workspace structure

1. **One monorepo or seven repositories.** The organization currently has `mailphase/mailphase`, `mailphase/website` and `mailphase/.github`. Whether the seven packages live in one workspace or several repositories is undecided. Constraints the frozen product imposes: the packages release in lockstep on one semver line (§4.2), `@mailphase/message` must build with zero runtime dependencies, and `@mailphase/conformance` must be consumable by a future non-TypeScript implementation without a JavaScript toolchain.
2. **Workspace tooling** — npm/pnpm/yarn workspaces, and whether a task runner is used.
3. **Where the conformance goldens physically live** — inside `@mailphase/conformance`, or in a language-neutral top-level directory that the package re-exports. The second is likely better for §3.5's future, and it is a layout question either way.
4. **Where the CLI source lives** — inside the `mailphase` package or in its own package that `mailphase` depends on. The public contract (`mailphase` ships the `bin`) is frozen; the source location is not.
5. **Documentation site structure** in `mailphase/website`, and whether API reference is generated or hand-written.

## 36.2 Internal boundaries with no public effect

6. Internal module decomposition of the serializer (header writer, MIME builder, encoder) and whether any of it is separately testable as an internal entry point.
7. Whether the SMTP client's state machine is expressed as a class, a generator, or a table — all three satisfy §14 identically.
8. Whether the structured projection is computed eagerly during `serialize()` or lazily on first access by a `rawMime: false` transport.
9. Buffer strategy for streaming attachments: chunk sizes, backpressure handling, and whether base64 encoding is streamed or block-wise.
10. Whether the media-type table is generated from IANA at build time or committed as source (it is frozen *as data* either way, §8.6).

## 36.3 Implementation choices preserving frozen behaviour

11. Test runner (vitest vs `node:test`), build tool, and whether CJS output is generated or hand-authored.
12. The internal representation of `Message` (frozen object vs class with private fields) — the public surface is accessors and `Object.freeze` semantics either way.
13. Whether the encoded-word chunker uses a grapheme-aware or code-point-aware split, provided the §23 `uni.` cases pass identically.
14. Concurrency primitives inside the connection pool.
15. Whether `deterministicContext` derives boundaries from a counter or a seeded PRNG, provided the output is stable and documented.

**Nothing in this section is a product, API, feature, policy, semantic, CLI, user, language, compatibility or UX question.** The research is complete.
