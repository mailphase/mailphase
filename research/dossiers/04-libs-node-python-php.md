# 04 — Incumbent Library Landscape: Email Composition & SMTP Sending (Node.js/TypeScript, Python, PHP)

**Research date:** 2026-08-30 (all download/adoption statistics observed on this date unless a different date is stated inline).
**Method:** primary sources only — official documentation, upstream source files on `raw.githubusercontent.com`, package registry APIs (`api.npmjs.org`, `registry.npmjs.org`, `pypistats.org`, `packagist.org`), and upstream issue trackers.
**Conventions used throughout:**
- Text in quotation marks is copied verbatim from the cited source.
- `[VERIFIED-SOURCE]` = read from library source code.
- `[VERIFIED-DOC]` = read from official documentation.
- `[INFERENCE]` = my reasoning, not stated by the source.
- `[UNVERIFIED]` = could not confirm within this session; listed again in §9.

---

## 1. Executive framing

Three ecosystems, three fundamentally different postures toward the same problem.

**Node.js** has a single dominant incumbent — Nodemailer — that owns both composition and transport in one package, and whose design is a message-object-in / info-object-out pipeline. It is spectacularly widely deployed and spectacularly under-specified at its edges: the `info` result object is not a stable shape across transports, TypeScript types are a third-party artifact, and the error taxonomy is a flat string-code enum rather than a class hierarchy.

**Python** has a *stdlib* incumbent that is really two incumbents stacked: `email` (composition — itself split into a "modern" and a "legacy" API) and `smtplib` (transport). The stdlib is more correct than any third-party library on MIME structure and Unicode, and materially *less* safe than every third-party library on TLS: `smtplib` does not verify server certificates by default. Django sits on top of that stack and, as of Django 6.0, is in the middle of a generational migration from the legacy `email.mime.*` classes to the modern `email.message.EmailMessage` API — while simultaneously moving to deprecate `fail_silently`, the single most criticized part of its mail API.

**PHP** has a clean generational split. The language's built-in `mail()` is documented by PHP itself as dangerous and unsuitable. PHPMailer is the enormous legacy installed base with a correspondingly enormous CVE history and an ISO-8859-1 default charset that survives into 2026. Symfony Mailer + Symfony Mime is the modern replacement, is what Laravel is built on, has a genuinely good MIME model and a DSN-based transport abstraction, and is the only library in this survey with first-class async delivery baked into the framework (via Messenger).

---

## 2. The ten sharpest design observations

These are the load-bearing findings; each is expanded in the per-library sections.

### 2.1 Python's `smtplib` does not verify TLS certificates by default

This is the single most consequential default in the corpus. `SMTP.starttls()` and `SMTP_SSL.__init__` both fall back to `ssl._create_stdlib_context()` when `context is None`:

```python
if context is None:
    context = ssl._create_stdlib_context()
self.sock = context.wrap_socket(self.sock,
                                server_hostname=self._host)
```
— `Lib/smtplib.py` (CPython `main`) `[VERIFIED-SOURCE]`

And in `Lib/ssl.py`:

```python
def _create_unverified_context(protocol=None, *, cert_reqs=CERT_NONE,
                           check_hostname=False, purpose=Purpose.SERVER_AUTH,
                           ...):
    """Create a SSLContext object for Python stdlib modules

    All Python stdlib modules shall use this function to create SSLContext
    objects in order to keep common settings in one place. The configuration
    is less restrict than create_default_context()'s to increase backward
    compatibility.
    """
```
```python
# Backwards compatibility alias, even though it's not a public name.
_create_stdlib_context = _create_unverified_context
```
— `Lib/ssl.py` (CPython `main`) `[VERIFIED-SOURCE]`

