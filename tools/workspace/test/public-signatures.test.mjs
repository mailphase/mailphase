/**
 * The public-signature gate, and proof that it can fail.
 *
 * Same principle as the conformance falsification suite: a gate that has never rejected anything
 * is decoration. Each test below hands the auditor a synthetic declaration file containing exactly
 * one banned construct and asserts that it is caught, at the right position, with the right reason.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  FROZEN_PUBLIC_TYPES,
  MILESTONE_3A_ERROR_CLASSES,
  MILESTONE_3A_RUNTIME_EXPORTS,
  auditDeclarations,
  createMessageProgram,
  loadTypeScript,
  mutableProperties,
  readBarrelExports,
  unionMembers,
} from "../lib/typescript-surface.mjs";
import { checkPublicSignatures } from "../check-public-signatures.mjs";

const ts = loadTypeScript();

/** Write a synthetic `.d.ts` and audit it. */
function audit(source) {
  const dir = mkdtempSync(join(tmpdir(), "mailphase-dts-"));
  try {
    const file = join(dir, "probe.d.ts");
    writeFileSync(file, source);
    return {
      findings: auditDeclarations(ts, [file]),
      mutable: mutableProperties(ts, [file]),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ── the real package passes ────────────────────────────────────────────────────────────────────

test("the committed public surface passes every gate", () => {
  const { problems } = checkPublicSignatures();
  assert.deepEqual(problems, []);
});

test("the barrel retains 43 frozen types plus only the Milestone 3A runtime names", () => {
  const program = createMessageProgram(ts);
  const exported = readBarrelExports(ts, program);
  assert.equal(exported.length, FROZEN_PUBLIC_TYPES.length + MILESTONE_3A_RUNTIME_EXPORTS.length);
  assert.deepEqual(
    exported.map((e) => e.name).sort(),
    [...FROZEN_PUBLIC_TYPES, ...MILESTONE_3A_RUNTIME_EXPORTS].sort(),
  );
  for (const e of exported) {
    if (FROZEN_PUBLIC_TYPES.includes(e.name)) {
      assert.equal(e.isType, true, `${e.name} must remain a type`);
      assert.equal(e.isValue, false, `${e.name} must remain type-only`);
    } else {
      assert.equal(e.isValue, true, `${e.name} must be real runtime API`);
      assert.equal(e.isType, MILESTONE_3A_ERROR_CLASSES.includes(e.name));
    }
  }
});

test("the frozen vocabularies are read from the compiler, not from source text", () => {
  const program = createMessageProgram(ts);
  assert.deepEqual(unionMembers(ts, program, "Capability"), [
    "rawMime", "customEnvelope", "bccWithoutHeader", "smtpUtf8",
    "eightBitMime", "dsn", "idempotencyKeys", "scheduledSend",
  ]);
  assert.equal(unionMembers(ts, program, "Phase").length, 16);
  assert.equal(unionMembers(ts, program, "Reason").length, 22);
});

// ── proof that the auditor rejects ─────────────────────────────────────────────────────────────

test("an `any` in a public signature is caught", () => {
  const { findings } = audit("export declare type Leak = { readonly value: any };\n");
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, "any");
  assert.match(findings[0].detail, /`any` in a public signature/);
  assert.match(findings[0].where, /probe\.d\.ts:1:\d+/);
});

test("an `any` nested deep inside a type is still caught", () => {
  const { findings } = audit(
    "export declare type Deep = { readonly a: { readonly b: ReadonlyArray<Promise<any>> } };\n",
  );
  assert.equal(findings.filter((f) => f.kind === "any").length, 1);
});

test("`unknown` is not mistaken for `any`", () => {
  // `unknown` is the correct type for `Diagnostics.cause` and a provider's response body: it is
  // opaque, not permissive, and the gate must not push authors away from it.
  const { findings } = audit("export declare type Fine = { readonly cause: unknown };\n");
  assert.deepEqual(findings, []);
});

test("the word `any` in a comment or a string literal is not a finding", () => {
  // This is precisely what a regex over the declaration text would get wrong.
  const { findings } = audit(
    [
      "/** Accepts any mailbox. */",
      'export declare type Fine = { readonly note: "any"; readonly kind: "company" };',
      "",
    ].join("\n"),
  );
  assert.deepEqual(findings, []);
});

test("a `node:` import is caught in all three syntactic forms", () => {
  const declaration = audit('import { Readable } from "node:stream";\nexport declare type A = Readable;\n');
  assert.equal(declaration.findings.filter((f) => f.kind === "node-import").length, 1);

  const importType = audit('export declare type B = import("node:buffer").Blob;\n');
  assert.equal(importType.findings.filter((f) => f.kind === "node-import").length, 1);

  const reexport = audit('export type { Readable } from "node:stream";\n');
  assert.equal(reexport.findings.filter((f) => f.kind === "node-import").length, 1);
});

test("a non-Node import is not a finding", () => {
  const { findings } = audit('export type { Foo } from "./address.js";\n');
  assert.deepEqual(findings, []);
});

test("`Buffer` and `NodeJS.*` are caught", () => {
  const buffer = audit("export declare type A = { readonly bytes: Buffer };\n");
  assert.equal(buffer.findings.filter((f) => f.kind === "node-type").length, 1);
  assert.match(buffer.findings[0].detail, /`Buffer` is Node-only/);

  const namespaced = audit("export declare type B = { readonly t: NodeJS.Timeout };\n");
  assert.equal(namespaced.findings.filter((f) => f.kind === "node-type").length, 1);
  assert.match(namespaced.findings[0].detail, /`NodeJS\.Timeout` is Node-only/);
});

test("Web Platform types are not mistaken for Node types", () => {
  const { findings } = audit(
    "export declare type A = { readonly s: ReadableStream<Uint8Array>; readonly a: AbortSignal };\n",
  );
  assert.deepEqual(findings, []);
});

test("a mutable property is caught, and a method is not", () => {
  const mutable = audit("export declare type A = { value: string };\n");
  assert.equal(mutable.mutable.length, 1);
  assert.equal(mutable.mutable[0].name, "value");

  const method = audit("export declare type B = { readonly a: string; run(): void };\n");
  assert.deepEqual(method.mutable, []);
});

test("several violations in one file are all reported", () => {
  const { findings, mutable } = audit(
    [
      'import { Readable } from "node:stream";',
      "export declare type Bad = {",
      "  readonly a: any;",
      "  readonly b: Buffer;",
      "  c: string;",
      "  readonly d: Readable;",
      "};",
      "",
    ].join("\n"),
  );
  assert.equal(findings.filter((f) => f.kind === "any").length, 1);
  assert.equal(findings.filter((f) => f.kind === "node-import").length, 1);
  assert.equal(findings.filter((f) => f.kind === "node-type").length, 1);
  assert.equal(mutable.length, 1);
});
