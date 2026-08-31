import type { SendResult } from "./result.js";

/**
 * Base class for Mailphase programmer and configuration errors.
 *
 * Send outcomes are values, not instances of this hierarchy. A transport's accepted,
 * partially-accepted, not-sent and completion-unknown outcomes therefore never arrive here.
 */
export class MailphaseError extends Error {
  readonly code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = "MailphaseError";
    this.code = code;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** Base class for invalid message inputs. */
export class MessageError extends MailphaseError {
  constructor(message: string, code: string) {
    super(message, code);
    this.name = "MessageError";
  }
}

/** The supplied value is outside Mailphase's deliberately narrow address grammar. */
export class InvalidAddressError extends MessageError {
  constructor(message = "Invalid mailbox address") {
    super(message, "MP_INVALID_ADDRESS");
    this.name = "InvalidAddressError";
  }
}

/** An address or display name contains CR, LF or NUL. */
export class HeaderInjectionError extends MessageError {
  constructor(message = "Address input contains a forbidden control character") {
    super(message, "MP_HEADER_INJECTION");
    this.name = "HeaderInjectionError";
  }
}

/** A typed message field was bypassed through the custom-header record. */
export class ReservedHeaderError extends MessageError {
  constructor(header: string, typedField?: string) {
    const direction = typedField === undefined ? "the structured message API" : `the ${typedField} field`;
    super(`Header ${JSON.stringify(header)} is reserved; use ${direction} instead`, "MP_RESERVED_HEADER");
    this.name = "ReservedHeaderError";
  }
}

/** Inline resources cannot exist without an HTML body that can reference them. */
export class OrphanedInlineError extends MessageError {
  constructor() {
    super("Inline resources require an HTML body", "MP_ORPHANED_INLINE");
    this.name = "OrphanedInlineError";
  }
}

/** A message has none of the deliberately required body/content fields. */
export class EmptyMessageError extends MessageError {
  constructor() {
    super("A message requires text, html, calendar, or at least one attachment", "MP_EMPTY_MESSAGE");
    this.name = "EmptyMessageError";
  }
}

/** RFC 8058 one-click unsubscribe was requested without an HTTPS URL. */
export class InvalidListUnsubscribeError extends MessageError {
  constructor() {
    super(
      "One-click unsubscribe requires an explicit HTTPS unsubscribe URL",
      "MP_INVALID_LIST_UNSUBSCRIBE",
    );
    this.name = "InvalidListUnsubscribeError";
  }
}

/** A header cannot satisfy the RFC 5322 hard line limit at its legal fold boundaries. */
export class UnfoldableHeaderError extends MessageError {
  constructor(field: string, octets: number) {
    super(
      `Header ${JSON.stringify(field)} cannot be folded below the 998-octet hard limit (${octets} octets)`,
      "MP_UNFOLDABLE_HEADER",
    );
    this.name = "UnfoldableHeaderError";
  }
}

/** A multipart boundary would be ambiguous inside the fully encoded child material. */
export class BoundaryCollisionError extends MessageError {
  constructor(boundary: string) {
    super(
      `MIME boundary ${JSON.stringify(boundary)} collides with encapsulated content`,
      "MP_BOUNDARY_COLLISION",
    );
    this.name = "BoundaryCollisionError";
  }
}

/** An SMTP envelope has no recipient after normalization and de-duplication. */
export class NoRecipientsError extends MessageError {
  constructor() {
    super("An envelope requires at least one forward path", "MP_NO_RECIPIENTS");
    this.name = "NoRecipientsError";
  }
}

/** `assertAccepted()` was asked to turn a non-accepted result value into an exception. */
export class SendFailedError extends MailphaseError {
  readonly result: SendResult;

  constructor(result: SendResult) {
    super("The send result was not accepted", "MP_SEND_FAILED");
    this.name = "SendFailedError";
    this.result = result;
    Object.defineProperty(this, "result", {
      writable: false,
      configurable: false,
    });
  }
}
