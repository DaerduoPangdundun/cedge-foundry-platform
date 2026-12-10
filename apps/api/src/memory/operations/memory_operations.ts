import {memoryChunkAuthority} from "../retrieval/memory_runtime_authority.js";
import type {PlatformOperationDefinition, PlatformOperationSdkAuthoritySnapshot, PlatformOperationTarget} from "#shared/platform-operations";
import type {PlatformMemoryService} from "../platform_memory_service_contract.js";
import type {GovernedMemoryChunk, MemoryInvocationOptions} from "../retrieval/memory_runtime_authority.js";
import {readPlatformModelAccessContext} from "../../platform/model-resources/platform_model_access_context.js";
import {intersectPlatformPrincipal} from "../../platform/identity/access/platform_principal_authority.js";
import {resolvePlatformOperationProjectAuthority as projectAuthority, platformOperationAuthorityDigest as hash, type PlatformOperationAuthorityServices} from "../../platform/operations/platform_operation_project_authority.js";
import {PlatformOperationError, type PlatformOperationContext, type PlatformOperationContribution, type PlatformOperationOwnerContribution} from "../../platform/operations/platform_operation_registry.js";
import {createPlatformOperationCursor} from "../../platform/operations/platform_operation_cursor.js";
import {MEMORY_OPERATIONS, memoryInput, memoryOutput, type MemoryReadAction} from "./memory_operation_contract.js";
export {MEMORY_OPERATIONS} from "./memory_operation_contract.js";
export type MemoryOperationServices = PlatformOperationAuthorityServices & {memory(): PlatformMemoryService | undefined};
const unavailable = (status = 403): never => {throw new PlatformOperationError("memory_source_unavailable", "Memory, its original consumer authority or current source is unavailable.", status);};
async function guarded<T>(run: () => Promise<T>): Promise<T> {try {return await run();} catch (error) {if (error instanceof PlatformOperationError) throw error; return unavailable(Number((error as {status?: number})?.status) || 503);}}
const publicChunk = (chunk: GovernedMemoryChunk & {score?: number}) => {
  const origin = memoryChunkAuthority(chunk)!.seal!.body.origin;
  return {chunkId: chunk.chunkId, datasetId: chunk.datasetId, documentId: chunk.documentId, title: chunk.title, text: chunk.text, chunkIndex: chunk.chunkIndex,
    source: {kind: origin.kind, revision: hash(origin), ...("sourceResourceId" in origin ? {sourceResourceId: origin.sourceResourceId} : {}), ...("fileId" in origin ? {fileId: origin.fileId} : {})},
    ...(chunk.score !== undefined ? {score: chunk.score} : {})};
};

