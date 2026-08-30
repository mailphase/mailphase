# 09 — Adoption Evidence and MIME/Message Edge-Case Catalogue

**Purpose.** Evidence corpus for product definition of an email sending / MIME composition library.
**Research window.** All figures observed **2026-08-29 → 2026-08-30 UTC** unless a narrower window is stated in the row itself.
**Rules applied.** No download number is estimated. Where a figure could not be retrieved it is marked **UNAVAILABLE** with the reason. Every RFC rule in Part B was verified by fetching the RFC text itself from `rfc-editor.org`; quoted strings are quotations from those fetches. Anything that is my own reasoning rather than a retrieved fact is prefixed **[INFERENCE]**.

**Access limitations encountered (material to reading Part A).**
- Direct `curl` to `api.npmjs.org`, `crates.io`, `registry.npmjs.org` and `pypi.org` was refused by this session's egress policy (HTTP 403 on CONNECT). All registry figures below were therefore retrieved through the WebFetch path, which reaches the same endpoints.
- **`stackoverflow.com` and `api.stackexchange.com` are blocked outright by the egress policy** (proxy returned HTTP 403 for every request, including the tag pages and the `/2.3/tags/.../info` bulk endpoint). Every Stack Overflow figure in this brief is therefore **UNAVAILABLE**. No SO number anywhere in this document is estimated or recalled from memory.
- `api.github.com` answered the first request and then rate-limited (HTTP 403, unauthenticated 60/hr shared-IP limit). GitHub figures were mostly taken from rendered repository pages, which expose stars / forks / open issues but **not** closed-issue counts. GitHub Atom feeds (`/releases.atom`, `/commits/<branch>.atom`), which would have given exact commit and release timestamps, are **disallowed by GitHub's robots.txt** and could not be fetched.

---

# PART A — ADOPTION EVIDENCE

## A.1 npm — weekly downloads

Source API: `https://api.npmjs.org/downloads/point/last-week/<pkg>`. Observation date **2026-08-30**. The `start`/`end` column is the window the API itself reported, which is the authoritative period for the number — note that the scoped-package responses came back with **older windows than the unscoped bulk response**, almost certainly CDN caching. They are reported as returned rather than normalised.

| Package | Weekly downloads | API-reported window | Source URL |
|---|---:|---|---|
| `nodemailer` | **22,281,685** | 2026-08-22 → 2026-08-28 | `https://api.npmjs.org/downloads/point/last-week/nodemailer,resend,mailparser,emailjs,mjml,react-email,nodemailer-mock,mimetext` |
| `resend` | **10,399,754** | 2026-08-22 → 2026-08-28 | same bulk URL |
| `mailparser` | **5,262,190** | 2026-08-22 → 2026-08-28 | same bulk URL |
| `mjml` | **2,021,476** | 2026-08-22 → 2026-08-28 | same bulk URL |
| `react-email` | **3,909,176** | 2026-08-22 → 2026-08-28 | same bulk URL |
| `mimetext` | **1,812,530** | 2026-08-22 → 2026-08-28 | same bulk URL |
| `emailjs` | **48,525** | 2026-08-22 → 2026-08-28 | same bulk URL |
| `nodemailer-mock` | **33,525** | 2026-08-22 → 2026-08-28 | same bulk URL |
| `@sendgrid/mail` | **4,556,443** | 2026-08-17 → 2026-08-23 | `https://api.npmjs.org/downloads/point/last-week/@sendgrid/mail` |
| `@react-email/components` | **4,982,055** | 2026-08-03 → 2026-08-09 | `https://api.npmjs.org/downloads/point/last-week/@react-email/components` |

Additional independent observation of the same package at a different cache window, retained because it shows how much the reported "last week" figure moves with the window: `nodemailer` = **16,555,657** for **2026-07-10 → 2026-07-16** (`https://api.npmjs.org/downloads/point/last-week/nodemailer`, observed 2026-08-30).

**[INFERENCE]** The `@react-email/components` figure (4.98M) exceeding the `react-email` CLI figure (3.91M) is consistent with the components package being the runtime dependency that ships into applications while `react-email` is the dev-time preview server. Treat `@react-email/components` as the better proxy for production React-Email adoption.

## A.2 npm — year-over-year trend (identical 28-day calendar window)

To get a trend that is not contaminated by differing window lengths, the same calendar range (**1–28 August**) was queried for 2025 and 2026.

Sources:
`https://api.npmjs.org/downloads/point/2025-08-01:2025-08-28/nodemailer,resend,mjml,react-email,mailparser,mimetext,emailjs,nodemailer-mock`
`https://api.npmjs.org/downloads/point/2026-08-01:2026-08-28/nodemailer,resend,mjml,react-email,mailparser,mimetext,emailjs,nodemailer-mock`
Both observed **2026-08-30**.

| Package | Aug 1–28 **2025** | Aug 1–28 **2026** | Change | Direction |
|---|---:|---:|---:|---|
| `nodemailer` | 24,254,524 | **78,413,765** | +223.3% | rising |
| `resend` | 2,782,989 | **36,822,446** | +1,223.1% | rising steeply |
| `mailparser` | 5,033,791 | **16,543,802** | +228.7% | rising |
| `react-email` | 2,909,178 | **14,072,289** | +383.7% | rising steeply |
| `mjml` | 3,205,329 | **7,376,713** | +130.1% | rising |
| `mimetext` | 745,530 | **6,351,997** | +752.0% | rising steeply |
| `nodemailer-mock` | 87,066 | **119,613** | +37.4% | rising modestly |
| `emailjs` | 182,662 | **169,497** | **−7.2%** | **falling** |

**[INFERENCE — important caveat.]** npm download counts inflate structurally year over year (CI runners, mirrors, lockfile installs), so a raw +130% is not by itself evidence of adoption growth. The usable signal here is *relative*: within one ecosystem measured over one identical window, `emailjs` shrank in absolute terms while every other package in the set multiplied between 1.4× and 13×. `resend` (13.2×), `mimetext` (8.5×) and `react-email` (4.8×) grew several times faster than the cohort's general inflation as represented by `nodemailer` (3.2×) and `mailparser` (3.3×). `mjml` grew at 2.3×, i.e. **below** the cohort baseline — consistent with MJML losing template-authoring share to React Email. These are relative readings, not verified causal claims.

## A.3 PyPI — recent downloads

Source: `https://pypistats.org/api/packages/<pkg>/recent` (mirror of the PyPI BigQuery download dataset). Observation date **2026-08-30**.

| Package | last_day | last_week | last_month | Source URL |
|---|---:|---:|---:|---|
| `aiosmtplib` | 277,390 | **2,859,528** | 16,335,667 | `https://pypistats.org/api/packages/aiosmtplib/recent` |
| `django` (proxy for `django.core.mail`) | 700,998 | **9,629,882** | 50,782,964 | `https://pypistats.org/api/packages/django/recent` |
| `premailer` | 141,308 | **1,043,417** | 4,987,933 | `https://pypistats.org/api/packages/premailer/recent` |
| `yagmail` | 6,750 | **66,461** | 330,871 | `https://pypistats.org/api/packages/yagmail/recent` |
| `emails` | 13,957 | **160,800** | 740,853 | `https://pypistats.org/api/packages/emails/recent` |
| `redmail` | 1,239 | **19,064** | 97,774 | `https://pypistats.org/packages/redmail` (JSON endpoint returned HTTP 429 on three attempts; figures taken from the rendered stats page) |

Notes on interpretation:
- `django` is a **proxy only**. It measures Django installs, not use of `django.core.mail`. **[INFERENCE]** Since `django.core.mail` ships in every Django install and is the default path for transactional mail in Django apps, its *available install base* is the Django number; its *actual usage* is unmeasurable from package data. Do not present 9.6M/week as "Django mail users."
- `aiosmtplib` at 2.86M/week against `yagmail` at 66K/week and `redmail` at 19K/week shows the Python side is overwhelmingly consolidated on the **stdlib `email` + a transport** pattern, not on batteries-included wrappers. `aiosmtplib` is a *transport*, not a composer — it explicitly leaves message construction to `email.message`.
- `emails` (740K/month) and `redmail` (97.8K/month) are the two "compose + send" convenience libraries; both are an order of magnitude or more below the transport layer. `redmail`'s last release is **v0.6.0, 2023-02-25** (see A.7), so its ongoing 97.8K/month is a maintenance tail, not growth.

**`premailer` is not a sender** — it is a CSS inliner. It is included because 1.04M downloads/week is a strong quantitative signal that **CSS inlining is a mandatory adjacent concern** for anything that composes HTML mail.

## A.4 crates.io — downloads

Source: `https://crates.io/api/v1/crates/<crate>`. Observation date **2026-08-30**.

| Crate | Total downloads | Recent (90 days) | Newest version | Crate `updated_at` | Source URL |
|---|---:|---:|---|---|---|
| `lettre` | **16,104,503** | 5,445,119 | 0.11.23 | 2026-08-03T11:10:11Z | `https://crates.io/api/v1/crates/lettre` |
| `mail-parser` | **3,229,859** | 1,293,199 | 0.11.8 | 2026-08-22T08:39:14Z | `https://crates.io/api/v1/crates/mail-parser` |
| `mail-builder` | **1,178,670** | 356,035 | 0.5.0 | 2026-08-18T09:34:17Z | `https://crates.io/api/v1/crates/mail-builder` |
| `mail-send` | **492,214** | 78,163 | 0.6.1 | 2026-07-04T10:19:24Z | `https://crates.io/api/v1/crates/mail-send` |

Observations:
- `lettre` reports **33.8% of its lifetime downloads in the last 90 days** (5.44M / 16.10M), and the crate was created in October 2015. That concentration is a strong rising-adoption signal for a ten-year-old crate.
- `mail-parser` shows the same shape (1.29M / 3.23M = 40.0% in 90 days).
- The Stalwart trio is markedly asymmetric: **parsing (3.23M) ≫ building (1.18M) ≫ sending (0.49M)**. **[INFERENCE]** In Rust the demand is dominated by *ingesting* mail (server-side, filtering, indexing), with composition a distinctly smaller market and SMTP submission smaller still — `lettre` owns the submission slot.
- crates.io per-day or year-over-year series were not retrieved (the `/downloads` sub-endpoint was not fetched); **crates.io YoY trend is UNAVAILABLE**.

## A.5 Packagist — PHP installs

Source: `https://packagist.org/packages/<vendor>/<pkg>/stats.json`. Observation date **2026-08-30**.

| Package | Total installs | Monthly | Daily | Source URL |
|---|---:|---:|---:|---|
| `symfony/mime` | **751,463,717** | 17,675,127 | 277,555 | `https://packagist.org/packages/symfony/mime/stats.json` |
| `swiftmailer/swiftmailer` (EOL) | **449,030,470** | 1,910,832 | 23,835 | `https://packagist.org/packages/swiftmailer/swiftmailer/stats.json` |
| `symfony/mailer` | **440,348,961** | 15,766,651 | 259,189 | `https://packagist.org/packages/symfony/mailer/stats.json` |
| `phpmailer/phpmailer` | **112,602,301** | 3,275,026 | 51,697 | `https://packagist.org/packages/phpmailer/phpmailer/stats.json` |

