import type {
  OntologyObjectTypeDefinition,
  OntologyRegistryResponse
} from "#shared/ontology";
import type { PlatformFoundryConfigService } from "../../core/runtime/platform_runtime_services.js";
import type { FoundryConfigDraftRecord } from "../../platform/foundry-config/contracts/foundry_config_types.js";
import {
  compareFoundryConfigPublishedHistory,
  foundryConfigPublishedAt,
  listFoundryConfigPublishedHistory
} from "../../platform/foundry-config/history/foundry_config_published_history.js";
import { foundryConfigOntologyDefinitionProjectionOperation } from "../../platform/foundry-config/projection/foundry_config_ontology_projection.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformOntologyPromotionValidationIssue } from "../promotion/platform_ontology_promotion_validation.js";
import { definitionSpaceId, projectScopeMatches, valueTypeFromPayload } from "../promotion/platform_ontology_promotion_validation_payload.js";
import { scopeOntologyRegistryForProject } from "../registry/registry_route_model.js";
import type { PlatformOntologyDefinitionReplaceOperation } from "./platform_ontology_definition_persistence.js";
import { applyPublishedOntologyOverlays } from "./platform_ontology_overlays.js";

export interface HistoricalOntologyScope extends PlatformTenantScope {
  projectId: string;
  resourceId?: string;
  resourceType?: string;
}

const VALUE_TYPE_HISTORY_PAYLOAD_KEYS = ["valueTypes", "deletedValueTypes", "deletedValueTypeIds", "removeValueTypes", "deletions"];

export interface HistoricalOntologyDefinitionSource {
  definitionType: string;
  definitionId: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  draftId: string;
  recordId?: string;
  publishedAt: string;
  publishedVersion?: string;
}

export interface HistoricalOntologyRegistryResult {
  registry?: OntologyRegistryResponse;
  requestedAt: string;
  coverage: "available" | "partial" | "unavailable";
  sources: HistoricalOntologyDefinitionSource[];
  diagnostics: string[];
}

export async function ontologyRegistryForScopeAt(
  foundryConfig: PlatformFoundryConfigService | undefined,
  scope: HistoricalOntologyScope,
  at: string
): Promise<HistoricalOntologyRegistryResult> {
  const requestedAt = normalizedAt(at);
  if (!foundryConfig?.listPublishedDrafts) {
    return {
      requestedAt,
      coverage: "unavailable",
      sources: [],
      diagnostics: ["Immutable Foundry Config Ontology publication snapshots are unavailable; current Ontology definitions were not used."]
    };
  }
  try {
    const tenant = scope.organizationId && scope.spaceId
      ? { organizationId: scope.organizationId, spaceId: scope.spaceId }
      : undefined;
    const replayScope = { ...tenant, projectId: scope.projectId, scope: "project" as const };
    const [objects, ontology, valueTypes] = await Promise.all([
      listFoundryConfigPublishedHistory(foundryConfig, {
        ...tenant,
        kind: "ontology_object_type",
        projectId: scope.projectId,
        publishedAtTo: requestedAt
      }),
      listFoundryConfigPublishedHistory(foundryConfig, {
        ...tenant,
        kind: "ontology",
        projectId: scope.projectId,
        publishedAtTo: requestedAt
      }),
      tenant ? listFoundryConfigPublishedHistory(foundryConfig, {
        ...tenant,
        kind: "ontology",
        payloadKeys: VALUE_TYPE_HISTORY_PAYLOAD_KEYS,
        publishedAtTo: requestedAt
      }) : []
    ]);
    const records = [...objects, ...ontology].sort(compareFoundryConfigPublishedHistory);
    const spaceReplay = tenant ? replaySpaceValueTypes(valueTypes, tenant.spaceId) : undefined;
    const spaceErrors = spaceReplay?.issues.filter((issue) => issue.severity === "error").map((issue) => issue.message) ?? [];
    const latest = records.at(-1);
    const root = `foundry-config://history/${encodeURIComponent(scope.projectId)}/${encodeURIComponent(requestedAt)}`;
    const reconstructed = applyPublishedOntologyOverlays(
      emptyHistoricalOntologyRegistry(root, requestedAt),
      records,
      root,
      {
        ok: spaceErrors.length === 0,
        generatedAt: requestedAt,
        overlays: records.length,
        errors: spaceErrors,
        warnings: spaceReplay?.issues.filter((issue) => issue.severity === "warning").map((issue) => issue.message) ?? [],
        ...(latest?.publishedAt ? { latestPublishedAt: latest.publishedAt } : {}),
        ...(latest?.publishedVersion ? { latestPublishedVersion: latest.publishedVersion } : {})
      },
      replayScope,
      { historicalSpaceValueTypes: spaceReplay?.valueTypes }
    );
    const registry = scopeOntologyRegistryForProject(reconstructed, scope.projectId, scope);
    const diagnostics = registry.configuration.validation.errors.map((message) =>
      `Historical Ontology validation error: ${message}`
    );
    return {
      registry,
      requestedAt,
      coverage: diagnostics.length ? "partial" : "available",
      sources: historicalDefinitionSources(records),
      diagnostics
    };
  } catch (error) {
    return {
      requestedAt,
      coverage: "unavailable",
      sources: [],
      diagnostics: [`Immutable Foundry Config Ontology publication snapshots failed to load: ${error instanceof Error ? error.message : String(error)}. Current Ontology definitions were not used.`]
    };
  }
}

