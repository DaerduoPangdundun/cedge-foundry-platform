import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  PlatformAgentSessionFilesResponse,
  PlatformAgentSessionProjectFilesImportRequest
} from "#shared/agents";
import type { PlatformAgentStudioService } from "../platform/agents/platform_agent_contract.js";
import {
  PLATFORM_PERMISSION_AGENT_RUN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import type {
  PlatformProjectRecord,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { handleAgentSessionRoutes } from "./agent_session_routes.js";

const PROJECT_ID = "project-one";
const RESOURCE_ID = "resource-one";
const AGENT_ID = "agent-one";
const SESSION_ID = "session-one";

describe("agent session project file routes", () => {
  it("imports project files into the authenticated temporary session scope", async () => {
    let observedRequest: PlatformAgentSessionProjectFilesImportRequest | undefined;
    const service = {
      importSessionProjectFiles: async (
        agentId: string,
        sessionId: string,
        request: PlatformAgentSessionProjectFilesImportRequest
      ): Promise<PlatformAgentSessionFilesResponse> => {
        assert.equal(agentId, AGENT_ID);
        assert.equal(sessionId, SESSION_ID);
        observedRequest = request;
        return sessionFilesResponse();
      }
    } as PlatformAgentStudioService;

    await withSessionRoute(service, async (baseUrl) => {
      const response = await fetch(
        `${baseUrl}/api/agents/${AGENT_ID}/sessions/${SESSION_ID}/project-files`
        + `?projectId=${PROJECT_ID}&resourceId=${RESOURCE_ID}&resourceType=runtime-agent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            files: [{ resourceId: "source-resource", fileId: "source-file" }]
          })
        }
      );

      assert.equal(response.status, 202);
      assert.equal((await response.json() as { kind: string }).kind, "agent_session_files");
    });

    assert.equal(observedRequest?.actor, "session-user");
    assert.equal(observedRequest?.organizationId, "test-org");
    assert.equal(observedRequest?.spaceId, "test-space");
    assert.equal(observedRequest?.projectId, PROJECT_ID);
    assert.equal(observedRequest?.resourceId, RESOURCE_ID);
    assert.equal(observedRequest?.resourceType, "runtime-agent");
    assert.deepEqual(observedRequest?.files, [{ resourceId: "source-resource", fileId: "source-file" }]);
  });
});

async function withSessionRoute(
  agents: PlatformAgentStudioService,
  run: (baseUrl: string) => Promise<void>
): Promise<void> {
  const server = createServer((request, response) => {
    void handleAgentSessionRoutes(
      request,
      response,
      new URL(request.url ?? "/", "http://127.0.0.1"),
      {
        agents,
        auth: authService(),
        projects: projectService()
      }
    ).then((handled) => {
      if (!handled) {
        response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "not found" }));
      }
    }).catch((error: unknown) => {
      response.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
    });
  });

  try {
    await listen(server);
    const { port } = server.address() as AddressInfo;
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await close(server);
  }
}

function authService(): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user: {
        userId: "session-user",
        username: "session-user",
        displayName: "Session User",
        organizationId: "test-org",
        defaultSpaceId: "test-space",
        status: "active",
        roles: [],
        groups: [],
        permissions: [],
        createdAt: "2026-07-29T00:00:00.000Z",
        updatedAt: "2026-07-29T00:00:00.000Z"
      },
      auth: {
        ok: true,
        kind: "platform_auth_status",
        mode: "required",
        configured: true,
        bootstrapRequired: false,
        loginRequired: true,
        devAdminBypass: false,
        passwordPolicy: { minLength: 6 },
        sessions: { ttlSeconds: 28_800, cookieName: "platform_identity_session" }
      },
      principal: {
        id: "session-user",
        displayName: "Session User",
        roles: [],
        groups: [],
        permissions: [PLATFORM_PERMISSION_AGENT_RUN],
        source: "verified_session"
      },
      session: {
        sessionId: "session-project-files",
        userId: "session-user",
        organizationId: "test-org",
        spaceId: "test-space",
        issuedAt: "2026-07-29T00:00:00.000Z",
        expiresAt: "2026-07-29T01:00:00.000Z",
        lastSeenAt: "2026-07-29T00:00:00.000Z",
        credentialSource: "cookie",
        authenticationMethods: ["password", "totp"],
        assurance: "multi_factor"
      }
    })
  } as unknown as PlatformAuthService;
}

function projectService(): PlatformProjectService {
  const project: PlatformProjectRecord = {
    projectId: PROJECT_ID,
    name: "Project One",
    portfolio: "Tests",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-07-29T00:00:00.000Z",
    createdBy: "session-user",
    updatedAt: "2026-07-29T00:00:00.000Z",
    updatedBy: "session-user",
    tags: [],
    members: [{
      principalId: "session-user",
      role: "owner",
      addedAt: "2026-07-29T00:00:00.000Z",
      addedBy: "session-user"
    }]
  };
  const resource: PlatformProjectResourceRecord = {
    projectId: PROJECT_ID,
    resourceId: RESOURCE_ID,
    name: "Agent One",
    kind: "workspace",
    resourceType: "runtime-agent",
    status: "active",
    icon: "bot",
    createdAt: "2026-07-29T00:00:00.000Z",
    createdBy: "session-user",
    updatedAt: "2026-07-29T00:00:00.000Z",
    updatedBy: "session-user",
    tags: []
  };
  return {
    getProject: async () => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-07-29T00:00:00.000Z",
      project
    }),
    getResource: async () => ({
      ok: true,
      kind: "platform_project_resource",
      generatedAt: "2026-07-29T00:00:00.000Z",
      resource
    })
  } as unknown as PlatformProjectService;
}

function sessionFilesResponse(): PlatformAgentSessionFilesResponse {
  const scope = {
    projectId: PROJECT_ID,
    resourceId: RESOURCE_ID,
    resourceType: "runtime-agent" as const,
    projectBinding: {
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: "runtime-agent" as const
    }
  };
  return {
    ok: true,
    kind: "agent_session_files",
    generatedAt: "2026-07-29T00:00:00.000Z",
    agentId: AGENT_ID,
    sessionId: SESSION_ID,
    ...scope,
    session: {
      sessionId: SESSION_ID,
      agentId: AGENT_ID,
      status: "active",
      createdAt: "2026-07-29T00:00:00.000Z",
      updatedAt: "2026-07-29T00:00:00.000Z",
      createdBy: "session-user",
      updatedBy: "session-user",
      lastHeartbeatAt: "2026-07-29T00:00:00.000Z",
      expiresAt: "2026-07-29T01:00:00.000Z",
      ttlSeconds: 3_600,
      organizationId: "test-org",
      spaceId: "test-space",
      datasetId: `agent-session:${SESSION_ID}`,
      knowledgeResourceId: `session-knowledge:${SESSION_ID}`,
      knowledgeResourceType: "runtime-agent-session",
      indexId: `session-index:${SESSION_ID}`,
      vectorIsolation: "collection",
      ...scope
    },
    files: [],
    total: 0,
    queued: 0,
    skipped: 0,
    job: {
      jobId: "session-ingest-job",
      datasetId: `agent-session:${SESSION_ID}`,
      status: "queued",
      requestedDocuments: 1,
      createdAt: "2026-07-29T00:00:00.000Z",
      updatedAt: "2026-07-29T00:00:00.000Z"
    }
  };
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}
