import assert from "node:assert/strict";
import { getEventListeners, once } from "node:events";
import { createServer } from "node:http";
import { connect } from "node:net";
import type { AddressInfo } from "node:net";
import { Duplex } from "node:stream";
import test from "node:test";
import type {
  DataConnectionNetworkEgressPolicy,
  DataConnectionSourceEgressBinding
} from "#shared/data-connection";
import type { DataConnectionAgentProxyHub } from "./agent_proxy_hub.js";
import {
  DataConnectionSourceNetworkError,
  createDataConnectionSourceFetch
} from "./source_network_fetch.js";

test("sends Windchill HTTP requests through the policy-bound Agent proxy socket", async () => {
  let observedUrl: string | undefined;
  let observedAuthorization: string | undefined;
  const source = createServer((request, response) => {
    observedUrl = request.url;
    observedAuthorization = request.headers.authorization;
    if (request.url === "/truncated") {
      response.writeHead(200, { "content-length": "100", "content-type": "text/plain" });
      response.write("partial");
      setTimeout(() => response.socket?.destroy(), 10);
      return;
    }
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ value: [{ Name: "Demo" }] }));
  });
  await new Promise<void>((resolve) => source.listen(0, "127.0.0.1", resolve));
  const port = (source.address() as AddressInfo).port;
  const destination = { protocol: "http" as const, hostname: "windchill.private", port };
  const policy: DataConnectionNetworkEgressPolicy = {
    kind: "data_connection_network_egress_policy",
    policyId: "policy-windchill",
    name: "Windchill private HTTP",
    mode: "agent_proxy",
    status: "active",
    address: { type: "dns", value: destination.hostname },
    ports: { from: port, to: port },
    protocols: ["http"],
    agentIds: ["agent-windchill"],
    tcpLevelAllowlisting: true,
    markings: [],
    importers: { actors: [], groups: ["engineering"] },
    createdAt: "2026-07-14T00:00:00.000Z"
  };
  const binding: DataConnectionSourceEgressBinding = {
    kind: "data_connection_source_egress_binding",
    sourceId: "source-windchill",
    policyId: policy.policyId,
    destination,
    attachedAt: "2026-07-14T00:00:00.000Z"
  };
  let opened = 0;
  const hub: DataConnectionAgentProxyHub = {
    accept() {},
    async openTunnel(request) {
      opened += 1;
      assert.equal(request.sourceId, binding.sourceId);
      assert.equal(request.connectorId, "platform.windchill");
      assert.deepEqual(request.destination, destination);
      const socket = connect(port, "127.0.0.1");
      await once(socket, "connect");
      return socket;
    },
    listAgents: () => ({
      ok: true,
      kind: "data_connection_agent_proxies",
      generatedAt: "2026-07-14T00:00:00.000Z",
      agents: []
    }),
    close() {}
  };
  const sourceFetch = createDataConnectionSourceFetch({
    connectorId: "platform.windchill",
    route: { sourceId: binding.sourceId, policy, binding, destination },
    hub
  });

  try {
    const response = await sourceFetch(
      `http://${destination.hostname}:${port}/Windchill/servlet/odata/DataAdmin/Containers?$top=1`,
      { headers: { authorization: "Basic opaque-credential" } }
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { value: [{ Name: "Demo" }] });
    assert.equal(opened, 1);
    assert.equal(observedUrl, "/Windchill/servlet/odata/DataAdmin/Containers?$top=1");
    assert.equal(observedAuthorization, "Basic opaque-credential");
    await assert.rejects(
      async () => {
        const truncated = await sourceFetch(`http://${destination.hostname}:${port}/truncated`);
        await truncated.arrayBuffer();
      },
      /aborted|closed before completion/i
    );
  } finally {
    await new Promise<void>((resolve, reject) => source.close((error) => error ? reject(error) : resolve()));
  }
});

test("blocks redirected or retargeted HTTP destinations before opening a tunnel", async () => {
  const destination = { protocol: "https" as const, hostname: "windchill.private", port: 443 };
  const policy: DataConnectionNetworkEgressPolicy = {
    kind: "data_connection_network_egress_policy",
    policyId: "policy-windchill",
    name: "Windchill private HTTPS",
    mode: "agent_proxy",
    status: "active",
    address: { type: "dns", value: destination.hostname },
    ports: { from: 443, to: 443 },
    protocols: ["https"],
    agentIds: ["agent-windchill"],
    tcpLevelAllowlisting: true,
    markings: [],
    importers: { actors: [], groups: [] },
    createdAt: "2026-07-14T00:00:00.000Z"
  };
  const binding: DataConnectionSourceEgressBinding = {
    kind: "data_connection_source_egress_binding",
    sourceId: "source-windchill",
    policyId: policy.policyId,
    destination,
    attachedAt: "2026-07-14T00:00:00.000Z"
  };
  let opened = false;
  const hub: DataConnectionAgentProxyHub = {
    accept() {},
    async openTunnel() { opened = true; throw new Error("must not open"); },
    listAgents: () => ({ ok: true, kind: "data_connection_agent_proxies", generatedAt: "2026-07-14T00:00:00.000Z", agents: [] }),
    close() {}
  };
  const sourceFetch = createDataConnectionSourceFetch({
    connectorId: "platform.windchill",
    route: { sourceId: binding.sourceId, policy, binding, destination },
    hub
  });

  await assert.rejects(() => sourceFetch("https://attacker.example/Windchill"), /Source egress blocked/);
  assert.equal(opened, false);
});

