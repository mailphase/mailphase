# Developer Pain Corpus: Composing and Sending Email in Code

**Compiled:** 2026-08-30
**Scope:** Evidence of recurring, structural developer pain in email composition (MIME) and transmission (SMTP/API), gathered from public issue trackers, bug databases, mailing lists, forums, engineering blogs, and Hacker News.
**Status:** RESEARCH ONLY. No code was written, no email was sent, no product decision is recommended here.

---

## 0. Method, and an honest statement of limitations

### 0.1 What I did

I searched for each of the 23 nominated pain themes across public sources, then fetched primary sources directly to extract verbatim quotes, dates, and engagement signals. Where a theme produced multiple *independent* reports — different projects, different languages, different years, different reporters — I have marked it **recurring structural pain**. Where a theme produced one or two reports that look like a single person's misunderstanding, I have marked it **isolated confusion** and said so plainly.

### 0.2 A significant methodological limitation you must know about

**Stack Overflow was not reachable from this research environment.** Every attempt to fetch `stackoverflow.com` or `api.stackexchange.com` was rejected by the egress proxy with HTTP 403:

```
{"error_type":"PROXY_REJECTED","source":"proxy","message":"The WebFetch proxy rejected the request (HTTP 403)."}
```

This matters a great deal for the brief as written, because the brief specifically asked for "Stack Overflow (high-vote questions)." I could not verify a single Stack Overflow vote count, view count, or answer count. Web search also appears to actively deprioritize or filter Stack Overflow results — repeated `site:stackoverflow.com` queries returned zero stackoverflow.com URLs.

**Consequence:** the corpus below is skewed toward GitHub issues, bug trackers (Bugzilla, Django Trac, Drupal, TYPO3 Forge, GitLab), mailing lists, vendor documentation, and engineering blogs. This is not a fatal weakness — GitHub issue clusters are arguably *better* evidence of structural pain than SO votes, because an issue filed against a specific library at a specific version is a falsifiable claim about that library, whereas an SO question may just be a novice reading the docs badly. But it does mean:

- **I have not quoted any Stack Overflow vote counts.** Where a search result surfaced an SO question title, I have not used it, because I could not verify the signal.
- **Reddit was also blocked** (HTTP 403 on `reddit.com`). No Reddit evidence appears below.
- **Hacker News was reachable** after an initial rate-limit (429), and I have used it.

I have chosen to under-claim rather than manufacture. Several themes below are marked WEAK precisely because I refuse to pad them.

### 0.3 A second limitation: engagement metadata

GitHub's rendered issue pages, as returned through this fetch path, frequently omit comment counts and reaction counts ("Reactions are currently unavailable"). Where I could not read a count, I say **"count not retrievable"** rather than guessing. For those cases I substitute a different and in some ways stronger signal: **issue-cluster density** — the number of distinct, independently-filed issues on the same narrow topic in the same or different repositories. A library with nine separate open issues about inline images is telling you something regardless of how many thumbs-up each one got.

### 0.4 Signal strength vocabulary used below

- **Cluster density:** N distinct issues on the same narrow topic. High density = structural.
- **Longevity:** time from open to close (or still-open duration). Multi-year = structural.
- **Cross-ecosystem replication:** same defect class appears in Python *and* Ruby *and* PHP *and* Go *and* .NET. This is the strongest possible signal that the problem is in the *domain*, not the library.
- **Expert failure:** a recognized domain expert publicly reports being caught by the problem. This is very strong evidence of intrinsic difficulty.
- **Ecosystem response:** an entire category of tooling exists to paper over the problem (MJML for templating, Mailtrap/MailHog for testing, Commons Email for JavaMail). Tools are expensive to build; their existence is revealed preference.

---

## Theme 1 — MIME complexity: multipart/alternative + multipart/related + mixed nesting

**Verdict: RECURRING STRUCTURAL PAIN. Among the strongest-evidenced themes in the corpus.**

**Claim:** Getting the three-way nesting of `multipart/mixed`, `multipart/related`, and `multipart/alternative` correct is genuinely hard, mainstream libraries have shipped it *wrong* for years at a time, and the failure mode is not an error — it is silently degraded rendering in a subset of clients, discovered only by a user complaining.

### 1.1 Swiftmailer produced the wrong hierarchy, and a contributor said so in the issue title

Issue title: *"Multipart hierarchy is god damn wrong."*

The reporter describes what Swiftmailer emitted:

> "multipart/alternative containing text/plain, then multipart/related containing text/html and inline images"

and what that does to real clients:

> "produces a mess for the text-only version of the email, and renders a phantom clip icon for attachments"

The reporter also identifies the deeper design problem — the library silently rewrites what the developer asked for. Criticizing `Swift_Mime_SimpleMimeEntity::setChildren()`, they list the unwanted "magic":

> "Auto-creating wrapper multipart entities... Taking the $contentType users pass and just assigning some other content type value... Re-ordering the entities"

- **URL:** https://github.com/swiftmailer/swiftmailer/issues/434
- **Date:** opened 2014-02-24; repository archived 2021-11-17
- **Signal:** the title itself is a signal of frustration intensity. Labelled "queue". Comment/reaction counts not retrievable. This is a maintainer-adjacent contributor, not a confused novice — they offered to refactor the subsystem.

### 1.2 Rails ActionMailer had the same class of bug, and it took roughly five years to fix

> "When assembling an email with mixed inline / normal attachments, only the inline attachments (i.e. images) are shown."

The diagnosis is explicitly a MIME-nesting error: ActionMailer created `multipart/related` at the **top level** when it detected inline attachments, which violates RFC 2046 §5.1.3. The correct structure is `multipart/mixed` as root with `multipart/related` nested inside, so that ordinary attachments remain reachable.

- **URL:** https://github.com/rails/rails/issues/2686
- **Date:** opened 2011-08-25; closed with associated PR #26445 (PR number indicates ~2016)
- **Signal:** **Longevity ~5 years** in one of the most-used web frameworks in the world. Affected Thunderbird and Outlook. Cluster density: this is the same defect class as 1.1, in a different language and framework, filed three years earlier.

### 1.3 The same nesting problem, restated from the *receiving* side

Roundcube had to file an issue to stop showing `multipart/related` images as if they were attachments — i.e. even a mature mail *client* has to write compensating logic for how senders structure these trees.

- **URL:** https://github.com/roundcube/roundcubemail/issues/7184 (*"Don't list images attached to multipart/related part as attachments (in HTML mode)"*)
- **URL:** https://github.com/nextcloud/mail/issues/8640 (*"Multipart / Attachment handling overview"* — an issue whose entire purpose is to document the combinatorics)

### 1.4 Cross-ecosystem replication

The same defect class, independently, in four more projects:

| Project | Issue | URL |
|---|---|---|
| mikel/mail (Ruby) | "multipart emails with attachments don't display properly on iOS devices" | https://github.com/mikel/mail/issues/590 |
| PHPMailer (PHP) | "Bug when sending multipart/mixed message 'manually'" | https://github.com/PHPMailer/PHPMailer/issues/2134 |
| Metabase (Clojure/JVM) | "Notifications emails not showing inline images properly in some email clients" | https://github.com/metabase/metabase/issues/56844 |
| Mozilla (C++, client side) | Bug 184869, "nested multipart MIME messages not displayed properly (or at all)" | https://bugzilla.mozilla.org/show_bug.cgi?id=184869 |

**Cross-ecosystem replication across Ruby, PHP, PHP-again, JVM, C++, and Go is the single most persuasive pattern in this corpus.** It rules out "bad library" and points at "hard domain."

### 1.5 The provider layer makes it worse: Gmail's API rewrites your parts

Even if you build the tree correctly, an intermediary may rebuild it. GMass documented Gmail API behavior:

- plain-text-only works;
- **HTML-only fails** — the API adds a plain-text part you did not ask for;
- **if you supply both, the API discards your plain text and regenerates it from the HTML**;
- and the Sent folder shows something different from what the recipient received.

> "This can fool even the most experienced developer, so it's important that you don't rely on what's in your 'Sent Mail' folder as proof of the email that was actually sent."

- **URL:** https://www.gmass.co/blog/gmail-api-html-plain-text-messages/
- **Date:** published 2019-10-17, updated 2021-04-27; author Ajay Goel
- **Signal:** vendor-behavior documentation by a commercial email tooling vendor. Directly relevant to Theme 17 and Theme 20 as well.

### 1.6 "Why is my HTML email showing as plain text" / raw source rendering

I found repeated end-user-facing reports of this class on Microsoft's own Q&A property — *"Outlook shows html code instead of rendering the actual html itself"*, *"Customer's email shows raw html contents"*, *"My Outlook messages aren't being viewed in html"*.

- **URLs:** https://learn.microsoft.com/en-us/answers/questions/5521478/outlook-shows-html-code-instead-of-rendering-the-a ; https://learn.microsoft.com/en-us/answers/questions/4555077/customers-email-shows-raw-html-contents
- **Caveat, stated honestly:** these are *end-user* support threads, not developer complaints, and the root cause in each is not always traced to MIME structure. I am counting them as **weak corroboration** of the symptom's prevalence, not as strong evidence of the developer-facing cause. The strong evidence for the developer-facing cause is 1.1–1.4.

### 1.7 Adjacent: winmail.dat / TNEF

A related and persistent symptom class — attachments arriving as `winmail.dat` — is well documented across Microsoft Q&A and vendor KBs (Slipstick, GCIT, Rocketspark, Syncro). This is Outlook/Exchange emitting TNEF rather than standards MIME.

- **URL:** https://www.slipstick.com/problems/outlook-is-sending-winmail-dat-attachments/
- **Signal:** long-lived vendor KB content; multiple independent hosting/IT vendors maintain pages on it. **However** — this is primarily an Outlook *sending* configuration issue, so it is only tangential to "composing email in code." Marked as context, not core evidence.

---

## Theme 2 — Inline images / CID attachments

**Verdict: RECURRING STRUCTURAL PAIN. Very high cluster density; probably the highest per-library issue count in the corpus.**

**Claim:** CID/inline images are gotten wrong constantly, libraries disagree about whether to emit `Content-Disposition: inline`, and the canonical failure — the image appears as a trailing attachment rather than embedded — is reported over and over across a decade.

### 2.1 SendGrid's Node library did not set `Content-Disposition: inline` when a CID was supplied

> "For some reason the Content-disposition is always set to `attachment` instead of `inline`."

The consequence stated by the reporter is exactly the canonical symptom: images appear at the end of the email rather than embedded in the body.

- **URL:** https://github.com/sendgrid/sendgrid-nodejs/issues/171
- **Date:** opened 2015-06-17; status closed
- **Signal:** reaction/comment counts not retrievable. Reporter: lloydho.

### 2.2 The identical defect, ten years later, in a different product

Chatwoot: *"Inline CID images without Content-Disposition are not rendered as inline attachments."*

- **URL:** https://github.com/chatwoot/chatwoot/issues/11948
- **Signal:** the *same sentence*, essentially, in a modern codebase. This is the definition of recurring structural pain — the knowledge does not transfer.

### 2.3 PHPMailer has an inline-image issue cluster spanning at least eight years

Distinct, independently-filed issues:

| Issue | Title | URL |
|---|---|---|
| #344 | AddEmbeddedImage In Hotmail Outlook.com | https://github.com/PHPMailer/PHPMailer/issues/344 |
| #431 | inline images are not displayed in the massage body only the text show | https://github.com/PHPMailer/PHPMailer/issues/431 |
| #990 | Embedded Image in 5.2.22 | https://github.com/PHPMailer/PHPMailer/issues/990 |
| #1772 | AddEmbeddedImage Problems | https://github.com/PHPMailer/PHPMailer/issues/1772 |
| #1864 | Inline embedded images do not show up in 6.1.1 | https://github.com/PHPMailer/PHPMailer/issues/1864 |
| #2114 | addAttachment & addEmbeddedImage ends in site timeout | https://github.com/PHPMailer/PHPMailer/issues/2114 |
| #2315 | Ical not shown with AddEmbeddedImage or AddAttachment | https://github.com/PHPMailer/PHPMailer/issues/2315 |
| #2344 | (discussion) send mail with PHPMailer e image on the body | https://github.com/PHPMailer/PHPMailer/discussions/2344 |

**Cluster density: 8 distinct threads, one repository, one feature.**

