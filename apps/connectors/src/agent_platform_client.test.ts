import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionConnectorAgentHeartbeatRequest,
  DataConnectionConnectorAgentRegistrationRequest
} from "./connector_runtime.js";
import {
  connectorAgentPlatformUrl,
  createConnectorAgentPlatformClient
} from "./agent_platform_client.js";

describe("connector agent platform client", () => {
  it("posts registration and heartbeat requests to the remote platform control plane", async () => {
    const calls: Array<{ url: string; method: string; body?: unknown }> = [];
    const client = createConnectorAgentPlatformClient({
      platformBaseUrl: "https://platform.example.com/foundry/",
      projectId: "project-one",
      fetchImpl: async (url, init) => {
        const method = init?.method ?? "GET";
        const body = init?.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ url: String(url), method, body });
        if (String(url).includes("/heartbeat")) {
          return jsonResponse({
            ok: true,
            kind: "data_connection_connector_agent_heartbeat_response",
            generatedAt: "2026-06-13T00:01:00.000Z",
            accepted: true,
            nextHeartbeatIntervalSeconds: 30,
            diagnostics: []
          });
        }
        return jsonResponse({
          ok: true,
          kind: "data_connection_connector_agent_registration_response",
          generatedAt: "2026-06-13T00:00:00.000Z",
          lease: {
            kind: "data_connection_connector_agent_lease",
            agentId: "agent-1",
            leaseId: "lease-1",
            topologyMode: "reverse_tunnel",
            expiresAt: "2026-06-13T00:05:00.000Z",
            heartbeatIntervalSeconds: 30,
            dispatchMode: "reverse_tunnel"
          },
          diagnostics: []
        });
      }
    });

    const registration = await client.registerAgent(registrationRequest());
    const heartbeat = await client.recordHeartbeat(heartbeatRequest());

    assert.equal(registration.lease?.leaseId, "lease-1");
    assert.equal(heartbeat.accepted, true);
    assert.equal(calls[0]?.url, "https://platform.example.com/api/v1/data-connection/agents/register?projectId=project-one");
    assert.equal(calls[0]?.method, "POST");
    assert.equal((calls[0]?.body as DataConnectionConnectorAgentRegistrationRequest).agentId, "agent-1");
    assert.equal(calls[1]?.url, "https://platform.example.com/api/v1/data-connection/agents/heartbeat?projectId=project-one");
    assert.equal((calls[1]?.body as DataConnectionConnectorAgentHeartbeatRequest).leaseId, "lease-1");
  });

  it("lists cursor-bounded agent pages and normalizes control-plane URLs", async () => {
    const calls: string[] = [];
    const client = createConnectorAgentPlatformClient({
      platformBaseUrl: "https://platform.example.com",
      fetchImpl: async (url) => {
        calls.push(String(url));
        return jsonResponse({
    ok: true,
    kind: "data_connection_connector_agents",
    generatedAt: "2026-06-13T00:00:00.000Z",
    items: [],
    page: { limit: 25, nextCursor: { agentId: "agent-25" } }
});
      }
    });

    const response = await client.listAgents({ limit: 25, cursor: { agentId: "agent-00" } });

    assert.equal(response.kind, "data_connection_connector_agents");
    assert.equal(response.page.nextCursor?.agentId, "agent-25");
    assert.equal(calls[0], "https://platform.example.com/api/v1/data-connection/agents?limit=25&cursor=agent-00");
    assert.equal(connectorAgentPlatformUrl(
      { platformBaseUrl: "https://platform.example.com/", projectId: "project-one" },
      "/api/v1/data-connection/agents"
    ), "https://platform.example.com/api/v1/data-connection/agents?projectId=project-one");
  });

  it("returns typed failures when the platform is unreachable", async () => {
    const client = createConnectorAgentPlatformClient({
      platformBaseUrl: "https://platform.example.com",
      fetchImpl: async () => {
        throw new Error("offline");
      }
    });

    const response = await client.registerAgent(registrationRequest());

    assert.equal(response.ok, false);
    assert.equal(response.diagnostics[0]?.code, "connector.agent.platform.request_failed");
  });

  it("aborts stalled control-plane response bodies at the configured deadline", async () => {
    let aborted = false;
    const client = createConnectorAgentPlatformClient({
      platformBaseUrl: "https://platform.example.com",
      timeoutMs: 5,
      fetchImpl: async (_input, init) => new Response(new ReadableStream<Uint8Array>({
        start(controller) {
          init?.signal?.addEventListener("abort", () => {
            aborted = true;
            controller.error(new DOMException("aborted", "AbortError"));
          }, { once: true });
        }
      }))
    });

    const response = await client.listAgents();

    assert.equal(aborted, true);
    assert.equal(response.ok, false);
    assert.equal(response.items[0]?.diagnostics[0]?.code, "connector.agent.platform.request_failed");
  });
});

function registrationRequest(): DataConnectionConnectorAgentRegistrationRequest {
  return {
    kind: "data_connection_connector_agent_registration_request",
    agentId: "agent-1",
    displayName: "CATIA workstation",
    topologyMode: "reverse_tunnel",
    reachability: "agent_calls_platform",
    tunnelId: "tunnel-1",
    connectorManifests: [],
    capabilities: [],
    generatedAt: "2026-06-13T00:00:00.000Z"
  };
}

function heartbeatRequest(): DataConnectionConnectorAgentHeartbeatRequest {
  return {
    kind: "data_connection_connector_agent_heartbeat_request",
    agentId: "agent-1",
    leaseId: "lease-1",
    generatedAt: "2026-06-13T00:01:00.000Z",
    status: "ready",
    connectorIds: ["dassault.3dexperience"],
    diagnostics: []
  };
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" }
  });
}
