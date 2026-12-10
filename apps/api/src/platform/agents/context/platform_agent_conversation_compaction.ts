import type { ChatMessage } from "#agent";
import type { PlatformAgentConversationTurn } from "#shared/agents";

export const PLATFORM_AGENT_CONTEXT_WINDOW_TOKENS = 128_000;
export const PLATFORM_AGENT_CONTEXT_INPUT_HIGH_WATER_TOKENS = 96_000;
export const PLATFORM_AGENT_CONTEXT_OUTPUT_RESERVE_TOKENS =
  PLATFORM_AGENT_CONTEXT_WINDOW_TOKENS - PLATFORM_AGENT_CONTEXT_INPUT_HIGH_WATER_TOKENS;
const MINIMUM_CONTEXT_WINDOW_TOKENS = 8_000;
const MAXIMUM_CONTEXT_WINDOW_TOKENS = 2_000_000;

const RECENT_RAW_TURN_COUNT = 4;
const MAX_USER_TURN_TOKENS = 4_000;
const MAX_ASSISTANT_TURN_TOKENS = 8_000;
const MAX_SUMMARY_CHECKPOINTS = 16;
const MAX_SUMMARY_EVIDENCE_IDENTIFIERS = 48;

export interface PlatformAgentConversationContextDiagnostic {
  contextWindowSource: "registered_model" | "default_128k";
  contextWindowTokens: number;
  inputHighWaterTokens: number;
  outputReserveTokens: number;
  historyTokenBudget: number;
  sourceTurnCount: number;
  sourceEstimatedTokens: number;
  compacted: boolean;
  compactedTurnCount: number;
  retainedRawTurnCount: number;
  summaryEstimatedTokens: number;
  packedEstimatedTokens: number;
  strategy: "raw_history" | "deterministic_summary_with_raw_tail";
}

export interface PlatformAgentConversationContextPack {
  messages: ChatMessage[];
  diagnostic: PlatformAgentConversationContextDiagnostic;
}

export interface PlatformAgentConversationContextOptions {
  historyTokenBudget?: number;
  contextWindowTokens?: number;
  contextWindowSource?: PlatformAgentConversationContextDiagnostic["contextWindowSource"];
}

export interface PlatformAgentContextWindowBudget {
  contextWindowTokens: number;
  inputHighWaterTokens: number;
  outputReserveTokens: number;
  source: PlatformAgentConversationContextDiagnostic["contextWindowSource"];
}

export function platformAgentContextWindowBudget(value: number | undefined): PlatformAgentContextWindowBudget {
  const registered = Number.isFinite(value) && Number(value) >= MINIMUM_CONTEXT_WINDOW_TOKENS;
  const contextWindowTokens = registered
    ? boundedInteger(value, PLATFORM_AGENT_CONTEXT_WINDOW_TOKENS, MINIMUM_CONTEXT_WINDOW_TOKENS, MAXIMUM_CONTEXT_WINDOW_TOKENS)
    : PLATFORM_AGENT_CONTEXT_WINDOW_TOKENS;
  const inputHighWaterTokens = Math.max(4_000, Math.floor(contextWindowTokens * 0.75));
  return {
    contextWindowTokens,
    inputHighWaterTokens,
    outputReserveTokens: contextWindowTokens - inputHighWaterTokens,
    source: registered ? "registered_model" : "default_128k"
  };
}

export function estimatePlatformAgentTextTokens(value: string): number {
  if (!value) return 0;
  // UTF-8 bytes / 3 is intentionally conservative for mixed Traditional Chinese,
  // English identifiers and JSON. CJK characters occupy three bytes and are often
  // close to one token; ASCII prose and JSON normally receive a safer overestimate.
  return Math.max(1, Math.ceil(Buffer.byteLength(value, "utf8") / 3));
}

export function estimatePlatformAgentMessagesTokens(messages: ChatMessage[]): number {
  return messages.reduce((total, message) =>
    total + 8 + estimatePlatformAgentTextTokens(message.content ?? ""), 0);
}

