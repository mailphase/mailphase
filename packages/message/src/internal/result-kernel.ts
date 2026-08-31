import type { EnvelopeMailbox, MessageId } from "../address.js";
import type { Capability } from "../capability.js";
import type { Envelope } from "../envelope.js";
import type { PreparedSubmission } from "../serialization.js";
import type { TransportRef } from "../serialization.js";
import type { TlsState } from "../observability.js";
import type {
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
} from "../result.js";
import { canonicalizeCapabilities, type CapabilityAssessment } from "./capability-gate.js";
import { envelopeProvenance } from "./envelope-kernel.js";
import { recipientReference } from "./sha256.js";

const PHASES = new Set<Phase>([
  "configuration", "serialization", "capability", "connect", "greeting", "ehlo", "starttls",
  "auth", "mailFrom", "rcptTo", "data", "content", "endOfData", "quit", "providerRequest",
  "providerResponse",
]);
const REASONS = new Set<Reason>([
  "accepted", "partiallyAccepted", "allRecipientsRejected", "permanentRejection",
  "policyRejection", "messageTooLarge", "senderRejected", "authenticationFailed",
  "capabilityUnsatisfied", "configurationError", "tlsFailed", "connectionFailed", "timeout",
  "transientRejection", "greylisted", "rateLimited", "quotaExhausted", "cancelled",
  "completionUnknown", "idempotentReplay", "idempotencyConflict", "transportError",
]);
const RECIPIENT_STATUSES = new Set<RecipientOutcome["status"]>([
  "accepted", "rejected", "deferred", "unknown",
]);
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u;

type CommonResultInput = {
  readonly messageId: MessageId;
  readonly messageIdAsSent?: MessageId;
  readonly transport: TransportRef;
  readonly envelope: Envelope;
  readonly recipients?: readonly RecipientOutcome[];
  readonly reason: Reason;
  readonly retry: RetryGuidance;
  readonly diagnostics: Diagnostics;
  readonly timing: SendResult["timing"];
  readonly security?: TlsState;
  readonly transcriptRef?: string;
};

export type ResultConstructionInput =
  | (CommonResultInput & {
      readonly kind: "accepted";
      readonly acceptedAt: string;
    })
  | (CommonResultInput & {
      readonly kind: "partiallyAccepted";
      readonly acceptedAt: string;
      readonly recipients: readonly RecipientOutcome[];
    })
  | (CommonResultInput & {
      readonly kind: "notSent";
    })
  | (CommonResultInput & {
      readonly kind: "completionUnknown";
      readonly recipients: readonly RecipientOutcome[];
      readonly dotSentAt: string;
      readonly waitedMs: number;
      readonly bytesWritten: number;
      readonly recipientsAtRisk: readonly EnvelopeMailbox[];
    });

export const COMPLETION_UNKNOWN_TEXT =
  "The message was fully transmitted and the server did not reply before the timeout. " +
  "It may or may not have been accepted. Retrying will deliver a second copy if the server did " +
  "accept it. The Message-ID is stable, so a receiver that deduplicates by Message-ID will " +
  "suppress the copy; most do not. Recipients at risk: ";

function expectString(value: unknown, label: string): string {
  if (typeof value !== "string") throw new TypeError(`${label} must be a string`);
  return value;
}

function expectOptionalString(value: unknown, label: string): string | undefined {
  return value === undefined ? undefined : expectString(value, label);
}

function expectInteger(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new TypeError(`${label} must be a finite non-negative integer`);
  }
  return value;
}

function expectOptionalInteger(value: unknown, label: string): number | undefined {
  return value === undefined ? undefined : expectInteger(value, label);
}

function expectIso(value: unknown, label: string): string {
  const text = expectString(value, label);
  if (!ISO_INSTANT.test(text) || !Number.isFinite(Date.parse(text))) {
    throw new TypeError(`${label} must be an ISO-8601 timestamp with an explicit offset`);
  }
  return text;
}

function normalizeTransport(input: TransportRef): TransportRef {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new TypeError("transport must be an object");
  }
  const name = expectString(input.name, "transport.name");
  const id = expectOptionalString(input.id, "transport.id");
  return Object.freeze({ name, ...(id === undefined ? {} : { id }) });
}

