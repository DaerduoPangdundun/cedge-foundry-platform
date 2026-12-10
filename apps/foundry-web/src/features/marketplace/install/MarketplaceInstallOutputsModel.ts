import type { MessageKey } from "../../../i18n";
import type {
  MarketplaceAgentResourceDefinition,
  MarketplaceModelResourceDefinition,
  MarketplaceProduct,
  MarketplaceResourceInstallStrategy,
  MarketplaceResourceKind
} from "../../../shared/types";
import {
  contentOrder,
  marketplaceContentLabels,
  marketplaceProductContentResources,
  type MarketplaceContentKey
} from "../model/MarketplaceModel";

export type MarketplaceOutputKind = MarketplaceContentKey | MarketplaceResourceKind;

export interface MarketplaceInstallOutputKindOption {
  kind: MarketplaceOutputKind;
  kindLabelKey?: MessageKey;
  label?: string;
}

export interface MarketplaceInstallOutputItem {
  id: string;
  productId: string;
  productName: string;
  kind: MarketplaceOutputKind;
  kindLabelKey?: MessageKey;
  kindLabel?: string;
  icon: string;
  label: string;
  resourceKey: string;
  strategy?: MarketplaceResourceInstallStrategy;
  configuration: Array<{ label: string; value: string }>;
  upstream: string[];
  warningKeys: MessageKey[];
  warningMessages: string[];
}

export function marketplaceInstallOutputItems(
  product: MarketplaceProduct
): MarketplaceInstallOutputItem[] {
  if (product.resourceManifest) {
    return product.resourceManifest.resources.map((resource) => ({
      id: `${product.productId}:${resource.kind}:${resource.resourceId}`,
      productId: product.productId,
      productName: product.name,
      kind: resource.kind,
      kindLabel: resourceKindLabel(resource.kind),
      icon: resourceKindIcon(resource.kind),
      label: resource.label || resource.resourceId,
      resourceKey: `${resource.kind}:${resource.resourceId}`,
      strategy: resource.strategy,
      configuration: resourceConfiguration(resource),
      upstream: resource.dependencies,
      warningKeys: resource.strategy === "metadata_only"
        ? ["marketplace.outputWarningMetadataOnly"]
        : [],
      warningMessages: []
    }));
  }
  return contentOrder.flatMap((contentType) => {
    const labels = marketplaceContentLabels(product, contentType.key);
    return marketplaceProductContentResources(product, contentType.key).map((resource, index) => ({
      id: `${product.productId}:${contentType.key}:${resourceId(resource, labels[index]!, index)}`,
      productId: product.productId,
      productName: product.name,
      kind: contentType.key,
      kindLabelKey: contentType.labelKey,
      icon: contentType.icon,
      label: labels[index]!,
      resourceKey: `${contentType.key}:${resourceId(resource, labels[index]!, index)}`,
      ...resourceDetails(contentType.key, resource, index)
    }));
  });
}

export function marketplaceInstallOutputKindOptions(
  outputs: MarketplaceInstallOutputItem[]
): MarketplaceInstallOutputKindOption[] {
  const options = new Map<MarketplaceOutputKind, MarketplaceInstallOutputKindOption>();
  for (const output of outputs) {
    if (options.has(output.kind)) continue;
    options.set(output.kind, {
      kind: output.kind,
      ...(output.kindLabelKey ? { kindLabelKey: output.kindLabelKey } : {}),
      ...(output.kindLabel ? { label: output.kindLabel } : {})
    });
  }
  return [...options.values()];
}

export function filterMarketplaceInstallOutputs(
  outputs: MarketplaceInstallOutputItem[],
  query: string,
  kind: MarketplaceOutputKind | "all"
): MarketplaceInstallOutputItem[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  return outputs.filter((output) =>
    (kind === "all" || output.kind === kind)
    && (
      !normalizedQuery
      || [output.label, output.productName, output.kind, ...output.upstream]
        .some((value) => value.toLocaleLowerCase().includes(normalizedQuery))
    )
  );
}

export function groupMarketplaceInstallOutputs(
  outputs: MarketplaceInstallOutputItem[],
  groupBy: "type" | "product"
): Array<{ id: string; labelKey?: MessageKey; label?: string; outputs: MarketplaceInstallOutputItem[] }> {
  const groups = new Map<string, MarketplaceInstallOutputItem[]>();
  for (const output of outputs) {
    const key = groupBy === "type" ? output.kind : output.productId;
    groups.set(key, [...(groups.get(key) ?? []), output]);
  }
  return [...groups.entries()].map(([id, groupedOutputs]) => ({
    id,
    ...(groupBy === "type"
      ? groupedOutputs[0]?.kindLabelKey
        ? { labelKey: groupedOutputs[0].kindLabelKey }
        : { label: groupedOutputs[0]?.kindLabel ?? id }
      : { label: groupedOutputs[0]?.productName ?? id }),
    outputs: groupedOutputs
  }));
}