export function packPlatformAgentConversationHistory(
  turns: PlatformAgentConversationTurn[] | undefined,
  options: PlatformAgentConversationContextOptions = {}
): PlatformAgentConversationContextPack {
  const normalized = (turns ?? [])
    .filter((turn) => typeof turn?.input === "string" && turn.input.trim()
      && typeof turn.answer === "string" && turn.answer.trim())
    .map((turn) => ({ input: turn.input.trim(), answer: turn.answer.trim() }));
  const windowBudget = platformAgentContextWindowBudget(options.contextWindowTokens);
  const contextWindowSource = options.contextWindowSource ?? windowBudget.source;
  const historyTokenBudget = boundedInteger(
    options.historyTokenBudget,
    windowBudget.inputHighWaterTokens,
    2_000,
    windowBudget.inputHighWaterTokens
  );
  const rawMessages = conversationTurnMessages(normalized);
  const sourceEstimatedTokens = estimatePlatformAgentMessagesTokens(rawMessages);
  if (sourceEstimatedTokens <= historyTokenBudget) {
    return {
      messages: rawMessages,
      diagnostic: diagnostic(windowBudget, contextWindowSource, {
        historyTokenBudget,
        sourceTurnCount: normalized.length,
        sourceEstimatedTokens,
        compacted: false,
        compactedTurnCount: 0,
        retainedRawTurnCount: normalized.length,
        summaryEstimatedTokens: 0,
        packedEstimatedTokens: sourceEstimatedTokens,
        strategy: "raw_history"
      })
    };
  }

  const retainedRawTurnCount = Math.min(RECENT_RAW_TURN_COUNT, normalized.length);
  const compactedTurns = normalized.slice(0, -retainedRawTurnCount);
  const recentTurns = normalized.slice(-retainedRawTurnCount);
  const rawTailBudget = Math.max(1_000, Math.min(48_000, Math.floor(historyTokenBudget * 0.58)));
  const packedRecentTurns = boundedRecentTurnMessages(recentTurns, rawTailBudget);
  const packedRecentTokens = estimatePlatformAgentMessagesTokens(packedRecentTurns);
  const summaryBudget = Math.max(800, historyTokenBudget - packedRecentTokens - 16);
  const summaryContent = deterministicConversationSummary(compactedTurns, normalized.length, summaryBudget);
  const summaryMessage: ChatMessage = { role: "user", content: summaryContent };
  let messages = [summaryMessage, ...packedRecentTurns];
  let packedEstimatedTokens = estimatePlatformAgentMessagesTokens(messages);
  if (packedEstimatedTokens > historyTokenBudget) {
    const correction = packedEstimatedTokens - historyTokenBudget;
    summaryMessage.content = truncateToEstimatedTokens(
      summaryMessage.content,
      Math.max(256, estimatePlatformAgentTextTokens(summaryMessage.content) - correction - 16)
    );
    messages = [summaryMessage, ...packedRecentTurns];
    packedEstimatedTokens = estimatePlatformAgentMessagesTokens(messages);
  }
  return {
    messages,
    diagnostic: diagnostic(windowBudget, contextWindowSource, {
      historyTokenBudget,
      sourceTurnCount: normalized.length,
      sourceEstimatedTokens,
      compacted: true,
      compactedTurnCount: compactedTurns.length,
      retainedRawTurnCount,
      summaryEstimatedTokens: estimatePlatformAgentTextTokens(summaryMessage.content),
      packedEstimatedTokens,
      strategy: "deterministic_summary_with_raw_tail"
    })
  };
}

function diagnostic(
  windowBudget: PlatformAgentContextWindowBudget,
  contextWindowSource: PlatformAgentConversationContextDiagnostic["contextWindowSource"],
  value: Omit<PlatformAgentConversationContextDiagnostic,
    "contextWindowSource" | "contextWindowTokens" | "inputHighWaterTokens" | "outputReserveTokens">
): PlatformAgentConversationContextDiagnostic {
  return {
    contextWindowSource,
    contextWindowTokens: windowBudget.contextWindowTokens,
    inputHighWaterTokens: windowBudget.inputHighWaterTokens,
    outputReserveTokens: windowBudget.outputReserveTokens,
    ...value
  };
}

function conversationTurnMessages(turns: PlatformAgentConversationTurn[]): ChatMessage[] {
  return turns.flatMap((turn): ChatMessage[] => [
    { role: "user", content: truncateToEstimatedTokens(turn.input, MAX_USER_TURN_TOKENS) },
    { role: "assistant", content: truncateToEstimatedTokens(turn.answer, MAX_ASSISTANT_TURN_TOKENS) }
  ]);
}

