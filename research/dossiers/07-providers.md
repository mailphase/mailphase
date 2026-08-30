# Provider HTTP APIs, the State of SMTP, and the Unified-Abstraction Question

**Research corpus for product definition — Part 07**

**All web sources in this document were fetched and observed on 2026-08-30 (UTC)** unless a different observation date is stated inline. Where a fact could not be confirmed against current first-party documentation on that date, it is explicitly marked **UNVERIFIED**. No limit, quota, idempotency semantic, or retention window in this document is inferred, remembered, or extrapolated: each is either quoted from the page named in the bibliography or flagged.

A note on method and its limits. Several vendors now serve their developer documentation as client-rendered single-page applications (Mailjet's `dev.mailjet.com` is the worst offender; Microsoft's Tech Community blog is a close second). For those, plain HTTP fetches return only metadata and a Google Tag Manager stub. Where that happened I fell back to (a) the vendor's own documentation source repository where one exists publicly (Mailjet publishes `mailjet/api-documentation` on GitHub), or (b) a clearly-labelled secondary source with a publication date. Facts sourced that way are marked as such and should be treated as weaker evidence than a first-party doc page.

---

## PART A — Provider HTTP API semantics

### A.0 The five axes that actually differ

Before the per-provider detail, it is worth naming the axes on which these APIs genuinely diverge, because they are not the axes vendors market on. They are:

1. **Who owns the MIME.** Some APIs accept a structured object and build RFC 5322 themselves; some accept a raw MIME blob; a few accept either. This determines whether your library can control `Message-ID`, `Date`, header order, `Content-Transfer-Encoding`, inline `Content-ID` parts, and DKIM signing — and therefore whether you can guarantee the byte-level properties that the 2024/2025 bulk-sender rules now police.
2. **The recipient model.** "Recipients" means three incompatible things across this set: envelope recipients on one message (SES `Destination`, Postmark `To`), independent messages in one HTTP call (Postmark `/email/batch`, Mailjet `Messages[]`, Resend `/emails/batch`), and *personalisation envelopes* that are neither (SendGrid `personalizations`, Brevo `messageVersions`, SES `SendBulkEmail` entries).
3. **Result granularity.** Whether a single HTTP response tells you the fate of each recipient or only the fate of the request.
4. **Whether a retry is safe.** Only three of the eleven providers surveyed document any duplicate-suppression mechanism at all.
5. **How "did it arrive?" is answered.** Every dedicated ESP answers this asynchronously via webhooks and none answers it synchronously; the two mailbox-provider APIs (Graph, Gmail) do not answer it at all.

### A.1 Amazon SES v2

**Endpoints.** `POST /v2/email/outbound-emails` (`SendEmail`) and `POST /v2/email/outbound-bulk-emails` (`SendBulkEmail`).

**Structured vs raw — both, in one field.** SES v2 is unusual and, for our purposes, exemplary: the `Content` member is a discriminated union of three shapes.

- `Content.Simple` — `Subject{Data,Charset}`, `Body{Text{Data,Charset},Html{Data,Charset}}`, `Headers[{Name,Value}]`, and `Attachments[]` with the full per-part vocabulary: `FileName`, `ContentType`, `ContentDisposition`, `ContentTransferEncoding`, `ContentDescription`, `ContentId`, `RawContent`. The presence of `ContentId` means inline CID images are expressible without dropping to raw MIME — a relatively recent capability and one most competitors lack in their structured path.
- `Content.Raw.Data` — a blob that "must contain a properly formatted, raw email message, with appropriate header fields and message body encoding" (SES developer guide, *Sending raw email using the Amazon SES API v2*). Non-ASCII header content must use MIME encoded-word syntax `=?charset?encoding?encoded-text?=` with `Q` or `B` encoding. This is the successor to the v1 `SendRawEmail` action; the v1 action still exists but carries a lower size ceiling (below).
- `Content.Template` — `TemplateName` / `TemplateArn` / inline `TemplateContent{Subject,Text,Html}`, plus `TemplateData` (a JSON string), and its own `Headers` and `Attachments`.

Critically, the **envelope is separate from the headers** in the raw path: "When you use the Amazon SES API v2 `SendEmail` operation, the addresses you specify in the `Source` and `Destinations` parameters define the envelope sender and recipients, respectively." A library that supports raw MIME must therefore decide whether to derive the envelope from the headers or expose it separately — SES lets you do either, which is a capability, not a convenience.

**Recipient model.** `Destination{ToAddresses[], CcAddresses[], BccAddresses[]}`. One message, one envelope. The SES quotas page fixes **50 recipients per message** (a recipient being any To, CC or BCC address) and states that this limit is *not* adjustable.

**Per-recipient result — no for `SendEmail`, yes for `SendBulkEmail`.** `SendEmail` returns exactly `{"MessageId": "string"}` — one identifier for the whole call, regardless of how many of the 50 recipients were addressed. The whole request is accepted or rejected atomically at the API layer.

`SendBulkEmail` is the opposite and is the best per-destination result surface in this entire survey. It takes `BulkEmailEntries[]`, each with its own `Destination`, `ReplacementEmailContent.ReplacementTemplate.ReplacementTemplateData`, `ReplacementHeaders` (documented constraint: "Minimum number of 0 items. Maximum number of 15 items"), and `ReplacementTags`. It returns `BulkEmailEntryResults[]` of `{Status, MessageId, Error}`, and — unusually — SES documents the complete `Status` enumeration with per-value semantics:

`SUCCESS`, `MESSAGE_REJECTED` ("rejected because it contained a virus"), `MAIL_FROM_DOMAIN_NOT_VERIFIED`, `CONFIGURATION_SET_NOT_FOUND`, `TEMPLATE_NOT_FOUND`, `ACCOUNT_SUSPENDED`, `ACCOUNT_THROTTLED`, `ACCOUNT_DAILY_QUOTA_EXCEEDED`, `INVALID_SENDING_POOL_NAME`, `ACCOUNT_SENDING_PAUSED`, `CONFIGURATION_SET_SENDING_PAUSED`, `INVALID_PARAMETER`, `TRANSIENT_FAILURE` ("unable to process your request because of a temporary issue"), `FAILED`.

That enumeration is the single most useful artefact in Part A. It is a ready-made vocabulary for a per-recipient result type: a terminal-success, a set of permanent per-message failures, a set of account-level failures that should halt the whole queue rather than be retried per message, and exactly one explicitly-retryable value (`TRANSIENT_FAILURE`). Note also the price of that granularity: `SendBulkEmail` requires `DefaultContent` as a `BulkEmailContent` (template) object — you cannot get per-destination results for an ad-hoc, non-templated message.

**Identifier.** `MessageId` is "a unique identifier for the message that is generated when the message is accepted." It is the join key for SES event publishing. The API reference is careful to warn that acceptance is not sending: "It's possible for Amazon SES to accept a message without sending it. For example, this can happen when the message that you're trying to send has an attachment that contains a virus, or when you send a templated email that contains invalid personalization content."

**Idempotency — none documented.** This is a direct answer to the brief's hypothesis. I checked the SES v2 `SendEmail` API reference, the `SendBulkEmail` reference, the SES FAQ page, the general troubleshooting page, and the delivery-troubleshooting page. **No idempotency key, request token, deduplication ID, or duplicate-suppression window is documented for any SES send operation.** The FAQ contains nothing on duplicates, deduplication, idempotency, or suppression of identical messages to the same recipient; `troubleshoot-delivery.html` likewise contains no such text. The only "suppression" concept in SES is the account-level and global *suppression list*, which is a bounce/complaint blocklist and has nothing to do with duplicate submissions. **If a documented SES duplicate-suppression behaviour exists, it is not in these pages as of 2026-08-30 — treat the claim as UNVERIFIED and do not design around it.** (The closest AWS analogue is SQS `MessageDeduplicationId`, which is a different service.)

**Rate limits, throttling and retry.** Sandbox accounts: 200 messages per 24 hours, 1 message/second. Production sending rate and daily quota are per-account and adjustable. The quotas page notes "All other SES API actions: 1 request per second" — i.e. the management-plane actions are aggressively throttled, while the send actions are governed by your account sending rate rather than a published RPS. Throttling surfaces as `TooManyRequestsException` (HTTP 429) on the v2 API, and as the SMTP/legacy error strings "Daily message quota exceeded", "Maximum sending rate exceeded", and "Maximum SigV2 SMTP sending rate exceeded" (the last for SMTP credentials created before 10 January 2019). Retryable set: `TooManyRequestsException`, `TRANSIENT_FAILURE` in bulk results, and generic 5xx/timeouts. Non-retryable: `MessageRejected`, `MailFromDomainNotVerifiedException`, `AccountSuspendedException`, `SendingPausedException`, `BadRequestException`, `NotFoundException`. The error-messages page does not itself prescribe exponential backoff; it links out to an AWS Messaging blog post on handling the throttling error.

**Events.** SES event publishing emits `Send`, `RenderingFailure`, `Reject` (accepted but contained a virus), `Delivery`, `Bounce` (hard, permanently rejected), `Complaint`, `DeliveryDelay`, `Subscription` (recipient used `List-Unsubscribe` or the footer link), `Open`, `Click`. Destinations: CloudWatch, Amazon Data Firehose, Amazon Pinpoint, SNS, EventBridge. Note that SES is the only provider here that has *no* first-party HTTP webhook — you get an SNS topic or a stream and wire the HTTP delivery yourself. Whether the event `messageId` is byte-identical to the `MessageId` returned by the API is not stated on the event-publishing page itself; treat exact-match as **UNVERIFIED at the doc level** even though it is the near-universal integration assumption.

**Size and MIME limits.** SES v1 API: 10 MB per message *after base64 encoding*. SES v2 API or SMTP: **40 MB per message after base64 encoding**. Maximum 500 MIME parts per message. Both numbers are documented as fixed, not adjustable. The "after base64 encoding" qualifier matters enormously for a library: a 30 MB file is roughly 40 MB once base64-inflated (×4/3), so the practical attachment ceiling is about 29–30 MB of source bytes, not 40.

**SMTP relay.** Yes. STARTTLS on ports 25, 587 or 2587; TLS Wrapper (implicit TLS) on 465 or 2465. "Your SMTP credentials aren't identical to your AWS access keys" — SES SMTP credentials are derived IAM credentials with a distinct generation flow. Semantic differences vs the API: SMTP shares the v2 40 MB ceiling (the quotas page groups "SES v2 API or SMTP" together); SMTP has no `BulkEmailEntryResults` equivalent, so per-destination status is unavailable; and the older SigV2 SMTP credential class has its own separate throttle. The SES docs also warn that "Amazon EC2 throttles email traffic over port 25 by default" — relevant to Part B.

### A.2 SendGrid v3 Mail Send

**Endpoint.** `POST /v3/mail/send`.

**Structured only.** SendGrid v3 takes a JSON object: `personalizations[]`, `from`, `subject`, `content[]` (each `{type, value}`), `attachments[]` (base64 `content`, plus `type`, `filename`, `disposition`, `content_id` — so inline CID is supported), `template_id`, `categories`, `custom_args`, `headers`, `send_at`, `asm`, `mail_settings`, `tracking_settings`. **There is no raw-MIME endpoint on the v3 HTTP API.** If you need byte-level control of the MIME, SendGrid's answer is its SMTP relay, not its API — a significant asymmetry and one of the strongest single arguments in this corpus that "HTTP API" and "SMTP" are not interchangeable transports for the same capability set.

**Recipient model — the personalizations model.** `personalizations` is documented with "Max items: `1000`". Each personalization is described as an envelope: it carries its own `to[]` (required), `cc[]` ("Max items: `1000`"), `bcc[]` ("Max items: `1000`"), `subject`, `headers`, `substitutions` ("Max properties: `10000`", and a documented 10,000-byte total), `dynamic_template_data` (Handlebars, used with `d-` template IDs), `custom_args`, and `send_at`. The mental model is: one API call, N independent envelopes, each of which becomes one or more delivered messages, all sharing one content body.

The aggregate cap cuts across that structure: "The total number of recipients must be no more than 1,000. This includes all recipients defined within the `to`, `cc`, and `bcc` parameters, across each object that you include in the `personalizations` array." So the per-field 1,000s are not additive — 1,000 is the ceiling for the whole request. The FAQ states the same from the other direction: "Each email you send may include up to 1000 recipients."

**Per-recipient result — no.** A successful call returns **HTTP 202 Accepted with an empty body**. There is no per-personalization status, no per-recipient status, and no array of results. Errors come back as a single top-level `errors` array describing what is wrong with the *request*. This is the purest "atomically accepted or rejected" model in the survey, and it is the model that most punishes a caller who batched 1,000 recipients into one call: a single malformed address can reject the whole request, and a successful 202 tells you nothing about any individual address.

**Identifier — an undocumented-for-years response header.** SendGrid returns an `X-Message-ID` response header. Its glossary page says: "This response includes the `X-Message-ID` header. Use this header to track events that the Event Webhook posts," and describes it as "A custom [SMTP] email [header] that Twilio SendGrid includes in email messages it sends as [event webhook] metadata." The Event Webhook payloads carry `sg_message_id`, and the event documentation says "The first half of this ID comes from the `smtp-id`" — i.e. `sg_message_id` is a superset string, not an equal, and correlation requires prefix matching rather than equality. This has been a known documentation gap for a long time: `sendgrid/docs` issue #2797, opened **27 July 2017**, is titled "mail.send v3 API documentation doesn't mention X-Message-ID" and observes that "SendGrid recommends that users store this data to correlate to their Event Webhook data, and this data is very useful for Support troubleshooting." The issue's age is itself a finding: the identifier you need for tracing is real, is recommended by the vendor, and was absent from the endpoint reference for years.

**Idempotency — none found.** I could not find any documented `Idempotency-Key` or duplicate-suppression mechanism on the v3 Mail Send endpoint, in the rate-limits page, or in the Mail Send FAQ. **UNVERIFIED-negative**: absence of documentation is strong evidence here (SendGrid documents its headers thoroughly) but I did not find an explicit vendor statement that idempotency is unsupported, unlike Postmark's.

**Rate limits and retries.** SendGrid documents the header trio `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset` and an "HTTP 429 (Too Many Requests)" response, explaining that "Each endpoint permits a fixed number of requests per refresh period." The numeric values in the docs are illustrative (`500`, `150`) and are not documented per endpoint. The Mail Send FAQ, separately, states "You may make up to 10,000 requests per second to the endpoint" — which is a very high documented ceiling and in practice not the binding constraint. Retryable: 429 and 5xx. Non-retryable: 400-class validation errors (the `errors` array names the offending JSON field path).

**Limits.** "The total size of your email, including attachments, must be less than 30MB." Gzipped bodies: "the gzip file can be no more than 30mb". "The total length of custom arguments must be less than 10,000 bytes." "Unicode encoding is not supported for the `from` field." "There is a limit of 1,000 `reply_to_list` emails per Mail Send request." No separate attachment-size limit is documented beyond the 30 MB envelope.

