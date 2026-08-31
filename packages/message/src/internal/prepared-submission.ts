import type { HeaderMailbox, MessageId } from "../address.js";
import type { Capability } from "../capability.js";
import type { HeaderValue } from "../content.js";
import type { Envelope } from "../envelope.js";
import type {
  MimeNode,
  PreparedSubmission,
  StructuredProjection,
} from "../serialization.js";
import { envelopeProvenance } from "./envelope-kernel.js";
import { canonicalizeCapabilities } from "./capability-gate.js";

const CONTROL = /[\r\n\0]/u;
const DATE_MUTATORS = new Set<PropertyKey>([
  "setDate", "setFullYear", "setHours", "setMilliseconds", "setMinutes", "setMonth",
  "setSeconds", "setTime", "setUTCDate", "setUTCFullYear", "setUTCHours",
  "setUTCMilliseconds", "setUTCMinutes", "setUTCMonth", "setUTCSeconds", "setYear",
]);

export type PreparedSerializationView = {
  readonly messageId: MessageId;
  readonly projection: "transmitted" | "archival";
  readonly bytes: Uint8Array;
  readonly structure: MimeNode;
  readonly requires: readonly Capability[];
  readonly size?: number;
  readonly signed: boolean;
  readonly structured?: StructuredProjection;
};

export type PreparedOptions = {
  readonly idempotencyKey?: string;
};

export type PreparedSubmissionMetadata = {
  readonly projection: "transmitted";
  readonly structure: MimeNode;
};

const METADATA = new WeakMap<object, PreparedSubmissionMetadata>();

function expectRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError(`${label} must be an object`);
  }
  return value as Record<string, unknown>;
}

function expectString(value: unknown, label: string): string {
  if (typeof value !== "string") throw new TypeError(`${label} must be a string`);
  return value;
}

function cloneMailbox(input: unknown, label: string): HeaderMailbox {
  const value = expectRecord(input, label);
  const address = expectString(value["address"], `${label}.address`);
  const name = value["name"];
  if (name !== undefined && typeof name !== "string") throw new TypeError(`${label}.name must be a string`);
  return Object.freeze({ address: address as HeaderMailbox["address"], ...(name === undefined ? {} : { name }) });
}

function cloneMailboxList(input: unknown, label: string): readonly HeaderMailbox[] {
  if (!Array.isArray(input)) throw new TypeError(`${label} must be an array`);
  return Object.freeze(input.map((mailbox, index) => cloneMailbox(mailbox, `${label}[${index}]`)));
}

