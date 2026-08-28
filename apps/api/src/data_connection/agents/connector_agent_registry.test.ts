import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import type { DataConnectionConnectorAgentRecord, DataConnectionConnectorManifest } from "#shared/data-connection";
import {
  createInMemoryConnectorAgentRegistry,
  createInMemoryConnectorAgentRegistryStore,
  type ConnectorAgentRegistryStore
} from "./connector_agent_registry.js";

const TEST_TENANT = { organizationId: "org-test", spaceId: "space-test" } as const;

describe("connector agent registry", () => {
  it("registers direct agents and records heartbeats", async () => {
    let currentTime = "2026-06-13T00:00:00.000Z";
    const registry = createInMemoryConnectorAgentRegistry({
      now: () => currentTime,
      leaseId: (agentId) => `${agentId}-lease`,
      leaseTtlSeconds: 300
    });
    const registration = await registry.registerAgent({
      kind: "data_connection_connector_agent_registration_request",
      agentId: "agent-1",
      displayName: "CATIA workstation",
      topologyMode: "local_agent",
      reachability: "platform_calls_agent",
      endpoint: "http://127.0.0.1:62100",
      connectorManifests: [manifest()],
      capabilities: ["test_connection"],
      generatedAt: "2026-06-13T00:00:00.000Z"
    }, TEST_TENANT);

    assert.equal(registration.ok, true);
    assert.equal(registration.lease?.dispatchMode, "direct_http");
    assert.equal(registration.lease?.expiresAt, "2026-06-13T00:05:00.000Z");

    currentTime = "2026-06-13T00:01:00.000Z";
    const heartbeat = await registry.recordHeartbeat({
      kind: "data_connection_connector_agent_heartbeat_request",
      agentId: "agent-1",
      leaseId: "agent-1-lease",
      generatedAt: "2026-06-13T00:01:00.000Z",
      status: "partial",
      connectorIds: ["test.connector"],
      diagnostics: [{ severity: "warning", code: "catia.not_visible", message: "CATIA is running without a visible window." }]
    }, TEST_TENANT);
    const agents = await registry.listAgents(TEST_TENANT);

    assert.equal(heartbeat.accepted, true);
    assert.equal(agents.items[0]?.lastHeartbeatAt, "2026-06-13T00:01:00.000Z");
    assert.equal(agents.items[0]?.status, "partial");
    assert.equal(agents.items[0]?.diagnostics[0]?.code, "catia.not_visible");
    assert.equal(agents.items[0]?.lease?.expiresAt, "2026-06-13T00:06:00.000Z");
  });

  it("isolates identical agent ids and heartbeats by tenant", async () => {
    const registry = createInMemoryConnectorAgentRegistry({
      now: () => "2026-06-13T00:00:00.000Z",
      leaseId: (agentId) => `${agentId}-lease`,
      dispatchEgressPolicy: lanTestPolicy()
    });
    const tenantA = { organizationId: "org-a", spaceId: "space-a" };
    const tenantB = { organizationId: "org-b", spaceId: "space-b" };

    await registry.registerAgent({ ...registrationRequest("shared-agent"), displayName: "Tenant A agent" }, tenantA);
    await registry.registerAgent({ ...registrationRequest("shared-agent"), displayName: "Tenant B agent" }, tenantB);
    await registry.recordHeartbeat({
      kind: "data_connection_connector_agent_heartbeat_request",
      agentId: "shared-agent",
      leaseId: "shared-agent-lease",
      generatedAt: "2026-06-13T00:00:10.000Z",
      status: "partial",
      connectorIds: ["test.connector"],
      diagnostics: [{ severity: "warning", code: "tenant-a.warning", message: "Tenant A only" }]
    }, tenantA);

    const agentsA = await registry.listAgents(tenantA);
    const agentsB = await registry.listAgents(tenantB);
    assert.deepEqual(agentsA.items.map((agent) => agent.displayName), ["Tenant A agent"]);
    assert.deepEqual(agentsB.items.map((agent) => agent.displayName), ["Tenant B agent"]);
    assert.equal(agentsA.items[0]?.status, "partial");
    assert.equal(agentsB.items[0]?.status, "ready");
  });

  it("rejects Foundry worker manifests from the Agent capability registry", async () => {
    const registry = createInMemoryConnectorAgentRegistry();
    const registration = await registry.registerAgent({
      ...registrationRequest("network-proxy-only"),
      connectorManifests: [{
        ...manifest(),
        id: "platform.windchill",
        runtime: {
          placement: "connector_service",
          adapterId: "platform.windchill",
          worker: { type: "foundry_worker", isolation: "service_process" },
          network: {
            egress: ["direct_egress", "agent_proxy"],
            defaultEgress: "agent_proxy",
            agentProxyRole: "network_only"
          }
        }
      }]
    });

    assert.equal(registration.ok, false);
    assert.equal(registration.lease, undefined);
    assert.equal(registration.diagnostics.some((diagnostic) => diagnostic.code === "connector.agent.worker_boundary"), true);
  });

  it("rejects expired heartbeat leases without updating agent status", async () => {
    let currentTime = "2026-06-13T00:00:00.000Z";
    const registry = createInMemoryConnectorAgentRegistry({
      now: () => currentTime,
      leaseId: (agentId) => `${agentId}-lease`,
      leaseTtlSeconds: 60,
      dispatchEgressPolicy: lanTestPolicy()
    });
    await registry.registerAgent({
      ...registrationRequest("expired-agent"),
      generatedAt: currentTime
    }, TEST_TENANT);

    currentTime = "2026-06-13T00:01:01.000Z";
    const heartbeat = await registry.recordHeartbeat({
      kind: "data_connection_connector_agent_heartbeat_request",
      agentId: "expired-agent",
      leaseId: "expired-agent-lease",
      generatedAt: "2026-06-13T00:01:01.000Z",
      status: "blocked",
      connectorIds: ["test.connector"],
      diagnostics: [{ severity: "error", code: "agent.unhealthy", message: "Agent should not be applied." }]
    }, TEST_TENANT);
    const agents = await registry.listAgents(TEST_TENANT);

    assert.equal(heartbeat.ok, false);
    assert.equal(heartbeat.accepted, false);
    assert.equal(heartbeat.diagnostics[0]?.code, "connector.agent.lease_expired");
    assert.equal(agents.items[0]?.status, "blocked");
    assert.equal(agents.items[0]?.diagnostics[0]?.code, "connector.agent.lease_expired");
    assert.equal(agents.items[0]?.lastHeartbeatAt, undefined);
    assert.equal(agents.items[0]?.lease?.expiresAt, "2026-06-13T00:01:00.000Z");
  });

  it("requires tunnel identity for reverse tunnel agents", async () => {
    const registry = createInMemoryConnectorAgentRegistry();
    const registration = await registry.registerAgent({
      kind: "data_connection_connector_agent_registration_request",
      agentId: "agent-2",
      displayName: "Customer LAN agent",
      topologyMode: "reverse_tunnel",
      reachability: "agent_calls_platform",
      connectorManifests: [manifest()],
      capabilities: ["test_connection"],
      generatedAt: "2026-06-13T00:00:00.000Z"
    });

    assert.equal(registration.ok, false);
    assert.equal(registration.diagnostics[0]?.code, "connector.agent.tunnel_required");
  });

  it("validates configured registration claim tokens without storing the token", async () => {
    const registry = createInMemoryConnectorAgentRegistry({
      claimTokenHash: sha256("agent-claim-token"),
      now: () => "2026-06-13T00:00:00.000Z",
      leaseId: (agentId) => `${agentId}-lease`,
      dispatchEgressPolicy: lanTestPolicy()
    });

    const rejected = await registry.registerAgent({
      ...registrationRequest("claimed-agent"),
      claimToken: "wrong-token"
    }, TEST_TENANT);
    assert.equal(rejected.ok, false);
    assert.equal(rejected.diagnostics[0]?.code, "connector.agent.claim_token_invalid");

    const accepted = await registry.registerAgent({
      ...registrationRequest("claimed-agent"),
      claimToken: "agent-claim-token"
    }, TEST_TENANT);
    const listed = await registry.listAgents(TEST_TENANT);

    assert.equal(accepted.ok, true);
    assert.equal(listed.items[0]?.claimFingerprint, sha256("agent-claim-token").slice(0, 16));
    assert.equal("claimToken" in (listed.items[0] as unknown as Record<string, unknown>), false);
  });

  it("uses an injected store so registry persistence can be replaced", async () => {
    const calls: string[] = [];
    const records = new Map<string, DataConnectionConnectorAgentRecord>();
    const store: ConnectorAgentRegistryStore = {
      listPage: async () => {
        calls.push("listPage");
        return { agents: [...records.values()] };
      },
      findDispatchable: async () => records.values().next().value ?? null,
      get: async (agentId) => {
        calls.push(`get:${agentId}`);
        return records.get(agentId) ?? null;
      },
      upsert: async (record) => {
        calls.push(`upsert:${record.agentId}`);
        records.set(record.agentId, record);
      }
    };
    const registry = createInMemoryConnectorAgentRegistry({
      store,
      now: () => "2026-06-13T00:00:00.000Z",
      leaseId: (agentId) => `${agentId}-lease`,
      dispatchEgressPolicy: lanTestPolicy()
    });

    await registry.registerAgent({
      kind: "data_connection_connector_agent_registration_request",
      agentId: "agent-store",
      displayName: "Store backed agent",
      topologyMode: "lan_service",
      reachability: "platform_calls_agent",
      endpoint: "http://agent.lan:62100",
      connectorManifests: [manifest()],
      capabilities: ["test_connection"],
      generatedAt: "2026-06-13T00:00:00.000Z"
    }, TEST_TENANT);
    await registry.recordHeartbeat({
      kind: "data_connection_connector_agent_heartbeat_request",
      agentId: "agent-store",
      leaseId: "agent-store-lease",
      generatedAt: "2026-06-13T00:01:00.000Z",
      status: "ready",
      connectorIds: ["test.connector"],
      diagnostics: []
    }, TEST_TENANT);
    await registry.listAgents(TEST_TENANT);

    assert.deepEqual(calls, [
      "upsert:agent-store",
      "get:agent-store",
      "upsert:agent-store",
      "listPage"
    ]);
  });

  it("blocks direct LAN agent registration when its host is not allowlisted", async () => {
    const registry = createInMemoryConnectorAgentRegistry({
      now: () => "2026-06-13T00:00:00.000Z"
    });
    const registration = await registry.registerAgent(registrationRequest("blocked-lan-agent"));

    assert.equal(registration.ok, false);
    assert.equal(registration.lease, undefined);
    assert.equal(registration.dispatchEgress?.decision, "blocked");
    assert.equal(registration.diagnostics.some((diagnostic) =>
      diagnostic.code === "connector.agent.dispatch_egress.host_not_allowlisted"
    ), true);
  });

  it("rejects heartbeat connector ids outside the registered manifest scope", async () => {
    const registry = createInMemoryConnectorAgentRegistry({
      now: () => "2026-06-13T00:00:00.000Z",
      leaseId: (agentId) => `${agentId}-lease`
    });
    await registry.registerAgent({
      ...registrationRequest("scoped-agent"),
      topologyMode: "local_agent",
      endpoint: "http://127.0.0.1:62100"
    }, TEST_TENANT);
    const heartbeat = await registry.recordHeartbeat({
      kind: "data_connection_connector_agent_heartbeat_request",
      agentId: "scoped-agent",
      leaseId: "scoped-agent-lease",
      generatedAt: "2026-06-13T00:00:10.000Z",
      status: "ready",
      connectorIds: ["other.connector"],
      diagnostics: []
    }, TEST_TENANT);

    assert.equal(heartbeat.accepted, false);
    assert.equal(heartbeat.diagnostics[0]?.code, "connector.agent.connector_scope_mismatch");
  });

});

