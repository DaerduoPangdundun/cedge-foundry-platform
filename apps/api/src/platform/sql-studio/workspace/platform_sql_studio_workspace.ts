import type {
  SqlStudioHistoryItem,
  SqlStudioTable,
  SqlStudioWorksheet,
  SqlStudioWorkspaceResponse
} from "#shared/sql-studio";
import {
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformProjectService } from "../../projects/platform_project_contract.js";
import {
  platformTenantScope,
  type PlatformTenantScope
} from "../../tenancy/platform_tenant_scope.js";
import type { SqlStudioWorkspaceStateRecord } from "../persistence/platform_sql_studio_persistence.js";
import {
  SqlStudioServiceError,
  type SqlStudioProjectContext,
  type SqlStudioRequestContext,
  type SqlStudioServiceState
} from "../support/platform_sql_studio_internal.js";
import { sqlTableWithSnapshotSummary, sqlEnsureStateTableSnapshots } from "../dialect/platform_sql_studio_version_sql.js";

const SQL_STUDIO_AREA = "sql-studio";

export function sqlStudioCanonicalResourcePath(path: string): string {
  const trimmed = path.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//iu.test(trimmed)) return trimmed;
  const segments = trimmed.split("/").map((segment) => segment.trim()).filter(Boolean);
  return `/${segments.join("/")}`;
}

export function sqlStudioPersistenceNamespace(namespace: string | undefined): string {
  return persistenceNamespace(namespace);
}

export async function projectContextForScope(
  filters: SqlStudioRequestContext | undefined,
  projects: PlatformProjectService | undefined
): Promise<SqlStudioProjectContext> {
  const scopedProjectId = filters?.projectId?.trim();
  if (!scopedProjectId) {
    throw new SqlStudioServiceError("sql studio access requires projectId", 400);
  }
  const project = await projects?.getProject(scopedProjectId, filters);
  if (!project?.project) {
    if (!projects) throw new SqlStudioServiceError("sql studio project service is required", 503);
    throw new SqlStudioServiceError("sql studio project access is forbidden", 403);
  }
  return {
    id: project.project.projectId,
    name: project.project.name,
    path: sqlStudioCanonicalResourcePath(
      project.project.name
    ),
    owner: project.project.updatedBy || project.project.createdBy
  };
}

export async function stateForProject(
  project: SqlStudioProjectContext,
  persistence: PlatformPersistenceService,
  namespace: string,
  tenantScope: PlatformTenantScope = {}
): Promise<SqlStudioServiceState> {
  const tenant = platformTenantScope(tenantScope);
  try {
    const dedicated = requireDedicatedSqlStudioPersistence(persistence);
    const [record, historyItems] = await Promise.all([
      dedicated.getWorkspaceState(namespace, project.id, tenant),
      dedicated.listHistory(namespace, project.id, tenant)
    ]);
    if (record) return normalizeState(record, project, historyItems);

    const created = defaultStateForProject();
    await persistState(project, created, "sql-studio.workspace.initialized", persistence, namespace, tenant);
    return created;
  } catch (error) {
    rethrowConfiguredPersistenceError(persistence, error, "Read SQL Studio workspace state");
    throw error;
  }
}

export async function persistState(
  project: SqlStudioProjectContext,
  state: SqlStudioServiceState,
  eventType: string,
  persistence: PlatformPersistenceService,
  namespace: string,
  tenantScope: PlatformTenantScope = {},
  historyItem?: SqlStudioHistoryItem
): Promise<void> {
  const tenant = platformTenantScope(tenantScope);
  const updatedAt = new Date().toISOString();
  const payload: SqlStudioWorkspaceStateRecord = {
    projectId: project.id,
    updatedAt,
    savedWorksheets: state.savedWorksheets,
    worksheetDrafts: state.worksheetDrafts,
    savedResultTables: state.savedResultTables,
    tableSnapshots: state.tableSnapshots,
    tableReferences: state.tableReferences,
    savedBuilds: state.savedBuilds,
    savedResultTable: state.savedResultTables[0] ?? null,
    savedBuild: state.savedBuilds[0] ?? null
  };
  try {
    await persistence.writeBatch([
      {
        kind: "sql-studio.workspace-state.upsert",
        namespace,
        ...tenant,
        state: payload
      },
      ...(historyItem ? [{
        kind: "sql-studio.history.append" as const,
        namespace,
        projectId: project.id,
        ...tenant,
        item: historyItem
      }] : []),
      {
        kind: "event.append",
        event: {
          namespace,
          ...tenant,
          area: SQL_STUDIO_AREA,
          eventType,
          recordId: project.id,
          payload: {
            projectId: project.id,
            worksheetCount: state.savedWorksheets.length,
            historyCount: state.historyItems.length,
            resultTableCount: state.savedResultTables.length,
            hasResultTable: state.savedResultTables.length > 0
          }
        }
      }
    ]);
  } catch (error) {
    rethrowConfiguredPersistenceError(persistence, error, "Persist SQL Studio workspace state");
    throw error;
  }
}

