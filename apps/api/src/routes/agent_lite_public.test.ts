import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  PlatformAgentPublishedAppSummary,
  PlatformAgentRunRequest,
  PlatformAgentRunResponse,
  PlatformAgentSessionCreateRequest,
  PlatformAgentSessionFileUploadRequest,
  PlatformAgentSessionFilesResponse,
  PlatformAgentSessionResponse
} from "#shared/agents";
import type {
  PlatformAgentProjectResourceFilters,
  PlatformAgentStudioService
} from "../platform/agents/platform_agent_contract.js";
import type { PlatformRateLimitService } from "../core/limits/platform_rate_limit.js";
import {
  isPlatformAgentLitePublicRequest,
  platformAgentLiteAccessToken
} from "../platform/agents/platform_agent_lite_public_access.js";
import { handlePublicAgentLiteRoutes } from "./agent_lite_public.js";

const tenantScope = { organizationId: "org-one", spaceId: "space-one" };
const scopeQuery = "projectId=project-one&resourceId=resource-one&resourceType=runtime-agent&organizationId=org-one&spaceId=space-one";

describe("public Agent Lite routes", () => {
  it("requires a valid signed link and returns only Lite metadata", async () => {
    const app = publishedApp();
    const observedFilters: Array<PlatformAgentProjectResourceFilters | undefined> = [];
    const service = agentService(app, undefined, (filters) => observedFilters.push(filters));
    const token = platformAgentLiteAccessToken(app, tenantScope);

    await withPublicAgentLiteApi(service, async (request) => {
      const missing = await request(`/api/public/agent-lite/agent-one/app?${scopeQuery}`);
      assert.equal(missing.status, 404);

      const invalid = await request(`/api/public/agent-lite/agent-one/app?${scopeQuery}`, {
        headers: { "X-Agent-Lite-Access-Token": `${token}invalid` }
      });
      assert.equal(invalid.status, 404);

      const valid = await request(`/api/public/agent-lite/agent-one/app?${scopeQuery}`, {
        headers: { "X-Agent-Lite-Access-Token": token }
      });
      assert.equal(valid.status, 200);
      assert.equal(valid.body.kind, "agent_lite_app");
      assert.equal((valid.body.app as Record<string, unknown>).title, "Agent One");
      assert.equal("model" in (valid.body.app as Record<string, unknown>), false);
      assert.equal("name" in (valid.body.app as Record<string, unknown>), false);
      assert.equal("toolNames" in (valid.body.app as Record<string, unknown>), false);
      assert.equal("links" in (valid.body.app as Record<string, unknown>), false);
    });
    assert.equal(observedFilters.length, 3);
    assert.equal(observedFilters[0]?.actor, "platform-agent-lite-public-link");
    assert.equal(observedFilters[0]?.unrestricted, true);
    assert.deepEqual(observedFilters[0]?.elevation, {
      kind: "service",
      serviceId: "platform-agent-lite-public-link",
      reason: "verify governed Agent Lite public link",
      scope: {
        kind: "resource",
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      }
    });
  });

  it("derives isolated owners from per-tab visitor capabilities", async () => {
    const app = publishedApp();
    const actors: string[] = [];
    const markers: boolean[] = [];
    const createRequests: PlatformAgentSessionCreateRequest[] = [];
    const service = agentService(app, (request) => {
      actors.push(request.actor ?? "");
      markers.push(isPlatformAgentLitePublicRequest(request));
      createRequests.push(request);
    });
    const token = platformAgentLiteAccessToken(app, tenantScope);

    await withPublicAgentLiteApi(service, async (request) => {
      for (const visitorToken of ["a".repeat(64), "b".repeat(64)]) {
        const response = await request(`/api/public/agent-lite/agent-one/sessions?${scopeQuery}`, {
          method: "POST",
          headers: {
            "X-Agent-Lite-Access-Token": token,
            "X-Agent-Lite-Visitor-Token": visitorToken
          },
          body: {
            ttlSeconds: 99_999
          }
        });
        assert.equal(response.status, 201);
        assert.equal(response.body.kind, "agent_lite_session");
        const session = response.body.session as Record<string, unknown>;
        assert.equal(session.status, "active");
        assert.equal("projectId" in session, false);
        assert.equal("datasetId" in session, false);
        assert.equal("createdBy" in session, false);
      }
    });

    assert.equal(markers.every(Boolean), true);
    assert.equal(actors.length, 2);
    assert.match(actors[0] ?? "", /^agent-lite-public:/);
    assert.notEqual(actors[0], actors[1]);
    assert.equal(createRequests.every((request) => request.ttlSeconds === 7200), true);
    assert.equal(createRequests.every((request) => request.projectId === "project-one"), true);
    assert.equal(createRequests.every((request) => request.organizationId === "org-one"), true);
    assert.equal(createRequests.every((request) => request.spaceId === "space-one"), true);
    assert.equal(createRequests.every((request) => request.metadata?.accessMode === "anonymous_link"), true);
  });

  it("allowlists anonymous upload input and strips file-store metadata from responses", async () => {
    const app = publishedApp();
    const token = platformAgentLiteAccessToken(app, tenantScope);
    let uploadRequest: PlatformAgentSessionFileUploadRequest | undefined;
    const service = {
      ...agentService(app),
      uploadSessionFiles: async (
        _agentId: string,
        sessionId: string,
        request: PlatformAgentSessionFileUploadRequest
      ): Promise<PlatformAgentSessionFilesResponse> => {
        uploadRequest = request;
        const timestamp = "2026-07-10T00:00:00.000Z";
        const scope = app.projectBinding;
        return {
          ok: true,
          kind: "agent_session_files",
          generatedAt: timestamp,
          agentId: app.agentId,
          sessionId,
          ...scope,
          projectBinding: scope,
          session: sessionResponse(request.actor ?? "anonymous").session,
          files: [{
            sessionId,
            agentId: app.agentId,
            fileId: "file-one",
            fileName: "invoice.txt",
            mimeType: "text/plain",
            sizeBytes: 7,
            sha256: "private-hash",
            status: "queued",
            createdAt: timestamp,
            updatedAt: timestamp,
            createdBy: request.actor ?? "anonymous",
            updatedBy: request.actor ?? "anonymous",
            ...scope,
            projectBinding: scope,
            datasetId: "private-dataset",
            documentId: "private-document",
            ingestJobId: "job-one",
            metadata: { private: true }
          }],
          total: 1,
          queued: 1,
          skipped: 0
        };
      }
    } as PlatformAgentStudioService;

    await withPublicAgentLiteApi(service, async (request) => {
      const response = await request(
        `/api/public/agent-lite/agent-one/sessions/session-one/files?${scopeQuery}`,
        {
          method: "POST",
          headers: {
            "X-Agent-Lite-Access-Token": token,
            "X-Agent-Lite-Visitor-Token": "a".repeat(64)
          },
          body: {
            files: [{
              fileName: "invoice.txt",
              mimeType: "text/plain",
              text: "invoice"
            }]
          }
        }
      );
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "agent_lite_session_files");
      const file = (response.body.files as Array<Record<string, unknown>>)[0] ?? {};
      assert.equal(file.fileName, "invoice.txt");
      assert.equal("sha256" in file, false);
      assert.equal("datasetId" in file, false);
      assert.equal("createdBy" in file, false);
      assert.equal("metadata" in file, false);
    });

    assert.deepEqual(uploadRequest?.files, [{
      fileName: "invoice.txt",
      mimeType: "text/plain",
      text: "invoice"
    }]);
    assert.equal("chunkChars" in (uploadRequest ?? {}), false);
    assert.equal("embed" in (uploadRequest ?? {}), false);
  });

  it("publishes only generic progress and the final answer on the anonymous stream", async () => {
    const app = publishedApp();
    const token = platformAgentLiteAccessToken(app, tenantScope);
    const base = agentService(app);
    let credentialActor: PlatformAgentRunRequest["credentialActor"];
    const service = {
      ...base,
      runSession: async (
        _agentId: string,
        _sessionId: string,
        runRequest: PlatformAgentRunRequest,
        _context: unknown,
        hooks: { runtime?: { progress?: (event: Record<string, unknown>) => Promise<void> } }
      ) => {
        credentialActor = runRequest.credentialActor;
        await hooks.runtime?.progress?.({
          phase: "tool_call",
          status: "running",
          message: "Calling private.tool with project-one",
          toolName: "private.tool",
          metadata: { projectId: "project-one", diagnostic: "sensitive diagnostic" }
        });
        return {
          ok: true,
          kind: "agent_run",
          generatedAt: "2026-07-10T00:00:02.000Z",
          runId: "run-one",
          agentId: "agent-one",
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          projectBinding: app.projectBinding,
          status: "completed",
          input: "hello",
          answer: "Public answer",
          toolCalls: [{ name: "private.tool" }],
          trace: [{ title: "sensitive diagnostic" }]
        } as unknown as PlatformAgentRunResponse;
      }
    } as PlatformAgentStudioService;

    await withPublicAgentLiteApi(service, async (request) => {
      const response = await request(
        `/api/public/agent-lite/agent-one/sessions/session-one/runs/stream?${scopeQuery}`,
        {
          method: "POST",
          headers: {
            "X-Agent-Lite-Access-Token": token,
            "X-Agent-Lite-Visitor-Token": "a".repeat(64)
          },
          body: { input: "hello" }
        }
      );
      assert.equal(response.status, 200);
      assert.match(response.text, /Using an approved capability/);
      assert.match(response.text, /"kind":"agent_lite_run"/);
      assert.match(response.text, /Public answer/);
      assert.doesNotMatch(response.text, /private\.tool/);
      assert.doesNotMatch(response.text, /project-one/);
      assert.doesNotMatch(response.text, /sensitive diagnostic/);
    });
    assert.deepEqual(credentialActor, {
      userId: "publisher",
      organizationId: "org-one",
      spaceId: "space-one"
    });
  });

  it("rate limits anonymous model execution before invoking the Agent runtime", async () => {
    const app = publishedApp();
    const token = platformAgentLiteAccessToken(app, tenantScope);
    let runCalled = false;
    const rateLimitKeys: string[] = [];
    const service = {
      ...agentService(app),
      runSession: async () => {
        runCalled = true;
        throw new Error("must not run");
      }
    } as PlatformAgentStudioService;
    const rateLimits: PlatformRateLimitService = {
      consume: async (key, options) => {
        rateLimitKeys.push(key);
        return ({
        allowed: false,
        count: options.limit + 1,
        limit: options.limit,
        retryAfterSeconds: 37,
        windowSeconds: options.windowSeconds
        });
      },
      reset: async () => undefined
    };

    await withPublicAgentLiteApi(service, async (request) => {
      const response = await request(
        `/api/public/agent-lite/agent-one/sessions/session-one/runs/stream?${scopeQuery}`,
        {
          method: "POST",
          headers: {
            "X-Agent-Lite-Access-Token": token,
            "X-Agent-Lite-Visitor-Token": "c".repeat(64)
          },
          body: { input: "hello" }
        }
      );
      assert.equal(response.status, 429);
      assert.equal(response.body.error, "Agent Lite is busy. Please try again shortly.");
    }, { rateLimits });
    assert.equal(runCalled, false);
    assert.equal(
      rateLimitKeys[0],
      "agent-lite:run:publication:org-one:space-one:project-one:resource-one:agent-one:2026-07-10T00:00:00.000Z"
    );
    assert.match(
      rateLimitKeys[1] ?? "",
      /^agent-lite:run:visitor:org-one:space-one:project-one:resource-one:agent-one:2026-07-10T00:00:00\.000Z:/
    );
  });
});

