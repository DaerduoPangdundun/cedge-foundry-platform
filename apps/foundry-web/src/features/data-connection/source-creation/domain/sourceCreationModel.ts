import type { DataConnectionRegistryResponse } from "../../../../shared/types";
import type { MessageKey } from "../../../../i18n";

export type Source = DataConnectionRegistryResponse["sources"][number];
export type SourceType = NonNullable<DataConnectionRegistryResponse["sourceTypes"]>[number];
export type SourceConnectionMode = "direct" | "agent";
export type SourceProjectMode = "existing" | "new";
export type SourceWizardMode = "create" | "resume" | "clone";
export type SourceProjectPickerCategory = "recent" | "favorites" | "projects" | "catalog" | "objectDatasources" | "shared" | "yourFiles";
export type SourceWizardStepId =
  | "overview"
  | "nameLocation"
  | "connectionDetails"
  | "summary";
export type SourceProjectPickerItem = {
  id: string;
  name: string;
  path: string;
  type: "module" | "folder" | "pipeline" | "dataset" | "repository";
  icon: string;
  favorite?: boolean;
  shared?: boolean;
  owner: string;
  categories: SourceProjectPickerCategory[];
};
export type SourceProjectPickerTypeFilter = {
  id: SourceProjectPickerItem["type"];
  labelKey: MessageKey;
  searchText: string;
  count: number;
  tone: string;
};
export type SourceSetupCredentialModeId = string;
export type SourceSetupCredentialOption = {
  id: SourceSetupCredentialModeId;
  label: string;
  disabled?: boolean;
};
export type SourceSetupConnectionField = {
  key: string;
  label: string;
  value: string;
  help: string;
  required: boolean;
  type: "string" | "number" | "boolean" | "secret" | "select" | "multiselect";
  options?: string[];
};
export type SourceSetupCredentialField = {
  key: string;
  label: string;
  value: string;
  help?: string;
  encrypted?: boolean;
  required?: boolean;
  token?: string;
  error?: string;
};
export type SourceSetupEgressPolicySuggestion = {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  address: string;
  port: string;
  connectionLabel: string;
  statusLabel: string;
};
export type SourceWizardStep = { id: SourceWizardStepId; label: string; labelKey: MessageKey };
export type SourceWizardStepState = {
  currentStepIndex: number;
  currentStep: SourceWizardStep;
  previousStep: SourceWizardStep;
  nextStep: SourceWizardStep;
  heading: string;
  headingKey: MessageKey;
  isFirstStep: boolean;
  isLastStep: boolean;
};
export type SourceWizardLocationState = {
  sourceDisplayName: string;
  projectLabel: string;
  projectLabelKey?: MessageKey;
  projectPath: string;
};
export type SourceTypeCardModel = {
  id: string;
  sourceType: SourceType;
  catalogOrder: number;
  cssClass: string;
};
export type SourceMoreWayCardModel = {
  id: "externalApis" | "inputData" | "uploadData";
  icon: string;
  titleKey: MessageKey;
  descriptionKey: MessageKey;
  actionKey?: MessageKey;
};
export type HomeSetupCardId = "external" | "upload" | "generate";
export type HomeSetupCardActionModel = {
  id: HomeSetupCardId;
  source?: Source;
  sourceTab?: "exploreSource";
  actionKey: string;
  statusKey: string;
  statusIntent: "success" | "warning";
  icon: string;
};
export type {
  DataConnectionOnboardingLesson,
  DataConnectionRestApiLessonTutorial
} from "./sourceCreationTutorials";
export type ExternalStackCardId = "foundryWorker" | "agentBridge" | "outbound";
export type ExternalStackCardModel = {
  id: ExternalStackCardId;
  icon: string;
  titleKey: string;
  descriptionText: string;
  statusKey: string;
  statusIntent: "success" | "warning";
  actionKey: string;
  target: "agents" | "syncs" | "webhooks";
};
export type ConnectionTypeCardModel = {
  id: SourceConnectionMode;
  title: string;
  subtitle: string;
  diagram: Array<"cloud" | "agent" | "target">;
  rows: Array<{ icon: string; tone: "success" | "danger" | "neutral"; text: string }>;
  requirements: string[];
};
export type SourceSetupPendingStep = { label: string; detail: string };

