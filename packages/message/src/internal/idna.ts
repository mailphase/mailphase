import { InvalidAddressError } from "../errors.js";
import { decodePunycode, encodePunycode } from "./punycode.js";

const ASCII_LABEL = /^[a-z0-9-]+$/;
const IDNA_CORE_CHARACTER = /^(?:[a-z0-9-]|\p{Letter}|\p{Mark}|\p{Number})$/u;
const COMBINING_MARK = /^\p{Mark}$/u;
const CONTEXTUAL_CODE_POINT = /[\u00b7\u0375\u05f3\u05f4\u200c\u200d\u30fb]/u;
const RTL_SCRIPT_RANGE = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/u;

/**
 * The two representations of one validated domain interpretation.
 *
 * `uLabel` is the Unicode form retained in normalized address metadata. `aLabel` is the ASCII
 * form later SMTP and MIME stages can emit without reinterpreting the domain.
 *
 * @internal
 */
export type NormalizedDomain = Readonly<{
  uLabel: string;
  aLabel: string;
  international: boolean;
}>;

function invalidDomain(): never {
  throw new InvalidAddressError("Invalid mailbox domain");
}

function validateHyphens(label: string, allowAcePrefix: boolean): void {
  if (label.startsWith("-") || label.endsWith("-")) invalidDomain();
  if (!allowAcePrefix && label.length >= 4 && label[2] === "-" && label[3] === "-") {
    invalidDomain();
  }
}

function canonicalUnicodeLabel(label: string): string {
  const canonical = label.toLowerCase().normalize("NFC");
  const first = Array.from(canonical)[0];
  if (first === undefined || COMBINING_MARK.test(first)) invalidDomain();
  validateHyphens(canonical, false);

  // ECMAScript exposes Unicode general categories but not the RFC 5892 derived-property or
  // RFC 5893 bidi tables. Mailphase therefore accepts the dependency-free IDNA2008 core here and
  // conservatively refuses ContextJ/ContextO and right-to-left labels rather than accepting them
  // under an approximation. See implementation decision 0003.
  if (CONTEXTUAL_CODE_POINT.test(canonical) || RTL_SCRIPT_RANGE.test(canonical)) invalidDomain();
  for (const character of canonical) {
    const point = character.codePointAt(0);
    if (
      point === undefined ||
      (point >= 0xd800 && point <= 0xdfff) ||
      !IDNA_CORE_CHARACTER.test(character)
    ) {
      invalidDomain();
    }
  }
  return canonical;
}

function normalizeLabel(label: string): Readonly<{ uLabel: string; aLabel: string }> {
  if (label.length === 0) invalidDomain();

  if (/^[\x00-\x7f]+$/.test(label)) {
    const ascii = label.toLowerCase();
    if (!ASCII_LABEL.test(ascii)) invalidDomain();
    validateHyphens(ascii, ascii.startsWith("xn--"));

    if (ascii.startsWith("xn--")) {
      const payload = ascii.slice(4);
      if (payload.length === 0) invalidDomain();
      let decoded: string;
      try {
        decoded = decodePunycode(payload);
      } catch {
        invalidDomain();
      }
      if (/^[\x00-\x7f]+$/.test(decoded)) invalidDomain();
      const uLabel = canonicalUnicodeLabel(decoded);
      if (`xn--${encodePunycode(uLabel)}` !== ascii) invalidDomain();
      if (new TextEncoder().encode(ascii).byteLength > 63) invalidDomain();
      return Object.freeze({ uLabel, aLabel: ascii });
    }

    if (new TextEncoder().encode(ascii).byteLength > 63) invalidDomain();
    return Object.freeze({ uLabel: ascii, aLabel: ascii });
  }

  const uLabel = canonicalUnicodeLabel(label);
  const aLabel = `xn--${encodePunycode(uLabel)}`;
  if (new TextEncoder().encode(aLabel).byteLength > 63) invalidDomain();
  return Object.freeze({ uLabel, aLabel });
}

/** Normalize a DNS domain without DNS lookup or WHATWG/UTS-46 mapping. @internal */
export function normalizeDomain(domain: string): NormalizedDomain {
  if (domain.length === 0 || domain.startsWith(".") || domain.endsWith(".")) invalidDomain();
  const labels = domain.split(".");
  if (labels.some((label) => label.length === 0)) invalidDomain();

  const normalized = labels.map(normalizeLabel);
  const uLabel = normalized.map((label) => label.uLabel).join(".");
  const aLabel = normalized.map((label) => label.aLabel).join(".");
  if (new TextEncoder().encode(aLabel).byteLength > 253) invalidDomain();

  return Object.freeze({
    uLabel,
    aLabel,
    international: normalized.some((label) => label.uLabel !== label.aLabel),
  });
}
