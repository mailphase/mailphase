import type { EnvelopeMailbox, HeaderMailbox, ReversePath } from "../address.js";
import type { Capability } from "../capability.js";
import type { Dsn, Envelope, EnvelopeOverride } from "../envelope.js";
import { NoRecipientsError } from "../errors.js";
import { normalizeAddrSpec, type AddressParserOptions, type NormalizedAddress } from "./address-parser.js";
import { assertExactKeys, expectRecord } from "./safety.js";

const CONTROL = /[\r\n\0]/u;
const CAPABILITY_ORDER: readonly Capability[] = Object.freeze([
  "rawMime", "customEnvelope", "bccWithoutHeader", "smtpUtf8", "eightBitMime",
  "dsn", "idempotencyKeys", "scheduledSend",
]);
const CAPABILITY_SET = new Set<Capability>(CAPABILITY_ORDER);
const NOTIFY = new Set(["success", "failure", "delay"]);

/** Internal-only provenance. It never becomes an Envelope property or requirement proxy. */
export type EnvelopeProvenance = "derived" | "derivedWithOverride" | "explicit";

export type NormalizedEnvelopeView = {
  readonly from: HeaderMailbox;
  readonly sender?: HeaderMailbox;
  readonly to: readonly HeaderMailbox[];
  readonly cc: readonly HeaderMailbox[];
  readonly bcc: readonly HeaderMailbox[];
  readonly messageRequires: readonly Capability[];
  readonly override?: EnvelopeOverride;
  readonly allowQuotedLocalPart?: boolean;
};

type EnvelopeParts = {
  readonly reversePath: ReversePath;
  readonly forwardPaths: readonly EnvelopeMailbox[];
  readonly incomingRequirements: readonly Capability[];
  readonly dsn?: Dsn;
  readonly provenance: EnvelopeProvenance;
};

const PROVENANCE = new WeakMap<object, EnvelopeProvenance>();

function safeCommandString(value: unknown, field: string): string {
  if (typeof value !== "string") throw new TypeError(`${field} must be a string`);
  if (CONTROL.test(value)) throw new TypeError(`${field} contains CR, LF, or NUL`);
  return value;
}

/** Deeply clone and freeze request-side DSN metadata without inventing SMTP wire semantics. */
export function normalizeDsn(input: unknown): Dsn | undefined {
  if (input === undefined) return undefined;
  const value = expectRecord(input, "dsn");
  assertExactKeys(value, ["notify", "envelopeId", "returnFull", "orcpt"], "dsn");

  let notify: Dsn["notify"];
  if (value["notify"] === "never") {
    notify = "never";
  } else if (value["notify"] !== undefined) {
    if (!Array.isArray(value["notify"])) {
      throw new TypeError("dsn.notify must be 'never' or an array");
    }
    const normalized = value["notify"].map((item) => {
      if (typeof item !== "string" || !NOTIFY.has(item)) {
        throw new TypeError("dsn.notify contains an unsupported value");
      }
      return item as "success" | "failure" | "delay";
    });
    notify = Object.freeze(normalized);
  }

  const envelopeId = value["envelopeId"] === undefined
    ? undefined
    : safeCommandString(value["envelopeId"], "dsn.envelopeId");
  if (value["returnFull"] !== undefined && typeof value["returnFull"] !== "boolean") {
    throw new TypeError("dsn.returnFull must be a boolean");
  }

  let orcpt: Readonly<Record<string, string>> | undefined;
  if (value["orcpt"] !== undefined) {
    const source = expectRecord(value["orcpt"], "dsn.orcpt");
    const entries = Object.entries(source).map(([key, item]) => [
      safeCommandString(key, "dsn.orcpt key"),
      safeCommandString(item, `dsn.orcpt[${JSON.stringify(key)}]`),
    ] as const);
    // Object.fromEntries defines `__proto__` as an own data property, avoiding prototype writes.
    orcpt = Object.freeze(Object.fromEntries(entries) as Record<string, string>);
  }

  return Object.freeze({
    ...(notify === undefined ? {} : { notify }),
    ...(envelopeId === undefined ? {} : { envelopeId }),
    ...(value["returnFull"] === undefined ? {} : { returnFull: value["returnFull"] }),
    ...(orcpt === undefined ? {} : { orcpt }),
  });
}

