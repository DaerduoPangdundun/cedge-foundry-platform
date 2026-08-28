import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createPlatformNotepadAiSessionRepository } from "./platform_notepad_ai_session_repository.js";

const tenant = { organizationId: "org-a", spaceId: "space-a" };
const actorId = "writer-a";

describe("Notepad AI session repository", () => {
  it("streams and compacts messages beyond the first 500-message page", async () => {
    const persistence = createMemoryPlatformPersistence();
    const repository = createPlatformNotepadAiSessionRepository(
      persistence,
      { namespace: "notepad-session-pagination" },
      tenant
    );
    const session = await repository.create({
      projectId: "project-a",
      documentId: "document-a",
      title: "Long writing session",
      actorId
    });
    for (let sequence = 1; sequence <= 510; sequence += 1) {
      await repository.appendUser(session.sessionId, actorId, `message-${sequence}`);
    }

    const context = await repository.context(session.sessionId, actorId);
    const persisted = await persistence.notepadAiSessions!.getSession(
      { namespace: "notepad-session-pagination", ...tenant },
      session.sessionId
    );

    assert.match(context, /message-510/u);
    assert.match(context, /message-503/u);
    assert.doesNotMatch(context, /message-500\s*$/u);
    assert.equal(persisted?.summary?.throughSequence, 502);
    assert.equal(persisted?.summary?.messageCount, 502);
  });
});
