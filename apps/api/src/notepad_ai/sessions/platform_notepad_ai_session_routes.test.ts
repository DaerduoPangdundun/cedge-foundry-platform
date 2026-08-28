import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import test from "node:test";
import { createEmptyNotepadDocumentContent } from "#shared/notepad";
import type { NotepadAiSessionRecord } from "#shared/notepad-ai";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { handlePlatformNotepadAiSessionRoutes } from "./platform_notepad_ai_session_routes.js";
import { createPlatformNotepadAiSessionRepository } from "./platform_notepad_ai_session_repository.js";

test("Notepad AI session routes are owner-private, document-scoped and archivable", async () => {
  const fixture = await start();
  try {
    const collection = `${fixture.url}/api/projects/project-a/resources/document-a/notepad-ai/sessions`;
    const createdResponse = await fetch(collection, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "企业物流政策写作" })
    });
    assert.equal(createdResponse.status, 201);
    const created = (await createdResponse.json() as { session: NotepadAiSessionRecord }).session;
    assert.equal(created.createdBy, "user-a");
    assert.equal(created.status, "active");

    const listed = await fetch(collection);
    assert.equal(listed.status, 200);
    assert.deepEqual((await listed.json() as { sessions: NotepadAiSessionRecord[] }).sessions.map((entry) => entry.sessionId), [created.sessionId]);

    const history = await fetch(`${collection}/${created.sessionId}`);
    assert.equal(history.status, 200);
    assert.deepEqual((await history.json() as { messages: unknown[] }).messages, []);

    const repository = createPlatformNotepadAiSessionRepository(
      fixture.persistence,
      { namespace: "foundry-platform" },
      { organizationId: "org-a", spaceId: "space-a" }
    );
    await repository.appendUser(created.sessionId, "user-a", "请补充 logistics policy。");
    await repository.appendAssistant(created.sessionId, "user-a", "已生成可审阅的 bilingual proposal。", "proposal-a");
    const populated = await fetch(`${collection}/${created.sessionId}`);
    assert.equal((await populated.json() as { messages: unknown[] }).messages.length, 2);

    fixture.setActor("user-b");
    assert.equal((await fetch(collection).then((response) => response.json()) as { sessions: unknown[] }).sessions.length, 0);
    assert.equal((await fetch(`${collection}/${created.sessionId}`)).status, 404);
    assert.equal((await fetch(`${collection}/${created.sessionId}/archive`, { method: "POST" })).status, 404);

    fixture.setActor("user-a");
    const crossDocumentArchive = await fetch(
      `${fixture.url}/api/projects/project-a/resources/document-b/notepad-ai/sessions/${created.sessionId}/archive`,
      { method: "POST" }
    );
    assert.equal(crossDocumentArchive.status, 404);
    assert.equal((await fetch(`${collection}/${created.sessionId}`).then((response) => response.json()) as { session: NotepadAiSessionRecord }).session.status, "active");

    const archived = await fetch(`${collection}/${created.sessionId}/archive`, { method: "POST" });
    assert.equal(archived.status, 200);
    assert.equal((await archived.json() as { session: NotepadAiSessionRecord }).session.status, "archived");
  } finally {
    await close(fixture.server);
  }
});

async function start(): Promise<{
  server: Server;
  url: string;
  persistence: ReturnType<typeof createMemoryPlatformPersistence>;
  setActor(actorId: string): void;
}> {
  const persistence = createMemoryPlatformPersistence();
  let actorId = "user-a";
  const auth = {
    currentSession: async () => ({
      authenticated: true,
      session: { organizationId: "org-a", spaceId: "space-a" },
      principal: { id: actorId, source: "verified_session", groups: ["writers"] },
      user: {
        userId: actorId, username: actorId, displayName: actorId,
        organizationId: "org-a", defaultSpaceId: "space-a", roles: [], groups: ["writers"], permissions: []
      }
    })
  } as unknown as PlatformAuthService;
  const projects = {
    authorizeResource: async () => resourceResponse(),
    getResource: async () => resourceResponse()
  } as unknown as PlatformProjectService;
  const server = createServer(async (incoming, outgoing) => {
    const handled = await handlePlatformNotepadAiSessionRoutes(
      incoming,
      outgoing,
      new URL(incoming.url ?? "/", "http://127.0.0.1"),
      { auth, projects, persistence, storage: { namespace: "foundry-platform" } }
    );
    if (!handled) outgoing.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("route test server did not start");
  return {
    server,
    url: `http://127.0.0.1:${address.port}`,
    persistence,
    setActor(nextActorId: string) { actorId = nextActorId; }
  };
}

function resourceResponse() {
  return {
    ok: true as const,
    kind: "platform_project_resource" as const,
    generatedAt: "2026-07-13T04:00:00.000Z",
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
