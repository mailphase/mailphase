/**
 * Primitive-phase adapter for the Milestone 4A serializer kernel.
 *
 * These observations evaluate only an individual header/body/transfer primitive. Whole-message
 * compose, MIME derivation and serialize remain absent and are always reported as notEvaluated.
 */

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  formatStructuredTokenList,
  formatUnstructuredHeader,
  writeHeader,
} from "../../../packages/message/dist/esm/internal/header-writer.js";
import {
  encodeBinaryLeaf,
  encodeTextLeaf,
  normalizeTextBody,
} from "../../../packages/message/dist/esm/internal/transfer-encoding.js";
import { toCorpusSymbols } from "./capability-map.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const CORPUS_ROOT = resolve(here, "..", "..", "..", "conformance", "v1");

export const SERIALIZER_PRIMITIVE_CASE_IDS = Object.freeze([
  "uni.01", "uni.03", "uni.04",
  "fold.01", "fold.02", "fold.03", "fold.04", "fold.05",
  "eol.01", "eol.02", "eol.03",
  "cte.01", "cte.02", "cte.03", "cte.04", "cte.05", "cte.06",
  "inj.01", "inj.02", "inj.03", "inj.04", "inj.05",
]);

function encodedEvidence(bytes, detail = {}) {
  return Object.freeze({
    outcome: "success",
    ...detail,
    byteLength: bytes.byteLength,
    bytesBase64: Buffer.from(bytes).toString("base64"),
  });
}

function caught(operation) {
  try {
    return operation();
  } catch (error) {
    return Object.freeze({
      outcome: "error",
      errorCode: typeof error === "object" && error !== null && "code" in error
        ? error.code
        : undefined,
    });
  }
}

function subjectHeader(testCase) {
  return encodedEvidence(
    writeHeader("Subject", formatUnstructuredHeader(testCase.input.subject)),
    { primitiveKind: "header", field: "Subject" },
  );
}

function referencesHeader(testCase) {
  const tokens = testCase.input.references.map((id) => `<${id}>`);
  return encodedEvidence(
    writeHeader("References", formatStructuredTokenList(tokens)),
    { primitiveKind: "header", field: "References" },
  );
}

function textBody(testCase) {
  return encodedEvidence(normalizeTextBody(testCase.input.text), { primitiveKind: "textBody" });
}

function transferBody(testCase) {
  if (testCase.id === "cte.04") {
    const source = testCase.input.attachments?.[0]?.source?.fixture;
    if (typeof source !== "string") throw new Error("cte.04: expected a fixture source");
    const encoded = encodeBinaryLeaf(readFileSync(join(CORPUS_ROOT, source)));
    return encodedEvidence(encoded.bytes, {
      primitiveKind: "transferBody",
      encoding: encoded.encoding,
      requires: toCorpusSymbols(encoded.requires),
    });
  }
  const preference = testCase.context.transferEncoding === "preferEightBit"
    ? "preferEightBit"
    : "sevenBitSafe";
  const encoded = encodeTextLeaf(testCase.input.text, preference);
  return encodedEvidence(encoded.bytes, {
    primitiveKind: "transferBody",
    encoding: encoded.encoding,
    requires: toCorpusSymbols(encoded.requires),
  });
}

function injectionValue(testCase) {
  switch (testCase.id) {
    case "inj.01": return ["To", testCase.input.to[0].name];
    case "inj.02": return ["Subject", testCase.input.subject];
    case "inj.03": return ["X-Campaign-Id", Object.values(testCase.input.headers)[0]];
    case "inj.04": return ["Content-Disposition", testCase.input.attachments[0].filename];
    case "inj.05": return ["List-Unsubscribe", testCase.input.list.unsubscribe.url];
    default: throw new Error(`${testCase.id}: not an injection primitive`);
  }
}

function finalWriterInjection(testCase) {
  const [field, source] = injectionValue(testCase);
  return caught(() => encodedEvidence(writeHeader(field, {
    mode: "unstructured",
    source: [source],
    parts: [{ text: "forged-safe-token" }],
  }), { primitiveKind: "finalHeaderSafety", field }));
}

export function exerciseSerializerPrimitive(testCase) {
  if (!SERIALIZER_PRIMITIVE_CASE_IDS.includes(testCase.id)) {
    throw new Error(`${testCase.id}: no serializer primitive adapter`);
  }

  const primitive = caught(() => {
    if (testCase.id.startsWith("uni.") || ["fold.01", "fold.03", "fold.04", "fold.05"].includes(testCase.id)) {
      return subjectHeader(testCase);
    }
    if (testCase.id === "fold.02") return referencesHeader(testCase);
    if (testCase.id.startsWith("eol.")) return textBody(testCase);
    if (testCase.id.startsWith("cte.")) return transferBody(testCase);
    return finalWriterInjection(testCase);
  });

  return Object.freeze({
    caseId: testCase.id,
    authoredOperation: testCase.operation,
    phase: "serializerPrimitive",
    primitive,
    fullCaseStatus: "notEvaluated",
    fullCaseReason: "compose, MIME derivation and serialize are not implemented",
  });
}
