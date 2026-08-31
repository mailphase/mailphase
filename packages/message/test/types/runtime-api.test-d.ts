import {
  EmptyMessageError,
  HeaderInjectionError,
  InvalidAddressError,
  InvalidListUnsubscribeError,
  MailphaseError,
  MessageError,
  OrphanedInlineError,
  ReservedHeaderError,
  UnfoldableHeaderError,
  cidUrl,
  contentId,
  envelopeMailbox,
  mailbox,
  parseMailbox,
  parseMailboxList,
} from "../../src/index.js";
import type { ContentId, EnvelopeMailbox, HeaderMailbox } from "../../src/index.js";

const header: HeaderMailbox = mailbox("dana@example.com", "Dana");
const parsed: HeaderMailbox = parseMailbox("Dana <dana@example.com>");
const list: HeaderMailbox[] = parseMailboxList("dana@example.com, sam@example.com");
const envelope: EnvelopeMailbox = envelopeMailbox("dana@example.com");
const cid: ContentId = contentId("logo@example.com");
const randomCid: ContentId = contentId.random();
const url: string = cidUrl(cid);

const hierarchy: Error[] = [
  new MailphaseError("probe", "PROBE_ONLY"),
  new MessageError("probe", "PROBE_ONLY"),
  new InvalidAddressError(),
  new HeaderInjectionError(),
  new ReservedHeaderError("Bcc", "bcc"),
  new OrphanedInlineError(),
  new EmptyMessageError(),
  new InvalidListUnsubscribeError(),
  new UnfoldableHeaderError("Subject", 999),
];

void header;
void parsed;
void list;
void envelope;
void randomCid;
void url;
void hierarchy;

// @ts-expect-error — a parsed header mailbox is not an envelope mailbox.
const unsafeEnvelope: EnvelopeMailbox = header;
void unsafeEnvelope;

// @ts-expect-error — Content-ID branding prevents an arbitrary string substitution.
cidUrl("logo@example.com");

// @ts-expect-error — display names are never part of the envelope constructor contract.
envelopeMailbox({ address: "dana@example.com", name: "Dana" });
