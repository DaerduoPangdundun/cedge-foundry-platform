import {dataConnectionSourceAccessAllowed} from "../../../data_connection/scope/scope.js";
import {projectManageAccessElevation} from "../../projects/access/platform_project_access_elevation.js";
import {createHash} from "node:crypto";
import type {PlatformProjectResourceRecord} from "#shared/projects";
import type {DataConnectionProjectScope} from "../../../data_connection/scope/project_scope.js";
import {resolveDataConnectionSourceResourceAuthority} from "../../../data_connection/scope/source_resource_authority.js";
import {intersectPlatformPrincipal} from "../../identity/access/platform_principal_authority.js";
import {SqlStudioServiceError, type SqlStudioServiceOptions, type SqlStudioRequestContext, type SqlStudioServiceState} from "../support/platform_sql_studio_internal.js";
import {projectContextForScope, sqlStudioPersistenceNamespace} from "../workspace/platform_sql_studio_workspace.js";
import {dataConnectionMirrorTables} from "../catalog/platform_sql_studio_mirror_tables.js";
import {executeSql} from "../dialect/platform_sql_studio_data_sql.js";
import {assertSqlStudioReadOnlyQuery} from "./platform_sql_studio_read_guard.js";
import {normalizeSqlStudioTimeout, runWithSqlExecutionBudget} from "./platform_sql_studio_execution_budget.js";
import type {SqlStudioReadRequest, SqlStudioReadSnapshot, SqlStudioReadQueryRequest, SqlStudioReadQueryResponse} from "./platform_sql_studio_read_contract.js";

export const sqlStudioReadDigest = (value: unknown): string => {
  const canonical = (item: unknown): unknown => Array.isArray(item) ? item.map(canonical) : item && typeof item === "object"
    ? Object.fromEntries(Object.entries(item).filter(([, entry]) => entry !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => [key, canonical(entry)])) : item;
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
};
const fail = (message = "The SQL dataset or its current source authority is unavailable.", status = 403): never => {throw new SqlStudioServiceError(message, status);};
const metadata = (resource: PlatformProjectResourceRecord): {sourceId: string; targetDatasetId?: string; targetObjectTypeId?: string} | undefined => {
  const value = resource.metadata?.dataConnection;
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  return record.kind === "data_connection.mirror_output_dataset" && typeof record.sourceId === "string"
    && (typeof record.targetDatasetId === "string" && record.targetDatasetId || typeof record.targetObjectTypeId === "string" && record.targetObjectTypeId)
    ? {sourceId: record.sourceId, ...(typeof record.targetDatasetId === "string" ? {targetDatasetId: record.targetDatasetId} : {}), ...(typeof record.targetObjectTypeId === "string" ? {targetObjectTypeId: record.targetObjectTypeId} : {})} : undefined;
};

