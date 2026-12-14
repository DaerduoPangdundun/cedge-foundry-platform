import type { MessageKey } from "../i18n";
import type { SectionId } from "./types";

export type SectionLayout = "home" | "platform" | "workspace";

export type SectionDefinition = {
  id: SectionId;
  labelKey: MessageKey;
  descriptionKey: MessageKey;
  icon: string;
  category: "primary" | "applications" | "manager";
  layout: SectionLayout;
  capabilities: string[];
  aliases?: string[];
  collapseProductRail?: boolean;
};

export const sectionDefs: SectionDefinition[] = [
  {
    id: "overview",
    labelKey: "section.overview.label",
    descriptionKey: "section.overview.description",
    icon: "dashboard",
    category: "primary",
    layout: "home",
    capabilities: ["core.system"],
    aliases: ["home"]
  },
  {
    id: "files",
    labelKey: "section.files.label",
    descriptionKey: "section.files.description",
    icon: "folder-open",
    category: "primary",
    layout: "platform",
    capabilities: ["core.foundry-config", "core.code"]
  },
  {
    id: "datasetPreview",
    labelKey: "section.datasetPreview.label",
    descriptionKey: "section.datasetPreview.description",
    icon: "panel-table",
    category: "applications",
    layout: "platform",
    capabilities: ["core.foundry-config", "core.code"],
    aliases: ["dataset", "datasets", "dataset-preview", "datasetpreview", "raw-dataset"],
    collapseProductRail: true
  },
  {
    id: "resourceManagement",
    labelKey: "section.resourceManagement.label",
    descriptionKey: "section.resourceManagement.description",
    icon: "timeline-line-chart",
    category: "applications",
    layout: "platform",
    capabilities: ["core.aip-control"],
    aliases: ["resource-management", "resourcemanagement", "resources-management", "usage", "aip-usage", "aip-usage-limits"],
    collapseProductRail: true
  },
  {
    id: "controlPanel",
    labelKey: "section.controlPanel.label",
    descriptionKey: "section.controlPanel.description",
    icon: "cog",
    category: "applications",
    layout: "platform",
    capabilities: ["core.aip-control"],
    aliases: ["control-panel", "controlpanel"],
    collapseProductRail: true
  },
  {
    id: "aipLogic",
    labelKey: "section.aipLogic.label",
    descriptionKey: "section.aipLogic.description",
    icon: "data-lineage",
    category: "applications",
    layout: "platform",
    capabilities: ["core.logic"],
    aliases: ["aip", "logic", "aipLogic", "aiplogic", "aip-logic", "capabilities", "capability", "capability-catalog", "capability-registry"]
  },
  {
    id: "agentStudio",
    labelKey: "section.agentStudio.label",
    descriptionKey: "section.agentStudio.description",
    icon: "robot",
    category: "applications",
    layout: "platform",
    capabilities: ["core.agents"],
    aliases: ["agent-studio", "agentstudio", "aip-agent-studio", "aipagentstudio"]
  },
  {
    id: "notepad",
    labelKey: "section.notepad.label",
    descriptionKey: "section.notepad.description",
    icon: "document",
    category: "applications",
    layout: "platform",
    capabilities: ["core.agents"],
    aliases: ["note", "notes", "notepad", "documentation", "custom-documentation", "aip-documentation"],
    collapseProductRail: true
  },
  {
    id: "marketplace",
    labelKey: "section.marketplace.label",
    descriptionKey: "section.marketplace.description",
    icon: "shop",
    category: "applications",
    layout: "platform",
    capabilities: ["core.marketplace"]
  },
  {
    id: "dataConnection",
    labelKey: "section.dataConnection.label",
    descriptionKey: "section.dataConnection.description",
    icon: "database",
    category: "applications",
    layout: "platform",
    capabilities: ["core.data-connections"],
    aliases: ["data-connection", "dataconnection"]
  },
  {
    id: "pipeline",
    labelKey: "section.pipeline.label",
    descriptionKey: "section.pipeline.description",
    icon: "flow-linear",
    category: "applications",
    layout: "platform",
    capabilities: ["core.pipeline"],
    aliases: ["pipeline-builder", "pipelinebuilder"]
  },
  {
    id: "modelStudio",
    labelKey: "section.modelStudio.label",
    descriptionKey: "section.modelStudio.description",
    icon: "cube",
    category: "applications",
    layout: "platform",
    capabilities: ["core.model-studio"],
    aliases: ["model-studio", "modelstudio", "models", "model-registry"]
  },
  {
    id: "sqlStudio",
    labelKey: "section.sqlStudio.label",
    descriptionKey: "section.sqlStudio.description",
    icon: "database",
    category: "applications",
    layout: "platform",
    capabilities: ["core.data-connections", "core.projects"],
    aliases: ["sql-studio", "sqlstudio", "sql", "query-datasets", "save-results"],
    collapseProductRail: true
  },
  {
    id: "workflowLineage",
    labelKey: "section.workflowLineage.label",
    descriptionKey: "section.workflowLineage.description",
    icon: "flows",
    category: "applications",
    layout: "platform",
    capabilities: ["core.workflow-lineage"],
    aliases: ["data-lineage", "datalineage", "workflow-lineage", "workflowlineage", "lineage"],
    collapseProductRail: true
  },
  {
    id: "vertex",
    labelKey: "section.vertex.label",
    descriptionKey: "section.vertex.description",
    icon: "graph",
    category: "applications",
    layout: "platform",
    capabilities: ["core.ontology", "core.objects"],
    aliases: ["system-graph", "systemgraph", "digital-twin", "digitaltwin"],
    collapseProductRail: true
  },
  {
    id: "machinery",
    labelKey: "section.machinery.label",
    descriptionKey: "section.machinery.description",
    icon: "flows",
    category: "applications",
    layout: "platform",
    capabilities: ["core.ontology", "core.actions", "core.projects"],
    aliases: ["process-machinery", "process-mining"],
    collapseProductRail: true
  },
  {
    id: "analysis",
    labelKey: "section.analysis.label",
    descriptionKey: "section.analysis.description",
    icon: "timeline-line-chart",
    category: "applications",
    layout: "platform",
    capabilities: ["core.ontology", "core.analysis"],
    aliases: ["contour", "insight", "quiver"]
  },
  {
    id: "workshop",
    labelKey: "section.workshop.label",
    descriptionKey: "section.workshop.description",
    icon: "layout",
    category: "applications",
    layout: "platform",
    capabilities: ["core.workshop", "core.projects", "core.tools"],
    aliases: ["workshop-builder", "workshopbuilder"],
    collapseProductRail: true
  },
  {
    id: "cad",
    labelKey: "section.cad.label",
    descriptionKey: "section.cad.description",
    icon: "cube",
    category: "applications",
    layout: "platform",
    capabilities: ["core.projects", "core.tools"],
    aliases: ["cad-workspace", "cad-cost"],
    collapseProductRail: true
  },
  {
    id: "electrical",
    labelKey: "section.electrical.label",
    descriptionKey: "section.electrical.description",
    icon: "flash",
    category: "applications",
    layout: "platform",
    capabilities: ["core.projects", "core.tools"],
    aliases: ["electrical-design"],
    collapseProductRail: true
  },
  {
    id: "map",
    labelKey: "section.map.label",
    descriptionKey: "section.map.description",
    icon: "map",
    category: "applications",
    layout: "platform",
    capabilities: ["core.map-runtime", "core.ontology", "core.objects"],
    aliases: ["maps", "map-application", "mapapplication"],
    collapseProductRail: true
  },
  {
    id: "objectExplorer",
    labelKey: "section.objectExplorer.label",
    descriptionKey: "section.objectExplorer.description",
    icon: "search",
    category: "applications",
    layout: "platform",
    capabilities: ["core.ontology", "core.objects"],
    aliases: ["object-explorer", "objectexplorer", "objects", "explore-objects"],
    collapseProductRail: true
  },
  {
    id: "ontology",
    labelKey: "section.ontology.label",
    descriptionKey: "section.ontology.description",
    icon: "graph",
    category: "manager",
    layout: "workspace",
    capabilities: ["core.ontology"]
  },
  {
    id: "code",
    labelKey: "section.code.label",
    descriptionKey: "section.code.description",
    icon: "code",
    category: "applications",
    layout: "platform",
    capabilities: ["core.code"]
  },
  {
    id: "developerConsole",
    labelKey: "section.developerConsole.label",
    descriptionKey: "section.developerConsole.description",
    icon: "console",
    category: "applications",
    layout: "platform",
    capabilities: ["core.applications"],
    aliases: ["developer-console", "developerconsole", "dev-console", "osdk"]
  },
  {
    id: "sources",
    labelKey: "section.sources.label",
    descriptionKey: "section.sources.description",
    icon: "database",
    category: "manager",
    layout: "workspace",
    capabilities: ["core.ontology", "core.data-connections"]
  },
  {
    id: "governance",
    labelKey: "section.governance.label",
    descriptionKey: "section.governance.description",
    icon: "shield",
    category: "manager",
    layout: "workspace",
    capabilities: ["core.foundry-config", "core.actions"]
  }
];

