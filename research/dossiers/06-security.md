# 06 — Security Evidence Corpus: Email Composition and SMTP Submission Libraries

**Status:** Research only. No remediation performed, no code shipped.
**Compiled:** 2026-08-30
**Verification rule applied:** every CVE, GHSA and RUSTSEC identifier in this document was read from a fetched page (MITRE CVE Services API `cveawg.mitre.org`, GitHub Advisory Database, RustSec, vendor advisory, or the researchers' own disclosure site) during compilation. Nothing is cited from memory. Where an identifier was read from a *secondary* fetched page rather than its authoritative record, that is stated inline and repeated in §15 (Unverified and Under-Verified Claims).
**Inference marking:** paragraphs beginning **[INFERENCE]** are my analysis, not sourced claims. Paragraphs beginning **[TESTED]** are claims I verified by executing code locally; the code and its output are reproduced.

---

## 1. Executive Framing

The purpose of this corpus is not to catalogue email bugs for their own sake. It is to answer a design question: **when you build an email composition and submission API, which failure modes can you make impossible to express, which can you only defend against, and which are simply not yours to fix?**

The corpus that follows supports one central empirical claim, which emerged from the evidence rather than being imposed on it:

> Almost every header-injection, envelope-injection and command-injection vulnerability in mainstream mail libraries over the last twenty years has the same shape. The library validates *some* of the fields that reach the serializer, and does not validate *others*. The vulnerability is always in the field nobody thought of. The fix is always "also validate that field." The class never closes.

I did not expect the evidence to be this uniform. It is worth stating the specific advisories that establish it, because the pattern is what licenses the design conclusions in §14:

- **PHP `mail()`**: `$to` and `$subject` have `\r` and `\n` converted to spaces by the runtime. `$additional_headers` does not. The PHP manual says so explicitly.
- **Nodemailer (CVE-2021-23400, 2021)**: address objects were unsanitized while other paths were sanitized.
- **Nodemailer (GHSA-vvjj-xcjg-gr5g, 2026)**: "Unlike `envelope.from` and `envelope.to` fields (which receive CRLF validation), the `name` parameter bypasses all sanitization checks."
- **Nodemailer (GHSA-268h-hp4c-crq3, 2026)**: "ordinary unprepared header values are normalized in the regular header-building path," but `List-*` comment values are treated as *prepared* headers and skip it.
- **Symfony Mime (CVE-2026-45070, 2026)**: "Symfony's parameter handling validates and properly encodes parameter *values*, but does not validate parameter *names*."

Five instances, four libraries, three ecosystems, one shape. That is not a run of bad luck; it is a property of the architecture. §14 argues that the only structural escape is to move the invariant from the *field* to the *serializer*, and to make the serializer total — able to emit a correct encoding of every value in its input type, with no input that produces malformed output.

---

## 2. Class 1 — Header and CRLF Injection

### 2.1 The mechanism

RFC 5322 headers are `name ":" value CRLF`, and the header block terminates at the first empty line. A value containing a raw CRLF therefore terminates its own header and begins a new one; a value containing two CRLFs terminates the header block entirely and begins the body. Any API that concatenates untrusted text into a header value without neutralizing CR and LF is injectable by construction.

The class is old enough to predate most of the libraries that suffer from it. What makes it interesting for API design is not that it exists but that it is *still being found in 2026, in well-maintained libraries, by ordinary review*.

### 2.2 PHP `mail()` — the API that documents its own hazard

The PHP manual for `mail()` is unusually candid, and is primary evidence for the "some fields are cleaned, some are not" thesis. On `additional_headers`:

> "The crucial part is the `$additional_headers` parameter. This parameter can't be cleaned by the mail() function. So it is up to you to prevent unwanted `\r` or `\n` to be inserted into the values you put in there. Otherwise you just created a potential spam distributor."

And separately, the manual notes that `$to` and `$subject` *do* have `\r` and `\n` converted to spaces. So a single function has two classes of parameter with two different safety contracts, distinguished only by prose in the documentation. **[INFERENCE]** This is the minimal reproducible case of the whole problem: the type system says both parameters are `string`; only the manual says one of them is dangerous. Nothing in the API surface carries the distinction, so nothing enforces it.

The same manual page also concedes the argument-injection problem discussed in §2.3:

> "This parameter is escaped by `escapeshellcmd()` internally to prevent command execution. `escapeshellcmd()` prevents command execution, but allows to add additional parameters."

That sentence — escaping prevents *command* execution but permits *parameter* addition — is the entire root cause of CVE-2016-10033, written down in the vendor documentation.

### 2.3 The 2016 sendmail argument-injection cluster

In December 2016 a single technique produced four CVEs across four projects within days. All four have the same root cause: a user-controlled email address was interpolated into the `additional_params` (5th) argument of PHP's `mail()`, which is passed to a shell, where a leading `-` is read as an option rather than an address.

| CVE | Product | Description (verbatim from MITRE) | Published |
|---|---|---|---|
| CVE-2016-10033 | PHPMailer < 5.2.18 | "The mailSend function in the isMail transport in PHPMailer before 5.2.18 might allow remote attackers to pass extra parameters to the mail command and consequently execute arbitrary code via a \" (backslash double quote) in a crafted Sender property." | 2016-12-30 |
| CVE-2016-10045 | PHPMailer < 5.2.20 | "...might allow remote attackers to pass extra parameters to the mail command ... by leveraging improper interaction between the escapeshellarg function and internal escaping performed in the mail function in PHP. NOTE: this vulnerability exists because of an incorrect fix for CVE-2016-10033." | 2016-12-30 |
| CVE-2016-10034 | zend-mail < 2.4.11 / 2.7.2; Zend Framework < 2.4.11 | "The setFrom function in the Sendmail adapter in the zend-mail component ... might allow remote attackers to pass extra parameters to the mail command and consequently execute arbitrary code via a \" (backslash double quote) in a crafted e-mail address." | 2016-12-30 |
| CVE-2016-10074 | Swift Mailer < 5.4.5 | "The mail transport (aka Swift_Transport_MailTransport) in Swift Mailer before 5.4.5 might allow remote attackers to pass extra parameters to the mail command and consequently execute arbitrary code via a \" (backslash double quote) in a crafted e-mail address in the (1) From, (2) ReturnPath, or (3) Sender header." | 2016-12-30 |

All four carry CVSS v3 9.8 (Critical) except CVE-2016-10074, whose record I read for description and references rather than score.

**Correction to the brief:** the task listed CVE-2016-10034 as a PHPMailer issue. It is not. MITRE's record attributes it to **zend-mail / Zend Framework**. The PHPMailer pair is CVE-2016-10033 and CVE-2016-10045; the contemporaneous siblings are CVE-2016-10034 (zend-mail) and CVE-2016-10074 (SwiftMailer). All four were disclosed by the same researcher (Dawid Golunski / legalhackers.com) in the same window.

The PHPMailer maintainers' own post-mortem is the most useful document in the cluster. On the mechanism:

> "In the absence of a preset `Sender` property, it is copied from the from address. This in turn is built into a string, prefixed with `-f` to designate a sender address, and passed into the `$additional_parameters` parameter of the PHP `mail()` function."

On why the *first* fix failed:

> "the nested combination of `escapeshellcmd(escapeshellarg($address))` can result in a crafted address breaking out of the escaping, resulting in an executable command again."

And the conclusion that matters most for API design — the maintainers found that the only durable fix was to **stop accepting RFC-valid addresses**:

> restrictions preventing "use of valid addresses that might also be exploits, which requires breaking RFC compliance for sender addresses."

**[INFERENCE]** This is a foundational data point for §14. PHPMailer's maintainers concluded, after two failed escaping fixes, that the RFC-permitted address grammar and the shell argument grammar overlap in a region that cannot be safely escaped, and that safety required *narrowing the accepted language below the RFC*. That is a structural fix disguised as a validation fix: they did not build a better escaper, they shrank the input type.

### 2.4 The same bug, ten years later: Symfony (2026)

The strongest single piece of evidence that escaping-based fixes do not close this class is that the identical bug was assigned a CVE in Symfony Mailer in **2026**:

**CVE-2026-45068** — "Argument Injection in SendmailTransport via Dash-Prefixed Recipient Address", CVSS 6.2, affecting symfony/mailer < 5.4.52, 6.0–6.4.39, 7.0–7.4.11, 8.0–8.0.11; patched in 5.4.52, 6.4.40, 7.4.12, 8.0.12.

> "recipient addresses are appended to the sendmail command line **without a `--` end-of-options separator**."

The advisory notes that `Symfony\Component\Mime\Address` *accepts* such addresses as valid — the address validator and the command-line serializer disagree about what is dangerous. The fix was to add `--`.

**[INFERENCE]** Note what the fix is: not better validation, but a **structural delimiter** that makes the option/operand boundary unambiguous. `--` converts an ambiguous grammar into an unambiguous one. This is precisely the "make it unrepresentable" move, applied at the process-argument layer, and it is cheap, total, and permanent. It is the single best worked example in the corpus of a structural fix beating a validation fix. lettre's RUSTSEC-2020-0069 ("Argument injection in sendmail transport", 2020-11-11) is the same bug in Rust; Nodemailer's CVE-2020-7769 (CVSS 9.8, nodemailer < 6.4.16) is the same bug in Node — "crafted recipient email addresses may result in arbitrary command flag injection in sendmail transport."

That is **five independent implementations** (PHPMailer, zend-mail, SwiftMailer, lettre, Nodemailer, Symfony) of the same argument-injection bug across a decade. The class is not a competence problem.

### 2.5 Python's `email` module

Three verified records, showing three distinct sub-mechanisms:

**CVE-2019-16056** (published 2019-09-06; Python ≤ 2.7.16, ≤ 3.5.7, ≤ 3.6.9, ≤ 3.7.4):
> "The email module wrongly parses email addresses that contain multiple @ characters. An application that uses the email module and implements some kind of checks on the From/To headers of a message could be tricked into accepting an email address that should be denied."

This is a *parser* differential, not an injection: `email.utils.parseaddr` disagreed with downstream consumers about which `@` separates local-part from domain. Fixed in commit `8cb65d1381b027f0b09ee36bfed7f35bb4dec9a9` (bpo-34155).

**CVE-2023-27043** (published 2023-04-18; Python ≤ 3.11.3; CVSS 5.3):
> "The wrong portion of an RFC2822 header is identified as the value of the addr-spec. In some applications, an attacker can bypass a protection mechanism in which application access is granted only after verifying receipt of e-mail to a specific domain."

Same file (`email/_parseaddr.py`), same shape, four years later. This is the archetypal "domain allowlist bypass" — the security check parses the address one way, the mail transport another.

**CVE-2024-6923** (published 2024-08-01; CPython 3.8.0–3.8.20, 3.9.0–3.9.20, 3.10.0–3.10.15, 3.11.0–3.11.10, 3.12.0–3.12.5, 3.13.0a1–3.13.0rc2; CVSS 5.5):
> "The email module didn't properly quote newlines for email headers when serializing an email message allowing for header injection when an email is serialized."

This is the newest and most instructive: the injection was **in the serializer**, not the setter. A header value could be stored, survive every validation, and only become dangerous at flatten time. Fixed via GH issue 121650 / PR 122233.

**Undated companion (no CVE):** bpo-39073, reported 2019-12-17 by Jasper Spaans — CR and LF were permitted in `email.headerregistry.Address` arguments. Fixed in 3.5.10, 3.6.11, 3.7.8, 3.8.4, 3.9.0. Notably **no CVE was assigned** despite being a clean header-injection primitive. **[INFERENCE]** CVE coverage of this class is therefore an undercount; absence of a CVE is not evidence of absence of the bug.

### 2.6 Django

**CVE-2015-5144** (published 2015-07-14; Django < 1.4.21, 1.5.x–1.6.x, < 1.7.9, < 1.8.3):
> "uses an incorrect regular expression, which allows remote attackers to inject arbitrary headers and conduct HTTP response splitting attacks via a newline character in an (1) email message to the EmailValidator..."

The `EmailValidator` regex was anchored such that a trailing newline was accepted — the classic Python `$`-matches-before-final-newline trap. **[INFERENCE]** This is a case where the *validator itself* was the vulnerability: the application did everything right, called the framework's validator, and was still injectable. It is a strong argument against "just validate" as a security architecture, because the validator is code and code has bugs.

### 2.7 Ruby / ActionMailer

I was unable to verify a specific ActionMailer header-injection CVE within this research pass. See §15. Rails' `Mail` gem historically performed header value sanitization, but I did not obtain a fetched primary source establishing a concrete advisory, and I therefore make no claim.

---

## 3. Class 2 — SMTP Smuggling (2023) and What It Demands of a *Client*

### 3.1 The differential

SMTP terminates the DATA phase with `<CR><LF>.<CR><LF>`. Timo Longin (SEC Consult Vulnerability Lab) published in December 2023 that implementations disagree about which *other* sequences also terminate DATA. Postfix's own write-up gives the history plainly:

> "The vulnerability was introduced many decades ago in Sendmail, by allowing the non-standard `<LF>` line ending in addition to the standard `<CR><LF>`."

The attack requires two servers with different opinions:

- **Service A (outbound / submission)**: accepts a message body containing a non-standard end-of-data sequence from an authenticated sender and, critically, "propagates that non-standard End-of-DATA sequence verbatim when it forwards that message."
- **Service B (inbound)**: "Interprets a non-standard End-of-DATA sequence such as `<LF>.<CR><LF>` as if it received the standard sequence `<CR><LF>.<CR><LF>`."

Everything after the smuggled terminator is then executed by Service B as fresh SMTP commands — `MAIL FROM`, `RCPT TO`, `DATA` — but delivered from Service A's IP address. SPF and DMARC therefore **pass**, because the connection genuinely originates from the legitimate outbound infrastructure. As SEC Consult put it: "it is possible to smuggle/send spoofed e-mails — hence SMTP smuggling — while still passing SPF alignment checks."

### 3.2 The three CVEs (all published 2023-12-24)

| CVE | Product | Verbatim core of description |
|---|---|---|
| CVE-2023-51764 | Postfix ≤ 3.8.5 | "allows SMTP smuggling unless configured with `smtpd_data_restrictions=reject_unauth_pipelining` and `smtpd_discard_ehlo_keywords=chunking`... This occurs because Postfix supports `<LF>.<CR><LF>` but some other popular e-mail servers do not." |
| CVE-2023-51765 | sendmail ≤ 8.17.2 | "allows SMTP smuggling in certain configurations... This is resolved in 8.18 and later versions with 'o' in srv_features." |
| CVE-2023-51766 | Exim < 4.97.1 | "allows SMTP smuggling in certain PIPELINING/CHUNKING configurations." |

Postfix's structural remedy is `smtpd_forbid_bare_newline`, with two modes: **normalize** (accept a bare `<LF>` but treat it as `<CR><LF>`) and **reject** (refuse any command or message containing a bare `<LF>`). Minimum versions 3.5.23, 3.6.13, 3.7.9, 3.8.4, or 3.9.

### 3.3 Vendor responses

The disclosure timeline (from SEC Consult) is instructive about incentive structures:

- 2023-06-07 GMX PoC; 2023-06-08 Exchange Online; 2023-06-20 Cisco inbound.
- 2023-07-26 MSRC contacted; 2023-07-27 Cisco contacted; 2023-07-29 GMX contacted.
- 2023-08-10 **GMX/Ionos patched** (~1.35M domains).
- 2023-08-23 Microsoft rates as *moderate*; 2023-10-16 **Exchange Online patched**.
- 2023-11-29 CERT/CC approves disclosure, Cisco declining to treat as a bug.
- 2023-12-18 publication.

Cisco's position on Cisco Secure Email Gateway (vulnerable to the `<CR>.<CR>` variant):

> "The 'vulnerability' in Cisco Secure Email (Cloud) Gateway is not a bug, but a feature."

Shodan data cited in the disclosure: ~716,884 Postfix servers (~50%) and ~168,823 Sendmail servers (~99%) without CHUNKING support. The research placed 3rd in PortSwigger's Top 10 Web Hacking Techniques of 2023.

Postfix's Wietse Venema separately criticized the disclosure process:

> "Unfortunately, critical information provided by the researcher was not passed on to Postfix maintainers before publication of the attack, otherwise we would certainly have convinced SEC Consult to postpone publication until after people had a chance to update."

### 3.4 The academic follow-up — and the finding that matters most for libraries

Wang, Wang, Yang, Liu, Chen, Duan and Wang, **"Email Spoofing with SMTP Smuggling: How the Shared Email Infrastructures Magnify this Vulnerability"** (USENIX Security 2025) measured the problem at scale: 22 public email services, 1,577 private domains from Tranco Top 10k, 48 university systems, 5 open-source packages, 2 commercial gateways. 19 public services vulnerable; 23 of 48 universities vulnerable. They found 13 payloads total, of which **A8–A13 are new**, primarily NUL-byte combinations such as `\n\x00.\n` and `\r\x00.\r\n`.

The finding that bears directly on client library design:

> "all tested software packages were still susceptible" **on the outbound side**, while "Postfix, Sendmail, and Exim mitigated" the receiving end in newer versions.

In other words: the 2023 CVEs fixed *inbound* parsing. The *outbound* propagation problem — Service A — remains substantially unfixed, and Service A is exactly the role a submission client library plays.

Their recommended structural fix for senders is content encoding:

> "data encoding, which involves transforming the SMTP body into a different format using algorithms like Base64... Implementing this solution only requires setting the Content-Transfer-Encoding header to base64 and encoding the email body."

**[INFERENCE + CAUTION]** The paper states that "Python's smtplib" has "adopted this encoding by default." My own testing (§3.5) shows this is **not unconditionally true** — `EmailMessage.set_content()` with pure-ASCII text selects `Content-Transfer-Encoding: 7bit`, not base64. Base64/quoted-printable is selected for non-ASCII payloads. I flag this as a claim I could not reproduce as stated; see §15.

### 3.5 What a client library must actually do — with measurements

A submission client serializing a message into DATA has three obligations. I tested CPython's implementation of all three.

**[TESTED]** Environment: CPython 3.11.15. `smtplib.SMTP.data()` docstring states: *"If msg is a string, lone '\r' and '\n' characters are converted to '\r\n' characters. If msg is bytes, it is transmitted as is."* Source confirms the branch:

```python
if isinstance(msg, str):
    msg = _fix_eols(msg).encode('ascii')
q = _quote_periods(msg)
```

where `_quote_periods(bindata)` is `re.sub(br'(?m)^\.', b'..', bindata)` and `_fix_eols(data)` is `re.sub(r'(?:\r\n|\n|\r(?!\n))', CRLF, data)`.

The critical detail is that Python's `(?m)^` matches at the start of the string and immediately after `\n` — **but not after a bare `\r`**. So for a `bytes` message, no EOL normalization runs, and the dot-stuffing regex does not fire after a bare CR. Measured output:

```
=== bytes input: only _quote_periods is applied, no EOL normalization ===
CRLF . CRLF (standard)         in=b'body\r\n.\r\nSMUGGLED'  out=b'body\r\n..\r\nSMUGGLED'  stuffed=True
LF . CRLF (Postfix/Exim var)   in=b'body\n.\r\nSMUGGLED'    out=b'body\n..\r\nSMUGGLED'    stuffed=True
LF . LF                        in=b'body\n.\nSMUGGLED'      out=b'body\n..\nSMUGGLED'      stuffed=True
CR . CRLF (Cisco variant)      in=b'body\r.\r\nSMUGGLED'    out=b'body\r.\r\nSMUGGLED'     stuffed=False
CR . CR                        in=b'body\r.\rSMUGGLED'      out=b'body\r.\rSMUGGLED'       stuffed=False
```

**[TESTED] Result:** when an application passes a **bytes** body to `smtplib.SMTP.sendmail()` or `.data()`, the sequences `<CR>.<CR><LF>` and `<CR>.<CR>` are transmitted **verbatim, un-dot-stuffed and un-normalized**. `<CR>.<CR><LF>` is precisely the variant SEC Consult found Cisco Secure Email Gateway accepts as end-of-data, and which Cisco declined to change.

**[TESTED] Important scoping — the high-level path is safe.** I initially expected this to reach the wire through the modern API, and it does not. `SMTP.send_message()` serializes via `email.generator.BytesGenerator(...).flatten(msg, linesep='\r\n')`, which normalizes bare CR into CRLF before `data()` sees it. I verified this for both `set_content()` and a raw `set_payload()` with `Content-Transfer-Encoding: 8bit`; in both cases the bare CR was normalized to CRLF and the following period was correctly stuffed. So the residual exposure is confined to the **low-level path**: applications that construct or store raw RFC 5322 bytes themselves (re-sending a stored `.eml`, forwarding a raw message, relay/gateway code, test harnesses) and hand them to `sendmail()`. That is a real and reasonably common pattern, but it is not the default path, and I want the claim stated at exactly that strength.

**[INFERENCE]** The three client obligations this establishes are:
1. **CRLF normalization** — every bare CR and bare LF in the body must become CRLF *before* dot-stuffing, because dot-stuffing that is line-aware is only correct if "line" is unambiguous.
2. **Dot-stuffing** — any line beginning `.` becomes `..`. Order matters: stuffing before normalization is unsound, as CPython's bytes path demonstrates.
3. **Forbidding bare CR/LF outright**, or eliminating the question by transfer-encoding the body (base64/QP), which removes bare CR and `.`-initial lines from the wire representation entirely.

Obligation 3 is the structural one, and it is what the USENIX'25 authors recommend. lettre's **RUSTSEC-2021-0069** ("SMTP command injection in body", 2021-05-22, affecting lettre < 0.10.0-alpha.1 and 0.10.0-alpha.1 ≤ v < 0.10.0-rc.3; patched in ≥0.10.0-rc.3 and 0.9.6) is the canonical demonstration of getting obligation 2 wrong on its own:

> "The module for escaping lines starting with a period wouldn't catch a period that was placed after a double CRLF sequence, allowing the attacker to end the current message and write arbitrary SMTP commands after it."

---

## 4. Class 3 — Parser Differentials and Address-Parsing Attacks

### 4.1 Chen, Paxson and Jiang, "Composition Kills" (USENIX Security 2020)

**"Composition Kills: A Case Study of Email Sender Authentication"** — Jianjun Chen (ICSI), Vern Paxson (UC Berkeley / ICSI), Jian Jiang (Shape Security), 29th USENIX Security Symposium, August 2020. From the abstract:

> "We identify a range of techniques to induce inconsistencies among different components across email servers and clients. We show that these inconsistencies can enable attackers to bypass email authentication to impersonate arbitrary senders, and forge DKIM-signed emails with a legitimate site's signature... we discovered 18 types of evasion exploits and tested them against 10 popular email providers and 19 email clients—all of which proved vulnerable to various attacks."

And the sentence that should be read by anyone building an email API:

> "Absent knowledge of our attacks, for many of them even a conscientious security professional using a state-of-the-art email provider service like Gmail cannot with confidence readily determine, when receiving an email, whether it is forged."

The 18 exploits fall into three families:

**Intra-server inconsistencies.** HELO/MAIL FROM confusion, where SPF and DMARC authenticate different identifiers. Ambiguous domains via NUL: "The DKIM component queries the domain `s._domainkey.d`... while it invokes to resolve this domain, the DNS component parses the NUL character as a string terminator." Authentication-results injection using metacharacters, e.g. `legitimate.com(.attacker.com`.

**UI-mismatch attacks** — the family most relevant to a composition library, because they are all *serialization* choices:
- **Multiple `From` headers (A6)**: "iCloud.com (Server) uses the first From header for DMARC verification, but iCloud (Web) displays the second one."
- **Whitespace manipulation (A7)**: space-preceded or folding-space headers are validated and displayed differently.
- **Alternative headers (A8)**: with `From` absent, seven MUAs fall back to `Sender` or `Resent-From`, which servers ignore.
- **Route portion**: `<@attack.com, @any.com:admin@legitimate.com>` (the obsolete RFC 821 source-route form).
- **Quoted-pairs**: `<admin@legitimate.com>\, <any@attack.com>`.
- **Encoded-word abuse**: `From: =?utf-8?B?Ym9i?=<b@b.com>` parsed differently by servers versus clients.

**Ambiguous-replay attacks.** Unprotected headers not covered by the DKIM `h=` list can be modified without breaking the signature; the optional `l=` body-length tag allows appending arbitrary content below the signed prefix.

### 4.2 Shen et al. (USENIX Security 2021)

**"Weak Links in Authentication Chains: A Large-scale Analysis of Email Sender Spoofing Attacks"** — Kaiwen Shen, Chuhan Wang, Minglei Guo, Xiaofeng Zheng, Chaoyi Lu, Baojun Liu, Haixin Duan (Tsinghua), Xiaofeng Zheng (Qi An Xin), Yuxuan Zhao (NCICT), Shuang Hao (UT Dallas), Qingfeng Pan (Coremail), Min Yang (Fudan). 30th USENIX Security Symposium, August 2021.

> "An email's authenticity is based on an authentication chain involving multiple protocols, roles and services, the inconsistency among which creates security threats. Thus, it depends on the weakest link of the chain, as any failed part can break the whole chain-based defense."

Tested 30 email services and 23 clients; "all of them are vulnerable to certain types of new attacks." Obtained acknowledgements from 11 providers including Gmail, Yahoo and iCloud.

### 4.3 The same differential inside libraries — three CVEs, three ecosystems, one year

The academic finding that address grammars are interpreted inconsistently is not confined to servers and MUAs. In a twelve-month window, three composition libraries in three languages received CVEs for **the same construct**: the RFC 5322 *quoted local-part*.

| CVE / GHSA | Library | Payload class | Published |
|---|---|---|---|
| CVE-2025-13033 / GHSA-mm7p-fcc7-pg87 | Nodemailer < 7.0.7 | `"xclow3n@gmail.com x"@internal.domain` | 2025-10-05 |
| CVE-2026-30227 / GHSA-g7hc-96xr-gvvx | MimeKit ≤ 4.15.0 | `"attack\r\nRSET\r\nMAIL FROM:<...>"@poc.send.com` | 2026-03-05 |
| CVE-2026-45067 / GHSA-qpmx-3rfj-7rhv | symfony/mime (multiple ranges) | `"x\r\nBcc: attacker@evil"@example.com` | 2026-05-20 |

**Nodemailer (CVSS 5.5, patched 7.0.7)** — a *routing* differential, not an injection:
> "The email parsing library incorrectly handles quoted local-parts containing @. This leads to misrouting of email recipients, where the parser extracts and routes to an unintended domain instead of the RFC-compliant target."

The parser correctly identifies local-part `"xclow3n@gmail.com x"` and domain `internal.domain`, but the transmission path routes to `xclow3n@gmail.com`. Consequence: bypass of domain-based access controls in downstream applications — the exact primitive Chen et al. describe, realized inside a library.

**MimeKit (CVSS v4 6.9, patched 4.15.1, reporter KC1zs4)** — a full SMTP command injection:
> "A CRLF Injection vulnerability in MimeKit 4.15.0 allows an attacker to embed `\r\n` into the SMTP envelope address local-part (when the local-part is a quoted-string)."

The PoC session log is the clearest artifact in this corpus:
```
C: MAIL FROM:<"attack
C: RSET
C: MAIL FROM:<kc1zs4@poc.send.com>
```

**Symfony Mime (CVSS 7.1, patched 5.4.52 / 6.4.40 / 7.4.12 / 8.0.12)** — and here the advisory names the API-contract failure directly:
> the `Address` constructor "is documented as validating the address and throwing on invalid input," yet it permitted raw CRLF bytes to pass through.

**[INFERENCE]** The quoted local-part is the universal blind spot for a precise reason: it is the one place in the address grammar where the *lexical* rules stop applying. Outside quotes, an address is a restricted token alphabet and naive validators work. Inside quotes, RFC 5322's `quoted-string` admits almost anything, including — via `quoted-pair` and folding — bytes that the validator's mental model says cannot appear in an address. Every library wrote its validator against the unquoted form and inherited the quoted form's permissiveness. This is the strongest possible argument that **RFC conformance and safety are different properties**, which PHPMailer discovered in 2016 and stated as needing to "break RFC compliance for sender addresses."

The point is made explicit by PHPMailer's own **CVE-2015-8476** (PHPMailer 5.0.0–5.2.13, patched 5.2.14):
> "valid email addresses may contain line breaks, which are not handled correctly in some contexts."

A *valid* address may contain a line break. Therefore "validate the address" cannot be the defense.

### 4.4 Validation defeated by post-validation transformation — Jakarta Mail

**CVE-2025-7962** (published 2025-07-21, CVSS v4 6.0):
> "In Jakarta Mail versions prior to 2.0.2 it is possible to perform an SMTP Injection by utilizing the \r and \n UTF-8 characters to separate different messages."

Unaffected: 1.6.8 and 2.0.2. Reported by *1ue* and *blu3r* via the Eclipse vulnerability-reports tracker (issue #290), where the mechanism is spelled out: Jakarta Mail forcefully converts Unicode characters in addresses to ASCII during SMTP transmission, and "this conversion process allows specially crafted characters to be reduced to CR/LF tokens." The PoC address, after conversion, becomes:

```
1ue@qq.com>\r\nDATA\r\nSubject:PWNED\r\n\r\nHack!\r\n.\r\nQUIT\r\n
```

**[INFERENCE]** This is the decisive counter-example to input validation as a security architecture. The address contained **no CR or LF at validation time**. The dangerous bytes were *manufactured by the library itself*, after validation, during serialization. No validator placed at the API boundary could have caught this. Only an invariant enforced at the point of wire emission could. This single CVE justifies the central design recommendation in §14.

---

## 5. Class 4 — MIME Confusion and EFAIL

### 5.1 EFAIL (2018)

**"Efail: Breaking S/MIME and OpenPGP Email Encryption using Exfiltration Channels"** — Damian Poddebniak, Christian Dresen, Jens Müller, Fabian Ising, Sebastian Schinzel, Simon Friedberger, Juraj Somorovsky, Jörg Schwenk. 27th USENIX Security Symposium, Baltimore, August 2018. Public disclosure 2018-05-14.

**CVE-2017-17688** (published 2018-05-16, status **DISPUTED**):
> "The OpenPGP specification allows a Cipher Feedback Mode (CFB) malleability-gadget attack that can indirectly lead to plaintext exfiltration, aka EFAIL. NOTE: third parties report that this is a problem in applications that mishandle the Modification Detection Code (MDC) feature or accept an obsolete packet type, not a problem in the OpenPGP specification."

**CVE-2017-17689** — the S/MIME CBC counterpart. *Read from efail.de, not independently verified against MITRE; see §15.*

Two attack classes:

**Direct exfiltration ("MIME sandwich").** The attacker constructs a multipart message with three body parts: an HTML part containing an image tag with an unclosed attribute quote, the victim's intercepted ciphertext part, and a closing HTML part. The client decrypts the middle part and stitches all three into one DOM; the image URL therefore spans the decrypted plaintext, and rendering the message issues an HTTP request carrying the plaintext to the attacker. **[INFERENCE]** No cryptography is broken. The vulnerability is entirely in *MIME composition semantics* — specifically, that a client treats sibling MIME parts as concatenable fragments of a single HTML document rather than as independent, separately-trusted documents.

**CBC/CFB gadget attack.** Knowing a plaintext prefix (standard headers), the attacker crafts gadget block pairs that let them inject chosen content — an `<img>` tag — into the ciphertext, which becomes an exfiltration channel on decryption.

### 5.2 Multipart/alternative and scanner-vs-user divergence

`multipart/alternative` is defined so that a client renders exactly one of several representations, typically the last it understands. **[INFERENCE]** This makes it a native differential primitive: a filter or scanner that inspects the `text/plain` part and a MUA that renders the `text/html` part are looking at different documents by design, and the format guarantees they can be arbitrarily different. A composition library that lets a caller set the plain and HTML alternatives independently is *specified* to permit this; there is no malformed input involved. This is the clearest example in the corpus of a hazard that is a feature of the format rather than a bug in any implementation.

Symfony's **CVE-2026-45070** (GHSA-vqc8-7275-q272, CVSS 4.9, symfony/mime, patched 5.4.52 / 6.4.40 / 7.4.12 / 8.0.12; discovered by Fabian Fleischer, fixed by Alexandre Daubois) is the MIME-layer instance of the §1 pattern:

> "Symfony's parameter handling validates and properly encodes parameter *values*, but does not validate parameter *names*: the supplied name is emitted verbatim into the serialized header."

`ParameterizedHeader` builds `Content-Type` and `Content-Disposition`; RFC requires parameter names be `token`s; Symfony encoded values but emitted names raw, so CRLF in a parameter *name* terminated the header. Fix: reject non-token bytes in names.

---

## 6. Class 5 — STARTTLS

### 6.1 RFC 3207 warns about itself

The specification that defines STARTTLS documents the attack in its own Security Considerations:

> "A man-in-the-middle attack can be launched by deleting the '250 STARTTLS' response from the server."

and mandates:

> "clients and servers MUST discard any knowledge obtained prior to the start of the TLS handshake upon completion of the TLS handshake."

**[INFERENCE]** That MUST is the single most-violated requirement in the mail ecosystem, and §6.2–6.3 are essentially a twenty-year record of implementations failing it.

### 6.2 NO STARTTLS (USENIX Security 2021)

**"Why TLS is better without STARTTLS: A Security Analysis of STARTTLS in the Email Context"** — Damian Poddebniak, Fabian Ising, Hanno Böck, Sebastian Schinzel. 30th USENIX Security Symposium, August 2021. 28 clients and 23 servers analysed; **over 40 STARTTLS issues**; ~320,000 affected servers (~2% globally).

The core mechanism is **buffer-boundary confusion**: an active attacker appends plaintext bytes to the same TCP segment as the server's STARTTLS response. A client that does not discard its read buffer when swapping the plaintext socket for a TLS socket will parse those attacker-supplied plaintext bytes *as if they arrived inside the TLS session*.

CVEs listed on the researchers' disclosure site `nostarttls.secvuln.info` (**read from that page; not individually re-verified against MITRE — see §15**):

*Clients (command injection):* CVE-2020-9941 and CVE-2021-30696 (Apple Mail, macOS/iOS), CVE-2020-15685 (Thunderbird IMAP, fixed 78.7.0), CVE-2020-15917 (Claws Mail 3.17.6), CVE-2020-14954 (Mutt 1.14.4 / NeoMutt), CVE-2020-14928 (Evolution 3.36.4), CVE-2020-15953 (LibEtPan), CVE-2021-38371 (Exim, unfixed).

*Servers:* CVE-2020-15955 (s/qmail 4.0.09), CVE-2020-29548 (SmarterMail), CVE-2021-33515 (Dovecot 2.3.14.1/2.3.15), CVE-2021-33487 (Mercury/32 4.90), CVE-2021-38084 (Courier 1.1.5), CVE-2020-29547 (Citadel), CVE-2021-37844 (Gordano GMS). Private reports for Coremail, Yandex, Yahoo.

*Negotiation/tampering/session fixation:* CVE-2020-12398, CVE-2020-14093, CVE-2020-14929, CVE-2020-16117, CVE-2020-16118, CVE-2021-29969, CVE-2021-38370, CVE-2021-37845, CVE-2021-37846, CVE-2020-37248 (OfflineIMAP, STARTTLS stripping), CVE-2020-15954 (KMail).

### 6.3 The class recurred in 2026 — in a maintained library

**CVE-2026-41319 / GHSA-9j88-vvj5-vhgr** — MailKit < 4.16.0, CVSS 6.5, published 2026-04-17:

> "the internal read buffer in `SmtpStream`, `ImapStream`, and `Pop3Stream` is not flushed when the underlying stream is replaced with `SslStream`"

Consequence: pre-TLS attacker-injected data is read as post-TLS server responses, enabling **SASL mechanism downgrade** — forcing `PLAIN` where `SCRAM-SHA-256` was available. Affects `SecureSocketOptions.StartTls` and `StartTlsWhenAvailable`. Fix: reset buffer indices when the stream is replaced.

**[INFERENCE]** This is the strongest evidence in the corpus for a specific design claim. Five years after a 40-CVE academic paper devoted entirely to this exact bug, a widely used, actively maintained, security-conscious .NET library shipped it. "Remember to flush the buffer at the TLS boundary" is a *correctness obligation attached to a state transition*, and such obligations are not reliably dischargeable by human review. The structural alternative — implicit TLS on port 465, where no plaintext phase exists and there is no buffer to flush — makes the bug unrepresentable rather than merely absent. This is exactly the paper's title: TLS is better *without* STARTTLS.

### 6.4 Stripping and the opportunistic default

**CVE-2016-0772** (published 2016-09-02; CPython < 2.7.12, < 3.4.5, < 3.5.2):
> "The smtplib library in CPython... does not return an error when StartTLS fails, which might allow man-in-the-middle attackers to bypass the TLS protections by leveraging a network position between the client and the registry to block the StartTLS command, aka a 'StartTLS stripping attack.'"

**CVE-2020-37248** — OfflineIMAP STARTTLS stripping (from the NO STARTTLS list).

Nodemailer's documented options encode the whole spectrum in three booleans: `requireTLS` ("requires a STARTTLS upgrade... sending fails with an error" if unsupported), `ignoreTLS` ("will not use STARTTLS even if the server advertises support... The connection remains unencrypted"), and `secure` (immediate TLS, for port 465). **[INFERENCE]** The default — `secure: false` without `requireTLS` — is opportunistic, i.e. strippable.

### 6.5 Mitigations at the protocol layer

- **RFC 7672** (October 2015), Dukhovni & Hardaker — "SMTP Security via Opportunistic DNS-Based Authentication of Named Entities (DANE) Transport Layer Security (TLS)": "a downgrade-resistant protocol for SMTP transport security between Message Transfer Agents (MTAs), based on the DNS-Based Authentication of Named Entities (DANE) TLSA DNS record."
- **RFC 8461** (September 2018), Margolis, Risher, Ramakrishnan, Brotman, Jones — "SMTP MTA Strict Transport Security (MTA-STS)": lets providers "specify whether sending SMTP servers should refuse to deliver to MX hosts that do not offer TLS with a trusted server certificate."
- **RFC 8689** (November 2019), Fenton — "SMTP Require TLS Option", whose abstract is the most quotable diagnosis of the whole class:
  > "The SMTP STARTTLS option, used in negotiating transport-level encryption of SMTP connections, is not as useful from a security standpoint as it might be because of its opportunistic nature; message delivery is, by default, prioritized over security."

**[INFERENCE]** All three are *MTA-to-MTA relay* mechanisms. A submission client talking to its own configured smarthost is not the party these RFCs protect; it protects itself by using implicit TLS with verified certificates to a pinned host. They matter to a library only as things it should not claim to provide.

---

## 7. Class 6 — Certificate Validation Defaults

### 7.1 Jakarta Mail / JavaMail: insecure by specification

**CVE-2021-44549** (published 2021-12-14, Apache Sling Commons Messaging Mail 1.0.0) is valuable less for the Sling bug than for what MITRE's description states about the underlying library:

> "To reduce the risk of 'man in the middle' attacks additional server identity checks must be performed when accessing mail servers. **For compatibility reasons these additional checks are disabled by default in JavaMail/Jakarta Mail.**"

Workaround: set `mail.smtps.ssl.checkserveridentity` to true.

The upstream request to change this is `jakartaee/mail-api` issue **#429**, opened 2020-03-13 by stianst, noting `mail.smtp.ssl.checkserveridentity` defaults to false and asking that Jakarta Mail 2.0 flip it. **[UNCERTAIN]** The fetched issue page showed no closure metadata; I could not establish from it when or whether the default changed, and Apache Commons EMAIL-208 ("Update server identity check to be compatible with Jakarta Mail 2.0") suggests behaviour did change in some 2.x line. I do not assert a version. See §15.

**[INFERENCE]** A TLS connection that encrypts but does not verify identity is not merely weaker than a verified one; it is approximately equivalent to plaintext against the only attacker TLS exists to stop. Defaulting it off "for compatibility" trades the entire security property for the ability to connect to misconfigured servers.

### 7.2 Nodemailer shipped `rejectUnauthorized: false` in its own code

**GHSA-r7g4-qg5f-qqm2** — "Improper TLS Certificate Validation in OAuth2 Token Fetch", nodemailer ≤ 8.0.7, patched 8.0.8, CVSS 6.5, CWE-295:

> Nodemailer's internal HTTPS fetch client disables certificate validation by using `"rejectUnauthorized: false"` in `lib/fetch/index.js`.

Exposed OAuth client secrets, refresh tokens and access tokens to an active MITM; confirmed against a self-signed endpoint impersonating an OAuth provider.

**[INFERENCE]** This is notable because it is not a *default* the user chose — it was hardcoded in the library's own credential-exchange path. The idiom `rejectUnauthorized: false` is culturally normalized enough in the Node ecosystem that it appeared inside a mail library's OAuth client and survived to version 8.0.7.

The same idiom is documented by Nodemailer as the supported remedy for certificate problems: `tls: { rejectUnauthorized: false }` "to accept self-signed certificates," qualified by a caution that it "reduces security and should not be used in production," and expanded under a heading for self-signed certificates: "In development environments or internal networks, you may need to connect to servers using self-signed certificates. Disable certificate validation with `rejectUnauthorized: false`."

### 7.3 lettre: an inverted boolean, CVSS 9.1, four years live

**RUSTSEC-2026-0141** — "TLS hostname verification disabled when using Boring TLS backend", reported 2026-05-14, **CRITICAL, CVSS 9.1**, affecting lettre v0.10.1 through v0.11.21, patched v0.11.22:

> "An inverted-boolean bug in lettre's `boring-tls` integration silently disables TLS hostname verification for callers using the default (strict) configuration."

Exposed PLAIN/LOGIN credentials and message contents; `native-tls` and `rustls` backends unaffected.

**[INFERENCE]** Three properties make this the most alarming certificate finding in the corpus: the caller was using the *strict* configuration and got the weak behaviour; the failure was silent, with no error, warning or observable difference; and it persisted across roughly eleven releases and four years. A security property whose violation produces no signal will not be noticed. This argues that TLS verification state should be *observable in the API* — surfaced on the connection object, assertable in tests — rather than a boolean buried in backend glue.

### 7.4 Python

`smtplib.starttls()` gained `context` in 3.3 and hostname checking via `ssl.SSLContext.check_hostname` in 3.4; deprecated `keyfile`/`certfile` were removed in 3.12. Pre-3.4, hostname verification was not available through this API at all. CVE-2016-0772 (§6.4) covers the stripping half.

### 7.5 Prevalence of "disable verification" advice

**[NOT VERIFIED]** The brief asked for Stack Overflow prevalence evidence for `SMTPOptions` / `verify_peer => false` advice. Searching surfaced numerous instances of this remedy being offered in blog posts, a WPCode snippet library entry, and project issue trackers (e.g. modxcms/revolution #12763, cakephp/cakephp #7078), which is consistent with the idiom being widespread. I did **not** obtain quantified prevalence data (question counts, vote counts, view counts), and I therefore make no numerical claim. See §15.

---

## 8. Class 7 — Credential Handling

### 8.1 Plaintext AUTH and the mechanism problem

`AUTH PLAIN` transmits `\0username\0password` base64-encoded; `AUTH LOGIN` transmits username and password as separate base64 challenges. Base64 is an encoding, not encryption. Both are safe only inside a TLS session whose peer identity was verified — which is why §6 and §7 are prerequisites for §8 rather than independent topics.

MailKit's **CVE-2026-41319** (§6.3) is the concrete link: the consequence of the buffer bug is explicitly a **SASL downgrade to PLAIN** from SCRAM-SHA-256. An attacker does not need to break the strong mechanism; they need only to convince the client the strong mechanism was never offered. **[INFERENCE]** This means SASL mechanism selection is part of the TLS trust boundary, not a separate negotiation, and any client that chooses a mechanism based on capabilities learned before the handshake completes has violated RFC 3207's "MUST discard" (§6.1).

lettre's RUSTSEC-2026-0141 names the same asset: the impact is "access to sensitive authentication credentials (PLAIN/LOGIN) and message contents."

### 8.2 Debug output

**Python.** `smtplib.set_debuglevel` is documented as: "A value of 1 or `True` for *level* results in debug messages for connection and **for all messages sent to and received from the server**." **[INFERENCE]** `AUTH PLAIN <base64>` is a message sent to the server. Therefore debug level 1 emits the credential to stderr in trivially reversible form. I found no documented redaction. I did not locate an upstream security advisory for this, and treat it as documented-by-design behaviour rather than a vulnerability — but it is a documented-by-design behaviour that puts credentials in logs.

**Nodemailer.** The documentation states that `debug: true` "logs the raw SMTP protocol traffic (commands and responses) **and the transmitted message content**," and offers `transactionLog` as a lighter alternative "suitable for production" that excludes message content. **[INFERENCE]** "Raw SMTP protocol traffic (commands)" includes the AUTH command; I did not verify whether Nodemailer redacts it, and flag this in §15. Note the second hazard here is distinct and arguably larger: debug logging captures **full message bodies**, which in most deployments is the most sensitive data the system handles, and which lands in log aggregation systems with a completely different access-control model than the mail store.

**Symfony.** **[NOT VERIFIED]** I did not obtain a primary source on Symfony Mailer's logging of AUTH or message content. No claim made.

### 8.3 Secrets in DSNs

Symfony Mailer and many modern libraries accept a connection DSN of the form `smtp://user:pass@host:port`. **[INFERENCE]** URL-shaped credentials have a specific and well-understood failure mode: URLs are the single most-logged, most-copied, most-error-reported string type in a codebase. They appear in exception messages, in stack traces, in `ps` output when passed as an argument, in shell history, in CI configuration echoed to build logs, and in bug reports pasted by users. The password is structurally embedded in a value whose entire ecosystem assumes it is safe to print. I did not find a CVE for this specific pattern in a mail library within this pass, and mark the claim as reasoning rather than evidence.

### 8.4 An adjacent, verified credential-exfiltration path

Nodemailer's **GHSA-p6gq-j5cr-w38f** (High, CVSS 7.1, nodemailer ≤ 9.0.0, patched 9.0.1, published 2026-06-17) is worth recording under credentials as well as under attachments:

> The library provides `disableFileAccess` and `disableUrlAccess` flags to prevent untrusted input from accessing local files or fetching URLs. However, "the message-level `raw` option does not" honor these protective flags.

`MailComposer.compile()` built a MIME node without propagating the flags, allowing `raw: { path: '/etc/passwd' }` (arbitrary file read) and `raw: { href: 'http://internal-url' }` (full-response SSRF), with the fetched content delivered to the recipient. All transports affected.

**[INFERENCE]** This is the §1 pattern again, in its purest form: a security control existed, was correct, and was simply *not wired into one of the several code paths that needed it*. It is also a clean illustration of why "escape hatch" options are load-bearing security surface — `raw` exists to let callers bypass composition, and it bypassed the controls too.

---

## 9. Class 8 — Attachment Hazards

### 9.1 What libraries actually do: one verified data point

**CVE-2020-13625** (GHSA-f7hx-fqxw-rvvj, PHPMailer < 6.1.6, High, CVSS 7.5, published 2020-05-27) — "Insufficient Output Escaping of Attachment Names". A filename such as `filename.html";.jpg` produced a malformed `Content-Disposition`, and:

> "The attachment will be named `filename.html`, and the trailing `\";.jpg\"` will be ignored."

The stated impact is **mail-filter evasion**: a scanner blocking HTML attachments sees what looks like a `.jpg`. Fixed in 6.1.6 by escaping double quotes with backslashes per RFC 822.

**[INFERENCE]** This is a header-quoting bug wearing an attachment costume, and it is the *only* attachment hazard in this corpus that a library both could and did fix. That is diagnostic: what libraries can fix about attachments is the **encoding** of the filename, not its **meaning**.

Symfony's CVE-2026-45070 (§5.2) is the adjacent case — parameter *names* in `Content-Disposition` unvalidated.

### 9.2 What libraries cannot fix

**RTLO / Unicode filename spoofing.** MITRE ATT&CK **T1036.002** ("Masquerading: Right-to-Left Override"):

> "Adversaries may abuse the right-to-left override (RTLO or RLO) character (U+202E) to disguise a string and/or file name to make it appear benign."

> "a common use of this technique is with Spearphishing Attachment/Malicious File since it can trick both end users and defenders."

Documented actor use in email attachments: **BlackTech (G0098)** "used right-to-left-override to obfuscate the filenames of malicious e-mail attachments"; **Ke3chang (G0004)** "used the right-to-left override character in spearphishing attachment names to trick targets into executing .scr and .exe files"; **BRONZE BUTLER (G0060)**; **Scarlet Mimic (G0029)** (LTR override in RAR self-extractors).

ATT&CK's own mitigation assessment:
> "This type of attack technique cannot be easily mitigated with preventive controls since it is based on the abuse of system features."

**[INFERENCE]** A composing library *can* reject U+202E and friends in filenames — that is cheap and I would recommend it — but doing so does not mitigate the technique, because the attacker controls a mail client of their own and can emit the raw MIME directly. A sending library's filename policy protects *its own users from their own untrusted input*; it does not protect recipients from attackers. Dangerous file types, double extensions, content-type/extension mismatch and zip bombs are all in this category: they are **recipient-side** properties. A sending library that "blocks .exe" is providing a hygiene feature for well-intentioned senders, not a security control.

**Zip bombs.** **[NOT VERIFIED]** I found no evidence within this pass that any of the libraries under study performs decompression-ratio analysis on attachments, and no CVE for a sending library in this area. I make no claim about whether they do.

---

## 10. Class 9 — HTML Email Hazards

The relevant primary evidence is EFAIL (§5.1), because EFAIL is the proof that HTML in email is an *exfiltration channel*, not merely a rendering surface. Direct exfiltration works because the MUA (a) reassembles MIME parts into one HTML document and (b) automatically fetches remote resources referenced by that document. Remove either property and the attack dies.

**[INFERENCE]** The consequences for a composition library are:
- **No sanitization is performed.** Every library in this corpus accepts an HTML body as an opaque string and serializes it. A library that offered sanitization would need a full HTML parser plus a policy, and would then own a second, larger vulnerability class (parser differentials between its sanitizer and every MUA's renderer — exactly the failure mode Chen et al. document for headers). I regard *not* sanitizing as defensible; I regard *not documenting that you do not sanitize* as not defensible.
- **Remote content and tracking pixels** are a privacy property of the message the sender is deliberately composing, not an injection. A library cannot distinguish a tracking pixel from a logo.
- **CSS and link injection** into an HTML template is the ordinary web-templating XSS problem relocated. It is solved the same way — contextual auto-escaping in the template engine — and that is a template-engine responsibility, not a mail-library one.

There is one thing a mail library uniquely can do: it controls whether the untrusted string is interpolated into an HTML body *at all*, versus being placed in a `text/plain` part where it has no markup semantics. **[INFERENCE]** An API that distinguishes "plain text content" from "HTML content" at the *type* level — where a plain-text value can never be promoted into markup — removes an entire family of accidents, without attempting sanitization.

---

## 11. Class 10 — Envelope Injection

This class is largely established by evidence already presented, so I consolidate rather than repeat.

The envelope (`MAIL FROM`, `RCPT TO`) is transmitted as SMTP *commands*, each terminated by CRLF. An address containing CRLF therefore terminates its own command and begins a new one. Unlike header injection, the consequence is control of the SMTP transaction itself — new recipients, transaction reset, a second message.

Verified instances:

| Ref | Library | Vector |
|---|---|---|
| CVE-2015-8476 | PHPMailer 5.0.0–5.2.13 | "valid email addresses may contain line breaks, which are not handled correctly in some contexts" |
| CVE-2021-23400 | Nodemailer < 6.6.1 | CR/LF in an address *object* |
| CVE-2026-30227 | MimeKit ≤ 4.15.0 | CRLF in quoted local-part → `RSET` + second `MAIL FROM` (PoC in §4.3) |
| CVE-2026-45067 | symfony/mime | CRLF in quoted local-part; `Address` documented as validating, did not |
| CVE-2025-7962 | Jakarta Mail < 2.0.2 | CR/LF manufactured by Unicode→ASCII conversion *after* validation |
| GHSA-vvjj-xcjg-gr5g | Nodemailer ≤ 8.0.4 | CRLF in the transport `name` option → injected into `EHLO`/`HELO` |
| GHSA-c7w3-x93f-qmm8 | Nodemailer | "SMTP command injection due to unsanitized `envelope.size`" (Low; listed in the advisory index, detail page not fetched — see §15) |

The Nodemailer `name` advisory deserves emphasis because it moves the injection **off the address entirely**:

> "the `name` value is used directly in the EHLO/HELO SMTP command without any sanitization... Unlike `envelope.from` and `envelope.to` fields (which receive CRLF validation), the `name` parameter bypasses all sanitization checks."

**[INFERENCE]** Every field that reaches the SMTP command stream is an injection vector, not just the addresses. `envelope.size` and the EHLO hostname are not fields anyone thinks of as "user input," which is exactly why they were missed. A per-field validation strategy must enumerate *all* fields that reach the wire, forever, including ones added by future features. That enumeration is the thing that keeps failing.

---

## 12. Library Advisory Census (Class 11)

Consolidated from GitHub Advisory Database, RustSec, and MITRE. Only entries whose detail pages or index rows I fetched are listed.

**Nodemailer (npm)** — 21 rows returned for the query, of which the nodemailer-package entries are: GHSA-p6gq-j5cr-w38f (raw option bypasses file/URL access controls, High, ≤9.0.0→9.0.1); GHSA-268h-hp4c-crq3 (CRLF in `List-*` header comments, Moderate, ≤8.0.8→8.0.9, published 2026-05-26); GHSA-wqvq-jvpq-h66f (jsonTransport bypasses disableFileAccess/disableUrlAccess, Moderate); GHSA-r7g4-qg5f-qqm2 (TLS cert validation in OAuth2 fetch, Moderate, ≤8.0.7→8.0.8); GHSA-vvjj-xcjg-gr5g (CRLF in transport `name` → SMTP command injection, Moderate CVSS 4.9, ≤8.0.4→8.0.5, 2026-04-07); GHSA-c7w3-x93f-qmm8 (unsanitized `envelope.size`, Low); GHSA-rcmh-qjqh-p98v / CVE-2025-14874 (addressparser DoS via recursion, High); GHSA-mm7p-fcc7-pg87 / CVE-2025-13033 (interpretation conflict, Moderate, <7.0.7); GHSA-9h6g-pr28-7cqp (ReDoS, Moderate); GHSA-hwqf-gcqm-7353 / CVE-2021-23400 (header injection, Moderate CVSS 6.3, <6.6.1); GHSA-48ww-j4fc-435p / CVE-2020-7769 (sendmail command injection, Critical CVSS 9.8, <6.4.16). Two withdrawn entries (GHSA-46j5-6fg5-4gv3, GHSA-jj37-3377-m6vv). Related packages: smtp-server GHSA-fv2f-rw9f-v9cm / CVE-2026-38728; mailparser GHSA-7gmj-h9xc-mcxc / CVE-2026-3455.

**PHPMailer (Composer)** — CVE-2016-10033, CVE-2016-10045 (both Critical RCE); CVE-2020-36326 (object injection, Critical); CVE-2021-34551 (RCE on Windows, High); CVE-2021-3603 (untrusted code execution from address validator, High); CVE-2020-13625 (attachment name escaping, High); CVE-2015-8476 (SMTP injection, Low); CVE-2012-0796 (email header injection, High); CVE-2008-5619, CVE-2007-3215, CVE-2006-5734 (historic).

**Symfony Mailer / Mime** — CVE-2026-45067 (GHSA-qpmx-3rfj-7rhv, High CVSS 7.1, CRLF in `Address`); CVE-2026-45068 (GHSA-xx3c-qf5g-hc39, Moderate CVSS 6.2, sendmail argument injection); CVE-2026-45070 (GHSA-vqc8-7275-q272, Moderate CVSS 4.9, MIME parameter names). Predecessor SwiftMailer: CVE-2016-10074. All three 2026 CVEs share patch versions 5.4.52 / 6.4.40 / 7.4.12 / 8.0.12 and were evidently the product of one audit.

**Jakarta Mail / Angus Mail** — CVE-2025-7962 (SMTP injection via CR/LF, <2.0.2, CVSS v4 6.0); jakartaee/mail-api issue #429 (checkserveridentity default); CVE-2021-44549 (Apache Sling, documenting the Jakarta Mail default).

**MailKit / MimeKit (NuGet)** — CVE-2026-30227 (GHSA-g7hc-96xr-gvvx, MimeKit ≤4.15.0→4.15.1, CRLF in quoted local-part); CVE-2026-41319 (GHSA-9j88-vvj5-vhgr, MailKit <4.16.0, STARTTLS response injection); GHSA-gmc6-fwg3-75m5 (vulnerable dependency → DoS, High, 2024-07-11).

**lettre (crates.io)** — RUSTSEC-2020-0069 (sendmail argument injection, Medium, 2020-11-11); RUSTSEC-2021-0069 (SMTP command injection in body / dot-stuffing, 2021-05-22); RUSTSEC-2026-0141 (Boring TLS hostname verification disabled, Critical CVSS 9.1, v0.10.1–v0.11.21 → v0.11.22, 2026-05-14).

**Django** — CVE-2015-5144 (EmailValidator regex accepting newline).

**Python stdlib (`email`, `smtplib`)** — CVE-2019-16056, CVE-2023-27043, CVE-2024-6923, CVE-2016-0772, plus bpo-39073 (no CVE).

**[INFERENCE]** Two structural observations from the census. First, **every** library under study has at least one CRLF-into-the-wire advisory; there is no counter-example. Second, the 2025–2026 advisories are not tail-end trickle from old code — they are new findings in current major versions (Nodemailer 8.x/9.x, Symfony 8.x, MimeKit 4.15, MailKit 4.15). The class is live.

---

## 13. Master Table

| Vulnerability class | Concrete CVEs / refs | Root cause | Can an API make it unrepresentable? | Cost of doing so |
|---|---|---|---|---|
| **Header CRLF injection** | CVE-2024-6923 (CPython serializer); CVE-2012-0796 (PHPMailer); bpo-39073; GHSA-268h-hp4c-crq3 (Nodemailer `List-*`); CVE-2026-45070 (Symfony param names); PHP `mail()` manual | Header value is `string`; CR/LF are ordinary characters in that type; serializer concatenates | **Yes, fully.** Headers are a `Map<HeaderName, StructuredValue>`; the only path to the wire is a total encoder that RFC 2047/2231-encodes or rejects at construction. No caller-supplied raw header bytes. | Low–moderate. Must supply typed constructors for every structured header (Content-Type, Date, Message-ID, List-*) or callers demand a raw escape hatch — and the escape hatch reintroduces the class (GHSA-268h-hp4c-crq3 is exactly this). Real cost is API surface breadth, not difficulty. |
| **Envelope / SMTP command injection** | CVE-2015-8476; CVE-2021-23400; CVE-2026-30227; CVE-2026-45067; CVE-2025-7962; GHSA-vvjj-xcjg-gr5g (`name`); GHSA-c7w3-x93f-qmm8 (`envelope.size`) | Every string interpolated into a command line is an injection point; RFC-valid addresses may contain line breaks (CVE-2015-8476) | **Yes, with a caveat.** Make `Address` a parsed, opaque type that cannot hold CR/LF, and enforce the invariant **at emission**, not construction. Caveat: Jakarta Mail (CVE-2025-7962) proves construction-time checks are insufficient when the library transforms values afterward. | Low for the type; moderate for the discipline. Requires that *no* field reaching the command stream is a raw string — including EHLO name and ESMTP parameters. Also requires narrowing below RFC 5322 (quoted local-parts), which PHPMailer explicitly accepted in 2016. |
| **Sendmail argument injection** | CVE-2016-10033, -10045, -10034, -10074; CVE-2020-7769; RUSTSEC-2020-0069; CVE-2026-45068 | Address interpolated into a shell/exec argv where leading `-` is an option | **Yes, trivially and totally.** Pass `--` before operands (Symfony's 2026 fix), never invoke via a shell, and prefer not shipping a sendmail transport. | Very low — a two-character fix. The ten-year gap between CVE-2016-10033 and CVE-2026-45068 shows the cost was never the obstacle; nobody looked. |
| **SMTP smuggling (outbound propagation)** | CVE-2023-51764/-51765/-51766; SEC Consult (Longin, 2023); USENIX Sec '25 (Wang et al.); RUSTSEC-2021-0069; [TESTED] CPython bytes path | Body bytes forwarded verbatim; bare CR/LF and `.`-lines create end-of-data ambiguity between hops | **Yes, by construction.** Own the body: normalize all EOLs to CRLF, then dot-stuff (order matters), or eliminate the question by base64/QP transfer-encoding. Never accept pre-serialized raw bytes for DATA. | Low computationally. Moderate in API terms: forbidding "send these raw bytes" breaks relay/forward/re-send use cases, which are legitimate. Base64 on all bodies costs +33% size and human-unreadable wire format. |
| **Address parser differentials** | CVE-2019-16056; CVE-2023-27043; CVE-2025-13033; "Composition Kills" (USENIX '20); Shen et al. (USENIX '21) | Address grammar is ambiguous; independent parsers disagree; validator and transport disagree | **Partly.** A library can guarantee *self*-consistency — one parser, used for both policy and transmission — and can refuse ambiguous forms (multiple `@`, source routes, quoted local-parts). It **cannot** make remote MTAs and MUAs agree with it. | Moderate. Refusing RFC-legal-but-ambiguous addresses will reject some real mail and generate support load. The self-consistency guarantee is nearly free and should be non-negotiable. |
| **Multiple `From` / header multiplicity** | "Composition Kills" A6/A7/A8 | Format permits repeated and absent identity headers; components choose differently | **Yes, on the sending side.** Type the message so identity headers are singular fields, not a multimap; emit exactly one `From`. | Very low to implement. Does not help recipients — an attacker composes raw MIME. Value is preventing *your* users from emitting ambiguous mail. |
| **MIME confusion / EFAIL sandwich** | CVE-2017-17688 (DISPUTED); CVE-2017-17689 (via efail.de); Poddebniak et al. USENIX '18 | MUA concatenates sibling MIME parts into one document; auto-fetches remote refs | **No — this is a receiving-side property.** A composer can emit well-formed trees and refuse to nest encrypted parts inside attacker-influenced multiparts, but the vulnerability lives in the renderer. | N/A for senders. Genuinely outside a submission library's control. |
| **multipart/alternative divergence** | RFC-specified behaviour; scanner-vs-MUA | The format is *designed* so different consumers see different content | **No.** This is the feature working. A library could compare parts heuristically; that is a content-policy product, not an API property. | High and unreliable if attempted. Recommend documenting, not enforcing. |
| **Attachment filename encoding** | CVE-2020-13625 (PHPMailer); CVE-2026-45070 (Symfony) | Filename interpolated into a quoted header parameter without escaping | **Yes, fully.** RFC 2231 encoding applied by a total encoder; filename is a `String`, never raw header bytes. | Very low. This is the one attachment hazard fully inside library control, and PHPMailer/Symfony both eventually fixed it this way. |
| **Attachment semantics (RTLO, double extension, dangerous type, zip bomb)** | ATT&CK T1036.002; BlackTech G0098, Ke3chang G0004, BRONZE BUTLER G0060, Scarlet Mimic G0029 | Recipient OS/MUA renders and executes; ATT&CK: "cannot be easily mitigated with preventive controls" | **No.** A sender-side library can reject U+202E and warn on double extensions — worth doing as hygiene — but an attacker uses their own client. | Low to add, near-zero security value against real adversaries. Do not market it as a control. |
| **HTML email: injection, tracking, CSS/link** | EFAIL direct exfiltration; no library sanitizes | Library serializes an opaque HTML string | **Partly.** Cannot sanitize safely (a sanitizer creates a *new* parser differential against every MUA). **Can** type-separate plain text from HTML so text can never be promoted to markup. | Type separation: low cost, real benefit. Full sanitization: high cost, new attack surface — recommend against. |
| **STARTTLS stripping** | CVE-2016-0772 (CPython); CVE-2020-37248 (OfflineIMAP); RFC 3207 §Security; RFC 8689 abstract | Upgrade is opportunistic and advertised in plaintext; failure is non-fatal | **Yes.** Default to implicit TLS (465). If STARTTLS is offered at all, make failure fatal by default and require an explicit, named opt-out. | Low technically; moderate politically — some smarthosts are submission-only on 587. The cost is a support burden, not engineering. |
| **STARTTLS command/response injection (buffering)** | Poddebniak et al. USENIX '21 (40+ issues, ~320k servers); CVE-2020-9941, -15685, -14954, -14928, -15955, -33515 et al.; **CVE-2026-41319 (MailKit, 2026)** | Read buffer not discarded at the plaintext→TLS transition, violating RFC 3207's "MUST discard" | **Yes — by not having a plaintext phase.** Implicit TLS makes the buffer-flush obligation nonexistent. Within STARTTLS, it is only *defendable*, and CVE-2026-41319 shows defence fails five years after the canonical paper. | Very low if implicit TLS is the default. This is the strongest structural-fix case in the corpus. |
| **Certificate validation off / silently downgraded** | CVE-2021-44549 (Jakarta default off "for compatibility"); mail-api #429; GHSA-r7g4-qg5f-qqm2 (Nodemailer hardcoded `rejectUnauthorized:false`); **RUSTSEC-2026-0141 (lettre, CVSS 9.1, inverted boolean, silent)** | Verification is a mutable boolean, defaultable to off, with no observable signal when off | **Mostly.** Make verified-TLS the only constructor; put insecure modes behind a differently-named type (`DangerouslyUnverifiedTransport`) that is greppable in review; expose verification state on the connection so it is testable. Cannot prevent a determined caller from opting out. | Low. The lettre bug argues specifically for *observability* — a silent security property will stay broken for four years. |
| **Credential exposure in logs** | smtplib `set_debuglevel` docs ("all messages sent to and received from the server"); Nodemailer `debug` docs ("raw SMTP protocol traffic... and the transmitted message content") | Debug logging operates below the abstraction that knows which bytes are secret | **Yes.** Redact at the protocol layer: the SASL state machine knows the AUTH argument is a secret and can emit `AUTH PLAIN <redacted>`. Separate protocol tracing from content tracing (Nodemailer's `transactionLog` does this). | Very low. Requires only that the logger be inside the protocol layer rather than a raw byte tap. |
| **Secrets in DSNs / URLs** | **[INFERENCE only]** — no CVE obtained | Password embedded in a value type the whole ecosystem assumes is printable | **Partly.** A credential type with a redacting `Display`/`toString` and no serialization makes accidental logging hard. Cannot stop `ps`, shell history, or CI echo. | Low. Rust/Go/Java all support redacting wrappers; the pattern is well established. |
| **Message body in debug logs** | Nodemailer `debug` docs | Same tap logs protocol and payload | **Yes.** Two independent switches, content off by default. | Very low. |

---

## 14. Design Analysis: Unrepresentable vs. Defended vs. Out of Scope

### 14.1 What "structurally unrepresentable" has to mean

The phrase is often used loosely. I use it strictly: a hazard is *unrepresentable* if **there exists no value of the API's input types that produces the hazardous output**. Not "the library checks and throws" — that is validation, and it fails when someone adds a code path that skips the check (GHSA-p6gq-j5cr-w38f, GHSA-vvjj-xcjg-gr5g, GHSA-268h-hp4c-crq3, CVE-2026-45070) or when the library manufactures the dangerous bytes after the check (CVE-2025-7962).

By that standard, three tests must all pass:

1. **Totality.** The serializer must produce correct output for *every* value of its input type. If some inputs produce malformed output, the type is wrong.
2. **No bypass.** There must be no path from caller data to the wire that skips the serializer. Every `raw`, `prepared`, or `addCustomHeader` escape hatch is a second path, and the corpus shows second paths are where the bugs are.
3. **Invariant at emission, not entry.** Because transformations happen after validation, the check must sit at the last point before bytes leave.

Test 3 is the one most designs fail, and CVE-2025-7962 is its proof: Jakarta Mail validated a Unicode address that contained no CR/LF, then *generated* CR/LF during ASCII conversion.

### 14.2 Genuinely unrepresentable (structural)

**Header CRLF injection.** If the only way to add a header is `headers.set(HeaderName, HeaderValue)` where `HeaderValue` is constructed from a `String` by an encoder that RFC 2047-encodes anything non-token, then no `String` yields injection. The encoder is total: every Unicode string has a valid encoded form. There is no rejection path, no error case, and therefore nothing to forget. **This is the ideal case and it is achievable.** The cost is that you must provide typed constructors for structured headers, because otherwise callers will demand a raw hatch — and Nodemailer's `List-*` advisory is precisely what happens when you provide the hatch.

**Sendmail argument injection.** `--` before operands, plus `execve` rather than a shell. Total, permanent, two characters. The only genuine fix is not shipping a local-sendmail transport at all.

**STARTTLS buffer injection.** Implicit TLS has no plaintext phase, hence no buffer to fail to discard. The obligation does not exist rather than being met. MailKit's 2026 CVE — five years after a paper devoted to this bug — is the empirical case that the defended version does not hold.

**Credential logging.** A protocol-layer logger that knows AUTH arguments are secret cannot leak them; a raw byte tap always can. This is a placement decision, not a diligence decision.

**Attachment filename encoding.** RFC 2231 encoding by a total encoder. Same argument as headers.

### 14.3 Achievable but requiring narrowing below the RFC

**Envelope injection** is unrepresentable *if* `Address` is opaque, parsed once, and cannot hold CR/LF at emission time. But CVE-2015-8476 states the obstacle plainly: "valid email addresses may contain line breaks." To make the type safe you must reject addresses the RFC permits.

PHPMailer reached this conclusion in 2016 and said so: safety "requires breaking RFC compliance for sender addresses." Three libraries in 2025–2026 (Nodemailer, MimeKit, Symfony) were breached through the quoted local-part specifically because they kept RFC generality.

**[INFERENCE]** My recommendation is to accept the narrowing explicitly and document it: reject quoted local-parts, source routes, and multiple `@` by default; offer a separately-named constructor for the exotic forms that is not reachable from the ordinary path. The cost is real — some legitimate addresses will be refused — but the corpus shows the alternative cost is a CVE roughly every eighteen months.

**SMTP smuggling on the outbound side** is unrepresentable if the library owns body serialization end to end: normalize EOLs, then dot-stuff, or transfer-encode. The blocking issue is not technical, it is that "send this pre-serialized message" is a legitimate feature (forwarding, re-sending stored mail, gateways), and it is the feature that reopens the hole — as my testing of CPython's bytes path shows. The honest design position is that raw-bytes submission is a **different, more dangerous operation** and should be a differently-named method with the hazard in its name.

### 14.4 Only defensible, never unrepresentable

**Address parser differentials with remote parties.** A library can guarantee it agrees with *itself* — one parser for policy decisions and transmission, which is exactly what CVE-2025-13033 violated (parser said `internal.domain`, transport said `gmail.com`). Self-consistency is nearly free and should be mandatory. Agreement with 10 providers and 19 MUAs is not achievable by any sender-side change; "Composition Kills" tested all of them and all were vulnerable.

**Certificate verification.** You can make the secure path the only *convenient* path, name the insecure type alarmingly, and expose verification state for assertion. You cannot stop a caller who sets the flag. RUSTSEC-2026-0141 adds a sharper requirement: the property must be **observable**, because an inverted boolean produced no signal for four years and eleven releases while callers believed they were in strict mode.

**Message-content logging.** Defensible by defaulting off and separating switches, but a caller who enables full tracing gets full content; that is what they asked for.

**DSN secrets.** A redacting credential type raises the floor substantially and cannot cover `ps`, shell history, or CI logs.

### 14.5 Outside a submission library's control

**EFAIL and MIME rendering confusion.** The vulnerability is in the MUA's decision to concatenate MIME parts and auto-fetch remote references. A composer emitting well-formed messages does not prevent an attacker from emitting malformed ones.

**multipart/alternative divergence.** The format is specified to show different content to different consumers. There is no malformed input to reject.

**Attachment semantics.** ATT&CK is explicit that RTLO "cannot be easily mitigated with preventive controls since it is based on the abuse of system features," and documents four named actor groups using it in email attachments. A sending library's filename policy is hygiene for its own users, not a control against attackers, who compose raw MIME.

**HTML sanitization.** **[INFERENCE]** I want to be contrarian here: adding a sanitizer would be a *net negative*. A sanitizer is a parser, and the whole of §4 is a demonstration that adding an independent parser to an ecosystem creates differentials. A sanitizer that disagrees with a MUA's renderer is a new vulnerability class in exchange for a partial mitigation of an old one. Type-separating plain text from HTML gets most of the benefit at none of the cost.

**Inbound smuggling.** Fixed by Postfix, Sendmail and Exim in 2023–2024. Not a client concern.

### 14.6 The skeptical summary

The corpus does not support the comfortable conclusion that better APIs would have prevented these bugs. It supports a narrower and more useful one:

- The bugs that recur across a decade and five ecosystems (**argument injection**, **header CRLF**, **STARTTLS buffering**) are the ones with cheap, total, structural fixes that nobody applied, because each individual instance looked like a one-line validation oversight rather than an architectural signal. The recurrence *is* the signal.
- The bugs that resist structural fixes (**parser differentials with remote parties**, **MIME rendering**, **attachment semantics**) are exactly the ones where the hazard lives in a component the library does not own — and for these, the correct engineering response is accurate documentation of the boundary, not a feature.
- The single highest-leverage design decision in the whole corpus is **where the CRLF invariant is enforced**. Every library that enforced it per-field eventually shipped a field it forgot. The libraries were not careless; the strategy is unsound, because the set of fields grows monotonically with the API and the check must be re-derived for each one. Enforcing it once, at the serializer, with a total encoder and no bypass, converts an open-ended obligation into a closed one.
- **[INFERENCE]** And the honest caveat: a total serializer only closes the class if there is genuinely no second path to the wire. Four separate 2026 advisories (Nodemailer `raw`, Nodemailer `List-*` "prepared" headers, Nodemailer jsonTransport, Symfony parameter names) are all second paths. The hard part of this design is not building the encoder. It is refusing, for years, to add the escape hatch that every user will eventually ask for.

---

## 15. Unverified and Under-Verified Claims

Stated explicitly, per the verification rule.

1. **CVE-2017-17689** (EFAIL S/MIME CBC) — read from `efail.de`, a fetched page authored by the researchers, but **not** independently verified against MITRE or NVD. Treat the identifier as secondary-sourced.
2. **The NO STARTTLS CVE list** (26 identifiers in §6.2) — read from `nostarttls.secvuln.info`, the researchers' own disclosure site. I did **not** verify each identifier individually against MITRE. Individual IDs, affected versions and fix versions in that list should be re-checked before being relied on.
3. **Jakarta Mail issue #429 resolution** — the fetched page showed no closure metadata, and I could not establish from primary sources when or whether `mail.smtp.ssl.checkserveridentity` changed default in Jakarta Mail 2.x / Angus Mail. Apache Commons `EMAIL-208` implies behaviour changed, but I did not read it. **No version claim is made.**
4. **"Python's smtplib adopted base64 encoding by default"** — asserted by Wang et al. (USENIX Security 2025). My local testing contradicts it as stated: `EmailMessage.set_content()` with pure-ASCII text selects `Content-Transfer-Encoding: 7bit`. Base64/QP is selected for non-ASCII. Either the paper means something narrower than I read, or the claim is imprecise. Flagged, not resolved.
5. **Stack Overflow prevalence of `verify_peer => false` advice** — the brief requested prevalence evidence. I found qualitative corroboration (blog posts, a WPCode snippet, modxcms/revolution #12763, cakephp/cakephp #7078) but **no quantitative data**. No numerical claim made.
6. **Whether Nodemailer redacts AUTH in `debug` output** — documentation says it logs "raw SMTP protocol traffic (commands and responses)"; I inferred credentials appear but did **not** read the source or test it.
7. **Symfony Mailer logging of credentials or message bodies** — no primary source obtained. No claim made.
8. **Go `net/smtp` and Java certificate-validation defaults** — the brief asked for these. I verified Jakarta Mail (via CVE-2021-44549 and issue #429) but obtained **no primary source for Go `net/smtp`**. No claim made about Go.
9. **Ruby / ActionMailer header injection CVE** — requested by the brief; I did not verify any specific advisory. No claim made.
10. **Zip-bomb handling in any library under study** — no evidence obtained either way. No claim made.
11. **GHSA-c7w3-x93f-qmm8** (Nodemailer `envelope.size`) and **GHSA-wqvq-jvpq-h66f** (jsonTransport) — read from the advisory *index* listing only; detail pages not fetched. Titles and severities are as listed; mechanisms are not independently confirmed.
12. **CVE-2016-10074 CVSS score** — I read the description, affected versions, date and references, but did not record a CVSS score from the record.
13. **My CPython smuggling finding (§3.5)** is scoped deliberately narrowly. What is verified: `_quote_periods` does not stuff a `.` following a bare CR, and `data()` applies no EOL normalization to `bytes`. What is **not** claimed: that the high-level `send_message()` API is exploitable — I tested it and it is not, because `BytesGenerator` normalizes bare CR. The exposure is limited to applications passing self-constructed raw bytes to `sendmail()`/`data()`. I did not test against a live vulnerable inbound MTA, so end-to-end exploitability is **untested inference**, not a demonstrated attack.
14. **"Every library under study has at least one CRLF advisory"** (§12) — true across the libraries I censused, but I did not census every library the brief named with equal depth. Django's entry rests on CVE-2015-5144 (a validator regex, arguably a different sub-class).
15. **CVE-2021-3603, CVE-2020-36326, CVE-2021-34551** (PHPMailer) — read from the advisory index only; detail pages not fetched, root causes not analysed.

---

## 16. Bibliography

**CVE and advisory records (authoritative)**
- https://cveawg.mitre.org/api/cve/CVE-2016-10033 · https://nvd.nist.gov/vuln/detail/CVE-2016-10033
- https://nvd.nist.gov/vuln/detail/CVE-2016-10045
- https://nvd.nist.gov/vuln/detail/CVE-2016-10034
- https://cveawg.mitre.org/api/cve/CVE-2016-10074
- https://cveawg.mitre.org/api/cve/CVE-2019-16056
- https://cveawg.mitre.org/api/cve/CVE-2023-27043
- https://cveawg.mitre.org/api/cve/CVE-2024-6923
- https://cveawg.mitre.org/api/cve/CVE-2016-0772
- https://cveawg.mitre.org/api/cve/CVE-2015-5144
- https://cveawg.mitre.org/api/cve/CVE-2023-51764
- https://cveawg.mitre.org/api/cve/CVE-2023-51765
- https://cveawg.mitre.org/api/cve/CVE-2023-51766
- https://cveawg.mitre.org/api/cve/CVE-2017-17688
- https://cveawg.mitre.org/api/cve/CVE-2025-7962
- https://cveawg.mitre.org/api/cve/CVE-2021-44549

**GitHub Security Advisories**
- https://github.com/advisories/GHSA-hwqf-gcqm-7353 (CVE-2021-23400, Nodemailer)
- https://github.com/advisories/GHSA-48ww-j4fc-435p (CVE-2020-7769, Nodemailer)
- https://github.com/advisories/GHSA-mm7p-fcc7-pg87 (CVE-2025-13033, Nodemailer)
- https://github.com/advisories/GHSA-268h-hp4c-crq3 (Nodemailer List-* CRLF)
- https://github.com/advisories/GHSA-vvjj-xcjg-gr5g (Nodemailer transport name)
- https://github.com/advisories/GHSA-p6gq-j5cr-w38f (Nodemailer raw option)
- https://github.com/advisories/GHSA-r7g4-qg5f-qqm2 (Nodemailer OAuth2 TLS)
- https://github.com/advisories/GHSA-qpmx-3rfj-7rhv (CVE-2026-45067, symfony/mime)
- https://github.com/advisories/GHSA-xx3c-qf5g-hc39 (CVE-2026-45068, symfony/mailer)
- https://github.com/advisories/GHSA-vqc8-7275-q272 (CVE-2026-45070, symfony/mime)
- https://github.com/advisories/GHSA-g7hc-96xr-gvvx (CVE-2026-30227, MimeKit)
- https://github.com/advisories/GHSA-9j88-vvj5-vhgr (CVE-2026-41319, MailKit)
- https://github.com/advisories/GHSA-f7hx-fqxw-rvvj (CVE-2020-13625, PHPMailer)
- https://github.com/advisories/GHSA-738m-f33v-qc2r (CVE-2015-8476, PHPMailer)
- https://github.com/advisories?query=nodemailer · https://github.com/advisories?query=phpmailer

**RustSec**
- https://rustsec.org/packages/lettre.html
- https://rustsec.org/advisories/RUSTSEC-2021-0069.html
- https://rustsec.org/advisories/RUSTSEC-2026-0141.html
- https://rustsec.org/advisories/RUSTSEC-2020-0069.html

**Vendor and maintainer analyses**
- https://github.com/PHPMailer/PHPMailer/wiki/About-the-CVE-2016-10033-and-CVE-2016-10045-vulnerabilities
- https://www.postfix.org/smtp-smuggling.html
- https://sec-consult.com/blog/detail/smtp-smuggling-spoofing-e-mails-worldwide/
- https://gitlab.eclipse.org/security/vulnerability-reports/-/work_items/290
- https://github.com/jakartaee/mail-api/issues/429
- https://exim.org/static/doc/security/CVE-2023-51766.txt

**Academic research**
- https://www.usenix.org/conference/usenixsecurity20/presentation/chen-jianjun — Chen, Paxson, Jiang, "Composition Kills" (USENIX Sec '20) · PDF: https://www.usenix.org/system/files/sec20-chen-jianjun.pdf
- https://www.usenix.org/conference/usenixsecurity21/presentation/poddebniak — Poddebniak, Ising, Böck, Schinzel, "Why TLS is better without STARTTLS" (USENIX Sec '21)
- https://nostarttls.secvuln.info/ — NO STARTTLS disclosure site and CVE list
- https://www.usenix.org/conference/usenixsecurity21/presentation/shen-kaiwen — Shen et al., "Weak Links in Authentication Chains" (USENIX Sec '21) · PDF: https://www.usenix.org/system/files/sec21-shen-kaiwen.pdf
- https://gangw.cs.illinois.edu/smtp-usenix25.pdf — Wang, Wang, Yang, Liu, Chen, Duan, Wang, "Email Spoofing with SMTP Smuggling" (USENIX Sec '25) · https://dl.acm.org/doi/10.5555/3766078.3766116
- https://efail.de/ — Poddebniak et al., "Efail: Breaking S/MIME and OpenPGP Email Encryption using Exfiltration Channels" (USENIX Sec '18)

**Standards**
- https://www.rfc-editor.org/rfc/rfc3207.html — SMTP Service Extension for Secure SMTP over TLS
- https://www.rfc-editor.org/rfc/rfc7672.html — SMTP Security via Opportunistic DANE TLS (Dukhovni, Hardaker, Oct 2015)
- https://www.rfc-editor.org/rfc/rfc8461.html — SMTP MTA Strict Transport Security (Sept 2018)
- https://www.rfc-editor.org/rfc/rfc8689.html — SMTP Require TLS Option (Fenton, Nov 2019)

**Library documentation**
- https://www.php.net/manual/en/function.mail.php
- https://docs.python.org/3/library/smtplib.html
- https://nodemailer.com/smtp/

**Threat intelligence**
- https://attack.mitre.org/techniques/T1036/002/ — Masquerading: Right-to-Left Override (T1036.002)
