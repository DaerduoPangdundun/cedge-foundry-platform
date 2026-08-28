import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import test from "node:test";
import { createEmptyNotepadDocumentContent } from "#shared/notepad";
import {
  NOTEPAD_AI_APPLICATION_AUDIT_KIND,
  NOTEPAD_AI_APPLICATION_PREPARATION_KIND,
  type NotepadAiProposal,
  type NotepadAiRequest
} from "#shared/notepad-ai";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { createPlatformNotepadAiAuditRepository } from "./platform_notepad_ai_audit_repository.js";
import { handlePlatformNotepadAiAuditRoutes } from "./platform_notepad_ai_audit_routes.js";

test("Notepad AI audit routes authorize update, record application and return document audit", async () => {
  const persistence = createMemoryPlatformPersistence();
  await createPlatformNotepadAiAuditRepository(
    persistence,
    { namespace: "foundry-platform" },
    { organizationId: "org-a", spaceId: "space-a" }
  ).storeProposal({ proposal: proposal(), request: aiRequest(), actorId: "author-a" });
  const authorized: string[] = [];
  const { server, url } = await startServer(persistence, authorized);
  try {
    const prepared = await fetch(`${url}/api/projects/project-a/resources/document-a/notepad-ai/proposals/proposal-a/application-preparations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(applicationPreparationRequest())
    });
    assert.equal(prepared.status, 201);
    assert.equal((await prepared.json() as { actorId?: string }).actorId, "reviewer-a");

    const application = applicationRequest();
    const created = await fetch(`${url}/api/projects/project-a/resources/document-a/notepad-ai/proposals/proposal-a/applications`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(application)
    });
    assert.equal(created.status, 201);
    assert.equal((await created.json() as { actorId?: string }).actorId, "reviewer-a");

    const listed = await fetch(`${url}/api/projects/project-a/resources/document-a/notepad-ai/audit`);
    assert.equal(listed.status, 200);
    const audit = await listed.json() as {
      proposals: unknown[];
      applicationPreparations: Array<{ acceptedOperationIds: string[] }>;
      applications: Array<{ acceptedOperationIds: string[] }>;
    };
    assert.equal(audit.proposals.length, 1);
    assert.deepEqual(audit.applicationPreparations[0]?.acceptedOperationIds, ["insert-1"]);
    assert.deepEqual(audit.applications[0]?.acceptedOperationIds, ["insert-1"]);
    assert.deepEqual(authorized, ["update", "update", "read"]);

    const duplicate = await fetch(`${url}/api/projects/project-a/resources/document-a/notepad-ai/proposals/proposal-a/applications`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(application)
    });
    assert.equal(duplicate.status, 201);
    assert.equal((await duplicate.json() as { applicationId?: string }).applicationId, "application-a");

    const invalidLimit = await fetch(`${url}/api/projects/project-a/resources/document-a/notepad-ai/audit?limit=NaN`);
    assert.equal(invalidLimit.status, 400);
    assert.match(
      (await invalidLimit.json() as { error: string }).error,
      /integer between 1 and 200/u
    );
  } finally {
    await close(server);
  }
});

async function startServer(
  persistence: ReturnType<typeof createMemoryPlatformPersistence>,
  authorized: string[]
): Promise<{ server: Server; url: string }> {
  const auth = {
    currentSession: async () => ({
      authenticated: true,
      session: { organizationId: "org-a", spaceId: "space-a" },
      principal: { id: "reviewer-a", source: "verified_session", groups: ["writers"] },
      user: {
        userId: "reviewer-a", username: "reviewer-a", displayName: "Reviewer A",
        organizationId: "org-a", defaultSpaceId: "space-a", roles: [], groups: ["writers"], permissions: []
      }
    })
  } as unknown as PlatformAuthService;
  const projects = {
    authorizeResource: async (_projectId: string, _resourceId: string, action: string) => { authorized.push(action); },
    getResource: async () => ({
      ok: true, kind: "platform_project_resource", generatedAt: new Date().toISOString(),
      resource: {
        resourceId: "document-a", projectId: "project-a", name: "Document A", kind: "file",
        resourceType: "runtime-notepad", status: "active", icon: "document",
        createdAt: new Date().toISOString(), createdBy: "author-a", updatedAt: new Date().toISOString(),
        updatedBy: "author-a", tags: [], metadata: { content: createEmptyNotepadDocumentContent() }
      }
    })
  } as unknown as PlatformProjectService;
  const server = createServer(async (incoming, outgoing) => {
    const handled = await handlePlatformNotepadAiAuditRoutes(
      incoming,
      outgoing,
      new URL(incoming.url ?? "/", "http://127.0.0.1"),
      { auth, projects, persistence, storage: { namespace: "foundry-platform" } }
    );
    if (!handled) outgoing.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("audit route test server did not start");
  return { server, url: `http://127.0.0.1:${address.port}` };
}

function aiRequest(): NotepadAiRequest {
  return {
    kind: "foundry.notepad.ai.request", protocolVersion: 1, requestId: "request-a",
    projectId: "project-a", documentId: "document-a", runMode: "quick", intent: "draft",
    instruction: "Draft a bilingual paragraph.", locale: "zh-CN", revision: revision("state-a"),
    selection: { yjsField: "default", sectionId: "root", from: 0, to: 0, nodeIds: [], selectedText: "", truncated: false },
    allowedOperations: ["insertBlocks"], allowPlatformTools: false, maxProposalOperations: 4
  };
}

function proposal(): NotepadAiProposal {
  return {
    kind: "foundry.notepad.ai.proposal", protocolVersion: 1, proposalId: "proposal-a", requestId: "request-a",
    projectId: "project-a", documentId: "document-a", createdAt: new Date().toISOString(), summary: "Proposal",
    baseRevision: revision("state-a"), operations: [{
      operationId: "insert-1", type: "insertBlocks", yjsField: "default", anchorNodeId: "paragraph-a", placement: "after",
      blocks: [{ type: "paragraph", attrs: { nodeId: "ai-paragraph-a" }, content: [{ type: "text", text: "Text" }] }]
    }], evidence: [], warnings: [], requiresReview: true
  };
}

function applicationRequest() {
  return {
    kind: NOTEPAD_AI_APPLICATION_AUDIT_KIND, protocolVersion: 1, applicationId: "application-a",
    proposalId: "proposal-a", projectId: "project-a", documentId: "document-a",
    acceptedOperationIds: ["insert-1"], baseRevision: revision("state-a"), appliedRevision: revision("state-b"),
    appliedAt: new Date().toISOString()
  };
}

function applicationPreparationRequest() {
  return {
    kind: NOTEPAD_AI_APPLICATION_PREPARATION_KIND, protocolVersion: 1, applicationId: "application-a",
    proposalId: "proposal-a", projectId: "project-a", documentId: "document-a",
    acceptedOperationIds: ["insert-1"], baseRevision: revision("state-a"), preparedAt: new Date().toISOString()
  };
}

function revision(yjsStateVector: string) {
  return { editorSchemaVersion: 1, collaborationProtocolVersion: 1, yjsStateVector, capturedAt: new Date().toISOString() };
}

async function close(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
