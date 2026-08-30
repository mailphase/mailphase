# Mailphase — Deep Research Report

**Category:** developer-facing email message construction, MIME composition, SMTP submission, and send-lifecycle semantics
**Purpose:** product-definition evidence corpus and falsification exercise. **Not** an implementation plan.
**Compiled:** 2026-08-30
**Primary corpus:** nine primary-source dossiers totalling ~119,000 words and 795 distinct verified URLs, retained alongside this report in `research/dossiers/`.

---

## How to read this document

### Evidence grading

Every load-bearing claim in this report carries one of five markers. The project's standing instruction is to preserve unresolved uncertainty rather than fill gaps with plausible inventions, and this scheme is how that instruction is enforced.

| Mark | Meaning |
|---|---|
| **[N]** | Normative standard text, read from the RFC or registry itself |
| **[D]** | Documented implementation behavior, read from official docs or source |
| **[E]** | Empirical evidence — an issue, advisory, incident, or measured statistic, with a URL and date |
| **[I]** | Inference drawn by this report from the marked material above it |
| **[U]** | Unverified, contested, or retrieved only via a secondary source. **Do not build on these.** |

An unmarked sentence is connective tissue, not a claim.

### Method and its limits

Nine parallel research streams ran against live sources on 2026-08-29/30: standards and history; SMTP outcome semantics; two library-landscape sweeps; a developer pain corpus; a security corpus; provider APIs and SMTP's current position; the fragmented-tooling and graveyard map; and adoption metrics plus MIME edge cases. Each stream wrote a dossier and reported what it could not verify.

Four constraints shaped what the corpus can and cannot support, and they matter for how much weight each section can bear:

1. **Stack Overflow was unreachable** for the entire research window — both `stackoverflow.com` and `api.stackexchange.com` returned proxy 403s, and search suppressed `site:stackoverflow.com` results. The pain corpus is therefore GitHub-, tracker-, and mailing-list-weighted. This is not purely a loss: an issue filed against a named library at a named version is more falsifiable than an anonymous question. But it means themes that live mainly in Q&A (error-taxonomy complaints, envelope-sender confusion) are systematically **under**-represented here, and several are marked WEAK that would likely survive with SO access.
2. **RFC 5321 could not be fetched whole.** At ~234 KB it exceeds the retrieval ceiling; every rendering truncated between §3.9 and §4.2.4. Sections §6.1, §4.5.3.2 prose, and §4.5.4.1 are therefore cited through verified proxies (RFC 2821, RFC 1123, the section titles in the fetched table of contents) rather than from RFC 5321's own body. Where that substitution happened it is marked **[U]** at the point of use.
3. **GitHub comment counts, reaction counts, closed-issue counts, and commit Atom feeds** were largely unavailable (robots and rate limits). Signal strength is therefore expressed as *cluster density* (how many distinct issues on one narrow topic) and *longevity* (how long an issue stayed open) rather than votes. Both are arguably better signals; they are certainly different ones.
4. **No credible market-share data exists for API-sent vs SMTP-sent transactional volume.** Every result was vendor marketing with undisclosed methodology. Download statistics are used throughout as a proxy for *developer adoption*, and they are explicitly **not** a proxy for volume — the largest SMTP senders (enterprise relays, appliances, list servers, MTAs) generate no package downloads at all.

Where the corpus is thin, this report says so rather than reasoning past it. The closing section, *Decisions We Should Not Make Yet*, exists for exactly that purpose.

---

# 1. Executive Conclusion

## 1.1 The thesis, restated precisely

The thesis under test:

> Email sending is an old, universal application primitive whose current libraries often collapse distinct phases — message construction, MIME encoding, connection/session management, recipient acceptance, transport result, retries, and delivery assumptions — into APIs that are deceptively simple but operationally ambiguous. A comprehensive successor may preserve familiar ergonomics while making phases, outcomes, encoding, partial failure, observability, retry safety, and transport uncertainty explicit.

## 1.2 Verdict

**GO WITH REVISED SCOPE.**

The thesis survives falsification, but only after two substantial amendments — one to what Mailphase is *for*, and one to how much of it can exist by v1.

**The diagnosis is correct and better-evidenced than expected.** The corpus found five incompatible models of partial recipient acceptance across five ecosystems; four incompatible send-result types in one language family alone; a duplicate-delivery hazard that Postfix ships a dedicated log string for **[E]**; a security-vulnerability family whose *shape* repeats identically across PHP, Rust, Node, Java, and Symfony over a decade **[E]**; and a Bcc-handling failure that has shipped as a privacy bug in one library and as a delivery bug in another **[E]**. These are not the complaints of confused beginners. They are structural, cross-ecosystem, and replicated.

**But three load-bearing assumptions in the thesis are wrong or unsupported, and the scope must change accordingly:**

