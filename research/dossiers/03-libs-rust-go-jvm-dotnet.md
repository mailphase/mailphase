# Incumbent Library Landscape: Email Composition and SMTP Sending
## Rust · Go · Java/JVM · .NET

**Research date:** 2026-08-30
**Status:** Research only. No implementation.
**Confidence conventions used throughout:**
- **[V]** = Verified from primary source (official docs, published API reference, or library source code) with the URL cited in the bibliography.
- **[I]** = Inference drawn by the author from verified facts. Explicitly flagged everywhere it appears.
- **[U]** = Could not verify. Collected in §9.

Where a claim is load-bearing (a default value, a return type, a documented behaviour that changes how a caller must write code), an exact quotation is given.

---

## 1. Method and Scope

The corpus below covers twenty-one libraries across four runtimes, grouped by the two jobs they perform — **composing a MIME message** and **handing that message to a transport**. A recurring structural finding is that these two jobs are bundled differently in each ecosystem, and the bundling choice is the single largest determinant of how much control a caller has:

- **Rust** has split them cleanly (lettre bundles both but exposes them separately; the Stalwart family splits them into `mail-builder` / `mail-send` / `mail-parser`).
- **Go** has almost no shared composition layer — `net/smtp` is transport-only and explicitly refuses to do MIME, so every library reinvents composition.
- **JVM** has one composition model (Jakarta Mail's `MimeMessage`) that everything else wraps, including Spring and Simple Java Mail.
- **.NET** has cleanly split them into two packages by the same author (MimeKit for MIME, MailKit for transport), which is the most deliberate separation in the corpus.

Sources were fetched directly. GitHub HTML issue pages are blocked by `robots.txt` for automated fetching; the GitHub **search** API (`api.github.com/search/issues`, `api.github.com/search/repositories`) responded and was used instead, while `api.github.com/repos/...` intermittently returned HTTP 403 (unauthenticated rate limiting). Where a repository-level statistic is quoted, it came from the search API on 2026-08-30. Version and download figures came from crates.io's JSON API, `pkg.go.dev`, `repo1.maven.org` `maven-metadata.xml`, and NuGet's search/registration endpoints. Source-level claims came from `raw.githubusercontent.com` and `docs.rs` rendered-source pages.

---

## 2. Rust

### 2.1 lettre

**Identity and adoption [V].** Version **0.11.23**, published **2026-08-03**. Crate created 2015-10-21. Total downloads **16,104,503**, recent downloads **5,445,119**. GitHub `lettre/lettre`: **2,256 stars, 84 open issues**, last push 2026-08-03, not archived. License MIT. This is unambiguously the default Rust mailer; nothing else in the ecosystem is close on adoption for the send-an-email use case.

**MSRV discrepancy [V, flagged].** The rendered docs.rs front page states the crate "Requires Rust 1.74 or newer," while `Cargo.toml` on `master` declares `rust-version = "1.85"`. These disagree; the README text on docs.rs appears stale relative to the manifest. Treat 1.85 as authoritative for current `master`.

**Message model [V].** Immutable-after-build, typed. `Message::builder()` returns a `MessageBuilder` consumed by chained `self`-taking methods; `.body()`, `.singlepart()` or `.multipart()` terminate the chain and produce a `Message`. Addresses are typed: `Mailbox` (display name + `Address`), and `Address` is validated. Raw header access exists in both directions — `Message::headers()` and `Message::headers_mut()` are both public, so a caller can mutate headers after construction, which is a notable escape hatch in an otherwise immutable model.

**MIME handling [V].** The caller chooses the structure explicitly. `MultiPart` has constructors for `alternative`, `related` and `mixed`, and the module documentation demonstrates the canonical nesting — alternative wrapping a related subtree wrapping HTML plus inline images, all inside mixed for attachments. There is **no inference layer**: if you want `multipart/alternative` inside `multipart/mixed`, you build both. This is the opposite of MimeKit's `BodyBuilder` and go-mail's `hasMixed()/hasRelated()/hasAlt()` inference.

The cost of explicitness shows in the issue tracker. Issue **#825, "Multipart with inline and attached files"** (open since 2022-11-09) requests an easier builder for the mixed+related+alternative case, and issue **#796, "MultiPart panics without kind set"** (open since 2022-07-15) reports a *runtime panic* rather than a compile error when the multipart kind is omitted — a builder-typestate gap.

**Content-Transfer-Encoding [V].** Chosen automatically per part. Quoting `MessageBuilder::body`:

> "Automatically gets encoded with `7bit`, `quoted-printable` or `base64` `Content-Transfer-Encoding`, based on the most efficient and valid encoding for `body`."

The caller can override by setting a `ContentTransferEncoding` header before calling `body()`; the implementation reads any existing header first. `Body` is a pre-encoded type whose documentation notes it can be reused across multiple emails to avoid re-encoding — a real optimisation for fan-out sends.

**Unicode [V/I].** The `builder` feature depends on the `email-encoding` crate, which implements RFC 2047 header encoding. On the wire, `SmtpConnection::send` constructs `MAIL FROM` options conditioned on internationalization support **[V from source]**, so SMTPUTF8 is negotiated rather than assumed. Whether internationalized *local parts* survive `Address` validation end-to-end was not confirmed line-by-line **[U]**.

**Envelope model [V].** `Envelope { forward_path: Vec<Address>, reverse_path: Option<Address> }`. The doc comment states: *"We only accept mailboxes, and do not support source routes (as per RFC)."* `Envelope::new()` "may fail if `to` is empty" — an empty recipient list is a typed error, not a silent no-op. The reverse path is `Option`, so a null return-path (bounce/DSN) is representable.

By default the envelope is derived from headers. `TryFrom<&Headers>` merges all three recipient header types:

```rust
add_addresses_from_mailboxes(&mut to, headers.get::<header::To>().map(|h| h.0));
add_addresses_from_mailboxes(&mut to, headers.get::<header::Cc>().map(|h| h.0));
add_addresses_from_mailboxes(&mut to, headers.get::<header::Bcc>().map(|h| h.0));
```

`MessageBuilder::envelope()` overrides this — the doc reads *"Force specific envelope (by default it is derived from headers)"* — so arbitrary envelope recipients and a separable envelope sender are both supported.

**Bcc handling [V] — and its history.** Current behaviour is correct: `build()` contains

```rust
if res.drop_bcc {
    // Remove `Bcc` headers now the envelope is set
    res.headers.remove::<header::Bcc>();
}
```

with `drop_bcc` defaulting to `true` and a `keep_bcc()` opt-out documented for `.eml` output and API transports such as the Gmail API. This was **not** always true. Issue **#309, "Bcc header visible to mail recipients"** (2018) and issue **#622, "BCC not working correctly for Gmail"** (2021) — *"Full bcc list is visible to all recipients when email sent using Gmail account"* — describe a live privacy bug that shipped for roughly three years. PR **#623, "Don't include Bcc headers in formatted messages"** fixed it in 2021; **#792, "Keep Bcc header when building message"** re-added the opt-out; **#625, "Improve Bcc handling"** remains open, arguing the correct behaviour is transport-dependent. This is the clearest case in the corpus of Bcc semantics being a genuine design hazard rather than a detail.

**Transport [V].** `SmtpTransport` (blocking) and `AsyncSmtpTransport<Executor>` (tokio1 or async-std1). Both pool by default: *"SmtpTransport and AsyncSmtpTransport store connections in a connection pool by default."* `PoolConfig` defaults, quoted from docs:

- max_size: *"Maximum number of pooled connections. Defaults to `10`"*
- min_idle: *"Minimum number of idle connections. Defaults to `0`"*
- idle_timeout: *"Connection idle timeout. Defaults to `60 seconds`"*

Constructor defaults **[V from `transport.rs`]**:

| Constructor | Port | TLS |
|---|---|---|
| `relay(host)` | `SUBMISSIONS_PORT` (465) | `Tls::Wrapper` — implicit TLS |
| `starttls_relay(host)` | `SUBMISSION_PORT` (587) | `Tls::Required` — mandatory STARTTLS |
| `builder_dangerous(host)` | 25 | "No TLS" |

The command timeout default is documented in `builder_dangerous` as *"A 60-seconds timeout for smtp commands."* Certificate verification is on by default (the module bills itself *"Secured: connections are encrypted by default"*); disabling it requires explicitly constructing `TlsParameters` with `dangerous_accept_invalid_certs`. AUTH support is *"AUTH (RFC 4954) with PLAIN, LOGIN and XOAUTH2 mechanisms."* SCRAM is requested in open issue **#719** and not implemented.

**Timeouts are the weakest area [V].** Four separate open issues describe timeouts not being honoured:
- **#1027, "AsyncSmtpTransport does not timeout"** (2025-01-31): *"When using `AsyncSmtpTransport::<Tokio1Executor>::starttls_relay` with a server configured with TLS/SSL, the client blocks indefinitely when trying to send an email."*
- **#917, "AsyncTransport send() indefinitely waits for network up"** (2023-11-19): *"Upon the lack of a network connection, they will indefinitely wait for the network to go up before performing work."*
- **#978, "test_connection blocks the thread and ignores timeout"** (2024-08-07): *"I would expect to see DEBUG1, 2 and 3 in the terminal … it blocks after Debug2 5 minutes."*
- **#1028, "Wishlist for v0.12"** (2025-02-01) lists *"Fix timeouts (#917, #1027) … Drop `async-trait` … Decrease the default connection timeout"* as planned work.

Pool robustness is a second cluster. **#743, "Client breaks after SMTP server closes connection"** (open since 2022-03-18): *"Every time I see in inbucket's logs that a connection is closed because of `i/o timeout`, lettre client will then stop working."* **#1010** (13 comments, the most-discussed open issue) reports *"my system makes DNS requests to `smtp.gmail.com` every minute"* from the async transport. **#650** asks for finer-grained r2d2 pool access to set a low `get_timeout()`.

**Result and error taxonomy [V].** `Transport::Ok = Response`, `Transport::Error = Error`. `Response` exposes `code() -> Code`, `message()` ("Server response string (array of lines)"), `first_line()`, `is_positive()`, `has_code(u16)`. The error type is a struct with predicates: `is_response()`, `is_client()`, `is_transient()` (*"Returns true if the error is a transient SMTP error"*), `is_permanent()`, `is_timeout()`, `is_tls()`, `is_transport_shutdown()`, plus `status() -> Option<Code>` (*"Returns the status code, if the error was generated from a response"*). So the **transient/permanent split is first-class and the raw SMTP code survives**. Enhanced status codes (RFC 3463) are not modelled separately **[U]** — they would be in the message text. Open issue **#965, "Expose SMTP error kind in public API"** asks for more introspection than the predicates give.

**Partial recipient acceptance: not supported [V].** `SmtpConnection::send` issues `MAIL FROM`, then loops `self.command(Rcpt::new(to_address.clone(), vec![]))` over `envelope.to()`. Every command is wrapped in a `try_smtp!` macro that calls `$client.abort()` and returns on error. **A single rejected RCPT aborts the entire transaction**; no recipient receives the message and the caller gets one error naming one failure. There is no hook to override this.

**Retry and idempotency [V].** None built in. No message-level deduplication token. The pool retries connection acquisition, not sends.

**Observability [V].** `tracing` 0.1.16 is a hard dependency. `connection.rs` emits `tracing::debug!("server {}", conn.server_info)`, `tracing::debug!("connection encrypted")`, `tracing::debug!("Wrote: {}", escape_crlf(...))` and `tracing::debug!("<< {}", escape_crlf(&buffer))`. **There is no credential redaction** — `escape_crlf` only escapes CR/LF. A grep of `client/mod.rs` for redaction patterns found none. Consequence: enabling `DEBUG` on the `lettre` target writes the base64-encoded AUTH PLAIN payload (i.e. the SMTP password) to the log sink. This is a sharp contrast with MailKit, which redacts by default. No metrics are emitted.

**Determinism [V/I].** Not byte-reproducible by default. `Date` is inserted from `SystemTime::now()` if absent; `Message-ID` is generated as `<UUID@HOSTNAME>` from a 36-character random alphanumeric string plus `gethostname` (falling back to `"localhost"`), using `fastrand`. MIME boundaries are likewise randomly generated. **[I]** Because `Date` and `Message-ID` can both be set explicitly on the builder, a caller who sets both and uses a single non-multipart body can get deterministic output; multipart boundaries remain non-injectable, so byte-identical multipart output is not achievable without a fork. No injectable clock or RNG, and no documented test hooks.

**Extension points and testing [V].** `Transport` / `AsyncTransport` traits; `FileTransport` writes `.eml` files (with an optional `file-transport-envelope` feature that also serialises the envelope as JSON — genuinely useful for golden-file tests); `SendmailTransport`; `StubTransport` for tests. Open issue **#938, "Remove transport traits"** proposes replacing the traits so transports can be boxed and swapped at runtime, which today they cannot be cleanly (issue **#458, "Common Transport trait"**, notes different transports have different error types, preventing a unified interface).

**Maintenance signals [V].** Actively maintained; releases 0.11.19 (2025-10-08) through 0.11.23 (2026-08-03), i.e. roughly quarterly. 84 open issues. The long-standing structural items are timeouts and pool recovery, both explicitly deferred to a 0.12 that has been on the wishlist since February 2025.

### 2.2 stalwartlabs/mail-builder

**Identity [V].** Version **0.5.0**, published **2026-08-18**. Downloads **1,178,670** total, **356,035** recent. GitHub: 82 stars, 10 open issues, last push 2026-08-18. This is the composition half of the Stalwart mail server's internals, published separately.

**Message model [V].** Mutable fluent builder (`MessageBuilder`) that "Builds an RFC5322 compliant MIME email message." Terminal methods `write_to()`, `write_to_string()`, `write_to_vec()` serialise. Notably the builder is **not** consumed into an immutable message type — serialisation is the terminal operation, so there is no inspectable "built message" object between build and bytes.

**MIME handling [V].** Two-tier. The convenience tier (`text_body`, `html_body`, `attachment`, `inline`) infers structure; the explicit tier (`body`) takes a hand-built `MimePart` tree. The docs are explicit about the limit of the convenience tier: `text_body` says *"Note that only one plain text body per message can be set using this function. To build more complex MIME body structures, use the `body` method instead."* Same wording for `html_body`.

**Encoding [V].** Advertised as *"Full **MIME** support (RFC 2045 - 2049) with automatic selection of the most optimal encoding for each message body part"* and *"Fast Base64 encoding based on Chromium's decoder."* Zero required dependencies (`gethostname` optional).

**Determinism [V].** `message_id()`: *"Set the Message-ID header. If no Message-ID header is set, one will be generated automatically."* `date()`: *"Set the Date header. If no Date header is set, one will be generated automatically."* Both are therefore injectable, which puts mail-builder marginally ahead of lettre on reproducibility — though boundary generation remains non-injectable **[I]**.

**Scope boundary [V].** *"does not support sending or parsing e-mail messages as these functionalities are provided by the crates `mail-send` and `mail-parser`."* Clean separation; no transport concerns leak in.

### 2.3 stalwartlabs/mail-send

**Identity [V, with a caveat].** crates.io reports max stable **0.6.1** published **2026-07-04**; the docs.rs `Error` enum page rendered for **0.6.2**. These disagree and I could not reconcile them **[U — see §9]**. Downloads **492,214** total, **78,163** recent. GitHub: 273 stars, 15 open issues, last push 2026-08-18. Description: *"E-mail delivery library for Rust with DKIM support."*

**Transport model [V].** `SmtpClientBuilder<T>` with public fields:

```rust
pub struct SmtpClientBuilder<T: AsRef<str> + PartialEq + Eq + Hash> {
    pub timeout: Duration,
    pub tls_connector: TlsConnector,
    pub tls_hostname: T,
    pub tls_implicit: bool,
    pub credentials: Option<Credentials<T>>,
    pub addr: String,
    pub is_lmtp: bool,
    pub say_ehlo: bool,
    pub local_host: String,
    pub local_ip: Option<IpAddr>,
}
```

`tls_implicit` distinguishes SMTPS from STARTTLS; the crate example uses `SmtpClientBuilder::new("smtp.gmail.com", 587).implicit_tls(false)` for STARTTLS and port 465 without the call for implicit TLS. Certificate verification can be disabled via `build_tls_connector(allow_invalid_certs: bool)`, which installs a `DummyVerifier` implementing rustls' `ServerCertVerifier`. **`is_lmtp` is a first-class field** — LMTP is supported here and is an open feature request (#820) on lettre.

**The default `timeout` value could not be located [U].** `impl SmtpClientBuilder` was not reachable in any fetched file (`lib.rs`, `smtp/mod.rs`, `smtp/tls.rs`, or the docs.rs rendered `lib.rs` source, which truncated before the impl block). Do not assume a value.

**AUTH [V].** Automatic negotiation *"from most secure to least secure"*: CRAM-MD5, DIGEST-MD5, XOAUTH2, LOGIN, PLAIN. Broader than lettre (which lacks CRAM-MD5 and DIGEST-MD5) but the ordering is questionable — CRAM-MD5 and DIGEST-MD5 above XOAUTH2 is not the modern security ordering **[I]**.

**DKIM [V].** The differentiator. `send_signed(message, &signer)` for DKIMv1 (RSA-SHA256, RSA-SHA1, ED25519-SHA256) and `send_signed_dkim2(message, &signer)` for DKIMv2, which *"Signs each message with the configured DKIM2 signer, binding the signature to the SMTP envelope."* No other library in this corpus offers envelope-bound DKIM2.

**Error taxonomy [V].** Fourteen variants, and critically the SMTP response survives:

```rust
pub enum Error {
    Io(std::io::Error), Tls(Box<rustls::Error>), Base64(base64::DecodeError),
    Auth(smtp::auth::Error), UnparseableReply,
    UnexpectedReply(smtp_proto::Response<String>),
    AuthenticationFailed(smtp_proto::Response<String>),
    InvalidTLSName, MissingCredentials, MissingMailFrom, MissingRcptTo,
    UnsupportedAuthMechanism, Timeout, MissingStartTls,
}
```

`smtp_proto::Response<String>` is a parsed response type, so the numeric code and (given `smtp_proto`'s design) the enhanced status code are retained **[I on the enhanced code specifically]**. There is **no `is_transient()`/`is_permanent()` convenience** — the caller must inspect the code themselves. That is a step down from lettre's predicates.

**Pooling, retry, observability [U/I].** No connection pool is documented; the client is a connection you hold. No retry. **[I]** No tracing integration was found in the fetched sources; observability appears to be the caller's problem.

### 2.4 stalwartlabs/mail-parser

**Identity [V].** Version **0.11.8**, published **2026-08-22**. Downloads **3,229,859** total, **1,293,199** recent — the highest recent-download count of the Stalwart family and higher than mail-builder, indicating it is used well beyond the Stalwart server. Included here because round-tripping (parse → modify → re-emit) is the standard way teams test composition libraries, and mail-parser is the de-facto Rust reference parser.

### 2.5 samotop

**Identity [V].** Version **0.13.2**, published **2022-01-30**. Downloads **42,453** total, **411** recent. Hosted on GitLab (`gitlab.com/BrightOpen/Samotop`), not GitHub. Description: *"SMTP server and library built on async-std."*

**Assessment [V/I].** This is an SMTP **server**, not a client, so it is out of scope for composition-and-send. It is also effectively dormant: no release in four and a half years, 411 recent downloads, and built on async-std, which is itself deprecated. **[I]** Not a viable incumbent for any new work.

### 2.6 async-smtp

**Identity [V].** Version **0.10.2**, published **2025-05-13**. Downloads **598,775** total, **111,710** recent. Repo `async-email/async-smtp`. Description: *"SMTP client."*

**Assessment [V/I].** Originally a fork of lettre's transport layer for async-std. **[I]** The recent-download figure is respectable but almost certainly dominated by Delta Chat, which is the `async-email` organisation's flagship product — this is a single-consumer library rather than a general incumbent. Feature surface is transport-only; composition must come from elsewhere.

### 2.7 emailmessage

**Identity [V].** Version **0.2.2**, published **2018-11-10**. Downloads **27,019** total, **379** recent. Repo `katyo/emailmessage-rs`. **Abandoned** — no release in nearly eight years. Historically it was an experiment in a streaming/typed message model that influenced lettre 0.10's builder rewrite **[I]**. Include only as prior art.

---

## 3. Go

### 3.1 `net/smtp` (standard library)

**Documented status [V].** The package doc is unambiguous:

> "Package smtp implements the Simple Mail Transfer Protocol as defined in RFC 5321. It also implements the following extensions: 8BITMIME RFC 1652, AUTH RFC 2554, STARTTLS RFC 3207."

> "The smtp package is frozen and is not accepting new features. Some external packages provide more functionality."

This is a **freeze**, not a deprecation — there is no `Deprecated:` marker, the package will keep compiling, and security fixes still land. But no new features will ever be added, which in practice means no SMTPUTF8, no modern SASL, no pooling, no DSN.

**`SendMail` [V].** Signature `func SendMail(addr string, a Auth, from string, to []string, msg []byte) error`.

> "SendMail connects to the server at addr, switches to TLS if possible, authenticates with the optional mechanism a if possible, and then sends an email from address from, to addresses to, with message msg. The addr must include a port, as in 'mail.example.com:smtp'."

Three properties matter for product definition:
1. `msg` is **raw bytes** the caller must have already composed — the doc states the function provides no support for DKIM signing or MIME attachments. There is no composition layer in the standard library at all beyond `mime/multipart` and `mime.WordEncoder`.
2. The envelope is fully separable — `from` and `to` are parameters, entirely independent of whatever headers are inside `msg`. **Bcc is therefore trivially correct** if the caller simply omits the header and includes the address in `to`. **[I]** This is the one area where the lowest-level API has the cleanest semantics.
3. `"switches to TLS if possible"` is **opportunistic** STARTTLS. There is no way to demand TLS through `SendMail`; a downgrade attack succeeds silently. Callers who need mandatory TLS must drop to `Client` and call `StartTLS` themselves.

**Credential safety [V].** `PlainAuth` has a hard guard:

> "PlainAuth will only send the credentials if the connection is using TLS or is connected to localhost. Otherwise authentication will fail with an error, without sending the credentials."

This is a genuinely good default that several third-party libraries had to re-learn.

**Transport surface [V].** `Client` exposes `Dial`, `NewClient`, `Auth`, `Hello`, `Mail`, `Rcpt`, `Data`, `StartTLS`, `Verify`, `Reset`, `Noop`, `Quit`, `Close`, `Extension`, `TLSConnectionState`. `Data` returns a writer: *"Data issues a DATA command to the server and returns a writer that can be used to write the mail headers and body. The caller should close the writer before calling any more methods on c."* Because `Mail`/`Rcpt`/`Data` are separate calls, **partial recipient acceptance is fully achievable at this level** — the caller loops `Rcpt`, records which fail, and proceeds to `Data` if any succeeded. Every higher-level Go library either preserves or discards that capability.

**Missing [V].** No timeout configuration (the caller must supply a pre-dialled `net.Conn` via `NewClient` to control deadlines), no context/cancellation, no pooling, no metrics or hooks. No SMTPUTF8.

### 3.2 wneessen/go-mail

**Identity and adoption [V].** Version **v0.8.1**, published **2026-07-09**. GitHub: **1,473 stars, 15 open issues**, last push 2026-08-17. MIT. Younger than gomail and jordan-wright/email and with fewer stars, but it is the only actively-developed full-featured Go mailer, and star count lags maintenance state here.

**Defaults [V, all from exported constants].**

| Constant | Value | Doc |
|---|---|---|
| `DefaultPort` | 25 | "the default connection port to the SMTP server" |
| `DefaultPortSSL` | 465 | "the default connection port for SSL/TLS to the SMTP server" |
| `DefaultPortTLS` | 587 | "the default connection port for STARTTLS to the SMTP server" |
| `DefaultTimeout` | `time.Second * 15` | "the default connection timeout" |
| `DefaultTLSPolicy` | `TLSMandatory` | "specifies the default TLS policy for connections" |
| `DefaultTLSMinVersion` | TLS 1.2 | "defines the minimum TLS version to be used for secure connections" |

**`TLSMandatory` as the default is the single best default in this corpus** — it is the only library surveyed whose out-of-the-box behaviour *fails closed* on a server that will not do STARTTLS. `TLSOpportunistic` and `NoTLS` are opt-ins.

**Message model [V].** `*Msg` is a mutable object. Constructed by `NewMsg(opts...)`, which sets charset `CharsetUTF8` and encoding `EncodingQP` (quoted-printable) as defaults. Body API: `SetBodyString(contentType, content, opts...)`, `AddAlternativeString(contentType, content, opts...)`, plus template variants `SetBodyTextTemplate` / `SetBodyHTMLTemplate` taking `text/template` and `html/template`. Attachments: `AttachFile(name, opts...)`, `EmbedFile(name, opts...)`, with variants for `io.Reader`, `embed.FS` and `fs.FS` — **the `io.Reader` path is the streaming/large-attachment story**.

**MIME structure: inferred [V].** `msgwriter.writeMsg` decides:

```go
if msg.hasMixed()   { boundary := mw.getMultipartBoundary(msg, MIMEMixed);       boundary = mw.startMP(msg, MIMEMixed, boundary);       msg.multiPartBoundary[MIMEMixed] = boundary }
if msg.hasRelated() { boundary := mw.getMultipartBoundary(msg, MIMERelated);     boundary = mw.startMP(msg, MIMERelated, boundary);     msg.multiPartBoundary[MIMERelated] = boundary }
if msg.hasAlt()     { boundary := mw.getMultipartBoundary(msg, MIMEAlternative); boundary = mw.startMP(msg, MIMEAlternative, boundary); msg.multiPartBoundary[MIMEAlternative] = boundary }
```

Mixed wraps related wraps alternative, driven by what the caller added. The caller does not choose the tree. The presence of `getMultipartBoundary` (rather than always generating one) **[I]** suggests boundaries can be pinned, which would be a determinism hook, but I did not verify an exported API for setting one **[U]**.

**Unicode [V].** Headers are encoded via `mime.WordEncoder` (RFC 2047); `WithCharset` cites RFC 2047 §5 and `WithEncoding` cites §6. On the wire, SMTPUTF8 is used when advertised:

```go
if _, ok := c.ext["SMTPUTF8"]; ok && !c.skipUTF8 {
    cmdStr += " SMTPUTF8"
}
```

with a documented escape hatch: *"SkipSMTPUTF8 sets the Client's SkipSMTPUTF8 flag. If set to true, the Client will not send SMTPUTF8 in 'MAIL FROM' commands, even if the server advertises support for SMTPUTF8."* Exposed as the `WithoutSMTPUTF8()` option. **This is the only library in the corpus with an explicit, documented SMTPUTF8 opt-out**, which matters because some middleboxes choke on it.

**Address-parsing security incident [V].** Issue **#495, "Mail address parsing bug: RCPT misroute + ESMTP parameter smuggling"** (closed, 15 comments, 2025-09-25): quoted local-parts containing `@` were parsed incorrectly, causing mail to route to the wrong domain and potentially permitting ESMTP parameter smuggling. Worth citing as evidence that address parsing is a security boundary, not a formatting detail.

**Partial recipient acceptance: supported and correct [V].** From `client.go`:

```go
hasError := false
rcptSendErr := &SendError{affectedMsg: message}
rcptSendErr.errlist = make([]error, 0)
rcptSendErr.rcpt = make([]string, 0)
```

On a failing recipient it appends to `errlist` and `rcpt` and sets `hasError = true`, **continuing the loop**, and only returns after all recipients are attempted. This is the behaviour issue **#90, "Provide a way of knowing which emails failed/succeeded in sending"** (2022-12-31, 11 comments) asked for, and it shipped. Multi-message sends aggregate with `errors.Join`:

```go
var errs []error
defer func() { returnErr = errors.Join(errs...) }()
```

**Error taxonomy [V].**

```go
type SendError struct {
    affectedMsg        *Msg
    errcode            int
    enhancedStatusCode string
    errlist            []error
    isTemp             bool
    rcpt               []string
    Reason             SendErrReason
}
```

Twelve `SendErrReason` constants from `ErrGetSender` through `ErrAmbiguous`, each documenting the SMTP phase that failed — e.g. *"ErrSMTPMailFrom: returned if the Msg delivery failed when sending the MAIL FROM command."* `ErrAmbiguous` is *"a generalized delivery error … if the exact reason for the delivery failure is ambiguous."* Accessors: `IsTemp()`, `ErrorCode()` (0 for non-server errors, 4xx temporary, 5xx permanent), `EnhancedStatusCode()` (RFC 2034), `MessageID()`, `Msg()`, `Is(error)`.

**This is the richest error model in the corpus**: phase, numeric code, enhanced status code, temporary/permanent, affected recipient list, and the offending message object, all on one typed value that satisfies `errors.Is`.

**Cancellation and timeouts [V].** Context-aware: `DialToSMTPClientWithContext` does `ctx, cancel := context.WithDeadline(ctxDial, time.Now().Add(c.connTimeout))`. `DialAndSend(messages ...*Msg) error` — *"Establishes a connection to the server and sends out the provided Msg."* Connection reuse: `Send` takes a variadic message list over one connection, and `SendWithSMTPClient` lets the caller hold the client. No pool abstraction **[I]** — reuse is manual.

**AUTH [V].** PLAIN, LOGIN, CRAM-MD5, NTLM, SCRAM-SHA-1, SCRAM-SHA-256, both `-PLUS` channel-binding variants, and XOAUTH2. The broadest SASL coverage of any Go library here and competitive with MailKit.

**DSN [V].** Constants `DSNMailReturnHeadersOnly`, `DSNMailReturnFull`, `DSNRcptNotifySuccess`, `DSNRcptNotifyFailure`, etc. RFC 3461 DSN is supported — rare outside the JVM.

**Observability [V/I].** Issue **#136, "Customize smtp traffic log format"** (closed, 13 comments) indicates a protocol logging facility with configurable formatting exists. **[U]** Whether AUTH credentials are redacted in that log was not verified.

**Determinism [V/I].** `SetMessageID` *"creates a 'Message-ID' string using a randomly generated string and the hostname of the machine"* — 22 random characters, ~132 bits of entropy, `<random@hostname>`. It is settable, as is the Date header via `SetDateWithValue` **[I, from the presence of `SetGenHeader`]**. Boundaries are generated per-send.

**Maintenance [V].** Very healthy: 15 open issues against a repository with issue numbers in the 550s, i.e. an extremely high close rate; last push 2026-08-17; regular releases.

### 3.3 go-gomail/gomail

**Identity [V].** Latest module version `v0.0.0-20160411212932-81ebce5c23df` — **2016-04-11**. GitHub: **4,738 stars, 110 open issues**, last push 2023-03-31 (README/CI churn, not releases), **not archived**. `pkg.go.dev` displays the warning *"This package is not in the latest version of its module."*

**Assessment.** **This is the classic Go email trap**: highest star count in the Go set, first search result for "go send email", and **no functional release in over ten years** with 110 open issues. It is not formally archived, so nothing in tooling warns a new adopter. **[I]** Treat as abandoned.

**API, for reference [V].** `Message` with `SetHeader(field, value...)`, `SetAddressHeader`, `SetDateHeader`, `SetBody(contentType, body)`, `AddAlternative(contentType, body)`, `Attach(filename)`, `Embed(filename)`, `FormatAddress`. Header values are strings, not typed addresses. `Dialer{Host, Port, Username, Password, Auth, SSL, TLSConfig, LocalName}` with `LocalName` defaulting to `"localhost"` and `SSL` documented as *"should be false in most cases"* with STARTTLS preferred. `SendCloser` interface (`Send` + `Close`) supports connection reuse. `NewPlainDialer` is deprecated in favour of `NewDialer`.

### 3.4 jordan-wright/email

**Identity [V].** Latest tagged pseudo-version `v4.0.1-0.20210109023952-943e75fe5223` — **2021-01-09**. GitHub: **2,796 stars, 58 open issues**, last push 2024-02-21. `pkg.go.dev` shows *"This package is not in the latest version of its module."* Newest open issue in the top-discussed list dates from 2020-09-11.

**Message model [V].** A **plain mutable struct with public fields** — the most transparent model in the corpus and the least safe:

```go
type Email struct {
    ReplyTo []string; From string; To []string; Bcc []string; Cc []string
    Subject string; Text []byte; HTML []byte; Sender string
    Headers textproto.MIMEHeader
    Attachments []*Attachment
    ReadReceipt []string
}
```

Addresses are `string` / `[]string`, not typed. `Headers` is directly exposed for arbitrary header access. **`Sender` is separate from `From`**, which gives an envelope-sender override.

**Serialisation [V].** `Bytes() ([]byte, error)` — the message can be materialised independently of sending, which is good for signing and testing.

**Transports [V].** `Send(addr string, a smtp.Auth) error`, `SendWithTLS(addr, a, *tls.Config)`, `SendWithStartTLS(addr, a, *tls.Config)`. Pool: `NewPool(address string, count int, auth smtp.Auth, opt_tlsConfig ...)` and `(*Pool).Send(e *Email, timeout time.Duration) error` — *"Send sends an email via a connection pulled from the Pool."* **The timeout is per-send, passed at the call site**, which is unusual and arguably better than a client-level default.

**Known design pain [V].** Open issues that have never been fixed:
- **#77, "SSL/TLS communication isn't possible when using Pool"** (2018-12-21): the pool supports only unencrypted or STARTTLS connections, not implicit TLS. A pool that cannot do SMTPS is a serious gap.
- **#123, "Start sending after client was idle: tcp write: broken pipe"** (2020-09-11): pooled connections die after idle periods against Exchange — the same class of failure as lettre #743.
- **#134, "Email.Headers.Add(\"Bcc\"…) does not work as expected"** (2020-12-16): raw header access and the typed `Bcc` field interact confusingly.
- **#129, "Use mail.Address instead of plain strings"** (2020-11-14): the typed-address request, still open.
- **#39, "Make message ID a function of {sender, subject, body…}"** (2016-01-31): a request for **deterministic, content-derived Message-IDs to enable duplicate detection**. Directly relevant to idempotency design; never implemented.

**Assessment [I].** Feature-complete for simple cases, structurally stalled, and its pool — its main differentiator over `net/smtp` — has an unfixed TLS hole.

### 3.5 xhit/go-simple-mail

**Identity [V].** Version **v2.16.0**, published **2023-08-17**. GitHub: **697 stars, 19 open issues**, last push 2024-07-20. Description: *"Golang package for send email. Support keep alive connection, TLS and SSL. Easy for bulk SMTP."*

**Model [V].** `SMTPServer{Host, Port, Username, Password, Authentication AuthType, Encryption Encryption, ConnectTimeout, SendTimeout, KeepAlive bool, TLSConfig *tls.Config, CustomConn net.Conn}`. Encryption is a three-valued enum: `EncryptionNone`, `EncryptionSSLTLS`, `EncryptionSTARTTLS` — explicit rather than opportunistic, which is good. **No documented defaults** for `ConnectTimeout` / `SendTimeout`; the zero value applies unless set **[I]**.

`KeepAlive bool` plus `CustomConn net.Conn` is the bulk-send story: one connection, many messages, with the option to supply your own socket (useful for proxies or tunnels).

**Message API [V].** `SetFrom`, `AddTo`, `AddCc`, `AddBcc`, `SetSubject`, `SetBody`, `AddAlternative`, `Attach`, and `SetDkim(dkim.SigOptions)`. `Send(client *SMTPClient) error` — a bare `error`, so no structured outcome, no per-recipient result, no SMTP code.

**AUTH [V].** *"PLAIN, LOGIN and CRAM-MD5 Authentication (since v2.3.0), AUTO Authentication (since v2.14.0)."* No OAuth2/XOAUTH2 — a hard blocker for Gmail and Microsoft 365, both of which have disabled basic auth.

**DKIM [V].** *"Support to add a DKIM signature (since v2.11.0)."*

**Assessment [I].** Positioned for bulk SMTP, but the missing XOAUTH2 plus a two-year release gap makes it a narrowing niche.

### 3.6 API-SDK patterns (Resend / SendGrid / AWS SES)

These are not composition libraries but they set the expectation bar that SMTP libraries are now measured against.

**Resend Go SDK [V].** `github.com/resend/resend-go/v2` **v2.28.0**, published **2025-10-29**. `SendEmailRequest{From, To, Subject, Html, Text, Cc, Bcc, ReplyTo, Attachments, Headers, Tags}`; `Send(params *SendEmailRequest) (*SendEmailResponse, error)` returning an email ID. Batch: `SendWithOptions(ctx, params, options)` returning `*BatchEmailResponse` with a data array and optional per-item errors, in **"strict" (all-or-nothing) or "permissive" (partial success)** validation modes. **Idempotency keys are first-class**: `SendEmailOptions.GetIdempotencyKey()` and `BatchSendEmailOptions.GetIdempotencyKey()`.

**AWS SES v2 [V/partial].** `aws-sdk-go-v2/service/sesv2` exposes `SendEmail` with `Simple`, `Raw` and `Template` content variants; `RawMessage` accepts a complete MIME blob, so any composition library can feed it. `SendEmailOutput` carries a `MessageId`. Documented size limits were not visible on the package page **[U]**.

**The gap this exposes [I].** Every HTTP API in this class offers (a) an idempotency key, (b) a durable provider-side message ID returned synchronously, and (c) an explicit strict-vs-permissive batch mode. **Not one SMTP library in this corpus offers any of the three.** SMTP's `250 OK` free-text response is the closest thing to (b), and only MailKit and lettre surface it at all.

---

## 4. Java / JVM

### 4.1 Jakarta Mail API + Angus Mail (the reference implementation)

**Identity [V].** The specification API artifact `jakarta.mail:jakarta.mail-api` has release **2.2.0-M1** with `maven-metadata.xml` `lastUpdated` of **2025-09-19**; the last stable is **2.1.5**. Full version list spans 1.6.3 → 2.2.0-M1. The implementation, `org.eclipse.angus:angus-mail`, has release **2.1.0-M1** (`lastUpdated` **2025-09-23**) with **2.0.5** as the last stable. GitHub `jakartaee/mail-api`: **284 stars, 110 open issues**, last push 2026-08-28. `eclipse-ee4j/angus-mail`: **86 stars, 56 open issues**, last push 2025-09-23.

**Note the split [V].** Since Jakarta EE 10 the `com.sun.mail` reference implementation was renamed and rehomed as Angus Mail under `org.eclipse.angus`. Code targeting `jakarta.mail.*` needs Angus (or another provider) on the classpath. This is a live migration hazard for anyone moving off `javax.mail`.

**Message model [V].** `MimeMessage` is **mutable with an explicit dirty-tracking protocol**, which is unlike anything else in the corpus. Two protected fields drive it:

> `modified` — "A flag indicating whether the message has been modified. If the message has not been modified, any data in the `content` array is assumed to be valid and is used directly in the `writeTo` method."

> `saved` — "Does the `saveChanges` method need to be called on this message? This flag is set to false by the public constructor and set to true by the `saveChanges` method."

`saveChanges()` *"Updates the appropriate header fields of this message to be consistent with the message's contents"* and calls `updateHeaders()`, *"Called by the `saveChanges` method to actually update the MIME headers."* The docs acknowledge the footgun directly:

> "The `writeTo` method checks this flag and calls the `saveChanges` method as necessary. This avoids the common mistake of forgetting to call the `saveChanges` method on a newly constructed message."

**[I]** That sentence is an artefact of a design where forgetting a lifecycle call silently produced a message with stale or missing headers — including a missing Message-ID, since `updateMessageID()` runs inside `updateHeaders()`.

**MIME handling [V].** Fully manual. `setContent(Multipart)`, `setContent(Object, String type)`, `setText(String)`. The caller constructs `MimeMultipart("alternative")`, `MimeMultipart("related")`, `MimeMultipart("mixed")` and nests `MimeBodyPart`s by hand. Nothing is inferred. This is why Spring's `MimeMessageHelper` and Simple Java Mail exist.

**Address parsing [V].** *"The `mail.mime.address.strict` session property controls the parsing of address headers. By default, strict parsing of address headers is done. If this property is set to `'false'`, strict parsing is not done and many illegal addresses that sometimes occur in real messages are allowed."*

**Envelope model [V].** The most configurable of any library here. `SMTPTransport.mailFrom()` resolves the envelope sender in this order:

1. `SMTPMessage.getEnvelopeFrom()`
2. `mail.smtp.from` property
3. `From:` header in the message
4. System username via `InternetAddress.getLocalAddress()`

Four fallbacks, the last of which invents an address from the OS user. **[I]** Step 4 is a misconfiguration amplifier: a service that forgets to set `From` will happily send as `tomcat@hostname` rather than failing.

`Transport.send(Message, Address[])` *"Send the message to the specified addresses, ignoring any recipients specified in the message itself"* — arbitrary envelope recipients are supported.

**Bcc [V/I].** `Transport.send(Message)` sends to *"all recipient addresses specified in the message (as returned from the `Message` method `getAllRecipients`)"*, which includes BCC recipients, and `saveChanges()`/`updateHeaders()` is responsible for omitting the Bcc header on write. **[I]** The mechanism is correct but implicit — it lives inside the save-changes lifecycle rather than being a documented transport contract.

**Transport connection model [V].** The static helper is explicitly non-reusing:

> "Note that `send` is a static method that creates and manages its own connection. Any connection associated with any Transport instance used to invoke this method is ignored and not used."

For reuse the caller must obtain a `Transport`, `connect()`, call `sendMessage()` repeatedly, and `close()`. **[I]** The overwhelming majority of Java code uses the static form, so most JVM SMTP traffic opens a fresh TCP+TLS+AUTH handshake per message.

**Timeouts — the worst defaults in the corpus [V].** Quoting the SMTP provider package documentation:

- `mail.smtp.connectiontimeout` — *"Socket connection timeout value in milliseconds. This timeout is implemented by java.net.Socket. **Default is infinite timeout.**"*
- `mail.smtp.timeout` — *"Socket read timeout value in milliseconds. This timeout is implemented by java.net.Socket. **Default is infinite timeout.**"*
- `mail.smtp.writetimeout` — *"Socket write timeout value in milliseconds… **Default is infinite timeout.**"*

Three infinite timeouts by default. Any JVM service that does not set all three can have request threads parked forever on a black-holed SMTP server.

**TLS [V].**
- `mail.smtp.starttls.enable` — *"If true, enables the use of the STARTTLS command (if supported by the server)… **Defaults to false.**"* So plaintext is the default for the `smtp` protocol.
- `mail.smtp.ssl.enable` — *"If set to true, use SSL to connect and use the SSL port by default. Defaults to false for the 'smtp' protocol and true for the 'smtps' protocol."*
- `mail.smtp.ssl.checkserveridentity` — *"If set to false, it does not check the server identity… **Defaults to true.**"*

The `checkserveridentity` default of `true` is the fix for **CVE-2021-44549**; it flipped from `false` in the JavaMail 1.6 era. **[I]** Anyone still on `com.sun.mail:javax.mail` 1.6.x is running without hostname verification unless they set the property.

**AUTH [V].** `mail.smtp.auth.mechanisms` — *"If set, lists the authentication mechanisms to consider, and the order in which to consider them… The default is 'LOGIN PLAIN DIGEST-MD5 NTLM'."* XOAUTH2 is supported but must be enabled explicitly via `mail.smtp.auth.mechanisms=XOAUTH2` plus `mail.smtp.auth.xoauth2.disable=false` **[I from the mechanism-list design; not separately verified]**.

**8BITMIME [V].** `mail.smtp.allow8bitmime` — *"If set to true, and the server supports the 8BITMIME extension, text parts of messages that use the 'quoted-printable' or 'base64' encodings are converted to use '8bit' encoding…"* Off by default, i.e. conservative.

**Partial recipient acceptance: best-in-class, and opt-in [V].** `mail.smtp.sendpartial` — *"If set to true, and a message has some valid and some invalid addresses, send the message anyway… If set to false (the default), the message is not sent to any of the recipients if there is an invalid recipient address."*

The outcome type is `SendFailedException`:

> "This exception is thrown when the message cannot be sent. The exception includes those addresses to which the message could not be sent as well as the valid addresses to which the message was sent and valid addresses to which the message was not sent."

with `getValidSentAddresses()` (*"Return the addresses to which this message was sent succesfully"* — sic, the typo is in the Javadoc), `getValidUnsentAddresses()` (*"Return the addresses that are valid but to which this message was not sent"*), and `getInvalidAddresses()` (*"Return the addresses to which this message could not be sent"*).

**This three-way partition is the most expressive partial-delivery model in the corpus.** Its confusion cost is equally real: the exception is thrown on *success-with-partial-failure* as well as on total failure, so a caller who catches `SendFailedException` and logs "send failed" is wrong roughly half the time. And with `sendpartial=false` (the default), `getValidUnsentAddresses()` is populated with everyone who *would* have received it — which reads as a delivery list to the unwary.

`setReportSuccess()` turns even complete success into an exception: it causes *"a SendFailedException will always be thrown"* with an `SMTPAddressSucceededException` chained per successful address alongside the usual `SMTPAddressFailedException` per failure. **[I]** Using exceptions as the return channel for success is the single most-criticised API decision in JavaMail's history.

**Protocol transcript [V].** `SMTPTransport.getLastServerResponse()` — *"Return the last response we got from the server. A failed send is often followed by an RSET command, but the response from the RSET command is not saved."* — and `getLastReturnCode()` — *"Return the return code from the last response we got from the server."* Raw code and text both survive, but only for the *last* response, and only if you hold the `SMTPTransport` (which the static `send` denies you). Session-level `setDebug(true)` / `mail.debug` dumps the full transcript **to `System.out`**, unstructured and **without credential redaction** **[I — no redaction facility is documented]**.

**Determinism [V].** Poor and known to be poor. Open issue **#460, "UniqueValue should use UUID::randomUUID for boundary and messageid"** (open since 2020-06-26, 8 comments) requests a `jakarta.mail.user` system property so third-party applications can generate unique IDs independently of the OS username. Related open issue **#595, "Duplicated Message-ID"** (2022-02-05) reports that `UniqueValue.getUniqueMessageIDValue()` relies on millisecond timestamps and **collides when two processes start simultaneously** — a real correctness bug, not just a determinism inconvenience. Boundaries come from the same generator.

**Other notable open issues [V].** **#100, "8bit messages created from stream are not converted to 7bit"** (open since 2014-02) — 8-bit content fails on non-8BITMIME servers. **#379, "Non US-ASCII characters in display name parsed incorrectly"** (2019, 10 comments). **#374, "Validation not RFC-822 compliant when mail.mime.allowutf8=false"** (2019). **#589, "Improve support for Email Address Internationalization (EAI)"** (2021, 8 comments) — IDNA 2008 domain validation still wanted. **#820, "Default MailDateFormat pattern might not be compatible with RFC 2822"** (2025-12). **#418, "Parameter Value is folded although already continuation is used"** — RFC 2231 continuation combined incorrectly with folding, i.e. a filename-encoding bug. **#551** notes `InternetHeaders` uses linear array scan rather than a map.

**Maintenance [I].** The API repo is active (last push 2026-08-28) but carries 110 open issues, several a decade old (#100 from 2014, #197 from 2015). Angus, the implementation everyone actually runs, has not been pushed since 2025-09-23 and has 56 open issues. The specification is alive; the implementation's velocity is modest.

### 4.2 Simple Java Mail

**Identity [V].** Version **9.3.2**, published **2026-08-14**. GitHub `bbottema/simple-java-mail`: **1,290 stars, only 6 open issues**, last push 2026-08-27. Description: *"Simple API, Complex Emails (Jakarta Mail smtp wrapper)."* **[I]** Six open issues against 1,290 stars is the healthiest maintenance ratio on the JVM side by a wide margin.

**Model [V].** Fluent builders over an immutable core: *"The builder API can offer **useful combinations** while keeping invalid ones out"* and *"changes happen in the builders, so the objects they produce can remain mostly **immutable**."* `EmailBuilder` produces `Email`; `MailerBuilder` produces `Mailer`. Address validation is standards-aware, *"against RFC 2822 using the JMail validator."*

**Composition [V].** Text/HTML bodies, attachments, embedded images, custom headers, iCalendar events, and — unusually — reply/reply-all/forward with quoted-message preservation. Claims *"well-formed MIME"* generation, CRLF-injection protection, and quoted-printable/Base64 content encoding. `EmailConverter` round-trips between `Email`, `MimeMessage`, `.eml` and Outlook `.msg`, including reading S/MIME-protected mail — **the strongest testing/round-trip story in the corpus**.

**Transport strategies [V].** `SMTP`, `SMTPS` (legacy implicit SSL), `SMTP_TLS` (documented as recommended), `SMTP_OAUTH2`.

**Connection pool [V, defaults quoted].**
- `simplejavamail.defaults.connectionpool.maxsize` = **4**
- `simplejavamail.defaults.connectionpool.coresize` = **0** (no connections kept alive by default)
- `simplejavamail.defaults.connectionpool.claimtimeout.millis` — the docs describe configuring it to *"wait max 1 minute for available connection (default about 24.9 days)"*, i.e. `Integer.MAX_VALUE` ms
- `simplejavamail.defaults.connectionpool.expireafter.millis` — docs: *"keep connections spinning for half an hour (default 5 seconds)"*

**[I]** A 24.9-day default claim timeout is effectively "block forever," repeating Jakarta Mail's infinite-timeout philosophy one layer up. The 5-second expire-after is aggressively short and largely defeats pooling for bursty traffic.

`simplejavamail.defaults.sessiontimeoutmillis` = **60000**, described as affecting *"socket connect-, read- and write timeouts"* — this is the library's fix for Jakarta Mail's three infinite timeouts, and it is a genuinely valuable default.

**TLS [V].** `simplejavamail.defaults.verifyserveridentity` = **true**; `simplejavamail.defaults.trustallhosts` = **false**. Note the ecosystem history: issue **#495** on this repo records that *"since Angus 1.1.0 (8.6.0) server identity checks are on by default and can be countered by `mailerBuilder.verifyingServerIdentity(false)`"* — the library had to add an explicit escape hatch when the underlying default flipped.

**Async and batch [V].** Fire-and-forget async sending, `sendMailsInSimpleBatch(...)` for sequential batches, pooled delivery via a separate batch module, and **SMTP clustering across multiple servers**. Thread pool default size 3 (configurable via `simplejavamail.defaults.poolsize`), keep-alive default 1 ms.

**Extras [V].** DKIM signing, S/MIME encryption/decryption with per-recipient or group certificates, authenticated SOCKS proxy support with temporary bridging, DSN, read receipts, SMTP submission receipts, connection testing, and a CLI.

**Assessment [I].** The most feature-complete JVM option and the best-maintained, at the cost of a large dependency surface and a configuration system with ~40 properties. Its pool defaults deserve scrutiny before adoption.

### 4.3 Spring `JavaMailSender` / `MimeMessageHelper`

**Identity [V].** Ships in `spring-context-support`; versioned with Spring Framework. Not a mail library so much as the ergonomics layer most Java shops actually touch.

**`JavaMailSenderImpl` [V].** `DEFAULT_PROTOCOL` = *"The default protocol: 'smtp'."* `DEFAULT_PORT` = *"The default port: -1."* (i.e. delegate to the provider). `send(MimeMessage... mimeMessages)` — *"Send the given array of JavaMail MIME messages in batch. The messages need to have been created with `JavaMailSender.createMimeMessage()`."* `testConnection()` — *"Validate that this instance can connect to the server that it is configured for. Throws a `MessagingException` if the connection attempt failed."*

Extension points: `connectTransport()` — *"Obtain and connect a Transport from the underlying JavaMail Session, passing in the specified host, port, username, and password"* — and `getTransport(Session)`, documented as overridable *"for example, to return a mock Transport object."* **That is an explicit, documented test seam**, and one of very few in the corpus.

**[I]** `send(MimeMessage...)` opens **one** transport connection for the whole batch, unlike `Transport.send`. This is Spring's main practical value over raw Jakarta Mail, alongside translating `MessagingException` into Spring's unchecked `MailException` hierarchy (with `MailSendException` carrying a per-message failure map — I could not verify the accessor's exact name from the fetched page **[U]**).

**`MimeMessageHelper` — the multipart-mode taxonomy [V].** This is the best-documented statement anywhere of why MIME structure choice is a compatibility problem rather than a spec question. Quoting the four constants in full:

> **MULTIPART_MODE_NO** — "Constant indicating a non-multipart message."

> **MULTIPART_MODE_MIXED** — "Constant indicating a multipart message with a single root multipart element of type 'mixed'. Texts, inline elements and attachments will all get added to that root element. This was Spring 1.0's default behavior. It is known to work properly on Outlook. However, other mail clients tend to misinterpret inline elements as attachments and/or show attachments inline as well."

> **MULTIPART_MODE_RELATED** — "Constant indicating a multipart message with a single root multipart element of type 'related'. Texts, inline elements and attachments will all get added to that root element. This was the default behavior from Spring 1.1 up to 1.2 final. This is the 'Microsoft multipart mode', as natively sent by Outlook. It is known to work properly on Outlook, Outlook Express, Yahoo Mail, and to a large degree also on Mac Mail (with an additional attachment listed for an inline element, despite the inline element also shown inline). Does not work properly on Lotus Notes (attachments won't be shown there)."

> **MULTIPART_MODE_MIXED_RELATED** — "Constant indicating a multipart message with a root multipart element 'mixed' plus a nested multipart element of type 'related'. Texts and inline elements will get added to the nested 'related' element, while attachments will get added to the 'mixed' root element. This is the default since Spring 1.2.1. This is arguably the most correct MIME structure, according to the MIME spec: It is known to work properly on Outlook, Outlook Express, Yahoo Mail, and Lotus Notes. Does not work properly on Mac Mail."

**Default: `MULTIPART_MODE_MIXED_RELATED`, since Spring 1.2.1.** Note the closing sentence — the *most spec-correct* structure is the one that breaks Mac Mail. There is no structure that works everywhere; Spring shipped three defaults over three releases and documented the client-compatibility trade-off for each. Any new library that "infers" MIME structure is silently picking one point on this matrix.

**Ordering hazard [V].** Repeated on every `addInline` overload:

> "**NOTE:** Invoke `addInline` *after* `setText(String)`; else, mail readers might not be able to resolve inline references correctly."

**[I]** A stateful builder whose correctness depends on call order, enforced only by a Javadoc note, is exactly the class of defect a typed/immutable builder eliminates.

**Encoding [V].** *"Allows for defining a character encoding for the entire message, automatically applied by all methods of this helper class."* Falls back to the `MimeMessage`'s encoding, else *"JavaMail's default encoding will be used."*

`setText(String plainText, String htmlText)` — *"Set the given plain text and HTML text as alternatives, offering both options to the email client. Requires multipart mode."*

### 4.4 Apache Commons Email

**Identity [V].** Two lines. Legacy `commons-email` latest **1.6.0**, `lastUpdated` **2023-12-22**; versions 1.1 → 1.6.0. The 2.x rewrite ships as `commons-email2-jakarta` and `commons-email2-javax` over a shared `commons-email2-core`, and **the only published 2.x version is `2.0.0-M1`, `lastUpdated` 2024-06-27** — a milestone, over two years old. GitHub `apache/commons-email`: **178 stars, 6 open issues**, last push 2026-08-27.

**Model [V].** Class-per-shape rather than a builder: `SimpleEmail` (*"used to send basic text based emails"*), `MultiPartEmail` (*"used to send multipart messages"*), `HtmlEmail` (*"used to send HTML formatted emails"* with attachment support), `ImageHtmlEmail` (*"used to send HTML formatted emails with inline images"*), and `EmailAttachment` (*"a simple container class to allow for easy handling of attachments"*). Latest version requires Java 8.

**Assessment [I].** The class hierarchy encodes the MIME structure decision as a *type choice made before you know what content you have* — you must pick `HtmlEmail` vs `ImageHtmlEmail` up front. It is a thin wrapper over Jakarta Mail, inherits all of its timeout and TLS defaults, and its 2.x line has been stuck at a milestone release for two years. Relevant ecosystem datapoint: ASF Jira **EMAIL-208, "Update server identity check to be compatible with Jakarta Mail 2.0"** / *"Server identity check cannot be disabled for Jakarta Mail 2.0"* shows the library tracking the same `checkserveridentity` default flip that hit Simple Java Mail.

---

## 5. .NET

### 5.1 MimeKit (composition)

**Identity and adoption [V].** Version **4.17.0**. NuGet total downloads **310,485,910**. GitHub `jstedfast/MimeKit`: **2,000 stars, only 12 open issues**, last push 2026-08-15. Description: *"An Open Source library for creating and parsing MIME, S/MIME and PGP messages on desktop and mobile platforms."* MimeKit does not publish GitHub Releases (the releases API returns an empty array); versions are tracked on NuGet.

310M downloads with 12 open issues is the strongest adoption-to-backlog ratio in the entire corpus.

**Message model [V].** `MimeMessage` is mutable with typed collections: `From`, `Sender`, `ReplyTo`, `To`, `Cc`, `Bcc`, `ResentFrom`, `ResentSender`, `ResentTo`, `ResentCc`, `ResentBcc` — all `InternetAddressList` of `MailboxAddress` / `GroupAddress`. `Headers` is a full `HeaderList` with ordered, duplicate-capable raw access. **The `Resent-*` family being first-class is unique here** — no other library models resending.

**MIME handling: both explicit and inferred [V].** The explicit path is a hand-built `MimeEntity` tree (`Multipart`, `MultipartAlternative`, `MultipartRelated`, `MimePart`, `MessagePart`), with arbitrary nesting. The inferred path is `BodyBuilder`, documented as *"a helper class for building common MIME body structures"*, whose `ToMessageBody()` *"Combines the Attachments, LinkedResources, TextBody, and HtmlBody into the proper MIME structure suitable for display in many common mail clients."* The algorithm:

1. If `TextBody` exists → plain part; if `HtmlBody` also exists → wrap both in `MultipartAlternative`.
2. If `HtmlBody` exists and `LinkedResources` are present → `MultipartRelated` containing the HTML part and its resources.
3. If `Attachments` exist → `Multipart("mixed")` containing the body plus attachments.
4. If nothing → an empty plain part.

**[I]** This is `MULTIPART_MODE_MIXED_RELATED` in Spring's taxonomy — the same "most spec-correct" choice, with the same Mac Mail caveat Spring documents.

**Encoding selection [V].** `GetBestEncoding(EncodingConstraint)` — *"Calculate the most efficient content encoding given the specified constraint. If no Content is set, ContentEncoding.SevenBit will be returned."* For text and message types it runs a `BestEncodingFilter` over the content to pick among 7bit/8bit/quoted-printable/base64 subject to the constraint and line-length limit; for binary content it returns `Binary` if the constraint permits, else Base64. `Prepare(EncodingConstraint, int maxLineLength)` — *"Prepare the MIME entity for transport using the specified encoding constraints"* — **skips re-encoding when the existing transfer encoding already satisfies the constraint**, which preserves signatures and avoids gratuitous churn. Line length range 72–998 octets at the entity level.

**`FormatOptions` — the serialisation control surface [V].** This is the most complete such surface in the corpus:

| Option | Default | Doc |
|---|---|---|
| `NewLineFormat` | derived from `Environment.NewLine.Length` — Unix if 1, else Dos | — |
| `MaxLineLength` | **78** (range 60–998) | *"The encoders use this value to determine where to place line breaks."* |
| `International` | **false** | *"Get or set whether the new 'Internationalized Email' formatting standards should be used."* |
| `HiddenHeaders` | — | *"Specifies the set of headers that should be removed when writing a MimeMessage to a stream."* |
| `AllowMixedHeaderCharsets` | **false** | *"When this option is enabled, the MIME formatter will try to use us-ascii and/or iso-8859-1."* |
| `ParameterEncodingMethod` | **RFC2231** | RFC2047 offered for *"older email clients"* |
| `EnsureNewLine` | **false** | *"By default, when writing a MimeMessage to a stream, the serializer attempts to maintain byte-for-byte compatibility."* |

Two things stand out. First, `ParameterEncodingMethod` defaulting to RFC 2231 with an RFC 2047 fallback is **explicit filename-encoding policy** — the only library in the corpus that exposes this as a knob, and precisely the area Jakarta Mail issue #418 has a bug in. Second, the `EnsureNewLine` documentation states outright that the serializer *"attempts to maintain byte-for-byte compatibility"* — MimeKit treats round-trip fidelity as a design goal.

**Determinism [V/I].** `MessageId`: *"The Message-Id is meant to be a globally unique identifier for a message. `MimeUtils.GenerateMessageId()` can be used to generate this value."* Auto-populated at construction: `if (!Headers.Contains(HeaderId.MessageId)) MessageId = MimeUtils.GenerateMessageId();`. `Date`: *"If the date is not explicitly set before the message is written to a stream, the date will default to the exact moment when it is written to said stream"*, with `Date = DateTimeOffset.Now` at construction. **[I]** Both are settable, and the byte-for-byte-compatibility goal means a caller who fixes `MessageId`, `Date` and every boundary gets reproducible output — but boundaries are generated by `MimeUtils` with no injectable RNG, so full determinism still requires setting each `Multipart.Boundary` explicitly. There is no injectable clock.

**Unicode [V].** RFC 2047 header encoding and RFC 2231 parameter encoding are both implemented and selectable. `MailboxAddress.IsInternational` exists and drives SMTPUTF8 negotiation in MailKit (§5.2).

### 5.2 MailKit (transport)

**Identity and adoption [V].** Version **4.17.0**. NuGet total downloads **257,305,192**. GitHub `jstedfast/MailKit`: **6,850 stars, 9 open issues**, last push 2026-08-19. *"A cross-platform .NET library for IMAP, POP3, and SMTP."*

**Connection model [V].** `SmtpClient` *"supports both the 'smtp' and 'smtps' protocols"*, and *"The connection established by any of the Connect methods may be re-used if an application wishes to send multiple messages to the same SMTP server."* Reuse is explicit and caller-managed; **there is no built-in pool** — for concurrency you build your own.

**TLS modes [V] — the clearest enumeration in the corpus.** `SecureSocketOptions`:

> **None** — "No SSL or TLS encryption should be used."
> **Auto** — "Allow the IMailService to decide which SSL or TLS options to use (default). If the server does not support SSL or TLS, then the connection will continue without any encryption."
> **SslOnConnect** — "The connection should use SSL or TLS encryption immediately."
> **StartTls** — "Elevates the connection to use TLS encryption immediately after reading the greeting and capabilities of the server. If the server does not support the STARTTLS extension, then the connection will fail and a System.NotSupportedException will be thrown."
> **StartTlsWhenAvailable** — "Elevates the connection to use TLS encryption immediately after reading the greeting and capabilities of the server, but only if the server supports the STARTTLS extension."

Five modes, each documented with its failure behaviour, and the mandatory-vs-opportunistic distinction (`StartTls` vs `StartTlsWhenAvailable`) made explicit in the type. **But the default is `Auto`, which "will continue without any encryption"** if the server offers none — i.e. MailKit's default fails open, where go-mail's fails closed.

**Certificate handling [V].** `CheckCertificateRevocation = true` in the constructor, with remarks noting it should stay `true` *"for security reasons"* but may be disabled if CA servers are unreachable. `ServerCertificateValidationCallback` — *"Gets or sets a callback function to validate the server certificate"* — null by default, meaning framework default validation applies.

**Timeout [V].** From `SmtpClient` source: `int timeout = 2 * 60 * 1000;` — **120,000 ms (2 minutes)** default, documented as *"Get or set the timeout for network streaming operations, in milliseconds"* and, on the base class, *"Gets or sets the underlying socket stream's ReadTimeout and WriteTimeout values."* All async methods take a `CancellationToken`.

**Envelope model [V].** `GetMessageSender` resolves in a strict order:

```csharp
if (message.ResentSender != null)   return message.ResentSender;
if (message.ResentFrom.Count > 0)   return message.ResentFrom.Mailboxes.FirstOrDefault ();
if (message.Sender != null)         return message.Sender;
return message.From.Mailboxes.FirstOrDefault ();
```

`GetMessageRecipients` mirrors it:

```csharp
if (message.ResentSender != null || message.ResentFrom.Count > 0) {
    AddUnique (recipients, unique, message.ResentTo.Mailboxes);
    AddUnique (recipients, unique, message.ResentCc.Mailboxes);
    AddUnique (recipients, unique, message.ResentBcc.Mailboxes);
} else {
    AddUnique (recipients, unique, message.To.Mailboxes);
    AddUnique (recipients, unique, message.Cc.Mailboxes);
    AddUnique (recipients, unique, message.Bcc.Mailboxes);
}
```

Note `AddUnique` — **duplicate recipients across To/Cc/Bcc are de-duplicated**, which no other library in this corpus does. And `Send(FormatOptions, MimeMessage, MailboxAddress sender, IEnumerable<MailboxAddress> recipients, ...)` lets the caller supply an arbitrary envelope independent of headers.

**Bcc [V/I].** `FormatOptions.HiddenHeaders` is documented as *"the set of headers that should be removed when writing a MimeMessage to a stream"* and *"Primarily removes Bcc and Resent-Bcc headers."* MailKit's `Prepare` builds a cloned `FormatOptions` and sets `format.NewLineFormat = NewLineFormat.Dos; format.EnsureNewLine = true;` plus `if (format.International && (Capabilities & SmtpCapabilities.UTF8) == 0) format.International = false;` **[V from source]**. I could not extract the full `HiddenHeaders.Add(...)` sequence from the truncated fetch **[U on the exact lines]**, but closed issue **#360, "BCC is always removed"** (2016, 22 comments) confirms the behaviour empirically — the complaint is that MailKit removes Bcc where the reporter's Gmail comparison did not.

Also note: MailKit **downgrades `International` to false when the server lacks SMTPUTF8**, rather than failing. `MailTransport.Send` documents `System.NotSupportedException` — *"Internationalized formatting was requested but is not supported by the transport"* — for the overloads that take `FormatOptions`.

**Extension negotiation [V].** Capability-driven:

```csharp
if ((Capabilities & SmtpCapabilities.UTF8) != 0 &&
    (format.International || sender.IsInternational ||
     recipients.Any (x => x.IsInternational)))
    extensions |= SmtpExtensions.UTF8;
```

8BITMIME and BINARYMIME are selected by matching content encoding; PIPELINING queues commands when advertised.

**Return type [V].** All `Send` overloads return **"The final free-form text response from the server."** A `string`. **[I]** That is enough to scrape a provider queue ID (Postfix's `250 2.0.0 Ok: queued as XXXX`) but it is unparsed text, not a typed receipt — the same limitation lettre has with `Response`, one layer less structured.

**Partial recipient acceptance: refused by default, overridable [V].** The default:

```csharp
protected virtual void OnRecipientNotAccepted (MimeMessage message,
    MailboxAddress mailbox, SmtpResponse response)
{
    throw new SmtpCommandException (SmtpErrorCode.RecipientNotAccepted,
        response.StatusCode, mailbox, response.Response);
}
```

Because it is `protected virtual`, a subclass can record the rejection and return, allowing the transaction to continue — the intended extension point. This is the answer to the corpus's most-quotable design-pain issue, **#309, "Sending to multiple recipients via SmtpClient fails entirely if any of the RCPT commands result in errors"** (2016-03-10, 21 comments, closed in 2 days):

> "Let's say I use SmtpClient to deliver mail to two addresses `disabled@foo.com` and `valid@foo.com`. The first address causes the downstream server to return a `SmtpStatusCode.MailboxUnavailable` and the second address is just fine (`SmtpStatusCode.Ok`).
>
> The method `ProcessRcptToResponse` will throw and noone will recieve any email. As the caller I will be able to see the exception (`SmtpCommandException (SmtpErrorCode.RecipientNotAccepted, response.StatusCode, mailbox, response.Response)`) and I'll be able to infer that a email to `disabled@foo.com` won't work.
>
> My objectives are: 1) to send the message to whoever I can. 2) To know who I can't send messages to (so I can make bounce messages etc).
>
> I notice that your implementation decision was to ditch the whole SMTP conversation if one `RcptTo` fails. **Do you recommend any approach or pattern for callers who want to make a best effort attempt to send the email to as many recipients as possible?**"

The follow-up request for a first-class event, **#1921** (*a `RecipientNotAccepted` event to handle per-recipient rejection details during batch sends*), was **closed as invalid** — the maintainer's position is that the virtual method is the mechanism. **[I]** So partial acceptance in MailKit requires subclassing the transport, which is a much higher bar than Jakarta Mail's one-property `mail.smtp.sendpartial=true`.

**Error taxonomy and a regression [V].** `SmtpCommandException` carries `SmtpErrorCode`, `StatusCode` and the mailbox; `SmtpProtocolException` covers wire-level faults; `ServiceNotConnectedException`, `ServiceNotAuthenticatedException`, `ProtocolException`, `CommandException` round out the hierarchy. Open issue **#1748, "SmtpClient Exception Behavior Change in 4.4.0"** (2024-05-02, **29 comments — the most-discussed open issue in the corpus**) documents a real taxonomy regression:

> "It looks like SmtpClient had a change in 4.4.0 with its exception behavior on SendAsync. We started to get significantly more SmtpProtocolExceptions with the 'unexpectedly disconnected' error message."

The concrete asks are (1) the loss of the `StatusCode` property that `SmtpCommandException` had, (2) a nullable `StatusCode` on `SmtpProtocolException`, and (3) a `ReplyText` property on both so callers can read the raw server response *"without parsing exception messages."* **[I]** Parsing exception message strings to recover an SMTP code is the failure mode a good error taxonomy is supposed to prevent; that this is being requested against the corpus's best-engineered library shows how easily the raw response gets lost.

Related closed issue **#1875** reports `SocketException` on sends where the mail was nevertheless delivered, *"causing duplicate sends on retry"* — i.e. **the at-least-once/at-most-once ambiguity is live, and no library in this corpus has an idempotency mechanism to resolve it.**

**AUTH [V].** `SaslMechanism.IsSupported()` recognises *"SCRAM-SHA-512-PLUS", "SCRAM-SHA-512", "SCRAM-SHA-256-PLUS", "SCRAM-SHA-256", "SCRAM-SHA-1-PLUS", "SCRAM-SHA-1", "DIGEST-MD5", "CRAM-MD5", "OAUTHBEARER", "XOAUTH2", "PLAIN", "LOGIN", "NTLM", "ANONYMOUS"*, plus GSSAPI on .NET 7+. Ranking prefers channel-binding variants: *"If the server supports SCRAM-SHA-#-PLUS, we opt for the -PLUS variant and do not include the non-PLUS variant."* MD5-based mechanisms are conditionally enabled on runtime MD5 availability (FIPS mode). **Both OAUTHBEARER and XOAUTH2** — the widest AUTH coverage in the corpus. Issue **#1126, "How can I implement service-to-service authentication with Office365 using the OAuth2 SASL mechanism?"** has **208 comments**, the highest engagement of any issue found, which says as much about Microsoft's OAuth documentation as about MailKit.

**Observability — best in corpus [V].** *"All of MailKit's client implementations have a constructor that takes a nifty IProtocolLogger interface for logging client/server communications."* And credentials are redacted **by default**: `RedactSecrets = true` in the `ProtocolLogger` constructor, documented as *"Get or set whether or not authentication secrets should be redacted."* The mechanism:

```csharp
if (isClient && RedactSecrets && AuthenticationSecretDetector != null) {
    var secrets = AuthenticationSecretDetector.DetectSecrets (buffer, start, index - start);
    foreach (var secret in secrets) {
        // ... replace detected secrets with "********"
        stream.Write (Secret, 0, Secret.Length);
    }
}
```

Per-mechanism `AuthenticationSecretDetector` implementations locate the credential bytes. This is the **only** library in the corpus that redacts credentials in its protocol log by default. Closed issue **#1499, "Add Activity/OpenTelemetry support"** (43 comments) shows metrics demand; MailKit has since added `System.Diagnostics.Metrics` counters **[I — inferred from the issue being closed; not verified in source]**.

### 5.3 `System.Net.Mail.SmtpClient`

**Documented status [V].** The Microsoft docs Remarks carry an Important callout:

> "We don't recommend that you use the `SmtpClient` class for new development because `SmtpClient` doesn't support many modern protocols. Use **MailKit** or other libraries instead. For more information, see **SmtpClient shouldn't be used**."

The linked `dotnet/platform-compat` **DE0005** entry states the motivation as *"`SmtpClient` doesn't support many modern protocols. It is compat-only"* and the recommended action as *"Use `MailKit` or other libraries."*

**Important nuance [V/I].** This is **documentation guidance plus a platform-compat advisory, not a compiler-enforced `[Obsolete]` attribute**. There is no `SYSLIBxxxx` obsoletion diagnostic for `SmtpClient` — `SYSLIB0014` covers `WebRequest`/`HttpWebRequest`/`ServicePoint`/`WebClient`, a different set of types. The docs also note `SmtpClient` *"is included in .NET Standard 2.0+ and therefore required in any .NET implementation supporting those versions"*, which is exactly why it cannot be removed. **[I]** So a codebase using it builds clean with no warning; only a human reading the docs learns it is discouraged. Microsoft naming a third-party library (MailKit) as the recommended replacement in first-party API reference is unusual and is the strongest possible adoption signal for MailKit.

**Behaviour [V].** `Timeout` — *"The default value is 100,000 (100 seconds)"*, in milliseconds, and it *"specifies the amount of time after which a synchronous Send call times out."* It applies **only to synchronous `Send`**; the docs do not state that `SendAsync`/`SendMailAsync` honour it **[U — treat async timeout behaviour as unverified]**. Setting `Timeout` mid-send throws `InvalidOperationException`; a negative value throws `ArgumentOutOfRangeException`.

Send surface: `Send(MailMessage)`, `Send(string from, string recipients, string subject, string body)`, `SendAsync(MailMessage, object userState)`, `SendMailAsync(MailMessage)`, `SendMailAsync(MailMessage, CancellationToken)` and string overloads. `SendAsync` uses the deprecated Event-based Asynchronous Pattern; `SendMailAsync` is the TAP form.

**[I]** Its outcome model is `SmtpFailedRecipientsException` / `SmtpFailedRecipientException` carrying `SmtpStatusCode`, which is structurally closer to Jakarta Mail's `SendFailedException` than to MailKit's exception hierarchy — but I could not confirm the current semantics from the fetched page **[U]**.

### 5.4 FluentEmail

**Identity and adoption [V].** `FluentEmail.Core` **3.0.2**, **published 2022-03-17**, **14,941,469** downloads. `FluentEmail.Smtp` **3.0.2**, **9,490,314** downloads. GitHub `lukencode/FluentEmail`: **3,217 stars, 130 open issues**, last push **2024-03-30**, not archived.

**Maintenance assessment [I].** ~15M downloads on a package whose last release was **over four years ago**, with 130 open issues and no repository activity in over two years. This is the .NET analogue of go-gomail/gomail: high adoption, high visibility, effectively frozen. Not archived, so nothing warns adopters.

**Model [V].** Fluent chain over an abstracted sender:

```csharp
Email.From("john@email.com")
     .To("bob@email.com", "bob")
     .Subject("subject line")
     .Body("message")
     .SendAsync();
```

Senders: `SmtpSender`, `MailKitSender`, `SendGridSender`, `MailgunSender`, `MailtrapSender`. Templating: `RazorRenderer` (*"Leverages Razor syntax with full CLR capabilities"*) and `LiquidRenderer` (*"Uses Liquid templates in a more restricted environment for enhanced security"*).

**Outcome type [V] — and the corpus's weakest.**

```csharp
public string MessageId { get; set; }
public IList<string> ErrorMessages { get; set; }
public bool Successful => !ErrorMessages.Any();
public class SendResponse<T> : SendResponse { public T Data { get; set; } }
```

**Errors are `IList<string>`.** No SMTP code, no enhanced status code, no transient/permanent distinction, no per-recipient breakdown. `Successful` is derived purely from the string list being empty. **[I]** Every downstream retry decision must be made by string-matching error text — the exact anti-pattern MailKit issue #1748 complains about, except here it is the designed interface rather than a regression. `MessageId` is present but its provenance (composed vs provider-assigned) varies by sender **[U]**.

**Design consequence [I].** FluentEmail's value is the provider abstraction — one API over SMTP, SendGrid, Mailgun. The cost is that the abstraction can only expose the intersection of what those providers report, and the intersection was modelled as `bool` + `List<string>`. This is a concrete lesson for any product that intends to abstract multiple delivery backends: **the outcome type is where a multi-provider abstraction either earns or loses its keep.**

---

## 6. Comparison Matrices

### 6.1 Identity, adoption, maintenance (all figures verified 2026-08-30)

| Library | Version | Released | Adoption | Stars | Open issues | Last push | Verdict |
|---|---|---|---|---|---|---|---|
| lettre | 0.11.23 | 2026-08-03 | 16.1M crates dl (5.4M recent) | 2,256 | 84 | 2026-08-03 | Active |
| mail-builder | 0.5.0 | 2026-08-18 | 1.18M dl (356k recent) | 82 | 10 | 2026-08-18 | Active |
| mail-send | 0.6.1 | 2026-07-04 | 492k dl (78k recent) | 273 | 15 | 2026-08-18 | Active |
| mail-parser | 0.11.8 | 2026-08-22 | 3.23M dl (1.29M recent) | — | — | 2026-08 | Active |
| samotop | 0.13.2 | 2022-01-30 | 42k dl (411 recent) | — | — | GitLab | Dormant |
| async-smtp | 0.10.2 | 2025-05-13 | 599k dl (112k recent) | — | — | 2025-05 | Niche/single-consumer |
| emailmessage | 0.2.2 | 2018-11-10 | 27k dl (379 recent) | — | — | 2018 | Abandoned |
| Go `net/smtp` | stdlib | — | universal | — | — | — | **Frozen (documented)** |
| wneessen/go-mail | v0.8.1 | 2026-07-09 | — | 1,473 | 15 | 2026-08-17 | Active, healthiest Go |
| go-gomail/gomail | 2016 pseudo-ver | 2016-04-11 | — | 4,738 | 110 | 2023-03-31 | **Abandoned, not archived** |
| jordan-wright/email | v4.0.1-pre | 2021-01-09 | — | 2,796 | 58 | 2024-02-21 | Stalled |
| xhit/go-simple-mail | v2.16.0 | 2023-08-17 | — | 697 | 19 | 2024-07-20 | Slowing |
| jakarta.mail-api | 2.1.5 / 2.2.0-M1 | 2025-09-19 (meta) | ubiquitous | 284 | 110 | 2026-08-28 | Active spec |
| angus-mail | 2.0.5 / 2.1.0-M1 | 2025-09-23 (meta) | ubiquitous | 86 | 56 | 2025-09-23 | Slow |
| Simple Java Mail | 9.3.2 | 2026-08-14 | — | 1,290 | **6** | 2026-08-27 | Excellent |
| Spring JavaMailSender | w/ Spring | continuous | ubiquitous | — | — | — | Active |
| commons-email | 1.6.0 | 2023-12-22 | — | 178 | 6 | 2026-08-27 | Slow |
| commons-email2-jakarta | **2.0.0-M1** | 2024-06-27 | — | (same) | (same) | (same) | Stuck at milestone |
| MimeKit | 4.17.0 | 2026 | **310.5M NuGet dl** | 2,000 | **12** | 2026-08-15 | Excellent |
| MailKit | 4.17.0 | 2026 | **257.3M NuGet dl** | 6,850 | **9** | 2026-08-19 | Excellent |
| System.Net.Mail.SmtpClient | BCL | — | ubiquitous | — | — | — | **Discouraged by MS docs** |
| FluentEmail | 3.0.2 | **2022-03-17** | 14.9M + 9.5M dl | 3,217 | 130 | 2024-03-30 | **Stalled, not archived** |

### 6.2 Message model and MIME

| Library | Model | Addresses | Raw headers | MIME structure | Inline/CID | Streaming attach |
|---|---|---|---|---|---|---|
| lettre | Immutable after build | Typed `Mailbox` | Yes (`headers_mut`) | **Explicit only** | Yes (`related`) | No (`Body` is in-memory) |
| mail-builder | Mutable builder → bytes | Typed | Yes (`header()`) | Inferred + explicit `body()` | Yes (`inline()`) | Unverified |
| go-mail | Mutable `*Msg` | Typed-ish | Yes (`SetGenHeader`) | **Inferred** (mixed⊃related⊃alt) | Yes (`EmbedFile`) | **Yes** (`io.Reader`, `fs.FS`) |
| jordan-wright/email | **Public struct** | `string` | Yes (`textproto.MIMEHeader`) | Inferred | Yes | Partial |
| gomail | Mutable | `string` | Yes (`SetHeader`) | Inferred | Yes (`Embed`) | Yes |
| Jakarta Mail | Mutable + dirty flags | Typed `InternetAddress` | Yes (`InternetHeaders`) | **Fully manual** | Manual | Yes (`DataHandler`) |
| Simple Java Mail | Builder → immutable | Typed + JMail validated | Yes | Inferred | Yes | Yes |
| Spring helper | Mutable helper | Typed | Via `MimeMessage` | **4 explicit modes** | Yes (order-dependent) | Yes |
| commons-email | Class-per-shape | `String`/`InternetAddress` | Yes | **Chosen by class** | `ImageHtmlEmail` | Yes |
| MimeKit | Mutable, typed tree | Typed + `Resent-*` | Yes (ordered `HeaderList`) | **Both** (`BodyBuilder` or tree) | Yes (`LinkedResources`) | Yes (`Stream`) |
| FluentEmail | Fluent chain | `string`/`Address` | Limited | Delegated to sender | Yes | Yes |

### 6.3 Transport, TLS, timeouts

| Library | Pool | Async | Cancellation | Default timeout | Default TLS | Cert verify default |
|---|---|---|---|---|---|---|
| lettre | **Yes, on by default** (max 10, idle 60s) | Yes (tokio/async-std) | No token | 60 s commands (**buggy, 4 open issues**) | `relay()`=implicit 465; `starttls_relay()`=required 587 | On |
| mail-send | No | Yes | No | **Unverified** | `tls_implicit` flag | On (`DummyVerifier` opt-out) |
| Go `net/smtp` | No | goroutines | No | **None** | **Opportunistic** in `SendMail` | Go default |
| go-mail | No (manual reuse) | ctx-aware | **Yes (context)** | **15 s** | **`TLSMandatory`** | Go default, min TLS 1.2 |
| jordan-wright/email | Yes (**no implicit TLS**, #77) | goroutines | Per-send timeout arg | Caller-supplied | Explicit per method | Go default |
| xhit/go-simple-mail | KeepAlive flag | goroutines | No | **Unset (zero)** | Explicit 3-valued enum | Go default |
| Jakarta Mail | Manual `Transport` | No | No | **Infinite ×3** | **STARTTLS off** | **`checkserveridentity`=true** |
| Simple Java Mail | **Yes** (max 4, core 0, expire 5 s, claim ~24.9 d) | Yes | No | 60 s session | `SMTP_TLS` recommended | `verifyserveridentity`=true |
| Spring | One conn per batch | No | No | inherits (infinite) | inherits | inherits |
| MailKit | No (manual reuse) | Yes (TAP) | **Yes (`CancellationToken`)** | **120,000 ms** | **`Auto`** (fails open) | Framework default + revocation check on |
| `System.Net.Mail` | Internal | EAP + TAP | `SendMailAsync(ct)` | **100,000 ms** (sync only) | `EnableSsl` opt-in | Framework default |

### 6.4 Envelope, Bcc, partial delivery, error model

| Library | Envelope sender separable | Arbitrary envelope rcpts | Bcc stripped | Partial rcpt acceptance | Error model |
|---|---|---|---|---|---|
| lettre | Yes (`envelope()`) | Yes | **Yes** (`drop_bcc`, `keep_bcc()` opt-out) | **No — aborts on first RCPT failure** | Predicates + `status()->Option<Code>` |
| mail-send | Yes | Yes | Caller's job (mail-builder) | Unverified | 14 variants, `Response<String>` preserved, **no transient/permanent** |
| Go `net/smtp` | **Yes (parameters)** | Yes | N/A (caller composes) | **Yes at `Client` level** | `error` + `textproto` code |
| go-mail | Yes | Yes | Yes | **Yes — collects per-rcpt, continues** | **Richest**: reason, code, enhanced code, IsTemp, rcpt list |
| jordan-wright/email | Yes (`Sender`) | Via `net/smtp` | Yes | Via `net/smtp` | bare `error` |
| xhit/go-simple-mail | Partial | Partial | Yes | No | bare `error` |
| Jakarta Mail | **Yes, 4-level fallback** | Yes | Yes (via `saveChanges`) | **Yes, opt-in `sendpartial=true`** | **`SendFailedException` 3-way address partition** |
| Simple Java Mail | Yes | Yes | Yes | Inherits Jakarta | Wraps Jakarta |
| Spring | Yes | Yes | Yes | Inherits | `MailSendException` w/ per-message map |
| MimeKit/MailKit | **Yes** (`Send` overload) | Yes | **Yes** (`HiddenHeaders`) | **Overridable only** (`OnRecipientNotAccepted`) | Typed hierarchy w/ `SmtpErrorCode` + `StatusCode` (**#1748 regression**) |
| `System.Net.Mail` | `MailMessage.Sender` | Limited | Yes | `SmtpFailedRecipientsException` | `SmtpStatusCode` |
| FluentEmail | Sender-dependent | No | Sender-dependent | No | **`bool` + `IList<string>`** |

### 6.5 Unicode, encoding, determinism, observability

| Library | RFC 2047 hdr | RFC 2231 params | SMTPUTF8 | 8BITMIME | Msg-ID injectable | Date injectable | Boundary injectable | Protocol log | **Cred redaction** |
|---|---|---|---|---|---|---|---|---|---|
| lettre | Yes (`email-encoding`) | Unverified | Negotiated | Via encoding choice | Yes | Yes | **No** | `tracing::debug!` | **NO** |
| mail-builder | Yes | Unverified | N/A | Auto-encode | **Yes** | **Yes** | Unverified | N/A | N/A |
| mail-send | N/A | N/A | Unverified | Unverified | N/A | N/A | N/A | Not found | Unverified |
| Go `net/smtp` | `mime.WordEncoder` (caller) | Caller | **No** | Advertised only | Caller | Caller | Caller | No | N/A |
| go-mail | Yes (`WordEncoder`) | Unverified | **Yes + opt-out** | Yes | Yes | Yes | Likely | Yes (#136) | Unverified |
| Jakarta Mail | Yes | **Yes (buggy, #418)** | `mail.mime.allowutf8` | `allow8bitmime` (off) | Via header | Via header | **No (#460, #595 collisions)** | `mail.debug`→stdout | **NO** |
| Simple Java Mail | Yes | Yes | Inherits | Inherits | Yes | Yes | No | Yes | Unverified |
| MimeKit/MailKit | **Yes, selectable** | **Yes, default RFC2231** | **Yes, capability-gated w/ downgrade** | **Yes + BINARYMIME** | **Yes** | **Yes** | Per-`Multipart.Boundary` | **`IProtocolLogger`** | **YES, default on** |
| FluentEmail | Sender-dependent | Sender-dependent | Sender-dependent | Sender-dependent | Partly | No | No | Sender-dependent | Sender-dependent |

---

## 7. Ten Sharpest Design Observations

1. **Bcc correctness is a recurring, shipped-to-production bug class, not a detail.** lettre shipped visible-Bcc for ~3 years (#309 2018 → #623 fix 2021), and the "right" answer is still contested in open issue #625 because API transports (Gmail API) need the header retained. MailKit's opposite complaint (#360, "BCC is always removed", 22 comments) proves there is no default that satisfies everyone. The only model with no failure mode is `net/smtp`'s: envelope recipients are function *parameters*, structurally disjoint from headers.

2. **Partial recipient acceptance splits the corpus four ways, and only one way is ergonomic.** lettre aborts with no hook. MailKit aborts but exposes `protected virtual OnRecipientNotAccepted` — and explicitly *closed as invalid* (#1921) the request for a first-class event, meaning you must subclass a transport. Jakarta Mail makes it a one-line property (`mail.smtp.sendpartial=true`) with a three-way address partition on the exception. go-mail simply does the right thing by default, collecting per-recipient errors and continuing. MailKit #309's question — *"Do you recommend any approach or pattern for callers who want to make a best effort attempt to send the email to as many recipients as possible?"* — has been open as a design question for a decade.

3. **The raw SMTP code is the thing everyone loses, and everyone needs.** lettre keeps it (`status() -> Option<Code>`), mail-send keeps it (`Response<String>`), go-mail keeps code *and* enhanced status code, MailKit kept it and then lost it in 4.4.0 — issue #1748 (29 comments) asks for *"`ReplyText` property … to access raw server responses without parsing exception messages."* FluentEmail never had it (`IList<string>`). Any retry policy needs 4xx-vs-5xx; a design that discards the code forces string matching.

4. **Success is returned as unstructured text or nothing at all.** MailKit's `Send` returns *"The final free-form text response from the server"* — a `string`. lettre returns `Response`. Everyone else returns void/`error`/`bool`. Meanwhile every HTTP API (Resend, SES) returns a typed provider message ID synchronously. The provider queue ID is *in* that free-form string (`250 2.0.0 Ok: queued as ...`) and go-mail issue #424, *"Support reading outgoing QueueID"*, is the ecosystem asking for it to be parsed.

5. **Nobody has idempotency, and the ambiguity is documented.** MailKit #1875 reports `SocketException` on sends that were nevertheless delivered, *"causing duplicate sends on retry."* jordan-wright/email #39 (2016) asked for *"message ID a function of {sender, subject, body…}"* precisely to detect duplicates — never implemented. Resend has `GetIdempotencyKey()`. SMTP libraries offer at-least-once with no dedup handle. This is the clearest unserved requirement in the corpus.

6. **Credential leakage through debug logging is the default in two of the four ecosystems.** lettre's `connection.rs` logs `tracing::debug!("Wrote: {}", escape_crlf(...))` with no redaction — enabling debug logs writes the base64 AUTH payload. Jakarta Mail's `mail.debug` dumps the transcript to stdout, also unredacted. MailKit ships `RedactSecrets = true` by default with per-mechanism `AuthenticationSecretDetector`s replacing secrets with `********`. Redaction should be a default, not a feature.

7. **Timeout defaults range from "infinite" to 15 seconds, and the worst is the most-deployed.** Jakarta Mail: three *"Default is infinite timeout"* settings (connection, read, write). `System.Net.Mail`: 100 s, sync only. MailKit: 120 s. lettre: 60 s, with four open issues saying it is not honoured on async paths. go-mail: 15 s and context-aware. Simple Java Mail exists partly to paper over Jakarta's infinities with a 60 s session timeout — and then introduces a ~24.9-day pool claim timeout of its own.

8. **TLS defaults divide into fail-open and fail-closed, and only one library fails closed.** go-mail's `DefaultTLSPolicy = TLSMandatory` is alone in refusing to send over plaintext by default. MailKit's `Auto` is documented as *"If the server does not support SSL or TLS, then the connection will continue without any encryption."* Go's `net/smtp` `SendMail` *"switches to TLS if possible."* Jakarta Mail's `mail.smtp.starttls.enable` *"Defaults to false."* Separately, `mail.smtp.ssl.checkserveridentity` only flipped to `true` in the Jakarta 2.x/Angus era (CVE-2021-44549) — a decade of JVM mail sent without hostname verification.

9. **Inferring the MIME tree means silently choosing a client-compatibility trade-off.** Spring documents this better than anyone: `MULTIPART_MODE_MIXED_RELATED` is *"arguably the most correct MIME structure, according to the MIME spec"* and in the same breath *"Does not work properly on Mac Mail"*; `MULTIPART_MODE_RELATED` is *"the 'Microsoft multipart mode'"* that *"Does not work properly on Lotus Notes."* Spring changed its default twice (1.0 → 1.1 → 1.2.1). MimeKit's `BodyBuilder` and go-mail's `hasMixed/hasRelated/hasAlt` both pick mixed⊃related⊃alternative without surfacing that a choice was made. lettre makes you choose but then panics at runtime if you forget to set the kind (#796).

10. **Determinism is unavailable everywhere, and one library's non-determinism is a correctness bug.** Message-ID and Date are injectable in mail-builder, MimeKit, go-mail and lettre; **boundaries are injectable only in MimeKit** (via `Multipart.Boundary`). Jakarta Mail is worst: open issue #595 reports `UniqueValue.getUniqueMessageIDValue()` *"relies on millisecond timestamps, which can collide across processes"* — duplicate Message-IDs between two simultaneously-started processes — and #460 (open since 2020) asks for `UUID::randomUUID`. No library in the corpus has an injectable clock or RNG, or documented golden-file test hooks; the closest are lettre's `StubTransport`/`FileTransport` (with `file-transport-envelope` serialising the envelope as JSON) and Spring's documented-overridable `getTransport(Session)` *"to return a mock Transport object."*

---

## 8. Adoption and Maintenance Summary

**Clear incumbents.** MimeKit/MailKit on .NET (310M/257M NuGet downloads, 12/9 open issues, Microsoft's own docs name MailKit as the replacement for `System.Net.Mail.SmtpClient`). Jakarta Mail + Angus on the JVM by ubiquity rather than quality. lettre in Rust (16.1M crate downloads, 5.4M recent). Go has **no** healthy incumbent by adoption — the star leader is abandoned.

**High-adoption, effectively frozen — the biggest ecosystem risk.** `go-gomail/gomail`: 4,738 stars, last functional release 2016, 110 open issues, **not archived**. `FluentEmail`: ~15M+9.5M downloads, last release 2022-03-17, 130 open issues, **not archived**. `jordan-wright/email`: 2,796 stars, last release 2021, pool cannot do implicit TLS (#77, open since 2018). In all three cases nothing in package tooling warns a new adopter.

**Best-maintained by ratio.** Simple Java Mail (6 open issues / 1,290 stars), MailKit (9 / 6,850), MimeKit (12 / 2,000), wneessen/go-mail (15 open with issue numbers in the 550s).

**Formally frozen.** Go's `net/smtp`: *"The smtp package is frozen and is not accepting new features."* Officially discouraged: `System.Net.Mail.SmtpClient` — *"We don't recommend that you use the `SmtpClient` class for new development."*

**Stuck at milestone.** `commons-email2-jakarta` has exactly one published version, `2.0.0-M1`, from 2024-06-27. `jakarta.mail-api` and `angus-mail` both have `-M1` heads (2.2.0-M1, 2.1.0-M1) as their metadata release markers with stable at 2.1.5 / 2.0.5.

---

## 9. Things I Could Not Verify

1. **mail-send's default `timeout` value.** `SmtpClientBuilder` has a `pub timeout: Duration` field, but `impl SmtpClientBuilder`'s `new()` was not present in `lib.rs`, `smtp/mod.rs`, `smtp/tls.rs`, or the docs.rs rendered `lib.rs` source (which truncated). Also unverified: the default of `tls_implicit`, `say_ehlo`, `is_lmtp`.
2. **mail-send version discrepancy.** crates.io reports max stable **0.6.1** (2026-07-04); the docs.rs `Error` enum page rendered for **0.6.2**. Not reconciled.
3. **lettre MSRV.** docs.rs README says Rust 1.74; `Cargo.toml` on master says `rust-version = "1.85"`.
4. **lettre enhanced status codes (RFC 3463).** `Code` exposes severity/category/detail of the three-digit reply; whether the `x.y.z` enhanced code is parsed separately or left in message text was not confirmed.
5. **lettre internationalized local parts.** SMTPUTF8 is negotiated in `MAIL FROM`, but whether `Address` validation accepts non-ASCII local parts end-to-end was not traced.
6. **MailKit's exact `HiddenHeaders` lines.** The private `Prepare()` returning `FormatOptions` was truncated in every fetch of `SmtpClient.cs`. Bcc removal is confirmed indirectly (FormatOptions docs + issue #360) but the literal `format.HiddenHeaders.Add(HeaderId.Bcc)` line was not quoted.
7. **MailKit OpenTelemetry/metrics.** Issue #1499 (43 comments) is closed, implying support landed, but I did not verify meters/counters in source.
8. **`System.Net.Mail.SmtpClient` async timeout semantics.** Docs state `Timeout` applies to synchronous `Send`; they do not state whether `SendMailAsync` honours it. Also unverified: current `SmtpFailedRecipientsException` semantics and `DeliveryMethod` default.
9. **go-mail protocol-log credential redaction.** A configurable SMTP traffic log exists (#136) but redaction behaviour was not verified.
10. **go-mail boundary injectability.** `getMultipartBoundary` implies a settable boundary; no exported API confirmed.
11. **mail-builder MIME inference algorithm and streaming attachments.** The docs describe convenience vs `body()` but not the precise inference rule; `write_to` streaming semantics for large attachments not traced.
12. **Spring `MailSendException` accessor name** for the per-message failure map (commonly `getFailedMessages()`), and Spring's exact current version pairing.
13. **Jakarta Mail XOAUTH2 enablement properties.** Inferred from the `mail.smtp.auth.mechanisms` design; the specific `mail.smtp.auth.xoauth2.disable` property was not read from primary docs.
14. **AWS SES v2 raw message size limit** and the exact `SendEmailInput` shape — the pkg.go.dev page did not render type details.
15. **SendGrid's official Go/Java/.NET SDK details.** Not fetched; the web-search budget was exhausted before this section. Only Resend and SES were covered.
16. **`FluentEmail`'s `MessageId` provenance** (composed locally vs returned by provider) — varies by sender, not documented.
17. **`xhit/go-simple-mail` default timeouts.** `ConnectTimeout` and `SendTimeout` are struct fields with no documented defaults; zero-value behaviour assumed but not read from source.
18. **Repository-level metadata for `mail-parser`, `samotop`, `async-smtp`, `emailmessage`** (stars/open issues) — `api.github.com/repos/...` returned HTTP 403 for most calls; only search-API results were obtainable, and these repos were not in the batched queries.

---

## 10. Bibliography

All URLs accessed **2026-08-30**. Access notes flag anything that affected fidelity.

### Rust
1. https://docs.rs/lettre/latest/lettre/ — crate front page; version, features, MSRV claim. *Note: README-derived MSRV conflicts with Cargo.toml.*
2. https://docs.rs/lettre/latest/lettre/transport/smtp/index.html — TLS/AUTH/pool prose; "connections are encrypted by default"; AUTH mechanism list.
3. https://raw.githubusercontent.com/lettre/lettre/master/src/transport/smtp/transport.rs — constructor TLS/port defaults; 60 s command timeout; `type Ok = Response`.
4. https://docs.rs/lettre/latest/lettre/transport/smtp/struct.PoolConfig.html — pool defaults (10 / 0 / 60 s).
5. https://docs.rs/lettre/latest/lettre/transport/smtp/struct.Error.html — error predicates and `status()`.
6. https://docs.rs/lettre/latest/lettre/transport/smtp/response/struct.Response.html — `code()`, `message()`, `is_positive()`, `has_code()`.
7. https://docs.rs/lettre/latest/lettre/message/index.html — MultiPart alternative/related/mixed; `Body` reuse.
8. https://docs.rs/lettre/latest/lettre/struct.Message.html — `formatted()`, `headers_mut()`, `envelope()`.
9. https://raw.githubusercontent.com/lettre/lettre/master/src/message/mod.rs — CTE selection quote; Date/Message-ID generation; `envelope()` override.
10. https://docs.rs/lettre/latest/src/lettre/message/mod.rs.html — **`drop_bcc` / `keep_bcc()` source**, lines ~441–444 and ~397–407.
11. https://raw.githubusercontent.com/lettre/lettre/master/src/address/envelope.rs — Envelope struct; `TryFrom<&Headers>` merging To/Cc/Bcc.
12. https://raw.githubusercontent.com/lettre/lettre/master/src/transport/smtp/client/connection.rs — `send()` RCPT loop and `try_smtp!` abort; tracing calls; **no credential redaction**.
13. https://raw.githubusercontent.com/lettre/lettre/master/src/transport/smtp/client/mod.rs — searched for redaction; none found.
14. https://raw.githubusercontent.com/lettre/lettre/master/Cargo.toml — features, defaults, `rust-version = "1.85"`, tracing dependency.
15. https://crates.io/api/v1/crates/lettre — 0.11.23, downloads, release dates.
16. https://api.github.com/search/issues?q=repo:lettre/lettre+is:issue+state:open&sort=reactions-%2B1-desc — top-reacted open issues (#270, #820, #1028, #1027, #796, #965, #938…).
17. https://api.github.com/search/issues?q=repo:lettre/lettre+bcc — Bcc issue history (#309, #622, #623, #625, #792).
18. https://api.github.com/search/issues?q=repo:lettre/lettre+pool+is:issue&sort=comments — pool/error issues (#1010, #743, #458, #650, #662, #917).
19. https://api.github.com/search/issues?q=repo:lettre/lettre+is:issue+timeout — verbatim body excerpts for #1027, #978, #917, #743, #1010, #1028, #650.
20. https://api.github.com/repos/lettre/lettre/issues/309 — MailKit-style verbatim body retrieval; *note: `/repos/` endpoints intermittently 403 (unauthenticated rate limit); several targeted issue fetches failed and were replaced by search-API excerpts.*
21. https://docs.rs/mail-builder/latest/mail_builder/ — feature list; scope boundary quote.
22. https://docs.rs/mail-builder/latest/mail_builder/struct.MessageBuilder.html — `message_id()`, `date()`, `text_body()`, `html_body()`, `body()` docs.
23. https://crates.io/api/v1/crates/mail-builder — 0.5.0, downloads.
24. https://docs.rs/mail-send/latest/mail_send/ — builder example, AUTH ordering, DKIM v1/v2.
25. https://docs.rs/mail-send/latest/mail_send/enum.Error.html — 14 variants; `Response<String>` preservation. *Note: rendered for 0.6.2 while crates.io max stable is 0.6.1.*
26. https://raw.githubusercontent.com/stalwartlabs/mail-send/main/src/lib.rs — `SmtpClientBuilder` fields; `Error` enum source. *Note: `impl` block not present in fetched region.*
27. https://raw.githubusercontent.com/stalwartlabs/mail-send/main/src/smtp/tls.rs — `build_tls_connector(allow_invalid_certs)`, `DummyVerifier`.
28. https://raw.githubusercontent.com/stalwartlabs/mail-send/main/src/smtp/mod.rs — searched for builder impl; not found.
29. https://docs.rs/mail-send/latest/src/mail_send/lib.rs.html — rendered source; truncated before `impl`.
30. https://crates.io/api/v1/crates/mail-send — 0.6.1, downloads, dates.
31. https://crates.io/api/v1/crates/mail-parser — 0.11.8, downloads.
32. https://crates.io/api/v1/crates/samotop — 0.13.2 (2022), GitLab repo.
33. https://crates.io/api/v1/crates/async-smtp — 0.10.2, downloads.
34. https://crates.io/api/v1/crates/emailmessage — 0.2.2 (2018), abandoned.
35. https://api.github.com/search/repositories?q=repo:lettre/lettre+repo:stalwartlabs/mail-builder+repo:stalwartlabs/mail-send — stars/issues/pushed_at.

### Go
36. https://pkg.go.dev/net/smtp — **frozen notice**, `SendMail` doc, `PlainAuth` TLS guard, Client method list.
37. https://raw.githubusercontent.com/golang/go/master/src/net/smtp/smtp.go — package doc and `SendMail`/`Data` comments verbatim.
38. https://pkg.go.dev/github.com/wneessen/go-mail — v0.8.1, Msg API, Client options, SendError overview, AUTH list.
39. https://pkg.go.dev/github.com/wneessen/go-mail#pkg-constants — DefaultPort/PortSSL/PortTLS/Timeout/TLSPolicy/TLSMinVersion; DSN constants.
40. https://pkg.go.dev/github.com/wneessen/go-mail#SendError — SendError methods.
41. https://raw.githubusercontent.com/wneessen/go-mail/main/senderror.go — SendError struct and reason constants verbatim.
42. https://raw.githubusercontent.com/wneessen/go-mail/main/client.go — **per-recipient error collection**, `errors.Join`, context deadline, `WithoutSMTPUTF8`.
43. https://raw.githubusercontent.com/wneessen/go-mail/main/msg.go — charset/encoding defaults, Message-ID generation, RFC 2047 encoder.
44. https://raw.githubusercontent.com/wneessen/go-mail/main/msgwriter.go — **`hasMixed`/`hasRelated`/`hasAlt` structure inference** verbatim.
45. https://raw.githubusercontent.com/wneessen/go-mail/main/smtp/smtp.go — `SkipSMTPUTF8`, SMTPUTF8 in `Mail()`, `validateLine`, `Rcpt()`.
46. https://api.github.com/search/issues?q=repo:wneessen/go-mail+is:issue&sort=comments — #495 (address-parsing/smuggling), #90, #424, #136.
47. https://pkg.go.dev/github.com/go-gomail/gomail — 2016 pseudo-version; "not in the latest version of its module"; Message/Dialer API.
48. https://pkg.go.dev/github.com/jordan-wright/email — Email struct, `Bytes()`, Send variants, Pool API.
49. https://api.github.com/search/issues?q=repo:jordan-wright/email+is:issue+state:open&sort=comments — #77, #123, #134, #129, #39.
50. https://pkg.go.dev/github.com/xhit/go-simple-mail/v2 — v2.16.0, SMTPServer fields, Encryption enum, AUTH list, DKIM.
51. https://api.github.com/search/repositories?q=repo:go-gomail/gomail+repo:wneessen/go-mail+repo:jordan-wright/email — stars/issues/pushed_at/archived.
52. https://api.github.com/search/repositories?q=repo:apache/commons-email+repo:xhit/go-simple-mail+repo:mailhog/MailHog — go-simple-mail and commons-email stats.
53. https://pkg.go.dev/github.com/resend/resend-go/v2 — v2.28.0, batch modes, **idempotency keys**.
54. https://pkg.go.dev/github.com/aws/aws-sdk-go-v2/service/sesv2 — SendEmail surface. *Note: type details did not render; size limits unverified.*

### JVM
55. https://jakarta.ee/specifications/mail/2.1/apidocs/jakarta.mail/jakarta/mail/internet/mimemessage — `modified`/`saved` flags, `saveChanges()`, `updateHeaders()`, `mail.mime.address.strict`.
56. https://jakarta.ee/specifications/mail/2.1/apidocs/jakarta.mail/jakarta/mail/sendfailedexception — three address accessors verbatim.
57. https://jakarta.ee/specifications/mail/2.1/apidocs/jakarta.mail/jakarta/mail/transport — static `send` "creates and manages its own connection" quote.
58. https://eclipse-ee4j.github.io/angus-mail/docs/api/org.eclipse.angus.mail/org/eclipse/angus/mail/smtp/package-summary.html — **`mail.smtp.*` property table with defaults** (infinite timeouts, starttls false, checkserveridentity true, auth.mechanisms, sendpartial, allow8bitmime, reportsuccess).
59. https://eclipse-ee4j.github.io/angus-mail/docs/api/org.eclipse.angus.mail/org/eclipse/angus/mail/smtp/SMTPTransport.html — 4-level envelope-from resolution; `getLastServerResponse()`, `getLastReturnCode()`, `setReportSuccess()`.
60. https://repo1.maven.org/maven2/jakarta/mail/jakarta.mail-api/maven-metadata.xml — versions; release 2.2.0-M1; lastUpdated 2025-09-19.
61. https://repo1.maven.org/maven2/org/eclipse/angus/angus-mail/maven-metadata.xml — versions to 2.1.0-M1; lastUpdated 2025-09-23.
62. https://search.maven.org/solrsearch/select?q=g:org.eclipse.angus+AND+a:angus-mail — version timestamps.
63. https://search.maven.org/solrsearch/select?q=%22jakarta.mail%22 — jakarta.mail-api artifact listing.
64. https://api.github.com/search/issues?q=repo:jakartaee/mail-api+is:issue+state:open&sort=comments — #717, #379, #374, #589, #391, #820, #418, #346, #100, #551, #460.
65. https://api.github.com/search/issues?q=repo:jakartaee/mail-api+is:issue+UniqueValue+OR+boundary — **#460 and #595 (Message-ID timestamp collisions)**.
66. https://api.github.com/search/repositories?q=repo:bbottema/simple-java-mail+repo:jakartaee/mail-api+repo:eclipse-ee4j/angus-mail — stars/issues/pushed_at.
67. https://www.simplejavamail.org/features.html — builder/immutability quotes, transport strategies, batch/pool/cluster, S/MIME, EmailConverter.
68. https://www.simplejavamail.org/configuration.html — pool defaults (maxsize 4, coresize 0, claimtimeout ~24.9 d, expireafter 5 s), sessiontimeoutmillis 60000, verifyserveridentity true, trustallhosts false.
69. https://repo1.maven.org/maven2/org/simplejavamail/simple-java-mail/maven-metadata.xml — 9.3.2, lastUpdated 2026-08-14.
70. https://docs.spring.io/spring-framework/docs/current/javadoc-api/org/springframework/mail/javamail/MimeMessageHelper.html — **four MULTIPART_MODE constants verbatim**; default MIXED_RELATED; `addInline` ordering note; `setText(plain, html)`.
71. https://docs.spring.io/spring-framework/docs/current/javadoc-api/org/springframework/mail/javamail/JavaMailSenderImpl.html — DEFAULT_PROTOCOL/DEFAULT_PORT, `send(MimeMessage...)`, `testConnection()`, `getTransport(Session)` mock note.
72. https://commons.apache.org/proper/commons-email/index.html — class list, dual javax/jakarta 2.x modules, Java 8, 2.0.0-M1 dated 2024-06-27.
73. https://repo1.maven.org/maven2/org/apache/commons/commons-email/maven-metadata.xml — 1.6.0, lastUpdated 2023-12-22.
74. https://repo1.maven.org/maven2/org/apache/commons/commons-email2-jakarta/maven-metadata.xml — only 2.0.0-M1.
75. https://issues.apache.org/jira/browse/EMAIL-208 — server-identity check vs Jakarta Mail 2.0 (referenced via search results).
76. https://github.com/bbottema/simple-java-mail/issues/495 — Angus 1.1.0 identity-check default flip and `verifyingServerIdentity(false)` (via search results).

### .NET
77. https://learn.microsoft.com/en-us/dotnet/api/system.net.mail.smtpclient?view=net-9.0 — **"We don't recommend that you use the SmtpClient class for new development…"**; Send/SendAsync/SendMailAsync signatures.
78. https://raw.githubusercontent.com/dotnet/platform-compat/master/docs/DE0005.md — *"SmtpClient doesn't support many modern protocols. It is compat-only"*; *"Use MailKit or other libraries."*
79. https://learn.microsoft.com/en-us/dotnet/api/system.net.mail.smtpclient.timeout?view=net-9.0 — *"The default value is 100,000 (100 seconds)"*; sync-only scope.
80. https://learn.microsoft.com/en-nz/dotnet/fundamentals/syslib-diagnostics/syslib0014 — confirms SYSLIB0014 covers WebRequest/WebClient, **not** SmtpClient.
81. https://raw.githubusercontent.com/jstedfast/MimeKit/master/MimeKit/FormatOptions.cs — MaxLineLength 78 (60–998), International false, HiddenHeaders, AllowMixedHeaderCharsets false, ParameterEncodingMethod RFC2231, EnsureNewLine false + byte-for-byte quote.
82. https://raw.githubusercontent.com/jstedfast/MimeKit/master/MimeKit/BodyBuilder.cs — `ToMessageBody()` remarks and structure algorithm.
83. https://raw.githubusercontent.com/jstedfast/MimeKit/master/MimeKit/MimeMessage.cs — MessageId auto-generation, Date-at-write-time quote, `Prepare()` docs.
84. https://raw.githubusercontent.com/jstedfast/MimeKit/master/MimeKit/MimePart.cs — `GetBestEncoding` and `Prepare` docs; encoding-selection logic.
85. https://raw.githubusercontent.com/jstedfast/MailKit/master/MailKit/Security/SecureSocketOptions.cs — **five TLS modes verbatim**.
86. https://raw.githubusercontent.com/jstedfast/MailKit/master/MailKit/MailTransport.cs — Send return *"The final free-form text response from the server"*; documented exceptions; internationalization NotSupportedException.
87. https://raw.githubusercontent.com/jstedfast/MailKit/master/MailKit/Net/Smtp/SmtpClient.cs — `GetMessageRecipients`, `GetMessageSender`, `OnRecipientNotAccepted`, capability gating, `NewLineFormat.Dos`/`EnsureNewLine`, `int timeout = 2 * 60 * 1000;`, class remarks on connection reuse. *Note: private `Prepare()` body truncated in every fetch.*
88. https://raw.githubusercontent.com/jstedfast/MailKit/master/MailKit/MailService.cs — Timeout docs; `CheckCertificateRevocation = true`; `ServerCertificateValidationCallback`.
89. https://raw.githubusercontent.com/jstedfast/MailKit/master/MailKit/ProtocolLogger.cs — **`RedactSecrets = true` default and `"********"` substitution**.
90. https://raw.githubusercontent.com/jstedfast/MailKit/master/MailKit/Security/SaslMechanism.cs — supported mechanism list and `-PLUS` ranking rule.
91. https://github.com/jstedfast/MailKit/blob/master/FAQ.md — `IProtocolLogger` mention. *Note: FAQ has no SMTP partial-failure entry; that content was sourced from issues instead.*
92. https://api.github.com/repos/jstedfast/MailKit/issues/309 — **verbatim body of the partial-recipient issue**.
93. https://api.github.com/search/issues?q=repo:jstedfast/MailKit+is:issue+recipient&sort=comments — #1126 (208 comments), #1748, #360, #309, #1499, #1408.
94. https://api.github.com/search/issues?q=repo:jstedfast/MailKit+is:issue+StatusCode+exception — **#1748 verbatim excerpt**; #1921 (closed invalid); #1875 (duplicate sends on retry).
95. https://mimekit.net/docs/html/T_MailKit_Net_Smtp_SmtpClient.htm — Connect/Send overload listing. *Note: frame-based generated docs render poorly; source used instead.*
96. https://mimekit.net/docs/html/P_MailKit_MailService_Timeout.htm — Timeout remarks. *Note: no default documented on this page; default taken from source.*
97. https://azuresearch-usnc.nuget.org/query?q=packageid:MimeKit — 4.17.0, 310,485,910 downloads.
98. https://azuresearch-usnc.nuget.org/query?q=packageid:MailKit — 4.17.0, 257,305,192 downloads.
99. https://azuresearch-usnc.nuget.org/query?q=packageid:FluentEmail.Core — 3.0.2, 14,941,469 downloads, version history.
100. https://azuresearch-usnc.nuget.org/query?q=packageid:FluentEmail.Smtp — 3.0.2, 9,490,314 downloads.
101. https://api.nuget.org/v3/registration5-semver1/fluentemail.core/index.json — **3.0.2 published 2022-03-17**.
102. https://api.nuget.org/v3/registration5-semver1/mimekit/index.json — latest catalog page 4.15.0–4.17.0. *Note: per-version publish dates not resolvable without following the page URL.*
103. https://github.com/lukencode/FluentEmail — README API, sender list, template renderers.
104. https://raw.githubusercontent.com/lukencode/FluentEmail/master/src/FluentEmail.Core/Models/SendResponse.cs — **`MessageId` / `IList<string> ErrorMessages` / `Successful => !ErrorMessages.Any()`**.
105. https://api.github.com/search/repositories?q=repo:jstedfast/MimeKit+repo:jstedfast/MailKit+repo:lukencode/FluentEmail — stars/issues/pushed_at.
106. https://api.github.com/repos/jstedfast/MimeKit/releases — empty array; MimeKit does not publish GitHub Releases.

### Access notes (general)
- **GitHub HTML** (`github.com/<org>/<repo>/issues…`) is disallowed by `robots.txt` for automated fetching. All issue data came from `api.github.com/search/issues`.
- **`api.github.com/repos/...`** returned HTTP 403 on most calls (unauthenticated rate limiting); a handful succeeded early. Where a verbatim issue body was needed and `/repos/` failed, the search API's body excerpts were used and are labelled as excerpts rather than full bodies.
- **`curl` from the sandbox** could not reach `api.github.com` or `crates.io` (proxy `CONNECT` 403); all HTTP retrieval went through the fetch tool.
- **Web search budget was exhausted** (200/200) before SendGrid SDK coverage; that gap is listed in §9.
- **docs.rs rendered-source pages** (`/src/<crate>/<file>.rs.html`) truncate long files; two lookups (mail-send's builder impl, MailKit's private `Prepare`) failed for this reason.
