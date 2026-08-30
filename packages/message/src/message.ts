/**
 * Message contracts — Product Doctrine §5, §12.4, §6.2.
 *
 * The lifecycle is `plain input object → compose() → immutable Message`, and the two ends of that
 * arrow are deliberately different types.
 *
 * `MessageInput` is what a caller writes: strings where strings are ergonomic, everything
 * optional that can be. `Message` is what `compose()` returns: validated, normalized, deeply
 * frozen, branded, and carrying its computed warnings and its minted Message-ID.
 *
 * There is no mutable builder. A message that can change after serialization is the mechanism
 * behind the DKIM-invalidation class of bugs, and one that can change after envelope derivation is
 * the mechanism behind Bcc leaks. Immutability removes both categories rather than documenting
 * them (§5.1).
 */

import type { MailboxInput, MailboxListInput, MessageId, Recipient, HeaderMailbox } from "./address.js";
import type { Attachment, CalendarPart, HeaderValue, InlineResource, ListHeaders } from "./content.js";
import type { EnvelopeOverride } from "./envelope.js";

/**
 * A non-blocking observation about a composed message (§5.4).
 *
 * Warnings never block. This is how Mailphase delivers the lint value derived from the pain
 * corpus without hidden behaviour: it tells you, and it does nothing. The code set is frozen; the
 * `detail` string is human-facing and is not a compatibility surface.
 */
export type Warning = {
  readonly code:
    | "htmlWithoutText"
    | "inlineWithoutReference"
    | "referenceWithoutInline"
    | "messageIdDomainMismatch"
    | "nonAsciiFilenameCompat"
    | "bccOnlyNoVisibleRecipients"
    | "duplicateRecipient"
    | "attachmentWithoutFilename"
    | "largeMessage"
    | "dateFarFromNow"
    | "calendarWithoutText"
    | "listUnsubscribeWithoutOneClick";
  readonly detail?: string;
};

/**
 * The plain object a caller passes to `compose()` or `send()` (§5.2).
 *
 * Deliberately **not** fields here, each for a stated reason (§5.2, §29):
 * `raw` and `attachment.raw` (a bypass of every guarantee in §6 and §9), `alternatives` (v1 has
 * exactly three named body slots), `xMailer` (Mailphase never emits `X-Mailer` and there is no
 * option to enable it), and auto-generated plain text from HTML (a silent content transformation;
 * the `htmlWithoutText` warning is offered instead).
 *
 * At least one of `text`, `html`, `calendar` or `attachments` must be present. A message with
 * none throws `EmptyMessageError` — legal per RFC 5322, but never what an application meant, and
 * the escape (`text: ""`) is one character.
 */
export type MessageInput = {
  /**
   * Exactly one mailbox. A mailbox-*list* `From:` is legal per RFC 5322 §3.6 but DMARC rejects it
   * (RFC 7489 §6.6.1), so it is unrepresentable here.
   */
  readonly from: MailboxInput;
  /** Emitted as `Sender:`, and the default envelope reverse path when present (§11.2). */
  readonly sender?: MailboxInput;
  readonly replyTo?: MailboxListInput;
  readonly to?: MailboxListInput;
  readonly cc?: MailboxListInput;
  /** Never serialized into transmitted bytes (§12.1). There is no option that changes this. */
  readonly bcc?: MailboxListInput;
  /** Absent omits the header; an empty string emits `Subject:` with an empty value, which is legal and distinct from absent. */
  readonly subject?: string;
  /** Absent is supplied by `SerializationContext.now()` at serialize time. */
  readonly date?: Date;
  /** A bare token, no angle brackets. Absent is minted at `compose()` — not at send (§18.4). */
  readonly messageId?: MessageId;
  readonly inReplyTo?: MessageId;
  readonly references?: readonly MessageId[];
  readonly text?: string;
  /** Never sanitized, never rewritten (§29). */
  readonly html?: string;
  readonly calendar?: CalendarPart;
  /** Each requires a `cid`. An inline resource with no `html` throws `OrphanedInlineError` (§7.2 row 12). */
  readonly inline?: readonly InlineResource[];
  readonly attachments?: readonly Attachment[];
  /** Non-reserved names only; insertion order is preserved (§6.4). */
  readonly headers?: Readonly<Record<string, HeaderValue>>;
  readonly list?: ListHeaders;
  /** Emits the frozen triple of §6.6. `"normal"` emits nothing. */
  readonly priority?: "high" | "normal" | "low";
  readonly autoSubmitted?: "auto-generated" | "auto-replied" | "auto-notified";
  readonly envelope?: EnvelopeOverride;
  /** Carried to transports declaring support; ignored with a warning otherwise (§20.3, §18.4). */
  readonly idempotencyKey?: string;
  /**
   * Emits exactly `To: undisclosed-recipients:;` (§12.4).
   *
   * Off by default: a `To:`-less message is legal, and fabricating the placeholder is both group
   * syntax that RFC 6854 marks Limited Use and a silent content addition. The caller gets the
   * switch and the `bccOnlyNoVisibleRecipients` warning.
   */
  readonly undisclosedRecipients?: boolean;
  /**
   * Widens the accepted grammar to `quoted-string` local-parts (§6.2).
   *
   * Off by default, and every character in the §6.2 rejection table stays rejected even when it is
   * on. The quoted local-part is the universal blind spot: Nodemailer 2025, MimeKit 2026 and
   * Symfony 2026 each shipped an advisory there in a single year.
   */
  readonly allowQuotedLocalPart?: boolean;
};

/**
 * An immutable composed message (§5.1).
 *
 * Structurally opaque and branded: consumers read it through accessors, and `Object.freeze` is
 * applied to the value and its arrays. To change a message, call `compose()` again — optionally
 * through `revise(message, patch)`, which is sugar for `compose({ ...message.input, ...patch })`.
 *
 * The brand exists so that `Message` and `MessageInput` are not mutually assignable. That
 * distinction is the one this milestone exists to make mechanical: a transport must never receive
 * something it could re-serialize, and a caller must never mistake un-validated input for a
 * validated message.
 */
export type Message = {
  readonly __message: unique symbol;

  /** The normalized input, retained so that `revise()` and `toJSON()` are exact (§5.1). */
  readonly input: MessageInput;

  readonly from: HeaderMailbox;
  readonly sender?: HeaderMailbox;
  readonly replyTo: readonly HeaderMailbox[];
  readonly to: readonly Recipient[];
  readonly cc: readonly Recipient[];
  readonly bcc: readonly Recipient[];
  readonly subject?: string;
  readonly date?: Date;
  /** Always present: minted at `compose()` when the caller did not supply one (§18.4). */
  readonly messageId: MessageId;
  readonly inReplyTo?: MessageId;
  readonly references: readonly MessageId[];
  readonly text?: string;
  readonly html?: string;
  readonly calendar?: CalendarPart;
  readonly inline: readonly InlineResource[];
  readonly attachments: readonly Attachment[];
  readonly headers: Readonly<Record<string, HeaderValue>>;
  readonly list?: ListHeaders;
  readonly priority?: "high" | "normal" | "low";
  readonly autoSubmitted?: "auto-generated" | "auto-replied" | "auto-notified";
  readonly envelope?: EnvelopeOverride;
  readonly idempotencyKey?: string;
  readonly undisclosedRecipients: boolean;

  /** Computed at compose, never blocking (§5.4). */
  readonly warnings: readonly Warning[];

  toJSON(): MessageInput;
};
