import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { connectorManifestFixture } from "./connector_runtime.js";
import {
  buildConnectorAgentRegistrationRequest,
  connectorAgentLeaseFromRegistration
} from "./agent_registration.js";

describe("connector agent registration model", () => {
  it("builds direct HTTP registration for local and LAN agents", () => {
    const request = buildConnectorAgentRegistrationRequest({
      agentId: "agent-local-1",
      displayName: "CATIA workstation",
      topologyMode: "local_agent",
      endpoint: "http://127.0.0.1:62100",
      claimToken: "local-claim",
      connectorManifests: [connectorManifestFixture({
        capabilities: ["test_connection", "discover_sources"],
        runtime: legacyAgentWorkerRuntime()
      })],
      generatedAt: "2026-06-01T00:00:00.000Z"
    });
    const lease = connectorAgentLeaseFromRegistration(request, {
      leaseId: "lease-1",
      expiresAt: "2026-06-01T00:05:00.000Z"
    });

    assert.equal(request.kind, "data_connection_connector_agent_registration_request");
    assert.equal(request.reachability, "platform_calls_agent");
    assert.equal(request.endpoint, "http://127.0.0.1:62100");
    assert.equal(request.claimToken, "local-claim");
    assert.deepEqual(request.capabilities, ["discover_sources", "test_connection"]);
    assert.equal(lease.dispatchMode, "direct_http");
  });

  it("builds reverse tunnel registration without requiring a platform-reachable endpoint", () => {
    const request = buildConnectorAgentRegistrationRequest({
      agentId: "agent-customer-lan-1",
      displayName: "Customer PLM connector agent",
      topologyMode: "reverse_tunnel",
      tunnelId: "tunnel-123",
      connectorManifests: [connectorManifestFixture({ runtime: legacyAgentWorkerRuntime() })],
      generatedAt: "2026-06-01T00:00:00.000Z"
    });
    const lease = connectorAgentLeaseFromRegistration(request, {
      leaseId: "lease-2",
      expiresAt: "2026-06-01T00:05:00.000Z",
      heartbeatIntervalSeconds: 15
    });

    assert.equal(request.reachability, "agent_calls_platform");
    assert.equal(request.endpoint, undefined);
    assert.equal(request.tunnelId, "tunnel-123");
    assert.equal(lease.dispatchMode, "reverse_tunnel");
    assert.equal(lease.heartbeatIntervalSeconds, 15);
  });

  it("rejects Foundry worker capabilities because an Agent is network-only for that execution model", () => {
    assert.throws(() => buildConnectorAgentRegistrationRequest({
      agentId: "agent-network-only",
      displayName: "Network proxy",
      topologyMode: "reverse_tunnel",
      tunnelId: "proxy-tunnel",
      connectorManifests: [connectorManifestFixture({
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
      })]
    }), /must execute in a Foundry worker and use Agent proxy for network egress/);
  });
});

function legacyAgentWorkerRuntime() {
  return {
    placement: "connector_service" as const,
    adapterId: "test.connector",
    worker: { type: "agent_worker" as const, isolation: "service_process" as const },
    network: { egress: ["direct_egress" as const], defaultEgress: "direct_egress" as const }
  };
}
