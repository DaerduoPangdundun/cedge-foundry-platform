import type { PlatformAgentRunRequest } from "#shared/agents";

export interface AgentIdentifierFilter {
  propertyId: string;
  prefix: string;
  digits: number;
  useConversationHistory?: boolean;
}

export function identifierFilterConfig(value: unknown): AgentIdentifierFilter | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid identifier filter configuration");
  const v = value as Record<string, unknown>;
  if (typeof v.propertyId !== "string" || !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(v.propertyId)
    || ["constructor", "prototype", "__proto__"].includes(v.propertyId)
    || typeof v.prefix !== "string" || !/^[A-Z][A-Z0-9-]{0,31}$/.test(v.prefix)
    || !Number.isInteger(v.digits) || Number(v.digits) < 1 || Number(v.digits) > 32) {
    throw new Error("Invalid identifier filter configuration");
  }
  return { propertyId: v.propertyId, prefix: v.prefix, digits: Number(v.digits), useConversationHistory: v.useConversationHistory === true };
}

export function identifierMatches(input: string, config: AgentIdentifierFilter): string[] {
  const pattern = new RegExp(`(?<![A-Za-z0-9_-])${config.prefix}\\d{${config.digits}}(?![A-Za-z0-9_-])`, "gi");
  return [...new Set((input.match(pattern) ?? []).map(value => value.toUpperCase()))];
}

export function identifierQueryInput(input: string, configValue: unknown, request?: Pick<PlatformAgentRunRequest, "conversationId" | "conversationHistory">): string {
  const config = identifierFilterConfig(configValue);
  if (!config || identifierMatches(input, config).length || !config.useConversationHistory || !request?.conversationId) return input;
  // Runtime execution has replaced history for an authenticated conversationId
  // with server-stored authorized history. Never infer identifiers from answers
  // or client-supplied history without an authenticated conversation scope.
  for (const turn of [...(request.conversationHistory ?? [])].reverse()) {
    if (identifierMatches(turn.input, config).length) return turn.input;
  }
  return input;
}

export function applyIdentifierQuery(toolInput: Record<string, unknown>, input: string, configValue: unknown): Record<string, unknown> {
  const config = identifierFilterConfig(configValue);
  if (!config) return toolInput;
  if (!Array.isArray(toolInput.objectTypeIds) || toolInput.objectTypeIds.length !== 1) throw new Error("Identifier filtering requires one bound object type");
  const matches = identifierMatches(input, config);
  const result = { ...toolInput };
  // An explicit binding wins over arbitrary search arguments; no identifier or
  // several identifiers must return no rows instead of sampling another case.
  delete result.query; delete result.searchText; delete result.filterExpression;
  result.filters = { [config.propertyId]: matches.length === 1 ? matches[0] : "__agent_identifier_unresolved__" };
  result.limit = 1;
  return result;
}

export function localizedEvidenceFailureAnswer(locale: unknown, fallback: string): string {
  return locale === "zh-HK"
    ? "目前無法讀取本案所需的權威證據，調查尚未完成，系統沒有啟動模型推理，也沒有修改帳戶、交易或提交報告。請由平台管理員檢查資料索引與存取權限；恢復後可使用同一交易編號重試。查詢失敗不代表交易正常或可疑。"
    : fallback;
}
