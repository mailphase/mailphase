/**
 * `@mailphase/message` — the shared TypeScript contract layer.
 *
 * > Mailphase composes email that is correct by construction, serializes it to bytes you can
 * > reproduce exactly, and tells you what the server actually did with it — including when it
 * > cannot know.
 *
 * **Public runtime behaviour is limited to the narrow address/Content-ID safety layer, explicit
 * envelope construction, and the authorized programmer-error classes.** Internal context-free
 * validation, serializer, MIME, whole-message, envelope-derivation, PreparedSubmission, and
 * capability-gate kernels support later stages, but there is still no `compose()`, `serialize()`,
 * public `deriveEnvelope(Message)`, or public `prepared()`. Those arrive in later milestones, and
 * until they do this package deliberately ships no placeholder.
 *
 * ## The four boundaries this file exists to make mechanical
 *
 * ```
 * MessageInput  →  Message  →  SerializedMessage  →  PreparedSubmission
 * ```
 *
 * - **`MessageInput` is not a `Message`.** Input is what a caller writes; a `Message` is validated,
 *   normalized, frozen and branded. `compose()` is the only arrow between them.
 * - **A `Message` is not a `SerializedMessage`.** Bytes are produced once, from a message and a
 *   context, and are a pure function of the pair.
 * - **A `SerializedMessage` is not a `PreparedSubmission`.** A submission carries bytes plus the
 *   envelope plus the requirements, and it is the only thing a transport ever sees.
 * - **Message headers are not the SMTP envelope.** `HeaderMailbox` may carry a display name;
 *   `EnvelopeMailbox` is a bare address by type. `To:` renders what the caller wrote; the envelope
 *   is de-duplicated. `ReversePath` may be `null`, because `<>` is a legal envelope sender and an
 *   illegal `From:`.
 *
 * And two more the result model makes mechanical:
 *
 * - **Submission acceptance is not delivery.** No field is named `delivered` and no variant implies
 *   it. A 250 is a custody receipt.
 * - **Transport outcomes are values, not exceptions.** `CompletionUnknown` is a first-class result,
 *   which is what makes it impossible for a `catch`-and-retry idiom to blind-retry an ambiguous
 *   send.
 *
 * ## A note on capability spellings
 *
 * `Capability` uses camelCase string literals (`"smtpUtf8"`, `"eightBitMime"`) — that is the
 * **TypeScript** representation. The language-neutral conformance corpus names the same two
 * capabilities by their SMTP extension keywords (`SMTPUTF8`, `8BITMIME`) — that is the
 * **protocol** representation. Both are correct in their own domain; see
 * `docs/implementation-decisions/0001-capability-representation.md`.
 *
 * ## What is exported
 *
 * Exactly the 43 shared type names frozen in Product Doctrine §24.1 plus the address, Content-ID,
 * explicit-envelope, result-helper, and error runtime names authorized by Milestones 3A–5C. Internal parsers,
 * serializer encoders, MIME/whole-message/envelope derivation, PreparedSubmission construction,
 * capability evaluation, header writing, normalization, warning analysis, IDNA and SMTPUTF8
 * metadata are not re-exported, and the package `exports` map permits no deep package import.
 */

export { envelopeMailbox, mailbox, parseMailbox, parseMailboxList } from "./address.js";
export { cidUrl, contentId } from "./content-id.js";
export {
  BoundaryCollisionError,
  EmptyMessageError,
  HeaderInjectionError,
  InvalidAddressError,
  InvalidListUnsubscribeError,
  MailphaseError,
  MessageError,
  NoRecipientsError,
  OrphanedInlineError,
  ReservedHeaderError,
  SendFailedError,
  UnfoldableHeaderError,
} from "./errors.js";

// ── addresses and identity ────────────────────────────────────────────────────────────────────
export type {
  AddrSpec,
  ContentId,
  EnvelopeMailbox,
  HeaderMailbox,
  MessageId,
  Recipient,
  ReversePath,
} from "./address.js";

// ── content ───────────────────────────────────────────────────────────────────────────────────
export type {
  Attachment,
  CalendarPart,
  HeaderValue,
  InlineResource,
  ListHeaders,
  Source,
} from "./content.js";

// ── the message ───────────────────────────────────────────────────────────────────────────────
export type { Message, MessageInput, Warning } from "./message.js";

// ── serialization and submission ──────────────────────────────────────────────────────────────
export type {
  MimeNode,
  PreparedSubmission,
  SerializationContext,
  SerializedMessage,
  StructuredProjection,
} from "./serialization.js";

// ── envelope ──────────────────────────────────────────────────────────────────────────────────
export { envelope } from "./envelope.js";
export type { Dsn, Envelope, EnvelopeOverride } from "./envelope.js";

// ── capabilities and transport ────────────────────────────────────────────────────────────────
export type { Capability, TransportCapabilities } from "./capability.js";
export type { SubmitOptions, Transport } from "./transport.js";

// ── the total result model ────────────────────────────────────────────────────────────────────
export { assertAccepted, describeResult, isRetryable } from "./result.js";
export type {
  Accepted,
  CompletionUnknown,
  Diagnostics,
  Mitigation,
  NotSent,
  PartiallyAccepted,
  Phase,
  Reason,
  RecipientOutcome,
  RetryGuidance,
  SendRecord,
  SendResult,
} from "./result.js";

// ── observability ─────────────────────────────────────────────────────────────────────────────
export type { MailphaseEvent, Observer, TlsState } from "./observability.js";