/** Native bounded SQL reads do not initialize a workspace, resolve an AI model, persist query history, or reuse private worksheets. */
export function createSqlStudioReadService(options: SqlStudioServiceOptions) {
  const namespace = sqlStudioPersistenceNamespace(options.storage?.namespace);
  async function current(filters: SqlStudioRequestContext | undefined) {
    if (!filters?.actor || filters.principal?.id !== filters.actor || !options.resolveModelPrincipal || !options.projects || !options.dataConnection?.()) return fail("SQL read authority services are unavailable.", 503);
    const fresh = await options.resolveModelPrincipal(filters.actor, {organizationId: filters.organizationId!, spaceId: filters.spaceId!});
    if (!fresh || fresh.id !== filters.actor) return fail();
    const principal = intersectPlatformPrincipal(fresh, filters.principal);
    const access: SqlStudioRequestContext = {actor: filters.actor, organizationId: filters.organizationId, spaceId: filters.spaceId, projectId: filters.projectId,
      ...(filters.resourceId ? {resourceId: filters.resourceId, resourceType: filters.resourceType} : {}), principal, actorGroups: principal.groups ?? [], actorPermissions: principal.permissions ?? [], actorMarkingIds: principal.markingIds ?? [],
      ...(principal.permissions?.includes("project.manage") ? projectManageAccessElevation(filters.actor) : {})};
    const project = await projectContextForScope(access, options.projects);
    const scope: DataConnectionProjectScope = {organizationId: filters.organizationId, spaceId: filters.spaceId, projectId: project.id, actor: filters.actor, actorGroups: principal.groups, sourceAccessMode: "read"};
    return {access, project, scope, registry: await options.dataConnection()!.registry(scope)};
  }
  async function resources(filters: SqlStudioRequestContext | undefined, request: SqlStudioReadRequest) {
    const authority = await current(filters), projects = options.projects!;
    const ids = request.resourceIds?.length ? [...new Set(request.resourceIds)] : filters?.resourceId ? [filters.resourceId] : undefined;
    if (ids && (ids.length > 8 || filters?.resourceId && ids.some(id => id !== filters.resourceId))) return fail("SQL dataset bindings do not match the requested resource scope.");
    const candidates: PlatformProjectResourceRecord[] = [];
    if (ids) {
      for (const id of ids) candidates.push((await projects.getResource!(authority.project.id, id, authority.access)).resource);
    } else {
      if (!projects.searchResources) return fail("SQL dataset resource search is unavailable.", 503);
      let cursor: string | undefined; const seen = new Set<string>();
      do {
        const page = await projects.searchResources({...authority.access, projectId: authority.project.id, resourceType: "dataset", status: "active", limit: 100, ...(cursor ? {cursor} : {})});
        candidates.push(...page.items);
        if (candidates.length > 100) return fail("Narrow SQL discovery to a dataset resource; this project exceeds the bounded catalog size.", 413);
        const next = page.page.nextCursor;
        if (next && seen.has(next)) return fail("SQL dataset pagination did not advance.", 409);
        if (next) seen.add(next); cursor = next ?? undefined;
      } while (cursor);
    }
    const visible = [];
    for (const resource of candidates) {
      const sourceMetadata = metadata(resource);
      if (resource.projectId !== authority.project.id || resource.resourceType !== "dataset" || resource.status !== "active" || !sourceMetadata) {if (ids) return fail(); continue;}
      const source = authority.registry.sources.find(item => item.id === sourceMetadata.sourceId);
      const proof = source ? await resolveDataConnectionSourceResourceAuthority({source, scope: authority.scope, projects, projectAccess: authority.access}) : undefined;
      if (!proof) {if (ids) return fail(); continue;}
      visible.push({resource, sourceId: source!.id, authorityRevision: sqlStudioReadDigest({resource, source: proof.revision})});
    }
    if (ids && visible.length !== ids.length) return fail();
    return {...authority, visible};
  }
  async function readSnapshot(filters: SqlStudioRequestContext | undefined, request: SqlStudioReadRequest = {}): Promise<SqlStudioReadSnapshot> {
    const before = await resources(filters, request), rows = [];
    for (const item of before.visible) {
      const scoped = {...before.access, resourceId: item.resource.resourceId, resourceType: "dataset"};
      const nativeDataset = options.dataConnectionMirrorDataset ?? options.persistence.dataConnectionMirrorDataset;
      if (!nativeDataset) return fail("SQL mirror persistence is unavailable.", 503);
      let scannedRows = 0;
      const binding = metadata(item.resource)!;
      const guardedOptions = {...options, dataConnectionMirrorDataset: {...nativeDataset, listRowsPage: async (...args: Parameters<typeof nativeDataset.listRowsPage>) => {
        if (!args[1]?.cursor) scannedRows = 0;
        const page = await nativeDataset.listRowsPage(...args);
        scannedRows += page.rows.length;
        if (scannedRows > 10000) return fail("This SQL input exceeds 10,000 rows.", 413);
        if (page.summary?.active !== undefined && page.summary.active > 10000) return fail("This dataset exceeds the bounded public SQL input size of 10,000 rows.", 413);
        if (page.rows.some(row => row.projectId !== before.project.id || row.resourceId !== item.resource.resourceId || row.resourceType !== "dataset" || row.sourceId !== item.sourceId || binding.targetDatasetId && row.targetDatasetId !== binding.targetDatasetId || binding.targetObjectTypeId && row.targetObjectTypeId !== binding.targetObjectTypeId || !dataConnectionSourceAccessAllowed(row.security, before.scope))) return fail();
        return page;
      }}};
      const preview = await dataConnectionMirrorTables(before.project, guardedOptions, namespace, scoped, true);
      if (preview.reduce((count, table) => count + table.rowCount, 0) > 10_000) return fail("This dataset exceeds the bounded native public SQL input size of 10,000 rows.", 413);
      const tables = await dataConnectionMirrorTables(before.project, guardedOptions, namespace, scoped, false);
      if (rows.reduce((count, item) => count + item.table.rows.length, 0) + tables.reduce((count, table) => count + table.rows.length, 0) > 10000) return fail("Narrow the SQL datasets to at most 10,000 input rows.", 413);
      if (tables.some(table => table.resourceId !== item.resource.resourceId || table.sourceId !== item.sourceId)) return fail("The SQL table no longer matches its physical dataset/source binding.", 409);
      for (const table of tables) rows.push({resourceId: item.resource.resourceId, sourceId: item.sourceId,
        revision: item.authorityRevision, table});
    }
    const after = await resources(filters, request);
    if (sqlStudioReadDigest(before.visible.map(item => item.authorityRevision)) !== sqlStudioReadDigest(after.visible.map(item => item.authorityRevision))) return fail("SQL source authority changed during the read.", 409);
    const tables = rows.sort((a, b) => a.resourceId.localeCompare(b.resourceId) || a.table.id.localeCompare(b.table.id));
    return {projectId: before.project.id, revision: sqlStudioReadDigest(tables.map(item => ({resourceId: item.resourceId, tableId: item.table.id, revision: item.revision, table: item.table}))), tables};
  }
  async function queryReadOnly(request: SqlStudioReadQueryRequest, filters: SqlStudioRequestContext | undefined): Promise<SqlStudioReadQueryResponse> {
    const sql = assertSqlStudioReadOnlyQuery(request.sql);
    if (!request.resourceIds.length || request.resourceIds.length > 8) return fail("Bind between one and eight physical SQL datasets.", 400);
    const snapshot = await readSnapshot(filters, {resourceIds: request.resourceIds});
    if (snapshot.tables.reduce((count, item) => count + item.table.rows.length, 0) > 10_000) return fail("The combined SQL input exceeds 10,000 rows.", 413);
    for (const [id, revision] of Object.entries(request.expectedRevisions ?? {})) {
      if (sqlStudioReadDigest(snapshot.tables.filter(item => item.resourceId === id).map(item => item.revision)) !== revision) return fail("The SQL dataset version changed.", 409);
    }
    const project = await projectContextForScope(filters, options.projects);
    const state: SqlStudioServiceState = {savedWorksheets: [], worksheetDrafts: [], savedResultTables: [], tableSnapshots: [], tableReferences: [], savedBuilds: [], historyItems: []};
    const limit = Math.max(1, Math.min(1000, Math.floor(request.rowLimit ?? 100)));
    const execution = runWithSqlExecutionBudget(normalizeSqlStudioTimeout(request.timeoutMs), () => executeSql(project, state, sql, undefined, limit, snapshot.tables.map(item => item.table)));
    const after = await readSnapshot(filters, {resourceIds: request.resourceIds});
    if (after.revision !== snapshot.revision) return fail("SQL data or source authority changed during query execution.", 409);
    if (execution.savedTable || execution.build || execution.transaction) return fail("A read-only SQL query attempted a mutation.", 409);
    return {revision: snapshot.revision, sources: snapshot.tables.map(({resourceId, sourceId, revision}) => ({resourceId, sourceId, revision})), execution};
  }
  return {readSnapshot, queryReadOnly};
}