function agentService(
  app: PlatformAgentPublishedAppSummary,
  onCreate?: (request: PlatformAgentSessionCreateRequest) => void,
  onGetPublishedApp?: (filters?: PlatformAgentProjectResourceFilters) => void
): PlatformAgentStudioService {
  return {
    getPublishedApp: async (_agentId: string, filters?: PlatformAgentProjectResourceFilters) => {
      onGetPublishedApp?.(filters);
      return {
        ok: true,
        kind: "agent_published_app",
        generatedAt: app.publishedAt,
        app
      };
    },
    createSession: async (_agentId: string, request: PlatformAgentSessionCreateRequest) => {
      onCreate?.(request);
      return sessionResponse(request.actor ?? "anonymous");
    }
  } as unknown as PlatformAgentStudioService;
}

function sessionResponse(actor: string): PlatformAgentSessionResponse {
  const timestamp = "2026-07-10T00:00:00.000Z";
  const projectBinding = {
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent" as const
  };
  return {
    ok: true,
    kind: "agent_session",
    generatedAt: timestamp,
    agentId: "agent-one",
    ...projectBinding,
    projectBinding,
    session: {
      sessionId: "session-one",
      agentId: "agent-one",
      status: "active",
      ...projectBinding,
      projectBinding,
      createdAt: timestamp,
      updatedAt: timestamp,
      createdBy: actor,
      updatedBy: actor,
      lastHeartbeatAt: timestamp,
      expiresAt: "2026-07-10T01:00:00.000Z",
      ttlSeconds: 3600,
      datasetId: "agent-session:session-one",
      knowledgeResourceId: "agent-session:agent-one:session-one",
      knowledgeResourceType: "runtime-agent-session",
      indexId: "platform_long_turn_memory",
      vectorIsolation: "dataset"
    }
  };
}

