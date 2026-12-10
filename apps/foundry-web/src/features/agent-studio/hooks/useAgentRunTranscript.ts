import { useRef, useState } from "react";

import type { PlatformAgentRunRecord, PlatformAgentRunResponse, PlatformAgentTestRunResponse } from "#shared/agents";
import type {
  AgentConversationSummary,
  AgentRunProgressEvent,
  AgentRunTranscriptDraft,
  AgentRunTranscriptTurn
} from "../model/types";

const MAX_LOCAL_TRANSCRIPT_TURNS = 20;
const MAX_LOCAL_CONVERSATIONS = 30;
const CONVERSATION_TITLE_CHARACTERS = 10;

export function agentConversationUuid(
  cryptoApi: Pick<Crypto, "getRandomValues"> & Partial<Pick<Crypto, "randomUUID">> = globalThis.crypto
): string {
  if (typeof cryptoApi.randomUUID === "function") return cryptoApi.randomUUID();

  const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export type AgentConversation = AgentConversationSummary & {
  turns: AgentRunTranscriptTurn[];
};

function newConversation(): AgentConversation {
  const now = new Date().toISOString();
  return {
    conversationId: `conversation-${Date.now()}-${agentConversationUuid()}`,
    title: "",
    turnCount: 0,
    createdAt: now,
    updatedAt: now,
    turns: []
  };
}

export function agentConversationTitle(input: string): string {
  return Array.from(input.trim()).slice(0, CONVERSATION_TITLE_CHARACTERS).join("");
}

export function agentConversationsFromRunHistory(runs: PlatformAgentRunRecord[]): AgentConversation[] {
  const grouped = new Map<string, AgentConversation>();
  for (const run of [...runs].sort((left, right) => left.generatedAt.localeCompare(right.generatedAt))) {
    const conversationId = run.conversationId || `legacy-conversation-${run.runId}`;
    const existing = grouped.get(conversationId);
    const turn: AgentRunTranscriptTurn = {
      id: `run-${run.runId}`,
      input: run.input,
      imageUrls: run.inputImageUrls,
      toolNames: run.toolCalls.map((call) => call.name),
      run
    };
    if (existing) {
      existing.turns = [...existing.turns, turn].slice(-MAX_LOCAL_TRANSCRIPT_TURNS);
      existing.turnCount = existing.turns.length;
      existing.updatedAt = run.generatedAt;
    } else {
      grouped.set(conversationId, {
        conversationId,
        title: agentConversationTitle(run.input),
        turnCount: 1,
        createdAt: run.createdAt || run.generatedAt,
        updatedAt: run.generatedAt,
        turns: [turn]
      });
    }
  }
  return Array.from(grouped.values())
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .slice(0, MAX_LOCAL_CONVERSATIONS);
}

export function useAgentRunTranscript() {
  const initialConversationRef = useRef<AgentConversation | null>(null);
  if (!initialConversationRef.current) initialConversationRef.current = newConversation();
  const [conversations, setConversations] = useState<AgentConversation[]>([initialConversationRef.current]);
  const [activeConversationId, setActiveConversationId] = useState(initialConversationRef.current.conversationId);
  const [pendingRun, setPendingRun] = useState<AgentRunTranscriptDraft | null>(null);
  const pendingTurnIdRef = useRef<string | null>(null);
  const pendingConversationIdRef = useRef<string | null>(null);
  const turnSequenceRef = useRef(0);
  const activeConversation =
    conversations.find((conversation) => conversation.conversationId === activeConversationId) ?? conversations[0];
  const runTranscriptTurns = activeConversation?.turns ?? [];

  function updateConversation(conversationId: string, updater: (conversation: AgentConversation) => AgentConversation) {
    setConversations((current) =>
      current.map((conversation) =>
        conversation.conversationId === conversationId ? updater(conversation) : conversation
      )
    );
  }

  function updatePendingRunTurn(updater: (current: AgentRunTranscriptDraft) => AgentRunTranscriptDraft) {
    const pendingTurnId = pendingTurnIdRef.current;
    const pendingConversationId = pendingConversationIdRef.current;
    setPendingRun((current) => {
      if (!current) return current;
      const next = updater(current);
      if (pendingTurnId && pendingConversationId) {
        updateConversation(pendingConversationId, (conversation) => ({
          ...conversation,
          updatedAt: new Date().toISOString(),
          turns: conversation.turns.map((turn) =>
            turn.id === pendingTurnId
              ? {
                  ...turn,
                  input: next.input,
                  progressEvents: next.progressEvents,
                  toolNames: next.toolNames,
                  pendingRun: next
                }
              : turn
          )
        }));
      }
      return next;
    });
  }

  function beginRunTranscript(input: string, toolNames: string[], imageUrls?: string[]) {
    const turnId = `draft-${Date.now()}-${(turnSequenceRef.current += 1)}`;
    const draft: AgentRunTranscriptDraft = {
      input,
      toolNames,
      phase: "reading",
      startedAtMs: Date.now()
    };
    pendingTurnIdRef.current = turnId;
    pendingConversationIdRef.current = activeConversationId;
    setPendingRun(draft);
    updateConversation(activeConversationId, (conversation) => {
      const turns = [
        ...conversation.turns.filter((turn) => !(turn.pendingRun && turn.pendingRun.phase !== "failed")),
        { id: turnId, input, toolNames, pendingRun: draft, imageUrls }
      ].slice(-MAX_LOCAL_TRANSCRIPT_TURNS);
      return {
        ...conversation,
        title: conversation.title || agentConversationTitle(input),
        turnCount: turns.length,
        updatedAt: new Date().toISOString(),
        turns
      };
    });
  }

  function recordRunProgress(event: AgentRunProgressEvent) {
    updatePendingRunTurn((current) => ({
      ...current,
      phase: agentProgressPhase(event),
      activityMessage: event.message,
      activityDetail: agentProgressDetail(event),
      progressEvents: [...(current.progressEvents ?? []), event].slice(-60)
    }));
  }

  function finishRunTranscript(run?: PlatformAgentTestRunResponse | PlatformAgentRunResponse | PlatformAgentRunRecord) {
    const pendingTurnId = pendingTurnIdRef.current;
    const pendingConversationId = pendingConversationIdRef.current;
    if (run && pendingTurnId && pendingConversationId) {
      updateConversation(pendingConversationId, (conversation) => {
        const turns = conversation.turns.map((turn) =>
          turn.id === pendingTurnId
            ? {
                id: pendingTurnId,
                input: run.input || turn.input,
                imageUrls: turn.imageUrls,
                progressEvents: turn.pendingRun?.progressEvents ?? turn.progressEvents,
                toolNames: turn.toolNames,
                run
              }
            : turn
        );
        return {
          ...conversation,
          title: conversation.title || agentConversationTitle(run.input),
          turnCount: turns.length,
          updatedAt: new Date().toISOString(),
          turns
        };
      });
    } else if (pendingTurnId && pendingConversationId) {
      updateConversation(pendingConversationId, (conversation) => {
        const turns = conversation.turns.filter((turn) => turn.id !== pendingTurnId);
        return { ...conversation, turnCount: turns.length, turns };
      });
    }
    pendingTurnIdRef.current = null;
    pendingConversationIdRef.current = null;
    setPendingRun(null);
  }

  function failRunTranscript(message: string) {
    updatePendingRunTurn((current) => ({
      ...current,
      phase: "failed",
      error: message
    }));
    pendingTurnIdRef.current = null;
    pendingConversationIdRef.current = null;
  }

  function resetRunTranscript() {
    const conversation = newConversation();
    pendingTurnIdRef.current = null;
    pendingConversationIdRef.current = null;
    setPendingRun(null);
    setConversations([conversation]);
    setActiveConversationId(conversation.conversationId);
  }

  function createConversation() {
    const conversation = newConversation();
    setConversations((current) => [conversation, ...current].slice(0, MAX_LOCAL_CONVERSATIONS));
    setActiveConversationId(conversation.conversationId);
    setPendingRun(null);
  }

  function hydrateRunHistory(runs: PlatformAgentRunRecord[]) {
    const hydrated = agentConversationsFromRunHistory(runs);
    if (!hydrated.length) return;
    pendingTurnIdRef.current = null;
    pendingConversationIdRef.current = null;
    setPendingRun(null);
    setConversations(hydrated);
    setActiveConversationId(hydrated[0]!.conversationId);
  }

  function selectConversation(conversationId: string) {
    if (!conversations.some((conversation) => conversation.conversationId === conversationId)) return;
    setActiveConversationId(conversationId);
    setPendingRun(null);
  }

  function conversationRunIds(conversationId: string): string[] {
    return (
      conversations
        .find((conversation) => conversation.conversationId === conversationId)
        ?.turns.flatMap((turn) => (turn.run?.runId ? [turn.run.runId] : [])) ?? []
    );
  }

  function persistedConversationIds(conversationId: string): string[] {
    const turns = conversations.find(item => item.conversationId === conversationId)?.turns ?? [];
    return [...new Set(turns.flatMap(turn => turn.run?.conversationId ? [turn.run.conversationId] : []))];
  }

  function deleteConversation(conversationId: string) {
    const remaining = conversations.filter((conversation) => conversation.conversationId !== conversationId);
    if (!remaining.length) {
      const replacement = newConversation();
      setConversations([replacement]);
      setActiveConversationId(replacement.conversationId);
      return;
    }
    setConversations(remaining);
    if (activeConversationId === conversationId) {
      setActiveConversationId(remaining[0]!.conversationId);
    }
  }

  return {
    persistedConversationIds,
    activeConversationId,
    conversations: conversations
      .map(({ turns: _turns, ...conversation }) => conversation)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)),
    pendingRun,
    runTranscriptTurns,
    beginRunTranscript,
    createConversation,
    conversationRunIds,
    deleteConversation,
    finishRunTranscript,
    failRunTranscript,
    hydrateRunHistory,
    recordRunProgress,
    resetRunTranscript,
    selectConversation
  };
}

function agentProgressPhase(event: AgentRunProgressEvent): AgentRunTranscriptDraft["phase"] {
  if (event.status === "failed" || event.phase === "runtime_error") return "failed";
  if (event.phase === "tool_call") return "calling_tools";
  if (
    event.phase === "schema_context" ||
    event.phase === "retrieval_context" ||
    event.phase === "long_turn_memory" ||
    event.phase === "evidence"
  )
    return "checking_tools";
  return "answering";
}

function agentProgressDetail(event: AgentRunProgressEvent): string | undefined {
  const parts = [
    event.toolName ? `Tool: ${event.toolName}` : "",
    event.turn ? `Turn ${event.turn}` : "",
    event.status
  ].filter(Boolean);
  return parts.length ? parts.join(" / ") : undefined;
}
