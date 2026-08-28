import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ConnectorAgentPlatformClient } from "./agent_platform_client.js";
import { startConnectorAgentDeployment } from "./agent_deployment.js";
import { createDassaultConnectorServiceRuntime } from "./vendors/dassault/service.js";

describe("connector agent deployment", () => {
  it("starts a standalone service when no platform control plane is configured", async () => {
    const deployment = await startConnectorAgentDeployment({
      runtime: createDassaultConnectorServiceRuntime(),
      environment: {},
      service: { host: "127.0.0.1", port: 0 }
    });
    try {
      assert.equal(deployment.mode, "standalone_service");
      assert.equal(deployment.agentId, undefined);
      const health = await fetch(`${deployment.url}/health`).then((response) => response.json()) as { connectorId?: string };
      assert.equal(health.connectorId, "dassault.3dexperience");
    } finally {
      await deployment.close();
    }
  });

  it("requires a successful registration and lease for agent mode", async () => {
    const platformClient = platformClientFixture(true);
    const deployment = await startConnectorAgentDeployment({
      runtime: createDassaultConnectorServiceRuntime(),
      environment: {
        CONNECTOR_AGENT_PLATFORM_URL: "https://platform.example",
        CONNECTOR_AGENT_ID: "agent-deployment-1",
        CONNECTOR_AGENT_TOPOLOGY: "local_agent"
      },
      platformClient,
      service: { host: "127.0.0.1", port: 0 }
    });
    try {
      assert.equal(deployment.mode, "registered_agent");
      assert.equal(deployment.agentId, "agent-deployment-1");
      assert.equal(deployment.leaseId, "lease-agent-deployment-1");
    } finally {
      await deployment.close();
    }
  });

  it("closes the local service and fails deployment when registration is rejected", async () => {
    await assert.rejects(
      () => startConnectorAgentDeployment({
        runtime: createDassaultConnectorServiceRuntime(),
        environment: {
          CONNECTOR_AGENT_PLATFORM_URL: "https://platform.example",
          CONNECTOR_AGENT_ID: "agent-rejected"
        },
        platformClient: platformClientFixture(false),
        service: { host: "127.0.0.1", port: 0 }
      }),
      /Connector agent registration failed: endpoint blocked/
    );
  });
});

function platformClientFixture(accepted: boolean): ConnectorAgentPlatformClient {
  return {
    listAgents: async () => ({
    ok: true,
    kind: "data_connection_connector_agents",
    generatedAt: "2026-07-14T00:00:00.000Z",
    items: [],
    page: { limit: 100, nextCursor: null }
}),
    registerAgent: async (request) => ({
      ok: accepted,
      kind: "data_connection_connector_agent_registration_response",
      generatedAt: "2026-07-14T00:00:00.000Z",
      ...(accepted ? {
        lease: {
          kind: "data_connection_connector_agent_lease",
          agentId: request.agentId,
          leaseId: `lease-${request.agentId}`,
          topologyMode: request.topologyMode,
          expiresAt: "2999-01-01T00:00:00.000Z",
          heartbeatIntervalSeconds: 30,
          dispatchMode: "direct_http" as const
        }
      } : {}),
      diagnostics: accepted ? [] : [{ severity: "error", code: "egress.blocked", message: "endpoint blocked" }]
    }),
    recordHeartbeat: async () => ({
      ok: true,
      kind: "data_connection_connector_agent_heartbeat_response",
      generatedAt: "2026-07-14T00:00:00.000Z",
      accepted: true,
      nextHeartbeatIntervalSeconds: 30,
      diagnostics: []
    })
  };
}