export const allSectionIds: SectionId[] = sectionDefs.map((section) => section.id);

const projectRequiredSections = new Set<SectionId>([
  "ontology", "aipLogic", "agentStudio", "notepad", "dataConnection", "pipeline",
  "modelStudio", "sqlStudio", "workflowLineage", "vertex", "machinery", "analysis",
  "workshop", "cad", "electrical", "objectExplorer", "code"
]);

export function sectionRequiresProject(section: SectionId): boolean {
  return projectRequiredSections.has(section);
}

export const productRailSectionIds: SectionId[] = [
  "ontology",
  "aipLogic",
  "agentStudio",
  "notepad",
  "marketplace",
  "dataConnection",
  "pipeline",
  "modelStudio",
  "sqlStudio",
  "workflowLineage",
  "vertex",
  "machinery",
  "analysis",
  "workshop",
  "cad",
  "electrical",
  "map",
  "resourceManagement",
  "objectExplorer",
  "code",
  "developerConsole",
  "controlPanel"
];

export const localRuntimeSectionFallbackIds: SectionId[] = [
  "workflowLineage",
  "vertex",
  "machinery",
  "resourceManagement",
  "controlPanel",
  "aipLogic",
  "agentStudio",
  "notepad",
  "developerConsole",
  "cad",
  "electrical",
  "map",
  "objectExplorer",
  "modelStudio",
  "sqlStudio"
];

