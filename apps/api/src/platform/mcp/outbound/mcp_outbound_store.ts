import {randomUUID} from "node:crypto";
import type {PlatformExecutionKernelPersistence, PlatformExecutionUpsert} from "../../executions/platform_execution_kernel.js";
import {McpOutboundError, assertMcpOutboundRegistration, mcpOutboundDigest, outboundBoundedJson, outboundIdentifier, type McpOutboundRegistration, type McpOutboundRegistrationView, type McpOutboundScope} from "./mcp_outbound_contract.js";

const KIND = "mcp.outbound-registration.v1";
/** Dedicated native registration kind on the existing CAS kernel. This is configuration, not a remote execution job. */
export class McpOutboundRegistrationStore {
  constructor(private readonly kernel: PlatformExecutionKernelPersistence, private readonly namespace: string) {
    if (!namespace.trim() || !kernel.compareAndSetExecution) throw new McpOutboundError("mcp_outbound_store_unavailable", "CAS persistence is required for remote MCP registrations.", 503);
  }
  private scope(scope: McpOutboundScope) {for (const value of Object.values(scope)) outboundIdentifier(value);}
  async get(scope: McpOutboundScope): Promise<McpOutboundRegistrationView | null> {
    this.scope(scope);
    const record = await this.kernel.getExecution<McpOutboundRegistration>(this.namespace, `mcp/outbound/${mcpOutboundDigest([scope.projectId, scope.resourceId])}`, scope);
    if (!record) return null;
    if (record.kindId !== KIND || record.resourceId !== scope.resourceId || record.projectId !== scope.projectId
      || record.body?.schemaVersion !== 1 || Object.entries(scope).some(([key, value]) => record.body[key as keyof McpOutboundScope] !== value)
      || record.status !== (record.body.enabled ? "active" : "disabled")) throw new McpOutboundError("mcp_outbound_corrupt_registration", undefined, 409);
    assertMcpOutboundRegistration(record.body);
    return {registration: outboundBoundedJson(record.body), revision: record.revision};
  }
  async save(scope: McpOutboundScope, input: Omit<McpOutboundRegistration, "epoch">, expectedRevision: number | null): Promise<McpOutboundRegistrationView> {
    this.scope(scope);
    if (Object.entries(scope).some(([key, value]) => input[key as keyof McpOutboundScope] !== value)) throw new McpOutboundError("mcp_outbound_scope_mismatch", undefined, 403);
    const body = outboundBoundedJson({...input, epoch: randomUUID()});
    assertMcpOutboundRegistration(body);
    const now = new Date().toISOString();
    await this.kernel.registerKind({...scope, namespace: this.namespace, kindId: KIND, displayName: "Outbound MCP registration",
      scope: "project", lifecycle: "task", allowedStatuses: ["active", "disabled"], terminalStatuses: ["disabled"], defaultMaxAttempts: 1,
      metadata: {purpose: "private_native_registration", remoteExecutionJob: false}});
    const upsert: PlatformExecutionUpsert<McpOutboundRegistration> = {...scope, namespace: this.namespace, executionId: `mcp/outbound/${mcpOutboundDigest([scope.projectId, scope.resourceId])}`,
      kindId: KIND, status: input.enabled ? "active" : "disabled", attempt: 1, maxAttempts: 1, queuedAt: now, startedAt: now, changedAt: now,
      changedBy: input.registeredBy, body};
    const saved = await this.kernel.compareAndSetExecution!(upsert, expectedRevision);
    if (!saved) throw new McpOutboundError("mcp_outbound_revision_conflict", "Remote MCP registration changed; refresh its version.", 409);
    return {registration: structuredClone(saved.body), revision: saved.revision};
  }
}