So: `cert_reqs=CERT_NONE`, `check_hostname=False`. A `starttls()` call with no explicit context establishes an encrypted-but-unauthenticated channel — i.e. it is trivially MITM-able. Contrast with Node (`rejectUnauthorized` defaults to true via Node's TLS defaults), PHP streams (`verify_peer` and `verify_peer_name` both default `true`), and aiosmtplib (`validate_certs=True`). **Python is the outlier, and it is the outlier in the unsafe direction.** Django works around this by explicitly building `ssl.create_default_context()` in its SMTP backend `[VERIFIED-SOURCE]` — meaning framework users are safe and raw-`smtplib` users are not.

### 2.2 Python 3.13 tightened `create_default_context()` in a way that can break SMTP TLS

Per the `ssl` docs: "The default settings for this context include `VERIFY_X509_PARTIAL_CHAIN` and `VERIFY_X509_STRICT`." `[VERIFIED-DOC]` Anything that *does* opt into a default context (Django's backend, `aiosmtplib` with `validate_certs=True`) inherits stricter X.509 conformance checking on 3.13+. Mail servers with sloppy certificate chains that worked on 3.11 can start failing. `[INFERENCE]` on the practical breakage; the flag change itself is documented.

### 2.3 `parseaddr`/`getaddresses` silently returned wrong addresses for a decade (CVE-2023-27043), and the fix is a behavior change

Both functions now carry: "If *strict* is true, use a strict parser which rejects malformed inputs. **Changed in version 3.13:** Add *strict* optional parameter and reject malformed inputs by default." `[VERIFIED-DOC]` The failure mode of `parseaddr` remains: "Returns a tuple of that information, unless the parse fails, in which case a 2-tuple of `('', '')` is returned." `[VERIFIED-DOC]` — i.e. failure is signaled by an empty-string tuple, not an exception. Any code that fed `parseaddr` output straight into an allow-list check was exploitable, which is exactly what CVE-2023-27043 was. Red Hat published a dedicated mitigation article because distributions backported the strict behavior and broke applications. **Design lesson: address parsing must fail loudly, and the "did this parse?" signal must not be a sentinel value.**

### 2.4 Nodemailer's `info` result object is not one type — it varies per transport

This is the most important API-shape finding on the Node side. Four transports, four different result shapes, all typed as "info" by the docs `[VERIFIED-SOURCE]`:

| Transport | Fields actually populated |
|---|---|
| SMTP | `accepted`, `rejected`, `rejectedErrors` (only when non-empty), `ehlo`, `response`, plus `envelope` and `messageId` bolted on by `smtp-transport` |
| sendmail | `{ envelope, messageId, response: 'Messages queued for delivery' }` — **no `accepted`/`rejected` at all** |
| SES | `{ envelope, messageId, response: data.MessageId, raw }` — **no `accepted`/`rejected`** |
| stream/JSON | `{ envelope, messageId, message }` |

From `lib/smtp-connection/index.js` `_actionDATA`:
```javascript
const response = {
    accepted: this._envelope.accepted,
    rejected: this._envelope.rejected
};

if (this._ehloLines && this._ehloLines.length) {
    response.ehlo = this._ehloLines;
}

if (this._envelope.rejectedErrors.length) {
    response.rejectedErrors = this._envelope.rejectedErrors;
}
```
From `lib/sendmail-transport/index.js`:
```javascript
return done(null, {
    envelope,
    messageId,
    response: 'Messages queued for delivery'
});
```
Also: **`pending` does not exist anywhere in `lib/smtp-connection/index.js` on `master`.** I searched the file explicitly. `_setEnvelope` initializes only:
```javascript
this._envelope.rcptQueue = [].concat(this._envelope.to || []);
this._envelope.rejected = [];
this._envelope.rejectedErrors = [];
this._envelope.accepted = [];
```
`[VERIFIED-SOURCE]` Historical Nodemailer documentation described a `pending` array for LMTP servers; it is not produced by the current SMTP path. `[UNVERIFIED]` whether it was removed or only ever existed in docs — I could not locate a changelog entry (web-search budget exhausted).

### 2.5 Partial recipient acceptance is modeled correctly in exactly two places, and thrown away everywhere else

The SMTP protocol accepts or rejects recipients *individually* at RCPT TO. Three postures exist in the corpus:

**Modeled as a first-class return value (correct):** Python `smtplib.sendmail()` — "This method will return normally if the mail is accepted for at least one recipient... If this method does not raise an exception, it returns a dictionary, with one entry for each recipient that was refused. Each entry contains a tuple of the SMTP error code and the accompanying error message sent by the server." `[VERIFIED-DOC]` `aiosmtplib` mirrors this exactly with a typed `tuple[dict[str, SMTPResponse], str]` `[VERIFIED-DOC]`.

**Modeled as arrays on a success object (usable but easy to ignore):** Nodemailer's `accepted`/`rejected`/`rejectedErrors`. The all-rejected case becomes an error instead:
```javascript
} else {
    err = this._formatError(
        "Can't send mail - all recipients were rejected",
        'EENVELOPE', str, 'RCPT TO'
    );
    err.rejected = this._envelope.rejected;
    err.rejectedErrors = this._envelope.rejectedErrors;
    return callback(err);
}
```
`[VERIFIED-SOURCE]` So the caller must handle partial rejection on the *success* path and total rejection on the *error* path — two code paths for one concept.

**Erased entirely:** Django (`send()` returns `1` or `0`; `send_messages()` returns a count), Symfony Mailer (`send()` returns `?SentMessage` or throws `TransportException`), Laravel (inherits Symfony), PHPMailer (`send()` returns `bool`). In all four, "3 of 5 recipients bounced at RCPT TO" is indistinguishable from full success. Django's docs are explicit that `send_mail()` "will be the number of successfully delivered *messages* (which can be `0` or `1` since it can only send one message)" `[VERIFIED-DOC]` — messages, not recipients.

### 2.6 Django is mid-migration off the legacy Python email API *and* deprecating `fail_silently`

Django 6.0 release notes: "Email handling in Django now uses Python's modern email API... It replaces use of Python's older legacy (`Compat32`) API, which relied on lower-level MIME classes (from `email.mime`)... Notably, the return type of the `EmailMessage.message()` method is now an instance of Python's `email.message.EmailMessage`." `[VERIFIED-DOC]` Deprecated in the same release: `SafeMIMEText`, `SafeMIMEMultipart`, `forbid_multi_line_headers()`, `sanitize_address()`, and `BadHeaderError` — "Python's modern email raises a `ValueError` for email headers containing prohibited characters." `[VERIFIED-DOC]` The source confirms the deprecation shims are in place with `RemovedInDjango70Warning` `[VERIFIED-SOURCE]`.

Separately, a Django forum thread running 2026-02-24 → 2026-03-12 concludes with a plan to **deprecate `fail_silently` entirely** across `send_mail()`, `send_mass_mail()`, `EmailMessage.send()`, `mail_admins()` and `mail_managers()`, because it blocks the `EMAIL_PROVIDERS` feature (DEP 0018). The criticisms recorded there: the SMTP backend ignores "only `smtplib.SMTPException` (plus `OSError`, but only during connection setup and SSL handshaking)"; third-party backends interpret it inconsistently; configuration errors raised in `EmailBackend.__init__()` are never caught while send-time failures are; and the parameter is "a language feature (try/except) as an argument" with "worse readability and hidden behavior." `[VERIFIED-DOC]` **This is the strongest available evidence that a boolean "swallow errors" flag is the wrong primitive.**

### 2.7 Deterministic serialization is accidental, not designed — and the three ecosystems differ sharply

| Library | Boundary generation | Injectable? | Message-ID | Injectable? |
|---|---|---|---|---|
| Nodemailer | `this.baseBoundary = options.baseBoundary \|\| crypto.randomBytes(8).toString('hex')`; boundary = `boundaryPrefix + '-' + baseBoundary + '-Part_' + nodeId` | **Yes** — `baseBoundary` + `boundaryPrefix` are documented message fields | `crypto.randomBytes` composite | Yes, via the `messageId` message field |
| Python `email` | `token = random.randrange(sys.maxsize)`; `boundary = ('=' * 15) + (_fmt % token) + '=='` | **Yes, but only globally** — via `random.seed()`, using the non-cryptographic global `random` module | `email.utils.make_msgid(idstring, domain)` | Yes — callers set the header |
| Symfony Mime | `return $this->boundary ??= strtr(base64_encode(random_bytes(6)), '+/', '-_');` — `private`, no setter | **No** | `bin2hex(random_bytes(16)).strstr($sender->getAddress(), '@')` | Yes — `Message-ID` header is only added `if (!$headers->has('Message-ID'))` |
| PHPMailer | `[UNVERIFIED]` — not read | — | `$MessageID` public property: "If empty, a unique id will be generated." | **Yes** |

`[VERIFIED-SOURCE]` for all cells except the PHPMailer boundary row. Two observations: (a) Nodemailer is the only library that *deliberately* exposes a boundary seed as part of its public message API; (b) Python's use of the global `random` module for MIME boundaries means boundary values are predictable if any code in the process seeds `random` — a curiosity rather than a vulnerability (boundaries are not a security control), but it also means "byte-identical output for byte-identical input" is achievable in Python only by a global monkey-patch. Symfony Mime offers no seam at all, so golden-file testing of a Symfony-generated MIME tree requires post-hoc boundary normalization.

### 2.8 The Bcc envelope/header split is handled correctly everywhere, but by four different mechanisms

- **Python `smtplib.send_message()`**: "`send_message` does not transmit any *Bcc* or *Resent-Bcc* headers that may appear in *msg*." Implementation: `msg_copy = copy.copy(msg)` then `del msg_copy['Bcc']` and `del msg_copy['Resent-Bcc']` `[VERIFIED-SOURCE]`. Recipients are gathered from the headers *before* deletion.
- **Django**: `recipients()` returns `[email for email in (self.to + self.cc + self.bcc) if email]` with the docstring "Return a list of all recipients of the email (includes direct addressees as well as Cc and Bcc entries)." Bcc never becomes a header — the source raises `ValueError` if `Bcc` appears in `extra_headers` `[VERIFIED-SOURCE]`.
- **Nodemailer**: envelope is derived from `from`/`to`/`cc`/`bcc`, and Nodemailer "merges **all** recipients from `to`, `cc`, and `bcc` into that single `to` array" for RCPT TO `[VERIFIED-DOC]`.
- **Symfony Mime**: `Envelope::create($message)` derives recipients from the message; `ensureValidity()` enforces "An email must have a 'To', 'Cc', or 'Bcc' header" `[VERIFIED-SOURCE]`.

Nobody gets this wrong. The interesting part is that **only `smtplib` documents it as an explicit behavioral contract** — the others make it an implementation detail, which means a caller who hand-builds a `RawMessage`/`raw` payload can reintroduce the bug.

### 2.9 Symfony's SMTP transport has a 100-second ping threshold and a 100-message restart threshold — and this was a real production bug

```php
private bool $started = false;
private int $restartThreshold = 100;
private int $restartThresholdSleep = 0;
private int $pingThreshold = 100;
private float $lastMessageTime = 0;
```
— `Transport/Smtp/SmtpTransport.php` `[VERIFIED-SOURCE]`

Symfony issue #36301 (opened 2020-04-01, closed) reports exactly the failure this default produces in long-running Messenger consumers: idle SMTP connections killed by the server (Amazon SES SMTP closes at roughly 10 s idle per the reporter), producing `Expected response code "250" but got code "451", with message "451 4.4.2 Timeout waiting for data from client."` followed by `"Unable to write bytes on the wire."` The suggested fix was to lower `pingThreshold` to 10 `[VERIFIED-DOC]`. **A connection-reuse design whose liveness check is slower than the peer's idle timeout is not a connection-reuse design; it is a latent outage.**

Symfony issue #40414 (opened 2021-03-08, closed) is the companion complaint: `TransportException` reports "Expected response code "250" but got an empty response." while the server actually said `421 4.7.0 Try again later, closing connection. (EHLO)`. **The real SMTP response is lost.** `[VERIFIED-DOC]` `TransportException` does carry a `getDebug(): string` and `appendDebug(string)` `[VERIFIED-SOURCE]`, but debug text is not a structured error code.

### 2.10 PHPMailer still defaults to ISO-8859-1, in 2026, at 112.6M installs

```php
/**
 * The character set of the message.
 *
 * @var string
 */
public $CharSet = self::CHARSET_ISO88591;
```
```php
/**
 * The message encoding.
 * Options: "8bit", "7bit", "binary", "base64", and "quoted-printable".
 *
 * @var string
 */
public $Encoding = self::ENCODING_8BIT;
```
— `src/PHPMailer.php` on `master` (v7.x line) `[VERIFIED-SOURCE]`

The v7.0.0 changelog records exactly one BC break — "Specifically, `lang()`, `setLanguage()`, and `$language` are now static" `[VERIFIED-DOC]` — so the charset default was *not* modernized in the major version bump. Every PHPMailer user who does not explicitly set `$mail->CharSet = 'UTF-8'` is emitting Latin-1-declared bodies. Combined with `$Encoding = 8bit` (which requires an 8BITMIME-capable path end-to-end), this is a mojibake generator that ships to 112.6 million installs.

---

## 3. Node.js / TypeScript

### 3.1 Nodemailer — the incumbent

**Adoption (observed 2026-08-30):** 22,281,685 npm downloads for the week 2026-08-22 → 2026-08-28 (`api.npmjs.org`). GitHub: ~17.6k stars, ~1.4k forks, **1 open issue**, ~202 watchers. Latest release on the GitHub releases page: v9.0.1 (2026-06-17); `registry.npmjs.org/nodemailer/latest` reports **9.0.5**. License: `MIT-0` ("MIT No Attribution license"). `engines.node: ">=6.0.0"`. `[VERIFIED-SOURCE / VERIFIED-DOC]`

*One open issue against 17.6k stars is itself a maintenance signal.* `[INFERENCE]` It reflects a maintainer who closes issues aggressively rather than a codebase without problems; the practical consequence for an evaluator is that the issue tracker is not a usable source of known-defect information for this project.

**Message model.** A single plain JavaScript object passed to `sendMail()`. Documented fields: `from, to, cc, bcc, sender, replyTo, inReplyTo, references, subject, text, html, watchHtml, amp, icalEvent, alternatives, attachments, envelope, messageId, date, list, encoding, textEncoding, disableFileAccess, disableUrlAccess, priority, headers, raw, attachDataUrls, boundaryPrefix, baseBoundary, newline, xMailer, dkim, normalizeHeaderKey, requireTLSExtensionEnabled, dsn`. `[VERIFIED-DOC]`

Notable documented semantics:
- `sender`: applies when "the actual sender differs from the address in the From field (for example, when sending on behalf of someone else). In most cases, you should use from instead."
- `messageId`: "If not provided, Nodemailer generates a random unique identifier automatically."
- `date`: "If not provided, the current date and time (in UTC) is used."
- `envelope`: "A custom SMTP envelope, if the automatically generated envelope is not suitable."
- `textEncoding`: "By default, Nodemailer automatically chooses the best option: quoted-printable for content with mostly ASCII characters, and base64 otherwise." And: "Plain 7-bit ASCII content without overly long lines is still sent unencoded as 7bit."

**MIME structure control.** Implicit. The caller supplies `text` + `html` + `alternatives` + `attachments` and Nodemailer's `mail-composer` derives the `mixed`/`related`/`alternative` tree. There is no public API for hand-assembling the tree short of `raw` (a fully pre-built MIME string) or per-attachment `raw` ("A complete, pre-built MIME node including all headers. When specified, this overrides all other attachment properties."). `[VERIFIED-DOC]` `[INFERENCE]` This is the correct trade for 95% of senders and a hard wall for the remaining 5%.

**Attachments and streaming.** Fields: `filename` ("Unicode characters are supported"), `content` ("Can be a string, a Buffer, or a Node.js readable stream"), `path` ("A file path, URL, or data URI. File paths are streamed from disk and HTTP(S) URLs are streamed"), `href`, `httpHeaders`, `contentType` ("If not specified, Nodemailer will attempt to detect it"), `contentDisposition` ("Defaults to `'attachment'`, with exceptions for message/* types and images with a cid"), `cid`, `encoding`, `headers`, `raw`. Guidance: "For large files, prefer using `path`, `href`, or a readable stream for the `content` property." `[VERIFIED-DOC]` The `/message/attachments/` page does not document `disableFileAccess`/`disableUrlAccess`, though both are listed as message fields — a documentation gap around what is effectively an SSRF/LFI control. `[VERIFIED-DOC]` on the omission.

**Envelope vs headers.** Documented and correct. `envelope.from` → `MAIL FROM` ("return path for bounces"); `envelope.to` → `RCPT TO`; `cc`/`bcc` given to `envelope` are "merged into to list". `info.envelope` reflects "what was actually sent, with `from` as a string and `to` as an array." `[VERIFIED-DOC]`

**Transport config, TLS, timeouts.** `host` default `"localhost"`; `port` "Defaults to `587` or `465` if `secure: true`"; `secure` default `false` with "auto-`true` for port 465"; `requireTLS` default `false`; `ignoreTLS` default `false`; `tls` options are "passed directly to Node.js `TLSSocket`", with `tls.rejectUnauthorized: false` documented as the way "to accept self-signed certificates" — i.e. verification is on by default via Node's TLS defaults. `[VERIFIED-DOC]`

Timeout defaults, confirmed against source constants in `lib/smtp-connection/index.js`:
```javascript
const CONNECTION_TIMEOUT = 2 * 60 * 1000;
const SOCKET_TIMEOUT = 10 * 60 * 1000;
const GREETING_TIMEOUT = 30 * 1000;
const DNS_TIMEOUT = 30 * 1000;
```
`[VERIFIED-SOURCE]` — matching the documented `connectionTimeout: 120000`, `socketTimeout: 600000`, `greetingTimeout: 30000`, `dnsTimeout: 30000`. A 10-minute socket timeout is very long for a request-scoped send. `[INFERENCE]`

**Pooling.** `pool: true` opt-in. `maxConnections` default `5`; `maxMessages` default `100` ("How many messages to send on a single connection before closing and reopening it"); `rateDelta` default `1000` ms; `rateLimit` default `0` (disabled). `isIdle()` "Returns `true` when the transporter has capacity to accept more messages." `close()` "Closes all idle connections immediately. Connections that are currently sending a message are closed once that message finishes." Events: `idle` (regained capacity) and `clear` (last open connection closed while idle). `[VERIFIED-DOC]`

**AUTH / OAuth2.** `auth.type: 'OAuth2'` supports both 3LO (`clientId`, `clientSecret`, `refreshToken`, optional `accessToken`, `expires`, `accessUrl`, `timeout`, `customHeaders`, `customParams`) and 2LO service accounts (`serviceClient`, `privateKey`, `scope` defaulting to `'https://mail.google.com/'`). On refresh Nodemailer "emits a `token` event. You can listen for this event to persist the new token for future use." `[VERIFIED-DOC]` This is a good design — the library refreshes but delegates persistence.

**Error taxonomy.** A flat string enum on `err.code`, not a class hierarchy: `ECONNECTION, ETIMEDOUT, EDNS, ESOCKET, ETLS, EREQUIRETLS, EAUTH, ENOAUTH, EOAUTH2, EENVELOPE, EMESSAGE, ESTREAM, EPROTOCOL, EMAXLIMIT, ECONFIG, EPROXY, EFILEACCESS, EURLACCESS, EFETCH, ESENDMAIL, ESES`. Error properties: `message`, `code`, `command` ("The SMTP command that was being executed"), `response` ("The raw response string from the SMTP server, if available"), `responseCode`, plus `rejected` and `rejectedErrors` attached to `EENVELOPE` errors. `[VERIFIED-DOC]` `[INFERENCE]` A string enum means no `instanceof` narrowing in TypeScript and no structured subtyping (e.g. "is this retryable?").

**Retry.** None built in. `[VERIFIED-DOC]` by absence across the documentation set.

**Observability and credential leakage.** `logger: true` for console logging or "a Bunyan-compatible logger instance"; `debug: true` "logs the raw SMTP protocol traffic." `[VERIFIED-DOC]` **Raw SMTP traffic includes the AUTH exchange.** `[INFERENCE]` Base64-encoded `AUTH PLAIN`/`AUTH LOGIN` credentials will land in whatever sink the logger writes to. I found no documentation of redaction. `[UNVERIFIED]` whether current Nodemailer masks AUTH lines in debug output.

**DKIM.** Transport- or message-level. Options: `domainName`, `keySelector`, `privateKey`, `keys` (array, "for signing with multiple keys (useful for key rotation or signing for multiple subdomains)"), `hashAlgo` (default `'sha256'`), `headerFieldNames`, `skipFields`, `cacheDir` (default `false`), `cacheTreshold` (default `2097152` — note the upstream typo in the option name). For "very large messages, you can optionally enable disk caching so that only the first *cacheTreshold* bytes are stored in RAM." `[VERIFIED-DOC]`

**Transports.** SMTP, pooled SMTP, sendmail, SES (AWS SDK v3), stream, JSON. Sendmail documented default `path: '/usr/sbin/sendmail'`; **the source on `master` initializes `this.path = 'sendmail'`** and builds args as `['-i'].concat(envelope.from ? ['-f', envelope.from] : []).concat(envelope.to)` `[VERIFIED-SOURCE]` — a doc/source discrepancy worth flagging. Exit code 127 produces a "Sendmail command not found" message; all child-process failures get `err.code = errors.ESENDMAIL`. SES uses `new this.ses.SendEmailCommand(sesMessage)` (SDK v3, *not* `SendRawEmailCommand`) and tags unlabeled errors with `errors.ESES` `[VERIFIED-SOURCE]`.

**TypeScript.** The README is unambiguous: "Nodemailer has official support for Node.js only. For anything related to TypeScript, you need to directly contact the authors of the **type definitions**" found in `@types/nodemailer`. `[VERIFIED-DOC]` `registry.npmjs.org/nodemailer/latest` shows no `types`/`typings` field `[VERIFIED-SOURCE]`. **`@types/nodemailer` pulled 10,754,346 downloads in the week 2026-08-22 → 2026-08-28 against nodemailer's 22,281,685 — roughly 48% of installs also install community-maintained types.** That ratio is the clearest available quantification of the TS gap in the incumbent.

**Testing.** Ethereal is the sanctioned path: `createTestAccount()` generates "temporary credentials"; `getTestMessageUrl(info)` gives "a direct link to view the message in your browser"; messages "are captured and displayed in a web interface, but they are **never delivered** to real recipients." Caveats: "reasonable rate limits for development" (unquantified), and "each new process run generates a new account" though within one process repeated calls "return the same cached account by default." `[VERIFIED-DOC]` For hermetic tests, the JSON and stream transports are the offline options. Third-party `nodemailer-mock` (doublesharp/nodemailer-mock, MIT, ~27 stars, ~16 forks, 33,525 weekly downloads) provides `mock.getSentMail()`, `mock.reset()`, `mock.setShouldFailOnce()`, `mock.setShouldFail()`, `mock.setShouldFailCheck()`, `mock.setMockedVerify()`, `mock.scheduleIsIdle()`, with documented Jest/Mocha/Vitest/node:test integration. `[VERIFIED-DOC]` **27 stars for the de facto mocking library of a 22M-downloads/week package is a gap.** `[INFERENCE]`

**Template integration.** None built in. Third-party plugins only.

### 3.2 emailjs

`registry.npmjs.org/emailjs/latest`: version **5.0.3**, MIT, `"type": "module"` (pure ESM), `engines.node: ">=18"`, no runtime `dependencies` field `[VERIFIED-SOURCE]`. GitHub ~2.2k stars. 48,525 downloads for the week 2026-08-22 → 2026-08-28 — roughly **0.2%** of Nodemailer's volume.

API: `SMTPClient#send(message, callback)` and `SMTPClient#sendAsync(message)`; a `Message` class for "RFC2822-compliant email objects"; SSL/TLS support; AUTH `PLAIN`, `LOGIN`, `CRAM-MD5`, `XOAUTH2`; "first-class TypeScript support" and "fully typed" `[VERIFIED-DOC]`. The relevant contrast with Nodemailer is: **native TS types, zero dependencies, pure ESM — and a 400× adoption deficit.** Its ESM-only posture is a real adoption barrier for CommonJS codebases. `[INFERENCE]`

### 3.3 @sendgrid/mail

4,556,443 downloads for the week 2026-08-17 → 2026-08-23. Provider SDK, not a composition library: `sgMail.setApiKey(process.env.SENDGRID_API_KEY)` then `sgMail.send(msg)` returning a promise; errors expose `error.response.body` "containing detailed error information for debugging." `[VERIFIED-DOC]` "Maintained and funded by SendGrid, Inc." and "guided and supported by the SendGrid Developer Experience Team." `[VERIFIED-DOC]` I could not confirm the `[response, body]` tuple return shape or `sendMultiple()`/`personalizations` documentation from the README fetched — the GitHub tree URL is robots-disallowed. `[UNVERIFIED]`

### 3.4 resend (resend-node)

9,994,996 downloads for the week 2026-08-17 → 2026-08-23 — the second-highest Node figure in this survey after Nodemailer, and it has grown into that position recently. `[INFERENCE]` on the growth trajectory.

The HTTP API it wraps: `from` ("To include a friendly name, pass the sender as `Name <email@example.com>`"), `to` ("For multiple addresses, send as an array of strings. **Max 50**"), `subject`, `bcc`, `cc`, `scheduled_at` ("in natural language or ISO 8601 format"), `reply_to`, `html`, `text` ("auto-generated from HTML if omitted"), `react` ("React component for message (Node.js SDK only)"), `headers`, `attachments` ("max 40MB per email, after Base64 encoding", each with `content`/`filename`/`path`/`content_type`/`content_id`), `tags`, `template`. Response: `{ "id": "email-uuid" }`. An `Idempotency-Key` header is supported: "Should be unique per API request. Idempotency keys expire after 24 hours. Maximum length of 256 characters." `[VERIFIED-DOC]`

**Design contrast worth recording:** Resend returns a single opaque `id` and nothing about per-recipient acceptance; the envelope/header distinction is not expressible; and it offers first-class *idempotency*, which no SMTP library in this survey does. `[INFERENCE]`

### 3.5 mailparser (for contrast)

5,262,190 downloads for the week 2026-08-22 → 2026-08-28. GitHub ~1.7k stars, MIT, latest v3.9.12 (2026-06-25). Two APIs: `simpleParser` and the streaming `MailParser`, "enabling efficient parsing of large messages (100MB+) with minimal overhead." Parsed shape: headers as a `Map`; address fields exposing `.value`, `.text`, `.html`; `subject`, `date`, `messageId`, `inReplyTo`, `references`, `html`, `textAsHtml`, `text`; attachments with `content`, `contentType`, `cid`, `related`. `[VERIFIED-DOC]`

**Maintenance status is the finding:** "This module is in maintenance mode. It will continue to receive security updates and critical bug fixes, but no new features or feature changes will be added." The maintainers recommend PostalMime "as an alternative that works in both Node.js and browser environments." `[VERIFIED-DOC]` The same author maintains both mailparser and Nodemailer; the willingness to declare mailparser frozen and point elsewhere is a useful read on maintainer bandwidth. `[INFERENCE]`

Structural note for a composition product: mailparser's `headers` Map + typed address objects + `textAsHtml` is a *richer* read model than any of the composition libraries offer as a write model. Round-tripping compose → parse → compare is the natural conformance test, and mailparser is the only mature Node tool for the parse half.

### 3.6 react-email / @react-email/render

GitHub ~19.6k stars, ~1.1k forks, 3 open issues, MIT. npm: `react-email` 3,909,176 (week of 2026-08-22 → 2026-08-28); `@react-email/render` **10,559,791** (week of 2026-08-03 → 2026-08-09). The render package outpaces the CLI package by ~2.7× because it is a transitive dependency of the component set. `[INFERENCE]`

"A collection of high-quality, unstyled components for creating beautiful emails using React and TypeScript." 18+ components (`Html, Head, Button, Container, CodeBlock, Column, Row, Font, Heading, Divider, Image, Link, Markdown, Preview, Section, Tailwind, Paragraph, Body`). `@react-email/render` supports `pretty` and `plainText` options. Documented integrations: Resend, Nodemailer, SendGrid, MailerSend, Mailgun, Postmark, AWS SES, Azure Communication Email, Plunk, Scaleway. `[VERIFIED-DOC]`

**Positioning:** react-email produces an HTML *string*. It is upstream of every library in this survey and competes with none of them. The `plainText` option is the only place it touches the multipart/alternative problem.

### 3.7 MJML

GitHub ~18.2k stars, ~995 forks, ~49 open issues, MIT. `registry.npmjs.org/mjml/latest`: **5.4.0**. npm weekly: 2,021,476 (2026-08-22 → 2026-08-28), with version-level downloads showing 5.4.0 (498,458) and 4.18.0 (493,052) nearly tied — i.e. **a live 4.x → 5.x migration in progress.** GitHub releases page shows v5.3.0 (27 May), v5.2.2 (19 May), v5.2.1 (12 May), with v5.3.0 described as resolving "numerous production security vulnerabilities." `[VERIFIED-SOURCE / VERIFIED-DOC]`

"A markup language created by Mailjet and designed to reduce the pain of coding a responsive email." `mjml2html` returns `{ html, errors }`; `validationLevel` accepts `strict`, `soft`, `skip`; CLI is `mjml input.mjml -o output.html` with `-w` watch mode. **"MJML itself does not send emails—it strictly compiles markup to HTML."** `[VERIFIED-DOC]`

The `{ html, errors }` return is worth noting as a design precedent: MJML makes *compilation* a partial-success operation with a structured error list, which is exactly the shape the SMTP libraries decline to use for *delivery*. `[INFERENCE]`

### 3.8 mimetext

GitHub ~120 stars, ~13 open issues, latest v3.0.28 (2026-01-28), TypeScript-first. npm: **1,812,530** weekly (2026-08-22 → 2026-08-28), independently re-verified. The 15,000:1 downloads-to-stars ratio indicates it is consumed as a transitive dependency or in serverless contexts where nobody visits the repo. `[INFERENCE]`

"RFC-5322 compliant, fully typed and documented email message generator for javascript runtimes." Runtimes: Node.js, browser ("~50kb IIFE bundle including polyfills"), Google Apps Script. API: `createMimeMessage()` → `setSender()`, `setRecipient()`, `setRecipients()` (To/Cc/Bcc variants), `setSubject()`, `addMessage()`, `addAttachment()`, `asRaw()`, `asEncoded()` (base64-websafe), plus `setBoundaries()` and `setHeader()`, and `getRecipients()`/`getSender()`. `[VERIFIED-DOC]`

**`setBoundaries()` is a first-class public API.** mimetext is the only Node library in this survey that treats deterministic boundary control as a named method rather than an undocumented option. Its niche — compose-only, no transport, works where Node's `net` module doesn't (Workers, Apps Script, browser) — is precisely the gap Nodemailer leaves.

---

## 4. Python

### 4.1 `smtplib` (stdlib) — transport

**Constructor:** `class smtplib.SMTP(host='', port=0, local_hostname=None, [timeout,] source_address=None)`. Timeout: "The optional *timeout* parameter specifies a timeout in seconds for blocking operations like the connection attempt (if not specified, **the global default timeout setting will be used**). If the timeout expires, `TimeoutError` is raised." `[VERIFIED-DOC]` Source: `timeout=socket._GLOBAL_DEFAULT_TIMEOUT` `[VERIFIED-SOURCE]`.

**This is a genuinely dangerous default.** Python's global default socket timeout is `None` (blocking forever) unless the process has called `socket.setdefaulttimeout()`. So the out-of-the-box behavior of `smtplib.SMTP('mail.example.com')` is *no timeout at all*, and setting one requires either an explicit argument on every call site or a process-global mutation. Compare: Nodemailer 120 s connection / 30 s greeting; aiosmtplib 60 s; Symfony inherits PHP's `default_socket_timeout` (60 s); PHPMailer 300 s. `[INFERENCE]` on the danger; the `None` global default is standard Python.

**`SMTP_SSL`:** "An `SMTP_SSL` instance behaves exactly the same as instances of `SMTP`... If *port* is zero, the standard SMTP-over-SSL port (465) is used." `[VERIFIED-DOC]`

**`starttls(*, context=None)`:** "Optional *context* parameter is an `ssl.SSLContext` object; This is an alternative to using a keyfile and a certfile and if specified both *keyfile* and *certfile* should be `None`." "**Changed in version 3.12:** The deprecated *keyfile* and *certfile* parameters have been removed." "**Changed in version 3.4:** The method now supports hostname check with `ssl.SSLContext.check_hostname` and *Server Name Indicator*." `[VERIFIED-DOC]` — note that 3.4 added *support* for hostname checking; it did not make it the default. See §2.1.

**`sendmail()` vs `send_message()`.** `sendmail()` is the byte-level primitive; `send_message()` is the `Message`-aware wrapper and the one to use. Documented `send_message()` behaviors: it "does not transmit any *Bcc* or *Resent-Bcc* headers"; it prefers `Sender` over `From` for the envelope ("Prefer the sender field per RFC 5322 section 3.6.2" in source `[VERIFIED-SOURCE]`); and on non-ASCII addresses, "If any of the addresses in *from_addr* and *to_addrs* contain non-ASCII characters and the server does not advertise `SMTPUTF8` support, an `SMTPNotSupportedError` is raised. Otherwise the `Message` is serialized with a clone of its `policy` with the `utf8` attribute set to `True`, and `SMTPUTF8` and `BODY=8BITMIME` are added to *mail_options*." `[VERIFIED-DOC]`

**`smtplib` is the only library in this entire survey with correct, automatic, documented SMTPUTF8 negotiation.** Nodemailer, Symfony, PHPMailer, Django and Laravel all either punycode the domain (Django explicitly: `domain = punycode(domain)` `[VERIFIED-SOURCE]`) or leave the caller to deal with it.

**Exception taxonomy** (a real class hierarchy, unlike Nodemailer's string codes): `SMTPException` ("Subclass of `OSError`"), `SMTPServerDisconnected`, `SMTPResponseException` ("Base class for all exceptions that include an SMTP error code"), `SMTPSenderRefused` ("Sender address refused"), `SMTPRecipientsRefused` ("All recipient addresses refused" — with a `recipients` attribute that is "A dictionary of exactly the same sort as returned by `SMTP.sendmail()`"), `SMTPDataError`, `SMTPConnectError`, `SMTPHeloError`, `SMTPAuthenticationError`, `SMTPNotSupportedError`. `[VERIFIED-DOC]`

Note the asymmetry: `SMTPSenderRefused` "sets 'sender' to the string that the SMTP server refused" while `SMTPRecipientsRefused` carries the full per-recipient dict. Sender rejection is scalar; recipient rejection is a map. This is the right modeling and it is rare.

**Debug output:** `set_debuglevel(level)` — "A value of 1 or `True`... results in debug messages for connection and for all messages sent to and received from the server. A value of 2... results in these messages being timestamped." `[VERIFIED-DOC]` **"All messages sent to and received from the server" includes the AUTH command line.** `[INFERENCE]` No redaction is documented.

**Retry, pooling, async:** none. `smtplib` is a single blocking connection object.

### 4.2 `email.message.EmailMessage` (modern) vs `email.mime.*` (legacy)

CPython's own framing is blunt. The modern docs say: "The `EmailMessage` class is the recommended modern API. Docs for the legacy message class have been moved to *email.message.Message: Representing an email message using the compat32 API*." And critically: "The `EmailMessage` class requires a policy that provides a `content_manager` attribute... The legacy `compat32` policy does not support these methods and should not be used with `EmailMessage`." `[VERIFIED-DOC]`

**The compat32 trap, stated exactly:** from `email.policy`, "This concrete `Policy` is the backward compatibility policy. It replicates the behavior of the email package in Python 3.2. The `policy` module also defines an instance of this class, `compat32`, that is **used as the default policy**. Thus **the default behavior of the email package is to maintain compatibility with Python 3.2**." `[VERIFIED-DOC]`

So: `EmailMessage()` defaults to `policy.default`, but `email.message_from_string()`, `email.parser.*`, and `email.mime.*` all default to `compat32`. A codebase that mixes construction and parsing gets two different object models with two different header types, silently. **This is the highest-friction API seam in the Python stack.** `[INFERENCE]`

**Second trap, inside the modern API:** `policy.default` is *not* RFC-correct on line endings. "If *policy* is not set, use the `default` policy, which follows the rules of the email RFCs **except for line endings** (instead of the RFC mandated `\r\n`, it uses the Python standard `\n` line endings)." `[VERIFIED-DOC]` `policy.SMTP` is "Like `default`, but with `linesep` set to `\r\n`, which is RFC compliant." So `msg.as_bytes()` on a default-policy message produces LF-terminated output that is *not* a valid on-the-wire SMTP payload. `smtplib.send_message()` papers over this by re-generating with its own `BytesGenerator` `[VERIFIED-SOURCE]`, but anyone who serializes for storage, signing (DKIM!), or a provider HTTP API gets LF. **DKIM signatures computed over LF-normalized bodies and then transmitted as CRLF will fail verification.** `[INFERENCE]`

**Structure API (the best in the survey).** `set_content()`, `add_alternative()`, `add_related()`, `add_attachment()` with documented promotion rules: `add_alternative` on a non-multipart or `multipart/related` calls `make_alternative()` first, "If the message is any other type of `multipart`, raise a `TypeError`"; `add_related` "If the added part has no *Content-Disposition* header, add one with the value `inline`"; `add_attachment` "If the message is a non-`multipart`, `multipart/related`, or `multipart/alternative`, call `make_mixed()`... If the added part has no *Content-Disposition* header, add one with the value `attachment`." Plus `make_mixed(boundary=None)`, `make_related(boundary=None)`, `make_alternative(boundary=None)` — **note the explicit `boundary` parameter**, another determinism seam. Read side: `get_body(preferencelist=('related', 'html', 'plain'))` and `iter_attachments()`. `[VERIFIED-DOC]`

This is a genuinely well-designed model: the tree is built by *intent* (alternative / related / attachment) and the library maintains the correct MIME nesting automatically, while still allowing hand-nesting. Nothing in Node or PHP matches it for combined ergonomics and control.

**Policy knobs:** `max_line_length` ("Default is 78, per RFC 5322"), `linesep` ("The default is `\n`"), `cte_type` (`7bit`/`8bit`), `refold_source` (`none`/`long`/`all`, "The default is `long`"), `utf8` ("If `False`, follow RFC 5322... encoding them as 'encoded words'. If `True`, follow RFC 6532 and use `utf-8` encoding for headers", default `False`), `message_factory`. Prebuilt: `default`, `SMTP`, `SMTPUTF8` ("The same as `SMTP` except that `utf8` is `True`... Should only be used for SMTP transmission if the sender or recipient addresses have non-ASCII characters"), `HTTP`, `strict` ("The same as `default` except that `raise_on_defect` is set to `True`"). `[VERIFIED-DOC]`

**Determinism:** `email/generator.py`:
```python
@classmethod
def _make_boundary(cls, text=None):
    # Craft a random boundary.  If text is given, ensure that the chosen
    # boundary doesn't appear in the text.
    token = random.randrange(sys.maxsize)
    boundary = ('=' * 15) + (_fmt % token) + '=='
    ...
```
`[VERIFIED-SOURCE]` — global `random`, seedable, plus the collision-avoidance loop. `Generator.__init__(self, outfp, mangle_from_=None, maxheaderlen=None, *, policy=None)` and `flatten(self, msg, unixfrom=False, linesep=None)` `[VERIFIED-SOURCE]`.

### 4.3 `email.utils`

`parseaddr(address, *, strict=True)` — "Returns a tuple of that information, unless the parse fails, in which case a 2-tuple of `('', '')` is returned. If *strict* is true, use a strict parser which rejects malformed inputs. **Changed in version 3.13:** Add *strict* optional parameter and reject malformed inputs by default." Same for `getaddresses(fieldvalues, *, strict=True)`. `formataddr(pair, charset='utf-8')` — "If the first element of *pair* is false, then the second element is returned unmodified. Optional *charset* is the character set that will be used in the RFC 2047 encoding of the `realname`." `make_msgid(idstring=None, domain=None)` — "Optional *domain* if given provides the portion of the msgid after the '@'. The default is the local hostname... may be useful certain cases, such as a constructing distributed system that uses a consistent domain name across multiple hosts." `formatdate(timeval=None, localtime=False, usegmt=False)` — default UTC with `-0000`. `localtime(dt=None)` — "Deprecated since version 3.12, removed in version 3.14: The *isdst* parameter." `[VERIFIED-DOC]`

`make_msgid(domain=...)` is the correct Message-ID determinism seam and it is well documented. **Leaking the local hostname into Message-ID by default is a minor information disclosure** that most senders never notice. `[INFERENCE]`

### 4.4 aiosmtplib

**Adoption:** PyPI `last_month` 16,335,667 / `last_week` 2,859,528 / `last_day` 277,390 (pypistats API, observed 2026-08-30). GitHub ~431 stars, ~60 forks, 8 open issues, MIT, Python 3.10+. "aiosmtplib is an asynchronous SMTP client for use with asyncio." `[VERIFIED-DOC]`

**16.3M monthly downloads against 431 stars** is the most extreme adoption/attention gap in the survey. `[INFERENCE]` It is almost certainly transitively pulled by async web frameworks and mailer add-ons (e.g. FastAPI-adjacent mail packages) rather than directly adopted.

**Constructor and defaults** (verbatim from the API reference):
```python
class aiosmtplib.SMTP(
    hostname=None, port=None, username=None, password=None,
    oauth_token_generator=None, local_hostname=None, source_address=None,
    timeout=60, use_tls=False, start_tls=None, validate_certs=True,
    client_cert=None, client_key=None, tls_context=None, cert_bundle=None,
    socket_path=None, sock=None
)
```
`timeout=60`, `use_tls=False`, `start_tls=None` ("upgrade initiated if server supports it"), **`validate_certs=True`**. `[VERIFIED-DOC]`

**aiosmtplib fixes both of `smtplib`'s worst defaults**: it has a real 60-second timeout instead of `_GLOBAL_DEFAULT_TIMEOUT`, and it validates certificates by default. This is the strongest argument for using it even in synchronous-ish contexts. `[INFERENCE]`

**Return type:** `sendmail()` and `send_message()` both return `tuple[dict[str, SMTPResponse], str]` — "an error dictionary mapping refused recipients to SMTP error codes/messages, plus the server's DATA response message." `[VERIFIED-DOC]` **A typed partial-failure result.** This is the best result type in the corpus.

**Exceptions:** `SMTPException`, `SMTPResponseException`, `SMTPAuthenticationError`, `SMTPConnectError`, `SMTPConnectResponseError`, `SMTPConnectTimeoutError`, `SMTPDataError`, `SMTPHeloError`, `SMTPNotSupported`, `SMTPReadTimeoutError`, `SMTPRecipientRefused`, `SMTPRecipientsRefused`, `SMTPSenderRefused`, `SMTPServerDisconnected`, `SMTPTimeoutError`. `[VERIFIED-DOC]` Note it splits timeouts into connect vs read, and singular vs plural recipient refusal — finer-grained than `smtplib`.

`[UNVERIFIED]` — the docs' explicit statement about concurrent reuse of a single connection. The usage page did not contain it in the fetched content. `[INFERENCE]` SMTP is a strictly sequential command/response protocol, so a single `SMTP` object cannot be shared across concurrent coroutines without external locking regardless of what the docs say.

### 4.5 Django `django.core.mail`

**Adoption:** Django PyPI `last_month` 50,782,964 / `last_week` 9,629,882 (pypistats API, observed 2026-08-30).

**Message model:** `EmailMessage(subject, body, from_email, to, bcc, connection, attachments, headers, cc, reply_to)`; `EmailMultiAlternatives` adds `attach_alternative(content, mimetype)`. `send()` "will return `1` if the message was sent successfully, otherwise `0`." `send_mail(...)` "return value will be the number of successfully delivered messages (which can be `0` or `1` since it can only send one message)." `[VERIFIED-DOC]`

**Envelope vs headers:** `recipients()` returns `[email for email in (self.to + self.cc + self.bcc) if email]` with the docstring "Return a list of all recipients of the email (includes direct addressees as well as Cc and Bcc entries)" `[VERIFIED-SOURCE]`. Bcc goes to the envelope only; `Bcc` in `extra_headers` raises `ValueError`. Message-ID via `make_msgid(domain=DNS_NAME)`; `Date` from `datetime.now(tz)` if unset. `[VERIFIED-SOURCE]`

**Address handling (being deprecated):** `sanitize_address()` parses via `parser.get_mailbox()`, rejects trailing garbage ("Invalid address; only %s could be parsed from \"%s\""), rejects CR/LF in any part ("Invalid address; address parts cannot contain newlines."), RFC-2047-encodes the display name and non-ASCII localpart, and applies `domain = punycode(domain)`. `forbid_multi_line_headers()` raises `BadHeaderError("Header values can't contain newlines...")`. Both now carry `RemovedInDjango70Warning` with the message that "Python's modern email API... will handle most required validation and encoding. Use Python's `email.headerregistry.Address` to construct formatted addresses from component parts." `[VERIFIED-SOURCE]`

`ADDRESS_HEADERS` is `{from, sender, reply-to, to, cc, bcc, resent-from, resent-sender, resent-to, resent-cc, resent-bcc}` `[VERIFIED-SOURCE]` — a useful canonical list.

**Django 6.0 modernization** — covered in §2.6. Additional details: `EmailMessage.message()` gains a `policy` argument "Defaults to `email.policy.default`"; `attach()` "now accepts a `MIMEPart` object"; passing legacy `MIMEBase` is deprecated. Backwards-incompatible: `mixed_subtype`/`alternative_subtype` "are no longer supported"; the `encoding` property "no longer supports Python legacy `email.charset.Charset` objects"; and "closely examine any custom subclasses that rely on overriding undocumented, internal underscore methods." `[VERIFIED-DOC]`

**Transport config and defaults:** `EMAIL_BACKEND` default `'django.core.mail.backends.smtp.EmailBackend'`; `EMAIL_HOST` `'localhost'`; **`EMAIL_PORT` `25`**; `EMAIL_HOST_USER`/`EMAIL_HOST_PASSWORD` `''` ("If empty, Django won't attempt authentication"); `EMAIL_USE_TLS` `False`; `EMAIL_USE_SSL` `False` with "Note that `EMAIL_USE_TLS`/`EMAIL_USE_SSL` are mutually exclusive, so only set one of those settings to `True`"; **`EMAIL_TIMEOUT` default `None`**; `EMAIL_SSL_CERTFILE`/`EMAIL_SSL_KEYFILE` `None` with "Note that setting `EMAIL_SSL_CERTFILE` and `EMAIL_SSL_KEYFILE` doesn't result in any certificate checking. They're passed to the underlying SSL connection." `DEFAULT_FROM_EMAIL` `'webmaster@localhost'`; `SERVER_EMAIL` `'root@localhost'`; `EMAIL_SUBJECT_PREFIX` `'[Django] '`. Charset: "The character set of email sent with `django.core.mail` will be set to the value of your `DEFAULT_CHARSET` setting." `[VERIFIED-DOC]`

**Django's defaults are plaintext port 25 with no TLS and no timeout.** `[INFERENCE]` A developer who sets only `EMAIL_HOST` gets an unencrypted, unauthenticated, un-timeouted connection.

**TLS verification:** the backend's `ssl_context` cached property uses `ssl.create_default_context()` when no client cert is configured, and `ssl.SSLContext(protocol=ssl.PROTOCOL_TLS_CLIENT)` + `load_cert_chain()` when one is; `starttls(context=self.ssl_context)` `[VERIFIED-SOURCE]`. So Django *does* verify, unlike raw `smtplib`. It also inherits the Python 3.13 `VERIFY_X509_STRICT` tightening. `[INFERENCE]`

**Connection reuse:** documented and explicit — `get_connection()`, `connection.open()`, `connection.send_messages([...])`, `connection.close()`, with the doc noting "The connection was already open so `send_messages()` doesn't close it. We need to manually close the connection." `[VERIFIED-DOC]` There is no pooling; there is one reusable connection object. No async.

**Testing:** `locmem` backend — "The `outbox` attribute is created when the first message is sent. It's a list with an `EmailMessage` instance for each message that would be sent." Plus `console`, `filebased` (`EMAIL_FILE_PATH`), and `dummy` ("does nothing with your messages"). `[VERIFIED-DOC]` `django.core.mail.outbox` is the best-known testing affordance in the survey.

**Error taxonomy:** none of its own. Ticket #23944 — "Django should use custom exceptions for errors thrown by send_mail (etc.), not smtplib.SMTPException" — records the complaint that backend-specific exceptions leak through the abstraction. Ticket #29430 records that "`django.core.mail.send_mail()`'s `fail_silently` kwarg is documented confusingly." Ticket #27210 (fixed 2016-09-27) records that the SMTP backend originally "doesn't honor `fail_silently=True` when receiving a socket level connection error" because "The Python SMTPlib does not wrap connection errors that occur on socket level while setting up a connection." `[VERIFIED-DOC]`

### 4.6 Flask-Mail

**PyPI:** latest **0.10.0, released 2024-05-23**; requires-python >=3.8; maintained by "Pallets Community Ecosystem (contact@palletsprojects.com)"; original author Dan Jacob. Downloads (pypistats page, observed 2026-08-30): last month **1,456,973**, last week 268,153, last day 19,148. GitHub `pallets-eco/flask-mail`: ~642 stars, ~13 open issues, 288 commits. README: "This project is part of the Pallets Community Ecosystem. Pallets is the open source organization that maintains Flask; Pallets-Eco enables community maintenance." and "If you are interested in helping maintain this project, please reach out on the Pallets Discord server." `[VERIFIED-DOC]`

**Maintenance read:** 1.46M downloads/month against a last release 27 months old and an open call for maintainers. It is not abandoned (it moved into pallets-eco, which is a rescue), but it is in custodial maintenance. `[INFERENCE]` `[UNVERIFIED]` — I did not read Flask-Mail's API surface (Message class, `mail.connect()` bulk context manager, `MAIL_SUPPRESS_SEND`, `record_messages()`) from source in this session.

### 4.7 yagmail

GitHub ~2.7k stars, ~266 forks, **~106 open issues**, MIT, 320 commits. PyPI (pypistats API, observed 2026-08-30): last month **330,871**, last week 66,461, last day 6,750. `[VERIFIED-DOC]`

"The goal here is to make it as simple and painless as possible to send emails." `yagmail.Client('username', 'password')` (with `yagmail.SMTP` kept for backwards compatibility) then `yag.send(to, subject, contents)`. **Content type is inferred, not declared:** the `contents` parameter is resolved by a hierarchy — dictionary entries (content with aliases), local file paths ("inferred by extension"), HTML strings ("validated for markup"), plain-text fallback. Local image files appear inline; other files attach. `raw` and `inline` keywords override. OAuth2 via `oauth2_file`; app passwords otherwise. `[VERIFIED-DOC]`

**Type-by-inference is the defining design choice and the defining risk.** A user-supplied string that happens to look like a path or like HTML changes the message structure. `[INFERENCE]` 106 open issues against 2.7k stars suggests the inference layer generates a steady stream of surprises.

### 4.8 Red Mail, `emails`, `envelopes`

- **Red Mail (`redmail`):** PyPI latest **0.6.0, released 2023-02-25**, requires-python >=3.6, single maintainer (Miksus). API: `EmailSender(host, port, username, password, use_starttls, cls_smtp)` and `send(subject, sender, receivers, cc, bcc, text, html, body_images, body_tables, body_params, attachments)`; "It has Jinja support"; Gmail/Outlook preconfigurations; a logging handler; Flask integration. `[VERIFIED-DOC]` `body_tables` (render a DataFrame into the HTML body) and `body_images` are genuinely distinctive features. Last release ~3.5 years old. Download stats not obtained (`pypistats` returned HTTP 429 repeatedly). `[UNVERIFIED]`
- **`emails`:** PyPI latest **1.1.2, released 2026-05-18**, requires-python >=3.10, "Modern python library for emails", Development Status "5 - Production/Stable", maintainer lavr (Sergey Lavrinenko). Covers HTML+text, attachments, inline images, template rendering, DKIM signing and SMTP delivery. `[VERIFIED-DOC]` `[INFERENCE]` The >=3.10 floor and a 2026 release suggest a recent revival of a long-dormant project; treat with mild caution.
- **`envelopes`:** PyPI latest **0.4, released 2013-11-13**. "Mailing for human beings." Documentation states "This project should be considered **beta**. Proceed with caution if you decide to use Envelopes in production." Supports Python 2.6/2.7/3.3 only. `[VERIFIED-DOC]` **Dead. Do not include in any live comparison; include only as a cautionary data point.**

---

## 5. PHP

### 5.1 `mail()` — the built-in, documented as dangerous by PHP itself

Signature: `mail(string $to, string $subject, string $message, array|string $additional_headers = [], string $additional_params = ""): bool`. `[VERIFIED-DOC]`

The return-value language is the canonical statement of the whole problem: returns `true` "if the mail was successfully accepted for delivery" and — verbatim — **"It is important to note that just because the mail was accepted for delivery, it does NOT mean the mail will actually reach the intended destination."** `[VERIFIED-DOC]`

Documented dangers, all from php.net:
- **Header injection:** `additional_headers` "cannot be cleaned by the mail() function. You must prevent unwanted `\r` or `\n` characters from being inserted into these values, otherwise you risk creating a potential spam distributor." `$to` and `$subject` do have `\r`/`\n` converted to spaces.
- **Command injection surface:** `additional_params` "is escaped by `escapeshellcmd()` internally to prevent command execution. However, `escapeshellcmd()` only prevents command execution but allows adding additional parameters. For security reasons, it is recommended to sanitize this parameter to avoid adding unwanted parameters to the shell command." It also notes that "Some characters allowed in email addresses by internet RFCs cannot be used due to `escapeshellcmd()`."
- **Line-ending platform split:** Unix/sendmail expects `\n` only — "Using `\r\n` will be hypercorrected to `\r\r\n`, corrupting the message... important for DKIM verification." Windows/SMTP expects `\r\n`. **The same code is wrong on one platform or the other.**
- **Dot-stuffing:** on Windows SMTP, "if a full stop (.) is found at the start of a line, it is removed" — the caller must do `str_replace("\n.", "\n..", $text)` themselves.
- **No connection reuse:** "not suitable for larger volumes of email as it opens and closes an SMTP socket for each email."
- **No AUTH, no TLS** — the docs point users to PEAR::Mail / PEAR::Mail_Mime for anything real.
- Missing `From` yields `Warning: mail(): "sendmail_from" not set in php.ini or custom "From:" header missing`.
`[VERIFIED-DOC]` throughout.

**`mail()` is the specification of every failure mode a mail library exists to prevent, written down by the language's own manual.** It is the strongest single artifact in this corpus for product justification.

### 5.2 PHPMailer

**Adoption (Packagist, observed 2026-08-30):** **112,602,305 total installs**, 22,280 stars, 1,647 dependents, 53 suggesters, **14 security advisories**, latest **v7.1.1 released 2026-05-18 08:06 UTC**. GitHub: ~22.2k stars, ~33 open issues. `[VERIFIED-DOC]`

Self-description: "Probably the world's most popular code for sending email from PHP!" and "Used by many open-source projects: WordPress, Drupal, 1CRM, SugarCRM, Yii, Joomla! and many more." Features: "Integrated SMTP support – send without a local mail server"; "Multipart/alternative emails for mail clients that do not read HTML email"; "SMTP authentication with `LOGIN`, `PLAIN`, `CRAM-MD5`, and `XOAUTH2` mechanisms over SMTPS and SMTP+STARTTLS"; "DKIM and S/MIME signing support"; "Error messages in over 50 languages!"; "Compatible with PHP 5.5 and later, including PHP 8.5." The README also argues "it's both faster and safer to use SMTP to localhost" than PHP's `mail()`. `[VERIFIED-DOC]`

**Defaults, verbatim from `src/PHPMailer.php` and `src/SMTP.php`** `[VERIFIED-SOURCE]`:
- `public $CharSet = self::CHARSET_ISO88591;` — see §2.10.
- `public $Encoding = self::ENCODING_8BIT;`
- `public $Timeout = 300;` — "Default of 5 minutes (300sec) is from RFC2821 section 4.5.3.2. This needs to be quite high to function correctly with hosts using greetdelay as an anti-spam measure."
- `public $Timelimit = 300;` — "How long to wait for commands to complete, in seconds."
- `public $SMTPSecure = '';` with `const ENCRYPTION_STARTTLS = 'tls';` and `const ENCRYPTION_SMTPS = 'ssl';`
- `public $SMTPAutoTLS = true;` — "Whether to enable TLS encryption automatically if a server supports it, even if `SMTPSecure` is not set to 'tls'. **Be aware that in PHP >= 5.6 this requires that the server's certificates are valid.**"
- `public $SMTPOptions = [];` — "Options array passed to `stream_context_create` when connecting via SMTP." (Empty means PHP's SSL context defaults apply: `verify_peer` and `verify_peer_name` both `true`, `allow_self_signed` `false`. `[VERIFIED-DOC]` from php.net context.ssl.)
- `public $SMTPDebug = 0;` / `public $do_debug = self::DEBUG_OFF;` with `DEBUG_OFF=0, DEBUG_CLIENT=1, DEBUG_SERVER=2, DEBUG_CONNECTION=3, DEBUG_LOWLEVEL=4`. **`DEBUG_SERVER` and above emit "Client commands and server responses" — including AUTH.** `[INFERENCE]`
- `public $WordWrap = 0;` — "Set to 0 to not wrap. A useful value here is 78, for RFC2822 section 2.1.1 compliance."
- `public $MessageID = '';` — "If empty, a unique id will be generated. You can set your own, but it must be in the format `<id@domain>`, as defined in RFC5322 section 3.6.4 or it will be ignored."
- `public $MessageDate = '';` — "If empty, the current date will be added."
- StartTLS crypto: `STREAM_CRYPTO_METHOD_TLS_CLIENT` OR'd with `TLSv1_2_CLIENT` and `TLSv1_1_CLIENT` where defined. `[VERIFIED-SOURCE]`

**Security history** (GitHub advisories page, 10 published advisories visible; Packagist reports 14 total): GHSA-4pc3-96mx-wwc8 and GHSA-5f37-gxvh-23v6 (both **Critical**, remote code execution, dated 2016-12-30 — the CVE-2016-10033 `mailSend`/`escapeshellarg` family); GHSA-7q44-r25x-wm4q (Moderate, "Remote Code Execution on Windows in PHPMailer 6.4.1", 2021-06-16); GHSA-m298-fh5c-jc66 (High, object injection, 2021-04-29); GHSA-7w4p-72j7-v7c2 (High, Phar object injection, dated 2018-11-16); GHSA-4x5h-cr29-fhp6 (Low, local file disclosure, 2017-01-09); GHSA-58mj-pw57-4vm2 (Low, XSS, 2017-07-20); GHSA-f7hx-fqxw-rvvj (Low, "Insufficient output escaping of attachment names", 2020-05-27); GHSA-738m-f33v-qc2r (Low, SMTP Injection, 2015-12-16); GHSA-77mr-wc79-m8j3 (Low, 2021-06-16). `[VERIFIED-DOC]`

**Read:** the two 2016 criticals were mass-exploited in the wild (they were `mail()`-transport argument-injection bugs — i.e. PHPMailer inherited `mail()`'s `additional_params`/`escapeshellcmd` hazard, exactly as documented in §5.1). The recurring theme across the list is *string-concatenation of untrusted values into a serialization or a shell*, which is the failure mode a typed, structural composition API eliminates by construction. `[INFERENCE]`

**v7.x changelog:** the only recorded BC break in 7.0.0 is "Specifically, `lang()`, `setLanguage()`, and `$language` are now static, and should be called statically." Recent entries: 7.1.1 (2026-05-18) "Make encoding validator case-insensitive"; 7.1.0 (2026-05-15) "Validate `MessageDate` before including it in headers" and "Enforce strict checks on `Encoding` values"; 7.0.2 (2026-01-09) sendmail parameter fixes for WordPress plus memory optimization for large attachments; 7.0.1 (2025-11-25) PHP 8.5 compatibility. `[VERIFIED-DOC]`

**Result type:** `send(): bool`. No per-recipient information. Errors surface through `$mail->ErrorInfo` (a string) or an exception when `PHPMailer` is constructed with exceptions enabled. `[INFERENCE]` from the API shape; I did not read `send()` verbatim. `[UNVERIFIED]`

### 5.3 Symfony Mime

**Class hierarchy:** `Message` ("Low-level MIME message class for absolute control over email parts"), `Email` ("High-level API covering most application needs"), `RawMessage` ("Used to recreate email messages from serialized contents"). `[VERIFIED-DOC]`

**MIME tree — documented explicitly**, which is rare:
```
multipart/mixed
├── multipart/related
│   ├── multipart/alternative
│   │   ├── text/plain
│   │   └── text/html
│   └── image/png
└── application/pdf
```
with `alternative` = "Two or more alternative versions of same content (preferred format last)", `mixed` = attachments, `related` = embedded images. `[VERIFIED-DOC]`

**Two-level API.** High level: `$email->from()->to()->cc()->bcc()->replyTo()->subject()->text()->html()`. Attachments: `addPart(new DataPart(new File('/path/terms.pdf')))`, with optional name and MIME type. Inline: `->addPart(new DataPart(fopen(...), 'logo', 'image/png')->asInline())` then `->html('<img src="cid:logo">')`; custom CIDs via `$part->setContentId('footer-signature@my-app')` with the documented constraint "Content-ID must include at least one '@'". Low level: hand-assemble `TextPart`, `AlternativePart`, `RelatedPart`, `MixedPart`, `DataPart` and pass to `new Message($headers, $messageParts)`. `[VERIFIED-DOC]`

**This two-level design — a convenient `Email` façade over an explicitly constructible part tree — is the best structural answer in the PHP or Node ecosystems, and the closest analogue to Python's `EmailMessage`.**

**Address model:** `Address` supports plain strings, `new Address('fabien@example.com', 'Fabien')`, and `Address::create('Fabien Potencier <fabien@example.com>')`. Non-ASCII is supported in the local part with a documented caveat: "The local part can include UTF-8 characters **except for sender address** (to avoid bounced email issues)" — examples given include `föóbàr@example.com`, `用户@example.com`, `θσερ@example.com`. `[VERIFIED-DOC]`

**Headers:** typed header classes via `addTextHeader()`, `addIdHeader('References', [...])`, `addMailboxListHeader('From', [...])`, `addDateHeader('Date', new \DateTime())`. Unicode display-name encoding is automatic. `[VERIFIED-DOC]`

**Determinism** `[VERIFIED-SOURCE]`:
```php
private function getBoundary(): string
{
    return $this->boundary ??= strtr(base64_encode(random_bytes(6)), '+/', '-_');
}
```
```php
// Message::generateMessageId()
bin2hex(random_bytes(16)).strstr($sender->getAddress(), '@')
```
```php
// Message::getPreparedHeaders()
if (!$headers->has('Date')) { $headers->addDateHeader('Date', new \DateTimeImmutable()); }
if (!$headers->has('Message-ID')) { $headers->addIdHeader('Message-ID', $this->generateMessageId()); }
```
`ensureValidity()` enforces "An email must have a 'To', 'Cc', or 'Bcc' header" and "An email must have a 'From' or a 'Sender' header". `[VERIFIED-SOURCE]`

Message-ID and Date are injectable (set the header); **the boundary is not** — `private`, `??=`, no setter.

**Templating:** `TemplatedEmail` with `htmlTemplate()`, `textTemplate()`, `locale()`, `context()`; templates get a `WrappedTemplatedEmail` as `email` (`email.toName`, `email.to[0].address`, `email.image('@images/logo.png')`). Twig filters `inline_css`, `markdown_to_html`, `inky_to_html`. `[VERIFIED-DOC]` **This is the deepest template integration in the survey** — CSS inlining, Inky/Foundation-for-Emails, and CID embedding are all first-class Twig operations.

**Packagist:** `symfony/mime` install count not obtained. `[UNVERIFIED]`

### 5.4 Symfony Mailer

**Adoption (Packagist, observed 2026-08-30):** **438,768,636 total installs**, 1,594 stars (on the component mirror repo), 1,120 dependents, 59 suggesters, latest **8.1.5 released 2026-08-21 17:47 UTC**. `[VERIFIED-DOC]` This is by a wide margin the most-installed mail package in the survey — ~3.9× PHPMailer — because Laravel depends on it.

**Transport DSN.** `MAILER_DSN=smtp://user:pass@smtp.example.com:port`, wired via `framework.mailer.dsn`. Documented warning: "Special URI characters (`: / ? # [ ] @ ! $ & ' ( ) * + , ; =`) must be URL-encoded per RFC 3986." `[VERIFIED-DOC]` **Credentials in a URL is a leakage hazard** — DSNs land in `.env` files, exception traces, and log lines. `[INFERENCE]`

**Composite transports:** `failover(postmark+api://ID@default sendgrid+smtp://KEY@default)` ("tries transports sequentially until one succeeds") and `roundrobin(...)`, both accepting `?retry_period=15` with a **default of 60 seconds**. `[VERIFIED-DOC]` **This is the only built-in multi-provider failover in the survey.**

**TLS:** `smtp://user:pass@smtp.example.com?verify_peer=0` disables peer verification, with the note "This setting only works with the `smtp://` protocol." `[VERIFIED-DOC]` Since `SocketStream` sets no `verify_peer` explicitly, PHP's defaults (`true`/`true`) apply — **Symfony verifies by default.** `[VERIFIED-SOURCE]` on the omission + `[VERIFIED-DOC]` on PHP's defaults.

**Transport internals** `[VERIFIED-SOURCE]`:
- `EsmtpTransport::__construct(string $host = 'localhost', int $port = 0, ?bool $tls = null, ...)`; "if (465 === $port) { $tls = true; }"; port defaults to 465 when TLS, else 25. Auto-STARTTLS: `if (\array_key_exists('STARTTLS', $this->capabilities))`.
- Default authenticators, with the source comment "order is important here (roughly most secure and popular first)": `CramMd5Authenticator`, `LoginAuthenticator`, `PlainAuthenticator`, `XOAuth2Authenticator`.
- `SocketStream`: `private string $host = 'localhost'; private int $port = 465; private bool $tls = true;` and `return $this->timeout ?? (float) \ini_get('default_socket_timeout');`. Crypto: `$options['ssl']['crypto_method'] ??= \STREAM_CRYPTO_METHOD_TLS_CLIENT | \STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT | \STREAM_CRYPTO_METHOD_TLSv1_1_CLIENT;`
- `SmtpTransport`: `$restartThreshold = 100`, `$restartThresholdSleep = 0`, `$pingThreshold = 100` — see §2.9. `doSend()` pings if elapsed time exceeds the threshold; on exception during DATA it terminates the stream and sets `$this->started = false`. `checkRestartThreshold()` increments a counter, and on exceeding it calls `stop()`, optionally sleeps, `start()`, resets.
- `AbstractTransport::send(RawMessage $message, ?Envelope $envelope = null): ?SentMessage` — derives the envelope with `Envelope::create($message)`, constructs `new SentMessage($message, $envelope)`, dispatches `new MessageEvent($message, $envelope, (string) $this)` (listeners can reject via `$event->isRejected()`), and on failure dispatches `new FailedMessageEvent($message, $error)` before re-throwing.
- Rate limiting: `setMaxPerSecond(float $rate): static` with
```php
$sleep = (1 / $this->rate) - (microtime(true) - $this->lastSent);
if (0 < $sleep) {
    usleep((int) ($sleep * 1000000));
}
```

**Result type.** `MailerInterface::send()` returns `void`; to get a result you must inject `TransportInterface` instead, which returns `SentMessage` exposing `getOriginalMessage()`, `getDebug()`, and `getMessageId()`. The docs note: "`getMessageId()` method from `SentMessage` always returns the final ID of the message - whether it's the original random ID generated by Symfony or a new one generated by the provider." `[VERIFIED-DOC]` **Getting the message ID requires depending on a lower-level interface than the one the framework injects by default** — a real ergonomic wart. `[INFERENCE]`

**Error taxonomy.** `class TransportException extends RuntimeException implements TransportExceptionInterface` with `getDebug(): string` and `appendDebug(string $debug): void` `[VERIFIED-SOURCE]`. Catch pattern: `catch (TransportExceptionInterface $e)`. `[VERIFIED-DOC]` The known weakness is issue #40414 (§2.9): the real SMTP response can be replaced by "Expected response code "250" but got an empty response."

**Async.** "When Messenger is installed, emails are sent asynchronously by default", routing `Symfony\Component\Mailer\Messenger\SendEmailMessage` to a transport. Two documented gotchas: `TemplatedEmail` `context` "must be serializable (no Doctrine entities)"; and "The 'rendering' of the email (computed headers, body rendering, ...) is also deferred and will only happen just before the email is sent by the Messenger handler." `[VERIFIED-DOC]` **The second is the sharpest async pitfall in the corpus: a template that renders fine in the request produces its errors in a worker, minutes later, in a different process.** The documented mitigation is to inject `BodyRendererInterface` and call `$bodyRenderer->render($email)` before dispatch.

**Retry.** Messenger's retry strategy (not the mailer's) handles retries when async; `failover`'s `retry_period` handles transport-level fallback. `[VERIFIED-DOC]`

### 5.5 Laravel Mail

"Laravel provides a clean, simple email API powered by the popular Symfony Mailer component." Drivers: SMTP, Mailgun, Postmark, Resend, Amazon SES, `sendmail`, plus `log` and `array`. `[VERIFIED-DOC]`

**Mailable model — three methods, and this is the interesting bit:**
- `envelope(): Envelope` — `new Envelope(from: new Address(...), replyTo: [...], subject: ..., tags: [...], metadata: [...])`
- `content(): Content` — `new Content(view: 'mail.orders.shipped', text: 'mail.orders.shipped-text', with: [...])`
- `attachments(): array` — `[Attachment::fromPath('/path/to/file')->as('name.pdf')->withMime('application/pdf')]`

**Laravel is the only library in this survey that names the envelope/content/attachment split as the top-level structure of a message class.** `[INFERENCE]` It is a genuinely instructive precedent: it forces the author to think about *addressing* separately from *body* separately from *files*, which is exactly the decomposition the MIME spec implies but no other library's API surfaces.

**Sending & queueing:** `Mail::to($u)->cc($x)->bcc($y)->send(new OrderShipped($order))`; `->queue(...)`; `->later(now()->plus(minutes: 10), ...)`; `Mail::mailer('postmark')->to(...)`. A Mailable implementing `ShouldQueue` with `Queueable, SerializesModels` is queued automatically; `->onConnection('sqs')->onQueue('emails')`; `->afterCommit()` for DB-transaction safety; `public function failed(Throwable $exception): void` on the job for failure handling. `[VERIFIED-DOC]`

**Global overrides:** `config/mail.php` `from` and `reply_to`; `Mail::alwaysTo('...')` for local dev, with the documented caveat "When using the `alwaysTo` method, any additional 'cc' or 'bcc' addresses on mail messages will be removed." `[VERIFIED-DOC]`

**Inline attachments:** `<img src="{{ $message->embed($pathToImage) }}">` and `$message->embedData($data, 'example-image.jpg')`, with "The `$message` variable is not available in plain-text message templates since plain-text messages do not utilize inline attachments." `[VERIFIED-DOC]`

**Testing — the richest assertion surface in the survey:** `Mail::fake()`; `assertSent`, `assertSent(X::class, 2)`, `assertSent(X::class, 'addr')`, `assertNotSent`, `assertNothingSent`; `assertQueued`, `assertNotQueued`, `assertNothingQueued`; closure predicates; and per-mailable helpers `hasTo`, `hasCc`, `hasBcc`, `hasReplyTo`, `hasFrom`, `hasSubject`. Standalone mailable assertions: `assertFrom`, `assertTo`, `assertSeeInHtml`, `assertDontSeeInHtml`, `assertHasAttachment`. `[VERIFIED-DOC]`

**Result type:** `Mail::send()` returns nothing usable; partial recipient information is unavailable (inherited from Symfony). `[INFERENCE]`

### 5.6 SwiftMailer — EOL

From Symfony's official announcement: "Now comes the time to officially end the maintenance of Swiftmailer in favor of Symfony Mailer. I've set the end of maintenance date to the **end of November 2021**, at the same time as the Symfony 5.4 LTS and 6.0 release." Migration guidance: "Migrating from Swiftmailer to Symfony Mailer is a relatively easy task as the concepts are the same between the two projects." Rationale given: Symfony Mailer shipped in Symfony 4.3 (May 2019); by 5.3 "all Swiftmailer features and more are available"; Mailer adds DKIM, signing, Twig composition and third-party provider support; and Mailer "benefits from support by the entire Symfony core team (versus Swiftmailer having only one maintainer)." `[VERIFIED-DOC]`

The blog post does not distinguish a separate security-fix end date. `[VERIFIED-DOC]` Packagist install count for `swiftmailer/swiftmailer` not obtained. `[UNVERIFIED]`

**The bus-factor argument — "one maintainer" — is the stated cause of death.** `[INFERENCE]` It is worth noting that Nodemailer, mailparser, mimetext, yagmail and Red Mail are all effectively single-maintainer projects today.

---

## 6. Comparison matrix

Legend: ✅ present/good · ⚠️ present with caveats · ❌ absent · n/a not applicable.

### 6.1 Composition

| Dimension | Nodemailer | mimetext | Py `email` (modern) | Py `email.mime` (legacy) | Django | Symfony Mime | PHPMailer | `mail()` |
|---|---|---|---|---|---|---|---|---|
| Message model | plain object | builder | object tree | object tree | class | class + part tree | god object | 5 strings |
| Explicit alternative/related/mixed | ❌ (derived) | ⚠️ | ✅ `add_*`/`make_*` | ⚠️ manual | ⚠️ derived | ✅ both levels | ⚠️ derived | ❌ |
| Inline CID | ✅ `cid` | ✅ | ✅ `add_related` | ⚠️ manual | ✅ | ✅ `asInline()`/`setContentId` | ✅ | ❌ |
| Attachment streaming | ✅ streams/path/href | ❌ | ⚠️ bytes | ⚠️ bytes | ⚠️ | ✅ `File`/`fopen` | ⚠️ | ❌ |
| CTE control | ✅ `encoding`/`textEncoding` | ⚠️ | ✅ `cte_type` policy | ✅ | ⚠️ | ✅ per-part | ✅ `$Encoding` | ❌ |
| Line-ending control | ✅ `newline` | ⚠️ | ✅ `policy.linesep` | ✅ | ✅ via policy (6.0+) | ✅ | ⚠️ | ❌ platform-dependent |
| Unicode headers | ✅ auto | ✅ | ✅ RFC 2047/6532 | ⚠️ | ✅ RFC 2047 | ✅ auto | ⚠️ (ISO-8859-1 default) | ❌ |
| SMTPUTF8 | ❌ | ❌ | ✅ via `policy.SMTPUTF8` | ❌ | ❌ (punycode) | ⚠️ partial | ❌ | ❌ |
| Deterministic boundary | ✅ `baseBoundary` | ✅ `setBoundaries()` | ⚠️ `random.seed()` | ⚠️ | ⚠️ | ❌ | `[UNVERIFIED]` | n/a |
| Deterministic Message-ID | ✅ | ✅ | ✅ `make_msgid` | ✅ | ✅ | ✅ | ✅ `$MessageID` | n/a |
| Deterministic Date | ✅ `date` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ `$MessageDate` | n/a |

### 6.2 Transport

| Dimension | Nodemailer SMTP | emailjs | `smtplib` | aiosmtplib | Django SMTP | Symfony SMTP | PHPMailer SMTP |
|---|---|---|---|---|---|---|---|
| Connection timeout default | 120 s | `[UNVERIFIED]` | **`None`** (global default) | **60 s** | `None` | PHP `default_socket_timeout` (60 s) | 300 s |
| Greeting/read timeout | 30 s / 600 s socket | `[UNVERIFIED]` | same as connect | 60 s (split connect/read exceptions) | same | same | 300 s `Timelimit` |
| **Verifies TLS certs by default** | ✅ | `[UNVERIFIED]` | ❌ **no** | ✅ `validate_certs=True` | ✅ `create_default_context()` | ✅ (PHP defaults) | ✅ (PHP defaults) |
| Default port / security | 587, or 465 w/ `secure` | — | 25 / none | — | **25 / none** | 25, or 465 w/ TLS | — |
| STARTTLS opportunistic | `requireTLS`/`ignoreTLS` | ✅ | manual `starttls()` | `start_tls=None` auto | `EMAIL_USE_TLS` | auto if advertised | `$SMTPAutoTLS = true` |
| AUTH mechanisms | PLAIN/LOGIN/CRAM-MD5/OAuth2 | PLAIN/LOGIN/CRAM-MD5/XOAUTH2 | via `login()` | + `oauth_token_generator` | via smtplib | CRAM-MD5/LOGIN/PLAIN/XOAuth2 | LOGIN/PLAIN/CRAM-MD5/XOAUTH2 |
| Pooling | ✅ `maxConnections 5`, `maxMessages 100` | ❌ | ❌ | ❌ | ⚠️ one reusable conn | ⚠️ restart@100 msgs, ping@100 s | ❌ |
| Rate limiting | ✅ `rateLimit`/`rateDelta` | ❌ | ❌ | ❌ | ❌ | ✅ `setMaxPerSecond()` | ❌ |
| Async | callbacks/promises | promises | ❌ | ✅ asyncio | ❌ | ✅ via Messenger | ❌ |
| Provider failover | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ `failover()`/`roundrobin()` | ❌ |
| Built-in retry | ❌ | ❌ | ❌ | ❌ | ❌ | ⚠️ Messenger's, not mailer's | ❌ |

### 6.3 Result, errors, observability

| Dimension | Nodemailer | `smtplib` | aiosmtplib | Django | Symfony | Laravel | PHPMailer |
|---|---|---|---|---|---|---|---|
| Result type | transport-dependent object | `dict` of refusals | `tuple[dict, str]` | `int` count | `?SentMessage` (or `void`) | `void` | `bool` |
| **Per-recipient partial acceptance** | ⚠️ `accepted`/`rejected` on success; error when all fail | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| Message-ID returned | ✅ | ❌ | ❌ | ❌ | ✅ (needs `TransportInterface`) | ❌ | ⚠️ `getLastMessageID()` `[UNVERIFIED]` |
| Error model | flat string codes on `err.code` | class hierarchy | class hierarchy (finer) | leaks `smtplib` exceptions | `TransportException` + `getDebug()` string | Symfony's | `$ErrorInfo` string / exception |
| Retryability signal | ❌ (parse `responseCode`) | ⚠️ via code | ⚠️ via code | ❌ | ❌ | ❌ | ❌ |
| Debug output | `logger`/`debug` (raw SMTP) | `set_debuglevel(1\|2)` | via logging | via smtplib | `getDebug()` | Symfony's | `SMTPDebug 0–4` |
| **Credential leakage risk in debug** | high (raw traffic) | high ("all messages sent to and received from the server") | `[UNVERIFIED]` | inherited | `[UNVERIFIED]` | inherited | high (`DEBUG_SERVER`+) |
| Test double | Ethereal / JSON / stream / nodemailer-mock | ❌ | ❌ | ✅ `locmem` `mail.outbox` | ⚠️ null transport | ✅ `Mail::fake()` + assertions | ❌ |

---

## 7. Adoption and maintenance signals (all observed 2026-08-30)

### npm weekly downloads (`api.npmjs.org/downloads/point/last-week`)
Window 2026-08-22 → 2026-08-28:
| Package | Downloads |
|---|---|
| `nodemailer` | **22,281,685** |
| `@types/nodemailer` | 10,754,346 |
| `mailparser` | 5,262,190 |
| `react-email` | 3,909,176 |
| `mjml` | 2,021,476 |
| `mimetext` | 1,812,530 |
| `emailjs` | 48,525 |
| `nodemailer-mock` | 33,525 |

Window 2026-08-17 → 2026-08-23: `resend` **9,994,996**; `@sendgrid/mail` **4,556,443**.
Window 2026-08-03 → 2026-08-09: `@react-email/render` **10,559,791**.
(The differing windows are an artifact of npm's `last-week` resolution at fetch time; each figure is exactly as returned by the API.)

### PyPI recent downloads (`pypistats.org`)
| Package | last month | last week | last day |
|---|---|---|---|
| `django` | 50,782,964 | 9,629,882 | 700,998 |
| `aiosmtplib` | 16,335,667 | 2,859,528 | 277,390 |
| `flask-mail` | 1,456,973 | 268,153 | 19,148 |
| `yagmail` | 330,871 | 66,461 | 6,750 |
| `redmail` | `[UNVERIFIED]` (HTTP 429) | — | — |

### Packagist total installs
| Package | Installs | Stars | Dependents | Latest |
|---|---|---|---|---|
| `symfony/mailer` | **438,768,636** | 1,594 | 1,120 | 8.1.5 (2026-08-21) |
| `phpmailer/phpmailer` | **112,602,305** | 22,280 | 1,647 | v7.1.1 (2026-05-18) |
| `symfony/mime` | `[UNVERIFIED]` | — | — | — |
| `swiftmailer/swiftmailer` | `[UNVERIFIED]` | — | — | EOL Nov 2021 |

### GitHub and release recency
| Project | Stars | Open issues | Latest release | License |
|---|---|---|---|---|
| nodemailer/nodemailer | ~17.6k | **1** | v9.0.1 (2026-06-17); registry `latest` 9.0.5 | MIT-0 |
| resend/react-email | ~19.6k | 3 | — | MIT |
| mjmlio/mjml | ~18.2k | ~49 | 5.4.0 (v5.3.0 dated 27 May on releases page) | MIT |
| PHPMailer/PHPMailer | ~22.2k | ~33 | v7.1.1 (2026-05-18) | LGPL-2.1 `[UNVERIFIED]` |
| axllent/mailpit | ~10.2k | — | — | MIT |
| kootenpv/yagmail | ~2.7k | **~106** | — | MIT |
| eleith/emailjs | ~2.2k | — | 5.0.3 | MIT |
| nodemailer/mailparser | ~1.7k | — | v3.9.12 (2026-06-25) — **maintenance mode** | MIT |
| pallets-eco/flask-mail | ~642 | ~13 | 0.10.0 (**2024-05-23**) | BSD `[UNVERIFIED]` |
| cole/aiosmtplib | ~431 | 8 | — | MIT |
| muratgozel/MIMEText | ~120 | ~13 | v3.0.28 (2026-01-28) | MIT |
| doublesharp/nodemailer-mock | ~27 | — | — | MIT |
| Miksus/red-mail | — | — | 0.6.0 (**2023-02-25**) | MIT `[UNVERIFIED]` |
| `envelopes` | — | — | 0.4 (**2013-11-13**) — dead | — |

*GitHub counts were read from rendered repository pages via a summarizing fetch; treat them as approximate to the nearest displayed precision (e.g. "17.6k").*

### Long-lived issues that reveal design pain
| Reference | Signal |
|---|---|
| Django forum thread 44278 (2026-02-24 → 2026-03-12) | Plan to **deprecate `fail_silently` entirely**; criticized as "a language feature (try/except) as an argument" with "worse readability and hidden behavior"; blocks DEP 0018 `EMAIL_PROVIDERS` |
| Django ticket #27210 (fixed 2016-09-27) | SMTP backend didn't honor `fail_silently=True` on socket errors because "The Python SMTPlib does not wrap connection errors that occur on socket level" |
| Django ticket #29430 | `fail_silently` "is documented confusingly" |
| Django ticket #23944 | Django should not leak `smtplib.SMTPException` through its backend abstraction |
| Symfony #36301 (2020-04-01, closed) | 100 s `pingThreshold` > SES's ~10 s idle timeout → `451 4.4.2 Timeout waiting for data from client` then "Unable to write bytes on the wire" in long-running workers |
| Symfony #40414 (2021-03-08, closed) | `TransportException` says "got an empty response" while the server actually said `421 4.7.0 Try again later, closing connection. (EHLO)` — **real SMTP response lost** |
| Symfony #45594 | `X-Transport` header removed and not replaced for retry when an exception is thrown |
| Nodemailer #1042 (2019-07-25, closed) | "when there is a wrong email address the `transporter.sendMail()` info doesn't return on rejected but as accepted" — the fundamental limit of SMTP-time validation |
| Nodemailer #386, #1089 | Recurring "Can't send mail - all recipients were rejected" confusion, incl. blocklist (`zen.spamhaus.org`) rejections surfacing as an opaque `EENVELOPE` |
| PHPMailer advisories (14 on Packagist, 10 visible on GitHub) | Two 2016 criticals (RCE via `mail()` argument injection), 2018 Phar object injection, 2021 Windows RCE + object injection, 2020 attachment-name escaping |

---

## 8. Testing and local-inspection tooling

- **Mailpit** (axllent/mailpit, MIT, ~10.2k stars) — "a small, fast, low memory, zero-dependency, multi-platform email testing tool & API for developers." SMTP on **1025**, web UI on **8025**. Features: optional STARTTLS/SSL/auth, "REST API for integration testing", raw/HTML/text/header views, "HTML check to test & score mail client compatibility", link validation, SpamAssassin integration, optional POP3, SMTP relay/forwarding, and — the distinctive one — a "Chaos feature to enable configurable SMTP errors to test application resilience." `[VERIFIED-DOC]` **The chaos feature is the only fault-injection facility in this entire survey**, and it is the right answer to "how do I test partial recipient rejection?"
- **Ethereal** (Nodemailer's own) — network-dependent, per-process accounts, unquantified rate limits.
- **Django `locmem`** — in-process `mail.outbox` list of `EmailMessage` instances.
- **Laravel `Mail::fake()`** — richest assertion vocabulary.
- **Nodemailer JSON / stream transports** — the offline, deterministic option; `stream` yields `{ envelope, messageId, message }` where `message` is a stream (or a `Buffer` when `buffer: true`) `[VERIFIED-SOURCE]`.
- **`nodemailer-mock`** — failure injection (`setShouldFailOnce`, `setShouldFailCheck`) but only 27 stars.

---

## 9. Explicitly unverified items

1. `@sendgrid/mail`: the `[response, body]` tuple return shape, `sendMultiple()`, `personalizations` mapping, exact latest version/publish date, and license. The GitHub tree URL is robots-disallowed and the npm page fetch returned partial content.
2. `swiftmailer/swiftmailer` and `symfony/mime` Packagist install counts.
3. `redmail` PyPI download figures (pypistats returned HTTP 429 on three attempts).
4. PHPMailer's MIME boundary generation mechanism and whether it is injectable.
5. PHPMailer's `send()` implementation verbatim, and whether `getLastMessageID()` exists on the current major.
6. PHPMailer and Flask-Mail and red-mail license identifiers (inferred from ecosystem convention, not read).
7. Whether Nodemailer redacts AUTH lines when `debug: true`; likewise for aiosmtplib and Symfony's `getDebug()`.
8. The provenance of Nodemailer's documented `pending` field — confirmed absent from `lib/smtp-connection/index.js` on `master`, but I could not determine when or why it was removed (web-search budget exhausted).
9. The doc/source discrepancy on the sendmail transport's default path (docs: `/usr/sbin/sendmail`; source: `'sendmail'`) — I did not check whether an intermediate layer supplies the absolute path.
10. `aiosmtplib`'s explicit documentation statement about concurrent reuse of one connection (the usage page content fetched did not include it).
11. Flask-Mail's API surface (`Message`, `mail.connect()`, `MAIL_SUPPRESS_SEND`, `record_messages()`) — not read from source.
12. `emails` (PyPI 1.1.2, 2026-05-18): the recency of this release against a historically dormant project was not cross-checked against the GitHub repository.
13. Exact GitHub star/issue counts — read from rendered pages, so precise to displayed precision only.
14. MJML's npm `latest` dist-tag reported 5.4.0 by the registry API while the npm web page fetch reported 4.15.3; I trust the registry API but did not reconcile the discrepancy.
15. Nodemailer release version discrepancy: GitHub releases page showed v9.0.1 (2026-06-17), registry `latest` showed 9.0.5. Not reconciled.

---

## 10. Bibliography

**Nodemailer**
- https://nodemailer.com/
- https://nodemailer.com/message/
- https://nodemailer.com/message/attachments/
- https://nodemailer.com/smtp/
- https://nodemailer.com/smtp/pooled/
- https://nodemailer.com/smtp/envelope/
- https://nodemailer.com/smtp/oauth2/
- https://nodemailer.com/transports/
- https://nodemailer.com/dkim/
- https://nodemailer.com/errors/
- https://nodemailer.com/guides/testing-with-ethereal
- https://github.com/nodemailer/nodemailer
- https://raw.githubusercontent.com/nodemailer/nodemailer/master/lib/smtp-connection/index.js
- https://raw.githubusercontent.com/nodemailer/nodemailer/master/lib/smtp-transport/index.js
- https://raw.githubusercontent.com/nodemailer/nodemailer/master/lib/mime-node/index.js
- https://raw.githubusercontent.com/nodemailer/nodemailer/master/lib/sendmail-transport/index.js
- https://raw.githubusercontent.com/nodemailer/nodemailer/master/lib/ses-transport/index.js
- https://raw.githubusercontent.com/nodemailer/nodemailer/master/lib/stream-transport/index.js
- https://registry.npmjs.org/nodemailer/latest
- https://api.npmjs.org/downloads/point/last-week/nodemailer,mjml,mailparser,mimetext,resend,emailjs,nodemailer-mock,react-email
- https://api.npmjs.org/downloads/point/last-week/@types/nodemailer
- https://github.com/nodemailer/nodemailer/issues/1042
- https://github.com/nodemailer/nodemailer/issues/386
- https://github.com/nodemailer/nodemailer/issues/1089

**Other Node packages**
- https://github.com/eleith/emailjs · https://registry.npmjs.org/emailjs/latest
- https://www.npmjs.com/package/@sendgrid/mail · https://raw.githubusercontent.com/sendgrid/sendgrid-nodejs/main/packages/mail/README.md
- https://resend.com/docs/api-reference/emails/send-email · https://api.npmjs.org/downloads/point/last-week/resend
- https://github.com/nodemailer/mailparser
- https://github.com/resend/react-email · https://api.npmjs.org/downloads/point/last-week/@react-email/render
- https://github.com/mjmlio/mjml · https://github.com/mjmlio/mjml/releases · https://registry.npmjs.org/mjml/latest · https://api.npmjs.org/versions/mjml/last-week · https://www.npmjs.com/package/mjml
- https://github.com/muratgozel/MIMEText · https://api.npmjs.org/downloads/point/last-week/mimetext
- https://github.com/doublesharp/nodemailer-mock · https://github.com/eclass/nodemailer-mock
- https://ethereal.email/ · https://ethereal.email/faq

**Python stdlib**
- https://docs.python.org/3/library/smtplib.html
- https://docs.python.org/3/library/email.message.html
- https://docs.python.org/3/library/email.policy.html
- https://docs.python.org/3/library/email.utils.html
- https://docs.python.org/3/library/email.compat32-message.html
- https://docs.python.org/3/library/ssl.html
- https://raw.githubusercontent.com/python/cpython/main/Lib/smtplib.py
- https://raw.githubusercontent.com/python/cpython/main/Lib/ssl.py
- https://raw.githubusercontent.com/python/cpython/main/Lib/email/generator.py
- https://github.com/python/cpython/issues/102988 (CVE-2023-27043)
- https://access.redhat.com/articles/7051467
- https://bugzilla.redhat.com/show_bug.cgi?id=2196183
- https://www.wiz.io/vulnerability-database/cve/cve-2023-27043
- https://www.cvedetails.com/cve/CVE-2023-27043/

**Python third-party**
- https://aiosmtplib.readthedocs.io/en/stable/ · /reference.html · /usage.html
- https://github.com/cole/aiosmtplib · https://pypistats.org/api/packages/aiosmtplib/recent
- https://docs.djangoproject.com/en/5.2/topics/email/
- https://docs.djangoproject.com/en/5.2/ref/settings/
- https://docs.djangoproject.com/en/6.1/releases/6.0/
- https://raw.githubusercontent.com/django/django/main/django/core/mail/message.py
- https://raw.githubusercontent.com/django/django/main/django/core/mail/backends/smtp.py
- https://forum.djangoproject.com/t/deprecating-or-changing-how-django-core-mail-handles-fail-silently/44278
- https://code.djangoproject.com/ticket/27210 · /29430 · /23944 · /26210
- https://groups.google.com/g/django-developers/c/2zf9GQtjdIk
- https://pypistats.org/api/packages/django/recent
- https://github.com/pallets-eco/flask-mail · https://pypi.org/project/Flask-Mail/ · https://pypistats.org/packages/flask-mail
- https://github.com/kootenpv/yagmail · https://pypistats.org/api/packages/yagmail/recent
- https://red-mail.readthedocs.io/en/latest/ · https://pypi.org/project/redmail/
- https://pypi.org/project/emails/ · https://pypi.org/project/envelopes/

**PHP**
- https://www.php.net/manual/en/function.mail.php
- https://www.php.net/manual/en/context.ssl.php
- https://github.com/PHPMailer/PHPMailer
- https://github.com/PHPMailer/PHPMailer/security/advisories
- https://github.com/PHPMailer/PHPMailer/blob/master/src/PHPMailer.php
- https://raw.githubusercontent.com/PHPMailer/PHPMailer/master/src/SMTP.php
- https://raw.githubusercontent.com/PHPMailer/PHPMailer/master/changelog.md
- https://packagist.org/packages/phpmailer/phpmailer
- https://github.com/PHPMailer/PHPMailer/security/advisories/GHSA-4pc3-96mx-wwc8
- https://github.com/advisories/GHSA-5f37-gxvh-23v6
- https://www.fortinet.com/blog/threat-research/analysis-of-phpmailer-remote-code-execution-vulnerability-cve-2016-10033
- https://github.com/PHPMailer/PHPMailer/wiki/About-the-CVE-2016-10033-and-CVE-2016-10045-vulnerabilities
- https://symfony.com/doc/current/mailer.html
- https://symfony.com/doc/current/components/mime.html
- https://packagist.org/packages/symfony/mailer
- https://raw.githubusercontent.com/symfony/mailer/7.3/Transport/Smtp/SmtpTransport.php
- https://raw.githubusercontent.com/symfony/mailer/7.3/Transport/Smtp/EsmtpTransport.php
- https://raw.githubusercontent.com/symfony/mailer/7.3/Transport/Smtp/Stream/SocketStream.php
- https://raw.githubusercontent.com/symfony/mailer/7.3/Transport/AbstractTransport.php
- https://raw.githubusercontent.com/symfony/mailer/7.3/Exception/TransportException.php
- https://raw.githubusercontent.com/symfony/mime/7.3/Message.php
- https://raw.githubusercontent.com/symfony/mime/7.3/Part/AbstractMultipartPart.php
- https://github.com/symfony/symfony/issues/36301 · /40414 · /45594 · /37695 · /32148
- https://symfony.com/blog/the-end-of-swiftmailer
- https://laravel.com/docs/12.x/mail

**Testing infrastructure**
- https://github.com/axllent/mailpit