**Events.** The Event Webhook emits delivery events (`processed`, `dropped`, `delivered`, `deferred`, `bounce`, `blocked`), engagement events (`open`, `click`, `spamreport`, `unsubscribe`, `group_unsubscribe`, `group_resubscribe`) and `account_status_change`. Common fields: `sg_message_id`, `sg_event_id` (explicitly "Unique event identifier for deduplication"), `email`, `timestamp`, `smtp-id`. The docs note the message ID is present on events "except in delayed or asynchronous bounces" — a real correlation hole for exactly the events you most want to correlate.

**SMTP relay — and a genuine semantic divergence.** `smtp.sendgrid.net`, port 587, username literally `apikey`, password = the API key. Advanced features travel in the `X-SMTPAPI` JSON header, exposing `to` array, `sub` (substitutions), `category`, `unique_args`, `send_at`, `filters`, `asm_group_id`. Two documented constraints make SMTP and HTTP *not* equivalent on this provider:
- "Ensure that the header is limited to a maximum total line length of 1,000 characters." A JSON personalisation blob in a header field is subject to RFC 5322 line-length reality; MTAs "insert unwanted spaces or truncate content" past that.
- "a hard limit of 10,000 addresses in a multiple recipient email" over SMTP — ten times the HTTP API's 1,000 — with a best-practice recommendation to batch at ~1,000.

Same provider, same account, two transports, two different recipient ceilings and two different encodings of the same feature. Any abstraction that claims "SendGrid" as a single target has already lost information.

### A.3 Postmark

**Endpoints.** `POST /email` (single), `POST /email/batch`, `POST /email/withTemplate`, `POST /email/batchWithTemplates`.

**Structured only.** Fields: `From` (required), `To` (required), `Cc`, `Bcc`, `Subject`, `Tag`, `HtmlBody`/`TextBody` (at least one required), `ReplyTo`, `Headers`, `TrackOpens`, `TrackLinks`, `Attachments`, `Metadata`, `MessageStream`. No raw-MIME send endpoint is documented; raw control is available only over SMTP.

**Recipient model.** Per-message `To`, `Cc`, `Bcc`, each documented "Max 50". The batch endpoints turn one HTTP call into N *independent messages*, not N envelopes of one message.

**Per-recipient result — best-in-class for batch, and honestly documented.** The single `/email` response returns `To`, `SubmittedAt`, `MessageID`, `ErrorCode`, `Message`. The batch endpoints return an array of exactly those objects, one per input message, and Postmark is explicit about the consequence: "the `/batch` endpoint will return a 200-level http status, even when validation for individual messages may fail," with "results are ordered the same as the original messages." `/email/batchWithTemplates` behaves identically. Batch capacity: "we accept up to 500 messages per API call, and up to 50 MB payload size, including attachments."

This is the shape a unified abstraction wants: index-correlated results with a per-item error code, and an HTTP status that deliberately does *not* conflate transport success with per-message success.

**Identifier.** `MessageID` from the send response; the same field name appears in every webhook payload, and the webhooks overview advises storing it so that "a repeated delivery doesn't cause duplicate side effects." (The docs do not state in so many words that the two are the same value — near-certain in practice, but the explicit equality statement is **UNVERIFIED**.)

**Idempotency — explicitly not supported.** Postmark's support centre article "What is an Idempotency Key?" states plainly: **"At this time, Postmark does not currently support an idempotency key feature."** It recommends instead using "HTTP response codes and API error codes to detect and handle duplicate or failed requests" and "Webhooks to track message events and prevent duplicate processing on your side." This is the clearest vendor statement in the corpus and is worth quoting in product docs: the burden of at-most-once is pushed entirely to the caller.

**Rate limits.** Postmark documents the *existence* of throttling but no numbers: "429 — Rate Limit Exceeded. We have detected that you are making requests at a rate that exceeds acceptable use of the API. You should reduce the rate at which you query the API." Numeric RPS limits are **UNVERIFIED** — Postmark does not publish them on the API overview. Status codes documented: 200, 401, 422 (Unprocessable Entity, with a numeric `ErrorCode` in the JSON body), 429, 500, 503. Retryable: 429, 500, 503. Non-retryable: 422 with a validation `ErrorCode`.

**Events.** Delivery, Bounce, Spam complaint, Open tracking, Link tracking, Subscription change, Inbound. Each payload carries `MessageID`.

**SMTP relay — and Postmark documents the semantic gap themselves.** Hosts: `smtp.postmarkapp.com` (transactional) or `smtp-broadcasts.postmarkapp.com` (broadcast). Ports 25, 2525, 587. Credentials: either the Server API Token as both username and password, or an SMTP Access Key/Secret pair. Provider features are exposed as headers: `X-PM-MESSAGE-STREAM`, `X-PM-Tag` (max 1000 characters, one tag per message), `X-PM-Metadata-*`, and `X-PM-KeepID: true` to stop Postmark replacing your `Message-ID`.

That last header is important for a MIME-owning library: **by default Postmark rewrites your `Message-ID`**, which breaks any DKIM signature you computed over it and breaks any correlation you were doing on it. `X-PM-KeepID` is the opt-out, and it exists only on the SMTP path.

Postmark's own list of REST-over-SMTP advantages is a compact statement of why HTTP APIs won for transactional mail: "The REST API will immediately return a success or error message... For instance, if a recipient is deactivated due to a hard bounce you will be notified when attempting to send a message"; the API offers "batch sending for improved performance when sending many emails"; API libraries typically include "retrying several times on network errors"; and "The REST API will have less overhead when your application communicates with Postmark." Synchronous suppression-list feedback is the killer feature there — over SMTP you learn about a deactivated recipient asynchronously or not at all.

### A.4 Mailgun

**Endpoints.** `POST /v3/{domain}/messages` (multipart/form-data) and `POST /v3/{domain}/messages.mime`.

**Both structured and raw — and this is Mailgun's distinguishing feature.** The structured endpoint takes `from`, `to`, `cc`, `bcc`, `subject`, and at least one of `text`, `html`, `amp-html`, `template`, plus repeated `attachment` parts. The MIME endpoint takes just `to` plus `message` — "MIME string of the message". Mailgun is one of only three providers in this survey (with SES and Graph) that will accept a fully custom MIME document over HTTP.

Options travel as prefixed form fields: `o:tag`, `o:deliverytime` (RFC-2822; "you can schedule messages up to 3 or 7 days in advance"), `o:testmode`, `o:tracking`; `h:` for arbitrary headers; `v:` for custom variables; `t:` for template variables. Documented constraint: "Send options (parameters starting with o:, h:, v:, or t:) are limited to 16KB total."

**Recipient model.** Comma-separated `to`, plus `recipient-variables`: "a valid JSON-encoded dictionary, where key is a plain recipient address and value is a dictionary with variables that can be referenced in the message body," referenced in the body as `%recipient.yourkey%`. "The maximum number of recipients allowed for batch is 1,000." Mailgun warns of the classic footgun: without recipient-variables, "the email will show all recipients emails in the to field for all recipients." The same mechanism is available over SMTP via the `X-Mailgun-Recipient-Variables` header.

**Per-recipient result — no.** The response is `{"id": "...", "message": "Queued. Thank you."}`. One id, one message, for up to 1,000 recipients. No per-recipient status is documented on the messages endpoints.

**Identifier.** `id` is "The unique identifier of the message as defined by RFC-2392" — i.e. it is the `Message-ID` in angle brackets, which is a genuinely nice property: it is the same value the receiving MTA sees, and it is the join key for the Events API (`message-id` filter) and webhooks.

**Idempotency — not supported.** There is no `Idempotency-Key` in the Messages API reference. There is a long-standing open feature request on Mailgun's own feedback portal titled "Add support for idempotent requests to the API" (feedback.mailgun.com, feature-requests forum). An open feature request is the vendor's own acknowledgement that the capability does not exist.

**Rate limits.** **UNVERIFIED.** Neither the Messages API reference nor the pages I could reach document numeric API rate limits for sending. (The `mg_limits` user-manual URL I tried returned 404 on 2026-08-30.)

**Limits.** "The maximum message size Mailgun supports is 25MB" (HTTP sending). Attachment limits beyond that envelope are not separately documented. Send-options total 16 KB. Batch 1,000 recipients.

**Events — the richest query surface, the shortest retention.** Mailgun has both a *pull* Events API and *push* webhooks, which is unique in this set. The Events API "keeps track of every inbound and outbound message event and stores this data for at least 3 days," supports `begin`/`end` epoch ranges, `ascending`, `limit` (max 300), and filters on `event`, `from`, `to`, `subject`, `message-id`, `list`, `attachment`, `size`, `recipient`, `recipients`, `tags`, `severity`. That three-day floor is short; a reconciliation job that runs weekly will find nothing.

Webhooks: Accepted, Delivered, Clicks, Spam Complaints, Unsubscribes, Permanent Failures, Temporary Failures. Signature verification is HMAC-SHA256 over `timestamp` concatenated with `token` (a "randomly generated 50-character string") using the Webhook Signing Key. Retry policy is unusually well documented: 200 = success, no retry; **406 = rejected, no retry**; anything else retries over 8 hours at "5 minutes, 10 minutes, 15 minutes, 1 hour, 2 hours, and 4 hours". The 406 semantics are a genuinely useful lever — a consumer can permanently decline an event class.

**SMTP relay.** Yes, with feature parity via `X-Mailgun-*` headers including recipient-variables. Documented HTTP-vs-SMTP semantic differences beyond that: **UNVERIFIED** (the send-http page does not compare them).

### A.5 Resend

**Endpoints.** `POST /emails`, `POST /emails/batch`.

**Structured only.** `from`, `to` ("Max 50"), `cc`, `bcc`, `subject`, `html`, `text` ("If not provided, the HTML will be used to generate a plain text version"), `react` (Node SDK only — a React node rendered server-side), `headers`, `attachments` ("max 40MB per email, after Base64 encoding"), `tags` (key/value; ASCII letters, numbers, underscores, dashes; max 256 characters each), `scheduled_at` (natural language or ISO 8601), `reply_to`, `topic_id`, `template`. No raw-MIME HTTP endpoint; raw control requires the SMTP relay.

**Recipient model.** One envelope per call, max 50 addresses in `to`. `POST /emails/batch` sends "up to 100 batch emails at once", each an independent message. Batch caveat, quoted: "The `attachments` field is not supported yet."

**Per-recipient result — index-correlated ids only.** The single-send response is `{id}`. The batch response is a `data` array where "each entry in `data` corresponds to the email at the same index in the batch payload (0-based)," each entry containing an `id`. **Per-email error reporting within a batch response is not documented** — mark that **UNVERIFIED**; the documented contract is ids-in-order, not statuses-in-order.

**Idempotency — the best-documented in the survey.** Resend supports an `Idempotency-Key` HTTP header on `POST /emails` and `POST /emails/batch`, and — notably — a `Resend-Idempotency-Key` *email header* for SMTP submissions, which is the only example in this corpus of a provider extending an HTTP-API concept back onto SMTP. Documented semantics:
- TTL: "Idempotency keys are kept in the system for **24 hours**."
- Length: "up to 256 characters and must be unique per API request." Violation: `invalid_idempotency_key` (400) — "Idempotency keys, if present, must have between 1 and 256 characters."
- Replay with identical payload: returns the original response without resending.
- Replay with *different* payload: `409` with code `invalid_idempotent_request` — "This idempotency key has been used with this HTTP method and endpoint within the last 24 hours, but the request body was modified and doesn't match the original request."
- Concurrent replay: `409` with code `concurrent_idempotent_requests` — "There is another request in progress with the same idempotency key." Documented remedy: "Try the request again later."

Note the scoping detail buried in the error text: the key is scoped to **HTTP method + endpoint + 24 hours**, not globally. Response headers indicating a replay are **UNVERIFIED** (none documented).

**Rate limits.** "The default maximum rate limit is **10 requests per second per team**" — per team, across all API keys, which is a materially different unit from per-key. Exceeding returns 429 `rate_limit_exceeded`: "Too many requests. Please limit the number of requests per second," with the guidance "Read the response headers and reduce the rate at which you request the API. This can be done by introducing a queue mechanism or reducing the number of concurrent requests per second." Quota errors `daily_quota_exceeded` and `monthly_quota_exceeded` are also 429s — a subtlety worth encoding, since a naive "retry all 429s with backoff" loop will spin for 24 hours against a daily quota. Specific rate-limit *header names* are **UNVERIFIED**.

**Events.** Svix-backed webhooks: `email.sent`, `email.delivered`, `email.delivery_delayed`, `email.complained`, `email.bounced`, `email.opened`, `email.clicked`, `email.failed`, plus `contact.*` and `domain.*`. Payloads carry `email_id`. Deduplication is explicitly delegated to the Svix envelope: "To handle duplicates, use the `svix-id` header included with every webhook request."

**SMTP relay.** `smtp.resend.com`; ports 25, 465, 587, 2465, 2587 — "Implicit SSL/TLS" on 465/2465, "Explicit SSL/TLS" (STARTTLS) on 25/587/2587. Username `resend`, password = API key. Documented differences: same rate limits, same dashboard, `Resend-Idempotency-Key` available, custom headers like `X-Entity-Ref-ID` and `List-Unsubscribe` supported "if your SMTP client supports it", but "We currently don't provide SMTP server logs for debugging."

**Timeline (from the Resend changelog).** SMTP support shipped **8 August 2023**; idempotency keys **1 May 2025**; batch idempotency keys **5 June 2025**; CID inline-image embedding **14 August 2025**. The dates matter for Part B: a company that launched as an HTTP-API-first email product in 2023 shipped an SMTP relay within months of launch, and in 2025 chose to expose its newest reliability primitive over SMTP as well as HTTP.

### A.6 Brevo

**Endpoint.** `POST /v3/smtp/email` (the path is a fossil of the Sendinblue era; it is an HTTP JSON API).

**Structured only.** `sender` (required unless `templateId`), `to[]` (`{email,name}`), `cc[]`, `bcc[]`, `htmlContent` (required without `templateId`), `textContent`, `templateId`, `params` ("Key-value pairs for template variable substitution. Only applicable when the template uses the New Template Language format"), `attachment[]` (by URL or base64 + filename), `messageVersions`, `headers` (Title-Case-Format; supports `sender.ip` for dedicated-IP accounts), `tags[]`, `batchId` ("UUIDv4 identifier for the scheduled batch of transactional emails. If omitted, a valid UUIDv4 batch identifier is automatically generated"). No raw-MIME HTTP endpoint.

**Recipient model — `messageVersions`, a third distinct shape.** Documented constraints: "Maximum total recipients per API request is 2000. Maximum recipients per message version is 99." `params` per version capped at 100 KB; cumulative params across versions capped at 1000 KB. So Brevo sits between SendGrid's personalizations (1,000 total) and Postmark's independent-messages batch (500 messages), with the highest aggregate recipient ceiling in the survey.

