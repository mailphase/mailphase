import type { ListHeaders } from "../content.js";
import { InvalidListUnsubscribeError } from "../errors.js";
import { assertExactKeys, assertHeaderSafe, expectRecord } from "./safety.js";

export type NormalizedListHeaders = ListHeaders;

export function isHttpsUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

function optionalSafeString(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new TypeError(`${field} must be a string`);
  assertHeaderSafe(value, field);
  return value;
}

export function normalizeListHeaders(input: unknown): NormalizedListHeaders | undefined {
  if (input === undefined) return undefined;
  const list = expectRecord(input, "list");
  assertExactKeys(list, ["unsubscribe", "id", "help", "subscribe", "post", "owner", "archive"], "list");

  let unsubscribe: ListHeaders["unsubscribe"];
  if (list["unsubscribe"] !== undefined) {
    const value = expectRecord(list["unsubscribe"], "list.unsubscribe");
    assertExactKeys(value, ["url", "mailto", "oneClick"], "list.unsubscribe");
    const url = optionalSafeString(value["url"], "list.unsubscribe.url");
    const mailto = optionalSafeString(value["mailto"], "list.unsubscribe.mailto");
    if (value["oneClick"] !== undefined && typeof value["oneClick"] !== "boolean") {
      throw new TypeError("list.unsubscribe.oneClick must be a boolean");
    }
    if (value["oneClick"] === true && (url === undefined || !isHttpsUrl(url))) {
      throw new InvalidListUnsubscribeError();
    }
    unsubscribe = Object.freeze({
      ...(url === undefined ? {} : { url }),
      ...(mailto === undefined ? {} : { mailto }),
      ...(value["oneClick"] === undefined ? {} : { oneClick: value["oneClick"] }),
    });
  }

  const id = optionalSafeString(list["id"], "list.id");
  const help = optionalSafeString(list["help"], "list.help");
  const subscribe = optionalSafeString(list["subscribe"], "list.subscribe");
  const owner = optionalSafeString(list["owner"], "list.owner");
  const archive = optionalSafeString(list["archive"], "list.archive");
  let post: string | false | undefined;
  if (list["post"] === false) post = false;
  else post = optionalSafeString(list["post"], "list.post");

  return Object.freeze({
    ...(unsubscribe === undefined ? {} : { unsubscribe }),
    ...(id === undefined ? {} : { id }),
    ...(help === undefined ? {} : { help }),
    ...(subscribe === undefined ? {} : { subscribe }),
    ...(post === undefined ? {} : { post }),
    ...(owner === undefined ? {} : { owner }),
    ...(archive === undefined ? {} : { archive }),
  });
}
