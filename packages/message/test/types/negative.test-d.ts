/**
 * Negative contract proofs.
 *
 * Every `@ts-expect-error` below is an assertion that a **dangerous semantic substitution does not
 * compile**. These are the more important half of the type tests: a contract that permits the
 * wrong thing is worse than no contract, and `@ts-expect-error` fails the build if the error it
 * expects ever stops happening.
 *
 * Read each one as a sentence: "the type system must refuse this."
 */

import type {
  AddrSpec,
  Capability,
  CompletionUnknown,
  Envelope,
  EnvelopeMailbox,
  HeaderMailbox,
  Message,
  MessageInput,
  PreparedSubmission,
  RetryGuidance,
  SendResult,
  SerializedMessage,
  Source,
  Transport,
  TransportCapabilities,
} from "../../src/index.js";

declare const message: Message;
declare const input: MessageInput;
declare const serialized: SerializedMessage;
declare const submission: PreparedSubmission;
declare const transport: Transport;
declare const envelope: Envelope;
declare const addr: AddrSpec;
declare const result: SendResult;

// ── An envelope mailbox may not carry a display name ──────────────────────────────────────────
//
// The whole point of the type is that there is nowhere for a display name to go. RFC 5321 has no
// room for one in `MAIL FROM` / `RCPT TO`, and a library that let one through would be building a
// command from a value that was never checked for one.

// @ts-expect-error an object with a display name is not an envelope mailbox
export const named: EnvelopeMailbox = { address: addr, name: "Dana" };

// @ts-expect-error a HeaderMailbox is not an EnvelopeMailbox, even though one contains the other
export const headerAsEnvelope: EnvelopeMailbox = { address: addr } satisfies HeaderMailbox;

// @ts-expect-error an arbitrary string is not an address; it has not been through the grammar
export const rawString: EnvelopeMailbox = "dana@example.com";

// @ts-expect-error and neither is an arbitrary string a header mailbox's address
export const rawHeaderAddress: HeaderMailbox = { address: "dana@example.com" };

// ── A transport may never receive something it could re-serialize ─────────────────────────────
//
// This is the boundary that keeps a DKIM signature valid and keeps two transports from producing
// different bytes for one logical message.

// @ts-expect-error submit() takes a PreparedSubmission, never a Message
export const submitMessage = transport.submit(message);

// @ts-expect-error nor a MessageInput
export const submitInput = transport.submit(input);

// @ts-expect-error nor a SerializedMessage: bytes without an envelope are not a submission
export const submitSerialized = transport.submit(serialized);

// @ts-expect-error a submission exposes no message to re-serialize from
export const reserialize = submission.message;

// ── The three stages of the pipeline are not interchangeable ──────────────────────────────────

// @ts-expect-error un-validated input is not a composed message
export const inputAsMessage: Message = input;

// @ts-expect-error and a composed message is not raw input: the brand blocks the substitution
export const messageAsInput: MessageInput = message;

// @ts-expect-error a message is not its bytes
export const messageAsSerialized: SerializedMessage = message;

// ── Retry guidance is three actions, not a boolean and not an open string ─────────────────────

// @ts-expect-error there is no boolean `retryable`; the difference it would erase is the product
export const retryable: boolean = result.retry.retryable;

// @ts-expect-error "retryMayDuplicate" is not spelled like this
export const misspelled: RetryGuidance["action"] = "retryMaybeDuplicate";

// @ts-expect-error and an arbitrary string is not an action
export const openAction: RetryGuidance["action"] = "just-try-again";

// @ts-expect-error retry.recipients is readonly: the 4yz subset is not a scratch array
export const pushRetry = result.retry.recipients.push(addr);

// ── Result variants do not leak their fields across the union ─────────────────────────────────

// @ts-expect-error `dotSentAt` exists only on the ambiguous variant, before narrowing
export const leaked = result.dotSentAt;

// @ts-expect-error `accepted` exists only on the partial variant
export const leakedAccepted = result.accepted;