function normalizeTiming(input: SendResult["timing"]): SendResult["timing"] {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new TypeError("timing must be an object");
  }
  if (typeof input.ms !== "number" || !Number.isFinite(input.ms) || input.ms < 0) {
    throw new TypeError("timing.ms must be finite and non-negative");
  }
  return Object.freeze({
    startedAt: expectIso(input.startedAt, "timing.startedAt"),
    endedAt: expectIso(input.endedAt, "timing.endedAt"),
    ms: input.ms,
  });
}

function clonePlainData(input: unknown, label: string, seen = new Map<object, unknown>()): unknown {
  if (input === null || typeof input === "string" || typeof input === "boolean") return input;
  if (typeof input === "number") {
    if (!Number.isFinite(input)) throw new TypeError(`${label} contains a non-finite number`);
    return input;
  }
  if (input === undefined) return undefined;
  if (typeof input !== "object") throw new TypeError(`${label} must contain plain data`);
  if (seen.has(input)) throw new TypeError(`${label} must not contain cycles`);
  if (Array.isArray(input)) {
    const output: unknown[] = [];
    seen.set(input, output);
    input.forEach((item, index) => output.push(clonePlainData(item, `${label}[${index}]`, seen)));
    return Object.freeze(output);
  }
  const prototype = Object.getPrototypeOf(input);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError(`${label} must contain only plain objects and arrays`);
  }
  const output: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  seen.set(input, output);
  for (const [key, value] of Object.entries(input)) {
    output[key] = clonePlainData(value, `${label}.${key}`, seen);
  }
  return Object.freeze(output);
}

function normalizeDiagnostics(input: Diagnostics): Diagnostics {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new TypeError("diagnostics must be an object");
  }
  if (typeof input.phase !== "string" || !PHASES.has(input.phase)) {
    throw new TypeError("diagnostics.phase is invalid");
  }
  const code = expectOptionalInteger(input.code, "diagnostics.code");
  const enhancedStatus = expectOptionalString(input.enhancedStatus, "diagnostics.enhancedStatus");
  const text = expectOptionalString(input.text, "diagnostics.text");
  const missingCapabilities = input.missingCapabilities === undefined
    ? undefined
    : canonicalizeCapabilities(input.missingCapabilities);
  let provider: Diagnostics["provider"];
  if (input.provider !== undefined) {
    if (typeof input.provider !== "object" || input.provider === null || Array.isArray(input.provider)) {
      throw new TypeError("diagnostics.provider must be an object");
    }
    const status = expectInteger(input.provider.status, "diagnostics.provider.status");
    provider = Object.freeze({
      status,
      ...(input.provider.body === undefined ? {} : {
        body: clonePlainData(input.provider.body, "diagnostics.provider.body"),
      }),
    });
  }
  return Object.freeze({
    phase: input.phase,
    ...(code === undefined ? {} : { code }),
    ...(enhancedStatus === undefined ? {} : { enhancedStatus }),
    ...(text === undefined ? {} : { text }),
    ...(missingCapabilities === undefined ? {} : { missingCapabilities }),
    ...(provider === undefined ? {} : { provider }),
    ...(input.cause === undefined ? {} : { cause: input.cause }),
  });
}

function normalizeSecurity(input: TlsState | undefined): TlsState | undefined {
  if (input === undefined) return undefined;
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new TypeError("security must be an object");
  }
  if (input.tls !== "implicit" && input.tls !== "starttls" && input.tls !== "none") {
    throw new TypeError("security.tls is invalid");
  }
  if (typeof input.verified !== "boolean") throw new TypeError("security.verified must be boolean");
  const version = expectOptionalString(input.version, "security.version");
  const cipher = expectOptionalString(input.cipher, "security.cipher");
  const peerSubject = expectOptionalString(input.peerSubject, "security.peerSubject");
  return Object.freeze({
    tls: input.tls,
    ...(version === undefined ? {} : { version }),
    ...(cipher === undefined ? {} : { cipher }),
    verified: input.verified,
    ...(peerSubject === undefined ? {} : { peerSubject }),
  });
}

function orderedSubset(
  input: readonly EnvelopeMailbox[],
  envelope: Envelope,
  label: string,
): readonly EnvelopeMailbox[] {
  if (!Array.isArray(input)) throw new TypeError(`${label} must be an array`);
  let prior = -1;
  const output: EnvelopeMailbox[] = [];
  for (const value of input as readonly unknown[]) {
    if (typeof value !== "string") throw new TypeError(`${label} must contain envelope mailboxes`);
    const index = envelope.forwardPaths.indexOf(value as EnvelopeMailbox);
    if (index < 0) throw new TypeError(`${label} contains a mailbox outside the envelope`);
    if (index <= prior) throw new TypeError(`${label} must be unique and preserve envelope order`);
    prior = index;
    output.push(value as EnvelopeMailbox);
  }
  return Object.freeze(output);
}