export const sourceWizardSteps: SourceWizardStep[] = [
  { id: "overview", label: "Overview", labelKey: "dataConnection.overview" },
  { id: "nameLocation", label: "Name and location", labelKey: "dataConnection.nameAndLocation" },
  { id: "connectionDetails", label: "Connection details", labelKey: "dataConnection.connectionDetails" },
  { id: "summary", label: "Summary", labelKey: "dataConnection.summary" }
];

export function sourceTypeSupportsWizardPersistence(sourceType: SourceType): boolean {
  return sourceType.status !== "planned" &&
    sourceType.runtimeAvailability === "executable" &&
    sourceType.creationAvailability === "wizard" &&
    Boolean(sourceType.configuration);
}

export function sourceTypeDisplayCapabilities(sourceType: SourceType): string[] {
  return sourceType.effectiveCapabilities ?? [];
}

export const projectRequiredSourceProjectPickerItem: SourceProjectPickerItem = {
  id: "project-required",
  name: "Project required",
  path: "/Project required",
  type: "module",
  icon: "briefcase",
  owner: "Project context",
  categories: ["recent", "projects", "yourFiles"]
};

export function sourceProjectPickerRuntimeItems(projectLocationItems: SourceProjectPickerItem[]): SourceProjectPickerItem[] {
  return projectLocationItems.length ? projectLocationItems : [projectRequiredSourceProjectPickerItem];
}

export const sourceProjectPickerCategories: Array<{ id: SourceProjectPickerCategory; labelKey: MessageKey; icon: string }> = [
  { id: "recent", labelKey: "dataConnection.projectCategory.recent", icon: "history" },
  { id: "favorites", labelKey: "dataConnection.favorites", icon: "star" },
  { id: "projects", labelKey: "dataConnection.projectCategory.projects", icon: "briefcase" },
  { id: "catalog", labelKey: "dataConnection.projectCategory.catalog", icon: "database" },
  { id: "objectDatasources", labelKey: "dataConnection.projectCategory.objectDatasources", icon: "cube" },
  { id: "shared", labelKey: "dataConnection.projectCategory.shared", icon: "people" },
  { id: "yourFiles", labelKey: "dataConnection.yourFiles", icon: "user" }
];

export const sourceProjectPickerTypeFilters: SourceProjectPickerTypeFilter[] = [
  { id: "module", labelKey: "dataConnection.projectType.module", searchText: "Module", count: 5, tone: "#7b61ff" },
  { id: "folder", labelKey: "dataConnection.projectType.folder", searchText: "Folder", count: 5, tone: "#d99a25" },
  { id: "pipeline", labelKey: "dataConnection.projectType.pipeline", searchText: "Pipeline Builder", count: 3, tone: "#4f9f8b" },
  { id: "dataset", labelKey: "dataConnection.projectType.dataset", searchText: "Dataset", count: 2, tone: "#7b8794" },
  { id: "repository", labelKey: "dataConnection.projectType.repository", searchText: "Code repository", count: 1, tone: "#7c8794" }
];

export const protocolSourceTypeIds = ["ftp-ftps", "custom-jdbc", "ldap-jdbc", "rest-api", "sftp", "smb"] as const;

