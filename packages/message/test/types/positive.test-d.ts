/**
 * Positive contract proofs.
 *
 * The compiler is the test runner. Every declaration below either compiles — in which case the
 * property it names holds — or it does not, in which case the build fails.
 *
 * There is no runtime here and there must not be. Nothing in `@mailphase/message` is implemented
 * yet, so every value is `declare const`: these tests prove what the *types* say, which is the
 * whole of what this milestone delivers.
 */

import type {
  Accepted,
  AddrSpec,
  Attachment,
  CalendarPart,
  Capability,
  CompletionUnknown,
  ContentId,
  Diagnostics,
  Dsn,
  Envelope,
  EnvelopeMailbox,
  EnvelopeOverride,
  HeaderMailbox,
  HeaderValue,
  InlineResource,
  ListHeaders,
  MailphaseEvent,
  Message,
  MessageId,
  MessageInput,
  MimeNode,
  Mitigation,
  NotSent,
  Observer,
  PartiallyAccepted,
  Phase,
  PreparedSubmission,
  Reason,
  Recipient,
  RecipientOutcome,
  RetryGuidance,
  ReversePath,
  SendRecord,
  SendResult,
  SerializationContext,
  SerializedMessage,
  Source,
  StructuredProjection,
  SubmitOptions,
  TlsState,
  Transport,
  TransportCapabilities,
  Warning,
} from "../../src/index.js";
import {
  assertAccepted,
  describeResult,
  envelope as constructEnvelope,
  isRetryable,
  NoRecipientsError,
  SendFailedError,
} from "../../src/index.js";

// ── 1. Every frozen §24.1 shared type name is importable ──────────────────────────────────────
//
// Naming each one in a tuple is what makes this a test rather than a comment: delete an export
// from the barrel and this line stops compiling.
type FrozenNames = [
  MessageInput, Message, SerializedMessage, MimeNode, PreparedSubmission, StructuredProjection,
  HeaderMailbox, EnvelopeMailbox, ReversePath, Recipient, AddrSpec, ContentId, MessageId,
  Attachment, InlineResource, Source, CalendarPart, ListHeaders, HeaderValue,
  Envelope, EnvelopeOverride, Dsn, SerializationContext,
  Transport, TransportCapabilities, Capability, SubmitOptions,
  SendResult, Accepted, PartiallyAccepted, NotSent, CompletionUnknown,
  RecipientOutcome, Diagnostics, Phase, Reason, RetryGuidance, Mitigation, SendRecord,
  Observer, MailphaseEvent, Warning, TlsState,
];
declare const frozenNames: FrozenNames;
type _FrozenCount = Expect<Equals<FrozenNames["length"], 43>>;
void frozenNames;

/** Assert two types are identical, not merely mutually assignable. */
type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

// ── 2. Every SendResult variant narrows exhaustively by `kind` ────────────────────────────────
//
// The `never` binding in the default branch is the totality proof. Add a fifth variant to the
// union without handling it here and this stops compiling — which is what makes the four-variant
// model enforceable rather than aspirational.
declare function classify(result: SendResult): string;
export function exhaustive(result: SendResult): string {
  switch (result.kind) {
    case "accepted":
      return result.acceptedAt;
    case "partiallyAccepted":
      return `${result.accepted.length}/${result.rejected.length}/${result.deferred.length}`;
    case "notSent":
      return result.reason;
    case "completionUnknown":
      return result.explanation;
    default: {
      const unreachable: never = result;
      return classify(unreachable);
    }
  }
}

// ── 3. `CompletionUnknown` exposes its fields only after narrowing ────────────────────────────
declare const anyResult: SendResult;
export function ambiguity(result: SendResult): number | null {
  // Before narrowing, the ambiguity-specific fields do not exist on the union at all.
  if (result.kind !== "completionUnknown") return null;
  const at: string = result.dotSentAt;
  const waited: number = result.waitedMs;
  const written: number = result.bytesWritten;
  const risk: readonly EnvelopeMailbox[] = result.recipientsAtRisk;
  const why: string = result.explanation;
  void at, why, risk;
  return waited + written;
}
void anyResult;

// `CompletionUnknown` is a value, never an exception: it is a member of the ordinary return union.
type _UnknownIsAValue = Expect<Equals<Extract<SendResult, { kind: "completionUnknown" }>, CompletionUnknown>>;