function normalizeMitigations(
  input: readonly Mitigation[] | undefined,
  messageId: MessageId,
): readonly Mitigation[] {
  let reuseSeen = false;
  let idempotency: Mitigation | undefined;
  let unsupported: Mitigation | undefined;
  if (input !== undefined) {
    if (!Array.isArray(input)) throw new TypeError("retry.mitigations must be an array");
    for (const mitigation of input as readonly unknown[]) {
      if (typeof mitigation !== "object" || mitigation === null || Array.isArray(mitigation)) {
        throw new TypeError("retry.mitigations contains an invalid value");
      }
      const item = mitigation as Record<string, unknown>;
      if (item["kind"] === "reuseMessageId") {
        if (reuseSeen || item["messageId"] !== messageId) {
          throw new TypeError("reuseMessageId mitigation must name the result Message-ID exactly once");
        }
        reuseSeen = true;
      } else if (item["kind"] === "idempotencyKey") {
        if (idempotency !== undefined) throw new TypeError("idempotencyKey mitigation is duplicated");
        idempotency = Object.freeze({
          kind: "idempotencyKey",
          key: expectString(item["key"], "idempotencyKey mitigation key"),
        });
      } else if (item["kind"] === "idempotencyUnsupported") {
        if (unsupported !== undefined) throw new TypeError("idempotencyUnsupported mitigation is duplicated");
        unsupported = Object.freeze({
          kind: "idempotencyUnsupported",
          transport: expectString(item["transport"], "idempotencyUnsupported transport"),
        });
      } else {
        throw new TypeError("retry.mitigations contains an unknown mitigation");
      }
    }
  }
  if (idempotency !== undefined && unsupported !== undefined) {
    throw new TypeError("idempotency cannot be both supported and unsupported");
  }
  return Object.freeze([
    Object.freeze({ kind: "reuseMessageId" as const, messageId }),
    ...(idempotency === undefined ? [] : [idempotency]),
    ...(unsupported === undefined ? [] : [unsupported]),
  ]);
}

function normalizeRetry(
  input: RetryGuidance,
  envelope: Envelope,
  messageId: MessageId,
): RetryGuidance {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new TypeError("retry must be an object");
  }
  if (input.action !== "doNotRetry" && input.action !== "retry" && input.action !== "retryMayDuplicate") {
    throw new TypeError("retry.action is invalid");
  }
  if (input.scope !== "message" && input.scope !== "transport") {
    throw new TypeError("retry.scope is invalid");
  }
  const notBefore = input.notBefore === undefined ? undefined : expectIso(input.notBefore, "retry.notBefore");
  const recipients = orderedSubset(input.recipients, envelope, "retry.recipients");
  if (input.action === "doNotRetry" && recipients.length !== 0) {
    throw new TypeError("doNotRetry requires an empty retry recipient set");
  }
  if (input.action !== "retryMayDuplicate" && input.mitigations !== undefined) {
    throw new TypeError("retry mitigations exist only for retryMayDuplicate");
  }
  const mitigations = input.action === "retryMayDuplicate"
    ? normalizeMitigations(input.mitigations, messageId)
    : undefined;
  return Object.freeze({
    action: input.action,
    scope: input.scope,
    ...(notBefore === undefined ? {} : { notBefore }),
    recipients,
    ...(mitigations === undefined ? {} : { mitigations }),
  });
}

function cloneOutcome(input: RecipientOutcome, expected: EnvelopeMailbox, label: string): RecipientOutcome {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new TypeError(`${label} must be an object`);
  }
  if (input.mailbox !== expected) throw new TypeError(`${label}.mailbox does not match envelope order`);
  if (typeof input.status !== "string" || !RECIPIENT_STATUSES.has(input.status)) {
    throw new TypeError(`${label}.status is invalid`);
  }
  const code = expectOptionalInteger(input.code, `${label}.code`);
  const enhancedStatus = expectOptionalString(input.enhancedStatus, `${label}.enhancedStatus`);
  const text = expectOptionalString(input.text, `${label}.text`);
  return Object.freeze({
    mailbox: expected,
    status: input.status,
    ...(code === undefined ? {} : { code }),
    ...(enhancedStatus === undefined ? {} : { enhancedStatus }),
    ...(text === undefined ? {} : { text }),
  });
}