export const sourceMoreWayCardModels: SourceMoreWayCardModel[] = [
  {
    id: "externalApis",
    icon: "code",
    titleKey: "dataConnection.moreWays.externalApis.title",
    descriptionKey: "dataConnection.moreWays.externalApis.description",
    actionKey: "dataConnection.moreWays.externalApis.tutorial"
  },
  {
    id: "inputData",
    icon: "manual",
    titleKey: "dataConnection.moreWays.inputData.title",
    descriptionKey: "dataConnection.moreWays.inputData.description"
  },
  {
    id: "uploadData",
    icon: "upload",
    titleKey: "dataConnection.moreWays.uploadData.title",
    descriptionKey: "dataConnection.moreWays.uploadData.description"
  }
];

export {
  dataConnectionOnboardingLesson,
  dataConnectionRestApiLessonTutorial
} from "./sourceCreationTutorials";

export function matchesSourceCreationQuery(query: string, ...values: unknown[]): boolean {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const text = values
    .filter((value) => value !== undefined && value !== null)
    .map((value) => typeof value === "string" ? value : JSON.stringify(value))
    .join(" ")
    .toLowerCase();
  return terms.every((term) => text.includes(term));
}

export function sourceTypeIcon(icon: string): string {
  if (["cloud", "database", "folder-open", "globe-network", "application", "timeline-area-chart", "shopping-cart", "people", "grid-view", "feed", "cube", "archive"].includes(icon)) {
    return icon;
  }
  return "database";
}

export function sourceTypeCatalogOrder(sourceType: SourceType, index: number): number {
  if (typeof sourceType.displayOrder === "number") return sourceType.displayOrder;
  return index;
}

export function sourceTypeHasBrandedIcon(sourceType: SourceType): boolean {
  return Boolean(sourceType.iconUrl?.trim());
}

