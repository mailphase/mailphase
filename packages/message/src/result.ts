/**
 * The total send-result model — Product Doctrine §15, §16, §17, §18.
 *
 * Two rules generate everything below:
 *
 * - **Outcomes are values; mistakes are exceptions.** Anything the network or a server did is a
 *   returned value. Anything the programmer did wrong throws.
 * - **Unavoidable uncertainty must be impossible to mistake for success or failure.**
 *
 * Four variants, not six, because *epistemic state* and *what to do next* are orthogonal:
 * `kind` answers what happened to the message, `retry` answers what the caller should do, and
 * `reason` answers why. A queue wrapper reads `retry.action` unconditionally and never enumerates
 * variants; business logic switches on `kind` and never reasons about SMTP codes.
 */

import type { Capability } from "./capability.js";
import type { Envelope } from "./envelope.js";
import type { EnvelopeMailbox, MessageId } from "./address.js";
import type { TransportRef } from "./serialization.js";
import type { TlsState } from "./observability.js";
import { SendFailedError } from "./errors.js";

/**
 * Where in the send a result was determined (§15.2).
 *
 * Includes the two provider phases, because an HTTP transport is in exactly the same epistemic
 * position as an SMTP client after the dot and Mailphase reports it identically (§18.3).
 */
export type Phase =
  | "configuration"
  | "serialization"
  | "capability"
  | "connect"
  | "greeting"
  | "ehlo"
  | "starttls"
  | "auth"
  | "mailFrom"
  | "rcptTo"
  | "data"
  | "content"
  | "endOfData"
  | "quit"
  | "providerRequest"
  | "providerResponse";

/**
 * Why the result is what it is (§15.4).
 *
 * Adding a member is a minor version change; removing or repurposing one is major.
 */
export type Reason =
  | "accepted"
  | "partiallyAccepted"
  | "allRecipientsRejected"
  | "permanentRejection"
  | "policyRejection"
  | "messageTooLarge"
  | "senderRejected"
  | "authenticationFailed"
  | "capabilityUnsatisfied"
  | "configurationError"
  | "tlsFailed"
  | "connectionFailed"
  | "timeout"
  | "transientRejection"
  | "greylisted"
  | "rateLimited"
  | "quotaExhausted"
  | "cancelled"
  | "completionUnknown"
  | "idempotentReplay"
  | "idempotencyConflict"
  | "transportError";

/**
 * One recipient's status within a result (§15.2).
 *
 * `recipients` is always fully populated, one entry per envelope forward path, on every variant.
 * The rule: *a recipient's status is what the server said about that recipient; when the server
 * said nothing about it, the status mirrors the message-level outcome.*
 *
 * `"unknown"` is **not** a synonym for a temporary failure. It is reserved exclusively for
 * `completionUnknown` — it is an epistemic state, not a delivery state. A failure before the
 * transaction reached `RCPT TO` yields `"deferred"` when `retry.action` is `"retry"` and
 * `"rejected"` when it is `"doNotRetry"`.
 *
 * The raw code, the enhanced status and the server's text always survive. MailKit lost `ReplyText`
 * in 4.4.0 and issue #1748 asks for it back so users can stop parsing exception messages; Symfony
 * #40414 shows a transport reporting "got an empty response" while the server had actually said
 * `421 4.7.0 Try again later, closing connection. (EHLO)`.
 */
export type RecipientOutcome = {
  readonly mailbox: EnvelopeMailbox;
  readonly status: "accepted" | "rejected" | "deferred" | "unknown";
  readonly code?: number;
  readonly enhancedStatus?: string;
  /** The server's text, verbatim. */
  readonly text?: string;
};

/** Diagnostic detail about how a result was reached (§15.2). */
export type Diagnostics = {
  readonly phase: Phase;
  readonly code?: number;
  readonly enhancedStatus?: string;
  readonly text?: string;
  /** Present on `capabilityUnsatisfied` (§20.4). */
  readonly missingCapabilities?: readonly Capability[];
  readonly provider?: { readonly status: number; readonly body?: unknown };
  /** The underlying network error. Unredacted, for logs. */
  readonly cause?: unknown;
};

/**
 * A concrete thing available to reduce the risk of a duplicate (§17.3).
 *
 * Only present on `retryMayDuplicate`. The list names what is actually available *on this
 * transport* rather than offering generic advice: `reuseMessageId` always, `idempotencyKey` when
 * the transport declares support, and `idempotencyUnsupported` naming the transport when it does
 * not. A transport never silently drops an idempotency key and never fabricates one (§19.2).
 */
export type Mitigation =
  | { readonly kind: "reuseMessageId"; readonly messageId: MessageId }
  | { readonly kind: "idempotencyKey"; readonly key: string }
  | { readonly kind: "idempotencyUnsupported"; readonly transport: string };