function normalizePath(input: unknown, options: AddressParserOptions, field: string): NormalizedAddress {
  if (typeof input !== "string") throw new TypeError(`${field} must be an envelope mailbox string`);
  return normalizeAddrSpec(input, options);
}

function comparisonKey(address: NormalizedAddress): string {
  return `${address.localPart}@${address.domain.aLabel.toLowerCase()}`;
}

function normalizeForwardPaths(
  input: unknown,
  options: AddressParserOptions,
  field: string,
): { readonly paths: readonly EnvelopeMailbox[]; readonly requiresSmtpUtf8: boolean } {
  if (!Array.isArray(input)) throw new TypeError(`${field} must be an array`);
  const seen = new Set<string>();
  const paths: EnvelopeMailbox[] = [];
  let requiresSmtpUtf8 = false;
  input.forEach((value, index) => {
    const normalized = normalizePath(value, options, `${field}[${index}]`);
    const key = comparisonKey(normalized);
    if (seen.has(key)) return;
    seen.add(key);
    paths.push(normalized.address as EnvelopeMailbox);
    requiresSmtpUtf8 ||= normalized.requiresSmtpUtf8;
  });
  if (paths.length === 0) throw new NoRecipientsError();
  return Object.freeze({ paths: Object.freeze(paths), requiresSmtpUtf8 });
}

function normalizeReversePath(
  input: unknown,
  options: AddressParserOptions,
  field: string,
): { readonly path: ReversePath; readonly requiresSmtpUtf8: boolean } {
  if (input === null) return Object.freeze({ path: null, requiresSmtpUtf8: false });
  const normalized = normalizePath(input, options, field);
  return Object.freeze({
    path: normalized.address as EnvelopeMailbox,
    requiresSmtpUtf8: normalized.requiresSmtpUtf8,
  });
}

function normalizeIncomingRequirements(input: unknown): readonly Capability[] {
  if (!Array.isArray(input)) throw new TypeError("messageRequires must be an array");
  const required = new Set<Capability>();
  for (const value of input) {
    if (typeof value !== "string" || !CAPABILITY_SET.has(value as Capability)) {
      throw new TypeError(`Unknown message requirement ${JSON.stringify(value)}`);
    }
    required.add(value as Capability);
  }
  return Object.freeze(CAPABILITY_ORDER.filter((capability) => required.has(capability)));
}

function requirementUnion(
  incoming: readonly Capability[],
  smtpUtf8: boolean,
  dsn: Dsn | undefined,
): readonly Capability[] {
  const required = new Set<Capability>(incoming);
  if (smtpUtf8) required.add("smtpUtf8");
  if (dsn !== undefined) required.add("dsn");
  return Object.freeze(CAPABILITY_ORDER.filter((capability) => required.has(capability)));
}

function createEnvelope(parts: EnvelopeParts): Envelope {
  const options: AddressParserOptions = Object.freeze({ allowQuotedLocalPart: false });
  const reverse = normalizeReversePath(parts.reversePath, options, "reversePath");
  const forward = normalizeForwardPaths(parts.forwardPaths, options, "forwardPaths");
  const dsn = normalizeDsn(parts.dsn);
  const incoming = normalizeIncomingRequirements(parts.incomingRequirements);
  const value: Envelope = Object.freeze({
    reversePath: reverse.path,
    forwardPaths: forward.paths,
    requires: requirementUnion(incoming, reverse.requiresSmtpUtf8 || forward.requiresSmtpUtf8, dsn),
    ...(dsn === undefined ? {} : { dsn }),
  });
  PROVENANCE.set(value, parts.provenance);
  return value;
}

