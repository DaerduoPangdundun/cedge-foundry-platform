import type {
  AnalysisObjectMetric,
  AnalysisObjectSetReference,
  AnalysisRelationshipMetric,
  AnalysisScenarioMetric,
  AnalysisWorkspaceResponse
} from "#shared/analysis";
import type { LocalizedText, OntologyRegistryResponse } from "#shared/ontology";
import type {
  PlatformAnalysisService,
  PlatformAnalysisWorkspaceOptions,
  PlatformAiService,
  PlatformObjectService,
  PlatformObjectQueryRequest,
  PlatformObjectQueryResponse,
  PlatformObjectSetAccessMode,
  PlatformObjectSetAccessRequest,
  PlatformObjectSetSaveRequest,
  PlatformObjectSetQueryResponse,
  PlatformOntologyService,
  PlatformSavedObjectSetRecord
} from "../../core/runtime/platform_runtime_services.js";
import {
  ontologyLinkReferencesObjectType,
  ontologyQueryPatternReferencesObjectType,
  resolveOntologyObjectTypeEndpointId
} from "../../ontology/registry/platform_ontology_endpoints.js";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";

type OntologyObjectType = OntologyRegistryResponse["objectTypes"][number];
type OntologyLinkType = OntologyRegistryResponse["links"][number];
type OntologyQueryPattern = OntologyRegistryResponse["queryPatterns"][number];
type PlatformScenario = Awaited<ReturnType<PlatformAiService["scenarios"]>>["scenarios"][number];

export interface PlatformAnalysisServiceDependencies {
  ontology: PlatformOntologyService;
  objects?: PlatformObjectService;
  ai?: PlatformAiService;
}

const DEFAULT_ANALYSIS_OBJECT_SET_LIMIT = 100;
const ANALYSIS_OBJECT_SET_OWNER = "analysis";
const ANALYSIS_OBJECT_SET_SECURITY_POLICY = "analysis-default";
export const PLATFORM_ANALYSIS_OBJECT_METRIC_CONCURRENCY = 4;

function nowIso(): string {
  return new Date().toISOString();
}

function unique(values: Array<string | undefined>): string[] {
  return Array.from(new Set(values.filter((value): value is string => Boolean(value && value.trim()))));
}

function addWarning(warnings: string[], message: string): void {
  if (!warnings.includes(message)) {
    warnings.push(message);
  }
}

function localizedText(value: LocalizedText | undefined, locale?: string): string | undefined {
  if (typeof value === "string") return value;
  if (!value) return undefined;
  return (locale ? value.translations?.[locale] : undefined) ?? value.default;
}

function objectTypeTitle(objectType: OntologyObjectType, locale?: string): string {
  return localizedText(objectType.label, locale) ?? objectType.id;
}

function analysisSavedObjectSetId(objectTypeId: string, options: PlatformAnalysisWorkspaceOptions = {}): string {
  const scope = [options.projectId, options.resourceId, options.resourceType].filter(Boolean).join(":");
  const stable = [scope, objectTypeId].filter(Boolean).join(":").replace(/[^A-Za-z0-9_.:-]/g, "_") || "unknown";
  return `analysis-object-set:${stable}`;
}

function analysisObjectSetAccess(
  options: PlatformAnalysisWorkspaceOptions,
  mode: PlatformObjectSetAccessMode
): PlatformObjectSetAccessRequest | undefined {
  if (
    !options.organizationId
    && !options.spaceId
    && !options.principal
    && !options.projectId
    && !options.resourceId
    && !options.resourceType
    && !options.scope
  ) return undefined;
  return {
    mode,
    ...(options.organizationId ? { organizationId: options.organizationId } : {}),
    ...(options.spaceId ? { spaceId: options.spaceId } : {}),
    ...(options.principal ? { principal: options.principal } : {}),
    ...(options.projectId ? { projectId: options.projectId } : {}),
    ...(options.resourceId ? { resourceId: options.resourceId } : {}),
    ...(options.resourceType ? { resourceType: options.resourceType } : {}),
    ...(options.scope ? { scope: options.scope } : {})
  };
}

function analysisObjectQuery(
  objectType: OntologyObjectType,
  options: PlatformAnalysisWorkspaceOptions
): PlatformObjectQueryRequest {
  return {
    objectTypeId: objectType.id,
    limit: Math.max(1, Math.min(options.objectSetLimit ?? DEFAULT_ANALYSIS_OBJECT_SET_LIMIT, 100)),
    ...(options.projectId ? { projectId: options.projectId } : {}),
    ...(options.resourceId ? { resourceId: options.resourceId } : {}),
    ...(options.resourceType ? { resourceType: options.resourceType } : {})
  };
}

function objectSetReference(record: PlatformSavedObjectSetRecord): AnalysisObjectSetReference {
  return {
    savedObjectSetId: record.objectSetId,
    sourceObjectSetId: record.sourceObjectSetId,
    objectTypeId: record.objectTypeId,
    total: record.total,
    membershipVersion: record.membershipVersion,
    savedAt: record.savedAt,
    updatedAt: record.updatedAt,
    securityPolicyId: record.securityPolicyId
  };
}

