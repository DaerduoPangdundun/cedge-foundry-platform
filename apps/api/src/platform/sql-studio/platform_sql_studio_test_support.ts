import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  DataConnectionMirroredDatasetRowRecord,
  DataConnectionSourceMirrorCheckpointRecord
} from "#shared/data-connection";
import type { SqlStudioHistoryItem, SqlStudioWorksheet } from "#shared/sql-studio";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type {
  PlatformObjectQueryRequest,
  PlatformObjectQueryResponse,
  PlatformObjectSetAccessRequest
} from "#shared/objects";
import type { PlatformPersistenceStatus } from "../../core/persistence/platform_persistence_primitives.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import {
  writeAipControlSettings as writeAipControlSettingsImpl,
  writeAipModelCredential as writeAipModelCredentialImpl
} from "../../aip_control/aip_control.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import type { DataConnectionMirrorDatasetPersistence } from "../../data_connection/storage/data_connection_mirror_dataset_persistence.js";
import type {
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../projects/platform_project_contract.js";
import type { PlatformSqlStudioAccessOptions } from "../../core/runtime/platform_runtime_services.js";
import { createSqlStudioService as createPlatformSqlStudioService } from "./platform_sql_studio.js";
import type { SqlStudioWorkspaceStateRecord } from "./platform_sql_studio_persistence.js";

export const SQL_AI_TEST_TENANT = {
  organizationId: "org-sql-studio-ai-test",
  spaceId: "space-sql-studio-ai-test"
};

export const writeAipControlSettings = (...args: Parameters<typeof writeAipControlSettingsImpl>) =>
  writeAipControlSettingsImpl(
    args[0],
    args[1],
    args[2],
    args[3],
    args[4],
    { ...args[5], tenant: args[5]?.tenant ?? SQL_AI_TEST_TENANT }
  );

export const writeAipModelCredential = (...args: Parameters<typeof writeAipModelCredentialImpl>) =>
  writeAipModelCredentialImpl(
    args[0],
    args[1],
    args[2],
    { ...args[3], ...SQL_AI_TEST_TENANT },
    args[4],
    args[5],
    args[6]
  );

export function createSqlStudioService(
  options: Parameters<typeof createPlatformSqlStudioService>[0]
): ReturnType<typeof createPlatformSqlStudioService> {
  const persistence = {
    ...options.persistence,
    dataConnectionAudit: options.persistence.dataConnectionAudit ?? sourceMirrorCheckpointPersistence([]),
    dataConnectionMirrorDataset: options.persistence.dataConnectionMirrorDataset ?? serviceVisitsMirrorPersistence()
  };
  const service = createPlatformSqlStudioService({
    ...options,
    persistence,
    projects: options.projects ?? projectServiceWithMirrorDatasetResources([serviceVisitsMirrorResource()])
  });
  const tenant = (filters?: PlatformSqlStudioAccessOptions): PlatformSqlStudioAccessOptions => ({
    ...SQL_AI_TEST_TENANT,
    ...(filters ?? {})
  });
  return {
    workspace: (filters) => service.workspace(tenant(filters)),
    execute: (request, filters) => service.execute(request, tenant(filters)),
    saveWorksheet: (request, filters) => service.saveWorksheet(request, tenant(filters)),
    stageWorksheetDraft: (request, filters) => service.stageWorksheetDraft(request, tenant(filters)),
    publishOntologyFunction: (request, filters) => service.publishOntologyFunction(request, tenant(filters)),
    aiSuggestion: (request, filters) => service.aiSuggestion(request, tenant(filters))
  };
}

export function fakePersistence(overrides: Partial<PlatformPersistenceService> = {}): PlatformPersistenceService {
  const states = new Map<string, SqlStudioWorkspaceStateRecord>();
  const history = new Map<string, SqlStudioHistoryItem>();
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    status(): PlatformPersistenceStatus {
      return { enabled: true, backend: "postgres", state: "ready" };
    },
    ready: async () => undefined,
    ping: unused,
    summary: unused,
    getRecord: unused,
    listRecords: unused,
    upsertRecord: unused,
    getValue: unused,
    setValue: unused,
    appendEvent: unused,
    sqlStudio: {
      getWorkspaceState: async (_namespace, projectId) => states.get(projectId) ?? null,
      listHistory: async (_namespace, projectId) => Array.from(history.values())
        .filter((item) => item.id.startsWith(`${projectId}:`))
        .map((item) => ({ ...item, id: item.id.slice(projectId.length + 1) }))
        .sort((left, right) => right.startedAt.localeCompare(left.startedAt) || right.id.localeCompare(left.id))
    },
    writeBatch: async (operations: PlatformPersistenceWriteOperation[]) => {
      for (const operation of operations) {
        if (operation.kind === "sql-studio.workspace-state.upsert") {
          states.set(operation.state.projectId, operation.state);
        } else if (operation.kind === "sql-studio.history.append") {
          history.set(`${operation.projectId}:${operation.item.id}`, {
            ...operation.item,
            id: `${operation.projectId}:${operation.item.id}`
          });
        }
      }
    },
    ...overrides
  };
}

