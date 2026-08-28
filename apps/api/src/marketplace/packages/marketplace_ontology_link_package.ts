import type {
  MarketplaceOntologyLinkPackage,
  MarketplaceProductContent
} from "#shared/marketplace";

export function marketplaceOntologyLinkPackages(
  content: MarketplaceProductContent
): MarketplaceOntologyLinkPackage[] {
  return Array.isArray(content.ontologyLinks) ? content.ontologyLinks : [];
}

export function marketplaceOntologyLinkPackageIssues(
  packaged: MarketplaceOntologyLinkPackage
): string[] {
  const definition = recordValue((packaged as unknown as Record<string, unknown>).definition);
  if (!definition) return ["definition is required"];
  const issues: string[] = [];
  for (const field of ["id", "from", "to"] as const) {
    if (!stringValue(definition[field])) issues.push(`${field} is required`);
  }
  if (!["one_to_one", "one_to_many", "many_to_one", "many_to_many"].includes(
    stringValue(definition.cardinality)
  )) issues.push("cardinality is invalid");
  if (Object.prototype.hasOwnProperty.call(definition, "projectId")
    || Object.prototype.hasOwnProperty.call(definition, "projectBinding")) {
    issues.push("project bindings are assigned during installation and cannot be packaged");
  }
  const joinMethod = stringValue(definition.joinMethod) || "property";
  if (!["foreign_key", "property", "dataset", "object_type"].includes(joinMethod)) {
    issues.push("joinMethod is invalid");
  }
  if ((joinMethod === "foreign_key" || joinMethod === "property")
    && (!stringValue(definition.sourceProperty) || !stringValue(definition.targetProperty))) {
    issues.push("property links require sourceProperty and targetProperty");
  }
  const dataSources = definition.dataSources;
  if (!Array.isArray(dataSources) || dataSources.some((value) => !stringValue(value))) {
    issues.push("dataSources must be a string array");
  }
  return [...new Set(issues)];
}

function recordValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
