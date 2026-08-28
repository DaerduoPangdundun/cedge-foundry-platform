import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionConnectorAgentHeartbeatRequest,
  DataConnectionConnectorAgentRegistrationRequest
} from "./connector_runtime.js";
import type { ConnectorAgentPlatformClient } from "./agent_platform_client.js";
import { createDassaultConnectorServiceRuntime } from "./vendors/dassault/service.js";
import { startConnectorAgentSupervisor } from "./agent_supervisor.js";

describe("connector agent supervisor", () => {
  it("starts a local connector service and registers it with the platform", async () => {
    const registrations: DataConnectionConnectorAgentRegistrationRequest[] = [];
    const heartbeats: DataConnectionConnectorAgentHeartbeatRequest[] = [];
    const platformClient = platformClientRecorder(registrations, heartbeats);
    const supervisor = await startConnectorAgentSupervisor({
      runtime: createDassaultConnectorServiceRuntime(),
      agentId: "agent-catia-1",
      displayName: "CATIA workstation",
      topologyMode: "local_agent",
      claimToken: "supervisor-claim",
      platformClient,
      service: { host: "127.0.0.1", port: 0 },
      now: () => "2026-06-13T00:00:00.000Z"
    });

    try {
      assert.equal(supervisor.registration?.ok, true);
      assert.equal(registrations[0]?.agentId, "agent-catia-1");
      assert.equal(registrations[0]?.endpoint, supervisor.service.url);
      assert.equal(registrations[0]?.claimToken, "supervisor-claim");
      assert.equal(registrations[0]?.connectorManifests[0]?.id, "dassault.3dexperience");

      const health = await fetch(`${supervisor.service.url}/health`).then((response) => response.json());
      assert.equal(health.kind, "connector_service_health");
      assert.equal(health.connectorId, "dassault.3dexperience");

      const heartbeat = await supervisor.heartbeat("partial");
      assert.equal(heartbeat?.accepted, true);
      assert.equal(heartbeats[0]?.leaseId, "lease-agent-catia-1");
      assert.equal(heartbeats[0]?.status, "partial");
    } finally {
      await supervisor.close();
    }
  });

  it("registers reverse tunnel agents without exposing a platform-reachable endpoint", async () => {
    const registrations: DataConnectionConnectorAgentRegistrationRequest[] = [];
    const supervisor = await startConnectorAgentSupervisor({
      runtime: createDassaultConnectorServiceRuntime(),
      agentId: "agent-customer-1",
      displayName: "Customer LAN Dassault agent",
      topologyMode: "reverse_tunnel",
      tunnelId: "tunnel-1",
      platformClient: platformClientRecorder(registrations, []),
      service: { host: "127.0.0.1", port: 0 },
      now: () => "2026-06-13T00:00:00.000Z"
    });

    try {
      assert.equal(registrations[0]?.reachability, "agent_calls_platform");
      assert.equal(registrations[0]?.endpoint, undefined);
      assert.equal(registrations[0]?.tunnelId, "tunnel-1");
      assert.equal(supervisor.lease?.dispatchMode, "reverse_tunnel");
    } finally {
      await supervisor.close();
    }
  });

  it("automatically heartbeats and re-registers after a rejected lease", async () => {
    const registrations: DataConnectionConnectorAgentRegistrationRequest[] = [];
    const heartbeats: DataConnectionConnectorAgentHeartbeatRequest[] = [];
    let scheduled: (() => void) | undefined;
    let cleared = false;
    let heartbeatAttempts = 0;
    const baseClient = platformClientRecorder(registrations, heartbeats);
    const platformClient: ConnectorAgentPlatformClient = {
      ...baseClient,
      recordHeartbeat: async (request) => {
        heartbeats.push(request);
        heartbeatAttempts += 1;
        return {
          ok: heartbeatAttempts > 1,
          kind: "data_connection_connector_agent_heartbeat_response",
          generatedAt: "2026-06-13T00:01:00.000Z",
          accepted: heartbeatAttempts > 1,
          nextHeartbeatIntervalSeconds: 30,
          diagnostics: heartbeatAttempts === 1
            ? [{ severity: "error", code: "connector.agent.lease_expired", message: "expired" }]
            : []
        };
      }
    };
    const supervisor = await startConnectorAgentSupervisor({
      runtime: createDassaultConnectorServiceRuntime(),
      agentId: "agent-auto-heartbeat",
      displayName: "Automatic heartbeat agent",
      topologyMode: "local_agent",
      platformClient,
      service: { host: "127.0.0.1", port: 0 },
      heartbeatScheduler: {
        setInterval(callback) {
          scheduled = callback;
          return "heartbeat-handle";
        },
        clearInterval(handle) {
          cleared = handle === "heartbeat-handle";
        }
      }
    });

    try {
      assert.ok(scheduled);
      scheduled();
      await new Promise<void>((resolve) => setImmediate(resolve));
      assert.equal(heartbeats.length, 1);
      assert.equal(registrations.length, 2);
      assert.equal(supervisor.lease?.leaseId, "lease-agent-auto-heartbeat");
    } finally {
      await supervisor.close();
    }
    assert.equal(cleared, true);
  });
});

function platformClientRecorder(
  registrations: DataConnectionConnectorAgentRegistrationRequest[],
  heartbeats: DataConnectionConnectorAgentHeartbeatRequest[]
): ConnectorAgentPlatformClient {
  return {
    listAgents: async () => ({
    ok: true,
    kind: "data_connection_connector_agents",
    generatedAt: "2026-06-13T00:00:00.000Z",
    items: [],
    page: { limit: 100, nextCursor: null }
}),
    registerAgent: async (request) => {
      registrations.push(request);
      return {
        ok: true,
        kind: "data_connection_connector_agent_registration_response",
        generatedAt: "2026-06-13T00:00:00.000Z",
        lease: {
          kind: "data_connection_connector_agent_lease",
          agentId: request.agentId,
          leaseId: `lease-${request.agentId}`,
          topologyMode: request.topologyMode,
          expiresAt: "2026-06-13T00:05:00.000Z",
          heartbeatIntervalSeconds: 30,
          dispatchMode: request.topologyMode === "reverse_tunnel" ? "reverse_tunnel" : "direct_http"
        },
        diagnostics: []
      };
    },
    recordHeartbeat: async (request) => {
      heartbeats.push(request);
      return {
        ok: true,
        kind: "data_connection_connector_agent_heartbeat_response",
        generatedAt: "2026-06-13T00:01:00.000Z",
        accepted: true,
        nextHeartbeatIntervalSeconds: 30,
        diagnostics: []
      };
    }
  };
}
