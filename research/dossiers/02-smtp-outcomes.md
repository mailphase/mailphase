# SMTP Client Outcome Semantics: A State/Outcome Analysis

**Central question:** At which points in an SMTP client session can the client legitimately know
"not sent", "accepted", "partially accepted", or "completion unknown"?

**Compiled:** 2026-08-30. All URLs listed in the bibliography (§14) were fetched during compilation.

---

## 0. Method and evidence grading

Every claim in this dossier carries one of three tags. The distinction is load-bearing: much of the
folklore about SMTP reliability is inference dressed up as specification.

| Tag | Meaning |
|---|---|
| **[N]** Normative | Text from an RFC. Quoted verbatim where I could verify the wording from the source document. |
| **[I]** Implementation | Behaviour of a specific named implementation, evidenced by its own documentation or source code. |
| **[F]** Inference | My reasoning from [N] and [I]. Not authoritative. May be wrong. |

A fourth tag, **[U]** Unverified, marks claims I could not confirm from a primary source. These are
collected again in §13 so a reader can see exactly where the evidence runs out.

**A methodological caveat that affects the whole document.** The retrieval tooling available for this
research truncates very large documents. RFC 5321 is ~95 pages, and fetches of it consistently
returned only the first ~35–40% of the text. I was therefore able to verify RFC 5321's own wording
verbatim for sections 2.1, 3.3 and 4.1.1.4, but **not** for sections 4.5.3.2 (timeouts), 4.2.1 (reply
code theory) and 6.1 (reliable delivery). For those three I have used, and clearly labelled:
(a) the section headings of RFC 5321's table of contents, which *are* verbatim and which encode the
timeout values directly; (b) RFC 1123 §5.3.2 and §5.3.3, which RFC 5321 carries forward and which I
verified from two independent mirrors with identical wording; and (c) RFC 2821 §4.2.1, RFC 5321's
immediate predecessor. Where mirrors of RFC 5321 returned *divergent* paraphrases of §6.1, I have
discarded all of them rather than quote a wording I cannot confirm. This is flagged again in §13.

---

## 1. The outcome vocabulary

Before modelling the protocol it is worth pinning down the four outcome states precisely, because
libraries conflate them and the conflation is the source of most operational pain.

**NOT SENT.** The client has positive evidence that no copy of the message exists in any queue
downstream of it. Formally: the client knows that the receiving SMTP server never issued a positive
completion reply to the end-of-mail-data indication for this transaction. This is knowable with
certainty for every failure that occurs *before* the terminating `CRLF.CRLF` is written, and for any
failure after it where a definite negative reply (4yz or 5yz) is read.

**ACCEPTED.** The client read a 2yz reply to the end-of-mail-data indication, for a transaction in
which at least one RCPT TO was accepted. Under RFC 5321 this is a transfer of custody, not a
statement about delivery. **[N]** RFC 5321 §4.1.1.4 and §3.3: *"In sending a positive '250 OK'
completion reply to the end of data indication, the receiver takes full responsibility for the
message (see Section 6.1)."* And **[N]** RFC 5321 §2.1: *"once the server has issued a success
response at the end of the mail data, a formal handoff of responsibility for the message occurs: the
protocol requires that a server MUST accept responsibility for either delivering the message or
properly reporting the failure to do so."*

Note carefully what ACCEPTED does *not* mean. It does not mean delivered, it does not mean the
recipient will ever see it, and it does not even mean the server will try. Amazon SES states the
limit plainly in its own API reference **[I]**: the `MessageId` is *"A unique identifier for the
message that is generated when the message is accepted"*, and *"It's possible for Amazon SES to
accept a message without sending it. For example, this can happen when the message that you're
trying to send has an attachment that contains a virus, or when you send a templated email that
contains invalid personalization content."*

**PARTIALLY ACCEPTED.** At least one RCPT TO was accepted and at least one was refused, and the
subsequent DATA phase completed with a 2yz. Exactly one copy of the message now exists downstream,
addressed to the accepted subset. This is a *success* outcome at the protocol level that most
libraries surface as a *failure* at the API level — see §7.

**COMPLETION UNKNOWN.** The client wrote the terminating `.` line but never read a reply to it —
because the socket was reset, the connection closed, the read timed out, or the process died. The
message may or may not exist downstream. No amount of local information resolves this. This is the
danger zone (§6).

**[F]** A fifth pseudo-state deserves naming because libraries create it: **REPORTED-FAILURE-BUT-SENT**,
where the transaction reached ACCEPTED or PARTIALLY ACCEPTED at the protocol level but the client
library raised an exception or returned false. PHPMailer and Jakarta Mail both do this by design
(§7). It is the single most dangerous library behaviour in this space, because the caller's natural
response — retry — produces duplicates.

---

## 2. The submission session as a state machine

RFC 5321 defines a mail transaction as a sequence of commands, each of which elicits exactly one
reply, with the client required to wait for that reply before issuing the next command (absent
PIPELINING, §5). The submission-flavoured session, with the ESMTP extensions in near-universal use,
is:

```
  S0  socket()            → TCP connect to host:port (25 / 587 / 465)
  S1  [implicit TLS]      → for port 465 (SMTPS, RFC 8314): TLS handshake before any SMTP
  S2  read 220 greeting   → server announces itself; 554 here = "no service"
  S3  send EHLO           → read 250-multiline capability set
                             (fall back to HELO on 5xx)
  S4  send STARTTLS       → read 220 → TLS handshake → PROTOCOL RESET
  S5  send EHLO again     → read fresh capability set (mandatory after STARTTLS)
  S6  send AUTH <mech>    → possibly multi-round-trip; read 235 / 535 / 454
  --- transaction begins ---
  S7  send MAIL FROM:<..> → read 250 / 4yz / 5yz     [envelope sender established]
  S8  send RCPT TO:<r1>   → read 250|251 / 4yz / 5yz  ┐
      send RCPT TO:<r2>   → read 250|251 / 4yz / 5yz  ├ one reply PER recipient
      ...                                             ┘
  S9  send DATA           → read 354 / 4yz / 5yz
  S10 write content       → dot-stuffed; NO replies during this phase
  S11 write CRLF "." CRLF → *** THE DANGER ZONE OPENS HERE ***
  S12 read final reply    → 250 / 4yz / 5yz  *** DANGER ZONE CLOSES HERE ***
  --- transaction ends ---
  S13 send RSET or next MAIL FROM (reuse), or send QUIT → read 221 → close
```

**[N]** On S4→S5, RFC 3207 §4.2 is explicit that the protocol rewinds: *"Upon completion of the TLS
handshake, the SMTP protocol is reset to the initial state (the state in SMTP after a server issues
a 220 service ready greeting)."* Both sides discard prior knowledge — *"The server MUST discard any
knowledge obtained from the client... The client MUST discard any knowledge obtained from the
server... The client SHOULD send an EHLO command as the first command after a successful TLS
negotiation."* **[F]** The practical consequence for outcome analysis is that no message state can
survive S4; a failure anywhere from S0 to S6 is unambiguously NOT SENT because no mail transaction
has been opened.

**[N]** On S8, RFC 5321 §3.3: *"This step of the procedure can be repeated any number of times"* and
*"If accepted, the SMTP server returns a '250 OK' reply and stores the forward-path."* The key
structural fact is that RCPT is the only phase in SMTP with per-recipient granularity of reply. The
protocol collapses that granularity again at S12.

**[N]** On S9, RFC 5321 §3.3 provides for the all-refused case: *"If there was no MAIL, or no RCPT,
command, or all such commands were rejected, the server MAY return a 'command out of sequence' (503)
or 'no valid recipients' (554) reply in response to the DATA command."* Note **MAY**, not MUST — the
server is permitted to accept DATA even with zero valid recipients. **[F]** This is why a client
cannot infer the DATA reply from the RCPT replies, a point RFC 2920 makes explicitly for the
pipelined case (§5).

**[N]** On S13, RFC 5321 §4.1.1.5 (RSET): *"This command specifies that the current mail transaction
will be aborted. Any stored sender, recipients, and mail data MUST be discarded."*

### 2.1 Where custody lives at each point

