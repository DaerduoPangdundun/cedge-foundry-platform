import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { startDataConnectionAgentProxy } from "../../apps/connectors/src/agent_proxy.ts";
import { createDataConnectionAgentProxyHub } from "../../apps/api/src/data_connection/egress/agent_proxy_hub.ts";
import { attachDataConnectionAgentProxyWebSocketServer } from "../../apps/api/src/data_connection/egress/agent_proxy_websocket_server.ts";
import { createDataConnectionSourceFetch } from "../../apps/api/src/data_connection/egress/source_network_fetch.ts";

const digest = value => createHash("sha256").update(value).digest("hex");

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}

test("concurrent binary transfers survive a cancelled channel and release every tunnel", { timeout: 15000 }, async t => {
  const agentId = "roundtrip";
  const claimToken = randomBytes(32).toString("hex");
  const platform = createServer();
  const source = createServer(async (req, res) => {
    if (req.url === "/slow") {
      res.write("partial");
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    res.end(JSON.stringify([req.headers["x-label"], req.method, digest(Buffer.concat(chunks))]));
  });
  const hub = createDataConnectionAgentProxyHub({ maxChannelsPerAgent: 4 });
  const ws = attachDataConnectionAgentProxyWebSocketServer(platform, hub, {
    claimTokenSha256ByAgentId: { [agentId]: digest(claimToken) }
  });
  let proxy;
  t.after(async () => {
    await proxy?.close();
    await ws.close();
    hub.close();
    for (const server of [platform, source]) {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  });
  const [platformPort, port] = await Promise.all([listen(platform), listen(source)]);
  const hostname = "source.internal.test";
  proxy = await startDataConnectionAgentProxy({
    agentId, claimToken, automaticReconnect: false,
    platformBaseUrl: "http://127.0.0.1:" + platformPort,
    localAllowlist: [hostname + ":" + port], hostOverrides: { [hostname]: "127.0.0.1" }
  });
  const destination = { protocol: "http", hostname, port };
  const policy = {
    kind: "data_connection_network_egress_policy", policyId: "p", name: "Roundtrip",
    mode: "agent_proxy", status: "active", address: { type: "dns", value: hostname },
    ports: { from: port, to: port }, protocols: ["http"], agentIds: [agentId],
    tcpLevelAllowlisting: true, markings: [], importers: { actors: ["tester"], groups: [] },
    createdAt: new Date().toISOString()
  };
  const binding = {
    kind: "data_connection_source_egress_binding", sourceId: "test", policyId: policy.policyId,
    destination, attachedAt: policy.createdAt, attachedBy: "tester"
  };
  const call = createDataConnectionSourceFetch({
    route: { sourceId: binding.sourceId, policy, binding, destination }, hub, connectorId: "platform.rest"
  });
  const base = "http://" + hostname + ":" + port;
  const active = () => hub.listAgents().agents[0].activeTunnels;
  async function drained() {
    for (let i = 0; active() && i < 100; i++) await delay(10);
    assert.equal(active(), 0);
  }

  const controller = new AbortController();
  const slow = await call(base + "/slow", { signal: controller.signal });
  const unfinished = slow.text();
  assert.equal(active(), 1);
  controller.abort();
  await assert.rejects(unfinished);
  await drained();

  const timings = [];
  for (let batch = 0; batch < 8; batch++) {
    await Promise.all(Array.from({ length: 4 }, async (_, index) => {
      const body = randomBytes(batch === 0 ? 1024 * 1024 + index + 1 : 4096 + 17 * index);
      const key = batch + "-" + index;
      const start = performance.now();
      const response = await call(new Request(base + "/echo", {
        method: "PATCH", body, headers: { "x-label": key }, signal: AbortSignal.timeout(5000)
      }));
      assert.deepEqual(await response.json(), [key, "PATCH", digest(body)]);
      timings.push(performance.now() - start);
    }));
    await drained();
  }
  const p95 = timings.sort((a, b) => a - b)[Math.ceil(timings.length * 0.95) - 1];
  t.diagnostic(`loopback transfers=${timings.length} concurrency=4 p95=${p95.toFixed(1)}ms active=${active()}`);
});
