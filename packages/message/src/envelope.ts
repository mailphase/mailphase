/**
 * Envelope contracts — Product Doctrine §11.
 *
 * The envelope is the SMTP-level addressing, and it is computed **independently** of the header
 * fields (§11.4). `To:` and `Cc:` render what the caller wrote, including duplicates; the envelope
 * is de-duplicated. These are different authorities with different purposes — the header is a
 * display of intent, the envelope is a delivery instruction — and silently rewriting one to match
 * the other would change the message's visible content.
 */

import type { Capability } from "./capability.js";
import type { EnvelopeMailbox, ReversePath } from "./address.js";
import { constructExplicitEnvelope } from "./internal/envelope-kernel.js";

/**
 * Delivery-status-notification request parameters (§11.5).
 *
 * Request-side only. Consuming DSNs requires parsing and is permanently out of v1 (§29). Note
 * that `NOTIFY=SUCCESS` is a request to a chain that RFC 3461 §5.2.2 forbids relaying to
 * non-DSN-capable hops, and that a `relayed` action means "I lost track".
 */
export type Dsn = {
  readonly notify?: readonly ("success" | "failure" | "delay")[] | "never";
  readonly envelopeId?: string;
  readonly returnFull?: boolean;
  readonly orcpt?: Readonly<Record<string, string>>;
};

/**
 * The SMTP-level addressing actually used for a submission (§11.1).
 *
 * Constructed only by `deriveEnvelope()` or `envelope()`, both of which reject an empty
 * `forwardPaths` with `NoRecipientsError`. An empty recipient set is therefore not representable
 * in a submission: a submission with nobody to deliver to is a programmer error, not an outcome.
 *
 * Display names are dropped here **by type, not by convention** — `EnvelopeMailbox` has no name
 * field.
 */
export type Envelope = {
  /** `null` is the null reverse-path `<>` (§6.1). Default derivation is `override.from ?? sender ?? from` — `Sender:` outranks `From:` because RFC 6409 treats it as the identity of the actual submitter, which is precisely the party bounces should reach (§11.2). */
  readonly reversePath: ReversePath;
  /** At least one, de-duplicated, first-seen order preserved (§11.2). */
  readonly forwardPaths: readonly EnvelopeMailbox[];
  readonly requires: readonly Capability[];
  readonly dsn?: Dsn;
};

/**
 * A caller's override of the derived envelope (§11.3).
 *
 * Addresses are plain strings here because this is *input*: it is written by hand in an object
 * literal and read by the narrow reader of §6.2. `Envelope` uses `EnvelopeMailbox` because it is
 * the composed result.
 *
 * Overriding `to` **replaces** the derived forward paths entirely; it does not merge. Nodemailer
 * merges cc/bcc into the envelope, and merging is the behaviour that makes "why did this person
 * get it?" hard to answer.
 */
export type EnvelopeOverride = {
  /** `null` yields `MAIL FROM:<>`, for bounce and DSN senders (§24.5 example 6). */
  readonly from?: string | null;
  readonly to?: readonly string[];
  readonly dsn?: Dsn;
};

/**
 * Construct one explicit SMTP envelope. Message headers are not read or rewritten.
 *
 * `reversePath: null` is SMTP `<>`; empty strings and the literal `"<>"` are invalid addresses.
 * Forward paths are normalized by the single address grammar, de-duplicated using a
 * case-sensitive local part and case-insensitive domain, and must retain at least one recipient.
 */
export function envelope(spec: {
  readonly reversePath: ReversePath;
  readonly forwardPaths: string[];
  readonly dsn?: Dsn;
}): Envelope {
  return constructExplicitEnvelope(spec);
}
