#!/usr/bin/env node
/**
 * The public-signature quality gate for `@mailphase/message`.
 *
 * This is the check that makes the contract layer a contract. It answers, mechanically:
 *
 *  - are all 43 frozen §24.1 type names present, plus only Milestone 3A's authorized values?
 *  - does every authorized runtime name have a real value side, with no placeholder surface?
 *  - is there an `any` anywhere in the declaration output?
 *  - has a `node:` import, a `Buffer` or a `NodeJS.*` type leaked into a package that must run on
 *    Deno, Bun, Workers and in browsers?
 *  - are the frozen vocabularies — `Capability`, `Reason`, `Phase`, and the retry actions — exactly
 *    the members the doctrine froze?
 *  - is every property in the public shapes `readonly`?
 *
 * Run it against the built declarations, because those are what a consumer actually receives.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  FROZEN_PUBLIC_TYPES,
  MILESTONE_3A_ERROR_CLASSES,
  MILESTONE_3A_RUNTIME_EXPORTS,
  MESSAGE_PACKAGE,
  auditDeclarations,
  createMessageProgram,
  declarationFiles,
  loadTypeScript,
  mutableProperties,
  readBarrelExports,
  unionMembers,
} from "./lib/typescript-surface.mjs";
import {
  CAPABILITY_REPRESENTATIONS,
  TYPESCRIPT_CAPABILITIES,
} from "../conformance/typescript/capability-map.mjs";

/** The vocabularies frozen by the doctrine, checked member-for-member. */
const FROZEN_UNIONS = {
  Capability: TYPESCRIPT_CAPABILITIES,
  Phase: [
    "configuration", "serialization", "capability",
    "connect", "greeting", "ehlo", "starttls", "auth",
    "mailFrom", "rcptTo", "data", "content", "endOfData", "quit",
    "providerRequest", "providerResponse",
  ],
  Reason: [
    "accepted", "partiallyAccepted", "allRecipientsRejected", "permanentRejection",
    "policyRejection", "messageTooLarge", "senderRejected", "authenticationFailed",
    "capabilityUnsatisfied", "configurationError", "tlsFailed", "connectionFailed",
    "timeout", "transientRejection", "greylisted", "rateLimited", "quotaExhausted",
    "cancelled", "completionUnknown", "idempotentReplay", "idempotencyConflict", "transportError",
  ],
};

export function checkPublicSignatures() {
  const problems = [];
  const notes = [];
  const ts = loadTypeScript();

  // ── the exported surface ─────────────────────────────────────────────────────────────────────
  const program = createMessageProgram(ts);
  const diagnostics = ts.getPreEmitDiagnostics(program);
  for (const d of diagnostics) {
    problems.push(`typecheck: ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`);
  }

  const exports = readBarrelExports(ts, program);
  const exported = exports.map((e) => e.name).sort();
  const authorized = [...FROZEN_PUBLIC_TYPES, ...MILESTONE_3A_RUNTIME_EXPORTS].sort();

  for (const name of FROZEN_PUBLIC_TYPES) {
    if (!exported.includes(name)) problems.push(`missing public type: ${name} (frozen by §24.1)`);
  }
  for (const name of MILESTONE_3A_RUNTIME_EXPORTS) {
    if (!exported.includes(name)) problems.push(`missing Milestone 3A runtime export: ${name}`);
  }
  for (const name of exported) {
    if (!authorized.includes(name)) {
      problems.push(`undocumented public export: ${name} is not authorized by §24.1 / Milestone 3A`);
    }
  }

  for (const e of exports) {
    const runtime = MILESTONE_3A_RUNTIME_EXPORTS.includes(e.name);
    if (runtime && !e.isValue) problems.push(`${e.name} is authorized runtime API but has no value side`);
    if (!runtime && e.isValue) problems.push(`${e.name} acquired an unauthorized runtime value side`);
    if (FROZEN_PUBLIC_TYPES.includes(e.name) && !e.isType) {
      problems.push(`${e.name} is a frozen public type but has no type side`);
    }
    if (MILESTONE_3A_ERROR_CLASSES.includes(e.name) && !e.isType) {
      problems.push(`${e.name} is an error class but has no type side`);
    }
  }
  notes.push(`${FROZEN_PUBLIC_TYPES.length} frozen public types retained`);
  notes.push(`${MILESTONE_3A_RUNTIME_EXPORTS.length} authorized runtime exports, no others`);

  // ── frozen vocabularies ──────────────────────────────────────────────────────────────────────
  for (const [typeName, expected] of Object.entries(FROZEN_UNIONS)) {
    const actual = unionMembers(ts, program, typeName);
    const missing = expected.filter((m) => !actual.includes(m));
    const extra = actual.filter((m) => !expected.includes(m));
    if (missing.length) problems.push(`${typeName}: missing member(s) ${missing.join(", ")}`);
    if (extra.length) problems.push(`${typeName}: unfrozen member(s) ${extra.join(", ")}`);
    if (!missing.length && !extra.length) {
      notes.push(`${typeName} has exactly its ${expected.length} frozen members`);
    }
  }

  // The three retry actions are asserted member-for-member in the type tests
  // (`test/types/positive.test-d.ts`), where `Equals<>` proves identity rather than assignability —
  // a stronger check than this gate could make, because `RetryGuidance` is an object type and its
  // `action` union is reachable more precisely from TypeScript than through the symbol table.

  // ── declaration output ───────────────────────────────────────────────────────────────────────
  const typesDir = join(MESSAGE_PACKAGE, "dist", "types");
  if (!existsSync(typesDir)) {
    problems.push(
      "dist/types does not exist; run `pnpm --filter @mailphase/message run build` first — " +
        "these gates inspect what a consumer actually receives",
    );
    return { problems, notes };
  }

  const files = declarationFiles(typesDir);
  notes.push(`${files.length} declaration files audited`);

  for (const finding of auditDeclarations(ts, files)) {
    problems.push(`${finding.where}: ${finding.detail}`);
  }

  for (const finding of mutableProperties(ts, files)) {
    problems.push(
      `${finding.where}: property "${finding.name}" is not readonly; the doctrine's contracts are immutable`,
    );
  }

  // ── the capability adapter stays exhaustive ──────────────────────────────────────────────────
  const capabilities = unionMembers(ts, program, "Capability");
  const mapped = CAPABILITY_REPRESENTATIONS.map((c) => c.typescript);
  for (const c of capabilities) {
    if (!mapped.includes(c)) {
      problems.push(
        `capability "${c}" has no entry in tools/conformance/typescript/capability-map.mjs; ` +
          "the mapping must be explicit and exhaustive",
      );
    }
  }
  for (const c of mapped) {
    if (!capabilities.includes(c)) {
      problems.push(`capability map names "${c}", which is not in the Capability union`);
    }
  }

  return { problems, notes };
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  let result;
  try {
    result = checkPublicSignatures();
  } catch (error) {
    console.error(`public-signature gate could not run:\n  ${error.message}`);
    process.exit(1);
  }
  if (result.problems.length) {
    console.error("public signature gate FAILED\n");
    for (const p of result.problems) console.error(`  - ${p}`);
    console.error(`\n${result.problems.length} problem(s).`);
    process.exit(1);
  }
  console.log("public signature gate OK");
  for (const n of result.notes) console.log(`  ${n}`);
}