function normalizeRecipients(
  input: readonly RecipientOutcome[] | undefined,
  envelope: Envelope,
  kind: SendResult["kind"],
  retry: RetryGuidance,
): readonly RecipientOutcome[] {
  let outcomes: readonly RecipientOutcome[];
  if (input === undefined) {
    if (kind === "partiallyAccepted" || kind === "completionUnknown") {
      throw new TypeError(`${kind} requires explicit recipient observations`);
    }
    const status: RecipientOutcome["status"] = kind === "accepted"
      ? "accepted"
      : retry.action === "retry" ? "deferred" : "rejected";
    outcomes = envelope.forwardPaths.map((mailbox) => Object.freeze({ mailbox, status }));
  } else {
    if (!Array.isArray(input) || input.length !== envelope.forwardPaths.length) {
      throw new TypeError("recipients must contain exactly one outcome per envelope forward path");
    }
    outcomes = input.map((outcome, index) => cloneOutcome(
      outcome,
      envelope.forwardPaths[index] as EnvelopeMailbox,
      `recipients[${index}]`,
    ));
  }
  if (kind !== "completionUnknown" && outcomes.some((outcome) => outcome.status === "unknown")) {
    throw new TypeError("recipient status unknown is reserved for CompletionUnknown");
  }
  return Object.freeze([...outcomes]);
}