function publishedApp(): PlatformAgentPublishedAppSummary {
  return {
    appId: "agent:agent-one",
    agentId: "agent-one",
    name: "Agent One",
    title: "Agent One",
    description: "Public test agent",
    agentType: "standard",
    status: "published",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent",
    projectBinding: { projectId: "project-one", resourceId: "resource-one", resourceType: "runtime-agent" },
    locationPath: "/Foundry Platform/Agents",
    model: "runtime-default",
    version: 3,
    updatedAt: "2026-07-10T00:00:00.000Z",
    updatedBy: "publisher",
    publishedAt: "2026-07-10T00:00:00.000Z",
    publishedBy: "publisher",
    objectTypeIds: [],
    savedObjectSetIds: [],
    toolNames: ["private.tool"],
    references: { ontologyObjectTypes: [], savedObjectSets: [], tools: ["private.tool"] },
    assetReferences: [],
    counts: { variables: 0, objectSetVariables: 0, savedObjectSets: 0, tools: 1 },
    links: { draft: "/draft", lite: "/lite", publish: "/publish", testRun: "/test-run" }
  };
}

async function withPublicAgentLiteApi(
  agents: PlatformAgentStudioService,
  run: (request: (
    path: string,
    init?: { method?: string; headers?: Record<string, string>; body?: Record<string, unknown> }
  ) => Promise<{ status: number; body: Record<string, unknown>; text: string }>) => Promise<void>,
  options: { rateLimits?: PlatformRateLimitService } = {}
): Promise<void> {
  const server = createServer((request, response) => {
    void handlePublicAgentLiteRoutes(
      request,
      response,
      new URL(request.url ?? "/", "http://127.0.0.1"),
      { agents, ...options }
    );
  });
  try {
    await listen(server);
    const { port } = server.address() as AddressInfo;
    await run(async (path, init = {}) => {
      const response = await fetch(`http://127.0.0.1:${port}${path}`, {
        method: init.method ?? "GET",
        headers: {
          ...(init.body ? { "Content-Type": "application/json" } : {}),
          ...(init.headers ?? {})
        },
        ...(init.body ? { body: JSON.stringify(init.body) } : {})
      });
      const text = await response.text();
      let body: Record<string, unknown> = {};
      try {
        body = JSON.parse(text) as Record<string, unknown>;
      } catch {
        // Streaming responses are asserted from their SSE text.
      }
      return { status: response.status, body, text };
    });
  } finally {
    await close(server);
  }
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
