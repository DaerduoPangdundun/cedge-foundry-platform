import type {
  BusinessCapability,
  BusinessCapabilityValidationIssue,
  BusinessCapabilityValidationResult
} from "#shared/business-capability";
import type { ActionTypeRegistryResponse } from "#shared/actions";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type { MarketplaceProduct } from "#shared/marketplace";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { PlatformRuntimeMetadata } from "../platform_runtime_core.js";
import type { PlatformRuntimeScenarioAsset } from "../platform_runtime_metadata.js";
import type { PlatformObjectOntologyValidationResult, PlatformToolService } from "../platform_runtime_services.js";
import type { PlatformActionRegistryValidationResult } from "../../../actions/validation/platform_action_registry_validation.js";

interface BusinessCapabilityValidationContext {
  metadata: PlatformRuntimeMetadata;
  ontology?: OntologyRegistryResponse;
  actions?: ActionTypeRegistryResponse;
  dataConnection?: DataConnectionRegistryResponse;
  marketplaceProducts?: MarketplaceProduct[];
  tools?: PlatformToolService;
  scenarioIds?: string[];
  objectValidation?: PlatformObjectOntologyValidationResult;
  actionValidation?: PlatformActionRegistryValidationResult;
}

interface KnownReferenceSets {
  objectTypes: Set<string>;
  links: Set<string>;
  dataSources: Set<string>;
  toolboxes: Set<string>;
  tools: Set<string>;
  actionTypes: Set<string>;
  scenarios: Set<string>;
  marketplaceProducts: Set<string>;
  frontendSections: Set<string>;
  dataConnectionSources: Set<string>;
  dataConnectionSyncs: Set<string>;
  dataConnectionAgents: Set<string>;
  dataConnectionWebhooks: Set<string>;
}

type BusinessCapabilityArrayField =
  | "objectTypes"
  | "links"
  | "dataSources"
  | "toolboxes"
  | "tools"
  | "actionTypes"
  | "scenarios"
  | "marketplaceProducts"
  | "frontendSections"
  | "dataConnectionSources"
  | "dataConnectionSyncs"
  | "dataConnectionAgents"
  | "dataConnectionWebhooks";

const RUNTIME_ROUTE_REFERENCES = [
  "/api/runtime",
  "/api/runtime/presets",
  "/api/runtime/plugins",
  "/api/runtime/capabilities",
  "/api/runtime/business-capabilities/validation"
];

function unique(items: string[]): string[] {
  return [...new Set(items.filter((item) => item.trim()))];
}

function scenarioIds(items: PlatformRuntimeScenarioAsset[]): string[] {
  return unique(items.flatMap((item) => [item.id, item.scenarioId]));
}

function toolReferenceSets(tools: PlatformToolService | undefined): Pick<KnownReferenceSets, "toolboxes" | "tools"> {
  if (!tools) {
    return {
      toolboxes: new Set(),
      tools: new Set()
    };
  }
  const toolboxIds = new Set<string>();
  const toolNames = new Set<string>();
  for (const toolbox of tools.listToolboxes()) {
    toolboxIds.add(toolbox.id);
    const toolboxTools = tools.listByToolbox(toolbox.id);
    for (const tool of toolboxTools?.tools ?? []) {
      toolNames.add(tool.name);
    }
  }
  return {
    toolboxes: toolboxIds,
    tools: toolNames
  };
}

function buildKnownReferenceSets(context: BusinessCapabilityValidationContext): KnownReferenceSets {
  const toolSets = toolReferenceSets(context.tools);
  const routeTools = [
    ...RUNTIME_ROUTE_REFERENCES,
    ...(context.metadata.capabilityDescriptors?.flatMap((item) => item.routes ?? []) ?? [])
  ];
  return {
    objectTypes: new Set(context.ontology?.objectTypes.map((item) => item.id) ?? []),
    links: new Set(context.ontology?.links.map((item) => item.id) ?? []),
    dataSources: new Set(context.ontology?.dataSources.map((item) => item.id) ?? []),
    toolboxes: toolSets.toolboxes,
    tools: new Set([...toolSets.tools, ...routeTools]),
    actionTypes: new Set(context.actions?.actionTypes.map((item) => item.id) ?? []),
    scenarios: new Set([...scenarioIds(context.metadata.scenarioAssets ?? []), ...(context.scenarioIds ?? [])]),
    marketplaceProducts: new Set(context.marketplaceProducts?.map((item) => item.productId) ?? []),
    frontendSections: new Set([
      "overview",
      "home",
      "files",
      "search",
      "assist",
      ...context.metadata.sections.map((item) => item.id),
      ...context.metadata.applications.map((item) => item.id),
      ...context.metadata.sections.map((item) => item.section).filter((item): item is string => Boolean(item)),
      ...context.metadata.applications.map((item) => item.section).filter((item): item is string => Boolean(item))
    ]),
    dataConnectionSources: new Set(context.dataConnection?.sources.map((item) => item.id) ?? []),
    dataConnectionSyncs: new Set(context.dataConnection?.syncs.map((item) => item.id) ?? []),
    dataConnectionAgents: new Set(context.dataConnection?.agents.map((item) => item.id) ?? []),
    dataConnectionWebhooks: new Set(context.dataConnection?.webhooks.map((item) => item.id) ?? [])
  };
}

function issue(
  capability: BusinessCapability,
  field: keyof BusinessCapability,
  value: string,
  severity: BusinessCapabilityValidationIssue["severity"],
  message: string
): BusinessCapabilityValidationIssue {
  return {
    capabilityId: capability.id,
    field,
    value,
    severity,
    message
  };
}

