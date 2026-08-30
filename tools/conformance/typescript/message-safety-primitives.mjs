/**
 * Primitive-phase adapter for the context-independent message safety kernel.
 *
 * Corpus fixtures are represented as inert byte sources because this phase validates descriptors
 * but intentionally performs no file I/O. Every observation keeps the authored serialize case at
 * `notEvaluated`; compose, MIME derivation and byte serialization remain absent.
 */

import { validateMessageInputKernel } from "../../../packages/message/dist/esm/internal/message-kernel.js";

export const MESSAGE_SAFETY_PRIMITIVE_CASE_IDS = Object.freeze([
  "bcc.05", "mime.12", "cid.03", "cid.04",
  "inj.02", "inj.03", "inj.04", "inj.05",
]);

function inertSource(source) {
  if (source === undefined) return undefined;
  if (typeof source === "object" && source !== null && "fixture" in source) {
    return { bytes: new Uint8Array() };
  }
  return source;
}

function adaptInput(input) {
  return {
    ...input,
    ...(input.attachments === undefined ? {} : {
      attachments: input.attachments.map((attachment) => ({
        ...attachment,
        source: inertSource(attachment.source),
      })),
    }),
    ...(input.inline === undefined ? {} : {
      inline: input.inline.map((resource) => ({
        ...resource,
        source: inertSource(resource.source),
      })),
    }),
  };
}

function evaluate(input) {
  try {
    const normalized = validateMessageInputKernel(adaptInput(input));
    return Object.freeze({
      outcome: "success",
      warnings: Object.freeze(normalized.warnings.map(({ code }) => code)),
    });
  } catch (error) {
    return Object.freeze({
      outcome: "error",
      errorCode: typeof error === "object" && error !== null && "code" in error
        ? error.code
        : undefined,
    });
  }
}

export function exerciseMessageSafetyPrimitive(testCase) {
  if (!MESSAGE_SAFETY_PRIMITIVE_CASE_IDS.includes(testCase.id)) {
    throw new Error(`${testCase.id}: no message-safety primitive adapter`);
  }

  return Object.freeze({
    caseId: testCase.id,
    authoredOperation: testCase.operation,
    phase: "messageSafetyPrimitive",
    primitive: evaluate(testCase.input),
    fullCaseStatus: "notEvaluated",
    fullCaseReason: "compose and serialize are not implemented",
  });
}
