import { createHash } from "node:crypto";
import type {
  DataConnectionConnectorAgentHeartbeatRequest,
  DataConnectionConnectorAgentHeartbeatResponse,
  DataConnectionConnectorAgentCursor,
  DataConnectionConnectorAgentLease,
  DataConnectionConnectorAgentRecord,
  DataConnectionConnectorAgentRegistrationRequest,
  DataConnectionConnectorAgentRegistrationResponse,
  DataConnectionConnectorAgentsResponse,
  DataConnectionConnectorDiagnostic
} from "#shared/data-connection";
import { dataConnectionConnectorUsesLegacyAgentWorker } from "#shared/data-connection";
import {
  platformTenantScope,
  type PlatformTenantScope
} from "../../platform/tenancy/platform_tenant_scope.js";
import {
  connectorAgentDispatchEgressPolicyFromEnvironment,
  evaluateConnectorAgentDispatchEgress,
  type ConnectorAgentDispatchEgressPolicy
} from "./connector_agent_dispatch_egress.js";

export interface ConnectorAgentRegistryOptions {
  now?: () => string;
  leaseId?: (agentId: string) => string;
  heartbeatIntervalSeconds?: number;
  leaseTtlSeconds?: number;
  claimTokenHash?: string;
  dispatchEgressPolicy?: ConnectorAgentDispatchEgressPolicy;
  store?: ConnectorAgentRegistryStore;
}

export interface ConnectorAgentRegistryService {
  listAgents(options?: ConnectorAgentRegistryListOptions): Promise<DataConnectionConnectorAgentsResponse>;
  findDispatchableAgent(
    connectorId: string,
    scope?: PlatformTenantScope
  ): Promise<DataConnectionConnectorAgentRecord | null>;
  registerAgent(
    request: DataConnectionConnectorAgentRegistrationRequest,
    scope?: PlatformTenantScope
  ): Promise<DataConnectionConnectorAgentRegistrationResponse>;
  recordHeartbeat(
    request: DataConnectionConnectorAgentHeartbeatRequest,
    scope?: PlatformTenantScope
  ): Promise<DataConnectionConnectorAgentHeartbeatResponse>;
}

export interface ConnectorAgentRegistryListOptions extends PlatformTenantScope {
  limit?: number;
  cursor?: DataConnectionConnectorAgentCursor;
}

export interface ConnectorAgentRegistryPage {
  agents: DataConnectionConnectorAgentRecord[];
  nextCursor?: DataConnectionConnectorAgentCursor;
}

export interface ConnectorAgentRegistryStore {
  listPage(options?: ConnectorAgentRegistryListOptions): Promise<ConnectorAgentRegistryPage>;
  findDispatchable(
    connectorId: string,
    generatedAt: string,
    scope?: PlatformTenantScope
  ): Promise<DataConnectionConnectorAgentRecord | null>;
  get(agentId: string, scope?: PlatformTenantScope): Promise<DataConnectionConnectorAgentRecord | null>;
  upsert(record: DataConnectionConnectorAgentRecord, scope?: PlatformTenantScope): Promise<void>;
}

export function createInMemoryConnectorAgentRegistryStore(): ConnectorAgentRegistryStore {
  const records = new Map<string, DataConnectionConnectorAgentRecord>();
  return {
    async listPage(options = {}) {
      const prefix = connectorAgentTenantPrefix(options);
      const limit = boundedAgentListLimit(options.limit);
      const agents = [...records.entries()]
        .filter(([key]) => key.startsWith(prefix))
        .map(([, record]) => record)
        .sort((left, right) => left.agentId.localeCompare(right.agentId))
        .filter((record) => !options.cursor || record.agentId > options.cursor.agentId)
        .slice(0, limit + 1);
      const pageAgents = agents.slice(0, limit);
      const last = agents.length > limit ? pageAgents.at(-1) : undefined;
      return {
        agents: pageAgents,
        ...(last ? { nextCursor: { agentId: last.agentId } } : {})
      };
    },
    async findDispatchable(connectorId, generatedAt, scope) {
      const prefix = connectorAgentTenantPrefix(scope);
      for (const [key, record] of records.entries()) {
        if (key.startsWith(prefix) && connectorAgentStructurallyDispatchable(record, connectorId, generatedAt)) {
          return record;
        }
      }
      return null;
    },
    async get(agentId, scope) {
      return records.get(connectorAgentStoreKey(agentId, scope)) ?? null;
    },
    async upsert(record, scope) {
      records.set(connectorAgentStoreKey(record.agentId, scope), record);
    }
  };
}

function connectorAgentTenantPrefix(scope: PlatformTenantScope = {}): string {
  const tenant = platformTenantScope(scope);
  return `${tenant.organizationId}\u0000${tenant.spaceId}\u0000`;
}

function connectorAgentStoreKey(agentId: string, scope: PlatformTenantScope = {}): string {
  return `${connectorAgentTenantPrefix(scope)}${agentId}`;
}

