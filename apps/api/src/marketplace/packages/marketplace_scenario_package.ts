import type {
  MarketplaceProductContent,
  MarketplaceScenarioPackage
} from "#shared/marketplace";

const SENSITIVE_KEY_RE = /(secret|password|token|credential|api[_-]?key|private[_-]?key|access[_-]?key)/iu;
const BINDING_KEY_RE = /^(project|resource|organization|space|saved[_-]?object[_-]?set|object[_-]?set|project[_-]?binding)/iu;

export function marketplaceScenarioPackageIssues(
  packaged: MarketplaceScenarioPackage
): string[] {
  const issues: string[] = [];
  const scenarioId = stringValue(packaged?.scenarioId);
  const name = stringValue(packaged?.name);
  const profile = stringValue(packaged?.profile);
  if (!scenarioId) issues.push("scenarioId is required");
  if (!name) issues.push("name is required");
  if (!profile) issues.push("profile is required");
  if (!Array.isArray(packaged?.allowedActionTypeIds)) {
    issues.push("allowedActionTypeIds must be an array");
  } else if (packaged.allowedActionTypeIds.some((id) => !stringValue(id))) {
    issues.push("allowedActionTypeIds must contain non-empty strings");
  }
  if (!isRecord(packaged?.parameters)) {
    issues.push("parameters must be an object");
  } else {
    for (const key of Object.keys(packaged.parameters)) {
      if (SENSITIVE_KEY_RE.test(key)) {
        issues.push(`parameters cannot contain credential-like key '${key}'`);
      }
      if (BINDING_KEY_RE.test(key) || key === "__marketplace") {
        issues.push(`parameters cannot contain project or runtime binding key '${key}'`);
      }
    }
    validateNestedRecord(packaged.parameters, "parameters", issues, new Set());
  }
  if (packaged?.ontologyVersion !== undefined && !stringValue(packaged.ontologyVersion)) {
    issues.push("ontologyVersion must be a non-empty string when provided");
  }
  if (packaged?.rulePackId !== undefined && !stringValue(packaged.rulePackId)) {
    issues.push("rulePackId must be a non-empty string when provided");
  }
  const candidate = packaged as unknown as Record<string, unknown>;
  for (const key of Object.keys(candidate)) {
    if (BINDING_KEY_RE.test(key)) {
      issues.push(`field '${key}' is a project or runtime binding and is not portable`);
    }
    if (SENSITIVE_KEY_RE.test(key)) {
      issues.push(`field '${key}' is credential-like and is not portable`);
    }
  }
  return [...new Set(issues)];
}

export function marketplaceScenarioPackages(
  content: MarketplaceProductContent
): MarketplaceScenarioPackage[] {
  return content.scenarioPackages ?? [];
}

function validateNestedRecord(
  value: Record<string, unknown>,
  path: string,
  issues: string[],
  seen: Set<object>
): void {
  if (seen.has(value)) {
    issues.push(`${path} cannot contain cyclic data`);
    return;
  }
  seen.add(value);
  for (const [key, nested] of Object.entries(value)) {
    if (SENSITIVE_KEY_RE.test(key)) {
      issues.push(`${path}.${key} cannot contain credential-like data`);
    }
    if (BINDING_KEY_RE.test(key) || key === "__marketplace") {
      issues.push(`${path}.${key} cannot contain project or runtime binding data`);
    }
    if (isRecord(nested)) {
      validateNestedRecord(nested, `${path}.${key}`, issues, seen);
    } else if (Array.isArray(nested)) {
      for (const [index, item] of nested.entries()) {
        if (isRecord(item)) validateNestedRecord(item, `${path}.${key}[${index}]`, issues, seen);
      }
    }
  }
  seen.delete(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