function validateReferences(
  capability: BusinessCapability,
  field: BusinessCapabilityArrayField,
  known: Set<string>,
  severity: BusinessCapabilityValidationIssue["severity"]
): BusinessCapabilityValidationIssue[] {
  const values = Array.isArray(capability[field]) ? capability[field] : [];
  const issues: BusinessCapabilityValidationIssue[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      issues.push(issue(capability, field, value, "warning", `Duplicate ${field} reference: ${value}`));
    }
    seen.add(value);
    if (!known.has(value)) {
      issues.push(issue(capability, field, value, severity, `Unknown ${field} reference: ${value}`));
    }
  }
  return issues;
}

function externalIssue(
  capabilityId: string,
  field: keyof BusinessCapability,
  value: string,
  severity: BusinessCapabilityValidationIssue["severity"],
  message: string
): BusinessCapabilityValidationIssue {
  return {
    capabilityId,
    field,
    value,
    severity,
    message
  };
}

function validateDataConnectionReferences(
  context: BusinessCapabilityValidationContext,
  known: KnownReferenceSets
): BusinessCapabilityValidationIssue[] {
  const registry = context.dataConnection;
  if (!registry) return [];
  const issues: BusinessCapabilityValidationIssue[] = [];
  for (const source of registry.sources) {
    for (const dataSourceId of source.ontologyDataSources) {
      if (!known.dataSources.has(dataSourceId)) {
        issues.push(externalIssue(
          "data-connection",
          "dataSources",
          dataSourceId,
          "error",
          `Data Connection source ${source.id} references unknown ontology data source: ${dataSourceId}`
        ));
      }
    }
  }
  for (const webhook of registry.webhooks) {
    for (const actionTypeId of webhook.actionTypes) {
      if (!known.actionTypes.has(actionTypeId)) {
        issues.push(externalIssue(
          "data-connection",
          "actionTypes",
          actionTypeId,
          "error",
          `Data Connection webhook ${webhook.id} references unknown action type: ${actionTypeId}`
        ));
      }
    }
  }
  return issues;
}

function validateCapabilityShape(capability: BusinessCapability): BusinessCapabilityValidationIssue[] {
  const issues: BusinessCapabilityValidationIssue[] = [];
  if (!capability.id.trim()) {
    issues.push(issue(capability, "frontendSections", capability.id, "error", "Capability id must not be empty."));
  }
  if (!capability.gaps.length) {
    issues.push(issue(capability, "gaps", "", "warning", "Capability should document current gaps."));
  }
  if (!capability.nextActions.length) {
    issues.push(issue(capability, "nextActions", "", "warning", "Capability should document next actions."));
  }
  return issues;
}

function validateObjectOntologyReferences(
  context: BusinessCapabilityValidationContext
): BusinessCapabilityValidationIssue[] {
  const validation = context.objectValidation;
  if (!validation) return [];
  return validation.issues.map((item) => externalIssue(
    "objects",
    objectValidationCapabilityField(item.field),
    item.value,
    item.severity,
    item.message
  ));
}

function objectValidationCapabilityField(
  field: PlatformObjectOntologyValidationResult["issues"][number]["field"]
): keyof BusinessCapability {
  if (field === "properties" || field === "providers") return "objectTypes";
  return field;
}

function validateActionRegistryReferences(
  context: BusinessCapabilityValidationContext
): BusinessCapabilityValidationIssue[] {
  const validation = context.actionValidation;
  if (!validation) return [];
  return validation.issues.map((item) => externalIssue(
    "actions",
    actionValidationCapabilityField(item.field),
    item.value,
    item.severity,
    item.message
  ));
}

function actionValidationCapabilityField(
  field: PlatformActionRegistryValidationResult["issues"][number]["field"]
): keyof BusinessCapability {
  if (field === "objectTypes") return "objectTypes";
  if (field === "toolboxes") return "toolboxes";
  return "actionTypes";
}

export function validateBusinessCapabilities(
  context: BusinessCapabilityValidationContext
): BusinessCapabilityValidationResult {
  const capabilities = context.metadata.businessCapabilities ?? [];
  const known = buildKnownReferenceSets(context);
  const issues = capabilities.flatMap((capability) => [
    ...validateCapabilityShape(capability),
    ...validateReferences(capability, "objectTypes", known.objectTypes, "error"),
    ...validateReferences(capability, "links", known.links, "error"),
    ...validateReferences(capability, "dataSources", known.dataSources, "error"),
    ...validateReferences(capability, "toolboxes", known.toolboxes, "warning"),
    ...validateReferences(capability, "tools", known.tools, "warning"),
    ...validateReferences(capability, "actionTypes", known.actionTypes, "error"),
    ...validateReferences(capability, "scenarios", known.scenarios, "warning"),
    ...validateReferences(capability, "marketplaceProducts", known.marketplaceProducts, "error"),
    ...validateReferences(capability, "frontendSections", known.frontendSections, "warning"),
    ...validateReferences(capability, "dataConnectionSources", known.dataConnectionSources, "error"),
    ...validateReferences(capability, "dataConnectionSyncs", known.dataConnectionSyncs, "error"),
    ...validateReferences(capability, "dataConnectionAgents", known.dataConnectionAgents, "error"),
    ...validateReferences(capability, "dataConnectionWebhooks", known.dataConnectionWebhooks, "error")
  ]);
  issues.push(...validateDataConnectionReferences(context, known));
  issues.push(...validateObjectOntologyReferences(context));
  issues.push(...validateActionRegistryReferences(context));
  const errors = issues.filter((item) => item.severity === "error").length;
  const warnings = issues.filter((item) => item.severity === "warning").length;
  return {
    ok: errors === 0,
    generatedAt: new Date().toISOString(),
    summary: {
      capabilities: capabilities.length,
      errors,
      warnings
    },
    issues
  };
}
