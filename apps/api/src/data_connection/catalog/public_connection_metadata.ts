const LOCAL_ENDPOINT_PATTERN = /\b(?:localhost|127\.0\.0\.1|\[?::1\]?)\b/i;
const WINDOWS_PATH_PATTERN = /^[a-z]:[\\/]/i;

export const CONFIGURED_AT_RUNTIME_LABEL = "Configured at runtime";
export const MANAGED_SAMPLE_DATASET_LABEL = "Managed sample dataset";
export const CONFIGURED_BUCKET_SCOPE_LABEL = "Configured bucket scope";
export const CONFIGURED_PREFIX_SCOPE_LABEL = "Configured prefix scope";

export function isLocalRuntimeMetadata(value: string | undefined): boolean {
  const text = value?.trim() ?? "";
  return LOCAL_ENDPOINT_PATTERN.test(text)
    || WINDOWS_PATH_PATTERN.test(text)
    || text.includes("foundry_seed")
    || text.includes("foundry-platform-demo");
}

export function publicRuntimeEndpoint(value: string | undefined, fallback = CONFIGURED_AT_RUNTIME_LABEL): string | undefined {
  if (!value) return undefined;
  return isLocalRuntimeMetadata(value) ? fallback : value;
}

export function publicSampleEndpoint(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return MANAGED_SAMPLE_DATASET_LABEL;
}

export function publicBucketScope(value: string): string {
  return isLocalRuntimeMetadata(value) ? CONFIGURED_BUCKET_SCOPE_LABEL : `Bucket scope: ${value}`;
}

export function publicPrefixScope(value: string): string {
  return isLocalRuntimeMetadata(value) ? CONFIGURED_PREFIX_SCOPE_LABEL : `Prefix scope: ${value || "(bucket root)"}`;
}
