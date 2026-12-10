import type {PlatformOperationIdentity} from "#shared/platform-operations";
import type {ModelAuthorityCredentialReference} from "../../identity/credentials/platform_model_authority_credential.js";
import type {PlatformExecutionKernelPersistence} from "../../executions/platform_execution_kernel.js";
import {MCP_TASK_MAPPING_KIND, taskMapping, taskHash, validTaskId, type PlatformMcpTaskMapping} from "./platform_mcp_tasks_model.js";
import {mcpTasksInvalidParams} from "./platform_mcp_tasks_protocol.js";

export interface PlatformMcpTaskView {mapping: PlatformMcpTaskMapping; revision: number}
export class PlatformMcpTasksStore {
  constructor(private readonly kernel: PlatformExecutionKernelPersistence, readonly namespace: string) {
    if (!namespace.trim() || !kernel.compareAndSetExecution) throw new Error("Tasks require typed execution compare-and-set persistence");
  }
  async get(scope: {organizationId: string; spaceId: string}, taskId: string): Promise<PlatformMcpTaskView | null> {
    if (!validTaskId(taskId)) return mcpTasksInvalidParams();
    const row = await this.kernel.getExecution<unknown>(this.namespace, `mcp/tasks/${taskId}`, scope);
    if (!row) return null;
    const mapping = taskMapping(row.body);
    if (row.namespace !== this.namespace || row.kindId !== MCP_TASK_MAPPING_KIND || row.executionId !== `mcp/tasks/${taskId}`
      || mapping.taskId !== taskId || row.organizationId !== scope.organizationId || row.spaceId !== scope.spaceId
      || mapping.organizationId !== scope.organizationId || mapping.spaceId !== scope.spaceId || row.projectId !== mapping.projectId
      || row.resourceId !== mapping.resourceId || row.currentAttempt !== 1 || row.status !== (mapping.terminal?.status ?? "working")) return mcpTasksInvalidParams();
    return {mapping, revision: row.revision};
  }
  /** Bounded exact recovery index over this typed ledger. No admission or worker is invoked by this read. */
  async lookup(scope: {organizationId: string; spaceId: string; actor: string; projectId: string; resourceId?: string; resourceType?: string},
    operation: Omit<PlatformOperationIdentity, "generation">, requestSha256: string, credential: ModelAuthorityCredentialReference): Promise<PlatformMcpTaskView | null> {
    const page = await this.kernel.listExecutions<unknown>({organizationId: scope.organizationId, spaceId: scope.spaceId,
      namespace: this.namespace, kindId: MCP_TASK_MAPPING_KIND, projectId: scope.projectId,
      ...(scope.resourceId ? {resourceId: scope.resourceId} : {}), limit: 2,
      bodyContains: {version: "platform-mcp-task-v1", actor: scope.actor, projectId: scope.projectId,
        ...(scope.resourceId ? {resourceId: scope.resourceId, resourceType: scope.resourceType} : {}),
        operation, requestSha256, admission: {credential}}});
    if (page.nextCursor || page.executions.length > 1) return mcpTasksInvalidParams();
    if (!page.executions.length) return null;
    const candidate = taskMapping(page.executions[0].body), view = await this.get(scope, candidate.taskId);
    if (!view) return mcpTasksInvalidParams();
    const mapping = view.mapping, {generation: _activation, ...stable} = mapping.operation;
    if (mapping.actor !== scope.actor || mapping.projectId !== scope.projectId || mapping.resourceId !== scope.resourceId || mapping.resourceType !== scope.resourceType
      || mapping.requestSha256 !== requestSha256 || taskHash(stable) !== taskHash(operation) || taskHash(mapping.admission.credential) !== taskHash(credential)) return mcpTasksInvalidParams();
    return view;
  }
  async save(value: PlatformMcpTaskMapping, expectedRevision: number | null, beforeWrite: () => Promise<void>): Promise<PlatformMcpTaskView | null> {
    const mapping = taskMapping(value), scope = {organizationId: mapping.organizationId, spaceId: mapping.spaceId};
    if (expectedRevision !== null) {
      const before = await this.get(scope, mapping.taskId);
      if (!before || before.revision !== expectedRevision) return null;
      const {terminal: _old, ...oldImmutable} = before.mapping, {terminal: _next, ...nextImmutable} = mapping;
      if (taskHash(oldImmutable) !== taskHash(nextImmutable)) return mcpTasksInvalidParams();
      if (before.mapping.terminal) {
        if (taskHash(before.mapping.terminal) !== taskHash(mapping.terminal)) return mcpTasksInvalidParams();
        return before;
      }
    }
    const kind = await this.kernel.getKind(this.namespace, MCP_TASK_MAPPING_KIND, scope);
    if (!kind || !["working","completed","cancelled"].every(status => kind.allowedStatuses.includes(status)) || kind.defaultMaxAttempts !== 1) {await beforeWrite();await this.kernel.registerKind({...scope, namespace: this.namespace, kindId: MCP_TASK_MAPPING_KIND,
      displayName: "MCP native task mapping", scope: "project", lifecycle: "task", allowedStatuses: ["working","completed","cancelled"],
      terminalStatuses: ["completed","cancelled"], defaultMaxAttempts: 1,
      description: "Protocol mapping only; native owners keep their workers and business results.",
      jsonSchema: {type: "object", additionalProperties: false,
        required: ["version","taskId","organizationId","spaceId","actor","projectId","operation","requestSha256","binding","outputSchema","retention","admission","createdAt","expiresAt"],
        properties: {version: {const: "platform-mcp-task-v1"}, taskId: {type: "string", pattern: "^mcp-task-[a-f0-9]{64}$"},
          organizationId: {type: "string"}, spaceId: {type: "string"}, actor: {type: "string"}, projectId: {type: "string"}, resourceId: {type: "string"}, resourceType: {type: "string"},
          operation: {type: "object"}, requestSha256: {type: "string", pattern: "^[a-f0-9]{64}$"}, binding: {type: "object"}, outputSchema: {type: "object"}, retention: {enum: ["native","ephemeral"]}, admission: {type: "object"},
          createdAt: {type: "string", format: "date-time"}, expiresAt: {type: "string", format: "date-time"}, terminal: {type: "object", additionalProperties: false,
            required: ["status","fingerprint","at"], properties: {status: {enum: ["completed","cancelled"]}, fingerprint: {type: "string", pattern: "^[a-f0-9]{64}$"}, at: {type: "string", format: "date-time"}}}}}});}
    // Ledger reads/registration are asynchronous. Reopen the actual native authority after those IO boundaries.
    await beforeWrite();
    const row = await this.kernel.compareAndSetExecution!({...scope, namespace: this.namespace, executionId: `mcp/tasks/${mapping.taskId}`,
      kindId: MCP_TASK_MAPPING_KIND, projectId: mapping.projectId, ...(mapping.resourceId ? {resourceId: mapping.resourceId} : {}),
      status: mapping.terminal?.status ?? "working", attempt: 1, maxAttempts: 1, body: mapping, queuedAt: mapping.createdAt,
      startedAt: mapping.createdAt, ...(mapping.terminal ? {finishedAt: mapping.terminal.at} : {}),
      changedAt: mapping.terminal?.at ?? mapping.createdAt, changedBy: mapping.actor}, expectedRevision);
    if (!row) return null;
    return {mapping: taskMapping(row.body), revision: row.revision};
  }
}