function transientObjectSetReference(response: PlatformObjectSetQueryResponse): AnalysisObjectSetReference {
  return {
    sourceObjectSetId: response.objectSetId,
    objectTypeId: response.objectTypeId,
    total: response.total,
    membershipVersion: `transient:${response.objectSetId}:${response.total}:${response.generatedAt}`
  };
}

function transientObjectQueryReference(response: PlatformObjectQueryResponse): AnalysisObjectSetReference {
  const sourceObjectSetId = analysisSavedObjectSetId(response.objectTypeId ?? "query");
  return {
    sourceObjectSetId,
    objectTypeId: response.objectTypeId,
    total: response.total,
    membershipVersion: `transient:${sourceObjectSetId}:${response.total}:${response.generatedAt}`
  };
}

async function ensureAnalysisObjectSet(
  objectType: OntologyObjectType,
  objects: PlatformObjectService | undefined,
  options: PlatformAnalysisWorkspaceOptions,
  warnings: string[]
): Promise<AnalysisObjectSetReference | undefined> {
  if (!objects) {
    addWarning(warnings, "core.objects is unavailable; analysis object sets were not materialized.");
    return undefined;
  }
  const query = analysisObjectQuery(objectType, options);
  const readAccess = analysisObjectSetAccess(options, "read");
  if (!options.persistObjectSets) {
    try {
      return transientObjectQueryReference(await objects.query(query, readAccess));
    } catch {
      addWarning(warnings, `analysis ObjectSet query failed for object type ${objectType.id}.`);
      return undefined;
    }
  }

  const objectSetId = analysisSavedObjectSetId(objectType.id, options);
  try {
    const existing = await objects.getSavedObjectSet?.(objectSetId, readAccess);
    if (existing?.objectSet && existing.access?.ok !== false) {
      return objectSetReference(existing.objectSet);
    }
    if (existing?.access?.ok === false) {
      addWarning(warnings, `saved analysis ObjectSet ${objectSetId} is outside the current project scope; a scoped ObjectSet will be materialized.`);
    }
  } catch {
    addWarning(warnings, "saved ObjectSet lookup failed; analysis will attempt to materialize a fresh object set.");
  }

  const request: PlatformObjectSetSaveRequest = {
    objectSetId,
    name: `${objectTypeTitle(objectType, options.locale)} Analysis ObjectSet`,
    description: "Backend materialized ObjectSet for the Analysis workspace.",
    owner: ANALYSIS_OBJECT_SET_OWNER,
    ...(options.projectId ? { projectId: options.projectId } : {}),
    ...(options.resourceId ? { resourceId: options.resourceId } : {}),
    ...(options.resourceType ? { resourceType: options.resourceType } : {}),
    query,
    securityPolicyId: ANALYSIS_OBJECT_SET_SECURITY_POLICY
  };

  try {
    if (objects.saveObjectSet) {
      const response = await objects.saveObjectSet(request, analysisObjectSetAccess(options, "write"));
      return objectSetReference(response.objectSet);
    }
    addWarning(warnings, "core.objects does not support saved ObjectSets; analysis is using transient ObjectSet references.");
    const response = await objects.objectSet(request.query, readAccess);
    return transientObjectSetReference(response);
  } catch {
    addWarning(warnings, `analysis ObjectSet materialization failed for object type ${objectType.id}.`);
    return undefined;
  }
}

function scenarioObjectTypeIds(scenario: PlatformScenario): string[] {
  return unique([
    scenario.ontology?.primaryObjectType,
    ...(scenario.ontology?.objectTypeIds ?? [])
  ]);
}

function scenarioLinkTypeIds(scenario: PlatformScenario): string[] {
  return unique(scenario.ontology?.linkTypeIds ?? []);
}

function scenarioActionTypeIds(scenario: PlatformScenario): string[] {
  return unique(scenario.ontology?.actionTypeIds ?? []);
}

async function buildScenarioMetrics(
  ai: PlatformAiService | undefined,
  options: PlatformAnalysisWorkspaceOptions,
  warnings: string[]
): Promise<AnalysisScenarioMetric[]> {
  if (!ai) return [];
  try {
    const response = await ai.scenarios(options);
    return response.scenarios.map((scenario) => ({
      scenarioId: scenario.id,
      title: scenario.title ?? scenario.id,
      status: scenario.status,
      riskLevel: scenario.riskLevel,
      writeCapable: scenario.writeCapable,
      primaryObjectTypeId: scenario.ontology?.primaryObjectType,
      objectTypeIds: scenarioObjectTypeIds(scenario),
      linkTypeIds: scenarioLinkTypeIds(scenario),
      actionTypeIds: scenarioActionTypeIds(scenario)
    }));
  } catch {
    addWarning(warnings, "core.ai-scenarios is unavailable; scenario metrics were omitted from Analysis.");
    return [];
  }
}

function queryPatternsForObject(
  objectType: OntologyObjectType,
  links: OntologyLinkType[],
  queryPatterns: OntologyQueryPattern[]
): OntologyQueryPattern[] {
  const linkIds = new Set(links
    .filter((link) => ontologyLinkReferencesObjectType(objectType, link))
    .map((link) => link.id));
  return queryPatterns.filter((pattern) => ontologyQueryPatternReferencesObjectType(objectType, pattern, linkIds));
}

