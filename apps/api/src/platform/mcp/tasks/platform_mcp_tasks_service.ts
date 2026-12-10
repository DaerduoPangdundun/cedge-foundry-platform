import {CallToolResultV2Schema} from "@modelcontextprotocol/ext-tasks/core/v2";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {PlatformOperationIdentity, PlatformOperationResult} from "#shared/platform-operations";
import type {PlatformExecutionKernelPersistence} from "../../executions/platform_execution_kernel.js";
import type {NativeOperationCredentialAuthority} from "../../operations/platform_operation_native_credential.js";
import type {PlatformOperationRegistry} from "../../operations/platform_operation_registry.js";
import type {PlatformOperationTaskSnapshot} from "../../operations/platform_operation_completion_contract.js";
import {bindPlatformModelAccessContext, copyPlatformModelAccessContext, readPlatformModelAccessContext, capturePlatformModelAuthorityCredential} from "../../model-resources/platform_model_access_context.js";
import {validateMcpSchema} from "../platform_mcp_schema_validation.js";
import {PlatformMcpTasksStore, type PlatformMcpTaskView} from "./platform_mcp_tasks_store.js";
import {taskHash, taskJson, type PlatformMcpTaskMapping} from "./platform_mcp_tasks_model.js";
import {authorizeTaskMapping, taskAccessScope, taskCredentialBinding} from "./platform_mcp_tasks_authority.js";
import {mcpTasksInvalidParams, type PlatformMcpTasksExchange, type PlatformMcpTasksRequestOptions} from "./platform_mcp_tasks_protocol.js";

export interface PlatformMcpTasksServiceOptions {
  kernel: PlatformExecutionKernelPersistence;
  namespace: string;
  credentialAuthority: NativeOperationCredentialAuthority;
  operations(): PlatformOperationRegistry | undefined;
  now?(): number;
  maxTtlMs?: number;
  pollIntervalMs?: number;
}
/** All callbacks are composed by the authenticated transport, never accepted from request JSON. */
export interface PlatformMcpTasksRequestContext {
  refreshAccess(signal?: AbortSignal, mode?: "read" | "write"): Promise<PlatformObjectSetAccessRequest>;
  authorizeOperation(identity: PlatformOperationIdentity, input: Readonly<Record<string, unknown>> | undefined,
    access: PlatformObjectSetAccessRequest, signal?: AbortSignal): Promise<void>;
  toolOutputSchema(name: string, access: PlatformObjectSetAccessRequest, signal?: AbortSignal): Promise<Record<string, unknown> | undefined>;
}
const stableIdentity = ({generation: _activation, ...identity}: PlatformOperationIdentity) => identity;
const nativeIdentity = (snapshot: PlatformOperationTaskSnapshot) => ({provider: snapshot.job.provider, jobId: snapshot.job.jobId, attempt: snapshot.job.attempt});
const terminalFingerprint = (snapshot: PlatformOperationTaskSnapshot) => taskHash({status: snapshot.status, job: nativeIdentity(snapshot), nativeStatus: snapshot.job.status,
  isError: snapshot.isError === true, data: snapshot.status === "completed" ? snapshot.data : null});

