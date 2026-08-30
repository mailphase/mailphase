/**
 * The transport contract — Product Doctrine §13.3, §13.4, §19.2, §19.4.
 *
 * This lives in `@mailphase/message` rather than in a transport package on purpose (§4.2 rule 2):
 * it is the decision that lets a third-party transport author take exactly one dependency, and it
 * is why the dependency root is named for the message rather than called `core`.
 *
 * Nothing SMTP-specific belongs here. `@mailphase/smtp` is one implementation of this contract;
 * so is `@mailphase/resend`; so is whatever someone writes next.
 */

import type { PreparedSubmission } from "./serialization.js";
import type { SendResult } from "./result.js";
import type { TransportCapabilities } from "./capability.js";

/**
 * Per-submission options (§13.4, §16.1, §19.4).
 *
 * `TTransportOptions` is the transport's own escape valve: typed, per-adapter, and unable to touch
 * the message bytes. It is the pressure valve that exists *because* there is no raw-header and no
 * raw-MIME hatch anywhere else (§6.4, §19.4).
 */
export type SubmitOptions<TTransportOptions = unknown> = {
  readonly signal?: AbortSignal;
  /**
   * `"bestEffort"` (the default) continues to `DATA` if at least one `RCPT TO` was accepted;
   * `"allOrNothing"` resets and transmits nothing on the first refusal (§16.1). Both are
   * legitimate: the first fails toward partial delivery with a truthful report, the second toward
   * total non-delivery.
   */
  readonly policy?: { readonly recipients?: "bestEffort" | "allOrNothing" };
  readonly transportOptions?: TTransportOptions;
};

/**
 * Anything that can submit a `PreparedSubmission` (§13.4).
 *
 * **Rules a conforming transport must obey** — `@mailphase/testing` verifies these for third
 * parties via `assertConformingTransport()`:
 *
 * 1. `submit` **never rejects for a transport outcome.** Network failures, TLS failures, auth
 *    failures, 4xx, 5xx and timeouts are all returned as a `SendResult`. It may reject only for
 *    programmer error (`ConfigurationError`) or a bug.
 * 2. `submit` never mutates or re-serializes the bytes.
 * 3. It never invents per-recipient results, Message-IDs, idempotency or delivery state (§19.2).
 * 4. It reports `capabilities` truthfully, and `probe()` may only *narrow* the static declaration.
 * 5. It is safe to call concurrently, or it declares `maxConcurrency`.
 *
 * Rule 1 is why `submit` returns `Promise<SendResult>` and not something that can reject with an
 * outcome: a transport that threw for a `550` would put the ambiguity back into a `catch` block,
 * which is the exact failure this product exists to remove.
 */
export type Transport<TTransportOptions = unknown> = {
  /** `"smtp"`, `"resend"`, `"memory"`, … */
  readonly name: string;
  /** The static, honest, conservative declaration (§20.5). */
  readonly capabilities: TransportCapabilities;
  /** Live negotiation, e.g. SMTP `EHLO`. Returns the intersection with what the server advertised — it may narrow, never widen (§20.5). */
  probe?(): Promise<TransportCapabilities>;
  /**
   * Consumes already-prepared bytes. **Never a `Message` and never a `MessageInput`** — a
   * transport that received either could serialize it itself, which is how signatures get
   * invalidated and how two transports produce different bytes for one logical message (§10.1,
   * §13.3).
   */
  submit(
    submission: PreparedSubmission,
    options?: SubmitOptions<TTransportOptions>,
  ): Promise<SendResult>;
  close(): Promise<void>;
};
