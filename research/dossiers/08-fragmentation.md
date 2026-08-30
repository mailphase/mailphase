# 08 — The Fragmented Ecosystem of Specialized Email Tooling

**Problem → Partial solution → Gap → Why no unified successor emerged**

Research date: 2026-08-30. All adoption figures were fetched live from package registries
(npm registry download API, crates.io API, PyPI/pypistats API, RubyGems API, NuGet gallery) or
from project pages during this session. Where a figure could not be verified it is marked
**[UNVERIFIED]**. Where a search produced nothing, that is stated as an explicit negative finding.

A methodological caveat that shaped this document: several page-summary fetches returned
*plausible but wrong years* for GitHub release dates (flanker's last release was reported as
"April 8, 2026" on first fetch and, on re-fetch of the releases page, correctly as **April 8,
2024**; maddy 0.9.5 was reported as May 2026 and is actually **May 23, 2025**). Every
maintenance-status claim below that matters to the argument was therefore re-verified against a
machine-readable registry API or a releases listing. Claims that survived only one fetch are
flagged.

---

## 1. Executive summary

The email tooling landscape is not fragmented because nobody has tried to unify it. It is
fragmented because **the people best positioned to unify it deliberately chose not to**, and
because the two things a unified library would most want to own — the *outcome* of a send, and
the *retry* of a failed one — both live outside any library's reach by construction.

Three findings dominate:

1. **The "unified email runtime" already exists three times over, but shipped as a package
   family rather than a package.** Andris Reinman (Nodemailer, mailparser, smtp-server, libmime,
   mailauth, imapflow, postal-mime), Stalwart Labs (mail-builder, mail-parser, mail-send,
   mail-auth), and Jeffrey Stedfast (MimeKit, MailKit) each own a coherent, complete, typed
   design of the whole problem. Each split it on purpose. `mail-builder`'s README states the
   principle outright: *"This library does not support sending or parsing e-mail messages as
   these functionalities are provided by the crates `mail-send` and `mail-parser`."*

2. **The graveyard is real and it is a graveyard of *company* failures, not technical ones.**
   The closest prior attempt at the exact thesis — a modular, typed, unified Rust mail runtime —
   was the `mail` facade crate by 1aim (later dac-gmbh). It shipped mail-core, mail-headers,
   mail-smtp, mail-template and mail-internals behind one facade, was used in production by its
   authors, and is now at 167 recent downloads with its GitHub repository returning **404**. The
   same pattern repeats: vSMTP (repo gone), Nylas sync-engine (pivot to hosted API), flanker
   (Mailgun deprioritised), FluentEmail (last NuGet release March 2022 despite 14.8M downloads).

3. **"Success" in email is defined by the receiver, not the sender's library.** Symfony Mailer's
   documentation states the boundary precisely: *"Symfony Mailer considers that sending was
   successful when your transport (SMTP server or third-party provider) accepts the mail for
   further delivery."* Since Google's February 2024 bulk-sender rules, the operative measure of a
   send's success is a spam-rate figure computed in Google Postmaster Tools — a number no client
   library can observe. A library that promises "explicit outcomes" must either lie about what an
   outcome is, or grow a return path and become a service.

---

## 2. Category-by-category map

### 2.1 MIME construction only

| Package | Language | Adoption (verified) | Latest | Scope boundary |
|---|---|---|---|---|
| `stalwartlabs/mail-builder` | Rust | 1,178,670 all-time; 356,035 recent (crates.io) | v0.5.0, updated 2026-08-18 | *"does not support sending or parsing"* |
| `mimetext` | JS | 6,843,911/month (npm) | v3.0.28, 2026-01-28 | Generator only; node/browser/Google Apps Script |
| Python `email.message` | Python | stdlib | CPython | *"specifically **not** designed to do any sending"* |
| `MimeKit` | .NET | **310.1M** total NuGet downloads | 4.17.0, 2026-05-26 | Creation + parsing; no SMTP/IMAP (that is MailKit) |
| `symfony/mime` | PHP | Composer, standalone package | current | Creates messages; does not send |
| `emailjs-mime-builder` | JS | 95,704/month | legacy | Browser-crypto era relic (whiteout.io lineage) |
| Go `net/mail` + `mime/multipart` | Go | stdlib | frozen-ish | `net/mail` *"implements parsing of mail messages"* — **there is no builder in the Go stdlib at all** |
| `mailcomposer` | JS | 1,057,017/month | Nodemailer-extracted | Builder half of the Nodemailer split |
| `libmime` | JS | **28,329,388/month** | Nodemailer ecosystem | Header/encoding primitives only |

**Which are usable independently of a transport?** All of them, and this is measurable rather
than asserted. MimeKit has 310.1M lifetime NuGet downloads against MailKit's 260.4M. That ~50M
delta is the population of .NET projects that pull in the MIME library and never touch the
protocol library — signing, parsing archives, building messages handed to some other sender.
`symfony/mime` is a separately installable Composer package and Symfony's own docs demonstrate
using its `Message` class and the Twig `BodyRenderer` *"if you're using the component in a
non-Symfony app."* `mail-builder` has no transport dependency by design. Python's `email` package
is a peer of `smtplib`, not a layer above it.

**Gap.** Every one of these produces bytes and stops. None of them knows whether the bytes it
produced will survive the transport it will be handed to: whether the SMTP server will accept
8BITMIME, whether line lengths will be mangled, whether the chosen transfer-encoding is
appropriate for the negotiated session. Go's situation is the starkest: the standard library gives
you a *parser* and a multipart writer and expects you to hand-assemble RFC 5322 yourself, which is
precisely why `wneessen/go-mail` exists and why its README says the project *"quickly evolved into
a full-fledged mail library"* from what began as a simple sending interface.

### 2.2 MIME parsing only

| Package | Language | Adoption | Latest | Notes |
|---|---|---|---|---|
| `mailparser` | JS | 17,879,943/month | Nodemailer extra | *"the counterpart to Mailcomposer"*; streaming, 100MB+ messages |
| `mail-parser` | Rust | 3,229,859 all-time; 1,293,199 recent | v0.11.8, 2026-08-22 | Stalwart Labs |
| `mailparse` | Rust | **12,653,176 all-time; 3,243,910 recent** | v0.16.1, 2025-02-27 | Older, still larger; different author |
| Python `email.parser` | Python | stdlib | — | Same package as the builder |
| MimeKit parser | .NET | (within 310.1M) | — | Same library as the builder |
| `flanker` | Python | 22,527/month (PyPI) | v0.9.16, **2024-04-08** | Mailgun; address + MIME; dormant ~2.4 years |
| `letterparser` | JS | 173,208/month | — | Small modern alternative |

**Why are parsing and building usually the same library — or not?** The split runs along
*ecosystem culture*, not along technical necessity.

