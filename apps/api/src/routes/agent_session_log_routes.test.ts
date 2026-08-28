import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type { PlatformAgentSessionLogEvent } from "#shared/agents";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import type { PlatformAgentStudioService } from "../platform/agents/platform_agent_contract.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import { PLATFORM_PERMISSION_AGENT_SESSION_LOG_EXPORT } from "../platform/identity/platform_auth.js";
import { handleAgentSessionLogRoutes } from "./agent_session_log_routes.js";

describe("agent session log routes", () => {
  it("exports only project-scoped events and supports NDJSON", async () => {
    const observed: Array<Record<string, unknown>> = [];
    const event = sessionEvent();
    const context = routeContext([PLATFORM_PERMISSION_AGENT_SESSION_LOG_EXPORT], async (_agentId, _limit, filters, options) => {
      observed.push({ filters, options });
      return [event];
    });
    await withServer(context, async (request) => {
      const json = await request("/api/agents/agent-one/session-logs?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent&sessionRid=ri.aip-agents..session.one");
      assert.equal(json.status, 200);
      const body = JSON.parse(json.body) as { kind: string; total: number; events: PlatformAgentSessionLogEvent[] };
      assert.equal(body.kind, "agent_session_log_export");
      assert.equal(body.total, 1);
      assert.equal(body.events[0]?.content.payload.session_rid, "ri.aip-agents..session.one");
      assert.equal((observed[0]?.filters as { projectId?: string }).projectId, "project-one");
      assert.equal((observed[0]?.options as { sessionRid?: string }).sessionRid, "ri.aip-agents..session.one");

      const ndjson = await request("/api/agents/agent-one/session-logs?format=ndjson&projectId=project-one&resourceId=resource-one&resourceType=runtime-agent");
      assert.equal(ndjson.status, 200);
      assert.match(ndjson.headers.get("content-type") ?? "", /application\/x-ndjson/);
      assert.match(ndjson.headers.get("content-disposition") ?? "", /agent-one-session-logs\.ndjson/);
      assert.equal(JSON.parse(ndjson.body).content.event_name, "final_response");
    });
  });

  it("fails closed without the dedicated export permission", async () => {
    await withServer(routeContext([]), async (request) => {
      const response = await request("/api/agents/agent-one/session-logs?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent");
      assert.equal(response.status, 403);
      assert.match(response.body, /dedicated export permission/);
    });
  });

  it("reads and updates a project-scoped destination only with the organization configuration permission", async () => {
    const stream = {
      streamId: "stream-one",
      projectId: "project-one",
      resourceId: "stream-resource-one",
      name: "Agent logs",
      status: "running",
      schema: [
        { name: "time", type: "timestamp", nullable: false },
        { name: "uid", type: "string", nullable: false },
        { name: "traceId", type: "string", nullable: false },
        { name: "owning_rid", type: "string", nullable: false },
        { name: "session_rid", type: "string", nullable: false },
        { name: "event_name", type: "string", nullable: false },
        { name: "payload", type: "json", nullable: false }
      ]
    };
    let savedMetadata: Record<string, unknown> | undefined;
    const context = routeContext([
      PLATFORM_PERMISSION_AGENT_SESSION_LOG_EXPORT,
      "agent.session-logs.configure"
    ], async () => [], {
      listProjectStreams: async () => [stream],
      updateResource: async (_projectId: string, _resourceId: string, request: { metadata?: Record<string, unknown> }) => {
        savedMetadata = request.metadata;
        return {
          ok: true,
          kind: "platform_project_resource",
          generatedAt: "2026-08-01T00:00:00.000Z",
          resource: { projectId: "project-one", resourceId: "resource-one", resourceType: "runtime-agent", status: "active", updatedAt: "2026-08-01T00:00:01.000Z", metadata: request.metadata }
        };
      }
    });
    await withServer(context, async (request) => {
      const read = await request("/api/agents/agent-one/session-logs/config?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent");
      assert.equal(read.status, 200);
      const readBody = JSON.parse(read.body) as { availableDestinations: Array<{ streamId: string }>; capability: { officialStreamingDataset: boolean } };
      assert.equal(readBody.availableDestinations[0]?.streamId, "stream-one");
      assert.equal(readBody.capability.officialStreamingDataset, false);

      const updated = await request("/api/agents/agent-one/session-logs/config?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent", {
        method: "PUT",
        body: JSON.stringify({ enabled: true, destination: { streamId: "stream-one" }, redactUserIds: true })
      });
      assert.equal(updated.status, 200, updated.body);
      assert.equal((savedMetadata?.agentSessionLogging as { status?: string }).status, "configured");

      const unsupported = await request("/api/agents/agent-one/session-logs/config?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent", {
        method: "PUT",
        body: JSON.stringify({ enabled: true, schemaFormat: "otel_protobuf", destination: { streamId: "stream-one" } })
      });
      assert.equal(unsupported.status, 409);
    });
  });
});