**First — "libraries collapse phases" is half right; the deeper problem is that they collapse *outcomes*, and phases are the wrong axis of exposure.** The corpus shows that the SMTP session is not ambiguous at all for fifteen of its sixteen phases. Every explicit reply code, at every phase, is unambiguous: 2yz means it happened, and 4yz and 5yz *both* mean the requested action did not occur **[N: RFC 2821 §4.2.1]**. Exactly one transition is genuinely uncertain — the window after the terminating dot is written and before the final reply is read **[N: RFC 1047; E: Postfix's `timed out while sending end of data -- message may be sent more than once`]**. A product that exposes all seven phases to make one of them honest has paid a large ergonomic price for a small correctness gain. The correct exposure is a **result type that can express the four real states** (not sent / accepted / partially accepted / completion unknown), not a pipeline the caller drives.

**Second — the largest verified market is MIME construction, not sending.** Two independent ecosystems show a standalone-MIME surplus over transport: `symfony/mime` at 751,463,717 installs against `symfony/mailer` at 440,348,961, and MimeKit at 310.1M NuGet downloads against MailKit at 260.4M — and MailKit *depends on* MimeKit, so that ~50M delta is pure standalone consumption **[E, observed 2026-08-30]**. Roughly one in five .NET consumers of the best MIME library in existence wants MIME **without** transport. A product whose center of gravity is "the send call" is aiming at the smaller half of its own category.

**Third — a six-month, three-language, production-grade v1 is not feasible, and the corpus is unusually direct about why.** MIME correctness is not algorithmically hard; it is an *adversarial-input* cost paid over years against a non-conforming installed base. The graveyard section documents the closest prior attempt to this exact thesis — the Rust `mail` crate family from 1aim/dac-gmbh, which described itself as "a modular Rust library for creating, modifying and then encoding mails," ran in production at its sponsor, and is now at v0.7.0 last touched 2020-06-06 with **its GitHub repository returning 404** **[E]**. It did not lose to a competitor and did not announce a technical wall. It lost its sponsor. Every other unified attempt in the graveyard died the same way.

## 1.3 The revised scope, in one paragraph

Mailphase should be **a message-and-outcome library, not a mail client**: a deterministic, correct-by-construction MIME composer that can be consumed entirely on its own, plus a transport layer whose only distinctive claim is that it returns a **total, typed, per-recipient result including an explicit `CompletionUnknown` state and the retry guidance implied by it**. It should ship in **one language first**, with the second language gated on adoption evidence rather than on ambition. It should **not** attempt delivery assurance, deliverability scoring, templating, queueing, or MIME *parsing* in v1 — each is either outside a library's power (the first two), already owned by better-funded incumbents (the third), owned by the job runner in every ecosystem (the fourth), or a doubling of the adversarial-input cost that killed the prior attempts (the fifth).

## 1.4 The four defensible differentiators

Ranked by how well the evidence supports them:

1. **Structural elimination of injection classes at the serializer.** The security corpus found that nearly every header-, envelope-, and command-injection CVE in mainstream mail libraries has one identical shape: *the library validates some fields reaching the serializer and not others, and the vulnerability is in the field nobody enumerated* **[E: PHP `mail()`, Nodemailer GHSA-vvjj-xcjg-gr5g and GHSA-268h-hp4c-crq3, Symfony CVE-2026-45070]**. Jakarta Mail CVE-2025-7962 is decisive: the address contained no CR/LF at validation time — the library *manufactured* them during Unicode-to-ASCII conversion afterwards **[E]**. No boundary validator could catch that. Only a total encoder with an invariant enforced at wire emission can. This is a real, demonstrable, defensible advantage, and it is achievable.
2. **A total send-result type.** In the entire surveyed corpus, exactly one live project — Upyo — treats a send result as a modelled type rather than an exception or a boolean **[E]**. Its adoption is 18,928 downloads/month against Nodemailer's 84,473,143, a ratio of 1:4,460 **[E]**, which is simultaneously proof that the idea is not yet taken and a sober warning about how little the market has rewarded it so far.
3. **Deterministic serialization.** Byte-identical output requires four injectables — clock, Message-ID generator, boundary generator, and line-ending/folding policy. Only Nodemailer exposes all four **[D]**; Symfony Mime is the anti-pattern, generating boundaries inline from a CSPRNG in a private method with no seam **[D]**. This is cheap to build, valuable for testing and for DKIM correctness, and nobody has made it a first-class product claim. It is also, honestly, the differentiator with the **weakest** direct demand evidence — the pain corpus found *no* complaint corpus for it at all.
4. **Honest observability.** Credential leakage through debug logging is the default in half the surveyed ecosystems — lettre's connection layer writes the base64 AUTH payload at DEBUG through an escaper that only handles CR/LF **[D]**; Jakarta's `mail.debug` dumps unredacted to stdout **[D]**; MailKit alone ships `RedactSecrets = true` with per-mechanism secret detectors **[D]**.

## 1.5 The strongest argument against, stated up front

If Mailphase fails, this is the most likely reason, and it is not a technical one.

The five best-maintained incumbents are free, adequate for the 95% case, and maintained by people who have already made the architectural choice Mailphase would market as novel. Andris Reinman ships Nodemailer, mailparser, libmime, smtp-server, mailauth and imapflow as separate packages *on purpose*; Stalwart Labs ships mail-builder, mail-parser, mail-send and mail-auth the same way; Jeffrey Stedfast ships MimeKit and MailKit as a deliberate two-layer split **[E]**. The "unified successor" Mailphase proposes to be is, in three ecosystems, a package family that already exists and whose separation is a stated design position rather than neglect. Meanwhile, Stedfast's sponsors page shows **17 active sponsors at $5–10/month** for libraries with 570M combined downloads **[E]** — the economics of this category are brutal, and the money in email funds the sending *funnel* (MJML is owned by Mailjet/Sinch; react-email is owned by Resend **[E]**), not the runtime.

A superior email library is not, on this evidence, a thing the market pays for. It is a thing the market accepts for free from a maintainer who was going to build it anyway. Any plan for Mailphase that does not confront that fact directly is a plan to join the graveyard documented in §12.

## 1.6 Opportunity scoring

Scored 1–10, where 10 is maximally favourable to proceeding. Justifications are compressed; each traces to the section named.

| # | Dimension | Score | Basis |
|---|---|:--:|---|
| 1 | Inherited market size | **9** | symfony/mime 751M installs; MimeKit 310M; nodemailer 22.3M/week; email is a universal primitive with no substitute (§5) |
| 2 | Pain severity × recurrence | **7** | Six themes score ≥20/25 on severity×recurrence, replicated across 4–6 languages each; but per-developer frequency is low and most sends succeed (§6) |
| 3 | Protocol/API fragmentation | **8** | Five incompatible partial-acceptance models; four send-result types; three provider result-granularity tiers (§8, §12) |
| 4 | Successor gap | **6** | Real gap in outcome modelling and injection-proofing; but .NET, Node and Rust have healthy, well-designed incumbents, and the "unified" gap is deliberately unfilled (§12) |
| 5 | Migration feasibility | **5** | `send(message)` is trivially preservable; but there is no single dominant API shape to imitate, and provider abstractions demonstrably leak (§13) |
| 6 | Production-grade v1 in six months | **4** | Achievable for one language with parsing and receiving excluded; not achievable for three languages, and not achievable at all with a MIME parser in scope (§14, §17) |
| 7 | Security/correctness differentiation | **8** | Five vulnerability classes are structurally eliminable with a total encoder; the evidence for this is the strongest single finding in the corpus (§11) |
| 8 | Observability differentiation | **7** | Typed outcomes, redacted transcripts and spans are a genuine gap; only one live project models results, only one redacts secrets (§7, §11) |
| 9 | Multilingual feasibility | **4** | MIME knowledge does not port; each language is a fresh adversarial corpus; every historical success is single-language and single-maintainer (§14) |
| 10 | Category-recognition likelihood | **5** | "Email library" reads as solved; the teachable story ("your library told you it failed after it succeeded") is crisp, but attention is scarce and incumbents are free (§14) |
| | **Mean** | **6.3** | |

The two scores that drive the *revised scope* rather than the verdict are #6 and #9. Both are about ambition, not about whether the problem is real.

---

# 2. Archetype Reconstruction

## 2.1 The pipeline, with the boundaries drawn where the evidence puts them

```
application intent
   │
   ├─ (A) MESSAGE MODEL ......... addresses, headers, body alternatives, attachments
   │                              — governed by RFC 5322 + MIME
   ├─ (B) SERIALIZATION ......... header folding, encoded-words, boundaries, transfer
   │                              encodings, CRLF, dot-stuffing → an immutable octet stream
   ├─ (C) SIGNING ............... DKIM over the serialized bytes (RFC 6376)
   │                              — must be after (B), must be before (D), once
   ├─ (D) ENVELOPE .............. reverse-path + forward-paths — a *separate object*
   │                              derived from, but not equal to, (A)
   ├─ (E) SESSION ............... connect, EHLO, capabilities, TLS, AUTH
   ├─ (F) TRANSACTION ........... MAIL FROM → RCPT TO ×N → DATA → content → "."
   ├─ (G) TRANSPORT RESULT ...... the final reply, or its absence
   │  ══════════════ the library's authority ends here ══════════════
   ├─ (H) QUEUEING .............. the receiving MTA's queue, retries, expiry (days)
   ├─ (I) DELIVERY .............. or non-delivery, asynchronously
   ├─ (J) DSN / BOUNCE .......... an inbound message, hours or days later
   └─ (K) DELIVERABILITY ........ inbox vs spam — receiver-defined, unobservable
```

The double line between (G) and (H) is the single most important boundary in this report. It is not a design preference; it is where the standard itself transfers custody. **[N]** RFC 5321 §4.1.1.4 and §3.3, both read verbatim: *"In sending a positive '250 OK' completion reply to the end of data indication, the receiver takes full responsibility for the message."* §2.1: *"once the server has issued a success response at the end of the mail data, a formal handoff of responsibility for the message occurs."*

Everything below the line is asynchronous, receiver-controlled, and — for (K) — not even defined in terms a sender can measure. AWS states the consequence in its own API reference: *"It's possible for Amazon SES to accept a message without sending it."* **[D]** PHP's manual states it too: `mail()` returns true *"if the mail was successfully accepted for delivery"*, immediately followed by *"It is important to note that just because the mail was accepted for delivery, it does NOT mean the mail will actually reach the intended destination."* **[D]**

## 2.2 The distinctions the archetype requires, and what each one costs

### RFC headers vs SMTP envelope

**[N]** RFC 5321 §2.3.1: *"SMTP transports a mail object. A mail object contains an envelope and content."* The envelope originator is defined **functionally** — an address *"to which error reports should be directed"* — and nothing in RFC 5321 requires it to relate to anything in the header section.

**This is the founding decision, and the gap it leaves is where most of the category's confusion lives.** No RFC specifies how a *composer* derives `MAIL FROM` from a message, or `RCPT TO` from `To:`/`Cc:`/`Bcc:`. That unspecified mapping is the home of Bcc handling, `Return-Path`, VERP, SPF alignment, and DMARC. Every library invents its own answer, which is why `from`, `sender`, `envelopeFrom` and `returnPath` exist as four API concepts with four different meanings across libraries **[I]**.

### From vs envelope sender

**[N]** RFC 7208 §4.1: SPF checks *"the domain portion of the 'MAIL FROM' or 'HELO' identity"*, and §2.2 explicitly discourages checking other identities. **[N]** RFC 7489 §3.1 then requires the `RFC5322.From` domain to align with the SPF or DKIM domain.

The consequence is a re-coupling of two things RFC 5321 spent thirty years keeping apart, and it reaches directly into product design: `From: app@yourdomain` with `Reply-To: customer@theirdomain` is **a product pattern that exists entirely because of a specification constraint** **[I]**. Worth recording as a governance oddity: RFC 7489 is Informational, Independent Submission — the mechanism now governing global deliverability was never standards-track **[N]**.

### To/Cc/Bcc vs recipients

**[N]** RFC 5322 §3.6.3 describes *three* conformant Bcc strategies — strip the field entirely; send Bcc'd recipients a copy that retains Bcc; send an empty Bcc as a signal — and mandates **none**. Removal is described as happening *"when a message ... is prepared to be sent"*, attributed to no named component.

The local path resolves it differently. **[D]** `sendmail(8)`: with `-t`, *"To:, Cc:, and Bcc: lines will be scanned for recipient addresses. The Bcc: line will be deleted before transmission."* So on the sendmail path the **MTA** deletes Bcc; over SMTP, **nobody is assigned the job**. Identical application code behaves differently depending on transport **[I]**.

This is not a theoretical concern. lettre shipped a visible-Bcc bug for roughly three years (#309 filed 2018, fixed via #623 in 2021), with #622 titled *"Full bcc list is visible to all recipients"* **[E]**. MailKit receives the mirror-image complaint — #360, *"BCC is always removed"* **[E]**. jordan-wright/email's `Headers.Add("Bcc")` adds a *visible* header and the issue remains open **[E]**. The pain corpus ranks Bcc joint-first on severity × recurrence at 25/25, because its failure mode is a privacy breach and both polarities of the bug are present in the ecosystem simultaneously.

The structural lesson: **a library in which `bcc` is only a header cannot implement any of the three RFC strategies.** The envelope must be a first-class object.

### MIME composition vs SMTP transport

These are cleanly separable and, in the healthiest ecosystems, already separated (MimeKit/MailKit; mail-builder/mail-send; libmime/nodemailer). The corpus supports treating them as two products with one dependency arrow, not one product **[E, §5]**.

There is one real coupling, and it is under-appreciated: **the correct transfer encoding depends on the session.** 8BITMIME availability is only known after EHLO; SMTPUTF8 likewise; and **[N]** RFC 6530 §6/§7.1 and RFC 6531 §3.2 specify *no in-transit downgrade* for internationalized addresses by design — so a UTF-8 address makes the entire send conditional on the peer's capabilities, and the correct failure is rejection. A builder that serializes with no knowledge of the session either guesses conservatively (always 7-bit-safe, always ASCII-encoded headers) or produces a message that can only be sent to some servers **[I]**.

### Transactional provider APIs

A distinct transport with its own semantics, not a variant of SMTP. Recipient models, result granularity, size limits, and identifier semantics all differ per provider (§12, §13). Three granularity tiers exist: per-recipient (Mailjet alone), per-message (Postmark batch, SES bulk), and per-request (everyone else, down to Microsoft Graph, which returns 202 with no body and no identifier at all) **[D]**.

### Local sendmail

A degenerate transport that loses almost all outcome information: one `sysexits.h` integer, with `EX_TEMPFAIL` (75) as the entire retriable vocabulary **[D]**, no per-recipient status, and a silent-truncation hazard where a lone `.` line ends the message unless `-i` is passed **[D]**. It is also where argument-injection vulnerabilities live (§11).

### Queueing, delivery, bounce/DSN, deliverability

All below the custody line. **[N]** DSN (RFC 3461 §4.1, §5.2.2) is opt-in *at send time*, per recipient, and MUST NOT be relayed to non-DSN-capable hops — you cannot retroactively ask "was it delivered", and `relayed` as a DSN action means *"I lost track"*. **[N]** DSNs MUST use `MAIL FROM:<>` (RFC 3464 §2), which means `<>` is a legal envelope sender and an illegal `From:` — a single-string sender model literally cannot represent a bounce message.

## 2.3 What belongs inside Mailphase

Derived from the boundaries above rather than from preference.

| Layer | In v1 | Rationale |
|---|:--:|---|
| (A) message model, addresses, headers | **Yes** | The largest verified market (§5); the locus of most injection CVEs (§11) |
| (B) serialization, deterministic | **Yes** | Cheap, differentiating, prerequisite for correct DKIM and for testing |
| (C) DKIM signing | **Interface yes, implementation later** | Must occur between (B) and (D) and exactly once; the ordering constraint belongs to Mailphase even if the crypto does not **[N: RFC 6376 §3.4, §5.4]** |
| (D) envelope as a first-class object | **Yes** | Without it, Bcc, VERP, bounce-domain delegation and `<>` are inexpressible |
| (E) session, TLS, AUTH | **Yes** | Where the fail-open defaults live (§11) |
| (F) transaction incl. per-recipient RCPT state | **Yes** | The last point of full per-recipient knowledge (§8) |
| (G) transport result as a total type | **Yes — the product's core claim** | Only one live project does this (§12) |
| (H) queueing / retry execution | **No — emit guidance, do not act** | Every ecosystem's job runner owns this (§12) |
| (I)(J) delivery, DSN correlation | **No in v1; adjacency later** | Requires inbound parsing, i.e. doubling the adversarial surface (§14) |
| (K) deliverability | **Never** | Receiver-defined and unobservable by a sender |
| MIME **parsing** | **No in v1** | The single largest scope decision; see §14 and §17 |
| Templating / HTML frameworks | **No** | Owned by funded incumbents: MJML (Sinch), react-email (Resend) **[E]** |

---

# 3. Protocol and Historical Reconstruction

## 3.1 Live status of the underlying standards, as of this report

A fact that changes how a successor should reason about "the spec", and which was not in the original brief: **the core email standards are mid-revision right now.** **[D, datatracker, observed 2026-08-30]**

- `draft-ietf-emailcore-rfc5321bis-44` (SMTP), last revised 2025-07-31, is in the **RFC Editor Queue**, blocked on "Reference Not Received".
- `draft-ietf-emailcore-rfc5322bis-12` (Internet Message Format), last revised 2024-06-13, is in the **RFC Editor Queue**, blocked on "Reference First Edit Incomplete".
- `draft-ietf-emailcore-as-30`, the Applicability Statement, was revised **2026-08-26** — four days before this report — and sits in *IESG Evaluation::AD Followup* with 5 DISCUSSes outstanding.

The Applicability Statement matters for product design because it is the IETF's current statement of what a conforming *implementation* should do, and it is stricter than RFC 5321. **[N, draft-ietf-emailcore-as §2.4]**: *"the following extensions MUST be supported by SMTP senders and receivers: Secure SMTP over Transport Layer Security [RFC3207], 8-bit MIME [RFC6152]"*, with PIPELINING and Internationalized Email at SHOULD, and enhanced status codes RECOMMENDED for receivers. §5: *"IMF generators and parsers are expected to support MIME."* §6.2 records the honest caveat: *"While TLS provides protection while the message is in transit, there is no guarantee that the message will be stored in encrypted fashion at its destination."*

**[I]** Two implications. First, a successor library that treats STARTTLS support and 8BITMIME as optional is now behind the IETF's own applicability floor. Second, and more usefully for positioning: the standards body itself has spent seven-plus years producing a revision that is still blocked in queue. This is a category where the *specification* moves at geological speed and the *deployment* moves fast — which is exactly the gap a library occupies.

## 3.2 The four structural causes of API confusion

The protocol dossier's 42-row leak table reduces to four root causes. This is the most compressed useful statement of why this category is hard.

**Cause 1 — A dual representation with no mandated mapping.** The envelope/content split is good engineering: it is what allows a message to be relayed without being parsed. But no RFC specifies how a composer derives one from the other. Bcc, `Return-Path`, VERP, SPF alignment, and DMARC all live in that gap.

**Cause 2 — Responsibility is transferred, never confirmed.** The custody model (§2.1) plus **[N]** RFC 1123 §5.3.1.1's multi-day retry regime (*"the retry interval SHOULD be at least 30 minutes"*, give-up *"at least 4-5 days"*) plus **[N]** RFC 1047's unclosable acknowledgement race means the protocol structurally cannot offer synchronous delivery confirmation. Every "sent!" in every API is a custody receipt. LMTP proves the alternative is possible only by removing the queue.

**Cause 3 — Compatibility ratchets that were never released.** Dot-stuffing, 7-bit transfer encodings, 998-octet lines, `Content-Type: name=` alongside `Content-Disposition: filename=`, RFC 2047 encoded-words in places RFC 2231 forbids, `LOGIN` and `CRAM-MD5`. Each is a 1980s–90s constraint preserved because the installed base never turned over. 8BITMIME, SMTPUTF8, BINARYMIME and OAUTHBEARER each exist to retire one of them, and each is only partially deployed — so libraries must implement **both** paths and choose at runtime from an EHLO response.

**Cause 4 — Security bolted on afterwards, re-coupling what was decoupled.** **[N]** RFC 3207 §6 admits STARTTLS's own strippability; MTA-STS, DANE, REQUIRETLS and TLS-RPT are four separate patches for that one admission. SPF/DKIM/DMARC re-impose the envelope↔header coupling RFC 5321 removed, which is why a modern `send()` cannot let the caller choose `From:` freely — a restriction with **no basis in RFC 5322 whatsoever**.

## 3.3 The leaks that most directly shape a successor's API

The full 42-row table is in `research/dossiers/01-protocol.md`. These are the rows with the highest design leverage.

| Protocol decision | API consequence |
|---|---|
| Envelope/content split with no mandated mapping **[N: 5321 §2.3.1]** | Four sender-ish fields with four meanings; bounces go somewhere the developer never set |
| `MAIL` clears buffers, `RCPT` appends **[N: 5321 §4.1.1.2/3]** | One sender, N recipients, one body per transaction — per-recipient personalization silently costs N transactions |
| Three Bcc strategies, none mandated **[N: 5322 §3.6.3]** | Bcc must be in the envelope and absent from the bytes; `sendmail(from, to, msg)`-shaped APIs leak it |
| Final 250 = custody, not delivery **[N: 5321 §3.3/§4.1.1.4]** | `send()` success means "someone promised to try" |
| The ack race is unclosable **[N: RFC 1047]** | At-least-once with no idempotency key; Message-ID must be minted once and reused across retries |
| Client MUST decide on the code, MUST NOT test reply text **[N: 5321 §4.2.1 via 2821]** | Universally violated — the bounce-regex industry exists because 4xx/5xx is too coarse |
| MSA SHOULD replace Message-ID, MAY correct Date **[N: 6409 §8.1–8.3]** | The bytes you sent are not the bytes delivered; client-side DKIM and ID correlation both break |
| `SIZE` is a non-binding estimate **[N: 1870 §6]** | "Too large" surfaces at DATA after the entire upload; base64's 4/3 inflation is never pre-checked |
| alternative parts are ordered *increasing* in richness; UAs pick the **last** displayable **[N: 2046 §5.1.4]** | plain first, HTML last — and list-append APIs let you invert it silently |
| Composite types must not be base64/QP **[N: 2045 §6]** | Encoding is a per-leaf decision; one 8-bit leaf makes the whole message 8BITMIME-dependent |
| Encoded-words forbidden in Content-Type/Disposition parameters; RFC 2231 is the only legal mechanism **[N: 2047 §5, 2231]** | Mature libraries emit **both** `filename=` and `filename*=` — deliberate non-conformance as compatibility insurance |
| `Content-ID` carries angle brackets, `cid:` URLs do not **[N: 2392 §2]** | The single most common inline-image bug |
| 8BITMIME removes the encoding requirement but **not** the line-length limit **[N: 6152]** | "8-bit works now" is half true; UTF-8 bodies still need folding or QP |
| No in-transit downgrade for EAI, by design **[N: 6530/6531]** | One UTF-8 address makes the whole send conditional on EHLO; correct failure is rejection |
| STARTTLS is strippable **[N: 3207 §6]**; implicit TLS on 465 is the answer **[N: 8314]** | The `secure`/`requireTLS`/`starttls` tri-state; "TLS" means different things in different libraries |
| `LOGIN` and `XOAUTH2` are registered **OBSOLETE** in the IANA SASL registry; XOAUTH2 has **no reference at all** **[N]** | The mechanism required for Gmail and Microsoft 365 was never standardized; the standardized one (OAUTHBEARER, RFC 7628) is largely unaccepted |
| Pipelined groups get one reply per command and DATA must end a group **[N: 2920 §3.1/§3.2]** | Partial recipient failure is first-class; `sendmail()` returning a dict of refusals is a fossil of this rule |
| DSN is opt-in at send time and cannot be relayed to non-DSN hops **[N: 3461]** | You cannot retroactively ask "delivered?"; `NOTIFY`/`ORCPT`/`ENVID` are absent from most APIs |
| LMTP returns one reply **per recipient after** the dot **[N: 2033 §4.2]** | Per-recipient delivery status is achievable only where there is no queue |
| DKIM signs serialized bytes; `From` MUST be signed **[N: 6376 §3.4/§5.4]** | Serialization must be deterministic and happen once; signing is last; MSA rewrite rights conflict with client-side signing |
| DMARC rejects multiple `From` addresses **[N: 7489 §6.6.1]** though RFC 5322 §3.6 permits a mailbox-list | `from: [a, b]` is syntactically legal and operationally fatal |
| `TLS-Required: No` is a **header** that overrides **transport** policy **[N: 8689 §3]** | A message-format field controls transport security — a direct inversion of the envelope/content split |

## 3.4 The SASL museum

Worth isolating because it contradicts what most developers assume. The IANA SASL Mechanisms registry records **[N, observed 2026-08-30]**: `LOGIN` — **OBSOLETE**, referencing an expired draft (`draft-murchison-sasl-login-00`). `XOAUTH2` — **OBSOLETE, reference "N/A"**, owner IESG. `CRAM-MD5` — LIMITED. `DIGEST-MD5` — OBSOLETE. RFC 7628, which standardizes OAuth for SASL, never mentions XOAUTH2.

**[I]** So the mechanism most libraries try first was never a standard, and the mechanism you must use to reach the two largest mailbox providers is registered-then-deprecated with no specification at all. Any successor's auth layer must be built around the fact that **the deployed mechanism set is not the standardized mechanism set**, and must therefore be extensible by consumers rather than closed.

## 3.5 LMTP as the instructive counterexample

**[N]** RFC 2033 §4.2: *"after the final '.', the server returns one reply for each previously successful RCPT command in the mail transaction, in the order that the RCPT commands were issued. Even if there were multiple successful RCPT commands giving the same forward-path, there must be one reply for each successful RCPT command."* §5: *"As LMTP is a different protocol than SMTP, it MUST NOT be used on the TCP service port 25."* §3 gives the reason — LMTP is for a server *"which does not manage a queue."*

**[I]** The precise difference, which is the cleanest statement of the archetype's central constraint: in SMTP, a `RCPT` reply accepts a **queueing obligation**, and the single post-dot reply is a **transaction-level custody receipt**. In LMTP, the N post-dot replies are **completed actions**. The shape of the result type is dictated by where the queue is. Any SMTP API that promises per-recipient *delivery* status is either speaking LMTP, mislabelling RCPT-stage rejections, or fanning out to N transactions.

---

# 4. Incumbent Landscape

Twenty-eight libraries across seven language ecosystems were examined against a common matrix. Full per-library detail is in `research/dossiers/03-*.md` and `04-*.md`. This section carries the comparison and the design conclusions.

## 4.1 Identity, health, and adoption

All figures observed **2026-08-30**. "Stalled" means no release in ≥24 months with a non-trivial open-issue backlog and no archive notice — the most dangerous state, because nothing in package tooling warns an adopter.

| Library | Latest | Adoption | Open issues | State |
|---|---|---|:--:|---|
| **Nodemailer** | 9.0.x | **22,281,685/week** npm | **1** | Excellent; MIT-0 |
| `@types/nodemailer` | — | 10,754,346/week | — | Community-maintained types (≈48% of installs) |
| **Python `email` + `smtplib`** | stdlib | ubiquitous | — | Stdlib cadence; legacy/modern API split |
| aiosmtplib | 5.x | **16,335,667/month** PyPI | 8 | Active; 431 stars — widest attention gap in the corpus |
| Django `core.mail` | 6.x | django 50.8M/month | — | Active; mid-migration to modern email API |
| Flask-Mail | 0.10.0, **2024-05-23** | 1.46M/month | — | **Stale; open call for maintainers** |
| **PHPMailer** | 7.1.1, 2026-05-18 | **112,602,305** installs | 33 | Active; 14 security advisories lifetime |
| **Symfony Mailer / Mime** | 8.1.5, 2026-08-21 | mailer 440.3M / **mime 751.5M** | — | Active; the reference framework implementation |
| SwiftMailer | **archived 2021-11-17** | 449.0M total, **1,910,832/month still** | — | **EOL, still consumed five years on** |
| **lettre** | 0.11.23, 2026-08-03 | 16.1M total / **5.44M in 90 days** | 84 | Active; 33.8% of lifetime downloads in one quarter |
| stalwart mail-builder / mail-send / mail-parser | 0.5.0 / 0.6.1 / 0.11.8 | 1.18M / 492k / 3.23M | 10 / 15 / 16 | Active; deliberate three-package split |
| **Go `net/smtp`** | stdlib | universal | — | **Formally frozen: "not accepting new features"** |
| wneessen/go-mail | 0.8.1, 2026-07-09 | 1,473★ | 15 | Healthiest Go option; best error model in the corpus |
| go-gomail/gomail | **2016-04-11** | 4,738★ | **110** | **Abandoned, not archived** — Go's star leader is dead |
| jordan-wright/email | 2021 | 2,796★ | 58 | Stalled |
| **Jakarta Mail / Angus** | 2.1.5 / 2.0.5 | ubiquitous on JVM | 110 / 56 | Spec active, implementation slow |
| Simple Java Mail | 9.3.2, 2026-08-14 | 1,290★ | **6** | Excellent; single maintainer |
| Spring `MimeMessageHelper` | with Spring | ubiquitous | — | Active |
| Apache Commons Email | **2.0.0-M1** (2024) | 178★ | 6 | Stuck at milestone since 2024 |
| **MimeKit / MailKit** | 4.17.0 | **310.1M / 260.4M** NuGet | **12 / 9** | Best-maintained in the corpus |
| `System.Net.Mail.SmtpClient` | BCL | ubiquitous | — | **Microsoft: "We don't recommend ... for new development"** |
| FluentEmail | 3.0.2, **2022-03-17** | 14.8M + 9.5M | **130** | **Stalled, not archived** |
| Upyo (`@upyo/core`) | current | **18,928/month** | — | Active; the only typed-result project found |

**[E]** Three structural observations from this table alone:

1. **Two of the four most-used entry points in the whole category are formally discouraged by their own owners** — Go's `net/smtp` (*"The smtp package is frozen and is not accepting new features"*) and .NET's `System.Net.Mail.SmtpClient` (docs + DE0005 advisory; note it carries **no `[Obsolete]` attribute**, so it still compiles warning-free **[D]**).
2. **The "stalled but unarchived" cohort is large and invisible to tooling**: gomail (4,738★, dead since 2016), FluentEmail (~24M downloads, dead since 2022), jordan-wright/email (dead since 2021), Flask-Mail, Red Mail (last release 2023-02-25), MailHog (last release 2020-08-11 — and **verified NOT archived**, contrary to widespread belief **[E]**).
3. **EOL does not end usage.** SwiftMailer, archived 2021-11-17 with the maintainers' own *"Please, move to Symfony Mailer at your earliest convenience"*, still ships ~1.9M installs/month — roughly 23,800 per day, five years dead **[E]**.

## 4.2 Behavioural matrix

The columns are the eleven dimensions where libraries actually diverge. `—` means the concept does not exist in that library.

| | MIME tree | Bcc stripped | Partial RCPT | TLS default | Timeout default | Result type | Raw SMTP code | Cred redaction | Determinism |
|---|---|:--:|---|---|---|---|:--:|:--:|---|
| **Nodemailer** | inferred | yes | split paths: partial→success, total→throw | verified | 120s/30s/600s | transport-dependent object | as string | no | **all four injectables** |
| **Python `email`+`smtplib`** | explicit | yes (documented contract) | **dict of refusals, continues** | **unverified certs** | **`None` — blocks forever** | `dict` | in exceptions | no | seedable only via global `random` |
| **aiosmtplib** | (uses `email`) | yes | `tuple[dict, str]` | verified | 60s | typed tuple | yes | no | n/a |
| **Django** | inferred | yes (`ValueError` on header) | **erased** | verified (explicit context) | **`None`** | **`int` count** | leaks `smtplib` | no | partial |
| **Symfony Mailer** | **explicit, both levels** | yes | erased | verified | 60s (php.ini) | `?SentMessage`/throw | **lost** (debug string only) | no | **none — private CSPRNG boundary** |
| **PHPMailer** | inferred | yes | **delivers, then throws** | verified | 300s | `bool` | `$ErrorInfo` string | no | unverified |
| **lettre** | **explicit only** | yes (`keep_bcc()` opt-out) | **aborts on first refusal** | implicit 465 / required 587 | 60s (4 open bugs) | predicates + `status()` | partly | **no** | ID/date injectable |
| **stalwart mail-send** | via mail-builder | caller's job | unverified | `tls_implicit` flag | **unverified** | 14 variants, no transient/permanent split | partly | unverified | ID/date injectable |
| **Go `net/smtp`** | — (caller builds) | n/a (params) | **yes at `Client` level** | **opportunistic** | **none at all** | bare `error` | no | n/a | n/a |
| **go-mail** | inferred | yes | **collects and continues** | **`TLSMandatory`** | **15s + context** | **code + RFC 3463 ESC + `IsTemp()` + recipients** | **yes** | unverified | ID/date injectable |
| **Jakarta Mail** | **fully manual** | yes | **opt-in property, then throws** | **STARTTLS off** | **infinite ×3** | 3-way address partition on an exception | partly | **no** | **Message-ID collides on ms timestamps** |
| **Simple Java Mail** | inferred | yes | inherits | `SMTP_TLS` | 60s | wraps Jakarta | partly | unverified | inherits |
| **MimeKit / MailKit** | **both paths** | yes (`HiddenHeaders`) | **abort; overridable only by subclassing** | **`Auto` — fails open** | 120s + `CancellationToken` | typed + `SmtpErrorCode` | **lost in 4.4.0** | **yes, default on** | **best format control; no injectable clock/RNG** |
| **FluentEmail** | delegated | sender-dependent | no | sender's | sender's | **`bool` + `List<string>`** | no | sender's | no |

## 4.3 The twelve design observations that matter most

**[E]** unless marked otherwise.

1. **Partial recipient acceptance splits five ways across five ecosystems.** `smtplib` records refusals and continues, returning them as data. Nodemailer does the same but splits the outcome across two code paths (partial rejection → success with `rejected[]`; total rejection → thrown `EENVELOPE`). Go's `net/smtp` `SendMail` returns on the first refusal, sending nothing. lettre aborts. MailKit aborts, and **closed the request for a first-class per-recipient event (#1921) as invalid** — so best-effort delivery requires subclassing a transport. Jakarta Mail continues only if you set `mail.smtp.sendpartial=true`, **and then throws anyway**. PHPMailer collects bad recipients, calls `data()` when at least one is good, **and then throws**. Five models. No two compatible.

2. **The two libraries that deliver-then-throw are the primary duplicate-mail hazard in application code.** Jakarta Mail's `SendFailedException` carries `getValidSentAddresses()`, `getValidUnsentAddresses()` and `getInvalidAddresses()` — the API is *telling you it delivered* inside an exception. Any `catch { retry(); }` re-sends to everyone already served. This fires **deterministically on every send to a list containing one bad address**, which makes it more common in practice than the protocol-level ambiguity of §9 **[I]**.

3. **The raw SMTP reply code is what everyone loses and everyone needs.** MailKit had it and lost it in 4.4.0; issue #1748 (29 comments, open) asks for a `ReplyText` property *"to access raw server responses without parsing exception messages."* Symfony's #40414 documents a `TransportException` reporting *"got an empty response"* while the server had actually said `421 4.7.0 Try again later, closing connection. (EHLO)`. FluentEmail never had it: `IList<string> ErrorMessages` and `Successful => !ErrorMessages.Any()`. Only go-mail carries code **and** RFC 3463 enhanced status **and** `IsTemp()` on one typed value.

4. **Success is unstructured text, or nothing.** MailKit's `Send` returns *"The final free-form text response from the server"* — a string containing the receiving system's queue ID that nobody parses. go-mail #424 asks for exactly that ID to be extracted. Meanwhile every provider HTTP API returns a typed identifier. **[I]** The SMTP libraries are discarding the one correlation key the protocol gives them.

5. **Nobody has idempotency, and the ambiguity is documented in the trackers.** MailKit #1875 (2025-01-28) contains protocol logs showing three identical transmissions where the first two are missing `250 2.0.0 Ok` — mail delivered, retry logic resent it. jordan-wright/email #39 asked for content-derived Message-IDs for dedup in 2016 and it was never built.

6. **Only one surveyed library fails closed on TLS.** go-mail's `DefaultTLSPolicy = TLSMandatory`. MailKit's `Auto` documents the opposite: *"If the server does not support SSL or TLS, then the connection will continue without any encryption."* `net/smtp` *"switches to TLS if possible."* Jakarta's `starttls.enable` *"Defaults to false."* And **Python's `smtplib` does not verify certificates at all by default** — `starttls()` and `SMTP_SSL` fall back to `ssl._create_stdlib_context()`, which CPython's own source aliases to `_create_unverified_context` with `cert_reqs=CERT_NONE, check_hostname=False` **[D, source-verified]**. Encrypted but unauthenticated. Django works around this by explicitly building `ssl.create_default_context()`, so framework users are protected and raw-`smtplib` users are not.

7. **Timeout defaults span infinity to fifteen seconds, and the most-deployed are the worst.** Jakarta Mail documents *"Default is infinite timeout"* three times. Python and Django default to `None`. Go's `net/smtp` has none — the strings "Deadline" and "Timeout" do not appear in `smtp.go`. Against that, **[N]** RFC 5321 §4.5.3.2 recommends a **10-minute** timeout for the DATA-termination reply, and Postfix implements exactly that (`smtp_data_done_timeout` 600s), as does Exim (`final_timeout` 10m). lettre defaults to 60s and MailKit to 120s — 10× and 5× *shorter* than the recommendation, applied uniformly to the final read. **[I]** Those two libraries will time out on any receiver legitimately taking more than a minute or two to commit, manufacturing the `COMPLETION UNKNOWN` state that §9 shows is the sole source of protocol-level duplicates. **No surveyed client library implements per-phase timeouts at all.**

8. **Inferring the MIME tree silently picks a client-compatibility trade-off.** Spring documents this better than anyone: `MULTIPART_MODE_MIXED_RELATED` is *"arguably the most correct MIME structure, according to the MIME spec"* and in the same sentence *"Does not work properly on Mac Mail"*; `RELATED` is *"the 'Microsoft multipart mode'"* which *"Does not work properly on Lotus Notes."* Spring changed its default twice. MimeKit's `BodyBuilder`, go-mail's `hasMixed/hasRelated/hasAlt`, and Nodemailer's inference all make the same choice without surfacing that a choice was made. lettre makes you choose explicitly — and then **panics at runtime** if you omit the kind (#796).

9. **Determinism is available almost nowhere, and Jakarta's non-determinism is a correctness bug.** Message-ID and Date are injectable in mail-builder, MimeKit, go-mail, lettre and Nodemailer; **boundaries only in MimeKit (`Multipart.Boundary`) and Nodemailer (`baseBoundary`, `boundaryPrefix`)**. Symfony Mime is the anti-pattern: `return $this->boundary ??= strtr(base64_encode(random_bytes(6)), '+/', '-_');` — private, no setter, CSPRNG inline. Jakarta's open #595 reports that `UniqueValue.getUniqueMessageIDValue()` *"relies on millisecond timestamps, which can collide across processes"* — i.e. **duplicate Message-IDs**, which defeats every deduplication mechanism described in §9. #460, requesting `UUID::randomUUID`, has been open since 2020. No library in the corpus offers an injectable clock or RNG.

10. **PHPMailer still defaults to ISO-8859-1 in 2026, at 112.6M installs.** `public $CharSet = self::CHARSET_ISO88591;` and `public $Encoding = self::ENCODING_8BIT;` on master (v7.x); the v7.0.0 changelog's only recorded BC break was moving `lang()` to static **[D, source]**.

11. **Django is deprecating `fail_silently`, and the reasoning is the best available argument against boolean error-swallowing.** From the core-team forum thread (2026-02-24 → 2026-03-12, 20 replies, 7 core contributors): *"It's weird to reproduce a language feature (try/except) as an argument"*; *"a bundled try/except with worse readability and hidden behavior"*; and the substantive charge that backends *"apply their own, inconsistent interpretations of which errors to ignore"* — the SMTP backend catching only `smtplib.SMTPException` plus `OSError`, and only during connection setup and SSL handshake. **[E]** This is a mature framework concluding, in public, that the ergonomics of hiding failure were a mistake.

12. **The TypeScript gap is quantifiable.** `@types/nodemailer` pulls 10,754,346 weekly downloads against Nodemailer's 22,281,685 — roughly 48% of installs also pull community-maintained type definitions, because the README directs TypeScript users to *"directly contact the authors of the type definitions."* **[E]** That ratio is the cleanest available measurement of unmet demand for a typed email API in the largest ecosystem in the category.

## 4.4 What the incumbents already do well

Falsification requires stating this plainly. A successor inherits these, and must not regress them:

- **Nodemailer**: one open issue at 17.6k stars; deterministic-output seams nobody else has; a transport model that has absorbed SES, sendmail, stream and JSON without breaking; MIT-0 licence.
- **MimeKit/MailKit**: the best MIME format control in existence (`FormatOptions` with `NewLineFormat`, `MaxLineLength`, `International`, `AllowMixedHeaderCharsets`, `HiddenHeaders`, `ParameterEncodingMethod`); credential redaction on by default; `CancellationToken` throughout; stream-based parsing that handles real-world non-conforming messages.
- **go-mail**: the richest error value in the corpus and the only fail-closed TLS default.
- **Python `email`**: explicit MIME tree construction with `make_alternative`/`make_related`/`make_mixed`, and a documented Bcc contract.
- **Symfony**: explicit control at both MIME levels, a `failover()` transport, and a DSN model that made multi-provider configuration a solved deployment problem.
- **Simple Java Mail**: the clearest existing statement of the gap Mailphase is aiming at, written as a feature list — *"recipient governance, signing and encryption, transport security, configuration, diagnostics, conversion, and high-throughput batch or clustered sending."* **[E]** Every item maps to a theme in the pain corpus. It is an independent, market-tested enumeration of the same problem, and it is maintained by one person.

---

# 5. Adoption Evidence

All figures observed **2026-08-29/30**; none are estimated. Blocked figures are marked UNAVAILABLE rather than approximated.

## 5.1 npm — weekly downloads

| Package | Weekly | Window |
|---|---:|---|
| nodemailer | **22,281,685** | 08-22→08-28 |
| resend | 10,399,754 | 08-22→08-28 |
| @types/nodemailer | 10,754,346 | 08-22→08-28 |
| mailparser | 5,262,190 | 08-22→08-28 |
| @react-email/components | 4,982,055 | 08-03→08-09 |
| @sendgrid/mail | 4,556,443 | 08-17→08-23 |
| react-email | 3,909,176 | 08-22→08-28 |
| mjml | 2,021,476 | 08-22→08-28 |
| mimetext | 1,812,530 | 08-22→08-28 |
| emailjs | 48,525 | 08-22→08-28 |
| nodemailer-mock | 33,525 | 08-22→08-28 |

## 5.2 npm — year-over-year, identical Aug 1–28 window

| Package | 2025 | 2026 | Change |
|---|---:|---:|---:|
| resend | 2,782,989 | 36,822,446 | **+1,223%** |
| mimetext | 745,530 | 6,351,997 | +752% |
| react-email | 2,909,178 | 14,072,289 | +384% |
| mailparser | 5,033,791 | 16,543,802 | +229% |
| nodemailer | 24,254,524 | 78,413,765 | +223% |
| mjml | 3,205,329 | 7,376,713 | +130% |
| nodemailer-mock | 87,066 | 119,613 | +37% |
| **emailjs** | 182,662 | 169,497 | **−7.2%** |

**[I]** npm counts inflate structurally year over year, so only *relative* movement within the cohort is usable. Read that way: `emailjs` shrank absolutely while everything else multiplied 1.4–13×; `mjml` grew at roughly 2.3× against a ~3.2× cohort baseline, consistent with losing template share to React Email; and `resend`, `mimetext` and `react-email` grew several times faster than baseline. The composition/template layer is where the movement is — not transport.

## 5.3 Other registries

**PyPI (monthly):** django 50,782,964 · **aiosmtplib 16,335,667** · premailer 4,987,933 · flask-mail 1,456,973 · emails 740,853 · yagmail 330,871 · redmail 97,774.
**crates.io (total / 90-day):** lettre **16,104,503 / 5,445,119** · mail-parser 3,229,859 / 1,293,199 · mail-builder 1,178,670 / 356,035 · mail-send 492,214 / 78,163.
**Packagist (total / monthly):** symfony/mime **751,463,717 / 17,675,127** · swiftmailer 449,030,470 / 1,910,832 · symfony/mailer 440,348,961 / 15,766,651 · phpmailer 112,602,305 / 3,275,026 (1,647 dependents).
**NuGet (total):** MimeKit **310.1M** · MailKit **260.4M** · FluentEmail.Core 14.8M · FluentEmail.Smtp 9.5M. `System.Net.Mail`: UNAVAILABLE (BCL, no counter).
**Maven (mvnrepository "usages"; Central publishes no download counts):** spring-context-support 4.3K usages (rank #132) · com.sun.mail:jakarta.mail (#324) · jakarta.mail-api (#480) · angus-mail (#1804) · simple-java-mail (#4729).
**Stack Overflow tag counts:** UNAVAILABLE — blocked for the entire research window.

## 5.4 The four conclusions the numbers actually support

1. **MIME is a bigger market than sending, in two independent ecosystems.** symfony/mime exceeds symfony/mailer by 311M installs; MimeKit exceeds MailKit by ~50M *despite MailKit depending on MimeKit*. **[I]** This is the strongest quantitative argument in the report for making the message layer the primary surface and transport a satellite.
2. **Python has consolidated on "stdlib `email` + a transport."** aiosmtplib — a transport, not a composer — outweighs every compose-and-send wrapper in the ecosystem by more than 40×. The wrapper category (yagmail, red-mail, emails, envelopes) is collectively marginal and mostly stale. **[I]** A Python entry that competes with `email.message` is competing with the batteries.
3. **CSS inlining is a mandatory adjacent concern, not an optional one.** premailer alone pulls ~1.04M/week on PyPI and juice ~13M/week on npm. **[I]** It is adjacent, well-served, and correctly out of scope — but a successor that cannot interoperate cleanly with it will feel incomplete.
4. **The typed-outcome idea has almost no market traction yet.** Upyo at 18,928/month against Nodemailer's 84,473,143/month is **1:4,460**. **[I]** Read charitably, the space is open. Read skeptically, a well-designed typed-result email library has already been shipped and the market has not moved. Both readings are legitimate; §14 takes the skeptical one seriously.

---

# 6. Pain Corpus

Twenty-three themes were investigated; each entry in the full dossier carries a quoted complaint, a URL, a date, and a signal-strength note. This section reports the ranking, the strongest artifacts, and — equally important — where the evidence was thin.

## 6.1 Ranking by severity × recurrence

Each axis scored 1–5. Themes scoring ≥20 are the ones a successor can credibly claim to address.

| Rank | Theme | Sev | Rec | Score | Why it scores that way |
|---:|---|:--:|:--:|:--:|---|
| 1= | **Bcc: leaks, drops, envelope vs header** | 5 | 5 | **25** | Failure mode is a privacy breach; both polarities of the bug exist in the ecosystem simultaneously; a 5-issue PHPMailer cluster; Microsoft 365 broke a major library's handling |
| 1= | **Duplicates from retries and timeouts** | 5 | 5 | **25** | GitLab shipped a release that sent every mail 4×; MailKit protocol logs prove the ambiguity window; 9 reports across 7 projects, 5 languages, 2012–2025 |
| 3= | **Hidden defaults** | 4 | 5 | **20** | Django #6989 open **18 years**; the same defect independently in Rails; Django core deprecating `fail_silently` in 2026 |
| 3= | **MIME nesting complexity** | 4 | 5 | **20** | *"Multipart hierarchy is god damn wrong"*; Rails took ~5 years to fix; replicated in Ruby, PHP, JVM, C++, Go |
| 3= | **Address parsing / display names** | 5 | 4 | **20** | **Two CVEs in one CPython module** four years apart; a 2025 go-mail RCPT misrouting bug; the comma-in-display-name bug in five languages |
| 3= | **Header injection from user input** | 5 | 4 | **20** | RCE via `mail()`'s 5th parameter; `FILTER_VALIDATE_EMAIL` documented as insufficient; CWE-93; a live 2025 smuggling variant |
| 7 | Unicode headers / SMTPUTF8 | 4 | 4 | 16 | A deliverability expert bounced **21% of his own list** on one curly apostrophe |
| 8= | Provider quirks | 4 | 4 | 16 | Gmail LSA and M365 basic-auth sunsets broke integrations on a published schedule |
| 8= | Partial recipient acceptance | 4 | 4 | 16 | Five ecosystems, five incompatible models; Nodemailer reports some bad addresses as `accepted` |
| 10 | Connection loss / hangs / timeouts | 3 | 5 | 15 | 10 distinct Nodemailer issues 2015–2024; **two static-analysis vendors ship lint rules** for `smtplib`'s missing timeout |
| 11= | Attachment filename encoding | 3 | 5 | 15 | Mozilla bug 309566: **22 votes, 62 CC, 42 duplicates**; RFC 2231 vs 2047 is an unresolvable fork |
| 11= | Inline images / CID | 3 | 5 | 15 | An 8-thread PHPMailer cluster; the identical complaint in 2015 and in 2025 |
| 13 | Observability | 4 | 3 | 12 | Protocol loggers leak base64 credentials; "did it send?" is unanswerable at three layers |
| 14= | Testing | 3 | 4 | 12 | Ten-plus fake-SMTP tools exist; *"2500 e-mails sent by mistake at a time"* |
| 14= | TLS/auth and port confusion | 3 | 4 | 12 | `rejectUnauthorized: false` is the dominant *published remedy*, not the dominant mistake |
| 14= | "Why do I need a wrapper" | 3 | 4 | 12 | Apache maintains a component whose stated purpose is *"simplifying the JavaMail API"*; five frameworks in four languages wrap their mail library |
| 14= | Envelope sender vs From | 4 | 3 | 12 | PHPMailer's `$Sender` silently inert in `mail()` mode; the same class of bug in Joomla and Drupal |
| 18 | Templating / CSS inlining | 2 | 5 | 10 | Three frameworks actively compared in 2026; "Can I Email" exists as a compatibility table |
| 19= | Pooling / concurrency | 3 | 3 | 9 | Serverless pool timeouts; AWS published a first-party post about a single error string |
| 19= | SMTP response interpretation | 3 | 3 | 9 | `202 Accepted` that sends nothing; `response` documented as present only *"if available"* |
| 21 | Error taxonomy | 3 | 3 | 9 | Structural evidence strong; direct testimony thin — likely a casualty of the Stack Overflow blackout |
| 22 | Cancellation | 2 | 2 | 4 | Real in .NET only; **no evidence found in any other ecosystem** |
| 23 | **Deterministic output** | 2 | 1 | **2** | **NEGATIVE FINDING** — the precondition is trivially verifiable, the complaint corpus is absent |

## 6.2 The artifacts that carry the most weight

**[E]** All URLs and dates are in `research/dossiers/05-pain-corpus.md`.

- **Swiftmailer #1132 (2018-09-21)** — *"when Swiftmailer hands off a message `RCPT TO: Person A` which contains a header `To: Person B`, Microsoft will deliver the message to both Person A and Person B."* The purest possible demonstration that envelope/header confusion is not academic: a major library, a major provider, and duplicate delivery to a person who was never an envelope recipient.
- **Spam Resource, 2025-03-26 (Al Iverson)** — a **21% bounce rate, 313 bounces across 100 servers**, caused by one curly apostrophe, with the author's own note: *"In theory, I should be on top of this sort of thing, because I've been writing scripts and code to generate email messages since the late 1990s."* If an encoding failure can catch a deliverability professional, the API is at fault, not the user.
- **go-mail #495 (2025-09-25, confirmed/high)** — the address `"foo@psres.net> ORCPT=admin@admin.com"@test.com` parsed with domain `psres.net`. *"This leads to misrouting of email recipients."* **Go's stdlib `net/mail` shares the bug; Rust's `email-address-parser` gets it right.** A single quoted local-part defeating two parsers in 2025.
- **GitLab #406769 (2023-04-12)** — *"after updating to 15.10.2 from 15.9.3 we have an issue with sending emails multiple times (4 times) every time."* Sidekiq logs show `Net::ReadTimeout` inside `ActionMailer::MailDeliveryJob` with `"retry":3`. Retry-3 → four deliveries. The textbook chain: SMTP read timeout → completion unknown → at-least-once job retry → duplicates.
- **Sidekiq #3613** — *"even though Sidekiq considers this a failed job, the email does get sent successfully… I keep getting the same email over and over."* The cause was not SMTP, and that is the point: **any error raised after the send but before the job commits gives unbounded duplicates.**
- **Django Trac #6989** — opened 2008-04-08, **still open in 2026 (18 years)**: *"E-mail is then sent by Django with a Message-ID of `200804....@star-wars-reference` … and is, of course, marked as spam."* A patch was rejected in 2011 as *"a non-starter."* An auto-generated Message-ID using the machine's hostname is a hidden default with a deliverability consequence, and it has outlived three major versions of the framework.
- **Mozilla bug 309566** — 22 votes, 62 CC'd, 42 duplicates: RFC 2231 filenames arriving in Outlook as `att00XXX.xxx`. Maintainers discussed adding a literal *"quirks mode."* The companion bug 193439 records the client split (compliant: Pine, Evolution, KMail, Mutt; non-compliant: Outlook, Outlook Express, Sylpheed, webmail) and the killer detail: **Outlook silently renames rather than erroring**.
- **Swiftmailer #434 (2014-02-24)** — *"Multipart hierarchy is god damn wrong."* Output *"produces a mess for the text-only version of the email, and renders a phantom clip icon for attachments."*
- **Railsware / Mailtrap origin post (2011-12-12)** — *"My personal score is about 2500 e-mails sent by mistake at a time"* … *"I know people whose personal record is more than 2 millions emails sent by mistake!"* An entire commercial product exists because testing email is dangerous by default.
- **MailKit #1174 (2021-03-11)** — *"the protocol logger logs the base64 credentials directly to the protocol log."* Notable because the fix is genuinely non-trivial: post-authentication exchanges must remain visible.
- **CPython #102988 (CVE-2023-27043) and bpo-34155 (CVE-2019-16056)** — two CVEs in one module (`_parseaddr.py`), four years apart. The reporter: *"This vulnerability enables me to bypass security systems which allow or deny access or actions based on the email address."*
- **HN #4486108** (184 points, 148 comments, 2012) — *"RFC 5322 (with errata) believes that `""@example.com` is invalid… RFC 5321, on the other hand, believes the exact opposite."* The two governing standards disagree about a specific address's validity, which is why address validation cannot be a solved problem inside a library.

## 6.3 The two patterns that carry the most analytical weight

**Cross-ecosystem replication.** The comma-in-display-name bug appears in Symfony, mikel/mail, Nodemailer, marrow/mailer and StrongGrid — five languages, one comma. MIME mis-nesting appears in Swiftmailer, Rails, mikel/mail, PHPMailer, Metabase and Mozilla. Sendmail argument injection appears in PHPMailer (2016), zend-mail (2016), SwiftMailer (2016), lettre (2020), Nodemailer (2020) and Symfony (2026). **[I]** Replication of this density rules out "bad library" and points squarely at "hard domain with a shared, unmarked trap".

**Ecosystem response as revealed preference.** Ten-plus fake SMTP servers exist. Three-plus HTML-email frameworks are actively compared in 2026. Apache maintains a component whose stated purpose is simplifying JavaMail. Two static-analysis vendors ship a lint rule for one missing timeout default. **[I]** Tools are expensive to build and maintain; their existence is the complaint made concrete, and it is more reliable evidence than any individual testimonial.

## 6.4 Where the evidence was weak or absent

Stated explicitly, because manufacturing pain here would corrupt the product definition.

1. **Deterministic output — no complaint corpus found at all.** Four search formulations returned nothing email-specific. The *precondition* is trivially verifiable (boundaries are random, `Date` is now, `Message-ID` is random), but no one appears to complain about it. Two explanations cannot be distinguished from this corpus: developers do not snapshot-test MIME at all, or they write a ten-minute normalizer and never post about it. **This is the differentiator with the weakest demand evidence, and §16 treats it as a correctness/DKIM feature rather than a headline claim.**
2. **Cancellation — .NET only.** `dotnet/runtime` #23756 (three years to ship a `CancellationToken` overload) and MailKit #798 are genuine, but nothing comparable was found in Node, Python, Ruby, PHP, Go or Java.
3. **Error taxonomy — structural evidence only.** It is provable that the APIs force string comparison; no developer was found explicitly complaining about it. Almost certainly a Stack Overflow casualty, but it must be recorded as unproven.
4. **Observability — the "no metrics/tracing" sub-claim is unsupported.** Credential leakage and "did it send?" are well evidenced; the absence of counters and spans was not independently complained about.
5. **"Teams build in-house wrappers" — no blog posts or conference talks found.** The framework-abstraction evidence is strong (Django, Rails, Laravel, Symfony, Spring all wrap their mail layer); the stronger claim that teams write and discuss internal mail services is unconfirmed.
6. **Envelope sender vs From is thinner than it looks** — strong on library defects, weak on developer testimony.

---

# 7. SMTP State and Outcome Analysis

## 7.1 The four outcomes, defined against the protocol

- **NOT SENT** — positive evidence that no copy exists downstream.
- **ACCEPTED** — a 2yz reply was *read* for the end-of-mail-data indication.
- **PARTIALLY ACCEPTED** — at least one RCPT accepted, at least one refused, and a final 2yz read. Exactly one copy exists, addressed to the accepted subset.
- **COMPLETION UNKNOWN** — the terminating dot was written and no reply was read.

There is a fifth state, and it is not in the protocol — it is manufactured by libraries:

- **REPORTED-FAILURE-BUT-SENT** — the protocol reached ACCEPTED or PARTIALLY ACCEPTED and the API raised anyway. Jakarta Mail and PHPMailer both produce this **by design** (§4.3, observation 2).

## 7.2 Master phase table

| Phase | Failure modes | What the client legitimately knows | Message state | Safe to retry? | Duplicate risk |
|---|---|---|---|---|---|
| TCP connect | DNS, ECONNREFUSED, EHOSTUNREACH, connect timeout, implicit-TLS handshake failure | No session established | **NOT SENT** | Yes, unconditionally | None |
| 220 greeting | Read timeout, RST, `421`/`554` banner, non-SMTP banner | Server never opened a transaction | **NOT SENT** | Yes (back off on 421/554) | None |
| EHLO / re-EHLO | `500`/`502`/`504`, `421`, timeout, **missing required capability** | The capability set, or that it is unobtainable | **NOT SENT** | Yes — but an identical retry loops forever on a capability mismatch | None |
| STARTTLS | `454`, `501`, handshake failure, **stripped by a middlebox** | Protocol was reset; nothing transferred | **NOT SENT** | Yes | None |
| AUTH | `535` permanent, `454 4.7.0` transient, `504` unknown mechanism, token expiry, mid-SASL timeout | Credentials rejected or unusable | **NOT SENT** | Yes — never with the same credentials on `535` | None |
| MAIL FROM | `550`/`553` sender rejected, `552`/`452` SIZE, `450`/`451`, `421`, `503` | Sender refused; no recipients or content sent | **NOT SENT** | Yes on 4xx | None |
| RCPT — all refused | every recipient 4yz/5yz | **Exactly which recipients failed, and why, per recipient** | **NOT SENT** | The 4xx subset only | None |
| **RCPT — some refused** | mixed 2yz/4yz/5yz | **The exact accepted set and the exact refused set** | **NOT SENT — decision point** | Yes (nothing transferred) | **None *if you stop here*** |
| RCPT — `452` too many | a per-transaction recipient cap, not a bad address | A transaction limit was hit | **NOT SENT** | Yes, but **split** the remainder | None |
| DATA | `503`/`554` no valid recipients, `451`/`452`, `421`, no `354` | Server declined to open the content phase | **NOT SENT** | Yes on 4xx | None |
| Content transfer | EPIPE/ECONNRESET mid-body, write timeout, early `552`, TLS error | No end-of-data indication was ever sent | **NOT SENT** (high confidence) | Yes | Negligible **[U]** — requires a non-conforming server to treat close-as-EOD |
| **Post-dot, no reply** | **read timeout; RST; clean FIN with no reply; client process death; load-balancer idle timeout during server-side content scanning** | **Nothing. The write completed; the reply did not arrive.** | **COMPLETION UNKNOWN** | **Not safely — a coin flip** | **HIGH — this is *the* duplicate mechanism** |
| Final reply 2yz | — | Custody transferred **[N: 5321 §2.1/§4.1.1.4]** | **ACCEPTED** (or PARTIALLY ACCEPTED) | **No — retry is a guaranteed duplicate** | Certain if retried |
| Final reply 4yz | greylisting after DATA, rate limit | Server explicitly declined custody after reading everything | **NOT SENT** | Yes, after backoff | None |
| Final reply 5yz | content filter, `552` size, `550 5.7.1` policy | Server permanently declined custody | **NOT SENT** | No | None |
| RSET / QUIT | `421`, timeout, RST | Outcome already decided; this is hygiene | **Unchanged** | n/a | **None — unless the library mis-attributes it as a send failure** |

## 7.3 The three rules this table establishes

**[I]**, derived from the normative material above it:

1. **Everything before the terminating dot is NOT SENT.** Network, TLS, auth, 4xx, 5xx, protocol violation — every failure from connect through content transfer leaves zero copies downstream. Retry freely.
2. **Any explicit reply code, at any phase, is unambiguous.** **[N]** RFC 2821 §4.2.1: 4yz and 5yz both mean *"the requested action did not occur."* Codes never create ambiguity; only their *absence* does.
3. **The end of RCPT TO is the last point of full per-recipient knowledge.** After DATA, SMTP returns exactly one answer for the whole recipient set. LMTP restores the granularity; SMTP cannot.

**[I]** The design consequence is sharper than the thesis assumed: exposing all seven phases to the caller buys very little, because fifteen of sixteen phases are already unambiguous. What the caller needs is not the phase machinery but **a result that can name the phase, carry the code, and distinguish the one ambiguous state from the fifteen certain ones.**

## 7.4 PIPELINING, and the failure mode it introduces

**[N]** RFC 2920 forces DATA to end a command group, so pipelining does **not** widen the post-dot ambiguity window. What it widens is reply desynchronization: clients *"MUST check ALL statuses associated with each command in a group"*, and *"the client cannot assume that the DATA command will be rejected just because none of the RCPT TO commands worked."*

**[E]** SwiftMailer #1265 is a real instance: a mishandled DATA rejection corrupted session state, and the **next** valid message on that connection failed with `503`. **[I]** This is the specific hazard of connection reuse — a protocol error in message *N* is a correctness bug for message *N+1*. A pooled transport that does not reset or discard a connection after a protocol-level anomaly is unsafe, and no surveyed library documents its policy here.

## 7.5 Timeouts as an outcome-semantics problem, not a configuration detail

**[N]** RFC 5321 §4.5.3.2 recommends: 220 greeting 5m, MAIL 5m, RCPT 5m, DATA-init 2m, data block 3m, **DATA termination 10m**, server 5m — and RFC 1123 requires *per-command* timeouts. **[D]** Postfix implements exactly this (`smtp_data_done_timeout` 600s, `data_xfer` 180s, `data_init` 120s, `rcpt`/`mail`/`helo`/`quit` 300s, connect 30s); Exim's `final_timeout` is 10m.

**[D]** Client libraries: Python `None`, Jakarta *"infinite"* ×3, Go none, Nodemailer 120s/30s/600s, lettre 60s, MailKit 120s.

**[I]** Three conclusions. First, **no surveyed client implements per-phase timeouts**, so every library applies one number to phases whose recommended values differ by 5×. Second, the two libraries with the shortest defaults apply them to the post-dot read, where the recommendation is ten minutes — meaning their defaults **manufacture** COMPLETION UNKNOWN against slow-but-conforming receivers. Third, a timeout value in this domain is not a performance knob; it is a **choice about how often you are willing to be uncertain**, and no library presents it that way.

---

# 8. Partial Recipient Acceptance

## 8.1 The protocol position

**[N]** RFC 5321's transaction model is: `MAIL` clears the buffers, each `RCPT` appends one forward-path and receives **its own reply**, and `DATA` transfers one content stream to whatever recipient set survived. If at least one RCPT was accepted, the transaction can proceed. The single post-DATA reply then applies to the transaction as a whole.

So the canonical case in the brief — A accepted, B rejected, C accepted — has a precise protocol answer: **one message is transferred, addressed to {A, C}, and the client knows exactly that B was refused and exactly why.** Partial acceptance is a *success with a known exclusion set*, not a failure.

## 8.2 What the libraries actually do

| Library | On a refused RCPT with others accepted | DATA still sent? | Call outcome | Duplicate hazard on naive retry |
|---|---|:--:|---|---|
| Python `smtplib` | records in `senderrs`, continues | yes, if ≥1 accepted | **success**, returns a dict of refusals | Low |
| aiosmtplib | same, typed | yes | **success**, `tuple[dict[str, SMTPResponse], str]` | Low |
| Nodemailer (SMTP) | pushes to `rejected` / `rejectedErrors` | yes, if ≥1 accepted | **success**, `info.accepted` / `info.rejected` | Low |
| Go `net/smtp` `SendMail` | returns the error immediately | **no** | failure, nothing sent | None (no partial capability) |
| lettre | `try_smtp!` → `abort()` | **no** | failure, nothing sent | None |
| MailKit (default) | `OnRecipientNotAccepted` throws | **no** | failure, nothing sent | None |
| MailKit (hook overridden) | counted; caller must check `recipientsAccepted > 0` | yes | success | Low |
| go-mail | collects, continues | yes | success with per-recipient detail | Low |
| Jakarta Mail, `sendpartial=false` | aborts | **no** | failure | None |
| **Jakarta Mail, `sendpartial=true`** | continues | **yes** | **THROWS despite delivering** | **HIGH** |
| **PHPMailer** | collects `$bad_rcpt`, continues | **yes** | **THROWS / returns false despite delivering** | **HIGH** |
| Django / Laravel / Symfony / FluentEmail | — | — | **concept erased** (`int`, `void`, `?SentMessage`, `bool`) | Unknowable |

Verified API language **[D]**: Python — *"This method will return normally if the mail is accepted for at least one recipient… if this method does not raise an exception, then someone should get your mail… it returns a dictionary, with one entry for each recipient that was refused."* Nodemailer — *"info.accepted is an array … that were accepted by the server."* Jakarta Mail `mail.smtp.sendpartial` — *"send the message anyway, reporting the partial failure with a SendFailedException"*, with `getValidSentAddresses()` / `getValidUnsentAddresses()` / `getInvalidAddresses()`. MailKit — *"The default implementation throws an appropriate SmtpCommandException"*, and the maintainer's own summary: *"As soon as any of them fail, the command sequence is terminated."*

## 8.3 The three failure modes this produces

**[I]**

1. **Silent duplication.** Jakarta Mail and PHPMailer deliver to the good addresses and then throw. Application code written as `try { send(); } catch { retry(); }` re-sends to everyone in `getValidSentAddresses()`. This fires **deterministically** on any list containing one bad address — no network anomaly required. It is, on this evidence, the single most common *practical* cause of duplicate mail in application code, ahead of the protocol-level ambiguity.
2. **Silent under-delivery.** lettre, MailKit and `net/smtp` abort the whole transaction on the first refusal. A list of 500 subscribers with one dead address delivers to zero. The failure is loud, but the *cost* is invisible — the caller is not told that 499 valid recipients were abandoned, and the natural fix (retry) fails identically forever.
3. **Erasure.** Django returns an integer count. Laravel returns `void`. FluentEmail returns `bool` plus `List<string> ErrorMessages`. **[E]** Django's own documentation says `send_messages()` *"returns the number of successfully delivered messages"* — a count, and "delivered" is factually incorrect for every backend, since no backend can observe delivery.

**[E]** Nodemailer #1042 records the fourth, subtler mode: *"when there is a wrong email address the transporter.sendMail() info doesn't return on rejected but as accepted"* — i.e. even a library that models the concept correctly can populate it from the wrong source, because an address the *submission server* accepts may still be invalid downstream.

## 8.4 Design implications

**[I]**

- **Envelope state must be first-class and returned, not inferred.** The accepted set and the refused set, with per-recipient reply codes and enhanced status codes, are the highest-value data SMTP gives a client and the data most consistently discarded.
- **Partial acceptance must not be an exception.** It is a success with an exclusion set. Any API where the happy path and the partial path have different *shapes* (Nodemailer's split; every throwing library) transfers the modelling burden to the caller at the exact moment the caller is least equipped to carry it.
- **The abort-vs-continue decision belongs to the caller, and must be made *before* DATA.** Both policies are legitimate: all-or-nothing is right for a two-party transaction, best-effort is right for a notification fan-out. What is not legitimate is a library choosing silently, or offering the choice only through subclassing (MailKit) or a stringly-typed session property (Jakarta).
- **Per-recipient *delivery* status is not available over SMTP at all** (§3.5). An API must not imply it. The honest names are `acceptedForDelivery` and `refused`, never `delivered`.

---

# 9. Retry Safety and Unknown Completion

## 9.1 The hole, and why it cannot be closed

**[N]** RFC 1047 (Partridge, 1988) remains the authoritative treatment: *"During the period between the time the receiving mailer has determined that it will accept the message, and the time that sending mailer gets the 250 reply, the message is active at both the sending and receiving mailer."* … *"If the communications link fails during this synchronization gap, then the message has been duplicated. Both mailers have active copies of the message that they will try to deliver."* Partridge rated it *"the second leading cause of duplicate messages on the Internet (second to mail loops)."* His recommended mitigation is receiver-side: acknowledge *"as soon as the message has been safely put in a non-volatile (e.g., disk) queue."*

Four server-side states — the dot never arrived; it arrived but was not committed; it was committed and the reply was lost; it was committed and the server process then died — are **indistinguishable from the client**. There is no transaction identifier, no resume, and no observable that separates them.

## 9.2 The evidence that this is operational, not theoretical

**[E]**

- **Postfix ships a log string that is itself a duplicate warning**: `timed out while sending end of data -- message may be sent more than once`. An MTA dedicating a message to this outcome is the strongest available evidence that it is real and unresolvable.
- **Postfix maintainers, on the mailing list**: *"The attempt timed out; it's impossible to know if the delivery actually succeeded or not."* / *"Postfix assumes 'not' in order to not lose mail."* — an explicit, documented at-least-once choice by the most-deployed MTA in the world.
- **Red Hat solution 3128991** documents the full lifecycle: deferred with that message, then *"After retries, the deferred mail can be sent successfully"* — i.e. the retry lands, and if the first attempt had committed, the recipient now has two.
- **GitLab #406769** and **MailKit #1875** (§6.2) are the application-layer instances.
- **aws-sdk-js #1913** shows the same shape one layer up: *"if for any reason there is an error while parsing the XML response… the retry mechanism causes the API call to be executed multiple times (1 + 3 in my case) even though the initial call was successful."* SES has no idempotency key, so this is unrecoverable at the SDK layer.

## 9.3 Transient vs permanent, and the retry-ownership question

**[N]** RFC 1123 §5.3.1.1: retry interval *"SHOULD be at least 30 minutes"*; give-up *"at least 4-5 days"*. This was written for **MTA relay**, not for application-level retry, and the distinction is routinely lost. **[I]** An application that retries a 4xx after two seconds is racing a queue it cannot see, on a schedule the standard explicitly rejects.

Greylisting (RFC 6647) is always 4yz, so it is never itself a duplicate source — but greylisting *after* DATA means paying the full transfer twice, and the RFC discourages it as *"substantially more expensive."*

**[E]** Every ecosystem already has a retry owner: Sidekiq (25 retries over ~20 days), BullMQ, ActiveJob, Celery, Laravel queues, Symfony Messenger. Django's own documentation directs users to *"offload email sending to asynchronous task queues."* **[I]** A mail library that implements its own retry loop is duplicating that machinery and will fight it for state. But there is a real residual gap: **job runners retry *exceptions*, and SMTP failures are structured and expected.** Sidekiq's stated doctrine is that *"retries are for unexpected errors."* Nobody exports the SMTP classification — per-recipient, transient vs permanent, retryable-after — as **data the job runner can act on**. That gap, not the retry loop, is the opportunity.

## 9.4 Deduplication: what exists, and what defeats it

**[D]** Receiver-side deduplication exists but is opt-in and narrow:
- **Cyrus** `duplicatesuppression` (default on) suppresses on a *"message-id/mailbox pair"*.
- **Sieve** RFC 7352's `duplicate` test keys on Message-ID with roughly a 7-day expiry.
- **Gmail / Outlook / Yahoo behaviour: UNVERIFIED in both directions.** Do not assume dedup exists at the major consumer providers.

**[I]** Both mechanisms that *do* exist are defeated by regenerating the Message-ID on retry — which is exactly what a library does when it mints the ID lazily inside `send()`. **The Message-ID must be minted once, at composition, and reused across every retry of that logical message.** This is the cheapest, highest-leverage correctness rule in the entire report, and it is violated by default in most libraries because ID generation is a serialization-time concern in their architecture.

Jakarta Mail makes it worse: **[E]** its open issue #595 reports that `UniqueValue.getUniqueMessageIDValue()` *"relies on millisecond timestamps, which can collide across processes"* — producing *duplicate* Message-IDs across distinct messages, which does not merely fail to help deduplication but can cause a *correct* deduplicating receiver to suppress a legitimate message.

## 9.5 Provider idempotency, verified

**[D, observed 2026-08-30]**

| Provider | Idempotency | Detail |
|---|---|---|
| **Resend** | **Yes** | `Idempotency-Key` header, ≤256 chars, **24h TTL**, scoped to method+endpoint; 409 `invalid_idempotent_request` / `concurrent_idempotent_requests`. **And `Resend-Idempotency-Key` as an email header over SMTP** — the only mechanism found anywhere that carries idempotency through an SMTP submission |
| **Loops** | **Yes** | ≤100 chars, 24h, 409 Conflict |
| Amazon SES | **No** | No idempotency token of any kind for sends; the v2 references, the FAQ and both troubleshooting pages were checked. **The brief's hypothesis of an SES duplicate-suppression window is not supported.** |
| SendGrid | **Unknown** | No mechanism found, and no explicit statement of non-support either |
| Postmark | **No** | *"At this time, Postmark does not currently support an idempotency key feature."* |
| Mailgun | **No** | Requested since 2017; listed "planned" July 2024 |
| Brevo | **UNVERIFIED** | `Idempotency-Key` appears only as an *example value* inside a `headers` object. Assume unsupported |

**[I]** Two of eleven providers offer real idempotency, and they disagree on key length, conflict behaviour and scope. There is no portable idempotency abstraction to build on; the honest design is a per-transport capability, surfaced explicitly, with the Message-ID as the universal fallback correlation key.

## 9.6 The nine rules a successor should encode

**[I]**, each traceable to material above:

1. Anything before the terminating dot is NOT SENT — retry freely.
2. Any explicit reply code, at any phase, is unambiguous.
3. Only the *absence* of a post-dot reply creates ambiguity, and no client-side information resolves it.
4. The end of RCPT TO is the last point of full per-recipient knowledge.
5. Partial acceptance is a success; reporting it as a failure is the primary duplicate hazard in application code.
6. Retry only what you can prove was not accepted; whole-send retry after partial acceptance duplicates deterministically.
7. Pin the Message-ID at composition and reuse it across retries; carry a provider idempotency key in addition where one exists.
8. Do not shorten the post-dot read timeout below ~10 minutes unless you have accepted the duplicate rate that follows.
9. Wrap **only** the send in the retryable unit. A failure in QUIT, in logging, in a post-send database write, or in the exception-construction path of a partial send must never re-trigger the send — this is the Sidekiq #3613 pattern, and it produces unbounded duplicates.

---

# 10. MIME and Message Edge Cases

The full catalogue is 25 subsections in `research/dossiers/09-*.md`. This section carries the rules with product consequences.

## 10.1 Structure

- **[N]** RFC 2046 §5.1.4: alternative parts are ordered in **increasing** faithfulness, and *"Receiving user agents should pick and display the last format they are capable of displaying."* Emit HTML first and a conformant client shows the plain text — silently. **[E]** Mozilla bug 574989 is the case where Thunderbird was *correct* and the sender was wrong; leniency only shipped in TB 49.0.
- **[N]** RFC 2387: for `multipart/related`, the `type` parameter is **required**; `start` is optional, and if absent the root is the **first** part. Put images before the HTML with no `start` and an image becomes the root.
- **[N]** RFC 2392: the `cid:` URL carries **no** angle brackets; the `Content-ID` header does. Getting this wrong is the single most common inline-image bug, and its symptom is doubly confusing: the image fails to render **and** appears as an extra attachment.
- **[I]** The canonical structure is `mixed( alternative( text, related( html, images ) ), attachments )` — `related` nests *inside* `alternative` because HTML-plus-resources is one compound alternative. Levels must collapse when empty, or clients see spurious single-part multiparts.
- **[N]** RFC 2183 §2: `Content-Disposition` is advisory — *"the MUA may use whatever presentation method it deems suitable"* — and §2.8 says unrecognized disposition types are treated as `attachment`. There is **no conformance requirement to honour `inline`**, which means "make this render inline" is not something any library can promise.

## 10.2 Encoding and the wire

- **[N]** RFC 2046 §5.1.1: boundaries are ≤70 characters excluding the leading hyphens, drawn from a restricted character set, and *"MUST NOT appear inside any of the encapsulated parts, on a line by itself **or as the prefix of any line**"*; nested multiparts need distinct boundaries; the CRLF preceding a boundary belongs to the boundary. **[I]** The "must not appear" rule is unenforceable without scanning the entire body, so every library generates random boundaries and relies on probability. A successor should either scan or state the assumption; silently relying on entropy is the status quo, not a design.
- **[N]** RFC 2045 §6: composite media types may only use `7bit`, `8bit` or `binary`. base64 on a container is a hard parse failure. Encoding is therefore a **per-leaf** decision, and one 8-bit leaf makes the whole message 8BITMIME-dependent.
- **[N]** RFC 6152 §3: 8BITMIME does **not** relax the line-length limit, and *"DOES NOT provide a means of transferring an object with the BINARY content-transfer-encoding."* Minified single-line HTML is the common violator of the 998-octet rule.
- **[N]** RFC 5322 §3.5: *"CR and LF MUST only occur together as CRLF."* **[N]** RFC 6376 §5.3: bare CR/LF *"MUST be converted… before the message is signed."* **[E]** PHPMailer #1285 is the live incident: `preSend()` set LF for the sendmail path on Linux, DKIM hashed LF, the wire carried CRLF, and every signature failed. **[D]** Python's `policy.default` compounds this — it *"follows the rules of the email RFCs except for line endings (instead of the RFC mandated `\r\n`, it uses the Python standard `\n`)"*. `smtplib.send_message()` re-generates with CRLF, so the SMTP path is safe; anyone serializing for storage, for a provider HTTP API, or for DKIM signing gets LF and a broken signature.
- **[N]** RFC 5322 §2.1.1: 998 octets MUST, 78 SHOULD. Folding is legal only where the grammar permits FWS, and **a fold without a following WSP is header injection**, not a fold.
- **[N]** RFC 2047: encoded-words are capped at 75 characters, *"A multi-octet character may not be split across adjacent 'encoded-word's"*, and whitespace **between** adjacent encoded-words is ignored — so two half-characters concatenate into mojibake. Chunking must happen on character boundaries *before* encoding. **[E]** Mozilla 1532668 records exactly this failure, with the detail that Thunderbird displayed its own broken output correctly, hiding the bug from its own developers.
- **[N]** RFC 2047 §5: encoded-words MUST NOT appear in an `addr-spec`, in a `quoted-string`, in `Received`, or **in Content-Type/Content-Disposition parameter values**. **[N]** RFC 2231 supplies the only legal mechanism (`filename*=UTF-8''…`). **[E]** But the illegal form is what much of the installed base parses, so mature libraries emit **both** — deliberate non-conformance as compatibility insurance. Mozilla 193439 records the client split and the detail that **Outlook silently renames to `ATT00045.txt` rather than erroring**, which is why the failure is so hard to diagnose.

## 10.3 Identity, time, and header multiplicity

- **[N]** RFC 5322 §3.6.4: Message-ID MUST be globally unique. **[N]** RFC 6409 §8.3: the submission server **SHOULD** add or replace it; §8.2: it **MAY** correct `Date`. **[I]** So the bytes you sent are frequently not the bytes delivered — which breaks client-side DKIM on those headers and breaks any correlation you stored. Symfony's `SentMessage::getMessageId()` exists for precisely this reason; Nodemailer excludes `Date` and `Message-ID` from DKIM signing *"because SES may modify these headers"* **[D]**. **A send result must return the identifier that actually shipped, not the one you composed.**
- **[N]** RFC 5322 §3.6: exactly one `Date`; only `Comments`, `Keywords`, optional `X-*` fields, trace fields and Resent- blocks may legally repeat. **[I]** A map-keyed header API makes legitimate duplicates impossible *and* permits an illegal duplicate `From` or `Subject` — the latter being a documented spoofing vector (§11). Trace fields are **prepended**, and reordering headers after signing breaks DKIM.
- **[D]** Python's `formatdate()` defaults to `-0000`, which per RFC 5322 means "UTC, originating zone withheld" — discarding real timezone information that the sender had.

## 10.4 Determinism

Byte-identical output requires four injectables: **clock, Message-ID generator, boundary generator, and line-ending/folding policy.**

**[D]** Only Nodemailer exposes all four (`date`, `messageId`, `baseBoundary` + `boundaryPrefix`, `newline`). MimeKit has the best *formatting* control but no injectable clock or RNG. Python requires the caller to set every value explicitly and its automatic boundary generation is undocumented and seedable only through the global `random` module. Symfony Mime offers no seam at all.

**[I]** Determinism is worth building not primarily for golden-file testing — for which §6.4 found no demand evidence — but because it is a **precondition for correct DKIM** (sign the exact bytes, once) and for **safe retries** (the same logical message must serialize identically, or receiver-side deduplication cannot work).

## 10.5 Size, streaming, and the limits nobody checks

**[I, arithmetic]** base64 inflates by 33.3%, plus ~2.6% for 76-character line breaks — roughly **1.37× on the wire**. Gmail's documented 25 MB ceiling therefore implies ~18 MB of raw attachment. **[N]** RFC 1870 makes `SIZE` a non-binding client *estimate*, so "message too large" typically surfaces at DATA, after the entire upload. **[N]** RFC 3030's BDAT removes dot-stuffing entirely and is a separate client code path, not a flag — and almost no library implements it.

## 10.6 The interop landmines worth naming

- **TNEF / `winmail.dat`** — produced only by Outlook's Rich Text format; it swallows real attachments and can leak the sender's `.pst` path. An inbound-parsing obligation, which MimeKit advertises as a differentiator **[D]**.
- **Calendar invitations** — `text/calendar; method=REQUEST` pulls in two opposite directions: **[E]** SwiftMailer #901 shows that stripping the `method` parameter breaks Outlook, while Mozilla 505024 shows that `text/calendar` inside `multipart/alternative` *"leaves no trace whatsoever"* in Thunderbird (open 7+ years, closed WORKSFORME). **[U]** The commonly-used compromise (alternative *plus* a mixed-level `.ics` attachment) is inferred from those two reports, not documented anywhere authoritative.
- **Header injection at the serializer** — **[E]** Nodemailer GHSA-268h-hp4c-crq3 (≤8.0.8, patched 8.0.9) proves the location: main header values *were* sanitized, but `list.*.comment` sub-fields were *"inserted into those prepared values without removing CR or LF characters."* The control must be one choke point at emission that **rejects** rather than strips, covering headers, parameters, display names, filenames, Content-IDs and sub-fields alike.

---

# 11. Security

## 11.1 The central finding

The security stream expected a grab-bag of unrelated bugs. What it found is far more uniform, and the uniformity **is** the finding:

> Nearly every header-, envelope- and command-injection vulnerability in mainstream mail libraries has the identical shape: **the library validates some fields reaching the serializer and not others, and the vulnerability is always in the field nobody enumerated.**

**[E]** Four instances, three ecosystems, one shape:
- **PHP `mail()`** — the manual states `$to` and `$subject` have CR/LF converted to spaces, while `additional_headers` *"can't be cleaned by the mail() function."*
- **Nodemailer GHSA-vvjj-xcjg-gr5g (2026)** — *"Unlike `envelope.from` and `envelope.to` fields (which receive CRLF validation), the `name` parameter bypasses all sanitization checks."*
- **Nodemailer GHSA-268h-hp4c-crq3 (2026)** — *"ordinary unprepared header values are normalized in the regular header-building path"*; `List-*` comments are "prepared" and skip it.
- **Symfony CVE-2026-45070** — *"validates and properly encodes parameter values, but does not validate parameter names."*

**[I]** Per-field validation is a **coverage** problem, and coverage problems fail monotonically as an API grows. Every new field is a new opportunity to forget. This is the single strongest architectural argument in the corpus for a total encoder with one emission-time invariant.

## 11.2 The two findings that sharpen it into a design rule

**[E] Jakarta Mail CVE-2025-7962 is decisive.** The address contained no CR/LF at validation time — the library **manufactured** them during Unicode-to-ASCII conversion, *after* validation. No boundary validator could have caught it. Only an invariant enforced at wire emission could.

**[E] The sendmail argument-injection bug has been rediscovered six times in a decade**: PHPMailer (CVE-2016-10033/-10045, 2016), zend-mail (CVE-2016-10034), SwiftMailer (CVE-2016-10074), lettre (RUSTSEC-2020-0069), Nodemailer (CVE-2020-7769), and **Symfony (CVE-2026-45068)** — fixed the last time by adding `--` to the argument list. A two-character structural fix that nobody generalized for ten years, because each instance looked like a local oversight rather than an architectural signal.

**[E]** One correction to the brief's premise: CVE-2016-10034 is **zend-mail / Zend Framework**, not PHPMailer. The PHPMailer pair is -10033 and -10045; the siblings are -10034 (zend-mail) and -10074 (SwiftMailer).

## 11.3 The vulnerability classes, and what an API can do about each

| Class | Key references | Root cause | Can an API make it unrepresentable? | Cost |
|---|---|---|---|---|
| **Header CRLF injection** | CVE-2024-6923, CVE-2012-0796, GHSA-268h-hp4c-crq3, CVE-2026-45070 | A header value is a `string`, and CR/LF are ordinary members of that type | **Yes, fully** — a total encoder plus no raw-header path | Low mechanically; the real cost is API breadth (typed constructors for every structured header) |
| **Envelope / SMTP command injection** | CVE-2015-8476, CVE-2021-23400, CVE-2026-30227, CVE-2026-45067, CVE-2025-7962, GHSA-vvjj-xcjg-gr5g | Any string placed in a command line can inject; RFC-valid addresses may contain line breaks | **Yes** — but only if enforced at *emission*, not construction | Low type cost; **requires narrowing below RFC 5322** |
| **Sendmail argument injection** | CVE-2016-10033/-10045/-10034/-10074, CVE-2020-7769, RUSTSEC-2020-0069, CVE-2026-45068 | A leading `-` is read as an option | **Yes, totally** — `--`, and never a shell | Two characters |
| **SMTP smuggling (outbound side)** | CVE-2023-51764/-51765/-51766, USENIX Sec '25, RUSTSEC-2021-0069 | Body forwarded verbatim; end-of-data ambiguity | **Yes** — normalize EOLs *then* dot-stuff, or base64 | Low; blocks legitimate raw-bytes resend |
| **Address parser differentials** | CVE-2019-16056, CVE-2023-27043, CVE-2025-13033, *Composition Kills* | Ambiguous grammar; parsers disagree | **Partly** — self-consistency yes; agreement with remote parsers, never | Self-consistency is free; refusing legal-but-exotic forms costs support burden |
| **Multiple `From` / header multiplicity** | *Composition Kills* A6–A8 | The format permits repeats and absence | **Yes on the sending side** | Very low — but it does not protect *recipients* |
| **EFAIL / MIME sandwich** | CVE-2017-17688, CVE-2017-17689 **[U — second ID from efail.de only]** | MUA concatenates parts and auto-fetches remote content | **No** — receiver-side | n/a |
| **multipart/alternative divergence** | RFC behaviour | The format is *designed* to show different content to different renderers | **No** — this is the feature | High if attempted |
| **Attachment filename encoding** | CVE-2020-13625, CVE-2026-45070 | Unescaped quoted parameter | **Yes, fully** — a correct RFC 2231 encoder | Very low |
| **Attachment semantics** (RTLO, double extension, zip bombs) | ATT&CK T1036.002 | The recipient's OS renders or executes | **No** — an attacker uses their own client | Low to add, near-zero real value |
| **HTML injection / tracking** | EFAIL; no library sanitizes | An opaque HTML string is serialized verbatim | **Partly** — type-separate text and HTML; **do not sanitize** | A sanitizer is a new parser, i.e. a new differential |
| **STARTTLS stripping** | CVE-2016-0772, CVE-2020-37248, RFC 8689 | Opportunistic by default; failure is non-fatal | **Yes** — implicit TLS default, fatal failure | Low technically, moderate in support load |
| **STARTTLS buffer injection** | USENIX Sec '21 (40+ CVEs), **CVE-2026-41319 (MailKit)** | The read buffer is not discarded at the TLS boundary | **Yes — by having no plaintext phase at all** | Very low; the strongest case in the corpus |
| **Certificate validation disabled** | CVE-2021-44549, GHSA-r7g4-qg5f-qqm2, **RUSTSEC-2026-0141 (CVSS 9.1)** | A mutable boolean, silent when off | **Mostly** — a verified-only constructor plus *observable* state | Low; lettre proves observability is the actual gap |
| **Credentials in logs** | `smtplib.set_debuglevel`, Nodemailer `debug`, Jakarta `mail.debug` | The logger sits below the layer that knows what is secret | **Yes** — redact inside the SASL state machine | Very low |
| **Secrets in DSNs / connection strings** | **[I]** | The password lives in a type everyone prints | **Partly** — a redacting wrapper type | Low |

## 11.4 The three tiers, stated as design doctrine

**[I]**

**Tier 1 — structurally unrepresentable.** Header CRLF injection; sendmail argument injection; STARTTLS buffer injection; credential logging; attachment filename encoding. Each has a **total** fix — an encoder with no failure mode, or the removal of a state transition. Unrepresentability requires three properties: **totality** (every input produces correct output), **no bypass path**, and **enforcement at emission rather than at entry**.

**Tier 2 — achievable only by narrowing below the RFC.** Envelope injection. CVE-2015-8476 states the problem in one sentence: *"valid email addresses may contain line breaks."* PHPMailer concluded in 2016 that safety *"requires breaking RFC compliance for sender addresses."* The quoted local-part is the universal blind spot — three libraries, three languages, one year (Nodemailer 2025, MimeKit 2026, Symfony 2026). **A successor must decide, explicitly and in public, that it does not accept every address RFC 5322 permits.**

**Tier 3 — only defensible, never eliminable.** Agreement with remote MTA and MUA parsers; certificate verification (a caller can always opt out). **[E]** RUSTSEC-2026-0141 shows what actually matters here: an inverted boolean silently disabled hostname verification in lettre for four years at CVSS 9.1, and it affected the *strict* configuration. The requirement is not a good default — it is **observability of the effective security state**.

**Out of scope entirely:** EFAIL, multipart/alternative divergence, attachment semantics, inbound smuggling.

**[I] A skeptical note that matters for scoping:** adding an HTML sanitizer would be a **net negative**. A sanitizer is a parser, and the parser-differential section is a demonstration that new parsers create new differentials. Type-separating text from HTML and refusing to interpret either is the safer position.

## 11.5 The hardest part is not technical

**[I]** Building the encoder is straightforward. The difficulty is **refusing, for years, to add the escape hatch every user will ask for.** Four separate 2026 advisories — Nodemailer's `raw`, its `List-*` path, its `jsonTransport`, and Symfony's parameter names — are all *second paths around a control that was itself correct*. Every "just let me set the raw header" feature request is a request to reintroduce Tier 1.

## 11.6 One finding produced by direct testing

**[E, tested against CPython 3.11.15 during this research]** `smtplib.data()` applies `_fix_eols` only to `str` input; for `bytes` it applies dot-stuffing alone, and Python's `(?m)^` does not match after a bare CR. So the sequence `<CR>.<CR><LF>` — precisely the smuggling variant that Cisco declined to fix, calling it *"not a bug, but a feature"* — passes through verbatim. **Scoping matters and was tested:** the high-level `send_message()` path is **safe**, because `BytesGenerator` normalizes bare CR first. Exposure is confined to applications handing self-built raw bytes to `sendmail()` — forwarding, stored `.eml` resend, and gateway code. **[U]** End-to-end exploitability against a live MTA was not demonstrated.

---

# 12. Fragmented-Solution Map

## 12.1 Problem → partial solution → gap

| Problem | Partial solution (verified adoption) | Explicitly out of its scope | The gap |
|---|---|---|---|
| Build MIME | mail-builder (1.18M), mimetext (6.8M/mo), Python `email.message`, **MimeKit (310.1M)**, symfony/mime, mailcomposer, libmime (28.3M/mo) | mail-builder: *"does not support sending or parsing"*; Python: *"specifically **not** designed to do any sending"*; **Go's stdlib has no builder at all** | The builder is blind to the session it feeds — encoding is chosen without knowing whether 8BITMIME or SMTPUTF8 was negotiated |
| Parse MIME | mailparser (17.9M/mo, **maintenance mode**), mailparse-rs, mail-parser, MimeKit | Building, in Node and Rust | Rust has two rival parsers, no shared header substrate, and no round-trip guarantee with any builder |
| Speak SMTP | Go `net/smtp` (**frozen**), aiosmtplib (16.3M/mo), lettre, mail-send, emailjs | *"The smtp package is frozen and is not accepting new features"* — no DKIM, no MIME | Per-recipient RCPT outcomes collapsed to a boolean; 4xx vs 5xx untyped |
| See what was sent | **Mailpit** (10.2k★, v1.30.3 Jun 2026), MailHog (16k★, **dead since 2020**), MailCatcher, smtp4dev, GreenMail, aiosmtpd (1.9M/mo), Django `mail.outbox`, Nodemailer stream transport, `Mail::fake()` | Framework fakes expose **objects**, not bytes; **only Mailpit ships failure injection** (*"Chaos feature to enable configurable SMTP errors to test application resilience"*) | Nothing gives both typed assertions **and** exact wire bytes; per-recipient assertion is effectively absent; the cross-language answer (Testcontainers Mailpit) is an **unofficial community module** |
| Validate addresses | email-addresses (5.7M/mo), python email-validator (**235M/mo**), email_address-rs (21M, stale since 2024-07), Zod (**ships four different regexes**) | *"This library does not validate email addresses — we can't really do that without sending an email"*; deliverability checks off by default | Four distinct questions, four answers, and **zero linkage to the actual `RCPT TO` string** |
| HTML that survives Outlook | MJML (8M/mo, **Sinch-owned**), react-email (15M+/mo, **Resend-owned**), juice (13M/mo), premailer (125.5M lifetime), Foundation for Emails (feature-frozen) | Sending, universally | Output is a bare string; the MIME structure it implies is re-derived by hand every time |
| Retry | Sidekiq (25 retries/~20 days), BullMQ (32.4M/mo), ActiveJob, Laravel queues, Symfony Messenger | Django: *"Offload email sending to asynchronous task queues"* | Job runners retry **exceptions**; the SMTP classification (per-recipient, transient/permanent, retry-after) is never exported as data |
| Pool connections | Nodemailer `pool` (5 conns / 100 msgs), lettre (on by default), Django's single reusable connection, `@upyo/pool` | Django does not pool | The same documented complaint everywhere — the transport must outlive the request. lettre: *"connection reuse is not possible if the SmtpTransport instance is dropped after every email send"* |
| Reach the inbox | mailauth (1.3M/mo), mail-auth-rs, Symfony `DkimSigner` (**inside Mime, not Mailer**), MimeKit DKIM/S-MIME/PGP, **OpenDKIM dormant since 2015** | Reputation is receiver-side | Google's Feb 2024 rules make success a **Postmaster Tools spam-rate figure** (<0.30%). No builder validates RFC 8058 one-click-unsubscribe conformance |
| Run outbound mail | Postfix, Exim, Haraka (5.6k★), Stalwart (14.4k★), Maddy (6k★, no release ~15 months), Postal (16.8k★), Cuttlefish (**shells out to Postfix**) | Haraka: *"not a mail store, an LDA, or an IMAP server"* | Nothing provides durable, observable, per-recipient delivery **without running an MTA** — except commercial ESPs |

## 12.2 The graveyard

This is the most important section of the report for anyone about to start building.

**[E] The Rust `mail` crate family (1aim → dac-gmbh)** is the closest prior attempt to the Mailphase thesis found in any language. A facade over `mail-core` (a `Mail` type with create/modify/encode), `mail-headers`, `mail-smtp`, `mail-template` (Handlebars) and `mail-internals`. The authors' own description: *"a modular Rust library for creating, modifying and then encoding mails"*, and *"At 1aim, we are already using mail in production."* They even named the missing piece themselves: *"It currently does not support parsing mails, but is designed in a way that decoding capabilities could be easily added."*

**Status: v0.7.0, last updated 2020-06-06, 167 recent downloads, and `github.com/dac-gmbh/mail` returns 404. The code is gone from GitHub entirely.**

Also confirmed dead or stalled:
- **vSMTP** — "next-gen MTA written in Rust", 144 recent downloads, last release 2023-03-31, **repo 404**.
- **FluentEmail (.NET)** — literally *"All in one email sender for .NET and .NET Core"*, with Razor and Liquid templating, SMTP/SendGrid/Mailgun/Mailtrap/MailKit senders and DI integration. **14.8M lifetime downloads, last release 2022-03-17**, four years stalled while still averaging ~4,300 downloads/day.
- **MailHog** — **verified NOT archived**, contrary to common belief: a normal public repo, 16k stars, 219 open issues, last release **2020-08-11**. Mailpit's own docs say it was *"originally inspired by MailHog which is no longer maintained."* The npm client still pulls ~145k/month — CI pipelines talking to a server with no security update in six years.
- **OpenDKIM** — *"laid dormant since 2015"*; cannot do RFC 8301 or RFC 8463 Ed25519. The canonical implementation of email's most security-critical mechanism stopped a decade ago.
- **Nylas sync-engine** — 3.5k★, last release January 2017, README now points at the hosted product. The open-source-to-hosted pivot in its purest form.
- **Marrow Mailer / TurboMail**, **envelopes** ("Mailing for human beings", last release 2013), **gomail**, **jordan-wright/email**, **MailCore2** (2020), **VMime** (a textbook statement of this thesis from ~2004), **libetpan**, **Apache Commons Email** (still at 2.0.0-M1), **flanker** (Mailgun's, last release 2024-04-08).

**[E] The one successful succession in the corpus is SwiftMailer → Symfony Mailer**, archived 2021-11-17 with *"Please, move to Symfony Mailer at your earliest convenience."* It worked because **one sponsor owned both the predecessor and the successor**. That is the only observed mechanism by which an incumbent mail library has ever been replaced.

**[E] Living claimants.** Upyo (`@upyo/core`) is the closest thing alive to the thesis: cross-runtime, **discriminated-union results**, with `@upyo/pool`, `@upyo/retry`, `@upyo/mock` and `@upyo/opentelemetry` as separate packages, and explicitly no MIME parsing or receiving. **18,928 downloads/month against Nodemailer's 84,473,143 — 1:4,460.** Also: python-emails (741k/mo), Simple Java Mail, wneessen/go-mail, Swoosh and Bamboo in Elixir.

## 12.3 Why no unified successor emerged — ranked by evidential support

1. **STRONG — the unified design already exists, shipped as a package *family*, on purpose.** Reinman ships nodemailer + mailparser + libmime + smtp-server + mailauth + imapflow. Stalwart Labs ships mail-builder + mail-parser + mail-send + mail-auth. Stedfast ships MimeKit + MailKit. The ~50M MimeKit-over-MailKit delta proves one in five consumers wants exactly that separation. **This is a stated architectural position, not neglect** — and it means "unified" is a *weaker* pitch than the thesis assumes.
2. **STRONG — "success" is receiver-defined, so explicit outcomes require becoming a service.** Symfony states its own limit: *"Symfony Mailer considers that sending was successful when your transport … accepts the mail for further delivery."* Every project that modelled real outcomes (Postal, Cuttlefish, EmailEngine, Haraka) crossed into being a server. A library can honestly type `Accepted | Deferred(4xx) | Rejected(5xx) | PerRecipient[…] | Unknown` — a genuine improvement — but never `Delivered | Bounced | Spam`.
3. **STRONG — retry belongs to the job runner, and every ecosystem has one** (§9.3).
4. **STRONG — the money funds the funnel, not the runtime.** MJML is owned by Mailjet/Sinch; react-email by Resend; Ethereal by EmailEngine; Forward Email sponsors Reinman. `resend` on npm pulls 39.6M/month — more than mjml, juice and mailparser combined. Against that, Stedfast's sponsors page shows **17 active sponsors at $5–10/month** for libraries with 570M combined downloads.
5. **MODERATE-STRONG — incumbents are "finished", and quality suppresses succession.** `email_address` (Rust): 21M recent downloads, no release since 2024-07. Go's `net/smtp`: formally frozen. A successor inherits only risk. Bus factor is severe but **latent**, and latent risk does not drive migration.
6. **MODERATE-STRONG — the MIME cost is large, bounded, and already paid once per language.** Stedfast on pre-MimeKit .NET: libraries parsed `String` rather than `Stream` and so *"failed to handle real-world non-compliant messages"*, taking *"minutes"* where gigabytes should take seconds. Not irreducible — but a multi-year adversarial cost with no buyer, which is exactly why the graveyard is full of company-funded attempts.
7. **MODERATE — ecosystems are siloed and MIME knowledge does not port.** There is no zlib or OpenSSL equivalent for MIME. Node solved it internally with `libmime` only because one author owned both halves.
8. **MODERATE — the market revealed a preference for narrow tools.** Zod, at a billion downloads a month, refused to pick one email regex and shipped four.
9. **MODERATE — prior attempts died of sponsor attrition, not technical failure.** No graveyard entry was outcompeted, and none announced a technical wall.
10. **MODERATE — for 95% of users, `resend.emails.send({...})` is the entire surface they want.**

**Explicitly rejected explanations:** "MIME complexity is irreducible" (three maintainers reduced it); "nobody wants better testing" (Mailpit's Chaos feature and the ten-plus fake servers say otherwise); "nobody has tried" (falsified by §12.2).

---

# 13. Compatibility Surface and Migration

## 13.1 Classification

### MUST PRESERVE

- **`send(message)` as the one-line path.** Every incumbent has it; every tutorial teaches it. A successor that requires a five-call pipeline for the common case will not be adopted, regardless of correctness.
- **A builder or object-literal message with `to`/`cc`/`subject`/`text`/`html`/`attachments`.** This vocabulary is universal across all seven ecosystems.
- **Configuration by host/port/credentials, and by URL/DSN.** Symfony's DSN model made multi-provider configuration a solved deployment problem and has been widely copied.
- **Attachments from a path, from bytes, and from a stream.**
- **`Reply-To`, custom headers, and inline images via CID** — all three are load-bearing in real applications.
- **A no-op / capture transport for tests.** Django's `mail.outbox`, Nodemailer's stream and JSON transports, Laravel's `Mail::fake()`.

### SHOULD IMPROVE

- **The result type** — from `bool`/`int`/`void`/free-form string to a total, typed, per-recipient value. This is the product.
- **Error taxonomy** — preserve the SMTP code, the RFC 3463 enhanced status code, the phase, and a transient/permanent classification. go-mail is the existing high-water mark.
- **Timeouts** — per-phase, with defaults derived from RFC 5321 §4.5.3.2 rather than from a single round number.
- **TLS defaults** — fail closed, and make the *effective* security state observable (the RUSTSEC-2026-0141 lesson).
- **Bcc** — envelope-only by default, with the RFC 5322 §3.6.3 strategies as an explicit, named choice.
- **Observability** — a redacted protocol transcript by default, plus structured spans.
- **MIME structure** — the tree should be *inferable* for the common case but *inspectable and overridable* always, with the chosen structure reported. Spring's documented mode trade-off is the model for honesty here.

### SHOULD REPLACE

- **Exceptions as the partial-failure channel.** Replace with a returned value; reserve exceptions for programmer error and genuinely exceptional conditions.
- **`fail_silently`-style boolean error suppression.** Django's core team has already published the argument (§4.3, observation 11).
- **Stringly-typed configuration for behavioural decisions** (`mail.smtp.sendpartial`, `SMTPOptions`, `secure: false`).
- **Raw-header escape hatches.** Replace with typed constructors for structured headers, and an explicitly-named, explicitly-dangerous path for the residue — if one is offered at all.
- **Silent MIME-structure inference with no report of what was chosen.**

### MUST NOT REPEAT

- Validating some fields and not others (§11.1).
- Generating the Message-ID at send time rather than at composition (§9.4).
- Reporting partial success as failure (§8.3).
- Logging credentials by default (§11.3).
- Opportunistic TLS that silently continues in cleartext.
- `int`/`bool`/`void` as a send result.
- Charset defaults that are not UTF-8.
- Timeouts of `None`/infinite, and timeouts far shorter than the post-dot recommendation.
- Non-deterministic Message-ID generation that can collide (Jakarta #595).

## 13.2 Should provider HTTP APIs be unified or adapter-based?

**The evidence answer is: adapter-based, with loud refusal — never a unifying abstraction that silently degrades.**

Five mature abstractions (Symfony Mailer, Laravel, Django + django-anymail, Nodemailer transports, Novu) leak in the **same four places**: provider taxonomy (tags/categories/metadata/message streams), templates with per-recipient substitution, tracking overrides, and result/error semantics.

**[E] The canonical leak** is Symfony's own documentation: *"If a transport doesn't support these features, they are converted to custom headers (e.g. `X-Tag`, `X-Metadata-Color`)."* The same application code produces a real provider tag or an inert header depending on the DSN, with **no error**. The docs even concede a vocabulary collision: *"Amazon refers to this as 'tags', but Symfony calls it 'metadata'."*

**[E] The abstraction must be re-opened for every provider feature.** Symfony #35047 added `TagHeader`/`MetadataHeader` because Postmark and Mailgun encode tags differently; PR #42941 added a provider-specific `MessageStreamHeader` for Postmark. Drupal #3511206 (2025) shows the endpoint: a user could not set `X-PM-Message-Stream` through the DSN and had to drop to `getHeaders()->addHeader()`.

**[E] Anymail is the model to copy, because it is honest.** It lists SendGrid as *Unsupported*. Its footnotes record precise capability gaps — *"The ESP supports tracking, but Anymail can't enable/disable it for individual messages"* (SES, Brevo, Mailtrap, Resend); Postmark raises `AnymailUnsupportedFeature` on more than one tag; and **SES templated sends lose "Attachments and inline images" and "Alternative parts"** — a capability cliff triggered by an unrelated-looking option. Its `esp_extra` is documented as an escape hatch and explicitly non-portable.

**[I] The rule: loud beats silent.** Anymail raises; Symfony rewrites to `X-Tag`. A successor should refuse to send rather than silently degrade, and should expose capability discovery so the refusal can be anticipated rather than discovered in production.

**[E] Two further findings that constrain the adapter design:**
- **`+api` and `+smtp` are different transports, not styles of the same one.** Same provider, different ceilings (SendGrid: 1,000 recipients via API vs a 10,000 hard limit over SMTP; Gmail: 500 vs 100), different encodings (a `Tag` field vs an `X-PM-Tag` header; SendGrid's `X-SMTPAPI` capped at **1,000 characters per line**), different observability (Resend: *"We currently don't provide SMTP server logs"*), and different dependency graphs (symfony-docs #18386: API transports need `symfony/http-client`, and the failure *"might not be discovered until deploying"*).
- **Abstractions cap below their providers.** Novu limits attachments to 20 MB against SES's and Resend's 40 MB and Postmark's 50 MB, and documents that *"Empty `to` fields with `cc`/`bcc` are only supported on Custom SMTP (Nodemailer)"* — a plain BCC-only send is expressible over SMTP and not over the provider APIs.

**[I] What abstraction demonstrably wins:** the common core (recipients, subject, bodies, attachments), test and development transports, composite `failover`/`roundrobin` transports, credential normalization, and MIME construction. **What it loses:** everything a provider sells as a differentiator. Mailphase should own the first list completely and expose the second through named, typed, per-adapter extensions.

## 13.3 Migration feasibility

**[I]** There is no single dominant API shape to imitate, which cuts both ways. Nothing forces a successor into a bad shape — but nothing gives it a free migration path either. The realistic mechanisms, in descending order of evidenced success:

1. **Own both sides** — the only observed successful succession (SwiftMailer → Symfony Mailer). Not available to a new entrant.
2. **Be a drop-in transport under an existing framework's abstraction** — a Django `EMAIL_BACKEND`, a Symfony transport, a Nodemailer-compatible `sendMail()`. This buys adoption without asking anyone to rewrite call sites, and is the highest-leverage distribution move available. **[I]** It also caps the value delivered, since the framework's own result type erases most of what Mailphase would return.
3. **Win the new-project decision** on ergonomics and typing, and accept that the installed base migrates on its own schedule or never (SwiftMailer's 1.9M/month, five years dead, is the cautionary datum).

---

# 14. Falsification: The Case Against Mailphase

This section is written adversarially, on purpose. It is the strongest case the corpus supports against building Mailphase at all, followed by the strongest case against building it as scoped in the thesis.

## 14.1 The eight challenges

### 14.1.1 "Nodemailer / MailKit / Jakarta Mail are already sufficiently definitive."

**Partly true, and more true than the thesis assumes.**

**[E]** Nodemailer has **one open issue** against 17.6k stars and 22.3M weekly downloads, is MIT-0 licensed, and already exposes the four determinism injectables nobody else has. MimeKit and MailKit have **12 and 9** open issues against 570M combined downloads, ship credential redaction on by default, offer `CancellationToken` throughout, and have the best MIME format control in existence. These are not decaying artifacts; they are two of the best-maintained libraries in any category.

The honest reading is that **the incumbent quality is bimodal**. .NET, Node and Rust have healthy incumbents. The JVM has an ubiquitous-but-slow one plus an excellent single-maintainer wrapper. Go has **no healthy incumbent by adoption** — its star leader has been dead since 2016 and the stdlib is frozen. PHP has a very healthy framework implementation (Symfony) and a 112M-install library that still defaults to ISO-8859-1. Python has stdlib inertia plus a certificate-verification default that is unsafe.

**[I] So "the incumbents are sufficient" is false as a blanket claim and true in the three ecosystems with the most developers.** That is a serious problem for a product whose pitch is universal.

### 14.1.2 "SMTP is declining; provider APIs are the real target."

**False as stated, but true in a way that damages the thesis differently.**

**[E] Evidence for decline:** Exchange Online removed basic auth for seven protocols on 2022-10-01, with Microsoft's own note that *"no one (you or Microsoft support) can re-enable Basic authentication in your tenant"*; SMTP AUTH basic-auth retirement is scheduled, repeatedly slipped, and currently planned as disabled-by-default at end of December 2026 with final removal in H2 2027 **[U — from two agreeing dated secondaries; first-party techcommunity posts render as SPAs and could not be read]**. Google turned off less-secure-app access on 2025-03-14: *"CalDAV, CardDAV, IMAP, SMTP, and POP will no longer work with legacy passwords."* All three hyperscalers block outbound port 25 **[D]**.

**[E] Evidence against decline, which is stronger:** Microsoft **built a new SMTP endpoint and put basic auth on it** — High Volume Email at `smtp.hve.mx.microsoft:587`, with recipient and message rate limits documented as *"None"* **[D]**, and basic auth on HVE reportedly extended to September 2028 **[U]**. Azure's own answer to Azure's own port-25 block is *more SMTP*: *"Connections to authenticated SMTP relay services are typically on TCP port 587 and isn't blocked"*, pointing at a new Entra-authenticated relay. Resend — API-first, founded 2023 — shipped SMTP months after launch and in 2025 exposed its newest correctness primitive **as an SMTP header** (`Resend-Idempotency-Key`). Google's SMTP relay out-scales Google's own API (10,000/day vs 2,000/day). Every ESP surveyed ships an SMTP relay on the same credentials. And `nodemailer` alone at ~20M weekly is **82% of the summed downloads of every major provider SDK**, while `django-anymail` is only ~6.9% of `django`, implying **roughly 93% of Django projects have never swapped the SMTP default** **[E]**.

**[I] The accurate statement is that "SMTP is declining" is true only of *password-authenticated submission* and *anonymous port-25 origination*. The protocol is being re-platformed, not retired.**

**But here is the damaging part for the thesis.** What HTTP APIs actually *won* is the **observability** layer — and Postmark says so in its own documentation, listing the REST API's advantages as immediate success/error, synchronous notification when a recipient is deactivated for a hard bounce, batch, and retry-friendly clients. All four are about *knowing what happened*. **[I] That is precisely the territory Mailphase proposes to claim. Mailphase's core differentiator is competing not with SMTP libraries but with the reason people leave SMTP libraries** — and the providers offer something a library structurally cannot: an asynchronous event stream that answers "did it arrive?".

### 14.1.3 "MIME is too complex to simplify safely."

**False, but expensive.** **[E]** Three maintainers have demonstrably reduced it (MimeKit, Nodemailer/libmime, Stalwart). The cost is not algorithmic complexity; it is **adversarial-input hardening against a non-conforming installed base**, paid over years. **[I]** For a *composer* — which never parses hostile input — the cost is dramatically lower than for a parser. This is the single strongest argument for excluding parsing from v1, and it is also why the graveyard is full of *composers* that died of sponsor attrition rather than technical failure.

### 14.1.4 "Explicit phase modelling becomes too verbose."

**True, and §7.3 shows the thesis over-reached here.** Fifteen of sixteen SMTP phases are already unambiguous. A `Compose → Serialize → Connect → Envelope → Submit → Result` pipeline exposed as six required call sites imposes a per-call-site cost on every user to make **one** transition honest. **[I] The verbosity objection is correct, and the correct response is not to defend the pipeline but to move the explicitness into the *result type*, where it costs the caller nothing until they inspect it.** This is the largest single correction the falsification exercise makes to the thesis.

### 14.1.5 "Partial-failure concerns are too rare to matter."

**Mostly true for the modal user, and false for the users who matter.** **[I]** The modal send is one recipient, one transactional message, one provider. Partial acceptance cannot occur with one recipient. Duplicate delivery from post-dot ambiguity requires a network anomaly at a specific instant.

**[E] But**: the *library-manufactured* partial-failure hazard (Jakarta and PHPMailer delivering then throwing) fires **deterministically** on any multi-recipient list containing one bad address — no anomaly required. And the retry-duplicate chain is demonstrated in production at GitLab, Sidekiq, MailKit and Trend Micro. **[I] The honest framing: rare per send, common per system, and catastrophic per incident.** That is a real but *narrow* market — it describes teams sending to lists at scale, who are also exactly the teams most likely to have already moved to a provider API with its own event stream.

### 14.1.6 "Deliverability is outside a library's control, which caps differentiation."

**True, and it caps more than expected.** **[N]** Custody transfer means a library's authority ends at the final reply. **[E]** Google's Feb 2024 bulk-sender rules make success a Postmaster Tools spam-rate figure below 0.30%. Nothing in a library can move that number except correct SPF/DKIM alignment and RFC 8058 conformance — both of which are *message construction* concerns, and both of which are already handled by mailauth, Symfony's DkimSigner and MimeKit.

**[I]** The ceiling on Mailphase's value is therefore lower than a naive "we make email reliable" pitch implies, and the pitch must never imply it. What remains genuinely ownable is: *the bytes are correct*, *the outcome is honestly typed*, and *nothing is silently unsafe*.

### 14.1.7 "Is a six-month production-grade v1 feasible?"

**No, as scoped in the thesis. Yes, for a deliberately narrowed v1.**

**[I]** Infeasible in six months: MIME parsing; three language implementations; a provider-adapter suite beyond two or three; DKIM crypto written from scratch; anything touching inbound mail or DSN correlation.

Feasible in six months, for one language, by an experienced team: a correct-by-construction composer with a total encoder; deterministic serialization with all four injectables; an SMTP client with per-phase timeouts, fail-closed TLS, redacted transcripts and a total result type; two provider adapters built on the honest-refusal model; and a test harness that asserts on both typed structure and exact wire bytes.

**[E] The evidence for this split is the graveyard**: every unified attempt that died had a *broader* scope than that list, and none died of the narrow part.

### 14.1.8 "Can Rust, TypeScript and Python each stay idiomatic while remaining semantically equivalent?"

**Partly, and the divergence lands exactly on the product's core claim.**

**[I]** A total send result is native to Rust (`enum` + `match`) and to TypeScript (discriminated unions + exhaustiveness checking). It is *not* native to Python, where the ecosystem convention is exceptions and where competing with `email.message` means competing with the standard library. Django alone is 50.8M downloads/month of pre-existing convention.

So a three-language Mailphase would offer its headline feature idiomatically in two ecosystems and awkwardly in the third — while paying the full MIME cost three times. **[E] This is exactly the pattern the fragmentation research identified as the reason no cross-language successor exists: MIME knowledge does not port, and there is no zlib-equivalent to share.**

## 14.2 The strongest single case against, assembled

Stated as an adversary would state it:

> Mailphase is a correctness product in a category that does not pay for correctness. The three largest ecosystems already have healthy, free, well-designed incumbents whose maintainers made the modularity choice Mailphase would market as innovation — and made it deliberately, as a stated position. The one live project that already implements Mailphase's headline feature, typed send results, has 18,928 monthly downloads against Nodemailer's 84 million: the idea has been tested in market and the market did not move. The measurable pain is real but narrow: it is severe per incident and rare per send, and the teams who feel it most are precisely the teams already migrating to provider APIs that answer the "did it arrive?" question a library structurally cannot. Meanwhile the cost is front-loaded and unavoidable: adversarial MIME hardening, paid per language, against an installed base that will never conform. The graveyard contains a Rust library that stated this exact thesis, shipped it, ran it in production at its sponsor, and is now a 404 — and it did not lose to a competitor, it lost its funding. The economics are documented: MJML belongs to Sinch, react-email belongs to Resend, and the best MIME library in the world is supported by seventeen people paying five dollars a month. Nothing in the evidence suggests a superior email library is a thing anyone buys. It is a thing the ecosystem accepts for free from whoever was going to build it anyway.

## 14.3 What survives that case

**[I]** Four things, and they are the reason the verdict is GO WITH REVISED SCOPE rather than NO-GO:

1. **The injection-elimination argument is not a preference, it is a proof.** §11.1 establishes that per-field validation fails monotonically, and §11.2 provides a case (CVE-2025-7962) where no boundary validator could have worked. A total encoder with an emission-time invariant is *categorically* better than what every incumbent does, and no incumbent can adopt it without a breaking change. This is a genuine, defensible, durable technical advantage.
2. **The typed-result idea being untested in market is not the same as being rejected by it.** Upyo is a young, single-maintainer project with no distribution strategy. The evidence supports "unproven", not "disproven" — and the falsification exercise must not overclaim in the other direction either.
3. **The measured demand is in MIME, not in sending** (§5.4), and that demand is *already proven* at 751M and 310M installs. A product centred there is aiming at a market that visibly exists, rather than at one that must be created.
4. **Nothing in the corpus suggests the problems are getting easier.** The standards are mid-revision and blocked in queue; the auth mechanisms required by the two largest providers are registered obsolete; four injection advisories landed in 2026 alone in libraries that had already fixed the same class once.

**[I] The correct conclusion is not "build the thesis" and not "abandon it", but: build the half that has proven demand and a provable technical edge, in one language, and let adoption evidence decide everything else.**

---

# 15. Competing Idealized Product Models

Four models were derived and evaluated against the evidence. Each is stated with what it optimizes, what it costs, and what the corpus says about it.

## 15.1 Model A — Familiar builder + explicit result

`Message` built with a fluent or literal API; one `send()`; the innovation is entirely in the **returned value**, which is total and typed.

**Optimizes:** adoption. Zero new concepts at the call site; the correctness improvement is free until inspected.
**Costs:** the serialization and session phases remain implicit, so users cannot pre-serialize, sign externally, or inspect the wire bytes without a second API.
**Evidence:** §14.1.4 (verbosity objection is real), §13.1 (`send(message)` is MUST PRESERVE), Upyo's discriminated-union results as an existence proof.

## 15.2 Model B — Phase-oriented pipeline

`Compose → Serialize → Connect → Envelope → Submit → TransportResult`, each step a distinct call and a distinct type.

**Optimizes:** honesty. Every phase is visible; the custody boundary is structural.
**Costs:** a six-call-site tax on every user to make one transition honest. **[I] The evidence directly contradicts this model as a default**: fifteen of sixteen phases are already unambiguous (§7.3), and no incumbent's users have asked for phase exposure — the pain corpus contains zero requests for it.
**Verdict:** wrong as the primary surface; **right as the underlying architecture**, which Model D exploits.

## 15.3 Model C — Immutable message + transport transaction

An immutable, already-serialized `Message` value (bytes + metadata) is handed to a `Transaction` object that owns envelope, session and per-recipient state, and yields a result.

**Optimizes:** exactly the two things the evidence says matter most. Serialization happens **once** (the DKIM requirement, **[N]** RFC 6376 §3.4), and envelope state is **first-class** (the Bcc, VERP and `<>` requirement, §2.2). It also naturally separates the two markets: the immutable message is independently useful without any transport (the 751M/310M finding).
**Costs:** two concepts instead of one; users must learn that a message is not a send.
**Evidence:** strongest overall support in the corpus.

## 15.4 Model D — Capability-oriented mail system

Transports declare capabilities (8BITMIME, SMTPUTF8, per-recipient results, idempotency, raw MIME, tags); the message declares requirements; the system reconciles them and **refuses loudly** where they cannot be met.

**Optimizes:** the provider-abstraction problem, which §13.2 shows is the place every existing abstraction leaks. It is also the only model that correctly handles the EAI rule — **[N]** no in-transit downgrade, so a UTF-8 address makes the whole send conditional on the peer's EHLO — and the only one that can express "this adapter cannot do what you asked" instead of silently emitting an `X-Tag` header.
**Costs:** capability negotiation is a real concept with real surface area; over-applied, it becomes an ontology nobody wants to learn.

## 15.5 Recommendation

**Model C as the architecture, Model A as the default surface, Model D confined to the transport boundary.**

Concretely: an immutable message that serializes once and is independently useful; a transaction object that owns envelope and per-recipient state; a one-call `send(message)` convenience that constructs the transaction for the common case and returns the same total result; and capability declaration limited to the transport/adapter seam, where refusal must be loud (§13.2).

Model B's pipeline is preserved as *the internal decomposition and the debugging view* — every phase is nameable in the result and traceable in the transcript — without being a call-site tax.

---

# 16. Recommended Product Doctrine

Twenty-eight positions. Each traces to evidence; where the evidence is insufficient the position is marked **OPEN** and repeated in §21.

**1. Archetype definition.** Mailphase's archetype is *message construction and submission with honest outcomes*: layers (A) through (G) of §2.1. Layers (H) through (K) — queueing, delivery, DSN, deliverability — are explicitly outside its authority, and the product must never use language that implies otherwise.

**2. Product thesis (revised).** *Composing an email correctly and knowing what happened when you sent it are two different problems, and both are currently solved by accident.* Mailphase makes the first correct by construction and the second explicit by type. It does not make email arrive.

**3. Message vs envelope.** Two distinct objects, always. The envelope is derived from the message by an explicit, named, inspectable rule — never implicitly. `<>` must be representable as an envelope sender and impossible as a `From`. **[N: RFC 5321 §2.3.1, RFC 3464 §2]**

**4. Composition.** Immutable message values; builders produce them; nothing mutates after serialization. Header order is deterministic and preserved. Structured headers have typed constructors; there is no general `addHeader(string, string)` on the safe path. **[E: §11.1]**

**5. MIME.** The structure is *inferred* for the common case and *inspectable and overridable* always, and the chosen structure is **reported back**. The canonical inference is `mixed(alternative(text, related(html, inline)), attachments)` with empty levels collapsed. Spring's documented client trade-off is the model for honesty: when a structure choice has known client consequences, say so in the API surface, not only in the docs. **[N: RFC 2046 §5.1.4, RFC 2387; E: Spring, Swiftmailer #434]**

**6. Address model.** A parsed address type with separate display name and addr-spec; construction validates; **serialization enforces**. Mailphase accepts a deliberately narrowed subset of RFC 5322 — this is a published position, not an accident — and documents exactly what it refuses and why. Quoted local-parts containing anything that could reach a command line are refused. **[E: CVE-2015-8476, §11.4 Tier 2]**

**7. Body alternatives.** Text and HTML are distinct typed fields, never one string with a flag. Ordering is enforced by the type, not by list position, so inverting plain and HTML is unrepresentable. **[N: RFC 2046 §5.1.4]**

**8. Attachments and streaming.** Sources are path, bytes, or stream. Filenames are encoded with RFC 2231 and, by default, dual-encoded for the installed base — with the dual encoding as a named, switchable policy, since **[U]** whether current Outlook still requires it is unverified and is a live research gap. Content-ID handling makes the bracket rule unrepresentable-if-wrong. Streaming is supported end to end so a 40 MB attachment never requires 55 MB of buffered base64 in memory. **[N: RFC 2231, RFC 2392; E: Mozilla 193439, 309566]**

**9. Serialization.** Deterministic and total. Four injectables: clock, Message-ID generator, boundary generator, line-ending/folding policy. CRLF always on the wire. Serialization happens **once**, and the resulting bytes are addressable, storable, and re-sendable. **[N: RFC 5322 §3.5, RFC 6376 §5.3; E: PHPMailer #1285]**

**10. Transport abstraction.** A narrow interface — take serialized bytes plus an envelope, return a total result — plus a capability declaration. Adapters never rewrite semantics silently; unsupported features are **refused**, following Anymail rather than Symfony. **[E: §13.2]**

**11. SMTP lifecycle.** Modelled internally as the full state machine of §7.2, exposed in results and traces as a **phase name** rather than as required call sites. Every failure carries the phase it occurred in. **[I: §14.1.4]**

**12. Connection reuse.** Pooling is supported and explicit, with the transport's lifetime owned by the application, not by the send call (lettre's documented complaint). A connection that experiences a protocol-level anomaly is **discarded, not reused** — the SwiftMailer #1265 lesson. **[E]**

**13. TLS and authentication.** Fail closed. Implicit TLS on 465 preferred; STARTTLS supported with failure fatal by default; the buffer discarded at the TLS boundary **[E: CVE-2026-41319]**. Certificate verification cannot be disabled by a mutable boolean; disabling it requires a distinctly-named constructor, and the **effective security state is observable on the connection object** — the RUSTSEC-2026-0141 lesson. SASL mechanisms are extensible by consumers, because the required mechanisms are registered obsolete and the standard one is unaccepted **[N: IANA SASL registry]**.

**14. Recipient acceptance.** Per-recipient state is first-class, captured at RCPT, and returned. Accepted and refused sets carry reply code, enhanced status code, and text. The vocabulary is `acceptedForDelivery` and `refused` — **never** `delivered`. **[N: RFC 2033 §4.2 contrast]**

**15. Partial failure.** A success with an exclusion set, never an exception. The abort-vs-continue policy is a **required, explicit choice made before DATA**, with no silent default. **[E: §8.2, five incompatible models]**

**16. Transport result taxonomy.** One total type. `Accepted` · `PartiallyAccepted` · `Refused(permanent)` · `Deferred(transient)` · `CompletionUnknown` · `NotAttempted`. Every variant carries phase, code, enhanced status, per-recipient detail where available, the Message-ID that actually shipped, and the transport's own identifier. Adapt SES's `BulkEmailEntryResult` enum as prior art for the classification — it is the only vendor-published taxonomy that already separates per-message permanent failure, account-level failure that should stop the queue, and explicitly-retryable transient failure. **[D]**

**17. Unknown completion.** A first-class variant, never collapsed into failure. It carries what was written, when, to which recipients, and the guidance that retrying may duplicate. **[N: RFC 1047; E: Postfix's own log string]**

**18. Retry and idempotency.** Mailphase **classifies and advises; it does not retry.** Results carry `retryable`, `retryAfter` where the server supplied one, and the exact recipient subset that is safe to retry. Message-ID is minted at composition and stable across retries. Provider idempotency keys are a declared transport capability, with Resend's SMTP-header mechanism supported where present. **[E: §9.3, §9.5]**

**19. Cancellation and timeouts.** Cancellation is first-class where the language supports it. Timeouts are **per phase**, defaulting to the RFC 5321 §4.5.3.2 values — critically including **~10 minutes for the post-dot read**, because a shorter value manufactures `CompletionUnknown`. Timeout configuration is documented as a duplicate-rate trade-off, not a performance knob. **[N; I: §7.5]**

**20. Observability.** A protocol transcript is available by default and **redacted by default**, with redaction implemented inside the SASL state machine rather than in the logger. Structured spans per phase. Metrics for accepted/refused/deferred/unknown. **No configuration should be able to log a credential.** **[E: MailKit #1174; lettre's `escape_crlf`]**

**21. Testing and fakes.** A capture transport that exposes **both** the typed message and the **exact wire bytes**; a fault-injection transport that can produce every row of §7.2, including post-dot silence; and first-class Mailpit interoperation. The corpus shows nothing today offers typed assertions and exact bytes together, and only Mailpit injects faults. **[E: §12.1]**

**22. Deterministic serialization.** Same message plus same injectables yields byte-identical output. Justified primarily as a DKIM and retry-correctness property, secondarily as a testing convenience — because the pain corpus found **no demand evidence** for golden-file testing of MIME and this report will not pretend otherwise. **[E: §6.4 negative finding]**

**23. Security defaults.** The three properties of §11.4 Tier 1: **totality**, **no bypass path**, **enforcement at emission**. There is no raw-header escape hatch on the safe path. If an escape hatch ships at all, it is a separately-named, separately-documented, unsafe-by-name API — and the corpus's four 2026 advisories are the argument for shipping none.

**24. Provider adapters.** Adapter-based, capability-declaring, loudly-refusing. `+api` and `+smtp` are modelled as **distinct transports of the same provider**, because their limits, encodings and observability genuinely differ. Provider-specific features are typed per-adapter extensions, never silently-degrading common headers. **[E: §13.2]**

**25. Migration.** Ship a framework-transport shim early (Django backend, Symfony transport, or Nodemailer-compatible `sendMail`, depending on the language chosen) to acquire users without asking them to rewrite call sites — while documenting honestly that the shim erases most of the result type. **[I: §13.3]**

**26. Non-goals.** Delivery assurance. Deliverability scoring. Templating and CSS inlining. Queueing and scheduling. Retry execution. Inbound mail, IMAP, and mailbox sync. Being an MTA. Bounce parsing in v1. HTML sanitization — **explicitly rejected as a net negative** (§11.4).

**27. v1 boundary.** See §17.

**28. Future expansion.** See §18.

---

# 17. Conceptual API (language-neutral)

Semantics only. Types are named for clarity, not proposed as final. **This is not an implementation.**

## 17.1 Core values

```
Address        = { addrSpec: LocalPart@Domain, displayName?: Text }
                 -- construction validates; SERIALIZATION enforces the invariant
                 -- narrowed below RFC 5322 by published policy (§16.6)

Mailbox        = Address
Recipient      = { mailbox: Mailbox, role: To | Cc | Bcc }

Body           = Text(content, charset)
               | Html(content, charset)
               | Alternative(text: Text, html: Html)     -- ordering enforced by type
               | WithInline(body, inline: [InlineResource])

InlineResource = { contentId: ContentId, media: MediaType, source: Source }
                 -- ContentId owns the bracket rule; a cid: reference is derived,
                 --   never hand-written

Attachment     = { filename: Filename, media: MediaType, source: Source,
                   disposition: Attachment | Inline }
Source         = Bytes | Path | Stream

Message        = { from: Mailbox, recipients: [Recipient], subject: Text,
                   body: Body, attachments: [Attachment],
                   headers: [StructuredHeader], replyTo?, sender?, ... }
                 -- immutable

SerializedMessage = { bytes: Octets, messageId: MessageId,
                      structure: MimeTree,        -- what was actually chosen
                      requires: [Capability] }    -- e.g. SMTPUTF8, 8BITMIME
                 -- produced once; addressable, storable, re-sendable

Envelope       = { reversePath: Mailbox | Null,   -- Null models <>
                   forwardPaths: [Mailbox] }
                 -- derived from a Message by a NAMED rule, never implicitly
```

## 17.2 Transport and outcome

```
Capability     = EightBitMime | SmtpUtf8 | Pipelining | Chunking
               | PerRecipientResults | IdempotencyKey | RawMime | Tags | ...

Transport      = { capabilities: () -> [Capability],
                   submit: (SerializedMessage, Envelope, Options) -> SendResult }

Options        = { onRefusedRecipient: AbortAll | ContinueWithAccepted,  -- REQUIRED
                   idempotencyKey?, timeouts: PhaseTimeouts,
                   cancellation?, dsnRequest? }

SendResult =
  | Accepted           { transportId?, messageIdAsSent, recipients: [Accepted],
                         phase: EndOfData, code, enhancedStatus, transcriptRef }
  | PartiallyAccepted  { ...Accepted, refused: [RefusedRecipient] }
  | Refused            { phase, code, enhancedStatus, text,
                         perRecipient?: [RefusedRecipient], retryable: false }
  | Deferred           { phase, code, enhancedStatus, retryAfter?,
                         retryableRecipients: [Mailbox], retryable: true }
  | CompletionUnknown  { bytesWritten, dotWrittenAt, envelope,
                         retryMayDuplicate: true, guidance }
  | NotAttempted       { reason: Configuration | Cancelled | CapabilityMissing,
                         missing?: [Capability] }

RefusedRecipient = { mailbox, code, enhancedStatus, text, permanent: Bool }
```

Two properties define this design. **The result is total** — every real-world outcome maps to exactly one variant, and there is no "and also it might have thrown". And **`CompletionUnknown` is not an error**: it is a distinct epistemic state that no other library models, and it is the single most defensible thing in the API.

## 17.3 The two call shapes

```
-- Convenience: the MUST PRESERVE path
result = mailphase.send(message, transport, options?)

-- Explicit: when serialization, signing, or envelope control matter
serialized = compose(message).serialize(serializationPolicy)
signed     = dkim.sign(serialized, key)          -- once, after serialize, before submit
envelope   = Envelope.from(message, strategy: BccEnvelopeOnly)
result     = transport.submit(signed, envelope, options)
```

## 17.4 Language mappings

**Rust** — `SendResult` as an `enum`; `match` gives exhaustiveness for free. `Message` and `SerializedMessage` as owned immutable values. Cancellation via the async runtime's cancellation. Errors that are *not* outcomes (configuration, programmer error) remain `Result::Err`; **outcomes are values, not errors**, which is the crucial distinction and the one lettre does not make.

**TypeScript** — `SendResult` as a discriminated union on `kind`, giving exhaustiveness with `never` checks. `send()` returns `Promise<SendResult>` and **rejects only on programmer error**, never on a transport outcome. This is the ecosystem where the model is most idiomatic and where the demand signal is strongest (48% of Nodemailer installs also pull community types).

**Python** — the awkward case, and it should be acknowledged rather than papered over. Options: a frozen-dataclass union with `match` (3.10+), which is idiomatic in modern Python but foreign to the installed base; or a result object with predicate properties plus an opt-in `raise_for_status()` that meets convention. **[OPEN]** Which of these Python developers would actually accept is not answerable from this corpus.

---

# 18. The v1 Boundary

## 18.1 In v1

1. Immutable message model with typed addresses and typed structured headers.
2. Total MIME encoder: alternative, related, mixed, inline CID, attachments, RFC 2231 filename encoding with a switchable dual-encoding policy, correct encoded-word chunking, correct folding, per-leaf transfer-encoding selection.
3. Deterministic serialization with all four injectables; CRLF on the wire; serialize-once semantics.
4. Emission-time injection invariant covering headers, parameters, display names, filenames, Content-IDs and sub-fields, which **rejects** rather than strips.
5. Envelope as a first-class object, with named Bcc strategies and `<>` representable.
6. SMTP transport: implicit TLS and STARTTLS with fail-closed defaults, extensible SASL, per-phase timeouts on RFC values, pooling with anomaly-discard, PIPELINING, 8BITMIME, SMTPUTF8 with correct refusal when unavailable, `SIZE` awareness.
7. The total `SendResult`, including `CompletionUnknown` and per-recipient state.
8. Redacted transcript, structured spans, and outcome metrics.
9. Test transports: capture (typed + exact bytes), fault injection covering every row of §7.2, Mailpit interoperation.
10. **Two** provider adapters, chosen for maximum semantic contrast — the recommendation is one with per-message results and one with request-level-only results, so the capability model is proven against real divergence rather than against two similar APIs.
11. One framework shim for distribution.
12. A DKIM signing *interface* with correct ordering, even if the crypto is delegated to an existing library.

## 18.2 Explicitly out of v1

MIME parsing (the largest single scope decision, and the one the graveyard most supports deferring). Bounce and DSN parsing. Inbound anything. Templating and CSS inlining. Queue and retry execution. More than two provider adapters. A second language. Deliverability tooling. HTML sanitization (permanently out).

## 18.3 Falsifiable success criteria for v1

**[I]** These are proposed so that the next decision is made on evidence rather than on enthusiasm:

- A published corpus of MIME golden files that a named set of existing libraries fail and Mailphase passes — **the technical claim, made falsifiable**.
- A demonstrated, reproducible test in which a mainstream incumbent reports failure for a send it actually completed, and Mailphase reports `PartiallyAccepted` or `CompletionUnknown` correctly — **the outcome claim, made falsifiable**.
- Adoption gates before committing to language two: if downloads after six months are within an order of magnitude of Upyo's 18,928/month, the typed-result thesis has failed its market test and the scope should contract to the MIME layer, where demand is already proven.

---

# 19. Future Scope

Ordered by evidential support, not by appeal.

1. **MIME parsing**, once the composer is hardened — enabling round-trip guarantees, `.eml` resend, and bounce parsing. It is the largest scope increase in the category and should be gated on v1 adoption.
2. **DSN and bounce correlation** — the honest version of "did it arrive", built on parsing, with `ENVID`/`ORCPT` support and correlation back to the shipped Message-ID. **[N: RFC 3461]**
3. **More provider adapters**, driven by user pull, each with published capability tables in the Anymail style.
4. **A second language**, gated strictly on §18.3's adoption criteria.
5. **RFC 8058 one-click-unsubscribe conformance checking** — currently validated by nothing in the corpus, and now mandated by the major bulk-sender rules.
6. **BDAT/CHUNKING**, which almost no library implements **[N: RFC 3030]**.
7. **A verified-security-state API surface** — making the effective TLS and auth posture queryable, which is the RUSTSEC-2026-0141 lesson generalized.

---

# 20. Research Gaps

Recorded so that no downstream decision silently rests on something unverified. Items are ordered by how much product weight they would carry if resolved.

## 20.1 Gaps that block a specific product decision

1. **Does current Outlook / Microsoft 365 accept RFC 2231 `filename*` parameters?** All available evidence is Outlook 2003/2007-era (Mozilla 193439, 309566). **This single question gates whether dual-encoding filenames is still required in 2026**, and therefore whether Mailphase ships deliberate non-conformance by default. Resolvable by direct test.
2. **Would Python developers accept a value-returning send API?** §17.4 offers two shapes and the corpus cannot choose between them. Blocks any Python entry.
3. **Which provider pair maximizes capability contrast for v1 adapters?** Postmark (per-message results) and SendGrid (202, no per-recipient status, no raw MIME) is the leading candidate, but SendGrid's SDK behaviour was never verified (the research budget was exhausted before that section).
4. **Is there real demand for deterministic MIME output?** §6.4 is a genuine negative finding. Two indistinguishable explanations remain. Resolvable only by asking users.
5. **Does anyone actually want "unified"?** §12.3's strongest explanation is that three major maintainers split their packages *deliberately*. Whether users experience that split as a cost has not been measured anywhere in the corpus.

## 20.2 Gaps in the standards record

6. **RFC 5321 §6.1 body text was never read directly** — the document exceeds the retrieval ceiling. The custody language is quoted from RFC 2821 §6.1 via two agreeing secondaries and corroborated by an IETF secdir review. **[U]**
7. **RFC 5321 §4.5.3.2 prose was never read**; the recommended timeout values come from the fetched table of contents, corroborated by RFC 1123 §5.3.2 and by Postfix's and Exim's implemented defaults. **[U]**
8. **RFC 5321 §4.5.3.1 size limits.** RFC 821 §4.5.3's values were verified verbatim; RFC 5321's domain-length change (64→255) and subsection numbering were not. The commonly-cited 254-character maximum address length is derivable, not confirmed. **[U]**
9. **RFC 2045's section number for the composite-encoding restriction** is cited as §6.2 in one dossier and §6.4 in another. The *rule* is verified; the *section* is not. **[U]**
10. **No confirmed `MUST NOT` on retry timing exists in RFC 5321.** What exists is RFC 1123 §5.3.1.1's `MUST` on *delaying* a retry. **[U]**
11. **rfc5321bis and rfc5322bis are in the RFC Editor Queue, blocked.** Their final texts may change any section number cited in this report.

## 20.3 Gaps in the market and provider record

12. **No API-vs-SMTP volume data exists.** Every candidate source was vendor marketing with undisclosed methodology. Download statistics measure developer adoption only, and systematically under-count SMTP because the largest senders install nothing.
13. **Microsoft's SMTP AUTH retirement dates** (disabled-by-default end of 2026; final removal H2 2027) and the **HVE basic-auth-to-2028** claim rest on agreeing dated secondaries; the first-party posts render as SPAs and could not be read. **[U] Confirm before publishing anything that depends on them.**
14. **Brevo idempotency** appears only as an example value in a `headers` object — assume unsupported. **[U]**
15. **Mailjet's limits** (messages per call, recipients per message, payload size, rate limits) are unverified; the "max 50 recipients" figure comes from a 2018 GitHub issue error string. **[U]**
16. **SendGrid**: no idempotency mechanism was found *and* no explicit statement of non-support; per-endpoint numeric rate limits unverified. **[U]**
17. **Gmail / Outlook / Yahoo Message-ID deduplication is unverified in both directions.** Design must not assume it exists. **[U]**
18. **Cyrus's duplicate-suppression retention window** was not found.

## 20.4 Gaps caused by access restrictions

19. **Stack Overflow was entirely unavailable.** Themes 16 (error taxonomy), 7 (envelope sender) and 10 (SMTP response interpretation) are likely under-represented as a direct consequence.
20. **GitHub comment counts, reaction counts, closed-issue counts and commit timestamps** were largely unobtainable; signal strength is expressed through cluster density and longevity instead.
21. **Perl, Haskell, OCaml, Swift and Zig were not researched.** This is a gap, **not** a negative finding — Perl's `Email::MIME` / `Email::Sender` family is the likeliest source of further prior art and may contain another graveyard entry directly relevant to §12.2.
22. **Several library internals could not be read** because rendered source pages truncate: MailKit's `Prepare()` (Bcc removal confirmed only indirectly), mail-send's default timeout and TLS flags, PHPMailer's boundary generation, go-mail's transcript redaction, mail-builder's exact MIME inference rule.
23. **Version and figure conflicts left unreconciled**: MimeKit/MailKit read as 310.1M/260.4M in one stream and 310.5M/257.3M in another (the ~50M standalone-MIME delta holds either way); mail-send 0.6.1 (crates.io) vs 0.6.2 (docs.rs); lettre MSRV 1.74 (docs.rs) vs 1.85 (Cargo.toml); Nodemailer 9.0.1 (releases page) vs 9.0.5 (registry); MJML 5.4.0 (registry) vs 4.15.3 (web page); symfony/mailer 440,348,961 vs 438,768,636 at the same instant.
24. **The CPython smuggling finding was verified in code but not demonstrated end-to-end** against a live MTA. **[U]**
25. **CVE-2017-17689** was sourced from efail.de only, not from MITRE; the ~26 NO STARTTLS CVEs were taken from the researchers' site and not individually re-checked. **[U]**

---

# 21. Bibliography

The complete, deduplicated list of **795 URLs** consulted is in `research/dossiers/bibliography-all-urls.txt`, and every dossier carries its own annotated bibliography. What follows is the curated set that this report's load-bearing claims rest on.

## Standards and registries

RFC 821 · [RFC 1047 (duplicate-message race)](https://www.rfc-editor.org/rfc/rfc1047.txt) · [RFC 1123 §5.3 (retry, timeouts)](https://www.freesoft.org/CIE/RFC/1123/107.htm) · [RFC 1870 (SIZE)](https://www.rfc-editor.org/rfc/rfc1870.txt) · [RFC 2033 (LMTP)](https://www.rfc-editor.org/rfc/rfc2033.txt) · [RFC 2045](https://www.rfc-editor.org/rfc/rfc2045.txt) · [RFC 2046](https://www.rfc-editor.org/rfc/rfc2046.txt) · [RFC 2047](https://www.rfc-editor.org/rfc/rfc2047.txt) · [RFC 2049](https://www.rfc-editor.org/rfc/rfc2049.txt) · [RFC 2183 (Content-Disposition)](https://www.rfc-editor.org/rfc/rfc2183.txt) · [RFC 2231 (parameter encoding)](https://www.rfc-editor.org/rfc/rfc2231.txt) · [RFC 2387 (multipart/related)](https://www.rfc-editor.org/rfc/rfc2387.txt) · [RFC 2392 (cid:)](https://www.rfc-editor.org/rfc/rfc2392.txt) · [RFC 2920 (PIPELINING)](https://www.rfc-editor.org/rfc/rfc2920.txt) · [RFC 3030 (CHUNKING/BDAT)](https://www.rfc-editor.org/rfc/rfc3030.txt) · [RFC 3207 (STARTTLS)](https://www.rfc-editor.org/rfc/rfc3207.txt) · [RFC 3461 (DSN request)](https://www.rfc-editor.org/rfc/rfc3461.txt) · [RFC 3464 (DSN format)](https://www.rfc-editor.org/rfc/rfc3464.txt) · [RFC 5321 (SMTP)](https://www.rfc-editor.org/rfc/rfc5321.txt) · [RFC 5321 errata](https://www.rfc-editor.org/errata_search.php?rfc=5321) · [RFC 5322 (IMF)](https://www.rfc-editor.org/rfc/rfc5322.txt) · [RFC 6152 (8BITMIME)](https://www.rfc-editor.org/rfc/rfc6152.txt) · [RFC 6376 (DKIM)](https://www.rfc-editor.org/rfc/rfc6376.txt) · [RFC 6409 (submission)](https://www.rfc-editor.org/rfc/rfc6409.txt) · RFC 6530/6531/6532/6533 (EAI) · [RFC 6838 (media types, BCP 13)](https://www.rfc-editor.org/info/rfc6838) · [RFC 6854 (group syntax in From)](https://www.rfc-editor.org/rfc/rfc6854.txt) · [RFC 7208 (SPF)](https://www.rfc-editor.org/rfc/rfc7208.txt) · [RFC 7489 (DMARC)](https://www.rfc-editor.org/rfc/rfc7489.txt) · [RFC 7505 (null MX)](https://www.rfc-editor.org/rfc/rfc7505.txt) · RFC 7628 (OAuth SASL) · [RFC 8314 (implicit TLS)](https://www.rfc-editor.org/rfc/rfc8314.txt) · [RFC 8689 (REQUIRETLS)](https://www.rfc-editor.org/rfc/rfc8689.txt) · RFC 8461 (MTA-STS) · RFC 8058 (one-click unsubscribe) · [IANA SASL mechanisms registry](https://www.iana.org/assignments/sasl-mechanisms/sasl-mechanisms.xhtml) · [emailcore WG documents](https://datatracker.ietf.org/wg/emailcore/documents/) · [draft-ietf-emailcore-as](https://datatracker.ietf.org/doc/draft-ietf-emailcore-as/) · [VERP (Bernstein)](https://cr.yp.to/proto/verp.txt) · [sendmail(8)](https://man.freebsd.org/cgi/man.cgi?query=sendmail&sektion=8) · [sysexits(3)](https://man.freebsd.org/cgi/man.cgi?query=sysexits&sektion=3)

## Library documentation and source

[Nodemailer](https://nodemailer.com/) · [Nodemailer message options](https://nodemailer.com/message/) · [MailComposer](https://nodemailer.com/extras/mailcomposer/) · [nodemailer source](https://github.com/nodemailer/nodemailer) · [CPython smtplib](https://docs.python.org/3/library/smtplib.html) · [email.message](https://docs.python.org/3/library/email.message.html) · [email.policy](https://docs.python.org/3/library/email.policy.html) · [email.generator](https://docs.python.org/3/library/email.generator.html) · [email.utils](https://docs.python.org/3/library/email.utils.html) · [CPython ssl.py](https://raw.githubusercontent.com/python/cpython/main/Lib/ssl.py) · [aiosmtplib reference](https://aiosmtplib.readthedocs.io/en/stable/reference.html) · [Django email topics](https://docs.djangoproject.com/en/5.2/topics/email/) · [Django 6.0 release notes](https://docs.djangoproject.com/en/6.1/releases/6.0/) · [PHP mail()](https://www.php.net/manual/en/function.mail.php) · [PHPMailer](https://github.com/PHPMailer/PHPMailer) · [Symfony Mailer](https://symfony.com/doc/current/mailer.html) · [Symfony Mime](https://symfony.com/doc/current/components/mime.html) · [symfony/mime Message.php](https://github.com/symfony/mime/blob/7.3/Message.php) · [Laravel Mail](https://laravel.com/docs/12.x/mail) · [MimeKit FormatOptions](https://mimekit.net/docs/html/T_MimeKit_FormatOptions.htm) · [Multipart.Boundary](https://mimekit.net/docs/html/P_MimeKit_Multipart_Boundary.htm) · [MimeUtils](https://mimekit.net/docs/html/T_MimeKit_Utils_MimeUtils.htm) · lettre (docs.rs, GitHub) · stalwartlabs mail-builder / mail-send / mail-parser · [Go net/smtp](https://pkg.go.dev/net/smtp) · wneessen/go-mail · Jakarta Mail / Angus Mail · Simple Java Mail · Spring `MimeMessageHelper` · [Mailpit](https://github.com/axllent/mailpit)

## Issues, advisories, and incidents

[Django Trac #6989 (Message-ID, 18 years open)](https://code.djangoproject.com/ticket/6989) · [Django Trac #26227 (RFC 2231 filenames)](https://code.djangoproject.com/ticket/26227) · [Django forum: deprecating fail_silently](https://forum.djangoproject.com/t/deprecating-or-changing-how-django-core-mail-handles-fail-silently/44278) · [Swiftmailer #434 (MIME hierarchy)](https://github.com/swiftmailer/swiftmailer/issues/434) · [Swiftmailer #901 (calendar method param)](https://github.com/swiftmailer/swiftmailer/issues/901) · [Swiftmailer #1132 (envelope/header duplicate delivery)](https://github.com/swiftmailer/swiftmailer/issues/1132) · [Symfony #36301 (SES idle timeout)](https://github.com/symfony/symfony/issues/36301) · [Symfony #40414 (lost SMTP response)](https://github.com/symfony/symfony/issues/40414) · [SwiftMailer EOL announcement](https://symfony.com/blog/the-end-of-swiftmailer) · [MailKit #1875 (duplicate sends)](https://github.com/jstedfast/MailKit/issues/1875) · [MailKit #1174 (credentials in protocol log)](https://github.com/jstedfast/MailKit/issues/1174) · [go-mail #495 (address misrouting)](https://github.com/wneessen/go-mail/issues/495) · [GitLab #406769 (mail sent 4×)](https://gitlab.com/gitlab-org/gitlab/-/issues/406769) · [Nodemailer GHSA-268h-hp4c-crq3](https://github.com/nodemailer/nodemailer/security/advisories/GHSA-268h-hp4c-crq3) · [PHPMailer advisories](https://github.com/PHPMailer/PHPMailer/security/advisories) · [PHPMailer #1285 (LF/CRLF and DKIM)](https://github.com/PHPMailer/PHPMailer/issues/1285) · [PHPMailer SECURITY.md](https://github.com/PHPMailer/PHPMailer/blob/master/SECURITY.md) · [CPython #102988 / CVE-2023-27043](https://github.com/python/cpython/issues/102988) · [Mozilla 193439](https://bugzilla.mozilla.org/show_bug.cgi?id=193439) · [Mozilla 309566](https://bugzilla.mozilla.org/show_bug.cgi?id=309566) · [Mozilla 574989](https://bugzilla.mozilla.org/show_bug.cgi?id=574989) · [Mozilla 1532668](https://bugzilla.mozilla.org/show_bug.cgi?id=1532668) · [Mozilla 505024](https://bugzilla.mozilla.org/show_bug.cgi?id=505024) · [HN 4486108 (email regex)](https://news.ycombinator.com/item?id=4486108) · [Postfix SMTP smuggling](https://www.postfix.org/smtp-smuggling.html)

## Security research

Poddebniak et al., *Why TLS is better without STARTTLS*, USENIX Security 2021 · Chen, Paxson & Jiang, *Composition Kills: A Case Study of Email Sender Authentication*, USENIX Security 2020 · Wang et al., USENIX Security 2025 (outbound smuggling) · EFAIL (2018) · [Sonar: Why mail() is dangerous in PHP](https://www.sonarsource.com/blog/why-mail-is-dangerous-in-php/) · CVE-2016-10033 / -10045 / -10034 / -10074 · CVE-2020-7769 · CVE-2021-44549 · CVE-2023-51764 / -51765 / -51766 · CVE-2025-7962 · CVE-2026-41319 · CVE-2026-45067 / -45068 / -45070 · RUSTSEC-2020-0069 · RUSTSEC-2026-0141 · GHSA-vvjj-xcjg-gr5g · GHSA-r7g4-qg5f-qqm2

## Providers and operational sources

Amazon SES v2 API reference and quotas · SendGrid v3 Mail Send · [Postmark](https://postmarkapp.com/developer) · [Mailgun](https://documentation.mailgun.com/) · [Resend](https://resend.com/docs) · Brevo · Mailjet v3.1 · Loops · Microsoft Graph `sendMail` · Gmail API `users.messages.send` · [django-anymail ESP feature matrix](https://anymail.dev/) · Microsoft Learn: Exchange Online basic auth deprecation, High Volume Email, port-25 policy · Google Workspace: less-secure apps, SMTP relay limits, bulk sender guidelines · [Spam Resource: SMTPUTF8 errors](https://www.spamresource.com/2025/03/smtputf8-errors-and-bad-encoding-story.html) · [Railsware / Mailtrap origin](https://railsware.com/blog/mailtrap-save-your-customers-from-getting-test-emails/)

## Adoption data sources

api.npmjs.org downloads API · pypistats.org · crates.io · packagist.org · nuget.org · mvnrepository.com · GitHub REST API (`/search`)

---

# Decisions We Should Not Make Yet

Every significant product or API decision that the evidence does not yet settle. Each carries what would resolve it.

## Scope and identity

1. **Which language ships first.** The corpus supports "one language" strongly and does not choose one. TypeScript has the largest market and the strongest typing-demand signal (48% of Nodemailer installs pull community types) but the healthiest incumbent. Rust makes the invariants cheapest to enforce and has an incumbent that aborts on partial acceptance, but a much smaller market and a graveyard entry that already tried. Go has the largest structural gap and the smallest market. *Resolve by:* deciding who the buyer is — application developers (TypeScript) or infrastructure builders (Rust). That is a positioning decision, not a research finding.
2. **Whether Mailphase is one product or two.** The 751M/310M finding argues the message layer should be independently consumable. Whether that means two packages, one package with two entry points, or one product with a documented subset is unresolved. *Resolve by:* asking whether the standalone-MIME consumers in the .NET data are building senders or parsers — currently unknown.
3. **Whether "unified" is a pitch or a liability.** §12.3's strongest explanation is that three major maintainers split deliberately. Nobody has measured whether users experience that split as a cost. *Resolve by:* user interviews; no public artifact answers it.

## API semantics

4. **Whether any raw-header escape hatch ships at all.** The security evidence argues for none; every incumbent that shipped one now has an advisory tied to it; every real product eventually faces a user with a legitimate exotic header. *Resolve by:* enumerating the actual exotic headers users need and covering them with typed constructors — a bounded research task not yet done.
5. **Exactly how far below RFC 5322 the address type narrows.** Narrowing is required (§11.4 Tier 2). The precise boundary — quoted local-parts, obsolete syntax, group syntax, non-ASCII local parts without SMTPUTF8 — is not derivable from the corpus, and each exclusion has a real-world constituency.
6. **Whether `send()` returns or throws in Python.** §17.4. Unresolvable without asking Python developers.
7. **Whether the abort-vs-continue policy has a default at all.** §16.15 proposes requiring an explicit choice. That is defensible on correctness and hostile to the one-line path that §13.1 marks MUST PRESERVE. Unresolved tension.
8. **Whether `CompletionUnknown` should carry an automatic recovery affordance** (for example, a probe of the recipient mailbox or a provider event lookup) or remain purely informational. No evidence exists on what users would do with it, because no library has ever offered it.
9. **Whether capability negotiation is exposed to users or kept internal.** Model D is right at the transport seam; whether users should ever write `requires(SmtpUtf8)` is unknown.
10. **Whether the MIME tree is inferred by default or always explicit.** lettre requires explicit and panics on omission; everyone else infers. Both have evidenced failure modes. §16.5 proposes infer-and-report as a compromise that nobody has actually shipped, so it is untested.

## Transport and provider surface

11. **Which two provider adapters ship in v1** (§20.1 item 3).
12. **Whether the framework shim is a distribution strategy or a trap.** It buys adoption while erasing the result type, and may teach users that Mailphase is "just another backend".
13. **Whether `+api` and `+smtp` share a configuration surface** or are fully distinct transports. §13.2 shows they are semantically distinct; whether users will tolerate configuring them separately is unknown.
14. **Whether idempotency keys are surfaced generically.** Only two of eleven providers support them, with incompatible semantics. A generic surface may be a lie for nine providers.

## Correctness policy

15. **Whether filename dual-encoding is the default** — blocked entirely on §20.1 item 1.
16. **Whether Mailphase scans bodies for boundary collisions** or relies on entropy like everyone else. The RFC requires the guarantee; nobody implements it; the cost is a full-body scan.
17. **Whether deterministic serialization is a headline feature or an internal property.** §6.4's negative finding argues internal. §16.22 currently treats it as internal, but that is a judgement call resting on absence of evidence.
18. **What the default post-dot timeout actually is.** The RFC says 10 minutes; two major libraries use 60–120 seconds; a 10-minute default will be experienced as a hang by users accustomed to the shorter values. This is a genuine conflict between correctness and expectation, and it is not resolved by knowing which is right.

## Strategy and viability

19. **Whether this is a funded project or a maintainer project.** §12.3's fourth explanation and §14.2 both argue the economics of this category do not support a funded team, and that every unified attempt in the graveyard died of sponsor attrition rather than technical failure. The sustainability model must be chosen *before* the scope is fixed, not after — it is the variable that most reliably predicted death in the corpus.
20. **Whether the "did it arrive?" question is answered at all.** Providers won on observability (§14.1.2), and a library structurally cannot match an event stream. Whether Mailphase eventually needs a service component to compete — and whether that crosses a line the project does not want to cross — is the largest strategic question the research raises and the one it is least equipped to answer.
