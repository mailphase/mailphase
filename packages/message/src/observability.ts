/**
 * Observability contracts — Product Doctrine §14.1, §21.
 *
 * One interface, no logger adapters, and no transitive dependency on any logging library. A user
 * who wants pino, winston or `console` writes four lines.
 *
 * **Redaction is structural, not a default.** No configuration of Mailphase can cause an AUTH
 * credential, an OAuth token or an API key to be emitted to any observer, transcript, log, span or
 * error message, because redaction happens *inside* the SASL state machine and the HTTP request
 * builder — above the logging layer, so a logger cannot see what it is not given. That is the
 * corpus's direct lesson: lettre writes the base64 AUTH payload at DEBUG through an escaper that
 * only handles CR/LF, Jakarta's `mail.debug` dumps unredacted to stdout, and
 * `smtplib.set_debuglevel(1)` logs everything in both directions.
 *
 * Accordingly, **no type in this file has a field for a credential or for a message body.** The
 * `DATA` phase records byte counts, not content.
 */

import type { Capability } from "./capability.js";
import type { MessageId } from "./address.js";
import type { SendRecord } from "./result.js";
import type { Warning } from "./message.js";
import type { Phase } from "./result.js";

/**
 * The effective security state of a connection (§14.1).
 *
 * Reported on every result, always — because the requirement RUSTSEC-2026-0141 establishes is not
 * a good default but observability of what actually happened.
 */
export type TlsState = {
  readonly tls: "implicit" | "starttls" | "none";
  readonly version?: string;
  readonly cipher?: string;
  readonly verified: boolean;
  readonly peerSubject?: string;
};

/**
 * Everything Mailphase will tell an observer (§21.2).
 *
 * A closed union discriminated by `type`. `mailphase.result.kind` and `mailphase.retry.action`
 * being first-class is the point: it makes "how many sends this week were `completionUnknown`?" a
 * dashboard query rather than a log-grep, which is the observability gap the corpus attributes to
 * provider HTTP APIs winning.
 */
export type MailphaseEvent =
  | {
      readonly type: "compose.completed";
      readonly messageId: MessageId;
      readonly warnings: readonly Warning[];
      readonly recipients: { readonly to: number; readonly cc: number; readonly bcc: number };
    }
  | {
      readonly type: "serialize.completed";
      readonly messageId: MessageId;
      readonly bytes: number;
      readonly partCount: number;
      readonly requires: readonly Capability[];
      readonly structureDigest: string;
    }
  | {
      readonly type: "sign.completed";
      readonly messageId: MessageId;
      readonly algorithm: string;
      readonly domain: string;
      readonly selector: string;
      readonly headerCount: number;
    }
  | {
      readonly type: "submit.started";
      readonly messageId: MessageId;
      readonly transport: string;
      readonly recipientCount: number;
    }
  | {
      readonly type: "smtp.phase";
      readonly phase: Phase;
      readonly ms: number;
      readonly code?: number;
      readonly enhancedStatus?: string;
    }
  | {
      readonly type: "smtp.capabilities";
      /** The extension list the server advertised, verbatim. */
      readonly advertised: readonly string[];
    }
  | ({ readonly type: "smtp.security" } & TlsState)
  | {
      readonly type: "smtp.recipient";
      /** A reference to the recipient, not the address: `sha256(lowercased addr-spec)[0:16]` unless `logRecipients` is on (§21.4). */
      readonly recipient: string;
      readonly status: "accepted" | "rejected" | "deferred" | "unknown";
      readonly code?: number;
      readonly enhancedStatus?: string;
    }
  | {
      readonly type: "transport.request";
      readonly method: string;
      readonly host: string;
      readonly path: string;
      readonly attempt: number;
    }
  | {
      readonly type: "submit.completed";
      /** The full record — already redacted, because `SendRecord` is what is safe to persist (§15.5). */
      readonly record: SendRecord;
    }
  | {
      readonly type: "warning";
      readonly code: Warning["code"] | string;
      readonly detail?: string;
    }
  | {
      readonly type: "idempotencyIgnored";
      readonly transport: string;
    }
  | {
      readonly type: "messageIdRewritten";
      readonly composed: MessageId;
      readonly asSent: MessageId;
    }
  | {
      readonly type: "connection.discarded";
      readonly reason: string;
    }
  | {
      readonly type: "tokenRefreshed";
      readonly expiresAt: string;
    };

/**
 * The single observability interface (§21.1).
 *
 * `onEvent` is **synchronous, must not throw, and must not block.** An observer that does any of
 * those becomes part of the send's failure surface, which is not what an observer is for.
 */
export type Observer = {
  onEvent(event: MailphaseEvent): void;
};
