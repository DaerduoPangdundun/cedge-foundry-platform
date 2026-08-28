import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  NOTEPAD_AI_PROTOCOL_VERSION,
  NOTEPAD_AI_SESSION_MESSAGE_KIND,
  type NotepadAiSessionMessageRecord
} from "#shared/notepad-ai";
import { compactNotepadAiSessionContext } from "./platform_notepad_ai_session_context.js";

function message(sequence: number, role: "user" | "assistant", text: string, proposalId?: string): NotepadAiSessionMessageRecord {
  return {
    kind: NOTEPAD_AI_SESSION_MESSAGE_KIND,
    protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
    sessionId: "session-a",
    projectId: "project-a",
    documentId: "document-a",
    sequence,
    role,
    actorId: role === "user" ? "user-a" : "platform-notepad-ai",
    text,
    createdAt: `2026-07-13T00:00:${String(sequence).padStart(2, "0")}.000Z`,
    ...(proposalId ? { proposalId } : {})
  };
}

describe("Notepad AI session context compaction", () => {
  it("keeps recent bilingual turns verbatim and compacts only older messages", () => {
    const messages = [
      message(1, "user", "根据物流政策分析高价值订单。"),
      message(2, "assistant", "生成 dual verification 建议。", "proposal-1"),
      message(3, "user", "再补充 refund boundary。"),
      message(4, "assistant", "生成退款边界建议。", "proposal-2"),
      message(5, "user", "保持中文 English 混排。")
    ];
    const result = compactNotepadAiSessionContext(undefined, messages, {
      recentMessageLimit: 2,
      now: "2026-07-13T00:01:00.000Z"
    });
    assert.equal(result.nextSummary?.throughSequence, 3);
    assert.equal(result.nextSummary?.messageCount, 3);
    assert.deepEqual(result.nextSummary?.proposalIds, ["proposal-1"]);
    assert.deepEqual(result.recentMessages.map((entry) => entry.sequence), [4, 5]);
    assert.match(result.context, /dual verification/u);
    assert.match(result.context, /refund boundary/u);
    assert.match(result.context, /中文 English 混排/u);
  });

  it("extends an existing summary without re-summarizing prior messages", () => {
    const result = compactNotepadAiSessionContext({
      text: "[1 用户] 初始目标",
      throughSequence: 1,
      messageCount: 1,
      proposalIds: [],
      updatedAt: "2026-07-13T00:00:01.000Z"
    }, [
      message(1, "user", "初始目标"),
      message(2, "assistant", "第一项建议", "proposal-1"),
      message(3, "user", "第二项要求"),
      message(4, "assistant", "第二项建议", "proposal-2")
    ], { recentMessageLimit: 2, now: "2026-07-13T00:02:00.000Z" });
    assert.equal(result.nextSummary?.throughSequence, 2);
    assert.equal(result.nextSummary?.messageCount, 2);
    assert.deepEqual(result.nextSummary?.proposalIds, ["proposal-1"]);
    assert.equal(result.nextSummary?.text.match(/初始目标/gu)?.length, 1);
  });

  it("enforces bounded context and summary sizes", () => {
    const messages = Array.from({ length: 12 }, (_, index) => message(
      index + 1,
      index % 2 ? "assistant" : "user",
      `${index % 2 ? "助手" : "用户"} ${"中英 mixed context ".repeat(300)}`,
      index % 2 ? `proposal-${String(index)}` : undefined
    ));
    const result = compactNotepadAiSessionContext(undefined, messages, {
      recentMessageLimit: 2,
      summaryCharLimit: 1_000,
      contextCharLimit: 2_000
    });
    assert.ok((result.nextSummary?.text.length ?? 0) <= 1_000);
    assert.ok(result.context.length <= 2_000);
  });
});
