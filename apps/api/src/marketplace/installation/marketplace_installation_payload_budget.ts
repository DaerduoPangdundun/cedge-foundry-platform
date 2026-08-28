import type { MarketplaceInstallation } from "#shared/marketplace";

/**
 * Installation rows are a current-state ledger, not an artifact store. Keep
 * the complete state image bounded so a large resource manifest or a future
 * installer field cannot turn one retry into an unbounded JSONB/TOAST row.
 */
export const MAX_MARKETPLACE_INSTALLATION_PAYLOAD_BYTES = 1024 * 1024;

const IDENTITY_FIELDS = [
  "installationId",
  "productId",
  "version",
  "projectId",
  "status"
] as const;

export function marketplaceInstallationPayloadIssues(
  installation: unknown
): string[] {
  if (!installation || typeof installation !== "object" || Array.isArray(installation)) {
    return ["Marketplace installation payload must be a JSON object."];
  }
  let serialized: string;
  try {
    serialized = JSON.stringify(installation);
  } catch {
    return ["Marketplace installation payload must be JSON serializable."];
  }
  if (Buffer.byteLength(serialized, "utf8") > MAX_MARKETPLACE_INSTALLATION_PAYLOAD_BYTES) {
    return [
      `Marketplace installation payload exceeds the ${MAX_MARKETPLACE_INSTALLATION_PAYLOAD_BYTES} byte current-state limit.`
    ];
  }

  const record = installation as Partial<MarketplaceInstallation>;
  return IDENTITY_FIELDS
    .filter((field) => typeof record[field] !== "string" || !record[field]!.trim())
    .map((field) => `Marketplace installation payload requires identity field '${field}'.`);
}

export function assertMarketplaceInstallationPayload(
  installation: unknown
): asserts installation is MarketplaceInstallation {
  const issues = marketplaceInstallationPayloadIssues(installation);
  if (issues.length) {
    throw new Error(issues.join(" "));
  }
}