function lanTestPolicy() {
  return { allowedHosts: ["agent.lan"], allowInsecureHttp: true };
}

function registrationRequest(agentId: string) {
  return {
    kind: "data_connection_connector_agent_registration_request" as const,
    agentId,
    displayName: "Claimed agent",
    topologyMode: "lan_service" as const,
    reachability: "platform_calls_agent" as const,
    endpoint: "http://agent.lan:62100",
    connectorManifests: [manifest()],
    capabilities: ["test_connection"],
    generatedAt: "2026-06-13T00:00:00.000Z"
  };
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function manifest(): DataConnectionConnectorManifest {
  return {
    id: "test.connector",
    sourceTypeId: "test-source",
    name: "Test connector",
    vendor: "Test",
    family: "Test",
    protocol: "fixture",
    version: "0.1.0",
    status: "planned",
    capabilities: ["test_connection"],
    operations: ["testConnection"],
    auth: { mode: "none", secretRefRequired: false, fields: [] },
    runtime: {
      placement: "connector_service",
      adapterId: "test.connector",
      worker: { type: "agent_worker", isolation: "service_process" }
    },
    tags: ["test"],
    governance: {
      dataClassification: ["test"],
      networkPolicy: "test",
      writebackPolicy: "read-only",
      auditEvents: []
    }
  };
}
