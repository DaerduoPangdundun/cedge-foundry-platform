import type {PlatformOperationDefinition, PlatformOperationSdkAuthoritySnapshot, PlatformOperationTarget} from "#shared/platform-operations";
import type {PlatformSqlStudioService} from "../../../core/runtime/platform_runtime_services.js";
import {resolvePlatformOperationProjectAuthority as projectAuthority, platformOperationAuthorityDigest as hash, type PlatformOperationAuthorityServices} from "../../operations/platform_operation_project_authority.js";
import {PlatformOperationError, type PlatformOperationContext, type PlatformOperationContribution, type PlatformOperationOwnerContribution} from "../../operations/platform_operation_registry.js";
import {createPlatformOperationCursor} from "../../operations/platform_operation_cursor.js";
import type {SqlStudioReadSnapshot, SqlStudioReadTable} from "../read/platform_sql_studio_read_contract.js";
import {SQL_STUDIO_OPERATIONS, sqlReadInput, sqlReadOutput, type SqlReadAction} from "./sql_studio_operation_contract.js";
export {SQL_STUDIO_OPERATIONS} from "./sql_studio_operation_contract.js";
export type SqlStudioOperationServices = PlatformOperationAuthorityServices & {sqlStudio(): PlatformSqlStudioService | undefined};
const unavailable = (status = 403): never => {throw new PlatformOperationError("sql_read_unavailable", "The SQL dataset, query or its current authority is unavailable.", status);};
async function guard<T>(run: () => Promise<T>): Promise<T> {try {return await run();} catch (error) {if (error instanceof PlatformOperationError) throw error; const status = (error as {status?: number})?.status; return unavailable(typeof status === "number" ? status : 503);}}
const columns = (table: SqlStudioReadTable["table"]) => table.columns.map(({id, label, type}) => ({id, label, type}));
const revision = (snapshot: SqlStudioReadSnapshot, id: string) => hash(snapshot.tables.filter(item => item.resourceId === id).map(item => item.revision));
const publicTable = (item: SqlStudioReadTable, snapshot: SqlStudioReadSnapshot) => ({resourceId: item.resourceId, sourceId: item.sourceId, tableId: item.table.id,
  name: item.table.name, revision: revision(snapshot, item.resourceId), rowCount: item.table.rowCount, columns: columns(item.table)});