function resourceDetails(
  kind: MarketplaceContentKey,
  resource: unknown,
  index: number
): Pick<MarketplaceInstallOutputItem, "configuration" | "upstream" | "warningKeys" | "warningMessages"> {
  if (kind === "ontologyObjects" && isRecord(resource)) {
    const definition = isRecord(resource.definition) ? resource.definition : {};
    const dataSources = stringArray(definition.dataSources);
    const properties = Array.isArray(definition.properties) ? definition.properties : [];
    const datasourceMode = stringValue(resource.datasourceMode);
    return {
      configuration: compactConfiguration([
        ["API name", stringValue(definition.id)],
        ["Primary key", stringValue(definition.primaryKey)],
        ["Display field", stringValue(definition.displayField)],
        ["Datasource mode", datasourceMode],
        ["Properties", String(properties.length)]
      ]),
      upstream: dataSources,
      warningKeys: datasourceMode === "streaming"
        ? ["marketplace.outputWarningStreaming"]
        : [],
      warningMessages: []
    };
  }
  if (kind === "actionTypes" && isRecord(resource)) {
    const definition = isRecord(resource.definition) ? resource.definition : {};
    const dependencies = isRecord(resource.dependencies) ? resource.dependencies : {};
    return {
      configuration: compactConfiguration([
        ["API name", stringValue(definition.id)],
        ["Execution mode", stringValue(definition.executionMode)],
        ["Approval", definition.approvalRequired === true ? "Required" : "Not required"]
      ]),
      upstream: uniqueStrings(Object.values(dependencies).flatMap((value) => stringArray(value))),
      warningKeys: [],
      warningMessages: []
    };
  }
  const value = typeof resource === "string" ? resource : `output-${index + 1}`;
  return {
    configuration: [{ label: "Identifier", value }],
    upstream: [],
    warningKeys: [],
    warningMessages: []
  };
}

function resourceConfiguration(resource: {
  resourceId: string;
  strategy: MarketplaceResourceInstallStrategy;
  required: boolean;
  model?: MarketplaceModelResourceDefinition;
  agent?: MarketplaceAgentResourceDefinition;
}): MarketplaceInstallOutputItem["configuration"] {
  const model = resource.model;
  const agent = resource.agent;
  return [
    { label: "Identifier", value: resource.resourceId },
    { label: "Materialization", value: resource.strategy },
    { label: "Required", value: resource.required ? "Yes" : "No" },
    ...(model ? [
      { label: "Provider", value: model.provider },
      { label: "Model", value: model.model },
      ...(model.providerConnectionId
        ? [{ label: "Provider connection", value: model.providerConnectionId }]
        : []),
      { label: "Capabilities", value: model.capabilities.join(", ") },
      { label: "Activation", value: "Registered disabled until AIP Control authorization" }
    ] : []),
    ...(agent ? [
      { label: "Agent type", value: agent.agentType === "assist" ? "Chatbot" : "Agent" },
      { label: "Model", value: agent.model },
      { label: "Variables", value: String(agent.variables?.length ?? 0) },
      { label: "Tools", value: String(agent.tools?.length ?? 0) },
      { label: "Publication", value: "Draft created; publish through Agent Studio review" }
    ] : [])
  ];
}

function resourceKindLabel(kind: MarketplaceResourceKind): string {
  return {
    ontology_object_type: "Ontology object",
    ontology_link: "Ontology link",
    action_type: "Action",
    workshop_module: "Workshop module",
    toolbox: "Toolbox",
    scenario: "Scenario",
    vertex_graph: "Vertex graph",
    code_template: "Code template",
    data_source: "Datasource",
    data_pipeline: "Pipeline",
    function: "Function",
    runtime_plugin: "Runtime plugin",
    agent: "Agent",
    chatbot: "Chatbot",
    model: "Model",
    media: "Media",
    document: "Document",
    developer_application: "Developer application"
  }[kind];
}

function resourceKindIcon(kind: MarketplaceResourceKind): string {
  if (kind === "ontology_object_type") return "cube";
  if (kind === "ontology_link") return "diagram-tree";
  if (kind === "action_type") return "endorsed";
  if (kind === "data_source") return "database";
  if (kind === "data_pipeline") return "flows";
  if (kind === "developer_application") return "application";
  if (kind === "code_template") return "code";
  if (kind === "scenario") return "flows";
  if (kind === "function") return "function";
  return "box";
}

function resourceId(resource: unknown, fallback: string, index: number): string {
  if (typeof resource === "string") return resource;
  if (isRecord(resource)) {
    const definition = isRecord(resource.definition) ? resource.definition : {};
    return stringValue(definition.id)
      || stringValue(resource.id)
      || stringValue(resource.mediaId)
      || stringValue(resource.documentId)
      || stringValue(resource.applicationId)
      || fallback;
  }
  return fallback || `output-${index + 1}`;
}

function compactConfiguration(
  entries: Array<[string, string]>
): Array<{ label: string; value: string }> {
  return entries
    .filter(([, value]) => Boolean(value))
    .map(([label, value]) => ({ label, value }));
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))].sort();
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
