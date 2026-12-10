import type { PlatformObjectSetAccessRequest } from "#shared/objects";

const VERIFIED_OBJECT_ACCESS = Symbol("platform.verifiedObjectAccess");

/** In-process proof produced by authenticated server adapters; JSON cannot supply this symbol. */
export function bindVerifiedPlatformObjectAccess<T extends object>(value: T, access: PlatformObjectSetAccessRequest | undefined): T {
  if (access) Object.defineProperty(value, VERIFIED_OBJECT_ACCESS, {
    configurable: false, enumerable: true, value: access, writable: false
  });
  return value;
}

export function verifiedPlatformObjectAccess(value: unknown): PlatformObjectSetAccessRequest | undefined {
  return value && typeof value === "object"
    ? (value as { [VERIFIED_OBJECT_ACCESS]?: PlatformObjectSetAccessRequest })[VERIFIED_OBJECT_ACCESS]
    : undefined;
}