function sessionEvent(): PlatformAgentSessionLogEvent {
  return {
    time: "2026-08-01T00:00:00.000Z",
    uid: "user-one",
    traceId: "run-one",
    owning_rid: "agent-resource-one",
    content: {
      event_name: "final_response",
      payload: {
        session_rid: "ri.aip-agents..session.one",
        response: { type: "chatbot_response", content: [{ text: { content: "done" } }] }
      }
    }
  };
}

function routeContext(
  permissions: string[],
  listSessionLogEvents: PlatformAgentStudioService["listSessionLogEvents"] = async () => [],
  overrides: {
    listProjectStreams?: (...args: never[]) => Promise<unknown[]>;
    updateResource?: (...args: never[]) => Promise<unknown>;
  } = {}
) {
  return {
    auth: {
      currentSession: async () => ({
        ok: true,
        authenticated: true,
        user: {
          userId: "user-one",
          username: "user-one",
          displayName: "User One",
          organizationId: "test-org",
          defaultSpaceId: "test-space",
          status: "active",
          roles: [],
          groups: [],
          permissions: [],
          createdAt: "2026-08-01T00:00:00.000Z",
          updatedAt: "2026-08-01T00:00:00.000Z"
        },
        session: {
          organizationId: "test-org",
          spaceId: "test-space",
          assurance: "multi_factor"
        },
        principal: {
          id: "user-one",
          displayName: "User One",
          roles: [],
          groups: [],
          permissions,
          source: "verified_session"
        }
      })
    } as unknown as PlatformAuthService,
    projects: {
      getProject: async () => ({
        ok: true,
        kind: "platform_project",
        generatedAt: "2026-08-01T00:00:00.000Z",
        project: { projectId: "project-one", name: "Project One", role: "owner", status: "active", members: [{ principalId: "user-one", role: "owner" }] }
      }),
      getResource: async () => ({
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-08-01T00:00:00.000Z",
        resource: { projectId: "project-one", resourceId: "resource-one", resourceType: "runtime-agent", status: "active", updatedAt: "2026-08-01T00:00:00.000Z" }
      }),
      ...(overrides.updateResource ? { updateResource: overrides.updateResource } : {})
    } as unknown as PlatformProjectService,
    agents: { listSessionLogEvents } as unknown as PlatformAgentStudioService,
    ...(overrides.listProjectStreams ? {
      dataConnectionStreamKernel: { listProjectStreams: overrides.listProjectStreams } as never
    } : {})
  };
}

async function withServer(
  context: ReturnType<typeof routeContext>,
  run: (request: (path: string, options?: RequestInit) => Promise<{ status: number; headers: Headers; body: string }>) => Promise<void>
): Promise<void> {
  const server = createServer((request, response) => {
    void handleAgentSessionLogRoutes(request, response, new URL(request.url ?? "/", "http://127.0.0.1"), context).catch((error) => {
      response.writeHead(typeof error?.status === "number" ? error.status : 500, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const port = (server.address() as AddressInfo).port;
    await run(async (path, options) => {
      const response = await fetch(`http://127.0.0.1:${port}${path}`, options);
      return { status: response.status, headers: response.headers, body: await response.text() };
    });
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}
