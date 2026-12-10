import type {
  PlatformDataConnectionService,
  PlatformLogicService,
  PlatformOntologyService,
  PlatformProjectService,
  PlatformSystemService,
  PlatformToolService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import {
  planPlatformDatasetKernelGovernedActiveViewRead,
  executePlatformDatasetKernelReadPlan
} from "../../core/persistence/platform_dataset_kernel_read_planner.js";
import {
  emptyPlatformDatasetKernelGovernedPrimitiveRuntimeInventory,
  type PlatformDatasetKernelPrimitiveRuntimeInventory,
  readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory
} from "../../core/persistence/platform_dataset_kernel_governed_inventory_reader.js";
import type { PlatformRedisService } from "../../core/redis/platform_redis.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { DataConnectionMirrorDatasetPersistence } from "../../core/persistence/platform_persistence_extensions.js";
import { isAipLlmConfigured } from "../../aip_control/aip_control.js";
import type { RegisteredToolDescriptor, ToolboxDescriptor } from "#shared";
import type {
  SearchResult,
  SearchStorageKernelMetadata
} from "#shared/evidence";
import {
  GLOBAL_SEARCH_SCOPED_DEFINITIONS_SNAPSHOT_PREFIX,
  globalSearchDocumentId,
  isOntologyDefinitionSearchKind,
  type PlatformGlobalSearchDocument
} from "../../platform/search/platform_global_search_persistence.js";
import type {
  DataConnectionMirroredDatasetRowRecord,
  DataConnectionRegistryResponse
} from "#shared/data-connection";
import {
  platformDatasetKernelGlobalSearchStorageMetadata as platformSearchStorageMetadata,
  platformDatasetKernelMetadataFromDataConnectionRow,
  platformDatasetKernelReadModelFromGlobalSearchResults
} from "#shared/platform-dataset-kernel";
import type {
  PlatformDatasetKernelLineageReadModel
} from "#shared/platform-dataset-kernel";
import {
  platformStorageKernelCatalogReadModel,
  platformStorageKernelReadSurfaceRuntimeSummary
} from "#shared/platform-storage-kernel";
import type { LogicRegistryResponse } from "#shared/logic";
import { ontologyResourceBinding, type OntologyProjectScope, type OntologyRegistryResponse } from "#shared/ontology";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectRecord,
  PlatformProjectResourceRecord
} from "../../platform/projects/platform_project_contract.js";
import {
  projectAccessIsElevated,
  propagatedProjectAccessElevation
} from "../../platform/projects/access/platform_project_access_elevation.js";
import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import {
  platformTenantScope,
  type ResolvedPlatformTenantScope,
  type PlatformTenantScope
} from "../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformCoreRuntimeServiceOptions } from "./platform_core_runtime_model.js";
import { approvalGateConfigured, realWritesEnabled } from "../../core/runtime/runtime_env.js";
import { nowIso } from "./platform_core_runtime_model.js";

export interface PlatformCoreSystemSearchSources {
  dataConnection?: PlatformDataConnectionService;
  dataConnectionMirrorDataset?: DataConnectionMirrorDatasetPersistence;
  logic?: PlatformLogicService;
  ontology?: PlatformOntologyService;
  projects?: PlatformProjectService;
  redis?: PlatformRedisService;
  schedulerStatus?: () => unknown;
  tools?: PlatformToolService;
}

type SearchCandidate = {
  context: string;
  id: string;
  kind: string;
  raw: unknown;
  scoreBase: number;
  text: string;
  title: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
};

type PlatformCoreSearchResult = {
  diagnostics: string[];
  results: SearchResult[];
  kernel?: PlatformDatasetKernelLineageReadModel;
  storage?: SearchStorageKernelMetadata;
};

type PlatformCoreSystemSearchScope = PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope & {
  namespace?: string;
};

const CORE_RUNTIME_COMPLETE_SCAN_PAGE_LIMIT = 1_000;
const CORE_RUNTIME_PROJECT_SCAN_RECORD_LIMIT = 10_000;
const CORE_RUNTIME_PROJECT_RESOURCE_SCAN_RECORD_LIMIT = 50_000;
const CORE_RUNTIME_MIRRORED_ROW_SCAN_RECORD_LIMIT = 50_000;
const CORE_RUNTIME_PROJECT_RESOURCE_SEARCH_BATCH_SIZE = 50;

type PlatformDatasetKernelPrimitiveRuntimeSummary = PlatformDatasetKernelPrimitiveRuntimeInventory & {
  kind: "platform_dataset_kernel_primitive_runtime_summary";
  status: "ready" | "unavailable" | "error";
  namespace: string;
  tenant: ResolvedPlatformTenantScope;
  diagnostic?: string;
};

function normalizeSearchTerms(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^a-z0-9\u4e00-\u9fff]+/i)
    .map((term) => term.trim())
    .filter(Boolean);
}