export function mirrorDatasetPersistence(rows: DataConnectionMirroredDatasetRowRecord[]): DataConnectionMirrorDatasetPersistence {
  return {
    listRows: async (_namespace, limit = 50, filters = {}) =>
      filterMirroredRows(rows, filters).slice(0, limit),
    listRowsPage: async (_namespace, options = {}) => {
      const activeRows = options.activeOnly
        ? rows.filter((row) => row.active)
        : rows;
      const filtered = filterMirroredRows(activeRows, options.filters ?? {});
      const limit = options.limit ?? 500;
      const cursorIndex = options.cursor
        ? filtered.findIndex((row) => row.updatedAt === options.cursor?.updatedAt && row.rowId === options.cursor?.rowId)
        : -1;
      const start = cursorIndex >= 0 ? cursorIndex + 1 : 0;
      const pageRows = filtered.slice(start, start + limit);
      const last = pageRows.at(-1);
      return {
        rows: pageRows,
        limit,
        ...(last && start + pageRows.length < filtered.length
          ? { nextCursor: { updatedAt: last.updatedAt, rowId: last.rowId } }
          : {}),
        summary: {
          total: filtered.length,
          active: filtered.filter((row) => row.active).length,
          deleted: filtered.filter((row) => !row.active).length
        }
      };
    },
    listRowEvents: async () => []
  };
}

export function serviceVisitsMirrorPersistence(): DataConnectionMirrorDatasetPersistence {
  return {
    listRows: async (_namespace, limit = 50, filters = {}) =>
      serviceVisitsMirroredRows(filters.projectId ?? "project-one", filters.resourceId ?? "test-service-visits-resource")
        .slice(0, limit),
    listRowsPage: async (_namespace, options = {}) => {
      const projectId = options.filters?.projectId ?? "project-one";
      const resourceId = options.filters?.resourceId ?? "test-service-visits-resource";
      const rows = serviceVisitsMirroredRows(projectId, resourceId);
      const limit = options.limit ?? 500;
      return {
        rows: rows.slice(0, limit),
        limit,
        summary: { total: rows.length, active: rows.length, deleted: 0 }
      };
    },
    listRowEvents: async () => []
  };
}

export function serviceVisitsMirroredRows(projectId: string, resourceId: string): DataConnectionMirroredDatasetRowRecord[] {
  return Array.from({ length: 72 }, (_, index) => {
    const rowNumber = index + 1;
    const status = rowNumber % 17 === 0 || rowNumber % 14 === 0
      ? "missed"
      : rowNumber % 12 === 0
        ? "rescheduled"
        : "completed";
    const scheduled = 1745779620000000 + index * 960000000;
    return mirroredWindchillRow({
      rowId: `service-visit-${rowNumber}`,
      mirrorId: "source-mirror:test:source-:sync-service-visits",
      projectId,
      resourceId,
      resourceType: "dataset",
      sourceId: "source-",
      sourceInstanceId: "source-instance:source-",
      sourcePrimaryKey: `visit-${rowNumber}`,
      targetDatasetId: `dataset:${projectId}:service-visits`,
      targetObjectTypeId: "service_visits",
      payload: {
        id: `service-visit-${rowNumber}`,
        name: `visit-${rowNumber}`,
        business_id: rowNumber,
        contract_id: `contract-${index + 200}`,
        scheduled_at: scheduled,
        completed_at: status === "completed" ? scheduled + 242000000 : null,
        crew_lead_id: `crew-${index + 400}`,
        status
      },
      lastRunId: "test-service-visits-run",
      active: true,
      updatedAt: `2026-04-${String(1 + (index % 28)).padStart(2, "0")}T12:29:54.000Z`,
      provenance: {
        provider: "source_mirror",
        registryVersion: "test",
        sourceSystem: "Test service"
      }
    });
  });
}

export function serviceVisitsMirrorResource(): PlatformProjectResourceRecord {
  return mirrorDatasetResource({
    resourceId: "test-service-visits-resource",
    projectId: "*",
    name: "Service visits test mirror",
    metadata: {
      dataConnection: {
        kind: "data_connection.mirror_output_dataset",
        sourceId: "source-",
        targetDatasetId: "dataset:test:service-visits",
        targetObjectTypeId: "service_visits"
      }
    }
  });
}