function immutableDate(input: Date): Date {
  const epoch = input.getTime();
  if (!Number.isFinite(epoch)) throw new TypeError("Structured header Date must be valid");
  const stored = new Date(epoch);
  const proxy = new Proxy(stored, {
    get(target, property) {
      if (DATE_MUTATORS.has(property)) {
        return (): never => { throw new TypeError("Structured header Date is immutable"); };
      }
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return Object.freeze(proxy);
}

function cloneHeaderValue(input: unknown): HeaderValue {
  if (typeof input === "string" || typeof input === "number") return input;
  if (input instanceof Date) return immutableDate(input);
  if (Array.isArray(input)) {
    if (!input.every((value) => typeof value === "string")) {
      throw new TypeError("Structured header arrays must contain strings or MessageIds");
    }
    return Object.freeze([...input]) as readonly (string | MessageId)[];
  }
  throw new TypeError("Unsupported StructuredProjection header value");
}

function cloneHeaders(input: unknown): Readonly<Record<string, HeaderValue>> {
  const headers = expectRecord(input, "structured.headers");
  return Object.freeze(Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [name, cloneHeaderValue(value)]),
  ) as Record<string, HeaderValue>);
}

function cloneStructure(input: unknown, label = "structure"): MimeNode {
  const value = expectRecord(input, label);
  const contentType = expectString(value["contentType"], `${label}.contentType`);
  const encoding = expectString(value["encoding"], `${label}.encoding`);
  const disposition = value["disposition"];
  if (disposition !== undefined && disposition !== "attachment" && disposition !== "inline") {
    throw new TypeError(`${label}.disposition is invalid`);
  }
  const cid = value["cid"];
  if (cid !== undefined && typeof cid !== "string") throw new TypeError(`${label}.cid must be a string`);
  const filename = value["filename"];
  if (filename !== undefined && typeof filename !== "string") throw new TypeError(`${label}.filename must be a string`);
  const children = value["children"];
  if (children !== undefined && !Array.isArray(children)) throw new TypeError(`${label}.children must be an array`);
  return Object.freeze({
    contentType,
    ...(disposition === undefined ? {} : { disposition }),
    ...(cid === undefined ? {} : { cid: cid as NonNullable<MimeNode["cid"]> }),
    ...(filename === undefined ? {} : { filename }),
    encoding,
    ...(children === undefined ? {} : {
      children: Object.freeze(children.map((child, index) => cloneStructure(child, `${label}.children[${index}]`))),
    }),
  });
}

function cloneStructured(input: StructuredProjection): StructuredProjection {
  const value = expectRecord(input, "structured projection");
  const attachments = value["attachments"];
  if (!Array.isArray(attachments)) throw new TypeError("structured.attachments must be an array");
  const clonedAttachments = Object.freeze(attachments.map((attachment, index) => {
    const item = expectRecord(attachment, `structured.attachments[${index}]`);
    const filename = item["filename"];
    if (filename !== undefined && typeof filename !== "string") {
      throw new TypeError(`structured.attachments[${index}].filename must be a string`);
    }
    const contentId = item["contentId"];
    if (contentId !== undefined && typeof contentId !== "string") {
      throw new TypeError(`structured.attachments[${index}].contentId must be a string`);
    }
    const disposition = item["disposition"];
    if (disposition !== "attachment" && disposition !== "inline") {
      throw new TypeError(`structured.attachments[${index}].disposition is invalid`);
    }
    return Object.freeze({
      ...(filename === undefined ? {} : { filename }),
      mediaType: expectString(item["mediaType"], `structured.attachments[${index}].mediaType`),
      contentBase64: expectString(item["contentBase64"], `structured.attachments[${index}].contentBase64`),
      ...(contentId === undefined ? {} : { contentId: contentId as NonNullable<StructuredProjection["attachments"][number]["contentId"]> }),
      disposition,
    });
  }));
  const subject = value["subject"] === undefined
    ? undefined
    : expectString(value["subject"], "structured.subject");
  const text = value["text"] === undefined
    ? undefined
    : expectString(value["text"], "structured.text");
  const html = value["html"] === undefined
    ? undefined
    : expectString(value["html"], "structured.html");
  return Object.freeze({
    from: cloneMailbox(value["from"], "structured.from"),
    to: cloneMailboxList(value["to"], "structured.to"),
    cc: cloneMailboxList(value["cc"], "structured.cc"),
    bcc: cloneMailboxList(value["bcc"], "structured.bcc"),
    ...(subject === undefined ? {} : { subject }),
    ...(text === undefined ? {} : { text }),
    ...(html === undefined ? {} : { html }),
    headers: cloneHeaders(value["headers"]),
    attachments: clonedAttachments,
  });
}

function validatedIdempotencyKey(options: PreparedOptions | undefined): string | undefined {
  const key = options?.idempotencyKey;
  if (key === undefined) return undefined;
  if (typeof key !== "string") throw new TypeError("idempotencyKey must be a string");
  if (CONTROL.test(key)) throw new TypeError("idempotencyKey contains CR, LF, or NUL");
  return key;
}

/**
 * Own already-produced transmitted bytes without accepting a Message or doing any serialization.
 * This is the sole implementation intended for the future public prepared() adapter.
 */
export function createPreparedSubmission(
  serialization: PreparedSerializationView,
  envelope: Envelope,
  options?: PreparedOptions,
): PreparedSubmission {
  if (typeof serialization !== "object" || serialization === null) {
    throw new TypeError("Prepared serialization view must be an object");
  }
  // Projection identity is the authority. Refuse before touching bytes, structure, or envelope.
  if (serialization.projection !== "transmitted") {
    throw new TypeError("Only a transmitted serialization can become a PreparedSubmission");
  }
  if (!(serialization.bytes instanceof Uint8Array)) throw new TypeError("serialization.bytes must be Uint8Array");
  if (typeof serialization.messageId !== "string") throw new TypeError("serialization.messageId must be a MessageId");
  if (typeof serialization.signed !== "boolean") throw new TypeError("serialization.signed must be boolean");
  if (serialization.size !== undefined && (
    !Number.isInteger(serialization.size) || serialization.size < 0 || serialization.size !== serialization.bytes.byteLength
  )) {
    throw new TypeError("serialization.size must equal the canonical byte length");
  }

  const provenance = envelopeProvenance(envelope);
  if (provenance === undefined) throw new TypeError("Envelope was not constructed by the Mailphase runtime");
  const canonicalBytes = serialization.bytes.slice();
  const structure = cloneStructure(serialization.structure);
  const structured = serialization.structured === undefined ? undefined : cloneStructured(serialization.structured);
  const idempotencyKey = validatedIdempotencyKey(options);
  const requires = canonicalizeCapabilities([
    ...serialization.requires,
    ...envelope.requires,
    ...(serialization.signed ? ["rawMime" as const] : []),
    ...(provenance === "derived" ? [] : ["customEnvelope" as const]),
    ...(idempotencyKey === undefined ? [] : ["idempotencyKeys" as const]),
  ]);

  const submission: PreparedSubmission = Object.freeze({
    messageId: serialization.messageId,
    envelope,
    requires,
    bytes: async (): Promise<Uint8Array> => canonicalBytes.slice(),
    stream: (): ReadableStream<Uint8Array> => new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(canonicalBytes.slice());
        controller.close();
      },
    }),
    size: canonicalBytes.byteLength,
    signed: serialization.signed,
    ...(structured === undefined ? {} : { structured }),
    ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
  });
  METADATA.set(submission, Object.freeze({ projection: "transmitted", structure }));
  return submission;
}

/** Internal reporting hook; never exposes canonical bytes or mutable handles. */
export function preparedSubmissionMetadata(
  submission: PreparedSubmission,
): PreparedSubmissionMetadata | undefined {
  return METADATA.get(submission);
}
