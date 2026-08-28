export function checkOfficialProductSurfaceBoundary(file, text, errors) {
  if (!file.startsWith("apps/foundry-web/src/") || !/\.(?:css|ts|tsx)$/u.test(file)) return;

  if (file.startsWith("apps/foundry-web/src/features/scenarios/")) {
    errors.push(`${file}: Scenario is a Vertex/Simulation capability, not a standalone product section`);
  }

  if (file === "apps/foundry-web/src/shared/types.ts") {
    const sectionType = text.match(/export type SectionId\s*=\s*([^;]+);/u)?.[1] ?? "";
    if (sectionType.includes('"scenarios"')) {
      errors.push(`${file}: standalone scenarios must not remain a canonical SectionId`);
    }
  }

  if (file === "apps/foundry-web/src/shared/section-registry.ts") {
    if (/id\s*:\s*["']scenarios["']/u.test(text) || /aliases\s*:\s*\[[^\]]*["']scenarios["']/u.test(text)) {
      errors.push(`${file}: standalone scenarios routes and aliases must not remain in the section registry`);
    }
  }

  if (file === "apps/foundry-web/src/app/shell/section-renderers.tsx") {
    if (/features\/scenarios|\bScenarios\s*:/u.test(text)) {
      errors.push(`${file}: standalone Scenario rendering must not bypass the Vertex/Simulation surface`);
    }
  }

  if (/^apps\/foundry-web\/src\/features\/dataset-preview\/[^/]+\.(?:css|ts|tsx)$/u.test(file)) {
    errors.push(`${file}: Dataset Preview source must live in an explicit app, client, controller, domain, integration, routing, shared, style, or surface layer`);
  }

  if (file === "apps/foundry-web/src/features/dataset-preview/domain/datasetPreviewModel.ts") {
    for (const token of ["datasetAgentStudioDocumentationBody", "buildDatasetObjectCreateRequest", "DatasetObjectCreateRequest"] ) {
      if (text.includes(token)) {
        errors.push(`${file}: Dataset Preview domain must not own Agent Studio or Ontology integration behavior (${token})`);
      }
    }
  }
}
