import type {
  LogicBlockRunRecord,
  LogicFunctionDefinition,
  LogicFunctionRunRecord,
  LogicTraceEvent
} from "#shared/logic";
import { defaultLogicText } from "../models/platform_logic_text_model.js";
import { durationBetween, isoFromMs } from "../models/platform_logic_time.js";

export function buildTraceEvents(
  definition: LogicFunctionDefinition,
  blocks: LogicBlockRunRecord[],
  run: { runStatus: LogicFunctionRunRecord["status"]; startedAt: string; completedAt: string }
): LogicTraceEvent[] {
  const trace: LogicTraceEvent[] = [
    {
      id: "run.start",
      kind: "run",
      label: "Execution started",
      status: run.runStatus,
      startedAt: run.startedAt,
      completedAt: run.completedAt,
      durationMs: durationBetween(run.startedAt, run.completedAt),
      lane: "run",
      detail: defaultLogicText(definition.title, definition.id)
    }
  ];
  for (const block of blocks) {
    const blockStartedAt = block.startedAt ?? run.startedAt;
    const blockCompletedAt = block.completedAt ?? blockStartedAt;
    trace.push({
      id: `block.${block.blockId}`,
      kind: block.kind === "execute_function" && definition.toolBindings.length ? "tool" : "block",
      label: block.label ?? block.blockId,
      status: block.status,
      blockId: block.blockId,
      startedAt: blockStartedAt,
      completedAt: blockCompletedAt,
      durationMs: block.durationMs,
      lane: "logic",
      detail: block.summary,
      inputPreview: block.inputPreview,
      outputPreview: block.outputPreview
    });
    if (block.kind === "use_llm" && block.tokenUsage) {
      trace.push({
        id: `model.${block.blockId}`,
        kind: "model",
        label: block.tokenUsage.model,
        status: block.status,
        blockId: block.blockId,
        startedAt: isoFromMs(Date.parse(blockStartedAt) + 80),
        completedAt: isoFromMs(Math.max(Date.parse(blockStartedAt) + 80, Date.parse(blockCompletedAt) - 90)),
        durationMs: Math.max(0, (block.durationMs ?? 0) - 170),
        lane: "model",
        detail: "Model completion",
        tokenUsage: block.tokenUsage,
        outputPreview: block.outputPreview
      });
    }
  }
  return trace;
}