Cross-check from the rendered package pages (same observation date):
- `phpmailer/phpmailer`: 112,602,305 total installs; **1,647 dependent packages**; 53 suggesters; 22,280 GitHub stars; latest **v7.1.1, 2026-05-18**; page notes last update 2026-08-20. Source: `https://packagist.org/packages/phpmailer/phpmailer`
- `symfony/mailer`: 438,768,636 total installs; **1,120 dependents**; 1,594 GitHub stars (the read-only split repo, not `symfony/symfony`); latest **v8.1.5, 2026-08-21**. Source: `https://packagist.org/packages/symfony/mailer`
- **Discrepancy flagged:** `symfony/mailer` reads 440,348,961 from `stats.json` and 438,768,636 from the HTML page at the same observation date. Both are recorded as retrieved; the delta (~1.58M, 0.36%) is presumably a different counter or cache generation. Do not average them.

Key structural readings:
- `symfony/mime` (751M) exceeds `symfony/mailer` (440M) by ~311M. **[INFERENCE]** `symfony/mime` is pulled in by things that construct or parse MIME without using Symfony's transport at all — this is direct evidence that **the MIME-composition layer has a materially larger addressable market than the sending layer**, and is worth shipping as a separately consumable unit.
- `swiftmailer/swiftmailer` has been **archived since 2021-11-17** and still records **1,910,832 installs/month**. Its total (449M) is still marginally above `symfony/mailer`'s (440M). **[INFERENCE]** This is the single clearest datapoint in the corpus on the longevity of an EOL mail library's install base: five years post-archive it still moves ~23,800 installs/day. Migration is slow; a replacement library should expect to interoperate with, and be compared against, long-dead APIs.
- PHPMailer at 112.6M total / 3.28M month is an order of magnitude below the Symfony components on flow, but has **1,647 dependents** — deep, wide integration (WordPress, Drupal, Joomla are named in its README).

## A.6 Maven Central / mvnrepository — usages

Source: `https://mvnrepository.com/artifact/<group>/<artifact>`. Observation date **2026-08-30**. mvnrepository publishes *dependent-artifact counts* ("usages"), not download counts; Maven Central does not publish per-artifact download totals publicly. **Maven Central download counts: UNAVAILABLE (not published).**

| Artifact | Usages | Latest version | Released | mvnrepository rank | Source URL |
|---|---:|---|---|---|---|
| `org.springframework:spring-context-support` | **4.3K total** (475 on latest) | 7.0.8 | 2026-06-09 | #132 overall; #2 Configuration Libraries | `https://mvnrepository.com/artifact/org.springframework/spring-context-support` |
| `com.sun.mail:jakarta.mail` | 123 on latest; 334 on 2.0.1 | 2.0.2 | 2025-07-29 | #324 overall; #2 Mail Clients | `https://mvnrepository.com/artifact/com.sun.mail/jakarta.mail` |
| `jakarta.mail:jakarta.mail-api` | 161 on latest | 2.1.5 | 2025-09-19 | #480 overall; #3 Mail Clients; #13 Java Specifications | `https://mvnrepository.com/artifact/jakarta.mail/jakarta.mail-api` |
| `org.eclipse.angus:angus-mail` | 170 on latest | 2.0.5 | 2025-09-23 | #1804 overall | `https://mvnrepository.com/artifact/org.eclipse.angus/angus-mail` |
| `org.simplejavamail:simple-java-mail` | 10 on latest | 9.3.2 | 2026-08-15 | #4729 overall | `https://mvnrepository.com/artifact/org.simplejavamail/simple-java-mail` |

