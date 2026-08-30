/**
 * Serialization and submission contracts — Product Doctrine §7.5, §9.1, §12.2, §13.3.
 *
 * The chain `Message → SerializedMessage → PreparedSubmission` is three distinct types on purpose.
 * Each arrow is a place where a library that used one type instead has historically lost a
 * guarantee, and the type boundary is what makes the loss impossible rather than discouraged.
 */

import type { ContentId, HeaderMailbox, MessageId } from "./address.js";
import type { Capability } from "./capability.js";
import type { Envelope } from "./envelope.js";
import type { HeaderValue } from "./content.js";

/**
 * A readable report of the MIME tree that was actually built (§7.5).
 *
 * Mailphase's chosen UX is *infer and report*: the caller supplies `text`, `html`, `calendar`,
 * `inline[]` and `attachments[]`, Mailphase derives the canonical tree by the frozen §7.2 table,
 * and this is what it derived. Spring documents that the structure choice has known client
 * consequences, so a library that makes it invisibly has hidden a compatibility decision from the
 * person who owns the consequence.
 *
 * `structure` is **data, not a handle**: mutating it does nothing, and there is no API to replace
 * the derived tree in v1.
 */
export type MimeNode = {
  readonly contentType: string;
  readonly disposition?: "attachment" | "inline";
  readonly cid?: ContentId;
  readonly filename?: string;
  readonly encoding: string;
  readonly children?: readonly MimeNode[];
};

/**
 * Everything that could otherwise make two serializations of one message differ (§9.1).
 *
 * Line ending, charset and the fold limits are **not** configurable here, because variation in
 * them has no legitimate use and each is a correctness question rather than a preference: the line
 * ending is always CRLF, the charset is always UTF-8, the limits are always 78 and 998, and the
 * header order is always §9.5's.
 *
 * `newBoundary` receives the node's position in the tree, which is what makes boundary generation
 * reproducible in traversal order rather than merely random.
 */
export type SerializationContext = {
  now(): Date;
  /** Returns a **bare token**, no angle brackets. */
  newMessageId(hint: { readonly fromDomain: string }): string;
  /** `path` is the tree position, e.g. `[0, 1]`. */
  newBoundary(path: readonly number[]): string;
  /**
   * `"sevenBitSafe"` (the default) produces bytes valid for every SMTP peer, so serialization does
   * not depend on session capabilities — which lets DKIM sign before connecting, lets the same
   * bytes go to SMTP or a file or a provider, and makes a retry to a different transport produce
   * identical bytes (§9.3). `"preferEightBit"` trades that away for size and adds `eightBitMime`
   * to the message's requirements.
   */
  readonly transferEncoding: "sevenBitSafe" | "preferEightBit";
  /** §8.4. `"compat"` is fully RFC-conformant and degrades to a readable ASCII name; `"legacy"` is documented as non-conformant. */
  readonly filenameEncoding: "compat" | "strict" | "legacy";
  /** `"utc"` (default), `"local"`, or a fixed offset in minutes. */
  readonly timezone: "utc" | "local" | number;
  readonly attachmentRoot?: string;
};

/**
 * Which projection of a message's bytes to produce (§12.2).
 *
 * `"transmitted"` is the default and is the only projection a transport can ever receive.
 * `"archival"` includes the `Bcc:` header and is for the sender's own record — a sent-items
 * folder, an audit log, a compliance archive. It must be named explicitly, and the difference
 * between an audit trail and a privacy incident is that one word.
 */
export type EmlProjection = "transmitted" | "archival";

/**
 * Bytes, plus what was built and what it needs (§7.5, §9.2, §12.2).
 *
 * Produced once. Serialization is a pure function of `(Message, SerializationContext)` that
 * performs no I/O other than reading declared sources, so two calls with equal inputs produce
 * byte-identical output on every supported runtime and platform.
 */
export type SerializedMessage = {
  /** What was actually built (§7.5). */
  readonly structure: MimeNode;
  /** Computed at serialization, never guessed (§20.2). */
  readonly requires: readonly Capability[];
  /** Present when every source has a known length; `undefined` when a stream source has no declared size (§7.5, §8.7). */
  readonly size?: number;
  /** The transmitted bytes (§24.5 example 9, where two of these are compared for byte equality). */
  readonly bytesSync: Uint8Array;
  /** Defaults to the transmitted projection; `archival` must be named (§12.2). */
  toEml(options?: { readonly projection?: EmlProjection }): Uint8Array;
};

/**
 * The provider-neutral field view, for transports that declare `rawMime: false` (§13.3).
 *
 * Derived from the same `Message` as the bytes, so it cannot drift from them, and `undefined` when
 * the message contains something no structured API can express. This exists because Resend — the
 * reference adapter — accepts no raw MIME, which forces the architecture to answer what happens
 * when a transport cannot consume our bytes instead of quietly deferring the question (§4.3).
 */
export type StructuredProjection = {
  readonly from: HeaderMailbox;
  readonly to: readonly HeaderMailbox[];
  readonly cc: readonly HeaderMailbox[];
  readonly bcc: readonly HeaderMailbox[];
  readonly subject?: string;
  readonly text?: string;
  readonly html?: string;
  readonly headers: Readonly<Record<string, HeaderValue>>;
  readonly attachments: readonly {
    readonly filename?: string;
    readonly mediaType: string;
    /** Base64, because a structured provider API takes content inline rather than as bytes (§13.3). */
    readonly contentBase64: string;
    readonly contentId?: ContentId;
    readonly disposition: "attachment" | "inline";
  }[];
};

/**
 * What a transport consumes (§13.3). **Never a `Message`.**
 *
 * The reasons are structural rather than stylistic:
 *
 * 1. A transport that received a `Message` could serialize it itself, which is how signatures get
 *    invalidated and how two transports produce different bytes for one logical message.
 * 2. This is replayable, so a retry sends identical bytes.
 * 3. It carries `requires`, so capability checking happens once, in one place, before I/O.
 *
 * There is deliberately **no `message` field**. Enforcement of `compose → serialize (once) → sign
 * → submit` is structural: there is no API by which a transport can re-serialize, and `bytes()` is
 * not derived from a `Message` at submit time (§10.1).
 */
export type PreparedSubmission = {
  /** Stable across retries — minted at `compose()`, and the only key the deduplication mechanisms that actually exist can use (§17.6). */
  readonly messageId: MessageId;
  readonly envelope: Envelope;
  readonly requires: readonly Capability[];
  /** Materialize the bytes. */
  bytes(): Promise<Uint8Array>;
  /** A **fresh** stream on each call; every `Source` is replayable, so this cannot be a one-shot (§8.1, §10.4). */
  stream(): ReadableStream<Uint8Array>;
  readonly size?: number;
  /** Whether a signer has run. A transport declaring `rawMime: false` must refuse a signed submission rather than rebuild it (§19.3). */
  readonly signed: boolean;
  /** Only for transports with `rawMime: false` (§13.3). */
  readonly structured?: StructuredProjection;
  readonly idempotencyKey?: string;
};

/**
 * A transport's own identification of a submission (§15.2).
 *
 * Not part of the frozen public namespace; declared here because `SendResultBase.transport` uses
 * it and a structural literal would be repeated at every variant.
 */
export type TransportRef = {
  readonly name: string;
  /** The provider's own id for the submission, when it issues one (§24.5 example 8). */
  readonly id?: string;
};