export function createInMemoryConnectorAgentRegistry(
  options: ConnectorAgentRegistryOptions = {}
): ConnectorAgentRegistryService {
  const store = options.store ?? createInMemoryConnectorAgentRegistryStore();
  const now = options.now ?? (() => new Date().toISOString());
  const heartbeatIntervalSeconds = options.heartbeatIntervalSeconds ?? 30;
  const leaseTtlSeconds = options.leaseTtlSeconds ?? 300;
  const claimTokenHash = normalizeClaimTokenHash(options.claimTokenHash);
  const dispatchEgressPolicy = options.dispatchEgressPolicy
    ?? connectorAgentDispatchEgressPolicyFromEnvironment();
  const leaseId = options.leaseId ?? ((agentId: string) => `${agentId}-${Date.now().toString(36)}`);

  return {
    async listAgents(options = {}) {
      const generatedAt = now();
      const limit = boundedAgentListLimit(options.limit);
      const page = await store.listPage({ ...options, limit });
      return {
    ok: true,
    kind: "data_connection_connector_agents",
    generatedAt,
    items: page.agents.map((record) => projectedAgentRecord(record, generatedAt)),
    page: { limit, nextCursor: page.nextCursor ?? null }
};
    },
    async findDispatchableAgent(connectorId, scope) {
      const generatedAt = now();
      const record = await store.findDispatchable(connectorId, generatedAt, scope);
      if (!record) return null;
      const projected = projectedAgentRecord(record, generatedAt);
      return projected.status === "ready" ? projected : null;
    },
    async registerAgent(request, scope) {
      const registeredAt = now();
      const dispatchEgress = evaluateConnectorAgentDispatchEgress(
        request,
        dispatchEgressPolicy,
        registeredAt
      );
      const diagnostics = [
        ...validateRegistration(request, claimTokenHash),
        ...(dispatchEgress.decision === "blocked" ? dispatchEgress.diagnostics : [])
      ];
      if (diagnostics.length) {
        return {
          ok: false,
          kind: "data_connection_connector_agent_registration_response",
          generatedAt: registeredAt,
          dispatchEgress,
          diagnostics
        };
      }

      const lease: DataConnectionConnectorAgentLease = {
        kind: "data_connection_connector_agent_lease",
        agentId: request.agentId,
        leaseId: leaseId(request.agentId),
        topologyMode: request.topologyMode,
        expiresAt: expiresAt(registeredAt, leaseTtlSeconds),
        heartbeatIntervalSeconds,
        dispatchMode: request.topologyMode === "reverse_tunnel" ? "reverse_tunnel" : "direct_http"
      };
      await store.upsert({
        agentId: request.agentId,
        displayName: request.displayName,
        topologyMode: request.topologyMode,
        reachability: request.reachability,
        endpoint: request.endpoint,
        tunnelId: request.tunnelId,
        connectorIds: request.connectorManifests.map((manifest) => manifest.id),
        claimFingerprint: request.claimToken ? claimTokenFingerprint(request.claimToken) : undefined,
        status: "ready",
        lease,
        dispatchEgress,
        registeredAt,
        diagnostics: []
      }, scope);
      return {
        ok: true,
        kind: "data_connection_connector_agent_registration_response",
        generatedAt: registeredAt,
        lease,
        dispatchEgress,
        diagnostics: []
      };
    },
    async recordHeartbeat(request, scope) {
      const generatedAt = now();
      const record = await store.get(request.agentId, scope);
      if (!record || record.lease?.leaseId !== request.leaseId) {
        return {
          ok: false,
          kind: "data_connection_connector_agent_heartbeat_response",
          generatedAt,
          accepted: false,
          nextHeartbeatIntervalSeconds: heartbeatIntervalSeconds,
          diagnostics: [{
            severity: "error",
            code: "connector.agent.lease_not_found",
            message: "Connector agent lease was not found or is no longer current."
          }]
        };
      }

      if (leaseExpired(record.lease, generatedAt)) {
        return {
          ok: false,
          kind: "data_connection_connector_agent_heartbeat_response",
          generatedAt,
          accepted: false,
          nextHeartbeatIntervalSeconds: heartbeatIntervalSeconds,
          diagnostics: [{
            severity: "error",
            code: "connector.agent.lease_expired",
            message: "Connector agent lease has expired; the agent must register again."
          }]
        };
      }

      const unexpectedConnectorIds = request.connectorIds.filter((connectorId) =>
        !record.connectorIds.includes(connectorId)
      );
      if (unexpectedConnectorIds.length) {
        return {
          ok: false,
          kind: "data_connection_connector_agent_heartbeat_response",
          generatedAt,
          accepted: false,
          nextHeartbeatIntervalSeconds: heartbeatIntervalSeconds,
          diagnostics: [{
            severity: "error",
            code: "connector.agent.connector_scope_mismatch",
            message: `Heartbeat declared connectors outside the registered manifest scope: ${unexpectedConnectorIds.join(", ")}.`
          }]
        };
      }

      const renewedLease: DataConnectionConnectorAgentLease = {
        ...record.lease,
        expiresAt: expiresAt(generatedAt, leaseTtlSeconds)
      };
      await store.upsert({
        ...record,
        status: request.status,
        connectorIds: request.connectorIds,
        lease: renewedLease,
        lastHeartbeatAt: request.generatedAt,
        diagnostics: request.diagnostics
      }, scope);
      return {
        ok: true,
        kind: "data_connection_connector_agent_heartbeat_response",
        generatedAt,
        accepted: true,
        nextHeartbeatIntervalSeconds: renewedLease.heartbeatIntervalSeconds,
        diagnostics: []
      };
    }
  };
}