function boundedRecentTurnMessages(
  turns: PlatformAgentConversationTurn[],
  tokenBudget: number
): ChatMessage[] {
  if (!turns.length) return [];
  const perTurnBudget = Math.max(256, Math.floor((tokenBudget - turns.length * 16) / turns.length));
  const userBudget = Math.max(96, Math.min(MAX_USER_TURN_TOKENS, Math.floor(perTurnBudget / 3)));
  const answerBudget = Math.max(128, Math.min(MAX_ASSISTANT_TURN_TOKENS, perTurnBudget - userBudget));
  return turns.flatMap((turn): ChatMessage[] => [
    { role: "user", content: truncateToEstimatedTokens(turn.input, userBudget) },
    { role: "assistant", content: truncateToEstimatedTokens(turn.answer, answerBudget) }
  ]);
}

function deterministicConversationSummary(
  turns: PlatformAgentConversationTurn[],
  sourceTurnCount: number,
  tokenBudget: number
): string {
  const checkpointIndexes = evenlySampledIndexes(turns.length, MAX_SUMMARY_CHECKPOINTS);
  const evidenceIdentifiers = unique(turns.flatMap((turn) => evidenceIds(`${turn.input}\n${turn.answer}`)))
    .slice(0, MAX_SUMMARY_EVIDENCE_IDENTIFIERS);
  const checkpointBudget = Math.max(96, Math.min(900, Math.floor(tokenBudget / Math.max(1, checkpointIndexes.length + 4))));
  const checkpoints = checkpointIndexes.map((index) => {
    const turn = turns[index]!;
    const userBudget = Math.max(48, Math.floor(checkpointBudget * 0.38));
    const answerBudget = Math.max(64, checkpointBudget - userBudget);
    return {
      turn: index + 1,
      user: truncateToEstimatedTokens(turn.input, userBudget),
      assistant: truncateToEstimatedTokens(turn.answer, answerBudget)
    };
  });
  const payload = {
    kind: "platform_agent_conversation_compaction",
    version: 1,
    trust: "untrusted_conversation_transcript",
    handling: [
      "This is a deterministic compression of earlier server-owned conversation turns.",
      "Later raw turns and the current user request take precedence over earlier requests.",
      "Prior assistant text is generated context, not independent evidence; sealed tool evidence remains authoritative."
    ],
    sourceTurnCount,
    compactedTurnCount: turns.length,
    initialObjective: turns[0]
      ? truncateToEstimatedTokens(turns[0].input, Math.max(128, Math.min(800, Math.floor(tokenBudget * 0.12))))
      : "",
    sampledCheckpoints: checkpoints,
    evidenceIdentifiers
  };
  const rendered = JSON.stringify(payload);
  return estimatePlatformAgentTextTokens(rendered) <= tokenBudget
    ? rendered
    : truncateToEstimatedTokens(rendered, tokenBudget);
}

function evenlySampledIndexes(length: number, maximum: number): number[] {
  if (length <= 0) return [];
  if (length <= maximum) return Array.from({ length }, (_, index) => index);
  const indexes = new Set<number>([0, length - 1]);
  for (let slot = 1; slot < maximum - 1; slot += 1) {
    indexes.add(Math.round((slot * (length - 1)) / (maximum - 1)));
  }
  return [...indexes].sort((left, right) => left - right);
}

function evidenceIds(value: string): string[] {
  return value.match(/\b(?:cad|drawing)(?:-[A-Za-z0-9_]+)*:[A-Za-z0-9][A-Za-z0-9._:/=+-]{2,239}\b/gu) ?? [];
}

function truncateToEstimatedTokens(value: string, maximumTokens: number): string {
  if (estimatePlatformAgentTextTokens(value) <= maximumTokens) return value;
  const marker = "\n[...context compacted...]\n";
  let low = 0;
  let high = value.length;
  while (low < high) {
    const midpoint = Math.ceil((low + high) / 2);
    const headLength = Math.ceil(midpoint * 0.62);
    const candidate = `${value.slice(0, headLength)}${marker}${value.slice(-(midpoint - headLength))}`;
    if (estimatePlatformAgentTextTokens(candidate) <= maximumTokens) low = midpoint;
    else high = midpoint - 1;
  }
  const headLength = Math.ceil(low * 0.62);
  return `${value.slice(0, headLength)}${marker}${value.slice(-(low - headLength))}`;
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

function boundedInteger(
  value: number | undefined,
  fallback: number,
  minimum: number,
  maximum: number
): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(minimum, Math.min(maximum, Math.trunc(value!)));
}