function replaySpaceValueTypes(records: readonly FoundryConfigDraftRecord[], spaceId: string) {
  const active = new Map<string, PlatformOntologyDefinitionReplaceOperation["definitions"][number]>();
  for (const record of records) {
    const operation = foundryConfigOntologyDefinitionProjectionOperation(record);
    if (operation?.kind !== "ontology-definition.projections.replace") continue;
    for (const definition of operation.definitions) {
      if (definition.definitionType !== "value_type") continue;
      if (record.projectId && definition.projectId !== record.projectId) continue;
      const { definitionId, payload } = definition;
      if (payload.deleted === true || payload.operation === "delete") {
        const previous = active.get(definitionId);
        const deletionSpace = definitionSpaceId(payload) ?? definitionSpaceId(record.payload);
        if (!previous || previous.projectId !== definition.projectId) continue;
        if (deletionSpace ? deletionSpace !== spaceId : !projectScopeMatches(previous.payload, definition)) continue;
        active.delete(definitionId);
      } else if (definitionSpaceId(payload) === spaceId) {
        active.set(definitionId, definition);
      }
    }
  }
  const issues: PlatformOntologyPromotionValidationIssue[] = [];
  const valueTypes = [...active.values()].flatMap(({ payload }) => {
    const type = valueTypeFromPayload(payload, issues);
    return type ? [type] : [];
  });
  return { valueTypes, issues };
}

export function historicalOntologySourceForObjectType(
  result: HistoricalOntologyRegistryResult,
  definition: OntologyObjectTypeDefinition
): HistoricalOntologyDefinitionSource | undefined {
  const projectId = definition.projectId ?? definition.projectBinding?.projectId;
  const resourceId = definition.resourceId ?? definition.projectBinding?.resourceId;
  const resourceType = definition.resourceType ?? definition.projectBinding?.resourceType;
  return result.sources.find((source) =>
    source.definitionType === "object_type"
    && source.definitionId === definition.id
    && (source.projectId ?? "") === (projectId ?? "")
    && (source.resourceId ?? "") === (resourceId ?? "")
    && (source.resourceType ?? "") === (resourceType ?? "")
  );
}

export function historicalOntologySourceForDefinition(
  result: HistoricalOntologyRegistryResult,
  definitionType: "link" | "query_pattern",
  definition: { id: string; projectId?: string; resourceId?: string; resourceType?: string; projectBinding?: HistoricalOntologyScope }
): HistoricalOntologyDefinitionSource | undefined {
  const projectId = definition.projectId ?? definition.projectBinding?.projectId;
  const resourceId = definition.resourceId ?? definition.projectBinding?.resourceId;
  const resourceType = definition.resourceType ?? definition.projectBinding?.resourceType;
  const candidates = result.sources.filter((source) =>
    source.definitionType === definitionType && source.definitionId === definition.id
  );
  const exact = candidates.find((source) =>
    (source.projectId ?? "") === (projectId ?? "")
    && (source.resourceId ?? "") === (resourceId ?? "")
    && (source.resourceType ?? "") === (resourceType ?? "")
  );
  return exact ?? (candidates.length === 1 ? candidates[0] : undefined);
}

function historicalDefinitionSources(records: FoundryConfigDraftRecord[]): HistoricalOntologyDefinitionSource[] {
  const active = new Map<string, HistoricalOntologyDefinitionSource>();
  for (const record of records) {
    const operation = foundryConfigOntologyDefinitionProjectionOperation(record);
    if (operation?.kind !== "ontology-definition.projections.replace") continue;
    for (const definition of operation.definitions) {
      const key = [
        definition.definitionType,
        definition.definitionId,
        definition.projectId ?? "",
        definition.resourceId ?? "",
        definition.resourceType ?? ""
      ].join("\n");
      if (definition.payload.deleted === true || definition.payload.operation === "delete") {
        active.delete(key);
        continue;
      }
      active.set(key, {
        definitionType: definition.definitionType,
        definitionId: definition.definitionId,
        ...(definition.projectId ? { projectId: definition.projectId } : {}),
        ...(definition.resourceId ? { resourceId: definition.resourceId } : {}),
        ...(definition.resourceType ? { resourceType: definition.resourceType } : {}),
        draftId: record.draftId,
        ...((record as FoundryConfigDraftRecord & { recordId?: string }).recordId
          ? { recordId: (record as FoundryConfigDraftRecord & { recordId?: string }).recordId }
          : {}),
        publishedAt: foundryConfigPublishedAt(record),
        ...(record.publishedVersion ? { publishedVersion: record.publishedVersion } : {})
      });
    }
  }
  return [...active.values()];
}

function emptyHistoricalOntologyRegistry(
  root: string,
  requestedAt: string
): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: requestedAt,
    version: `foundry-config-history:${requestedAt}`,
    summary: {
      nodeTypes: 0,
      linkTypes: 0,
      dataSources: 0,
      queryPatterns: 0,
      implementedLinks: 0,
      sharedProperties: 0,
      groups: 0,
      interfaces: 0,
      valueTypes: 0,
      ontologyCodeRepositories: 0,
      sampleNodes: 0
    },
    objectTypes: [],
    links: [],
    dataSources: [],
    sourceMappings: [],
    queryPatterns: [],
    sharedProperties: [],
    groups: [],
    interfaces: [],
    valueTypes: [],
    ontologyCodeRepositories: [],
    configuration: {
      configured: false,
      root,
      mode: "configuration_required",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      configurable: true,
      graphDatabase: false,
      versionedDefinitions: true,
      approvalRequiredForChanges: true,
      notes: []
    },
    gaps: [],
    nextActions: []
  };
}

function normalizedAt(value: string): string {
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) throw new Error("at must be an ISO-8601 timestamp");
  return timestamp.toISOString();
}