Notes:
- The `jakartaee/mail-api` GitHub README states the **implementation has moved to the Eclipse Angus project**; `jakarta.mail:jakarta.mail-api` is now the *specification* artifact and `org.eclipse.angus:angus-mail` the *implementation*. A consumer targeting Jakarta Mail on a current stack needs both. Source: `https://github.com/jakartaee/mail-api`.
- The rank spread is the story: `spring-context-support` (#132) is three orders of magnitude more depended-upon than `simple-java-mail` (#4729). **[INFERENCE]** In Java the overwhelming majority of application mail goes through a framework abstraction (`JavaMailSender` in Spring) rather than a standalone mail library; a new Java library competing on ergonomics faces a framework-integration problem, not a library-quality problem.

## A.7 NuGet — .NET downloads

Source: `https://www.nuget.org/packages/<pkg>`. Observation date **2026-08-30**.

| Package | Total downloads | Latest version | Published | Latest-version downloads | Source URL |
|---|---:|---|---|---:|---|
| `MimeKit` | **310.1M** | 4.17.0 | 2026-05-26 | 7.9M | `https://www.nuget.org/packages/MimeKit` |
| `MailKit` | **260.4M** | 4.17.0 | 2026-05-26 | 7.0M (≈254.8K/day avg) | `https://www.nuget.org/packages/MailKit` |
| `FluentEmail.Core` | **14.8M** | 3.0.2 | **2022-03-17** | — | `https://www.nuget.org/packages/FluentEmail.Core` |
| `FluentEmail.Smtp` | **9.5M** | 3.0.2 | **2022-03-17** | 6.3M on current version | `https://www.nuget.org/packages/FluentEmail.Smtp` |
| `System.Net.Mail` | **UNAVAILABLE** | — | — | — | Ships in the .NET base class library (`System.Net.Mail.SmtpClient`); it is not a separately-downloadable NuGet package, so no download counter exists. Microsoft's own docs mark `SmtpClient` obsolete for new development. |

Observations:
- **MimeKit (310.1M) exceeds MailKit (260.4M) by ~49.7M.** MailKit depends on MimeKit, so the ~50M delta is consumption of the MIME layer *without* the protocol layer. This is the .NET mirror of the `symfony/mime` > `symfony/mailer` gap in PHP, and is the second independent ecosystem showing the same shape. **[INFERENCE]** Two ecosystems independently showing MIME-layer demand exceeding transport-layer demand by 12–70% is the strongest quantitative argument in this corpus for treating MIME construction/serialization as the primary product surface and transport as a satellite.
- FluentEmail's latest release is **2022-03-17** — over four years stale at observation date — while the GitHub repo shows 100 open issues. **[INFERENCE]** The .NET "ergonomic wrapper" slot is effectively vacant/abandoned, while the low-level slot (MimeKit) is actively maintained and dominant.

## A.8 GitHub — stars, open issues, activity

Observation date **2026-08-30**. Values are as displayed on the rendered repository page unless the row says "API". GitHub abbreviates large counts on the page ("22.2k"), which is recorded verbatim rather than expanded.

| Repository | Stars | Forks | Open issues | Last release seen | Notes | Source URL |
|---|---:|---:|---:|---|---|---|
| `PHPMailer/PHPMailer` | 22.2k (22,280 per Packagist) | 9.8k | 33 | v7.1.1 — 2026-05-18 | 14 documented security advisories | `https://github.com/PHPMailer/PHPMailer` |
| `resend/react-email` | 19.6k | 1.1k | 3 | `react-email@6.9.3` | 2,547 commits on `canary` | `https://github.com/resend/react-email` |
| `mjmlio/mjml` | 18.2k | 995 | 49 (19 open PRs) | v5.4.0 | — | `https://github.com/mjmlio/mjml` |
| `nodemailer/nodemailer` | 17,643 (API) | — | 3 (API) | — | `pushed_at` **2026-07-28T07:44:37Z**; `updated_at` 2026-08-03T22:20:47Z; not archived; license NOASSERTION | `https://api.github.com/repos/nodemailer/nodemailer` |
| `swiftmailer/swiftmailer` | 9.4k | 849 | not shown | — | **ARCHIVED 2021-11-17**; "Swiftmailer will stop being maintained at the end of November 2021" | `https://github.com/swiftmailer/swiftmailer` |
| `jstedfast/MailKit` | 6.8k | 865 | 8 | — | — | `https://github.com/jstedfast/MailKit` |
| `lukencode/FluentEmail` | 3.2k | 445 | **100** | not shown (NuGet: 2022-03-17) | 392 commits | `https://github.com/lukencode/FluentEmail` |
| `sendgrid/sendgrid-nodejs` | 3.1k | 784 | 54 | 8.1.6 — 2025-09-19 | not archived | `https://github.com/sendgrid/sendgrid-nodejs` |
| `lettre/lettre` | 2.2k | 230 | 63 | v0.11.22 — 2026-05-14 | 1,392 commits; MSRV 1.74 | `https://github.com/lettre/lettre` |
| `eleith/emailjs` | 2.2k | 234 | not shown | not shown | — | `https://github.com/eleith/emailjs` |
| `jstedfast/MimeKit` | 2,000 | 388 | 8 | none published on GitHub Releases | 4,469 commits on `master` | `https://github.com/jstedfast/MimeKit` |
| `nodemailer/mailparser` | 1.7k | 288 | not shown | v3.9.12 — 2026-06-25 | **Maintenance mode**: "It will continue to receive security updates and critical bug fixes, but no new features"; points users to PostalMime | `https://github.com/nodemailer/mailparser` |
| `bbottema/simple-java-mail` | 1.3k | 272 | 1 | v9.1.0 — 2026-07-11 | mvnrepository shows 9.3.2 (2026-08-15) — see discrepancy note | `https://github.com/bbottema/simple-java-mail` |
| `peterbe/premailer` | 1.1k | 185 | 59 | not shown | CSS inliner, not a sender | `https://github.com/peterbe/premailer` |
| `resend/resend-node` | 921 | 82 | 2 | v6.13.0 — 2026-06-17 | 100% TypeScript | `https://github.com/resend/resend-node` |
| `stalwartlabs/mail-parser` | 446 | 60 | 16 | v0.11.1 — 2025-08-18 | crates.io shows 0.11.8 @ 2026-08-22 — see discrepancy note | `https://github.com/stalwartlabs/mail-parser` |
| `cole/aiosmtplib` | 431 | 60 | 8 | not shown | 1,550 commits; requires Python ≥3.10 | `https://github.com/cole/aiosmtplib` |
| `Miksus/red-mail` | 414 | 32 | 23 | **v0.6.0 — 2023-02-25** | 308 commits; ~3.5 years since last release | `https://github.com/Miksus/red-mail` |
| `jakartaee/mail-api` | 284 | 109 | **93** | not shown | Spec project; implementation moved to Eclipse Angus | `https://github.com/jakartaee/mail-api` |
| `muratgozel/MIMEText` | 120 | 40 | 13 | v3.0.28 — 2026-01-28 | — | `https://github.com/muratgozel/MIMEText` |
| `stalwartlabs/mail-builder` | 82 | 24 | 6 | not shown (crates.io: 0.5.0 @ 2026-08-18) | — | `https://github.com/stalwartlabs/mail-builder` |

**Version/date discrepancies flagged, not reconciled:**
- `lettre`: GitHub page shows v0.11.22 (2026-05-14); crates.io reports newest 0.11.23 with `updated_at` 2026-08-03. Registry is more likely current.
- `simple-java-mail`: GitHub page shows v9.1.0 (2026-07-11); mvnrepository shows 9.3.2 (2026-08-15).
- `stalwartlabs/mail-parser`: GitHub page shows v0.11.1 (2025-08-18); crates.io shows 0.11.8 (2026-08-22).
**[INFERENCE]** In each case the package-registry figure is later than the GitHub page figure, which is consistent with the rendered GitHub sidebar caching a stale "latest release" card. Prefer registry dates.

**UNAVAILABLE in this table:**
- **Closed-issue counts for all repositories** — requires the GitHub Search API (`/search/issues?q=repo:X+type:issue+state:closed`), which was rate-limited (HTTP 403) after the first call.
- **Exact last-commit timestamps for all repositories except `nodemailer/nodemailer`** — the commits Atom feed is robots-disallowed and the rendered page does not expose a machine-readable commit date. Only `nodemailer` has an API-sourced `pushed_at`.

## A.9 Stack Overflow — tag counts and question volume

**ALL FIGURES UNAVAILABLE.**

Attempted and refused with HTTP 403 at the egress proxy (`PROXY_REJECTED`, source: proxy):
- `https://api.stackexchange.com/2.3/tags/nodemailer;phpmailer;javamail;smtplib;mailkit;lettre;smtp;mime;email/info?site=stackoverflow`
- `https://stackoverflow.com/questions/tagged/nodemailer`
- `https://stackoverflow.com/questions/tagged/phpmailer`
- `https://stackoverflow.com/questions/tagged/javamail`
- `https://stackoverflow.com/questions/tagged/smtplib`
- `https://stackoverflow.com/questions/tagged/mailkit`
- `https://stackoverflow.com/questions/tagged/smtp`

Not attempted after the pattern was established: `lettre`, `mime`, `email`.

Per the standing rule, no tag counts or time series are given. To fill this gap, run the SE API bulk `tags/{tags}/info` call plus per-tag `questions?tagged=X&fromdate=&todate=&filter=total` windows from a network where `api.stackexchange.com` is allowlisted. That is one call for all nine tag counts and one call per tag-year for the trend.

## A.10 Part A synthesis

Three findings the numbers support directly:

1. **The MIME layer is a bigger market than the send layer, in two independent ecosystems.** `symfony/mime` 751.5M vs `symfony/mailer` 440.3M installs; `MimeKit` 310.1M vs `MailKit` 260.4M downloads. Rust shows the parsing-side analogue (`mail-parser` 3.23M vs `mail-send` 0.49M total).
2. **EOL does not end usage.** `swiftmailer/swiftmailer`, archived 2021-11-17, still records 1,910,832 installs/month at 2026-08-30.
3. **The template/composition layer is where movement is happening.** React Email's runtime package (`@react-email/components`, 4.98M/wk) is now within 4× of `nodemailer` itself, and grew 4.8× YoY against MJML's 2.3×.

---

# PART B — MIME AND MESSAGE EDGE-CASE CATALOGUE

Format per item: **RFC rule (verified) → common failure mode → evidence.**

---

## B.1 multipart/alternative — part ordering

**RFC rule.** RFC 2046 §5.1.4 is explicit and was verified verbatim:

> "In general, user agents that compose 'multipart/alternative' entities must place the body parts in increasing order of preference, that is, with the preferred format last."
> "In general, the best choice is the LAST part of a type supported by the recipient system's local environment."
> "Receiving user agents should pick and display the last format they are capable of displaying."

So the "text part must come first" rule is a *consequence*, not an independent rule: `text/plain` is the least-rich alternative, therefore it goes first; `text/html` goes last. RFC 2049 reinforces the receiving obligation: implementations must "Recognize the 'alternative' subtype, and avoid showing the user redundant parts of multipart/alternative mail."

**Failure mode.** Emitting `text/html` first and `text/plain` last. A strictly conformant client then renders the *plain text* and the HTML is never seen. This is the single most common "my HTML email shows up as plain text" bug, and it is silent — no error is produced anywhere in the pipeline.

**Evidence.** Mozilla bug 574989, "Malformed multipart/alternative message with text/html part first only displays text/plain." The bug explicitly records that "Thunderbird's behavior is strictly compliant with sec. 5.1.4 of RFC 2046" and that the *sender* was at fault; the resolution (shipped in Thunderbird 49.0, roughly six years after filing) was a leniency heuristic that prioritises alternatives by type and user preference rather than blindly taking the last. `https://bugzilla.mozilla.org/show_bug.cgi?id=574989`

**Design implication.** A library must not accept an arbitrary ordered list of alternatives from the caller and serialize it in call order. Either (a) sort alternatives by a built-in richness ranking before serialization, or (b) provide a typed API (`text` and `html` fields, not `parts[]`) so the ordering is not expressible incorrectly. Additionally, mid-stream insertion is a live hazard: Mozilla bugs 101719 and 568574 both concern **third parties (a sanitizer, an antivirus) appending a part to an existing `multipart/alternative`**, which under the last-wins rule silently becomes the displayed content. `https://bugzilla.mozilla.org/show_bug.cgi?id=101719`, `https://bugzilla.mozilla.org/show_bug.cgi?id=568574`

---

## B.2 multipart/related — root part, `start`, `type`

**RFC rule.** RFC 2387 §3.1–3.2, verified:

> "The type parameter must be specified and its value is the MIME media type of the 'root' body part." — **`type` is required.**
> "The start parameter, if given, is the content-ID of the compound object's 'root'. If not present the 'root' is the first body part in the Multipart/Related entity."

So `Content-Type: multipart/related; type="text/html"; boundary=...` is the minimum; `start="<id>"` is only needed when the root is *not* first.

**Failure mode.** Three distinct ones. (1) Omitting `type` — technically non-conformant; some agents fall back to treating the first part as root anyway, so it often "works," which is why it persists. (2) Putting the images *before* the HTML without a `start` parameter — the first image becomes the root, and the client renders a bare image with the HTML treated as a subordinate resource. (3) Supplying a `start` value that does not exactly match any part's `Content-ID` (usually an angle-bracket mismatch, see B.3), leaving the root undefined.

**Evidence.** RFC 2387 §3.1, §3.2 at `https://www.rfc-editor.org/rfc/rfc2387.txt`. RFC 2046 confirms nesting is legal and that each level needs its own boundary: "The use of a media type of 'multipart' in a body part within another 'multipart' entity is explicitly allowed." `https://www.rfc-editor.org/rfc/rfc2046.txt`

---

## B.3 `cid:` references (RFC 2392)

**RFC rule.** RFC 2392, verified verbatim:

> "cid-url = 'cid' ':' content-id"
> "A 'cid' URL is converted to the corresponding Content-ID message header [MIME] by removing the 'cid:' prefix, converting the % encoded character to their equivalent US-ASCII characters, and enclosing the remaining parts with an angle bracket pair, '<' and '>'."
> Example: `"cid:foo4%25foo1@bar.net"` corresponds to `Content-ID: <foo4%25foo1@bar.net>`

So the header carries angle brackets; the URL does not. Reserved characters must be `%hh`-escaped in the URL form. RFC 2045 §7 additionally requires: "Content-ID values must be generated to be world-unique."

**Failure mode.** The single most frequent MIME bug in HTML-email code: writing `<img src="cid:<logo@example.com>">` (brackets leaked into the URL) or emitting `Content-ID: logo@example.com` (brackets omitted from the header). Either way the reference does not resolve and the client shows a broken image *and* usually also surfaces the image as a loose attachment. A second failure: generating non-unique Content-IDs (e.g. `cid:image1`, `cid:image2` reused across messages), which breaks caching and can cause the wrong image to render in clients that cache by Content-ID.

**Evidence.** `https://www.rfc-editor.org/rfc/rfc2392.txt`; RFC 2045 §7 at `https://www.rfc-editor.org/rfc/rfc2045.txt`. Symfony Mime's API models the split correctly — the second argument of `DataPart` is documented as "the image name ('Content-ID' in the MIME standard)" and is referenced as `<img src="cid:logo">`, with `setContentId('footer-signature@my-app')` available for an explicit ID. `https://symfony.com/doc/current/mailer.html`

**Design implication.** The API should take a bare token and own bracket placement on both sides. Never accept a raw `Content-ID` header string from the caller and never let the caller hand-write the `cid:` URL.

---

## B.4 The canonical nesting structure

**Rule.** No single RFC states the canonical tree; it is the composition of B.1 (alternative = ordered by richness), B.2 (related = HTML root plus its resources), and RFC 2046's rule that `multipart/mixed` is the container for things that are simply "several parts." The structure that satisfies all three simultaneously is:

```
multipart/mixed
├── multipart/alternative
│   ├── text/plain                      (least rich — first)
│   └── multipart/related; type="text/html"
│       ├── text/html                   (root)
│       ├── image/png  Content-ID: <logo@…>       Content-Disposition: inline
│       └── image/png  Content-ID: <sig@…>        Content-Disposition: inline
└── application/pdf     Content-Disposition: attachment; filename="…"
```

**Why `related` nests *inside* `alternative` and not the other way round.** The alternation is between two renderings of the *same* message (plain vs. rich). The HTML rendering is not one part, it is a compound object (HTML + its inline resources). So the compound object is one alternative. Inverting it — `related(alternative(text,html), images)` — makes the images siblings of the alternation rather than resources of the HTML branch, and a client that selects the `text/plain` alternative is then left holding orphan image parts, which it will surface as attachments.

**Failure modes.**
- **Flattening to `multipart/mixed` only** (text, html, image, pdf as four siblings): the client has no signal that text and html are alternatives, so many render *both* — the user sees the plain-text body followed by the HTML body.
- **Collapsing when parts are absent.** If there are no attachments, the outer `mixed` must be dropped; if there are no inline images, the `related` must be dropped; if there is no plain-text part, the `alternative` must be dropped. Libraries that always emit the full four-level tree produce single-child multiparts, which are legal but confuse some clients and inflate size.
- **Attachments inside `related`.** A PDF placed in the `related` container is a *resource of the HTML*, not an attachment; clients differ on whether to list it.

**Evidence.** RFC 2046 §5.1.1 nesting permission and §5.1.4 alternative semantics (`https://www.rfc-editor.org/rfc/rfc2046.txt`); RFC 2387 root semantics (`https://www.rfc-editor.org/rfc/rfc2387.txt`); RFC 2049 conformance requirement to treat unrecognized multipart subtypes as `mixed` (`https://www.rfc-editor.org/rfc/rfc2049.txt`).

---

## B.5 Inline vs. attachment rendering; Outlook specifics

**RFC rule.** RFC 2183, verified:

> §2.1: "A bodypart should be marked 'inline' if it is intended to be displayed automatically upon display of the message."
> §2.2: "Bodyparts can be designated 'attachment' to indicate that they are separate from the main body of the mail message, and that their display should not be automatic, but contingent upon some further action of the user."
> §2: "In its absence, the MUA may use whatever presentation method it deems suitable."
> §2.8: "Unrecognized disposition types should be treated as 'attachment'."

So `Content-Disposition` is advisory. There is **no** conformance requirement that a client honour `inline`.

**Failure mode.** Inline images arriving in the recipient's attachment list. Practically this happens when: the image is not inside a `multipart/related` whose root is the referencing HTML; or the `cid:`/`Content-ID` pair does not match (B.3); or `Content-Disposition: inline` is missing entirely; or the HTML never references the `cid:` at all. Because the disposition is advisory, a client that finds an unreferenced part will list it regardless of what the disposition says.

**Evidence.** RFC 2183 at `https://www.rfc-editor.org/rfc/rfc2183.txt`. Microsoft documents the symptom directly — "You receive an e-mail message that has an inline image. When you open the e-mail message in Microsoft Outlook 2010 or Outlook 2013, the image is displayed as an attachment." (The archived page served to this session contained only the Symptoms section; the Cause/Resolution sections were not present in the fetched content, so the mechanism is **not verified from Microsoft's own text**.) `https://learn.microsoft.com/en-us/outlook/troubleshoot/user-interface/inline-image-in-email-displayed-as-attachment`. A concrete implementation-side report of the same class: Chatwoot issue 11948, "Inline CID images without Content-Disposition are not rendered as inline attachments." `https://github.com/chatwoot/chatwoot/issues/11948`

**Outlook-specific.** The dominant Outlook-specific behaviour is not disposition handling but **TNEF** — see B.19.

---

## B.6 Boundary generation

**RFC rule.** RFC 2046 §5.1.1, verified verbatim:

> "Boundary delimiters must not appear within the encapsulated material, and must be no longer than 70 characters, not counting the two leading hyphens."
> "The boundary delimiter MUST NOT appear inside any of the encapsulated parts, on a line by itself or as the prefix of any line."
> Grammar: `boundary := 0*69<bchars> bcharsnospace`, with `bcharsnospace := DIGIT / ALPHA / "'" / "(" / ")" / "+" / "_" / "," / "-" / "." / "/" / ":" / "=" / "?"`
> "The CRLF preceding the boundary delimiter line is conceptually attached to the boundary so that it is possible to have a part that does not end with a CRLF."

Note the exact character set: **space is permitted in the interior** (`bchars` includes it) but not as the final character, and `&`, `%`, `!`, `#`, `$`, `*`, `;`, `<`, `>`, `@`, `[`, `]`, `^`, `` ` ``, `{`, `|`, `}`, `~` are **not** in the set. Also note the limit is **70 characters excluding** the two leading hyphens, so the full delimiter line is at most 72 characters.

**Failure mode.**
- **Boundary collides with body content.** If a boundary string happens to appear at the start of a line inside a part, a parser splits the message there. The part after the false boundary is misparsed or the message truncates. This is not hypothetical for forwarded mail: forwarding a message that itself contains MIME text can re-introduce a previously-used boundary.
- **Nested multiparts reusing the same boundary.** Legal-looking, catastrophic in practice — the inner boundary terminates the outer multipart.
- **Over-length boundary** (>70 chars) — rejected or truncated by strict parsers.
- **Illegal characters** — a boundary containing e.g. `@` or `%` violates `bchars`; some parsers require quoting, and unquoted illegal characters can terminate parameter parsing early.

**Determinism vs. randomness.** The "must not appear in body" rule can be satisfied two ways: (a) generate randomly with enough entropy that collision probability is negligible, or (b) scan the fully-assembled body and regenerate on collision. Every library surveyed takes approach (a):
- **Symfony Mime** — verified source: `return $this->boundary ??= strtr(base64_encode(random_bytes(6)), '+/', '-_');` — 6 cryptographic random bytes, base64, URL-safe substitution, memoised. Note `random_bytes(6)` = 48 bits of entropy and the `+/`→`-_` substitution exists precisely because `+` and `/`… `/` *is* legal in `bchars` but `+` is too; **[INFERENCE]** the substitution is more likely about avoiding quoting ambiguity than legality. `https://github.com/symfony/mime/blob/7.3/Part/AbstractMultipartPart.php`
- **Nodemailer / MailComposer** — `baseBoundary` is documented as "a shared base string used when generating unique MIME boundaries. Defaults to a random hex string" and `boundaryPrefix` as "a custom prefix for MIME boundary strings. Defaults to `'--_NmP'`". Both are caller-injectable. `https://nodemailer.com/extras/mailcomposer/`
- **Python `email`** — `make_related(boundary=None)` / `make_alternative(boundary=None)` / `make_mixed(boundary=None)`: "If *boundary* is specified, use it as the boundary string in the multipart, otherwise leave the boundary to be automatically created when it is needed (for example, when the message is serialized)." The auto-generation mechanism is *not documented*. `set_boundary()` can override and notably "Preserves the order of the *Content-Type* header in the list of headers." `https://docs.python.org/3/library/email.message.html`
- **MimeKit** — `Multipart.Boundary` "gets or sets the boundary parameter on the Content-Type header"; settable, throws `ArgumentNullException` on null. Auto-generation behaviour is not documented on that page. `https://mimekit.net/docs/html/P_MimeKit_Multipart_Boundary.htm`

**Evidence.** `https://www.rfc-editor.org/rfc/rfc2046.txt` plus the four library sources above.

---

## B.7 Content-Transfer-Encoding selection

**RFC rule.** RFC 2045, verified:

> `mechanism := "7bit" / "8bit" / "binary" / "quoted-printable" / "base64" / ietf-token / x-token`
> **7bit:** "'7bit data' refers to data that is all represented as relatively short lines with 998 octets or less between CRLF line separation sequences. No octets with decimal values greater than 127 are allowed and neither are NULs."
> **8bit:** same 998-octet line rule, "but octets with decimal values greater than 127 may be used."
> **Composite types:** "it is EXPRESSLY FORBIDDEN to use any encodings other than '7bit', '8bit', or 'binary' with any composite media type, i.e. one that recursively includes other Content-Type fields." (§6.4: "If an entity is of type 'multipart' the Content-Transfer-Encoding is not permitted to have any value other than '7bit', '8bit' or 'binary'.")
> **Base64:** "The encoded output stream must be represented in lines of no more than 76 characters each."
> **Quoted-printable rule (5):** "The Quoted-Printable encoding REQUIRES that encoded lines be no more than 76 characters long."
> **Quoted-printable rule (3), trailing whitespace:** "Octets with values of 9 and 32 MAY be represented as US-ASCII TAB (HT) and SPACE characters, respectively, but MUST NOT be so represented at the end of an encoded line."
> **Soft line break:** "An equal sign as the last character on a encoded line indicates such a non-significant ('soft') line break."
> **Binary:** "As of the initial publication of this document, there are no standardized Internet mail transports for which it is legitimate to include unencoded binary data in mail bodies."

**When 8BITMIME is unavailable.** RFC 5321 §2.4, verified: "the unextended SMTP service provides 7-bit transport only. An originating SMTP client that has not successfully negotiated an appropriate extension with a particular server... MUST NOT transmit messages with information in the high-order bit of octets." RFC 6152 defines the extension: EHLO keyword `8BITMIME`, `MAIL FROM:... BODY=8BITMIME`. Critically, RFC 6152 §3 states the line-length constraint survives: "although the content body contains arbitrary lines of octet-aligned material, the length of each line (number of octets between two CR-LF pairs) is still subject to SMTP server line length restrictions (which can allow as few as 1000 octets... on a single line)" — and that it "DOES NOT provide a means of transferring an object with the BINARY content-transfer-encoding."

**Failure mode.**
- **Choosing `8bit` and then submitting to a server that did not advertise `8BITMIME`.** The server may reject, or — worse — silently strip the high bit or convert the encoding downstream, which **breaks any DKIM body hash** computed before conversion.
- **Choosing `quoted-printable` for binary-ish content.** QP on data with a high proportion of non-printable octets inflates to ~300%, far worse than base64's 133%.
- **Choosing `base64` for mostly-ASCII text.** Costs 33% and, more importantly, makes the message unreadable to humans debugging raw output and defeats content filters.
- **Ignoring the 998-octet line limit even under `8bit`.** A single very long line (a minified HTML email with no line breaks is the classic case) exceeds 998 octets and can be wrapped by an intermediary — again breaking DKIM.
- **Applying base64 to a `multipart/*` container** — expressly forbidden, and a hard parse failure for conformant readers.

**Evidence.** `https://www.rfc-editor.org/rfc/rfc2045.txt`, `https://www.rfc-editor.org/rfc/rfc5321.txt`, `https://www.rfc-editor.org/rfc/rfc6152.txt`.

**Design implication.** CTE selection should be an automatic, content-inspecting decision (count non-ASCII ratio, check longest line, check for NULs) with an explicit override. Nodemailer exposes exactly this: `textEncoding` "Force a specific encoding for text parts: `quoted-printable` or `base64`," and `encoding` where "only `'base64'` and `'quoted-printable'` are applied as-is; other values trigger automatic detection." `https://nodemailer.com/message/`

---

## B.8 CRLF

**RFC rule.** RFC 5322 §2.1, verified: "Messages are divided into lines of characters. A line is a series of characters that is delimited with the two characters carriage-return and line-feed" (CR = 13, LF = 10). §3.5 is stricter still: **"CR and LF MUST only occur together as CRLF; they MUST NOT appear independently in the body."** RFC 2049 restates the canonical requirement for `text/*`: "lines must be delimited with CRLF delimiters."

**Failure mode.** Bare LF in generated output. On Unix this is the default of nearly every string-building path, and it "works" locally because most MTAs are lenient. It breaks in three specific places:

1. **Dot-stuffing.** RFC 5321 §4.5.2 transparency doubles a leading `.` on each *line*. If the serializer's notion of a line (LF) differs from the transport's (CRLF), a `.` that should have been stuffed is not, and the message truncates at that point — or a `\n.\n` sequence is read as end-of-data. The end-of-mail indicator is precisely `<CRLF>.<CRLF>`.
2. **DKIM.** RFC 6376 §5.3, verified: **"Bare CR or LF characters... MUST be converted to the SMTP-standard CRLF sequence before the message is signed."** If the library signs an LF-delimited buffer and the transport converts to CRLF, every body hash and header hash is wrong.
3. **The 998-octet limit.** Computed per line; if the counter counts LF-delimited lines but the wire is CRLF, the effective limit is off by one octet per line — usually harmless, occasionally the difference at the boundary.

**Evidence — real incident.** PHPMailer issue #1285: PHPMailer's `preSend()` set the line ending to LF for the `sendmail`/`mail` transports on Linux, while `DKIM_HeaderC()` and `DKIM_BodyC()` used the same `static::$LE`. The result was a body hash computed over LF-delimited content and a message delivered as CRLF, producing "DKIM Signature Is Not Valid" at every verifier. The reporter's finding: "if I remove the conditions at the beginning of `preSend()` and always set the line endings with `static::setLE(\"\\r\\n\")`, regardless of the mailer type or PHP_OS, the Body Hash and DKIM signature is generated correctly." `https://github.com/PHPMailer/PHPMailer/issues/1285`

**What libraries do.**
- **Nodemailer** exposes `newline`: "The line break style to use in the generated message. Valid values are `\r\n` (CRLF), `\n` (LF), or leave undefined to preserve the line breaks from your input." Note the default — *preserve input* — is the dangerous one. `https://nodemailer.com/extras/mailcomposer/`
- **Python `email`** defaults `Policy.linesep` to **`\n`**, not `\r\n`: "Default: `\n` (Python's internal line-ending discipline)... RFC compliance requires `\r\n`." `Generator.flatten(linesep=...)` overrides per-call. This means the *out-of-the-box* Python serialization is non-conformant on the wire and correctness depends on the caller passing `policy=SMTP` or `linesep='\r\n'`. `https://docs.python.org/3/library/email.policy.html`, `https://docs.python.org/3/library/email.generator.html`
- **MimeKit** exposes `FormatOptions.NewLineFormat` — "Get or set the new-line format." `https://mimekit.net/docs/html/T_MimeKit_FormatOptions.htm`

**Design implication.** The serializer's default should be CRLF, and the LF variant should be an explicit, named, documented deviation (for mbox/on-disk storage). Signing must operate on the *exact bytes that will be transmitted*, never on a pre-conversion buffer.

---

## B.9 Header folding and unfolding; the 78/998 limits

**RFC rule.** RFC 5322 §2.1.1, verified verbatim: **"Each line of characters MUST be no more than 998 characters, and SHOULD be no more than 78 characters, excluding the CRLF."** §2.2.3: "The general rule is that wherever this specification allows for folding white space (not simply WSP characters), a CRLF may be inserted before any WSP." Unfolding "removes any CRLF immediately followed by whitespace," and "Each header field should be treated in its unfolded form for further syntactic and semantic evaluation." §2.2 constrains the characters: field names are printable US-ASCII 33–126 excluding colon; field bodies are printable US-ASCII plus SP and HTAB, with CR/LF appearing only as part of a fold.

So: 998 is a MUST (hard), 78 is a SHOULD (soft). Folding is only legal **where the grammar allows FWS** — you cannot fold at an arbitrary column.

**Failure mode.**
- **Folding at a position the grammar does not permit** — e.g. inside a `quoted-string`, inside an `atom`, or inside a base64 parameter value. The unfolded result is then semantically different from what was intended, or the header fails to parse.
- **Folding without inserting a WSP after the CRLF** — the continuation line is then read as a new header field, or as the start of the body if it contains no colon. This is header injection by accident.
- **Not folding at all**, producing a Subject or a References line >998 characters. Some MTAs wrap it themselves at an arbitrary point, breaking DKIM and possibly splitting a UTF-8 sequence.
- **Refolding on parse-then-reserialize**, which silently changes bytes and invalidates a signature. Python's policy has `refold_source` precisely for this: values `none` / `long` / `all`, **default `long`** — "Source values with lines longer than `max_line_length` are refolded." **[INFERENCE]** The default therefore mutates any inbound header longer than 78 characters on round-trip; a library that must preserve signatures needs `refold_source='none'`. `https://docs.python.org/3/library/email.policy.html`

**Long attachment filenames** are the most common cause of an over-long header in practice, because the filename lands in `Content-Disposition` and (conventionally) `Content-Type; name=` — see B.11.

**Evidence.** `https://www.rfc-editor.org/rfc/rfc5322.txt`; `https://docs.python.org/3/library/email.policy.html` (`max_line_length` default 78, "Value of `0` or `None` indicates no line wrapping"); `https://mimekit.net/docs/html/T_MimeKit_FormatOptions.htm` (`MaxLineLength`).

---

## B.10 Encoded-words (RFC 2047)

**RFC rule.** RFC 2047, verified verbatim:

> **Length:** "An 'encoded-word' may not be more than 75 characters long, including 'charset', 'encoding', 'encoded-text', and delimiters." And "Each line of a header field that contains one or more 'encoded-word's is limited to 76 characters."
> **Where allowed:** Subject and Comments fields; extension message header fields; MIME body-part fields with `*text` bodies; user-defined `X-` headers; within comments delimited by `(` and `)`; within a `phrase` preceding an address in From/To/Cc.
> **Where FORBIDDEN (all MUST NOT):**
> — "An 'encoded-word' MUST NOT appear in any portion of an 'addr-spec'."
> — "An 'encoded-word' MUST NOT appear within a 'quoted-string'."
> — "An 'encoded-word' MUST NOT be used in a Received header field."
> — "An 'encoded-word' MUST NOT be used in parameter of a MIME Content-Type or Content-Disposition field"
> **Self-containment:** "The 'encoded-text' in an 'encoded-word' must be self-contained; 'encoded-text' MUST NOT be continued from one 'encoded-word' to another."
> **Multibyte:** "Each 'encoded-word' MUST represent an integral number of characters. A multi-octet character may not be split across adjacent 'encoded-word's."
> **Whitespace:** "When displaying a particular header field that contains multiple 'encoded-word's, any 'linear-white-space' that separates a pair of adjacent 'encoded-word's is ignored."

**Failure mode.**
- **Splitting a multibyte character across two encoded-words.** This is the canonical bug. A naive implementation encodes bytes, chunks the base64/QP output at 75 characters, and emits two encoded-words — cutting a 2- or 3-byte UTF-8 sequence in half. Because whitespace between adjacent encoded-words is ignored, the decoder concatenates two half-characters and produces mojibake. The chunking must be done on **character** boundaries, before encoding, with the 75-char budget computed backwards from the encoded length.
- **Encoding the local-part or domain of an address.** Producing `To: =?utf-8?B?...?=@example.com` is a MUST NOT violation and will not route.
- **Encoding a filename parameter with RFC 2047.** Also a MUST NOT — this is B.11, and it is the most widespread violation in deployed software because it is what Outlook accepts.
- **Emitting an encoded-word where the plain text was already ASCII** — harmless but noisy; some spam filters score it.
- **Failing to re-encode when a fold lands mid-encoded-word.** An encoded-word may not be split across lines; the fold must go *between* encoded-words.

**Evidence.** `https://www.rfc-editor.org/rfc/rfc2047.txt`. Real-world instance of exactly the multibyte-splitting failure: Mozilla bug 1532668, "Thunderbird breaks UTF-8 character within encoded words (violates RFC 2047) on RFC 2231 multiline filename generation" — for the Russian filename `Информационное письмо.pdf`, the UTF-8 sequence for `м` (`%D0%BC`) was split across `filename*1*` and `filename*2*`. Thunderbird itself displayed it correctly thanks to internal workaround code, so the bug was invisible to its own developers and only manifested for recipients on other clients. `https://bugzilla.mozilla.org/show_bug.cgi?id=1532668`. See also bug 486682, "Thunderbird creates invalid RFC2047 encoded Words in filename Headers with specific file length" — note *specific file length*, i.e. an off-by-one in the 75-character budget. `https://bugzilla.mozilla.org/show_bug.cgi?id=486682`

**Design implication.** Encoded-word emission must be a single, well-tested, character-aware routine used everywhere, never open-coded per header. Charset choice should default to UTF-8 with a fallback to US-ASCII when the value is already ASCII; MimeKit exposes `AllowMixedHeaderCharsets` for the case where different parts of one header want different charsets. `https://mimekit.net/docs/html/T_MimeKit_FormatOptions.htm`

---

## B.11 Filename encoding — RFC 2231 vs. RFC 2047-in-filename

**RFC rule.** RFC 2231, verified:

> **Continuation:** "The asterisk character ('*') followed by a decimal count is employed to indicate that multiple parameters are being used to encapsulate a single parameter value." The count starts at 0, increments with no gaps or leading zeros, and segments concatenate in order.
> **Charset/language:** "A single quote (''') is used to delimit the character set and language information at the beginning of the parameter value. Percent signs ('%') are used as the encoding flag." Form: `parameter*=charset'language'encoded-value`, with either charset or language allowed to be empty but the delimiters mandatory.
> **Combined:** "Character set and language information only appear at the beginning of a given parameter value" and "The first segment of a continuation MUST be encoded if language and character set information are given" — giving `filename*0*=utf-8''...`, `filename*1*=...`.
> **Rationale:** "MIME headers... are limited to 7bit US-ASCII, and the encoded-word mechanisms of RFC 2047 are not available to parameter values."

So the standards-correct way to express a non-ASCII attachment filename is `filename*` (RFC 2231), **never** `filename="=?utf-8?B?...?="` (RFC 2047), which RFC 2047 §5 explicitly forbids.

**Failure mode — and it is a genuine standards-vs-reality fork.** Mozilla bug 193439 records both sides:
- Mozilla/Thunderbird originally emitted RFC 2047 inside `filename`, which the reporter called "a clear violation of RFC 2231(RFC 2184) and RFC 822(STD 11)." Thunderbird could *read* RFC 2231 but *wrote* RFC 2047.
- The fix (2005) made RFC 2231 the default, gated by the `mail.strictly_mime_parm_folding` preference.
- Client compatibility as tested in that bug: **RFC 2231-compliant** — Pine, Evolution, KMail, Mutt. **Non-compliant** — Outlook, Outlook Express, Sylpheed, most webmail of the era.
- The killer detail: "**Outlook silently fails with RFC 2231 — converting filenames to generic names like 'ATT00045.txt' rather than displaying errors.**"

Mozilla bug 309566 is the downstream consequence, titled in full: "when sending attachment with long or multibyte filename and receiver uses e.g. Outlook, the filename is changed to att00XXX.xxx (MS and some other clients still doesn't support RFC2231)." Its findings: recipients on Outlook / Outlook Express receive attachments renamed to `att00XXX.xxx` or `UNNAMED.DAT`; "MS Outlook family... doesn't support RFC2231 correctly"; workarounds were (a) set `mail.strictly_mime.parm_folding` to 0 and violate the standard, (b) keep filenames short and ASCII, (c) install a Mozilla Japan patch that disables RFC 2231 compliance.

Roundcube's dev list shows the same fork institutionalised as a *configuration option* with three settings — full RFC 2231, mixed (`name` via RFC 2047 + `filename*` via RFC 2231, described there as "Thunderbird's default"), and full RFC 2047 — with a UI label reading "RFC 2047/2231 (MS Outlook)." The thread's own conclusion was that "RFC 2047/2231 are way too complex and hard to understand for an end-user" and that it should be a server-side-only setting.

**Evidence.**
`https://www.rfc-editor.org/rfc/rfc2231.txt` · `https://www.rfc-editor.org/rfc/rfc2047.txt` (the MUST NOT) · `https://bugzilla.mozilla.org/show_bug.cgi?id=193439` · `https://bugzilla.mozilla.org/show_bug.cgi?id=309566` · `https://lists.roundcube.net/hyperkitty/list/dev@lists.roundcube.net/thread/CPN4BVPVWYO4MTVDQMLTNCAUBMPN6HY6/`

**Caveat on currency.** Bugs 193439 and 309566 date from the Outlook 2003/2007 era. **This corpus contains no 2020s-era verified evidence on whether current Outlook/Microsoft 365 accepts RFC 2231 `filename*`.** That is a specific, high-value gap: it determines whether the "emit both `name=` RFC 2047 and `filename*` RFC 2231" belt-and-braces strategy is still required or is now legacy cruft. **Marked as unverified.**

**Design implication.** MimeKit models the fork as a first-class option: `FormatOptions.ParameterEncodingMethod` "specifies the encoding technique applied to Content-Type and Content-Disposition parameter values," alongside `AlwaysQuoteParameterValues`. That is the right shape — a library should have a *named compatibility profile*, not a boolean. `https://mimekit.net/docs/html/T_MimeKit_FormatOptions.htm`

---

## B.12 Content-Disposition: inline vs. attachment, and when it is ignored

**RFC rule.** RFC 2183 §2 (verified): "In its absence, the MUA may use whatever presentation method it deems suitable." §2.3 on `filename`: "The sender may want to suggest a filename to be used if the entity is detached and stored in a separate file," but "The presence of the filename parameter does not force an implementation to write the entity to a separate file." §2.8: "Unrecognized disposition types should be treated as 'attachment'."

**Security requirements that are frequently skipped.** RFC 2183 §2.3 imposes obligations on the *receiver* that a sending library should mirror when it is also a parser: "The receiving MUA should not blindly use the suggested filename" and must check that it "conforms to local filesystem conventions, does not overwrite an existing file, and does not present a security problem." And, categorically: **"The receiving MUA SHOULD NOT respect any directory path information that may seem to be present in the filename parameter."**

**Failure mode.** Path traversal via a filename parameter (`../../etc/passwd`, `C:\Windows\...`) — a receiver-side vulnerability but one a sending library enables by allowing arbitrary filenames through unvalidated. PHPMailer's history includes exactly this family: CVE-2020-13625 is described in its SECURITY.md as a "filename escaping bug," and multiple entries concern `addAttachment()` accepting unfiltered paths, with the guidance that users "must avoid passing unsanitized user input to this function."

**Evidence.** `https://www.rfc-editor.org/rfc/rfc2183.txt` · `https://github.com/PHPMailer/PHPMailer/blob/master/SECURITY.md`

**Python's default is worth noting.** `EmailMessage.add_attachment()`: "If the added part has no *Content-Disposition* header, one is automatically added with the value `attachment`." That is a safe default and matches RFC 2183 §2.8. `https://docs.python.org/3/library/email.message.html`

---

## B.13 Message-ID

**RFC rule.** RFC 5322 §3.6.4, verified: "Though listed as optional in the table in section 3.6, every message SHOULD have a 'Message-ID:' field." And: **"The message identifier (msg-id) itself MUST be a globally unique identifier for a message. The generator of the message identifier MUST guarantee that the msg-id is unique."** The recommended construction: "A good method is to put the domain name on the right-hand side and combine current date/time with a sequential identifier on the left-hand side."

RFC 5322 §3.6 table: `message-id` min `0*`, max `1` — i.e. it may appear at most once, and the asterisk marks the SHOULD.

**Who generates it.** RFC 6409 (Message Submission), verified:
> §8.3 Add 'Message-ID': **"The MSA SHOULD add or replace the 'Message-ID' field, if it lacks it, or it is not valid syntax (as defined by [MESSAGE-FORMAT])."**
> §8.2 Add 'Date': "The MSA MAY add a 'Date' field to the submitted message, if it lacks it, or correct the 'Date' field if it does not conform to [MESSAGE-FORMAT] syntax."

So responsibility is shared: the client *should* set it; the submission server *should* fix it if absent or malformed. Note the asymmetry — Message-ID is SHOULD, Date is only MAY.

**Failure mode.**
- **Domain choice.** Using the local hostname (Python's `make_msgid()` default: "*domain* ... The default is the local hostname") leaks internal infrastructure names into the public header and produces IDs whose right-hand side is not a real domain. Some receivers score that negatively; DMARC-adjacent tooling and some threading heuristics expect the RHS to match the From domain.
- **Non-uniqueness.** Counter-based or timestamp-only IDs collide across processes or machines. Gmail and other providers **deduplicate on Message-ID** — sending two distinct messages with the same ID can cause the second to disappear silently.
- **Provider replacement.** Symfony documents this explicitly: "Some mailer providers change the `Message-Id` when sending the email. The `getMessageId()` method from `SentMessage` always returns the final ID of the message — whether it's the original random ID generated by Symfony or a new one generated by the provider." A system that stores its locally-generated ID for later threading or webhook correlation will mismatch. This is a real product requirement: **the send result must return the ID that actually shipped.**
- **Threading breakage.** RFC 5322 §3.6.4: In-Reply-To carries the parent's Message-ID; References carries the parent's References plus the parent's Message-ID; if the parent has no References but has a single-identifier In-Reply-To, use that plus the parent's Message-ID. Getting this wrong fragments threads in every client.

**What libraries do.**
- **Symfony Mime** — verified source: `bin2hex(random_bytes(16)) . strstr($sender->getAddress(), '@')`, where the sender is `Sender` if present else the first `From`, throwing `LogicException` if neither exists. 128 bits of entropy, RHS = the sender's actual domain. `getPreparedHeaders()` adds it only if absent: `if (!$headers->has('Message-ID')) { $headers->addIdHeader('Message-ID', $this->generateMessageId()); }` and likewise `if (!$headers->has('Date')) { $headers->addDateHeader('Date', new \DateTimeImmutable()); }`. `https://github.com/symfony/mime/blob/7.3/Message.php`
- **Nodemailer** — `messageId`: "A custom `Message-ID` value. If omitted, one is generated automatically." `date`: "A custom date for the `Date` header. Defaults to the current UTC time." `https://nodemailer.com/message/`, `https://nodemailer.com/extras/mailcomposer/`
- **Python** — `email.utils.make_msgid(idstring=None, domain=None)`; domain defaults to local hostname; *idstring* "is a string used to strengthen the uniqueness of the message id." The docs do **not** state what the ID is built from. There is **no** auto-injection: the caller must set the header. `https://docs.python.org/3/library/email.utils.html`
- **MimeKit** — `MimeUtils.GenerateMessageId()` and `MimeUtils.GenerateMessageId(String domain)`. `MimeMessage.MessageId` docs say "GenerateMessageId can be used to generate this value" and do **not** document automatic generation on write — **[INFERENCE]** implying the caller is responsible, though this was not confirmed against MimeKit source. `https://mimekit.net/docs/html/P_MimeKit_MimeMessage_MessageId.htm`, `https://mimekit.net/docs/html/T_MimeKit_Utils_MimeUtils.htm`

---

## B.14 Date header

**RFC rule.** RFC 5322 §3.6 table, verified: **`orig-date` min 1, max 1 — required.** Together with `from` (min 1, max 1), these are the only two mandatory fields. §3.6.1: "The origination date field consists of the field name Date followed by a date-time specification."

RFC 6409 §8.2 makes the MSA's repair *optional* ("MAY add"), so a library cannot rely on the submission server to supply a missing Date.

**Failure mode.**
- **Omitting Date entirely** — produces a message that violates a MUST-level requirement; many clients then display "no date" or fall back to the received time, and some filters score it as spam.
- **Obsolete timezone names.** RFC 5322's `obs-zone` production still permits `UT`, `GMT`, `EST`, `EDT`, `CST`, `CDT`, `MST`, `MDT`, `PST`, `PDT` and single-letter military zones. Emitting these is legal-but-obsolete and ambiguous; the numeric `+0000`/`-0700` form is the correct modern output. Note the military single-letter zones were defined with the *wrong sign* in RFC 822 and RFC 5322 instructs that they be treated as `-0000`.
- **`-0000` vs `+0000`.** These are not the same: `-0000` means the time is UTC but the *actual originating timezone is unknown/withheld*. Python's `formatdate()` defaults to producing `-0000` (documented example: `Fri, 09 Nov 2001 01:08:47 -0000`) unless `localtime=True` or `usegmt=True`. **[INFERENCE]** A library that always emits `-0000` is discarding real timezone information the caller had; one that emits the caller's local offset leaks the sender's location. This should be an explicit, documented choice.
- **Non-monotonic or future dates** — clients sort by Date; a clock-skewed sender pins its message to the top or bottom of every inbox.

**Evidence.** `https://www.rfc-editor.org/rfc/rfc5322.txt` · `https://www.rfc-editor.org/rfc/rfc6409.txt` · `https://docs.python.org/3/library/email.utils.html` (`formatdate(timeval=None, localtime=False, usegmt=False)`)

---

## B.15 Custom/X- headers, duplicates, ordering, trace headers

**RFC rule.** RFC 5322 §3.6 table, verified — maxima matter:

| Field | Min | Max |
|---|---|---|
| `orig-date` | 1 | 1 |
| `from` | 1 | 1 |
| `reply-to`, `to`, `cc`, `bcc`, `subject` | 0 | 1 |
| `message-id`, `in-reply-to`, `references` | 0* | 1 |
| `comments`, `keywords`, `optional-field` | 0 | **unlimited** |
| `trace` | 0 | **unlimited** (block prepended) |
| `resent-date` | 0* | unlimited* (one per resent block) |

So the fields that **may legitimately repeat** are: `Comments`, `Keywords`, any `optional-field` (i.e. any `X-*` or otherwise unregistered field), the trace fields, and the Resent-* fields (once per resent block). Everything else is capped at one.

§3.6.7 Trace Fields: "The trace fields are a group of header fields consisting of an optional 'Return-Path:' field, and one or more 'Received:' fields." Trace blocks are **prepended**, so the topmost `Received:` is the most recent hop — ordering is semantically load-bearing.

§3.6.6 Resent Fields: "Resent fields SHOULD be added to any message that is reintroduced by a user into the transport system. A separate set of resent fields SHOULD be added each time this is done." "When resent fields are used, the 'Resent-From:' and 'Resent-Date:' fields MUST be sent. The 'Resent-Message-ID:' field SHOULD be sent." And critically: **"Resent fields are strictly informational. They MUST NOT be used in the normal processing of replies or other such automatic actions on messages."**

§3.6.8 / §2.2: field names are printable US-ASCII 33–126 excluding colon; field bodies are printable US-ASCII plus SP/HTAB with CR/LF only in folds.

**Failure mode.**
- **A header API keyed by a map/dictionary** silently makes duplicate `Comments`, `Keywords`, `X-*` and `Received` impossible, and silently *permits* a duplicate `From` or `Subject` if the map is later flattened wrongly. A duplicate `From` or `Subject` is a real security issue, not just a conformance one: different agents in the chain may read different instances (the classic "inconsistent header" spoofing vector).
- **Prepending vs. appending trace headers.** Appending a `Received:` inverts the hop order and corrupts path analysis.
- **Reordering headers on serialization.** DKIM signs a specific header list in a specific order; reordering after signing invalidates the signature. Python's `set_boundary()` documents that it "Preserves the order of the *Content-Type* header in the list of headers (unlike deleting and re-adding the header)" — evidence that order preservation is a known, deliberate concern.
- **The `X-` prefix itself is deprecated** by RFC 6648 for new headers, though the RFC 5322 `optional-field` production accepts any name.

**Evidence.** `https://www.rfc-editor.org/rfc/rfc5322.txt` · `https://docs.python.org/3/library/email.message.html`

Nodemailer's API shows the correct shape here: `headers` "supports both object format and array format for multiple values," plus `normalizeHeaderKey` for canonicalising case. `https://nodemailer.com/message/`

---

## B.16 Bcc removal and per-recipient copies

**RFC rule.** RFC 5322 §3.6.3, verified: **"There are three ways in which the Bcc field is used"** —
1. Bcc removed before transmission to the primary (To/Cc) recipients;
2. separate copies sent to Bcc recipients, each showing only that recipient's own address in the Bcc field;
3. separate messages sent to each Bcc recipient individually.

The table entry is `bcc: 0..1`.

**Failure mode.**
- **Bcc left in the serialized message.** The single most damaging privacy bug in email software: every recipient sees the blind list. It happens when the library treats the message body of `Bcc:` as "just another header" and the envelope is built separately.
- **Bcc silently dropped from the envelope.** The mirror-image bug: removing the header *and* forgetting to add the addresses to `RCPT TO`, so blind recipients get nothing and no error is raised.
- **Strategy 2 or 3 implemented naively.** Producing per-recipient copies means producing *different bytes per recipient*, which (a) multiplies serialization cost, (b) means the Message-ID must be decided — same across copies (breaks dedup semantics) or different (breaks correlation), and (c) requires re-signing DKIM per copy.

**Evidence.** `https://www.rfc-editor.org/rfc/rfc5322.txt`

**Library evidence.** Nodemailer's MailComposer exposes `keepBcc` — "Set on the compiled message to retain the Bcc header in output, useful for archiving scenarios" — i.e. removal is the default and retention is an explicit opt-in for a named use case. That is the right default polarity. `https://nodemailer.com/extras/mailcomposer/`

**Design implication.** The **envelope must be a distinct, first-class concept from the headers.** Nodemailer models this with a separate `envelope` option. A library where `bcc` is only a header field cannot implement any of RFC 5322's three strategies correctly.

---

## B.17 Empty bodies, headers-only messages, attachment-only messages

**RFC rule.** RFC 5322 §3.5, verified: **"A message consists of header fields, optionally followed by a message body."** The body "is separated from the header section by an empty line (i.e., a line with nothing preceding the CRLF)." So a headers-only message is valid; even the separating blank line is part of the optional body construct in the grammar.

RFC 2046 §5.1.1: a body part with no headers defaults to `text/plain` outside a digest ("In the absence of a Content-Type header... it is assumed to be 'message/rfc822' in a 'multipart/digest' and 'text/plain' otherwise"). And the CRLF-attachment rule matters here: "The CRLF preceding the boundary delimiter line is conceptually attached to the boundary so that it is possible to have a part that does not end with a CRLF" — this is exactly what makes a **zero-length body part** representable.

RFC 6376 §3.4.3 covers the DKIM edge: "a completely empty or missing body is canonicalized as a single 'CRLF.'"

**Failure mode.**
- **Emitting a `multipart/mixed` with a single child** when the caller supplied only an attachment and no body. Legal but wasteful, and some clients render the wrapper oddly.
- **Emitting `Content-Type: multipart/mixed` with zero parts** — the message has a boundary that never appears, and parsers disagree on the result.
- **Off-by-one on the final CRLF.** Because the CRLF before a boundary belongs to the boundary, a serializer that unconditionally appends CRLF after each part's content produces a part with a spurious trailing blank line. For a *signed* message this changes the body hash. MimeKit exposes `EnsureNewLine` — "Get or set whether the formatter should ensure that messages end with a new-line sequence" — because this is genuinely ambiguous.
- **Attachment-only messages** with no text part at all: many clients render a blank body and some spam filters penalise heavily. **[INFERENCE]** A library should probably warn, not silently emit.

**Evidence.** `https://www.rfc-editor.org/rfc/rfc5322.txt` · `https://www.rfc-editor.org/rfc/rfc2046.txt` · `https://www.rfc-editor.org/rfc/rfc6376.txt` · `https://mimekit.net/docs/html/T_MimeKit_FormatOptions.htm`

---

## B.18 Large attachments — memory, inflation, limits, BDAT

**Rules.** Base64 (RFC 2045) expands 3 octets to 4 characters = **+33.3%**, plus a CRLF per 76 characters ≈ a further +2.6%, so the wire cost of a binary attachment is roughly **1.37×** its byte size once line breaks are counted. Quoted-printable on binary data is far worse (up to 3× for high-entropy content).

Provider limit, verified from Google's own documentation: for personal Gmail accounts "the limit is 25 MB"; work/school limits are administrator-set; when an attachment exceeds the limit "Gmail automatically removes the attachment and adds it as a Google Drive link in the email." `https://support.google.com/mail/answer/6584`

**[INFERENCE]** Because the 25 MB limit is applied to the *encoded* message, the practical raw-file ceiling is approximately 25 / 1.37 ≈ 18 MB. This is arithmetic on the verified 25 MB figure and the verified base64 expansion ratio, not a documented Google statement.

**Chunked transfer.** RFC 3030, verified: the CHUNKING extension defines `BDAT SP chunk-size [SP end-marker] CRLF`, where "The BDAT command takes one required argument, the exact length of the data segment in octets." Its motivation is stated as "there is a performance-based desire to eliminate the requirement that the message be scanned for 'CR LF . CR LF' sequences upon sending and receiving to detect the end of message" — i.e. **BDAT removes the need for dot-stuffing entirely** (see B.8). BINARYMIME "can only be used with the 'CHUNKING' service extension," adds `BODY=BINARYMIME` to MAIL, and a server accepting it "agrees to preserve all bits in each octet passed using the BDAT command." Servers offering BDAT "MUST continue to support the regular SMTP DATA command."

**Failure mode.**
- **Buffering the whole encoded message in memory.** A 20 MB attachment becomes ~27 MB encoded, plus intermediate string copies. In garbage-collected runtimes this routinely triples again. Serialization must be streaming, and base64 encoding must be incremental with correct 76-character line breaking across chunk boundaries — the line-break state must persist between chunks, which is the specific bug streaming encoders get wrong.
- **Reading the attachment twice** — once to decide the CTE, once to encode. For a stream source this is impossible or expensive; the CTE decision must be made from metadata (declared MIME type) or from a bounded prefix.
- **Not using CHUNKING when available**, paying the dot-stuffing scan on every byte.
- **Silently exceeding the provider limit**, producing a 552 rejection after the entire payload has been uploaded.

**Evidence.** `https://www.rfc-editor.org/rfc/rfc2045.txt` · `https://www.rfc-editor.org/rfc/rfc3030.txt` · `https://support.google.com/mail/answer/6584`

Note that `nodemailer/mailparser`'s README frames its own value proposition in exactly these terms — "an advanced email parser for Node.js" that processes MIME as **streams** and is "designed to handle large messages efficiently." `https://github.com/nodemailer/mailparser`

---

## B.19 Interop landmine — Exchange/Outlook TNEF (winmail.dat)

**Mechanism, verified from Microsoft.** "Outlook uses Transport Neutral Encapsulation Format (TNEF) to package message information." Of Outlook's three composition formats — HTML (default), Plain Text, Rich Text — **only Rich Text produces TNEF**. When a TNEF message reaches a non-Microsoft client, a `Winmail.dat` attachment is added containing:

> "The formatted text version of the message (for example, font information and colors), OLE objects (for example, embedded pictures and embedded Microsoft Office documents), Special Outlook features (for example, custom forms, voting buttons, and meeting requests), Regular file attachments that were added to the original message"

Microsoft also notes a privacy consequence: "the path of your personal folders (.pst) file and your sign-in name are embedded in the **Winmail.dat** file."

Non-Outlook recipients see the plain-text body plus an unopenable `Winmail.dat` (or `ATT00008.DAT`). Microsoft's remedy is sender-side configuration: File → Options → Mail → "Compose messages in this format" → HTML or Plain Text, or per-message via the Format Text tab.

**Failure mode for a library.** This is primarily an *inbound* problem: **real attachments sent by Outlook users arrive encapsulated inside `winmail.dat` and are invisible to a naive MIME parser.** A library that claims to extract attachments must either decode TNEF or explicitly document that it does not. It is secondarily an outbound problem in that a library cannot prevent an Exchange relay from re-encapsulating a message it forwards to an internal recipient.

**Evidence.** `https://learn.microsoft.com/en-us/troubleshoot/outlook/message-body/how-tnef-affects-email-messages` · corroborating community documentation at `https://dwheeler.com/essays/microsoft-outlook-tnef.html` · Microsoft's per-domain remote-domain format control at `https://learn.microsoft.com/en-us/exchange/troubleshoot/send-emails/how-to-specify-email-message-format`

**Prior art.** MimeKit advertises TNEF support in its own repository description: "A .NET MIME creation and parser library with support for S/MIME, PGP, DKIM, **TNEF** and Unix mbox spools." `https://github.com/jstedfast/MimeKit` — **[INFERENCE]** its 310.1M NuGet downloads versus 260.4M for MailKit suggests TNEF-capable parsing is part of why the MIME layer is consumed standalone.

---

## B.20 Interop landmine — calendar invitations (`text/calendar; method=REQUEST`)

**Mechanism.** An iCalendar invitation is carried as a `text/calendar` part whose `method` parameter (`REQUEST`, `REPLY`, `CANCEL`, `COUNTER`) tells the client this is an actionable scheduling object rather than a file. The `method` parameter is what turns an attachment into an Accept/Decline card.

**Failure mode 1 — the `method` parameter gets stripped.** SwiftMailer issue #901: its Content-Type MIME-type filter removed the `method` parameter, so `Content-Type: text/calendar; charset="utf-8"; method=REQUEST` and `...; method=CANCEL` were reduced to bare `text/calendar`. Outlook then could not recognise or process the invitation or the cancellation. The issue's conclusion is that for `text/calendar` specifically, `method=REQUEST`/`method=CANCEL` "should be permitted in the Content-Type header rather than filtered as potential injection attacks." `https://github.com/swiftmailer/swiftmailer/issues/901`

**Failure mode 2 — the calendar part is placed inside `multipart/alternative` and vanishes.** Mozilla bug 505024: Outlook and Exchange commonly send invitations as an *alternative* (text/plain, text/html, text/calendar). Under the RFC 2046 "display one alternative" rule, Thunderbird without Lightning has no `text/calendar` renderer, falls back to HTML or plain text, and **silently discards the calendar part** — "the invitation is ignored"; "text/calendar leaves no trace whatsoever," with no attachment indicator at all. The same message sent as bare `text/calendar` or inside `multipart/mixed` displays correctly. The bug ran 7+ years and closed **WORKSFORME**; the workaround is the `mailnews.display.show_all_body_parts_menu` preference. `https://bugzilla.mozilla.org/show_bug.cgi?id=505024`

**The tension.** These two failure modes push in opposite directions. Outlook wants the invite as an alternative (that is how it produces and best consumes them); Thunderbird-class clients lose it entirely in that position. The widely-used compromise is to place the calendar part inside `multipart/alternative` **and** attach a copy as an `application/ics` (or `text/calendar` with `Content-Disposition: attachment; filename="invite.ics"`) part in an enclosing `multipart/mixed`, so a client that cannot render the alternative still surfaces a file the user can open. **[INFERENCE — this compromise structure is inferred from the two verified bug reports, not stated in either.**]

**Apple Mail.** The searches surfaced only user-forum reports of `.ics` files failing to display in Apple Mail (`https://discussions.apple.com/thread/8369767`, `https://discussions.apple.com/thread/250659885`) with no authoritative Apple documentation of the MIME conditions. **Apple Mail's specific ical part handling is UNVERIFIED in this corpus.**

---

## B.21 Deterministic serialization

**The requirement.** Byte-identical output for identical logical input requires that every source of nondeterminism be injectable. There are exactly four in a MIME serializer:

1. **Clock** → the `Date` header (and any `Received`/timestamp the library adds).
2. **RNG / Message-ID generator** → the `Message-ID` (and `Content-ID`s for inline parts).
3. **Boundary generator** → every `multipart/*` boundary.
4. **Line-ending and folding policy** → whether the same logical headers fold to the same bytes.

Anything else (part ordering, parameter ordering, header ordering, encoding choice) must additionally be deterministic *by construction*, not by hash-map iteration order.

**Library-by-library, verified:**

| Library | Clock (Date) | Message-ID | Boundary | Line endings | Line length | Verdict |
|---|---|---|---|---|---|---|
| **Nodemailer / MailComposer** | ✅ `date` — "A custom date for the `Date` header. Defaults to the current UTC time." | ✅ `messageId` — "A custom `Message-ID` value. If omitted, one is generated automatically." | ✅ **`baseBoundary`** — "A shared base string used when generating unique MIME boundaries. Defaults to a random hex string" — plus `boundaryPrefix` (default `'--_NmP'`) | ✅ `newline` — `\r\n`, `\n`, or preserve-input | — | **Fully injectable.** The only library surveyed that exposes a boundary *seed* as a documented public option. |
| **Python `email`** | ⚠️ Caller sets the header; `formatdate(timeval=…)` accepts an explicit time | ⚠️ `make_msgid(idstring=…, domain=…)`; caller must set the header — no auto-injection | ⚠️ `make_mixed/alternative/related(boundary=…)` and `set_boundary()` accept an explicit value, but **auto-generation is undocumented** and there is no generator hook | ✅ `policy.linesep` (default **`\n`**) and `flatten(linesep=…)` | ✅ `policy.max_line_length` (default 78; 0/None = no wrapping); `Generator(maxheaderlen=…)` | **Deterministic only if the caller sets every value explicitly.** No injectable generators. `refold_source` (default `long`) mutates long inbound headers on round-trip. |
| **MimeKit** | ❌ not found in FormatOptions | ⚠️ `MimeUtils.GenerateMessageId()` / `(String domain)`; `MimeMessage.MessageId` settable — no generator injection point documented | ⚠️ `Multipart.Boundary` settable per-part; auto-generation undocumented | ✅ `FormatOptions.NewLineFormat` | ✅ `FormatOptions.MaxLineLength` | **Strongest *formatting* control** (`FormatOptions` also has `International`, `AllowMixedHeaderCharsets`, `HiddenHeaders`, `EnsureNewLine`, `ParameterEncodingMethod`, `AlwaysQuoteParameterValues`) but **no injectable clock/RNG/boundary generator**. |
| **Symfony Mime** | ❌ hardcoded — `if (!$headers->has('Date')) { $headers->addDateHeader('Date', new \DateTimeImmutable()); }` (caller can pre-set the header to avoid it) | ❌ hardcoded — `bin2hex(random_bytes(16)) . strstr($sender->getAddress(), '@')`, called from `getPreparedHeaders()` only when absent | ❌ hardcoded — `$this->boundary ??= strtr(base64_encode(random_bytes(6)), '+/', '-_')`; **private method, no setter, no injection point** | not exposed | not exposed | **Not deterministic.** Boundary generation is a `private` method reading `random_bytes()` directly. Date and Message-ID can be avoided only by pre-setting the headers. |

**Failure mode.** Without injectable generators you cannot: golden-file test a serializer; reproduce a customer's exact bytes from a bug report; verify a DKIM signature was computed over what you think it was; or diff two library versions' output. **[INFERENCE]** The Symfony pattern — a `private` boundary method calling the CSPRNG inline — is the specific anti-pattern; the Nodemailer pattern (`baseBoundary` as a documented seed) is the one to copy, because it preserves the uniqueness guarantee by default while making the whole output a pure function of (input, seed, clock, id).

**Evidence.** `https://nodemailer.com/extras/mailcomposer/` · `https://nodemailer.com/message/` · `https://docs.python.org/3/library/email.policy.html` · `https://docs.python.org/3/library/email.generator.html` · `https://docs.python.org/3/library/email.message.html` · `https://docs.python.org/3/library/email.utils.html` · `https://mimekit.net/docs/html/T_MimeKit_FormatOptions.htm` · `https://mimekit.net/docs/html/T_MimeKit_Utils_MimeUtils.htm` · `https://mimekit.net/docs/html/P_MimeKit_Multipart_Boundary.htm` · `https://github.com/symfony/mime/blob/7.3/Message.php` · `https://github.com/symfony/mime/blob/7.3/Part/AbstractMultipartPart.php`

---

## B.22 Header injection at the serialization layer

**RFC rule.** RFC 5322 §2.2 (verified): field bodies consist of printable US-ASCII plus SP and HTAB; CR and LF appear **only** as part of a fold (CRLF followed by WSP). §3.5: "CR and LF MUST only occur together as CRLF; they MUST NOT appear independently." Therefore **any** CR or LF in a header value that is not immediately followed by WSP is, by construction, a new header field — or, if followed by a second CRLF, the start of the message body.

**The attack surface, enumerated.** Every place a caller-supplied string reaches a header:
1. **Header values directly** — `Subject`, any custom `X-*`.
2. **Display names in addresses** — `"Alice\r\nBcc: attacker@evil"  <alice@example.com>`. Often overlooked because address parsing is assumed to sanitise.
3. **Attachment filenames** — reaching `Content-Disposition; filename=` and `Content-Type; name=`.
4. **Content-Type / Content-Disposition parameter values** generally.
5. **`Content-ID` / `cid:` values.**
6. **Structured-header sub-fields** — the Nodemailer case below.
7. **The envelope** (`MAIL FROM` / `RCPT TO`), where CRLF becomes *SMTP command* injection, which is strictly worse than header injection.

**Verified incidents.**
- **Nodemailer, GHSA-268h-hp4c-crq3.** Affected ≤ 8.0.8, patched in **8.0.9**, CVSS **5.4 (Moderate)**, no CVE assigned. Root cause: "The `list.*.comment` field is inserted into those prepared values without removing CR or LF characters." Affected fields: `list.help.comment`, `list.unsubscribe.comment`, `list.subscribe.comment`, `list.post.comment`, `list.owner.comment`, `list.archive.comment`, `list.id.comment`. A value of `ok\r\nX-Injected: yes` produces a standalone injected header. This is instructive: the *main* header values were sanitised; the **comment sub-field of a structured header** was not. `https://github.com/nodemailer/nodemailer/security/advisories/GHSA-268h-hp4c-crq3`
- **PHPMailer history**, from its own SECURITY.md: **CVE-2012-0796** — "an email header injection attack" in versions before 2.0.7 / 2.2.1; **CVE-2015-8476** — "an SMTP CRLF injection bug permitting arbitrary message sending" before 5.2.14. Also listed: CVE-2016-10033 and CVE-2016-10045 (remote code execution), CVE-2018-19296 (`phar://` path injection), CVE-2020-13625 (filename escaping), CVE-2020-36326, CVE-2021-3603, CVE-2021-34551. Packagist records **14 documented security advisories** for the package. `https://github.com/PHPMailer/PHPMailer/blob/master/SECURITY.md`, `https://packagist.org/packages/phpmailer/phpmailer`

**Failure mode.** Sanitising at the API boundary rather than at the serializer. Every API-boundary check is one that a new code path can bypass — as the Nodemailer `list.*.comment` case demonstrates precisely. **[INFERENCE]** The only durable design is a single choke point: *one* function writes a header line, and it rejects (not strips — rejects, so the bug surfaces) any CR or LF not part of a legal fold, for every header, every parameter, and every sub-field, with no bypass.

**Related mitigations worth noting.** Nodemailer ships `disableFileAccess` ("Prevents reading from the filesystem, failing with an `EFILEACCESS` error") and `disableUrlAccess` ("Prevents fetching from URLs, failing with an `EURLACCESS` error") specifically for processing untrusted message definitions — an explicit "untrusted input" mode. That is a good pattern for any library that resolves attachments from paths or URLs, and it is the direct mitigation for the PHPMailer `phar://`/path-injection CVE class. `https://nodemailer.com/message/`

---

## B.23 DKIM canonicalization interactions (cross-cutting)

Because DKIM amplifies almost every edge case above, the canonicalization rules are recorded here in full. RFC 6376, verified:

- **§3.4.1 simple header:** "The 'simple' header canonicalization algorithm does not change header fields in any way. Header fields MUST be presented to the signing or verification algorithm exactly as they are in the message being signed or verified." — so with `simple`, *any* byte change anywhere (refolding, reordering, whitespace) breaks the signature.
- **§3.4.2 relaxed header:** lowercase field names; "Unfold all header field continuation lines"; collapse WSP runs to a single SP; delete trailing WSP; delete WSP around the colon.
- **§3.4.3 simple body:** "ignores all empty lines at the end of the message body... converts '*CRLF' at the end of the body to a single 'CRLF'... a completely empty or missing body is canonicalized as a single 'CRLF.'"
- **§3.4.4 relaxed body:** ignore trailing WSP on each line, collapse internal WSP runs, ignore trailing empty lines, add a CRLF if the body lacks one.
- **§5.3:** "Bare CR or LF characters... MUST be converted to the SMTP-standard CRLF sequence before the message is signed."

**Cross-references.** This section is what makes B.8 (CRLF), B.9 (refolding), B.15 (header ordering), B.17 (trailing CRLF / `EnsureNewLine`), and B.16 (per-recipient copies must be re-signed) load-bearing rather than cosmetic.

Symfony's `DkimSigner` exposes the choices correctly — `DkimOptions()->bodyCanon('relaxed')->headerCanon('relaxed')->headersToIgnore(['Message-ID'])`. Note `headersToIgnore(['Message-ID'])`: this exists because providers rewrite Message-ID in transit (B.13), so signing it guarantees breakage with those providers. `https://symfony.com/doc/current/mailer.html`

**Evidence.** `https://www.rfc-editor.org/rfc/rfc6376.txt`

---

## B.24 Preamble, epilogue, and the MIME-unaware fallback

**RFC rule.** RFC 2046 §5.1.1, verified: "There appears to be room for additional information prior to the first boundary delimiter line and following the final boundary delimiter line." Implementations must ignore preamble and epilogue content. Senders conventionally place a note there for non-MIME readers. The close-delimiter is `CRLF dash-boundary "--"`.

**Failure mode.** Writing meaningful content into the preamble and expecting it to be seen (it will not be, by any conformant client); or a parser treating preamble text as a body part. Also: omitting the final `--` on the close-delimiter, which leaves the multipart unterminated — some parsers then consume the remainder of the message as part of the last body part.

**Evidence.** `https://www.rfc-editor.org/rfc/rfc2046.txt`

---

## B.25 Summary of unverified and unavailable items

**Unavailable (blocked or rate-limited, not estimated):**
1. All Stack Overflow tag counts and question-volume time series — `stackoverflow.com` and `api.stackexchange.com` both refused at the egress proxy (HTTP 403).
2. Closed-issue counts for every GitHub repository — GitHub Search API rate-limited.
3. Exact last-commit timestamps for all repositories except `nodemailer/nodemailer` — Atom feeds robots-disallowed.
4. Maven Central per-artifact download counts — not published by the registry; mvnrepository "usages" substituted.
5. `System.Net.Mail` download count — ships in the BCL, no package counter exists.
6. crates.io year-over-year download series — `/downloads` sub-endpoint not fetched.

**Verified-but-flagged discrepancies:** `symfony/mailer` total installs differ between `stats.json` (440,348,961) and the HTML page (438,768,636); `lettre`, `simple-java-mail` and `stalwartlabs/mail-parser` each show a later version on their package registry than on their GitHub page.

**Unverified claims (evidence not obtained; do not treat as established):**
1. Whether **current** Outlook / Microsoft 365 accepts RFC 2231 `filename*`. The Mozilla evidence (bugs 193439, 309566) is from the Outlook 2003/2007 era. This gates whether dual-encoding is still needed.
2. Microsoft's own stated **cause and resolution** for inline images rendering as attachments — the Learn page served only its Symptoms section.
3. **Apple Mail's** specific handling of `text/calendar` parts — only user-forum reports were found, no authoritative documentation.
4. Whether **MimeKit auto-generates** `Message-Id` and multipart boundaries on write — the docs pages describe the settable properties and `MimeUtils.GenerateMessageId()` but do not state auto-generation behaviour; this needs a source check.
5. Whether **Python's** automatic boundary generation is seeded or otherwise controllable — the mechanism is explicitly not documented.
6. The **compromise structure for calendar invites** (alternative + a mixed-level `.ics` attachment) is inferred from two bug reports, not documented in either.
