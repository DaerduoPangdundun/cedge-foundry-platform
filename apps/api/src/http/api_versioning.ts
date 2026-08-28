export const PLATFORM_API_VERSION = "v1" as const;
export const PLATFORM_API_EXTERNAL_PREFIX = `/api/${PLATFORM_API_VERSION}` as const;

const UNVERSIONED_OPERATIONAL_PATHS = new Set([
  "/api/health",
  "/api/ready"
]);

export type PlatformApiUrlResolution =
  | { kind: "operational"; internalUrl: URL }
  | { kind: "versioned"; internalUrl: URL };

/**
 * Resolves the public, versioned HTTP surface to the stable internal router.
 * Legacy business paths deliberately return null: there is no compatibility
 * alias that can hide which contract a caller is using.
 */
export function resolvePlatformApiUrl(requestUrl: URL): PlatformApiUrlResolution | null {
  if (UNVERSIONED_OPERATIONAL_PATHS.has(requestUrl.pathname)) {
    return { kind: "operational", internalUrl: new URL(requestUrl) };
  }
  if (requestUrl.pathname !== PLATFORM_API_EXTERNAL_PREFIX
    && !requestUrl.pathname.startsWith(`${PLATFORM_API_EXTERNAL_PREFIX}/`)) {
    return null;
  }
  const internalUrl = new URL(requestUrl);
  internalUrl.pathname = `/api${requestUrl.pathname.slice(PLATFORM_API_EXTERNAL_PREFIX.length)}`;
  return { kind: "versioned", internalUrl };
}

export function platformApiVersionRequiredResponse(): {
  error: string;
  code: "API_VERSION_REQUIRED";
  canonicalPrefix: typeof PLATFORM_API_EXTERNAL_PREFIX;
} {
  return {
    error: `business API paths must use ${PLATFORM_API_EXTERNAL_PREFIX}`,
    code: "API_VERSION_REQUIRED",
    canonicalPrefix: PLATFORM_API_EXTERNAL_PREFIX
  };
}
