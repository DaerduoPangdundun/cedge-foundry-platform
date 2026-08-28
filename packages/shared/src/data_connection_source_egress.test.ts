import assert from "node:assert/strict";
import test from "node:test";
import { evaluateDataConnectionNetworkEgress, type DataConnectionNetworkEgressPolicy } from "./data_connection_source_egress.js";

test("requires an active imported policy and exact source destination binding", () => {
  const destination = { protocol: "https" as const, hostname: "wc.internal.example", port: 443 };
  const policy: DataConnectionNetworkEgressPolicy = {
    kind: "data_connection_network_egress_policy",
    policyId: "policy-windchill",
    name: "Windchill",
    mode: "agent_proxy",
    status: "active",
    address: { type: "dns", value: "*.internal.example" },
    ports: { from: 443, to: 443 },
    protocols: ["https"],
    agentIds: ["agent-a"],
    tcpLevelAllowlisting: true,
    markings: ["engineering"],
    importers: { actors: ["alice"], groups: [] },
    createdAt: "2026-07-14T00:00:00.000Z"
  };
  const binding = {
    kind: "data_connection_source_egress_binding" as const,
    sourceId: "source-windchill",
    policyId: policy.policyId,
    destination,
    attachedAt: "2026-07-14T00:01:00.000Z"
  };
  assert.equal(evaluateDataConnectionNetworkEgress({ policy, binding, destination, agentId: "agent-a" }).decision, "allowed");
  assert.equal(evaluateDataConnectionNetworkEgress({
    policy,
    binding,
    destination: { ...destination, hostname: "other.internal.example" },
    agentId: "agent-a"
  }).rule, "policy_binding_mismatch");
  assert.equal(evaluateDataConnectionNetworkEgress({ policy: { ...policy, status: "paused" }, binding, destination }).rule, "policy_not_active");
  assert.equal(evaluateDataConnectionNetworkEgress({ policy, binding, destination, agentId: "agent-b" }).rule, "agent_not_assigned");
});