export function workspaceResponse(
  project: SqlStudioProjectContext,
  state: SqlStudioServiceState,
  options: {
    ai?: SqlStudioWorkspaceResponse["ai"];
    mirrorTables?: SqlStudioTable[];
    objectTypes?: SqlStudioTable[];
    actor?: string;
  } = {}
): SqlStudioWorkspaceResponse {
  const mirrorTables = options.mirrorTables ?? [];
  const analyticsTables = state.savedResultTables.map((table) => (
    sqlTableWithSnapshotSummary(state, table)
  ));
  return {
    ok: true,
    kind: "sql_studio_workspace",
    generatedAt: new Date().toISOString(),
    project,
    folders: [
      {
        id: "raw_data",
        name: "raw_data",
        path: `${project.path}/raw_data`,
        tables: mirrorTables
      },
      {
        id: "analytics_tables",
        name: "analytics_tables",
        path: `${project.path}/analytics_tables`,
        tables: analyticsTables
      }
    ],
    ...(options.objectTypes ? { objectTypes: options.objectTypes } : {}),
    ...(options.ai ? { ai: options.ai } : {}),
    worksheets: state.savedWorksheets
      .filter((worksheet) => worksheet.scope === "project" || (
        Boolean(options.actor)
        && worksheet.ownerId === options.actor
      ))
      .map((worksheet) => {
        const staged = options.actor
          ? state.worksheetDrafts.find((draft) => (
              draft.actor === options.actor
              && draft.worksheetId === worksheet.id
            ))
          : undefined;
        return staged
          ? {
              ...worksheet,
              staged: {
                sql: staged.sql,
                stagedAt: staged.stagedAt,
                baseVersion: staged.baseVersion
              }
            }
          : worksheet;
      }),
    history: state.historyItems,
    builds: state.savedBuilds,
    lineage: {
      nodes: [
        ...mirrorTables.map((table) => ({
          id: table.id,
          label: table.name,
          kind: "uploaded-dataset" as const
        })),
        ...state.savedResultTables.map((table) => ({
          id: table.id,
          label: table.name,
          kind: "transform" as const
        }))
      ],
      edges: state.savedResultTables.flatMap((table) => (
        table.inputs ?? []
      ).map((inputId) => ({
        id: `${inputId}-to-${table.id}`,
        from: inputId,
        to: table.id
      })))
    }
  };
}

function defaultStateForProject(): SqlStudioServiceState {
  return {
    savedWorksheets: [],
    worksheetDrafts: [],
    savedResultTables: [],
    tableSnapshots: [],
    tableReferences: [],
    savedBuilds: [],
    historyItems: []
  };
}

function requireDedicatedSqlStudioPersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["sqlStudio"]> {
  if (!persistence.sqlStudio) {
    throw new SqlStudioServiceError("PostgreSQL SQL Studio persistence is required", 503);
  }
  return persistence.sqlStudio;
}

function normalizeState(
  payload: SqlStudioWorkspaceStateRecord,
  project: SqlStudioProjectContext,
  historyItems: SqlStudioHistoryItem[]
): SqlStudioServiceState {
  if (!Array.isArray(payload.savedWorksheets)) {
    throw new SqlStudioServiceError("Persisted SQL Studio workspace worksheets are invalid", 500);
  }
  payload.savedWorksheets.forEach(assertValidPersistedWorksheet);
  const hasPluralState = Array.isArray(payload.savedResultTables) && Array.isArray(payload.savedBuilds);
  if (!hasPluralState && (!("savedResultTable" in payload) || !("savedBuild" in payload))) {
    throw new SqlStudioServiceError("Persisted SQL Studio workspace state is incomplete", 500);
  }
  const savedResultTables = hasPluralState
    ? payload.savedResultTables!
    : payload.savedResultTable ? [payload.savedResultTable] : [];
  const savedBuilds = hasPluralState
    ? payload.savedBuilds!
    : payload.savedBuild ? [payload.savedBuild] : [];
  const normalized: SqlStudioServiceState = {
    savedWorksheets: payload.savedWorksheets,
    worksheetDrafts: Array.isArray(payload.worksheetDrafts) ? payload.worksheetDrafts : [],
    savedResultTables: savedResultTables.map((table) => ({
      ...table,
      path: sqlStudioCanonicalResourcePath(table.path)
    })),
    tableSnapshots: Array.isArray(payload.tableSnapshots) ? payload.tableSnapshots : [],
    tableReferences: Array.isArray(payload.tableReferences) ? payload.tableReferences : [],
    savedBuilds,
    historyItems
  };
  sqlEnsureStateTableSnapshots(normalized);
  return normalized;
}

function assertValidPersistedWorksheet(worksheet: SqlStudioWorksheet): void {
  if (!Array.isArray(worksheet.versions) || !worksheet.versions.length) {
    throw new SqlStudioServiceError(`Persisted SQL Studio worksheet ${worksheet.id} has no version history`, 500);
  }
  const currentVersion = worksheet.versions.at(-1);
  if (
    !currentVersion
    || currentVersion.version !== worksheet.version
    || currentVersion.sql !== worksheet.sql
    || currentVersion.savedAt !== worksheet.savedAt
  ) {
    throw new SqlStudioServiceError(`Persisted SQL Studio worksheet ${worksheet.id} version history is inconsistent`, 500);
  }
}
