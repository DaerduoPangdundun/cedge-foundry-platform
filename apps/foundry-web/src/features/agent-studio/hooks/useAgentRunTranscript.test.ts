import { describe, expect, it } from "vitest";
import type { PlatformAgentRunRecord } from "#shared/agents";
import {
  agentConversationUuid,
  agentConversationTitle,
  agentConversationsFromRunHistory
} from "./useAgentRunTranscript";

describe("agentConversationUuid", () => {
  it("uses randomUUID when the browser exposes it", () => {
    expect(agentConversationUuid({
      randomUUID: () => "11111111-2222-4333-8444-555555555555",
      getRandomValues: (values) => values
    })).toBe("11111111-2222-4333-8444-555555555555");
  });

  it("creates an RFC 4122 version 4 UUID when randomUUID is unavailable", () => {
    expect(agentConversationUuid({
      getRandomValues: (values) => {
        (values as unknown as Uint8Array).fill(0);
        return values;
      }
    })).toBe("00000000-0000-4000-8000-000000000000");
  });
});

describe("agentConversationTitle", () => {
  it("uses exactly the first ten visible characters of the first question", () => {
    expect(agentConversationTitle("  请说明这艘船当前到港就绪风险  ")).toBe("请说明这艘船当前到港");
    expect(agentConversationTitle("Short")).toBe("Short");
  });
});

describe("agentConversationsFromRunHistory", () => {
  it("restores persisted published and debug turns into their conversations", () => {
    const run = (
      runId: string,
      conversationId: string,
      input: string,
      generatedAt: string,
      runMode: "published" | "test"
    ) => ({
      runId,
      conversationId,
      runMode,
      input,
      answer: `${input} answer`,
      createdAt: generatedAt,
      generatedAt,
      toolCalls: []
    } as unknown as PlatformAgentRunRecord);

    const conversations = agentConversationsFromRunHistory([
      run("run-3", "conversation-2", "Debug prompt", "2026-07-27T03:00:00.000Z", "test"),
      run("run-2", "conversation-1", "Follow up", "2026-07-27T02:00:00.000Z", "published"),
      run("run-1", "conversation-1", "First prompt", "2026-07-27T01:00:00.000Z", "published")
    ]);

    expect(conversations.map((conversation) => conversation.conversationId)).toEqual([
      "conversation-2",
      "conversation-1"
    ]);
    expect(conversations[1]?.turns.map((turn) => turn.run?.runId)).toEqual(["run-1", "run-2"]);
  });
});