// ── 4. `retryMayDuplicate` is distinguishable from `retry` ────────────────────────────────────
//
// Three actions, not a boolean. A boolean cannot hold the difference between "safe to retry" and
// "retrying may deliver a second copy", and that difference is the product.
type _ThreeActions = Expect<
  Equals<RetryGuidance["action"], "doNotRetry" | "retry" | "retryMayDuplicate">
>;

export function queueDecision(guidance: RetryGuidance): "return" | "throw" | "quarantine" {
  switch (guidance.action) {
    case "doNotRetry":
      return "return";
    case "retry":
      return "throw";
    case "retryMayDuplicate":
      // Never an automatic retry (§18.5).
      return "quarantine";
    default: {
      const unreachable: never = guidance.action;
      return unreachable;
    }
  }
}

// `scope: "transport"` means pause the worker, not just this job.
type _Scope = Expect<Equals<RetryGuidance["scope"], "message" | "transport">>;

// ── 5. `ReversePath` accepts null ─────────────────────────────────────────────────────────────
//
// `<>` is simultaneously a legal envelope sender and an illegal `From:`, which is why a plain
// string cannot model the sender.
export const nullReversePath: ReversePath = null;
declare const bounceAddress: EnvelopeMailbox;
export const addressReversePath: ReversePath = bounceAddress;
type _ReversePath = Expect<Equals<ReversePath, EnvelopeMailbox | null>>;

// ── 6. `EnvelopeMailbox` is a bare address, by type ───────────────────────────────────────────
//
// It is exactly `AddrSpec`, so there is no field for a display name to live in. The negative side
// of this proof is in `negative.test-d.ts`.
type _EnvelopeIsAddrSpec = Expect<Equals<EnvelopeMailbox, AddrSpec>>;
declare const headerMailbox: HeaderMailbox;
export const headerMayName: string | undefined = headerMailbox.name;
export const envelopeFromHeader: EnvelopeMailbox = headerMailbox.address;

// ── 7 & 8. `Transport.submit()` takes a PreparedSubmission and returns Promise<SendResult> ────
declare const transport: Transport;
declare const submission: PreparedSubmission;
export const submitted: Promise<SendResult> = transport.submit(submission);
export const submittedWithOptions: Promise<SendResult> = transport.submit(submission, {
  policy: { recipients: "allOrNothing" },
});

type _SubmitArg = Expect<Equals<Parameters<Transport["submit"]>[0], PreparedSubmission>>;
type _SubmitReturn = Expect<Equals<ReturnType<Transport["submit"]>, Promise<SendResult>>>;

// A transport's own options are typed through its generic parameter, which is the only escape
// valve the design offers and it cannot touch the message bytes (§19.4).
type Scheduled = { readonly scheduledAt: string };
declare const typedTransport: Transport<Scheduled>;
export const submittedTyped: Promise<SendResult> = typedTransport.submit(submission, {
  transportOptions: { scheduledAt: "2026-01-01T00:00:00Z" },
});

// A `PreparedSubmission` carries bytes, not a message: there is no `message` field for a transport
// to re-serialize from.
type _NoMessageOnSubmission = Expect<Equals<Extract<keyof PreparedSubmission, "message">, never>>;

// ── 9. `Capability` uses the exact camelCase TypeScript literals ──────────────────────────────
type _Capability = Expect<
  Equals<
    Capability,
    | "rawMime"
    | "customEnvelope"
    | "bccWithoutHeader"
    | "smtpUtf8"
    | "eightBitMime"
    | "dsn"
    | "idempotencyKeys"
    | "scheduledSend"
  >
>;
export const utf8: Capability = "smtpUtf8";
export const eightBit: Capability = "eightBitMime";

// A message's requirements are a list of these, on both the serialized message and the submission.
type _SerializedRequires = Expect<Equals<SerializedMessage["requires"], readonly Capability[]>>;
type _SubmissionRequires = Expect<Equals<PreparedSubmission["requires"], readonly Capability[]>>;
type _EnvelopeRequires = Expect<Equals<Envelope["requires"], readonly Capability[]>>;

