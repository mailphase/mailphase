/**
 * Content contracts — Product Doctrine §6.4, §6.5, §7.4, §8.1.
 *
 * What a caller may attach, inline, or set as a header, expressed so that the things the doctrine
 * forbids are not representable: there is no `raw`, no `attachment.raw`, no `alternatives` list,
 * no remote URL, and no caller-supplied parameter name.
 */

import type { ContentId, MessageId } from "./address.js";

/**
 * A replayable content source (§8.1).
 *
 * **The stream variant is a factory, not a stream**, and that is load-bearing rather than
 * stylistic. A `ReadableStream` instance is single-use, so a library that accepted one could not
 * re-serialize for a retry, could not sign and then send, and could not produce a golden file
 * twice. Accepting `() => ReadableStream` makes every source replayable, which is what §9.2's
 * determinism claim and §10.1's signing order both depend on. A caller holding a one-shot stream
 * must materialize it themselves — an explicit, visible cost instead of a silent breakage.
 *
 * `{ file }` reads the local filesystem and only in runtimes that have one. There is deliberately
 * no URL variant: Mailphase never fetches a remote URL (§8.5), because a `path` that also accepts
 * `https://` is a server-side-request-forgery surface reachable from message data.
 */
export type Source =
  | { readonly bytes: Uint8Array }
  | { readonly text: string; readonly charset?: "utf-8" }
  | { readonly file: string }
  | { readonly stream: () => ReadableStream<Uint8Array>; readonly size?: number };

/**
 * A file attached to the message (§8.1).
 *
 * `mediaType` is inferred from the filename when absent, by the frozen extension table of §8.6.
 * There is no content sniffing, ever: sniffing is a parser, and parsers create differentials.
 */
export type Attachment = {
  readonly source: Source;
  readonly filename?: string;
  readonly mediaType?: string;
  readonly disposition?: "attachment" | "inline";
  readonly description?: string;
};

/**
 * A resource referenced from the HTML body by a `cid:` URL (§8.1, §8.2).
 *
 * `cid` is **required**, unlike an attachment's filename: an inline resource with no Content-ID
 * cannot be referenced, and §7.2 row 12 makes an inline resource with no HTML a thrown error
 * rather than a warning.
 */
export type InlineResource = {
  readonly source: Source;
  readonly cid: ContentId;
  readonly mediaType?: string;
  readonly filename?: string;
};

/**
 * A calendar part (§7.4).
 *
 * `attachCopy` defaults to true and adds a separate `application/ics` attachment at the mixed
 * level. That duplication is an explicit compromise between two evidenced client behaviours —
 * SwiftMailer #901 shows stripping `method` breaks Outlook, and Mozilla 505024 shows
 * `text/calendar` inside `multipart/alternative` leaving no trace in Thunderbird — and it is
 * switchable with one flag precisely because it is an inference.
 */
export type CalendarPart = {
  readonly method: "REQUEST" | "REPLY" | "CANCEL" | "PUBLISH" | "COUNTER" | "DECLINECOUNTER";
  readonly content: string;
  readonly filename?: string;
  readonly attachCopy?: boolean;
};

/**
 * Structured `List-*` headers (§6.5).
 *
 * Structured rather than free-text because the free-text path is where Nodemailer's 2026
 * `List-*` advisory lived: a comment sub-field that skipped the normal header-building path.
 * `oneClick: true` requires an HTTPS `url` and emits both RFC 8058 headers; a non-HTTPS URL with
 * `oneClick` throws.
 */
export type ListHeaders = {
  readonly unsubscribe?: {
    readonly url?: string;
    readonly mailto?: string;
    readonly oneClick?: boolean;
  };
  readonly id?: string;
  readonly help?: string;
  readonly subscribe?: string;
  readonly post?: string | false;
  readonly owner?: string;
  readonly archive?: string;
};

/**
 * A custom header's value (§6.4, §6.6).
 *
 * Encoding, folding and charset are performed by the writer; CR/LF in a value throws. An array
 * value emits the field repeated, in order — which is how §6.6 expresses the duplicate-name case
 * that RFC 5322 §3.6 permits for `Comments`, `Keywords` and optional fields.
 *
 * Reserved names are not settable here at all (§6.4). Neither are parameter names, anywhere:
 * Mailphase has no code path in which a caller supplies one, which is what closes Symfony
 * CVE-2026-45070 structurally rather than by validation.
 */
export type HeaderValue = string | number | Date | MessageId | readonly (string | MessageId)[];
