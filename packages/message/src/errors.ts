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