Detail from #1864, which is instructive because the bug is an *encoding* bug leaking into the *CID* — showing how Themes 2, 3 and 4 interlock:

> "the inline image attachments parsed from html source with data-uri stopped showing up in the email client"

and the reporter's diagnosis:

> "there is an additional '=?us-ascii?Q?' in the CID which seems does not belong there."

- **Date:** 2019-10-14. A regression introduced between 6.0.7 and 6.1.1 — i.e. even the library that has fixed this seven times can break it again in a patch release.

### 2.4 Ecosystem response as evidence

Resend shipped "Embed Images using CID" as a headline changelog entry — a modern API vendor treating CID support as a notable feature rather than a given.

- **URL:** https://resend.com/changelog/embed-images-using-cid
- **Signal:** revealed preference. If this were easy, it would not be a changelog headline.

Microsoft maintains dedicated documentation for inline attachments in Azure Communication Services, and legacy MSDN/blog content on "adding inline attachments with CDOSYS and System.Net.Mail" — again, dedicated docs exist because people get it wrong.

- **URL:** https://learn.microsoft.com/en-us/azure/communication-services/concepts/email/email-attachment-inline

### 2.5 Library disagreement is explicit

The Rails issue in 1.2 and the Roundcube issue in 1.3 both turn on whether an inline image should *also* be listed as an attachment. There is no single answer implemented consistently. Nextcloud's #8640 exists specifically to enumerate the disagreement.

---

## Theme 3 — Attachment filename encoding (RFC 2231 vs RFC 2047)

**Verdict: RECURRING STRUCTURAL PAIN, with an unusually clean root cause: the two relevant RFCs are mutually incompatible in practice and major clients each implement a different one.**

**Claim:** Non-ASCII attachment filenames are a genuine standards fork. RFC 2231 (`filename*=`) is the correct standard; RFC 2047 encoded-words in `filename=` is the widely-deployed non-standard practice. Gmail and Outlook have historically sat on opposite sides. There is no encoding that satisfies everyone, and libraries have flip-flopped.

### 3.1 Django: Gmail shows "noname", Zimbra shows percent-encoding

> "When attaching a file with name containing non ASCII symbols, GMail display this attachment as 'noname' and Zimbra 8.0.2 as percent-encoded."

The technical crux, from Django core contributor Simon Charette:

> "GMail ignores RFC2231 header parameters (e.g. `filename*=`) and only accepts RFC2047 ones (`filename=?UTF...`)."

A commenter adds a second axis of divergence: Python 2 and Python 3 encode RFC 2231 differently, with Python 2 adding quotes that cause Gmail to reject the value outright.

- **URL:** https://code.djangoproject.com/ticket/26227
- **Date:** opened 2016-02-16; closed 2018-07-10 as **Invalid**
- **Signal:** affected clients named by reporters: Gmail, Zimbra 8.0.2, K-9 Mail (Android), Outlook, Kmail. **Five clients, four of them behaving differently.** Closed as "invalid" despite multiple users supplying workarounds and asserting the problem persists — which is itself evidence that the problem has no clean fix.

### 3.2 Mozilla Bug 309566 — the canonical, heavily-corroborated case

Thunderbird 1.5 adopted RFC 2231-compliant encoding. Outlook, Outlook Express, Eudora, Yahoo and Hotmail did not support RFC 2231. Result: recipients received attachments renamed `att00XXX.xxx`.

- **URL:** https://bugzilla.mozilla.org/show_bug.cgi?id=309566
- **Date:** opened ~2005; RESOLVED FIXED ~2008
- **Signal — the strongest quantified signal in this theme:** **22 votes, 62 CC'd users, and 42 duplicate bugs filed.** Duplicates spanned Chinese characters, French accents, Swedish letters and "various other international character sets."
- **Quote (original report):** sending "mail with Chinese filename attachment and receive by outlook express, the filename is changed" to `att00XXX.xxx`, with 1.0.6 having worked correctly.
- **Quote (commenter):** "1.0 and 1.5 behave differently," noting "1.5 format not understood by Outlook."
- **Proposed remedies discussed included a literal "quirks mode"** and a UI warning before sending to non-compliant clients — i.e. the maintainers concluded there was no correct encoding, only a policy choice.

### 3.3 The companion Mozilla bug, arguing the opposite direction

Bug 193439: *"RFC 2231 style encoding should be used for filename parameter of attachment (instead of RFC 2047 style)."*

- **URL:** https://bugzilla.mozilla.org/show_bug.cgi?id=193439
- **Signal:** 193439 and 309566 are, in effect, the same project arguing with itself across years about which non-interoperable option to pick. Excellent evidence of intrinsic difficulty.

### 3.4 Go: the library authors document the split explicitly

go-mail/mail #11 cites the IETF position — "Current RFC 2045 grammar restricts parameter values (and hence Content-Disposition filenames) to US-ASCII" — and recommends the split strategy: **RFC 2231 for the `filename` parameter and RFC 2047 for the `name` parameter**, which is what Thunderbird does. Example filename in the report: `今日は世.txt`.

- **URL:** https://github.com/go-mail/mail/issues/11
- **Date:** opened 2017-12-07; **still open** (repository archived)
- **Signal:** the recommended fix is literally "emit both encodings and hope." That is a workaround, not a solution.

### 3.5 Still live in the enterprise world

Microsoft Tech Community: *"The file name of the attachment received in Outlook 2019 is garbled."*
Atlassian plugin vendor KB: *"Email client shows encoded attachment name instead of decoded file name."*

- **URLs:** https://techcommunity.microsoft.com/discussions/microsoft365insider/the-file-name-of-the-attachment-received-in-outlook-2019-is-garbled-/1762750 ; https://thepluginpeople.atlassian.net/wiki/spaces/KB/pages/305758209/Email+client+shows+encoded+attachment+name+instead+of+decoded+file+name
- **Signal:** a commercial plugin vendor maintains a permanent KB article about it. Support-cost evidence.

---

## Theme 4 — Unicode in headers, SMTPUTF8, non-ASCII local parts

**Verdict: RECURRING STRUCTURAL PAIN, and the single best "expert failure" anecdote in the corpus.**

### 4.1 The strongest single piece of evidence in this theme: a deliverability expert bounced 21% of his own newsletter over one curly apostrophe

Al Iverson of Spam Resource sent his newsletter and got **313 bounces, a 21% bounce rate**, across **100 different mail servers** including Mimecast, Proofpoint and Cisco.

> "All were rejected with: '5.6.7: SMTPUTF8 is required, but was not offered by host.'"

Cause: one unencoded curly apostrophe (a smart quote) in the subject line triggered an SMTPUTF8 requirement that most receiving servers do not advertise.

And the line that makes this evidence rather than an anecdote:

> "In theory, I should be on top of this sort of thing, because I've been writing scripts and code to generate email messages since the late 1990s."

- **URL:** https://www.spamresource.com/2025/03/smtputf8-errors-and-bad-encoding-story.html
- **Date:** 2025-03-26; author Al Iverson
- **Signal:** **Expert failure + quantified blast radius (21% / 313 / 100 servers).** A ~30-year email practitioner was caught by an invisible character. This is close to dispositive evidence that header encoding needs to be handled by infrastructure, not by application authors.

### 4.2 Django emits an invalid encoding for non-ASCII addresses today

Django ticket #35714 states that Django currently sends non-ASCII addresses such as `jlópez@example.mx` using

> "an invalid RFC 2047 encoding, which typically results in a bounced message."

The proposed fix requires **three prerequisite changes** (RFC 6532 header support, updated email API handling, EmailValidator modifications) and was initially filed as "Someday/Maybe."

The ticket also carries the crucial deployment datum: as of July 2023, **only ~22% of MX servers advertised SMTPUTF8 support**, so "deployment is not yet widespread."

- **URL:** https://code.djangoproject.com/ticket/35714
- **Date:** opened ~2024; **status: assigned, still open**
- **Signal:** a top-tier web framework knowingly emits invalid encodings for internationalized addresses, and the fix is a multi-part project. The 22% figure explains why: you cannot simply switch to SMTPUTF8, you must negotiate and fall back.

### 4.3 Cross-ecosystem replication

| Project | Report | URL |
|---|---|---|
| Thunderbird | Bug 1563891 — "No support for SMTPUTF8 (non-ASCII characters in the local part, RFC 6531)" | https://bugzilla.mozilla.org/show_bug.cgi?id=1563891 |
| alot (Python MUA) | #1484 — "Emails with non-ASCII subjects are bounced by SMTP server without UTF-8 support" | https://github.com/pazz/alot/issues/1484 |
| CPython | issue20084 — smtplib support for UTF-8 encoded headers (SMTPUTF8) | https://python-bugs-list.python.narkive.com/JdQAiziw/issue20084-smtplib-support-for-utf-8-encoded-headers-smtputf8 |
| django-anymail | PR #448 (SMTPUTF8-related) | https://github.com/anymail/django-anymail/pull/448 |

### 4.4 Header *folding* is a separate, independently-broken sub-problem

gomail produced a 96-character Subject line where RFC 2047 specifies

> "each line of a header field that contains one or more 'encoded-word's is limited to 76 characters."

- **URL:** https://github.com/go-gomail/gomail/issues/53
- **Date:** opened 2016-03-16; closed

And in CPython, folding a Subject that mixes raw UTF-8 with encoded-words raises `UnicodeEncodeError` from `as_bytes()`. The reporter's proposed remedy is telling — they suggest the library should

> "treat the entirety of the header line as malformed and defensively fence it"

- **URL:** https://github.com/python/cpython/issues/143712
- **Date:** opened 2026-01-11 (recent — this is live, not historical)
- **Signal:** the standard library of a major language still has encoded-word folding crashes in 2026.

Mozilla Bug 493544 documents the receiving-side mirror image: "invalid decoding of multiline utf-8 subject header (better to be tolerant with split of byte code at wrong position in RFC 2047 encoding)."
- **URL:** https://bugzilla.mozilla.org/show_bug.cgi?id=493544

---

## Theme 5 — Address parsing, display names, and the "just use a regex" trap

**Verdict: RECURRING STRUCTURAL PAIN, with security consequences. Two CVEs in the Python standard library alone.**

### 5.1 The canonical Hacker News thread — quantified

*"Stop validating email addresses with your complex regex"*

- **URL:** https://news.ycombinator.com/item?id=4486108
- **Date:** 2012-09-06
- **Signal: 184 points, 148 comments.** This is a verified count.

Verbatim developer complaints from the thread:

> "If your service tells me that myname+servicexyz@gmail.com is an invalid address, you have to live without me."

On the standards themselves contradicting each other:

> "RFC 5322 (with errata) believes that \"\"@example.com is invalid...RFC 5321, on the other hand, believes the exact opposite."

On the maintenance failure mode:

> "There's also the problem of 'validation rot' in which validation functions can be correct today, but might not get updated if the data format changes."

A second HN thread on the same topic exists at https://news.ycombinator.com/item?id=5000455, and the regular-expressions.info page on email validation (https://www.regular-expressions.info/email.html) is a long-standing canonical reference *whose existence is itself the evidence* — someone maintains a permanent page explaining why the obvious approach fails.

### 5.2 CVE-2023-27043 — Python's `parseaddr()` returns the display name as the address

`email/_parseaddr.py` caused `parseaddr()` and `getaddresses()` to return the **Real Name portion** in the email-address slot of the returned tuple.

> "This vulnerability enables me to bypass security systems which allow or deny access or actions based on the email address."

- **URL:** https://github.com/python/cpython/issues/102988
- **Date:** opened 2023-03-24
- **CWE:** 1286 (Improper Validation of Syntactic Correctness of Input)
- **Signal:** a CVE against the standard library of the world's most-used scripting language, for *parsing an address*.

### 5.3 CVE-2019-16056 — the same function, four years earlier

`email.utils.parseaddr` "mistakenly parse[s] an email."

- **URL:** https://bugs.python.org/issue34155
- **Signal:** **two CVEs, same module, same class of defect, four years apart.** If address parsing were tractable, this would not happen twice in the same file.

### 5.4 go-mail: address parsing bug causing recipient misrouting *and* ESMTP parameter smuggling

Given the address `"foo@psres.net> ORCPT=admin@admin.com"@test.com`, the parser extracted `psres.net` as the domain instead of `test.com`.

