/**
 * Primitive-phase adapter for the Milestone 4B MIME assembly kernel.
 *
 * It evaluates tree derivation and MIME entity fragments independently. It never calls compose or
 * serialize and therefore never reports a full authored serialization case as evaluated.
 */

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  assembleMime,
  deriveMimeTree,
  serializeCalendarLeaf,
} from "../../../packages/message/dist/esm/internal/mime-assembly.js";
import {
  normalizeAttachment,
  normalizeCalendarPart,
  normalizeInlineResource,
} from "../../../packages/message/dist/esm/internal/content-validation.js";
import { toCorpusSymbols } from "./capability-map.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const CORPUS_ROOT = resolve(here, "..", "..", "..", "conformance", "v1");

export const MIME_PRIMITIVE_CASE_IDS = Object.freeze([
  "mime.01", "mime.02", "mime.03", "mime.04", "mime.05", "mime.06",
  "mime.07", "mime.08", "mime.09", "mime.10", "mime.11", "mime.12",
  "cid.01", "cid.02",
  "bnd.01", "bnd.02",
]);

function source(input) {
  if (typeof input?.fixture === "string") {
    return { bytes: readFileSync(join(CORPUS_ROOT, input.fixture)) };
  }
  if (typeof input?.text === "string") return { text: input.text };
  if (Array.isArray(input?.bytes)) return { bytes: Uint8Array.from(input.bytes) };
  throw new Error("MIME primitive adapter supports only authored in-memory fixture/text sources");
}

function normalizedInput(testCase) {
  const input = testCase.input;
  const counter = { value: 0 };
  return {
    ...(input.text === undefined ? {} : { text: input.text }),
    ...(input.html === undefined ? {} : { html: input.html }),
    ...(input.calendar === undefined ? {} : { calendar: normalizeCalendarPart(input.calendar) }),
    inline: Object.freeze((input.inline ?? []).map((resource) => normalizeInlineResource({
      ...resource,
      source: source(resource.source),
    }))),
    attachments: Object.freeze((input.attachments ?? []).map((attachment) => normalizeAttachment({
      ...attachment,
      source: source(attachment.source),
    }))),
    transferEncoding: testCase.context?.transferEncoding === "preferEightBit"
      ? "preferEightBit"
      : "sevenBitSafe",
    boundaryProvider: Object.freeze({
      newBoundary: () => `--mp-b${counter.value++}`,
    }),
  };
}

function errorObservation(error) {
  return Object.freeze({
    status: "evaluated",
    outcome: "error",
    errorCode: typeof error === "object" && error !== null && "code" in error
      ? error.code
      : undefined,
  });
}

function byteObservation(result) {
  return Object.freeze({
    status: "evaluated",
    outcome: "success",
    byteLength: result.bytes.byteLength,
    bytesBase64: Buffer.from(result.bytes).toString("base64"),
    structure: result.structure,
    requires: toCorpusSymbols(result.requires),
    size: result.size,
  });
}

export function exerciseMimePrimitive(testCase) {
  if (!MIME_PRIMITIVE_CASE_IDS.includes(testCase.id)) {
    throw new Error(`${testCase.id}: no MIME primitive adapter`);
  }

  const input = normalizedInput(testCase);
  let treeDerivation;
  let partSerialization;
  let calendarLeaf;
  try {
    const derived = deriveMimeTree(input);
    if (derived.status === "blocked") {
      treeDerivation = Object.freeze({
        status: "blocked",
        blocker: derived.blocker.kind,
        authority: derived.blocker.authority,
      });
    } else {
      treeDerivation = Object.freeze({
        status: "evaluated",
        outcome: "success",
        shape: derived.shape,
      });
    }
  } catch (error) {
    treeDerivation = errorObservation(error);
  }

  if (input.calendar !== undefined) {
    calendarLeaf = byteObservation(serializeCalendarLeaf(input.calendar, input.transferEncoding));
    partSerialization = Object.freeze({
      status: "notEvaluated",
      reason: "calendarTreeBlocked",
      authority: "CONTRADICTION-005",
    });
  } else if (treeDerivation.outcome === "error") {
    partSerialization = Object.freeze({
      status: "evaluated",
      outcome: "error",
      errorCode: treeDerivation.errorCode,
    });
  } else {
    try {
      const assembled = assembleMime(input);
      if (assembled.status === "blocked") {
        partSerialization = Object.freeze({
          status: "notEvaluated",
          reason: assembled.blocker.kind === "mediaTypeAuthorityGap" ? "authorityGap" : assembled.blocker.kind,
          ...(assembled.blocker.authority === undefined ? {} : { authority: assembled.blocker.authority }),
        });
      } else {
        partSerialization = byteObservation(assembled);
      }
    } catch (error) {
      partSerialization = errorObservation(error);
    }
  }

  return Object.freeze({
    caseId: testCase.id,
    authoredOperation: testCase.operation,
    phase: "mimePrimitive",
    treeDerivation,
    partSerialization,
    ...(calendarLeaf === undefined ? {} : { calendarLeaf }),
    fullMessageSerialization: Object.freeze({
      status: "notEvaluated",
      reason: "compose, Message, whole-message headers and public serialize are not implemented",
    }),
  });
}