function safeJsonText(value: unknown): string {
  if (!value) return "";
  try {
    return JSON.stringify(value);
  } catch {
    return "";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function localizedText(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value;
  if (isRecord(value) && typeof value.default === "string") return value.default;
  return fallback;
}

function stringField(record: Record<string, unknown>, key: string, fallback = ""): string {
  const value = record[key];
  return typeof value === "string" ? value : fallback;
}

function stringArrayField(record: Record<string, unknown>, key: string): string[] {
  const value = record[key];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function recordArrayField(record: Record<string, unknown>, key: string): Array<Record<string, unknown>> {
  const value = record[key];
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function matchesTerms(candidate: SearchCandidate, terms: string[]): boolean {
  if (!terms.length) return true;
  const haystack = [candidate.title, candidate.context, candidate.text].join(" ").toLowerCase();
  return terms.every((term) => haystack.includes(term));
}

function candidateScore(candidate: SearchCandidate, terms: string[]): number {
  if (!terms.length) return candidate.scoreBase;
  const title = candidate.title.toLowerCase();
  const context = candidate.context.toLowerCase();
  const text = candidate.text.toLowerCase();
  const phrase = terms.join(" ");
  let score = candidate.scoreBase;
  if (phrase.length > 1) {
    if (title === phrase) score += 2;
    else if (title.includes(phrase)) score += 0.6;
    if (context.includes(phrase)) score += 0.4;
    if (text.includes(phrase)) score += 3;
  }
  for (const term of terms) {
    if (title === term) score += 1.5;
    else if (title.startsWith(term)) score += 1;
    else if (title.includes(term)) score += 0.7;
    if (context.includes(term)) score += 0.25;
    if (text.includes(term)) score += 0.2;
  }
  return Number(score.toFixed(3));
}

function toSearchResult(candidate: SearchCandidate, terms: string[]): SearchResult {
  return {
    score: candidateScore(candidate, terms),
    kind: candidate.kind,
    id: candidate.id,
    title: candidate.title,
    context: candidate.context,
    text: candidate.text,
    raw: candidate.raw
  };
}

function projectResourceParentId(resource: PlatformProjectResourceRecord): string | null {
  const parentFolderId = resource.metadata?.parentFolderId;
  return typeof parentFolderId === "string" && parentFolderId.trim() ? parentFolderId : null;
}

function projectResourceContext(
  project: PlatformProjectRecord,
  resource: PlatformProjectResourceRecord,
  resourceById: Map<string, PlatformProjectResourceRecord>
): string {
  const path: string[] = [];
  const seen = new Set<string>();
  let parentId = projectResourceParentId(resource);
  while (parentId && !seen.has(parentId)) {
    seen.add(parentId);
    const parent = resourceById.get(parentId);
    if (!parent) break;
    path.unshift(parent.name);
    parentId = projectResourceParentId(parent);
  }
  return [project.name, ...path].filter(Boolean).join(" / ");
}

async function projectResourceCandidates(
  projects: PlatformProjectService,
  query: string,
  scope: PlatformCoreSystemSearchScope = {}
): Promise<SearchCandidate[]> {
  if (!projects.searchResources) {
    throw new Error("project resource projection search is required for system search fallback");
  }
  const scopedProjectId = typeof scope.projectId === "string" && scope.projectId.trim() ? scope.projectId.trim() : "";
  if (scopedProjectId) {
    const [projectResponse, resourcesResponse] = await Promise.all([
      projects.getProject(scopedProjectId, scope),
      projects.searchResources({
        ...scope,
        limit: 200,
        projectId: scopedProjectId,
        query,
        resourceType: scope.resourceType
      })
    ]);
    const project = projectResponse.project;
    if (project) {
      return projectResourceSearchCandidates(project, resourcesResponse.items);
    }
  }
  const candidates: SearchCandidate[] = [];
  const seenCursors = new Set<string>();
  let scannedProjects = 0;
  let scannedResources = 0;
  let scannedPages = 0;
  let cursor: string | undefined;
  do {
    scannedPages += 1;
    assertCoreRuntimeCompleteScanBudget(
      "project search",
      scannedPages,
      scannedProjects,
      CORE_RUNTIME_PROJECT_SCAN_RECORD_LIMIT
    );
    const response = await projects.listProjects({
      limit: 500,
      status: "active",
      ...(cursor ? { cursor } : {}),
      ...scope
    });
    const projectRecords = response.items.filter((project) => !scope.projectId || project.projectId === scope.projectId);
    scannedProjects += response.items.length;
    assertCoreRuntimeCompleteScanBudget(
      "project search",
      scannedPages,
      scannedProjects,
      CORE_RUNTIME_PROJECT_SCAN_RECORD_LIMIT,
      response.page.nextCursor ?? undefined
    );
    if (!projectRecords.length) {
      cursor = nextCoreRuntimePaginationCursor(response.page.nextCursor ?? undefined, seenCursors, "project search");
      continue;
    }
    const resourcesByProjectId = new Map<string, PlatformProjectResourceRecord[]>();
    for (let offset = 0; offset < projectRecords.length; offset += CORE_RUNTIME_PROJECT_RESOURCE_SEARCH_BATCH_SIZE) {
      const projectIds = projectRecords
        .slice(offset, offset + CORE_RUNTIME_PROJECT_RESOURCE_SEARCH_BATCH_SIZE)
        .map((project) => project.projectId);
      const resourcesResponse = await projects.searchResources({
        ...scope,
        limit: projectIds.length * 200,
        limitPerProject: 200,
        projectIds,
        query,
        resourceType: scope.resourceType,
        status: null
      });
      scannedResources += resourcesResponse.items.length;
      if (scannedResources > CORE_RUNTIME_PROJECT_RESOURCE_SCAN_RECORD_LIMIT) {
        throw new Error(`project search exceeded the ${CORE_RUNTIME_PROJECT_RESOURCE_SCAN_RECORD_LIMIT} record budget`);
      }
      for (const resource of resourcesResponse.items) {
        const group = resourcesByProjectId.get(resource.projectId) ?? [];
        group.push(resource);
        resourcesByProjectId.set(resource.projectId, group);
      }
    }
    candidates.push(...projectRecords.flatMap((project) =>
      projectResourceSearchCandidates(project, resourcesByProjectId.get(project.projectId) ?? [])
    ));
    cursor = nextCoreRuntimePaginationCursor(response.page.nextCursor ?? undefined, seenCursors, "project search");
  } while (cursor);
  return candidates;
}

async function projectResourceProjectionCandidates(
  projects: PlatformProjectService,
  scope: PlatformCoreSystemSearchScope = {}
): Promise<SearchCandidate[]> {
  if (!projects.searchResources) {
    throw new Error("project resource projection search is required for global search rebuild");
  }
  const scopedProjectId = typeof scope.projectId === "string" && scope.projectId.trim() ? scope.projectId.trim() : "";
  if (scopedProjectId) {
    const projectResponse = await projects.getProject(scopedProjectId, scope);
    const project = projectResponse.project;
    if (!project) return [];
    return projectResourceSearchCandidates(project, await listAllProjectResourceProjectionRecords(projects, scopedProjectId, scope));
  }
  const candidates: SearchCandidate[] = [];
  const seenCursors = new Set<string>();
  let scannedProjects = 0;
  let scannedPages = 0;
  let cursor: string | undefined;
  do {
    scannedPages += 1;
    assertCoreRuntimeCompleteScanBudget(
      "project projection",
      scannedPages,
      scannedProjects,
      CORE_RUNTIME_PROJECT_SCAN_RECORD_LIMIT
    );
    const response = await projects.listProjects({
      limit: 500,
      status: "active",
      ...(cursor ? { cursor } : {}),
      ...scope
    });
    scannedProjects += response.items.length;
    assertCoreRuntimeCompleteScanBudget(
      "project projection",
      scannedPages,
      scannedProjects,
      CORE_RUNTIME_PROJECT_SCAN_RECORD_LIMIT,
      response.page.nextCursor
    );
    for (const project of response.items) {
      const projectCandidates = projectResourceSearchCandidates(
        project,
        await listAllProjectResourceProjectionRecords(projects, project.projectId, scope)
      );
      if (candidates.length + projectCandidates.length > CORE_RUNTIME_PROJECT_RESOURCE_SCAN_RECORD_LIMIT) {
        throw new Error(`project projection exceeded the ${CORE_RUNTIME_PROJECT_RESOURCE_SCAN_RECORD_LIMIT} record budget`);
      }
      candidates.push(...projectCandidates);
    }
    cursor = nextCoreRuntimePaginationCursor(response.page.nextCursor ?? undefined, seenCursors, "project projection");
  } while (cursor);
  return candidates;
}

async function listAllProjectResourceProjectionRecords(
  projects: PlatformProjectService,
  projectId: string,
  scope: PlatformCoreSystemSearchScope = {}
): Promise<PlatformProjectResourceRecord[]> {
  const resources: PlatformProjectResourceRecord[] = [];
  const seenCursors = new Set<string>();
  let scannedPages = 0;
  let cursor: string | undefined;
  do {
    scannedPages += 1;
    assertCoreRuntimeCompleteScanBudget(
      "project resource projection",
      scannedPages,
      resources.length,
      CORE_RUNTIME_PROJECT_RESOURCE_SCAN_RECORD_LIMIT
    );
    const response = await projects.searchResources?.({
      ...scope,
      limit: 500,
      ...(cursor ? { cursor } : {}),
      projectId,
      query: "",
      resourceType: scope.resourceType,
      status: null
    });
    resources.push(...(response?.items ?? []));
    assertCoreRuntimeCompleteScanBudget(
      "project resource projection",
      scannedPages,
      resources.length,
      CORE_RUNTIME_PROJECT_RESOURCE_SCAN_RECORD_LIMIT,
      response?.page.nextCursor ?? undefined
    );
    cursor = nextCoreRuntimePaginationCursor(response?.page.nextCursor ?? undefined, seenCursors, "project resource projection");
  } while (cursor);
  return resources;
}

function assertCoreRuntimeCompleteScanBudget(
  subject: string,
  scannedPages: number,
  scannedRecords: number,
  recordLimit: number,
  nextCursor?: unknown
): void {
  if (scannedPages > CORE_RUNTIME_COMPLETE_SCAN_PAGE_LIMIT) {
    throw new Error(`${subject} exceeded the ${CORE_RUNTIME_COMPLETE_SCAN_PAGE_LIMIT} page budget`);
  }
  if (scannedRecords > recordLimit || (scannedRecords === recordLimit && nextCursor)) {
    throw new Error(`${subject} exceeded the ${recordLimit} record budget`);
  }
}

function nextCoreRuntimePaginationCursor(
  nextCursor: string | undefined,
  seenCursors: Set<string>,
  subject: string
): string | undefined {
  if (!nextCursor) return undefined;
  if (seenCursors.has(nextCursor)) {
    throw new Error(`${subject} pagination cursor did not advance`);
  }
  seenCursors.add(nextCursor);
  return nextCursor;
}

function projectResourceSearchCandidates(
  project: PlatformProjectRecord,
  resources: PlatformProjectResourceRecord[]
): SearchCandidate[] {
  const resourceById = new Map(resources.map((resource) => [resource.resourceId, resource]));
  return resources.map((resource) => {
    const context = projectResourceContext(project, resource, resourceById);
    return {
      context,
      id: resource.resourceId,
      kind: "project_resource",
      projectId: project.projectId,
      resourceId: resource.resourceId,
      resourceType: resource.resourceType,
      raw: {
        projectId: project.projectId,
        resource
      },
      scoreBase: resource.kind === "folder" ? 1.2 : 1,
      text: [
        resource.name,
        resource.kind,
        resource.resourceType,
        resource.status,
        resource.section,
        resource.tags.join(" "),
        resource.fileNames?.join(" "),
        safeJsonText(resource.metadata)
      ].filter(Boolean).join(" "),
      title: resource.name
    };
  });
}

function dataConnectionCandidates(registry: DataConnectionRegistryResponse): SearchCandidate[] {
  const sourceTypeCandidates = (registry.sourceTypes ?? []).map((sourceType): SearchCandidate => ({
    context: ["Data Connection", sourceType.family, sourceType.protocol].filter(Boolean).join(" / "),
    id: sourceType.id,
    kind: "data_connection_source_type",
    raw: sourceType,
    scoreBase: sourceType.recommended ? 1.45 : 1.25,
    text: [
      sourceType.name,
      sourceType.family,
      sourceType.protocol,
      sourceType.description,
      sourceType.status,
      sourceType.capabilities.join(" "),
      sourceType.setupRequirements.join(" ")
    ].filter(Boolean).join(" "),
    title: `Data Connection: ${sourceType.name}`
  }));
  const sourceCandidates = registry.sources.map((source): SearchCandidate => ({
    context: ["Data Connection", source.system, source.runtime].filter(Boolean).join(" / "),
    id: source.id,
    kind: "data_connection_source",
    raw: source,
    scoreBase: source.status === "ready" ? 1.35 : 1.05,
    text: [
      source.name,
      source.kind,
      source.system,
      source.description,
      source.owner,
      source.endpoint,
      source.capabilities.join(" "),
      source.ontologyDataSources.join(" ")
    ].filter(Boolean).join(" "),
    title: source.name
  }));
  return [
    {
      context: "Foundry application",
      id: "data-connection",
      kind: "application",
      raw: { section: "dataConnection" },
      scoreBase: 1.55,
      text: "Data Connection Sources Syncs Agents Webhooks external systems source types connectors",
      title: "Data Connection"
    },
    ...sourceTypeCandidates,
    ...sourceCandidates
  ];
}

async function dataConnectionMirroredDatasetCandidates(
  persistence: DataConnectionMirrorDatasetPersistence,
  namespace: string,
  scope: PlatformCoreSystemSearchScope = {}
): Promise<SearchCandidate[]> {
  const rows: DataConnectionMirroredDatasetRowRecord[] = [];
  const seenCursors = new Set<string>();
  let scannedPages = 0;
  let cursor: Awaited<ReturnType<DataConnectionMirrorDatasetPersistence["listRowsPage"]>>["nextCursor"];
  do {
    scannedPages += 1;
    assertCoreRuntimeCompleteScanBudget(
      "data connection mirrored row search",
      scannedPages,
      rows.length,
      CORE_RUNTIME_MIRRORED_ROW_SCAN_RECORD_LIMIT
    );
    const page = await persistence.listRowsPage(namespace, {
      activeOnly: true,
      filters: scope,
      limit: DATA_CONNECTION_MIRRORED_SEARCH_PAGE_LIMIT,
      ...(cursor ? { cursor } : {})
    });
    rows.push(...page.rows);
    assertCoreRuntimeCompleteScanBudget(
      "data connection mirrored row search",
      scannedPages,
      rows.length,
      CORE_RUNTIME_MIRRORED_ROW_SCAN_RECORD_LIMIT,
      page.nextCursor
    );
    if (page.nextCursor) {
      const cursorKey = JSON.stringify([page.nextCursor.updatedAt, page.nextCursor.rowId, page.nextCursor.mirrorId]);
      if (seenCursors.has(cursorKey)) {
        throw new Error("data connection mirrored row pagination cursor did not advance");
      }
      seenCursors.add(cursorKey);
    }
    cursor = page.nextCursor;
  } while (cursor);
  return rows.map(dataConnectionMirroredDatasetRowCandidate);
}

const DATA_CONNECTION_MIRRORED_SEARCH_PAGE_LIMIT = 500;

function dataConnectionMirroredDatasetRowCandidate(
  row: DataConnectionMirroredDatasetRowRecord
): SearchCandidate {
  const title = dataConnectionMirroredDatasetRowTitle(row);
  const context = [
    "Data Connection mirror",
    row.targetDatasetId,
    row.targetObjectTypeId,
    row.sourceId
  ].filter(Boolean).join(" / ");
  return {
    context,
    id: row.rowId,
    kind: "data_connection_mirrored_row",
    projectId: row.projectId,
    resourceId: row.resourceId,
    resourceType: row.resourceType,
    raw: {
      ...row,
      kernel: platformDatasetKernelMetadataFromDataConnectionRow(row)
    },
    scoreBase: 1.28,
    text: [
      title,
      row.sourcePrimaryKey,
      row.sourceId,
      row.sourceInstanceId,
      row.targetDatasetId,
      row.targetObjectTypeId,
      row.searchText,
      safeJsonText(row.payload)
    ].filter(Boolean).join(" "),
    title
  };
}

function dataConnectionMirroredDatasetRowTitle(
  row: DataConnectionMirroredDatasetRowRecord
): string {
  const payload = isRecord(row.payload) ? row.payload : {};
  for (const key of ["title", "Title", "name", "Name", "label", "Label", "requestId", "Number", "id", "ID"]) {
    const value = payload[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return row.sourcePrimaryKey || row.rowId;
}

function applicationCandidates(): SearchCandidate[] {
  const applications = [
    {
      id: "overview",
      title: "Home",
      section: "overview",
      keywords: "home workspace project overview recent files"
    },
    {
      id: "files",
      title: "Files",
      section: "files",
      keywords: "files folders projects resources documents uploads"
    },
    {
      id: "resource-management",
      title: "Resource Management",
      section: "resourceManagement",
      keywords: "resources permissions governance management catalog assets"
    },
    {
      id: "aip-control",
      title: "Control Panel",
      section: "aipControl",
      keywords: "control panel settings admin governance approvals"
    },
    {
      id: "ontology",
      title: "Ontology Manager",
      section: "ontology",
      keywords: "ontology object types actions links properties resources"
    },
    {
      id: "aip-logic",
      title: "AIP Logic",
      section: "aipLogic",
      keywords: "logic functions workflows builder automate"
    },
    {
      id: "analysis",
      title: "Analysis Workshop",
      section: "analysis",
      keywords: "analysis contour workbook charts paths"
    },
    {
      id: "workshop",
      title: "Workshop",
      section: "workshop",
      keywords: "applications workshop widgets operations"
    },
    {
      id: "data-connection",
      title: "Data Connection",
      section: "dataConnection",
      keywords: "data connector source sync external systems tables"
    },
    {
      id: "code",
      title: "Code Workspaces",
      section: "code",
      keywords: "code repositories developer workspace git"
    }
  ];

  return applications.map((application) => ({
    context: "Foundry application",
    id: application.id,
    kind: "application",
    raw: { section: application.section },
    scoreBase: 1.5,
    text: [application.title, application.section, application.keywords].join(" "),
    title: application.title
  }));
}

function ontologySearchScope(definition: OntologyProjectScope) {
  const projectId = definition.projectId?.trim() || definition.projectBinding?.projectId?.trim();
  return { ...(projectId ? { projectId } : {}), ...ontologyResourceBinding(definition) };
}

function ontologyCandidates(registry: OntologyRegistryResponse): SearchCandidate[] {
  const candidates: SearchCandidate[] = [];
  const registryRecord = registry as unknown as Record<string, unknown>;
  for (const objectType of registry.objectTypes) {
    const title = localizedText(objectType.label, objectType.id);
    const scope = ontologySearchScope(objectType);
    const source = objectType.resourceName || objectType.projectBinding?.resourceName || scope.resourceId;
    candidates.push({
      ...scope,
      context: ["Ontology / Object type", source].filter(Boolean).join(" / "),
      id: objectType.id,
      kind: "ontology_object_type",
      raw: objectType,
      scoreBase: 1.55,
      text: [
        title,
        objectType.id,
        source,
        localizedText(objectType.description),
        objectType.category,
        objectType.primaryKey,
        objectType.displayField,
        objectType.dataSources.join(" "),
        objectType.properties.map((property) => `${property.id} ${localizedText(property.label)} ${localizedText(property.description)} ${property.type}`).join(" ")
      ].filter(Boolean).join(" "),
      title
    });
  }
  for (const link of registry.links) {
    const title = localizedText(link.label, link.id);
    const scope = ontologySearchScope(link);
    const source = link.resourceName || link.projectBinding?.resourceName || scope.resourceId;
    candidates.push({
      ...scope,
      context: [`Ontology / Link type / ${link.from} -> ${link.to}`, source].filter(Boolean).join(" / "),
      id: link.id,
      kind: "ontology_link_type",
      raw: link,
      scoreBase: link.implemented ? 1.35 : 1.1,
      text: [
        title,
        link.id,
        source,
        localizedText(link.description),
        link.from,
        link.to,
        link.cardinality,
        link.dataSources.join(" "),
        link.resolverTools.join(" ")
      ].filter(Boolean).join(" "),
      title
    });
  }
  for (const dataSource of registry.dataSources) {
    const title = localizedText(dataSource.label, dataSource.id);
    candidates.push({
      context: `Ontology / Data source / ${dataSource.kind}`,
      id: dataSource.id,
      kind: "ontology_data_source",
      raw: dataSource,
      scoreBase: dataSource.status === "ready" ? 1.25 : 1.05,
      text: [
        title,
        dataSource.id,
        dataSource.kind,
        dataSource.status,
        localizedText(dataSource.description),
        dataSource.evidence.join(" ")
      ].filter(Boolean).join(" "),
      title
    });
  }
  for (const queryPattern of registry.queryPatterns) {
    const title = localizedText(queryPattern.label, queryPattern.id);
    candidates.push({
      context: "Ontology / Query pattern",
      id: queryPattern.id,
      kind: "ontology_query_pattern",
      raw: queryPattern,
      scoreBase: queryPattern.status === "ready" ? 1.25 : 1.05,
      text: [
        title,
        queryPattern.id,
        localizedText(queryPattern.description),
        queryPattern.startTypes.join(" "),
        queryPattern.traverses.join(" "),
        queryPattern.tools.join(" "),
        queryPattern.scenarioIds.join(" ")
      ].filter(Boolean).join(" "),
      title
    });
  }
  for (const sharedProperty of recordArrayField(registryRecord, "sharedProperties")) {
    const id = stringField(sharedProperty, "id");
    const status = stringField(sharedProperty, "status");
    const type = stringField(sharedProperty, "type");
    const title = localizedText(sharedProperty.label, id);
    candidates.push({
      context: `Ontology / Shared property / ${type}`,
      id,
      kind: "ontology_shared_property",
      raw: sharedProperty,
      scoreBase: status === "ready" ? 1.25 : 1.05,
      text: [
        title,
        id,
        localizedText(sharedProperty.description),
        type,
        stringArrayField(sharedProperty, "objectTypeIds").join(" "),
        stringArrayField(sharedProperty, "propertyIds").join(" ")
      ].filter(Boolean).join(" "),
      title
    });
  }
  for (const group of recordArrayField(registryRecord, "groups")) {
    const id = stringField(group, "id");
    const status = stringField(group, "status");
    const title = localizedText(group.label, id);
    candidates.push({
      context: "Ontology / Group",
      id,
      kind: "ontology_group",
      raw: group,
      scoreBase: status === "ready" ? 1.15 : 1,
      text: [title, id, localizedText(group.description), stringArrayField(group, "objectTypeIds").join(" ")].filter(Boolean).join(" "),
      title
    });
  }
  for (const ontologyInterface of recordArrayField(registryRecord, "interfaces")) {
    const id = stringField(ontologyInterface, "id");
    const status = stringField(ontologyInterface, "status");
    const title = localizedText(ontologyInterface.label, id);
    candidates.push({
      context: "Ontology / Interface",
      id,
      kind: "ontology_interface",
      raw: ontologyInterface,
      scoreBase: status === "ready" ? 1.2 : 1,
      text: [
        title,
        id,
        localizedText(ontologyInterface.description),
        stringArrayField(ontologyInterface, "propertyIds").join(" "),
        stringArrayField(ontologyInterface, "actionTypeIds").join(" "),
        stringArrayField(ontologyInterface, "implementedBy").join(" ")
      ].filter(Boolean).join(" "),
      title
    });
  }
  for (const valueType of recordArrayField(registryRecord, "valueTypes")) {
    const id = stringField(valueType, "id");
    const status = stringField(valueType, "status");
    const baseType = stringField(valueType, "baseType");
    const title = localizedText(valueType.label, id);
    candidates.push({
      context: `Ontology / Value type / ${baseType}`,
      id,
      kind: "ontology_value_type",
      raw: valueType,
      scoreBase: status === "ready" ? 1.15 : 1,
      text: [
        title,
        id,
        localizedText(valueType.description),
        baseType,
        stringArrayField(valueType, "constraints").join(" "),
        stringArrayField(valueType, "usedByProperties").join(" ")
      ].filter(Boolean).join(" "),
      title
    });
  }
  for (const repository of recordArrayField(registryRecord, "ontologyCodeRepositories")) {
    const id = stringField(repository, "id");
    const status = stringField(repository, "status");
    const title = localizedText(repository.label, id);
    candidates.push({
      context: "Ontology / Code repository",
      id,
      kind: "ontology_code_repository",
      raw: repository,
      scoreBase: status === "ready" ? 1.2 : 1,
      text: [
        title,
        id,
        localizedText(repository.description),
        stringField(repository, "repositoryId"),
        stringField(repository, "branch"),
        stringField(repository, "source"),
        stringArrayField(repository, "filePaths").join(" ")
      ].filter(Boolean).join(" "),
      title
    });
  }
  return candidates;
}

function logicCandidates(registry: LogicRegistryResponse): SearchCandidate[] {
  const functionCandidates = registry.functions.map((logicFunction): SearchCandidate => {
    const title = localizedText(logicFunction.title, logicFunction.id);
    return {
      context: `AIP Logic / ${logicFunction.status}`,
      id: logicFunction.id,
      kind: "logic_function",
      raw: logicFunction,
      scoreBase: logicFunction.status === "stable" ? 1.35 : 1.15,
      text: [
        title,
        logicFunction.id,
        localizedText(logicFunction.description),
        logicFunction.version,
        logicFunction.status,
        logicFunction.tags.join(" "),
        logicFunction.inputs.map((input) => `${input.id} ${localizedText(input.label)} ${localizedText(input.description)} ${input.type}`).join(" "),
        logicFunction.outputs.map((output) => `${output.id} ${localizedText(output.label)} ${localizedText(output.description)} ${output.type}`).join(" "),
        logicFunction.toolBindings.map((binding) => `${binding.toolName} ${binding.toolboxId}`).join(" "),
        logicFunction.actionBindings.map((binding) => binding.actionTypeId).join(" ")
      ].filter(Boolean).join(" "),
      title
    };
  });
  const evalSuiteCandidates = registry.evalSuites.map((suite): SearchCandidate => {
    const title = localizedText(suite.title, suite.id);
    return {
      context: `AIP Logic / Eval suite / ${suite.status}`,
      id: suite.id,
      kind: "logic_eval_suite",
      raw: suite,
      scoreBase: suite.status === "passing" ? 1.15 : 1,
      text: [title, suite.id, suite.functionId, suite.status, suite.metrics.join(" ")].filter(Boolean).join(" "),
      title
    };
  });
  return [...functionCandidates, ...evalSuiteCandidates];
}

function toolCandidates(tools: PlatformToolService): SearchCandidate[] {
  const candidates: SearchCandidate[] = [];
  const toolboxes = tools.listToolboxes();
  const toolboxById = new Map(toolboxes.map((toolbox) => [toolbox.id, toolbox]));
  for (const toolbox of toolboxes) {
    candidates.push({
      context: "Toolbox",
      id: toolbox.id,
      kind: "toolbox",
      raw: toolbox,
      scoreBase: 1.15,
      text: [
        toolbox.title,
        toolbox.id,
        toolbox.summary,
        toolbox.permission,
        toolbox.categories.join(" "),
        toolbox.toolNames.join(" "),
        toolbox.keywords.join(" ")
      ].filter(Boolean).join(" "),
      title: toolbox.title
    });
  }
  const registeredTools: RegisteredToolDescriptor[] = [];
  for (const toolbox of toolboxes) {
    registeredTools.push(...(tools.listByToolbox(toolbox.id)?.tools ?? []));
  }
  for (const tool of registeredTools) {
    const toolbox: ToolboxDescriptor | undefined = toolboxById.get(tool.toolboxId);
    candidates.push({
      context: ["Tool", toolbox?.title, tool.category].filter(Boolean).join(" / "),
      id: tool.name,
      kind: "tool",
      raw: tool,
      scoreBase: tool.permission === "write" ? 1.05 : 1.2,
      text: [
        tool.name,
        tool.description,
        tool.permission,
        tool.category,
        tool.toolboxId,
        toolbox?.title,
        toolbox?.keywords.join(" "),
        tool.outputHint,
        safeJsonText(tool.inputSchema)
      ].filter(Boolean).join(" "),
      title: tool.name
    });
  }
  return candidates;
}

async function buildSearchResults(
  sources: PlatformCoreSystemSearchSources,
  query: string,
  limit: number,
  kind?: string,
  scope: PlatformCoreSystemSearchScope = {}
): Promise<PlatformCoreSearchResult> {
  const terms = normalizeSearchTerms(query);
  const { diagnostics, candidates } = await buildSearchCandidates(sources, query, scope);
  const results = candidates
    .filter((candidate) => !kind || candidate.kind === kind)
    .filter((candidate) => matchesTerms(candidate, terms))
    .map((candidate) => toSearchResult(candidate, terms))
    .sort((left, right) => right.score - left.score || left.title.localeCompare(right.title))
    .slice(0, limit);
  const generatedAt = nowIso();
  const kernel = platformSearchKernelReadModel(results, generatedAt);
  return {
    diagnostics,
    results,
    ...(kernel ? { kernel } : {}),
    storage: platformSearchStorageMetadata({
      source: "runtime_search_fallback",
      generatedAt
    })
  };
}

export async function buildGlobalSearchProjectionDocuments(
  sources: PlatformCoreSystemSearchSources,
  scope: PlatformCoreSystemSearchScope = {}
): Promise<{ diagnostics: string[]; documents: PlatformGlobalSearchDocument[] }> {
  const { diagnostics, candidates } = await buildSearchCandidates(
    sources,
    "",
    { ...scope, ...propagatedProjectAccessElevation(scope) },
    { projectResources: "projection" }
  );
  const documentById = new Map<string, PlatformGlobalSearchDocument>();
  let duplicateDocuments = 0;
  for (const candidate of candidates) {
    const result = toSearchResult(candidate, []);
    const document = {
      documentId: globalSearchDocumentId(candidate),
      id: result.id,
      kind: result.kind,
      title: result.title,
      context: result.context,
      text: result.text,
      raw: result.raw,
      scoreBase: result.score,
      ...candidateScopeFields(candidate)
    };
    const current = documentById.get(document.documentId);
    if (current) {
      duplicateDocuments += 1;
      if (globalSearchDocumentPreferredOver(document, current)) {
        documentById.set(document.documentId, document);
      }
    } else {
      documentById.set(document.documentId, document);
    }
  }
  if (duplicateDocuments > 0) {
    diagnostics.push(`deduplicated ${duplicateDocuments} global search projection documents`);
  }
  return {
    diagnostics,
    documents: [...documentById.values()]
      .sort((left, right) =>
        right.scoreBase - left.scoreBase ||
        left.title.localeCompare(right.title) ||
        left.documentId.localeCompare(right.documentId)
      )
  };
}

function globalSearchDocumentPreferredOver(
  candidate: PlatformGlobalSearchDocument,
  current: PlatformGlobalSearchDocument
): boolean {
  if (candidate.scoreBase !== current.scoreBase) return candidate.scoreBase > current.scoreBase;
  const candidateCompleteness = globalSearchDocumentCompleteness(candidate);
  const currentCompleteness = globalSearchDocumentCompleteness(current);
  if (candidateCompleteness !== currentCompleteness) return candidateCompleteness > currentCompleteness;
  return candidate.title.localeCompare(current.title) < 0;
}

function globalSearchDocumentCompleteness(document: PlatformGlobalSearchDocument): number {
  return [
    document.title,
    document.context,
    document.text,
    document.projectId,
    document.resourceId,
    document.resourceType
  ].filter(Boolean).join(" ").length;
}

async function buildSearchCandidates(
  sources: PlatformCoreSystemSearchSources,
  query: string,
  scope: PlatformCoreSystemSearchScope = {},
  options: { projectResources?: "search" | "projection" } = {}
): Promise<{ diagnostics: string[]; candidates: SearchCandidate[] }> {
  const diagnostics: string[] = [];
  const { namespace = "foundry", ...sourceScope } = scope;
  const candidateGroups = await Promise.allSettled([
    sources.projects
      ? options.projectResources === "projection"
        ? projectResourceProjectionCandidates(sources.projects, sourceScope)
        : projectResourceCandidates(sources.projects, query, sourceScope)
      : Promise.resolve([]),
    sources.dataConnection ? sources.dataConnection.registry(sourceScope).then(dataConnectionCandidates) : Promise.resolve([]),
    sources.dataConnectionMirrorDataset
      ? dataConnectionMirroredDatasetCandidates(
          sources.dataConnectionMirrorDataset,
          namespace,
          sourceScope
        )
      : Promise.resolve([]),
    sources.ontology ? Promise.resolve(ontologyCandidates(sources.ontology.registry(sourceScope))) : Promise.resolve([]),
    sources.logic ? sources.logic.registry().then(logicCandidates) : Promise.resolve([]),
    sources.tools ? Promise.resolve(toolCandidates(sources.tools)) : Promise.resolve([]),
    Promise.resolve(applicationCandidates())
  ]);
  const candidates: SearchCandidate[] = [];
  for (const [index, result] of candidateGroups.entries()) {
    if (result.status === "fulfilled") {
      candidates.push(...result.value);
    } else {
      const sourceName = [
        "project resources",
        "data connection",
        "data connection mirrored rows",
        "ontology",
        "logic",
        "tools",
        "applications"
      ][index] ?? "unknown";
      diagnostics.push(`${sourceName} search unavailable: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
    }
  }
  return { diagnostics, candidates };
}

function normalizedSearchProjectIds(projectIds: Array<string | undefined>): string[] {
  return [...new Set(projectIds
    .map((projectId) => projectId?.trim() ?? "")
    .filter(Boolean)
  )];
}

async function visibleProjectIdsForProjection(
  sources: PlatformCoreSystemSearchSources,
  scope: PlatformCoreSystemSearchScope
): Promise<string[] | null | undefined> {
  if (projectAccessIsElevated(scope, "project.read") || scope.projectId) return undefined;
  if (!sources.projects) return null;
  try {
    const projectIds: string[] = [];
    const seenCursors = new Set<string>();
    let scannedPages = 0;
    let cursor: string | undefined;
    do {
      scannedPages += 1;
      assertCoreRuntimeCompleteScanBudget(
        "visible project catalog",
        scannedPages,
        projectIds.length,
        CORE_RUNTIME_PROJECT_SCAN_RECORD_LIMIT
      );
      const response = await sources.projects.listProjects({
        limit: 500,
        status: "active",
        ...(cursor ? { cursor } : {}),
        ...scope
      });
      projectIds.push(...response.items.map((project) => project.projectId));
      assertCoreRuntimeCompleteScanBudget(
        "visible project catalog",
        scannedPages,
        projectIds.length,
        CORE_RUNTIME_PROJECT_SCAN_RECORD_LIMIT,
        response.page.nextCursor ?? undefined
      );
      cursor = nextCoreRuntimePaginationCursor(
        response.page.nextCursor ?? undefined,
        seenCursors,
        "visible project catalog"
      );
    } while (cursor);
    return normalizedSearchProjectIds(projectIds);
  } catch {
    return null;
  }
}

async function persistedSearchResults(
  persistence: PlatformPersistenceService | undefined,
  storage: PlatformStorageOptions,
  sources: PlatformCoreSystemSearchSources,
  query: string,
  limit: number,
  kind?: string,
  scope: PlatformCoreSystemSearchScope = {}
): Promise<PlatformCoreSearchResult | null> {
  if (!persistence?.globalSearch) return null;
  const projectIds = await visibleProjectIdsForProjection(sources, scope);
  if (projectIds === null) return null;
  const namespace = persistenceNamespace(storage.namespace);
  const readLimit = Math.max(limit * 20, 200);
  const result = await persistence.globalSearch.queryLatestDocuments(namespace, {
    ...scope,
    ...(Array.isArray(projectIds) ? { projectIds } : {}),
    query,
    kind,
    limit: readLimit
  });
  if (!result.latestSnapshotId) return null;
  const terms = normalizeSearchTerms(query);
  const diagnostics: string[] = [];
  let candidates = result.documents.map(globalSearchDocumentToCandidate);
  if (sources.ontology && (!kind || isOntologyDefinitionSearchKind(kind))
    && !result.latestSnapshotId.startsWith(GLOBAL_SEARCH_SCOPED_DEFINITIONS_SNAPSHOT_PREFIX)) {
    // Older snapshots collapsed definitions that shared an API name into one document.
    const visibleProjects = projectIds && new Set(projectIds);
    candidates = candidates.filter(candidate => !isOntologyDefinitionSearchKind(candidate.kind));
    try {
      const registry = await (sources.ontology.readRegistry?.(scope) ?? sources.ontology.registry(scope));
      candidates.push(...ontologyCandidates(registry).filter(candidate =>
        isOntologyDefinitionSearchKind(candidate.kind)
        && (!candidate.projectId || (scope.projectId ? candidate.projectId === scope.projectId : !visibleProjects || visibleProjects.has(candidate.projectId)))
        && (!scope.resourceId || !candidate.resourceId || candidate.resourceId === scope.resourceId)
        && (!scope.resourceType || !candidate.resourceType || candidate.resourceType === scope.resourceType)
      ));
      diagnostics.push("ontology definitions read from the current registry pending global search snapshot rebuild");
    } catch (error) {
      diagnostics.push(`ontology definition search unavailable: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const results = candidates
    .filter((candidate) => !kind || candidate.kind === kind)
    .filter((candidate) => matchesTerms(candidate, terms))
    .map((candidate) => toSearchResult(candidate, terms))
    .sort((left, right) => right.score - left.score || left.title.localeCompare(right.title))
    .slice(0, limit);
  const generatedAt = result.generatedAt ?? nowIso();
  const kernel = platformSearchKernelReadModel(results, generatedAt);
  const activeViewDiagnostic = await globalSearchDatasetKernelActiveViewDiagnostic(
    persistence,
    namespace,
    result.latestSnapshotId,
    scope
  );
  return {
    diagnostics: [
      `global search projection ${result.latestSnapshotId} served ${results.length} results`,
      ...(activeViewDiagnostic ? [activeViewDiagnostic] : []),
      ...diagnostics
    ],
    results,
    ...(kernel ? { kernel } : {}),
    storage: platformSearchStorageMetadata({
      source: "global_search_projection",
      generatedAt,
      snapshotId: result.latestSnapshotId
    })
  };
}

async function globalSearchDatasetKernelActiveViewDiagnostic(
  persistence: PlatformPersistenceService,
  namespace: string,
  snapshotId: string,
  tenant: PlatformTenantScope
): Promise<string | undefined> {
  const resolvedTenant = platformTenantScope(tenant);
  const readPlan = planPlatformDatasetKernelGovernedActiveViewRead(
    { datasetId: "global-search" },
    {
      namespace,
      ...resolvedTenant,
      transactionId: snapshotId,
      limit: 1
    },
    { proofMode: "projection_head" }
  );
  const readResult = await executePlatformDatasetKernelReadPlan(persistence, readPlan);
  const activeView = readResult.read.status === "ready" ? readResult.read.activeView : undefined;
  if (!activeView) return undefined;
  const rowCount = activeView.rowCount ?? 0;
  const snapshotStatus = activeView.transactionId === snapshotId ? "matched" : "mismatched";
  return `dataset kernel active view ${activeView.viewId} ${snapshotStatus} snapshot ${snapshotId} with ${rowCount} rows`;
}

function platformSearchKernelReadModel(
  results: SearchResult[],
  generatedAt: string
): PlatformDatasetKernelLineageReadModel | undefined {
  return platformDatasetKernelReadModelFromGlobalSearchResults(results, {
    generatedAt
  });
}

function globalSearchDocumentToCandidate(document: PlatformGlobalSearchDocument): SearchCandidate {
  return {
    context: document.context,
    id: document.id,
    kind: document.kind,
    raw: document.raw,
    scoreBase: document.scoreBase,
    text: document.text,
    title: document.title,
    ...(document.projectId ? { projectId: document.projectId } : {}),
    ...(document.resourceId ? { resourceId: document.resourceId } : {}),
    ...(document.resourceType ? { resourceType: document.resourceType } : {})
  };
}

function candidateScopeFields(candidate: SearchCandidate | undefined): Pick<PlatformGlobalSearchDocument, "projectId" | "resourceId" | "resourceType"> {
  return {
    ...(candidate?.projectId ? { projectId: candidate.projectId } : {}),
    ...(candidate?.resourceId ? { resourceId: candidate.resourceId } : {}),
    ...(candidate?.resourceType ? { resourceType: candidate.resourceType } : {})
  };
}

async function platformDatasetKernelPrimitiveRuntimeSummary(
  persistence: PlatformPersistenceService | undefined,
  namespace: string,
  tenant: PlatformTenantScope
): Promise<PlatformDatasetKernelPrimitiveRuntimeSummary> {
  const emptyInventory = emptyPlatformDatasetKernelGovernedPrimitiveRuntimeInventory();
  const resolvedTenant = platformTenantScope(tenant);
  if (!persistence) {
    return {
      kind: "platform_dataset_kernel_primitive_runtime_summary",
      status: "unavailable",
      namespace,
      tenant: resolvedTenant,
      ...emptyInventory,
      diagnostic: "persistence is not configured"
    };
  }
  try {
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(persistence, {
      namespace,
      ...resolvedTenant,
      publishProofMode: "projection-head",
      publishScanLimit: 100
    });
    return {
      kind: "platform_dataset_kernel_primitive_runtime_summary",
      status: "ready",
      namespace,
      tenant: resolvedTenant,
      ...inventory
    };
  } catch (error) {
    return {
      kind: "platform_dataset_kernel_primitive_runtime_summary",
      status: "error",
      namespace,
      tenant: resolvedTenant,
      ...emptyInventory,
      diagnostic: error instanceof Error ? error.message : String(error)
    };
  }
}

export function createPlatformCoreSystemService(
  appRoot: string,
  options: PlatformCoreRuntimeServiceOptions,
  storage: PlatformStorageOptions,
  persistence?: PlatformPersistenceService,
  searchSources: PlatformCoreSystemSearchSources = {}
): PlatformSystemService {
  const runtimeTenant = platformTenantScope({
    organizationId: options.organizationId,
    spaceId: options.defaultSpaceId
  });
  return {
    health: async () => ({
      ok: true,
      runtime: options.runtimeId,
      sourceConnector: options.sourceConnector,
      documents: 0,
      parts: 0,
      bomUses: 0,
      llmConfigured: await configuredAipLlmAvailable(appRoot, storage, persistence, runtimeTenant),
      approvalGateConfigured: approvalGateConfigured(),
      realWritesEnabled: realWritesEnabled(),
      persistence: persistence?.status() ?? {
        enabled: false,
        backend: "postgres",
        state: "missing",
        error: "PostgreSQL persistence is required"
      }
    }),
    summary: async () => {
      const redis = searchSources.redis ? await searchSources.redis.status() : { configured: false, ok: false };
      const kernelCatalog = platformStorageKernelCatalogReadModel();
      const datasetKernelPrimitives = await platformDatasetKernelPrimitiveRuntimeSummary(
        persistence,
        persistenceNamespace(storage.namespace),
        runtimeTenant
      );
      return {
        ok: true,
        kind: "platform_demo_summary",
        generatedAt: nowIso(),
        runtime: options.runtimeId,
        sourceSystem: options.sourceSystem,
        scenarioRuns: 0,
        optionalCapabilities: {
          cache: redis.configured && redis.ok,
          documentContent: false,
          proposals: false,
          quality: false,
          rateLimits: redis.configured && redis.ok,
          redis: redis.configured && redis.ok
        },
        infrastructure: {
          redis
        },
        ...(searchSources.schedulerStatus ? { schedulerStatus: searchSources.schedulerStatus() } : {}),
        kernelCatalog,
        kernelProjectionAudit: kernelCatalog.projectionIntegrity,
        kernelReadSurface: platformStorageKernelReadSurfaceRuntimeSummary(),
        datasetKernelPrimitives
      };
    },
    search: async (query, limit, kind, scope) => {
      const projected = await persistedSearchResults(persistence, storage, searchSources, query, limit, kind, scope);
      const { results, kernel, storage: searchStorage } = projected ?? await buildSearchResults(searchSources, query, limit, kind, {
        ...scope,
        namespace: persistenceNamespace(storage.namespace)
      });
      return {
        ok: true,
        query,
        limit,
        kind,
        results,
        ...(kernel ? { kernel } : {}),
        ...(searchStorage ? { storage: searchStorage } : {})
      };
    },
    searchDiagnostics: async (query, limit, kind, scope) => {
      const projected = await persistedSearchResults(persistence, storage, searchSources, query, limit, kind, scope);
      const { diagnostics, results, kernel, storage: searchStorage } = projected ?? await buildSearchResults(searchSources, query, limit, kind, {
        ...scope,
        namespace: persistenceNamespace(storage.namespace)
      });
      return {
        ok: true,
        query,
        limit,
        kind,
        results,
        diagnostics: diagnostics.length
          ? diagnostics
          : [`${options.runtimeId} searched project resources and Data Connection registry`],
        ...(kernel ? { kernel } : {}),
        ...(searchStorage ? { storage: searchStorage } : {})
      };
    },
    listSessions: async () => []
  };
}

async function configuredAipLlmAvailable(
  appRoot: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  tenant: PlatformTenantScope
): Promise<boolean> {
  return isAipLlmConfigured({
    appRoot,
    storage,
    persistence,
    tenant,
    enforceAccess: false,
    anyAccount: true
  });
}
