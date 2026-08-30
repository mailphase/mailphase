# The Standards Layer of Email Construction and SMTP Submission

## A primary-source dossier on where protocol history leaks into developer-facing APIs

Compiled 2026-08-30. Primary sources fetched from rfc-editor.org, datatracker.ietf.org and iana.org
unless otherwise noted.

---

## 0. Method, evidence grading, and honesty about verification

Every claim below is tagged:

- **[N] Normative standard text** — quoted from the RFC itself, fetched this session. Section numbers
  were read out of the fetched document, not recalled.
- **[D] Documented implementation behavior** — vendor/OS documentation, man pages, IANA registry rows.
  Real, citable, but not IETF-normative.
- **[I] Inference** — my analysis connecting the two. Not authority. Where I infer an API consequence
  from a standard, the standard is cited and the inference is marked.

**A methodological caveat that matters.** The fetch tooling available in this session imposes a
content-length ceiling of roughly 110–120 KB per document. RFC 5321 is ~234 KB, RFC 2821 ~192 KB, and
RFC 1123 ~245 KB. Every rendering I tried (rfc-editor `.txt`, rfc-editor `.html`, datatracker
htmlized, a third-party reader proxy, a Japanese bilingual mirror, a forum repost, an O'Reilly
excerpt, and a per-section 1990s mirror) truncated RFC 5321 somewhere between §3.9 and §4.2.4.
Consequently **the second half of RFC 5321 (§4.2.5 onward, §4.5.3.1, §4.5.4.x, all of §6) could not be
read in the original this session.** Where I needed those, I fell back to (a) the *table of contents*
of RFC 5321 — which I did see repeatedly and which fixes section numbers and titles authoritatively —
plus (b) the predecessor text in RFC 821 / RFC 1123 which I *could* read in full, plus (c) an
IETF-hosted secdir review of `draft-ietf-emailcore-rfc5321bis-31` and (d) an O'Reilly book page
quoting RFC 2821 §6.1. Section 13 lists exactly what remains unverified. I have not invented a single
section number: every number below was either read from fetched body text or from a fetched table of
contents, and I say which.

---

# PART I — SMTP: RFC 821 → RFC 2821 → RFC 5321

## 1.1 The founding abstraction: the envelope is not the message

**[N] RFC 5321 §2.3.1 (Mail Objects):**

> "SMTP transports a mail object. A mail object contains an envelope and content."

> "The SMTP envelope is sent as a series of SMTP protocol units (described in Section 3). It consists
> of an originator address (to which error reports should be directed), one or more recipient
> addresses, and optional protocol extension material."

> "The SMTP content is sent in the SMTP DATA protocol unit and has two parts: the header section and
> the body."

This is the single most consequential sentence-pair in the whole corpus. **The envelope originator is
defined by its function — "to which error reports should be directed" — not by its relationship to
anything in the header section.** There is no normative requirement anywhere in RFC 5321 that the
envelope sender equal the `From:` header, or that the envelope recipients equal `To:` + `Cc:`.

**What is left to implementations:** literally the entire mapping between the two layers. RFC 5321
never says how a submission client should derive `MAIL FROM` from a message, nor how to derive
`RCPT TO` from `To:`/`Cc:`/`Bcc:`.

**[I] API consequence.** Every mail library has to invent this mapping, and they disagree. The
observable symptoms are: `from` vs `sender` vs `return_path` vs `envelope_from` as separate
constructor arguments (Python `smtplib.send_message` derives the envelope from headers; Nodemailer has
both `from` and `envelope`; PHPMailer has `From` and `Sender`); bounces arriving at an address the
developer never set; and the perennial "why does the recipient see a different sender than I set"
question, which is `Return-Path:` (envelope) versus `From:` (header) surfacing in a client UI.

## 1.2 The transaction: three commands, three buffers

**[N] RFC 5321 §3.3 (Mail Transactions):**

> "There are three steps to SMTP mail transactions. The transaction starts with a MAIL command that
> gives the sender identification... A series of one or more RCPT commands follows, giving the receiver
> information. Then, a DATA command initiates transfer of the mail data and is terminated by the 'end
> of mail' data indicator, which also confirms the transaction."

> "A mail transaction involves several data objects that are communicated as arguments to different
> commands. The reverse-path is the argument of the MAIL command, the forward-path is the argument of
> the RCPT command, and the mail data is the argument of the DATA command."

**[N] RFC 5321 §4.1.1.2 (MAIL):**

> "This command clears the reverse-path buffer, the forward-path buffer, and the mail data buffer, and
> it inserts the reverse-path information from its argument clause into the reverse-path buffer."

**[N] RFC 5321 §4.1.1.3 (RCPT):**

> "This command appends its forward-path argument to the forward-path buffer; it does not change the
> reverse-path buffer nor the mail data buffer."

So the protocol is an **accumulator state machine**: exactly one reverse-path, N forward-paths, one
body. Note the asymmetry — `MAIL` *replaces*, `RCPT` *appends*.

**[N] RFC 5321 §4.1.4 (Order of Commands)** establishes that a `MAIL` command begins a transaction and
that the client must complete or reset the current transaction before issuing another `MAIL`.

**[I] API consequence.** The "one envelope sender, many recipients, one body" shape is why a `send()`
call that accepts `to`, `cc`, `bcc` as arrays and a single `from` string maps cleanly onto SMTP — and
why *per-recipient customization* (personalized bodies, per-recipient VERP return paths) requires N
separate transactions, which is invisible in the API but visible in the bill and in the latency.
Libraries that expose a single `send(message)` hide the fact that a 500-recipient send may be one
transaction (all recipients share one body, one envelope sender) or 500 transactions (each gets its
own). Provider APIs disagree loudly here: some treat one API call = one message to N recipients who
all see each other; others fan out silently.

## 1.3 Reply code theory: the client must never read the text

**[N] RFC 5321 §4.2.1 (Reply Code Severities and Theory)** defines the first digit as
"1yz (positive preliminary reply), 2yz (positive completion reply), 3yz (positive intermediate reply),
4yz (transient negative completion reply), and 5yz (permanent negative completion reply)", and the
second digit as "x0z (syntax), x1z (information), x2z (connections), x3z (unspecified), x4z
(unspecified), x5z (mail system)."

The operative constraint:

> "The client MUST determine its next action based on the code returned; testing of the text (to see
> whether it begins with a specific string) is explicitly not permitted."

**[N] Verified erratum:** RFC 5321 Errata ID 4198 (status *Verified*) corrects §4.2, which incorrectly
said "receiver-SMTP" where it should say "sender-SMTP" tests response codes. (Fetched from the RFC
Editor errata listing for RFC 5321.)

**[N] RFC 3463** (*Enhanced Mail System Status Codes*) layers a second code on top:
`status-code = class "." subject "." detail`, `class = "2"/"4"/"5"`, with subjects
X.0 Other/Undefined, X.1 Addressing, X.2 Mailbox, X.3 Mail System, X.4 Network and Routing,
X.5 Mail Delivery Protocol, X.6 Message Content or Media, X.7 Security or Policy. Examples:
X.1.1 "The mailbox specified in the address does not exist"; X.2.2 "The mailbox is full because the
user has exceeded a per-mailbox administrative quota"; X.7.1 "The sender is not authorized to send to
the destination".

**[I] API consequence — the biggest single source of bad retry logic in the wild.** The standard gives
you a clean binary (4xx = try again later, 5xx = never), and *forbids* string matching. Real
deployments violate the spirit constantly: Gmail's "421-4.7.0 Try again later" versus
"550-5.7.1 Our system has detected an unusual rate of unsolicited mail" carry radically different
operational meaning that the three digits do not encode. So library authors and ESP backends parse the
free text anyway — building the regex-over-bounce-text industry that RFC 5321 §4.2.1 explicitly
prohibits. The API-level tell is the presence of a `bounce_classification` or `smtp_reason` field in
provider webhooks: that field only exists because the code space is too coarse and the enhanced codes
of RFC 3463 are unevenly deployed. Note also that a `4xx` in a *synchronous* API (`send()` returns an
error) is retriable by the caller; a `4xx` seen by a queueing MTA is retried by the MTA and the caller
never learns. Libraries that wrap `smtplib` surface `SMTPRecipientsRefused`/`SMTPSenderRefused` as
exceptions, which conflates "this call failed" with "this address is permanently dead."

## 1.4 The final `250`: responsibility transfer

This is the load-bearing semantic of the entire protocol.

**[N] RFC 5321 §3.3, and again verbatim in §4.1.1.4 (DATA):**

> "In sending a positive '250 OK' completion reply to the end of data indication, the receiver takes
> full responsibility for the message (see Section 6.1)."

**[N] RFC 5321 §4.1.1.4 (DATA):**

> "The mail data are terminated by a line containing only a period, that is, the character sequence
> '<CRLF>.<CRLF>'."

RFC 821 §4.1.1 already had the transparency rule in the same shape:

**[N] RFC 821 §4.1.1:** "Before sending a line of mail text the sender-SMTP checks the first character
of the line. If it is a period, one additional period is inserted" — the origin of dot-stuffing.

**[N-secondary] RFC 2821 §6.1**, quoted verbatim by O'Reilly's *sendmail Performance Tuning* §3.2:

> "When the receiver-SMTP accepts a piece of email (by sending a '250 OK' message in response to
> DATA), it is accepting responsibility for delivering or relaying the message. It must take this
> responsibility seriously. It MUST NOT lose the message for frivolous reasons, such as because the
> host later crashes or because of a predictable resource shortage."

**[D] Corroboration that this text survives into RFC 5321 §6.1 and its successor:** the IETF
Security Directorate Last Call review of `draft-ietf-emailcore-rfc5321bis-31` (Donald E. Eastlake 3rd,
2024-10-11, hosted on datatracker) critiques §6.1 precisely on the ground that "frivolous reasons" is
too vague for a normative MUST NOT. The reviewer's citation confirms the phrase lives at §6.1.

**[I] API consequence — "accepted ≠ delivered", formalized.** The `250` is a *transfer of custody*,
not a delivery confirmation. Every API that returns a message ID and HTTP 202 is modeling exactly this
`250`. The consequence for developers is that:

1. A successful `send()` return value is semantically identical to "some other party has promised to
   try." Nothing more. PHP's manual states this outright (see §8.3).
2. Delivery success/failure arrives **later, out of band, over a different channel** (a DSN email, or a
   webhook). This is not an API design failing; it is a faithful reflection of §6.1.
3. There is no protocol-level way to make it synchronous. LMTP (Part VII) is the only mainstream
   protocol that moves per-recipient status to after-DATA, and it is explicitly forbidden on port 25.

## 1.5 The duplicate-message hole nobody can close

**[N] RFC 1047**, *Duplicate Messages and SMTP*, Craig Partridge, February 1988:

> "There is a point in the process of delivering a message where the receiving mailer knows it has
> accepted the message but the sending mailer is still not sure the message has been reliably
> delivered."

If the connection breaks after the receiver has committed but before the sender reads the `250`,
"the sending mailer will be forced to re-deliver the message, even though the message has already been
received and delivered by the receiving mailer." Partridge's mitigations: receivers should
"acknowledge the final dot as soon as possible and do more complex processing of the message later";
and "the timeout for reply to the final dot should probably be at least 5 minutes and a timeout of 10
minutes would not be unreasonable."

**[I] API consequence.** SMTP is an at-least-once protocol with no idempotency key. There is no
`Idempotency-Key` in SMTP; `Message-ID` is the *only* de-duplication handle, and it is generated by
the sender and is not required to be checked by anyone. This is why:

- Provider HTTP APIs *do* offer idempotency keys — they are patching a hole the underlying transport
  cannot close.
- A library that generates a fresh `Message-ID` on every retry converts one duplicate into two
  distinct messages, defeating any downstream dedup. **Message-ID must be generated once, at
  composition time, and reused across retries.** Libraries that generate it lazily inside `send()` get
  this wrong.
- Long "content filtering after the dot" (antivirus, LLM classifiers) increases the duplicate window,
  which is exactly what RFC 1047 warned against 38 years ago.

## 1.6 Retry timing

RFC 5321's table of contents (fetched) lists **§4.5.4 "Retry Strategies"** and **§4.5.4.1 "Sending
Strategy"**. I could not read their bodies. The text they inherit is readable in the Host Requirements
RFC:

**[N] RFC 1123 §5.3.1.1 (Sending Strategy):**

> "The sender MUST delay retrying a particular destination after one attempt has failed."

> "In general, the retry interval SHOULD be at least 30 minutes"

> "the give-up time generally needs to be at least 4-5 days."

**[I]** RFC 5321 §4.5.4.1 carries this forward essentially unchanged; this is the origin of the "your
mail has been queued for 4 hours / we will keep trying for 5 days" warning DSN convention. The MUST is
on *delaying*, not on any particular schedule — i.e. the standard forbids tight retry loops but
declines to specify backoff.

**[I] API consequence.** The retry policy lives in the MTA, not in the library, and this is why an
application-level `send()` that returns 4xx must *not* be retried immediately by the application — the
application would be violating a MUST that was written for MTAs, and would be racing a queue it cannot
see. Application-level retry after a 4xx *from a submission server* is doubly dangerous: the
submission server may have accepted a partial transaction. The correct application behavior after a
4xx is bounded exponential backoff with a Message-ID preserved across attempts. Very few libraries
document this.

## 1.7 Size limits

**[N] RFC 821 §4.5.3 "SIZES" (read in full):**

