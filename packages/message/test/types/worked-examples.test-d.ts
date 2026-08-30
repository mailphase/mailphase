/**
 * The Product Doctrine's worked examples, as compile-time fixtures.
 *
 * §24.5 is UX authority: it shows what a caller actually writes. If an object literal from those
 * examples does not satisfy `MessageInput`, the contract is wrong — not the example. `satisfies`
 * is used rather than a type annotation so that each literal is checked *and* keeps its own narrow
 * inferred type, which is how a typo inside one is caught.
 *
 * No runtime function is called here. `compose()`, `mailbox()` and `contentId.random()` do not
 * exist yet, and calling something unimplemented to test an input type would be testing nothing.
 */

import type { ContentId, MessageId, MessageInput } from "../../src/index.js";

declare const logo: ContentId;
declare const icsText: string;
declare const priorMessageId: MessageId;

// ── §24.5 example 1 — minimal send ────────────────────────────────────────────────────────────
//
// The modal message. Everything about the design is judged by whether this stays this short.
export const minimal = {
  from: "Acme <no-reply@acme.com>",
  to: "dana@example.com",
  subject: "Your receipt",
  text: "Thanks for your order.",
} satisfies MessageInput;

// ── §24.5 example 2 — HTML plus plain text, and a recipient list ──────────────────────────────
//
// Both address forms in one list: a bare addr-spec and a display-name form for the narrow reader.
// The emitted structure is `multipart/alternative[ text/plain, text/html ]`, ordered by type
// rather than by call order, so there is no list here to get wrong.
export const textAndHtml = {
  from: "Acme <no-reply@acme.com>",
  to: ["dana@example.com", "Sam Reyes <sam@example.com>"],
  subject: "Your receipt",
  text: "Thanks for your order. View it at https://acme.com/o/812",
  html: "<p>Thanks for your order. <a href='https://acme.com/o/812'>View it</a>.</p>",
} satisfies MessageInput;

// ── §24.5 example 3 — an attachment ───────────────────────────────────────────────────────────
//
// A filesystem source is opt-in per attachment and exists only in runtimes that have a filesystem.
// The non-ASCII filename is the point: the compat profile emits a readable ASCII fallback plus
// `filename*`, so the worst case is `Rechnung_Marz_2026.pdf` rather than `ATT00001.dat`.
export const withAttachment = {
  from: "billing@acme.com",
  to: "dana@example.com",
  subject: "Invoice 812",
  text: "Attached.",
  attachments: [{ source: { file: "/srv/invoices/812.pdf" }, filename: "Rechnung März 2026.pdf" }],
} satisfies MessageInput;

// ── §24.5 example 4 — an inline image ─────────────────────────────────────────────────────────
//
// `cid` is required on an inline resource, and it is a branded token rather than a string, so the
// `<>`-in-the-header / no-`<>`-in-the-URL rule cannot be got wrong by writing the value by hand.
export const withInline = {
  from: "news@acme.com",
  to: "dana@example.com",
  subject: "March update",
  text: "Plain-text version.",
  html: `<img src="cid:${logo}" alt="Acme"><p>Hello!</p>`,
  inline: [{ cid: logo, source: { file: "./logo.png" } }],
} satisfies MessageInput;

// ── §24.5 example 5 — Bcc ─────────────────────────────────────────────────────────────────────
//
// Bcc recipients reach the envelope and never the transmitted bytes. No option changes that, so
// there is no field here that could turn it off.
export const withBcc = {
  from: "hr@acme.com",
  to: "team@acme.com",
  bcc: ["audit@acme.com", "legal@acme.com"],
  subject: "Policy update",
  text: "…",
} satisfies MessageInput;

// A Bcc-only message may opt into the traditional placeholder, explicitly (§12.4).
export const undisclosed = {
  from: "hr@acme.com",
  bcc: ["audit@acme.com", "legal@acme.com"],
  subject: "Policy update",
  text: "…",
  undisclosedRecipients: true,
} satisfies MessageInput;

