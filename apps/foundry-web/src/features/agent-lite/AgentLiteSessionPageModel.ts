import type {
  PlatformAgentLiteSessionRecord,
  PlatformAgentSessionRecord
} from "#shared/agents";

type AgentLiteSessionRecord = PlatformAgentLiteSessionRecord | PlatformAgentSessionRecord;

export const UNTITLED_CONVERSATION = "New conversation";

export function conversationTitle(question: string): string {
  return Array.from(question.trim()).slice(0, 10).join("") || UNTITLED_CONVERSATION;
}

export function randomAgentLiteId(prefix: string): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? `${prefix}-${crypto.randomUUID()}`
    : `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function agentLiteFileSizeLabel(sizeBytes: number): string {
  if (sizeBytes < 1024) return `${sizeBytes} B`;
  if (sizeBytes < 1024 * 1024) return `${(sizeBytes / 1024).toFixed(1)} KB`;
  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function inactiveAgentLiteSessionLabel(
  session: AgentLiteSessionRecord | null,
  ended: boolean
): string | null {
  if (ended || session?.status === "deleted") return "Session ended";
  if (session?.status === "expired") return "Session expired";
  if (session?.status === "closing") return "Session closing";
  if (session?.status === "cleanup_failed") return "Session cleanup failed";
  return null;
}

export function agentLiteErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim() ? error.message : fallback;
}
