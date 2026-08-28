import type { Dispatch, SetStateAction } from "react";
import type { LogicFunctionPreviewResponse } from "#shared/logic";
import { apiPost } from "../../../shared/api";
import { serviceAccountErrorMessage } from "../shared/utils";
import {
  buildEmbeddingPreviewDefinition,
  createAgentMemoryPreviewOutput,
  RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID,
  type LogicActionBindingKey,
  type LogicDiagnosticsPanel,
  type LogicInputKey,
  type LogicPreviewRun
} from "./longTurnMemoryLogicDemoModel";
import { appendLogicPreviewRun } from "./longTurnMemoryLogicDerivedState";

type ApiPost = <Response>(path: string, body?: unknown) => Promise<Response>;
type StateSetter<T> = Dispatch<SetStateAction<T>>;

type LogicPreviewWorkflowOptions = {
  api?: ApiPost;
  createAgentMemorySelected: boolean;
  logicActionBindings: Record<LogicActionBindingKey, string>;
  logicPreviewMemoryText: string;
  logicPreviewMemoryTitle: string;
  logicPreviewSaveInputs: boolean;
  now?: () => string;
  setLogicDebuggerVisible: StateSetter<boolean>;
  setLogicDiagnosticsPanel: StateSetter<LogicDiagnosticsPanel>;
  setLogicPreviewError: StateSetter<string | null>;
  setLogicPreviewOutputValue: StateSetter<string>;
  setLogicPreviewRunning: StateSetter<boolean>;
  setLogicPreviewRuns: StateSetter<LogicPreviewRun[]>;
  visibleLogicInputOrder: LogicInputKey[];
};

export async function runLogicPreviewWorkflow({
  api = apiPost,
  createAgentMemorySelected,
  logicActionBindings,
  logicPreviewMemoryText,
  logicPreviewMemoryTitle,
  logicPreviewSaveInputs,
  now,
  setLogicDebuggerVisible,
  setLogicDiagnosticsPanel,
  setLogicPreviewError,
  setLogicPreviewOutputValue,
  setLogicPreviewRunning,
  setLogicPreviewRuns,
  visibleLogicInputOrder
}: LogicPreviewWorkflowOptions): Promise<void> {
  const memoryTitle = logicPreviewMemoryTitle.trim() || "Untitled memory";
  const memoryText = logicPreviewMemoryText.trim();
  const completedAt = now?.() ?? new Date().toISOString();

  setLogicPreviewRunning(true);
  setLogicPreviewError(null);
  setLogicDiagnosticsPanel("trace");
  setLogicDebuggerVisible(true);

  try {
    const response = await api<LogicFunctionPreviewResponse>("/api/logic/previews", {
      function: buildEmbeddingPreviewDefinition(visibleLogicInputOrder),
      input: {
        memoryText,
        memoryTitle
      },
      mode: "read_only",
      dryRun: true
    });
    const embeddingBlock = response.run.blocks.find((block) => block.blockId === RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID);
    const output = JSON.stringify(
      createAgentMemorySelected
        ? createAgentMemoryPreviewOutput(logicActionBindings, {
            embeddingPreview: embeddingBlock?.outputPreview,
            memoryText,
            memoryTitle
          })
        : embeddingBlock?.outputPreview ?? response.run.outputs,
      null,
      2
    );
    setLogicPreviewOutputValue(output);
    if (logicPreviewSaveInputs) {
      setLogicPreviewRuns((runs) => appendLogicPreviewRun(runs, {
        memoryText,
        memoryTitle,
        output,
        completedAt
      }));
    }
  } catch (previewError) {
    const message = serviceAccountErrorMessage(previewError, "Logic preview failed");
    const output = JSON.stringify({ ok: false, error: message }, null, 2);
    setLogicPreviewError(message);
    setLogicPreviewOutputValue(output);
    if (logicPreviewSaveInputs) {
      setLogicPreviewRuns((runs) => appendLogicPreviewRun(runs, {
        memoryText,
        memoryTitle,
        output,
        completedAt
      }));
    }
  } finally {
    setLogicPreviewRunning(false);
  }
}