**[F]** Reading the state machine as a custody-transfer protocol clarifies everything. The message
exists in exactly one place (the client's queue) from S0 through S11. It exists in *two* places from
the instant the server commits internally until the instant the client reads the 250 — that overlap
is the "synchronization gap". After a successful S12 it exists only in the server's queue and the
client MUST delete its copy. Every duplicate-delivery bug in SMTP is a failure to close that overlap
correctly.

---

## 3. Phase-by-phase failure enumeration

This section walks each phase. The consolidated table is §4.

### S0 — TCP connect

Failures: DNS resolution failure (NXDOMAIN, SERVFAIL, timeout); `ECONNREFUSED`; `EHOSTUNREACH`/
`ENETUNREACH`; connect timeout (SYN blackholed by a filtering middlebox); TLS handshake failure on
implicit-TLS port 465 (certificate invalid, protocol version mismatch, ALPN/SNI rejection).

**[F]** Client knowledge: complete. No SMTP transaction was opened, therefore no server can hold a
copy. Message state NOT SENT. Retry is unconditionally safe. Duplicate risk: zero.

**[F]** The one subtlety is *which* server. Retrying against a different MX than the original attempt
is still safe here, since nothing was transferred.

### S2 — 220 greeting

Failures: read timeout waiting for the banner; connection reset immediately after accept (a common
tarpit/blocklist behaviour); a `421` greeting ("service not available, closing transmission
channel"); a `554` greeting (RFC 5321 permits a server to answer the connection with 554 to refuse
service entirely); a malformed/non-SMTP banner (wrong port, transparent proxy).

**[F]** NOT SENT in every case. Retry safe. A `554` greeting is a *permanent* refusal of the
connection and should not be retried against the same host without backoff, but retrying elsewhere is
still safe from a duplication standpoint.

**[I]** RFC 1123 §5.3.2 sets the recommended client timeout here at 5 minutes ("Initial 220 Message:
5 minutes"), a value RFC 5321 §4.5.3.2.1 carries forward under an identically-worded heading.

### S3/S5 — EHLO and capability set

Failures: `500`/`502` (server does not implement EHLO — client must fall back to HELO); `504`; a
`421`; timeout; a truncated multiline reply; a capability list that omits something the client
requires (e.g. no `STARTTLS` when the client policy demands TLS, no `AUTH` when credentials are
configured, no `SMTPUTF8` when addresses are non-ASCII, no `8BITMIME` when the body is 8-bit).

**[I]** lettre refuses to proceed rather than silently downgrade: its `SmtpConnection::send` returns
`Err(error::client("Envelope contains non-ascii chars but server does not support SMTPUTF8"))` and
similarly for `8BITMIME`, both *before* MAIL FROM is issued.

**[I]** Python's `smtplib.SMTP.sendmail` documents the same class of failure as `SMTPNotSupportedError`
— *"`SMTPUTF8` was given in the mail_options but is not supported by the server"* — and documents the
HELO fallback: *"If there has been no previous EHLO or HELO command this session, this method tries
ESMTP EHLO first. ... If EHLO fails, HELO will be tried and ESMTP options suppressed."*

**[F]** NOT SENT. Retry safe. Duplicate risk zero. Capability mismatches are effectively permanent
against that server and retrying identically will loop.

### S4 — STARTTLS

Failures: `454 TLS not available due to temporary reason`; `501` (syntax); TLS handshake failure
(cert chain, hostname mismatch, version/cipher mismatch); a stripping middlebox that removed
STARTTLS from the EHLO response; connection reset during handshake.

**[N]** RFC 3207 on the 454 case: *"If the client receives the 454 response, the client must decide
whether or not to continue the SMTP session. Such a decision is based on local policy."* The RFC
frames the choice as: *"go ahead with the rest of the SMTP session, retry TLS at a later time, or
give up and return the mail to the sender."*

**[F]** NOT SENT. Retry safe. The security decision (downgrade or abort) is orthogonal to the outcome
question — either way no message copy exists downstream. A client that downgrades to cleartext after
a TLS failure has an integrity/confidentiality problem, not a duplication problem.

### S6 — AUTH

Failures: `535` (authentication credentials invalid); `454 4.7.0` (temporary authentication failure);
`530 5.7.0 Authentication required` issued in response to a *later* command rather than AUTH itself;
`504` (unrecognised mechanism); timeouts mid-SASL-exchange; OAuth token expiry surfacing as 535.

**[F]** NOT SENT. Retry safe. `535` is permanent and should not be retried with the same credentials;
`454` is transient and should be. **[I]** MailKit surfaces the case where the server demands auth
mid-transaction: its RCPT response parser throws `ServiceNotAuthenticatedException` when
`response.StatusCode == SmtpStatusCode.AuthenticationRequired`, distinct from ordinary recipient
rejection.

### S7 — MAIL FROM

Failures: `550` (sender address rejected, e.g. SPF/DMARC alignment policy at submission, or "sender
verify failed"); `553` (mailbox name not allowed); `552`/`452` (insufficient storage, when the size
declared with the `SIZE` parameter exceeds the server's limit); `450`/`451` (transient, greylisting
at the MAIL stage); `421`; `503` (bad sequence — client sent MAIL inside an open transaction).

**[I]** Python raises `SMTPSenderRefused` here: *"The server didn't accept the from_addr."*
**[I]** Go's `net/smtp.SendMail` returns the error immediately: `if err = c.Mail(from); err != nil
{ return err }`.
**[I]** MailKit, per its maintainer: *"MAIL FROM command: If this fails, processing stops entirely."*

**[F]** NOT SENT. The transaction has been opened but no recipient and no content transferred. Retry
safe, subject to the 4xx/5xx distinction. Duplicate risk zero.

### S8 — RCPT TO (per recipient)

This is the richest phase, and the one where "partially accepted" is born. See §7 for the full
treatment. Failures per recipient: `550` (no such user); `551`; `552`; `553`; `450`/`451`
(greylisting, mailbox temporarily unavailable); `452` (too many recipients — the server is refusing
*further* recipients, not the ones already accepted); `421` (server shutting the whole connection
down); `503` (no MAIL FROM in effect).

**[N]** RFC 5321 §3.3 on rejection: *"If the recipient is known not to be a deliverable address, the
SMTP server returns a 550 reply, typically with a string such as 'no such user -' and the mailbox
name."*

**[F]** Client knowledge after S8: exact and per-recipient. The client knows precisely which
recipients the server has stored in its forward-path list. Message state: still NOT SENT (no content
has crossed). Retry safe. Duplicate risk zero. **This is the last point in the session at which the
client has complete, unambiguous, per-recipient information.** Everything downstream collapses it.

**[F]** The `452` "too many recipients" case is worth calling out separately because it is the one
RCPT rejection that is *about the transaction rather than the recipient*. The correct handling is to
close the current transaction with the accepted set, then open a fresh transaction for the remainder
— not to treat the recipient as bad. Libraries that lump all non-2yz RCPT replies into a single
"rejected" bucket (Nodemailer, PHPMailer, Python) lose this distinction; the caller must re-derive it
from the status code.

### S9 — DATA command

Failures: `354` never arrives (timeout); `503` (no valid recipients — see §2); `554` (no valid
recipients); `451`/`452` (transient); `421`.

**[I]** Python: `SMTPDataError` — *"The server replied with an unexpected error code (other than a
refusal of a recipient)."*

**[F]** NOT SENT. Retry safe. Duplicate risk zero. Note that a `503`/`554` here is often a *derived*
consequence of all recipients having been refused at S8, and a client that treats it as an
independent failure will misreport the cause.

### S10 — content transfer

Failures: write error (`EPIPE`, `ECONNRESET`) partway through the body; write timeout; the server
sends an unsolicited early reply and closes (typical of size-limit enforcement or content filtering
that runs streaming, e.g. `552 5.3.4 Message size exceeds fixed limit` mid-stream); TLS record error.

**[F]** NOT SENT, with high but not absolute confidence. The server has received a partial message
that is not terminated by `CRLF.CRLF`; a conforming server MUST discard it, because it has no
end-of-data indication and therefore never issued a completion reply and never took custody. Retry
safe. Duplicate risk: **very low but not provably zero** — a non-conforming server that treats
connection close as end-of-data would deliver a truncated message. **[U]** I found no authoritative
documentation of a real MTA doing this; treat as a theoretical concern.

**[I]** RFC 1123 §5.3.2 sets the per-block timeout here at 3 minutes ("Data Block: 3 minutes"),
explicitly per TCP SEND operation rather than for the whole body, *"as the latter would require
impractically large values to accommodate large messages and mailing lists."* Postfix implements this
as `smtp_data_xfer_timeout` (default 180s), Exim as `data_timeout` (default 5m).

### S11/S12 — the terminating dot and its reply

**This is the danger zone.** Treated in full in §6.

Failures: read timeout after the dot is written; `ECONNRESET`; clean `FIN` with no reply; the process
or container dying; a load-balancer idle-timeout tearing down the connection during the server's
content scan; a `4yz` reply (transient rejection *after* full content transfer — greylisting-after-
DATA, rate limiting, "try again later"); a `5yz` reply (content rejected by a spam/virus filter,
`552` size, `550 5.7.1` policy).

**[F]** The outcome trifurcates:
- Read a `2yz` → **ACCEPTED** (or PARTIALLY ACCEPTED if some RCPTs were refused). Custody transferred.
  The client MUST NOT retry. Retrying produces a guaranteed duplicate.
- Read a `4yz` or `5yz` → **NOT SENT**, with certainty. The server explicitly declined custody.
  Retry is safe for 4yz and pointless-but-harmless for 5yz.
- Read *nothing* → **COMPLETION UNKNOWN.** Irreducibly ambiguous.

### S13 — RSET / QUIT

Failures: `421`; timeout; reset. **[F]** Irrelevant to message state. If S12 returned 2yz the message
is accepted regardless of what happens to QUIT; a failed QUIT is a connection-hygiene problem, not an
outcome problem. A client that treats a QUIT failure as a send failure — and some do, by wrapping the
whole session in one try/catch — manufactures a spurious COMPLETION UNKNOWN out of an unambiguous
ACCEPTED, and will duplicate on retry. **[F]** This is a real and easily-avoided library bug class.

---

## 4. Master phase table

| Phase | Failure mode | What the client legitimately knows | Message state | Safe to retry? | Duplicate risk |
|---|---|---|---|---|---|
| S0 TCP connect | DNS fail, ECONNREFUSED, EHOSTUNREACH, connect timeout, implicit-TLS handshake fail | No session established | **NOT SENT** | Yes, unconditionally | **None** |
| S2 220 greeting | Read timeout, RST, `421` banner, `554` banner, non-SMTP banner | Server never opened a transaction | **NOT SENT** | Yes (backoff on 421/554) | **None** |
| S3/S5 EHLO | `500`/`502`/`504`, `421`, timeout, missing required capability (STARTTLS/AUTH/SMTPUTF8/8BITMIME) | Capability set known or unobtainable | **NOT SENT** | Yes; identical retry loops on capability mismatch | **None** |
| S4 STARTTLS | `454`, `501`, TLS handshake failure, STARTTLS stripped by middlebox | Protocol was reset; nothing transferred | **NOT SENT** | Yes | **None** |
| S6 AUTH | `535` (perm), `454 4.7.0` (transient), `504` unknown mech, token expiry, mid-SASL timeout | Credentials rejected or unusable | **NOT SENT** | Yes; not with same creds on `535` | **None** |
| S7 MAIL FROM | `550`/`553` sender rejected, `552`/`452` SIZE, `450`/`451` transient, `421`, `503` | Sender refused; no recipients, no content sent | **NOT SENT** | Yes (4xx); no point (5xx) | **None** |
| S8 RCPT TO — all refused | every recipient `5yz` and/or `4yz` | Exactly which recipients failed and why, per recipient | **NOT SENT** | Yes for the 4xx subset; never for 5xx subset | **None** |
| S8 RCPT TO — some refused | mixed 2yz / 4yz / 5yz | Exact accepted set and exact refused set | **NOT SENT (yet)** — decision point | Yes (nothing transferred) | **None *if* you abort here** |
| S8 RCPT TO — `452` too many | server caps recipients per transaction | Transaction-level limit, not a bad address | **NOT SENT** | Yes, but **split** the remainder into a new transaction | **None** |
| S8 RCPT TO — `421` | server closing connection | Session dead mid-recipient-list | **NOT SENT** | Yes | **None** |
| S9 DATA | `503`/`554` no valid recipients, `451`/`452`, `421`, no `354` (timeout) | Server declined to open the content phase | **NOT SENT** | Yes (4xx) | **None** |
| S10 content transfer | `EPIPE`/`ECONNRESET` mid-body, write timeout, early `552` size reply, TLS error | No end-of-data indication was ever sent | **NOT SENT** (high confidence) | Yes | **Negligible** — requires a non-conforming server to treat close-as-EOD **[U]** |
| **S11→S12 post-dot, no reply** | **read timeout; RST; clean FIN with no reply; client process/container death; LB idle timeout during server-side content scan** | **Nothing. The write completed; the reply did not arrive.** | **COMPLETION UNKNOWN** | **Not safely** — retry is a coin flip | **HIGH — this is the duplicate-delivery mechanism** |
| S12 final reply `2yz` | — (success) | Server has taken custody, per RFC 5321 §2.1 / §4.1.1.4 | **ACCEPTED** (PARTIALLY ACCEPTED if any RCPT refused) | **No — retry = guaranteed duplicate** | **Certain, if retried** |
| S12 final reply `4yz` | greylist-after-DATA, rate limit, "try later" | Server explicitly declined custody after reading the whole message | **NOT SENT** | Yes, after backoff | **None** |
| S12 final reply `5yz` | content filter, `552` size, `550 5.7.1` policy | Server permanently declined custody | **NOT SENT** | No (identical retry will fail identically) | **None** |
| S13 RSET/QUIT | `421`, timeout, RST | Outcome of S12 already decided; this is hygiene only | **Unchanged from S12** | N/A | **None — unless the library mis-attributes it as a send failure** |
| Pipelined group (§5) | error mid-group; client stops reading replies early | Only what it has actually read; unread replies desynchronise the session | Depends where the group ended | See §5 | **Depends on whether the group included the dot** |

---

## 5. PIPELINING (RFC 2920) and what it changes

PIPELINING lets the client send a batch of commands without waiting for each reply, then read the
replies in order. It changes *when* the client learns things, not *what* the protocol means.

**[N]** RFC 2920 partitions the command set: *"the commands RSET, MAIL FROM, SEND FROM, SOML FROM,
SAML FROM, and RCPT TO can all appear anywhere in a pipelined command group"*, whereas *"The EHLO,
DATA, VRFY, EXPN, TURN, QUIT, and NOOP commands can only appear as the last command in a group since
their success or failure produces a change of state which the client SMTP must accommodate."*

**[N]** The client's obligations are strict: *"Client SMTP implementations that employ pipelining MUST
check ALL statuses associated with each command in a group"*, and *"Command statuses MUST be
coordinated with responses by counting each separate response and correlating that count with the
number of commands known to have been issued."*

**[N]** RFC 2920 anticipates precisely the partial-acceptance case and forbids the obvious shortcut:
*"if none of the RCPT TO recipient addresses were accepted the client must then check the response to
the DATA command -- the client cannot assume that the DATA command will be rejected just because none
of the RCPT TO commands worked. If the DATA command was properly rejected the client SMTP can just
issue RSET, but if the DATA command was accepted the client SMTP should send a single dot."*

**[N]** Server obligations that make this safe: the server *"MUST respond to commands in the order they
are received from the client"*, *"MUST NOT flush or otherwise lose the contents of the TCP input
buffer under any circumstances whatsoever"*, and *"MUST send all pending responses immediately
whenever the local TCP input buffer is emptied."*

**[F]** Outcome consequences:

1. **Pipelining does not widen the danger zone.** DATA must be the last command in its group, and the
   client must read the `354` before writing content. The dot is therefore never pipelined with
   anything that follows it in a way that would matter; the S11→S12 gap is the same size.
2. **Pipelining does widen the "unread reply" hazard.** A client that bails out on the first error it
   sees, without draining the remaining replies, leaves the session desynchronised. Any subsequent
   transaction on that connection reads *stale* replies and misattributes them.
3. **[I]** This is not hypothetical. SwiftMailer issue #1265 ("Failing DATA command in pipelining
   should send a RSET") reports exactly this: *"when one sends a `MAIL` command without proper
   recipients, the `DATA` command will receive an error response which is not handled properly
   causing nested `MAIL` command problems afterwards"* — and the next, entirely valid, message on the
   connection then fails with `503 Bad sequence of commands`. **[F]** The failure mode here is
   *spurious NOT SENT for a message that was never actually attempted*, which is the benign
   direction; but on a pooled connection the same desynchronisation can just as easily produce a
   spurious ACCEPTED, because a stale `250` from the previous transaction is read as this
   transaction's final reply.
4. **[F]** For pooled/persistent connections (lettre, Nodemailer, MailKit all pool), the correct
   recovery from *any* protocol-level surprise is to close the connection rather than RSET-and-reuse,
   because RSET only resets transaction state, not reply-stream alignment. A client that cannot prove
   its reply stream is aligned cannot trust any subsequent outcome it reads.

---

## 6. The danger zone: connection loss or timeout after the terminating dot

### 6.1 The normative framing

**[N]** The protocol places the commitment point at the completion reply, not at the dot. RFC 5321
§3.3: *"When the end of text is successfully received and stored, the SMTP-receiver sends a '250 OK'
reply"*, and *"In sending a positive '250 OK' completion reply to the end of data indication, the
receiver takes full responsibility for the message (see Section 6.1)."*

**[N]** RFC 1123 §5.3.3 ("Reliable Mail Receipt"), whose language RFC 5321 §6.1 carries forward,
states the receiver's side: *"When the receiver-SMTP accepts a piece of mail (by sending a '250 OK'
message in response to DATA), it is accepting responsibility for delivering or relaying the message.
It must take this responsibility seriously, i.e., it MUST NOT lose the message for frivolous reasons,
e.g., because the host later crashes or because of a predictable resource shortage."* (Verified
identically from two independent mirrors.)

**[F]** Both statements are about the *server*. Neither tells the client what to do when the reply
never arrives — because the protocol offers no mechanism that could. SMTP has no transaction
identifier the client could use to ask "did you get it?", no idempotency token, and no way to resume.
The ambiguity is structural, not an oversight.

### 6.2 The authoritative treatment: RFC 1047

The problem was named and analysed in 1988 by Craig Partridge in RFC 1047, *"Duplicate messages and
SMTP"*, which remains the clearest normative-adjacent statement of the issue.

**[N]** The gap: *"During the period between the time the receiving mailer has determined that it will
accept the message, and the time that sending mailer gets the 250 reply, the message is active at
both the sending and receiving mailer."*

**[N]** The consequence: *"If the communications link fails during this synchronization gap, then the
message has been duplicated. Both mailers have active copies of the message that they will try to
deliver."*

**[N]** The scale: *"Observations by the author suggest that this synchronization problem may be the
second leading cause of duplicate messages on the Internet (second to mail loops)."*

**[N]** The mitigation, aimed squarely at receivers: *"The best way to avoid the synchronization
problem is to minimize the length of the synchronization gap"*, and receivers should *"acknowledge
the final dot as soon as the message has been safely put in a non-volatile (e.g., disk) queue for
further processing."*

**[N]** On timeouts: *"the timeout for reply to the final dot should probably be at least 5 minutes and
a timeout of 10 minutes would not be unreasonable."*

**[F]** RFC 1047's framing is important because it identifies the *cause* of the long gap: receivers
that do expensive work (mailing-list expansion, local mailbox deposit, and today content scanning,
DKIM verification, and antivirus) *before* acknowledging. Modern content filtering has made the gap
longer, not shorter, than in 1988. The 10-minute recommended timeout is not paranoia; it is calibrated
to the reality that a receiver may legitimately take minutes to commit.

### 6.3 What real MTAs do about it

**[I] Postfix** logs a distinctive warning and defers. The log strings are
`conversation with <host> timed out while sending end of data -- message may be sent more than once`
and `lost connection with <host> while sending end of data -- message may be sent more than once`.
Both are widely attested — Trend Micro's KB, Red Hat's solution database, Proxmox and Zimbra forums,
and the postfix-users archive all carry them.

**[I]** The behavioural explanation, from the postfix-users list (Noel Jones): *"The attempt timed out;
it's impossible to know if the delivery actually succeeded or not."* And: *"Postfix assumes 'not' in
order to not lose mail."*

**[F]** That sentence is the whole design trade-off in eleven words. Postfix chooses **at-least-once**
over **at-most-once**, deliberately, and warns the operator in the log that it has done so. There is
no third option available to it.

**[I]** Red Hat's (partially paywalled) solution article describes the observed lifecycle exactly:
*"Mail is deferred with below messages: postfix/smtp: lost connection with ... while sending end of
data -- message may be sent more than once"* followed by *"After retries, the deferred mail can be
sent successfully."* — i.e. the retry succeeds, and if the first attempt had in fact been committed by
the receiver, the recipient now has two copies.

**[I]** Postfix's timeout for this window is `smtp_data_done_timeout`, default **600s**: *"The Postfix
SMTP client time limit for sending the SMTP '.', and for receiving the remote SMTP server response."*
Ten minutes — matching RFC 1123/5321 and RFC 1047's recommendation. **[U]** I was unable to retrieve
the full `postconf(5)` entry, which I believe also carries an explanatory note about duplicates; the
one-sentence definition above is what I could verify.

**[I] Exim** uses `final_timeout`, default **10m**: *"This is the timeout that applies while waiting
for the response to the final line containing just '.' that terminates a message."* Its `data_timeout`
(per-block) default is 5m, `command_timeout` 5m, `connect_timeout` 5m. **[U]** The Exim specification,
as retrieved, *"does not explicitly describe what happens if the final response is not received within
final_timeout, nor does it address whether delivery is deferred, retried, or warn of duplicate
messages."* Exim bug 2665 ("SMTP timeout after end of data") exists and concerns this window, but the
message I could retrieve is Phil Pennock diagnosing a path-MTU/ICMP-blackhole cause rather than
discussing duplicate semantics.

**[U] qmail.** I could not find qmail documentation addressing the post-dot ambiguity. The qmail
efficiency FAQ I retrieved discusses concurrency, queue scaling and dead-host backoff, and explicitly
does not cover duplicate deliveries or final-ack reliability.

### 6.4 Why the client cannot resolve it locally

**[F]** Enumerate the possible server-side states when the client's read fails:

1. Server never received the dot (network dropped the last segment). Nothing queued. Retry is correct.
2. Server received the dot, began processing, and the connection died before it committed. Nothing
   queued. Retry is correct.
3. Server received the dot, committed to its queue, wrote the `250`, and the reply was lost in
   transit. **Queued.** Retry duplicates.
4. Server received the dot, committed, wrote the `250`, and the reply arrived at the client's kernel
   but the client process died before reading it. **Queued.** Retry duplicates.

States 1–2 and 3–4 are indistinguishable from the client. There is no observable that separates them.
**[F]** The only escapes are (a) an out-of-band query channel the SMTP protocol does not provide,
(b) receiver-side deduplication (§8.4), or (c) an application-level idempotency key carried in the
message (§8.5) — all of which move the problem out of SMTP rather than solving it within SMTP.

---

## 7. Partial recipient acceptance

### 7.1 Protocol semantics

**[N]** RFC 5321 gives each RCPT TO its own reply (§3.3, quoted in §2). It permits, but does not
require, the server to reject DATA when no recipient was accepted (§3.3, quoted in §2). It says
nothing that forbids a server from accepting some recipients and refusing others; that is the normal
case.

**[N]** RFC 2920 states the client's obligation in the mixed case: the client cannot infer the DATA
reply from the RCPT replies, and must check DATA's own reply even when all RCPTs failed.

**[F]** The "at least one recipient accepted" rule is best stated as a *client-side* rule, not a
protocol requirement: a client that has at least one 2yz RCPT reply MAY proceed to DATA and, if it
does and receives a final 2yz, has achieved PARTIALLY ACCEPTED. A client with zero accepted recipients
that proceeds to DATA is not violating anything, but is doing pointless work — and RFC 2920 warns it
must still handle the case where DATA is nonetheless accepted (in which case it should send the
single dot, then RSET).

**[F]** Servers *may* reject the whole transaction on any recipient failure — nothing prevents a server
from answering `550` to every subsequent RCPT, or from `554`-ing the DATA. And some deployments do
exactly this at the policy layer. So a client cannot rely on partial acceptance being available.

**[F]** The critical asymmetry: **RCPT gives per-recipient granularity; the post-DATA reply does not.**
A single `250` at S12 covers the entire accepted set. If the server later fails to deliver to some of
them, the client learns nothing synchronously — it finds out via an asynchronous DSN/bounce, or never.
This is exactly the deficiency LMTP was invented to fix (§9).

### 7.2 Library behaviour

**Python `smtplib`** — the most explicit contract of any library surveyed.

**[I]** Documentation for `SMTP.sendmail`, verbatim: *"This method will return normally if the mail is
accepted for at least one recipient. Otherwise it will raise an exception. That is, if this method
does not raise an exception, then someone should get your mail. If this method does not raise an
exception, it returns a dictionary, with one entry for each recipient that was refused. Each entry
contains a tuple of the SMTP error code and the accompanying error message sent by the server."*

**[I]** `SMTPRecipientsRefused` is documented as *"All recipients were refused. Nobody got the mail."*,
with a `recipients` attribute that is *"A dictionary of exactly the same sort as returned by
`SMTP.sendmail()` containing the errors for each recipient."*

**[I]** The CPython source confirms the contract:

```python
senderrs = {}
if isinstance(to_addrs, str):
    to_addrs = [to_addrs]
for each in to_addrs:
    (code, resp) = self.rcpt(each, rcpt_options)
    if (code != 250) and (code != 251):
        senderrs[each] = (code, resp)
    if code == 421:
        self.close()
        raise SMTPRecipientsRefused(senderrs)
if len(senderrs) == len(to_addrs):
    # the server refused all our recipients
    self._rset()
    raise SMTPRecipientsRefused(senderrs)
(code, resp) = self.data(msg)
if code != 250:
    if code == 421:
        self.close()
    else:
        self._rset()
    raise SMTPDataError(code, resp)
#if we got here then somebody got our mail
return senderrs
```

**[F]** Notes on this code. (a) It treats `251` (user not local, will forward) as success alongside
`250` — correct. (b) The `421` check *inside the loop* raises `SMTPRecipientsRefused` even when
earlier recipients were accepted, so `SMTPRecipientsRefused` does **not** strictly mean "nobody got
the mail" in that path — but since no DATA was sent, nobody did get it, so the outcome claim survives
even though the exception name is misleading about the cause. (c) The return of `senderrs` on the
success path is the PARTIALLY ACCEPTED signal, and it is *easy to ignore*: `smtp.sendmail(...)`
called for effect discards it silently. **[F]** A caller that ignores the return value cannot
distinguish ACCEPTED from PARTIALLY ACCEPTED, which means it cannot tell a user "3 of your 5
recipients were rejected".

**Nodemailer** — richest structured result.

**[I]** Documented fields of the `info` object: *"info.accepted is an array returned by SMTP transports
(includes recipient addresses that were accepted by the server)"*; *"info.rejected is an array
returned by SMTP transports (includes recipient addresses that were rejected by the server)"*;
*"info.pending is an array returned by Direct SMTP transport. Includes recipient addresses that were
temporarily rejected together with the server response"*; *"info.response is a string returned by SMTP
transports and includes the last SMTP response from the server"*; *"info.messageId — most transports
should return the final Message-Id value used with this property"*; *"info.envelope includes the
envelope object for the message"*.

**[I]** The source (`lib/smtp-connection/index.js`) confirms the mechanics. Per-recipient
classification in `_actionRCPT`:

```javascript
if (Number(str.charAt(0)) !== 2) {
    this._envelope.rejected.push(curRecipient);
    err = this._formatError(message, 'EENVELOPE', str, 'RCPT TO');
    err.recipient = curRecipient;
    this._envelope.rejectedErrors.push(err);
} else {
    this._envelope.accepted.push(curRecipient);
}
```

All-rejected short-circuit — the only case that fails the send:

```javascript
if (this._envelope.rejected.length < this._envelope.to.length) {
    // proceed to DATA
} else {
    err = this._formatError("Can't send mail - all recipients were rejected",
        'EENVELOPE', str, 'RCPT TO');
    err.rejected = this._envelope.rejected;
    err.rejectedErrors = this._envelope.rejectedErrors;
    return callback(err);
}
```

And the success payload carries the partial result:

```javascript
const response = { accepted: this._envelope.accepted, rejected: this._envelope.rejected };
if (this._envelope.rejectedErrors.length) { response.rejectedErrors = this._envelope.rejectedErrors; }
```

**[F]** Nodemailer therefore implements exactly the "at least one accepted" rule, and it *succeeds*
(resolves, does not throw) on partial acceptance, exposing the refusals as data. This is the safest of
the surveyed designs: the caller cannot mistake partial acceptance for total failure, though it can
still ignore `rejected` and over-claim success.

**Go `net/smtp`** — all-or-nothing, by omission.

**[I]** Package docs: *"Rcpt issues a RCPT command to the server using the provided email address. A
call to Rcpt must be preceded by a call to Mail and may be followed by a Data call or another Rcpt
call."* The package carries the notice *"The smtp package is frozen and is not accepting new
features."*

**[I]** `SendMail`'s recipient loop, verbatim from the Go source:

```go
	for _, addr := range to {
		if err = c.Rcpt(addr); err != nil {
			return err
		}
	}
```

**[F]** The first rejected recipient aborts the entire send. No message is transferred, nobody gets it,
and the caller receives one error naming one address. Partial acceptance is unreachable through
`SendMail`. It *is* reachable by driving `Client.Mail`/`Client.Rcpt`/`Client.Data` yourself and
ignoring individual `Rcpt` errors — the API supports it, the convenience wrapper does not.

**lettre** — all-or-nothing, by explicit abort.

**[I]** `SmtpConnection::send`:

```rust
    try_smtp!(self.command(Mail::new(envelope.from().cloned(), mail_options)), self);
    // Recipient
    for to_address in envelope.to() {
        try_smtp!(self.command(Rcpt::new(to_address.clone(), vec![])), self);
    }
    // Data
    try_smtp!(self.command(Data), self);
    // Message content
    let result = try_smtp!(self.message(email), self);
    Ok(result)
```

**[I]** The `try_smtp!` macro calls `$client.abort()` on any error before returning. **[F]** So a single
rejected recipient aborts the transaction (with an RSET/quit) and returns `Err`. lettre answers the
central question conservatively: it never produces PARTIALLY ACCEPTED, at the cost of failing the
whole send because one address is bad.

**MailKit** — aborts by default; partial acceptance available via an override.

**[I]** `SmtpClient.OnRecipientNotAccepted` is documented as *"Invoked when a recipient is not accepted
by the SMTP server"*, and *"The default implementation throws an appropriate SmtpCommandException."*

**[I]** The maintainer's description of the resulting sequence: *"MAIL FROM command: If this fails,
processing stops entirely"*; RCPT TO commands are *"executed for each recipient sequentially. As soon
as any of them fail, the command sequence is terminated and an exception is thrown for the failed
recipient address"*; DATA is *"only sent if all previous commands succeed."*

**[I]** The source shows the machinery that supports the overridden case:

```csharp
int recipientsAccepted = 0;
for (int i = 0; i < recipients.Count; i++) {
    if (RcptTo (format, message, recipients[i], pipeline, cancellationToken))
        recipientsAccepted++;
}
...
if (recipientsAccepted == 0) {
    OnNoRecipientsAccepted (message);
    throw new SmtpCommandException (SmtpErrorCode.MessageNotAccepted,
        SmtpStatusCode.TransactionFailed, "No recipients were accepted.");
}
```

and the response parser:

```csharp
bool ParseRcptToResponse (MimeMessage message, MailboxAddress mailbox, SmtpResponse response)
{
    if (response.StatusCode < (SmtpStatusCode) 300) { OnRecipientAccepted (message, mailbox, response); return true; }
    if (response.StatusCode == SmtpStatusCode.AuthenticationRequired) throw new ServiceNotAuthenticatedException (response.Response);
    OnRecipientNotAccepted (message, mailbox, response);
    return false;
}
```

**[F]** Reading the two together: because the default `OnRecipientNotAccepted` throws, the loop never
completes when a recipient is refused, and `recipientsAccepted == 0` is only reachable in programs
that override the hook to swallow. So MailKit's *default* is lettre-like (abort on first refusal), and
its *opt-in* behaviour is Nodemailer-like (proceed if ≥1 accepted). That is a good design — the unsafe
mode requires an explicit decision — but it means a MailKit `SmtpCommandException` with
`SmtpErrorCode.RecipientNotAccepted` reliably means NOT SENT only in the default configuration.

**[I]** The error taxonomy is well-defined: `MessageNotAccepted` — *"The message was not accepted for
delivery. This may happen if the server runs out of available disk space."*; `SenderNotAccepted` —
*"The sender's mailbox address was not accepted."*; `RecipientNotAccepted` — *"A recipient's mailbox
address was not accepted. Check the Mailbox property for the particular recipient mailbox that was not
accepted."*; `UnexpectedStatusCode` — *"An unexpected status code was returned by the server."*

**Jakarta Mail / JavaMail** — the most explicit partial-send model, opt-in, and the most dangerous
default-off behaviour.

**[I]** `SendFailedException` class doc: *"This exception is thrown when the message cannot be sent. The
exception includes those addresses to which the message could not be sent as well as the valid
addresses to which the message was sent and valid addresses to which the message was not sent."* Its
three accessors: `getValidSentAddresses()` — *"Return the addresses to which this message was sent
succesfully."* [sic]; `getValidUnsentAddresses()` — *"Return the addresses that are valid but to which
this message was not sent."*; `getInvalidAddresses()` — *"Return the addresses to which this message
could not be sent."*

**[I]** The switch is the `mail.smtp.sendpartial` property: *"If set to true, and a message has some
valid and some invalid addresses, send the message anyway, reporting the partial failure with a
SendFailedException."*

**[I]** Per-address detail: *"When sending a message, detailed information on each address that fails is
available in an `SMTPAddressFailedException` chained off the top level `SendFailedException` that is
thrown."*

**[F]** This is the canonical **REPORTED-FAILURE-BUT-SENT** design. With `sendpartial=true`, a
successful partial send *throws*. A caller with a generic `catch (SendFailedException e) { retry(); }`
— which is the natural thing to write — sends the message a second time to everyone in
`getValidSentAddresses()`. The exception carries exactly the information needed to retry safely
(retry only `getValidUnsentAddresses()`), and exactly the shape that invites unsafe retry.

**PHPMailer** — same hazard, without the opt-in.

**[I]** From `PHPMailer::smtpSend`, the recipient loop collects failures:

```php
foreach ([$this->to, $this->cc, $this->bcc] as $togroup) {
    foreach ($togroup as $to) {
        if (!$this->smtp->recipient($to[0], $this->dsn)) {
            $error = $this->smtp->getError();
            $bad_rcpt[] = ['to' => $to[0], 'error' => $error['detail']];
            $isSent = false;
        } else { $isSent = true; }
        $callbacks[] = ['issent' => $isSent, 'to' => $to[0], 'name' => $to[1]];
    }
}
```

it proceeds to DATA whenever any recipient survived:

```php
if ((count($this->all_recipients) > count($bad_rcpt)) && !$this->smtp->data($header . $body)) {
    throw new Exception(self::lang('data_not_accepted'), self::STOP_CRITICAL);
}
```

and *then* throws about the refusals — after the message has been transferred and accepted:

```php
if (count($bad_rcpt) > 0) {
    $errstr = '';
    foreach ($bad_rcpt as $bad) { $errstr .= $bad['to'] . ': ' . $bad['error']; }
    throw new Exception(self::lang('recipients_failed') . $errstr, self::STOP_CONTINUE);
}
```

**[F]** So PHPMailer's default is: partial acceptance → message delivered to the good addresses →
`send()` reports failure. The `STOP_CONTINUE` severity is the only hint that this is not fatal.
**[I]** PHPMailer issue #3089 is a user hitting exactly this and being confused by it: *"Mail was sent
but `send()` returns false without throwing an Exception which I think is not the intended
behavior"* — with debug output showing the server had replied `250 2.0.0 Ok: queued` while PHPMailer
reported *"SMTP Error: The following recipients failed: ... Recipient address rejected: User unknown
in virtual alias table"*.

### 7.3 Library comparison table

| Library | On a refused RCPT (others OK) | Does DATA still happen? | Partial result exposed as | Call outcome on partial acceptance | Silent-duplicate-on-retry hazard |
|---|---|---|---|---|---|
| **Python `smtplib`** | Records in `senderrs`, continues loop | **Yes**, if ≥1 accepted | Return value: dict `{addr: (code, msg)}` | **Success (returns)** | Low — success is success; but ignoring the return value hides refusals |
| **Nodemailer (SMTP)** | Pushes to `rejected` + `rejectedErrors`, continues | **Yes**, if ≥1 accepted | `info.accepted` / `info.rejected` / `info.rejectedErrors` (+ `info.pending` for Direct transport) | **Success (resolves)** | Low |
| **Go `net/smtp` (`SendMail`)** | Returns error immediately | **No** | Single `error`, one address | **Failure, nothing sent** | None (nothing sent) — but no partial capability at all |
| **lettre** | `try_smtp!` → `abort()` → `Err` | **No** | Single `Error` | **Failure, nothing sent** | None |
| **MailKit (default)** | `OnRecipientNotAccepted` throws | **No** | `SmtpCommandException` + `Mailbox` (one address) | **Failure, nothing sent** | None by default |
| **MailKit (`OnRecipientNotAccepted` overridden)** | Counted, loop continues | **Yes**, if `recipientsAccepted > 0` | Whatever the override records | **Success** | Low, but the app owns the bookkeeping |
| **Jakarta Mail, `sendpartial=false` (default)** | Aborts, no send | **No** | `SendFailedException` + `getInvalidAddresses()` | **Failure, nothing sent** | None |
| **Jakarta Mail, `sendpartial=true`** | Continues | **Yes** | `SendFailedException` with `getValidSentAddresses()` / `getValidUnsentAddresses()` / `getInvalidAddresses()` + chained `SMTPAddressFailedException` | **THROWS despite success** | **HIGH** — naive catch-and-retry re-sends to `getValidSentAddresses()` |
| **PHPMailer** | Collects `$bad_rcpt`, continues | **Yes**, if `all_recipients > bad_rcpt` | Exception message string (`recipients_failed`), severity `STOP_CONTINUE`; `$callbacks` array has per-address `issent` | **THROWS / returns false despite success** | **HIGH** — same shape as Jakarta Mail |

---

## 8. Retry safety

### 8.1 Transient vs permanent

**[N]** RFC 2821 §4.2.1 (RFC 5321's predecessor; wording carried forward):
- *"2yz Positive Completion Reply: The requested action has been successfully completed. A new mail
  transaction may be initiated."*
- *"3yz Positive Intermediate Reply: The command has been accepted, but the requested action is being
  held in abeyance, pending receipt of further information."*
- *"4yz Transient Negative Completion Reply: The command was not accepted and the requested action did
  not occur. However, the error condition is temporary, and the same request may be retried later."*
- *"5yz Permanent Negative Completion Reply: The command was not accepted and the requested action did
  not occur. The SMTP client SHOULD NOT repeat the same request."*

**[F]** The phrase *"the requested action did not occur"* is the load-bearing part for outcome
analysis: for both 4yz and 5yz, at any phase including the post-dot reply, the client has positive
knowledge of NOT SENT. Reply codes are never ambiguous. **Only the absence of a reply is ambiguous.**

**[N]** RFC 1123 §5.3.1.1 on retry cadence: *"The sender MUST delay retrying a particular destination
after one attempt has failed. In general, the retry interval SHOULD be at least 30 minutes"*, and
*"Retries continue until the message is transmitted or the sender gives up; the give-up time generally
needs to be at least 4-5 days."* Its discussion suggests *"two connection attempts in the first hour
the message is in the queue, and then backing off to once every two or three hours"*, and
*"The parameters to the retry algorithm MUST be configurable."*

**[F]** These intervals are written for MTA-to-MTA relay, where the retrying party holds custody. They
are wildly inappropriate for an application-level "retry the send" in a request handler or a job
queue, where a retry seconds later is normal. Application retry policies inherit none of SMTP's
safety assumptions.

### 8.2 Greylisting

**[N]** RFC 6647 defines greylisting as *"the practice of providing temporarily degraded service to
unknown email clients as an anti-abuse mechanism"*, exploiting the fact that most spam-sending
software does not implement proper retry queues.

**[N]** On code choice, RFC 6647 states that *"the only two reasonable choices are 421 if the
implementation wishes to terminate the connection immediately and 450 otherwise"*, and notes the
practical impact of the choice is minimal.

**[N]** Greylisting can be applied at connection, HELO/EHLO, MAIL FROM, RCPT TO, or DATA — including
*after* the message body has been received. RFC 6647 discourages the last: *"Applying greylisting
based on actual message content (i.e., post-DATA) is substantially more expensive than any of the
other alternatives both in terms of the resources required to accept and temporarily store a complete
message body (which can be quite substantial) and any processing that is done on that content."*

**[N]** Retry windows: the recommended acceptance window is *"from one minute to 24 hours"*, with
records aging out after *"at least one week"* by default.

**[I]** Wikipedia's summary of practice: *"Mail from unrecognized servers is typically delayed by about
15 minutes, and could be delayed up to a few days for poorly configured sending systems"*, and
*"Temporary rejection can be issued at different stages of the SMTP dialogue."*

**[F]** Consequences for the client:
- Greylisting is a **4yz**, therefore unambiguous, therefore NOT SENT, therefore safe to retry. It
  never creates a duplicate by itself.
- Post-DATA greylisting means the client has already paid the full transfer cost and must pay it
  again. It also means a client whose post-dot read times out *while the server is deciding whether
  to greylist* lands in the danger zone with the whole body already transferred.
- **[F]** Greylisting is a strong argument against short application-level timeouts on the final read:
  the greylisting decision is often made after content inspection, extending the synchronization gap.
- **[F]** Greylisting against a multi-MX destination interacts badly with retry-to-a-different-host:
  the triplet is per-server, so retrying elsewhere resets the clock. This is a delay problem, not a
  duplication problem.

### 8.3 What "retry the whole send" does to already-accepted recipients

**[F]** This is the practical crux. Consider a 5-recipient send where 4 are accepted, 1 refused with
`550`, and the transaction completes with `250`. The outcome is PARTIALLY ACCEPTED: four copies exist
downstream. If the library reported this as a failure (Jakarta Mail with `sendpartial`, PHPMailer),
and the caller retries the *whole* send:

- The 4 good recipients receive a **second copy**.
- The bad recipient is refused again.
- The library throws again.
- A retry loop with N attempts delivers N copies to the good recipients and never succeeds.

**[F]** The correct recovery, in every case, is to retry only the addresses the client can prove were
*not* accepted. Jakarta Mail hands you exactly that set (`getValidUnsentAddresses()`); PHPMailer's
`$callbacks` array carries per-address `issent` flags but is not surfaced through the exception;
Python's `senderrs` and Nodemailer's `rejected` give the complement on the success path.

**[F]** For the COMPLETION UNKNOWN case there is no safe subset — the ambiguity covers every accepted
recipient at once. That is the qualitative difference between partial acceptance (recoverable with
care) and post-dot ambiguity (not recoverable within SMTP).

### 8.4 Does any deduplication exist?

**[I] Yes, at some receivers, keyed on Message-ID.** Cyrus IMAP implements it: *"If enabled, lmtpd will
suppress delivery of a message to a mailbox if a message with the same message-id (or
resent-message-id) is recorded as having already been delivered to the mailbox."* The
`duplicatesuppression` option defaults to **1** (on); the mechanism is *"a lookup ... in the duplicate
delivery database for a message-id/mailbox pair"*, and it also covers Sieve redirects (on a
*"message-id/redirect-target basis"*) and vacation replies (via *"a hash of the sender's address and
the vacation message"*). The backend defaults to `twoskip`, stored at `configdirectory/deliver.db`.

**[I]** Sieve has a standardised duplicate test, RFC 7352: *"This document defines a new test command,
'duplicate', for the Sieve email filtering language. This test adds the ability to detect
duplications."* By default it keys on Message-ID — *"In its basic form, the test gets the unique ID
from the content of the message's Message-ID header field"* — and *"A default expiration time of
around 7 days is usually appropriate."* RFC 7352 motivates it with mailing-list and cross-post
scenarios rather than retry-induced duplicates.

**[F]** Implications and limits:
- Deduplication is a **receiver-side, opt-in, per-mailbox** facility. It is not part of SMTP, not
  guaranteed, and not something a sender may rely on.
- It is only effective if the retried message carries the **same Message-ID**. A client that
  regenerates the Message-ID on retry defeats every dedup mechanism that exists. **[F]** This is a
  concrete, actionable design rule: *pin the Message-ID at message-construction time, not at
  send time, and reuse it across retries.* Nodemailer's `info.messageId` (*"most transports should
  return the final Message-Id value used"*) exists partly to make this observable.
- Cyrus's window is per-database and mailbox-scoped; Sieve's is ~7 days. Neither is documented as a
  guarantee.

**[U]** Whether Gmail, Outlook.com/Exchange Online, or Yahoo deduplicate on Message-ID at the boundary:
I found only user-forum anecdotes, no vendor documentation, and I am recording this as unverified in
both directions. Do not design on the assumption that large consumer providers dedupe.

### 8.5 Provider-side idempotency (verified as of this compilation)

| Provider | Idempotency key? | Evidence |
|---|---|---|
| **Resend** | **Yes** | Docs: send the key in the *"`Idempotency-Key` HTTP header"*; for SMTP, use *"the `Resend-Idempotency-Key` email header instead"*. *"Idempotency keys are kept in the system for 24 hours."* On replay, *"our API will give the same response, without actually sending the email again."* Keys are *"up to 256 characters and must be unique per API request"*; supported on *"`POST /emails` and the `POST /emails/batch` endpoints"*. |
| **Amazon SES v2** | **No** | The documented request parameters for `SendEmail` are ConfigurationOverrides, ConfigurationSetName, Content, Destination, EmailTags, EndpointId, FeedbackForwardingEmailAddress(+IdentityArn), FromEmailAddress(+IdentityArn), ListManagementOptions, ReplyToAddresses, TenantName. **No idempotency token, client request token, or idempotency key.** |
| **SendGrid v3 `/mail/send`** | **No** | Documented body parameters (personalizations, from, to, cc/bcc, subject, content, attachments, template_id, reply_to(_list), headers, tracking_settings, mail_settings, send_at, batch_id, asm, ip_pool_name) and headers (Authorization, Content-Encoding) include no idempotency key. |
| **Postmark** | **No** | *"At this time, Postmark does not currently support an idempotency key feature."* The support article suggests using HTTP/API error codes and webhooks instead. |
| **Mailgun** | **No (requested, "planned")** | Public feature request *"Add Idempotency-Key to request ala Stripe's API"*, open since Feb 2017, marked *under review* Jan 2024 and *planned* Jul 2024; not implemented. |
| **Brevo** | **Yes** (third-party report) | **[I/U]** An engineering write-up reports Brevo supports an `idempotencyKey` header with a 15-minute window, and that they migrated because *"Sendgrid didn't have such a feature."* Reported, not verified against Brevo's own docs. |

**[F]** Resend's `Resend-Idempotency-Key` *email header* is the notable design point for this dossier:
it is the only mechanism found that carries an idempotency token **through an SMTP submission**, which
is exactly what would be needed to make the post-dot ambiguity survivable without leaving SMTP. It
works because the provider is the receiving MTA and can dedupe on a header it defines. **[F]** The
same trick is available to anyone who controls both ends of a submission path, and is not available
for arbitrary internet mail.

**[F]** Note the shape of the general result: the *providers* that offer idempotency do so at their
HTTP API layer, and the ones without it push the problem to the caller. Postmark's own blog is candid
about why exactly-once is not on offer: *"Systems that purportedly provide 'exactly once delivery'
must introduce an additional network roundtrip... This both amplifies all of the above issues, and is
substantially more complex."* Their recommendation is idempotent receivers.

### 8.6 Splitting one send into per-recipient transactions

**[F]** A widely-used mitigation is to send N separate transactions, one recipient each (or one
transaction per provider-side "personalization"). The trade-offs:

**Gains.** (a) The outcome per recipient becomes unambiguous — each recipient gets its own final reply,
recovering the granularity SMTP loses at S12. (b) A retry after a COMPLETION UNKNOWN affects exactly
one recipient, bounding the blast radius. (c) Partial acceptance disappears as a category: each
transaction is simply ACCEPTED or NOT SENT. (d) Per-recipient bounce attribution becomes trivial.

**Costs.** (a) N× the bandwidth and N× the server work — the body is transferred once per recipient.
(b) N× exposure to the danger zone: N independent chances to land in COMPLETION UNKNOWN, though each
with 1/N of the consequence. (c) Recipients can no longer see each other in the envelope (usually
desirable). (d) Rate limits and per-connection message caps bite harder. (e) It multiplies the
greylisting delay if the destination greylists per-recipient.

**[F]** The expected-duplicates arithmetic favours splitting: with per-transaction ambiguity
probability *p*, a single 5-recipient transaction produces 5 duplicate messages with probability *p*,
expected 5*p*; five 1-recipient transactions produce an expected 5*p* duplicates too, but the variance
is far lower and each incident is individually recoverable. The real win is (a) and (c), not the
duplicate count.

---

## 9. LMTP (RFC 2033) vs SMTP: per-recipient post-DATA status

**[N]** RFC 2033 exists precisely because of the granularity collapse at S12. Its statement of the
problem: *"a single mail transaction may specify multiple recipients and the final '.' of the DATA
command may return only one reply code, to indicate the status of the entire transaction."*

**[N]** Its fix: *"after the final '.', the server returns one reply for each previously successful RCPT
command in the mail transaction, in the order that the RCPT commands were issued."* And, removing any
ambiguity about aliasing: *"Even if there were multiple successful RCPT commands giving the same
forward-path, there must be one reply for each successful RCPT command."*

**[N]** LMTP is deliberately not SMTP-compatible at the handshake, to prevent accidental cross-wiring:
*"The HELO and EHLO commands of ESMTP are replaced by the LHLO command. This permits a
misconfiguration where both parties are not using the same protocol to be detected."*

**[N]** Motivation for a non-queueing receiver: *"In some limited situations, it is desirable to have a
server which does not manage a queue, instead relying on the client to perform queue management."*

**[I]** Nodemailer implements the LMTP reply stream explicitly, and its handler shows what per-recipient
post-DATA status buys you — it can *demote* a recipient from accepted to rejected after the body was
sent:

```javascript
if (Number(str.charAt(0)) !== 2) {
    err = this._formatError('Message failed for recipient ' + recipient, 'EMESSAGE', str, 'DATA');
    err.recipient = recipient;
    this._envelope.rejected.push(recipient);
    this._envelope.rejectedErrors.push(err);
    for (let i = 0, len = this._envelope.accepted.length; i < len; i++) {
        if (this._envelope.accepted[i] === recipient) { this._envelope.accepted.splice(i, 1); }
    }
}
if (final) { return callback(null, str); }
```

**[F]** What LMTP fixes and what it does not:
- **Fixes:** the partial-acceptance-after-DATA blind spot. Under LMTP the client learns, synchronously,
  which recipients were committed and which were not, and can retry exactly the failed subset.
- **Does not fix:** the danger zone. If the connection dies after the dot and *before* the per-recipient
  replies are read, the client is in the same COMPLETION UNKNOWN state — worse, it may read *some* of
  the per-recipient replies and lose the rest, yielding a partially-known outcome. **[F]** The
  ambiguity is reduced in scope, not eliminated.

**Where you actually get per-recipient results:**

| Setup | Per-recipient post-DATA status? |
|---|---|
| Internet SMTP relay (MTA→MTA, port 25) | **No** — one reply for the whole transaction |
| SMTP submission to a provider (587/465) | **No** at the SMTP layer |
| **[I]** Postfix → Dovecot final delivery over LMTP | **Yes** — this is the standard deployment for LMTP and is documented by both projects |
| Postfix `lmtp` transport → any LMTP-speaking store (Cyrus, Dovecot) | **Yes** |
| **[I]** SES v2 `SendBulkEmail` (HTTP, not SMTP) | **Yes, per entry** — the response contains `BulkEmailEntryResults`, documented as *"One object per intended recipient. Check each response object and retry any messages with a failure status."* Each entry carries `Status`, `MessageId`, `Error`. |
| **[U]** SendGrid `personalizations` | Response is a single `202`; per-personalization synchronous status not documented. Per-recipient outcomes arrive asynchronously via event webhooks. |

**[F]** The pattern worth naming: **per-recipient synchronous status is available at the ends of the
path (bulk HTTP APIs at the sending end, LMTP at the delivery end) and unavailable in the middle
(SMTP relay).** Any system that needs per-recipient certainty must either split into per-recipient
transactions (§8.6) or consume asynchronous per-recipient events (DSNs, provider webhooks).

---

## 10. Real-world evidence of duplicate-delivery pain

Independent sources, ordered roughly by strength.

**1. Postfix's own log string.** `conversation with <host> timed out while sending end of data --
message may be sent more than once` / `lost connection with <host> while sending end of data --
message may be sent more than once`. **[F]** An MTA that ships a log message whose text is a warning
about duplicates is the strongest possible evidence that the ambiguity is real, common enough to
warrant a dedicated message, and unresolvable by the MTA. Attested across:
- **[I]** Trend Micro Email Security KB (KA-0001343), which attributes it to Cisco ASA SMTP fixup/ESMTP
  inspection and reports the user-visible symptom plainly: *"You will receive many repeat emails."*
- **[I]** Red Hat solution 3128991: *"Mail is deferred with below messages: postfix/smtp: lost
  connection with ... while sending end of data -- message may be sent more than once"* and *"After
  retries, the deferred mail can be sent successfully."*
- **[I]** postfix-users, Proxmox, Zimbra, PostfixAdmin, Gentoo and mail-in-a-box threads carrying the
  same string.

**2. The Postfix maintainers' explanation.** **[I]** From the postfix-users list: *"The attempt timed
out; it's impossible to know if the delivery actually succeeded or not."* / *"Postfix assumes 'not' in
order to not lose mail."* **[F]** This is an explicit, deliberate choice of at-least-once over
at-most-once by a major MTA.

**3. GitLab issue #406769 — "eMail send 4 times."** **[I]** After a 15.9.3→15.10.2 upgrade, users
received four copies of each message. The Sidekiq logs show
`"error_message":"Net::ReadTimeout with #<Socket:(closed)>","error_class":"Net::ReadTimeout"` inside
`ActionMailer::MailDeliveryJob` with `"retry":3`. **[F]** This is the canonical shape: an SMTP read
timeout (very plausibly on the final reply) turns an ACCEPTED into a COMPLETION UNKNOWN, the job
framework's at-least-once retry policy converts that into three more sends, and the recipient gets
four copies. Retry count 3 → 4 total deliveries is exactly consistent.

**4. Sidekiq issue #3613 — "The same email is sent and received multiple times even though Sidekiq job
failed."** **[I]** The reporter's own words: *"even though Sidekiq considers this a failed job, the
email does get sent successfully. The end result is that I keep getting the same email over and over
because Sidekiq thinks the job has failed and so it keeps retrying."* The proximate cause in this
case was a Rails autoload/middleware issue rather than SMTP, but **[F]** the mechanism is identical
and generalises: **any error raised after the send but before the job commits produces unbounded
duplicates under at-least-once retry.** A failed QUIT, a post-send logging error, or a
`SendFailedException` from a partial send all occupy that window.

**5. aws-sdk-js issue #1913 — "[AWS.SES] Retry mechanism on response parse failure results in multiple
mails sent."** **[I]** *"When sending emails with the SDK, if for any reason there is an error while
parsing the XML response from the API call, the retry mechanism causes the API call to be executed
multiple times (1 + 3 in my case) even though the initial call was successful."* Triggered by
`DOMParser` being unavailable (e.g. in a web worker). **[F]** This is the danger zone recreated one
layer up: the request succeeded, the *response* could not be interpreted, the SDK's retry policy
treated an interpretation failure as a transport failure, and SES — which has no idempotency key
(§8.5) — happily sent four emails. It demonstrates that the ambiguity is not an artifact of SMTP;
it is inherent to any non-idempotent remote side effect.

**6. PHPMailer issue #3089.** **[I]** The reporter observed the server reply `250 2.0.0 Ok: queued`
while PHPMailer reported failure and `send()` returned false. **[F]** Direct evidence of the
REPORTED-FAILURE-BUT-SENT state in a mainstream library, from a confused user rather than a
theoretician.

**7. SwiftMailer issue #1265.** **[I]** Pipelining desynchronisation causing a subsequent, valid message
to fail with `503 Bad sequence of commands`. **[F]** Evidence that outcome misattribution on pooled
connections is a real failure mode.

**8. Practitioner write-ups converging on the same conclusion.**
- **[I]** A team using Django + Celery had all 32 workers send the same email, giving customers 32
  copies; they fixed it with PostgreSQL advisory locks (`django-pglock`) and then moved to a provider
  with idempotency keys because *"Sendgrid didn't have such a feature."*
- **[I]** Hacker News "Ask HN: How do you handle duplicate side effects when jobs, workflows retry?"
  converges on at-least-once + idempotent receivers, with the recurring caveat that not all services
  support idempotency, and the observation that even atomic-lock schemes have a hole: *"Process
  acquires atomic lock, calls external API successfully, freezes before releasing lock, lock expires,
  new process acquires it, new process calls API again → duplicate."*
- **[I]** Postmark's engineering blog on why they deliver webhooks at-least-once, describing the
  symmetric case: *"your server accepts the message, and then responds with a 200-level http status
  code... our system doesn't receive the confirmation that your system accepted the webhook."*
- **[I]** Mailgun's idempotency feature request, open since 2017, with commenters citing *"preventing
  duplicate emails caused by connection interruptions."*

**[F]** Across these sources the same causal chain appears repeatedly and independently:
*ambiguous outcome → generic error → at-least-once retry → duplicate*. The SMTP-specific step
(post-dot timeout) is only one entry point into that chain; job-queue retries, SDK response-parse
retries, and misreported partial acceptance are the others, and they are more common in application
code than the protocol-level case.

---

## 11. Timeouts

### 11.1 Normative recommendations

**[N]** RFC 1123 §5.3.2 ("Timeouts in SMTP") requires per-command timeouts rather than one
transaction-wide timeout: *"A sender-SMTP SHOULD use option (a), per-command timeouts. Timeouts SHOULD
be easily reconfigurable, preferably without recompiling the SMTP code."* Its rationale for rejecting
a single transaction timeout is that such a value would have to be impractically large to accommodate
big messages and long recipient lists. Recommended minimums:

| Command / phase | RFC 1123 §5.3.2 minimum |
|---|---|
| Initial 220 message | 5 minutes |
| MAIL command | 5 minutes |
| RCPT command | 5 minutes |
| DATA initiation (await `354`) | 2 minutes |
| Data block (per TCP SEND) | 3 minutes |
| **DATA termination (await `250` after the dot)** | **10 minutes** |
| Receiver awaiting next command | at least 5 minutes |

**[N]** RFC 5321 §4.5.3.2 carries these values forward. Its subsection headings are themselves the
values, and are verbatim from the RFC's table of contents:

```
4.5.3.2.1. Initial 220 Message: 5 Minutes
4.5.3.2.2. MAIL Command: 5 Minutes
4.5.3.2.3. RCPT Command: 5 Minutes
4.5.3.2.4. DATA Initiation: 2 Minutes
4.5.3.2.5. Data Block: 3 Minutes
4.5.3.2.6. DATA Termination: 10 Minutes
4.5.3.2.7. Server Timeout: 5 Minutes
```

**[U]** I could not retrieve the body prose of RFC 5321 §4.5.3.2 (see §0). The *values* above are
verbatim; the *explanatory sentences* in RFC 5321 are not quoted here because I could not verify them.

**[N]** RFC 1047's independent recommendation for the same window: *"the timeout for reply to the final
dot should probably be at least 5 minutes and a timeout of 10 minutes would not be unreasonable."*

**[F]** The 10-minute figure for DATA termination is the single most consequential number in this
dossier, and it is 2–5× every other phase's timeout. It exists because the server may legitimately be
doing slow work (queue commit, virus scan, list expansion) before it can honestly commit. **A client
that shortens this timeout is directly trading correctness for latency: it converts server slowness
into COMPLETION UNKNOWN, and thence into duplicates.**

### 11.2 What implementations actually default to

**MTAs** (verified from their own docs):

| MTA | Parameter | Default |
|---|---|---|
| Postfix | `smtp_connect_timeout` | 30s |
| Postfix | `smtp_helo_timeout` | 300s |
| Postfix | `smtp_mail_timeout` | 300s |
| Postfix | `smtp_rcpt_timeout` | 300s |
| Postfix | `smtp_data_init_timeout` | 120s |
| Postfix | `smtp_data_xfer_timeout` | 180s |
| **Postfix** | **`smtp_data_done_timeout`** | **600s** — *"The Postfix SMTP client time limit for sending the SMTP '.', and for receiving the remote SMTP server response."* |
| Postfix | `smtp_quit_timeout` | 300s |
| Exim | `connect_timeout` | 5m |
| Exim | `command_timeout` | 5m |
| Exim | `data_timeout` | 5m (per block) |
| **Exim** | **`final_timeout`** | **10m** — *"This is the timeout that applies while waiting for the response to the final line containing just '.' that terminates a message."* |

**[F]** Postfix and Exim both implement the RFC's phase structure faithfully and both use 10 minutes for
the post-dot window. Their defaults are the reference against which library defaults should be judged.

**Client libraries** (verified from docs or source):

| Library | Timeout model | Default | Post-dot specific? | Source of truth |
|---|---|---|---|---|
| **Python `smtplib`** | One socket timeout for the whole connection | *"if not specified, the global default timeout setting will be used"* (i.e. `socket.getdefaulttimeout()`, normally `None` = **block forever**) | **No** | Constructor docs; also *"If the timeout parameter is set to be zero, it will raise a ValueError to prevent the creation of a non-blocking socket."* (3.9+) |
| **Nodemailer (SMTP)** | Three phase timeouts | `connectionTimeout` **120000 ms**; `greetingTimeout` **30000 ms**; `socketTimeout` **600000 ms** (*"How long a connection can remain idle... The default is 10 minutes"*); `dnsTimeout` **30000 ms** | **No** — but `socketTimeout` = 600s happens to match the RFC's post-dot recommendation | Nodemailer SMTP transport docs |
| **lettre** | One timeout applied to SMTP commands | **60s** — source: `const DEFAULT_TIMEOUT: Duration = Duration::from_secs(60);` | **No** | `lettre/transport/smtp/mod.rs` |
| **MailKit** | One socket read/write timeout | **120000 ms (2 minutes)** — source: `int timeout = 2 * 60 * 1000;`; property doc: *"Gets or sets the timeout for network streaming operations, in milliseconds"* / *"Gets or sets the underlying socket stream's ReadTimeout and WriteTimeout values."* | **No** | `MailKit/Net/Smtp/SmtpClient.cs` |
| **Go `net/smtp`** | **None** | **No timeout of any kind.** `Dial` is `net.Dial("tcp", addr)` with no deadline; the strings "Deadline" and "Timeout" do not appear in `smtp.go` | **No** | Go source; open issue #16436 requests timeout support; package is frozen |
| **Jakarta Mail** | Three socket timeouts | `mail.smtp.connectiontimeout` — *"Default is infinite timeout"*; `mail.smtp.timeout` (read) — *"Default is infinite timeout"*; `mail.smtp.writetimeout` — *"Default is infinite timeout"* | **No** | JavaMail SMTP package summary |

**[F]** Observations that matter for outcome semantics:

1. **No surveyed client library implements per-phase timeouts.** Every one of them applies a single
   socket timeout (or none) across all phases. The RFC's carefully-graduated 2/3/5/10-minute structure
   is implemented by MTAs and by nobody else.
2. **Two libraries default to "wait forever" (Python, Jakarta Mail) and one has no timeout mechanism at
   all (Go).** **[F]** Counter-intuitively, this is the *safe* default for the danger zone: a client
   that waits forever never manufactures a spurious COMPLETION UNKNOWN. It is unsafe for liveness —
   a hung connection ties up a worker indefinitely — which is why applications set short timeouts, and
   why they then get duplicates.
3. **lettre's 60s and MailKit's 120s are both shorter than the RFC's 10-minute post-dot
   recommendation, by 10× and 5× respectively.** **[F]** Applied uniformly to the final read, these
   defaults will time out on any receiver that takes more than a minute (lettre) or two (MailKit) to
   commit — which is entirely legal receiver behaviour under RFC 5321 §4.5.3.2.6 and explicitly
   anticipated by RFC 1047. Each such timeout is a COMPLETION UNKNOWN. **This is, in my assessment,
   the most under-appreciated duplicate-generating default in the ecosystem**, and I flag it as
   inference: I did not find an incident report attributing duplicates specifically to lettre's or
   MailKit's default timeout.
4. **Nodemailer's `socketTimeout` of 600000 ms is the only client default that matches the RFC's
   post-dot guidance**, and appears to do so by coincidence (it is documented as an *idle* timeout,
   not a post-dot timeout).
5. **[F]** The practical recommendation that falls out: if a client library gives you one timeout knob,
   set it to ≥ 600s and enforce liveness with a separate, longer supervisory deadline that treats
   expiry as COMPLETION UNKNOWN rather than as failure. Do not set a single short socket timeout and
   retry on it.

---

## 12. Synthesis: what a client can legitimately claim

**[F]** Distilled decision rules, all derived from the [N] and [I] material above:

1. **Anything before the terminating dot is NOT SENT.** Full stop. Every failure from S0 through S10 —
   network, TLS, auth, 4xx, 5xx, protocol violation — leaves zero copies downstream. Retry freely.
2. **Any explicit reply code, at any phase, is unambiguous.** 2yz means it happened; 4yz and 5yz both
   mean *"the requested action did not occur"* (RFC 2821 §4.2.1). Codes never create ambiguity.
3. **Only the absence of a reply after the dot creates ambiguity**, and no client-side information can
   resolve it. Both RFC 1047 (*"the message has been duplicated. Both mailers have active copies"*)
   and Postfix's operational choice (*"Postfix assumes 'not' in order to not lose mail"*) accept
   at-least-once as the only workable answer.
4. **The last point of full per-recipient knowledge is the end of RCPT TO.** After DATA, SMTP gives one
   answer for the whole recipient set. LMTP restores per-recipient granularity; SMTP does not.
5. **Partial acceptance is a success, and libraries that report it as a failure are the primary
   duplicate hazard in application code** — more so than the protocol-level ambiguity, because it
   fires deterministically on every send to a list containing one bad address.
6. **Retry only what you can prove was not accepted.** Whole-send retry after partial acceptance
   duplicates deterministically.
7. **Pin the Message-ID and reuse it across retries.** It is the only key any existing deduplication
   mechanism (Cyrus `duplicatesuppression`, Sieve RFC 7352) can use, and regenerating it defeats them
   all. Where the provider supports it, carry an idempotency key instead or as well (Resend's
   `Resend-Idempotency-Key` header works over SMTP).
8. **Do not shorten the post-dot read timeout below ~10 minutes** unless you have accepted the
   duplicate rate that follows.
9. **Wrap only the send in the retryable unit.** A failure in QUIT, in logging, in a post-send
   database write, or in the exception-construction path of a partial send must not be allowed to
   re-trigger the send (the Sidekiq #3613 pattern).

---

## 13. Unverified claims and evidence gaps

Explicitly listed so a reader knows where this dossier is weakest.

1. **RFC 5321 §6.1 exact wording — NOT VERIFIED.** Retrieval of RFC 5321 truncated before §6. Three
   different mirrors returned three *mutually inconsistent* paraphrases of §6.1's opening, so I
   discarded all of them. Substituted: RFC 1123 §5.3.3, verified identically from two independent
   mirrors, whose language RFC 5321 §6.1 is generally understood to carry forward — but I have not
   confirmed that RFC 5321 reproduces it word for word.
2. **RFC 5321 §4.5.3.2 body prose — NOT VERIFIED.** The seven timeout *values* are verbatim from the
   RFC's own table of contents and are corroborated by RFC 1123 §5.3.2; the explanatory paragraphs are
   not quoted here.
3. **RFC 5321 §4.2.1 — quoted from RFC 2821, not RFC 5321.** RFC 2821 is the direct predecessor and
   the reply-code theory is generally unchanged, but I did not verify RFC 5321's own text.
4. **Postfix `smtp_data_done_timeout` full `postconf(5)` entry — PARTIAL.** I verified the one-sentence
   definition and the 600s default from `smtp(8)`. I could not retrieve the complete `postconf(5)`
   entry (the page truncated at `deliver_lock_del`), so if it contains an explicit note about
   duplicate delivery, I have not quoted it. The duplicate warning I *did* verify comes from the log
   string itself and its many attestations, not from the parameter's documentation.
5. **Exim behaviour on `final_timeout` expiry — NOT DOCUMENTED IN WHAT I RETRIEVED.** The Exim
   specification I fetched defines `final_timeout` but does not state whether the delivery is deferred
   and retried or whether duplicates can result. Exim bug 2665 concerns this window, but the message I
   could retrieve discusses path-MTU/ICMP causes, not duplicate semantics. **[F]** I infer from
   general MTA design that Exim defers and retries; this is inference, not evidence.
6. **qmail — NO EVIDENCE FOUND.** I found no qmail documentation addressing the post-dot ambiguity or
   duplicate delivery after a lost final ack. The task asked for qmail specifically; I could not
   satisfy it.
7. **Gmail / Outlook / Yahoo Message-ID deduplication — UNVERIFIED IN BOTH DIRECTIONS.** Only
   user-forum anecdotes. Do not assume large providers dedupe.
8. **Brevo idempotency keys — SECOND-HAND.** Reported by a third-party engineering blog (`idempotencyKey`
   header, 15-minute window). Not verified against Brevo's own documentation.
9. **Cyrus duplicate-DB retention window — NOT FOUND.** I verified `duplicatesuppression` (default 1),
   `duplicate_db` (default `twoskip`) and `duplicate_db_path`, but not an expiry/prune setting.
10. **SendGrid per-personalization synchronous status — NOT DOCUMENTED.** The `/mail/send` reference I
    retrieved did not describe the 202 response semantics or an `X-Message-Id` response header.
11. **S10 truncated-body delivery by non-conforming servers — THEORETICAL.** I found no documented case
    of an MTA treating connection close during DATA as end-of-data.
12. **The claim that lettre's 60s / MailKit's 120s defaults cause duplicates in practice — INFERENCE.**
    The defaults are verified from source; the causal claim is my reasoning, not an incident report.
13. **MailKit issue #185's maintainer response — NOT RETRIEVED.** I relied on MailKit discussion #1751
    and the source code instead, which agree with each other.
14. **Sidekiq #3613's maintainer response — NOT RETRIEVED.** The reporter's own description was
    retrievable and is what I quote; Mike Perham's reply was not in the fetched content.
15. **Nodemailer `rejectedErrors` — documented only in source, not in prose docs.** The published docs
    define `accepted`/`rejected`/`pending`/`response`/`messageId`/`envelope`; `rejectedErrors` I
    verified from `lib/smtp-connection/index.js` only.
16. **Provider idempotency support is time-sensitive.** All provider claims in §8.5 reflect
    documentation as fetched on 2026-08-30. Mailgun's request was "planned" as of July 2024 and may
    have shipped.

---

## 14. Bibliography

**Standards and normative documents**
- RFC 5321, *Simple Mail Transfer Protocol* — https://www.rfc-editor.org/rfc/rfc5321.html · https://www.rfc-editor.org/rfc/rfc5321.txt · https://datatracker.ietf.org/doc/html/rfc5321
- RFC 2821, *Simple Mail Transfer Protocol* (inline errata) — https://www.rfc-editor.org/rfc/inline-errata/rfc2821.html
- RFC 1123, *Requirements for Internet Hosts — Application and Support*, §5.3.1.1 / §5.3.2 / §5.3.3 — https://www.freesoft.org/CIE/RFC/1123/107.htm · https://www.freesoft.org/CIE/RFC/1123/109.htm · https://www.freesoft.org/CIE/RFC/1123/110.htm · https://rfcinfo.com/rfc-1123/5/
- RFC 1047, *Duplicate messages and SMTP* (C. Partridge, 1988) — https://datatracker.ietf.org/doc/html/rfc1047
- RFC 2920, *SMTP Service Extension for Command Pipelining* — https://datatracker.ietf.org/doc/html/rfc2920
- RFC 2033, *Local Mail Transfer Protocol* — https://datatracker.ietf.org/doc/html/rfc2033
- RFC 3207, *SMTP Service Extension for Secure SMTP over Transport Layer Security* — https://datatracker.ietf.org/doc/html/rfc3207
- RFC 6647, *Email Greylisting: An Applicability Statement for SMTP* — https://datatracker.ietf.org/doc/html/rfc6647
- RFC 7352, *Sieve Email Filtering: Detecting Duplicate Deliveries* — https://datatracker.ietf.org/doc/html/rfc7352

**MTA documentation and operational evidence**
- Postfix `smtp(8)` (timeout parameters and defaults) — https://www.postfix.org/smtp.8.html
- Postfix `postconf(5)` — https://www.postfix.org/postconf.5.html
- postfix-users, "PIX & timed out while sending end of data — message may be sent more than once" — https://www.mail-archive.com/postfix-users@postfix.org/msg38633.html
- postfix-users archive search, subject "message may be sent more than once" — https://www.mail-archive.com/search?l=postfix-users@postfix.org&q=subject:%22message+may+be+sent+more+than+once%22
- Trend Micro KB KA-0001343 — https://success.trendmicro.com/en-US/solution/KA-0001343
- Red Hat solution 3128991 — https://access.redhat.com/solutions/3128991
- Proxmox forum thread — https://forum.proxmox.com/threads/while-sending-end-of-data-message-may-be-sent-more-than-once.30456/
- Zimbra forums — https://forums.zimbra.org/viewtopic.php?t=25068
- mail-in-a-box issue #1523 — https://github.com/mail-in-a-box/mailinabox/issues/1523
- Exim specification, ch. "The smtp transport" — https://www.exim.org/exim-html-current/doc/html/spec_html/ch-the_smtp_transport.html
- Exim bug 2665 threads — https://lists.exim.org/lurker/message/20201028.182139.f4436497.en.html · https://www.mail-archive.com/exim-dev@exim.org/msg12451.html
- Exim FAQ Q0017 — https://github.com/Exim/exim/wiki/Q0017
- qmail FAQ, efficiency — https://cr.yp.to/qmail/faq/efficiency.html
- Cyrus IMAP, Duplicate Delivery Suppression — https://www.cyrusimap.org/imap/reference/faqs/feature-duplicate-delivery.html
- Cyrus IMAP `imapd.conf` — https://www.cyrusimap.org/imap/reference/manpages/configs/imapd.conf.html
- Dovecot, Postfix + Dovecot LMTP — https://doc.dovecot.org/main/howto/lmtp/postfix.html

**Client libraries**
- Python `smtplib` documentation — https://docs.python.org/3/library/smtplib.html
- CPython `Lib/smtplib.py` — https://github.com/python/cpython/blob/main/Lib/smtplib.py
- Nodemailer usage / message docs — https://nodemailer.com/usage · https://nodemailer.com/message/ · https://nodemailer.com/smtp
- Nodemailer legacy readme (info object fields) — https://community.nodemailer.com/readme/
- Nodemailer `lib/smtp-connection/index.js` — https://raw.githubusercontent.com/nodemailer/nodemailer/master/lib/smtp-connection/index.js
- Go `net/smtp` package docs — https://pkg.go.dev/net/smtp
- Go `src/net/smtp/smtp.go` — https://raw.githubusercontent.com/golang/go/master/src/net/smtp/smtp.go
- golang/go issue #16436, timeout support for net/smtp — https://github.com/golang/go/issues/16436
- lettre SMTP transport docs — https://docs.rs/lettre/latest/lettre/transport/smtp/index.html · https://docs.rs/lettre/latest/lettre/transport/smtp/struct.SmtpTransport.html
- lettre source — https://docs.rs/lettre/latest/src/lettre/transport/smtp/mod.rs.html · https://docs.rs/lettre/latest/src/lettre/transport/smtp/client/connection.rs.html · https://docs.rs/lettre/latest/src/lettre/transport/smtp/transport.rs.html
- MailKit `SmtpClient.OnRecipientNotAccepted` — https://mimekit.net/docs/html/M_MailKit_Net_Smtp_SmtpClient_OnRecipientNotAccepted.htm
- MailKit `SmtpErrorCode` — https://mimekit.net/docs/html/T_MailKit_Net_Smtp_SmtpErrorCode.htm
- MailKit `MailService.Timeout` — https://mimekit.net/docs/html/P_MailKit_MailService_Timeout.htm
- MailKit source — https://raw.githubusercontent.com/jstedfast/MailKit/master/MailKit/Net/Smtp/SmtpClient.cs · https://raw.githubusercontent.com/jstedfast/MailKit/master/MailKit/MailService.cs
- MailKit discussion #1751 (partial recipient behaviour) — https://github.com/jstedfast/MailKit/discussions/1751
- MailKit issue #185 — https://github.com/jstedfast/MailKit/issues/185
- Jakarta Mail `SendFailedException` — https://jakarta.ee/specifications/mail/2.1/apidocs/jakarta.mail/jakarta/mail/SendFailedException.html
- JavaMail `com.sun.mail.smtp` package summary (properties incl. `mail.smtp.sendpartial`, timeouts) — https://javaee.github.io/javamail/docs/api/com/sun/mail/smtp/package-summary.html
- PHPMailer source — https://raw.githubusercontent.com/PHPMailer/PHPMailer/master/src/PHPMailer.php
- PHPMailer issue #3089 — https://github.com/PHPMailer/PHPMailer/issues/3089
- SwiftMailer issue #1265 (pipelining/RSET) — https://github.com/swiftmailer/swiftmailer/issues/1265

**Providers and idempotency**
- Resend, idempotency keys documentation — https://resend.com/docs/dashboard/emails/idempotency-keys
- Resend, "Engineering Idempotency Keys" — https://resend.com/blog/engineering-idempotency-keys
- Amazon SES v2 `SendEmail` — https://docs.aws.amazon.com/ses/latest/APIReference-V2/API_SendEmail.html
- Amazon SES v2 `SendBulkEmail` — https://docs.aws.amazon.com/ses/latest/APIReference-V2/API_SendBulkEmail.html
- SendGrid v3 Mail Send — https://www.twilio.com/docs/sendgrid/api-reference/mail-send/mail-send
- Postmark, "What is an Idempotency Key?" — https://postmarkapp.com/support/article/what-is-an-idempotency-key
- Postmark, "How to handle duplicate events in your code" — https://postmarkapp.com/blog/why-idempotency-is-important
- Mailgun feature request, idempotent requests — https://feedback.mailgun.com/forums/156243-feature-requests/suggestions/18429739-add-support-for-idempotent-requests-to-the-api

**Incidents and practitioner accounts**
- GitLab issue #406769, "eMail send 4 times" — https://gitlab.com/gitlab-org/gitlab/-/issues/406769
- Sidekiq issue #3613 — https://github.com/sidekiq/sidekiq/issues/3613
- Sidekiq issue #6130 — https://github.com/sidekiq/sidekiq/issues/6130
- aws/aws-sdk-js issue #1913 — https://github.com/aws/aws-sdk-js/issues/1913
- "How to avoid sending duplicate emails to customers" — https://flaky.build/how-to-avoid-sending-duplicate-emails-to-customers
- Hacker News, "Ask HN: How do you handle duplicate side effects when jobs, workflows retry?" — https://news.ycombinator.com/item?id=47175746
- Hacker News, "Building an idempotent email API with River unique jobs" — https://news.ycombinator.com/item?id=43464299

**Background**
- Wikipedia, Greylisting (email) — https://en.wikipedia.org/wiki/Greylisting_(email)
- Wikipedia, List of SMTP server return codes — https://en.wikipedia.org/wiki/List_of_SMTP_server_return_codes