> "user: The maximum total length of a user name is 64 characters."
> "domain: The maximum total length of a domain name or number is 64 characters."
> "path: The maximum total length of a reverse-path or forward-path is 256 characters"
> "command line: The maximum total length of a command line including the command word and the <CRLF>
> is 512 characters."
> "reply line: The maximum total length of a reply line including the reply code and the <CRLF> is 512
> characters."
> "text line: The maximum total length of a text line including the <CRLF> is 1000 characters"
> "recipients buffer: The maximum total number of recipients that must be buffered is 100 recipients."

**[N] RFC 5321 §4.5.3.1**, partially recovered (quoted in the `smtp-address-validator` project README):

> "To the maximum extent possible, implementation techniques that impose no limits on the length of
> these objects should be used."

RFC 5321's TOC (fetched) confirms §4.5.3.1 has numbered subsections. **[I]/[unverified]** RFC 5321
raises the domain limit from 64 to 255 octets while keeping local-part at 64 and path at 256; this is
the universally cited basis for the "254-character maximum email address" figure (256-octet path minus
the two angle brackets). I could not read §4.5.3.1.1/.2/.3 directly — see §13.

**[N] RFC 1870** (*SMTP Service Extension for Message Size Declaration*): the `SIZE` EHLO keyword takes
"one optional parameter... a decimal number indicating the fixed maximum message size in bytes that
the server will accept"; the `MAIL ... SIZE=nnn` value is explicitly **an estimate**: "the declared
message size is a client's estimate of the message size for a particular message", and "since exact
computation of the message size may be infeasible, the client may use a heuristically-derived
estimate." Errors are 552 (exceeds fixed maximum) and 452 (insufficient system storage). Critically:
"A server is permitted, but not required, to accept a message which is, in fact, larger than declared
in the extended MAIL command," and servers may still reject after DATA.

**[I] API consequence.** Four different, non-equivalent size limits exist and libraries conflate them:
(1) the RFC 5322 998-octet *line* limit; (2) the 1000-octet SMTP *text line* limit including CRLF;
(3) the server's advertised SIZE maximum; (4) the base64 inflation factor of ~4/3 plus per-line
overhead. A developer who attaches a 20 MB file to a service advertising `SIZE 26214400` will still be
rejected, because base64 makes it ~27 MB. Libraries almost never pre-check against the advertised
`SIZE` value even though it is right there in the EHLO response; and per RFC 1870, even a passing
check is not binding. This is why "message too large" surfaces at DATA time — the worst possible
moment, after the whole body was uploaded.

## 1.8 The null reverse-path

**[N] RFC 5321 §3.6.3:**

> "When such a message is transmitted, the reverse-path MUST be set to null (see Section 4.5.5 for
> additional discussion). A MAIL command with a null reverse-path appears as follows: MAIL FROM:<>"

**[N] RFC 3464 §2:** "Whenever an SMTP transaction is used to send a DSN, the MAIL FROM command MUST
use a NULL return address, i.e., 'MAIL FROM:<>'."

**[I] API consequence.** `<>` is a legal envelope sender and an *illegal* `From:` header value. Any
library that models "the sender" as one string cannot express a bounce. This is why receiving-side
libraries choke on bounces (empty envelope sender → `None`/`""`/exception) and why SPF needed a
special rule for it (§10.2). It is also the reason auto-responder loops are preventable at all: a
correct auto-responder must refuse to reply to `MAIL FROM:<>`.

## 1.9 Trace fields and Return-Path

**[N] RFC 5321 §4.4 (Trace Information):** a server accepting a message prepends a `Received:` trace
record identifying sender, receiver and timestamp; at final delivery exactly one `Return-Path:` field
is prepended, and multiple `Return-Path:` header fields are prohibited.

**[I] API consequence.** `Return-Path:` is *materialized from the envelope at delivery*. Application
code that sets a `Return-Path:` header at composition time is doing something the standard does not
contemplate — the final MTA will prepend its own. Yet several libraries expose `Return-Path` as a
settable header, and some MSPs interpret it as a request to set the envelope sender. This is a pure
naming leak: the header exists to *record* the envelope, but its name reads like a control knob.

---

# PART II — MESSAGE FORMAT: RFC 822 → RFC 2822 → RFC 5322

## 2.1 Line length: two numbers, both wrong for you

**[N] RFC 5322 §2.1.1 (Line Length Limits):**

> "Each line of characters MUST be no more than 998 characters, and SHOULD be no more than 78
> characters, excluding the CRLF."

**[N] RFC 5322 §2.3 (Body):** "CR and LF MUST only occur together as CRLF; they MUST NOT appear
independently in the body."

**[I] API consequence.** Two limits with different strengths (MUST 998 / SHOULD 78) and a third
(SMTP's 1000-with-CRLF) that is not the same number. Concretely: a JSON payload or a long URL inside a
plain-text body silently violates the MUST unless the library applies quoted-printable soft line
breaks. This is *the* reason `quoted-printable` exists in modern messages that are pure ASCII: not to
encode 8-bit characters, but to fold long lines. Libraries that default to `7bit` and do not wrap will
produce messages that some MTAs truncate or wrap themselves — and if the message was DKIM-signed
first, the MTA's wrapping breaks the signature (§10.1).

## 2.2 Header syntax and folding

**[N] RFC 5322 §2.2:** "A field name MUST be composed of printable US-ASCII characters (i.e.,
characters that have values between 33 and 126, inclusive), except colon."

**[N] RFC 5322 §2.2.3 (Long Header Fields):**

> "The general rule is that wherever this specification allows for folding white space (not simply WSP
> characters), a CRLF may be inserted before any WSP."

> "Unfolding is accomplished by simply removing any CRLF that is immediately followed by WSP."

**[I] API consequence — header injection.** Because a header field ends at a CRLF *not* followed by
WSP, any user-controlled string interpolated into a header that contains a bare CRLF terminates the
field and starts a new one. This is the classic email header injection vulnerability. The standard
gives libraries no help: it defines the grammar but assigns no one the duty to sanitize. The result is
that sanitization lives in wildly different places — PHP's manual pushes it onto the caller ("If
outside data are used to compose this header, the data should be sanitized so that no unwanted headers
could be injected"), while Python's `email` package moved to a policy framework that raises on
embedded newlines. A second consequence: *folding is a serialization decision, not part of the value.*
A library that folds a header at a different column than the signer used will break DKIM `simple`
header canonicalization (§10.1).

## 2.3 Addresses: display names, groups, and the obsolete grammar

**[N] RFC 5322 §3.4 (Address Specification):** `display-name = phrase`;
`angle-addr = [CFWS] "<" addr-spec ">" [CFWS]`; `group = display-name ":" [group-list] ";" [CFWS]`.

**[N] RFC 5322 §4 (Obsolete Syntax):**

> "Though these syntactic forms MUST NOT be generated according to the grammar in section 3, they MUST
> be accepted and parsed by a conformant receiver."

**[N] RFC 6854** (*Update to Internet Message Format to Allow Group Syntax in the "From:" and "Sender:"
Header Fields*, updates RFC 5322) redefines, in §2.1:
`from = "From:" (mailbox-list / address-list) CRLF`,
`sender = "Sender:" (mailbox / address) CRLF`,
`reply-to = "Reply-To:" address-list CRLF`, and in §2.2 the corresponding `Resent-` forms.
§3 restricts this sharply: the group form "is only for Limited Use", and "user agents SHOULD NOT
permit the use of groups in those fields in outgoing messages."

**[I] API consequence — asymmetric grammars.** A conformant *generator* targets §3's strict grammar; a
conformant *parser* must accept §4's obsolete forms plus RFC 6854's groups. Almost no library exposes
this asymmetry, so a single `parse_address()`/`format_address()` pair is used in both directions and
inevitably either over-rejects on input (breaking on `Undisclosed recipients:;`, on route-addrs, on
nested comments) or emits obsolete forms on output. The `From: undisclosed-recipients:;` construct —
seen constantly on Bcc-only mail — is *only* legal because of RFC 6854, and is exactly the case RFC
6854 §3 tells UAs not to generate. Meanwhile `To: undisclosed-recipients:;` was always legal.

Second consequence: display names containing a comma, a colon, or non-ASCII must be quoted and/or
RFC 2047-encoded, and the two interact badly (§3.7).

## 2.4 Bcc — the three strategies, and why libraries disagree

**[N] RFC 5322 §3.6.3 (Destination Address Fields), quoted in full:**

> "The 'Bcc:' field (where the 'Bcc' means 'Blind Carbon Copy') contains addresses of recipients of the
> message whose addresses are not to be revealed to other recipients of the message. There are three
> ways in which the 'Bcc:' field is used. In the first case, when a message containing a 'Bcc:' field
> is prepared to be sent, the 'Bcc:' line is removed even though all of the recipients (including those
> specified in the 'Bcc:' field) are sent a copy of the message. In the second case, recipients
> specified in the 'To:' and 'Cc:' lines each are sent a copy of the message with the 'Bcc:' line
> removed as above, but the recipients on the 'Bcc:' line get a separate copy of the message containing
> a 'Bcc:' line. (When there are multiple recipient addresses in the 'Bcc:' field, some implementations
> actually send a separate copy of the message to each recipient with a 'Bcc:' containing only the
> address of that particular recipient.) Finally, since a 'Bcc:' field may contain no addresses, a
> 'Bcc:' field can be sent without any addresses indicating to the recipients that blind copies were
> sent to someone."

**[N] RFC 5322 §3.6** header-occurrence table: `bcc` has min 0, max 1 — i.e. Bcc is a *legal header
field in the message format*, and the format spec never says who removes it.

Note what the standard does **not** do: it does not choose. Three strategies are described; none is
made normative. And crucially, the removal is described as happening "when a message containing a
'Bcc:' field is prepared to be sent" — an act attributed to no named component.

**[D] The BSD/sendmail resolution**, from `sendmail(8)`:

> "-t   Read message for recipients. To:, Cc:, and Bcc: lines will be scanned for recipient addresses.
> The Bcc: line will be deleted before transmission."

So in the local-injection path, the *MTA* both reads and deletes Bcc. In the SMTP path, no one is
assigned the job.

**[I] API consequence — the canonical leak.** Bcc must exist in the envelope (`RCPT TO`) and must
*not* exist in the serialized header that reaches other recipients. That means the object model
("a message has a bcc list") and the wire format ("the message text must not contain Bcc") are in
direct conflict, and the library must resolve it at serialization time. Observed divergence:

- Python's `smtplib.send_message()` reads `To`/`Cc`/`Bcc` to build the envelope and **deletes `Bcc`
  and `Resent-Bcc` from the sent copy** — strategy one.
- Libraries that ask you to pass recipients separately from the message text (raw `sendmail(from, to,
  msg)`) place the entire burden on the caller: if you put `Bcc:` in your header string, it goes out
  verbatim to everyone. This is the classic Bcc leak bug.
- Sending through an HTTP provider API with a `bcc` field usually implements strategy one server-side,
  but *some* implement strategy two/three (a separate copy per Bcc recipient), which changes
  Message-ID uniqueness, DKIM signatures, and open-tracking semantics.