/**
 * Machine-readable advice, present on **every** result including `accepted` (§18.2).
 *
 * Mailphase classifies; it never retries. There is no retry loop, no backoff scheduler and no
 * queue, in v1 or ever. The gap this fills is real: job runners retry *exceptions*, and SMTP
 * failures are structured and expected. Sidekiq's own doctrine is that "retries are for unexpected
 * errors". Nobody exports the classification as data; Mailphase does.
 *
 * Three actions, not four: `RetrySafe` and `RetryAfterBackoff` are the same action differing only
 * in whether `notBefore` is present, and collapsing them removes a distinction consumers would
 * otherwise have to re-derive.
 *
 * There is deliberately **no boolean `retryable`**, because `retry` and `retryMayDuplicate` are
 * not the same answer and a boolean cannot hold the difference. The frozen guidance is that
 * `retryMayDuplicate` must never be mapped to an automatic retry.
 */
export type RetryGuidance = {
  readonly action: "doNotRetry" | "retry" | "retryMayDuplicate";
  /**
   * `"transport"` means **pause the worker, not just this job** — emitted for `421`, account-level
   * throttling, provider `429` without a per-message cause, quota exhaustion and repeated auth
   * failure. This is the SES lesson made portable: its `BulkEmailEntryResult` enum is the only
   * vendor-published taxonomy that separates per-message failure from account-level failure.
   */
  readonly scope: "message" | "transport";
  /** ISO-8601, when the server or provider said so. */
  readonly notBefore?: string;
  /** Exactly who to retry; `[]` for `doNotRetry`. After a partial acceptance this contains **only** the 4yz subset — never the whole set (§16.3). */
  readonly recipients: readonly EnvelopeMailbox[];
  /** Only on `retryMayDuplicate`. */
  readonly mitigations?: readonly Mitigation[];
};

/**
 * The security state of the connection that carried the submission (§14.1).
 *
 * Observable on every result, always. RUSTSEC-2026-0141 — an inverted boolean that silently
 * disabled hostname verification in lettre for four years at CVSS 9.1, affecting the *strict*
 * configuration — proves the requirement is not a good default but observability of what actually
 * happened.
 *
 * Defined in `./observability.js`; imported here because every result may carry it.
 */

/**
 * The queue-safe, redacted record produced by `toJSON()` (§15.5, §17.5).
 *
 * This is **the** thing to persist into job state, and it is documented as such: it contains
 * everything a later decision needs — the Message-ID to reuse, the exact recipients at risk, the
 * phase, the timings and the retry guidance.
 *
 * Addresses are plain `string` here rather than `EnvelopeMailbox`, deliberately. Credentials never
 * appear, and recipient addresses appear only when `logRecipients: true`; otherwise each is
 * replaced by `sha256(lowercased addr-spec)[0:16]` so correlation still works without storing PII
 * (§21.4). A redacted hash is not an address, and the type says so.
 *
 * Absent scalars are `null` rather than omitted, matching the frozen JSON shape.
 */
export type SendRecord = {
  /** Record format version. */
  readonly mailphase: 1;
  readonly kind: SendResult["kind"];
  readonly reason: Reason;
  readonly messageId: string;
  readonly messageIdAsSent?: string | null;
  readonly transport: { readonly name: string; readonly id: string | null };
  readonly envelope: {
    readonly reversePath: string | null;
    readonly forwardPaths: readonly string[];
  };
  readonly recipients: readonly {
    readonly mailbox: string;
    readonly status: RecipientOutcome["status"];
    readonly code?: number | null;
    readonly enhancedStatus?: string | null;
    readonly text?: string | null;
  }[];
  readonly retry: {
    readonly action: RetryGuidance["action"];
    readonly scope: RetryGuidance["scope"];
    readonly notBefore?: string | null;
    readonly recipients: readonly string[];
    readonly mitigations?: readonly Mitigation[];
  };
  readonly diagnostics: {
    readonly phase: Phase;
    readonly code?: number | null;
    readonly enhancedStatus?: string | null;
    readonly text?: string | null;
    readonly missingCapabilities?: readonly Capability[];
  };
  readonly timing: { readonly startedAt: string; readonly endedAt: string; readonly ms: number };
  readonly security?: TlsState;
  readonly transcriptRef?: string | null;

  // Variant-specific fields, present only for the variant that defines them.
  readonly acceptedAt?: string;
  readonly accepted?: readonly string[];
  readonly rejected?: readonly SendRecord["recipients"][number][];
  readonly deferred?: readonly SendRecord["recipients"][number][];
  readonly dotSentAt?: string;
  readonly waitedMs?: number;
  readonly bytesWritten?: number;
  readonly recipientsAtRisk?: readonly string[];
  readonly explanation?: string;
};

/** The shape present on all four variants (§15.2). */
export type SendResultBase = {
  readonly kind: "accepted" | "partiallyAccepted" | "notSent" | "completionUnknown";
  /** What was composed. */
  readonly messageId: MessageId;
  /** Present when the transport reports a rewrite; `messageIdRewritten` also fires (§21.2). */
  readonly messageIdAsSent?: MessageId;
  readonly transport: TransportRef;
  /** Exactly what was used. */
  readonly envelope: Envelope;
  /** One per forward path, always, on every variant. */
  readonly recipients: readonly RecipientOutcome[];
  readonly reason: Reason;
  readonly retry: RetryGuidance;
  readonly diagnostics: Diagnostics;
  readonly timing: {
    readonly startedAt: string;
    readonly endedAt: string;
    readonly ms: number;
  };
  readonly security?: TlsState;
  readonly transcriptRef?: string;
  toJSON(): SendRecord;
};