**Per-recipient result — partial.** HTTP 201 returns either `messageId` (single) or `messageIds[]` (an array, for `messageVersions` sends). Ids per version, but no per-version status or error object. So: better than SendGrid (you get ids you can trace), worse than Postmark (no per-item error code).

**Idempotency — UNVERIFIED and probably not a real feature.** The reference page's `headers` documentation includes an example object: `{"sender.ip":"1.2.3.4", "X-Mailin-custom":"some_custom_value", "Idempotency-Key":"abc-123"}`. That is an *illustration of custom-header syntax*, not a specification. No TTL, no conflict semantics, no replay behaviour, and no dedicated idempotency documentation is provided. **Do not treat Brevo as supporting idempotency keys.** The `batchId` field is about scheduled-batch identity and cancellation, not request deduplication.

**Rate limits.** **UNVERIFIED** — not documented on the reference page I could reach.

**Limits.** 2000 recipients per request; 99 per message version; params 100 KB/version and 1000 KB total. Attachment *size* limits: **UNVERIFIED** (the docs enumerate permitted extensions — xlsx, pdf, docx, jpg, png, zip and others — but not a byte ceiling).

**Events.** Transactional webhooks: `request`, `delivered`, `hard_bounce`, `soft_bounce`, `blocked`, `spam`, `invalid_email`, `deferred`, `click`, `opened`, `unique_opened`, `proxy_open`, `unique_proxy_open`, `unsubscribed`, `error`. Common payload: `event`, `email`, `message-id`, `ts` / `ts_event` / `ts_epoch`; event-specific extras include `subject`, `template_id`, `tags`, `contact_id`, `reason`, `link`. The `proxy_open` / `unique_proxy_open` pair is a nice touch — Brevo is one of the few providers that explicitly distinguishes Apple-MPP-style prefetch opens from human opens.

**SMTP relay.** Documented (Brevo links an "SMTP relay integration" guide and a Postfix integration example from its transactional-email guide). Hostname, ports and API-vs-SMTP differences: **UNVERIFIED** at this observation — the specific relay page returned 404 on the URL I tried.

### A.7 Mailjet

**Endpoint.** `POST https://api.mailjet.com/v3.1/send`.

Caveat on sourcing: `dev.mailjet.com` is a Gatsby SPA that returns no content to a plain fetch. The facts below come from Mailjet's own public documentation source repository, `github.com/mailjet/api-documentation` (file `guides/_send-api.md`), which is the upstream of the rendered site.

**Structured only.** `Messages[]`, each with `From{Email,Name}` (required), `To[]` (required), optional `Cc[]`/`Bcc[]`, at least one of `TextPart`/`HtmlPart`/`TemplateID`, plus `Subject`, `Variables`, `TemplateLanguage` (boolean, enables `{{var:name}}` substitution), `Attachments`, `InlinedAttachments`, `CustomID`. No raw-MIME endpoint documented.

**Recipient model.** N independent messages per call, each with its own recipient set. Documented behaviour: "All recipients in a single `To` array see each other (visible in headers). Create separate message objects to hide recipients from each other."

**Per-recipient result — yes, and per-recipient identifiers.** The response is `Messages[]` each with `Status` of `"success"` or `"error"`, and for successes a `To[]` array where **each recipient** carries `Email`, `MessageUUID`, `MessageID` and `MessageHref`. Errors surface as `Errors[]` with `ErrorIdentifier`, `ErrorCode`, `StatusCode`, `ErrorMessage`, `ErrorRelatedTo`. Crucially: "In case of errors on one or several of the messages, the API will not stop the processing of other successful messages."

Mailjet is the only provider in this survey that returns a **distinct identifier per recipient per message**, which is the theoretically correct model (one message to three To: addresses is three deliveries with three independent fates) and which most other APIs collapse.

**Idempotency.** Not documented. `CustomID` is a caller-supplied correlation tag echoed on webhooks, not a deduplication key. **UNVERIFIED-negative.**