- **Same library** where the ecosystem tolerates larger dependencies and where a single author
  owned the problem end to end: Python's `email` (parser + `EmailMessage` in one stdlib package),
  MimeKit (*"creation and parsing of messages using MIME"*), the Ruby `mail` gem (*"designed to
  handle email generation, parsing and sending"*), Java's Jakarta/Angus Mail.
- **Split** where per-package weight is a first-class concern: Node (`mailparser` vs
  `mailcomposer`/`nodemailer`) and Rust (`mail-parser` vs `mail-builder`). Both splits were made
  by the same author/org that owns both halves, which rules out "nobody thought of it."

The technical argument for keeping them together is real: header parsing, RFC 2047 encoded-word
handling, parameter continuations (RFC 2231), and charset machinery are shared. The technical
argument for splitting is also real: a parser is an attack surface fed hostile input, a builder is
not, and most applications need exactly one of the two. Node's answer is `libmime` — 28.3M
downloads/month — which is the *shared substrate* extracted so both halves can depend on it
without depending on each other. That is a mature refactor, not an accident.

**Gap.** Rust demonstrates the failure mode of the split ecosystem: two unrelated MIME parsers,
`mailparse` (12.6M lifetime, still the larger) and `mail-parser` (3.2M lifetime but higher recent
momentum), neither of which can build a message, with no shared header-primitive crate between
them. A consumer must pick a parser, then separately pick a builder, then hope their header models
agree. Nothing in the ecosystem asserts that a message parsed by one and rebuilt by the other
round-trips.

### 2.3 SMTP client only

| Package | Language | Adoption | Latest | Scope statement |
|---|---|---|---|---|
| Go `net/smtp` | Go | stdlib | **frozen** | *"The smtp package is frozen and is not accepting new features."* No DKIM, no attachments, no MIME. |
| `aiosmtplib` | Python | **16,335,667/month** (PyPI) | current | *"an asynchronous SMTP client for use with asyncio... an async version of the smtplib module, with similar APIs."* |
| `mail-send` | Rust | 492,214 all-time; 78,163 recent | v0.6.1, 2026-07-04 | *"E-mail delivery library with SMTP and DKIM support"* |
| `emailjs` | JS | 184,531/month | — | 2.2k stars; SMTP + attachments, zero-dep |
| `lettre` | Rust | **16,104,503 all-time; 5,445,119 recent** | v0.11.23, 2026-08-03 | The de facto Rust sender; has a pool |

Go's `net/smtp` freeze notice is the single most quotable piece of evidence in this whole
category. The Go project has *formally declared* that the standard SMTP client will never grow
MIME support, DKIM signing, or anything else — and pointed users at the ecosystem. This is not
neglect; it is a deliberate scope wall that has stood for a decade and has directly produced the
Go mail-library graveyard (§4).

`aiosmtplib`'s 16.3M monthly downloads against a scope of "async smtplib with the same API" is the
purest demonstration of the pattern: enormous adoption for a package whose entire value
proposition is *one protocol, one concurrency model, no opinions*. It does not construct messages;
you hand it an `email.message.EmailMessage`.

**Gap.** None of these owns the relationship between the message and the session. `net/smtp` will
happily send you a message with bare-LF line endings that a strict MTA rejects. None of them
models per-recipient outcomes as a first-class type: SMTP is a per-recipient protocol
(`RCPT TO` can be individually rejected while the transaction succeeds), and the typical library
API collapses this into a single success/failure. `mail-send` is the closest to the thesis in that
it deliberately bundles DKIM into the sender — an unusual choice that acknowledges signing is part
of *sending*, not part of *building*.

### 2.4 SMTP servers, test inboxes, and fakes

This is the most crowded and most duplicated category in the entire landscape.

| Tool | What it gives you | Adoption | Status |
|---|---|---|---|
| **Mailpit** (Go) | SMTP + web UI + **REST API** + POP3 + HTML-compatibility check + link check + SpamAssassin integration + "Chaos" configurable SMTP errors | 10.2k stars | v1.30.3, June 2026 — very active |
| **MailHog** (Go) | SMTP + web UI + API + Jim "chaos monkey" | **16k stars** | **Last release v1.0.1, 2020-08-11; 219 open issues. NOT formally archived — verified: no archive banner on the repo page.** De facto abandoned. |
| **MailCatcher** (Ruby) | SMTP + web UI + REST `/messages` returning JSON, HTML, plain text and **full MIME source**; per-part attachment download | 6.8k stars | gem 0.10.0, built 2024-05-25 |
| **smtp4dev** (.NET) | SMTP + **OpenAPI/Swagger API** + IMAP + POP3 + raw message view + reply/compose/**relay with auto-relay rules** | 3.9k stars | v3.15.0, 2026-03-03 |
| **Ethereal Email** (hosted) | *"a fake SMTP service, mostly aimed at Nodemailer and EmailEngine users"*; `nodemailer.createTestAccount()`; IMAP/POP3 access; **inbound bounces on free accounts** | — | Run by EmailEngine (Andris Reinman) |
| **Mailtrap** (hosted) | Sandbox inbox + API + spam scoring; also a production sending product | — | **[UNVERIFIED — not fetched; web-search budget exhausted]** |
| **GreenMail** (Java) | Embeddable SMTP/IMAP/POP3 + **JUnit 4 and JUnit 5 rules/extensions** + Spring support + Docker standalone | 731 stars | v2.1.9, 2026-06-14 |
| **aiosmtpd** (Python) | Embeddable asyncio SMTP server with a controller for tests | **1,893,346/month** | active |
| **Django locmem backend** | `django.core.mail.outbox` — a list of `EmailMessage` **objects**, not bytes; auto-enabled by the test runner; messages annotated with `sent_using` | Django stdlib | current |
| **Nodemailer stream/JSON transport** | *"not a real SMTP transport... generates the complete RFC 822 formatted email and returns it"*; JSON variant serialises structured message | in `nodemailer` (84.5M/mo) | current |
| **nodemailer-mock** | Drop-in transport with assertion helpers | 130,932/month | — |
| **`mailhog` npm client** | JS client for the MailHog API | 145,056/month | still consumed despite the server being dead |
| **Testcontainers Mailpit module** | Containerised Mailpit for Java, Go, Python test suites | **community module**, outside the Testcontainers project | — |
| **Laravel `Mail::fake()`** | `assertSent`, `assertNotSent`, `assertSentCount`, `assertQueued`, `assertNothingQueued` | Laravel | current |

**What each actually gives you, precisely.** The important axis is *raw MIME vs. object graph vs.
assertion API*:

- **Raw MIME available:** MailCatcher (`/messages/:id.source`), Mailpit (REST + download),
  smtp4dev (raw view), Nodemailer stream transport (bytes directly), GreenMail (the MimeMessage).
- **Object graph, no bytes:** Django's `mail.outbox` gives you `EmailMessage` instances — you
  assert on `.subject` and `.to`, and you never see what the SMTP server would have received.
  Laravel's `Mail::fake()` is the same shape: you assert on `Mailable` classes. This is
  ergonomically superior and *diagnostically inferior* — a bug in header encoding is invisible.
- **Per-recipient assertion:** essentially nobody. MailCatcher and Mailpit both store per-message,
  and reconstructing "did recipient B get it" means filtering the inbox. GreenMail comes closest
  because it runs a real per-user IMAP store. smtp4dev's per-message relay rules are the only
  routing-aware feature in the set.
- **Failure injection:** only Mailpit ("Chaos", configurable SMTP error responses) and MailHog's
  older "Jim" chaos monkey. This is the single most under-served feature in the category — the
  ability to test *what your code does when the SMTP server says 451* is available in exactly one
  maintained tool.

**Gap.** The category is duplicated seven times across languages because the tool is a *process*,
not a library, and each ecosystem re-implemented the process in its own language for
installability reasons (`gem install mailcatcher`, `dotnet tool install smtp4dev`, `go install
mailpit`). The Testcontainers Mailpit module is the ecosystem quietly converging on "just run the
Go one in Docker" — and it is a **community** module, not an official one, meaning even that
convergence is unfunded. Meanwhile the framework-native fakes (Django outbox, Laravel fake) win on
ergonomics and lose on fidelity, and nothing bridges the two: there is no widely-used tool that
gives you *both* a typed assertion API *and* the exact bytes.

**Verified negative finding:** MailHog is **not** archived. Its GitHub repository is a normal
public repo with 219 open issues, 16k stars, and a last release of v1.0.1 dated 2020-08-11. The
"archived" belief is folklore, but Mailpit's own documentation states it was *"originally inspired
by MailHog which is no longer maintained"* and that MailHog *"hasn't seen active development or
security updates for a few years now."* The correct characterisation is **abandoned in place, not
archived** — which is worse, because dependency scanners do not flag it.

### 2.5 Address parsing and validation

| Package | Adoption | Position |
|---|---|---|
| `email-addresses` (npm) | 5,740,117/month, 271 stars | RFC 5322 grammar parser. *"This library does not validate email addresses - we can't really do that without sending an email."* |
| `addressparser` (npm) | 2,424,473/month | Nodemailer's lightweight address splitter |
| `address-rfc2822` (npm) | 72,642/month | Port of the Perl `Email::Address::XS` lineage |
| Python `email.utils` | stdlib | `parseaddr`, `getaddresses` — famously lenient |
| `flanker.addresslib` | 22,527/month, last release 2024-04-08 | Mailgun's parser + optional MX/heuristic validation |
| `email_address` (Rust) | **59,751,099 all-time; 21,069,147 recent** | v0.2.9, **last updated 2024-07-31** — massively used, two years without a release |
| `addr` (Rust) | 20,732,398 all-time | v0.15.6, **last updated 2022-08-31** — domain/PSL parsing only, four years stale |
| .NET `MailAddress` | BCL | Constructor-throws validation |
| `email-validator` (npm) | 10,737,984/month | Regex-based |
| `email-validator` (Python) | **235,471,170/month** | Syntax + optional DNS deliverability |
| Zod `z.email()` | zod: 1,097,337,319/month | Ships **four** regexes |
| Pydantic `EmailStr` | (delegates to python `email-validator`) | **[UNVERIFIED — not fetched]** |

The most honest statement in this entire research corpus comes from `email-addresses`:

> *"This library does not validate email addresses — we can't really do that without sending an
> email."*

Python's `email-validator` reaches the same conclusion from the other end. It offers DNS
deliverability checks (`check_deliverability`), turns them **off by default** because they are
*"slow and sometimes unavailable or unreliable,"* and states that verifying a mailbox exists is
futile: *"There is nothing to be gained by trying to actually contact an SMTP server"* because
*"servers are good at not giving away whether an address is deliverable or not."*

Zod's design is the cleanest evidence that validation has no single correct answer. `z.email()`
defaults to a regex the docs describe as *"roughly equivalent to the rules enforced by Gmail"* —
i.e. deliberately **stricter than the RFC** — and then ships `z.regexes.html5Email` (what browsers
enforce on `input[type=email]`), `z.regexes.rfc5322Email` (*"the classic emailregex.com regex"*),
and `z.regexes.unicodeEmail` alongside it. A library used a billion times a month declined to
pick one definition of a valid email address.

The "don't validate email with regex" discourse traces to Phil Haack's 2007 post *"I Knew How To
Validate An Email Address Until I Read The RFC"* and has been reproduced continuously for nearly
two decades. Its practical upshot — which the libraries have now internalised — is that there are
at least four distinct questions ("is it RFC 5322 grammatical?", "will my MTA accept it in
`RCPT TO`?", "does the domain have MX?", "will a human read it?") and they need four different
answers.

**Gap.** Rust's `email_address` at 21M recent downloads with no release since July 2024, and `addr`
at 20.7M lifetime downloads with no release since August 2022, are the ecosystem's clearest
signal that address handling is treated as *finished*. Nothing connects the parse result to the
send: no library says "this address parsed, and here is the exact `RCPT TO` string I will emit,
and here is the SMTPUTF8 requirement it implies." Deliverability checks (MX lookup,
disposable-domain lists) are universally treated as a separate, optional, off-by-default concern
bolted onto a syntax validator.

### 2.6 Templating and HTML email

| Tool | Adoption | Owner | Scope |
|---|---|---|---|
| **MJML** | 7,982,310/month npm; 18.2k stars | **Mailjet (Sinch)** — an ESP | *"a markup language... designed to reduce the pain of coding a responsive email"*; compiles to HTML. Does not send. |
| **react-email** | `react-email` 15,120,896/mo; `@react-email/components` **18,736,124/mo**; 19.6k stars | **Resend** — an ESP | *"can be converted into HTML and sent using any email service provider."* Ships integration examples for Resend, Nodemailer, SendGrid, MailerSend, Mailgun, Postmark, AWS SES, Azure, Plunk, Scaleway. |
| **Maizzle** | 9,623/month npm; 1.6k stars | independent | v6.0.1 (2026-06-16); *"a Vite-powered framework for building HTML emails with Vue and Tailwind CSS"* |
| **Foundation for Emails** | 368,324/month npm; 7.8k stars | Foundation/ZURB | *"This repo will continue to receive maintenance updates but new feature development will happen in Inky v2"* — feature-frozen |
| **juice** | 12,969,396/month; 3.3k stars | Automattic | *"Given HTML, Juice will inline your CSS properties into the `style` attribute."* v12.1.1 (2026-06-15) |
| **premailer** (Ruby) | **125,536,574 total gem downloads**; v1.29.0 (2026-03-10) | — | *"Improve the rendering of HTML emails by making CSS inline, converting links and warning about unsupported code."* |
| **premailer** (Python) | 4,987,933/month | — | same lineage |
| **inline-css** | 1,086,214/month | — | juice alternative |
| **Handlebars / Liquid** | handlebars 175,511,215/mo; liquidjs 9,016,451/mo | — | Generic; the "email templating pattern" is just these plus an inliner |
| `nodemailer-express-handlebars` | 221,679/month | — | The glue that proves templating is bolted on |
| **html-to-text** | 58,243,167/month | — | The plaintext-alternative half nobody talks about |

**Evidence that templating is considered a separate concern — and deliberately so.** The two
dominant tools in this category are owned by **email service providers**: MJML by Mailjet (now
Sinch) and react-email by Resend. Neither sends mail. Both ship provider-agnostic integration
docs. This is a strategically coherent position for an ESP: templating is the top of the funnel,
so subsidising a best-in-class open-source templater that terminates in "now hand this HTML to a
sender" routes developers toward buying a sender. It is not in an ESP's interest to fund the MIME
and SMTP runtime that would let a developer *not* buy a sender.

The CSS-inlining sub-category is the sharpest example of a permanently-separate concern: `premailer`
has 125.5M lifetime RubyGems downloads and `juice` 13M/month, and they exist purely because email
clients' CSS support is a moving target defined by Outlook and Gmail rather than by any spec a
library could encode once.

**Gap.** Templating output is a `string`. Nothing carries the knowledge that a particular MJML
output requires a particular MIME structure (multipart/related for the embedded images,
multipart/alternative for the text part generated by `html-to-text`, quoted-printable to survive
line-length limits). The developer re-derives that structure by hand at the boundary, every time,
in every language.

### 2.7 Queueing, retry, scheduling

The strongest evidence in this document about *where retry belongs* comes from the frameworks
themselves, and they all say the same thing: **not in the mailer**.

- **Django** — documentation states plainly that queueing is not Django's job: *"There are
  community-maintained solutions! ... Third-party email backends are available that: ... Offload
  email sending to asynchronous task queues."* Django's own contribution is connection reuse
  (`send_messages()` for a batch, or `open()`/`close()` via a context manager), not retry.
- **Rails** — `deliver_later` *"is backed by Active Job."* `deliver_now` for immediate. ActionMailer
  contributes composition; ActiveJob contributes durability.
- **Laravel** — `Mail::queue()`, `Mail::later(now()->plus(minutes: 10), ...)`, `ShouldQueue` on the
  Mailable, `->onConnection('sqs')->onQueue('emails')`. When a Mailable implements `ShouldQueue`
  it is queued *even if you call `send`* — the queue wins over the mailer by design. Testing
  splits accordingly: `assertSent` vs `assertQueued`.
- **Symfony** — `$mailer->send($email)` dispatches a `SendEmailMessage` through Messenger when an
  async transport is configured, and *"the 'rendering' of the email (computed headers, body
  rendering, ...) is also deferred and will only happen just before the email is sent by the
  Messenger handler."* Retry policy lives in Messenger, not Mailer.
- **BullMQ** (32,357,798/month) — `attempts` plus fixed or exponential backoff
  (`2 ^ (attempts - 1) * delay`), optional jitter, and custom strategies where returning `0`
  re-queues at the tail and `-1` refuses further retries.
- **Sidekiq** — 25 retries over roughly 20 days with backoff
  `(retry_count ** 4) + 15 + (rand(10) * (retry_count + 1))`, then the Dead Job queue. Its stated
  philosophy is explicitly *not* mail-specific: *"Sidekiq retries are for **unexpected** errors:
  bugs, 3rd party service downtime, etc."*

**Dedicated mail queues** occupy a different tier — they are servers, not libraries:

- **Postal** (16.8k stars) — *"a complete and fully featured mail server for use by websites & web
  servers. Think Sendgrid, Mailgun or Postmark but open source."*
- **Cuttlefish** (1.6k stars) — transactional email server with bounce tracking, open/click
  tracking, GraphQL API, webhooks, built-in DKIM; **uses Postfix underneath for delivery**; has
  **no published releases** across 2,894 commits; README describes it as beta but production-used
  by the OpenAustralia Foundation.
- **Haraka** (5.6k stars, v3.2.1, 2026-05-25) — high-throughput Node SMTP server with an outbound
  delivery engine, explicitly scoped: *"not a mail store, an LDA, or an IMAP server"* and
  *"designed to work alongside those systems."*

**Gap.** Retry belongs to the job runner, and every ecosystem already has one — so a unified mail
library cannot claim retry without either duplicating Sidekiq/BullMQ/Messenger or fighting them
for ownership of the durable state. But the job runner retries on *exceptions*, and the interesting
email failures are not exceptions: a `4xx` deferral is a temporary condition with a
protocol-specified meaning, a `5xx` rejection is permanent and must never be retried, and a
per-recipient `RCPT TO` failure inside an otherwise-successful transaction is neither. Sidekiq's
own doctrine (*"retries are for unexpected errors"*) says the job runner is the wrong place for
this classification — and no mailer library exports it in a form a job runner could consume.

### 2.8 Connection pooling

| Implementation | Mechanics | Documented caveat |
|---|---|---|
| **Nodemailer `pool: true`** | `maxConnections` (5), `maxMessages` (100), `rateDelta` (1000ms), `rateLimit` (0 = off) | *"Create one transporter and reuse it throughout your application. Creating multiple transporters defeats the purpose of pooling."* Also: for extremely high volume, use the SES transport instead. |
| **lettre `SmtpTransport`** | Pool feature is **on by default**; grows to multiple connections under concurrency *"as SMTP does not support multiplexing within a single connection"*; configured via `SmtpTransportBuilder::pool_config` | *"connection reuse is not possible if the `SmtpTransport` instance is dropped after every email send operation."* |
| **Django** | `send_messages([...])` sends a batch on one connection; `with mail.mailers["notifications"] as backend:` opens/closes explicitly | No pool at all — connection reuse is manual and per-block |
| **MailKit `SmtpClient`** | Reuse a connected client across sends | **[UNVERIFIED — MailKit's specific reuse guidance page was not fetched]** |
| **JavaMail / Angus Mail `Session`** | Session reuse + `Transport` connect/sendMessage/close | **[UNVERIFIED — not fetched]** |
| **Simple Java Mail** | Ships an explicit connection pool as a feature | v9.1.0, 2026-07-11 |
| **Upyo `@upyo/pool`** | Pooling shipped as a *separate package* | — |

The recurring complaint is identical across all of them and is a **lifetime** complaint, not a
protocol complaint: pooling only works if the transport object outlives the request, and the
natural way to write a web handler is to construct the transport inside the handler. Nodemailer
and lettre both had to write the same warning into their docs. Django sidesteps it by not
pretending to pool. Upyo's decision to ship pooling as `@upyo/pool` — a decorator over a transport
rather than a mode of one — is the most structurally honest answer found in this survey.

**Gap.** Nobody models the interaction between pooling and per-provider limits as data. Nodemailer
gives you `rateLimit`/`rateDelta` as numbers you must discover from your provider's docs; nothing
reads them from the SMTP greeting or from a provider profile, and nothing surfaces "you are being
throttled" as a distinguishable outcome from "the message was rejected."

### 2.9 Deliverability and reputation

| Tool | Type | Adoption / status |
|---|---|---|
| `mailauth` (JS) | DKIM/SPF/DMARC/ARC/BIMI verification + signing | 1,328,880/month — Nodemailer ecosystem |
| `dkim-signer` (JS) | DKIM signing only | 558,930/month |
| `mail-auth` (Rust) | *"DKIM, ARC, SPF and DMARC library for Rust"* | 461,213 all-time; v0.12.1, 2026-08-16 — Stalwart Labs |
| `Symfony\Component\Mime\Crypto\DkimSigner` | DKIM signing | **Lives in the Mime component, not the Mailer component** |
| MimeKit DKIM / S/MIME / PGP | signing inside the MIME library | within 310.1M downloads |
| **OpenDKIM** | milter + C library | **Dormant since 2015.** *"it's laid dormant since 2015, with bug reports and feature requests being largely ignored"*; cannot support RFC 8463 Ed25519 keys or RFC 8301 crypto updates; the recommended replacement is `dkimpy-milter`. GitHub mirror: 117 stars. |
| **mail-tester.com** | Hosted spam-score service | Free tier; SpamAssassin scoring + SPF/DKIM/DMARC + blacklist checks + broken-link detection |
| **GlockApps** | Inbox-placement seed testing | **[UNVERIFIED — not fetched; web-search budget exhausted]** |
| **Google Postmaster Tools** | Receiver-side reputation dashboard | The authority for the spam-rate threshold below |

**What is inside vs outside a sending library's remit?** The line has moved, and the evidence is
unusually crisp.

*Inside, and increasingly so:* **DKIM signing**. Symfony puts `DkimSigner` inside the **Mime**
component — i.e. signing is a property of the *message*, not of the *transport*. MimeKit does DKIM,
S/MIME and PGP within the MIME library. Stalwart's `mail-send` bundles DKIM into the *sender*.
Simple Java Mail exposes mailer-level DKIM defaults. Three different ecosystems independently
concluded that signing is library work — but they disagree about *which* library, which is itself
a symptom of the fragmentation.

*Outside, permanently:* **reputation**. Since **February 1, 2024**, Google's bulk-sender
requirements (5,000+ messages/day) mandate SPF *and* DKIM *and* DMARC with domain alignment,
one-click unsubscribe via RFC 8058 headers (`List-Unsubscribe-Post: List-Unsubscribe=One-Click`
plus `List-Unsubscribe: <URL>`), TLS transmission, valid forward and reverse DNS, valid
`Message-ID`, RFC 5322 compliance — and *"Keep spam rates reported in Postmaster Tools below
0.30%"* with a recommended target below 0.10%. Note what that last requirement is: a threshold on
a number computed by the **receiver**, visible only in the receiver's dashboard, about
**recipient behaviour**. No sending library can measure it, and therefore no sending library can
tell you whether your send succeeded in the sense that matters.

**Gap.** A library can guarantee the *mechanical* half of the 2024 requirements (correct headers,
correct signatures, correct MIME) and can guarantee none of the *behavioural* half. Notably, the
one-click-unsubscribe header pair is exactly the kind of thing a message builder should emit and
verify — and I found no builder in any language that treats RFC 8058 conformance as a validated
property of a constructed message rather than as two headers you remember to add.

### 2.10 Full mail servers and relays

| Server | Scope | Adoption / status |
|---|---|---|
| **Postfix** | The incumbent MTA | **[UNVERIFIED — market-share figures not fetched]** |
| **Exim** | The other incumbent MTA | **[UNVERIFIED — not fetched]** |
| **Haraka** (Node) | *"a highly scalable Node.js SMTP server with a modular plugin architecture"*, filtering MTA + MSA + outbound engine; explicitly *"not a mail store, an LDA, or an IMAP server"* | 5.6k stars; v3.2.1, 2026-05-25 |
| **Stalwart** (Rust) | *"All-in-one Mail & Collaboration server. Secure, scalable and fluent in every protocol (IMAP, JMAP, SMTP, CalDAV, CardDAV, WebDAV)"* with DMARC/DKIM/SPF/ARC | **14.4k stars**; dual-licensed AGPL-3.0 + Stalwart Enterprise License v2 |
| **Maddy** (Go) | *"replaces Postfix, Dovecot, OpenDKIM, OpenSPF, OpenDMARC and more with one daemon with uniform configuration and minimal maintenance cost"*; IMAP storage is *"beta"* | 6k stars; **v0.9.5, 2025-05-23 — ~15 months without a release** |
| **Postal** | *"a complete and fully featured mail server... Think Sendgrid, Mailgun or Postmark but open source"* | 16.8k stars |
| **Cuttlefish** | Transactional server; **delegates actual delivery to Postfix** | 1.6k stars; no releases |
| **vSMTP** (Rust) | *"Next-gen Mail Transfer Agent (MTA) written in Rust"* | 40,724 all-time; **144 recent**; v2.2.1 2023-03-31; **GitHub repo returns 404** |

**Where is the boundary between "library" and "server" drawn?** Stalwart draws it in the most
instructive place, because it draws it *inside its own organisation*: `mail-parser`,
`mail-builder`, `mail-send` and `mail-auth` are published as independent MIT/Apache crates with
their own version numbers and their own consumers, while the server that consumes them is AGPL +
commercial. Stalwart Labs monetises the *server* and gives away the *runtime*. That is the
economics of this entire landscape in one repository graph.

Cuttlefish draws the line differently and more revealingly: it is a full transactional-email
product that **shells out to Postfix** for delivery, because reimplementing an outbound MTA
(queue persistence, retry schedules, MX failover, TLS policy, bounce processing) is a
multi-year project that a Rails app has no business attempting.

**Gap.** The library tier tops out at "hand bytes to one SMTP session." The server tier starts at
"own a durable queue, an MX resolver, a retry schedule and a bounce parser." The space between —
an application that wants durable, observable, per-recipient outbound delivery *without* running
an MTA — is served by nobody except commercial ESP APIs.

### 2.11 Prior claimants to "modern, comprehensive" — and the graveyard

See §4 for the full graveyard. Living claimants found:

| Project | Claim | Adoption | Status |
|---|---|---|---|
| **Upyo** (`@upyo/core`) | *"a cross-runtime email library that provides a unified, type-safe API for sending emails across Node.js, Deno, Bun, and edge functions"*; results *"come back as a discriminated union you can narrow safely"* | **18,928/month**; 563 stars | Active. Packages: `@upyo/smtp`, `jmap`, `lettermint`, `mailgun`, `plunk`, `resend`, `sendgrid`, `ses`, plus `@upyo/pool`, `@upyo/retry`, `@upyo/mock`, `@upyo/opentelemetry`. **No MIME parsing, no receiving.** |
| **python-emails** (`emails`) | *"Build, transform, and send emails in Python with a high-level API"* — HTML+text in one object, attachments, inline images, **CSS inlining**, **DKIM signing**, loaders from URL/file/dir/ZIP/RFC-822, SMTP with SSL/TLS, async via aiosmtplib | **740,853/month**; 426 stars | Active (v1.1.2, May) |
| **Simple Java Mail** | *"robust Java mailing library"* over Angus Mail: DKIM, S/MIME per-recipient, batch, async, **connection pool**, SMTP proxy, DSN, Outlook conversion, CLI | 1.3k stars; v9.1.0, 2026-07-11 | Active; **single maintainer** |
| **`wneessen/go-mail`** | *"quickly evolved into a full-fledged mail library"*; *"Easy to use, yet comprehensive"*; forked and extended the stdlib `net/smtp`; deliberate zero-third-party-dependency policy | 1.4k stars; v0.7.3, 2026-05-12 | Active |
| **Swoosh** (Elixir) | *"Compose, deliver and test your emails easily"* | 1.5k stars; v1.26.2, 2026-06-25 | Active |
| **Bamboo** (Elixir) | *"Testable, composable, and adapter based Elixir email library"* | 2k stars | **Transferred from thoughtbot to the BEAM Community** |
| **PHPMailer** | *"Probably the world's most popular code for sending email from PHP!"* | 22.2k stars; v7.1.1, 2026-05-18 | Active — and notably **recommends its competitors**: *"if you don't use PHPMailer, there are many other excellent libraries"* (Symfony Mailer, Laminas/Mail, ZetaComponents) |

Upyo is the closest living analogue to the Mailphase thesis found anywhere in any language: typed,
cross-runtime, discriminated-union outcomes, transport-agnostic, with pooling, retry, mocking and
OpenTelemetry as first-class composable packages. Its adoption is **18,928 downloads/month against
Nodemailer's 84,473,143** — a ratio of roughly 1 : 4,460. That number is the single most important
market datum in this report.

---

## 3. Master table: Problem → Partial solution → Gap

| # | Problem | Partial solution (adoption) | Deliberately NOT in scope | Gap |
|---|---|---|---|---|
| 1 | Build a correct RFC 5322/MIME message | mail-builder (1.18M all-time), mimetext (6.8M/mo), Python `email.message`, MimeKit (310M), symfony/mime, mailcomposer (1.06M/mo) | Sending; parsing (mail-builder says so explicitly); Go has **no stdlib builder at all** | Builder has no knowledge of the session it will be sent over; encoding choices are made blind to 8BITMIME/SMTPUTF8 negotiation |
| 2 | Parse arbitrary real-world MIME | mailparser (17.9M/mo), mailparse-rs (12.6M all-time), mail-parser (3.2M), Python `email.parser`, MimeKit, flanker (dormant since 2024-04) | Building (in Node/Rust); sending everywhere | Rust has two rival parsers and no shared header substrate; no round-trip guarantee between any parser and any builder |
| 3 | Speak SMTP | Go `net/smtp` (**frozen**), aiosmtplib (16.3M/mo), mail-send (492k), lettre (16.1M all-time), emailjs (185k/mo) | MIME construction; DKIM (except mail-send); retry; outcomes | Per-recipient `RCPT TO` results are collapsed into one success/failure; 4xx vs 5xx not surfaced as distinct types |
| 4 | See what was actually sent, in tests | Mailpit (10.2k★, active), MailHog (16k★, **dead since 2020, not archived**), MailCatcher, smtp4dev, GreenMail, aiosmtpd (1.9M/mo), Django `outbox`, Nodemailer stream transport, `Mail::fake()` | Framework fakes deliberately expose objects, not bytes; only Mailpit ships failure injection ("Chaos") | No tool gives both a typed assertion API and the exact wire bytes; per-recipient assertions essentially unavailable; the cross-language answer (Testcontainers Mailpit) is an unofficial **community** module |
| 5 | Decide if an address is usable | email-addresses (5.7M/mo), email-validator-py (**235M/mo**), email_address-rs (21M recent, **stale since 2024-07**), Zod (ships 4 regexes), addr-rs (**stale since 2022-08**) | Validation, explicitly: *"we can't really do that without sending an email"*; deliverability off by default | Four different questions, four answers, zero linkage to what `RCPT TO` will actually carry |
| 6 | Produce HTML that survives Outlook | MJML (8M/mo, **Sinch-owned**), react-email (15M + 18.7M/mo, **Resend-owned**), juice (13M/mo), premailer (125.5M lifetime gem), Maizzle, Foundation for Emails (**feature-frozen → Inky v2**) | Sending, universally and by design | Output is a bare string; the MIME structure it implies (related/alternative/encoding) is re-derived by hand every time |
| 7 | Retry a failed send durably | ActiveJob/Sidekiq (25 retries/20 days), Laravel queues, Celery, Symfony Messenger, BullMQ (32.4M/mo) | Django *explicitly* punts to third parties; Symfony Mailer punts to Messenger; Rails punts to ActiveJob | Job runners retry on **exceptions**; SMTP 4xx-vs-5xx-vs-per-recipient classification is never exported in a form a job runner can act on |
| 8 | Reuse expensive TLS sessions | Nodemailer `pool` (in 84.5M/mo), lettre pool (default on), Django `send_messages`/`open()`, Simple Java Mail pool, `@upyo/pool` | Django doesn't pool at all | Identical documented complaint everywhere: the transport must outlive the request, and idiomatic handler code constructs it per-request |
| 9 | Get the mail into the inbox | mailauth (1.3M/mo), mail-auth-rs, Symfony `DkimSigner` (**inside Mime**), MimeKit DKIM/S-MIME/PGP, OpenDKIM (**dormant since 2015**), mail-tester, Postmaster Tools | Reputation is receiver-side by construction | Google's Feb 2024 rules make success a **spam-rate figure in the receiver's dashboard**; RFC 8058 one-click-unsubscribe conformance is validated by no builder found |
| 10 | Actually run outbound mail | Postfix/Exim, Haraka (5.6k★), Stalwart (14.4k★), Maddy (6k★, **no release in ~15mo**), Postal (16.8k★), Cuttlefish (**delegates to Postfix**) | Haraka: *"not a mail store, an LDA, or an IMAP server"* | Nothing serves "durable, observable, per-recipient outbound delivery without running an MTA" except commercial ESP APIs |
| 11 | One unified typed runtime | Upyo (**18.9k/mo**), python-emails (741k/mo), Simple Java Mail, go-mail, Swoosh/Bamboo, FluentEmail (**stalled 2022**) | Upyo: no MIME parsing, no receiving | Every attempt either stops at "send" or dies with its sponsor; see §4 |

---

## 4. The graveyard

Ordered roughly by how closely each matches the unified-runtime thesis.

**1. `mail` — the 1aim / dac-gmbh Rust facade. The single closest prior attempt found.**
A facade crate re-exporting **mail-core** (the `Mail` type, create/modify/encode), **mail-headers**
(header components, `MediaType`, `Domain`), **mail-smtp** (send over SMTP with automatic
sender/receiver derivation), **mail-template** (Handlebars-backed rendering), and
**mail-internals** (`header_encoding`). Its authors described it as *"a modular Rust library for
creating, modifying and then encoding mails"* and wrote *"At 1aim, we are already using mail in
production."* They explicitly noted the one missing piece: *"It currently does not support parsing
mails, but is designed in a way that decoding capabilities could be easily added in the future."*
**Status: dead.** crates.io shows v0.7.0, last updated **2020-06-06**, 23,535 lifetime downloads
and **167 recent downloads**. The repository at `github.com/dac-gmbh/mail` returns **404** — the
code is gone from GitHub entirely; only crates.io and docs.rs preserve it. This is the graveyard's
centrepiece: a modular, typed, unified Rust mail runtime with template and SMTP bindings, built by
a company, used in production, and erased when the company moved on.

**2. vSMTP — "Next-gen Mail Transfer Agent (MTA) written in Rust."** crates.io: v2.2.1, last
updated **2023-03-31**, 40,724 lifetime downloads, **144 recent**. `github.com/viridIT/vSMTP`
returns **404**. A VC-adjacent commercial open-source MTA that vanished repository-first.

**3. FluentEmail — "All in one email sender for .NET and .NET Core."** The most explicit
all-in-one claim found in the .NET world: Razor and Liquid templating, senders for SMTP, SendGrid,
Mailgun, Mailtrap and MailKit, DI integration, fluent composition. 3.2k GitHub stars,
**14.8M lifetime NuGet downloads** for `FluentEmail.Core`. **Last release 3.0.2, published
2022-03-17** — over four years without a release while averaging ~4,300 downloads/day. Not
archived, no maintainer-wanted notice; simply stopped.

**4. Swiftmailer — the only *successful* succession in the corpus.** 9.4k stars. Archived
**2021-11-17** with an explicit hand-off: *"Swiftmailer will stop being maintained at the end of
November 2021. Please, move to Symfony Mailer at your earliest convenience."* Notable because it is
the exception: a maintainer with an institution behind it (SensioLabs/Symfony) deliberately killed
his own library in favour of a successor he also controlled. Every other entry in this list died
without a successor.

**5. MailHog — abandoned in place, not archived.** 16k stars — still the most-starred tool in the
test-inbox category. **Last release v1.0.1, 2020-08-11. 219 open issues.** Verified: the
repository shows **no archive banner**; it is a normal, writable, public repo that nobody writes
to. Mailpit's documentation states it was *"originally inspired by MailHog which is no longer
maintained"* and that MailHog *"hasn't seen active development or security updates for a few years
now."* The npm client `mailhog` still pulls **145,056 downloads/month**, i.e. CI pipelines are
still talking to a server that has had no security updates in six years.

**6. OpenDKIM — dormant since 2015.** *"[It] has been one of the most popular DKIM signers and
verifiers in the Linux world. However, it's laid dormant since 2015, with bug reports and feature
requests being largely ignored... the DKIM standard is evolving without it, so it's time to retire
it."* Concretely: it cannot do RFC 8301 (crypto updates) or RFC 8463 (Ed25519 keys). The
recommended replacement is `dkimpy-milter`; Rspamd's signer is the other common answer. The
canonical implementation of the single most security-critical piece of the email stack stopped a
decade ago.

**7. Nylas sync-engine — "IMAP/SMTP sync system with modern APIs."** 3.5k stars, AGPL-3.0, last
release **January 2017**, with the README pointing at the commercial product: *"We provide a fully
managed and supported version of the Nylas sync engine for production apps."* The companion
desktop client, Nylas Mail (N1), was killed outright ("Sunsetting Nylas Mail Development"; the
issue tracker carries a *"THIS PROJECT IS DEAD"* thread). This is the clearest instance of the
open-source-to-hosted pivot: the unified layer was built, proved valuable, and then withdrawn
behind an API.

**8. flanker (Mailgun) — a provider's parsing library, deprioritised.** 1.7k stars; address
parsing (`flanker.addresslib`) plus MIME parsing (`flanker.mime`). **Last release v0.9.16,
2024-04-08**; 22,527 PyPI downloads/month. Its recent release notes are maintenance-only
("backport for the deprecated `imghdr` library", "collections imports for Python 3.10"). An ESP
built the best Python MIME/address library, then let it drift.

**9. Marrow Mailer (formerly TurboMail) — Python's pluggable delivery framework.**
*"A highly efficient and modular mail delivery framework for Python 2.6+ and 3.2+, formerly called
TurboMail."* Managers, transports (SMTP, SES, sendmail, mbox, maildir), an extension API. 294
stars; **13,687 PyPI downloads/month**; the README's most recent structural note is *"The 4.0
series is the last to support Python 2."*

**10. envelopes — "Mailing for human beings."** 581 stars; a Requests-style ergonomic wrapper over
Python's `email` + `smtplib`. README still says it *"should be considered **beta**."* The naming
alone dates it to the 2013–2015 "for humans" wave.

**11. gomail (`go-gomail/gomail`).** 4.7k stars, 90 commits, no releases surfaced, 91 open issues
and 19 open PRs. Widely treated as unmaintained; **[UNVERIFIED — the commits Atom feed and the
releases page were both blocked by robots.txt during this session, so I could not pin the last
commit date]**.

**12. `jordan-wright/email` (Go).** *"Robust and flexible email library for Go."* 2.8k stars;
**last release v4.0.0, 2020-06-04**; 42 open issues, 15 open PRs; no archive notice.

**13. MailCore2.** 2.7k stars; *"a simple and asynchronous Objective-C API to work with the e-mail
protocols IMAP, POP and SMTP"*, with RFC 822 parsing and HTML rendering. **Last release 0.6.4,
2020-08-01.**

**14. VMime (C++).** *"A powerful C++ class library for working with RFC-822 and MIME messages and
Internet messaging services like IMAP, POP or SMTP"* — parsing, generation, attachments, POP3,
IMAP, SMTP, maildir, sendmail, SSL/TLS, X.509, SASL. This is a *textbook* statement of the unified
thesis, from roughly 2004. 302 stars, 91 open issues.

**15. libetpan (C).** *"The purpose of this mail library is to provide a portable, efficient
framework for different kinds of mail access: IMAP, SMTP, POP and NNTP"* plus RFC 822/MIME build
and parse and mbox/maildir/MH. 629 stars; last release **1.10.1, 2024-06-14** — alive but glacial
(1.7.2 in 2016 → 1.8 in 2022).

**16. Foundation for Emails.** 7.8k stars, 368,324 npm downloads/month, and an explicit
feature-freeze: *"This repo will continue to receive maintenance updates but new feature
development will happen in Inky v2."*

**17. `emailjs-mime-builder`.** 95,704 downloads/month for a builder from the whiteout.io
browser-crypto lineage that has no living project around it.

**18. Apache Commons Email.** *"provides an API for sending email, simplifying the JavaMail API."*
178 stars; the current artifact is **2.0.0-M1**, a milestone rather than a GA release.

### Negative findings on the graveyard

- **I found no prior unified attempt in Go.** Go's graveyard is full of *senders* (gomail,
  jordan-wright/email) and *parsers* (enmime), and one living comprehensive library
  (`wneessen/go-mail`), but nothing that ever claimed a unified typed MIME+SMTP runtime with
  outcome modelling. The `net/smtp` freeze notice is plausibly the direct cause: the stdlib
  declared the ceiling, and the ecosystem built to it.
- **I found no prior unified attempt in Elixir.** Both Bamboo and Swoosh are compose-and-deliver
  adapter libraries; neither parses MIME nor models outcomes beyond ok/error tuples.
- **Perl, Haskell, OCaml, Zig and Swift were not searched.** The web-search budget for this session
  was exhausted (200/200 calls) before those ecosystems could be covered. Their absence from this
  report is a gap in the research, **not** a finding that no attempt exists. Perl in particular is
  likely to have relevant history (the `Email::*` / `Email::MIME` / `Email::Sender` family is a
  known modular stack) and should be researched separately.
- **I did not find any project claiming "explicit outcomes" as a headline feature except Upyo.**
  Upyo's discriminated-union result type is the only instance in this corpus of a library treating
  the *result* of a send as a modelled type rather than as an exception or a boolean.

---

## 5. Why has no definitive unified successor emerged?

Ranked by strength of the evidence gathered, strongest first.

### 5.1 The unified design already exists — it is deliberately shipped as a package family (evidence: STRONG)

Three independent maintainers/orgs each own a complete, coherent design of the whole problem and
each chose to publish it as siblings rather than as one artifact:

- **Andris Reinman**: `nodemailer` (84,473,143/mo), `mailparser` (17,879,943/mo), `libmime`
  (28,329,388/mo), `smtp-server` (1,590,215/mo), `mailauth` (1,328,880/mo), `imapflow`
  (6,957,563/mo), plus `postal-mime` and the Ethereal test service and EmailEngine.
- **Stalwart Labs**: `mail-builder`, `mail-parser`, `mail-send`, `mail-auth`, feeding the Stalwart
  server.
- **Jeffrey Stedfast**: `MimeKit` (310.1M) + `MailKit` (260.4M).

The decisive quote is `mail-builder`'s: *"This library does not support sending or parsing e-mail
messages as these functionalities are provided by the crates `mail-send` and `mail-parser`."* This
is not fragmentation-by-neglect; it is a stated architectural position by the people who could
trivially have merged them. The MimeKit/MailKit download delta (~50M) proves the split has real
consumers: one in five MimeKit users never wants a transport.

The implication for the Mailphase thesis is uncomfortable but important: the market has already
been offered unified *designs*, and it consumes them **piecewise**. Nodemailer's 84.5M/month
versus Upyo's 18.9k/month is not a verdict on typed outcomes; it is a verdict on how much
switching cost a working ecosystem will absorb.

### 5.2 "Success" is defined by the receiver, so explicit outcomes require becoming a service (evidence: STRONG)

Symfony states the library-side boundary exactly: *"Symfony Mailer considers that sending was
successful when your transport (SMTP server or third-party provider) accepts the mail for further
delivery."* Everything a user actually cares about — bounced, deferred, spam-foldered, unsubscribed
— arrives afterwards, on a channel the sending library does not hold: an asynchronous DSN, a
provider webhook, or a receiver dashboard.

Google's February 2024 bulk-sender rules formalised this. The binding requirement is *"Keep spam
rates reported in Postmaster Tools below 0.30%"* — a receiver-computed metric about recipient
behaviour. The projects that do model real outcomes all crossed the line into being servers:
Postal, Cuttlefish (bounce tracking, open/click tracking, GraphQL, webhooks), Haraka's outbound
engine, EmailEngine. A library that promises typed outcomes can honestly deliver
`Accepted | Deferred(4xx) | Rejected(5xx) | PerRecipient[...]` — a genuine improvement over today's
boolean — but cannot deliver `Delivered | Bounced | Spam` without owning a return path.

### 5.3 Retry genuinely belongs to the job runner, and every ecosystem already has one (evidence: STRONG)

Four major frameworks independently and explicitly delegate:

- Django: *"Third-party email backends are available that: ... Offload email sending to
  asynchronous task queues."*
- Rails: `deliver_later` *"is backed by Active Job."*
- Laravel: `ShouldQueue` overrides `send()`.
- Symfony: Messenger owns it, and even *rendering* is deferred to the Messenger handler.

And the job runners own sophisticated machinery a mail library would have to duplicate: Sidekiq's
25 retries over ~20 days with quartic backoff and a Dead Job queue; BullMQ's
`2^(attempts-1) * delay` with jitter and custom strategies returning `0`/`-1`. A unified mail
library that included retry would be in direct conflict with the app's existing durable-job
infrastructure over ownership of state.

The *residual* opportunity is narrow but real, and it is the one gap nobody fills: Sidekiq's own
doctrine says *"retries are for **unexpected** errors,"* yet SMTP failures are highly structured
and *expected* (4xx deferral is a normal protocol event with a defined meaning; 5xx must never be
retried; per-recipient rejection is neither). A library could export that classification as data
for the job runner to act on. None does.

### 5.4 The money is in providers, and providers fund the funnel, not the runtime (evidence: STRONG)

The two dominant templating tools are ESP-owned: **MJML** (7,982,310/mo) by Mailjet/Sinch and
**react-email** (15,120,896/mo plus 18,736,124/mo for `@react-email/components`) by **Resend**. The
dominant free test inbox for Node, **Ethereal**, is *"service provided by EmailEngine"* — a
commercial product. Forward Email sponsors Andris Reinman explicitly to *"ensure the continued
maintenance and development of these essential tools... including our own Forward Email service"*
(sponsorship only — I verified the page does **not** claim any transfer of maintainership).

The `resend` npm package alone pulls **39,577,970 downloads/month** — more than mjml, juice and
mailparser combined. Resend has raised from Andreessen Horowitz and Elad Gil
(**[UNVERIFIED — exact round sizes are gated behind Crunchbase]**). The commercial logic is
unambiguous: fund the tools that end with *"now hand this to a provider"*, do not fund the runtime
that would let a developer skip the provider.

Against that, the runtime maintainers' funding is: Jeffrey Stedfast's GitHub Sponsors page, for
libraries with **570M combined NuGet downloads**, shows **17 active sponsors** on $5–$10/month
tiers.

### 5.5 High-quality incumbents are "finished," and their quality suppresses successors (evidence: MODERATE–STRONG)

Several load-bearing packages are stale by any normal metric and nobody cares, because they are
complete:

- `email_address` (Rust): **21,069,147 recent downloads**, last release **2024-07-31**.
- `addr` (Rust): 20,732,398 lifetime downloads, last release **2022-08-31**.
- `mailparse` (Rust): 3,243,910 recent downloads, last release **2025-02-27**.
- Go's `net/smtp`: **formally frozen**, and still the base that `wneessen/go-mail` forked.

A successor to a finished library has no problem to solve and inherits only risk. Meanwhile the
bus factor is brutal — Nodemailer, MimeKit/MailKit, Simple Java Mail and mail-builder are each
essentially one person — but bus factor is a *latent* risk, and latent risk does not motivate
migration. Note the asymmetry that makes this stable: the incumbents are simultaneously (a)
excellent, (b) unfunded, and (c) irreplaceable, which is exactly the configuration in which
nothing changes until something breaks.

### 5.6 MIME complexity is large, bounded, and already paid for — once per ecosystem (evidence: MODERATE–STRONG)

Thunderbird's own "Relevant RFCs" list runs to **68 RFCs**, of which roughly a dozen are core MIME
(822, 2045–2049, 2183, 2184/2231, 2369, 4021, 4288, 4289) before you reach S/MIME (5), PGP/MIME
(3), SASL/GSSAPI (10), IMAP, POP3 and SIEVE. Jeffrey Stedfast's account of building MimeKit is
that existing .NET libraries parsed `System.String` rather than `System.IO.Stream` and so
*"failed to handle real-world non-compliant email messages,"* and that they took *"minutes"* where
*"multiple gigabytes of email"* should parse *"within the span of a few seconds."*

The cost is not *irreducible* — MimeKit, mail-parser and mailparser all demonstrably paid it. But
it is a multi-year, adversarial-input, correctness-critical cost that must be paid **separately in
every language**, and the payoff is a library nobody will pay for. This explains the shape of the
graveyard: the projects that died are overwhelmingly the ones that tried to pay this cost on a
company's time (1aim/mail, vSMTP, flanker, Nylas).

### 5.7 Language ecosystems are siloed and MIME knowledge is not a portable artifact (evidence: MODERATE)

There is no shared MIME core across languages the way there is for, say, TLS (OpenSSL), regex
(PCRE/RE2), or compression (zlib). Every ecosystem re-derives header parsing, encoded-words,
parameter continuations and charset handling from the RFCs. The Rust case shows the cost inside a
*single* ecosystem: two rival parsers (`mailparse` 12.6M lifetime, `mail-parser` 3.2M) with no
shared substrate, and a separate builder that talks to neither.

Node is the one ecosystem that solved this internally, via `libmime` (28.3M/month) as the extracted
primitive layer under both the builder and the parser — and it took the same author owning both
halves to get there.

### 5.8 Templating and validation were successfully spun *out*, showing the market prefers narrow tools (evidence: MODERATE)

The market's revealed preference is for narrow, excellent tools over broad ones: MJML 8M/mo,
react-email 15M/mo, juice 13M/mo, premailer 125.5M lifetime gem downloads, `html-to-text` 58.2M/mo,
handlebars 175.5M/mo. Zod — a billion downloads a month — declined to pick a single definition of a
valid email address and shipped four regexes instead. Foundation for Emails froze features rather
than broaden.

An all-in-one library must compete with each of these on their own turf, in a domain where the
"right" answer changes when Outlook or Gmail changes.

### 5.9 Prior unified attempts died of sponsor attrition, not technical failure (evidence: MODERATE)

Every graveyard entry that matched the thesis died the same way: the *company* moved. 1aim/mail —
company gone, repo deleted. vSMTP — repo deleted. Nylas sync-engine — pivot to hosted. flanker —
Mailgun deprioritised. FluentEmail — maintainer moved on. Not one of them was outcompeted by a
better library, and not one hit a technical wall it announced. The evidence is consistent but each
case is individually explainable by ordinary open-source attrition, so this ranks below the
structural explanations.

Swiftmailer is the control case that proves the mechanism: it is the only unified library in the
corpus that died *into a successor*, and the reason is that its sponsor (SensioLabs/Symfony) owned
both the predecessor and the successor and could execute a hand-off — *"Please, move to Symfony
Mailer at your earliest convenience."*

### 5.10 "Email is solved enough" — for the 95% case, the answer is a provider SDK (evidence: MODERATE)

`resend` at **39,577,970 downloads/month** is a direct measurement of how many developers want
`resend.emails.send({ from, to, subject, html })` and nothing else. For that population, MIME is an
implementation detail of somebody else's HTTP endpoint, outcomes arrive by webhook, retry is the
provider's problem, and pooling is irrelevant because it is HTTPS. A unified typed MIME/SMTP
runtime is addressed to the residual population that self-hosts SMTP, relays through multiple
providers, parses inbound mail, or needs byte-level control — real, valuable, and small.

### 5.11 Weakest candidate explanations, stated for completeness

- *"MIME complexity is irreducible."* **Not supported.** Three separate maintainers reduced it to
  a maintainable library. The barrier is cost and funding, not tractability.
- *"There is no demand for better testing."* **Not supported.** Mailpit's Chaos feature, smtp4dev's
  relay rules and GreenMail's JUnit integration all indicate demand; the fragmentation is in
  *packaging*, not appetite.
- *"Nobody has tried."* **Falsified** by §4.

---

## 6. Explicit unverified items and research gaps

- **MailHog's last commit date** — the repository's commits Atom feed and `/commits/master` were
  blocked by robots.txt. Verified: last *release* v1.0.1, 2020-08-11; 219 open issues; **not**
  archived.
- **gomail's last commit date** — same robots.txt block. Its unmaintained status rests on the
  absence of releases and the 91 open issues / 19 open PRs.
- **Postfix and Exim market share** — no figures fetched; all statements about them are background,
  not evidence.
- **Mailtrap and GlockApps** — not fetched; the web-search budget (200/200) was exhausted.
- **Google Postmaster Tools' own product page** — not fetched directly; the 0.30%/0.10% thresholds
  come from Google's *Email sender guidelines* support page.
- **Resend's exact funding amounts and valuation** — Crunchbase gates the figures; only the
  investors (a16z lead, Elad Gil) and "Series A stage, 3 rounds, 15 investors" were readable.
- **MailKit's and JavaMail's documented connection-reuse guidance** — asserted from general
  knowledge, not fetched. Treat as unverified.
- **Pydantic `EmailStr`** — not fetched; it is understood to delegate to `email-validator`, which
  *was* verified.
- **`postal-mime` npm downloads** — not fetched.
- **MJML's and react-email's exact latest release dates** — star counts and download figures were
  verified; release dates were not surfaced by the fetches.
- **Cuttlefish's last commit date** — not surfaced; "no published releases across 2,894 commits"
  was.
- **Perl, Haskell, OCaml, Swift and Zig ecosystems** — **not researched.** Their absence is a
  research gap, not a negative finding. Perl's `Email::MIME` / `Email::Sender` family is a known
  modular stack and is the most likely source of additional prior art.
- **Date-reporting caution** — page-summary fetches produced at least two wrong years (flanker,
  maddy) before re-verification. Any date in this document sourced from a single GitHub page
  summary rather than a registry API or a releases listing should be treated as approximate.

---

## 7. Bibliography

**MIME construction / parsing**
- https://github.com/stalwartlabs/mail-builder
- https://crates.io/api/v1/crates/mail-builder
- https://crates.io/api/v1/crates/mail-parser
- https://crates.io/api/v1/crates/mailparse
- https://lib.rs/email
- https://github.com/muratgozel/MIMEText
- https://docs.python.org/3/library/email.html
- https://github.com/jstedfast/MimeKit
- https://www.nuget.org/packages/MimeKit
- https://www.nuget.org/packages/MailKit
- https://symfony.com/doc/current/components/mime.html
- https://pkg.go.dev/net/mail
- https://nodemailer.com/extras/mailparser/
- https://github.com/mailgun/flanker
- https://github.com/mailgun/flanker/releases
- https://www.infoq.com/news/2014/11/MimeKit-MailKit
- https://github.com/thunderbird/thunderbird-android/wiki/Relevant-RFCs

**SMTP clients / pooling**
- https://pkg.go.dev/net/smtp
- https://aiosmtplib.readthedocs.io/en/stable/
- https://crates.io/api/v1/crates/mail-send
- https://crates.io/api/v1/crates/lettre
- https://docs.rs/lettre/latest/lettre/transport/smtp/struct.SmtpTransport.html
- https://github.com/eleith/emailjs
- https://github.com/nodemailer/nodemailer
- https://nodemailer.com/smtp/pooled/
- https://nodemailer.com/transports/stream/
- https://github.com/wneessen/go-mail

**Test inboxes / servers**
- https://github.com/axllent/mailpit
- https://github.com/axllent/mailpit/releases
- https://github.com/mailhog/MailHog
- https://github.com/sj26/mailcatcher
- https://rubygems.org/api/v1/versions/mailcatcher.json
- https://github.com/rnwood/smtp4dev
- https://github.com/greenmail-mail-test/greenmail
- https://ethereal.email/
- https://testcontainers.com/modules/mailpit/
- https://docs.djangoproject.com/en/stable/topics/email/
- https://laravel.com/docs/12.x/mail
- https://github.com/haraka/Haraka
- https://github.com/stalwartlabs/stalwart
- https://github.com/foxcpp/maddy
- https://github.com/foxcpp/maddy/releases
- https://github.com/postalserver/postal
- https://github.com/mlandauer/cuttlefish
- https://crates.io/api/v1/crates/vsmtp

**Addresses / validation**
- https://github.com/jackbearheart/email-addresses
- https://github.com/JoshData/python-email-validator
- https://crates.io/api/v1/crates/email_address
- https://crates.io/api/v1/crates/addr
- https://zod.dev/api?id=emails
- https://haacked.com/archive/2007/08/21/i-knew-how-to-validate-an-email-address-until-i.aspx/

**Templating / HTML**
- https://github.com/mjmlio/mjml
- https://github.com/resend/react-email
- https://github.com/maizzle/framework
- https://github.com/foundation/foundation-emails
- https://github.com/Automattic/juice
- https://rubygems.org/api/v1/gems/premailer.json

**Queueing / retry**
- https://symfony.com/doc/current/mailer.html
- https://guides.rubyonrails.org/action_mailer_basics.html
- https://docs.bullmq.io/guide/retrying-failing-jobs
- https://github.com/sidekiq/sidekiq/wiki/Error-Handling

**Deliverability**
- https://support.google.com/a/answer/81126
- https://www.mail-tester.com/
- https://crates.io/api/v1/crates/mail-auth
- https://github.com/trusteddomainproject/OpenDKIM
- https://colincogle.name/blog/replacing-opendkim/

**Unified attempts and the graveyard**
- https://crates.io/api/v1/crates/mail
- https://docs.rs/mail/latest/mail/
- https://blog.1aim.com/post/003-mail-2-crate/
- https://github.com/dac-gmbh/mail *(404 — repository removed)*
- https://github.com/viridIT/vSMTP *(404 — repository removed)*
- https://upyo.org/
- https://github.com/dahlia/upyo
- https://github.com/lavr/python-emails
- https://github.com/lavr/python-emails/releases
- https://github.com/bbottema/simple-java-mail
- https://github.com/lukencode/FluentEmail
- https://www.nuget.org/packages/FluentEmail.Core
- https://github.com/swiftmailer/swiftmailer
- https://github.com/PHPMailer/PHPMailer
- https://github.com/apache/commons-email
- https://github.com/thoughtbot/bamboo
- https://github.com/swoosh/swoosh
- https://github.com/marrow/mailer
- https://github.com/tomekwojcik/envelopes
- https://github.com/go-gomail/gomail
- https://github.com/jordan-wright/email
- https://github.com/nylas/sync-engine
- https://www.nylas.com/blog/sunsetting-nylas-mail-development/
- https://github.com/MailCore/mailcore2
- https://github.com/kisli/vmime
- https://github.com/dinhvh/libetpan
- https://github.com/dinhvh/libetpan/releases
- https://github.com/mikel/mail
- https://rubygems.org/api/v1/gems/mail.json

**Funding / ecosystem economics**
- https://github.com/sponsors/jstedfast
- https://forwardemail.net/en/blog/docs/how-npm-packages-billion-downloads-shaped-javascript-ecosystem
- https://www.crunchbase.com/organization/resend/company_financials
- https://news.ycombinator.com/item?id=49066639
- https://dev.to/hongminhee/sending-emails-in-nodejs-deno-and-bun-in-2026-a-practical-guide-og9

**Download/metadata APIs used**
- https://api.npmjs.org/downloads/point/last-month/<packages>
- https://crates.io/api/v1/crates/<crate>
- https://pypistats.org/api/packages/<package>/recent
- https://rubygems.org/api/v1/gems/<gem>.json
