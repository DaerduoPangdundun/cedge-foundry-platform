/** Shared limits for stored application modules and their source request envelope. */
export const FREE_APPLICATION_SOURCE_LIMITS = Object.freeze({
  maxFiles: 256,
  maxBytes: 4 * 1024 * 1024,
  maxFileBytes: 2 * 1024 * 1024,
  maxRequestBytes: 5 * 1024 * 1024,
  maxPathLength: 256
} as const);

export type FreeApplicationSourceLimits = typeof FREE_APPLICATION_SOURCE_LIMITS;
