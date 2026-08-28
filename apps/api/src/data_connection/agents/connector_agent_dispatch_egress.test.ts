import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateConnectorAgentDispatchEgress } from "./connector_agent_dispatch_egress.js";

const evaluatedAt = "2026-07-14T00:00:00.000Z";

describe("connector agent dispatch egress policy", () => {
  it("allows only loopback endpoints for local agents", () => {
    const allowed = evaluateConnectorAgentDispatchEgress({
      topologyMode: "local_agent",
      reachability: "platform_calls_agent",
      endpoint: "http://127.0.0.1:62100"
    }, { allowedHosts: [], allowInsecureHttp: false }, evaluatedAt);
    const blocked = evaluateConnectorAgentDispatchEgress({
      topologyMode: "local_agent",
      reachability: "platform_calls_agent",
      endpoint: "https://agent.example.com"
    }, { allowedHosts: ["agent.example.com"], allowInsecureHttp: false }, evaluatedAt);

    assert.equal(allowed.decision, "allowed");
    assert.equal(allowed.rule, "local_loopback");
    assert.equal(blocked.decision, "blocked");
    assert.equal(blocked.diagnostics[0]?.code, "connector.agent.dispatch_egress.local_agent_requires_loopback");
  });

  it("requires LAN hosts to be allowlisted and HTTPS by default", () => {
    const missingAllowlist = evaluateConnectorAgentDispatchEgress({
      topologyMode: "lan_service",
      reachability: "platform_calls_agent",
      endpoint: "https://agent.customer.example"
    }, { allowedHosts: [], allowInsecureHttp: false }, evaluatedAt);
    const insecure = evaluateConnectorAgentDispatchEgress({
      topologyMode: "lan_service",
      reachability: "platform_calls_agent",
      endpoint: "http://agent.customer.example:62100"
    }, { allowedHosts: ["*.customer.example"], allowInsecureHttp: false }, evaluatedAt);
    const allowed = evaluateConnectorAgentDispatchEgress({
      topologyMode: "lan_service",
      reachability: "platform_calls_agent",
      endpoint: "https://agent.customer.example"
    }, { allowedHosts: ["*.customer.example"], allowInsecureHttp: false }, evaluatedAt);

    assert.equal(missingAllowlist.rule, "host_not_allowlisted");
    assert.equal(insecure.rule, "insecure_http_blocked");
    assert.equal(allowed.decision, "allowed");
    assert.equal(allowed.rule, "allowlisted_host");
  });

  it("marks reverse tunnels as non-direct egress and rejects topology spoofing", () => {
    const tunnel = evaluateConnectorAgentDispatchEgress({
      topologyMode: "reverse_tunnel",
      reachability: "agent_calls_platform"
    }, { allowedHosts: [], allowInsecureHttp: false }, evaluatedAt);
    const mismatch = evaluateConnectorAgentDispatchEgress({
      topologyMode: "lan_service",
      reachability: "agent_calls_platform",
      endpoint: "https://agent.customer.example"
    }, { allowedHosts: ["agent.customer.example"], allowInsecureHttp: false }, evaluatedAt);

    assert.equal(tunnel.decision, "not_applicable");
    assert.equal(tunnel.rule, "reverse_tunnel");
    assert.equal(mismatch.rule, "topology_mismatch");
  });
});
