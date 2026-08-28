export const MAX_MARKETPLACE_PRODUCT_SERIALIZED_BYTES = 32 * 1024 * 1024;

/**
 * Published Marketplace products are stored in the versioned Foundry Config
 * resource. Keep one product release from becoming an unbounded JSONB/TOAST
 * object even though the current catalog projection is metadata-only.
 */
export function marketplaceProductPackageBudgetIssues(product: unknown): string[] {
  let serialized: string;
  try {
    serialized = JSON.stringify(product);
  } catch {
    return ["Marketplace product payload must be JSON serializable."];
  }
  const sizeBytes = Buffer.byteLength(serialized, "utf8");
  return sizeBytes <= MAX_MARKETPLACE_PRODUCT_SERIALIZED_BYTES
    ? []
    : [`Marketplace product payload exceeds the ${MAX_MARKETPLACE_PRODUCT_SERIALIZED_BYTES} byte release limit.`];
}