/** Business retrieval uses native retained chunks and their server-sealed, freshly authorized sources. It never forwards a route or treats vector text as authority. */
export function memoryOperationContributions(services: MemoryOperationServices): PlatformOperationOwnerContribution {
  const owner = {kind: "platform" as const, id: "memory", version: "1.0.0"}, cursors = createPlatformOperationCursor();
  const authorize = (context: PlatformOperationContext) => projectAuthority(services, context, {mode: "read", requireActiveResource: true,
    resourceTypes: ["upload-files", "runtime-notepad"], allowedPrincipalSources: ["verified_session", "api_key", "mcp_oauth"]});
  async function snapshot(input: Readonly<Record<string, unknown>>, context: PlatformOperationContext) {
    const authority = await authorize(context), memory = services.memory(), captured = readPlatformModelAccessContext(context.access);
    if (!memory || !captured) return unavailable(503);
    const selectedSource = input.sourceResourceId as string | undefined;
    if (authority.resource && selectedSource && selectedSource !== authority.resource.resourceId) return unavailable();
    const sourceResourceId = selectedSource ?? authority.resource?.resourceId;
    if (sourceResourceId) {
      const resource = (await services.projects()!.getResource!(context.access.projectId!, sourceResourceId, authority.projectAccess)).resource;
      if (resource.status !== "active" || !["upload-files", "runtime-notepad"].includes(resource.resourceType)) return unavailable();
    }
    const modelAccess = {...captured, principal: intersectPlatformPrincipal(captured.principal, authority.principal)};
    const scope = {organizationId: context.organizationId!, spaceId: context.spaceId!, projectId: authority.project!.projectId};
    const options: MemoryInvocationOptions = {modelAccess, ...(sourceResourceId ? {sourceResourceId} : {}), signal: context.signal};
    const listed = await memory.listLongTurn(scope, options), chunks: GovernedMemoryChunk[] = [];
    for (const item of listed.datasets) chunks.push(...(await memory.readLongTurnDataset(item.datasetId, scope, {...options, maxChunks: 500})).chunks);
    const safe = chunks.filter(chunk => Boolean(memoryChunkAuthority(chunk)?.seal)).sort((a,b) => a.chunkId.localeCompare(b.chunkId));
    const revision = hash(safe.map(chunk => ({chunk: publicChunk(chunk), seal: memoryChunkAuthority(chunk)!.seal!.body, updatedAt: chunk.updatedAt})));
    if (input.revision && input.revision !== revision) return unavailable(409);
    const summaries = [...new Set(safe.map(chunk => chunk.datasetId))].sort().map(datasetId => {
      const entries = safe.filter(chunk => chunk.datasetId === datasetId);
      return {datasetId, title: datasetId, documents: new Set(entries.map(chunk => chunk.documentId)).size, chunks: entries.length,
        updatedAt: entries.map(chunk => chunk.updatedAt).sort().at(-1)!};
    });
    return {authority, memory, scope, options, chunks: safe, revision, summaries};
  }
  async function sdkGrant(action: MemoryReadAction, target: Readonly<PlatformOperationTarget>, requested: Readonly<PlatformOperationSdkAuthoritySnapshot> | undefined, context: PlatformOperationContext) {
    if (action === "catalog" ? target.kind !== "project" : target.kind !== "project_resource" || !["upload-files", "runtime-notepad"].includes(target.resourceType)) return unavailable();
    const sourceId = target.kind === "project_resource" ? target.resourceId : undefined;
    const current = await snapshot(sourceId ? {sourceResourceId: sourceId} : {}, context);
    const grant = {provider: action === "catalog" ? "platform.memory.project.v1" : "platform.memory.source.v1", revision: current.revision,
      values: sourceId ? {sourceResourceId: sourceId, revision: current.revision} : {projectId: current.scope.projectId}} as PlatformOperationSdkAuthoritySnapshot;
    if (requested && hash(requested) !== hash(grant)) return unavailable(409); return grant;
  }
  const operations: PlatformOperationContribution[] = (Object.keys(MEMORY_OPERATIONS) as MemoryReadAction[]).map(action => {
    const sdk: NonNullable<PlatformOperationDefinition["sdk"]> = action === "catalog" ? {target: "project", authority: {provider: "platform.memory.project.v1"}, requestPins: {}}
      : {target: "project_resource", authority: {provider: "platform.memory.source.v1"}, requestPins: {sourceResourceId: "sourceResourceId", revision: "revision"}};
    return {definition: {operationId: MEMORY_OPERATIONS[action], apiName: `platform.${MEMORY_OPERATIONS[action]}.v1`, version: "1.0.0", owner,
      title: `Memory ${action}`, description: "Read or search current authorized memory content with verified source provenance and the original credential ceiling.",
      scope: "project", effect: "read", execution: "sync", requiredPermissions: [], allowedPrincipalSources: ["verified_session", "api_key", "mcp_oauth"],
      surfaces: ["http", "mcp", "agent", "workflow", "application"], resultAccess: "custom", sdk, inputSchema: memoryInput(action), outputSchema: memoryOutput(action)},
      isReady: () => Boolean(services.memory() && services.projects() && services.auth()),
      authorize: (_input, context) => guarded(async () => {await authorize(context);}),
      authorizeTarget: (target, context) => guarded(async () => {await sdkGrant(action, target, undefined, context);}),
      resolveSdkGrant: (target, requested, context) => guarded(() => sdkGrant(action, target, requested, context)),
      execute: (input, context) => guarded(async () => {
        const current = await snapshot(input, context); let value: Record<string, unknown>;
        const entries = current.chunks.filter(chunk => !input.datasetId || chunk.datasetId === input.datasetId);
        if (input.datasetId && !entries.length) return unavailable(404);
        if (action === "inspect") value = current.summaries.find(item => item.datasetId === input.datasetId)!;
        else if (action === "search") {
          const result = await current.memory.searchLongTurn(String(input.query), input.datasetId as string | undefined, Number(input.limit ?? 10), current.scope,
            {...current.options, retrievalMode: input.retrievalMode === "hybrid" ? "hybrid" : "keyword"});
          value = {items: result.results.map(publicChunk), retrieval: result.retrieval};
        } else {
          const {cursor: _cursor, ...rest} = input, limit = Number(input.limit ?? 20), binding = hash({input: rest, authority: current.authority.fingerprint, revision: current.revision});
          const offset = input.cursor ? Number(cursors.decode(binding, String(input.cursor))) : 0;
          if (!Number.isSafeInteger(offset) || offset < 0) return unavailable(400);
          const list = action === "catalog" ? current.summaries : entries.map(publicChunk);
          value = {items: list.slice(offset, offset + limit), page: {limit, nextCursor: offset + limit < list.length ? cursors.encode(binding, String(offset + limit)) : null}};
        }
        const fresh = await snapshot(input, context);
        if (fresh.authority.fingerprint !== current.authority.fingerprint || fresh.revision !== current.revision) return unavailable(409);
        return {authorityFingerprint: current.authority.fingerprint, revision: current.revision, value};
      }),
      authorizeResult: (input, output, context) => guarded(async () => {
        const current = await snapshot(input, context), result = output as {authorityFingerprint?: string; revision?: string};
        if (result.authorityFingerprint !== current.authority.fingerprint || result.revision !== current.revision) return unavailable(409);
      })};
  });
  return {owner, operations};
}