function queryPatternsForLink(
  link: OntologyLinkType,
  queryPatterns: OntologyQueryPattern[]
): OntologyQueryPattern[] {
  return queryPatterns.filter((pattern) => pattern.traverses.includes(link.id));
}

async function buildObjectMetric(
  objectType: OntologyObjectType,
  registry: OntologyRegistryResponse,
  scenarioMetrics: AnalysisScenarioMetric[],
  dependencies: PlatformAnalysisServiceDependencies,
  options: PlatformAnalysisWorkspaceOptions,
  warnings: string[]
): Promise<AnalysisObjectMetric> {
  const links = registry.links.filter((link) => ontologyLinkReferencesObjectType(objectType, link));
  const queryPatterns = queryPatternsForObject(objectType, registry.links, registry.queryPatterns);
  const objectSet = await ensureAnalysisObjectSet(objectType, dependencies.objects, options, warnings);
  const scenarioIds = scenarioMetrics
    .filter((scenario) => scenario.objectTypeIds.includes(objectType.id) || scenario.primaryObjectTypeId === objectType.id)
    .map((scenario) => scenario.scenarioId);

  return {
    objectTypeId: objectType.id,
    label: objectType.label,
    description: objectType.description,
    category: objectType.category,
    propertyCount: objectType.properties.length,
    linkCount: links.length,
    implementedLinkCount: links.filter((link) => link.implemented).length,
    sourceCount: unique(objectType.dataSources).length,
    sampleCount: objectSet?.total ?? objectType.sampleCount ?? objectType.sampleIds?.length ?? 0,
    dataSourceIds: unique(objectType.dataSources),
    queryPatternIds: queryPatterns.map((pattern) => pattern.id),
    scenarioIds,
    linkTypeIds: links.map((link) => link.id),
    ...(objectSet ? { objectSet } : {})
  };
}

function buildRelationshipMetric(
  link: OntologyLinkType,
  registry: OntologyRegistryResponse,
  queryPatterns: OntologyQueryPattern[],
  scenarioMetrics: AnalysisScenarioMetric[]
): AnalysisRelationshipMetric {
  const linkedPatterns = queryPatternsForLink(link, queryPatterns);
  return {
    linkTypeId: link.id,
    label: link.label,
    description: link.description,
    fromObjectTypeId: resolveOntologyObjectTypeEndpointId(registry.objectTypes, link.from) ?? link.from,
    toObjectTypeId: resolveOntologyObjectTypeEndpointId(registry.objectTypes, link.to) ?? link.to,
    cardinality: link.cardinality,
    implemented: link.implemented,
    sampleCount: link.sampleCount ?? 0,
    dataSourceIds: unique(link.dataSources),
    queryPatternIds: linkedPatterns.map((pattern) => pattern.id),
    scenarioIds: scenarioMetrics
      .filter((scenario) => scenario.linkTypeIds.includes(link.id))
      .map((scenario) => scenario.scenarioId)
  };
}

export function createPlatformAnalysisService(
  dependencies: PlatformAnalysisServiceDependencies
): PlatformAnalysisService {
  return {
    workspace: async (options = {}) => {
      const warnings: string[] = [];
      const registry = dependencies.ontology.registry();
      const scenarioMetrics = await buildScenarioMetrics(dependencies.ai, options, warnings);
      const objectMetricResults = await mapWithConcurrency(
        registry.objectTypes,
        PLATFORM_ANALYSIS_OBJECT_METRIC_CONCURRENCY,
        async (objectType) => {
          const objectWarnings: string[] = [];
          const metric = await buildObjectMetric(
            objectType,
            registry,
            scenarioMetrics,
            dependencies,
            options,
            objectWarnings
          );
          return { metric, warnings: objectWarnings };
        }
      );
      for (const result of objectMetricResults) {
        for (const warning of result.warnings) addWarning(warnings, warning);
      }
      const objectMetrics = objectMetricResults.map((result) => result.metric);
      const relationshipMetrics = registry.links.map((link) =>
        buildRelationshipMetric(link, registry, registry.queryPatterns, scenarioMetrics)
      );
      const savedObjectSets = objectMetrics.filter((metric) => metric.objectSet?.savedObjectSetId).length;

      return {
        ok: true,
        kind: "analysis_workspace",
        generatedAt: nowIso(),
        ontologyVersion: registry.version,
        summary: {
          objectTypes: registry.objectTypes.length,
          links: registry.links.length,
          dataSources: registry.dataSources.length,
          queryPatterns: registry.queryPatterns.length,
          scenarios: scenarioMetrics.length,
          savedObjectSets,
          totalSamples: objectMetrics.reduce((sum, metric) => sum + metric.sampleCount, 0)
        },
        objectMetrics,
        relationshipMetrics,
        scenarioMetrics,
        objects: objectMetrics,
        relationships: relationshipMetrics,
        scenarios: scenarioMetrics,
        warnings
      };
    }
  };
}