> "This leads to misrouting of email recipients, where the parser extracts and routes to an unintended domain instead of the RFC-compliant target."

Impacts enumerated by the reporter: misdelivery/data leakage to an unintended external domain; filter evasion by hiding recipients inside quoted local-parts; RFC 5321/5322 non-compliance.

**And the library-comparison datum, which is exactly what the brief asked for:**

- Go's standard `net/mail`: **produces the same incorrect result**
- Rust's `email-address-parser`: **correctly identifies `test.com`** in both strict and non-strict modes

- **URL:** https://github.com/wneessen/go-mail/issues/495
- **Date:** opened 2025-09-25
- **Signal:** labelled **confirmed**, **bug**, **high priority**, **fix-needs-review**. This is a live, confirmed, security-relevant parser divergence between two mainstream languages, documented side by side.

### 5.5 Commas in display names — replicated in five projects

The single most common practical trap: a display name containing a comma must be quoted, and libraries repeatedly fail to do it.

| Project | Issue | URL |
|---|---|---|
| Symfony | #39416 "[Mailer] Postmark Transport doesn't escape commas in name of Address" | https://github.com/symfony/symfony/issues/39416 |
| mikel/mail (Ruby) | #1219 "Mail::Address.new parsing failed when string has a comma" | https://github.com/mikel/mail/issues/1219 |
| Nodemailer | #377 "From address / sender name - quotes vs commas" | https://github.com/nodemailer/nodemailer/issues/377 |
| marrow/mailer (Python) | #78 "Comma in Email Address Name" | https://github.com/marrow/mailer/issues/78 |
| StrongGrid (.NET) | #189 "MailAddress.Name must be quoted when containing a comma" | https://github.com/Jericho/StrongGrid/issues/189 |

**Five languages, one comma.** This is textbook recurring structural pain.

### 5.6 Ecosystem response

