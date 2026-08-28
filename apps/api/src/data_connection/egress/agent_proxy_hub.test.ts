import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { getEventListeners, once } from "node:events";
import test from "node:test";
import type { AddressInfo } from "node:net";
import type {
  DataConnectionAgentProxyFrame,
  DataConnectionNetworkEgressPolicy,
  DataConnectionSourceEgressBinding
} from "#shared/data-connection";
import WebSocket from "ws";
import { createDataConnectionAgentProxyHub } from "./agent_proxy_hub.js";
import { attachDataConnectionAgentProxyWebSocketServer } from "./agent_proxy_websocket_server.js";

test("multiplexes an approved source byte stream over an outbound Agent WebSocket", async () => {
  const token = "proxy-test-token";
  const hub = createDataConnectionAgentProxyHub({
    channelId: () => "channel-1",
    heartbeatIntervalMs: 60_000
  });
  const server = createServer((_request, response) => response.end());
  const proxyServer = attachDataConnectionAgentProxyWebSocketServer(server, hub, {
    claimTokenSha256ByAgentId: {
      "agent-a": createHash("sha256").update(token).digest("hex")
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  const agent = new WebSocket(`ws://127.0.0.1:${port}/api/data-connection/agent-proxy/tunnel`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  await once(agent, "open");
  agent.send(JSON.stringify({
    kind: "data_connection_agent_proxy_hello",
    protocolVersion: "1",
    agentId: "agent-a",
    displayName: "Agent A",
    capabilities: ["tcp_tunnel"],
    generatedAt: new Date().toISOString()
  }));
  await waitForFrame(agent, "data_connection_agent_proxy_accepted");
  let outgoingSequence = 0;
  agent.on("message", (raw) => {
    const frame = JSON.parse(raw.toString()) as DataConnectionAgentProxyFrame;
    if (frame.kind === "data_connection_agent_proxy_open_tunnel") {
      agent.send(JSON.stringify({
        kind: "data_connection_agent_proxy_tunnel_opened",
        channelId: frame.channelId,
        openedAt: new Date().toISOString()
      }));
    }
    if (frame.kind === "data_connection_agent_proxy_tunnel_data") {
      agent.send(JSON.stringify({
        kind: "data_connection_agent_proxy_tunnel_data",
        channelId: frame.channelId,
        sequence: outgoingSequence++,
        dataBase64: frame.dataBase64
      }));
    }
  });

  const destination = { protocol: "postgresql" as const, hostname: "db.internal.example", port: 5432 };
  const policy: DataConnectionNetworkEgressPolicy = {
    kind: "data_connection_network_egress_policy",
    policyId: "policy-postgres",
    name: "PostgreSQL private network",
    mode: "agent_proxy",
    status: "active",
    address: { type: "dns", value: "db.internal.example" },
    ports: { from: 5432, to: 5432 },
    protocols: ["postgresql"],
    agentIds: ["agent-a"],
    tcpLevelAllowlisting: true,
    markings: ["engineering"],
    importers: { actors: ["alice"], groups: [] },
    createdAt: new Date().toISOString()
  };
  const binding: DataConnectionSourceEgressBinding = {
    kind: "data_connection_source_egress_binding",
    sourceId: "source-postgres",
    policyId: policy.policyId,
    destination,
    attachedAt: new Date().toISOString(),
    attachedBy: "alice"
  };
  const controller = new AbortController();
  const stream = await hub.openTunnel({
    sourceId: binding.sourceId,
    connectorId: "platform.postgresql",
    policy,
    binding,
    destination,
    signal: controller.signal
  });
  const payload = Buffer.alloc(1024 * 1024 + 17, 0x61);
  const chunks: Buffer[] = [];
  const dataPromise = new Promise<Buffer>((resolve) => {
    stream.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
      const received = Buffer.concat(chunks);
      if (received.length >= payload.length) resolve(received);
    });
  });
  stream.write(payload);
  const received = await dataPromise;
  assert.deepEqual(received, payload);
  assert.deepEqual(hub.listAgents().agents.map((record) => ({ id: record.agentId, tunnels: record.activeTunnels })), [
    { id: "agent-a", tunnels: 1 }
  ]);

  stream.destroy();
  assert.equal(getEventListeners(controller.signal, "abort").length, 0);
  agent.close();
  await once(agent, "close");
  await proxyServer.close();
  hub.close();
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test("rejects Agent WebSocket upgrades without the configured bearer token", async () => {
  const hub = createDataConnectionAgentProxyHub({ heartbeatIntervalMs: 60_000 });
  const server = createServer((_request, response) => response.end());
  const proxyServer = attachDataConnectionAgentProxyWebSocketServer(server, hub, {
    claimTokenSha256ByAgentId: {
      "agent-a": createHash("sha256").update("expected").digest("hex")
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  const agent = new WebSocket(`ws://127.0.0.1:${port}/api/data-connection/agent-proxy/tunnel`);
  const [error] = await once(agent, "error");
  assert.match((error as Error).message, /401/);
  await proxyServer.close();
  hub.close();
  await new Promise<void>((resolve, reject) => server.close((closeError) => closeError ? reject(closeError) : resolve()));
});

test("releases Agent proxy channel capacity after tunnel open timeouts", async () => {
  const token = "proxy-timeout-token";
  let nextChannel = 0;
  const hub = createDataConnectionAgentProxyHub({
    channelId: () => `timeout-channel-${++nextChannel}`,
    heartbeatIntervalMs: 60_000,
    maxChannelsPerAgent: 1
  });
  const server = createServer((_request, response) => response.end());
  const proxyServer = attachDataConnectionAgentProxyWebSocketServer(server, hub, {
    claimTokenSha256ByAgentId: {
      "agent-timeout": createHash("sha256").update(token).digest("hex")
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  const agent = new WebSocket(`ws://127.0.0.1:${port}/api/data-connection/agent-proxy/tunnel`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  await once(agent, "open");
  agent.send(JSON.stringify({
    kind: "data_connection_agent_proxy_hello",
    protocolVersion: "1",
    agentId: "agent-timeout",
    displayName: "Timeout Agent",
    capabilities: ["tcp_tunnel"],
    generatedAt: new Date().toISOString()
  }));
  await waitForFrame(agent, "data_connection_agent_proxy_accepted");
  const destination = { protocol: "postgresql" as const, hostname: "db.internal.example", port: 5432 };
  const policy: DataConnectionNetworkEgressPolicy = {
    kind: "data_connection_network_egress_policy",
    policyId: "policy-timeout",
    name: "Timeout policy",
    mode: "agent_proxy",
    status: "active",
    address: { type: "dns", value: destination.hostname },
    ports: { from: destination.port, to: destination.port },
    protocols: [destination.protocol],
    agentIds: ["agent-timeout"],
    tcpLevelAllowlisting: true,
    markings: [],
    importers: { actors: ["tester"], groups: [] },
    createdAt: new Date().toISOString()
  };
  const binding: DataConnectionSourceEgressBinding = {
    kind: "data_connection_source_egress_binding",
    sourceId: "source-timeout",
    policyId: policy.policyId,
    destination,
    attachedAt: new Date().toISOString(),
    attachedBy: "tester"
  };
  const open = () => hub.openTunnel({
    sourceId: binding.sourceId,
    connectorId: "platform.postgresql",
    policy,
    binding,
    destination,
    connectTimeoutMs: 10
  });

  await assert.rejects(open, /open timed out/);
  assert.equal(hub.listAgents().agents[0]?.activeTunnels, 0);
  await assert.rejects(open, /open timed out/);
  assert.equal(hub.listAgents().agents[0]?.activeTunnels, 0);

  agent.close();
  await once(agent, "close");
  await proxyServer.close();
  hub.close();
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test("binds the authenticated token to one Agent identity", async () => {
  const token = "agent-a-token";
  const hub = createDataConnectionAgentProxyHub({ heartbeatIntervalMs: 60_000 });
  const server = createServer((_request, response) => response.end());
  const proxyServer = attachDataConnectionAgentProxyWebSocketServer(server, hub, {
    claimTokenSha256ByAgentId: {
      "agent-a": createHash("sha256").update(token).digest("hex")
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  const agent = new WebSocket(`ws://127.0.0.1:${port}/api/data-connection/agent-proxy/tunnel`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  await once(agent, "open");
  agent.send(JSON.stringify({
    kind: "data_connection_agent_proxy_hello",
    protocolVersion: "1",
    agentId: "agent-b",
    displayName: "Impersonated Agent",
    capabilities: ["tcp_tunnel"],
    generatedAt: new Date().toISOString()
  }));
  const rejected = await waitForFrame(agent, "data_connection_agent_proxy_rejected");
  assert.equal(rejected.kind, "data_connection_agent_proxy_rejected");
  assert.equal(rejected.code, "invalid_hello");
  await once(agent, "close");
  await proxyServer.close();
  hub.close();
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test("closes malformed authenticated Agent frames without throwing from the message handler", async () => {
  const token = "malformed-agent-token";
  const hub = createDataConnectionAgentProxyHub({ heartbeatIntervalMs: 60_000 });
  const server = createServer((_request, response) => response.end());
  const proxyServer = attachDataConnectionAgentProxyWebSocketServer(server, hub, {
    claimTokenSha256ByAgentId: {
      "agent-malformed": createHash("sha256").update(token).digest("hex")
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  const agent = new WebSocket(`ws://127.0.0.1:${port}/api/data-connection/agent-proxy/tunnel`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  await once(agent, "open");
  agent.send(JSON.stringify({
    kind: "data_connection_agent_proxy_hello",
    protocolVersion: "1",
    capabilities: ["tcp_tunnel"]
  }));
  const [code] = await once(agent, "close");
  assert.equal(code, 1003);
  assert.equal(hub.listAgents().agents.length, 0);
  await proxyServer.close();
  hub.close();
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test("closes a tunnel when unread Agent data exceeds its bounded buffer", async () => {
  const token = "buffered-agent-token";
  const hub = createDataConnectionAgentProxyHub({
    channelId: () => "buffered-channel",
    heartbeatIntervalMs: 60_000,
    maxBufferedBytesPerTunnel: 4
  });
  const server = createServer((_request, response) => response.end());
  const proxyServer = attachDataConnectionAgentProxyWebSocketServer(server, hub, {
    claimTokenSha256ByAgentId: {
      "agent-buffered": createHash("sha256").update(token).digest("hex")
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  const agent = new WebSocket(`ws://127.0.0.1:${port}/api/data-connection/agent-proxy/tunnel`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  await once(agent, "open");
  agent.send(JSON.stringify({
    kind: "data_connection_agent_proxy_hello",
    protocolVersion: "1",
    agentId: "agent-buffered",
    displayName: "Buffered Agent",
    capabilities: ["tcp_tunnel"],
    generatedAt: new Date().toISOString()
  }));
  await waitForFrame(agent, "data_connection_agent_proxy_accepted");
  const destination = { protocol: "postgresql" as const, hostname: "db.internal.example", port: 5432 };
  const policy: DataConnectionNetworkEgressPolicy = {
    kind: "data_connection_network_egress_policy",
    policyId: "policy-buffered",
    name: "Buffered policy",
    mode: "agent_proxy",
    status: "active",
    address: { type: "dns", value: destination.hostname },
    ports: { from: destination.port, to: destination.port },
    protocols: [destination.protocol],
    agentIds: ["agent-buffered"],
    tcpLevelAllowlisting: true,
    markings: [],
    importers: { actors: ["tester"], groups: [] },
    createdAt: new Date().toISOString()
  };
  const binding: DataConnectionSourceEgressBinding = {
    kind: "data_connection_source_egress_binding",
    sourceId: "source-buffered",
    policyId: policy.policyId,
    destination,
    attachedAt: new Date().toISOString(),
    attachedBy: "tester"
  };
  agent.on("message", (raw) => {
    const frame = JSON.parse(raw.toString()) as DataConnectionAgentProxyFrame;
    if (frame.kind === "data_connection_agent_proxy_open_tunnel") {
      agent.send(JSON.stringify({
        kind: "data_connection_agent_proxy_tunnel_opened",
        channelId: frame.channelId,
        openedAt: new Date().toISOString()
      }));
    }
  });
  const stream = await hub.openTunnel({
    sourceId: binding.sourceId,
    connectorId: "platform.postgresql",
    policy,
    binding,
    destination
  });
  agent.send(JSON.stringify({
    kind: "data_connection_agent_proxy_tunnel_data",
    channelId: "buffered-channel",
    sequence: 0,
    dataBase64: Buffer.from("12345").toString("base64")
  }));
  const closed = await waitForFrame(agent, "data_connection_agent_proxy_close_tunnel");
  assert.equal(closed.kind, "data_connection_agent_proxy_close_tunnel");
  assert.match(closed.reason ?? "", /buffered data limit/);
  assert.equal(hub.listAgents().agents[0]?.activeTunnels, 0);
  stream.destroy();
  agent.close();
  await once(agent, "close");
  await proxyServer.close();
  hub.close();
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

async function waitForFrame(socket: WebSocket, kind: DataConnectionAgentProxyFrame["kind"]): Promise<DataConnectionAgentProxyFrame> {
  while (true) {
    const [raw] = await once(socket, "message");
    const frame = JSON.parse(String(raw)) as DataConnectionAgentProxyFrame;
    if (frame.kind === kind) return frame;
  }
}
