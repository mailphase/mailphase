import type { ContentId } from "./address.js";

const FORBIDDEN_CONTROL = /[\r\n\0]/;
const FORBIDDEN_REPRESENTATION = /[<>]/;
const FORBIDDEN_TOKEN_SPACE = /\s/u;

function createContentId(token: string): ContentId {
  if (
    token.length === 0 ||
    FORBIDDEN_CONTROL.test(token) ||
    FORBIDDEN_REPRESENTATION.test(token) ||
    FORBIDDEN_TOKEN_SPACE.test(token) ||
    token.toLowerCase().startsWith("cid:")
  ) {
    // The frozen hierarchy does not yet assign a machine code to invalid Content-ID input.
    // A TypeError avoids inventing a compatibility-sensitive Mailphase code without authority.
    throw new TypeError("Content-ID must be a non-empty bare token");
  }
  return token as ContentId;
}

function randomContentId(): ContentId {
  const webCrypto = globalThis.crypto;
  if (webCrypto === undefined) {
    throw new TypeError("Web Crypto randomness is unavailable in this runtime");
  }
  const bytes = new Uint8Array(24);
  webCrypto.getRandomValues(bytes);
  let token = "";
  for (const byte of bytes) token += byte.toString(16).padStart(2, "0");
  return createContentId(`${token}@mailphase.local`);
}

/** Create a bare Content-ID token. Brackets belong to the future header writer. */
export const contentId: {
  (token: string): ContentId;
  random(): ContentId;
} = Object.freeze(Object.assign(createContentId, { random: randomContentId }));

/** Create an RFC 2392 `cid:` URL, escaping URL-significant token characters but retaining `@`. */
export function cidUrl(id: ContentId): string {
  const encoded = encodeURIComponent(id)
    .replace(/[!'()*]/g, (character) =>
      `%${character.codePointAt(0)?.toString(16).toUpperCase().padStart(2, "0")}`,
    )
    .replace(/%40/gi, "@");
  return `cid:${encoded}`;
}
