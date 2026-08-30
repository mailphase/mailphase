/**
 * Address and identity contracts — Product Doctrine §6.1, §6.2, §8.2, §9.1.
 *
 * The corpus's rule, applied literally: *do not represent semantically different things as one
 * string for convenience.* Four address types exist, not one, and the type system is what keeps
 * them apart.
 *
 * These types are **not a security boundary.** §6.3 is explicit that every guarantee is enforced
 * at emission, by the serializer, immediately before bytes are produced — because in Jakarta Mail
 * CVE-2025-7962 the address contained no CR/LF at validation time and the library *manufactured*
 * them afterwards. A cast, an `any` or a `JSON.parse` can produce a value of any type below. The
 * branding is a convenience for callers; the writer is the authority.
 */

import { assertNoAddressInjection, normalizeAddrSpec, readHeaderMailbox, splitMailboxList } from "./internal/address-parser.js";

/**
 * An `addr-spec`: `local@domain`, with no display name and no angle brackets.
 *
 * Branded so that an arbitrary string cannot be passed where an address is required
 * (§6.1). Constructible only through `mailbox()`, `parseMailbox()`, `envelopeMailbox()` or the
 * future `compose()` implementation.
 */
export type AddrSpec = string & { readonly __addrSpec: unique symbol };

/**
 * A `Message-ID` value as a **bare token**: no angle brackets (§9.1).
 *
 * The brackets belong to the header field, not to the value, and the serializer adds them. The
 * intended lifecycle must make the ID stable across every retry, but its frozen generation clauses
 * currently contradict one another; runtime construction is blocked by implementation decision
 * 0002 rather than being guessed here.
 */
export type MessageId = string & { readonly __messageId: unique symbol };

/**
 * A `Content-ID` value as a **bare token**: no angle brackets (§8.2).
 *
 * The bracket rule is made unrepresentable rather than documented: the `Content-ID` header carries
 * `<token>` and a `cid:` URL carries `token`, percent-escaped. Getting this wrong is the single
 * most common inline-image bug, and its symptom is doubly confusing — the image fails to render
 * *and* appears as an extra attachment.
 */
export type ContentId = string & { readonly __contentId: unique symbol };

/**
 * An address as it appears in a **header field**. May carry a display name (§6.1).
 */
export type HeaderMailbox = {
  readonly address: AddrSpec;
  readonly name?: string;
};

/**
 * An address as it appears in **`MAIL FROM` / `RCPT TO`**.
 *
 * Deliberately the bare `AddrSpec` and nothing else: an envelope mailbox has no display name, and
 * that is enforced by the type rather than by convention (§6.1, §11.2).
 */
export type EnvelopeMailbox = AddrSpec;

/**
 * `MAIL FROM` only. `null` is the null reverse-path, `<>` (§6.1).
 *
 * This is why a plain string cannot model the sender: RFC 3464 §2 requires DSNs to use
 * `MAIL FROM:<>`, and `<>` is simultaneously a legal envelope sender and an illegal `From:`.
 */
export type ReversePath = EnvelopeMailbox | null;

/**
 * A header mailbox plus the header field it appears in (§6.1).
 */
export type Recipient = {
  readonly mailbox: HeaderMailbox;
  readonly role: "to" | "cc" | "bcc";
};

// ---------------------------------------------------------------------------------------------
// Input ergonomics.
//
// Not part of the frozen public namespace (§24.1) and deliberately not re-exported by the package
// barrel. They exist because the worked examples of §24.5 write `from: "Acme <no-reply@acme.com>"`
// and `to: ["dana@example.com", "Sam Reyes <sam@example.com>"]`, and §24.5 is UX authority for
// what object-literal input TypeScript must accept.
// ---------------------------------------------------------------------------------------------

/** A single mailbox as a caller writes it: a string for the narrow reader, or a built value. */
export type MailboxInput = string | HeaderMailbox;

/** One mailbox, or several. Both forms appear in the §24.5 examples. */
export type MailboxListInput = MailboxInput | readonly MailboxInput[];

/** Construct a header mailbox from one addr-spec and an optional safe display name. */
export function mailbox(address: string, name?: string): HeaderMailbox {
  const normalized = normalizeAddrSpec(address);
  if (name === undefined) return Object.freeze({ address: normalized.address });
  assertNoAddressInjection(name);
  return Object.freeze({ address: normalized.address, name });
}

/** Read one mailbox using Mailphase's deliberately narrow, non-repairing grammar. */
export function parseMailbox(input: string): HeaderMailbox {
  return readHeaderMailbox(input);
}

/** Read a comma-separated mailbox list without splitting commas inside quoted display names. */
export function parseMailboxList(input: string): HeaderMailbox[] {
  // Whitespace adjacent to a grammar-level comma belongs to the list separator. It is removed
  // before the shared mailbox reader sees each item; `parseMailbox()` itself never trims an
  // addr-spec or silently repairs a caller's local-part.
  const mailboxes = splitMailboxList(input).map((item) => readHeaderMailbox(item.trim()));
  return Object.freeze(mailboxes) as HeaderMailbox[];
}

/** Construct an envelope mailbox. Display-name syntax is rejected, never discarded. */
export function envelopeMailbox(address: string): EnvelopeMailbox {
  return normalizeAddrSpec(address).address;
}
