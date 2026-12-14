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
const stress = process.env.FOUNDRY_AGENT_PROXY_STRESS === "1";
const concurrency = stress ? 32 : 4;

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}

test("concurrent binary transfers survive a cancelled channel and release every tunnel", { timeout: stress ? 150000 : 15000 }, async t => {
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
  const hub = createDataConnectionAgentProxyHub({ maxChannelsPerAgent: concurrency });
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

  const cancellations = stress ? concurrency : 1;
  const waves = stress ? 4 : 1;
  for (let wave = 0; wave < waves; wave++) {
    const controllers = Array.from({ length: cancellations }, () => new AbortController());
    const responses = await Promise.all(controllers.map(({ signal }) => call(base + "/slow", { signal })));
    const unfinished = responses.map(response => assert.rejects(response.text()));
    try {
      assert.equal(active(), cancellations);
      if (stress) await assert.rejects(call(base + "/echo"), /No online Agent/);
    } finally {
      for (const controller of controllers) controller.abort();
      await Promise.all(unfinished);
    }
    await drained();
  }

  const timings = [];
  for (let batch = 0; batch < (stress ? 64 : 8); batch++) {
    await Promise.all(Array.from({ length: concurrency }, async (_, index) => {
      const body = randomBytes(batch % 16 === 0 ? 1024 * 1024 + index + 1 : 4096 + (stress ? 127 : 17) * index);
      const key = batch + "-" + index;
      const start = performance.now();
      const response = await call(new Request(base + "/echo", {
        method: "PATCH", body, headers: { "x-label": key }, signal: AbortSignal.timeout(stress ? 20000 : 5000)
      }));
      assert.deepEqual(await response.json(), [key, "PATCH", digest(body)]);
      timings.push(performance.now() - start);
    }));
    await drained();
  }
  const p95 = timings.sort((a, b) => a - b)[Math.ceil(timings.length * 0.95) - 1];
  t.diagnostic(`loopback transfers=${timings.length} concurrency=${concurrency} p95=${p95.toFixed(1)}ms active=${active()} cancelled=${waves * cancellations}`);
});
