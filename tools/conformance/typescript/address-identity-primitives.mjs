/**
 * Primitive-phase adapter for the address and identity kernel.
 *
 * The authored cases remain whole-message `serialize` cases. This adapter does not relabel them as
 * conforming: it exercises only the address/identity prerequisite now implemented and always
 * reports the complete case as `notEvaluated`. Full conformance still requires compose + serialize.
 */

import {
  cidUrl,
  contentId,
  mailbox,
  parseMailbox,
} from "../../../packages/message/dist/esm/index.js";
import { normalizeAddrSpec } from "../../../packages/message/dist/esm/internal/address-parser.js";
import { toCorpusSymbols } from "./capability-map.mjs";

export const ADDRESS_IDENTITY_PRIMITIVE_CASE_IDS = Object.freeze([
  "addr.01", "addr.02", "addr.03", "addr.04", "addr.05", "addr.06",
  "inj.01", "uni.05", "uni.06", "eai.01", "eai.02", "eai.03",
  "cid.01", "cid.02",
]);

function caught(operation) {
  try {
    return { outcome: "success", value: operation() };
  } catch (error) {
    return {
      outcome: "error",
      errorCode: typeof error === "object" && error !== null && "code" in error
        ? error.code
        : undefined,
    };
  }
}

function constructedRecipient(testCase) {
  const recipient = testCase.input.to?.[0];
  if (recipient === undefined || typeof recipient.address !== "string") {
    throw new Error(`${testCase.id}: expected one constructed recipient`);
  }
  return mailbox(recipient.address, recipient.name);
}

function rawRecipient(testCase) {
  const recipient = testCase.input.to?.[0];
  if (recipient === undefined || typeof recipient.raw !== "string") {
    throw new Error(`${testCase.id}: expected one raw recipient`);
  }
  return recipient.raw;
}

function requirementEvidence(testCase) {
  const recipients = testCase.input.to ?? [];
  const normalized = recipients.map((recipient) => {
    const value = typeof recipient.address === "string"
      ? recipient.address
      : parseMailbox(recipient.raw).address;
    return normalizeAddrSpec(value);
  });
  const requirements = normalized.some((address) => address.requiresSmtpUtf8)
    ? ["smtpUtf8"]
    : [];
  return {
    outcome: "success",
    requires: toCorpusSymbols(requirements),
    addresses: normalized.map((address) => ({
      address: address.address,
      aLabelDomain: address.domain.aLabel,
      requiresSmtpUtf8: address.requiresSmtpUtf8,
    })),
  };
}

function contentIdEvidence(testCase) {
  const inline = testCase.input.inline?.[0];
  if (inline === undefined || typeof inline.cid !== "string") {
    throw new Error(`${testCase.id}: expected one inline Content-ID`);
  }
  const id = contentId(inline.cid);
  return { outcome: "success", contentId: id, cidUrl: cidUrl(id) };
}

/** Exercise only the primitive phase of one applicable authored case. */
export function exerciseAddressIdentityPrimitive(testCase) {
  if (!ADDRESS_IDENTITY_PRIMITIVE_CASE_IDS.includes(testCase.id)) {
    throw new Error(`${testCase.id}: no address/identity primitive adapter`);
  }

  let evidence;
  switch (testCase.id) {
    case "addr.01":
      evidence = caught(() => parseMailbox(rawRecipient(testCase)));
      break;
    case "addr.02":
    case "inj.01":
      evidence = caught(() => constructedRecipient(testCase));
      break;
    case "addr.03":
    case "addr.06":
      evidence = caught(() => parseMailbox(rawRecipient(testCase)));
      break;
    case "addr.04":
    case "addr.05":
      evidence = caught(() =>
        normalizeAddrSpec(rawRecipient(testCase), { allowQuotedLocalPart: true }),
      );
      break;
    case "uni.05":
    case "uni.06":
    case "eai.01":
    case "eai.02":
    case "eai.03":
      evidence = requirementEvidence(testCase);
      break;
    case "cid.01":
    case "cid.02":
      evidence = contentIdEvidence(testCase);
      break;
    default:
      throw new Error(`${testCase.id}: unreachable primitive adapter branch`);
  }

  return Object.freeze({
    caseId: testCase.id,
    authoredOperation: testCase.operation,
    phase: "addressIdentityPrimitive",
    primitive: Object.freeze(evidence),
    fullCaseStatus: "notEvaluated",
    fullCaseReason: "compose and serialize are not implemented",
  });
}
