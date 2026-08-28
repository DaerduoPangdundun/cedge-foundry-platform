import type {
  OntologyObjectTypeDefinition,
  OntologyRegistryResponse
} from "#shared/ontology";
import type {
  PlatformFoundryConfigService,
  PlatformOntologyService
} from "../../core/runtime/platform_runtime_services.js";
import type { FoundryConfigDraftRecord } from "../../platform/foundry-config/foundry_config_types.js";
import {
  foundryConfigPublishedAt,
  listFoundryConfigPublishedHistory
} from "../../platform/foundry-config/foundry_config_published_history.js";
import { foundryConfigOntologyDefinitionProjectionOperation } from "../../platform/foundry-config/foundry_config_ontology_projection.js";
import { scopeOntologyRegistryForProject } from "../registry/registry_route_model.js";
import { applyPublishedOntologyOverlays } from "./platform_ontology_overlays.js";

export interface HistoricalOntologyScope {
  projectId: string;
  resourceId?: string;
  resourceType?: string;
}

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
  context: {
    ontology?: PlatformOntologyService;
    foundryConfig?: PlatformFoundryConfigService;
  },
  scope: HistoricalOntologyScope,
  at: string
): Promise<HistoricalOntologyRegistryResult> {
  const requestedAt = normalizedAt(at);
  if (!context.ontology || !context.foundryConfig?.listPublishedDrafts) {
    return {
      requestedAt,
      coverage: "unavailable",
      sources: [],
      diagnostics: ["Immutable Foundry Config Ontology publication snapshots are unavailable; current Ontology definitions were not used."]
    };
  }
  try {
    const envelope = context.ontology.registry({ projectId: scope.projectId, scope: "project" });
    const records = (await Promise.all([
      listFoundryConfigPublishedHistory(context.foundryConfig, {
        kind: "ontology_object_type",
        projectId: scope.projectId,
        publishedAtTo: requestedAt
      }),
      listFoundryConfigPublishedHistory(context.foundryConfig, {
        kind: "ontology",
        projectId: scope.projectId,
        publishedAtTo: requestedAt
      })
    ])).flat().sort(comparePublishedRecords);
    const latest = records.at(-1);
    const reconstructed = applyPublishedOntologyOverlays(
      emptyHistoricalOntologyRegistry(envelope, requestedAt),
      records,
      `foundry-config://history/${encodeURIComponent(scope.projectId)}/${encodeURIComponent(requestedAt)}`,
      {
        ok: true,
        generatedAt: requestedAt,
        overlays: records.length,
        errors: [],
        warnings: [],
        ...(latest?.publishedAt ? { latestPublishedAt: latest.publishedAt } : {}),
        ...(latest?.publishedVersion ? { latestPublishedVersion: latest.publishedVersion } : {})
      }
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
  envelope: OntologyRegistryResponse,
  requestedAt: string
): OntologyRegistryResponse {
  return {
    ...envelope,
    ok: true,
    generatedAt: requestedAt,
    version: `foundry-config-history:${requestedAt}`,
    summary: {
      ...envelope.summary,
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
      ...envelope.configuration,
      configured: false,
      files: [],
      validation: { ok: true, errors: [], warnings: [] },
      review: undefined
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

function comparePublishedRecords(left: FoundryConfigDraftRecord, right: FoundryConfigDraftRecord): number {
  return foundryConfigPublishedAt(left).localeCompare(foundryConfigPublishedAt(right))
    || left.draftId.localeCompare(right.draftId)
    || (left.publishedVersion ?? "").localeCompare(right.publishedVersion ?? "");
}
