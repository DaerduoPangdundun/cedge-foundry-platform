import type {
  NotepadAiSessionMessageRecord,
  NotepadAiSessionSummary
} from "#shared/notepad-ai";

export interface NotepadAiSessionContextWindow {
  context: string;
  recentMessages: NotepadAiSessionMessageRecord[];
  nextSummary?: NotepadAiSessionSummary;
}

export function compactNotepadAiSessionContext(
  existingSummary: NotepadAiSessionSummary | undefined,
  messages: NotepadAiSessionMessageRecord[],
  options: { recentMessageLimit?: number; summaryCharLimit?: number; contextCharLimit?: number; now?: string } = {}
): NotepadAiSessionContextWindow {
  const recentLimit = boundedInteger(options.recentMessageLimit, 8, 2, 20);
  const summaryLimit = boundedInteger(options.summaryCharLimit, 8_000, 1_000, 20_000);
  const contextLimit = boundedInteger(options.contextCharLimit, 16_000, 2_000, 40_000);
  const ordered = [...messages].sort((left, right) => left.sequence - right.sequence);
  const firstUncompacted = (existingSummary?.throughSequence ?? 0) + 1;
  const uncompacted = ordered.filter((message) => message.sequence >= firstUncompacted);
  const compactCount = Math.max(0, uncompacted.length - recentLimit);
  const toCompact = uncompacted.slice(0, compactCount);
  const recentMessages = ordered.slice(Math.max(0, ordered.length - recentLimit));
  let nextSummary: NotepadAiSessionSummary | undefined;

  if (toCompact.length) {
    const additions = toCompact.map(summaryLine).join("\n");
    const combined = [existingSummary?.text, additions].filter(Boolean).join("\n");
    const proposalIds = unique([
      ...(existingSummary?.proposalIds ?? []),
      ...toCompact.flatMap((message) => message.proposalId ? [message.proposalId] : [])
    ]).slice(-500);
    nextSummary = {
      text: tail(combined, summaryLimit),
      throughSequence: toCompact[toCompact.length - 1]!.sequence,
      messageCount: (existingSummary?.messageCount ?? 0) + toCompact.length,
      proposalIds,
      updatedAt: options.now ?? new Date().toISOString()
    };
  }

  const effectiveSummary = nextSummary ?? existingSummary;
  const sections = [
    effectiveSummary ? `Conversation summary through message ${String(effectiveSummary.throughSequence)}:\n${effectiveSummary.text}` : "",
    recentMessages.length ? `Recent Notepad writing messages:\n${recentMessages.map(contextLine).join("\n")}` : ""
  ].filter(Boolean);
  return {
    context: tail(sections.join("\n\n"), contextLimit),
    recentMessages,
    ...(nextSummary ? { nextSummary } : {})
  };
}

function summaryLine(message: NotepadAiSessionMessageRecord): string {
  const role = message.role === "user" ? "用户" : "写作助手";
  const proposal = message.proposalId ? ` proposal=${message.proposalId}` : "";
  return `[${String(message.sequence)} ${role}${proposal}] ${singleLine(message.text, 1_200)}`;
}

function contextLine(message: NotepadAiSessionMessageRecord): string {
  const role = message.role === "user" ? "User" : "Notepad AI";
  const proposal = message.proposalId ? ` (review proposal ${message.proposalId})` : "";
  return `${String(message.sequence)}. ${role}${proposal}: ${singleLine(message.text, 2_000)}`;
}

function singleLine(value: string, limit: number): string {
  const normalized = value.replace(/\s+/gu, " ").trim();
  return normalized.length <= limit ? normalized : `${normalized.slice(0, limit - 1)}…`;
}

function tail(value: string, limit: number): string {
  if (value.length <= limit) return value;
  return `…${value.slice(-(limit - 1))}`;
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function boundedInteger(value: number | undefined, fallback: number, minimum: number, maximum: number): number {
  if (!Number.isInteger(value)) return fallback;
  return Math.max(minimum, Math.min(maximum, Number(value)));
}
