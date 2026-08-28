import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import test from "node:test";
import { createEmptyNotepadDocumentContent } from "#shared/notepad";
import type { NotepadAiJobRecord, NotepadAiRequest } from "#shared/notepad-ai";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { handlePlatformNotepadAiJobRoutes } from "./platform_notepad_ai_job_routes.js";

test("Notepad AI job route refuses creation when no durable worker is attached", async () => {
  const fixture = await start(false);
  try {
    const response = await fetch(`${fixture.url}/api/projects/project-a/resources/document-a/notepad-ai/jobs`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request())
    });
    assert.equal(response.status, 503);
    assert.match(await response.text(), /worker is unavailable/u);
  } finally { await close(fixture.server); }
});

test("Notepad AI job routes create, read and cancel a resource-scoped durable job", async () => {
  const fixture = await start(true);
  try {
    const createdResponse = await fetch(`${fixture.url}/api/projects/project-a/resources/document-a/notepad-ai/jobs`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request())
    });
    assert.equal(createdResponse.status, 202);
    const created = await createdResponse.json() as NotepadAiJobRecord;
    assert.equal(created.status, "queued");
    assert.equal(created.requestedBy, "user-a");
    assert.equal(created.maxAttempts, 3);

    const read = await fetch(`${fixture.url}/api/projects/project-a/resources/document-a/notepad-ai/jobs/${created.jobId}`);
    assert.equal(read.status, 200);
    assert.equal((await read.json() as NotepadAiJobRecord).jobId, created.jobId);

    const canceled = await fetch(`${fixture.url}/api/projects/project-a/resources/document-a/notepad-ai/jobs/${created.jobId}/cancel`, { method: "POST" });
    assert.equal(canceled.status, 200);
    const canceledJob = await canceled.json() as NotepadAiJobRecord;
    assert.equal(canceledJob.status, "canceled");
    assert.equal(canceledJob.nextAttemptAt, undefined);
  } finally { await close(fixture.server); }
});

async function start(workerAvailable: boolean): Promise<{ server: Server; url: string }> {
  const persistence = createMemoryPlatformPersistence();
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
  const projects = {
    authorizeResource: async () => resourceResponse(),
    getResource: async () => resourceResponse()
  } as unknown as PlatformProjectService;
  const server = createServer(async (incoming, outgoing) => {
    const handled = await handlePlatformNotepadAiJobRoutes(incoming, outgoing, new URL(incoming.url ?? "/", "http://127.0.0.1"), {
      auth, projects, persistence, storage: { namespace: "foundry-platform" }, workerAvailable
    });
    if (!handled) outgoing.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("route test server did not start");
  return { server, url: `http://127.0.0.1:${address.port}` };
}

function request(): NotepadAiRequest {
  return {
    kind: "foundry.notepad.ai.request", protocolVersion: 1,
    requestId: "request-job-a", projectId: "project-a", documentId: "document-a", runMode: "job",
    intent: "research", instruction: "Research selected policies and prepare a governed bilingual proposal.", locale: "zh-CN",
    revision: { editorSchemaVersion: 1, collaborationProtocolVersion: 1, yjsStateVector: "state-a", capturedAt: "2026-07-13T04:00:00.000Z" },
    selection: { yjsField: "default", sectionId: "root", from: 0, to: 0, nodeIds: [], selectedText: "", truncated: false },
    allowedOperations: ["insertBlocks"], allowPlatformTools: false, maxProposalOperations: 8
  };
}

function resourceResponse() {
  return {
    ok: true as const, kind: "platform_project_resource" as const, generatedAt: "2026-07-13T04:00:00.000Z",
    resource: {
      resourceId: "document-a", projectId: "project-a", name: "Policy", kind: "file" as const,
      resourceType: "runtime-notepad", status: "active" as const, icon: "document",
      createdAt: "2026-07-13T04:00:00.000Z", createdBy: "user-a",
      updatedAt: "2026-07-13T04:00:00.000Z", updatedBy: "user-a", tags: ["notepad"],
      metadata: { content: createEmptyNotepadDocumentContent() }
    }
  };
}

async function close(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
