import assert from "node:assert/strict";
import test from "node:test";
import { auditRuntimeSource, checkRuntimePortability } from "../lib/runtime-portability.mjs";
import { loadTypeScript } from "../lib/typescript-surface.mjs";

const ts = loadTypeScript();

test("the message package runtime passes the portability audit", () => {
  const { findings } = checkRuntimePortability();
  assert.deepEqual(findings, []);
});

test("Node built-in imports are rejected in static, dynamic and require forms", () => {
  const source = [
    'import { randomBytes } from "node:crypto";',
    'export { readFile } from "fs";',
    'const lazy = import("node:url");',
    'const legacy = require("punycode");',
  ].join("\n");
  const findings = auditRuntimeSource(ts, source);
  assert.equal(findings.filter((finding) => finding.kind === "node-import").length, 4);
});

test("Node globals are rejected while comments and object property names are ignored", () => {
  const source = [
    "// Buffer and process are forbidden only when they are code.",
    "const safe = { Buffer: 'a property' };",
    "const bytes = Buffer.from('x');",
    "const cwd = process.cwd();",
  ].join("\n");
  const findings = auditRuntimeSource(ts, source);
  assert.equal(findings.filter((finding) => finding.kind === "node-global").length, 2);
});

test("Web Platform primitives and relative imports remain portable", () => {
  const source = [
    'import { helper } from "./internal/helper.js";',
    "export function stream(signal: AbortSignal): ReadableStream<Uint8Array> {",
    "  crypto.getRandomValues(new Uint8Array(8));",
    "  return new ReadableStream({ start(controller) { controller.close(); } });",
    "}",
  ].join("\n");
  assert.deepEqual(auditRuntimeSource(ts, source), []);
});
