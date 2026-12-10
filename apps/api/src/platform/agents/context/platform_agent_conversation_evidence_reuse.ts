import { createHash, randomUUID } from "node:crypto";
import type { PlatformAgentToolBinding, PlatformAgentTraceEvent } from "#shared/agents";
import type {
  AgentConversationEvidenceCheckpoint,
  AgentToolCallPreview
} from "../runtime/platform_agent_runtime_types.js";

const NO_REFRESH_PATTERN =
  /(?:\b(?:do\s+not|don['’]?t|without)\s+(?:call|run|use|invoke|rerun|re-run)\b.{0,32}(?:tool|cad|connector|evidence)?|\bno\s+(?:new|additional|further)\s+tool\s+call\b|(?:不要|不得|無需|无需|不必|禁止).{0,24}(?:調用|调用|使用|重跑|重新運行|重新运行|重新查詢|重新查询|重新執行|重新执行).{0,16}(?:工具|CAD|連接器|连接器|證據|证据)?)/iu;
const REFRESH_PATTERN =
  /(?:\b(?:operation|drawingId|drawingQuery|table|fieldNames?|objectTypeIds?|filters?|datasetId|resourceId|fileId)\s*[:=]|\.(?:dwg|dxf|xlsx?|csv|pdf|docx?|pptx?)\b|\b(?:refresh|rerun|re-run|requery|re-query|another|different|newer?|latest)\b|重新(?:讀取|读取|查詢|查询|運行|运行|調用|调用|檢索|检索|執行|执行)|重跑|刷新|另一(?:個|个|張|张)|換成|换成|改查|最新)/iu;
const REFERENCE_PATTERN =
  /(?:\b(?:previous|prior|last|above|earlier|same|that|those|already\s+(?:read|returned|retrieved)|based\s+on|sealed\s+evidence)\b|上一(?:輪|轮|條|条)|(?:以前|前)(?:一|二|兩|两|三|四|五|六|七|八|九|十|\d+)(?:輪|轮)|剛才|刚才|上述|前述|前面(?:的)?|同一|這些(?:結果|證據)|这些(?:结果|证据)|這張圖紙|这张图纸|當前證據|当前证据|已有證據|已有证据|封存證據|封存证据|已封存(?:的)?(?:證據|证据)|基於.{0,12}(?:上一(?:輪|轮)|上述|前述|回答|結果|结果|證據|证据))/iu;

export function checkpointHash(value: unknown): string {
  return createHash("sha256").update(stableJson(value)).digest("hex");
}

export function shouldReuseConversationEvidence(
  input: string,
  checkpoints: AgentConversationEvidenceCheckpoint[] | undefined
): boolean {
  if (!checkpoints?.length) return false;
  if (NO_REFRESH_PATTERN.test(input)) return true;
  if (REFRESH_PATTERN.test(input)) return false;
  return REFERENCE_PATTERN.test(input);
}

export function authorizedConversationEvidenceReuse(
  binding: PlatformAgentToolBinding,
  toolInput: Record<string, unknown>,
  checkpoints: AgentConversationEvidenceCheckpoint[]
): { calls: AgentToolCallPreview[]; trace: PlatformAgentTraceEvent[] } {
  const bindingHash = checkpointHash(binding);
  const matched = checkpoints.filter((checkpoint) =>
    checkpoint.call.name === binding.toolName && checkpoint.bindingHash === bindingHash
  );
  const trace: PlatformAgentTraceEvent[] = [];
  for (const checkpoint of matched) {
    const common = {
      status: "completed" as const,
      toolName: binding.toolName,
      input: toolInput,
      output: checkpoint.call.resultPreview,
      resultRef: checkpoint.call.resultRef,
      metadata: {
        phase: "evidence",
        required: binding.required !== false,
        reusedConversationEvidence: true,
        sourceRunId: checkpoint.sourceRunId
      }
    };
    trace.push(reuseTrace("tool_execution", `Reusing authorized conversation evidence from ${binding.toolName}`, common));
    trace.push(reuseTrace("tool_result", checkpoint.call.resultSummary, common));
  }
  return { calls: matched.map((checkpoint) => checkpoint.call), trace };
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function reuseTrace(
  type: PlatformAgentTraceEvent["type"],
  title: string,
  patch: Omit<PlatformAgentTraceEvent, "id" | "type" | "createdAt" | "title">
): PlatformAgentTraceEvent {
  return { id: randomUUID(), type, createdAt: new Date().toISOString(), title, ...patch };
}
