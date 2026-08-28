import type {
  MarketplaceDataSourcePackage,
  MarketplaceProductContent
} from "#shared/marketplace";

const FORBIDDEN_BINDING_KEYS = new Set([
  "projectId",
  "resourceId",
  "resourceType",
  "projectBinding",
  "projectBindings"
]);

const CREDENTIAL_KEY = /(credential|secret|password|token|api[_-]?key|private[_-]?key)/i;

export function marketplaceDataSourcePackageIssues(
  packaged: MarketplaceDataSourcePackage
): string[] {
  const issues: string[] = [];
  const dataSourceId = textValue(packaged.dataSourceId);
  const sourceTypeId = textValue(packaged.sourceTypeId);
  const objectRef = textValue(packaged.objectRef);
  const name = textValue(packaged.name);
  if (!dataSourceId) issues.push("dataSourceId is required");
  else if (dataSourceId.length > 256) issues.push("dataSourceId must be at most 256 characters");
  if (!sourceTypeId) issues.push("sourceTypeId is required");
  if (!objectRef) issues.push("objectRef is required");
  if (!name) issues.push("name is required");
  if (packaged.childCount !== undefined
    && (!Number.isInteger(packaged.childCount) || packaged.childCount < 0)) {
    issues.push("childCount must be a non-negative integer");
  }
  if (packaged.metadata !== undefined) {
    if (!isStringRecord(packaged.metadata)) {
      issues.push("metadata must contain only string values");
    } else if (Object.keys(packaged.metadata).some((key) => CREDENTIAL_KEY.test(key))) {
      issues.push("metadata cannot contain credential or secret fields");
    }
  }

  const candidate = packaged as unknown as Record<string, unknown>;
  for (const key of Object.keys(candidate)) {
    if (FORBIDDEN_BINDING_KEYS.has(key)) {
      issues.push(`field '${key}' is a project binding and is not portable`);
    }
    if (CREDENTIAL_KEY.test(key)) {
      issues.push(`field '${key}' is a credential or secret and is not portable`);
    }
  }
  return Array.from(new Set(issues));
}

export function marketplaceDataSourcePackages(
  content: MarketplaceProductContent
): MarketplaceDataSourcePackage[] {
  return content.dataSourcePackages ?? [];
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return Boolean(value)
    && typeof value === "object"
    && !Array.isArray(value)
    && Object.values(value as Record<string, unknown>).every((item) => typeof item === "string");
}
