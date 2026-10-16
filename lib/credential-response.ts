import type { PageInfo } from "@/lib/types/platform";

export interface LegacyCredential {
  id: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  status: "needsReplacement" | "archived";
}
export interface CredentialPage<T> {
  items: T[];
  pageInfo: PageInfo;
}
export interface CredentialAttempt {
  status: "succeeded" | "failed" | "unknown";
  code: string;
}
export const invalidCredential = () =>
  new Error(
    "Credential response could not be verified. Refresh current access."
  );
export const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
export const text = (value: unknown, max = 128): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= max &&
  !/[\u0000-\u001f\u007f]/.test(value);
export const revision = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
export const date = (value: unknown): value is string =>
  text(value, 64) && Number.isFinite(Date.parse(value));
export function keys(value: Record<string, unknown>, allowed: string[]) {
  if (Object.keys(value).some(key => !allowed.includes(key)))
    throw invalidCredential();
}
export function legacyCredential(
  value: unknown,
  expectedId?: string
): LegacyCredential {
  if (
    !record(value) ||
    !text(value.id) ||
    (expectedId && value.id !== expectedId) ||
    !revision(value.revision) ||
    !date(value.createdAt) ||
    !date(value.updatedAt) ||
    !["needsReplacement", "archived"].includes(value.status as string)
  )
    throw invalidCredential();
  keys(value, ["id", "revision", "createdAt", "updatedAt", "status"]);
  return {
    id: value.id,
    revision: value.revision,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    status: value.status as LegacyCredential["status"],
  };
}
export function credentialPage<T extends { id: string }>(
  value: unknown,
  field: "registries" | "channels",
  parse: (row: unknown) => T
): CredentialPage<T> {
  if (
    !record(value) ||
    !Array.isArray(value[field]) ||
    value[field].length > 50 ||
    !record(value.pageInfo) ||
    typeof value.pageInfo.hasMore !== "boolean" ||
    (value.pageInfo.nextCursor !== null &&
      !text(value.pageInfo.nextCursor, 4096)) ||
    (value.pageInfo.hasMore
      ? !value.pageInfo.nextCursor
      : value.pageInfo.nextCursor !== null)
  )
    throw invalidCredential();
  keys(value, [field, "pageInfo"]);
  keys(value.pageInfo, ["hasMore", "nextCursor"]);
  const items = value[field].map(parse);
  if (new Set(items.map(item => item.id)).size !== items.length)
    throw invalidCredential();
  return {
    items,
    pageInfo: {
      hasMore: value.pageInfo.hasMore,
      nextCursor: value.pageInfo.nextCursor as string | null,
    },
  };
}
export function credentialAttempt(value: unknown): CredentialAttempt {
  if (
    !record(value) ||
    !["succeeded", "failed", "unknown"].includes(value.status as string) ||
    typeof value.code !== "string" ||
    value.code !== `credential_attempt_${value.status}`
  )
    throw invalidCredential();
  keys(value, ["status", "code"]);
  return {
    status: value.status as CredentialAttempt["status"],
    code: value.code,
  };
}
