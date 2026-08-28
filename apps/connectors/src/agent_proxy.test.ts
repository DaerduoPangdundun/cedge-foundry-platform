import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { createServer as createTcpServer } from "node:net";
import type { AddressInfo } from "node:net";
import test from "node:test";
import type { DataConnectionAgentProxyFrame, DataConnectionNetworkEgressPolicy } from "#shared/data-connection";
import { WebSocketServer } from "ws";
import { agentProxyWebSocketUrl, startDataConnectionAgentProxy } from "./agent_proxy.js";

test("forwards opaque bytes to the approved source without executing connector capabilities", async () => {
  const source = createTcpServer((socket) => socket.on("data", (data) => socket.write(data)));
  await new Promise<void>((resolve) => source.listen(0, "127.0.0.1", resolve));
  const sourcePort = (source.address() as AddressInfo).port;
  const platform = createServer();
  const webSockets = new WebSocketServer({ server: platform });
  await new Promise<void>((resolve) => platform.listen(0, "127.0.0.1", resolve));
  const platformPort = (platform.address() as AddressInfo).port;
  const received = new Promise<Buffer>((resolve, reject) => {
    webSockets.once("connection", (socket) => {
      socket.on("message", (raw) => {
        const frame = JSON.parse(raw.toString()) as DataConnectionAgentProxyFrame;
        if (frame.kind === "data_connection_agent_proxy_hello") {
          socket.send(JSON.stringify({
            kind: "data_connection_agent_proxy_accepted",
            protocolVersion: "1",
            agentId: frame.agentId,
            connectedAt: new Date().toISOString(),
            heartbeatIntervalMs: 60_000
          }));
          const destination = { protocol: "postgresql" as const, hostname: "db.private.test", port: sourcePort };
          const policy: DataConnectionNetworkEgressPolicy = {
            kind: "data_connection_network_egress_policy",
            policyId: "policy-private-db",
            name: "Private database",
            mode: "agent_proxy",
            status: "active",
            address: { type: "dns", value: destination.hostname },
            ports: { from: sourcePort, to: sourcePort },
            protocols: ["postgresql"],
            agentIds: [frame.agentId],
            tcpLevelAllowlisting: true,
            markings: [],
            importers: { actors: [], groups: ["data-engineering"] },
            createdAt: new Date().toISOString()
          };
          socket.send(JSON.stringify({
            kind: "data_connection_agent_proxy_open_tunnel",
            channelId: "channel-opaque",
            sourceId: "source-private-db",
            connectorId: "platform.postgresql",
            policy,
            binding: {
              kind: "data_connection_source_egress_binding",
              sourceId: "source-private-db",
              policyId: policy.policyId,
              destination,
              attachedAt: new Date().toISOString()
            },
            destination,
            connectTimeoutMs: 2_000,
            idleTimeoutMs: 10_000
          }));
        }
        if (frame.kind === "data_connection_agent_proxy_tunnel_opened") {
          socket.send(JSON.stringify({
            kind: "data_connection_agent_proxy_tunnel_data",
            channelId: frame.channelId,
            sequence: 0,
            dataBase64: Buffer.from("opaque-pg-wire").toString("base64")
          }));
        }
        if (frame.kind === "data_connection_agent_proxy_tunnel_data") {
          resolve(Buffer.from(frame.dataBase64, "base64"));
        }
        if (frame.kind === "data_connection_agent_proxy_tunnel_error") reject(new Error(frame.message));
      });
    });
  });

  const proxy = await startDataConnectionAgentProxy({
    platformBaseUrl: `http://127.0.0.1:${platformPort}`,
    agentId: "agent-private-network",
    claimToken: "ignored-by-test-server",
    hostOverrides: { "db.private.test": "127.0.0.1" },
    automaticReconnect: false
  });
  assert.equal(agentProxyWebSocketUrl(`https://foundry.example/base`), "wss://foundry.example/api/v1/data-connection/agent-proxy/tunnel");
  assert.equal((await received).toString(), "opaque-pg-wire");
  assert.equal(proxy.connected, true);

  await proxy.close();
  await new Promise<void>((resolve) => webSockets.close(() => resolve()));
  await new Promise<void>((resolve, reject) => platform.close((error) => error ? reject(error) : resolve()));
  await new Promise<void>((resolve, reject) => source.close((error) => error ? reject(error) : resolve()));
});