/** Published application surface over the native bounded read service; no HTTP forwarding, model execution, workspace mutation or private query-history exposure. */
export function sqlStudioOperationContributions(services: SqlStudioOperationServices): PlatformOperationOwnerContribution {
  const owner = {kind: "platform" as const, id: "sql", version: "1.0.0"}, cursors = createPlatformOperationCursor();
  async function authorize(action: SqlReadAction, context: PlatformOperationContext) {
    return projectAuthority(services, context, {mode: "read", requireActiveResource: true, resourceTypes: ["dataset"], allowedPrincipalSources: ["verified_session", "api_key", "mcp_oauth"],
      requiredPermissions: ["sql.read", ...(action === "preview" || action === "query" ? ["sql.preview"] : [])]});
  }
  async function prepare(action: SqlReadAction, input: Readonly<Record<string, unknown>>, context: PlatformOperationContext) {
    const authority = await authorize(action, context), service = services.sqlStudio();
    if (!service?.readSnapshot || !service.queryReadOnly) return unavailable(503);
    if (action === "query" && (input.additionalResourceIds as unknown[] | undefined)?.length && input.allowAdditionalDatasets !== true) return unavailable();
    const resourceIds = action === "catalog" ? undefined : [String(input.datasetResourceId), ...(input.additionalResourceIds as string[] ?? [])];
    const filters = {...authority.projectAccess, projectId: authority.project!.projectId, principal: authority.principal,
      ...(authority.resource ? {resourceId: authority.resource.resourceId, resourceType: authority.resource.resourceType} : {})};
    if (authority.resource && resourceIds?.some(id => id !== authority.resource!.resourceId)) return unavailable();
    const snapshot = await service.readSnapshot(filters, {resourceIds, previewOnly: action === "catalog"});
    if (input.revision && revision(snapshot, String(input.datasetResourceId)) !== input.revision) return unavailable(409);
    return {authority, service, snapshot, filters, resourceIds};
  }
  async function sdkGrant(action: SqlReadAction, target: Readonly<PlatformOperationTarget>, requested: Readonly<PlatformOperationSdkAuthoritySnapshot> | undefined, context: PlatformOperationContext) {
    const authority = await authorize(action, context), service = services.sqlStudio(); if (!service?.readSnapshot) return unavailable(503);
    let snapshot: PlatformOperationSdkAuthoritySnapshot;
    if (action === "catalog") {
      if (target.kind !== "project") return unavailable();
      const data = await prepare(action, {}, context); snapshot = {provider: "platform.sql.project.v1", revision: data.snapshot.revision, values: {projectId: authority.project!.projectId}};
    } else {
      if (target.kind !== "project_resource" || target.resourceType !== "dataset" || target.resourceId !== context.access.resourceId) return unavailable();
      const data = await prepare(action, {datasetResourceId: target.resourceId}, context);
      snapshot = {provider: "platform.sql.dataset.v1", revision: data.snapshot.revision, values: {datasetResourceId: target.resourceId, revision: revision(data.snapshot, target.resourceId), ...(action === "query" ? {allowAdditionalDatasets: false} : {})}};
    }
    if (requested && hash(requested) !== hash(snapshot)) return unavailable(409); return snapshot;
  }
  const operations: PlatformOperationContribution[] = (Object.keys(SQL_STUDIO_OPERATIONS) as SqlReadAction[]).map(action => {
    const sdk: NonNullable<PlatformOperationDefinition["sdk"]> = action === "catalog"
      ? {target: "project", authority: {provider: "platform.sql.project.v1"}, requestPins: {}}
      : {target: "project_resource", authority: {provider: "platform.sql.dataset.v1"}, requestPins: {datasetResourceId: "datasetResourceId", revision: "revision", ...(action === "query" ? {allowAdditionalDatasets: "allowAdditionalDatasets"} : {})}};
    return {definition: {operationId: `sql.${SQL_STUDIO_OPERATIONS[action]}`, apiName: `platform.sql.${SQL_STUDIO_OPERATIONS[action]}.v1`, version: "1.0.0", owner,
      title: `SQL ${SQL_STUDIO_OPERATIONS[action]}`, description: "Read current authorized physical SQL datasets using the native bounded SQL engine. Source ACLs, dataset versions and original credential limits are rechecked before delivery.",
      scope: "project", effect: "read", execution: "sync", requiredPermissions: ["sql.read", ...(action === "preview" || action === "query" ? ["sql.preview"] : [])], allowedPrincipalSources: ["verified_session", "api_key", "mcp_oauth"], resultAccess: "custom",
      surfaces: ["http", "mcp", "agent", "workflow", "application"], sdk, inputSchema: sqlReadInput(action), outputSchema: sqlReadOutput(action)},
      isReady: () => Boolean(services.sqlStudio()?.readSnapshot && services.sqlStudio()?.queryReadOnly && services.auth() && services.projects()),
      authorize: (_input, context) => guard(async () => {await authorize(action, context);}),
      authorizeTarget: (target, context) => guard(async () => {await sdkGrant(action, target, undefined, context);}),
      resolveSdkGrant: (target, requested, context) => guard(() => sdkGrant(action, target, requested, context)),
      execute: (input, context) => guard(async () => {
        const current = await prepare(action, input, context); let value: Record<string, unknown>;
        if (action === "catalog") {
          const limit = Number(input.limit ?? 20), {cursor: _cursor, ...rest} = input, binding = hash({input: rest, scope: current.authority.fingerprint, revision: current.snapshot.revision});
          const position = input.cursor ? Number(cursors.decode(binding, String(input.cursor))) : 0;
          if (!Number.isSafeInteger(position) || position < 0) return unavailable(400);
          value = {items: current.snapshot.tables.slice(position, position + limit).map(item => publicTable(item, current.snapshot)),
            page: {limit, nextCursor: position + limit < current.snapshot.tables.length ? cursors.encode(binding, String(position + limit)) : null}};
        } else if (action === "query") {
          const result = await current.service.queryReadOnly!({sql: String(input.sql), resourceIds: current.resourceIds!, rowLimit: input.rowLimit as number | undefined,
            timeoutMs: input.timeoutMs as number | undefined, ...(input.revision ? {expectedRevisions: {[String(input.datasetResourceId)]: String(input.revision)}} : {})}, current.filters);
          if (result.revision !== current.snapshot.revision) return unavailable(409);
          value = {columns: columns(result.execution.result), rows: result.execution.result.rows, rowCount: result.execution.result.rows.length, durationMs: result.execution.durationMs, status: "succeeded"};
        } else {
          const item = current.snapshot.tables.find(item => item.resourceId === input.datasetResourceId && item.table.id === input.tableId); if (!item) return unavailable();
          const table = publicTable(item, current.snapshot); value = action === "inspect" ? table : {table, rows: item.table.rows.slice(0, Number(input.limit ?? 10)), truncated: item.table.rowCount > Number(input.limit ?? 10)};
        }
        const fresh = await prepare(action, input, context);
        if (fresh.authority.fingerprint !== current.authority.fingerprint || fresh.snapshot.revision !== current.snapshot.revision) return unavailable(409);
        return {authorityFingerprint: current.authority.fingerprint, sourceRevision: current.snapshot.revision, value};
      }),
      authorizeResult: (input, output, context) => guard(async () => {
        const data = output as {authorityFingerprint?: string; sourceRevision?: string};
        const current = await prepare(action, input, context);
        if (data.authorityFingerprint !== current.authority.fingerprint || data.sourceRevision !== current.snapshot.revision) return unavailable(409);
      })};
  });
  return {owner, operations};
}