// @ts-expect-error there is no delivery state, and no variant may claim one
export const delivered: SendResult["kind"] = "delivered";

// @ts-expect-error nor a fifth variant
export const invented: SendResult["kind"] = "refused";

declare const ambiguous: CompletionUnknown;
// @ts-expect-error the ambiguous variant is a value, not a thrown error: it has no Error shape
export const asError: Error = ambiguous;

// ── Capability spellings are exact, and are not the corpus's protocol spellings ───────────────

// @ts-expect-error the corpus spelling is not the TypeScript spelling
export const protocolUtf8: Capability = "SMTPUTF8";

// @ts-expect-error same for the 8-bit extension
export const protocolEightBit: Capability = "8BITMIME";

// @ts-expect-error and a capability is not an open string
export const openCapability: Capability = "chunking";

// @ts-expect-error transport capabilities are a record, not a set of requirement strings
export const flattened: TransportCapabilities = new Set<Capability>(["smtpUtf8"]);

// @ts-expect-error `perRecipientResults` is three-valued, not a boolean
export const perRecipientBoolean: TransportCapabilities["perRecipientResults"] = true;

// ── Immutable collections stay immutable ──────────────────────────────────────────────────────

// @ts-expect-error the envelope's forward paths are readonly
export const pushForward = envelope.forwardPaths.push(addr);

export function mutateForward(): void {
  // @ts-expect-error and an element cannot be assigned into
  envelope.forwardPaths[0] = addr;
}

// @ts-expect-error a message's warnings are readonly
export const pushWarning = message.warnings.push({ code: "largeMessage" });

export function mutateMessage(): void {
  // @ts-expect-error a composed message is deeply readonly
  message.subject = "changed";
}

// @ts-expect-error a readonly array is not assignable to a mutable one
export const mutableAlias: EnvelopeMailbox[] = envelope.forwardPaths;

// ── The forbidden input fields stay unrepresentable ───────────────────────────────────────────
//
// §5.2 and §29: no raw MIME, no per-attachment raw, no open alternatives list, no remote URL, no
// templating. Each of these is a bypass of a guarantee that the rest of the design is built on.

// @ts-expect-error there is no raw-MIME escape hatch, and none is planned
export const raw: MessageInput = { from: "a@b.com", text: "x", raw: "From: spoofed@evil.com\r\n" };

export const rawAttachment: MessageInput = {
  from: "a@b.com",
  // @ts-expect-error nor a per-attachment raw hatch
  attachments: [{ source: { bytes: new Uint8Array() }, raw: "..." }],
};

export const alternatives: MessageInput = {
  from: "a@b.com",
  // @ts-expect-error there is no open alternatives list in v1; there are three named body slots
  alternatives: [{ mediaType: "text/x-amp-html", content: "…" }],
};

// @ts-expect-error Mailphase never fetches a remote URL, so a source cannot name one
export const remote: Source = { url: "https://example.com/invoice.pdf" };

// @ts-expect-error a one-shot stream is not a replayable source; the factory is the contract
export const oneShot: Source = { stream: new ReadableStream<Uint8Array>() };

// @ts-expect-error there is no templating in the message model
export const templated: MessageInput = { from: "a@b.com", template: "welcome", vars: {} };

// @ts-expect-error `X-Mailer` is not a field, and there is no option to enable it
export const mailer: MessageInput = { from: "a@b.com", text: "x", xMailer: "Mailphase" };

// ── Reserved header names and unknown fields ──────────────────────────────────────────────────

// @ts-expect-error a message needs a sender; `from` is required and singular
export const noFrom: MessageInput = { text: "x" };

// @ts-expect-error a mailbox list is not acceptable for `from`: DMARC rejects a multi-mailbox From
export const multiFrom: MessageInput = { from: ["a@b.com", "c@d.com"], text: "x" };

// @ts-expect-error unknown fields are not silently accepted
export const typo: MessageInput = { from: "a@b.com", text: "x", sublect: "typo" };
