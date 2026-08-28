import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type { AskResponse } from "#shared";
import type { PlatformAssistantService } from "../core/runtime/platform_runtime_services.js";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectRecord,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { handleAssistantRoutes } from "./assistant.js";

type JsonObject = Record<string, unknown>;

describe("assistant routes", () => {
  it("requires verified session and project scope before answering platform assistant requests", async () => {
    let answerCalls = 0;
    let capturedOptions: unknown;

    await withAssistantApi(async ({ request }) => {
      const response = await request("/api/ask", {
        method: "POST",
        body: { question: "What can I do here?" }
      });

      assert.equal(response.status, 401);
      assert.equal(response.body.error, "authentication required");
      assert.equal(answerCalls, 0);
    }, {
      assistant: assistantService(() => {
        answerCalls += 1;
      })
    });

    await withAssistantApi(async ({ request }) => {
      const response = await request("/api/ask", {
        method: "POST",
        body: { question: "What can I do here?" }
      });

      assert.equal(response.status, 400);
      assert.equal(response.body.error, "assistant access requires projectId");
      assert.equal(answerCalls, 0);
    }, {
      auth: authService("assistant-user"),
      projects: projectService("assistant-user"),
      assistant: assistantService(() => {
        answerCalls += 1;
      })
    });

    await withAssistantApi(async ({ request }) => {
      const response = await request("/api/ask?projectId=project-one", {
        method: "POST",
        body: { question: "What can I do here?" }
      });

      assert.equal(response.status, 200);
      assert.equal(response.body.ok, true);
      assert.equal(answerCalls, 1);
      const scope = (capturedOptions as { scope?: JsonObject }).scope;
      assert.equal(scope?.projectId, "project-one");
      assert.equal(scope?.actor, "assistant-user");
    }, {
      auth: authService("assistant-user"),
      projects: projectService("assistant-user"),
      assistant: assistantService((options) => {
        capturedOptions = options;
        answerCalls += 1;
      })
    });
  });
});

async function withAssistantApi(
  run: (context: { request: (path: string, options?: { method?: string; body?: unknown }) => Promise<{ status: number; body: JsonObject }> }) => Promise<void>,
  context: {
    assistant?: PlatformAssistantService;
    auth?: PlatformAuthService;
    projects?: PlatformProjectService;
  } = {}
): Promise<void> {
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleAssistantRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        {
          assistant: context.assistant ?? assistantService(),
          projects: context.projects,
          auth: context.auth
        }
      );
      if (!handled) {
        response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "not found" }));
      }
    })().catch((error: unknown) => {
      response.writeHead(routeErrorStatus(error), { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify(routeErrorBody(error)));
    });
  });

  try {
    await listen(server);
    const { port } = server.address() as AddressInfo;
    await run({
      request: async (path, options = {}) => {
        const hasBody = options.body !== undefined;
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: options.method ?? "GET",
          headers: hasBody ? { "Content-Type": "application/json" } : undefined,
          body: hasBody ? JSON.stringify(options.body) : undefined
        });
        return { status: response.status, body: await response.json() as JsonObject };
      }
    });
  } finally {
    await close(server);
  }
}

function assistantService(onAnswer: (options: unknown) => void = () => undefined): PlatformAssistantService {
  return {
    answer: async (_question, options): Promise<AskResponse> => {
      onAnswer(options);
      return {
        ok: true,
        answer: "Authenticated answer",
        citations: [],
        toolCalls: []
      } as unknown as AskResponse;
    }
  };
}

function authService(userId: string): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user: {
        userId,
        username: userId,
        displayName: userId,
        organizationId: "platform",
        defaultSpaceId: "platform-default",
        status: "active",
        roles: [],
        groups: [],
        permissions: [],
        createdAt: "2026-06-06T00:00:00.000Z",
        updatedAt: "2026-06-06T00:00:00.000Z"
      },
      principal: {
        id: userId,
        displayName: userId,
        roles: [],
        groups: [],
        permissions: [],
        source: "verified_session"
      },
      session: {
        sessionId: `session-${userId}`,
        userId,
        organizationId: "platform",
        spaceId: "platform-default",
        issuedAt: "2026-06-06T00:00:00.000Z",
        expiresAt: "2026-06-06T01:00:00.000Z",
        lastSeenAt: "2026-06-06T00:00:00.000Z",
        credentialSource: "cookie",
        authenticationMethods: ["password", "totp"],
        assurance: "multi_factor"
      }
    })
  } as unknown as PlatformAuthService;
}

function projectService(memberUserId: string): PlatformProjectService {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    listProjects: unused,
    getProject: async (projectId: string, options: PlatformProjectAccessOptions = {}) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-06-06T00:00:00.000Z",
      project: options.actor === memberUserId || options.unrestricted ? projectRecord(projectId, memberUserId) : null
    }),
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: unused,
    createResource: unused,
    updateResource: unused,
    archiveResource: unused,
    listResourceFiles: unused,
    readResourceFile: unused
  } as unknown as PlatformProjectService;
}

function projectRecord(projectId: string, memberUserId: string): PlatformProjectRecord {
  return {
    projectId,
    name: "Project One",
    portfolio: "Tests",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-06-06T00:00:00.000Z",
    createdBy: memberUserId,
    updatedAt: "2026-06-06T00:00:00.000Z",
    updatedBy: memberUserId,
    tags: [],
    members: [{
      principalId: memberUserId,
      role: "owner",
      addedAt: "2026-06-06T00:00:00.000Z",
      addedBy: memberUserId
    }]
  };
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