export function createPlatformMcpTasksService(options: PlatformMcpTasksServiceOptions) {
  const store = new PlatformMcpTasksStore(options.kernel, options.namespace), now = options.now ?? Date.now;
  const maxTtlMs = options.maxTtlMs ?? 900_000, pollIntervalMs = options.pollIntervalMs ?? 1000;
  if (!Number.isSafeInteger(maxTtlMs) || maxTtlMs < 1000 || maxTtlMs > 86_400_000 || !Number.isSafeInteger(pollIntervalMs)
    || pollIntervalMs < 100 || pollIntervalMs > 60_000) throw new Error("Invalid Tasks host policy");
  function registry() {const value = options.operations(); if (!value) return mcpTasksInvalidParams(); return value;}
  return {
    /** Bare account connections recover only a task already signed to their exact primary credential. */
    async scopeForTask(taskId:string,access:PlatformObjectSetAccessRequest){
      if(!access.organizationId||!access.spaceId||!access.principal?.id)return mcpTasksInvalidParams();
      const view=await store.get({organizationId:access.organizationId,spaceId:access.spaceId},taskId);
      if(!view||view.mapping.actor!==access.principal.id)return mcpTasksInvalidParams();
      const scope={projectId:view.mapping.projectId,...(view.mapping.resourceId?{resourceId:view.mapping.resourceId,resourceType:view.mapping.resourceType!}:{})};
      const selected={...access,...scope,scope:'project' as const};copyPlatformModelAccessContext(access,selected);
      await authorizeTaskMapping(options.credentialAuthority,view.mapping,selected,now);
      return scope;
    },
    exchange(context: PlatformMcpTasksRequestContext): PlatformMcpTasksExchange {
      const schemas = new Map<string, Record<string, unknown>>();
      const active = (request?: PlatformMcpTasksRequestOptions) => request?.signal?.throwIfAborted();
      async function access(mode: "read" | "write", request?: PlatformMcpTasksRequestOptions) {
        active(request); const value = await context.refreshAccess(request?.signal, mode); taskAccessScope(value);
        if (mode === "write" && value.mode !== "use") return mcpTasksInvalidParams();
        active(request); return value;
      }
      async function advertised(name: string, request?: PlatformMcpTasksRequestOptions) {
        const current = await access("write", request), entry = registry().listTaskContracts(current, "mcp").find(item => item.definition.apiName === name && (item.canAdmit || item.canRecover));
        if (!entry?.definition.job?.completion) return mcpTasksInvalidParams();
        await context.authorizeOperation(entry.identity, undefined, current, request?.signal);
        const canonical = await capturePlatformModelAuthorityCredential(current); if (!canonical) return mcpTasksInvalidParams();
        active(request); return {current, entry};
      }
      async function currentMapping(view: PlatformMcpTaskView, mode: "read" | "write", request?: PlatformMcpTasksRequestOptions) {
        const supplied = await access(mode, request), current = await authorizeTaskMapping(options.credentialAuthority, view.mapping, supplied, now);
        await registry().assertTaskContract(view.mapping.operation, current, "mcp");
        await context.authorizeOperation(view.mapping.operation, undefined, current, request?.signal);
        active(request); if (Date.parse(view.mapping.expiresAt) <= now()) return mcpTasksInvalidParams(); return current;
      }
      async function load(taskId: string, mode: "read" | "write", request?: PlatformMcpTasksRequestOptions) {
        const supplied = await access(mode, request), scope = taskAccessScope(supplied), view = await store.get(scope, taskId);
        if (!view) return mcpTasksInvalidParams();
        return {view, current: await currentMapping(view, mode, request)};
      }
      async function snapshot(view: PlatformMcpTaskView, current: PlatformObjectSetAccessRequest, request?: PlatformMcpTasksRequestOptions) {
        const result = await registry().readTask(view.mapping.operation, view.mapping.binding, current, {surface: "mcp", signal: request?.signal});
        if (taskHash(nativeIdentity(result)) !== taskHash(nativeIdentity({job: view.mapping.binding.job, status: "working"}))) return mcpTasksInvalidParams();
        if (view.mapping.terminal && (result.status !== view.mapping.terminal.status || terminalFingerprint(result) !== view.mapping.terminal.fingerprint)) return mcpTasksInvalidParams();
        await currentMapping(view, "read", request); return result;
      }
      function metadata(mapping: PlatformMcpTaskMapping, status: "working" | "completed" | "cancelled", lastUpdatedAt: string) {
        return {taskId: mapping.taskId, status, createdAt: mapping.createdAt,
          lastUpdatedAt: new Date(Math.max(Date.parse(mapping.createdAt), Date.parse(lastUpdatedAt))).toISOString(),
          ttlMs: Date.parse(mapping.expiresAt) - Date.parse(mapping.createdAt), pollIntervalMs};
      }
      async function get(taskId: string, request?: PlatformMcpTasksRequestOptions): ReturnType<PlatformMcpTasksExchange["get"]> {
        let {view, current} = await load(taskId, "read", request);
        let result = await snapshot(view, current, request);
        if (result.status !== "working" && !view.mapping.terminal) {
          const terminal = {status: result.status, fingerprint: terminalFingerprint(result), at: new Date(now()).toISOString()};
          const saved = await store.save({...view.mapping, terminal}, view.revision, async () => {
            const fresh = await snapshot(view, await currentMapping(view, "read", request), request);
            if (fresh.status !== terminal.status || terminalFingerprint(fresh) !== terminal.fingerprint) return mcpTasksInvalidParams();
          });
          if (saved) view = saved;
          else {
            const latest = await store.get(view.mapping, taskId); if (!latest?.mapping.terminal
              || latest.mapping.terminal.status !== terminal.status || latest.mapping.terminal.fingerprint !== terminal.fingerprint) return mcpTasksInvalidParams();
            view = latest;
          }
          result = await snapshot(view, await currentMapping(view, "read", request), request);
        }
        const base = metadata(view.mapping, result.status, view.mapping.terminal?.at ?? result.job.updatedAt);
        if (result.status === "completed") {
          const operation: PlatformOperationResult = {kind: "platform_operation_result", operation: view.mapping.operation, execution: {
            actor: view.mapping.actor, organizationId: view.mapping.organizationId, spaceId: view.mapping.spaceId, projectId: view.mapping.projectId,
            ...(view.mapping.resourceId ? {resourceId: view.mapping.resourceId, resourceType: view.mapping.resourceType} : {}),
            ...(view.mapping.binding.scopeAuthority ? {scopeAuthority: view.mapping.binding.scopeAuthority} : {})}, ok: true, data: result.data};
          const structuredContent = taskJson({ok: true, result: operation, ...(view.mapping.retention === "ephemeral" ? {resultRetention: "ephemeral"} : {})});
          if (!validateMcpSchema(view.mapping.outputSchema, structuredContent).valid) return mcpTasksInvalidParams();
          const completion = CallToolResultV2Schema.parse({resultType: "complete" as const, content: [{type: "text" as const, text: result.isError ? "Native task completed with a business error." : "Native task completed."}], structuredContent,
            ...(result.isError ? {isError: true} : {})});
          await snapshot(view, await currentMapping(view, "read", request), request);
          schemas.set(taskId, structuredClone(view.mapping.outputSchema));
          return taskJson({resultType: "complete" as const, ...base, status: "completed" as const, result: completion});
        }
        return result.status === "cancelled" ? {resultType: "complete", ...base, status: "cancelled"}
          : {resultType: "complete", ...base, status: "working"};
      }
      async function recover(view: PlatformMcpTaskView, request?: PlatformMcpTasksRequestOptions) {
        // Reopen current native owner/source/attempt, preserving the signed floor, original schema and original TTL.
        const state = await get(view.mapping.taskId, request);
        await snapshot(view, await currentMapping(view, "write", request), request);
        return {resultType: "task" as const, taskId: state.taskId, status: state.status, createdAt: state.createdAt,
          lastUpdatedAt: state.lastUpdatedAt, ttlMs: state.ttlMs, ...(state.pollIntervalMs !== undefined ? {pollIntervalMs: state.pollIntervalMs} : {})};
      }
      const exchange: PlatformMcpTasksExchange = {
        async isAvailable(request) {
          try {
            const current = await access("write", request);
            for (const entry of registry().listTaskContracts(current, "mcp")) if ((entry.canAdmit || entry.canRecover) && await exchange.supportsTool(entry.identity.apiName, request)) return true;
            return false;
          } catch {return false;}
        },
        async supportsTool(name, request) {try {await advertised(name, request); return true;} catch {return false;}},
        async create(params, request) {
          return protectedRequest(async () => {
            const args = taskJson(params.arguments ?? {}, 64 * 1024), {current, entry} = await advertised(params.name, request);
            await context.authorizeOperation(entry.identity, args, current, request?.signal);
            const scope = taskAccessScope(current), requestSha256 = taskHash(args);
            const preliminary = {domain: "mcp-tasks", operation: entry.identity.apiName, projectId: scope.projectId,
              request: {identity: stableIdentity(entry.identity), requestSha256, scope}};
            // Fail unsupported credentials before native admission. Never recapture an actor-only fallback.
            const first = await options.credentialAuthority.capture(current, preliminary);
            active(request);
            const known = await store.lookup(scope, stableIdentity(entry.identity), requestSha256, first.credential);
            if (known) return recover(known, request);
            const recovered = await registry().recoverTaskAdmission(entry.identity, args, current, {surface: "mcp", signal: request?.signal});
            if (recovered !== null && (!recovered || !recovered.admission?.ok)) return mcpTasksInvalidParams();
            const executionAccess = recovered === null ? current : recovered.access;
            if (executionAccess.mode !== "use" || taskHash(taskAccessScope(executionAccess)) !== taskHash(scope)) return mcpTasksInvalidParams();
            const nativeCredential = await capturePlatformModelAuthorityCredential(executionAccess);
            if (!nativeCredential || taskHash(nativeCredential.reference) !== taskHash(first.credential)) return mcpTasksInvalidParams();
            if (recovered === null && !entry.canAdmit) return mcpTasksInvalidParams();
            const outputSchema = await context.toolOutputSchema(params.name, executionAccess, request?.signal);
            if (!outputSchema) return mcpTasksInvalidParams();
            const schemaValidation = validateMcpSchema(outputSchema, undefined);
            if (!schemaValidation.valid && schemaValidation.schemaInvalid) return mcpTasksInvalidParams();
            const admitted = recovered === null ? await registry().invoke(params.name, args, current, {surface: "mcp", signal: request?.signal,
              expected: {version: entry.identity.version, generation: entry.identity.generation}}) : recovered.admission;
            if (!admitted.ok) return mcpTasksInvalidParams();
            const binding = recovered === null
              ? await registry().bindTask(entry.identity, args, admitted, executionAccess, {surface: "mcp", signal: request?.signal}) : recovered.binding;
            const taskId = `mcp-task-${taskHash({namespace: options.namespace, scope, credential: first.credential,
              operation: stableIdentity(entry.identity), requestSha256, provider: binding.job.provider, jobId: binding.job.jobId,
              attempt: binding.job.attempt, target: binding.target})}`;
            const existing = await store.get(scope, taskId);
            if (existing) return recover(existing, request);
            const createdAt = new Date(now()).toISOString(), deadline = Math.min(Date.parse(createdAt) + maxTtlMs,
              Date.parse(createdAt) + entry.definition.job!.completion!.maxTtlMs, Date.parse(binding.authorityExpiresAt), first.expiresAt, nativeCredential.expiresAt ? Date.parse(nativeCredential.expiresAt) : Infinity);
            if (!Number.isSafeInteger(deadline) || deadline <= now()) return mcpTasksInvalidParams();
            const base: Omit<PlatformMcpTaskMapping, "admission"> = {version: "platform-mcp-task-v1", taskId, ...scope, operation: structuredClone(admitted.operation),
              requestSha256, binding: taskJson(binding), outputSchema: taskJson(outputSchema), retention: entry.definition.job!.completion!.retention, createdAt, expiresAt: new Date(deadline).toISOString()};
            const nativeConsumer = readPlatformModelAccessContext(executionAccess); if (!nativeConsumer) return mcpTasksInvalidParams();
            const signingAccess = bindPlatformModelAccessContext({...executionAccess}, nativeConsumer, async () => {
              const actual = await capturePlatformModelAuthorityCredential(executionAccess); if (!actual) return mcpTasksInvalidParams();
              const expiresAt = Math.min(deadline, actual.expiresAt ? Date.parse(actual.expiresAt) : Infinity);
              if (!Number.isFinite(expiresAt) || expiresAt <= now()) return mcpTasksInvalidParams();
              return {...actual, expiresAt: new Date(expiresAt).toISOString()};
            });
            // For an orphan this capability is the restored native floor, never the broader current request.
            const admission = await options.credentialAuthority.capture(signingAccess, taskCredentialBinding(base));
            if (admission.expiresAt !== deadline) return mcpTasksInvalidParams();
            const mapping = {...base, admission};
            await authorizeTaskMapping(options.credentialAuthority, mapping, await access("write", request), now);
            await registry().assertTaskContract(mapping.operation, executionAccess, "mcp");
            const saved = await store.save(mapping, null, async () => {
              const fresh = await authorizeTaskMapping(options.credentialAuthority, mapping, await access("write", request), now);
              await registry().readTask(mapping.operation, mapping.binding, fresh, {surface: "mcp", signal: request?.signal});
              await authorizeTaskMapping(options.credentialAuthority, mapping, await access("write", request), now);
              active(request);
            }), view = saved ?? await store.get(scope, taskId);
            if (!view) return mcpTasksInvalidParams();
            return recover(view, request);
          });
        },
        async get(params, request) {return protectedRequest(() => get(params.taskId, request));},
        async cancel(params, request) {return protectedRequest(async () => {
          const {view, current} = await load(params.taskId, "write", request);
          if (!view.mapping.terminal) await registry().cancelTask(view.mapping.operation, view.mapping.binding, current, {surface: "mcp", signal: request?.signal});
          await currentMapping(view, "write", request); return {resultType: "complete"};
        });},
        async update(params, request) {return protectedRequest(async () => {
          const {view, current} = await load(params.taskId, "read", request);
          await snapshot(view, current, request);
          // No native outstanding input request exists. The official extension ignores unknown/already answered responses.
          // This acknowledgement cannot approve, mutate, retry or dispatch native work.
          return {resultType: "complete"};
        });},
        async completionOutputSchema(taskId, request) {
          return protectedRequest(async () => {
            active(request);
            const {view, current} = await load(taskId, "read", request);
            const native = await snapshot(view, current, request);
            if (native.status !== "completed" || !view.mapping.terminal || view.mapping.terminal.status !== "completed") return mcpTasksInvalidParams();
            const schema = schemas.get(taskId) ?? view.mapping.outputSchema;
            if (taskHash(schema) !== taskHash(view.mapping.outputSchema)) return mcpTasksInvalidParams();
            return structuredClone(schema);
          });
        }
      };
      return exchange;
    }
  };
}
async function protectedRequest<T>(callback: () => Promise<T>): Promise<T> {try {return await callback();} catch {return mcpTasksInvalidParams();}}
export type PlatformMcpTasksService = ReturnType<typeof createPlatformMcpTasksService>;
