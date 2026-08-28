import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import test from "node:test";
import { createEmptyNotepadDocumentContent } from "#shared/notepad";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { PlatformNotepadCollaborationSessionService } from "./platform_notepad_collaboration_runtime.js";
import { handlePlatformNotepadCollaborationRoutes } from "./platform_notepad_collaboration_routes.js";

test("Notepad collaboration session route issues a tenant-scoped write capability", async () => {
  const issued: unknown[] = [];
  const { server, url } = await startRouteServer({
    authorizeResource: async () => resourceResponse(),
    issueSession(request) {
      issued.push(request);
      return descriptor(request, "write");
    }
  });
  try {
    const response = await fetch(`${url}/api/projects/project-a/resources/document-a/notepad-collaboration-session`, {
      method: "POST"
    });
    assert.equal(response.status, 201);
    assert.equal((await response.json() as { access: string }).access, "write");
    assert.deepEqual(issued, [{
      principalId: "user-a",
      actorGroups: ["writers"],
      projectManage: false,
      room: {
        organizationId: "org-a",
        spaceId: "space-a",
        projectId: "project-a",
        documentId: "document-a"
      },
      access: "write"
    }]);
  } finally {
    await close(server);
  }
});

test("Notepad collaboration session route downgrades viewers to read-only", async () => {
  const { server, url } = await startRouteServer({
    authorizeResource: async () => {
      throw Object.assign(new Error("project resource update is forbidden"), { status: 403 });
    },
    issueSession(request) {
      return descriptor(request, request.access);
    }
  });
  try {
    const response = await fetch(`${url}/api/projects/project-a/resources/document-a/notepad-collaboration-session`, {
      method: "POST"
    });
    assert.equal(response.status, 201);
    assert.equal((await response.json() as { access: string }).access, "read");
  } finally {
    await close(server);
  }
});

async function startRouteServer(overrides: {
  authorizeResource: NonNullable<PlatformProjectService["authorizeResource"]>;
  issueSession: PlatformNotepadCollaborationSessionService["issueSession"];
}): Promise<{ server: Server; url: string }> {
  const projects = {
    getResource: async () => resourceResponse(),
    authorizeResource: overrides.authorizeResource
  } as unknown as PlatformProjectService;
  const auth = {
    currentSession: async () => ({
      authenticated: true,
      session: { organizationId: "org-a", spaceId: "space-a" },
      principal: { id: "user-a", source: "verified_session", groups: ["writers"] },
      user: {
        userId: "user-a",
        username: "user-a",
        displayName: "User A",
        organizationId: "org-a",
        defaultSpaceId: "space-a",
        roles: [],
        groups: ["writers"],
        permissions: []
      }
    })
  } as unknown as PlatformAuthService;
  const collaboration = { issueSession: overrides.issueSession };
  const server = createServer(async (request, response) => {
    try {
      const handled = await handlePlatformNotepadCollaborationRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        { projects, auth, collaboration }
      );
      if (!handled) {
        response.writeHead(404).end();
      }
    } catch (error) {
      response.writeHead((error as { status?: number }).status ?? 500, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: error instanceof Error ? error.message : "error" }));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("route test server did not start");
  return { server, url: `http://127.0.0.1:${address.port}` };
}

function resourceResponse() {
  return {
    ok: true as const,
    kind: "platform_project_resource" as const,
    generatedAt: "2026-07-11T10:00:00.000Z",
    resource: {
      resourceId: "document-a",
      projectId: "project-a",
      name: "Policy",
      kind: "file" as const,
      resourceType: "runtime-notepad",
      status: "active" as const,
      icon: "document",
      createdAt: "2026-07-11T10:00:00.000Z",
      createdBy: "user-a",
      updatedAt: "2026-07-11T10:00:00.000Z",
      updatedBy: "user-a",
      tags: ["notepad"],
      metadata: { content: createEmptyNotepadDocumentContent() }
    }
  };
}

function descriptor(
  request: Parameters<PlatformNotepadCollaborationSessionService["issueSession"]>[0],
  access: "read" | "write"
) {
  return {
    protocolVersion: 1 as const,
    room: request.room,
    roomName: "org-a/space-a/project-a/document-a",
    websocketPath: "/notepad-collaboration",
    accessToken: "token",
    access,
    expiresAt: "2026-07-11T10:05:00.000Z"
  };
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