export const sectionCapabilityRequirements: Record<SectionId, string[]> = Object.fromEntries(
  sectionDefs.map((section) => [section.id, section.capabilities])
) as Record<SectionId, string[]>;

const sectionIdSet = new Set<SectionId>(sectionDefs.map((section) => section.id));

export function isSectionId(value: unknown): value is SectionId {
  return typeof value === "string" && sectionIdSet.has(value as SectionId);
}

const sectionById = new Map<SectionId, SectionDefinition>(sectionDefs.map((section) => [section.id, section]));

const sectionAliases = new Map<string, SectionId>();
for (const section of sectionDefs) {
  sectionAliases.set(section.id, section.id);
  sectionAliases.set(section.id.toLowerCase(), section.id);
  for (const alias of section.aliases ?? []) {
    sectionAliases.set(alias, section.id);
    sectionAliases.set(alias.toLowerCase(), section.id);
  }
}

export function sectionFromRuntime(value: string | undefined): SectionId | null {
  return value && sectionAliases.get(value) ? sectionAliases.get(value) ?? null : null;
}

export function sectionFromRouteValue(value: string | null | undefined): SectionId | null {
  if (!value) return null;
  return sectionAliases.get(value) ?? sectionAliases.get(value.toLowerCase()) ?? null;
}

export function sectionDefinition(section: SectionId): SectionDefinition {
  return sectionById.get(section) ?? sectionDefs[0];
}

export function sectionLayout(section: SectionId): SectionLayout {
  return sectionDefinition(section).layout;
}

export function isHomeSection(section: SectionId): boolean {
  return sectionLayout(section) === "home";
}

export function isPlatformSection(section: SectionId): boolean {
  return sectionLayout(section) === "platform";
}

export function isFullPageSection(section: SectionId): boolean {
  return sectionLayout(section) !== "workspace";
}

export function shouldCollapseProductRail(section: SectionId): boolean {
  return sectionDefinition(section).collapseProductRail === true;
}
