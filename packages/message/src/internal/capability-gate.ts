import type { Capability, TransportCapabilities } from "../capability.js";

/** The repository-wide deterministic capability order frozen by §20.1. */
export const CAPABILITY_ORDER: readonly Capability[] = Object.freeze([
  "rawMime",
  "customEnvelope",
  "bccWithoutHeader",
  "smtpUtf8",
  "eightBitMime",
  "dsn",
  "idempotencyKeys",
  "scheduledSend",
]);

type CapabilityClass = "hard" | "soft";
type CapabilityRule = Readonly<{
  classification: CapabilityClass;
  supported(capabilities: TransportCapabilities): boolean;
}>;

/**
 * Exhaustive by type. Adding a Capability cannot compile until it is classified and mapped to the
 * exact TransportCapabilities field that satisfies it.
 */
const RULES = {
  rawMime: Object.freeze({
    classification: "hard" as const,
    supported: (capabilities: TransportCapabilities) => capabilities.rawMime === true,
  }),
  customEnvelope: Object.freeze({
    classification: "hard" as const,
    supported: (capabilities: TransportCapabilities) => capabilities.customEnvelope === true,
  }),
  bccWithoutHeader: Object.freeze({
    classification: "hard" as const,
    supported: (capabilities: TransportCapabilities) => capabilities.bccWithoutHeader === true,
  }),
  smtpUtf8: Object.freeze({
    classification: "hard" as const,
    supported: (capabilities: TransportCapabilities) => capabilities.smtpUtf8 === true,
  }),
  eightBitMime: Object.freeze({
    classification: "hard" as const,
    supported: (capabilities: TransportCapabilities) => capabilities.eightBitMime === true,
  }),
  dsn: Object.freeze({
    classification: "hard" as const,
    supported: (capabilities: TransportCapabilities) => capabilities.dsn === true,
  }),
  idempotencyKeys: Object.freeze({
    classification: "soft" as const,
    supported: (capabilities: TransportCapabilities) => capabilities.idempotencyKeys !== false,
  }),
  scheduledSend: Object.freeze({
    classification: "hard" as const,
    supported: (capabilities: TransportCapabilities) => capabilities.scheduledSend === true,
  }),
} satisfies Record<Capability, CapabilityRule>;

const KNOWN = new Set<Capability>(CAPABILITY_ORDER);
if (Object.keys(RULES).length !== CAPABILITY_ORDER.length) {
  throw new TypeError("Capability order and exhaustive capability rules have diverged");
}

/** Normalize a possibly duplicated runtime requirement collection and reject unknown members. */
export function canonicalizeCapabilities(input: readonly Capability[]): readonly Capability[] {
  if (!Array.isArray(input)) throw new TypeError("Capability requirements must be an array");
  const required = new Set<Capability>();
  for (const value of input as readonly unknown[]) {
    if (typeof value !== "string" || !KNOWN.has(value as Capability)) {
      throw new TypeError(`Unknown capability requirement ${JSON.stringify(value)}`);
    }
    required.add(value as Capability);
  }
  return Object.freeze(CAPABILITY_ORDER.filter((capability) => required.has(capability)));
}

export type CapabilityAssessment = {
  readonly canSubmit: boolean;
  readonly missingHard: readonly Capability[];
  readonly unsupportedSoft: readonly Capability[];
};

/**
 * Pure pre-I/O capability assessment. The result contains everything a future transport needs to
 * map a refusal to `capabilityUnsatisfied`; it never sees or materializes submission bytes.
 */
export function evaluateCapabilities(
  requiredInput: readonly Capability[],
  capabilities: TransportCapabilities,
): CapabilityAssessment {
  const required = canonicalizeCapabilities(requiredInput);
  const missingHard: Capability[] = [];
  const unsupportedSoft: Capability[] = [];
  for (const capability of required) {
    const rule = RULES[capability];
    if (rule.supported(capabilities)) continue;
    if (rule.classification === "hard") missingHard.push(capability);
    else unsupportedSoft.push(capability);
  }
  const hard = Object.freeze(missingHard);
  const soft = Object.freeze(unsupportedSoft);
  return Object.freeze({
    canSubmit: hard.length === 0,
    missingHard: hard,
    unsupportedSoft: soft,
  });
}
