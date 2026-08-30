import type { AddrSpec, HeaderMailbox } from "../address.js";
import { HeaderInjectionError, InvalidAddressError } from "../errors.js";
import { normalizeDomain, type NormalizedDomain } from "./idna.js";

const ASCII_ATEXT = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]$/;
const UNICODE_LOCAL_FORBIDDEN = /[\p{Control}\p{Separator}]/u;
const QUOTED_LOCAL_CONTROL = /\p{Control}/u;
const QUOTED_LOCAL_ALWAYS_FORBIDDEN = /[<>;,\\"]/u;
const INJECTION = /[\r\n\0]/;

/** @internal */
export type AddressParserOptions = Readonly<{
  allowQuotedLocalPart?: boolean;
}>;

/** @internal */
export type NormalizedAddress = Readonly<{
  address: AddrSpec;
  localPart: string;
  domain: NormalizedDomain;
  requiresSmtpUtf8: boolean;
  quotedLocalPart: boolean;
}>;

function invalidAddress(): never {
  throw new InvalidAddressError();
}

/**
 * Early input-boundary protection. The future serializer must repeat this check immediately before
 * byte emission; validation here does not replace Product Doctrine §6.3's emission invariant.
 * @internal
 */
export function assertNoAddressInjection(value: string): void {
  if (INJECTION.test(value)) throw new HeaderInjectionError();
}

function utf8Length(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function validateDotAtom(localPart: string): void {
  if (
    localPart.length === 0 ||
    localPart.startsWith("-") ||
    localPart.startsWith(".") ||
    localPart.endsWith(".") ||
    localPart.includes("..")
  ) {
    invalidAddress();
  }

  for (const atom of localPart.split(".")) {
    if (atom.length === 0) invalidAddress();
    for (const character of atom) {
      const point = character.codePointAt(0);
      if (point === undefined || (point >= 0xd800 && point <= 0xdfff)) invalidAddress();
      if (point < 0x80) {
        if (!ASCII_ATEXT.test(character)) invalidAddress();
      } else if (UNICODE_LOCAL_FORBIDDEN.test(character)) {
        invalidAddress();
      }
    }
  }
}

function validateQuotedLocal(localPart: string, allowQuotedLocalPart: boolean): void {
  if (!allowQuotedLocalPart || localPart.length < 2 || !localPart.endsWith('"')) invalidAddress();
  const value = localPart.slice(1, -1);
  if (value.length === 0 || QUOTED_LOCAL_ALWAYS_FORBIDDEN.test(value)) invalidAddress();
  for (const character of value) {
    const point = character.codePointAt(0);
    if (
      point === undefined ||
      (point >= 0xd800 && point <= 0xdfff) ||
      QUOTED_LOCAL_CONTROL.test(character)
    ) {
      invalidAddress();
    }
  }
}

/** The single addr-spec grammar shared by every public address entry point. @internal */
export function normalizeAddrSpec(
  input: string,
  options: AddressParserOptions = {},
): NormalizedAddress {
  assertNoAddressInjection(input);
  if (input.length === 0 || input.startsWith("-")) invalidAddress();

  let localPart: string;
  let domainInput: string;
  let quotedLocalPart = false;

  if (input.startsWith('"')) {
    const separator = input.indexOf('"@');
    if (separator < 1 || separator + 2 >= input.length || input.indexOf('"@', separator + 1) >= 0) {
      invalidAddress();
    }
    localPart = input.slice(0, separator + 1);
    domainInput = input.slice(separator + 2);
    quotedLocalPart = true;
    validateQuotedLocal(localPart, options.allowQuotedLocalPart === true);
  } else {
    const separator = input.indexOf("@");
    if (separator <= 0 || separator !== input.lastIndexOf("@") || separator === input.length - 1) {
      invalidAddress();
    }
    localPart = input.slice(0, separator);
    domainInput = input.slice(separator + 1);
    validateDotAtom(localPart);
  }

  if (utf8Length(localPart) > 64) invalidAddress();
  const domain = normalizeDomain(domainInput);
  if (utf8Length(`${localPart}@${domain.aLabel}`) > 254) invalidAddress();

  const address = `${localPart}@${domain.uLabel}` as AddrSpec;
  return Object.freeze({
    address,
    localPart,
    domain,
    requiresSmtpUtf8: /[^\x00-\x7f]/.test(localPart),
    quotedLocalPart,
  });
}

function decodeQuotedDisplayName(value: string): string {
  if (!value.startsWith('"')) invalidAddress();
  let output = "";
  let escaped = false;
  let closedAt = -1;

  for (let index = 1; index < value.length; index += 1) {
    const character = value[index] ?? "";
    if (escaped) {
      output += character;
      escaped = false;
    } else if (character === "\\") {
      escaped = true;
    } else if (character === '"') {
      closedAt = index;
      break;
    } else {
      output += character;
    }
  }

  if (escaped || closedAt < 0 || value.slice(closedAt + 1).trim().length !== 0 || output.length === 0) {
    invalidAddress();
  }
  return output;
}

function parseDisplayName(value: string): string {
  const display = value.trim();
  if (display.length === 0) invalidAddress();
  if (display.startsWith('"')) return decodeQuotedDisplayName(display);
  if (/["(),:;<>]/.test(display)) invalidAddress();
  return display;
}

function anglePositions(input: string): Readonly<{ open: number; close: number }> | undefined {
  let quoted = false;
  let escaped = false;
  let open = -1;
  let close = -1;

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index] ?? "";
    if (escaped) {
      escaped = false;
      continue;
    }
    if (quoted && character === "\\") {
      escaped = true;
      continue;
    }
    if (character === '"') {
      quoted = !quoted;
      continue;
    }
    if (quoted) continue;
    if (character === "<") {
      if (open >= 0 || close >= 0) invalidAddress();
      open = index;
    } else if (character === ">") {
      if (open < 0 || close >= 0) invalidAddress();
      close = index;
    }
  }

  if (quoted || escaped || (open < 0) !== (close < 0)) invalidAddress();
  return open < 0 ? undefined : Object.freeze({ open, close });
}

/** Read one familiar header-mailbox form with the narrow shared grammar. @internal */
export function readHeaderMailbox(
  input: string,
  options: AddressParserOptions = {},
): HeaderMailbox {
  assertNoAddressInjection(input);
  const value = input;
  if (value.length === 0) invalidAddress();
  const angles = anglePositions(value);

  if (angles === undefined) {
    const normalized = normalizeAddrSpec(value, options);
    return Object.freeze({ address: normalized.address });
  }

  if (angles.close !== value.length - 1 || angles.open <= 0 || angles.close <= angles.open + 1) {
    invalidAddress();
  }
  const name = parseDisplayName(value.slice(0, angles.open));
  const addressInput = value.slice(angles.open + 1, angles.close);
  const normalized = normalizeAddrSpec(addressInput, options);
  return Object.freeze({ address: normalized.address, name });
}

/** Split only grammar-level mailbox separators; commas inside quoted display names stay intact. */
export function splitMailboxList(input: string): readonly string[] {
  assertNoAddressInjection(input);
  const values: string[] = [];
  let start = 0;
  let quoted = false;
  let escaped = false;
  let angleDepth = 0;

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index] ?? "";
    if (escaped) {
      escaped = false;
      continue;
    }
    if (quoted && character === "\\") {
      escaped = true;
      continue;
    }
    if (character === '"') {
      quoted = !quoted;
      continue;
    }
    if (quoted) continue;
    if (character === "<") {
      angleDepth += 1;
      if (angleDepth > 1) invalidAddress();
    } else if (character === ">") {
      angleDepth -= 1;
      if (angleDepth < 0) invalidAddress();
    } else if (character === "," && angleDepth === 0) {
      values.push(input.slice(start, index));
      start = index + 1;
    }
  }

  if (quoted || escaped || angleDepth !== 0) invalidAddress();
  values.push(input.slice(start));
  if (values.some((value) => value.trim().length === 0)) invalidAddress();
  return Object.freeze(values);
}