/** Construct the public explicit-envelope form. */
export function constructExplicitEnvelope(input: unknown): Envelope {
  const spec = expectRecord(input, "envelope specification");
  assertExactKeys(spec, ["reversePath", "forwardPaths", "dsn"], "envelope specification");
  if (!("reversePath" in spec)) throw new TypeError("envelope.reversePath is required");
  if (!("forwardPaths" in spec)) throw new TypeError("envelope.forwardPaths is required");
  return createEnvelope({
    reversePath: spec["reversePath"] as ReversePath,
    forwardPaths: spec["forwardPaths"] as readonly EnvelopeMailbox[],
    incomingRequirements: Object.freeze([]),
    ...(spec["dsn"] === undefined ? {} : { dsn: spec["dsn"] as Dsn }),
    provenance: "explicit",
  });
}

function headerAddress(mailbox: unknown, options: AddressParserOptions, field: string): string {
  const value = expectRecord(mailbox, field);
  if (typeof value["address"] !== "string") throw new TypeError(`${field}.address must be a string`);
  return normalizeAddrSpec(value["address"], options).address;
}

function headerAddressList(input: unknown, options: AddressParserOptions, field: string): readonly string[] {
  if (!Array.isArray(input)) throw new TypeError(`${field} must be an array`);
  return Object.freeze(input.map((mailbox, index) => headerAddress(mailbox, options, `${field}[${index}]`)));
}

/** The sole message-view → Envelope implementation for the future public deriveEnvelope(). */
export function deriveEnvelopeKernel(input: NormalizedEnvelopeView): Envelope {
  const view = expectRecord(input, "normalized envelope view");
  const allowQuotedLocalPart = view["allowQuotedLocalPart"] === true;
  if (view["allowQuotedLocalPart"] !== undefined && typeof view["allowQuotedLocalPart"] !== "boolean") {
    throw new TypeError("allowQuotedLocalPart must be a boolean");
  }
  const options: AddressParserOptions = Object.freeze({ allowQuotedLocalPart });
  const overrideValue = view["override"];
  const override = overrideValue === undefined ? undefined : expectRecord(overrideValue, "envelope override");
  if (override !== undefined) assertExactKeys(override, ["from", "to", "dsn"], "envelope override");

  let reversePath: ReversePath;
  if (override !== undefined && Object.prototype.hasOwnProperty.call(override, "from")) {
    if (override["from"] === null) reversePath = null;
    else reversePath = normalizePath(override["from"], options, "envelope override.from").address;
  } else if (view["sender"] !== undefined) {
    reversePath = headerAddress(view["sender"], options, "sender") as EnvelopeMailbox;
  } else {
    reversePath = headerAddress(view["from"], options, "from") as EnvelopeMailbox;
  }

  let forwardInputs: readonly string[];
  if (override !== undefined && Object.prototype.hasOwnProperty.call(override, "to")) {
    if (!Array.isArray(override["to"])) throw new TypeError("envelope override.to must be an array");
    forwardInputs = Object.freeze([...override["to"]] as string[]);
  } else {
    forwardInputs = Object.freeze([
      ...headerAddressList(view["to"], options, "to"),
      ...headerAddressList(view["cc"], options, "cc"),
      ...headerAddressList(view["bcc"], options, "bcc"),
    ]);
  }

  const normalizedReverse = normalizeReversePath(reversePath, options, "reversePath");
  const normalizedForward = normalizeForwardPaths(forwardInputs, options, "forwardPaths");
  const dsn = override?.["dsn"] === undefined ? undefined : normalizeDsn(override["dsn"]);
  const incoming = normalizeIncomingRequirements(view["messageRequires"]);
  const value: Envelope = Object.freeze({
    reversePath: normalizedReverse.path,
    forwardPaths: normalizedForward.paths,
    requires: requirementUnion(
      incoming,
      normalizedReverse.requiresSmtpUtf8 || normalizedForward.requiresSmtpUtf8,
      dsn,
    ),
    ...(dsn === undefined ? {} : { dsn }),
  });
  PROVENANCE.set(value, override === undefined ? "derived" : "derivedWithOverride");
  return value;
}

/** Internal capability-enforcement hook for future prepared(). */
export function envelopeProvenance(value: Envelope): EnvelopeProvenance | undefined {
  return PROVENANCE.get(value);
}