function sameMailboxes(left: readonly EnvelopeMailbox[], right: readonly EnvelopeMailbox[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function completionExplanation(recipients: readonly string[]): string {
  return `${COMPLETION_UNKNOWN_TEXT}${recipients.join(", ")}.`;
}

function replaceInsensitive(source: string, needle: string, replacement: string): string {
  if (needle.length === 0) return source;
  let output = "";
  let offset = 0;
  const lowerSource = source.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  for (;;) {
    const found = lowerSource.indexOf(lowerNeedle, offset);
    if (found < 0) return output + source.slice(offset);
    output += source.slice(offset, found) + replacement;
    offset = found + needle.length;
  }
}

function redactedText(value: string | undefined, references: ReadonlyMap<string, string>): string | undefined {
  if (value === undefined) return undefined;
  let output = value;
  for (const [mailbox, reference] of references) output = replaceInsensitive(output, mailbox, reference);
  return output;
}

function recordOutcome(
  outcome: RecipientOutcome,
  references: ReadonlyMap<string, string>,
): SendRecord["recipients"][number] {
  return {
    mailbox: references.get(outcome.mailbox) as string,
    status: outcome.status,
    code: outcome.code ?? null,
    enhancedStatus: outcome.enhancedStatus ?? null,
    text: redactedText(outcome.text, references) ?? null,
  };
}

function recordMitigation(mitigation: Mitigation): Mitigation {
  switch (mitigation.kind) {
    case "reuseMessageId": return { kind: mitigation.kind, messageId: mitigation.messageId };
    case "idempotencyKey": return { kind: mitigation.kind, key: mitigation.key };
    case "idempotencyUnsupported": return { kind: mitigation.kind, transport: mitigation.transport };
  }
}

function createRecord(result: SendResult): SendRecord {
  const references = new Map<string, string>(
    result.envelope.forwardPaths.map((mailbox) => [mailbox, recipientReference(mailbox)]),
  );
  const outcomes = result.recipients.map((outcome) => recordOutcome(outcome, references));
  const record: Record<string, unknown> = {
    mailphase: 1,
    kind: result.kind,
    reason: result.reason,
    messageId: result.messageId,
    messageIdAsSent: result.messageIdAsSent ?? null,
    transport: { name: result.transport.name, id: result.transport.id ?? null },
    envelope: {
      reversePath: result.envelope.reversePath,
      forwardPaths: result.envelope.forwardPaths.map((mailbox) => references.get(mailbox) as string),
    },
    recipients: outcomes,
    retry: {
      action: result.retry.action,
      scope: result.retry.scope,
      notBefore: result.retry.notBefore ?? null,
      recipients: result.retry.recipients.map((mailbox) => references.get(mailbox) as string),
      ...(result.retry.mitigations === undefined ? {} : {
        mitigations: result.retry.mitigations.map(recordMitigation),
      }),
    },
    diagnostics: {
      phase: result.diagnostics.phase,
      code: result.diagnostics.code ?? null,
      enhancedStatus: result.diagnostics.enhancedStatus ?? null,
      text: redactedText(result.diagnostics.text, references) ?? null,
      ...(result.diagnostics.missingCapabilities === undefined ? {} : {
        missingCapabilities: [...result.diagnostics.missingCapabilities],
      }),
    },
    timing: { ...result.timing },
    ...(result.security === undefined ? {} : { security: { ...result.security } }),
    transcriptRef: result.transcriptRef ?? null,
  };
  if (result.kind === "accepted") {
    record["acceptedAt"] = result.acceptedAt;
  } else if (result.kind === "partiallyAccepted") {
    record["acceptedAt"] = result.acceptedAt;
    record["accepted"] = result.accepted.map((mailbox) => references.get(mailbox) as string);
    record["rejected"] = result.rejected.map((outcome) => recordOutcome(outcome, references));
    record["deferred"] = result.deferred.map((outcome) => recordOutcome(outcome, references));
  } else if (result.kind === "completionUnknown") {
    const atRisk = result.recipientsAtRisk.map((mailbox) => references.get(mailbox) as string);
    record["dotSentAt"] = result.dotSentAt;
    record["waitedMs"] = result.waitedMs;
    record["bytesWritten"] = result.bytesWritten;
    record["recipientsAtRisk"] = atRisk;
    record["explanation"] = completionExplanation(atRisk);
  }
  return record as SendRecord;
}

/**
 * The sole runtime construction authority for all four result variants. It accepts already-known
 * outcome facts; it never parses protocol text, retries, performs I/O, or reads a clock.
 */
export function createSendResult(input: ResultConstructionInput): SendResult {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new TypeError("result construction input must be an object");
  }
  if (typeof input.messageId !== "string") throw new TypeError("messageId must be a string");
  if (input.messageIdAsSent !== undefined && typeof input.messageIdAsSent !== "string") {
    throw new TypeError("messageIdAsSent must be a string");
  }
  if (envelopeProvenance(input.envelope) === undefined) {
    throw new TypeError("result envelope was not constructed by the Mailphase runtime");
  }
  if (typeof input.reason !== "string" || !REASONS.has(input.reason)) {
    throw new TypeError("result reason is invalid");
  }
  const transport = normalizeTransport(input.transport);
  const retry = normalizeRetry(input.retry, input.envelope, input.messageId);
  const diagnostics = normalizeDiagnostics(input.diagnostics);
  const timing = normalizeTiming(input.timing);
  const security = normalizeSecurity(input.security);
  const transcriptRef = expectOptionalString(input.transcriptRef, "transcriptRef");
  const recipients = normalizeRecipients(input.recipients, input.envelope, input.kind, retry);

  const common = {
    messageId: input.messageId,
    ...(input.messageIdAsSent === undefined ? {} : { messageIdAsSent: input.messageIdAsSent }),
    transport,
    envelope: input.envelope,
    recipients,
    reason: input.reason,
    retry,
    diagnostics,
    timing,
    ...(security === undefined ? {} : { security }),
    ...(transcriptRef === undefined ? {} : { transcriptRef }),
  };

  let result: SendResult;
  const toJSON = (): SendRecord => createRecord(result);
  switch (input.kind) {
    case "accepted": {
      if (input.reason !== "accepted" && input.reason !== "idempotentReplay") {
        throw new TypeError("Accepted reason must be accepted or idempotentReplay");
      }
      if (recipients.some((outcome) => outcome.status !== "accepted")) {
        throw new TypeError("Accepted requires every recipient to be accepted");
      }
      if (retry.action !== "doNotRetry" || retry.recipients.length !== 0) {
        throw new TypeError("Accepted must use doNotRetry with no recipients");
      }
      result = Object.freeze({
        ...common,
        kind: "accepted",
        acceptedAt: expectIso(input.acceptedAt, "acceptedAt"),
        toJSON,
      } satisfies Accepted);
      break;
    }
    case "partiallyAccepted": {
      if (input.reason !== "partiallyAccepted") {
        throw new TypeError("PartiallyAccepted reason must be partiallyAccepted");
      }
      const accepted = Object.freeze(recipients
        .filter((outcome) => outcome.status === "accepted")
        .map((outcome) => outcome.mailbox));
      const rejected = Object.freeze(recipients.filter((outcome) => outcome.status === "rejected"));
      const deferred = Object.freeze(recipients.filter((outcome) => outcome.status === "deferred"));
      if (accepted.length === 0 || rejected.length + deferred.length === 0) {
        throw new TypeError("PartiallyAccepted requires accepted and rejected or deferred recipients");
      }
      const expectedRetry = deferred.map((outcome) => outcome.mailbox);
      if (deferred.length === 0) {
        if (retry.action !== "doNotRetry" || retry.recipients.length !== 0) {
          throw new TypeError("Permanent-only partial acceptance must not retry");
        }
      } else if (retry.action !== "retry" || !sameMailboxes(retry.recipients, expectedRetry)) {
        throw new TypeError("Partial retry recipients must equal the deferred subset");
      }
      result = Object.freeze({
        ...common,
        kind: "partiallyAccepted",
        acceptedAt: expectIso(input.acceptedAt, "acceptedAt"),
        accepted,
        rejected,
        deferred,
        toJSON,
      } satisfies PartiallyAccepted);
      break;
    }
    case "notSent": {
      if (input.reason === "accepted" || input.reason === "idempotentReplay" ||
          input.reason === "partiallyAccepted" || input.reason === "completionUnknown") {
        throw new TypeError("NotSent reason is incompatible with its kind");
      }
      if (retry.action === "retryMayDuplicate") {
        throw new TypeError("NotSent cannot use retryMayDuplicate");
      }
      result = Object.freeze({ ...common, kind: "notSent", toJSON } satisfies NotSent);
      break;
    }
    case "completionUnknown": {
      if (input.reason !== "completionUnknown") {
        throw new TypeError("CompletionUnknown reason must be completionUnknown");
      }
      if (retry.action !== "retryMayDuplicate" || retry.scope !== "message") {
        throw new TypeError("CompletionUnknown requires message-scoped retryMayDuplicate guidance");
      }
      const recipientsAtRisk = orderedSubset(
        input.recipientsAtRisk,
        input.envelope,
        "recipientsAtRisk",
      );
      if (recipientsAtRisk.length === 0 || !sameMailboxes(retry.recipients, recipientsAtRisk)) {
        throw new TypeError("CompletionUnknown retry recipients must equal the non-empty at-risk set");
      }
      const risk = new Set<EnvelopeMailbox>(recipientsAtRisk);
      if (recipients.some((outcome) =>
        outcome.status === "unknown" && !risk.has(outcome.mailbox)
      )) {
        throw new TypeError("Only at-risk recipients may have unknown status");
      }
      result = Object.freeze({
        ...common,
        kind: "completionUnknown",
        dotSentAt: expectIso(input.dotSentAt, "dotSentAt"),
        waitedMs: expectInteger(input.waitedMs, "waitedMs"),
        bytesWritten: expectInteger(input.bytesWritten, "bytesWritten"),
        recipientsAtRisk,
        explanation: completionExplanation(recipientsAtRisk),
        toJSON,
      } satisfies CompletionUnknown);
      break;
    }
  }
  return result;
}

export type CapabilityRefusalInput = {
  readonly submission: Pick<PreparedSubmission, "messageId" | "envelope">;
  readonly assessment: CapabilityAssessment;
  readonly transport: TransportRef;
  readonly timing: SendResult["timing"];
  readonly security?: TlsState;
  readonly transcriptRef?: string;
};

/** Map a pre-I/O hard-capability assessment to the one frozen NotSent representation. */
export function createCapabilityRefusalResult(input: CapabilityRefusalInput): NotSent {
  if (input.assessment.canSubmit || input.assessment.missingHard.length === 0) {
    throw new TypeError("A capability refusal requires at least one missing hard capability");
  }
  const result = createSendResult({
    kind: "notSent",
    messageId: input.submission.messageId,
    transport: input.transport,
    envelope: input.submission.envelope,
    reason: "capabilityUnsatisfied",
    retry: { action: "doNotRetry", scope: "message", recipients: Object.freeze([]) },
    diagnostics: {
      phase: "capability",
      missingCapabilities: input.assessment.missingHard,
    },
    timing: input.timing,
    ...(input.security === undefined ? {} : { security: input.security }),
    ...(input.transcriptRef === undefined ? {} : { transcriptRef: input.transcriptRef }),
  });
  if (result.kind !== "notSent") throw new TypeError("capability refusal invariant failed");
  return result;
}