// ── §24.5 example 6 — a custom envelope sender ────────────────────────────────────────────────
//
// The reverse path is what SPF authenticates, and it is deliberately separate from `From:`.
export const verp = {
  from: "Acme <no-reply@acme.com>",
  to: "dana@example.com",
  subject: "Newsletter",
  html: "…",
  envelope: { from: "bounces+u812@mail.acme.com" },
} satisfies MessageInput;

// A DSN or bounce sender uses the null reverse path — `MAIL FROM:<>` — which is exactly why
// `EnvelopeOverride["from"]` admits `null` and a plain string could not model the sender.
export const nullReversePath = {
  from: "Acme <no-reply@acme.com>",
  to: "dana@example.com",
  subject: "Delivery report",
  text: "…",
  envelope: { from: null },
} satisfies MessageInput;

// Request-side DSN parameters, gated on the transport declaring the capability.
export const withDsn = {
  from: "ops@acme.com",
  to: "dana@example.com",
  subject: "Shipment",
  text: "…",
  envelope: { from: "bounces@acme.com", dsn: { notify: ["failure", "delay"], envelopeId: "s-812" } },
} satisfies MessageInput;

// ── §24.5 example 13 — custom headers and structured List-* headers ───────────────────────────
//
// Provider-specific headers are expressible without being special-cased. The `List-*` family is
// structured rather than free-text, because free text is where the 2026 `List-*` advisory lived.
export const withHeaders = {
  from: "news@acme.com",
  to: "dana@example.com",
  subject: "March update",
  html: "…",
  headers: { "X-Campaign-Id": "spring-2026", "X-PM-Message-Stream": "broadcast" },
  list: {
    unsubscribe: { url: "https://acme.com/u/812", mailto: "u@acme.com", oneClick: true },
    id: "news.acme.com",
  },
  priority: "low",
} satisfies MessageInput;

// A repeated header field is expressed as an array value (§6.6).
export const repeatedHeader = {
  from: "news@acme.com",
  to: "dana@example.com",
  subject: "Tagged",
  text: "…",
  headers: { "X-Tag": ["a", "b"], "X-Sequence": 3, "X-Sent-At": new Date(0) },
} satisfies MessageInput;

// ── §24.5 example 14 — a calendar invitation ──────────────────────────────────────────────────
//
// Three named body slots, not an open alternatives list. The `method` parameter survives because
// stripping it is what breaks Outlook.
export const invitation = {
  from: "calendar@acme.com",
  to: "dana@example.com",
  subject: "Invitation: Design review",
  text: "Design review, Tue 10:00. Details attached.",
  html: "<p>Design review, Tue 10:00.</p>",
  calendar: { method: "REQUEST", content: icsText, filename: "design-review.ics" },
} satisfies MessageInput;

// ── Threading, idempotency and the quoted-local-part policy ───────────────────────────────────
export const reply = {
  from: "support@acme.com",
  to: "dana@example.com",
  subject: "Re: Your receipt",
  text: "…",
  inReplyTo: priorMessageId,
  references: [priorMessageId],
} satisfies MessageInput;

export const idempotent = {
  from: "billing@acme.com",
  to: "dana@example.com",
  subject: "Receipt",
  html: "…",
  idempotencyKey: "order-812-receipt",
} satisfies MessageInput;

export const widenedGrammar = {
  from: "a@b.com",
  to: "dana@example.com",
  subject: "…",
  text: "…",
  allowQuotedLocalPart: true,
} satisfies MessageInput;

// An attachment whose content is already in memory, and one that is streamed. Both are replayable;
// the stream form is a factory precisely so that a retry can read it again.
export const sources = {
  from: "a@b.com",
  to: "dana@example.com",
  subject: "…",
  text: "…",
  attachments: [
    { source: { bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]) }, filename: "a.pdf" },
    { source: { text: "col1,col2\n", charset: "utf-8" }, filename: "b.csv" },
    {
      source: { stream: (): ReadableStream<Uint8Array> => new ReadableStream(), size: 1024 },
      filename: "c.bin",
      mediaType: "application/octet-stream",
    },
  ],
} satisfies MessageInput;
