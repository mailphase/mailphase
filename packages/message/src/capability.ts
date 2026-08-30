/**
 * Capability contracts — Product Doctrine §20.1, §20.2, §20.3.
 *
 * Two concepts that look similar and must never be collapsed:
 *
 * - **`Capability`** is something a *message or submission requires*. It is a small closed set of
 *   string literals and it is computed at serialization, never guessed (§20.2).
 * - **`TransportCapabilities`** is what a *transport can do*. It is a rich record, not a string
 *   set, because several of its answers are not booleans — `perRecipientResults` has three
 *   meaningfully different values and `idempotencyKeys` carries limits when it is supported.
 *
 * Flattening the second into the first would lose exactly the information the capability check
 * exists to use.
 */

/**
 * What a message or submission requires of a transport (§20.1).
 *
 * **These camelCase literals are the TypeScript representation.** The language-neutral conformance
 * corpus in `conformance/v1/` names the two extension-derived capabilities by their SMTP extension
 * keywords — `SMTPUTF8` and `8BITMIME` — because that is the protocol's own name for them and the
 * corpus must be readable by an implementation in any language. Both spellings denote the same
 * semantic capability; `tools/conformance/typescript/` holds the explicit mapping between them.
 * See `docs/implementation-decisions/0001-capability-representation.md`.
 *
 * Requirements are derived, never guessed (§20.2): a non-ASCII local-part ⇒ `smtpUtf8`;
 * `preferEightBit` with 8-bit content ⇒ `eightBitMime`; a signer was applied ⇒ `rawMime`; an
 * `envelope` override ⇒ `customEnvelope`; `bcc` present ⇒ `bccWithoutHeader`; `envelope.dsn` ⇒
 * `dsn`; an `idempotencyKey` ⇒ `idempotencyKeys`; a scheduled send ⇒ `scheduledSend`.
 *
 * All are **hard** requirements — an unmet one fails the send before any I/O — except
 * `idempotencyKeys`, which is **soft**: proceeding without it is less safe but still correct, and
 * refusing would make an idempotency-aware application unable to use SMTP at all (§20.3).
 */
export type Capability =
  | "rawMime"
  | "customEnvelope"
  | "bccWithoutHeader"
  | "smtpUtf8"
  | "eightBitMime"
  | "dsn"
  | "idempotencyKeys"
  | "scheduledSend";

/**
 * What a transport can do (§20.1).
 *
 * A static, honest, conservative declaration. `Transport.probe()` may return the intersection of
 * this with what a live server advertised — it may **narrow**, never widen (§20.5).
 */
export type TransportCapabilities = {
  /** Whether the transport can transmit bytes Mailphase produced. `false` for providers that take structured fields only, and a signed submission is then refused rather than rebuilt (§19.3). */
  readonly rawMime: boolean;
  /** Whether a reverse path other than the `From` address can be set (§11.3). */
  readonly customEnvelope: boolean;
  /** Whether Bcc recipients can be delivered without a `Bcc:` header appearing in the bytes (§12.3). */
  readonly bccWithoutHeader: boolean;
  /**
   * When per-recipient results are available.
   *
   * Three values because they are three genuinely different epistemic positions: `"none"` gives
   * one transaction-level answer, `"atSubmission"` gives an answer per recipient at submission
   * time (SMTP's `RCPT` stage), and `"perMessage"` gives one per message in a batch.
   */
  readonly perRecipientResults: "none" | "atSubmission" | "perMessage";
  /** `false`, or the limits that apply when idempotency keys are supported. */
  readonly idempotencyKeys: false | { readonly maxLength: number; readonly ttlSeconds: number };
  /** Whether the composed Message-ID survives submission. When it does not, `messageIdRewritten` fires (§21.2). */
  readonly preservesMessageId: boolean;
  readonly smtpUtf8: boolean;
  readonly eightBitMime: boolean;
  readonly chunking: boolean;
  readonly dsn: boolean;
  readonly scheduledSend: boolean;
  readonly tags: boolean;
  readonly maxMessageBytes?: number;
  readonly maxRecipients?: number;
  readonly maxConcurrency?: number;
};