/**
 * The server took responsibility for every recipient (§15.3).
 *
 * No field is named `delivered` and no variant implies delivery. RFC 5321 §4.1.1.4: a 250 means
 * the receiver "takes full responsibility" — a custody receipt, not a delivery report. The
 * accepted-state vocabulary is `acceptedForDelivery`, and "delivered" is banned in code, docs and
 * CLI output (§27).
 */
export type Accepted = SendResultBase & {
  readonly kind: "accepted";
  readonly acceptedAt: string;
  // Every recipients[].status === "accepted".
};

/**
 * Some recipients were accepted and some were not (§15.3, §16).
 *
 * Never an exception and never a rejected promise. Jakarta Mail with `sendpartial=true` and
 * PHPMailer both deliver to the good addresses and *then throw*, carrying the valid addresses
 * inside the exception — so any `catch { retry(); }` re-sends to everyone already served,
 * deterministically, on every list containing one bad address. The corpus judges that a more
 * common source of duplicate mail than the protocol's own ambiguity, and returning a value makes
 * it structurally impossible.
 */
export type PartiallyAccepted = SendResultBase & {
  readonly kind: "partiallyAccepted";
  readonly acceptedAt: string;
  readonly accepted: readonly EnvelopeMailbox[];
  /** 5yz. Excluded from `retry.recipients`. */
  readonly rejected: readonly RecipientOutcome[];
  /** 4yz. These, and only these, appear in `retry.recipients`. */
  readonly deferred: readonly RecipientOutcome[];
};

/**
 * Nothing was transmitted (§15.3).
 *
 * **Zero copies exist downstream — this is a guarantee, not an estimate.** Everything before the
 * dot is `notSent`; nothing is ever partially transmitted to discover a capability gap (§14.4).
 */
export type NotSent = SendResultBase & {
  readonly kind: "notSent";
};

/**
 * The message was fully transmitted and the server never answered (§15.3, §17).
 *
 * Produced under exactly one condition, stated narrowly so nothing else is misfiled here: **the
 * terminating `CRLF.CRLF` was written to the socket and no final reply was read** — a read
 * timeout, a connection reset, a clean FIN with no reply, or process death. Any explicit reply
 * code at any phase is `accepted`, `partiallyAccepted` or `notSent`; codes never create ambiguity.
 *
 * This is a **value, never an exception**, and that is the anti-blind-retry mechanism made
 * structural rather than advisory. The dominant retry idiom in this ecosystem is
 * `try { await send() } catch { throw }` inside a job that retries on throw. Because Mailphase
 * never throws for an outcome, that idiom *cannot* blind-retry an ambiguous send: to retry, code
 * must read `retry.action`, and the string it reads is `"retryMayDuplicate"`.
 */
export type CompletionUnknown = SendResultBase & {
  readonly kind: "completionUnknown";
  readonly dotSentAt: string;
  readonly waitedMs: number;
  readonly bytesWritten: number;
  readonly recipientsAtRisk: readonly EnvelopeMailbox[];
  /** The frozen §17.4 text, written for an on-call engineer at 03:00 who has never read the doctrine. `describeResult()` returns it, and the docs never soften it. */
  readonly explanation: string;
};

/**
 * The total outcome of a submission (§15.1).
 *
 * Exhaustive by construction: a `switch` on `kind` with a `never` check in the default branch is a
 * compile-time totality proof, which is what makes TypeScript sufficient here (§3.2).
 */
export type SendResult = Accepted | PartiallyAccepted | NotSent | CompletionUnknown;

/** Return true only for an ordinary safe retry, never for duplicate-risk ambiguity. */
export function isRetryable(result: SendResult): boolean {
  return result.retry.action === "retry";
}

/**
 * Opt into assertion-style exception semantics. Transports themselves still return every outcome
 * as a value; only the caller's explicit assertion creates `SendFailedError`.
 */
export function assertAccepted(result: SendResult): asserts result is Accepted {
  if (result.kind !== "accepted") throw new SendFailedError(result);
}

/** Produce one concise deterministic human summary without claiming delivery. */
export function describeResult(result: SendResult): string {
  switch (result.kind) {
    case "accepted":
      return `${result.transport.name}: accepted for delivery for ${result.recipients.length} recipient(s).`;
    case "partiallyAccepted":
      return `${result.transport.name}: partially accepted for delivery: ${result.accepted.length} accepted, ` +
        `${result.rejected.length} rejected, ${result.deferred.length} deferred; retry guidance: ` +
        `${result.retry.action}.`;
    case "notSent":
      return `${result.transport.name}: not sent (${result.reason}); retry guidance: ${result.retry.action}.`;
    case "completionUnknown":
      return result.explanation;
  }
}
