import assert from "node:assert/strict";
import { PassThrough, type Duplex } from "node:stream";
import test from "node:test";
import type {
  DataConnectionNetworkEgressPolicy,
  DataConnectionSourceEgressBinding
} from "#shared/data-connection";
import type { DataConnectionAgentProxyHub } from "./agent_proxy_hub.js";
import {
  createDataConnectionAgentProxySocket,
  type DataConnectionSourceNetworkRoute
} from "./source_network_route.js";

test("destroys a tunnel that opens after its lazy proxy socket was closed", async () => {
  const destination = { protocol: "postgresql" as const, hostname: "db.internal.example", port: 5432 };
  const policy: DataConnectionNetworkEgressPolicy = {
    kind: "data_connection_network_egress_policy",
    policyId: "policy-postgres",
    name: "PostgreSQL private network",
    mode: "agent_proxy",
    status: "active",
    address: { type: "dns", value: destination.hostname },
    ports: { from: destination.port, to: destination.port },
    protocols: [destination.protocol],
    agentIds: ["agent-postgres"],
    tcpLevelAllowlisting: true,
    markings: [],
    importers: { actors: [], groups: [] },
    createdAt: "2026-07-22T00:00:00.000Z"
  };
  const binding: DataConnectionSourceEgressBinding = {
    kind: "data_connection_source_egress_binding",
    sourceId: "source-postgres",
    policyId: policy.policyId,
    destination,
    attachedAt: "2026-07-22T00:00:00.000Z"
  };
  const route: DataConnectionSourceNetworkRoute = {
    sourceId: binding.sourceId,
    policy,
    binding,
    destination
  };
  let resolveTunnel!: (tunnel: Duplex) => void;
  const pendingTunnel = new Promise<Duplex>((resolve) => { resolveTunnel = resolve; });
  const hub: DataConnectionAgentProxyHub = {
    accept() {},
    openTunnel: async () => pendingTunnel,
    listAgents: () => ({
      ok: true,
      kind: "data_connection_agent_proxies",
      generatedAt: "2026-07-22T00:00:00.000Z",
      agents: []
    }),
    close() {}
  };
  const socket = createDataConnectionAgentProxySocket({
    connectorId: "platform.postgresql",
    route,
    hub
  });
  let connected = false;
  socket.once("connect", () => { connected = true; });
  socket.write("pending tunnel payload", () => undefined);
  socket.destroy();

  const upstream = new PassThrough();
  resolveTunnel(upstream);
  await new Promise<void>((resolve) => setImmediate(resolve));

  assert.equal(connected, false);
  assert.equal(upstream.destroyed, true);
});