Dedicated address-parsing libraries exist as standalone projects because the built-ins are insufficient — e.g. `bestpractical/email-address-list` (https://github.com/bestpractical/email-address-list) and `mmucklo/email-parse`, described as "reasonably RFC822 / RFC2822 compliant" (https://github.com/mmucklo/email-parse). Note the hedge in that description: *reasonably*.

---

## Theme 6 — Bcc: leaking, not delivering, envelope vs header confusion

**Verdict: RECURRING STRUCTURAL PAIN. This is arguably the highest-*severity* theme in the corpus, because the failure mode is a privacy breach.**

### 6.1 The best single artifact: Office 365 changed its delivery model and broke Swiftmailer's Bcc strategy

Swiftmailer sent separate SMTP transactions — one for To/Cc and one per Bcc recipient — leaving the `To:` header in place across all of them. Office 365 then started delivering based on **headers** rather than only the RCPT TO envelope:

> "when Swiftmailer hands off a message RCPT TO: Person A which contains a header To: Person B, Microsoft will deliver the message to both Person A and Person B."

Result: To: recipients received multiple copies. The reporter's proposed fix is precisely the envelope/header separation: strip the Bcc header, put Bcc recipients into the RCPT TO envelope with everyone else. They note that zend-mail already did this and that switching libraries resolved it.

- **URL:** https://github.com/swiftmailer/swiftmailer/issues/1132
- **Date:** opened 2018-09-21; affected Swiftmailer 5.4.12 and 6.1.3
- **Signal:** this is the envelope-vs-header distinction causing a real, reproducible, production delivery bug at a major provider — **and two libraries disagreeing about the right strategy.** Exactly the "libraries disagreeing" evidence the brief asked for.

### 6.2 A Bcc header that leaks because the API is misleading

jordan-wright/email (Go): `Email.Headers.Add("Bcc", ...)` does **not** bcc anyone — it adds a **visible** Bcc header. The reporter notes the asymmetry that makes this a trap: `Headers.Add("To", ...)` *does* override `Email.To`, so the API teaches you a rule that then fails silently for Bcc.

- **URL:** https://github.com/jordan-wright/email/issues/134
- **Date:** opened 2020-12-16; **status: open**
- **Signal:** the issue title is itself the complaint — *"Email.Headers.Add("Bcc"…) does not do what one might think"*. Still open. This is a live privacy footgun.

### 6.3 The opposite failure: Bcc silently dropped

mikel/mail: `Mail.new(subject:…, bcc: ["bcc@example.com"]).encoded` produces output with **no Bcc field at all**.

> "Mail is sent without BCC within Rails. Round tripping the BCC field is not possible anymore, too."

Demonstrated concretely: `sent_mail.bcc` returns `["bcc@example.com"]`, but `Mail.new(sent_mail.encoded).bcc` returns `nil`.

- **URL:** https://github.com/mikel/mail/issues/1138
- **Date:** opened 2017-08-08; Rails 5.0.5 / Mail 2.7.0.rc1
- **Signal:** the two failure modes — **leak** (6.2) and **drop** (6.3) — are both present in the ecosystem simultaneously. A developer cannot reason from first principles about which their library does.

### 6.4 PHPMailer's Bcc/undisclosed-recipients cluster

`isMail()` with Bcc-only recipients emitted **two** `To: undisclosed-recipients:;` headers, causing hard rejection:

> `"550 Messages should have one or no To headers, not 2."`

The same code path under `isSMTP()` emitted one header and worked. **Transport-dependent header generation** — the developer's message changes shape depending on which backend is selected.

- **URL:** https://github.com/PHPMailer/PHPMailer/issues/2128
- **Date:** opened 2020-09-02; closed

Cluster: #1656 (*Duplicate "To: undisclosed-recipients"*), #201 (*Undisclosed recipients won't work with mail()*), #558 (*BCCs Only*), #1311 (*How to use undisclosed-recipients?*).
**Five threads, one repository, one concept.**

### 6.5 Further replication

- msmtp #29: *"no recipients found" when no To but BCC in headers* — https://github.com/marlam/msmtp/issues/29
- TYPO3 Forge #92354: *Documentation: Bcc field gets removed* — https://forge.typo3.org/issues/92354
- php-mime-mail-parser #57: *BCC parsing failure* — https://github.com/php-mime-mail-parser/php-mime-mail-parser/issues/57
- k-9 mail #1938: *BCC not working as expected* — https://github.com/thundernest/k-9/issues/1938

---

## Theme 7 — Envelope sender vs From; Return-Path; SPF

**Verdict: RECURRING PAIN, but more *documentation/onboarding* pain than library-defect pain. Moderate-to-strong.**

### 7.1 The clearest library-defect instance: PHPMailer's `$Sender` silently does nothing in `mail()` mode

> "$Sender field works only in SMTP or sendmail mode, why? Google returns bad result in DMARC."

The reporter demonstrates that calling PHP's `mail()` directly with the fifth parameter — `mail($to, $subject, $body, $headers, "-f $sender")` — produces passing SPF and DMARC, proving the capability exists in PHP but is absent from PHPMailer's `mail()` transport.

- **URL:** https://github.com/PHPMailer/PHPMailer/issues/1700
- **Date:** opened 2019-04-01; closed
- **Signal:** the same "transport-dependent behavior" pattern as 6.4. The property exists on the object; whether it does anything depends on an unrelated setting.

### 7.2 Same class, different framework

Joomla #46419: *"[5.4] Inconsistent envelope from in MailerFactory vs Mail class"* — two code paths within one CMS disagreeing about the envelope sender.
- **URL:** https://github.com/joomla/joomla-cms/issues/46419

Drupal #131737: *"Ensure that the Return-Path is set when sending mail on both Windows and non-Windows systems."* — platform-dependent envelope handling.
- **URL:** https://www.drupal.org/project/drupal/issues/131737

zone-eu/zone-mta #354 — https://github.com/zone-eu/zone-mta/issues/354

### 7.3 The documentation-pressure signal

A large body of vendor documentation exists purely to explain the envelope/header distinction to developers and marketers: Glockapps ("How does Return-Path apply to SPF and DMARC?"), trustyourinbox ("Envelope-from vs header-from: the two sender addresses"), DMARCPal ("Return-Path vs From: why SPF can pass while DMARC fails"), plus dedicated KB articles from Zoho, Oracle NetSuite, Acelle and Mailgraf on how to set a custom return path.

- **URLs:** https://trustyourinbox.com/kb/protocols/envelope-from-vs-header-from ; https://dmarcpal.com/learn/return-path-vs-from-spf-pass-dmarc-fail-bounce-domain-alignment ; https://glockapps.com/help/art/return-path-spf-dmarc/
- **Signal:** **at least eight independent vendors maintain explainer content on one conceptual distinction.** That is a strong indicator of a persistent conceptual gap. It is, however, weaker evidence of *library* pain than Themes 1–6 — hence the "moderate-to-strong" verdict.

**Honest note:** I did *not* find a high-signal "how do I set the envelope sender" developer thread with verifiable engagement metrics, largely because that question's natural home is Stack Overflow, which was blocked. Treat 7.3 as inferential.

---

## Theme 8 — Partial recipient acceptance

**Verdict: RECURRING STRUCTURAL PAIN — and notably, the *API designs themselves* are the evidence.**

**Claim:** SMTP is per-recipient at the RCPT TO stage but per-message at DATA. Every major library has had to invent a bespoke representation for "some recipients were accepted and some were not," they all chose differently, and developers routinely mis-handle all of them.

### 8.1 The API surface is the evidence

| Ecosystem | Mechanism | Shape |
|---|---|---|
| Python `smtplib` | `SMTPRecipientsRefused` exception + `send_message` returns a dict of refused recipients | **Exception on total failure, silent dict on partial** |
| Jakarta/JavaMail | `SendFailedException` with `getValidSentAddresses()`, `getValidUnsentAddresses()`, `getInvalidAddresses()`, gated on the `mail.smtp.sendpartial` property | **Three-way split, behavior controlled by a string property** |
| Nodemailer | `info.accepted[]` / `info.rejected[]` / `info.pending[]` | **Arrays on the success object** |
| .NET `System.Net.Mail` | `SmtpFailedRecipientsException.InnerExceptions` | **Exception containing a collection of exceptions** |
| MailKit | `SmtpCommandException` with an `ErrorCode` enum and a single `Mailbox` property | **One exception, one mailbox** |

- **URLs:** https://javaee.github.io/javamail/docs/api/javax/mail/SendFailedException.html ; https://learn.microsoft.com/en-us/dotnet/api/system.net.mail.smtpfailedrecipientsexception.innerexceptions ; https://mimekit.net/docs/html/T_MailKit_Net_Smtp_SmtpCommandException.htm
- **Signal:** **five ecosystems, five incompatible models.** No two agree on whether partial failure is an exception, a return value, or a configuration-gated behavior.

### 8.2 MailKit: "If there are more emails incorrect? Where can I find this information?"

The reporter notes that `SmtpCommandException.Mailbox` only carries information

> "when the ErrorCode value is either SenderNotAccepted or RecipientNotAccepted"

— i.e. a single address. His question is the whole theme in one line:

> "If there are more emails incorrect? Where can I find this information?"

- **URL:** https://github.com/jstedfast/MailKit/issues/185
- **Date:** opened 2015-05-12; **closed as Invalid**
- **Signal:** the "invalid" resolution is itself informative — the maintainer treated the limitation as inherent to the protocol model rather than a library defect. The developer's need was real; the library had no place to put the answer.

### 8.3 Nodemailer: bad addresses reported as *accepted*

> "when there is a wrong email address the transporter.sendMail() info doesn't return on rejected but as accepted"

- **URL:** https://github.com/nodemailer/nodemailer/issues/1042
- **Date:** opened 2019-07-25; reporter yonjuukyuu; closed
- **Signal:** the reporter attached a screenshot comparing valid and invalid addresses both landing in `accepted`. Directly falsifies the mental model the API's own field names create.

Related, same repository/ecosystem:
- #948 *sendMail via SES not returning info.accepted* — https://github.com/nodemailer/nodemailer/issues/948
- #1555 *Can't send mail - all recipients were rejected* — https://github.com/nodemailer/nodemailer/issues/1555
- #386, #697, #1089 (all "all recipients were rejected" variants)
- nodemailer-mandrill-transport #5 *"Returns status for first recipient only"* — https://github.com/RebelMail/nodemailer-mandrill-transport/issues/5 — a **transport adapter that silently collapses N recipient statuses into 1.**

### 8.4 The `sendpartial` trap

Jakarta Mail's default is all-or-nothing: if any recipient is invalid, `SendFailedException` is thrown and **no** mail is sent. Setting `mail.smtp.sendpartial=true` changes this to send to valid recipients and *still* throw. So the exception means different things depending on a property set elsewhere in configuration.

- **URL:** https://javaee.github.io/javamail/docs/api/javax/mail/SendFailedException.html
- **Signal:** documented behavior, not a bug — which makes it *worse* as a developer-experience matter, because there is nothing to fix.

---

## Theme 9 — Duplicate emails from retries and timeouts

**Verdict: RECURRING STRUCTURAL PAIN, with a clean and well-understood mechanism. Real reports found across four independent stacks.**

**Claim:** SMTP has no idempotency mechanism. If the connection drops after DATA is transmitted but before the `250` is read, the sender cannot know whether the message was delivered. Retry logic then duplicates it. This is reported repeatedly, with protocol logs.

### 9.1 The best-documented case: MailKit #1875, with protocol logs

The reporter batches up to 50 emails per SMTP connection. With larger messages (200K–400K with attachments), Postfix returns no response, MailKit throws:

> "A connection attempt failed because the connected party did not properly respond after a period of time, or established connection failed because connected host has failed to respond."

**The email was actually sent.** The retry logic treats it as failed and resends. The protocol logs show three identical transmissions; the first two lack the expected `250 2.0.0 Ok` before the connection times out; the third succeeds.

- **URL:** https://github.com/jstedfast/MailKit/issues/1875
- **Date:** opened 2025-01-28; reporter jovball; closed; labelled `need-info`
- **Signal:** **protocol-log-level evidence of the exact ambiguity window.** This is the cleanest possible demonstration that "did it send?" is unanswerable at the SMTP layer.

### 9.2 GitLab shipped a version that sent every email four times

> "after updating to 15.10.2 from 15.9.3 we have an issue with sending emails multiple times (4 times) every time"

Sidekiq logs show `Net::ReadTimeout with #<Socket:(closed)>`, `"retry":3`, `"retry_count":2` — the mail delivery job timing out after the message was already handed off, then being retried.

- **URL:** https://gitlab.com/gitlab-org/gitlab/-/issues/406769
- **Date:** 2023-04-12
- **Signal:** a major commercial product, in a released version, quadrupling every outbound email. Blast radius is large and the mechanism is exactly 9.1's.

### 9.3 Sidekiq: the maintainer names the guarantee

> "even though Sidekiq considers this a failed job, the email does get sent successfully. The end result is that I keep getting the same email over and over because Sidekiq thinks the job has failed."

and the reporter's own framing of the puzzle:

> "I'm curious as to why emails/SMS are successfully sent if the Sidekiq job failed."

Mike Perham's response identifies this as Sidekiq's **at-least-once delivery guarantee** — jobs may execute before failure is recorded.

- **URL:** https://github.com/sidekiq/sidekiq/issues/3613
- **Date:** opened 2017-09-22; reporter monfresh; closed
- **Signal:** the collision between at-least-once job queues and non-idempotent side effects is *named* by the maintainer. Any system that puts email behind a job queue inherits this.

### 9.4 The oldest instance found — 2012

emailjs #32: *"Duplicate emails sent and timeout"*

> "I received two emails on my gmail account, the second coming in 2 minutes after the first has arrived."

with the client timing out "after additional 2 minutes, making a total of 4 after sending the first email" — despite the callback returning a null error and a complete message object.

- **URL:** https://github.com/eleith/emailjs/issues/32
- **Date:** 2012-06-08
- **Signal:** **the callback said success.** Fourteen years of the same defect (2012 → 2025) across Node, Ruby, .NET.

### 9.5 Further replication

| Project | Issue | URL |
|---|---|---|
| gophish | #1073 "Duplicate Emails Being Sent" | https://github.com/gophish/gophish/issues/1073 |
| sendgrid-php | #557 "Duplicate emails: 2 emails send for each 1 send" | https://github.com/sendgrid/sendgrid-php/issues/557 |
| Mautic | #12315 "Mautic queued emails sent twice to Amazon SES" | https://github.com/mautic/mautic/issues/12315 |
| nodemailer/smtp-server | #160 "Receive duplicate emails from outlook.com" | https://github.com/nodemailer/smtp-server/issues/160 |
| Mailspring | #1086 "Sending multiple / duplicates of the same email?" | https://github.com/Foundry376/Mailspring/issues/1086 |

**Nine independent reports across seven projects and five languages, spanning 2012–2025.**

---

## Theme 10 — SMTP response interpretation: 4xx vs 5xx, enhanced status codes, greylisting

**Verdict: MODERATE. Real, but the evidence is more "vendor explainer content" than "developer complaint," and I want to be careful not to overstate it.**

### 10.1 What the libraries actually give you

Nodemailer's error reference documents the model:

- `code`: **a string** such as `ECONNECTION` or `EAUTH` — 20 documented codes across Connection, TLS/Security, Authentication, Envelope, Message, Stream, Protocol, Pool, Configuration, Proxy, Content-access and Transport-specific categories
- `response`: "The raw response string from the SMTP server, if available"
- `responseCode`: "The numeric SMTP response code from the server (such as `535` for authentication failure)"

And the retry semantics, verbatim:

> 4xx: "These indicate temporary failures. The operation may succeed if retried later."
> 5xx: "These indicate permanent failures. The operation will not succeed without changes."

- **URL:** https://nodemailer.com/errors
- **Signal:** note the phrase **"if available"** on `response`. The developer cannot rely on the SMTP response being present, so retry logic must handle a code-less error. This is a real and concrete design problem, documented by the library itself.

### 10.2 The API layer breaks the model entirely: `202 Accepted` that sends nothing

> "202 response with no body from sendgrid server. However, there is no email being sent to any mailbox I have tested."

- **URL:** https://github.com/sendgrid/sendgrid-go/issues/106
- **Date:** opened 2017-03-03; labelled "status: help wanted", "type: support"; closed

Replicated: sendgrid-php #679 *"Response code 202 but not getting any mail"* (https://github.com/sendgrid/sendgrid-php/issues/679); sendgrid/docs #5034 *"V3 mail/send not showing proper 202 response"* (https://github.com/sendgrid/docs/issues/5034). SendGrid maintains a **dedicated support article** titled *"SendGrid API Returns '202 Accepted' Response but doesn't Send Email"* (https://support.sendgrid.com/hc/en-us/articles/37945843123995-SendGrid-API-Returns-202-Accepted-Response-but-doesn-t-Send-Email).

- **Signal:** three GitHub issues plus a first-party support article on the semantics of one status code. The pain is real: HTTP `202` and SMTP `250` both mean "I have taken custody," and developers read both as "delivered."

### 10.3 Greylisting

RFC 6647 (*Email Greylisting: An Applicability Statement for SMTP*) exists precisely because greylisting is a deliberate, standards-blessed 4xx that must not be treated as an error.

- **URL:** https://datatracker.ietf.org/doc/html/rfc6647
- **Corroboration:** Symfony #45586 *"[Mailer] Expected response code '250' but got code '451'"* (https://github.com/symfony/symfony/issues/45586) is a developer encountering a 4xx and filing it as a bug — the exact confusion.

**Honest note:** a large fraction of the search results for this theme were SEO-driven vendor blog posts ("Every SMTP 4xx Deferral Code Explained"). I have not cited those as pain evidence; their existence is weak inferential signal at best. The verifiable developer-facing evidence here is 10.1, 10.2 and the Symfony issue.

---

## Theme 11 — Connection loss, hangs, timeouts

**Verdict: RECURRING STRUCTURAL PAIN. This is the highest-volume theme by raw issue count.**

### 11.1 Nodemailer has a genuine "connection timeout issue flood"

Distinct issues in the nodemailer/nodemailer repository alone:

| Issue | Title | Date |
|---|---|---|
| #435 | "Connection closed unexpectedly" in nodemailer v0.7.1 sending from gmail to yahoo | — |
| #438 | connection times out | — |
| #656 | Problem when send masive mails [Error: Connection timeout] code: 'ETIMEDOUT', command: 'CONN' | — |
| #746 | Nodemailer hangs when sending an email | 2017-03-14 |
| #1122 | nodemailer send error: connection timeout | 2020-04-02 |
| #1225 | Pool timeout on send | 2021-01-07 |
| #1513 | Google email sending says timeout after long duration loading | — |
| #1531 | Connection Timeout (Only in Production) | — |
| #1610 | Error while send email Error: Connection closed unexpectedly with smtp | 2024-01-05 |
| #1736 | Connection Timeout Issue (only on certain domains) | — |

**Ten distinct issues, one repository, one symptom, spanning 2015–2024.** Plus downstream repositories filing the same thing against their own trackers: strapi #20379 (*"Nodemailer provider throws a Connection timeout"*, https://github.com/strapi/strapi/issues/20379), outline discussion #7256, directus discussion #16857, nodemailer-sendgrid-transport #30, plus the Meteor forum, Node-RED forum and a multi-page Zoho community thread.

### 11.2 The most diagnostic single quote — silence, not failure

nodemailer #746, after the reporter's SMTP server certificates were renewed:

> "I do not get any kind of errors or timeouts, which is concerning me."

- **URL:** https://github.com/nodemailer/nodemailer/issues/746
- **Date:** 2017-03-14; reporter Nepoxx; closed
- **Signal:** the *absence* of a timeout is the complaint. This is the purest statement of the "hangs forever" pain.

### 11.3 nodemailer #1610 — a five-minute idle death, closed "not planned"

Handshake completes; custom auth executes; connection terminates ~5 minutes later with `ECONNECTION` / "Connection closed unexpectedly."

- **URL:** https://github.com/nodemailer/nodemailer/issues/1610
- **Date:** 2024-01-05; nodemailer 6.9.7, port 25, IP-based auth
- **Status: Closed as not planned**
- **Signal:** the 5-minute figure is the classic NAT/load-balancer idle-connection timeout. This is precisely the "keepalive/idle-connection problems behind NAT/load balancers" sub-claim in the brief, with a timestamp and a version number. The "not planned" close is a signal in its own right about where maintainers think this belongs.

### 11.4 Python: `smtplib` blocking forever is severe enough to have a static-analysis rule

The Precli static analyzer ships a dedicated rule, **`smtplib-no-timeout`**, flagging `smtplib.SMTP()` constructed without a timeout.

- **URL:** https://precli.readthedocs.io/0.7.10/rules/python/stdlib/smtplib-no-timeout/
- **Signal:** **a linter rule exists for this specific default.** AWS's CodeGuru detector library carries an equivalent "Socket connection timeout" detector (https://docs.aws.amazon.com/amazonq/detector-library/python/socket-connection-timeout). Two independent static-analysis vendors decided this default was dangerous enough to encode. That is strong, non-anecdotal evidence.

Corroborating CPython tracker items:
- issue1098618 — *socket.setdefaulttimeout() breaks smtplib.starttls()* — https://bugs.python.org/issue1098618
- issue20903 — *smtplib.SMTP raises socket.timeout* — https://bugs.python.org/issue20903
- cpython #86922 — *smtplib.LMTP.connect() raises TypeError if `timeout` is not specified* — https://github.com/python/cpython/issues/86922

### 11.5 Timeouts that don't mean what they say

MailKit #798: a `CancellationToken` set to 4 seconds did not cancel; the operation ran ~42 seconds.

> "I would expect that after around 4,000ms the operation is canceled" — instead, "FAIL 42,068ms" with an `OperationCanceledException`.

Worse, the exception was **not** raised by the token — it was an underlying socket timeout wrapped as `OperationCanceledException`, so without the token the true `SocketException` surfaced but with the token it was masked.

- **URL:** https://github.com/jstedfast/MailKit/issues/798
- **Date:** 2018-12-29; reporter SirRufo; labelled `bug`; closed
- **Signal:** timeout *and* cancellation *and* error-taxonomy pain in a single report. Cross-references Themes 15 and 16.

---

## Theme 12 — Connection pooling and concurrency

**Verdict: MODERATE-TO-STRONG. Real, well-attested on the provider side; slightly thinner on the library side than Theme 11.**

### 12.1 Pool exhaustion in serverless — a clean report

> "when I move it to a cloud function in GCP, it only works if the messages array has ONE element. As soon as I add any more to it I will get a timeout error"

Configuration: `maxConnections: 10`, `maxMessages: 10`, TLS on 587, `socketTimeout: 10000`. Errors: "Timeout" and "Pool Error for #2: Timeout".

- **URL:** https://github.com/nodemailer/nodemailer/issues/1225
- **Date:** opened 2021-01-07; reporter obia75
- **Signal:** works locally, fails in the cloud function — the classic concurrency/pool-lifetime mismatch in serverless. Comment count not retrievable.

Companion: nodemailer #656, *"Problem when send masive mails"* with `ETIMEDOUT` on `CONN` — https://github.com/nodemailer/nodemailer/issues/656

### 12.2 Provider-side concurrency caps are a documented, first-party reality

- **AWS SES:** AWS maintains a first-party engineering blog post titled *"How to handle a 'Throttling – Maximum sending rate exceeded' error"* (https://aws.amazon.com/blogs/messaging-and-targeting/how-to-handle-a-throttling-maximum-sending-rate-exceeded-error/) plus a re:Post knowledge-center article on the same error (https://repost.aws/knowledge-center/ses-sending-rate-quota-exceeded), and a "SES Account blocked/stuck in Throttling state" thread (https://repost.aws/questions/QU-GqArutGTMWCvNggRGdSYg/ses-account-blocked-stuck-in-throttling-state).
- **Laracasts** has a community thread *"Maximum sending rate exceeded when sending emails"* — https://laracasts.com/discuss/channels/laravel/maximum-sending-rate-exceeded-when-sending-emails
- **4.7.0 "Too many concurrent connections"** is a documented bounce class — https://www.suped.com/learn/email-deliverability/what-causes-the-bounce-code-470-too-many-concurrent-connections-and-how-can-it-be-resolved
- A DEV Community write-up exists specifically on *"SMTP nodemailer too many connections"* — https://dev.to/codarbind/smtp-nodemailer-too-many-connections-2b7a

- **Signal:** AWS writing a first-party blog post about a single error string is meaningful support-cost evidence. Every provider has a different cap, expressed in a different unit (per-second rate, per-day quota, concurrent connections), and the application must implement its own token bucket.

**Honest note:** I did not find a large GitHub issue cluster specifically about pool exhaustion comparable to Theme 11's timeout flood. Theme 12 is real but is better characterized as "provider rate limits leak into application code" than "libraries have broken pools."

---

## Theme 13 — Provider quirks

**Verdict: RECURRING STRUCTURAL PAIN, with the distinguishing feature that the pain arrives on a *schedule* — providers deprecate auth mechanisms and every integration breaks at once.**

### 13.1 Gmail: the "less secure apps" removal, twice

Google removed "less secure app" access starting **2022-05-30**, with further enforcement deadlines through **2024** (variously reported as 2024-06-15 and 2024-09-30 for different account classes). The result was a wave of broken SMTP integrations authenticating with a plain account password.

Evidence of the breakage wave:
- Microsoft Q&A thread: *"Send Email to smtp.gmail.com from C# after 5/30/2022"* — https://learn.microsoft.com/en-us/answers/a/833954 (a .NET developer forum thread named after the Google cutover date)
- A widely-referenced gist: *"Gmail issue: 535 5.7.8 Username and Password not accepted"* — https://gist.github.com/darwin/ee9e7855882b6f6b450fe45e9a5aa0b0
- University IT notice (U. Michigan): *"Less secure apps access is going away beginning June 15, 2024"* — https://its.umich.edu/node/662622
- WordPress plugin vendors published migration guides: wpmailsmtp (https://wpmailsmtp.com/gmail-less-secure-apps/), Post SMTP (https://postmansmtp.com/gmail-is-disabling-less-secure-apps-feature-soon/)
- PKP (academic publishing platform) community forum: *"GMail SMTP App Password Not Working"* — https://forum.pkp.sfu.ca/t/gmail-smtp-app-password-not-working/95445

- **Signal:** plugin vendors, universities and multiple platform communities all publishing coordinated guidance around fixed dates. This is a synchronized ecosystem-wide breakage event, not scattered confusion.

### 13.2 Office 365 / Exchange Online basic auth deprecation → OAuth2

Microsoft's own deprecation documentation (https://learn.microsoft.com/en-us/exchange/clients-and-mobile-in-exchange-online/deprecation-of-basic-authentication-exchange-online) plus a dedicated how-to for OAuth on legacy protocols (https://learn.microsoft.com/en-us/exchange/client-developer/legacy-protocols/how-to-authenticate-an-imap-pop-smtp-application-by-using-oauth).

Evidence of the developer pain:
- Microsoft Q&A: *"Error authenticating with SMTP Microsoft 365 - Oauth2"* — **note the URL carries `?page=2`**, indicating a multi-page thread — https://learn.microsoft.com/en-us/answers/questions/971280/error-authenticating-with-smtp-microsoft-365-oauth?page=2
- Microsoft Q&A: *"smtp email through office 365 in 2022"* — https://learn.microsoft.com/answers/questions/849356/smtp-email-through-office-365-in-2022.html
- Microsoft Q&A: *"Is the SMTP OAuth protocol to be deprecated? It is a 'Legacy Protocol'"* — https://learn.microsoft.com/en-us/answers/questions/4666331/is-the-smtp-oauth-protocol-to-be-deprecated-it-is — **developers are now uncertain whether the replacement is itself being deprecated.**
- Third-party troubleshooting write-up: *"Office 365 XOAUTH2 IMAP/SMTP Authentication Fails: Troubleshooting Authorization Code Flow & Scope Issues"* — https://www.javathinking.com/blog/office-365-xoauth2-for-imap-and-smtp-authentication-fails/
- Ongoing: *"Microsoft's Modern Authentication Enforcement in 2026"* — https://www.getmailbird.com/microsoft-modern-authentication-enforcement-email-guide/

- **Signal:** the fourth bullet is the most interesting. Developers who migrated to OAuth2 now cannot tell whether SMTP-with-OAuth is itself deprecated. **Sustained ambiguity from the provider, four years running.**

### 13.3 Port 25 blocking by cloud providers

- AWS re:Post: *"SMTP (port 25) outgoing connections blocked"* — https://repost.aws/questions/QUhOiYfU2ESzyjHNFLdih5lQ/smtp-port-25-outgoing-connections-blocked
- AWS knowledge center: *"Remove port 25 restrictions for instances and functions"* — https://repost.aws/knowledge-center/ec2-port-25-throttle
- Azure: *"Troubleshoot Outbound SMTP Connectivity in Azure"* — https://learn.microsoft.com/en-us/troubleshoot/azure/virtual-network/troubleshoot-outbound-smtp-connectivity
- Nylas developer docs: *"Why SMTP ports 25 & 587 are blocked"* — https://developer.nylas.com/docs/cookbook/email/smtp-ports-blocked/
- Microsoft Q&A: *"Cannot send email (SMTP/Port 25)"* — https://learn.microsoft.com/en-us/answers/questions/2283594/cannot-send-email-(smtp-port-25)

- **Signal:** all three hyperscalers maintain first-party documentation about their own outbound-SMTP restrictions. This is a guaranteed first-deployment failure for anyone moving working local code to a cloud VM.

### 13.4 SES sandbox and quotas

Covered under 12.2. The sandbox (verified-recipients-only until a support ticket is approved) plus per-second rate and per-day quota, each surfacing as a distinct error, is documented in the SES developer guide (https://github.com/awsdocs/amazon-ses-developer-guide/blob/master/doc-source/manage-sending-quotas-errors.md).

---

## Theme 14 — TLS/auth: certificate validation, `rejectUnauthorized: false`, port confusion

**Verdict: RECURRING STRUCTURAL PAIN, and the "disable verification" culture is directly observable.**

### 14.1 The `rejectUnauthorized: false` culture, observed

The search surface for `nodemailer "rejectUnauthorized: false" self-signed certificate` returns, almost exclusively, **instructions for how to turn certificate validation off**:

- Directus discussion #16857, *"SMTP - Self-signed Certificate in Certificate Chain"* — https://github.com/directus/directus/discussions/16857
- A DEV Community tutorial, *"How to send Email with NodeJS in 2022"*, which includes the flag — https://dev.to/vkassingh/how-to-send-email-with-nodejs-in-2022-1dd0
- A blog post whose title is the fix: *"How to Fix 'Self Signed Certificate in Certificate Chain' Error in Node.js with Express & Nodemailer"* — https://www.codegenes.net/blog/error-self-signed-certificate-in-certificate-chain-nodejs-nodemailer-express/
- A Zoho community thread on the same error that runs to **at least 30 pages** — https://help.zoho.com/portal/en/community/topic/error-self-signed-certificate-in-certificate-chain-node-js-mail-sender?page=30

- **Signal:** the Zoho thread's page count (30+) is a verifiable volume indicator. The dominant published remedy is to disable verification. This is exactly the "culture" the brief hypothesized, and it is visible in the shape of the search results themselves.

### 14.2 STARTTLS vs implicit TLS port confusion

Nodemailer #1582: *"ssl3_get_record:wrong version number but connection works using openssl"* — the signature error of pointing an implicit-TLS client at a STARTTLS port (or vice versa).

- **URL:** https://github.com/nodemailer/nodemailer/issues/1582
- **Corroboration:** a commercial error-solutions catalog maintains a page for this exact string (https://www.courier.com/error-solutions/nodemailer-ssl-3-get-record-wrong-version-number) and another for *"SMTP Error on Port 465"* (https://www.courier.com/error-solutions/smtp-error-port-465). An Appwrite support thread is titled *"[SOLVED] SSL error when sending email with nodemailer"* (https://appwrite.io/threads/1197150984984604723).

The root design issue: Nodemailer's `secure` boolean means "use implicit TLS from the start" — true for 465, false for 587 *even though 587 will still be encrypted via STARTTLS*. The naming invites exactly the wrong inference.

- **URL (docs):** https://nodemailer.com/smtp
- **Signal:** a boolean named `secure` that must be `false` on a secure connection is a documented API footgun. The volume of "wrong version number" content is downstream of it.

### 14.3 The four-port problem

Ports 25 (relay, widely blocked), 465 (implicit TLS, once deprecated then re-blessed by RFC 8314), 587 (submission with STARTTLS), and 2525 (unofficial fallback used by ESPs to dodge port blocking) all coexist. Vendor explainer content on choosing among them is abundant (e.g. https://mysmtp.com/blog/2026/04/28/what-is-the-best-smtp-port-to-use-for-sending-emails-ports-25-465-587-and-2525-explained/).

---

## Theme 15 — Cancellation of an in-flight send

**Verdict: REAL BUT NARROW. Good evidence in the .NET ecosystem specifically; thin elsewhere. I am explicitly not inflating this.**

### 15.1 .NET shipped `SendMailAsync` without cancellation and took three years to fix it

Proposal: add `CancellationToken` overloads to `SmtpClient.SendMailAsync`. The pre-existing situation was that `SendMailAsync` wrapped the older `SendAsync`, which *did* support cancellation via `SendAsyncCancel`, so

> "people who want cancellation currently need to add a using statement"

with manual registration of a cancellation callback — a workaround the proposer flagged as fragile because implementation changes could break it.

- **URL:** https://github.com/dotnet/runtime/issues/23756
- **Date:** opened **2017-10-06**; labelled `api-approved`; milestone **5.0.0** (shipped November 2020)
- **Signal:** **~3 years from filing to shipping** for a cancellation overload on the standard library's mail client. Community workaround gist: https://gist.github.com/mattbenic/400e3c039ab8ea3e33aa

### 15.2 Where cancellation exists, it can be wrong

MailKit #798 (detailed at 11.5): a 4-second `CancellationToken` produced a 42-second operation, and the resulting `OperationCanceledException` was a *mislabelled socket timeout*.

- **URL:** https://github.com/jstedfast/MailKit/issues/798
- **Signal:** the presence of a `CancellationToken` parameter does not mean cancellation works. Labelled `bug`; closed.

### 15.3 Async/await mismatch

FluentEmail #154: *"An asynchronous call is already in progress"* — https://github.com/lukencode/FluentEmail/issues/154 — the classic symptom of `SmtpClient`'s single-outstanding-operation model colliding with modern async usage.

**Honest assessment:** outside .NET, I found no substantial body of complaints about the inability to cancel an in-flight send. In Node, `smtplib`, and Ruby, developers appear simply not to attempt it. This may mean the pain is latent rather than absent — but I have no evidence for that, and I am not going to assert it. **Rank this theme low on recurrence.**

---

## Theme 16 — Error taxonomy: untyped errors, string matching, losing the SMTP code

**Verdict: MODERATE. The evidence here is mostly *structural* (what the APIs look like) rather than *testimonial*, and I want to be explicit about that.**

### 16.1 The APIs themselves are the evidence

**Nodemailer** (https://nodemailer.com/errors): the discriminator is `code`, **a string** — `ECONNECTION`, `EAUTH`, `ETIMEDOUT`, `EDNS`, `ESOCKET`, `ETLS`, `EREQUIRETLS`, `ENOAUTH`, `EOAUTH2`, and eleven more across nine categories. There is no error *class* hierarchy to catch selectively; you compare strings. The SMTP numeric code is on a separate field, `responseCode`, and the raw text on `response` — documented as present only **"if available."**

So the developer writing retry logic must:
1. check `err.responseCode` exists,
2. bucket it into 4xx/5xx themselves,
3. and separately string-match `err.code` for transport-level failures that have no SMTP code at all.

**MailKit** (https://mimekit.net/docs/html/T_MailKit_Net_Smtp_SmtpCommandException.htm): `SmtpCommandException` carries an `ErrorCode` enum and a `Mailbox` property — but as issue #185 established (8.2), `Mailbox` is populated only "when the ErrorCode value is either SenderNotAccepted or RecipientNotAccepted," and holds exactly one address.

**Python `smtplib`**: a family of exception types (`SMTPRecipientsRefused`, `SMTPSenderRefused`, `SMTPDataError`, `SMTPConnectError`, `SMTPServerDisconnected`, `SMTPAuthenticationError`) — the *best*-typed of the group — but `send_message` returns refused recipients as a plain dict on success, so partial failure escapes the exception hierarchy entirely.

- **Signal:** three mainstream libraries, three incompatible error models, none of which lets a caller answer "is this retryable?" without provider-specific knowledge.

### 16.2 Testimonial evidence found

- MailKit #798 (11.5/15.2): a `SocketException` **wrapped** as `OperationCanceledException`, destroying the caller's ability to distinguish "user cancelled" from "network died." This is loss of error identity, concretely demonstrated.
- sendgrid-php #900: *"Fatal error: Uncaught SendGrid\Mail\TypeException"* — https://github.com/sendgrid/sendgrid-php/issues/900 — a library-internal type error surfacing as an uncaught fatal rather than a handled send failure.
- Symfony #45586 (10.3): a 451 greylist deferral surfacing as *"Expected response code '250' but got code '451'"* — a **string-formatted** exception message that the developer must parse to recover the numeric code.

**Honest note:** the brief hypothesized developers "string matching on error messages." I found the *conditions* that force it (16.1) and one clear instance of an error message carrying information no field carries (Symfony #45586), but I did **not** find a well-upvoted developer post explicitly complaining "I have to string-match SMTP errors." That specific testimonial is likely on Stack Overflow, which was unreachable. Marked accordingly.

---

## Theme 17 — Observability: transcripts, credential leakage, "did it send?"

**Verdict: RECURRING STRUCTURAL PAIN, with one excellent primary source on credential leakage.**

### 17.1 Protocol loggers leak credentials — reported, and hard to fix

MailKit #1174, *"Mute logging of credentials"*. When PLAIN or LOGIN auth is used,

> "the protocol logger logs the base64 credentials directly to the protocol log."

The reporter's motivation is precisely the collaborative-debugging tension: you need to share protocol logs to get help, but they contain your password. Proposed fix: a public `AuthenticationInProgress` flag on `IProtocolLogger` so custom loggers can suppress that window.

And the reason it is not trivial, from the same report: muting is complicated in `ImapClient` because several exchanges *after* authentication (Capabilities, Namespace, Special Folders) must not be muted.

- **URL:** https://github.com/jstedfast/MailKit/issues/1174
- **Date:** opened 2021-03-11; reporter AdamCharron; labelled `enhancement` and `question`; closed
- **Signal:** this is the brief's "debug output that leaks passwords" hypothesis, confirmed verbatim, with the added detail that a naive fix breaks the log's usefulness.

### 17.2 The transcript is so necessary that maintainers demand it

MailKit ships a first-class `ProtocolLogger` (https://mimekit.net/docs/html/T_MailKit_ProtocolLogger.htm) and an `IProtocolLogger` interface, and the project FAQ covers protocol logging (https://github.com/jstedfast/MailKit/blob/master/FAQ.md). Issue #1875 (9.1) was diagnosable **only** because the reporter attached protocol logs showing the missing `250 2.0.0 Ok`.

- **Signal:** the transcript is not a nice-to-have; it is the only artifact that distinguishes "sent" from "not sent" in the ambiguity window. Libraries that lack it cannot answer the question at all.

### 17.3 Logging ergonomics complaints in Node

- nodemailer #1031, *"Shared Logger is Unusable"* — https://github.com/nodemailer/nodemailer/issues/1031
- nodemailer/smtp-server #126, *"Get Debug and Info"* — https://github.com/nodemailer/smtp-server/issues/126
- Downstream, rallly #1952, *"Nodemailer verbose logging"* — https://github.com/lukevella/rallly/issues/1952 — an application maintainer having to add a way to see what nodemailer is doing.

### 17.4 "Did it send?" is genuinely unanswerable — two independent demonstrations

1. **MailKit #1875** (9.1): the `250` never arrived; the mail was delivered anyway.
2. **SendGrid `202`** (10.2): the API accepted; nothing was sent; three issues plus a first-party support article.
3. **GMass on Gmail API** (1.5): *"don't rely on what's in your 'Sent Mail' folder as proof of the email that was actually sent."*

- **Signal:** three different layers (SMTP, HTTP API, provider UI) each independently fail to answer "did it send?" This is a strong, well-triangulated finding.

**Honest note:** I found **no** evidence about email-specific *metrics* (counters, histograms, tracing spans) being missing from libraries. That sub-claim of the brief is unsupported by anything I located.

---

## Theme 18 — Testing email code

**Verdict: RECURRING STRUCTURAL PAIN, evidenced overwhelmingly by ecosystem response, plus one outstanding origin-story quote.**

### 18.1 The best quote in the theme: the Mailtrap origin story

Railsware's post describes the problem as

> "accidentally sending dummy e-mails to real customers while testing web applications at staging/development servers"

and then quantifies it, personally:

> "My personal score is about 2500 e-mails sent by mistake at a time."

and, secondhand:

> "I know people whose personal record is *more than 2 millions emails sent by mistake!*"

The post enumerates the prior art and why each failed: SMTP server tweaks, database stripping, local dummy servers, or hardcoded conditionals — "all had substantial drawbacks, particularly for team-based or staging environments."

- **URL:** https://railsware.com/blog/mailtrap-save-your-customers-from-getting-test-emails/
- **Date:** published 2011-12-12; updated 2021-08-13
- **Signal:** this is the founding document of a commercial product. **2,500 emails in one incident; a reported 2,000,000 in someone else's.** Quantified blast radius, and a company built on the back of it.

### 18.2 The fake-SMTP-server ecosystem is the evidence

A non-exhaustive list of tools whose entire purpose is to intercept outbound mail in dev/CI:

**MailHog, Mailpit, MailCatcher, MailDev, FakeSMTP, Mailtrap, MailSlurp, smtp.dev, Origami SMTP, MailMug**, plus test-harness-specific packages: `webstech/test-smtp-server` ("Lightweight package to support running an SMTP server in parallel with tests sending emails", https://github.com/webstech/test-smtp-server), `sleroy/fakesmtp-junit-runner` ("JUnit Runner and Assertions to write SMTP Integration tests", https://github.com/sleroy/fakesmtp-junit-runner), and `deitch/smtp-tester` (https://github.com/deitch/smtp-tester).

Comparison content exists because there are enough of them to need comparing: *"MailHog vs Mailpit vs MailCatcher vs Maildev: Which Local Email Testing Tool Should You Use?"* — https://sendpigeon.dev/blog/mailhog-vs-mailpit-vs-mailcatcher-vs-maildev

And modern integration patterns: *"Testing Emails in Spring Boot with Testcontainers and Mailpit"* — https://martinelli.ch/testing-emails-with-testcontainers-and-mailpit/

- **Signal:** **ten-plus tools solving one problem.** This is the single clearest "ecosystem response" signal in the corpus. Nobody builds ten fake SMTP servers for a problem that libraries handle well.

### 18.3 Framework-level in-memory backends, and their limits

Django ships `locmem` (`mail.outbox`) and a `console` backend; Rails ships `ActionMailer::Base.deliveries`. Substantial third-party guidance exists on why the naive use of these is insufficient — e.g. Anymail's dedicated testing documentation (https://anymail.dev/en/stable/tips/testing/), and a Medium piece explicitly titled *"Thorough and reliable unit-testing of emails in django"* (https://medium.com/ambient-innovation/thorough-and-reliable-unit-testing-of-emails-in-django-5f34901b1b16), plus *"Django Friday Tips: Testing emails"* (https://blog.ovalerio.net/archives/1856) and *"Ask Vitor #3: Mocking Emails"* (https://simpleisbetterthancomplex.com/questions/2017/07/07/mocking-emails.html).

- **Signal:** four independent tutorials on how to test email *properly* in one framework. The built-in mechanism captures `EmailMessage` objects, not rendered MIME — so it cannot catch any of the Theme 1–4 defects.

---

## Theme 19 — Deterministic output (boundaries, Date, header ordering, golden files)

**Verdict: WEAK — this is a NEGATIVE FINDING and I want to state it clearly.**

**I could not find substantial direct evidence that developers complain about non-deterministic MIME output defeating snapshot tests.** Searches for `boundary random not deterministic golden file email`, `MIME snapshot test random boundary Message-ID Date`, and `deterministic MIME boundary seed configurable testing` returned almost entirely off-topic results (Go/PHP snapshot libraries, Rust reproducible builds, Godot RNG, `SOURCE_DATE_EPOCH` for JDK builds). None of them concerned email.

What I *can* substantiate is only the **precondition**, not the complaint:

- **Boundaries are provably non-deterministic and carry entropy.** Metaspike published forensic research showing Gmail's MIME boundary delimiters encode timestamps — https://www.metaspike.com/gmail-mime-boundary-delimiter-timestamps/ . This confirms boundaries vary per message and are generator-specific, but it is a *forensics* finding, not a developer complaint.
- **At least one library markets itself on the absence of generative magic**: `emailjs-mime-builder`, tagline *"Define your own mime tree, no magic included"* — https://github.com/emailjs/emailjs-mime-builder . This is weak evidence that generative unpredictability annoys someone, but the tagline is about structural magic (cf. swiftmailer #434), not about randomness.
- Python tracker issue32276, *"there is no way to make tempfile reproducible (i.e. seed the used RNG)"* (https://bugs.python.org/issue32276), is the same *shape* of complaint in an adjacent stdlib module — but it is not about email.

**Conclusion for Theme 19:** the technical precondition for this pain is real and easy to verify by inspection (boundaries are random, `Date` is `now()`, `Message-ID` embeds a random token and a hostname). But I found **no corpus of developers complaining about it**. Two plausible explanations, and I cannot distinguish them from the evidence: (a) developers don't snapshot-test MIME output at all, testing the higher-level message object instead (which Theme 18.3 supports); or (b) they do, hit it, write a normalizer regex in ten minutes, and never post about it. **Do not treat this theme as validated pain.**

---

## Theme 20 — Hidden defaults and implicit behavior

**Verdict: RECURRING STRUCTURAL PAIN, and it contains the single most extreme longevity signal in the entire corpus.**

### 20.1 Django ticket #6989 — open for eighteen years

Django derives the email hostname from `socket.getfqdn()`. On a machine whose hostname is not a real FQDN, this produces garbage in `Message-ID` and in the EHLO:

> "E-mail is then sent by Django with a Message-ID of '200804....@star-wars-reference' from a server claiming to be 'star-wars-reference ([server's IP address])' and is, of course, marked as spam."

Three distinct failure modes are enumerated: invalid FQDN in `Message-ID` triggering spam filters; `Received` headers referencing non-existent domains; and EHLO failures against strict servers during TLS negotiation.

Timeline:
- **2008-04-08** — opened
- **2011** — a patch proposing an `EMAIL_LOCAL_HOSTNAME` setting was rejected by Adrian Holovaty as **"a non-starter"**
- **2020** — PR #13728 proposed `EMAIL_MESSAGEID_FQDN`
- **2024** — multiple email backends land in Django 6.1, creating a path forward
- **2026-06** — Mike Edmunds notes `local_hostname` could now be an SMTP backend option via the new `MAILERS` dict
- **Status: still assigned, still open**

- **URL:** https://code.djangoproject.com/ticket/6989
- **Signal: 18 years open, in Django's core, on a default that silently causes mail to be spam-filed.** This is the strongest longevity signal I found anywhere. It also illustrates the shape of the problem: the default is *invisible*, the failure is *delivery-side*, and the framework's design philosophy (minimize settings) actively resisted the fix.

### 20.2 The same hidden default, independently, in Rails

ActionMailer generates `Message-ID` values like `<4b5d84f9dd6a5_7380800b81ac29578@void.loudthinking.com.mail>` with no way to set the domain. The request cites RFC 2822's `"<" id-left "@" id-right ">"` grammar and links a Mailgun post on "avoiding Gmail spam filtering when using Ruby on Rails."

- **URL:** https://github.com/rails/rails/issues/25359
- **Date:** opened 2016-06-10; author paulmenzel; closed
- **Signal:** **two top-tier frameworks, independently, same hidden default, same consequence (spam filing).** Note the example domain in the generated ID — `loudthinking.com` is DHH's personal blog domain, baked into generated Message-IDs. That is a hidden default in its purest form.

Corroborating privacy angle: Mailpile #1559 (*"Mailpile should not leak the hostname via the message-ID"*, https://github.com/mailpile/Mailpile/issues/1559) and mailcow #4568 (*"Anonymize Message-ID mail header"*, https://github.com/mailcow/mailcow-dockerized/issues/4568) — the auto-generated Message-ID also **leaks internal hostnames**.

### 20.3 `fail_silently` — Django is actively deprecating it, and the reasoning is a gift

A 2026 Django forum thread reached consensus to deprecate `fail_silently` across `send_mail`, `send_mass_mail`, `EmailMessage.send`, `mail_admins` and `mail_managers`.

The criticisms, verbatim:

> **medmunds:** "Individual backend implementations apply their own, inconsistent interpretations of which errors to ignore"

> **medmunds:** fail_silently "hides errors that are real problems in configuration"

> **adamchainz:** "It's weird to reproduce a language feature (try/except) as an argument"

> **nessita:** "a bundled try/except with worse readability and hidden behavior"

And a concrete conflict: when both `connection` and `fail_silently` are passed, Django "silently ignore[s] `fail_silently` and instead fail[s] loudly."

- **URL:** https://forum.djangoproject.com/t/deprecating-or-changing-how-django-core-mail-handles-fail-silently/44278
- **Date:** opened 2026-02-24; consensus reached 2026-03-12
- **Signal: 20 replies, 7 named participants including multiple Django core/fellow contributors (adamchainz, nessita, jacobtylerwalls, KenWhitesell, medmunds).** This is a current, high-quality, expert deliberation concluding that a silent-failure default was a mistake. Companion ticket #29430 (*"django.core.mail.send_mail()'s fail_silently kwarg is documented confusingly"*, https://code.djangoproject.com/ticket/29430) shows the documentation pain predates the API deprecation.

**This is exceptionally strong evidence for the theme.** A framework's core team, in 2026, concluding that hidden error suppression in the mail API was wrong.

### 20.4 Implicit headers causing rejection

nodemailer #196: *"Gmail blocking mail sent from sendmail due to incorrect header order and presence of unneeded headers ('X-Mailer' and 'Message-id')"* — https://github.com/nodemailer/nodemailer/issues/196

- **Signal:** headers the library adds on your behalf, in an order you did not choose, causing a provider to block the message. Exactly the brief's "implicit header injection by libraries (User-Agent/X-Mailer)" hypothesis.

### 20.5 Silent content rewriting

- **Gmail API** discards a developer-supplied plain-text part and regenerates it from HTML (1.5).
- **Swiftmailer** auto-created wrapper entities, reassigned the developer's `$contentType`, and reordered entities (1.1).
- **Charset/encoding auto-selection** produces surprises: postal #21 (*"Wrong encoding when there are latin characters in the email view"*, https://github.com/andrewdavey/postal/issues/21); tine20 #2617 (*"Wrong quoted-printable encoding on text/plain part of sending email"*, https://github.com/tine20/tine20/issues/2617); simple-java-mail #399 requests explicit Content-Transfer-Encoding control precisely because the automatic choice is not always right (https://github.com/bbottema/simple-java-mail/issues/399).

---

## Theme 21 — Header injection from user input (developer-facing)

**Verdict: RECURRING STRUCTURAL PAIN. Strong, and it extends beyond the classic CRLF case into a modern SMTP-command-smuggling variant.**

### 21.1 The canonical developer-facing analysis: PHP's `mail()`

Sonar (Robin Peraglie, 2017-05-03) covers both the classic and the severe case.

Classic CRLF header injection via the fourth parameter:

> "an attacker can use these characters to append additional email headers when user input is used unsanitized"

The far worse fifth-parameter case:

> "the 5th argument `$additional_parameters` in `mail()` allows the addition of new program arguments to the MTA"

with a demonstrated escalation:

> "the parameter `-O` can be used to reconfigure sendmail options and the parameter `-X` specifies the location of a log file"

— i.e. arbitrary file creation and remote code execution, through the mail API.

And, critically for developers, **the obvious defenses do not work**: `escapeshellarg()` cannot prevent exploitation when combined with other sendmail parameters, and `FILTER_VALIDATE_EMAIL` permits the characters needed for the attack, including "escaped whitespaces nested in double quotes."

The recommendation is to abandon the primitive entirely in favour of PHPMailer or SwiftMailer.

- **URL:** https://www.sonarsource.com/blog/why-mail-is-dangerous-in-php/
- **Date:** 2017-05-03; author Robin Peraglie, vulnerability researcher
- **Signal:** a security-vendor deep-dive concluding that a language's *built-in mail function* is unsafe to use directly, and that the standard validation function does not protect you.

### 21.2 The 2025 variant: ESMTP parameter smuggling through address parsing

go-mail #495 (5.4) is header injection's modern cousin. The payload `"foo@psres.net> ORCPT=admin@admin.com"@test.com` smuggles an `ORCPT` ESMTP parameter through a *quoted local-part*. Enumerated impacts include filter evasion — "Malicious actors could hide recipients within quoted local-parts to bypass security systems."

- **URL:** https://github.com/wneessen/go-mail/issues/495
- **Date:** 2025-09-25; confirmed, high priority
- **Signal:** proves the attack class is live and evolving in 2025, in a memory-safe modern language, and that **Go's standard `net/mail` shares the defect.**

### 21.3 The stdlib parser CVEs are the same family

CVE-2023-27043 (https://github.com/python/cpython/issues/102988) — "This vulnerability enables me to bypass security systems which allow or deny access or actions based on the email address" — and CVE-2019-16056 (https://bugs.python.org/issue34155) are both cases where the parser's output can be steered by attacker-controlled address text.

### 21.4 Institutionalized as a vulnerability class

Email/SMTP header injection has dedicated entries at Acunetix (https://www.acunetix.com/vulnerabilities/web/email-injection/), Invicti (https://www.invicti.com/web-application-vulnerabilities/email-header-injection), and is classified as **CWE-93**.

- **Signal:** a named CWE plus scanner coverage from multiple commercial vendors. This is not a niche concern.

---

## Theme 22 — Templating: HTML email and CSS inlining

**Verdict: RECURRING STRUCTURAL PAIN, evidenced almost entirely by ecosystem response — which is appropriate, because the tooling *is* the complaint made concrete.**

### 22.1 MJML's stated motivation

Nicolas Garnier, MJML co-creator:

> "Email coding has been a pain point for ages"

and on hand-written responsive email HTML, that the code becomes

> "lengthy, repetitive and frankly — a pain."

- **URL:** https://medium.com/mjml-making-responsive-email-easy/mjml-why-we-created-a-new-open-source-framework-for-email-coding-b4666374e3ff
- **Date:** 2016-02-04
- **Honest caveat:** the post argues by demonstration (showing verbose invoice HTML vs. the MJML equivalent) rather than by enumerating client-specific CSS failures. I am not going to attribute quotes about table layouts or Outlook's Word rendering engine to it that it does not contain.

### 22.2 The existence and proliferation of the category

**MJML, react-email, Maizzle, Foundation for Emails**, plus port libraries (`spatie/mjml-php`, https://github.com/spatie/mjml-php) and a steady stream of comparison content — *"React Email vs MJML vs Maizzle"* (https://www.pkgpulse.com/guides/react-email-vs-mjml-vs-maizzle-email-template-2026), *"Email Development in 2026: MJML vs Maizzle vs React Email + Resend ESP"* (https://www.websyro.com/blogs/email-development-frameworks-mjml-maizzle-react-email-resend).

- **Signal:** three-plus major frameworks, actively compared in 2026, whose sole purpose is to avoid writing email HTML by hand. The brief correctly identified "the existence of MJML/react-email as evidence" — that inference is sound.

### 22.3 Individual developer workflow posts

Josh W. Comeau, *"My Wonderful HTML Email Workflow, using MJML and MDX for responsive emails"* (https://www.joshwcomeau.com/react/wonderful-emails-with-mjml-and-mdx/) — a well-known developer-educator publishing a multi-tool pipeline for what is nominally "send an HTML email."

- **Signal:** the length of the pipeline is the evidence.

### 22.4 Client capability divergence is tracked as infrastructure

**Can I Email** exists (an email analogue of Can I Use), and its HN launch discussion is at https://news.ycombinator.com/item?id=20948826.

- **Signal:** a compatibility-matrix service is only necessary where compatibility is genuinely fragmented. This is the strongest structural evidence in the theme.
- **Honest caveat:** I did not retrieve the HN thread's point/comment counts, so I am not claiming a number.

---

## Theme 23 — "Why do I need a wrapper?"

**Verdict: RECURRING STRUCTURAL PAIN, strongly evidenced — and unusually, the evidence is in the *self-descriptions of the wrappers themselves*.**

### 23.1 Apache Commons Email says it in one sentence

> "Apache Commons Email provides an API for sending email, simplifying the JavaMail API."

- **URL:** https://github.com/apache/commons-email/blob/master/README.md
- **Signal:** an Apache Software Foundation top-level component whose *stated raison d'être* is that the standard API is too complicated. Maintained for two decades.

### 23.2 Simple Java Mail — explicitly "Jakarta Mail smtp wrapper"

The repository's own tagline is *"Simple API, Complex Emails (Jakarta Mail smtp wrapper)."* The README describes what it adds:

> "a consistent high-level API, while still giving you fluent builders, property/Spring configuration, defaults and overrides, validation, logging, and lower-level Jakarta Mail escape hatches"

and the concerns it abstracts:

> "rich content, recipient governance, signing and encryption, transport security, configuration, diagnostics, conversion, and high-throughput batch or clustered sending"

- **URL:** https://github.com/bbottema/simple-java-mail
- **Signal: 1.3k stars, 272 forks** (verified).
- **Analytically, this list is a specification.** Every item on it — recipient governance, transport security, diagnostics, batch sending — maps onto a theme in this corpus (8, 14, 17, 12). The wrapper's feature list is an independent, market-tested enumeration of exactly the gaps this research set out to find.

### 23.3 "JavaMail is too verbose" — stated plainly

A Coderanch thread titled exactly that: https://coderanch.com/t/272590/java/JavaMail-verbose

### 23.4 Every major web framework ships its own mail abstraction

| Framework | Abstraction | Evidence |
|---|---|---|
| Django | `django.core.mail`, pluggable backends, `EmailMessage` | https://docs.djangoproject.com/en/6.1/topics/email/ |
| Rails | ActionMailer (over mikel/mail) | rails/rails issues cited throughout |
| Laravel | `Mail` facade + Mailable classes (over Symfony Mailer) | https://laravel.com/docs/11.x/mail |
| Symfony | Symfony Mailer + transport bridges (SendGrid, Mailgun, Postmark…) | https://symfony.com/doc/current/mailer.html |
| Spring | `JavaMailSender` over Jakarta Mail | — |

- **Signal:** **five major frameworks in four languages independently concluded that the underlying mail library was too low-level to expose to application developers.** Symfony goes further and maintains a *bridge per provider* (symfony/sendgrid-mailer, etc.), i.e. an abstraction over the abstraction.

### 23.5 Nodemailer's own ecosystem page

Nodemailer maintains an "Extra modules" page (https://nodemailer.com/extras) listing supplementary packages — the library itself acknowledges it is a base layer that people build on.

### 23.6 What is *missing*, and it matters

**I did not find** a high-profile engineering blog post or conference talk of the form "why we built an internal email service at $COMPANY." Searches for internal-wrapper writeups returned only library READMEs and listicles. So the "internal-library talk" strand of the brief's hypothesis is **unconfirmed**. The framework-abstraction evidence (23.4) and the wrapper-library evidence (23.1–23.3) are strong; the "teams build in-house wrappers and blog about it" evidence is absent from what I could reach.

---

## Severity × Recurrence Ranking

**Severity** = blast radius when it goes wrong (silent data leak / mass duplicate send > cosmetic rendering).
**Recurrence** = independent-source density, cross-ecosystem replication, longevity.
Both scored 1–5. **Priority = Severity × Recurrence.**

| # | Theme | Sev | Rec | Score | One-line justification |
|---|---|---|---|---|---|
| 6 | **Bcc: leaks, drops, envelope vs header** | 5 | 5 | **25** | Privacy breach as failure mode; leak *and* drop both present in ecosystem simultaneously; O365 delivery-model change broke a major library; 5-issue PHPMailer cluster |
| 9 | **Duplicates from retries/timeouts** | 5 | 5 | **25** | GitLab shipped a 4×-send release; MailKit protocol logs prove the ambiguity window; 9 reports / 7 projects / 5 languages / 2012–2025 |
| 20 | **Hidden defaults** | 4 | 5 | **20** | Django #6989 open **18 years**; same defect independently in Rails; Django core team deprecating `fail_silently` in 2026 with quoted reasoning |
| 1 | **MIME nesting complexity** | 4 | 5 | **20** | "Multipart hierarchy is god damn wrong"; Rails took ~5 years to fix; replicated in Ruby/PHP/JVM/C++/Go; Gmail API rewrites your parts anyway |
| 5 | **Address parsing / display names** | 5 | 4 | **20** | **Two CVEs in one CPython module**; go-mail RCPT misroute + smuggling (2025); comma-quoting bug in 5 languages |
| 21 | **Header injection from user input** | 5 | 4 | **20** | RCE via `mail()`'s 5th param; `FILTER_VALIDATE_EMAIL` and `escapeshellarg()` both insufficient; CWE-93; live 2025 smuggling variant |
| 11 | **Connection loss / hangs / timeouts** | 3 | 5 | **15** | 10 distinct nodemailer issues 2015–2024; **two static-analysis vendors ship rules** for smtplib's missing default timeout; "I do not get any kind of errors or timeouts" |
| 4 | **Unicode headers / SMTPUTF8** | 4 | 4 | **16** | Expert bounced **21%** of his own list on one curly apostrophe; Django knowingly emits invalid encodings; only ~22% of MX advertise SMTPUTF8 |
| 3 | **Attachment filename encoding** | 3 | 5 | **15** | Mozilla bug: **22 votes, 62 CC, 42 duplicates**; RFC 2231 vs 2047 is an unresolvable fork; Gmail and Outlook on opposite sides |
| 13 | **Provider quirks** | 4 | 4 | **16** | Gmail LSA removal + O365 basic-auth sunset broke integrations on a schedule; all 3 hyperscalers document their own port-25 blocks; devs now unsure if OAuth-SMTP is itself deprecated |
| 2 | **Inline images / CID** | 3 | 5 | **15** | 8-thread PHPMailer cluster; identical `Content-Disposition` complaint in 2015 and 2025; Resend ships CID as a changelog headline |
| 8 | **Partial recipient acceptance** | 4 | 4 | **16** | **5 ecosystems, 5 incompatible models**; Nodemailer reports bad addresses as `accepted`; MailKit's answer is "invalid" |
| 17 | **Observability** | 4 | 3 | **12** | Protocol logger leaks base64 credentials (MailKit #1174); "did it send?" unanswerable at 3 independent layers |
| 18 | **Testing** | 3 | 4 | **12** | 10+ fake-SMTP tools; "2500 e-mails sent by mistake at a time" / "more than 2 millions" |
| 14 | **TLS/auth, port confusion** | 3 | 4 | **12** | `rejectUnauthorized:false` is the dominant published remedy; 30+ page Zoho thread; `secure:false` on a secure port |
| 22 | **Templating / CSS inlining** | 2 | 5 | **10** | MJML + react-email + Maizzle actively compared in 2026; Can I Email exists |
| 23 | **"Why do I need a wrapper"** | 3 | 4 | **12** | Commons Email's stated purpose is "simplifying the JavaMail API"; 5 frameworks in 4 languages independently wrapped their mail library |
| 7 | **Envelope sender vs From** | 4 | 3 | **12** | PHPMailer `$Sender` silently inert in `mail()` mode; same class in Joomla and Drupal; 8+ vendors maintain explainers |
| 12 | **Pooling / concurrency** | 3 | 3 | **9** | Serverless pool timeouts; AWS wrote a first-party post about one error string; thinner library-side issue cluster than Theme 11 |
| 10 | **SMTP response interpretation** | 3 | 3 | **9** | `202 Accepted` sending nothing (3 issues + first-party SendGrid article); `response` documented as present only "if available" |
| 16 | **Error taxonomy** | 3 | 3 | **9** | Structural evidence strong (string codes, 3 incompatible models); direct testimonial thin — likely lost with Stack Overflow |
| 15 | **Cancellation** | 2 | 2 | **4** | Real in .NET (3 years to ship an overload; MailKit token ignored for 42s); **no evidence found outside .NET** |
| 19 | **Deterministic output** | 2 | 1 | **2** | **NEGATIVE FINDING** — precondition verifiable, complaint corpus absent |

### Tiering

- **Tier 1 (score ≥ 20) — act on these:** Bcc semantics, duplicate sends, hidden defaults, MIME nesting, address parsing, header injection.
- **Tier 2 (12–16) — well-evidenced, clearly worth addressing:** timeouts, Unicode headers, filename encoding, provider quirks, inline images, partial recipients, observability, testing, TLS/ports, wrappers, envelope sender.
- **Tier 3 (9–10) — real but thinner evidence:** pooling, SMTP response interpretation, error taxonomy, templating.
- **Tier 4 (≤ 4) — do not claim as validated pain:** cancellation (narrow), deterministic output (unsupported).

---

## Explicit negative and weak findings

Stated separately so they cannot be lost in the body text.

1. **Theme 19 (deterministic output) — NO EVIDENCE FOUND.** Multiple search formulations produced nothing email-specific. The technical precondition is trivially verifiable; the developer complaint corpus is absent. Do not build a narrative on it.

2. **Theme 15 (cancellation) — EVIDENCE CONFINED TO .NET.** dotnet/runtime #23756 and MailKit #798 are genuine, but I found nothing comparable in Node, Python, Ruby, PHP, Go or Java. Either the pain is .NET-specific (plausible — .NET has the strongest cancellation idiom) or it is latent elsewhere. I cannot distinguish these.

3. **Theme 16 (error taxonomy) — STRUCTURAL EVIDENCE ONLY.** I can demonstrate that the APIs force string comparison and lose the SMTP code. I could not find a well-attested developer post *complaining* about it. This testimonial almost certainly exists on Stack Overflow.

4. **Theme 17 — no evidence about missing metrics.** The credential-leak and "did it send?" sub-claims are well supported. The "no metrics" sub-claim is not supported by anything I found.

5. **Theme 23 — no internal-wrapper engineering blog posts or conference talks found.** The framework-abstraction and wrapper-library evidence is strong; the "teams blog about their in-house mail service" strand is unconfirmed.

6. **Theme 7 — thinner than it looks.** Strong on library defects (PHPMailer, Joomla, Drupal); weak on verifiable high-signal developer Q&A, again a likely Stack Overflow casualty.

7. **Theme 10 — heavily polluted by SEO content.** Most search results were vendor blog posts written for search traffic, not developer complaints. I cited only the four verifiable developer-facing artifacts.

8. **Theme 1, sub-claim "Outlook/Gmail rendering divergence traced to MIME structure"** — the divergence is well attested (Mozilla 309566, Django 26227, swiftmailer 434). Reports of end users seeing raw HTML source are abundant on Microsoft Q&A but are *not* reliably traced to MIME structure in those threads. I have marked them weak corroboration rather than evidence.

9. **All Stack Overflow signal is missing.** Blocked by egress policy (HTTP 403), as is Reddit. No vote counts from either platform appear anywhere in this document. Treat the corpus as GitHub/bug-tracker-weighted.

---

## Appendix: the fifteen strongest individual artifacts

Ranked by evidentiary force (specificity of quote × verifiability of signal × independence).

1. **Django forum, deprecating `fail_silently`** — 20 replies, 7 named core contributors, consensus 2026-03-12 — https://forum.djangoproject.com/t/deprecating-or-changing-how-django-core-mail-handles-fail-silently/44278
2. **Django Trac #6989** — open 2008-04-08 → still open 2026-06 (18 years) — https://code.djangoproject.com/ticket/6989
3. **Spam Resource, SMTPUTF8** — 21% bounce rate, 313 bounces, 100 servers, expert failure, 2025-03-26 — https://www.spamresource.com/2025/03/smtputf8-errors-and-bad-encoding-story.html
4. **Swiftmailer #1132** — O365 header-based delivery breaks Bcc strategy, 2018-09-21 — https://github.com/swiftmailer/swiftmailer/issues/1132
5. **MailKit #1875** — protocol logs showing the missing `250`, 2025-01-28 — https://github.com/jstedfast/MailKit/issues/1875
6. **go-mail #495** — RCPT misroute + ESMTP smuggling; Go vs Rust parser comparison; confirmed/high, 2025-09-25 — https://github.com/wneessen/go-mail/issues/495
7. **Mozilla Bug 309566** — 22 votes, 62 CC, 42 duplicates — https://bugzilla.mozilla.org/show_bug.cgi?id=309566
8. **Swiftmailer #434** — "Multipart hierarchy is god damn wrong", 2014-02-24 — https://github.com/swiftmailer/swiftmailer/issues/434
9. **Sonar, "Why mail() is dangerous in PHP"** — 5th-parameter RCE, 2017-05-03 — https://www.sonarsource.com/blog/why-mail-is-dangerous-in-php/
10. **Railsware / Mailtrap origin** — "2500 e-mails sent by mistake at a time"; "more than 2 millions", 2011-12-12 — https://railsware.com/blog/mailtrap-save-your-customers-from-getting-test-emails/
11. **HN #4486108** — 184 points, 148 comments, 2012-09-06 — https://news.ycombinator.com/item?id=4486108
12. **Django Trac #26227** — Gmail "noname"; RFC 2231 vs 2047 crux from a core contributor — https://code.djangoproject.com/ticket/26227
13. **CPython #102988 (CVE-2023-27043)** + **bpo-34155 (CVE-2019-16056)** — two CVEs, one module, four years apart — https://github.com/python/cpython/issues/102988
14. **GitLab #406769** — released version sending every email 4×, 2023-04-12 — https://gitlab.com/gitlab-org/gitlab/-/issues/406769
15. **MailKit #1174** — "the protocol logger logs the base64 credentials directly to the protocol log", 2021-03-11 — https://github.com/jstedfast/MailKit/issues/1174

**Honorable mentions:** Rails #2686 (5-year MIME fix); jordan-wright/email #134 (Bcc leak, still open); Precli `smtplib-no-timeout` (a linter rule for a default); Apache Commons Email README ("simplifying the JavaMail API"); GMass on Gmail API ("don't rely on what's in your 'Sent Mail' folder"); dotnet/runtime #23756 (3 years to add a `CancellationToken`); nodemailer #1042 (invalid addresses reported as `accepted`).