- `sendmail -t` implements strategy one at the MTA. `sendmail -t` **plus** explicit command-line
  recipients results in the union, per the man page ("These are added to any recipients specified on
  the command line") — a duplicate-delivery footgun.

**[I]** There is a further asymmetry the RFC creates deliberately: under strategy two the Bcc'd
recipient *does* see a `Bcc:` header naming them. Users' mental model ("Bcc is invisible to everyone")
matches strategy one only. Both are conformant.

## 2.5 Message-ID

**[N] RFC 5322 §3.6.4 (Identification Fields):**

> "The message identifier (msg-id) itself MUST be a globally unique identifier for a message. The
> generator of the message identifier MUST guarantee that the msg-id is unique."

> "The message identifier (msg-id) syntax is a limited version of the addr-spec construct enclosed in
> the angle bracket characters, '<' and '>'. Unlike addr-spec, this syntax only permits the
> dot-atom-text form on the left-hand side of the '@' and does not have internal CFWS anywhere in the
> message identifier."

**[N] RFC 5322 §3.6** occurrence table: `message-id` min 0 / max 1 with a conditional note (it is
required in messages that conform to the strict grammar, optional in obsolete ones).

**[I] API consequence.** Three parties may generate it — the composing library, the submission server
(RFC 6409 §8.3 says the MSA *SHOULD* add or replace it, §6.2), or nobody. That "SHOULD ... replace"
is nasty: a submission server is licensed to *overwrite* a Message-ID it deems syntactically invalid,
which silently breaks any application that stored the ID for threading, dedup or webhook correlation.
Practical rule: generate a syntactically bulletproof `<uuid@your-domain>` yourself so no MSA has an
excuse to replace it. Also note the `dot-atom-text`-only left side: a Message-ID containing a quoted
string or `+` in the wrong place is technically invalid and thus replaceable.

## 2.6 Date and Resent-

**[N] RFC 5322 §3.6** occurrence table: `orig-date` min 1 / max 1 — **`Date:` is mandatory**, as is
`From:` (min 1 / max 1).

**[N] RFC 5322 §3.6.6 (Resent Fields):**

> "Resent fields are strictly informational. They MUST NOT be used in the normal processing of replies
> or other such automatic actions on messages."

> "All of the resent fields corresponding to a particular resending of the message SHOULD be grouped
> together. Each new set of resent fields is prepended to the message; that is, the most recent set of
> resent fields appears earlier in the message."

**[I] API consequence.** `Date:` and `From:` are the only two mandatory headers, and a large fraction
of libraries add `Date` automatically — with the *sending host's* clock and timezone, which leaks
server locality and breaks when clocks drift. RFC 6409 §8.2 lets the MSA add or *correct* a
non-conforming `Date`, so a locally-formatted date may be silently rewritten. `Resent-*` is almost
never modeled in libraries at all despite being the only standard way to express "forward this
unchanged" — so applications reimplement forwarding by re-composing, which destroys DKIM.

---

# PART III — MIME: RFC 2045/2046/2047/2048/2049 AND FRIENDS

## 3.1 The five-part structure and the registration lineage

- RFC 2045 — Format of Internet Message Bodies
- RFC 2046 — Media Types
- RFC 2047 — Message Header Extensions for Non-ASCII Text
- RFC 2048 — **[N]** *"Multipurpose Internet Mail Extensions (MIME) Part Four: Registration
  Procedures"*, BCP, November 1996, **obsoleted by RFC 4288 and RFC 4289** (per the RFC Editor info
  page). **[N]** RFC 4288 was in turn obsoleted by **RFC 6838** ("Media Type Specifications and
  Registration Procedures", BCP 13, January 2013, updated by RFC 9694).
- RFC 2049 — Conformance Criteria and Examples

**[I]** The "MIME is RFC 2045–2049" mental model is already one hop stale on Part Four, and two hops
stale as of RFC 6838. Anyone citing RFC 2048 for a media-type registration is citing a dead document.

## 3.2 MIME-Version and content-transfer-encoding semantics

**[N] RFC 2045 §4:** "Messages composed in accordance with this document MUST include such a header
field, with the following verbatim text: MIME-Version: 1.0"

**[N] RFC 2045 §6.1:** mechanism is `"7bit" / "8bit" / "binary" / "quoted-printable" / "base64" /
ietf-token / x-token`, and "These values are not case sensitive — Base64 and BASE64 and bAsE64 are all
equivalent."

**[N] RFC 2045 §6.2:** "The quoted-printable and base64 encodings transform their input from an
arbitrary domain into material in the '7bit' range." And the composite-type rule: "it is EXPRESSLY
FORBIDDEN to use any encodings other than '7bit', '8bit', or 'binary' with any composite media type"
(i.e. `multipart/*` and `message/*`).

**[N] RFC 2045 §6.7:** "The Quoted-Printable encoding REQUIRES that encoded lines be no more than 76
characters long", with `=` as the soft line break.
**[N] RFC 2045 §6.8:** "The encoded output stream must be represented in lines of no more than 76
characters each."

**[N] RFC 2045 §5.1:** "parameter values are case-sensitive unless otherwise specified for the specific
parameter."

**[I] API consequence.** The composite-type prohibition is why you cannot base64 a whole
`multipart/mixed` to "make it safe" — a trick people reach for constantly. It forces the encoding
decision *down to each leaf part*, which is why message-building APIs are trees of parts each with its
own encoding, rather than one blob with one encoding. It is also why an 8-bit body inside a multipart
forces the *whole message* to be 8-bit at the SMTP layer (the multipart wrapper cannot re-encode it),
which in turn forces the `BODY=8BITMIME` negotiation of §3.8.

Parameter case-sensitivity is a real bug source: `charset=UTF-8` vs `charset=utf-8` is fine (charset
values are defined case-insensitive), but a `boundary` or `name` parameter differing in case is a
different value.

## 3.3 Boundaries

**[N] RFC 2046 §5.1.1 (Common Syntax):**

> "The boundary delimiter MUST NOT appear inside any of the encapsulated parts, on a line by itself or
> as the prefix of any line."

> "Boundary delimiters must not appear within the encapsulated material, and must be no longer than 70
> characters, not counting the two leading hyphens."

> "The CRLF preceding the boundary delimiter line is conceptually attached to the boundary so that it
> is possible to have a part that does not end with a CRLF."

> "implementations must ignore anything that appears before the first boundary delimiter line or after
> the last one."

**[I] API consequence.** The "MUST NOT appear inside" rule is unenforceable without scanning the whole
body, so every library instead generates a high-entropy random boundary and *hopes*. That is a
probabilistic conformance strategy dressed as a deterministic one. The 70-character cap is the reason
boundaries look like `----=_Part_0_1234567890.9876543210` rather than a full UUID chain. The
"CRLF belongs to the boundary" rule is the reason trailing-newline handling differs between libraries
and the reason DKIM body canonicalization (§10.1) had to define exactly what to do with trailing
CRLFs. The preamble rule is why "This is a multi-part message in MIME format." exists — pure
1990s courtesy text that every library still emits.

## 3.4 multipart/alternative: last is best

**[N] RFC 2046 §5.1.4:** "the alternatives appear in an order of increasing faithfulness to the
original content"; "Receiving user agents should pick and display the last format they are capable of
displaying."

**[N] RFC 2046 §5.1.3 / §5.1.7:** unrecognized `multipart` subtypes are treated as `multipart/mixed`.

**[N] RFC 2049 §2** (conformance): a conformant UA must "Recognize the 'alternative' subtype, and
avoid showing the user redundant parts of multipart/alternative mail."

**[I] API consequence — an ordering rule that is not obvious from the API.** `text/plain` must come
*first* and `text/html` *last*. An API with named fields (`text=`, `html=`) hides the ordering and gets
it right; an API where you append parts to a list (`msg.attach(html); msg.attach(plain)`) lets you get
it exactly backwards, and the failure mode is silent — HTML-capable clients render the plain-text
version. The rule is also frequently misremembered as "first is preferred" because that is how
`Accept:` headers and `multipart/related`'s `start` parameter behave.

## 3.5 multipart/related and cid:

**[N] RFC 2387 §3.1:** "The type parameter must be specified and its value is the MIME media type of
the 'root' body part."
**[N] RFC 2387 §3.2:** "If not present the 'root' is the first body part in the Multipart/Related
entity. The 'root' is the element the applications processes first."

**[N] RFC 2392** (*Content-ID and Message-ID Uniform Resource Locators*) §2:
`cid-url = "cid" ":" content-id`; `mid-url = "mid" ":" message-id [ "/" content-id ]`. And:

> "A 'cid' URL is converted to the corresponding Content-ID message header [MIME] by removing the
> 'cid:' prefix, converting the % encoded character to their equivalent US-ASCII characters, and
> enclosing the remaining parts with an angle bracket pair, '<' and '>'."

> "Since addr-spec in a Message-ID or Content-ID might contain characters not allowed within a URL;
> any such character (including '/', which is reserved within the 'mid' scheme) must be hex-encoded
> using the %hh escape mechanism"

**[I] API consequence — the angle-bracket trap.** The `Content-ID:` header value has angle brackets;
the `cid:` URL does not. Half of all inline-image bugs are one side including the brackets and the
other not. Libraries paper over this with an `add_related(img, cid="logo")` helper that adds brackets
to the header and strips them from the URL — but the moment a developer hand-writes
`<img src="cid:<logo>">` it breaks. RFC 2392 additionally requires percent-encoding of URL-unsafe
characters in the CID, which essentially no library does, so a CID containing `+` or `/` is a latent
bug.

Second consequence: the correct nesting for "HTML with inline images plus a real attachment" is
`multipart/mixed( multipart/related( multipart/alternative(plain, html), image ), attachment )`. Every
level exists for a reason from a different RFC, and no API makes that tree obvious. Getting it wrong
produces the classic "Outlook shows the image as an attachment instead of inline."

## 3.6 Content-Disposition

**[N] RFC 2183**, *"Communicating Presentation Information in Internet Messages: The Content-Disposition
Header Field"*, Standards Track, August 1997. §2:
`disposition-type := "inline" / "attachment" / extension-token`, with parameters `filename`,
`creation-date`, `modification-date`, `read-date`, `size`.

**[N] RFC 2183 §2.3 (The Filename Parameter):** "The sender may want to suggest a filename to be used
if the entity is detached"; "It is important that the receiving MUA not blindly use the suggested
filename."; "The receiving MUA SHOULD NOT respect any directory path information that may seem to be
present in the filename parameter."

**[N] RFC 2183 §5 (Security Considerations)** warns about "Creating startup files (e.g., '.login').
Creating or overwriting system files (e.g., '/etc/passwd')" and: "In general, the receiving MUA should
not name or place the file such that it will get interpreted or executed without the user explicitly
initiating the action."

**[I] API consequence.** `filename` is *advisory* and duplicated by the legacy `name` parameter on
`Content-Type`. Libraries set both, receivers disagree about which wins, and the disposition type is
only a hint — an image with `Content-Disposition: attachment` may still render inline in some
webmail. Meanwhile the security duty is assigned to the *receiver*, so sending libraries happily emit
`filename="../../etc/passwd"`, and any application that saves attachments using the supplied name has
a path traversal vulnerability that the RFC warned about in 1997.

## 3.7 The parameter-encoding schism: RFC 2231 vs RFC 2047

This is the sharpest, most under-appreciated leak in the whole MIME stack.

**[N] RFC 2047 §5** lists the *only* legal positions for an encoded-word: replacing a `text` token in
an unstructured field (Subject, Comments), inside a `comment`, and as a `word` within a `phrase`
(e.g. a display name). And the prohibitions:

> "An 'encoded-word' MUST NOT appear in any portion of an 'addr-spec'"
> "MUST NOT appear within a 'quoted-string'"
> "MUST NOT be used in parameter of a MIME Content-Type or Content-Disposition field"

**[N] RFC 2047 §2:** "An 'encoded-word' may not be more than 75 characters long, including 'charset',
'encoding', 'encoded-text', and delimiters"; "each line of a header field that contains one or more
'encoded-word's is limited to 76 characters"; and "A multi-octet character may not be split across
adjacent 'encoded-word's."

**[N] RFC 2231**, *"MIME Parameter Value and Encoded Word Extensions: Character Sets, Languages, and
Continuations"*, updates RFC 2045, RFC 2047, RFC 2183. It states the problem plainly:

> "MIME headers, like the RFC 822 headers they often appear in, are limited to 7bit US-ASCII, and the
> encoded-word mechanisms of RFC 2047 are not available to parameter values."

§3 gives continuations: "The asterisk character ('*') followed by a decimal count is employed to
indicate that multiple parameters are being used to encapsulate a single parameter value", e.g.
`URL*0="ftp://"; URL*1="cs.utk.edu/pub/..."`.
§4 gives charset/language: "Asterisks ('*') are reused to provide the indicator that language and
character set information is present and encoding is being used. A single quote (''') is used to
delimit the character set and language information at the beginning of the parameter value", e.g.
`title*=us-ascii'en-us'This%20is%20%2A%2A%2Afun%2A%2A%2A`.
§4.1 combines them: `title*0*=us-ascii'en'This%20is%20even%20more%20`, and "The first segment of a
continuation MUST be encoded if language and character set information are given."

**[I] API consequence — everyone does the illegal thing.** A non-ASCII attachment filename is
*required* by RFC 2231 to be encoded as `filename*=UTF-8''%E2%80%A6`, and is *forbidden* by RFC 2047
§5 to be encoded as `filename="=?UTF-8?B?...?="`. And yet the RFC 2047 form is what a large share of
mail clients historically emitted and still parse, because early Outlook/Exchange did it. The result
is that mature libraries emit **both** parameters (`filename="fallback.pdf"; filename*=UTF-8''real%20name.pdf`)
— a deliberate protocol violation as compatibility insurance. When a developer asks "why is my
attachment named `=?UTF-8?B?...?=` in the recipient's client", the answer is a 29-year-old
specification conflict between two RFCs that update each other. The same schism exists on the HTTP
side (`Content-Disposition` in RFC 6266), which is why the confusion is portable.

A second, subtler consequence: RFC 2047's 75-character cap means a long non-ASCII Subject must be
split into multiple encoded-words at *character* boundaries, never mid-code-point. Naive
implementations that base64 a UTF-8 string and then chop the base64 at 75 chars produce mojibake.
This is a classic hand-rolled-encoder bug.

## 3.8 8BITMIME, BINARYMIME and CHUNKING

**[N] RFC 6152**, *"SMTP Service Extension for 8-bit MIME Transport"*, **STD 71**, obsoletes RFC 1652.
EHLO keyword `8BITMIME`; `body-value = "7BIT" / "8BITMIME"`. Critically:

> "the length of each line (number of octets between two CR-LF pairs) is still subject to SMTP server
> line length restrictions (which can allow as few as 1000 octets, inclusive of the CR-LF pair, on a
> single line)."

Client options when 8-bit cannot be transported: "it may implement a gateway transformation to convert
the message into valid 7-bit MIME, or second, it may treat the barrier to 8-bit as a permanent error."

**[N] RFC 3030**, *"SMTP Service Extensions for Transmission of Large and Binary MIME Messages"*.
§2 defines `bdat-cmd ::= "BDAT" SP chunk-size [ SP end-marker ] CR LF`, `end-marker ::= "LAST"`,
motivated by "a performance-based desire to eliminate the requirement that the message be scanned for
'CR LF . CR LF' sequences upon sending and receiving to detect the end of message." §3 defines
`BINARYMIME` with `body-value ::= "7BIT" / "8BITMIME" / "BINARYMIME"` and the hard rule:
"BINARYMIME cannot be used with the DATA command. If a DATA command is issued after a MAIL command
containing the body-value of 'BINARYMIME', a 503 'Bad sequence of commands' response MUST be sent."
Error handling: "A 250 response MUST be sent to each successful BDAT data block within a mail
transaction. If a 5XX or 4XX code is received by the sender-SMTP in response to a BDAT chunk, the
transaction should be considered failed and the sender-SMTP MUST NOT send any additional BDAT
segments."

**[I] API consequence.** `8BITMIME` removes the *encoding* requirement but not the *line-length*
requirement — a distinction almost universally missed. A UTF-8 body sent as `8bit` over an 8BITMIME
session still MUST be line-wrapped under 998/1000 octets, so you still need quoted-printable or manual
folding for long lines. Second: `BINARYMIME`+`CHUNKING` is the only path that removes both dot-stuffing
and line limits, but it is rarely deployed and cannot fall back to `DATA` within the same transaction.
Third: BDAT changes the reply model from "one reply at the end" to "one reply per chunk", which most
client libraries do not implement, so `CHUNKING` support in an SMTP client is a genuine code-path fork,
not a flag.

---

# PART IV — INTERNATIONALIZATION (EAI)

## 4.1 The framework

**[N] RFC 6530**, *"Overview and Framework for Internationalized Email"*, obsoletes RFC 4952, RFC 5504,
RFC 5825. §5 enumerates the pieces: the SMTP extension (RFC 6531), UTF-8 headers (RFC 6532), and
"Extensions to delivery status and notification handling to adapt to internationalized addresses
[RFC6533]".

**[N] RFC 6530 §6** on the decisive design change from the experimental series:

> "The key difference between this set of protocols and the experimental set that preceded them
> [RFC5335] [RFC5336] [RFC5337] [RFC5504] [RFC5721] [RFC5738] [RFC5825] is that the earlier group
> provided a mechanism for in-transit downgrading of messages..."

**[N] RFC 6530 §7.1** on all-or-nothing: an SMTP relay must "Either recognize the format explicitly,
agreeing to do so via an ESMTP option, or Reject the message", and "If the message cannot be forwarded
because the next-hop system cannot accept the extension, it MUST be rejected".

## 4.2 The SMTP extension

**[N] RFC 6531** (obsoletes RFC 5336). §3.1: "The EHLO keyword value associated with this extension is
'SMTPUTF8'"; "One OPTIONAL parameter, SMTPUTF8, is added to the MAIL command. The parameter does not
accept a value." §3.4: "If the envelope or message being sent requires the capabilities of the SMTPUTF8
extension, the SMTPUTF8-aware SMTP client MUST supply the SMTPUTF8 parameter with the MAIL command."
§3.2: "If the SMTPUTF8 SMTP extension is not offered by the SMTP server, the SMTPUTF8-aware SMTP client
MUST NOT transmit an internationalized email address" — with the client's options being MSA-side
transformation per RFC 6409, rejection, or requeue-and-retry. §3.1 also requires:
"Servers offering this extension MUST provide support for, and announce, the 8BITMIME extension
[RFC6152]."

## 4.3 Internationalized headers

**[N] RFC 6532 §3.2** extends the RFC 5322 ABNF: `VCHAR =/ UTF8-non-ascii`, and likewise `ctext`,
`atext`, `qtext`, `text`. Header field *names* stay ASCII. §3.7 defines the `message/global` media
type. §3.5 relaxes MIME's composite-encoding rule: "This specification relaxes that rule -- it allows
newly defined MIME types to permit content-transfer-encoding, and it allows content-transfer-encoding
for message/global." §3.6: "Accordingly, encoded-words SHOULD NOT be used when generating header
fields for messages employing this extension."

**[N] RFC 6533** (*Internationalized Delivery Status and Disposition Notifications*, obsoletes RFC 5337;
updates RFC 3461, 3464, 3798, 6522) defines `message/global-delivery-status` and
`message/global-headers`, and three address forms: `utf-8-addr-xtext` (7-bit safe),
`utf-8-addr-unitext`, and `utf-8-address`. It requires that `utf-8-address` "MUST NOT be used" in
`ORCPT` when the server lacks SMTPUTF8; "utf-8-addr-xtext MUST be used" instead.

**[I] API consequence — internationalization is a *transaction-level* property, not a string property.**
Because RFC 6531 §3.4 makes the `SMTPUTF8` parameter mandatory when needed and RFC 6530 §7.1 makes
non-support a rejection rather than a downgrade, a library cannot treat "a UTF-8 address" as just
another string. It must:
1. detect whether *any* address or header requires SMTPUTF8,
2. check the EHLO response,
3. and, if unsupported, **fail** — there is no standard downgrade path, deliberately.

Almost no mainstream library does step 3 correctly. Python's `smtplib` exposes `SMTPUTF8` as an
explicit option on `send_message`, which is honest but pushes the decision to the caller. The
`message/global` vs `message/rfc822` split means bounce-parsing code must handle two media types.
And RFC 6532 §3.6's "SHOULD NOT use encoded-words" means an EAI-aware sender should *stop* doing the
RFC 2047 encoding it has done for 30 years — while still doing it when talking to non-EAI servers.
That is a runtime-conditional serialization strategy, which no message-object API expresses naturally.

---

# PART V — SUBMISSION: THE SPLIT BETWEEN MSA AND MTA

## 5.1 RFC 4409 → RFC 6409

**[N] RFC 5321 §3.6.3** itself concedes the point: "SMTP, as specified here, is not ideally suited for
this role. A standardized mail submission protocol has been developed that is gradually superseding
practices based on SMTP (see RFC 4409 [18])."

**[N] RFC 6409** (*Message Submission for Mail*, STD 72), §3.1: "Port 587 is reserved for email message
submission as specified in this document."

Mandatory actions (§4): §4.1 general rejection code — "Unless covered by a more precise response code,
response code 554 is to be used to reject."; §4.2 "The MSA MUST ensure that all domains in the SMTP
envelope are fully qualified."; §4.3 "The MSA MUST, by default, issue an error response to the MAIL
command if the session has not been authenticated using [SMTP-AUTH]."

Recommended (§5): §5.1 "An MSA SHOULD reject messages with illegal syntax in a sender or recipient SMTP
envelope address."; §5.2 log errors; §5.3 "Submission servers SHOULD respond to any command (even DATA)
in fewer than 2 minutes."

Optional (§6): §6.1 enforce submission rights on `MAIL FROM`; §6.2 enforce permissions on `RCPT`;
§6.3 "The MSA MAY issue an error response to the DATA command if the submitted message is syntactically
invalid."; §6.4 postmaster; §6.5 "The MSA MAY convert among character sets or string encodings to
improve message usefulness."

Message modifications (§8): §8.1 "The MSA MAY add or replace the 'Sender' field, if the identity of the
sender is known and this is not given in the 'From' field."; §8.2 "The MSA MAY add a 'Date' field to
the submitted message, if it lacks it, or correct the 'Date' field if it does not conform to
[MESSAGE-FORMAT] syntax."; **§8.3 "The MSA SHOULD add or replace the 'Message-ID' field, if it lacks
it, or it is not valid syntax."**; §8.4 transfer-encode; §8.5 sign; §8.6 encrypt; §8.7 resolve aliases;
§8.8 rewrite local parts/domains in the envelope.

**[I] API consequence — the message you send is not the message that is sent.** RFC 6409 §8 is an
explicit license for the submission server to mutate your message: add `Sender:`, correct `Date:`,
*replace* `Message-ID:`, apply transfer encoding, rewrite envelope addresses. Every one of those
mutations is invisible to the sending API and every one of them can break something the application
depends on (Message-ID correlation, DKIM signatures applied client-side, exact byte reproducibility for
audit). The `SHOULD` on Message-ID replacement is the strongest of the set and the most damaging.
This is also why "submission" and "relay" cannot be the same code path even though they speak the same
wire protocol: on port 587 the server is licensed to rewrite; on port 25 it is not (RFC 5321 §2.3.10
defines relays as forwarding "without message modification (except trace headers)").

## 5.2 Ports, TLS, and the STARTTLS stripping problem

**[N] RFC 3207**, *"SMTP Service Extension for Secure SMTP over Transport Layer Security"*. §2: EHLO
keyword `STARTTLS`; §4 the server replies "220 Ready to start TLS". §4.2: "The client MUST discard any
knowledge obtained from the server, such as the list of SMTP service extensions" and "The client SHOULD
send an EHLO command as the first command after a successful TLS negotiation." §4 also constrains
public servers: "A publicly-referenced SMTP server MUST NOT require use of the STARTTLS extension in
order to deliver mail locally", with 530 "Must issue a STARTTLS command first" available otherwise.

**[N] RFC 3207 §6 (Security Considerations)** — the admission that defines the last twenty years of
email security work:

> "A man-in-the-middle attack can be launched by deleting the '250 STARTTLS' response from the server."

**[N] RFC 8314**, *"Cleartext Considered Obsolete: Use of Transport Layer Security (TLS) for Email
Submission and Access"*, updates RFC 1939, 2595, 3501, 5068, 6186, 6409. It defines the `submissions`
service on port 465 with Implicit TLS: "When a TCP connection is established for the 'submissions'
service (default port 465), a TLS handshake begins immediately." Requirements include "MSPs that
support POP, IMAP, and/or Message Submission MUST support TLS access for those protocol servers";
"MUAs MUST NOT treat a session as meeting a minimum level of confidentiality if the server's TLS
certificate cannot be validated"; "MSPs SHOULD deprecate the use of cleartext Mail Access Servers and
Mail Submission Servers as soon as practicable"; "Mail Access Servers and Mail Submission Servers MUST
support TLS 1.2 or later"; and, for the transition, "Clients and servers SHOULD implement both STARTTLS
on port 587 and Implicit TLS on port 465".

**[I] API consequence — the three-way port/TLS enum that every library gets slightly differently.**
Because RFC 3207 admits STARTTLS is strippable and RFC 8314 responds by resurrecting port 465, every
SMTP client library must expose a tri-state that maps imperfectly onto reality:
`secure: true` (implicit TLS/465) vs `requireTLS`/`starttls: required` (587) vs
`starttls: opportunistic` (25, MTA-to-MTA). Nodemailer's `secure` + `requireTLS`, Python's
`SMTP_SSL` class vs `SMTP.starttls()`, PHPMailer's `SMTPSecure = 'ssl'|'tls'` — the same three
concepts, three different vocabularies, and the word "TLS" meaning *STARTTLS* in one and *implicit TLS*
in another. The single most common misconfiguration in the wild is `port 465 + starttls`, which cannot
work, or `port 587 + implicit TLS`, which also cannot work. Worse, **opportunistic STARTTLS that
silently falls back to cleartext is the default in several libraries**, which is precisely the attack
RFC 3207 §6 describes.

## 5.3 AUTH and SASL

**[N] RFC 4954** (*SMTP Service Extension for Authentication*, obsoletes RFC 2554). §3: "The EHLO
keyword value associated with this extension is 'AUTH'". §4: command form `AUTH mechanism
[initial-response]`, and "If the client is transmitting an initial response of zero length, it MUST
instead transmit the response as a single equals sign ('=')". §5 adds the `AUTH=mailbox` parameter to
`MAIL FROM`, where "A MAIL FROM parameter of AUTH=<> indicates that the original submitter of the
message is not known." §4 also carries the key security requirement:

> "A server implementation MUST implement a configuration in which it does NOT permit any plaintext
> password mechanisms, unless either the STARTTLS command has been negotiated or some other mechanism
> that protects the session from password snooping has been provided."

Reply codes: 235 (2.7.0) success; 334 challenge; 432 (4.7.12) password transition needed; 454 (4.7.0)
temporary auth failure; 500 (5.5.6) auth exchange line too long; 530 (5.7.0) auth required; 534 (5.7.9)
mechanism too weak; 535 (5.7.8) invalid credentials; 538 (5.7.11) encryption required for mechanism.
"The list of available mechanisms MAY change after a successful STARTTLS command."

**[N] IANA SASL Mechanisms registry** (fetched) — the status of the mechanisms developers actually use:

| Mechanism | Usage | Reference |
|---|---|---|
| PLAIN | COMMON | RFC 4616 |
| **LOGIN** | **OBSOLETE** | `draft-murchison-sasl-login-00` (an expired draft) |
| CRAM-MD5 | **LIMITED** | RFC 2195 |
| DIGEST-MD5 | **OBSOLETE** | RFC 6331 |
| SCRAM-SHA-1 | COMMON | RFC 5802, RFC 7677 |
| SCRAM-SHA-256 | COMMON | RFC 7677 |
| OAUTHBEARER | COMMON | RFC 7628 |
| EXTERNAL | COMMON | RFC 4422 |
| GSSAPI | COMMON | RFC 4752 |
| ANONYMOUS | COMMON | RFC 4505 |
| NTLM | LIMITED | Paul Leach |
| **XOAUTH2** | **OBSOLETE** | **N/A (no reference; owner listed as IESG)** |

**[N] RFC 2195** (CRAM-MD5) is *"IMAP/POP AUTHorize Extension for Simple Challenge/Response"*, Proposed
Standard, September 1997, obsoletes RFC 2095 — note it was never an SMTP document.

**[N] RFC 7628**, *"A Set of Simple Authentication and Security Layer (SASL) Mechanisms for OAuth"*.
§3 names the mechanism `OAUTHBEARER`; §3.1 "Client responses are a GS2 [RFC5801] header followed by
zero or more key/value pairs" with `auth` REQUIRED ("The payload that would be in the HTTP
Authorization header"); §3.2.2 defines a JSON error response with `status` REQUIRED plus optional
`scope` and `openid-configuration`. **RFC 7628 does not mention XOAUTH2 anywhere.**

**[I] API consequence — the mechanism menu is a museum.** Every SMTP library ships an `AUTH` mechanism
list dominated by things IANA marks obsolete. `LOGIN` — the mechanism most libraries try *first* — has
never been more than an expired Internet-Draft and is registered as OBSOLETE. `XOAUTH2`, which is what
you actually use to send through Gmail or Microsoft 365, is registered as OBSOLETE **with no normative
reference at all**; it is a vendor mechanism that the standards process registered and then
deprecated in favour of `OAUTHBEARER`, which the two dominant providers largely do not accept for SMTP.
So the practical stack is: the standard mechanism is unusable with the biggest providers, and the
usable mechanism is unstandardized. Libraries respond by shipping `xoauth2` as a special-cased string.
Meanwhile RFC 4954 §4's MUST about plaintext-without-TLS is why a library that offers `PLAIN` over an
unencrypted port is not merely unwise but is talking to a server that is non-conformant if it accepts.

---

# PART VI — THE EXTENSION LAYER

## 6.1 PIPELINING

**[N] RFC 2920** (*SMTP Service Extension for Command Pipelining*). §2: "the EHLO keyword value
associated with the extension is PIPELINING". §3.1 (client use):

> "The EHLO, DATA, VRFY, EXPN, TURN, QUIT, and NOOP commands can only appear as the last command in a
> group since their success or failure produces a change of state which the client SMTP must
> accommodate."

> "the commands RSET, MAIL FROM, SEND FROM, SOML FROM, SAML FROM, and RCPT TO can all appear anywhere
> in a pipelined command group."

> "client SMTP implementations MUST also check the TCP window size and make sure that each group of
> commands fits entirely within the window."

> "Command statuses MUST be coordinated with responses by counting each separate response and
> correlating that count with the number of commands known to have been issued."

§3.2 (server support): the server "MUST NOT flush or otherwise lose the contents of the TCP input
buffer under any circumstances whatsoever" and "MUST respond to commands in the order they are received
from the client". Also: the server "SHOULD issue a positive response to the DATA command if and only if
one or more valid RCPT TO addresses have been previously received."

**[I] API consequence — partial recipient failure becomes a first-class API problem.** Pipelining makes
`MAIL`+`RCPT`×N+`DATA` a single write, so the client discovers *after the fact* that recipient 3 of 5
was rejected while the DATA it already queued will be delivered to the other 4. The client must then
decide: proceed (partial success), or `RSET` and start over. Python's `smtplib.sendmail` returns a dict
of refused recipients and *proceeds* if at least one was accepted — a design decision that reads as
arbitrary until you see RFC 2920 §3.2's "positive response to DATA iff one or more valid RCPT". So the
API's odd return type is a direct fossil of the pipelining rules. The TCP-window MUST is essentially
never implemented by application-level libraries, and the "count responses, don't match them" rule is
why a desynchronized pipeline produces bizarre errors attributed to the wrong command.

## 6.2 SIZE

Covered at §1.7. The API-relevant residue: an *advisory* number that the server may ignore in either
direction.

## 6.3 DSN

**[N] RFC 3461**, *"SMTP Service Extension for Delivery Status Notifications (DSNs)"*. §2: "the EHLO
keyword value associated with this extension is 'DSN'". §4.3 `RET`: "FULL requests that the entire
message be returned in any 'failed' Delivery Status Notification issued for this recipient. HDRS
requests that only the headers of the message be returned." §4.4 `ENVID` is "an 'envelope identifier'
to be transmitted along with the message". §4.1 `NOTIFY`:
`notify-esmtp-value = "NEVER" / 1#notify-list-element` over `SUCCESS`/`FAILURE`/`DELAY`, with
"the NEVER keyword MUST appear by itself". §4.2 `ORCPT`: `original-recipient-address = addr-type ";"
xtext`. §5.2.2: when relaying to a server that does not support DSN, "ENVID, NOTIFY, RET, or ORCPT
parameters MUST NOT be issued when relaying the message", and the relay must generate DSNs itself from
the SMTP responses it sees.

**[N] RFC 3464**, *"An Extensible Message Format for Delivery Status Notifications"*. §2: the DSN is a
`multipart/report` whose "first component of the multipart/report contains a human-readable explanation
of the DSN", second is `message/delivery-status`, third is optionally the original message or its
headers. §2.2 per-message fields require `Reporting-MTA`; §2.3 per-recipient fields require
`Final-Recipient`, `Action`, `Status`. §2.3.3 defines actions `failed`, `delayed`, `delivered`,
`relayed`, `expanded`, where **`relayed` means "the message has been relayed or gatewayed into an
environment that does not accept responsibility for generating DSNs upon successful delivery."**

**[N] RFC 6522**, *"The Multipart/Report Media Type for the Reporting of Mail System Administrative
Messages"*, **STD 73**, obsoletes RFC 3462. §3: required parameters `boundary` and `report-type`;
"The report-type parameter identifies the type of report. The parameter is the MIME subtype of the
second body part." Third part: "the original message MAY be re-encoded into a legal 7-bit MIME message
or the text/rfc822-headers media type MAY be used to return only the original message headers".

**[I] API consequence.** DSN is opt-in per-recipient (`NOTIFY` on `RCPT`), which means "did it arrive?"
is a *request you must make at send time* — you cannot ask retroactively. Very few client libraries
expose `NOTIFY`/`ORCPT`/`ENVID` at all (Python's `smtplib` has `mail_options`/`rcpt_options` as raw
string lists — the escape hatch that proves the point). Because RFC 3461 §5.2.2 forbids passing the
parameters to a non-DSN relay, DSN coverage is only as good as the weakest hop, and `relayed` exists
precisely to say "I've lost the ability to tell you." The practical upshot: providers' "delivered"
webhooks mean *this specific hop accepted*, matching §1.4, not that a human received anything. And a
`delivered` DSN action is not the same as an open, a read receipt (MDN, RFC 8098), or a mailbox
placement.

## 6.4 Transport security policy: REQUIRETLS, MTA-STS, DANE, TLS-RPT

**[N] RFC 8689** (*SMTP Require TLS Option*). §2: EHLO keyword `REQUIRETLS`; "One optional parameter
('REQUIRETLS') is added to the MAIL FROM command by this extension. No value is associated with this
parameter." §3 defines the `TLS-Required:` header field whose `No` value means "The SMTP client SHOULD
attempt to send the message regardless of its ability to negotiate STARTTLS with the SMTP server,
ignoring policy-based mechanisms (including MTA-STS and DANE)." §4.2.1 requires senders to validate via
"either using DNSSEC or via a published MTA-STS policy", to ensure the post-TLS EHLO "advertises the
REQUIRETLS capability", and otherwise to not transmit the message.

**[N] RFC 8461** (*SMTP MTA Strict Transport Security*). §1 motivates it against an attacker who can
"delete parts of the SMTP session (such as the '250 STARTTLS' response)". §3.1: a `_mta-sts` TXT record
(`"v=STSv1; id=20160831085700Z;"`); §3.2: the policy is "served via the HTTPS GET method from the fixed
'well-known' path of '.well-known/mta-sts.txt'", i.e. `https://mta-sts.<domain>/.well-known/mta-sts.txt`.
§5 modes: `enforce` — "Sending MTAs MUST NOT deliver the message to hosts that fail MX matching or
certificate validation or that do not support STARTTLS."; `testing`; `none`. `max_age` is capped at
31557600 seconds.

**[N] RFC 7672** (*SMTP Security via Opportunistic DNS-Based Authentication of Named Entities (DANE)
Transport Layer Security (TLS)*): "This becomes 'opportunistic DANE TLS' and is resistant to downgrade
and man-in-the-middle (MITM) attacks." §2.2.1: "DANE TLS can authenticate message delivery to the
intended next-hop domain only when the MX records are obtained securely via a DNSSEC-validated lookup."
Where usable TLSA records exist, "Any connection to the MTA MUST employ TLS encryption and MUST
authenticate the SMTP server".

**[N] RFC 8460** (*SMTP TLS Reporting*): policy published under `_smtp._tls` with `v=TLSRPTv1` and a
`rua` (mailto: or https:); JSON reports carry `policy-type` (`tlsa`/`sts`/`no-policy-found`),
`policy-domain`, `result-type` (e.g. certificate-expired, starttls-not-supported, validation-failure),
`sending-mta-ip`, `receiving-mx-hostname`, `failed-session-count`. "Reports sent via SMTP MUST contain
a valid DomainKeys Identified Mail (DKIM) signature by the reporting domain."

**[I] API consequence.** All four of these are *MTA-side* policies with essentially no application API
surface — which is itself the leak. An application can set `TLS-Required: No` (a header!) to opt out of
DANE/MTA-STS enforcement, meaning a *message-format* field controls *transport* policy — an inversion
of the envelope/content separation of §1.1. Otherwise the application has no way to demand or verify
transport security beyond its own first hop; "we send over TLS" in a compliance questionnaire means
only hop one. REQUIRETLS is the sole standard mechanism for end-to-end transport assurance and is
barely deployed.

## 6.5 The registry, and two smaller extensions

**[N] IANA SMTP Service Extensions registry** (fetched) currently registers, among others: `8BITMIME`
(RFC 6152), `SIZE` (RFC 1870), `CHUNKING` and `BINARYMIME` (RFC 3030), `CHECKPOINT` (RFC 1845),
`DELIVERBY` (RFC 2852), `PIPELINING` (RFC 2920), `DSN` (RFC 3461), `ETRN` (RFC 1985),
`ENHANCEDSTATUSCODES` (RFC 2034), `STARTTLS` (RFC 3207), `NO-SOLICITING` (RFC 3865), `MTRK` (RFC 3885),
`SUBMITTER` (RFC 4405), `ATRN` (RFC 2645), `AUTH` (RFC 4954), `BURL` (RFC 4468), `FUTURERELEASE`
(RFC 4865), `UTF8SMTP` (RFC 5336, superseded), `CONPERM`/`CONNEG` (RFC 4141), `SMTPUTF8` (RFC 6531),
`MT-PRIORITY` (RFC 6710), `RRVS` (RFC 7293), `REQUIRETLS` (RFC 8689), `LIMITS` (RFC 9422), plus the
legacy `SEND`/`SOML`/`SAML`/`EXPN`/`HELP`/`TURN` from RFC 821 and the Allman-era `VERB`/`ONEX`.

**[N] RFC 7505**, *"A 'Null MX' No Service Resource Record for Domains That Accept No Mail"*
(Standards Track, June 2015). §3: "a single MX RR with an RDATA section consisting of preference number
0 and a zero-length label, written in master files as '.'". §4.1: "When a submission or SMTP relay
server rejects an envelope recipient due to a domain's null MX record, it SHOULD use a 556 reply code
(Requested action not taken: domain does not accept mail) and a 5.1.10 enhanced status code."

**[I]** `LIMITS` (RFC 9422) is the modern answer to the fact that RFC 1870's `SIZE` was the only limit
a server could advertise; and null MX finally lets address validation distinguish "typo'd domain that
will never accept mail" from "temporarily unreachable", which address-validation libraries mostly still
do not consult.

---

# PART VII — LMTP: THE INSTRUCTIVE COUNTEREXAMPLE

**[N] RFC 2033**, *"Local Mail Transfer Protocol"*, Informational, J. Myers, October 1996.

§3: "In some limited situations, it is desirable to have a server which does not manage a queue,
instead relying on the client to perform queue management."

§4.1: "The HELO and EHLO commands of ESMTP are replaced by the LHLO command."
§5: "As LMTP is a different protocol than SMTP, it MUST NOT be used on the TCP service port 25."

**§4.2 — the semantic inversion, quoted in full:**

> "The change is that after the final '.', the server returns one reply for each previously successful
> RCPT command in the mail transaction, in the order that the RCPT commands were issued. Even if there
> were multiple successful RCPT commands giving the same forward-path, there must be one reply for each
> successful RCPT command."

§4.2's example makes the shape concrete:

```
C: .
S: 250 OK
S: 452 <green@foo.edu> is temporarily over quota
```

**The precise semantic difference.** In SMTP, a `RCPT TO` reply means *"I am willing to accept
responsibility for attempting delivery to this address"* — it is an acceptance of a **queueing
obligation**. The single reply after `<CRLF>.<CRLF>` then covers **the transaction as a whole**: one
verdict for all recipients, because the server is promising to queue and retry, and per-recipient
outcomes are by definition not yet known. Any later per-recipient failure must be reported
asynchronously by DSN (Part IX).

In LMTP, the `RCPT TO` reply means only *"this address is syntactically plausible and locally
routable"*, and the N replies after the final dot each mean *"delivery to this specific mailbox
has now actually been attempted, and here is the outcome"* — a **completed action**, not a promise.
LMTP can do this precisely because it has no queue: the delivery agent writes to the mailbox
synchronously, so quota-exceeded, mailbox-locked and filter-rejected are all knowable before the reply.

**[I] API consequence.** This is the cleanest demonstration in the whole corpus that *the shape of the
API is dictated by where the queue is*. LMTP can return `Dict[recipient, status]` truthfully; SMTP
cannot. Every mail-sending API that returns per-recipient success/failure from a single `send()` call
is either (a) speaking LMTP, (b) reporting only `RCPT`-stage rejections and mislabeling them as
delivery results, or (c) fanning out into N transactions and aggregating. Most are (b), which is why
"the API said it succeeded but it bounced" is the single most common support ticket in email
infrastructure. LMTP also explains why per-recipient status is achievable at all inside a mail system
(Postfix→Dovecot uses LMTP) but not across the internet.

---

# PART VIII — LOCAL INJECTION: THE SENDMAIL INTERFACE

## 8.1 The binary interface

**[D] `sendmail(8)` (FreeBSD/BSD sendmail man page):**

- `-t` — "Read message for recipients. To:, Cc:, and Bcc: lines will be scanned for recipient
  addresses. The Bcc: line will be deleted before transmission."
- `-f` — "Sets the name of the 'from' person (i.e., the envelope sender of the mail). This address may
  also be used in the From: header if that header is missing during initial submission."
- `-r` — "An alternate and obsolete form of the -f flag."
- `-i` — "Do not strip a leading dot from lines in incoming messages, and do not treat a dot on a line
  by itself as the end of an incoming message."
- `-bs` — "Use the SMTP protocol as described in RFC821 on standard input and output."
- EXIT STATUS: codes including `EX_OK`, `EX_NOUSER`, `EX_UNAVAILABLE`, `EX_SYNTAX`, `EX_SOFTWARE`,
  `EX_OSERR`, `EX_NOHOST`, `EX_TEMPFAIL`, "defined in `<sysexits.h>`".

**[D] Postfix's `sendmail(1)` compatibility interface** differs in telling ways: it reads "a message
from standard input until EOF or until it reads a line with only a `.` character"; `-f` and `-r` have
*identical* descriptions ("Set the envelope sender address. This is the address where delivery problems
are sent to") with no deprecation note; `-i` means "don't treat a line with only a `.` character as the
end of input"; and **the Postfix man page documents no exit codes at all.**

**[D] `sysexits(3)` (FreeBSD):** `EX_OK` 0; `EX_USAGE` 64; `EX_DATAERR` 65; `EX_NOINPUT` 66;
`EX_NOUSER` 67 ("The user specified did not exist. This might be used for mail addresses or remote
logins."); `EX_NOHOST` 68; `EX_UNAVAILABLE` 69; `EX_SOFTWARE` 70; `EX_OSERR` 71; `EX_OSFILE` 72;
`EX_CANTCREAT` 73; `EX_IOERR` 74; `EX_TEMPFAIL` 75 ("Temporary failure, indicating something that is
not really an error. In sendmail, this means that a mailer (e.g.) could not create a connection, and
the request should be reattempted later."); `EX_PROTOCOL` 76; `EX_NOPERM` 77; `EX_CONFIG` 78.

## 8.2 How the guarantees differ from SMTP submission

**[I]** The local path replaces a *protocol dialogue* with a *process exit code*, and loses information
at every step:

1. **No per-recipient status, not even at RCPT stage.** SMTP gives you a reply per `RCPT`; the binary
   gives you one integer for the whole invocation.
2. **The success semantic is weaker than `250`.** Exit 0 means "the message was written to the local
   queue" — one hop earlier than the `250` of §1.4, which at least means a *remote* party took custody.
3. **`EX_TEMPFAIL` (75) is the only retriable signal**, and it collapses every 4xx condition into one
   number. There is no enhanced status code, no diagnostic text, no `Retry-After`.
4. **Postfix documents no exit codes**, so portable code cannot rely on them. `[I]` This is why almost
   every framework's "sendmail transport" treats any non-zero exit as a generic failure.
5. **`-t` moves the envelope derivation into the MTA**, including Bcc deletion — the opposite of the
   SMTP path where the library must do it. The same application logic therefore behaves differently
   depending on transport, which is a genuine correctness hazard when a framework lets you switch
   transports by config.
6. **`-f` vs `-r`** is a live divergence: obsolete in sendmail, co-equal in Postfix. And `-f` "may also
   be used in the From: header if that header is missing" — the envelope leaking into the header, the
   exact coupling §1.1 says does not exist.
7. **Dot-stuffing responsibility flips.** With `-i` absent, a lone `.` line terminates the message —
   so a message body containing a line that is just a period is *truncated* by the local path, while
   over SMTP the library dot-stuffs it. This is a silent data-loss bug that only manifests on one
   transport.

## 8.3 PHP `mail()` as the canonical leaky wrapper

**[D] PHP manual, `mail()`:**

> "Returns **true** if the mail was successfully accepted for delivery, **false** otherwise."
> "It is important to note that just because the mail was accepted for delivery, it does NOT mean the
> mail will actually reach the intended destination."

> "Each line should be separated with a CRLF (\r\n). Lines should not be larger than 70 characters."

> "If messages are not received, try using a LF (\n) only. Some Unix mail transfer agents (most notably
> qmail) replace LF by CRLF automatically (which leads to doubling CR if CRLF is used). This should be
> a last resort, as it does not comply with RFC 2822."

> "(Windows only) When PHP is talking to a SMTP server directly, if a full stop is found on the start
> of a line, it is removed. To counter-act this, replace these occurrences with a double dot."

> "If outside data are used to compose this header, the data should be sanitized so that no unwanted
> headers could be injected."

> "the mail *must* contain a `From` header... Failing to do this will result in an error message
> similar to `Warning: mail(): "sendmail_from" not set in php.ini or custom "From:" header missing`"

> "The `additional_params` parameter can be used to pass additional flags as command line options to
> the program configured to be used when sending mail, as defined by the `sendmail_path` configuration
> setting. For example, this can be used to set the envelope sender address when using sendmail with
> the `-f` sendmail option." — with an `escapeshellcmd()` note and a recommendation to add the web
> server user to `/etc/mail/trusted-users` "to prevent a 'X-Warning' header from being added".

**[I]** Read as a catalogue of leaks, this documentation is almost perfect:
- the return value documents §1.4's responsibility transfer, one hop earlier;
- the CRLF-vs-LF paragraph documents that the *format* spec (RFC 5322 §2.3, CRLF only) and the *local
  transport* disagree, and tells you to violate the RFC to make things work;
- the Windows dot paragraph makes the developer implement dot-stuffing by hand;
- the "70 characters" advice is neither RFC 5322's 78 nor its 998 — a third number;
- the envelope sender is set by **passing a raw shell flag** (`-f`) through a string parameter, which
  is simultaneously the API for envelope/header separation *and* a command-injection surface;
- header injection is explicitly delegated to the caller.

---

# PART IX — BOUNCES, DSN, VERP, AND "ACCEPTED ≠ DELIVERED"

## 9.1 Why bounces are asynchronous

Chain of normative reasons, all quoted above: RFC 5321 §3.3/§4.1.1.4 transfer responsibility at the
final `250`; §6.1 makes that responsibility binding; RFC 1123 §5.3.1.1 requires delayed retries over
4–5 days; therefore the outcome cannot be known at `send()` time. RFC 3464 §2 requires DSNs to be sent
with `MAIL FROM:<>` to prevent loops, and RFC 5321 §3.6.3 requires the null reverse-path for
notifications generally.

**[I]** So a bounce is: a *new, separate message*, arriving at the *envelope* sender (not the `From:`
header), possibly days later, from a null return path, in `multipart/report` format, possibly in a
different language, possibly with the original message truncated to headers (RFC 3461 §4.3 `RET=HDRS`),
and correlated to the original only by `Message-ID`, `ENVID` (if you set it), `ORCPT` (if the chain
preserved it), or by parsing `Final-Recipient`.

## 9.2 VERP

**[D] D. J. Bernstein, "Variable Envelope Return Paths", 1997-02-01, cr.yp.to/proto/verp.txt.** Not an
IETF standard. Each recipient gets a distinct envelope sender:
`djb-sos-owner-God=heaven.af.mil@silverton.berkeley.edu` for a message to `God@heaven.af.mil`. Bounces
come back to that address, "automatically and reliably identify[ing] the subscription address relevant
to each bounce message" — and, per the document, without requiring support from intermediate servers,
unlike DSN.

**[I] API consequence.** VERP is the industry's actual answer to bounce correlation, and it is a
convention, not a standard: the `+` or `=` separator, the encoding of `@` as `=`, and the local-part
length are all per-implementation. It requires (a) a distinct envelope sender per recipient — hence one
SMTP transaction per recipient, defeating the multi-`RCPT` efficiency of §1.2 — and (b) a catch-all
mailbox with local-part pattern matching. It also collides with the 64-octet local-part limit (§1.7):
a VERP address encoding a long recipient address plus a campaign ID can exceed it. And because SPF and
DMARC key off the envelope sender (§10.2), VERP domains must publish their own SPF, which is why bounce
domains and `Return-Path` subdomains exist as a distinct concept in every ESP's onboarding flow.

## 9.3 The full ladder of "sent"

**[I]** Ordered from weakest to strongest, each rung backed by a citation above:

1. `sendmail` exits 0 → written to a local queue (§8.1).
2. SMTP `250` after `RCPT` → server willing to attempt this recipient (§1.2).
3. SMTP `250` after `<CRLF>.<CRLF>` → the next hop has taken custody (§1.4). **This is what nearly every
   API means by "sent".**
4. A DSN with `Action: relayed` → handed to a system that will not report further (RFC 3464 §2.3.3).
5. LMTP per-recipient `250` → actually written to that mailbox (§7).
6. A DSN with `Action: delivered` and `NOTIFY=SUCCESS` requested → delivered per the final MTA
   (RFC 3461 §4.1, RFC 3464 §2.3.3).
7. An MDN → a human's client acknowledged it. Voluntary, usually disabled.

Nothing in this ladder tells you about spam-folder placement, which is not a protocol concept at all.

---

# PART X — HOW DKIM/SPF/DMARC FORCE ENVELOPE/HEADER COUPLING INTO LIBRARIES

## 10.1 DKIM (RFC 6376)

**[N] RFC 6376 §3.4 (Canonicalization)** exists because "Some mail systems modify email in transit,
potentially invalidating a signature." §3.4.1 `simple` header canonicalization presents header fields
exactly as-is. §3.4.2 `relaxed` lowercases field names, unfolds continuation lines, reduces WSP runs to
a single space, and deletes trailing WSP. §3.4.3 `simple` body canonicalization ignores empty lines at
the end and converts a trailing `*CRLF` to a single `CRLF`; §3.4.4 `relaxed` additionally strips
trailing whitespace from lines. §3.5 defines the `l=` body-length tag, and §8.2 warns that its misuse
allows appending unauthorized text without invalidating the signature.

**[N] RFC 6376 §5.4 (Determine the Header Fields to Sign):** "The From header field MUST be signed."
The oversigning technique — listing a header field name in `h=` more times than it occurs — prevents an
attacker from *adding* an occurrence of that field.

**[I] API consequence — signing must be the last mutation, and the library must own serialization.**
DKIM signs the *serialized bytes*, so any of the following invalidates it: re-folding a header at a
different column; re-ordering `h=`-listed headers; the MSA adding or replacing `Message-ID` (RFC 6409
§8.3!); the MSA correcting `Date` (§8.2); a mailing list appending a footer or rewriting `Subject:`;
re-encoding a body from 8bit to quoted-printable (RFC 6409 §8.4 explicitly permits this). This forces
a hard architectural constraint into libraries: **the object → bytes conversion must be deterministic
and must happen exactly once**, and signing must sit between serialization and transmission. Libraries
that let you mutate a message after signing, or that re-serialize on `send()`, produce
intermittently-failing signatures. `simple` canonicalization is unusable in practice for exactly this
reason and `relaxed/relaxed` is the de facto default — the standard offered a choice and reality took
it away.

Corollary: the RFC 6409 §8 MSA-mutation licenses and DKIM are in direct tension. If you sign
client-side and submit through an MSA that exercises §8.3, your signature breaks. The industry
resolution is that the MSA signs, not the client — which means the *application cannot control its own
signature*, and the `d=` domain is the provider's unless you configure delegation.

## 10.2 SPF (RFC 7208)

**[N] RFC 7208** (*Sender Policy Framework (SPF) for Authorizing Use of Domains in Email, Version 1*),
obsoletes RFC 4408. §4.1 checks "the domain portion of the 'MAIL FROM' or 'HELO' identity". §2.4: "When
the reverse-path is null, this document defines the 'MAIL FROM' identity to be the mailbox composed of
the local-part 'postmaster' and the 'HELO' identity." §2.2 restricts scope: "Without explicit approval
of the publishing ADMD, checking other identities against SPF version 1 records is NOT RECOMMENDED."
§10.3 documents the forwarding problem.

**[I] API consequence.** SPF authenticates the thing the user cannot see (`MAIL FROM`) and ignores the
thing the user sets (`From:`). Therefore a library that offers only `from` cannot pass SPF for a custom
domain: the envelope sender belongs to whoever runs the MTA. This is the entire reason ESPs make you
choose between "send from our bounce domain" (SPF passes on their domain, DMARC alignment fails on
yours) and "delegate a `Return-Path` subdomain" (both pass). The `<>` special case means bounce traffic
is authenticated against the HELO name, which is why HELO hygiene matters for a machine that only
*receives*.

## 10.3 DMARC (RFC 7489)

**[N] RFC 7489**, *"Domain-based Message Authentication, Reporting, and Conformance (DMARC)"*,
**Informational (Independent Submission), March 2015** — note the status: the mechanism that governs
deliverability for most of the internet was never on the standards track.

§3.1 requires that "the domain in the RFC5322.From address matches a domain validated by SPF or DKIM
(or both)". §3.1.1 (DKIM): relaxed mode requires that "the Organizational Domains of both the
DKIM-authenticated signing domain (d= tag) and the RFC5322.From domain must be equal"; strict requires
"an exact match between both Fully Qualified Domain Names". §3.1.2 (SPF): relaxed requires "the
SPF-authenticated domain and RFC5322.From domain must have the same Organizational Domain".
§6.6.1: "Messages with multiple RFC5322.From fields are typically rejected", as are messages with "a
single RFC5322.From field containing multiple addresses". §6.3: `p=none|quarantine|reject`;
`adkim`/`aspf` = `r` (relaxed, default) or `s` (strict). §10.5: "transiting a Mediator often causes
either the authentication to fail or Identifier Alignment to be lost".

**[I] API consequence — DMARC re-imposes the coupling that RFC 5321 §2.3.1 removed.** RFC 5321
deliberately separated envelope from content; DMARC's alignment requirement *re-joins* them, thirty-odd
years later, by requiring the `From:` header domain to match either the envelope sender domain (SPF) or
the signing domain (DKIM). Consequences that show up directly in API shape:

- The `from` field can no longer be arbitrary. "Send as the user" (`From: customer@gmail.com`) is now
  a DMARC failure, which is why every transactional-email API's documentation contains a section
  telling you to use `From: app@yourdomain` plus `Reply-To: customer@gmail.com`. **`Reply-To` as a
  product feature is a direct artifact of DMARC.**
- RFC 5322 §3.6 already limits `From:` to one occurrence but permits a *mailbox-list*; DMARC §6.6.1
  effectively bans multiple addresses. A library that accepts `from: [a, b]` is generating mail that
  will be rejected.
- RFC 6854's group syntax in `From:` interacts badly with alignment (a group has no single domain) —
  another reason for its "Limited Use" restriction.
- The mediator problem (§10.5) is why mailing lists now rewrite `From:` to
  `Original Sender via List <list@example.org>`, destroying reply-to-author and breaking any
  application that parses `From:` for identity.

---

# 11. THE LEAK TABLE

Protocol/history decision → API-level consequence → evidence.

| # | Protocol decision (source) | API consequence | Evidence URL |
|---|---|---|---|
| 1 | Envelope and content are separate objects; envelope originator is defined as "where error reports go" (RFC 5321 §2.3.1) | `from` vs `sender` vs `envelope_from`/`return_path` as distinct API fields; bounces go somewhere the developer never set | https://www.rfc-editor.org/rfc/rfc5321.txt |
| 2 | `MAIL` clears buffers, `RCPT` appends (RFC 5321 §4.1.1.2/§4.1.1.3) | One `from`, list of recipients, one body; per-recipient personalization silently costs N transactions | https://www.rfc-editor.org/rfc/rfc5321.txt |
| 3 | Bcc: three conformant strategies, none mandated; removal attributed to no component (RFC 5322 §3.6.3) | Bcc must be in the envelope and absent from the serialized header; libraries disagree on who deletes it; raw-`sendmail(from,to,msg)` APIs leak it | https://www.rfc-editor.org/rfc/rfc5322.txt |
| 4 | `-t` makes the MTA scan and delete `Bcc:` (`sendmail(8)`) | Identical app code behaves differently on SMTP vs sendmail transports | https://man.freebsd.org/cgi/man.cgi?query=sendmail&sektion=8 |
| 5 | Final `250` = responsibility transfer, not delivery (RFC 5321 §3.3, §4.1.1.4, §6.1) | `send()` returning success means "someone else promised to try"; delivery status must arrive asynchronously | https://www.rfc-editor.org/rfc/rfc5321.txt |
| 6 | Ack/commit race after the final dot is unclosable (RFC 1047) | At-least-once semantics with no idempotency key; Message-ID must be generated once and reused across retries; provider APIs bolt on idempotency keys | https://www.rfc-editor.org/rfc/rfc1047.txt |
| 7 | Clients MUST decide from the code, MUST NOT test reply text (RFC 5321 §4.2.1) | Universally violated: bounce-text regexes and `bounce_classification` fields exist because 4xx/5xx is too coarse | https://www.rfc-editor.org/rfc/rfc5321.txt |
| 8 | Retry MUST be delayed; ~30 min interval, 4–5 day give-up (RFC 1123 §5.3.1.1; RFC 5321 §4.5.4.1) | Retry belongs to the MTA; app-level immediate retry after 4xx races an invisible queue and duplicates mail | https://www.freesoft.org/CIE/RFC/1123/107.htm |
| 9 | `SIZE` is a client *estimate* and non-binding both ways (RFC 1870 §6, §6.3) | "Message too large" surfaces at DATA, after the whole upload; base64's 4/3 inflation is never pre-checked | https://www.rfc-editor.org/rfc/rfc1870.txt |
| 10 | 998-octet MUST / 78-octet SHOULD line limits (RFC 5322 §2.1.1) vs 1000-octet SMTP text line (RFC 821 §4.5.3) | Three different limits; long URLs/JSON in plain text force quoted-printable purely for folding | https://www.rfc-editor.org/rfc/rfc5322.txt |
| 11 | Field ends at CRLF not followed by WSP (RFC 5322 §2.2.3) | Header injection; sanitization duty assigned to nobody, so it lands on the caller (PHP) or the library policy (Python) | https://www.rfc-editor.org/rfc/rfc5322.txt |
| 12 | Generators use §3 grammar, parsers MUST accept §4 obsolete syntax (RFC 5322 §4) | A single `parse`/`format` address pair is wrong in one direction; over-strict validators reject legal mail | https://www.rfc-editor.org/rfc/rfc5322.txt |
| 13 | Group syntax allowed in `From:`/`Sender:` but "Limited Use", UAs SHOULD NOT generate (RFC 6854 §2.1, §3) | `undisclosed-recipients:;` is legal but discouraged; breaks DMARC alignment | https://www.rfc-editor.org/rfc/rfc6854.txt |
| 14 | MSA SHOULD replace an invalid `Message-ID`, MAY correct `Date`, MAY add `Sender` (RFC 6409 §8.1–8.3) | The bytes you sent are not the bytes delivered; stored Message-IDs stop correlating; client-side DKIM breaks | https://www.rfc-editor.org/rfc/rfc6409.txt |
| 15 | multipart/alternative is ordered "increasing faithfulness"; UAs pick the LAST displayable (RFC 2046 §5.1.4) | `text/plain` first, `text/html` last; list-append APIs let you invert it and fail silently | https://www.rfc-editor.org/rfc/rfc2046.txt |
| 16 | Composite types MUST NOT use base64/QP (RFC 2045 §6.2) | Encoding is a per-leaf-part decision; one 8-bit leaf forces 8BITMIME for the whole message | https://www.rfc-editor.org/rfc/rfc2045.txt |
| 17 | Boundary MUST NOT occur in any part, ≤70 chars (RFC 2046 §5.1.1) | Unenforceable without a full body scan; every library uses random boundaries and hopes | https://www.rfc-editor.org/rfc/rfc2046.txt |
| 18 | `Content-ID` has angle brackets, `cid:` URL does not; CIDs must be %-escaped (RFC 2392 §2) | The #1 inline-image bug; `%hh` escaping essentially never implemented | https://www.rfc-editor.org/rfc/rfc2392.txt |
| 19 | RFC 2047 encoded-words MUST NOT appear in Content-Type/Content-Disposition parameters; RFC 2231 is the only legal mechanism | Libraries emit **both** `filename=` and `filename*=` — deliberate non-conformance as compatibility insurance; users see `=?UTF-8?B?…?=` filenames | https://www.rfc-editor.org/rfc/rfc2047.txt , https://www.rfc-editor.org/rfc/rfc2231.txt |
| 20 | encoded-word ≤75 chars; multi-octet chars MUST NOT be split across them (RFC 2047 §2) | Naive "base64 then chop" subject encoders produce mojibake | https://www.rfc-editor.org/rfc/rfc2047.txt |
| 21 | `filename` is advisory; receiver MUST NOT honor path info (RFC 2183 §2.3, §5) | Senders emit any filename; attachment-saving code inherits a path-traversal hole | https://www.rfc-editor.org/rfc/rfc2183.txt |
| 22 | 8BITMIME removes the encoding requirement but **not** the line-length limit (RFC 6152) | UTF-8 bodies still need folding/QP; "8bit works now" is half true | https://www.rfc-editor.org/rfc/rfc6152.txt |
| 23 | BINARYMIME MUST NOT be used with `DATA` (503) (RFC 3030 §3); BDAT replies per chunk (§2) | CHUNKING is a client code-path fork, not a flag; almost no library implements it | https://www.rfc-editor.org/rfc/rfc3030.txt |
| 24 | No in-transit downgrade for EAI, by design (RFC 6530 §6, §7.1; RFC 6531 §3.2, §3.4) | A UTF-8 address makes the *whole send* conditional on server capability; the correct failure is rejection, which few libraries implement | https://www.rfc-editor.org/rfc/rfc6530.txt , https://www.rfc-editor.org/rfc/rfc6531.txt |
| 25 | RFC 6532 §3.6: encoded-words SHOULD NOT be used in EAI messages | Header serialization becomes runtime-conditional on the peer's EHLO — no message-object API models this | https://www.rfc-editor.org/rfc/rfc6532.txt |
| 26 | STARTTLS is strippable by an active attacker (RFC 3207 §6); RFC 8314 answers with implicit TLS on 465 | The `secure`/`requireTLS`/`starttls` tri-state; "TLS" means STARTTLS in one library and implicit TLS in another; opportunistic fallback to cleartext as a default | https://www.rfc-editor.org/rfc/rfc3207.txt , https://www.rfc-editor.org/rfc/rfc8314.txt |
| 27 | `LOGIN` and `XOAUTH2` are registered **OBSOLETE**; XOAUTH2 has **no reference** (IANA SASL registry); RFC 7628 never mentions XOAUTH2 | The mechanism you need for Gmail/M365 is unstandardized; the standardized one (`OAUTHBEARER`) is largely unaccepted; libraries special-case `xoauth2` | https://www.iana.org/assignments/sasl-mechanisms/sasl-mechanisms.xhtml |
| 28 | Pipelined groups may only end in certain commands; DATA gets one reply for the group (RFC 2920 §3.1, §3.2) | Partial recipient failure is a first-class result; `sendmail()` returning a dict of refused recipients is a fossil of this rule | https://www.rfc-editor.org/rfc/rfc2920.txt |
| 29 | DSN is opt-in per recipient at send time, and MUST NOT be relayed to non-DSN hops (RFC 3461 §4.1, §5.2.2) | You cannot retroactively ask "was it delivered"; `NOTIFY`/`ORCPT`/`ENVID` are absent from most APIs; `relayed` means "I lost track" | https://www.rfc-editor.org/rfc/rfc3461.txt |
| 30 | DSNs MUST use `MAIL FROM:<>` (RFC 3464 §2; RFC 5321 §3.6.3) | `<>` is a legal envelope sender and an illegal `From:`; single-string sender models cannot represent a bounce | https://www.rfc-editor.org/rfc/rfc3464.txt |
| 31 | LMTP returns one reply **per recipient after** the final dot (RFC 2033 §4.2) and MUST NOT run on port 25 (§5) | Per-recipient delivery results are achievable only where there is no queue; SMTP APIs that promise them are reporting RCPT-stage results instead | https://www.rfc-editor.org/rfc/rfc2033.txt |
| 32 | `sendmail` reports one `sysexits.h` integer; Postfix documents none | Local injection loses per-recipient status entirely; `EX_TEMPFAIL`(75) is the whole retriable vocabulary | https://man.freebsd.org/cgi/man.cgi?query=sysexits&sektion=3 |
| 33 | A lone `.` line ends the message unless `-i` (`sendmail(8)`) | Silent truncation on the local path only; PHP tells Windows users to double the dot by hand | https://www.php.net/manual/en/function.mail.php |
| 34 | PHP `mail()` sets the envelope sender by passing a raw `-f` shell flag | Envelope/header separation is exposed as a shell-argument string — simultaneously the API and an injection surface | https://www.php.net/manual/en/function.mail.php |
| 35 | VERP is a convention, not a standard (Bernstein 1997) | Per-recipient bounce attribution costs one transaction per recipient, needs a catch-all, collides with the 64-octet local-part limit, and needs its own SPF | https://cr.yp.to/proto/verp.txt |
| 36 | DKIM signs serialized bytes; any in-transit mutation invalidates (RFC 6376 §3.4); `From` MUST be signed (§5.4) | Serialization must be deterministic and happen once; signing is the last step; MSAs' RFC 6409 §8 rewrite rights conflict with client-side signing | https://www.rfc-editor.org/rfc/rfc6376.txt |
| 37 | SPF authenticates `MAIL FROM`/`HELO`, explicitly not `From:` (RFC 7208 §4.1, §2.2) | The field the developer sets is not the field that is checked; bounce-domain / Return-Path delegation exists solely because of this | https://www.rfc-editor.org/rfc/rfc7208.txt |
| 38 | DMARC requires `RFC5322.From` to align with the SPF or DKIM domain (RFC 7489 §3.1) | Re-couples envelope and header 30 years after RFC 5321 separated them; "send as the user" becomes `From: app@you` + `Reply-To: user` — a product feature born of a spec | https://www.rfc-editor.org/rfc/rfc7489.txt |
| 39 | DMARC rejects multiple `From` addresses (RFC 7489 §6.6.1) though RFC 5322 §3.6 permits a mailbox-list | `from: [a,b]` is syntactically legal and operationally fatal | https://www.rfc-editor.org/rfc/rfc7489.txt |
| 40 | `TLS-Required: No` is a *header* that overrides *transport* policy (RFC 8689 §3) | A message-format field controls transport security — an inversion of the envelope/content split | https://www.rfc-editor.org/rfc/rfc8689.txt |
| 41 | RFC 2048 → RFC 4288/4289 → RFC 6838 (BCP 13) | "MIME = RFC 2045–2049" is two hops stale on Part Four | https://www.rfc-editor.org/info/rfc2048 , https://www.rfc-editor.org/info/rfc6838 |
| 42 | Null MX = preference 0, `.` exchange; SHOULD reject with 556 / 5.1.10 (RFC 7505 §3, §4.1) | Address validators still can't distinguish "domain never accepts mail" from "temporarily down" | https://www.rfc-editor.org/rfc/rfc7505.txt |

---

# 12. SYNTHESIS: FOUR STRUCTURAL CAUSES

**[I]** Nearly every leak above reduces to one of four root causes.

1. **A dual representation with no mandated mapping.** The envelope/content split (RFC 5321 §2.3.1) is
   genuinely good engineering — it is what lets a message be relayed without being parsed. But no RFC
   ever specifies how a *composer* derives one from the other. Bcc, `Return-Path`, VERP, SPF alignment
   and DMARC all sit in that unspecified gap.

2. **Responsibility is transferred, never confirmed.** RFC 5321 §6.1's custody model plus RFC 1123
   §5.3.1.1's multi-day retry plus RFC 1047's unclosable race means the protocol structurally cannot
   offer synchronous delivery confirmation. Every "sent!" in every API is a custody receipt. LMTP
   proves the alternative is possible only by removing the queue.

3. **Compatibility ratchets that were never released.** Dot-stuffing, 7-bit transfer encodings,
   998-octet lines, `Content-Type: name=` alongside `Content-Disposition: filename=`, RFC 2047
   encoded-words in places RFC 2231 forbids, `LOGIN` and `CRAM-MD5` — all are 1980s–90s constraints
   preserved because the installed base never fully turned over. 8BITMIME, SMTPUTF8, BINARYMIME and
   OAUTHBEARER each exist to retire one of them, and each is only partially deployed, so libraries must
   implement *both* paths and choose at runtime from an EHLO response.

4. **Security bolted on after the fact, re-coupling what was decoupled.** STARTTLS admits its own
   strippability (RFC 3207 §6); MTA-STS, DANE, REQUIRETLS and TLS-RPT are four separate patches for
   that one sentence. SPF/DKIM/DMARC re-impose the envelope↔header coupling that RFC 5321 removed,
   which is why a modern `send()` cannot let the caller choose `From:` freely — a restriction with no
   basis in RFC 5322 whatsoever.

---

# 13. WHAT I COULD **NOT** VERIFY

Stated plainly, because the corpus is only as good as its provenance.

1. **RFC 5321 §4.2.5 body text.** The section number and exact title ("Reply Codes after DATA and the
   Subsequent `<CRLF>.<CRLF>`", page 53) are confirmed from RFC 5321's own table of contents, which I
   fetched repeatedly. Its *text* I never read. One fetch returned a plausible-sounding paraphrase
   ("must be success or failure; partial acceptance is prohibited") which I have **excluded** from the
   dossier because I could not confirm it came from the body rather than the summarizing model's prior
   knowledge. Treat any specific wording of §4.2.5 as unverified.

2. **RFC 5321 §6.1 body text.** Verified indirectly and consistently: (a) the section exists with the
   title "Reliable Delivery and Replies by Email" per the TOC; (b) an IETF secdir review of
   `draft-ietf-emailcore-rfc5321bis-31` critiques §6.1's "frivolous reasons" phrasing; (c) an O'Reilly
   page quotes the passage verbatim attributed to **RFC 2821 §6.1**. I have therefore quoted it as RFC
   2821 §6.1 via a secondary source, not as RFC 5321.

3. **RFC 5321 §4.5.3.1 numeric limits.** RFC 821 §4.5.3's numbers are verified verbatim (user 64,
   domain **64**, path 256, command line 512, reply line 512, text line 1000, recipients 100). RFC
   5321's *advice* sentence at §4.5.3.1 is verified via a third-party quote. The commonly cited RFC
   5321 revisions (domain 64→**255**, and the subsection numbering 4.5.3.1.1 / .2 / .3) I could **not**
   read. The famous "254-character maximum email address" figure is therefore reported here as
   widely-held and derivable from a 256-octet path, but **not verified against RFC 5321 text**.

4. **RFC 5321 §4.5.4 / §4.5.4.1 body text.** Section numbers and titles confirmed from the TOC; the
   normative retry language is quoted from **RFC 1123 §5.3.1.1**, which I did read (via a per-section
   mirror). I did not confirm that RFC 5321 reproduces it identically, only that RFC 5321 has a section
   with that title in that position. There is also no confirmed **MUST NOT** on retry *timing* in RFC
   5321 that I could locate; what I verified is RFC 1123's "The sender MUST delay retrying a particular
   destination after one attempt has failed." If a MUST NOT on retry timing exists in RFC 5321
   §4.5.4.1, I did not see it.

5. **RFC 5321 §6.4 "Compensating for Irregularities"** — title confirmed from the TOC; content
   unverified. The duplicate-avoidance discussion I cite comes from **RFC 1047**, which I read in full,
   not from RFC 5321 §6.

6. **RFC 6409 section numbering.** The fetch reported §3.1 Submission Identification, §4 Mandatory,
   §5 Recommended, §6 Optional, §8 Message Modifications. My prompt had guessed a different layout and
   the fetcher corrected it, which is reassuring, but I did not independently re-verify the numbering
   against the TOC. The §8.1/§8.2/§8.3 assignments (Sender/Date/Message-ID) and their MAY/MAY/SHOULD
   strengths I consider solid; the exact numbers for §4.x/§5.x/§6.x are moderately confident.

7. **RFC 1870's STD status.** The fetch reported "STD 10". STD 10 was the SMTP standard of the RFC 821
   era; RFC 5321 is the current STD 10. Whether RFC 1870 is *currently* labeled STD 10 or is a
   historical artifact of that numbering I did not resolve.

8. **RFC 3463 §2 vs §3 boundaries** for the subject-code table and the individual code texts: the
   fetcher attributed the enumeration to §2 and the individual codes to §3. Plausible and consistent,
   not independently confirmed.

9. **RFC 8689 §4.2.1** as the location for all three requirements I grouped there (no-TLS-no-send,
   DANE/MTA-STS validation, post-TLS REQUIRETLS advertisement). The fetcher gave one section number for
   all three; I did not confirm they are not spread across §4.2.x subsections.

10. **Library-specific behaviors** in the API-consequence paragraphs (Python `smtplib` deleting `Bcc`
    in `send_message`; Nodemailer's `envelope`/`secure`/`requireTLS`; PHPMailer's `SMTPSecure`) are
    from my own knowledge of those codebases, **not** fetched this session. They are marked [I] and
    should be re-verified against current source before being relied on. The PHP `mail()` and
    `sendmail(8)`/`sysexits(3)`/Postfix `sendmail(1)` behaviors **are** fetched and are marked [D].

11. **WebSearch budget was exhausted** (200/200) partway through, which foreclosed further attempts to
    locate pages quoting RFC 5321's later sections. WebFetch remained available and was used for all
    remaining primary sources.

---

# 14. BIBLIOGRAPHY — exact URLs fetched

**SMTP core and history**
- RFC 821 — https://www.rfc-editor.org/rfc/rfc821.txt
- RFC 1047 (Duplicate Messages and SMTP) — https://www.rfc-editor.org/rfc/rfc1047.txt
- RFC 1123 §5.3.1.1 (per-section mirror) — https://www.freesoft.org/CIE/RFC/1123/107.htm
- RFC 2821 — https://www.rfc-editor.org/rfc/rfc2821.txt
- RFC 5321 — https://www.rfc-editor.org/rfc/rfc5321.txt
- RFC 5321 (HTML) — https://www.rfc-editor.org/rfc/rfc5321.html
- RFC 5321 (datatracker) — https://datatracker.ietf.org/doc/html/rfc5321
- RFC 5321 errata — https://www.rfc-editor.org/errata_search.php?rfc=5321
- secdir review of draft-ietf-emailcore-rfc5321bis-31 — https://datatracker.ietf.org/doc/review-ietf-emailcore-rfc5321bis-31-secdir-lc-eastlake-2024-10-11/
- RFC 2821 §6.1 quoted — https://www.oreilly.com/library/view/sendmail-performance-tuning/0321115708/0321115708_ch03lev1sec2.html

**Message format**
- RFC 5322 — https://www.rfc-editor.org/rfc/rfc5322.txt
- RFC 6854 (group syntax in From/Sender) — https://www.rfc-editor.org/rfc/rfc6854.txt

**MIME**
- RFC 2045 — https://www.rfc-editor.org/rfc/rfc2045.txt
- RFC 2046 — https://www.rfc-editor.org/rfc/rfc2046.txt
- RFC 2047 — https://www.rfc-editor.org/rfc/rfc2047.txt
- RFC 2048 (info/status) — https://www.rfc-editor.org/info/rfc2048
- RFC 2049 — https://www.rfc-editor.org/rfc/rfc2049.txt
- RFC 2183 (Content-Disposition) — https://www.rfc-editor.org/rfc/rfc2183.txt
- RFC 2231 (parameter continuations/charset) — https://www.rfc-editor.org/rfc/rfc2231.txt
- RFC 2387 (multipart/related) — https://www.rfc-editor.org/rfc/rfc2387.txt
- RFC 2392 (cid:/mid:) — https://www.rfc-editor.org/rfc/rfc2392.txt
- RFC 6838 (media type registration, BCP 13) — https://www.rfc-editor.org/info/rfc6838

**8-bit / binary transport**
- RFC 6152 (8BITMIME, STD 71) — https://www.rfc-editor.org/rfc/rfc6152.txt
- RFC 3030 (CHUNKING/BINARYMIME) — https://www.rfc-editor.org/rfc/rfc3030.txt

**Internationalization**
- RFC 6530 (EAI framework) — https://www.rfc-editor.org/rfc/rfc6530.txt
- RFC 6531 (SMTPUTF8) — https://www.rfc-editor.org/rfc/rfc6531.txt
- RFC 6532 (internationalized headers) — https://www.rfc-editor.org/rfc/rfc6532.txt
- RFC 6533 (i18n DSN) — https://www.rfc-editor.org/rfc/rfc6533.txt

**Submission, TLS, authentication**
- RFC 6409 (Message Submission, STD 72) — https://www.rfc-editor.org/rfc/rfc6409.txt
- RFC 3207 (STARTTLS) — https://www.rfc-editor.org/rfc/rfc3207.txt
- RFC 8314 (implicit TLS, port 465) — https://www.rfc-editor.org/rfc/rfc8314.txt
- RFC 4954 (SMTP AUTH) — https://www.rfc-editor.org/rfc/rfc4954.txt
- RFC 7628 (SASL OAuth / OAUTHBEARER) — https://www.rfc-editor.org/rfc/rfc7628.txt
- RFC 2195 (CRAM-MD5, info) — https://www.rfc-editor.org/info/rfc2195
- IANA SASL Mechanisms registry — https://www.iana.org/assignments/sasl-mechanisms/sasl-mechanisms.xhtml

**Extensions**
- RFC 1870 (SIZE) — https://www.rfc-editor.org/rfc/rfc1870.txt
- RFC 2920 (PIPELINING) — https://www.rfc-editor.org/rfc/rfc2920.txt
- RFC 3461 (DSN request) — https://www.rfc-editor.org/rfc/rfc3461.txt
- RFC 3463 (enhanced status codes) — https://www.rfc-editor.org/rfc/rfc3463.txt
- RFC 3464 (DSN report format) — https://www.rfc-editor.org/rfc/rfc3464.txt
- RFC 6522 (multipart/report, STD 73) — https://www.rfc-editor.org/rfc/rfc6522.txt
- RFC 7505 (null MX) — https://www.rfc-editor.org/rfc/rfc7505.txt
- RFC 8689 (REQUIRETLS) — https://www.rfc-editor.org/rfc/rfc8689.txt
- RFC 8461 (MTA-STS) — https://www.rfc-editor.org/rfc/rfc8461.txt
- RFC 7672 (DANE for SMTP) — https://www.rfc-editor.org/rfc/rfc7672.txt
- RFC 8460 (TLS-RPT) — https://www.rfc-editor.org/rfc/rfc8460.txt
- IANA SMTP Service Extensions registry — http://www.iana.org/assignments/smtp

**LMTP**
- RFC 2033 — https://www.rfc-editor.org/rfc/rfc2033.txt

**Local injection**
- sendmail(8) — https://man.freebsd.org/cgi/man.cgi?query=sendmail&sektion=8
- sysexits(3) — https://man.freebsd.org/cgi/man.cgi?query=sysexits&sektion=3
- Postfix sendmail(1) — https://www.postfix.org/sendmail.1.html
- PHP mail() — https://www.php.net/manual/en/function.mail.php

**Authentication-adjacent**
- RFC 6376 (DKIM) — https://www.rfc-editor.org/rfc/rfc6376.txt
- RFC 7208 (SPF) — https://www.rfc-editor.org/rfc/rfc7208.txt
- RFC 7489 (DMARC) — https://www.rfc-editor.org/rfc/rfc7489.txt

**Non-standard conventions**
- VERP, D. J. Bernstein, 1997 — https://cr.yp.to/proto/verp.txt
