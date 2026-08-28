import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import test from "node:test";
import { createEmptyNotepadDocumentContent, NOTEPAD_EDITOR_SCHEMA_VERSION } from "#shared/notepad";
import type { NotepadAiProposal, NotepadAiRequest } from "#shared/notepad-ai";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { createMemoryPlatformPersistence } from "../core/persistence/platform_persistence_memory.js";
import { createPlatformNotepadAiAuditRepository } from "./audit/platform_notepad_ai_audit_repository.js";
import { createPlatformNotepadAiSessionRepository } from "./sessions/platform_notepad_ai_session_repository.js";
import { handlePlatformNotepadAiRoutes } from "./platform_notepad_ai_routes.js";

test("Notepad AI proposal route re-authorizes the document and keeps output review-only", async () => {
  const generated: NotepadAiRequest[] = [];
  const authorized: unknown[] = [];
  const { server, url, persistence } = await startRouteServer(generated, authorized);
  try {
    const response = await fetch(`${url}/api/projects/project-a/resources/document-a/notepad-ai/proposals`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request())
    });
    assert.equal(response.status, 201);
    const body = await response.json() as NotepadAiProposal;
    assert.equal(body.requiresReview, true);
    assert.equal(body.documentId, "document-a");
    assert.equal(generated.length, 1);
    assert.deepEqual(authorized, [{ projectId: "project-a", resourceId: "document-a", operation: "read", actor: "user-a" }]);
    const audit = await createPlatformNotepadAiAuditRepository(
      persistence,
      { namespace: "foundry-platform" },
      { organizationId: "org-a", spaceId: "space-a" }
    ).listDocumentAudit("project-a", "document-a");
    assert.equal(audit.proposals[0]?.proposal.proposalId, "proposal-a");
    assert.equal(audit.proposals[0]?.actorId, "user-a");
  } finally {
    await close(server);
  }
});

test("Notepad AI proposal route rejects a request that escapes the URL resource scope", async () => {
  const { server, url } = await startRouteServer([], []);
  try {
    const escaped = { ...request(), documentId: "other-document" };
    const response = await fetch(`${url}/api/projects/project-a/resources/document-a/notepad-ai/proposals`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(escaped)
    });
    assert.equal(response.status, 400);
  } finally {
    await close(server);
  }
});

