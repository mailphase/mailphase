import { HeaderInjectionError } from "../errors.js";

const HEADER_CONTROL = /[\r\n\0]/;

/** Defense-in-depth input check; the future byte writer must repeat it at emission. */
export function assertHeaderSafe(value: string, field: string): void {
  if (HEADER_CONTROL.test(value)) {
    throw new HeaderInjectionError(`${field} contains CR, LF, or NUL`);
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function expectRecord(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) throw new TypeError(`${label} must be an object`);
  return value;
}

export function assertExactKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
  label: string,
): void {
  const allowedSet = new Set(allowed);
  const unknown = Object.keys(value).filter((key) => !allowedSet.has(key));
  if (unknown.length > 0) {
    throw new TypeError(`${label} contains unsupported field ${JSON.stringify(unknown[0])}`);
  }
}