export function sourceTypeCssClass(sourceType: SourceType): string {
  return `source-type-${sourceType.id.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
}

export function sourceTypeCardModel(sourceType: SourceType, index: number): SourceTypeCardModel {
  return {
    id: sourceType.id,
    sourceType,
    catalogOrder: sourceTypeCatalogOrder(sourceType, index),
    cssClass: sourceTypeCssClass(sourceType)
  };
}

export function sourceTypeCardModels(sourceTypes: SourceType[], query: string, localize: (value: string) => string = (value) => value): SourceTypeCardModel[] {
  return sourceTypes
    .map((sourceType, index) => ({ sourceType, index }))
    .filter(({ sourceType }) => matchesSourceCreationQuery(
      query,
      sourceType.name,
      localize(sourceType.name),
      sourceType.family,
      localize(sourceType.family),
      sourceType.protocol,
      sourceTypeDisplayCapabilities(sourceType),
      sourceTypeDisplayCapabilities(sourceType).map(localize),
      sourceType.declaredCapabilities ?? sourceType.capabilities,
      (sourceType.declaredCapabilities ?? sourceType.capabilities).map(localize),
      sourceType.setupRequirements,
      sourceType.setupRequirements.map(localize)
    ))
    .sort((left, right) => {
      const byBrandedIcon = Number(sourceTypeHasBrandedIcon(right.sourceType))
        - Number(sourceTypeHasBrandedIcon(left.sourceType));
      if (byBrandedIcon !== 0) return byBrandedIcon;
      const byOrder = sourceTypeCatalogOrder(left.sourceType, left.index) - sourceTypeCatalogOrder(right.sourceType, right.index);
      if (byOrder !== 0) return byOrder;
      return left.sourceType.name.localeCompare(right.sourceType.name);
    })
    .map(({ sourceType, index }) => sourceTypeCardModel(sourceType, index));
}

export function protocolSourceTypeCardModels(sourceTypes: SourceType[]): SourceTypeCardModel[] {
  const sourceTypeById = new Map(sourceTypes.map((sourceType, index) => [sourceType.id, { sourceType, index }]));
  return protocolSourceTypeIds
    .map((sourceTypeId, catalogIndex) => {
      const entry = sourceTypeById.get(sourceTypeId);
      return entry ? { ...entry, catalogIndex } : null;
    })
    .filter((entry): entry is { sourceType: SourceType; index: number; catalogIndex: number } => Boolean(entry))
    .sort((left, right) => left.catalogIndex - right.catalogIndex)
    .map(({ sourceType, index }) => sourceTypeCardModel(sourceType, index));
}

export function sourceProjectTypeSearchText(type: SourceProjectPickerItem["type"], typeFilters = sourceProjectPickerTypeFilters): string {
  return typeFilters.find((filter) => filter.id === type)?.searchText ?? type;
}

export function sourceProjectTypeLabelKey(
  type: SourceProjectPickerItem["type"],
  typeFilters = sourceProjectPickerTypeFilters
): MessageKey {
  return typeFilters.find((filter) => filter.id === type)?.labelKey ?? "dataConnection.projectType.folder";
}

export function sourceProjectPickerCategoryLabelKey(
  activeCategory: SourceProjectPickerCategory,
  categories = sourceProjectPickerCategories
): MessageKey {
  return categories.find((category) => category.id === activeCategory)?.labelKey ?? "dataConnection.projectCategory.recent";
}

export function filterSourceProjectPickerItems({
  activeCategory,
  query,
  showHidden,
  items,
  typeFilters = sourceProjectPickerTypeFilters
}: {
  activeCategory: SourceProjectPickerCategory;
  query: string;
  showHidden: boolean;
  items: SourceProjectPickerItem[];
  typeFilters?: SourceProjectPickerTypeFilter[];
}): SourceProjectPickerItem[] {
  return items.filter((project) => {
    if (!project.categories.includes(activeCategory)) return false;
    if (!showHidden && project.name.startsWith(".")) return false;
    return matchesSourceCreationQuery(query, project.name, project.path, sourceProjectTypeSearchText(project.type, typeFilters), project.owner);
  });
}

export function sourceProjectPickerDraftProject(
  draftProjectId: string,
  visibleProjects: SourceProjectPickerItem[],
  items: SourceProjectPickerItem[]
): SourceProjectPickerItem | undefined {
  return items.find((project) => project.id === draftProjectId) ?? visibleProjects[0];
}

export function sourceWizardHeading(step: SourceWizardStepId, fallback: string): string {
  if (step === "nameLocation") return "Name and Project";
  if (step === "connectionDetails") return "Source Setup";
  return fallback;
}

export function sourceWizardHeadingKey(step: SourceWizardStepId, fallback: MessageKey): MessageKey {
  if (step === "nameLocation") return "dataConnection.nameAndProject";
  if (step === "connectionDetails") return "dataConnection.sourceSetup";
  return fallback;
}

export function sourceWizardStepStateForSteps(step: SourceWizardStepId, steps: SourceWizardStep[] = sourceWizardSteps): SourceWizardStepState {
  const rawStepIndex = steps.findIndex((candidate) => candidate.id === step);
  const currentStepIndex = Math.max(0, rawStepIndex);
  const currentStep = steps[currentStepIndex] ?? steps[0];
  const previousStep = steps[Math.max(0, currentStepIndex - 1)];
  const nextStep = steps[Math.min(steps.length - 1, currentStepIndex + 1)];
  return {
    currentStepIndex,
    currentStep,
    previousStep,
    nextStep,
    heading: sourceWizardHeading(currentStep.id, currentStep.label),
    headingKey: sourceWizardHeadingKey(currentStep.id, currentStep.labelKey),
    isFirstStep: currentStepIndex <= 0,
    isLastStep: currentStepIndex >= steps.length - 1
  };
}

export function sourceWizardStepState(step: SourceWizardStepId): SourceWizardStepState {
  return sourceWizardStepStateForSteps(step);
}

export function sourceWizardLocationState({
  sourceName,
  sourceTypeName,
  source,
  projectMode,
  selectedProject
}: {
  sourceName: string;
  sourceTypeName: string;
  source?: Pick<Source, "name">;
  projectMode: SourceProjectMode;
  selectedProject: SourceProjectPickerItem;
}): SourceWizardLocationState {
  const sourceDisplayName = sourceName.trim() || source?.name || sourceTypeName || "Source";
  const projectLabel = projectMode === "existing" ? selectedProject.name : "";
  const projectLabelKey = projectMode === "existing" ? undefined : "dataConnection.newProject";
  const projectPath = projectMode === "existing" ? selectedProject.path : `/Projects/${sourceDisplayName} Project`;
  return {
    sourceDisplayName,
    projectLabel,
    projectLabelKey,
    projectPath
  };
}

export function sourceConnectionModeLabel(connectionMode: SourceConnectionMode): string {
  if (connectionMode === "agent") return "Private network via Agent proxy";
  return "Cloud direct connection";
}

export function sourceForSourceType(sourceType: SourceType, sources: Source[]): Source | undefined {
  return sources.find((source) => source.kind === sourceType.id);
}

export function sourceWizardSetupSource({
  mode,
  source,
  sourceTemplate
}: {
  mode: SourceWizardMode;
  source?: Source;
  sourceTemplate?: Source;
}): Source | undefined {
  if (source) return source;
  return mode === "clone" ? sourceTemplate : undefined;
}

export function sourceWizardShouldRestoreProjectDraft(mode: SourceWizardMode): boolean {
  return mode === "resume";
}

export function sourceWizardPersistedActionSource({
  savedSource,
  source
}: {
  savedSource?: Source;
  source?: Source;
}): Source | undefined {
  return savedSource ?? source;
}

export function sourceForHomeSetupCard(id: HomeSetupCardId, sources: Source[]): Source | undefined {
  if (id === "upload") {
    return sources.find((source) => source.kind === "amazon-s3" && source.status === "ready")
      ?? sources.find((source) => source.kind === "amazon-s3");
  }
  if (id === "generate") {
    return sources.find((source) => source.id === "source-manufacturing-erp-seed" && source.status === "ready")
      ?? sources.find((source) => source.kind === "synthetic_seed" && source.status === "ready")
      ?? sources.find((source) => source.kind === "synthetic_seed");
  }
  return undefined;
}

export function sourceSetupPendingSteps(sourceType: SourceType): SourceSetupPendingStep[] {
  const steps: SourceSetupPendingStep[] = [
    {
      label: "Connection settings",
      detail: "Configure the source endpoint and credentials."
    },
    {
      label: "Credentials",
      detail: "Source credentials stored in the platform secret boundary."
    }
  ];
  const needsNetworkPolicy = Boolean(sourceType.egressSupport?.length)
    || sourceType.setupRequirements.some((requirement) => /egress|network|agent/i.test(requirement));
  if (needsNetworkPolicy) {
    steps.push({
      label: "Egress Policies",
      detail: "A configured egress policy when the source requires outbound access."
    });
  }
  steps.push({
    label: "Review sync contracts",
    detail: "Open the Source page to preview data and configure syncs"
  });
  return steps;
}

export function homeSetupCardActionModel(id: HomeSetupCardId, sources: Source[]): HomeSetupCardActionModel {
  const source = sourceForHomeSetupCard(id, sources);
  if (id === "external") {
    return {
      id,
      actionKey: "Choose connector",
      statusKey: "Cloud direct or Agent",
      statusIntent: "success",
      icon: "add"
    };
  }
  if (source) {
    return {
      id,
      source,
      sourceTab: "exploreSource",
      actionKey: id === "upload" ? "Open object storage" : "Open sample data",
      statusKey: source.status === "ready" ? "Ready" : "Needs setup",
      statusIntent: source.status === "ready" ? "success" : "warning",
      icon: "arrow-right"
    };
  }
  return {
    id,
    actionKey: "Choose connector",
    statusKey: "Needs setup",
    statusIntent: "warning",
    icon: "add"
  };
}

export function externalStackCardModels(registry: DataConnectionRegistryResponse): ExternalStackCardModel[] {
  const readySyncs = registry.syncs.filter((sync) => sync.status === "ready").length;
  const readyAgents = registry.agents.filter((agent) => agent.status === "ready").length;
  const readyWebhooks = registry.webhooks.filter((webhook) => webhook.status === "ready").length;
  const webhookCount = registry.webhooks.length;

  return [
    {
      id: "foundryWorker",
      icon: "cloud",
      titleKey: "Speed worker network path",
      descriptionText: "Foundry-managed sync execution is available for cloud direct and governed egress paths.",
      statusKey: readySyncs > 0 ? "Ready" : "Needs setup",
      statusIntent: readySyncs > 0 ? "success" : "warning",
      actionKey: "Open syncs",
      target: "syncs"
    },
    {
      id: "agentBridge",
      icon: "console",
      titleKey: "Agent network proxy",
      descriptionText: "Agent proxy provides customer-network egress while connector capabilities continue to run in the Foundry worker.",
      statusKey: readyAgents > 0 ? "Ready" : "Needs setup",
      statusIntent: readyAgents > 0 ? "success" : "warning",
      actionKey: "Open agents",
      target: "agents"
    },
    {
      id: "outbound",
      icon: "exchange",
      titleKey: "Outbound writeback task runner",
      descriptionText: "Outbound webhooks appear here when governed callback and writeback policies are configured.",
      statusKey: webhookCount > 0 ? readyWebhooks > 0 ? "Ready" : "Needs setup" : "not configured",
      statusIntent: webhookCount > 0 && readyWebhooks > 0 ? "success" : "warning",
      actionKey: "Open webhooks",
      target: "webhooks"
    }
  ];
}

export function externalStackSummaryModel(registry: DataConnectionRegistryResponse): Pick<ExternalStackCardModel, "statusKey" | "statusIntent"> {
  const cards = externalStackCardModels(registry);
  return cards.some((card) => card.statusKey === "Ready")
    ? { statusKey: "Ready", statusIntent: "success" }
    : { statusKey: "Needs setup", statusIntent: "warning" };
}

export function isLocalDevelopmentEndpoint(value: string | undefined): boolean {
  const text = value?.trim() ?? "";
  return /\b(?:localhost|127\.0\.0\.1|\[?::1\]?)\b/i.test(text)
    || /^[a-z]:[\\/]/i.test(text)
    || /^file:\/\//i.test(text);
}

export function sourceSetupEndpointValue(value: string | undefined, unavailable = "Not available"): string {
  return value?.trim() || unavailable;
}

function sourceSetupHttpEndpointUrl(endpoint: string | undefined): URL | null {
  const value = endpoint?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

export function sourceDisplaySystem(source: Source | undefined): string {
  if (!source) return "Connector provider";
  return source.system;
}

function normalizeSourceDisplayLabel(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

export function sourceDisplayTitle(source: Source, localize: (value: string) => string = (value) => value): string {
  const name = localize(source.name || "Source").trim() || localize("Source");
  const system = localize(sourceDisplaySystem(source)).trim();
  if (!system || normalizeSourceDisplayLabel(name) === normalizeSourceDisplayLabel(system)) return name;
  return `${name} (${system})`;
}

export function sourceDisplayRuntime(source: Source | undefined): string {
  return source?.runtime?.trim() || "Not available";
}

export function sourceDisplayAuthMode(source: Source | undefined): string {
  if (!source) return "Source-scoped credentials";
  if (source.authMode === "none") return "Not required";
  if (source.authMode === "basic") return "Username and password";
  if (source.authMode === "oauth2") return "OAuth2 client credentials";
  if (source.authMode === "api_key") return "API key";
  if (source.authMode === "local_runtime") return "Runtime credentials";
  return source.authMode;
}

export function sourceDisplayEndpoint(source: Source | undefined, unavailable = "Not available"): string {
  return sourceSetupEndpointValue(source?.endpoint, unavailable);
}

export function sourceDisplayReference(source: Source | undefined): string {
  return source?.id?.trim() || "Not available";
}

export function customerFacingConnectionText(value: string | undefined, unavailable = "Not available"): string {
  return value?.trim() || unavailable;
}

export function customerFacingConnectionTexts(values: string[]): string[] {
  return values.map((value) => customerFacingConnectionText(value, "")).filter(Boolean);
}

export function agentDisplayName(agent: Pick<DataConnectionRegistryResponse["agents"][number], "name">, _source?: Source): string {
  return agent.name;
}

export function agentDisplayRuntime(agent: Pick<DataConnectionRegistryResponse["agents"][number], "runtime">): string {
  return agent.runtime;
}

export function agentDisplayHost(agent: Pick<DataConnectionRegistryResponse["agents"][number], "host">): string {
  return agent.host;
}

export function sourceSetupHealthSummary(source: Source | undefined): string {
  return source?.health.summary?.trim() || "Not available";
}

export function endpointRows(sourceType: SourceType, source: Source | undefined): Array<[string, string]> {
  const fields = sourceType.configuration?.fields ?? [];
  const endpointField = fields.find((field) => ["endpoint", "serviceEndpoint", "bucketUrl"].includes(field.key));
  const rows: Array<[string, string]> = [
    ["Protocol", sourceType.protocol ?? sourceType.family],
    ["Runtime", source?.runtime ?? "Connector provider"],
    ["Endpoint", sourceSetupEndpointValue(source?.endpoint, endpointField?.defaultValue ?? "To be configured")]
  ];
  for (const field of fields) {
    if (field === endpointField) continue;
    rows.push([field.label, field.defaultValue ?? "To be configured"]);
  }
  rows.push(["Credentials", source?.authMode ?? sourceType.configuration?.credentialModes[0]?.label ?? "Source-scoped credentials"]);
  return rows;
}

export function sourceWizardEndpointSummary(rows: Array<[string, string]>): string {
  return rows.find(([label]) => label === "Endpoint")?.[1] ?? "To be configured";
}

export function defaultConnectionMode(sourceType: SourceType, source: Source | undefined): SourceConnectionMode {
  const endpoint = source?.endpoint?.toLowerCase() ?? "";
  if (endpoint.includes("127.0.0.1") || endpoint.includes("localhost")) return "agent";
  return sourceType.configuration?.defaultConnectionMode ?? "direct";
}

export function sourceSetupConnectionFields(sourceType: SourceType, source: Source | undefined): SourceSetupConnectionField[] {
  return (sourceType.configuration?.fields ?? []).map((field) => ({
    key: field.key,
    label: field.label,
    value: field.key === "endpoint" ? sourceSetupEndpointValue(source?.endpoint, field.defaultValue ?? "") : field.defaultValue ?? "",
    help: field.description ?? "",
    required: field.required,
    type: field.type,
    ...(field.options?.length ? { options: [...field.options] } : {})
  }));
}

export function sourceWizardConnectionDetailsReady({
  connectionFields,
  connectionFieldValues,
  credentialAlreadyConfigured = false,
  credentialFields,
  credentialValues
}: {
  connectionFields: SourceSetupConnectionField[];
  connectionFieldValues: Record<string, string>;
  credentialAlreadyConfigured?: boolean;
  credentialFields: SourceSetupCredentialField[];
  credentialValues: Record<string, string>;
}): boolean {
  const connectionReady = connectionFields.every((field) =>
    !field.required || Boolean((connectionFieldValues[field.key] ?? field.value).trim())
  );
  const credentialsReady = credentialAlreadyConfigured || credentialFields.every((field) =>
    !field.required || Boolean((credentialValues[field.key] ?? field.value).trim())
  );
  return connectionReady && credentialsReady;
}

export function sourceSetupEgressPolicySuggestion(sourceType: SourceType, source: Source | undefined): SourceSetupEgressPolicySuggestion {
  const endpointUrl = sourceSetupHttpEndpointUrl(sourceSetupEndpointValue(source?.endpoint, ""));
  const host = endpointUrl?.host || "connector-endpoint";
  const protocol = endpointUrl?.protocol || "https:";
  const port = endpointUrl?.port || (protocol === "http:" ? "80" : "443");
  return {
    id: `${sourceType.id}-egress-policy`,
    title: `${host} (Port ${port})`,
    subtitle: "Connector endpoint",
    description: sourceType.name,
    address: endpointUrl?.hostname || host,
    port,
    connectionLabel: "Direct connection",
    statusLabel: "Approved"
  };
}

export function defaultSourceSetupCredentialMode(sourceType: SourceType): SourceSetupCredentialModeId {
  return sourceType.configuration?.credentialModes[0]?.id ?? "runtime";
}

export function sourceSetupCredentialOptions(sourceType: SourceType): SourceSetupCredentialOption[] {
  return (sourceType.configuration?.credentialModes ?? []).map((mode) => ({ id: mode.id, label: mode.label }));
}

export function sourceSetupCredentialFields(sourceType: SourceType, credentialMode: SourceSetupCredentialModeId): SourceSetupCredentialField[] {
  const mode = sourceType.configuration?.credentialModes.find((candidate) => candidate.id === credentialMode);
  return mode?.fields.map((field) => ({
    key: field.key,
    label: field.label,
    value: field.defaultValue ?? "",
    help: field.description,
    encrypted: field.type === "secret",
    required: field.required,
    token: field.type === "secret" ? field.key : undefined
  })) ?? [];
}

export function sourceSetupCredentialMode(sourceType: SourceType): string {
  return sourceType.configuration?.credentialModes.find((mode) => mode.id === defaultSourceSetupCredentialMode(sourceType))?.label ?? "Runtime credentials";
}

export function connectionTypeCards(sourceType: SourceType): ConnectionTypeCardModel[] {
  return [
    {
      id: "direct",
      title: "Cloud direct connection",
      subtitle: "Connect from Foundry to a cloud or allowlisted endpoint.",
      diagram: ["cloud", "target"],
      rows: [
        { icon: "globe-network", tone: "success", text: "Use for cloud databases, object stores, SaaS APIs, and public endpoints." },
        { icon: "shield", tone: "success", text: "Requires an allowlist or egress policy when the source restricts inbound access." },
        { icon: "refresh", tone: "success", text: "Automatically managed by the Foundry runtime." },
        { icon: "info-sign", tone: "neutral", text: "Data flows through governed Foundry infrastructure without operating connector infrastructure yourself." }
      ],
      requirements: [
        "A cloud or public endpoint reachable from Foundry.",
        "A configured egress policy when the source requires outbound access.",
        "Source credentials stored in the platform secret boundary."
      ]
    },
    {
      id: "agent",
      title: "Private network via Agent proxy",
      subtitle: "Route Foundry worker traffic through an Agent near your systems.",
      diagram: ["cloud", "agent", "target"],
      rows: [
        { icon: "globe-network", tone: "success", text: "Can connect to a source on a public network." },
        { icon: "diagram-tree", tone: "success", text: "Can connect to private networks or on-premises data sources." },
        { icon: "refresh", tone: "neutral", text: "Agent proxy upgrades and network policy are managed with the customer environment." },
        { icon: "info-sign", tone: "neutral", text: "The Foundry worker executes the connector; Agent proxy forwards network traffic only." }
      ],
      requirements: [
        "An Agent proxy installed on a host that can reach your data source and Foundry.",
        "A network route from the Agent to the source.",
        "If no Agent exists, create one in the next step."
      ]
    }
  ];
}