test("Notepad AI proposal stream emits governed progress and persists before the result event", async () => {
  const generated: NotepadAiRequest[] = [];
  const { server, url, persistence } = await startRouteServer(generated, []);
  try {
    const response = await fetch(`${url}/api/projects/project-a/resources/document-a/notepad-ai/proposals/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request())
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") ?? "", /^text\/event-stream/u);
    const stream = await response.text();
    assert.match(stream, /event: progress\ndata: \{"phase":"context","status":"completed"/u);
    assert.match(stream, /event: progress\ndata: \{"phase":"model","status":"running"/u);
    assert.match(stream, /event: result\ndata: \{"kind":"foundry\.notepad\.ai\.proposal"/u);
    assert.ok(stream.indexOf("event: progress") < stream.indexOf("event: result"));
    const audit = await createPlatformNotepadAiAuditRepository(
      persistence,
      { namespace: "foundry-platform" },
      { organizationId: "org-a", spaceId: "space-a" }
    ).listDocumentAudit("project-a", "document-a");
    assert.equal(audit.proposals.length, 1);
  } finally {
    await close(server);
  }
});

test("Notepad AI session mode injects bounded conversation context and records proposal history", async () => {
  const contexts: string[] = [];
  const { server, url, persistence } = await startRouteServer([], [], contexts);
  const repository = createPlatformNotepadAiSessionRepository(
    persistence,
    { namespace: "foundry-platform" },
    { organizationId: "org-a", spaceId: "space-a" }
  );
  const session = await repository.create({
    projectId: "project-a",
    documentId: "document-a",
    title: "企业政策写作",
    actorId: "user-a"
  });
  try {
    const response = await fetch(`${url}/api/projects/project-a/resources/document-a/notepad-ai/proposals`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...request(), runMode: "session", sessionId: session.sessionId })
    });
    assert.equal(response.status, 201);
    assert.equal(contexts.length, 1);
    assert.match(contexts[0]!, /Draft a bilingual service commitment/u);
    const history = await repository.history(session.sessionId, "user-a");
    assert.deepEqual(history.messages.map((message) => message.role), ["user", "assistant"]);
    assert.equal(history.messages[1]?.proposalId, "proposal-a");
    assert.equal(history.messages[1]?.text, "Drafted one reviewable bilingual paragraph.");
  } finally {
    await close(server);
  }
});

async function startRouteServer(
  generated: NotepadAiRequest[],
  authorized: unknown[],
  conversationContexts: string[] = []
): Promise<{
  server: Server;
  url: string;
  persistence: ReturnType<typeof createMemoryPlatformPersistence>;
}> {
  const persistence = createMemoryPlatformPersistence();
  const projects = {
    authorizeResource: async (projectId: string, resourceId: string, operation: string, options: { actor?: string }) => {
      authorized.push({ projectId, resourceId, operation, actor: options.actor });
    },
    getResource: async () => resourceResponse()
  } as unknown as PlatformProjectService;
  const auth = {
    currentSession: async () => ({
      authenticated: true,
      session: { organizationId: "org-a", spaceId: "space-a" },
      principal: { id: "user-a", source: "verified_session", groups: ["writers"] },
      user: {
        userId: "user-a", username: "user-a", displayName: "User A",
        organizationId: "org-a", defaultSpaceId: "space-a", roles: [], groups: ["writers"], permissions: []
      }
    })
  } as unknown as PlatformAuthService;
  const server = createServer(async (incoming, outgoing) => {
    const handled = await handlePlatformNotepadAiRoutes(
      incoming,
      outgoing,
      new URL(incoming.url ?? "/", "http://127.0.0.1"),
      {
        appRoot: process.cwd(),
        auth,
        projects,
        persistence,
        storage: { namespace: "foundry-platform" },
        service: {
          generateProposal: async (value, hooks) => {
            generated.push(value);
            if (hooks?.conversationContext) conversationContexts.push(hooks.conversationContext);
            await hooks?.progress?.({
              phase: "context",
              status: "completed",
              message: "Context validated."
            });
            await hooks?.progress?.({
              phase: "model",
              status: "running",
              message: "Model running."
            });
            return proposal(value);
          }
        }
      }
    );
    if (!handled) outgoing.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("route test server did not start");
  return { server, url: `http://127.0.0.1:${address.port}`, persistence };
}

function request(): NotepadAiRequest {
  return {
    kind: "foundry.notepad.ai.request",
    protocolVersion: 1,
    requestId: "request-a",
    projectId: "project-a",
    documentId: "document-a",
    runMode: "quick",
    intent: "draft",
    instruction: "Draft a bilingual service commitment.",
    locale: "zh-CN",
    revision: {
      editorSchemaVersion: NOTEPAD_EDITOR_SCHEMA_VERSION,
      collaborationProtocolVersion: 1,
      yjsStateVector: "state-a",
      capturedAt: "2026-07-13T00:00:00.000Z"
    },
    selection: {
      yjsField: "default", sectionId: "root", from: 1, to: 1,
      nodeIds: ["paragraph-a"], selectedText: "", truncated: false
    },
    nearbyText: "客户服务 Customer service",
    allowedOperations: ["insertBlocks"],
    allowPlatformTools: false,
    maxProposalOperations: 8
  };
}

function proposal(value: NotepadAiRequest): NotepadAiProposal {
  return {
    kind: "foundry.notepad.ai.proposal",
    protocolVersion: 1,
    proposalId: "proposal-a",
    requestId: value.requestId,
    projectId: value.projectId,
    documentId: value.documentId,
    createdAt: "2026-07-13T00:00:01.000Z",
    summary: "Drafted one reviewable bilingual paragraph.",
    baseRevision: value.revision,
    operations: [], evidence: [], warnings: [], requiresReview: true
  };
}

function resourceResponse() {
  return {
    ok: true as const, kind: "platform_project_resource" as const,
    generatedAt: "2026-07-13T00:00:00.000Z",
    resource: {
      resourceId: "document-a", projectId: "project-a", name: "Policy", kind: "file" as const,
      resourceType: "runtime-notepad", status: "active" as const, icon: "document",
      createdAt: "2026-07-13T00:00:00.000Z", createdBy: "user-a",
      updatedAt: "2026-07-13T00:00:00.000Z", updatedBy: "user-a", tags: ["notepad"],
      metadata: { content: createEmptyNotepadDocumentContent() }
    }
  };
}

async function close(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
