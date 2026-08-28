import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  NOTEPAD_AI_PROTOCOL_VERSION,
  NOTEPAD_AI_SESSION_KIND,
  NOTEPAD_AI_SESSION_MESSAGE_KIND,
  type NotepadAiSessionRecord
} from "#shared/notepad-ai";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";

const scope = { namespace: "test", organizationId: "org-a", spaceId: "space-a" };

function session(sessionId = "session-a"): NotepadAiSessionRecord {
  return {
    kind: NOTEPAD_AI_SESSION_KIND,
    protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
    sessionId,
    projectId: "project-a",
    documentId: "document-a",
    title: "企业政策写作",
    status: "active",
    createdBy: "user-a",
    createdAt: "2026-07-13T00:00:00.000Z",
    updatedAt: "2026-07-13T00:00:00.000Z",
    nextSequence: 1
  };
}

describe("Notepad AI session persistence", () => {
  it("allocates immutable message sequence numbers and scopes session lists to the owner", async () => {
    const persistence = createMemoryPlatformPersistence().notepadAiSessions!;
    await persistence.createSession(scope, session());
    const first = await persistence.appendMessage(scope, {
      kind: NOTEPAD_AI_SESSION_MESSAGE_KIND,
      protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
      sessionId: "session-a",
      projectId: "project-a",
      documentId: "document-a",
      role: "user",
      actorId: "user-a",
      text: "请结合 logistics policy 补充高价值订单规则。",
      createdAt: "2026-07-13T00:00:01.000Z"
    });
    const second = await persistence.appendMessage(scope, {
      kind: NOTEPAD_AI_SESSION_MESSAGE_KIND,
      protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
      sessionId: "session-a",
      projectId: "project-a",
      documentId: "document-a",
      role: "assistant",
      actorId: "platform-notepad-ai",
      text: "已生成必须审阅的新增段落。",
      proposalId: "proposal-a",
      createdAt: "2026-07-13T00:00:02.000Z"
    });
    assert.equal(first.message.sequence, 1);
    assert.equal(second.message.sequence, 2);
    assert.equal(second.session.nextSequence, 3);
    assert.deepEqual((await persistence.listMessages(scope, "session-a", 0, 20)).map((entry) => entry.sequence), [1, 2]);
    assert.equal((await persistence.listDocumentSessions(scope, "project-a", "document-a", "user-a", 20)).length, 1);
    assert.equal((await persistence.listDocumentSessions(scope, "project-a", "document-a", "user-b", 20)).length, 0);
  });

  it("updates summaries optimistically and refuses messages after archive", async () => {
    const persistence = createMemoryPlatformPersistence().notepadAiSessions!;
    await persistence.createSession(scope, session());
    const updated = await persistence.updateSummary(scope, "session-a", "2026-07-13T00:00:00.000Z", {
      text: "用户正在编写企业物流政策。",
      throughSequence: 1,
      messageCount: 1,
      proposalIds: [],
      updatedAt: "2026-07-13T00:00:03.000Z"
    });
    assert.equal(updated?.summary?.throughSequence, 1);
    assert.equal(await persistence.updateSummary(scope, "session-a", "stale", updated!.summary!), null);
    assert.equal(await persistence.archiveSession(scope, "session-a", "user-b", "2026-07-13T00:00:04.000Z"), null);
    assert.equal((await persistence.archiveSession(scope, "session-a", "user-a", "2026-07-13T00:00:04.000Z"))?.status, "archived");
    await assert.rejects(() => persistence.appendMessage(scope, {
      kind: NOTEPAD_AI_SESSION_MESSAGE_KIND,
      protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
      sessionId: "session-a",
      projectId: "project-a",
      documentId: "document-a",
      role: "user",
      actorId: "user-a",
      text: "归档后不能继续写入。",
      createdAt: "2026-07-13T00:00:05.000Z"
    }), /archived/u);
  });

  it("rejects cross-document message scope", async () => {
    const persistence = createMemoryPlatformPersistence().notepadAiSessions!;
    await persistence.createSession(scope, session());
    await assert.rejects(() => persistence.appendMessage(scope, {
      kind: NOTEPAD_AI_SESSION_MESSAGE_KIND,
      protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
      sessionId: "session-a",
      projectId: "project-a",
      documentId: "document-b",
      role: "user",
      actorId: "user-a",
      text: "不允许跨文档写入。",
      createdAt: "2026-07-13T00:00:01.000Z"
    }), /escaped its document scope/u);
  });
});