// ── 10. `TransportCapabilities` keeps the richer metadata ─────────────────────────────────────
//
// Not a set of `Capability` strings: several answers here are not booleans, and flattening them
// would lose exactly what the capability check exists to use.
declare const capabilities: TransportCapabilities;
export const perRecipient: "none" | "atSubmission" | "perMessage" = capabilities.perRecipientResults;
export function idempotencyLimits(caps: TransportCapabilities): number | null {
  if (caps.idempotencyKeys === false) return null;
  return caps.idempotencyKeys.maxLength + caps.idempotencyKeys.ttlSeconds;
}
export const maxBytes: number | undefined = capabilities.maxMessageBytes;
type _NotAStringSet = Expect<Equals<Equals<TransportCapabilities, ReadonlySet<Capability>>, false>>;

// ── 11. `Source.stream` is a factory returning a fresh stream ─────────────────────────────────
//
// A `ReadableStream` instance is single-use, so accepting one would break re-serialization,
// sign-then-send, and producing a golden file twice.
type StreamSource = Extract<Source, { stream: unknown }>;
type _StreamIsFactory = Expect<Equals<StreamSource["stream"], () => ReadableStream<Uint8Array>>>;
declare const streamSource: StreamSource;
export const firstRead: ReadableStream<Uint8Array> = streamSource.stream();
export const secondRead: ReadableStream<Uint8Array> = streamSource.stream();

// The submission's stream is likewise a factory, for the same reason.
type _SubmissionStream = Expect<Equals<PreparedSubmission["stream"], () => ReadableStream<Uint8Array>>>;
type _SubmissionBytes = Expect<Equals<PreparedSubmission["bytes"], () => Promise<Uint8Array>>>;

// ── 12. Collections the doctrine declares immutable are readonly ──────────────────────────────
//
// Reading is fine; the negative fixtures prove that writing is not.
declare const envelope: Envelope;
declare const accepted: Accepted;
export const forwardCount: number = envelope.forwardPaths.length;
export const firstRecipient: RecipientOutcome | undefined = accepted.recipients[0];
type _ForwardPaths = Expect<Equals<Envelope["forwardPaths"], readonly EnvelopeMailbox[]>>;
type _Recipients = Expect<Equals<Accepted["recipients"], readonly RecipientOutcome[]>>;
type _RetryRecipients = Expect<Equals<RetryGuidance["recipients"], readonly EnvelopeMailbox[]>>;
type _Warnings = Expect<Equals<Message["warnings"], readonly Warning[]>>;

// ── Supporting vocabulary is complete ─────────────────────────────────────────────────────────
type _RecipientStatus = Expect<
  Equals<RecipientOutcome["status"], "accepted" | "rejected" | "deferred" | "unknown">
>;

// `unknown` is epistemic, not temporary: only the ambiguous variant may produce it, and the
// doctrine reserves it exclusively for that case.
declare const outcome: RecipientOutcome;
export const isEpistemic: boolean = outcome.status === "unknown";

// Every phase in §15.2 is representable, including the two provider phases.
export const phases: readonly Phase[] = [
  "configuration", "serialization", "capability",
  "connect", "greeting", "ehlo", "starttls", "auth",
  "mailFrom", "rcptTo", "data", "content", "endOfData", "quit",
  "providerRequest", "providerResponse",
];

// Every reason in §15.4.
export const reasons: readonly Reason[] = [
  "accepted", "partiallyAccepted", "allRecipientsRejected", "permanentRejection",
  "policyRejection", "messageTooLarge", "senderRejected", "authenticationFailed",
  "capabilityUnsatisfied", "configurationError", "tlsFailed", "connectionFailed",
  "timeout", "transientRejection", "greylisted", "rateLimited", "quotaExhausted",
  "cancelled", "completionUnknown", "idempotentReplay", "idempotencyConflict", "transportError",
];

// Mitigations name what is concretely available on this transport.
declare const messageId: MessageId;
export const mitigations: readonly Mitigation[] = [
  { kind: "reuseMessageId", messageId },
  { kind: "idempotencyUnsupported", transport: "smtp" },
];

// Every result carries retry guidance, including `accepted`.
type _AcceptedHasRetry = Expect<Equals<Accepted["retry"], RetryGuidance>>;
type _NotSentHasRetry = Expect<Equals<NotSent["retry"], RetryGuidance>>;