function boundedAgentListLimit(value: number | undefined): number {
  if (!Number.isFinite(value)) return 100;
  return Math.max(1, Math.min(Math.floor(value ?? 100), 200));
}

function connectorAgentStructurallyDispatchable(
  record: DataConnectionConnectorAgentRecord,
  connectorId: string,
  generatedAt: string
): boolean {
  return record.status === "ready"
    && record.connectorIds.includes(connectorId)
    && record.reachability === "platform_calls_agent"
    && record.topologyMode !== "reverse_tunnel"
    && record.lease?.dispatchMode === "direct_http"
    && !leaseExpired(record.lease, generatedAt)
    && record.dispatchEgress?.decision === "allowed"
    && Boolean(record.endpoint);
}

function projectedAgentRecord(
  record: DataConnectionConnectorAgentRecord,
  generatedAt: string
): DataConnectionConnectorAgentRecord {
  if (!record.lease || !leaseExpired(record.lease, generatedAt)) return record;
  const diagnostics = record.diagnostics.some((diagnostic) => diagnostic.code === "connector.agent.lease_expired")
    ? record.diagnostics
    : [...record.diagnostics, {
      severity: "error" as const,
      code: "connector.agent.lease_expired",
      message: "Connector agent lease has expired; the agent must register again."
    }];
  return { ...record, status: "blocked", diagnostics };
}

function expiresAt(generatedAt: string, leaseTtlSeconds: number): string {
  return new Date(new Date(generatedAt).getTime() + leaseTtlSeconds * 1000).toISOString();
}

function leaseExpired(lease: DataConnectionConnectorAgentLease, generatedAt: string): boolean {
  const leaseExpiresAt = Date.parse(lease.expiresAt);
  const currentTime = Date.parse(generatedAt);
  if (!Number.isFinite(leaseExpiresAt) || !Number.isFinite(currentTime)) return true;
  return leaseExpiresAt <= currentTime;
}

function validateRegistration(
  request: DataConnectionConnectorAgentRegistrationRequest,
  claimTokenHash?: string
): DataConnectionConnectorDiagnostic[] {
  const diagnostics: DataConnectionConnectorDiagnostic[] = [];
  if (!request.agentId.trim()) {
    diagnostics.push({
      severity: "error",
      code: "connector.agent.agent_id_required",
      message: "Connector agent id is required."
    });
  }
  if (!request.connectorManifests.length) {
    diagnostics.push({
      severity: "error",
      code: "connector.agent.manifest_required",
      message: "Connector agent registration must include at least one connector manifest."
    });
  }
  const connectorIds = request.connectorManifests.map((manifest) => manifest.id);
  if (new Set(connectorIds).size !== connectorIds.length) {
    diagnostics.push({
      severity: "error",
      code: "connector.agent.manifest_duplicate",
      message: "Connector agent registration contains duplicate connector manifest ids."
    });
  }
  const foundryWorkerConnectorIds = request.connectorManifests
    .filter((manifest) => !dataConnectionConnectorUsesLegacyAgentWorker(manifest))
    .map((manifest) => manifest.id);
  if (foundryWorkerConnectorIds.length) {
    diagnostics.push({
      severity: "error",
      code: "connector.agent.worker_boundary",
      message: `Connector Agents may register legacy Agent worker capabilities only; ${foundryWorkerConnectorIds.join(", ")} must execute in a Foundry worker and use Agent proxy for network egress.`
    });
  }
  if (request.topologyMode === "reverse_tunnel" && !request.tunnelId?.trim()) {
    diagnostics.push({
      severity: "error",
      code: "connector.agent.tunnel_required",
      message: "Reverse tunnel connector agents must include a tunnel id."
    });
  }
  if (request.topologyMode !== "reverse_tunnel" && !request.endpoint?.trim()) {
    diagnostics.push({
      severity: "error",
      code: "connector.agent.endpoint_required",
      message: "Direct connector agents must include a platform-reachable endpoint."
    });
  }
  if (claimTokenHash && !claimTokenMatches(request.claimToken, claimTokenHash)) {
    diagnostics.push({
      severity: "error",
      code: "connector.agent.claim_token_invalid",
      message: "Connector agent registration claim token is missing or invalid."
    });
  }
  return diagnostics;
}

function normalizeClaimTokenHash(value: string | undefined): string | undefined {
  const trimmed = value?.trim().toLowerCase();
  return trimmed || undefined;
}

function claimTokenMatches(claimToken: string | undefined, expectedHash: string): boolean {
  if (!claimToken?.trim()) return false;
  return sha256(claimToken.trim()) === expectedHash;
}

function claimTokenFingerprint(claimToken: string): string {
  return sha256(claimToken.trim()).slice(0, 16);
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
