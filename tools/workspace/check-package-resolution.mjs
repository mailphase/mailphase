#!/usr/bin/env node
/**
 * Prove that a real consumer can resolve `@mailphase/message` — as ESM, as CommonJS, and for types
 * in both module systems.
 *
 * Product Doctrine §3.4 freezes **dual ESM + CJS via an `exports` map, for every package**, and the
 * cited reason is empirical: emailjs's ESM-only posture sits at 0.2% of Nodemailer's volume, and
 * CJS is still the majority of the installed base. A dual build that has never been resolved from
 * outside the repository is a claim, not a fact — the failure mode is always the same, a consumer
 * who cannot `require()` what the README says they can.
 *
 * So this builds a throwaway consumer package in a temporary directory, links the real package into
 * it, and resolves it four ways from outside the workspace. Nothing is published and nothing is
 * written into the repository.
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AUTHORIZED_RUNTIME_EXPORTS,
  MESSAGE_PACKAGE,
  REPO_ROOT,
} from "./lib/typescript-surface.mjs";

const require = createRequire(join(REPO_ROOT, "package.json"));
const EXPECTED_RUNTIME_EXPORTS = [...AUTHORIZED_RUNTIME_EXPORTS].sort();

function makeConsumer(type) {
  const dir = mkdtempSync(join(tmpdir(), `mailphase-consumer-${type}-`));
  writeFileSync(
    join(dir, "package.json"),
    `${JSON.stringify({ name: `consumer-${type}`, private: true, version: "0.0.0", type }, null, 2)}\n`,
  );
  mkdirSync(join(dir, "node_modules", "@mailphase"), { recursive: true });
  // Directory symlinks require Developer Mode or elevated privileges on Windows. A junction has
  // the same package-resolution semantics for this local directory link and is available to an
  // ordinary process, so the smoke test remains runnable on every supported development host.
  symlinkSync(
    MESSAGE_PACKAGE,
    join(dir, "node_modules", "@mailphase", "message"),
    process.platform === "win32" ? "junction" : "dir",
  );
  return dir;
}

/** Resolve and load the package at runtime, from a consumer of the given module type. */
function checkRuntime(type, source, file) {
  const dir = makeConsumer(type);
  try {
    writeFileSync(join(dir, file), source);
    const out = execFileSync(process.execPath, [join(dir, file)], { encoding: "utf8" });
    return out.trim();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Resolve the package's types from a consumer of the given module type. */
function checkTypes(type, tsc) {
  const dir = makeConsumer(type);
  try {
    // Both value and type imports must resolve through the declaration condition.
    writeFileSync(
      join(dir, "consumer.ts"),
      [
        'import type { SendResult, Capability, PreparedSubmission, Transport } from "@mailphase/message";',
        'import { assertAccepted, BoundaryCollisionError, contentId, describeResult, envelope, isRetryable, mailbox, InvalidAddressError, NoRecipientsError, ReservedHeaderError, SendFailedError, UnfoldableHeaderError } from "@mailphase/message";',
        "",
        "declare const result: SendResult;",
        "declare const submission: PreparedSubmission;",
        "declare const transport: Transport;",
        "export const caps: readonly Capability[] = submission.requires;",
        "export const sent = transport.submit(submission);",
        'export const box = mailbox("dana@example.com", "Dana");',
        'export const cid = contentId("logo@example.com");',
        "export const addressCode: string = new InvalidAddressError().code;",
        'export const reservedCode: string = new ReservedHeaderError("Bcc", "bcc").code;',
        'export const unfoldableCode: string = new UnfoldableHeaderError("Subject", 999).code;',
        'export const boundaryCode: string = new BoundaryCollisionError("--mp-b0").code;',
        'export const noRecipientCode: string = new NoRecipientsError().code;',
        'export const explicitEnvelope = envelope({ reversePath: null, forwardPaths: ["dana@example.com"] });',
        "export const resultDescription: string = describeResult(result);",
        "export const resultRetryable: boolean = isRetryable(result);",
        "export function requireAccepted(value: SendResult): string { assertAccepted(value); return value.acceptedAt; }",
        "declare const failed: SendFailedError;",
        "export const failedResult: SendResult = failed.result;",
        "export function kind(): string {",
        "  switch (result.kind) {",
        '    case "accepted": return result.acceptedAt;',
        '    case "partiallyAccepted": return String(result.accepted.length);',
        '    case "notSent": return result.reason;',
        '    case "completionUnknown": return result.explanation;',
        "  }",
        "}",
        "",
      ].join("\n"),
    );
    writeFileSync(
      join(dir, "tsconfig.json"),
      `${JSON.stringify(
        {
          compilerOptions: {
            target: "ES2022",
            lib: ["ES2022", "DOM"],
            module: "NodeNext",
            moduleResolution: "NodeNext",
            strict: true,
            noEmit: true,
            types: [],
            skipLibCheck: false,
          },
          include: ["consumer.ts"],
        },
        null,
        2,
      )}\n`,
    );
    execFileSync(process.execPath, [tsc, "-p", dir], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return "ok";
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function verifyResolution() {
  const problems = [];
  const notes = [];

  if (!existsSync(join(MESSAGE_PACKAGE, "dist", "esm", "index.js"))) {
    problems.push("dist is not built; run `pnpm --filter @mailphase/message run build` first");
    return { problems, notes };
  }

  // ── ESM ────────────────────────────────────────────────────────────────────────────────────
  try {
    const out = checkRuntime(
      "module",
      [
        'import * as mailphase from "@mailphase/message";',
        'const box = mailphase.parseMailbox("\\\"Doe, Dana\\\" <dana@example.com>");',
        'const list = mailphase.parseMailboxList("dana@example.com, sam@example.com");',
        'const cid = mailphase.contentId("a%b?c@example.com");',
        'const envelope = mailphase.envelope({ reversePath: null, forwardPaths: ["dana@EXAMPLE.com", "dana@example.com"] });',
        'const accepted = { kind: "accepted", transport: { name: "smoke" }, recipients: [], retry: { action: "doNotRetry" } };',
        'const notSent = { kind: "notSent", reason: "transportError", transport: { name: "smoke" }, recipients: [], retry: { action: "retry" } };',
        "let sendFailedCode;",
        "try { mailphase.assertAccepted(notSent); } catch (error) { sendFailedCode = error.code; }",
        "let code;",
        'try { mailphase.envelopeMailbox("Dana <dana@example.com>"); } catch (error) { code = error.code; }',
        "let noRecipientsCode;",
        'try { mailphase.envelope({ reversePath: null, forwardPaths: [] }); } catch (error) { noRecipientsCode = error.code; }',
        'console.log(JSON.stringify({ runtimeExports: Object.keys(mailphase).sort(), box, listFrozen: Object.isFrozen(list), cidUrl: mailphase.cidUrl(cid), code, envelope, noRecipientsCode, description: mailphase.describeResult(accepted), retryable: mailphase.isRetryable(notSent), sendFailedCode }));',
        "",
      ].join("\n"),
      "consumer.mjs",
    );
    const parsed = JSON.parse(out);
    if (JSON.stringify(parsed.runtimeExports) !== JSON.stringify(EXPECTED_RUNTIME_EXPORTS)) {
      problems.push(`ESM runtime export set is ${parsed.runtimeExports.join(", ")}`);
    }
    if (parsed.box?.address !== "dana@example.com" || parsed.box?.name !== "Doe, Dana") {
      problems.push("ESM address parser returned the wrong mailbox");
    }
    if (!parsed.listFrozen) problems.push("ESM mailbox list was not frozen");
    if (parsed.cidUrl !== "cid:a%25b%3Fc@example.com") problems.push("ESM cidUrl behavior differed");
    if (parsed.code !== "MP_INVALID_ADDRESS") problems.push("ESM error code behavior differed");
    if (parsed.noRecipientsCode !== "MP_NO_RECIPIENTS") problems.push("ESM NoRecipientsError behavior differed");
    if (parsed.description !== "smoke: accepted for delivery for 0 recipient(s).") problems.push("ESM describeResult behavior differed");
    if (parsed.retryable !== true) problems.push("ESM isRetryable behavior differed");
    if (parsed.sendFailedCode !== "MP_SEND_FAILED") problems.push("ESM assertAccepted behavior differed");
    if (JSON.stringify(parsed.envelope?.forwardPaths) !== JSON.stringify(["dana@example.com"])) {
      problems.push("ESM envelope de-duplication differed");
    }
    notes.push(`ESM  import resolved and exercised ${EXPECTED_RUNTIME_EXPORTS.length} runtime exports`);
  } catch (error) {
    problems.push(`ESM resolution failed: ${error.message.split("\n")[0]}`);
  }

  // ── CommonJS ───────────────────────────────────────────────────────────────────────────────
  try {
    const out = checkRuntime(
      "commonjs",
      [
        'const mailphase = require("@mailphase/message");',
        'const box = mailphase.parseMailbox("\\\"Doe, Dana\\\" <dana@example.com>");',
        'const list = mailphase.parseMailboxList("dana@example.com, sam@example.com");',
        'const cid = mailphase.contentId("a%b?c@example.com");',
        'const envelope = mailphase.envelope({ reversePath: null, forwardPaths: ["dana@EXAMPLE.com", "dana@example.com"] });',
        'const accepted = { kind: "accepted", transport: { name: "smoke" }, recipients: [], retry: { action: "doNotRetry" } };',
        'const notSent = { kind: "notSent", reason: "transportError", transport: { name: "smoke" }, recipients: [], retry: { action: "retry" } };',
        "let sendFailedCode;",
        "try { mailphase.assertAccepted(notSent); } catch (error) { sendFailedCode = error.code; }",
        "let code;",
        'try { mailphase.envelopeMailbox("Dana <dana@example.com>"); } catch (error) { code = error.code; }',
        "let noRecipientsCode;",
        'try { mailphase.envelope({ reversePath: null, forwardPaths: [] }); } catch (error) { noRecipientsCode = error.code; }',
        'console.log(JSON.stringify({ runtimeExports: Object.keys(mailphase).filter((k) => k !== "__esModule").sort(), box, listFrozen: Object.isFrozen(list), cidUrl: mailphase.cidUrl(cid), code, envelope, noRecipientsCode, description: mailphase.describeResult(accepted), retryable: mailphase.isRetryable(notSent), sendFailedCode }));',
        "",
      ].join("\n"),
      "consumer.cjs",
    );
    const parsed = JSON.parse(out);
    if (JSON.stringify(parsed.runtimeExports) !== JSON.stringify(EXPECTED_RUNTIME_EXPORTS)) {
      problems.push(`CJS runtime export set is ${parsed.runtimeExports.join(", ")}`);
    }
    if (parsed.box?.address !== "dana@example.com" || parsed.box?.name !== "Doe, Dana") {
      problems.push("CJS address parser returned the wrong mailbox");
    }
    if (!parsed.listFrozen) problems.push("CJS mailbox list was not frozen");
    if (parsed.cidUrl !== "cid:a%25b%3Fc@example.com") problems.push("CJS cidUrl behavior differed");
    if (parsed.code !== "MP_INVALID_ADDRESS") problems.push("CJS error code behavior differed");
    if (parsed.noRecipientsCode !== "MP_NO_RECIPIENTS") problems.push("CJS NoRecipientsError behavior differed");
    if (parsed.description !== "smoke: accepted for delivery for 0 recipient(s).") problems.push("CJS describeResult behavior differed");
    if (parsed.retryable !== true) problems.push("CJS isRetryable behavior differed");
    if (parsed.sendFailedCode !== "MP_SEND_FAILED") problems.push("CJS assertAccepted behavior differed");
    if (JSON.stringify(parsed.envelope?.forwardPaths) !== JSON.stringify(["dana@example.com"])) {
      problems.push("CJS envelope de-duplication differed");
    }
    notes.push(`CJS  require resolved and exercised ${EXPECTED_RUNTIME_EXPORTS.length} runtime exports`);
  } catch (error) {
    problems.push(`CommonJS resolution failed: ${error.message.split("\n")[0]}`);
  }

  // ── types, from both module systems ────────────────────────────────────────────────────────
  let tsc;
  try {
    tsc = require.resolve("typescript/lib/tsc.js");
  } catch {
    problems.push("TypeScript is not installed; run `pnpm install --frozen-lockfile`");
    return { problems, notes };
  }

  for (const type of ["module", "commonjs"]) {
    try {
      checkTypes(type, tsc);
      notes.push(`types resolved and compiled from a "type": "${type}" consumer`);
    } catch (error) {
      const detail = `${error.stdout ?? ""}${error.stderr ?? ""}`.trim() || error.message;
      problems.push(`type resolution failed for a "${type}" consumer:\n      ${detail.split("\n").slice(0, 6).join("\n      ")}`);
    }
  }

  return { problems, notes };
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const { problems, notes } = verifyResolution();
  if (problems.length) {
    console.error("package resolution FAILED\n");
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log("package resolution OK");
  for (const n of notes) console.log(`  ${n}`);
}