export function sourceMirrorCheckpointPersistence(
  checkpoints: DataConnectionSourceMirrorCheckpointRecord[]
): NonNullable<PlatformPersistenceService["dataConnectionAudit"]> {
  const listSourceMirrorCheckpointsPage: NonNullable<PlatformPersistenceService["dataConnectionAudit"]>["listSourceMirrorCheckpointsPage"] = async (
    _namespace,
    options = {}
  ) => {
    const filtered = checkpoints
      .filter((checkpoint) =>
        (!options.projectId || checkpoint.projectId === options.projectId)
        && (!options.resourceId || checkpoint.resourceId === options.resourceId)
        && (!options.resourceType || checkpoint.resourceType === options.resourceType)
        && (!options.sourceId || checkpoint.sourceId === options.sourceId)
        && (!options.targetDatasetId || checkpoint.targetDatasetId === options.targetDatasetId)
        && (!options.targetObjectTypeId || checkpoint.targetObjectTypeId === options.targetObjectTypeId)
      );
    const cursorIndex = options.cursor
      ? filtered.findIndex((checkpoint) => checkpoint.checkpointId === options.cursor?.checkpointId)
      : -1;
    const start = cursorIndex >= 0 ? cursorIndex + 1 : 0;
    const limit = options.limit ?? 1000;
    const pageCheckpoints = filtered.slice(start, start + limit);
    const last = pageCheckpoints.at(-1);
    return {
      checkpoints: pageCheckpoints,
      ...(last && start + pageCheckpoints.length < filtered.length
        ? { nextCursor: { dueAt: last.updatedAt, checkpointId: last.checkpointId } }
        : {})
    };
  };
  return {
    listSourceMirrorCheckpointsPage
  } as unknown as NonNullable<PlatformPersistenceService["dataConnectionAudit"]>;
}

export function filterMirroredRows(
  rows: DataConnectionMirroredDatasetRowRecord[],
  filters: {
    projectId?: string;
    resourceId?: string;
    resourceType?: string;
    sourceId?: string;
    targetDatasetId?: string;
    targetObjectTypeId?: string;
    active?: boolean;
  }
): DataConnectionMirroredDatasetRowRecord[] {
  return rows.filter((row) =>
    (!filters.projectId || row.projectId === filters.projectId)
    && (!filters.resourceId || row.resourceId === filters.resourceId)
    && (!filters.resourceType || row.resourceType === filters.resourceType)
    && (!filters.sourceId || row.sourceId === filters.sourceId)
    && (!filters.targetDatasetId || row.targetDatasetId === filters.targetDatasetId)
    && (!filters.targetObjectTypeId || row.targetObjectTypeId === filters.targetObjectTypeId)
    && (filters.active === undefined || row.active === filters.active)
  );
}

export function mirroredWindchillRow(
  overrides: Partial<DataConnectionMirroredDatasetRowRecord> = {}
): DataConnectionMirroredDatasetRowRecord {
  return {
    rowId: "mirrored-row-doc",
    mirrorId: "source-mirror:project-mirror:source-windchill-wrs-core:sync-windchill-documents-content",
    projectId: "project-mirror",
    sourceId: "source-windchill-wrs-core",
    sourceInstanceId: "source-instance:source-windchill-wrs-core",
    sourcePrimaryKey: "windchill:documents:1",
    targetDatasetId: "ontology/windchill",
    targetObjectTypeId: "entityset:DocMgmt/Documents",
    schemaVersion: "foundry-platform-data-connection-v1",
    schemaDigest: "schema-windchill",
    contentDigest: "content-windchill",
    payload: {
      Number: "0000000273",
      Name: "WCAI-CREO-CHANNEL - channel"
    },
    searchText: "0000000273 WCAI-CREO-CHANNEL - channel",
    latestEventId: "mirrored-row-event-doc",
    lastRunId: "windchill-run-documents",
    active: true,
    firstSeenAt: "2026-07-05T16:53:51.695Z",
    updatedAt: "2026-07-05T16:53:51.695Z",
    diagnostics: [],
    provenance: {
      provider: "source_mirror",
      registryVersion: "foundry-platform-data-connection-v1",
      sourceSystem: "PTC Windchill"
    },
    ...overrides
  };
}

