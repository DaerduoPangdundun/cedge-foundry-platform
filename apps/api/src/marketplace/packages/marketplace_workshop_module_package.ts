import { normalizeWorkshopDraftPayload } from "#shared/workshop";
import type {
  MarketplaceProductContent,
  MarketplaceWorkshopModulePackage
} from "#shared/marketplace";

export function marketplaceWorkshopModulePackageIssues(
  packaged: MarketplaceWorkshopModulePackage
): string[] {
  const issues: string[] = [];
  const moduleId = packaged.moduleId?.trim();
  const appId = packaged.appId?.trim();
  const title = packaged.title?.trim();
  if (!moduleId) issues.push("Workshop package is missing module ID.");
  if (!appId) issues.push(`Workshop module '${moduleId || "unknown"}' is missing app ID.`);
  if (!title) issues.push(`Workshop module '${moduleId || "unknown"}' is missing title.`);
  if (!Number.isInteger(packaged.version) || packaged.version <= 0) {
    issues.push(`Workshop module '${moduleId || "unknown"}' must package a positive published version.`);
  }

  let payload: ReturnType<typeof normalizeWorkshopDraftPayload>;
  try {
    payload = normalizeWorkshopDraftPayload(packaged.payload, {
      strict: true,
      fallbackTitle: title,
      fallbackPurpose: packaged.purpose?.trim() ?? ""
    });
  } catch (error) {
    issues.push(
      `Workshop module '${moduleId || "unknown"}' payload is invalid: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
    return issues;
  }

  const savedObjectSets = payload.variables.filter((variable) =>
    variable.definition.kind === "ontology_object_set"
    && Boolean(variable.definition.savedObjectSetId?.trim())
  );
  if (savedObjectSets.length) {
    issues.push(
      `Workshop module '${moduleId || "unknown"}' carries project-bound saved ObjectSets: ${
        savedObjectSets.map((variable) => variable.id).join(", ")
      }.`
    );
  }
  const boundMapTemplates = payload.widgets.filter((widget) =>
    Boolean(
      typeof widget.configuration.mapTemplateProjectId === "string"
      || typeof widget.configuration.mapTemplateResourceId === "string"
    )
  );
  if (boundMapTemplates.length) {
    issues.push(
      `Workshop module '${moduleId || "unknown"}' carries project-bound Map templates: ${
        boundMapTemplates.map((widget) => widget.id).join(", ")
      }.`
    );
  }
  const scenarioWidgets = payload.widgets.filter((widget) =>
    typeof widget.configuration.mapScenarioId === "string"
    && Boolean(widget.configuration.mapScenarioId.trim())
  );
  if (scenarioWidgets.length) {
    issues.push(
      `Workshop module '${moduleId || "unknown"}' carries project-bound Map Scenarios: ${
        scenarioWidgets.map((widget) => widget.id).join(", ")
      }.`
    );
  }
  return issues;
}

export function marketplaceWorkshopModulePackages(
  content: MarketplaceProductContent
): MarketplaceWorkshopModulePackage[] {
  return content.workshopModulePackages ?? [];
}
