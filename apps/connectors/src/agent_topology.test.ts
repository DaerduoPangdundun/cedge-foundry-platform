import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CONNECTOR_AGENT_TOPOLOGIES,
  connectorAgentTopology,
  isConnectorAgentTopologyMode
} from "./agent_topology.js";

describe("connector agent topology model", () => {
  it("models direct local, LAN, and reverse-tunnel deployment modes", () => {
    assert.deepEqual(Object.keys(CONNECTOR_AGENT_TOPOLOGIES).sort(), [
      "lan_service",
      "local_agent",
      "reverse_tunnel"
    ]);
    assert.equal(connectorAgentTopology("local_agent").networkBoundary, "same_host");
    assert.equal(connectorAgentTopology("lan_service").networkBoundary, "customer_lan");
    assert.equal(connectorAgentTopology("reverse_tunnel").platformReachability, "agent_calls_platform");
    assert.equal(connectorAgentTopology("reverse_tunnel").endpointRegistration, "tunnel_registration");
  });

  it("keeps native-client connector work behind operator-installed agents", () => {
    for (const topology of Object.values(CONNECTOR_AGENT_TOPOLOGIES)) {
      assert.equal(topology.requiresOperatorInstall, true);
      assert.equal(topology.supportsNativeClients, true);
    }
    assert.equal(isConnectorAgentTopologyMode("local_agent"), true);
    assert.equal(isConnectorAgentTopologyMode("cloud_direct_native_client"), false);
  });
});
