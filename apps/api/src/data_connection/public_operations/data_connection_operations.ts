import type {PlatformOperationDefinition, PlatformOperationTarget, PlatformOperationSdkAuthoritySnapshot} from "#shared/platform-operations";
import {PlatformOperationError, type PlatformOperationContext, type PlatformOperationContribution, type PlatformOperationOwnerContribution} from "../../platform/operations/platform_operation_registry.js";
import {platformOperationAuthorityDigest as hash} from "../../platform/operations/platform_operation_project_authority.js";
import {createPlatformOperationCursor} from "../../platform/operations/platform_operation_cursor.js";
import {resolveDataConnectionOperationAuthority as resolve, requireDataConnectionOperationSource as requireSource, connectionUnavailable, type DataConnectionOperationServices, type DataConnectionOperationAuthority} from "./data_connection_operation_authority.js";
import {DATA_CONNECTION_OPERATIONS, connectionMutation, connectionInput, connectionOutput, type ConnectionAction} from "./data_connection_operation_contract.js";
import {readDataConnectionOperation, publicConnectionRun, publicConnectionSchedule} from "./data_connection_operation_read.js";
import {dataConnectionObjectOperationContributions} from "./data_connection_object_operations.js";
export {DATA_CONNECTION_OPERATIONS} from "./data_connection_operation_contract.js";
export type {DataConnectionOperationServices} from "./data_connection_operation_authority.js";
const provider = "platform.data-connection.v1";
const commandAction = {run: "run_sync", check: "test_source", control: "schedule_control"} as const;
const statuses = ["completed", "blocked", "queued"];
type OperationOutput = {authorityFingerprint: string; value: Record<string, unknown>; command?: {provider: string; action: string; receiptId: string; status: string; occurredAt: string}};
/** Actual native connector service operations; mutations retain synchronous native receipts. */
export function dataConnectionOperationContributions(services: DataConnectionOperationServices): PlatformOperationOwnerContribution {
  const owner = {kind: "platform" as const, id: "data-connection", version: "1.0.0"}, cursors = createPlatformOperationCursor();
  const binding = (action: ConnectionAction, input: Readonly<Record<string, unknown>>, fingerprint: string) => {const {cursor: _cursor, ...rest} = input; return hash({action, input: rest, fingerprint});};
  async function read(action: ConnectionAction, input: Readonly<Record<string, unknown>>, context: PlatformOperationContext): Promise<OperationOutput> {
    const current = await resolve(services, context), key = binding(action, input, current.fingerprint);
    const value = await readDataConnectionOperation(current, action, input, input.cursor ? cursors.decode(key, input.cursor as string) : undefined, position => cursors.encode(key, position));
    if ((await resolve(services, context)).fingerprint !== current.fingerprint) return connectionUnavailable("Source authority changed during the read.", 409);
    return {authorityFingerprint: current.fingerprint, value};
  }
  async function mutate(action: ConnectionAction, input: Readonly<Record<string, unknown>>, context: PlatformOperationContext): Promise<OperationOutput> {
    const current = await resolve(services, context, true); requireSource(current, input.sourceId);
    const authorize = async () => {const fresh = await resolve(services, context, true); requireSource(fresh, input.sourceId);
      if (fresh.fingerprint !== current.fingerprint) return connectionUnavailable("Source contract or current authority changed.", 409);};
    const options = {authorize, authorityRevision: current.fingerprint};
    if (action === "run") {
      const sync = current.syncs.find(sync => sync.id === input.syncId && sync.sourceId === input.sourceId); if (!sync) return connectionUnavailable();
      const response = await current.service.runSyncs({...current.scope, syncIds: [sync.id], dryRun: false, requestedBy: current.actor, idempotencyKey: input.idempotencyKey as string}, options);
      await authorize();
      const run = response.runs.find(run => run.syncId === sync.id && run.sourceId === input.sourceId); if (!run || response.runs.length !== 1) return connectionUnavailable("Native sync did not produce its exact requested receipt.", 409);
      return {authorityFingerprint: current.fingerprint, value: publicConnectionRun(run), command: {provider, action: "run_sync", receiptId: run.runId, status: run.status, occurredAt: run.finishedAt}};
    }
    if (action === "check") {
      if (!current.service.runOperation) return connectionUnavailable("Connection checks are unavailable.", 503);
      const response = await current.service.runOperation({...current.scope, operationType: "test_source", targetId: input.sourceId as string,
        requestedBy: current.actor, idempotencyKey: input.idempotencyKey as string}, options); await authorize();
      const operation = response.operation;
      if (operation.targetId !== input.sourceId || operation.operationType !== "test_source") return connectionUnavailable();
      return {authorityFingerprint: current.fingerprint, value: {sourceId: input.sourceId, operationId: operation.operationId, status: operation.status, finishedAt: operation.finishedAt},
        command: {provider, action: "test_source", receiptId: operation.operationId, status: operation.status, occurredAt: operation.finishedAt}};
    }
    if (!current.service.controlSyncSchedule) return connectionUnavailable("Schedule control is unavailable.", 503);
    const existing = await findSchedule(current, String(input.scheduleId));
    if (!existing || existing.sourceId !== input.sourceId) return connectionUnavailable();
    const response = await current.service.controlSyncSchedule(existing.scheduleId, {status: input.status as "active" | "paused", idempotencyKey: input.idempotencyKey as string}, current.scope, options);
    await authorize(); const schedule = response.schedule;
    return {authorityFingerprint: current.fingerprint, value: publicConnectionSchedule(schedule), command: {provider, action: "schedule_control", receiptId: schedule.scheduleId, status: schedule.status, occurredAt: schedule.updatedAt}};
  }
  async function grant(action: ConnectionAction, target: Readonly<PlatformOperationTarget>, requested: Readonly<PlatformOperationSdkAuthoritySnapshot> | undefined, context: PlatformOperationContext) {
    const current = await resolve(services, context); let snapshot: PlatformOperationSdkAuthoritySnapshot;
    if (action === "sources") {
      if (target.kind !== "project") return connectionUnavailable();
      snapshot = {provider: "platform.data-connection.project.v1", revision: current.fingerprint, values: {projectId: current.scope.projectId!}};
    } else {
      if (target.kind !== "data_connection_source" || target.resourceType !== "data-connection-source") return connectionUnavailable();
      const selected = requireSource(current, target.sourceId);
      if (!selected.resources.some(resource => resource.resourceId === target.resourceId && resource.resourceType === target.resourceType)) return connectionUnavailable();
      snapshot = {provider: "platform.data-connection.source.v1", revision: selected.revision, values: {sourceId: selected.source.id}};
    }
    if (requested && hash(requested) !== hash(snapshot)) return connectionUnavailable("SDK source contract changed.", 403);
    return snapshot;
  }
  const operations = (Object.keys(DATA_CONNECTION_OPERATIONS) as ConnectionAction[]).map((action): PlatformOperationContribution => {
    const mutation = connectionMutation(action), apiName = `platform.data-connection.${DATA_CONNECTION_OPERATIONS[action]}.v1`;
    const sdk: PlatformOperationDefinition["sdk"] = mutation || action === "plan" ? undefined : action === "sources"
      ? {target: "project", authority: {provider: "platform.data-connection.project.v1"}, requestPins: {}}
      : {target: "data_connection_source", authority: {provider: "platform.data-connection.source.v1"}, requestPins: {sourceId: "sourceId"}};
    return {definition: {operationId: apiName.replace(/\.v1$/, ""), apiName, version: "1.0.0", owner, title: titles[action], description: descriptions[action], scope: "project",
      projectAccess: mutation ? "write" : "read", resultAccess: "custom", effect: mutation ? "execute" : "read", execution: "sync", requiredPermissions: [],
      allowedPrincipalSources: mutation ? ["verified_session"] : ["verified_session", "api_key", "mcp_oauth"], surfaces: mutation ? ["http", "mcp"] : ["http", "mcp", "agent", "workflow", "application"],
      ...(mutation ? {nativeCommand: {provider, action: commandAction[action as keyof typeof commandAction], statuses: action === "control" ? ["active", "paused", "blocked"] : statuses}} : {}),
      ...(sdk ? {sdk} : {}), inputSchema: connectionInput(action), outputSchema: connectionOutput(action)},
      isReady: () => Boolean(services.auth()?.resolveObjectSecurityPrincipal && services.projects() && services.dataConnection()),
      authorize: async (input, context) => {const authority = await resolve(services, context, mutation); if (action !== "sources") requireSource(authority, input.sourceId);},
      ...(sdk ? {authorizeTarget: async (target, context) => {await grant(action, target, undefined, context);}, resolveSdkGrant: (target, requested, context) => grant(action, target, requested, context)} : {}),
      execute: (input, context) => safe(async () => JSON.parse(JSON.stringify(await (mutation ? mutate(action, input, context) : read(action, input, context)))) as OperationOutput),
      authorizeResult: (input, output, context) => safe(async () => {
        const saved = output as OperationOutput;
        if (mutation) {
          const authority = await resolve(services, context, true); requireSource(authority, input.sourceId);
          if (authority.fingerprint !== saved.authorityFingerprint || !saved.command) return connectionUnavailable("Source authority changed.", 409);
          const current = await readCommandReceipt(authority, action, saved.command.receiptId);
          if (current.sourceId !== input.sourceId || current.status !== saved.command.status
            || (action === "control" ? current.updatedAt : current.finishedAt) !== saved.command.occurredAt
            || hash(current) !== hash(saved.value)) return connectionUnavailable("Native receipt changed or is unavailable.", 409);
        } else {
          const current = await read(action, input, context);
          const comparable = (data: OperationOutput) => {const value = structuredClone(data.value), page = value.page as {nextCursor?: unknown} | undefined;
            if (typeof page?.nextCursor === "string" && action !== "preview") page.nextCursor = cursors.decode(binding(action, input, data.authorityFingerprint), page.nextCursor); return {...data, value};};
          if (hash(comparable(current)) !== hash(comparable(saved))) return connectionUnavailable("Source data, schema or current permissions changed; refresh this result.", 409);
        }
      })};
  });
  return {owner, operations: [...operations, ...dataConnectionObjectOperationContributions(services, owner)]};
}
async function findSchedule(authority: DataConnectionOperationAuthority, id: string) {
  let cursor: import("#shared/data-connection").DataConnectionSyncScheduleCursor | undefined;
  for (let page = 0; page < 100; page++) {const response = await authority.service.listSyncSchedules?.(100, {...authority.scope, cursor}); if (!response) return undefined;
    const found = response.items.find(item => item.scheduleId === id); if (found) return found; if (!response.page.nextCursor) return undefined; cursor = response.page.nextCursor;}
  return connectionUnavailable("Native receipt exceeded its read budget.", 503);
}
async function readCommandReceipt(authority: DataConnectionOperationAuthority, action: ConnectionAction, id: string): Promise<Record<string, unknown>> {
  if (action === "control") {const schedule = await findSchedule(authority, id); if (!schedule || !authority.sources.has(schedule.sourceId)) return connectionUnavailable(); return publicConnectionSchedule(schedule);}
  if (action === "run") {
    let cursor: import("#shared/data-connection").DataConnectionSyncRunCursor | undefined;
    for (let page = 0; page < 100; page++) {const response = await authority.service.listRuns(100, {...authority.scope, cursor});
      const found = response.items.find(item => item.runId === id && authority.sources.has(item.sourceId)); if (found) return publicConnectionRun(found);
      if (!response.page.nextCursor) return connectionUnavailable(); cursor = response.page.nextCursor;}
  } else {
    let cursor: import("#shared/data-connection").DataConnectionOperationCursor | undefined;
    for (let page = 0; page < 100; page++) {const response = await authority.service.listOperations?.(100, {...authority.scope, cursor}); if (!response) return connectionUnavailable();
      const found = response.items.find(item => item.operationId === id && item.operationType === "test_source" && authority.sources.has(item.targetId));
      if (found) return {sourceId: found.targetId, operationId: found.operationId, status: found.status, finishedAt: found.finishedAt}; if (!response.page.nextCursor) return connectionUnavailable(); cursor = response.page.nextCursor;}
  }
  return connectionUnavailable("Native receipt exceeded its read budget.", 503);
}
async function safe<T>(work: () => Promise<T>) {try {return await work();} catch (error) {if (error instanceof PlatformOperationError) throw error;
  const status = (error as {status?: number})?.status; return connectionUnavailable("Data Connection or its current source authorization is unavailable.", status && status >= 400 && status <= 599 ? status : 409);}}
const titles: Record<ConnectionAction, string> = {sources: "List available data sources", source: "Inspect a data source", schema: "Read source schema", preview: "Preview source records",
  syncs: "List source sync contracts", plan: "Plan one source sync", run: "Run one source sync", runs: "Read sync run history", snapshots: "Read source snapshots", check: "Check source connection",
  schedules: "Read source schedules", control: "Pause or resume an existing sync schedule", status: "Read one native sync run status"};
const descriptions: Record<ConnectionAction, string> = Object.fromEntries(Object.entries(titles).map(([action, title]) => [action, `${title} using current project, physical source resource and source policy authority. Credentials, hosts, private registry configuration and raw connector diagnostics are excluded.`])) as Record<ConnectionAction, string>;