**Limits.** Attachments: "Remember to keep the size of your attachments small. They should not exceed 15 MB." Max messages per call, max recipients per message, payload size, and API rate limits are **all UNVERIFIED** — none appear in the Send API guide. A 2018 issue on `mailjet/mailjet-apiv3-nodejs` (#67, 13 September 2018) reports the API error string "Total number of recipients exceeded. Max allowed - 50", which strongly suggests a 50-recipient-per-message cap, but that is a seven-year-old error message from a third-party issue tracker and **must not be relied on as a current documented limit.**

`SandboxMode` and `AdvanceErrorHandling` are referenced in the guide but their exact semantics were not retrievable — **UNVERIFIED**.

**Events.** The Event API (webhooks) emits `sent`, `open`, `click`, `bounce`, `spam`, `blocked`, `unsub`. Universal fields: `event`, `time`, `email`, `MessageID`, `Message_GUID` ("Unique 128-bit ID for this message"), `mj_campaign_id`, `mj_contact_id`, `CustomID`, `Payload` ("the event payload, when provided at send time"). Per-event extras: `sent` adds `mj_message_id` and `smtp_reply`; `open`/`click`/`unsub` add `ip`, `geo`, `agent`; `click` adds `url`; `bounce` adds `blocked`, `hard_bounce`, `error_related_to`, `error`, `comment`; `spam` adds `source`. Delivery mechanics: "All the events will be delivered to your webhook in a JSON array of event objects" — i.e. batched, so a consumer must iterate rather than assume one event per POST.

The `smtp_reply` field on `sent` events is worth flagging: it is the raw remote-MTA response string, the most direct "what did the receiving server actually say" datum offered by any provider here.

**SMTP relay.** Mailjet offers `mailjet+smtp://` in Symfony's bridge list, confirming a relay exists. Hostname/ports/differences: **UNVERIFIED** at this observation.

### A.8 Loops

**Endpoint.** `POST /v1/transactional`.

**Structured, template-only.** Required: `email`, `transactionalId` (the template's id). Optional: `dataVariables` (object), `addToAudience` (boolean), `attachments[]` (`filename`, `contentType`, base64 `data`). Note the operational gate: "Attachments must be enabled by Loops support before they can be used with the API." There is no HTML/text body field at all — **you cannot send an arbitrary message body through Loops' transactional API**; the content must exist as a Loops-side template. This is the most opinionated API in the survey and the one that maps worst onto a generic `send(message)` interface.

**Recipient model.** Exactly one recipient per request. No batch endpoint, no cc/bcc documented.

**Per-recipient result — none, and no id.** The success response is `{"success": true}`. Failure returns `{"success": false, "message": "..."}`. **No message identifier is returned in the success body** (an `id` field is **UNVERIFIED**). That means the only way to correlate a send with its later webhook events is the webhook's own `email.emailMessageId`, which you did not receive at send time — a genuine tracing gap.

**Idempotency — supported, with a distinct shape.** `Idempotency-Key` header, "max 100 characters", which "prevents duplicate sends within 24 hours". Violations return **409 Conflict**. Note the differences from Resend: 100 characters not 256, and a 409 on *violation* rather than a replayed original response. Whether a same-payload replay returns the original response or a 409 is **UNVERIFIED** — the documented behaviour is "409 Conflict" on idempotency-key violation, which reads more like reject-duplicates than replay-original.

**Rate limits.** "The baseline rate limit is 10 requests per second per team," with content endpoints separately limited to "60 requests per 60 seconds per team." Headers: `x-ratelimit-limit`, `x-ratelimit-remaining`. 429 on exceed.

**Events.** `transactional.email.sent`, `email.delivered`, `email.softBounced`, `email.hardBounced`. Campaign/workflow-only events (`campaign.email.sent`, `loop.email.sent`, `email.opened`, `email.clicked`, `email.unsubscribed`, `email.resubscribed`, `email.spamReported`) are explicitly **not** available for transactional mail: "This event is not available for transactional emails because email opens are not tracked for transactional emails." Payload: `eventName`, `webhookSchemaVersion` (`1.0.0`), `eventTime`, `contactIdentity`, `email{id, emailMessageId, subject}`.

**SMTP relay.** Not documented. **UNVERIFIED / assume none.**

### A.9 Microsoft Graph `sendMail`

**Endpoint.** `POST /users/{id}/sendMail` (also `/me/sendMail`).

**Both structured and raw.** The JSON form takes `{message, saveToSentItems}` where `message` carries `subject`, `body{contentType, content}`, `toRecipients[]`/`ccRecipients[]`/`bccRecipients[]` (each `{emailAddress:{address,name}}`), `attachments[]`, `internetMessageHeaders[]`, `flag`. `saveToSentItems` is documented as "Indicates whether to save the message in Sent Items. Specify it only if the parameter is false; default is true."

The raw form is real and first-class: send with `Content-Type: text/plain` and a base64-encoded MIME document as the request body — "Provide the applicable Internet message headers and the MIME content, all encoded in **base64** format in the request body."

**Recipient model.** Envelope recipients on a single message. Exchange Online caps recipients per message at "Customizable up to 1000 recipients" in To/Cc/Bcc.

**Per-recipient result — none. Identifier — none.** "If successful, this method returns `202 Accepted` response code. **It doesn't return anything in the response body.**" And the docs are explicit about what that does *not* mean: "A `202 Accepted` response code indicates that the request has been accepted; however, it doesn't indicate that the request processing has completed."

Graph `sendMail` is therefore the weakest result surface in the entire survey: fire-and-forget with no id, no status, and no synchronous validation of deliverability. (If you need an id, the workaround is `POST /messages` to create a draft, read its `id`/`internetMessageId`, then `POST /messages/{id}/send` — a two-call pattern that is not documented on the `sendMail` page and which I have not verified against current docs; **UNVERIFIED**.)

**Idempotency.** None documented.

**Throttling.** The Microsoft Graph throttling-limits reference does **not** list an Outlook/mail service entry at all; the only mail-adjacent entry is "Exchange Message trace service: Per tenant 100 requests per 5 minutes". Graph-level per-mailbox send throttling is therefore **UNVERIFIED at the Graph doc level**; the binding constraints are the Exchange Online service limits: **10,000 recipients per day** per user, **30 messages per minute** for SMTP client submission, max message size **150 MB** (Outlook desktop / migration; 112 MB via OWA; 33 MB via Outlook mobile), and up to 1,000 recipients per message. Meeting invitations get 5,000.

**Attachments.** Graph's attachment resource documents "under 3 MB" for adding a file attachment in a single request, and "between 3 MB and 150 MB" via an upload session. The upload-session path applies to a *saved* message or event, not to the one-shot `sendMail` call, so the practical `sendMail` attachment ceiling is the request-size ceiling. Exact `sendMail` attachment limit: **UNVERIFIED**.

**Events.** There is no delivery/bounce/complaint webhook. Graph change notifications are about mailbox item changes, not delivery outcomes. Bounces arrive as NDR *messages in the sender's mailbox*, which means "did it arrive?" is answered by parsing DSNs — the pre-ESP model. Message tracing is available via the Exchange message trace service at 100 requests / 5 minutes / tenant.

### A.10 Gmail API `users.messages.send`

**Endpoint.** `POST /gmail/v1/users/{userId}/messages/send`.

**Raw MIME only — the purest case in the survey.** The request body is a `Message` resource whose `raw` field is a base64url-encoded RFC 2822 message. There is no structured subject/body/recipients form. Recipients are taken from the message's own `To`, `Cc` and `Bcc` headers. This is instructive: Google's own first-party API for its own mail service concluded that the right interface is *a MIME document over HTTP*. Any library that can construct correct MIME can drive Gmail; any library that only knows how to fill in a provider-specific JSON schema cannot.

**Per-recipient result — none, but you do get an id.** The response is a `Message` resource with `id`, `threadId`, `labelIds`. The `id` is a Gmail-internal message id, usable for subsequent `users.messages.get` calls (from which you can read `internetMessageId`), not a delivery receipt.

**Idempotency.** None documented.

**Quota.** "Per minute per user per project: 6,000 quota units"; "Per day per project: 80,000,000 quota units"; `messages.send` costs **100 quota units** per request. So a single user is capped at roughly 60 sends per minute by quota units alone, before any policy limit.

**Sending limits (Google Workspace).** 2,000 messages per day per user (1,500 for mail merge, 500 for trial accounts). Recipients per message differ *by transport on the same account*: **Gmail API 500, SMTP/POP/IMAP 100, GWSMO 100**. 3,000 external recipients per day; 2,000 unique external recipients per day.

That per-transport recipient split is a second concrete instance (after SendGrid's 1,000-vs-10,000) of the same provider offering different limits over HTTP than over SMTP — in Gmail's case the API is five times more permissive.

**Events.** None for delivery. Bounces return as messages.

**SMTP relay.** Two, actually: `smtp.gmail.com` (per-user, requires OAuth or an app password) and the Workspace SMTP relay service `smtp-relay.gmail.com`. The relay service accepts port 587 with TLS, or 25/465/587 with IP-address authentication; supports "Only accept mail from the specified IP addresses" (up to 65,536 IPs, IPv4 or IPv6) and/or "Require SMTP Authentication—Enforces SMTP authentication to identify the sending domain (connection through TLS required)". Limits: "Each user can send up to 10,000 messages in a 24-hour period"; "A Google Workspace user can't send messages to more than 10,000 unique recipients in a 24-hour period"; "There is a 100-recipient limit per SMTP transaction for smtp-relay.gmail.com"; org-wide 4.6 million recipients per 24 hours and 319,444 recipients per 10-minute window.

Note that the relay's 10,000 messages/24h is **five times** the Gmail API's 2,000/day per user. On Google's own platform, the SMTP path has the higher send ceiling.

---

## A.11 Provider comparison matrix

| Provider / API | Structured / Raw MIME | Recipient model | Per-recipient result | Identifier returned | Idempotency | Delivery events | Key documented limits | SMTP relay? |
|---|---|---|---|---|---|---|---|---|
| **SES v2 `SendEmail`** | Both (`Content.Simple` w/ `ContentId` inline, `Content.Raw`, `Content.Template`) | One envelope: `Destination{To,Cc,Bcc}`, max 50 addrs | **No** — atomic accept/reject | `MessageId` (accepted ≠ sent) | **None documented** | SNS/EventBridge/Firehose/CloudWatch/Pinpoint; Send, Delivery, Bounce, Complaint, Reject, DeliveryDelay, RenderingFailure, Subscription, Open, Click | 40 MB after base64 (v2/SMTP); 10 MB (v1); 500 MIME parts; 50 recipients/msg | Yes — 25/587/2587 STARTTLS, 465/2465 implicit TLS |
| **SES v2 `SendBulkEmail`** | Template only (`DefaultContent`) | N `BulkEmailEntries`, each own `Destination` + `ReplacementTemplateData`; `ReplacementHeaders` max 15 | **Yes** — `BulkEmailEntryResults[]{Status,MessageId,Error}` with a 14-value documented enum | Per-entry `MessageId` | **None documented** | Same as above | 50 destinations for templated email; max entries/call not stated in API ref | Yes (no bulk equivalent over SMTP) |
| **SendGrid v3 `/mail/send`** | **Structured only** | `personalizations[]` max 1000 items; **total recipients ≤ 1000** across all to/cc/bcc | **No** — HTTP 202, empty body, request-level `errors[]` only | `X-Message-ID` response **header**; webhook `sg_message_id` = smtp-id + suffix | **None found** | Event Webhook: processed/dropped/delivered/deferred/bounce/blocked + open/click/spamreport/unsubscribe/group_(un\|re)subscribe; `sg_event_id` for dedup | 30 MB total incl. attachments; custom args < 10,000 bytes; `reply_to_list` ≤ 1000; docs claim 10,000 req/s | Yes — `smtp.sendgrid.net:587`; `X-SMTPAPI` header ≤ **1,000 chars/line**; **10,000** addr hard limit (≠ API's 1,000) |
| **Postmark `/email`** | **Structured only** | To/Cc/Bcc **max 50 each** | Single object `{To,SubmittedAt,MessageID,ErrorCode,Message}` | `MessageID` | **Explicitly none**: "Postmark does not currently support an idempotency key feature" | Delivery, Bounce, Spam complaint, Open, Click, Subscription change, Inbound — all carry `MessageID` | 422 w/ numeric `ErrorCode`; 429 documented but **no published RPS** | Yes — `smtp.postmarkapp.com` / `smtp-broadcasts…`, ports 25/2525/587; `X-PM-*` headers; **`X-PM-KeepID` needed to keep your own Message-ID** |
| **Postmark `/email/batch(WithTemplates)`** | Structured only | **N independent messages**, ≤ 500/call | **Yes** — array of per-message status objects, index-ordered; "200-level http status, even when validation for individual messages may fail" | Per-message `MessageID` | None | Same | 500 messages, 50 MB payload incl. attachments | — |
| **Mailgun `/messages`** | **Both** (`/messages` structured, `/messages.mime` raw) | Comma-sep `to` + `recipient-variables`; **max 1,000 recipients/batch** | **No** — `{id, "Queued. Thank you."}` | `id` = RFC-2392 Message-ID (same value the MTA sees) | **Not supported** (open feature request on vendor portal) | Push webhooks (Accepted, Delivered, Clicks, Spam Complaints, Unsubscribes, Permanent/Temporary Failures) **and** pull Events API | 25 MB max message; send options (`o:`/`h:`/`v:`/`t:`) ≤ 16 KB total; **events retained "at least 3 days"**; RPS **UNVERIFIED** | Yes — incl. `X-Mailgun-Recipient-Variables` |
| **Resend `/emails`** | Structured only | One envelope, `to` **max 50** | **No** — `{id}` | `id` | **Yes** — `Idempotency-Key`, **24 h TTL**, ≤ 256 chars, scoped to method+endpoint; 409 `invalid_idempotent_request` on payload change, 409 `concurrent_idempotent_requests`; also `Resend-Idempotency-Key` over SMTP | Svix webhooks: sent/delivered/delivery_delayed/complained/bounced/opened/clicked/failed; dedupe on `svix-id` | attachments **40 MB after base64**; **10 req/s per team**; `daily_quota_exceeded`/`monthly_quota_exceeded` also 429 | Yes — `smtp.resend.com` 25/465/587/2465/2587; **no SMTP server logs** |
| **Resend `/emails/batch`** | Structured only | **≤ 100 independent emails**; **attachments not supported** | Index-correlated `data[]` of `{id}`; per-item errors **UNVERIFIED** | Per-item `id` | Yes (same key semantics) | Same | 100/call | — |
| **Brevo `/v3/smtp/email`** | Structured only | `to[]` **or** `messageVersions`: **≤ 2000 total recipients/request, ≤ 99 per version** | Partial — `messageIds[]` but no per-version status | `messageId` / `messageIds[]` (HTTP 201) | **UNVERIFIED** — `Idempotency-Key` appears only as an example value inside the `headers` object; no semantics/TTL documented | Webhooks: request, delivered, hard_bounce, soft_bounce, blocked, spam, invalid_email, deferred, click, opened, unique_opened, **proxy_open**, unique_proxy_open, unsubscribed, error | params 100 KB/version, 1000 KB total; attachment size **UNVERIFIED**; RPS **UNVERIFIED** | Yes (documented; host/ports **UNVERIFIED**) |
| **Mailjet v3.1 `/send`** | Structured only | `Messages[]`, N independent messages | **Yes, and finest-grained**: `Messages[].Status` + **`To[].{Email,MessageUUID,MessageID,MessageHref}` per recipient**; partial failure doesn't stop other messages | `MessageUUID` + `MessageID` **per recipient** | Not documented (`CustomID` is correlation only) | Event API: sent/open/click/bounce/spam/blocked/unsub, batched as a JSON array; `sent` carries **`smtp_reply`** | Attachments ≤ 15 MB; msgs/call, recipients/msg, payload size, RPS all **UNVERIFIED** (50-recipient cap suggested only by a 2018 issue) | Yes (per Symfony bridge; details **UNVERIFIED**) |
| **Loops `/v1/transactional`** | Structured, **template-only — no arbitrary body** | **One recipient per request**; no batch | **No** — `{success:true}` | **None in success body** | **Yes** — `Idempotency-Key` ≤ 100 chars, 24 h window, **409 Conflict** on violation | `transactional.email.sent`, `email.delivered`, `email.softBounced`, `email.hardBounced`. Opens/clicks/unsubs **not available for transactional** | 10 req/s per team (60/60 s for content endpoints); attachments must be enabled by support | Not documented |
| **MS Graph `sendMail`** | **Both** (JSON `message`, or `text/plain` + base64 MIME) | Envelope recipients; Exchange Online caps ≈1000/msg | **No** | **None** — "202 Accepted… doesn't return anything in the response body" | None | **None** — no delivery webhooks; NDRs return to the mailbox; message trace 100 req/5 min/tenant | EXO: 10,000 recipients/day, 30 msg/min SMTP submission, 150 MB max msg; attachment <3 MB inline / 3–150 MB via upload session | Yes, but that's Exchange Online SMTP AUTH (see Part B) + HVE + relay connectors |
| **Gmail `users.messages.send`** | **Raw MIME only** (`raw`, base64url RFC 2822) | From the message's own To/Cc/Bcc headers | **No** | `Message{id, threadId, labelIds}` | None | **None** for delivery | 100 quota units/send; 6,000 units/min/user; 80 M units/day/project; **API 500 recipients/msg vs SMTP 100**; 2,000 msgs/day/user | Yes — `smtp.gmail.com` and Workspace relay `smtp-relay.gmail.com` (10,000 msgs/24 h/user, **100 recipients per SMTP transaction**) |

**Reading the matrix.** Three clusters emerge. (1) *Atomic-accept APIs* — SendGrid, Mailgun, Resend single-send, SES `SendEmail`, Loops, Graph, Gmail — give you one verdict per HTTP call. (2) *Per-item APIs* — Postmark batch, Mailjet, SES `SendBulkEmail` — give you an index-correlated array of verdicts. (3) *Per-recipient APIs* — only Mailjet. A unified interface must model the finest of these (per-recipient) and degrade gracefully to the coarsest, because you cannot synthesise granularity you never received. The honest signature is something like `send(message) -> Result { requestOutcome, perRecipient: Map<Address, Outcome | Unknown> }` where `Unknown` is a first-class value, not an error.

Only **three** of eleven providers document idempotency at all (Resend, Loops, and — with a wholly different meaning — nobody else), and the two that do disagree on key length (256 vs 100), on conflict behaviour (replay-original vs 409), and on scope. There is no de facto standard to adopt; a library must either implement client-side deduplication itself or expose the provider's mechanism verbatim.

---

## PART B — Is SMTP declining?

The honest answer the evidence supports is: **SMTP submission with a username and password is being systematically dismantled by the three largest mailbox providers and the three largest clouds, while SMTP as a submission protocol is simultaneously being re-issued, re-endpointed and re-launched by those same companies and by every ESP in this survey, including ones founded after the API-first era began.** What is declining is *basic-auth SMTP submission over an unauthenticated-network model*. SMTP itself is being re-platformed, not retired.

Below, the evidence in both directions, each item dated.

### B.1 Evidence that SMTP (as commonly deployed) is being pushed out

**B.1.1 — Exchange Online removed Basic authentication for almost everything on 1 October 2022.**
Source: Microsoft Learn, *Deprecation of Basic authentication in Exchange Online* (observed 2026-08-30). Quoted: "We removed the ability to use Basic authentication in Exchange Online for Exchange ActiveSync (EAS), POP, IMAP, Remote PowerShell (RPS), Exchange Web Services (EWS), Offline Address Book (OAB), Autodiscover, Outlook for Windows, and Outlook for Mac." And: "We also disabled SMTP AUTH in all tenants where it wasn't being used." Timeline in the same document: disabling began "in early 2021… for existing tenants with no reported usage"; "Beginning in early 2023, we disabled Basic authentication for all tenants who had any type of extension"; 21Vianet from 31 March 2023, all other environments on the 1 October 2022 date. The finality is explicit: "Basic authentication is now disabled in all tenants" and "Now no one (you or Microsoft support) can re-enable Basic authentication in your tenant."

SMTP AUTH was the deliberate exception. The lifecycle announcement (Microsoft Learn, *Basic authentication deprecation in Exchange Online*, originally published 20 September 2019, updated 18 March 2021) already listed the full scope as "EWS, EAS, POP, IMAP, Remote PowerShell, MAPI, RPC, SMTP AUTH and OAB" — SMTP AUTH was always in scope, it just survived seven more years.

**B.1.2 — SMTP AUTH basic auth in Exchange Online: retirement announced, then repeatedly delayed; current state is "on borrowed time until at least end-2026, final removal date to be announced in H2 2027."**
The first-party announcement lives at techcommunity.microsoft.com (*Exchange Online to retire Basic auth for Client Submission (SMTP AUTH)*, post 4114750) with an updated-timeline post (post 4489835). Both render as SPAs and returned no body to a plain fetch on 2026-08-30, so the timeline below comes from Microsoft Learn's pointer plus two dated secondary sources. Microsoft Learn's *Deprecation of Basic authentication in Exchange Online* states: "Although SMTP AUTH is currently available, Microsoft has announced plans to retire Basic authentication for SMTP AUTH in Exchange Online," and "As the retirement timeline has been updated, we recommend referring to the latest official announcement for current milestones and guidance," linking post 4489835.

Reconstructed timeline (secondary, dated):
- Original deadline: **September 2025** (Office 365 for IT Pros, 29 January 2026).
- Superseded plan: begin rejecting basic-auth SMTP submissions **1 March 2026**, reaching **100% rejection by 30 April 2026** (same source).
- Current plan: tenants may continue using basic auth until **end of December 2026**, at which point SMTP AUTH basic auth becomes **disabled by default** for existing tenants, with administrators able to "explicitly enable SMTP AUTH for their tenant or individual mailboxes where necessary" (WindowsForum summary of the Microsoft post, 27 January 2026). New tenants created after December 2026: "unavailable by default."
- Final removal date: to be announced in **the second half of 2027** (both sources agree).
- Stated reason for the delay: customers "face real challenges modernizing legacy email workflows" — specifically multifunction printers and scanners whose vendors do not support OAuth.

Two things follow. First, the direction is unambiguous and has been for seven years. Second, **the repeated slippage is itself Part-B evidence in the other direction**: Microsoft has now missed or moved this deadline at least three times because the installed base of SMTP-speaking devices is too large to break.

Microsoft's own device guidance reflects the same tension. *How to set up a multifunction device or application to send email using Microsoft 365 or Office 365* (Microsoft Learn, observed 2026-08-30) still documents three options, all SMTP: **SMTP AUTH client submission** (`smtp.office365.com`, port 587 or 25, TLS 1.3/1.2 required) with the warning "Client SMTP submission using Basic authentication in Exchange Online is scheduled for deprecation" and "We strongly recommend using Modern authentication in the form of OAuth"; **SMTP relay** via a connector (your MX endpoint, port 25, authenticated by TLS certificate or static IP, no mailbox required); and **direct send** (your MX endpoint, port 25, no auth, but "Sends email to Microsoft 365 or Office 365 recipients only"). Note that two of the three replacements for basic-auth SMTP are *also SMTP* — just authenticated by IP or certificate instead of password.

**B.1.3 — Google turned off "less secure apps" for all accounts on 14 March 2025.**
Source: Google Workspace Knowledge, *Transition from less secure apps to OAuth* (observed 2026-08-30). Quoted: "**March 14, 2025**: Access to less secure apps will be turned off for all Google Accounts. CalDAV, CardDAV, IMAP, SMTP, and POP will no longer work with legacy passwords (basic authentication)." Preceding phase, Summer 2024: "If you (or your users) try to connect to a less secure app for the first time, you will not be able to." Google Sync was retired on the same schedule for the same reason.

**App passwords survive.** The same page notes OAuth replaces password-based access "with the exception of app passwords," and app passwords "remain a supported alternative for maintaining access to Gmail, Calendar, and Contacts after the transition deadline." So Gmail SMTP in 2026 requires *either* OAuth 2.0 XOAUTH2 *or* a 16-character app password — but a plain account password no longer authenticates. For a sending library this is a concrete requirement: SASL XOAUTH2 support is no longer optional for anything touching Gmail programmatically at scale, and the "just take a username and password" SMTP config is now a second-class path.

**B.1.4 — All three major clouds block or throttle outbound port 25 by default.**
- **AWS** (re:Post knowledge-center article *Remove port 25 restrictions for instances and functions*, observed 2026-08-30): "AWS blocks outbound traffic on port 25 for all EC2 instances and Lambda functions on elastic network interfaces." Removal requires submitting the "Request to remove email sending limitations" form with a use-case justification and a plan to "stop unwanted outbound email," reviewed within up to 48 hours; Lambda functions must be VPC-attached first. Independently, the SES developer guide (*Connecting to an Amazon SES SMTP endpoint*) says: "Amazon Elastic Compute Cloud (Amazon EC2) throttles email traffic over port 25 by default."
- **Google Cloud** (*Sending email from an instance*, docs.cloud.google.com, observed 2026-08-30): "Due to the risk of abuse, connections to destination TCP Port 25 are blocked when the destination is external to your VPC network." Ports 587 and 465 are explicitly unrestricted: "Google Cloud does not place any restrictions on traffic sent to external destination IP addresses using destination TCP ports 587 or 465." Google's recommended remedy is to use a third-party ESP, naming SendGrid, Mailgun and Mailjet.
- **Azure** (*Troubleshoot outbound SMTP connectivity*, Microsoft Learn, page last updated **2026-03-27**, observed 2026-08-30): "The Azure platform blocks outbound SMTP connections on TCP port 25 for deployed VMs," for all subscription types except standard Enterprise Agreement and MCA-E, where "the outbound SMTP connections on TCP port 25 aren't blocked." Enterprise Dev/Test can request removal through a portal diagnostic.

The pattern is identical across all three: **port 25 is dead as an origination port from cloud compute; port 587 with authentication is not.**

**B.1.5 — Microsoft Graph exists and is the recommended replacement for programmatic Exchange sending.**
`POST /users/{id}/sendMail` is a first-party HTTP API with OAuth-only auth, and Microsoft's device guidance pushes OAuth for the remaining SMTP path. Note however that Graph's send surface is materially *worse* than SMTP for observability: 202 with no body, no message id, no delivery events (§A.9). Migrating from SMTP AUTH to Graph is an auth upgrade and a telemetry downgrade.

### B.2 Evidence that SMTP remains structurally dominant

**B.2.1 — Every single provider in Part A that is a dedicated ESP ships an SMTP relay, with the same credentials and the same account.**
SES (25/587/2587 STARTTLS, 465/2465 implicit TLS), SendGrid (`smtp.sendgrid.net:587`), Postmark (`smtp.postmarkapp.com` and `smtp-broadcasts.postmarkapp.com`, ports 25/2525/587), Mailgun (with `X-Mailgun-*` feature headers), Resend (`smtp.resend.com`, five ports), Brevo, Mailjet. Azure's own new-generation service, Azure Communication Services, ships one too: `smtp.azurecomm.net`, "Port 587 (recommended) or port 25," authenticated with "an SMTP username linked to Microsoft Entra application details… The password is one of the Microsoft Entra application's client secrets" (Microsoft Learn, observed 2026-08-30). This is the shape of the future: SMTP the wire protocol, OAuth-derived credentials, port 587.

If HTTP APIs had displaced SMTP, relays would be legacy compatibility shims in maintenance mode. Instead:

**B.2.2 — Resend, an API-first company that launched in 2023, shipped SMTP within months and extended its newest primitive to it in 2025.**
From the Resend changelog (observed 2026-08-30): SMTP support **8 August 2023** — "Start integrating with third-party services and sending emails via SMTP." Idempotency keys **1 May 2025**; batch idempotency keys **5 June 2025**. And the idempotency documentation specifies both an `Idempotency-Key` HTTP header *and* a `Resend-Idempotency-Key` **email header** for SMTP submissions. A company whose entire pitch is "email for developers, via API" concluded that (a) it needed SMTP to be reachable at all, and (b) its most advanced correctness feature had to work over SMTP too.

**B.2.3 — Azure's official answer to its own port-25 block is *another SMTP service on port 587*, not an HTTP API.**
Quoted from the Azure troubleshooting page: "We recommend you use authenticated SMTP relay services to send email from Azure VMs or from Azure App Service. Connections to authenticated SMTP relay services are typically on TCP port 587 and isn't blocked." And: "Using these email delivery services on authenticated SMTP port 587 isn't restricted in Azure, regardless of the subscription type." Microsoft could have said "use the ACS Email REST API." It said "use SMTP on 587."

**B.2.4 — Microsoft built a brand-new SMTP endpoint in 2024–2025 and explicitly extended Basic auth support on it to 2028.**
Microsoft 365 High Volume Email (HVE), documented at Microsoft Learn *Manage High Volume Email for Microsoft 365* (observed 2026-08-30):
- Endpoint: "smtp.hve.mx.microsoft (recommended) or smtp-hve.office365.com (will be deprecated in the future)", **Port 587**, TLS required.
- Authentication: **both** HVE account basic credentials **and** OAuth. Microsoft's guidance is soft: "Use OAuth authentication when possible. OAuth provides stronger security and better alignment with modern authentication practices." Not "OAuth is required."
- Limits: recipient rate limit **None**; message rate limit **None**; "Up to 100 HVE accounts" per tenant; "Up to 50 recipients" per message; "10 MB" max message size; "Internal recipients within the tenant only"; "Up to 100 concurrent connections per IP address, or up to 250 authenticated connections per tenant." "HVE account does not have a mailbox and cannot receive email."
- Billing: M365 pay-as-you-go at "$0.000042 per one recipient (equivalent to $42 per one million recipients)".

Per Practical365 (12 May 2025), Microsoft's strategy shift removed HVE's external-sending capability from June 2025, reached general availability in September 2025, raised the account cap from 20 to 100, removed rate restrictions, and — the key datum — extended basic authentication support on HVE to **September 2028**, three years beyond the standard SMTP AUTH retirement, in exchange for internal-only scope.

Read that carefully. In the same programme in which Microsoft is retiring basic-auth SMTP, Microsoft **built a new SMTP hostname, put basic auth on it, removed the rate limits, and promised to keep it running until 2028.** That is not a company that believes its customers will stop speaking SMTP.

**B.2.5 — Google's SMTP relay has a higher send ceiling than the Gmail API.**
Workspace SMTP relay: "Each user can send up to 10,000 messages in a 24-hour period." Gmail API / Gmail proper: 2,000 messages per day per user. The SMTP path is 5× more permissive on Google's own platform. (The API is more permissive on recipients-per-message: 500 vs 100. The two transports have genuinely different, non-dominating limit profiles.)

**B.2.6 — Download statistics: one SMTP library outweighs the entire provider-SDK ecosystem.**
npm downloads for the week **2026-08-17 → 2026-08-23** (npm registry downloads API, observed 2026-08-30):

| Package | Downloads (week of 2026-08-17) |
|---|---|
| `nodemailer` | **19,963,874** |
| `resend` | 9,994,996 |
| `@sendgrid/mail` | 4,556,443 |
| `@aws-sdk/client-ses` | 3,773,816 |
| `@aws-sdk/client-sesv2` | 3,529,394 |
| `mailgun.js` | 1,149,802 |
| `postmark` | 1,064,540 |
| `@getbrevo/brevo` | 216,379 |
| **Sum of the seven provider SDKs** | **24,285,370** |

`nodemailer` alone is **82%** of the combined download volume of every provider SDK in the list. Two caveats that cut in opposite directions: the `@aws-sdk/client-ses*` figures are inflated by transitive dependency pulls from unrelated AWS tooling (they overstate email use), while `nodemailer` is itself frequently used *as a wrapper around provider APIs* (it ships an SES transport) and as a MIME builder for non-SMTP flows, so some of its 20 M is not SMTP submission either. The `@sendgrid/mail` figure was captured from the `last-week` endpoint returning the window 2026-08-17 → 2026-08-23, consistent with the others.

PyPI recent downloads (pypistats.org, observed 2026-08-30):

| Package | Last week | Last month |
|---|---|---|
| `sendgrid` | 4,873,402 | 25,240,603 |
| `aiosmtplib` | 2,859,528 | 16,335,667 |
| `resend` | 2,356,088 | 9,686,326 |
| `django-anymail` | 661,344 | 3,164,450 |
| `postmarker` | 206,746 | 947,930 |
| *(reference)* `django` | 9,629,882 | 50,782,964 |

The Python picture is deliberately handicapped: `smtplib` is in the standard library and generates **zero** download signal, so the entire synchronous SMTP population is invisible. `aiosmtplib` — an *async-only niche* of SMTP usage — still out-downloads every provider SDK except `sendgrid`. And `django` at 9.6 M/week is the relevant denominator: Django's default `EMAIL_BACKEND` is SMTP, so a large fraction of those 9.6 M installations are SMTP senders that appear in no ESP-SDK statistic anywhere. `django-anymail` at 661 K/week is roughly 6.9% of Django's volume — a useful upper-bound estimate of how many Django projects have deliberately swapped the SMTP default for a provider API abstraction. **Roughly 93% have not.**

**B.2.7 — Provider SDKs are thin, and the thinness is documented.**
Nodemailer's SES transport is explicitly "a wrapper around the `SendEmailCommand`" that buffers the entire message in memory and passes through arbitrary SES parameters. Symfony's twenty-odd mailer bridges are each a few hundred lines translating one `Email` object into one provider payload. Laravel's mail drivers delegate wholesale to Symfony. Django-Anymail is a normalisation layer over HTTP calls. None of these is a deep integration; all of them are format translators, which is precisely what an SMTP client also is. The economic argument for HTTP APIs was never protocol richness — it was synchronous error reporting, batch efficiency and webhook telemetry (Postmark says exactly this; see §A.3).

**B.2.8 — Enterprise and self-hosted mail is not moving.**
Exchange Online's own documented limits assume SMTP client submission as a first-class path (30 messages per minute for SMTP client submission is a *documented Exchange Online service limit*, not a legacy footnote). Direct send and connector-based relay — both port 25 SMTP — remain two of the three officially documented options for devices and line-of-business applications. Internal relays, print/scan devices, monitoring systems, backup software, network appliances and ERP systems overwhelmingly speak SMTP and nothing else; that is the stated reason Microsoft slipped its own deadline (§B.1.2).

### B.3 The 2024/2025 bulk-sender requirements, and what they force a sending library to do

These are the single most consequential recent change for anyone building an email-sending abstraction, and they are **transport-neutral** — they constrain the message and the DNS, not the submission protocol.

**Google** (*Email sender guidelines*, support.google.com/a/answer/81126, observed 2026-08-30). Effective **1 February 2024**. Requirements for **all** senders:
- "Set up SPF or DKIM email authentication for your sending domains."
- Maintain "valid forward and reverse DNS records, also referred to as PTR records."
- "Use a TLS connection for transmitting email." (Added December 2023.)
- "Keep spam rates reported in Postmaster Tools below 0.3%."
- "Format messages according to the Internet Message Format standard, RFC 5322."
- Don't impersonate Gmail From headers — Gmail enforces a DMARC quarantine policy against those.

Additional requirements for senders of **5,000+ messages per day** to Gmail:
- "Set up SPF and DKIM email authentication for your domain" (both, not either) plus a DMARC record, policy may be `p=none`.
- "The domain in the sender's From: header must be aligned with either the SPF domain or the DKIM domain."
- "Marketing messages and subscribed messages must support one-click unsubscribe," implemented with `List-Unsubscribe-Post: List-Unsubscribe=One-Click` and `List-Unsubscribe` headers per **RFC 8058** and RFC 2369.
- Spam rate below 0.30%.

**Yahoo** (senders.yahooinc.com best practices, observed 2026-08-30). "Beginning in February 2024, enforcement of the following sending standards will take effect." All senders: "Implement SPF or DKIM at a minimum." Bulk senders: "Implement both SPF & DKIM"; "Publish a valid DMARC policy with at least p=none - DMARC must pass"; "Implement a functioning list-unsubscribe header, which supports one-click unsubscribe" with "The Post (RFC 8058) method is highly recommended"; "Keep your spam rate below 0.3%." Yahoo's page does **not** state a numeric bulk-sender volume threshold.

**Microsoft** (Outlook.com consumer domains). Announced April 2025, enforcement from **5 May 2025**, threshold **5,000+ messages per day** to outlook.com / hotmail.com / live.com. Requires SPF pass, DKIM pass, and DMARC with `p=none` minimum aligned to SPF or DKIM. Non-compliant mail was initially routed to Junk and then rejected with "550; 5.7.515 Access denied, sending domain does not meet the required authentication level." Microsoft does **not** mandate RFC 8058 one-click unsubscribe, but recommends "an easy, clearly visible way for recipients to opt out." (Sourced from dmarcian, 4 April 2025 updated 2 May 2025, and Mailgun's deliverability blog, 1 May 2025; the first-party techcommunity post 4399730, last modified 30 April 2025 per its metadata, did not render its body to a plain fetch.)

**Consequences for a sending library — this is the actionable part:**

1. **You must not break DKIM.** DKIM signs a canonicalised subset of headers plus the body. Any layer that reorders, rewrites, re-folds or re-encodes headers after signing invalidates the signature. This is why Nodemailer's SES transport explicitly excludes `Date` and `Message-ID` from its DKIM signature "because SES may modify these headers, which would otherwise invalidate the signature," and why Postmark needs an `X-PM-KeepID: true` opt-out to stop replacing your `Message-ID`. **Provider MIME-rewriting is now a correctness bug, not a cosmetic one.**
2. **You must be able to emit `List-Unsubscribe` and `List-Unsubscribe-Post`.** Every provider in Part A accepts custom headers, so this is achievable everywhere — but on the template-only providers (Loops) and the structured-only providers where the ESP manages subscriptions (SendGrid ASM groups, SES `ListManagementOptions`, Postmark message streams), the provider may inject its own competing `List-Unsubscribe`. Deciding who owns that header is now an explicit design question.
3. **RFC 5322 conformance is mandatory, not best-effort.** Which favours libraries that build real MIME over libraries that hand JSON to a provider and hope.
4. **TLS on submission is required.** Trivially satisfied by every HTTPS API and by every relay on 587/465, but it kills plaintext port-25 relaying to third parties.
5. **Alignment is a DNS/domain concern the library can only surface, not solve** — but it can validate that the `From:` domain matches the configured signing domain and fail loudly rather than silently sending unalignable mail.

Note the direction of the pressure here: these rules make *the bytes of the message* the compliance surface. That is an argument for a library that owns MIME construction, and it is transport-agnostic — which weakens, not strengthens, the case that HTTP APIs are the future and MIME is legacy.

### B.4 Market data on API vs SMTP transactional volume — UNVERIFIED

I could not find credible, methodologically-disclosed market data on the split between HTTP-API and SMTP submission for transactional email. Every search result on this question was vendor marketing content, listicles ("12 Best Transactional Email Services in 2026"), or SEO pages with no stated methodology. One vendor-published benchmark exists (Mailer To Go, "Email API Benchmarks 2025") but it measures latency and throughput of APIs, not the API-vs-SMTP volume split, and it is published by an email vendor.

**Treat any claimed API-vs-SMTP volume percentage as UNVERIFIED.** The best available proxies are the download statistics in §B.2.6 and the structural observations in §B.2.1–B.2.5, all of which are proxies for *developer adoption*, not for *message volume*. Message volume is almost certainly more SMTP-weighted than developer adoption, because the highest-volume SMTP senders (enterprise relays, appliances, mailing-list servers) generate no package downloads at all.

### B.5 Dated evidence list

| # | Date | Direction | Claim | Source (see bibliography) |
|---|---|---|---|---|
| 1 | 2019-09-20 (upd. 2021-03-18) | Against SMTP | Exchange Online basic auth deprecation announced; scope "EWS, EAS, POP, IMAP, Remote PowerShell, MAPI, RPC, SMTP AUTH and OAB" | MS Learn lifecycle announcement |
| 2 | 2022-10-01 | Against SMTP | Basic auth removed for EAS/POP/IMAP/RPS/EWS/OAB/Autodiscover/Outlook; "SMTP AUTH disabled in all tenants where it wasn't being used"; cannot be re-enabled | MS Learn, Deprecation of Basic auth in EXO |
| 3 | 2023-03-31 | Against SMTP | 21Vianet environments disabled | same |
| 4 | 2023-08-08 | **For SMTP** | Resend (API-first, founded 2023) ships SMTP relay | Resend changelog |
| 5 | 2023-12 | Neutral/compliance | Gmail adds TLS-on-transmission requirement | Google sender guidelines |
| 6 | 2024-02-01 | Neutral/compliance | Gmail sender guidelines take effect: SPF/DKIM (both for 5k+/day), DMARC, alignment, RFC 8058 one-click unsubscribe, PTR, TLS, <0.3% spam, RFC 5322 | Google sender guidelines |
| 7 | 2024-02 | Neutral/compliance | Yahoo enforcement begins; SPF+DKIM+DMARC p=none passing, one-click unsubscribe (RFC 8058 "highly recommended"), <0.3% spam | Yahoo sender best practices |
| 8 | 2024 (Summer) | Against SMTP | Google blocks *first-time* less-secure-app connections | Google Workspace LSA→OAuth |
| 9 | 2024-05-28 | Abstraction leak | Nodemailer issue #1660: SES Throttling/ServiceUnavailable never reaches the callback; closed as not planned | GitHub |
| 10 | 2025-03-05 → 2025-03-24 | Abstraction leak | Drupal symfony_mailer: Postmark `X-PM-Message-Stream` not settable via DSN; fix is to drop to `getHeaders()->addHeader()` | Drupal.org #3511206 |
| 11 | 2025-03-14 | Against SMTP | "Access to less secure apps will be turned off for all Google Accounts. CalDAV, CardDAV, IMAP, SMTP, and POP will no longer work with legacy passwords" | Google Workspace LSA→OAuth |
| 12 | 2025-05-01 | For SMTP / idempotency | Resend ships idempotency keys (24 h TTL) | Resend changelog |
| 13 | 2025-05-05 | Neutral/compliance | Microsoft enforces SPF+DKIM+DMARC for 5,000+/day senders to outlook.com/hotmail.com/live.com; "550; 5.7.515 Access denied" | dmarcian 2025-04-04/05-02; Mailgun 2025-05-01 |
| 14 | 2025-05-12 | **For SMTP** | Microsoft's HVE strategy shift: internal-only from June 2025, GA Sept 2025, rate limits removed, accounts 20→100, **basic auth on HVE extended to September 2028** | Practical365 |
| 15 | 2025-06-05 | For SMTP / idempotency | Resend ships batch idempotency keys | Resend changelog |
| 16 | 2025-09 | Against SMTP | Original SMTP AUTH basic-auth retirement date (missed) | Office365ITPros 2026-01-29 |
| 17 | 2025-08-14 | Capability | Resend ships CID inline image embedding | Resend changelog |
| 18 | 2026-01-27 / 2026-01-29 | **Mixed** | SMTP AUTH basic auth retirement delayed again: no change through Dec 2026; disabled-by-default end of Dec 2026 with admin re-enable; new tenants unavailable by default; **final removal date to be announced H2 2027** | WindowsForum 2026-01-27; Office365ITPros 2026-01-29 |
| 19 | 2026-03-27 | Against SMTP | Azure port-25 policy page last updated: blocked for all subscription types except EA/MCA-E; recommends authenticated relay on 587 | MS Learn |
| 20 | 2026-08-30 | Against SMTP | AWS: "AWS blocks outbound traffic on port 25 for all EC2 instances and Lambda functions on elastic network interfaces" | AWS re:Post KC |
| 21 | 2026-08-30 | Against SMTP | GCP: "connections to destination TCP Port 25 are blocked when the destination is external to your VPC network"; 587/465 unrestricted | Google Cloud docs |
| 22 | 2026-08-30 | **For SMTP** | Azure Communication Services SMTP relay `smtp.azurecomm.net:587` with Entra app credentials — a *new* SMTP endpoint with modern auth | MS Learn |
| 23 | 2026-08-30 | **For SMTP** | Microsoft HVE: `smtp.hve.mx.microsoft:587`, basic auth **and** OAuth, no rate limits, 100 accounts/tenant, internal-only, PAYG | MS Learn |
| 24 | 2026-08-30 | **For SMTP** | Google Workspace SMTP relay: 10,000 msgs/24 h/user vs Gmail's 2,000/day; 100 recipients per SMTP transaction | Google Workspace Knowledge |
| 25 | 2026-08-30 (week of 08-17) | **For SMTP** | `nodemailer` 19,963,874 weekly npm downloads = 82% of the combined volume of seven provider SDKs (24,285,370) | npm downloads API |
| 26 | 2026-08-30 | **For SMTP** | PyPI: `aiosmtplib` (async-only niche) 2.86 M/week out-downloads every ESP SDK but `sendgrid`; `smtplib` is stdlib and invisible; `django-anymail` is ~6.9% of `django` | pypistats.org |
| 27 | 2026-08-30 | **For SMTP** | All seven surveyed ESPs ship SMTP relays on the same credentials | vendor docs |
| 28 | 2026-08-30 | Mixed | Same provider, different limits by transport: SendGrid 1,000 recipients (API) vs 10,000 (SMTP); Gmail 500 (API) vs 100 (SMTP) | SendGrid + Google docs |
| 29 | n/a | **UNVERIFIED** | Any market-share figure for API vs SMTP transactional volume | no credible source found |
| 30 | n/a | **UNVERIFIED** | Any documented Amazon SES duplicate-suppression / dedup window | not present in SES API ref, dev guide, FAQ, or troubleshooting pages |

### B.6 Synthesis

The proposition "SMTP is declining" is true in one specific and important sense and false in another.

**True:** *username-and-password SMTP submission to a mailbox provider* is being terminated on a published schedule by Microsoft (SMTP AUTH basic auth, disabled-by-default end of 2026, removal H2 2027) and has already been terminated by Google (LSA off, 14 March 2025, app-password exception aside). *Unauthenticated port-25 origination from cloud compute* is dead at AWS, GCP and Azure. Anything a library does that assumes "host, port, username, password" as a sufficient configuration is on a decade-long clock at the mailbox-provider end.

**False:** SMTP-the-protocol is being actively re-issued. Microsoft launched a new SMTP hostname in 2024–25, put basic auth on it, removed the rate limits and promised it to 2028. Azure's answer to its own port-25 block is SMTP on 587. Azure Communication Services — a service that did not exist a few years ago — shipped an SMTP relay authenticated by Entra client secrets. Google's relay outperforms Google's API on daily volume. Resend shipped SMTP three months after launching, and put its 2025 idempotency feature on the SMTP path. Every ESP surveyed runs one. And a single Node SMTP library out-downloads all seven provider SDKs combined.

The correct reading is a **substitution within SMTP, not away from it**: password auth → OAuth/derived-credential auth; port 25 → 587/465; anonymous relay → authenticated relay; and *simultaneously* an unrelated migration of the *observability* layer from SMTP response codes and DSNs to HTTP webhooks. It is the second migration, not the first, that HTTP APIs actually won. Postmark says so in its own documentation: the REST API's advantages are immediate error reporting, synchronous suppression feedback, batch, and retry-friendly client libraries — every one of which is about *knowing what happened*, not about *moving bytes*.

For a product definition, that implies the design centre is: own the MIME (because the 2024/25 rules made bytes the compliance surface), treat submission transport as pluggable (because SMTP-587-with-modern-auth and provider HTTP APIs are both first-class and will both persist), and treat *result granularity and event ingestion* as the hard problem (because that is where the providers genuinely differ and where every existing abstraction leaks).

---

## PART C — The unified provider abstraction: does it work?

Five serious attempts exist in mainstream ecosystems: **Symfony Mailer** (PHP, transport DSN bridges), **Laravel** (PHP, mail drivers, now built on Symfony Mailer), **Django** (Python, email backends) plus **django-anymail** (the de facto ESP layer on top of it), **Nodemailer** (Node, transports), and the notification-infrastructure platforms (**Novu**, **Courier**) that abstract email alongside SMS/push. Each has been in production for years. Each leaks, and — this is the useful finding — **they all leak in the same four places.**

### C.1 Symfony Mailer

**The design.** A DSN string selects a transport: `smtp://`, `sendmail://`, `native://` built in, plus 20+ third-party bridges — Amazon SES, Azure, Brevo, Google Gmail, Infobip, Mailgun, Mailjet, Mailomat, MailPace, MailerSend, Mailtrap, Mandrill, Microsoft Graph, Postal, Postmark, Resend, Scaleway, SendGrid, Sweego and others. Each bridge typically offers multiple schemes: `sendgrid+smtp://KEY@default` vs `sendgrid+api://KEY@default`; `ses+smtp://`, `ses+https://`, `ses+api://`; `mailgun+smtp://`, `mailgun+https://`, `mailgun+api://`. The docs describe the DSN as "a convenient format that offloads most of the configuration work to mailer," and note "Symfony chooses the best available transport, but you can force it to use a specific one."

This is the most complete unified abstraction in existence for email, and it is worth taking seriously as the state of the art.

**Leak 1 — silent feature degradation.** Symfony normalises tags and metadata via `TagHeader` and `MetadataHeader`:

```php
$email->getHeaders()->add(new TagHeader('password-reset'));
$email->getHeaders()->add(new MetadataHeader('Color', 'blue'));
```

Support is uneven and documented as such: **both** tags and metadata on Brevo, Mailgun, Mailtrap, Mandrill, Postmark, SendGrid; **tags only** on MailPace and Resend; **metadata only** on Amazon SES. And then the critical sentence: *"If a transport doesn't support these features, they are converted to custom headers (e.g., `X-Tag`, `X-Metadata-Color`)."*

That is the canonical leak. The same application code produces (a) a real provider-side tag you can filter analytics by, or (b) an inert `X-Tag:` header that no dashboard will ever index — depending on which DSN is in the environment file. **No error, no warning, no signal.** The abstraction succeeds at compiling and fails at meaning.

**Leak 2 — vocabulary collision.** The docs concede the naming problem outright for SES: metadata only, "(note: Amazon refers to this as 'tags', but Symfony calls it 'metadata' because it contains a key and a value)". So `TagHeader` on SES does *not* become an SES `EmailTag`; `MetadataHeader` does. A developer reading either Symfony's docs or Amazon's docs alone will get this backwards.

**Leak 3 — the abstraction has to be re-opened for each provider feature.** Symfony issue **#35047** (`[Mailer] message metadata and tags`, closed 19 December 2019 via PR #35050) exists precisely because Postmark and Mailgun encode tags and metadata differently *per transport* — the API path uses a `Tag` field and a JSON metadata object, while SMTP needs `X-PM-Tag` and `X-PM-Metadata-*`. The proposal, from maintainer @kbond, was to add `setTag()` / `addMetadata()` "Then the transports could convert to their specific tag/metadata format." The fix works, but note what it implies: **every provider concept that is not already in the abstraction requires a core framework change.** It is not extensible from the outside.

Symfony PR **#42941** (`Implement Message Stream for Postmark Mailer`, opened 8 September 2021, merged 10 September 2021 into 5.4 by fabpot) is the same story a second time. Postmark's Message Streams — a first-class product concept separating transactional from broadcast sending — had no representation in the abstraction. The fix added a dedicated `MessageStreamHeader` class *specific to one provider*, with a transport-level default and a per-email override, implemented for both the API and SMTP paths. The PR was driven by Laravel 9's migration to Symfony Mailer: Laravel already had the feature via `wildbit/swiftmailer-postmark` and could not regress.

So the abstraction's growth pattern is: a provider ships a feature → applications need it → someone opens an issue → a provider-specific header class is added to the shared core. After enough iterations the "unified" `Email` object is a union of provider-specific header types. That is not a unified abstraction; it is a registry with a common carrier.

**Leak 4 — dependency and failure-mode divergence between `+api` and `+smtp`.** symfony-docs issue **#18386** (8 June 2023): API-based transports additionally require `symfony/http-client`, SMTP-based ones do not, and the docs did not say so. The reporter's warning is the operationally important part: developers using a local SMTP catcher such as MailDev in development "might not be discovered until deploying to a staging or production system." The two schemes of the *same bridge* have different dependency graphs, different failure modes, and different discovery timing.

**Leak 5 — downstream frameworks hit the ceiling and drop through it.** Drupal's `symfony_mailer` issue **#3511206** (opened 5 March 2025, fixed 24 March 2025): a user wanted Postmark's `X-PM-Message-Stream: broadcast`. They tried DSN parameters (`postmark+api://[key]@message_stream=broadcast`) — "found this approach ineffective and undocumented." The working answer was to bypass the abstraction: implement `hook_mailer_TYPE_build()` and call `$email->getHeaders()->addHeader("X-PM-Message-Stream", "broadcast")`. A follow-up merge request (#168, 2 June 2025) proposes a UI for arbitrary custom headers, because non-developers had no way to reach the escape hatch at all.

The escape hatch is the abstraction admitting defeat, and every one of these systems has one.

### C.2 Laravel

Laravel's mail layer sits on Symfony Mailer and inherits its properties. Supported drivers: `smtp`, `mailgun`, `postmark`, `resend`, `ses` / `ses-v2`, `sendmail`, `log`, `array`, plus the composite `failover` (high availability) and `roundrobin` (load balancing) transports. The composites are a genuinely good idea that only a transport-level abstraction can offer, and they are an argument *for* abstraction: "In contrast to `failover` transport, which helps to achieve high availability, the `roundrobin` transport provides load balancing."

But look at how provider features are actually accessed:

- **Postmark Message Stream** — a config key: `'message_stream_id' => env('POSTMARK_MESSAGE_STREAM_ID')`.
- **SES options** — a raw passthrough dictionary: "If you would like to define additional options that Laravel should pass to the AWS SDK's `SendEmail` method when sending an email, you may define an `options` array within your `ses` configuration," e.g. `ConfigurationSetName`, `EmailTags`.
- **SES subscription management** — a raw header: return `'X-Ses-List-Management-Options' => 'contactListName=MyContactList;topicName=MyTopic'` from the mailable's `headers()` method.
- **Anything else** — a callback that hands you the underlying object: `using: [function (Email $message) { … }]`, documented as "This gives you an opportunity to deeply customize the message before it is sent."

Three different escape hatches (config passthrough, raw header, raw object callback) for three provider features, none of them portable, all of them documented as normal usage. The abstraction covers `to/cc/bcc/subject/body/attachments` and nothing else portably.

### C.3 Django and django-anymail

**Django core.** Backends: `smtp` (default), `console`, `file`, `locmem`, `dummy`; `EMAIL_BACKEND` is an import path; custom backends subclass `BaseEmailBackend` and implement `send_messages(email_messages)`, optionally `open()`/`close()`.

The interface itself is the leak. Documented contract: `send_messages()` "receives a list of `EmailMessage` instances and **returns the number of successfully delivered messages**." `EmailMessage.send()` "Returns `1` if successful, `0` otherwise."

**A count.** Not a message id, not a per-recipient status, not an error. Every provider API in Part A returns strictly more information than Django's abstraction can express — SendGrid's `X-Message-ID`, Postmark's per-message `MessageID` + `ErrorCode`, SES's 14-value per-destination status enum, Mailjet's per-recipient `MessageUUID`. Django's return type discards all of it. Note also the wording: "successfully delivered" is factually wrong for every backend — SMTP submission and HTTP 202 both mean *accepted*, not *delivered*. The abstraction's core type signature encodes a category error that the 2024/25 bulk-sender era makes actively dangerous.

**django-anymail** is the most intellectually honest attempt in this survey, and it is honest precisely by documenting its own failures.

*The scope.* 14 ESPs. Normalised features: `envelope_sender`, `merge_headers`, `metadata`, `merge_metadata`, `send_at`, `tags`, `track_clicks`, `track_opens`, AMP email, `template_id`, `merge_data`, `merge_global_data`, plus `anymail_status` (post-send: "the message ID, send status, per-recipient details, and raw ESP response") and `AnymailTrackingEvent` / `AnymailInboundEvent` from webhooks. That `anymail_status` object with **per-recipient details** is the right shape and the one Django core lacks.

*Support is tiered, and one major ESP is unsupported.* Full (regular live integration tests): Amazon SES, Brevo, MailerSend, Mailgun, Mailjet, Mailtrap, Postmark, Resend, Scaleway TEM, SparkPost, Unisender Go. Limited (access for testing, no regular integration tests): Mandrill, Postal. **Unsupported: SendGrid.** The largest ESP by SDK downloads in Python (4.87 M/week) is the one the leading Python abstraction lists as unsupported.

*The matrix has footnotes, and the footnotes are the finding.*
- Footnote [2]: "Some restrictions apply—see the ESP detail page (usually under **'Limitations and Quirks'**)." An abstraction whose per-provider documentation has a standing section titled "Limitations and Quirks" is telling you the abstraction is not the whole story.
- Footnote [3]: "The ESP supports tracking, but Anymail can't enable/disable it for individual messages." Applied to Amazon SES, Brevo, Mailtrap and Resend.
- `merge_headers` unsupported on MailerSend, Resend, Scaleway, Unisender Go. `merge_global_data` unsupported on Postal and Scaleway TEM. Postal supports neither `template_id` nor `merge_data`. Tags limited to "Max 1 tag" on Mailjet, Mailtrap, Postal and SparkPost. `envelope_sender` unsupported on most. Inbound webhooks missing on Mailtrap, Scaleway, Unisender Go.

*The per-ESP quirks are concrete and severe.* For **Postmark**: "Postmark allows a maximum of one tag per message. If your message has two or more tags, you'll get an `AnymailUnsupportedFeature` error"; "Postmark does not support `send_at`"; `track_clicks=True` maps only to Postmark's `HtmlAndText`, with no route to `HtmlOnly`/`TextOnly`; "A message-level `track_opens = False` cannot override open tracking if enabled in Postmark's server defaults"; "Postmark does not support overriding `envelope_sender` on individual messages"; "Postmark does not support sending from or to Unicode mailboxes. Trying to use one will cause an API error"; "Postmark only applies merge data through its template APIs, so non-empty `merge_data` or `merge_global_data` requires a `template_id`."

For **Amazon SES**: "Merge features require `template_id`"; when using SES templates, "Attachments and inline images are not supported" and "Alternative parts (including AMPHTML) are not supported"; Anymail deliberately maps `tags` to *custom email headers* rather than SES Message Tags because the native ones "have strict limitations on characters allowed, and are not consistently available to tracking webhooks"; "Open and click tracking overrides" are unsupported because SES "doesn't offer a simple mechanism to override the settings for individual messages."

Read the SES template restriction again: **on SES, using the abstraction's templating feature silently removes your ability to send attachments, inline images, and AMP parts.** That is not a naming inconsistency; it is a capability cliff triggered by an unrelated-looking option.

*The escape hatch, named as such.* "Although Anymail normalizes common ESP features, many ESPs offer additional functionality that doesn't map neatly to Anymail's standard options. You can use `esp_extra` as an **'escape hatch'** to access ESP functionality that Anymail doesn't (or doesn't yet) support." For SES it is "a `dict` that will be shallow-merged into the params" for `SendEmail` and `SendBulkEmail`. Explicitly non-portable.

*The failure mode is at least loud.* "If you try to use a feature your ESP does not offer, Anymail will raise an unsupported feature error" — `AnymailUnsupportedFeature`, with an `ANYMAIL_IGNORE_UNSUPPORTED_FEATURES` setting to downgrade it. **This is the single most important design decision in the entire Part C survey.** Symfony silently rewrites an unsupported tag into an inert `X-Tag` header; Anymail raises. Loud beats silent, and it is the one thing a new abstraction should copy without modification.

*And Anymail's own conclusion about its category.* The Supported ESPs page opens with: "Trying to choose an ESP? Please **don't** start with the feature checklist. It's far more important to consider things like an ESP's deliverability stats, latency, uptime, and support for developers." The most complete multi-ESP abstraction in Python opens its comparison matrix by telling you the matrix is the wrong basis for a decision.

### C.4 Nodemailer

Nodemailer inverts the model: it is a **MIME builder first** and a transport dispatcher second. Bundled transports: SMTP ("The default transport"), sendmail ("Pipes the generated message to a local `sendmail`-compatible binary"), SES ("Sends mail through the Amazon SES API using the AWS SDK v3"), and stream ("Returns the generated RFC 5322 message as a stream instead of sending it").

That last one is the tell. Nodemailer's core deliverable is an RFC 5322 document; SMTP is one place to put it, SES is another, and `stream` acknowledges that producing the bytes is itself the valuable operation. **This is the architecture the 2024/25 bulk-sender rules reward** (§B.3): whoever owns the bytes owns DKIM, `List-Unsubscribe`, and RFC 5322 conformance.

**The SES transport is a case study in leakage in both directions.**
- It "acts as a wrapper around the `SendEmailCommand`" from SESv2 — Nodemailer builds the MIME and hands it to SES, so it uses the raw content path rather than SES's structured fields.
- **Passthrough is explicit and unvalidated:** "Any properties you add to this object are passed directly to the AWS `SendEmailCommand`, allowing you to use SES-specific features such as `EmailTags`, `ConfigurationSetName`, `FeedbackForwardingEmailAddress`." Same escape-hatch pattern as Laravel's `options` and Anymail's `esp_extra`.
- **The abstraction does not carry the provider's operational model:** "The SES transport does **not** include built-in rate limiting, queuing, or concurrency controls." SMTP transports in Nodemailer have `maxConnections`/`sendingRate`; the SES transport does not. So `sendMail()` means something operationally different depending on the transport, and SES's per-second sending rate — a hard account limit that produces `Throttling` errors — is entirely the caller's problem.
- **Memory model differs too:** "The entire message (including attachments) is buffered in memory before being sent to SES," with the caveat "For very large attachments, ensure your application has sufficient memory available." An SMTP transport streams; the SES transport cannot.
- **DKIM interacts with provider MIME rewriting:** Nodemailer excludes `Date` and `Message-ID` from DKIM signing "because SES may modify these headers, which would otherwise invalidate the signature." This is the clearest single artefact in the corpus of why "just send the same MIME everywhere" is not achievable: providers mutate your message, and the signature has to be computed around their mutations, per provider.

**And the leak has bitten users.** Nodemailer issue **#1660** (28 May 2024, closed as not planned): SES returns `Throttling` / `ServiceUnavailable`, and the developer's callback — written to detect `['Throttling','ServiceUnavailable'].includes(err.Code)` and requeue — never fired. The provider's retryable-error signal did not survive the abstraction boundary. In a Lambda with a 15-minute ceiling, that is silent message loss.

### C.5 Notification platforms: Novu and Courier

These abstract one level higher (email + SMS + push + chat + in-app), so the email-specific leakage is correspondingly worse.

**Novu** integrates 20+ email providers (SendGrid, SES, Resend, Postmark, Brevo, Mailgun, Mailjet, SparkPost, Mandrill, Outlook 365, Infobip, Braze, MailerSend, Mailtrap, Netcore, Plunk, Anypost, Email Webhook, Custom SMTP). Its normalised surface is an `overrides` object covering `to`, `from`, `cc`, `bcc`, `replyTo`, `senderName`, with a documented merge behaviour: "By default, Novu merges override `to` addresses with the subscriber email," changeable with `replaceToRecipient: true`.

Everything beyond that goes through `_passthrough`, and the documentation is admirably blunt about what that means: *"Each provider has its own supported extra fields. Those extra fields are not validated by Novu and are passed directly to the provider SDK."* You can pass `body`, `headers` and `query`; the cited example is Resend's `tags`.

Two further findings from Novu:
- **The abstraction imposes its own floor:** a 20 MB total attachment limit — below SES v2's 40 MB, below Resend's 40 MB, below Postmark's 50 MB batch payload. The abstraction is not merely lossy, it is *restrictive*: it caps you below what several underlying providers allow.
- **One transport has a capability the others don't:** "Empty `to` fields with `cc`/`bcc` are only supported on **Custom SMTP (Nodemailer)**." A perfectly ordinary email construction (BCC-only) is expressible over SMTP and not over the provider APIs. This is a small but exact demonstration that SMTP is the more expressive substrate, and that a unified abstraction over both must either forbid the construction everywhere or leak.

**Courier** occupies the same category. I did not obtain first-party Courier documentation on provider-specific passthrough within this research pass; **its exact escape-hatch mechanics are UNVERIFIED.** (The search results for Courier were dominated by its own comparison-marketing blog posts, which are not usable as evidence.)

### C.6 What actually leaks — the four recurring failure modes

Across five independent abstractions in three languages, the same four things break:

**1. Provider-native taxonomy (tags, categories, metadata, message streams, custom args).** Every provider has one; no two agree on cardinality (Postmark: 1 tag, max 1000 chars; SendGrid: categories; SES: `EmailTags` with "strict limitations on characters allowed"; Mailjet/Mailtrap/Postal/SparkPost: max 1 tag per Anymail), on naming (SES "tags" = Symfony "metadata"), or on whether the value is indexed for analytics. Degradation is either silent (Symfony's `X-Tag` rewrite) or fatal (`AnymailUnsupportedFeature`). There is no third option.

**2. Templates and per-recipient substitution.** This is where the recipient-model divergence in Part A becomes an application-visible problem. `merge_data` means: SendGrid `personalizations[].substitutions` / `dynamic_template_data`; Brevo `messageVersions[].params`; SES `BulkEmailEntries[].ReplacementTemplateData`; Mailgun `recipient-variables` with `%recipient.key%`; Mailjet `Variables` + `TemplateLanguage`; Postmark `TemplateModel` on `/email/batchWithTemplates`. These are not the same operation. Anymail documents the fallout precisely: on Postmark "merge data through its template APIs, so non-empty `merge_data` … requires a `template_id`"; on SES "Merge features require `template_id`" *and* templated sends lose "Attachments and inline images" and "Alternative parts (including AMPHTML)". And on Loops there is no non-template path at all — the API has no body field.

**3. Tracking controls.** Anymail's footnote [3] — "The ESP supports tracking, but Anymail can't enable/disable it for individual messages" — applies to SES, Brevo, Mailtrap and Resend. Postmark adds the asymmetry that a message-level `track_opens=False` "cannot override open tracking if enabled in Postmark's server defaults," so the *direction* of the override matters. A boolean in the abstraction maps to a tri-state (on / off / defer-to-server) that only some providers implement.

**4. Result and error semantics.** Django returns a count. Symfony's `TransportException` flattens providers' structured error objects. Nodemailer's SES transport loses SES's `Throttling` code before the callback. Meanwhile the underlying APIs return, variously: nothing at all (Graph), an id (Resend, Gmail, Mailgun), an id in a *header* (SendGrid), per-message status objects (Postmark batch), a 14-value status enum per destination (SES bulk), and per-recipient UUIDs (Mailjet). No abstraction in this survey models that range; Anymail's `anymail_status` with "per-recipient details" comes closest and is the only one that even tries.

### C.7 Does the abstraction succeed?

Qualified yes — for a narrower job than is usually claimed.

**Where abstraction demonstrably works:** transport swapping for the common core (`from`/`to`/`cc`/`bcc`/`subject`/`text`/`html`/`attachments`); development and test backends (`log`, `array`, `locmem`, `console`, `stream`) which are pure profit and impossible without an abstraction; composite transports (Laravel/Symfony `failover` and `roundrobin`) which no single-provider SDK offers; credential and configuration normalisation (the DSN); and MIME construction, which is genuinely provider-independent and is where the compliance value now lives.

**Where it demonstrably fails:** anything a provider sells as a differentiator. Templates, tags/categories/metadata, message streams, per-recipient substitution, tracking overrides, suppression-list interaction, scheduling semantics, and per-recipient result reporting. Every abstraction surveyed has an escape hatch for exactly this class — `esp_extra` (Anymail), `options` + `using:` callback (Laravel), `getHeaders()->addHeader()` (Symfony/Drupal), the `ses` object (Nodemailer), `_passthrough` (Novu) — and every one of those hatches is documented as unvalidated and non-portable.

**The design lessons, ranked by how well the evidence supports them:**

1. **Fail loudly on unsupported features.** Anymail raises `AnymailUnsupportedFeature`; Symfony silently degrades a tag to an `X-Tag` header. The first is a bug report; the second is a production mystery six months later. Provide the opt-out (`ANYMAIL_IGNORE_UNSUPPORTED_FEATURES`) but never make it the default.
2. **Model the richest result shape, with `Unknown` as a first-class value.** Per-recipient outcomes (Mailjet's shape), degrading to per-message (Postmark), degrading to per-request (SendGrid), degrading to nothing (Graph). Never a count. Never "delivered" as the name of an acceptance.
3. **Reuse SES's `BulkEmailEntryResult` status enum as the normalised vocabulary.** It is the only vendor-published taxonomy that already distinguishes per-message permanent failure, account-level failure that should stop the queue, and explicitly-retryable transient failure.
4. **Make the escape hatch first-class and typed per provider, not a `dict`.** All five abstractions converged on an escape hatch; four of the five typed it as an untyped bag. The hatch is not the failure — pretending it is exceptional is.
5. **Own the MIME.** Nodemailer's `stream` transport is the correct architectural instinct: the RFC 5322 document is the product; transports are outputs. This is what the Gmail API (raw-only), SES (`Content.Raw`), Mailgun (`/messages.mime`) and Graph (base64 MIME) all already accept, and what the 2024/25 authentication rules now require you to control.
6. **Surface provider MIME mutation explicitly.** Postmark replaces `Message-ID` unless you send `X-PM-KeepID: true`; SES modifies `Date` and `Message-ID`, which is why Nodemailer excludes them from DKIM. An abstraction that signs messages must know, per provider, which headers the provider will rewrite. This cannot be abstracted away — it can only be catalogued.
7. **Do not cap below the providers.** Novu's 20 MB attachment ceiling is lower than SES's 40 MB, Resend's 40 MB and Postmark's 50 MB batch payload. An abstraction should expose each provider's real limit and validate against it, not impose a lowest-common-denominator floor.
8. **Treat `+api` and `+smtp` as different transports, not styles of the same one.** Symfony's own bridges already do this implicitly (different dependencies, different feature encodings), and the evidence in Part A is unambiguous: same provider, different recipient ceilings (SendGrid 1,000 vs 10,000; Gmail 500 vs 100), different feature encodings (`Tag` field vs `X-PM-Tag`), different observability (Resend: "we don't provide SMTP server logs"), and different error timing (Postmark: the REST API tells you synchronously about a hard-bounce-deactivated recipient; SMTP does not).

---

## Unverified items — consolidated

Everything in this list was sought and not confirmed against current first-party documentation on 2026-08-30. None of it should be relied on.

1. **Amazon SES duplicate suppression / deduplication window.** Not present in the SES v2 `SendEmail` or `SendBulkEmail` API references, the SES FAQ, `troubleshoot-generic`, or `troubleshoot-delivery`. No idempotency token of any kind is documented for SES send operations.
2. **SES `SendBulkEmail` maximum `BulkEmailEntries` per request.** Not stated in the API reference; the quotas page gives "Maximum destinations for templated email: 50", which is the closest documented figure but is not stated as the array bound.
3. **Whether SES event-publishing `messageId` is byte-identical to the API's returned `MessageId`.** Universally assumed; not stated on the event-publishing page.
4. **SendGrid idempotency support.** No mechanism found; no explicit vendor statement of non-support found either.
5. **SendGrid per-endpoint numeric rate limits for Mail Send.** Only the header trio and an illustrative `500`/`150`; the FAQ's "10,000 requests per second" is the only number.
6. **Postmark numeric rate limits.** Only the 429 description; no RPS published.
7. **Whether Postmark's webhook `MessageID` is stated to equal the send-API `MessageID`.** Both fields exist and share a name; explicit equality is not documented.
8. **Mailgun API rate limits for sending.** Not documented on any page reached; the `mg_limits` user-manual URL 404s.
9. **Mailgun per-recipient results for batch sends.** Not documented; the response is a single id.
10. **Mailgun HTTP-vs-SMTP documented semantic differences.** Not compared in the docs.
11. **Resend batch per-email error reporting.** Documented contract is index-correlated ids; per-item error objects are not documented.
12. **Resend rate-limit response header names.** 429 and the 10 req/s figure are documented; header names are not.
13. **Brevo `Idempotency-Key` semantics.** Appears only as an example value inside the `headers` object example. No TTL, conflict behaviour, or dedicated documentation. **Assume unsupported.**
14. **Brevo attachment size limit.** Extensions enumerated; no byte ceiling documented.
15. **Brevo API rate limits.**
16. **Brevo SMTP relay hostname, ports, and API-vs-SMTP differences.** The relay is referenced from the transactional guide; the detail page 404'd on the URL tried.
17. **Mailjet: max messages per Send API call, max recipients per message, payload size limit, API rate limits.** None documented in `guides/_send-api.md`. The "Max allowed - 50" recipient figure comes only from a 2018 GitHub issue error string and must not be treated as current.
18. **Mailjet `SandboxMode` and `AdvanceErrorHandling` exact semantics.**
19. **Mailjet SMTP relay hostname/ports and differences.**
20. **Loops: whether a message id is returned on success**, and whether a same-payload idempotency replay returns the original response or a 409. Documented behaviour is "409 Conflict" on idempotency-key violation, which reads as reject-duplicate rather than replay-original.
21. **Loops SMTP relay.** Not documented; assume none.
22. **Microsoft Graph per-mailbox send throttling.** The Graph throttling-limits reference has no Outlook/mail service entry; only Exchange Online service limits apply.
23. **Microsoft Graph `sendMail` attachment size ceiling.** The 3 MB / 3–150 MB figures are documented for the attachment resource on saved messages/events, not for the one-shot `sendMail` call.
24. **The draft-then-send Graph pattern** (`POST /messages` → read `id` → `POST /messages/{id}/send`) as a way to obtain a message id. Not documented on the `sendMail` page; not verified.
25. **Microsoft Exchange Online SMTP AUTH retirement — first-party confirmation of the December 2026 / H2 2027 dates.** Microsoft Learn points to techcommunity post 4489835, which did not render its body to a plain fetch. The dates come from two dated secondary sources (Office 365 for IT Pros 2026-01-29; WindowsForum 2026-01-27) that agree with each other. **Confirm against the first-party post before publishing these dates.**
26. **Microsoft's Outlook.com high-volume sender requirements — first-party text.** techcommunity post 4399730 did not render; the threshold, dates and error string come from dmarcian (2025-04-04, updated 2025-05-02) and Mailgun's blog (2025-05-01), which agree.
27. **Microsoft HVE basic-auth extension to September 2028.** From Practical365 (2025-05-12), a well-regarded secondary source; the Microsoft Learn HVE page confirms basic auth is currently supported but does not state the 2028 date.
28. **Any market-share or volume-split data for API vs SMTP transactional email.** No credible, methodologically-disclosed source found. All results were vendor marketing.
29. **Courier's provider-specific passthrough mechanics.** Not obtained from first-party docs in this pass.
30. **`@sendgrid/mail` npm figure window.** Captured via the `last-week` endpoint, which returned 2026-08-17 → 2026-08-23, matching the explicit-range queries used for the other packages; the other seven were queried with an explicit range.

---

## Bibliography

All URLs observed **2026-08-30** unless otherwise noted.

### Amazon SES
- https://docs.aws.amazon.com/ses/latest/APIReference-V2/API_SendEmail.html
- https://docs.aws.amazon.com/ses/latest/APIReference-V2/API_SendBulkEmail.html
- https://docs.aws.amazon.com/ses/latest/APIReference-V2/API_BulkEmailEntryResult.html
- https://docs.aws.amazon.com/ses/latest/APIReference-V2/API_BulkEmailEntry.html
- https://docs.aws.amazon.com/ses/latest/dg/quotas.html
- https://docs.aws.amazon.com/ses/latest/dg/send-email-api.html
- https://docs.aws.amazon.com/ses/latest/dg/send-email-raw.html
- https://docs.aws.amazon.com/ses/latest/dg/send-email-smtp.html
- https://docs.aws.amazon.com/ses/latest/dg/smtp-connect.html
- https://docs.aws.amazon.com/ses/latest/dg/monitor-using-event-publishing.html
- https://docs.aws.amazon.com/ses/latest/dg/troubleshoot-error-messages.html
- https://docs.aws.amazon.com/ses/latest/dg/troubleshoot-delivery.html
- https://aws.amazon.com/ses/faqs/
- https://repost.aws/knowledge-center/ec2-port-25-throttle

### SendGrid (Twilio)
- https://www.twilio.com/docs/sendgrid/api-reference/mail-send/mail-send
- https://www.twilio.com/docs/sendgrid/api-reference/mail-send
- https://www.twilio.com/docs/sendgrid/api-reference/mail-send/limitations
- https://www.twilio.com/docs/sendgrid/for-developers/sending-email/v3-mail-send-faq
- https://www.twilio.com/docs/sendgrid/api-reference/how-to-use-the-sendgrid-v3-api/rate-limits
- https://www.twilio.com/docs/sendgrid/for-developers/tracking-events/event
- https://www.twilio.com/docs/sendgrid/glossary/x-message-id
- https://www.twilio.com/docs/sendgrid/for-developers/sending-email/getting-started-smtp
- https://www.twilio.com/docs/sendgrid/for-developers/sending-email/building-an-x-smtpapi-header
- https://github.com/sendgrid/docs/issues/2797 (opened 2017-07-27)

### Postmark
- https://postmarkapp.com/developer/api/email-api
- https://postmarkapp.com/developer/api/templates-api
- https://postmarkapp.com/developer/api/overview
- https://postmarkapp.com/developer/webhooks/webhooks-overview
- https://postmarkapp.com/developer/user-guide/send-email-with-smtp
- https://postmarkapp.com/support/article/what-is-an-idempotency-key

### Mailgun
- https://documentation.mailgun.com/docs/mailgun/api-reference/openapi-final/tag/Messages/
- https://documentation.mailgun.com/docs/mailgun/api-reference/send/mailgun/messages
- https://documentation.mailgun.com/docs/mailgun/api-reference/openapi-final/tag/Events/
- https://documentation.mailgun.com/docs/mailgun/user-manual/sending-messages/batch-sending
- https://documentation.mailgun.com/docs/mailgun/user-manual/sending-messages/send-http
- https://documentation.mailgun.com/docs/mailgun/user-manual/events/webhooks/
- https://feedback.mailgun.com/forums/156243-feature-requests/suggestions/18429739-add-support-for-idempotent-requests-to-the-api (open feature request)

### Resend
- https://resend.com/docs/api-reference/emails/send-email
- https://resend.com/docs/api-reference/emails/send-batch-emails
- https://resend.com/docs/api-reference/introduction
- https://resend.com/docs/api-reference/errors
- https://resend.com/docs/dashboard/emails/idempotency-keys
- https://resend.com/docs/dashboard/webhooks/introduction
- https://resend.com/docs/send-with-smtp
- https://resend.com/changelog

### Brevo
- https://developers.brevo.com/reference/sendtransacemail
- https://developers.brevo.com/reference/send-transac-email
- https://developers.brevo.com/docs/send-a-transactional-email
- https://developers.brevo.com/docs/transactional-webhooks

### Mailjet
- https://raw.githubusercontent.com/mailjet/api-documentation/master/guides/_send-api.md (vendor's public docs source)
- https://raw.githubusercontent.com/mailjet/api-documentation/master/guides/_event-api.md
- https://raw.githubusercontent.com/mailjet/api-documentation/master/guides/_getting-started2.md
- https://github.com/mailjet/mailjet-apiv3-nodejs/issues/67 (2018-09-13; historical only)
- Note: https://dev.mailjet.com/* returns no content to plain HTTP fetches (client-rendered SPA).

### Loops
- https://loops.so/docs/api-reference/send-transactional-email
- https://loops.so/docs/api-reference/intro
- https://loops.so/docs/webhooks

### Microsoft
- https://learn.microsoft.com/en-us/graph/api/user-sendmail
- https://learn.microsoft.com/en-us/graph/api/resources/attachment
- https://learn.microsoft.com/en-us/graph/throttling-limits
- https://learn.microsoft.com/en-us/office365/servicedescriptions/exchange-online-service-description/exchange-online-limits
- https://learn.microsoft.com/en-us/exchange/clients-and-mobile-in-exchange-online/deprecation-of-basic-authentication-exchange-online
- https://learn.microsoft.com/en-us/lifecycle/announcements/exchange-online-basic-auth-deprecated (pub. 2019-09-20, upd. 2021-03-18)
- https://learn.microsoft.com/en-us/exchange/mail-flow-best-practices/high-volume-mails-m365
- https://learn.microsoft.com/en-us/exchange/mail-flow-best-practices/how-to-set-up-a-multifunction-device-or-application-to-send-email-using-microsoft-365-or-office-365
- https://learn.microsoft.com/en-us/azure/virtual-network/troubleshoot-outbound-smtp-connectivity (page updated 2026-03-27)
- https://learn.microsoft.com/en-us/azure/communication-services/quickstarts/email/send-email-smtp/smtp-authentication
- https://techcommunity.microsoft.com/blog/exchange/updated-exchange-online-smtp-auth-basic-authentication-deprecation-timeline/4489835 (body did not render; referenced by MS Learn)
- https://techcommunity.microsoft.com/blog/exchange/exchange-online-to-retire-basic-auth-for-client-submission-smtp-auth/4114750 (body did not render)
- https://techcommunity.microsoft.com/blog/microsoftdefenderforoffice365blog/strengthening-email-ecosystem-outlook%E2%80%99s-new-requirements-for-high%E2%80%90volume-senders/4399730 (body did not render; metadata last-modified 2025-04-30)

### Google
- https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/send
- https://developers.google.com/workspace/gmail/api/reference/quota
- https://support.google.com/a/answer/81126 (Email sender guidelines)
- https://knowledge.workspace.google.com/admin/sync/transition-from-less-secure-apps-to-oauth
- https://knowledge.workspace.google.com/admin/gmail/advanced/route-outgoing-smtp-relay-messages-through-google
- https://knowledge.workspace.google.com/admin/gmail/gmail-sending-limits-in-google-workspace
- https://docs.cloud.google.com/compute/docs/tutorials/sending-mail

### Yahoo
- https://senders.yahooinc.com/best-practices/

### Abstractions
- https://symfony.com/doc/current/mailer.html
- https://github.com/symfony/symfony/issues/35047 (closed 2019-12-19)
- https://github.com/symfony/symfony/pull/42941 (opened 2021-09-08, merged 2021-09-10)
- https://github.com/symfony/symfony-docs/issues/18386 (2023-06-08)
- https://www.drupal.org/project/symfony_mailer/issues/3511206 (2025-03-05 → 2025-03-24; MR #168 2025-06-02)
- https://laravel.com/docs/12.x/mail
- https://docs.djangoproject.com/en/5.2/topics/email/
- https://anymail.dev/en/stable/esps/
- https://anymail.dev/en/stable/esps/postmark/
- https://anymail.dev/en/stable/esps/amazon_ses/
- https://anymail.dev/en/stable/sending/anymail_additions/
- https://nodemailer.com/transports/
- https://nodemailer.com/transports/ses
- https://github.com/nodemailer/nodemailer/issues/1660 (2024-05-28, closed as not planned)
- https://docs.novu.co/platform/integrations/email

### Statistics
- https://api.npmjs.org/downloads/point/2026-08-17:2026-08-23/{nodemailer, resend, postmark, mailgun.js, @aws-sdk/client-ses, @aws-sdk/client-sesv2, @getbrevo/brevo}
- https://api.npmjs.org/downloads/point/last-week/@sendgrid/mail (returned window 2026-08-17 → 2026-08-23)
- https://pypistats.org/api/packages/{aiosmtplib, sendgrid, resend, postmarker, django-anymail, django}/recent

### Dated secondary sources (used only where first-party pages did not render)
- Office 365 for IT Pros, "SMTP AUTH Client Submission Retirement Delayed", 2026-01-29 — https://office365itpros.com/2026/01/29/smtp-auth-basic-retirement/
- WindowsForum, "Exchange Online SMTP AUTH Basic Authentication: 2026 Default Disable and 2027 Removal Timeline", 2026-01-27
- Practical365, "Microsoft Changes Strategy for High Volume Email", 2025-05-12 — https://practical365.com/hve-new-strategy/
- dmarcian, "Microsoft Enforces SPF, DKIM, DMARC for High-Volume Senders", 2025-04-04 (upd. 2025-05-02) — https://dmarcian.com/microsoft-enforces-spf-dkim-dmarc/
- Mailgun, "Microsoft Outlook sender requirements 2025", 2025-05-01 — https://www.mailgun.com/blog/deliverability/microsoft-sender-requirements/