export function windchillCheckpoint(
  overrides: Partial<DataConnectionSourceMirrorCheckpointRecord> = {}
): DataConnectionSourceMirrorCheckpointRecord {
  return {
    checkpointId: "checkpoint-windchill-documents",
    mirrorId: "source-mirror:project-mirror:source-windchill-wrs-core:sync-windchill-documents-content",
    projectId: "project-mirror",
    sourceId: "source-windchill-wrs-core",
    sourceName: "Windchill WRS/OData",
    sourceInstanceId: "source-instance:source-windchill-wrs-core",
    mode: "append",
    status: "ready",
    targetDatasetId: "ontology/windchill",
    targetObjectTypeId: "entityset:DocMgmt/Documents",
    checkpoint: "2026-07-05T16:53:51.695Z",
    lastRunId: "windchill-run-documents",
    lastSuccessfulRunId: "windchill-run-documents",
    lastSuccessfulRunAt: "2026-07-05T16:53:51.695Z",
    rowsMirrored: 2,
    createdAt: "2026-07-05T16:53:00.000Z",
    updatedAt: "2026-07-05T16:54:00.000Z",
    diagnostics: [],
    provenance: {
      provider: "source_mirror_checkpoint",
      registryVersion: "foundry-platform-data-connection-v1",
      sourceSystem: "PTC Windchill"
    },
    ...overrides
  };
}

export function mirrorDatasetResource(overrides: Partial<PlatformProjectResourceRecord> = {}): PlatformProjectResourceRecord {
  const now = "2026-07-05T16:53:51.695Z";
  return {
    resourceId: "data-connection-mirror-project-mirror-windchill-documents",
    projectId: "project-mirror",
    name: "Windchill Documents mirror",
    kind: "file",
    resourceType: "dataset",
    status: "active",
    icon: "database",
    createdAt: now,
    createdBy: "tester",
    updatedAt: now,
    updatedBy: "tester",
    tags: ["data-connection", "mirror"],
    section: "files",
    metadata: {
      dataConnection: {
        kind: "data_connection.mirror_output_dataset",
        sourceId: "source-windchill-wrs-core",
        targetDatasetId: "dataset:project-mirror:data-connection-mirror-project-mirror-windchill-documents",
        targetObjectTypeId: "entityset:DocMgmt/Documents"
      }
    },
    ...overrides
  };
}

export function projectServiceWithMirrorDatasetResources(
  resources: PlatformProjectResourceRecord[]
): PlatformProjectService {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  type ProjectResourceSearchOptions = NonNullable<
    Parameters<NonNullable<PlatformProjectService["searchResources"]>>[0]
  >;
  return {
    listProjects: unused,
    getProject: async (projectId: string) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-07-05T16:53:51.695Z",
      project: {
        projectId,
        name: projectId,
        portfolio: "Test",
        role: "owner",
        status: "active",
        icon: "folder-close",
        createdAt: "2026-07-05T16:53:51.695Z",
        createdBy: "tester",
        updatedAt: "2026-07-05T16:53:51.695Z",
        updatedBy: "tester",
        tags: [],
        members: []
      }
    }),
    getResource: async (projectId: string, resourceId: string) => {
      const resource = resources.find((candidate) => candidate.resourceId === resourceId
        && (candidate.projectId === projectId || candidate.projectId === "*"));
      return {
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-07-05T16:53:51.695Z",
        resource: resource
          ? resource.projectId === "*" ? { ...resource, projectId } : resource
          : null
      };
    },
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: unused,
    searchResources: async (options: ProjectResourceSearchOptions = {}) => {
      const matched = resources.filter((resource) =>
        (!options.projectId || resource.projectId === options.projectId || resource.projectId === "*")
        && (!options.resourceType || resource.resourceType === options.resourceType)
        && (!options.status || resource.status === options.status)
      ).map((resource) => resource.projectId === "*" && options.projectId
        ? { ...resource, projectId: options.projectId }
        : resource);
      const start = Number(options.cursor ?? "0") || 0;
      const limit = options.limit ?? matched.length;
      const pageResources = matched.slice(start, start + limit);
      return {
        ok: true,
        kind: "platform_project_resources",
        generatedAt: "2026-07-05T16:53:51.695Z",
        total: matched.length,
        items: pageResources,
        page: {
          limit,
          nextCursor: start + pageResources.length < matched.length
            ? String(start + pageResources.length)
            : null,
        },
      };
    },
    createResource: unused,
    updateResource: unused,
    archiveResource: unused,
    listResourceFiles: unused,
    readResourceFile: unused
  } as unknown as PlatformProjectService;
}

export function inaccessibleProjectService(): PlatformProjectService {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    listProjects: unused,
    getProject: async () => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-06-06T00:00:00.000Z",
      project: null
    }),
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: unused,
    createResource: unused,
    updateResource: unused,
    archiveResource: unused,
    listResourceFiles: unused,
    readResourceFile: unused
  } as unknown as PlatformProjectService;
}