// Observability carries no credential and no body.
declare const observer: Observer;
export function observe(event: MailphaseEvent): void {
  observer.onEvent(event);
}
type _NoBodyOnEvents = Expect<Equals<Extract<keyof MailphaseEvent, "body" | "password" | "token">, never>>;

// The redacted record is what survives into job state (§17.5).
declare const record: SendRecord;
export const recordVersion: 1 = record.mailphase;
export const recordKind: SendResult["kind"] = record.kind;

// TLS state is observable on every result that had a connection.
declare const tls: TlsState;
export const verified: boolean = tls.verified;
type _TlsModes = Expect<Equals<TlsState["tls"], "implicit" | "starttls" | "none">>;

// The serialization context fixes what would otherwise vary.
declare const context: SerializationContext;
export const transferEncoding: "sevenBitSafe" | "preferEightBit" = context.transferEncoding;
export const filenameEncoding: "compat" | "strict" | "legacy" = context.filenameEncoding;
export const boundary: string = context.newBoundary([0, 1]);
export const mintedId: string = context.newMessageId({ fromDomain: "example.com" });

// The MIME tree is reportable data.
declare const structure: MimeNode;
export const contentType: string = structure.contentType;
export const children: readonly MimeNode[] | undefined = structure.children;

// The structured projection exists only for transports that cannot take raw MIME.
declare const projection: StructuredProjection;
export const projectedTo: readonly HeaderMailbox[] = projection.to;
type _SubmissionStructured = Expect<
  Equals<PreparedSubmission["structured"], StructuredProjection | undefined>
>;

// DSN parameters are request-side only.
export const dsn: Dsn = { notify: ["failure", "delay"], returnFull: true };
export const neverNotify: Dsn = { notify: "never" };
export const explicitEnvelope: Envelope = constructEnvelope({
  reversePath: null,
  forwardPaths: ["recipient@example.com"],
  dsn: neverNotify,
});
export const noRecipientsCode: string = new NoRecipientsError().code;

// An envelope override is written with plain strings, because it is input.
export const override: EnvelopeOverride = { from: "bounces+u812@mail.acme.com" };
export const nullSender: EnvelopeOverride = { from: null };

// Header values may be repeated fields.
export const headerValues: readonly HeaderValue[] = ["a", 42, new Date(0), ["a", "b"]];

// Submit options carry cancellation and the recipient policy.
declare const signal: AbortSignal;
export const options: SubmitOptions = { signal, policy: { recipients: "bestEffort" } };

// Content contracts.
declare const contentId: ContentId;
export const inlineResource: InlineResource = {
  cid: contentId,
  source: { bytes: new Uint8Array([1, 2, 3]) },
  mediaType: "image/png",
};
export const attachment: Attachment = {
  source: { text: "hello", charset: "utf-8" },
  filename: "notes.txt",
};
export const calendar: CalendarPart = { method: "REQUEST", content: "BEGIN:VCALENDAR\r\n" };
export const list: ListHeaders = {
  unsubscribe: { url: "https://acme.com/u/812", mailto: "u@acme.com", oneClick: true },
  id: "news.acme.com",
};

// Diagnostics keep what the server actually said.
declare const diagnostics: Diagnostics;
export const serverText: string | undefined = diagnostics.text;
export const missing: readonly Capability[] | undefined = diagnostics.missingCapabilities;

// A composed message is branded, immutable, and carries its warnings and its minted id.
declare const message: Message;
export const composedId: MessageId = message.messageId;
export const composedWarnings: readonly Warning[] = message.warnings;
export const roundTrip: MessageInput = message.toJSON();
export const recipientRoles: readonly Recipient[] = message.to;

// A serialized message reports what it built and what it needs.
declare const serialized: SerializedMessage;
export const bytes: Uint8Array = serialized.bytesSync;
export const transmitted: Uint8Array = serialized.toEml();
export const archival: Uint8Array = serialized.toEml({ projection: "archival" });
export const partial: PartiallyAccepted["deferred"] = [];

// Result helpers preserve the four-variant model. The assertion helper is the sole explicit
// opt-in to exception semantics and narrows to Accepted for the remainder of the scope.
export function assertedAccepted(result: SendResult): string {
  assertAccepted(result);
  return result.acceptedAt;
}
export const described: string = describeResult(anyResult);
export const retryableResult: boolean = isRetryable(anyResult);
declare const failed: SendFailedError;
export const failedResult: SendResult = failed.result;
