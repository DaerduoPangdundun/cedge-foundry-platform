import { isDeepStrictEqual } from "node:util";
import type { PlatformObjectSetPrincipal } from "#shared/objects";

/** A fresh identity can reduce a presented credential, never widen any security dimension. */
export function intersectPlatformPrincipal(current: PlatformObjectSetPrincipal, credential: PlatformObjectSetPrincipal) {
  if (!current.id || current.id !== credential.id) throw new TypeError("Principal identities do not match.");
  const intersection = (actual: string[] = [], ceiling: string[] = []) => [...new Set(ceiling.filter(value => actual.includes(value)))].sort();
  return { ...credential, permissions: intersection(current.permissions, credential.permissions), groups: intersection(current.groups, credential.groups),
    roles: intersection(current.roles, credential.roles), markingIds: intersection(current.markingIds, credential.markingIds),
    organizationIds: intersection(current.organizationIds, credential.organizationIds), classificationIds: intersection(current.classificationIds, credential.classificationIds),
    attributes: Object.fromEntries(Object.entries(credential.attributes ?? {}).filter(([key, value]) =>
      Object.hasOwn(current.attributes ?? {}, key) && isDeepStrictEqual(value, current.attributes?.[key])).map(([key, value]) => [key, structuredClone(value)])) };
}