test("releases the caller abort listener when a proxied TLS handshake fails", async () => {
  const destination = { protocol: "https" as const, hostname: "windchill.private", port: 443 };
  const policy: DataConnectionNetworkEgressPolicy = {
    kind: "data_connection_network_egress_policy",
    policyId: "policy-windchill-tls",
    name: "Windchill private HTTPS",
    mode: "agent_proxy",
    status: "active",
    address: { type: "dns", value: destination.hostname },
    ports: { from: 443, to: 443 },
    protocols: ["https"],
    agentIds: ["agent-windchill"],
    tcpLevelAllowlisting: true,
    markings: [],
    importers: { actors: [], groups: [] },
    createdAt: "2026-07-14T00:00:00.000Z"
  };
  const binding: DataConnectionSourceEgressBinding = {
    kind: "data_connection_source_egress_binding",
    sourceId: "source-windchill",
    policyId: policy.policyId,
    destination,
    attachedAt: "2026-07-14T00:00:00.000Z"
  };
  const hub: DataConnectionAgentProxyHub = {
    accept() {},
    async openTunnel() {
      return new Duplex({
        read() {},
        write(_chunk, _encoding, callback) {
          callback(new Error("proxy tunnel closed during TLS handshake"));
        }
      });
    },
    listAgents: () => ({ ok: true, kind: "data_connection_agent_proxies", generatedAt: "2026-07-14T00:00:00.000Z", agents: [] }),
    close() {}
  };
  const sourceFetch = createDataConnectionSourceFetch({
    connectorId: "platform.windchill",
    route: { sourceId: binding.sourceId, policy, binding, destination },
    hub
  });
  const controller = new AbortController();

  await assert.rejects(
    () => sourceFetch("https://windchill.private/Windchill", { signal: controller.signal }),
    /proxy tunnel closed during TLS handshake/
  );
  assert.equal(getEventListeners(controller.signal, "abort").length, 0);
});

test("bounds direct-egress response bodies before returning them to a connector", async () => {
  const destination = { protocol: "http" as const, hostname: "127.0.0.1", port: 80 };
  const policy: DataConnectionNetworkEgressPolicy = {
    kind: "data_connection_network_egress_policy",
    policyId: "policy-direct",
    name: "Direct test",
    mode: "direct_egress",
    status: "active",
    address: { type: "ip", value: destination.hostname },
    ports: { from: 80, to: 80 },
    protocols: ["http"],
    agentIds: [],
    tcpLevelAllowlisting: true,
    markings: [],
    importers: { actors: [], groups: [] },
    createdAt: "2026-07-20T00:00:00.000Z"
  };
  const sourceFetch = createDataConnectionSourceFetch({
    connectorId: "platform.rest-api",
    route: {
      sourceId: "source-rest",
      policy,
      binding: {
        kind: "data_connection_source_egress_binding",
        sourceId: "source-rest",
        policyId: policy.policyId,
        destination,
        attachedAt: "2026-07-20T00:00:00.000Z"
      },
      destination
    },
    maxResponseBytes: 8,
    directFetch: (async () => new Response("response-too-large", {
      headers: { "content-type": "text/plain" }
    })) as typeof fetch
  });
  await assert.rejects(async () => {
    const response = await sourceFetch("http://127.0.0.1/records");
    await response.arrayBuffer();
  }, /exceeded 8 bytes/);
});

test("preserves direct-egress DNS failure evidence instead of collapsing it to fetch failed", async () => {
  const destination = { protocol: "https" as const, hostname: "api.example.test", port: 443 };
  const policy: DataConnectionNetworkEgressPolicy = {
    kind: "data_connection_network_egress_policy",
    policyId: "policy-direct-dns",
    name: "Direct DNS test",
    mode: "direct_egress",
    status: "active",
    address: { type: "dns", value: destination.hostname },
    ports: { from: 443, to: 443 },
    protocols: ["https"],
    agentIds: [],
    tcpLevelAllowlisting: true,
    markings: [],
    importers: { actors: [], groups: [] },
    createdAt: "2026-08-01T00:00:00.000Z"
  };
  const cause = Object.assign(new Error("getaddrinfo ENOTFOUND api.example.test"), {
    code: "ENOTFOUND",
    syscall: "getaddrinfo",
    hostname: destination.hostname
  });
  const fetchFailure = new TypeError("fetch failed", { cause });
  const sourceFetch = createDataConnectionSourceFetch({
    connectorId: "platform.rest-api",
    route: {
      sourceId: "source-rest-dns",
      policy,
      binding: {
        kind: "data_connection_source_egress_binding",
        sourceId: "source-rest-dns",
        policyId: policy.policyId,
        destination,
        attachedAt: "2026-08-01T00:00:00.000Z"
      },
      destination
    },
    directFetch: (async () => { throw fetchFailure; }) as typeof fetch
  });

  await assert.rejects(
    () => sourceFetch("https://api.example.test/records?secret=not-persisted"),
    (error: unknown) => {
      assert.ok(error instanceof DataConnectionSourceNetworkError);
      assert.equal(error.diagnosticCode, "data_connection.network.dns");
      assert.equal(error.phase, "direct_egress_request");
      assert.equal(error.destination, "https://api.example.test:443");
      assert.equal(error.retryable, false);
      assert.match(error.message, /ENOTFOUND/);
      assert.doesNotMatch(error.message, /secret=not-persisted/);
      assert.equal(error.cause, fetchFailure);
      return true;
    }
  );
});
