import { describe, expect, it, vi } from "vitest";
import type { LogicFunctionPreviewResponse } from "#shared/logic";
import type {
  LogicActionBindingKey,
  LogicDiagnosticsPanel,
  LogicPreviewRun
} from "./longTurnMemoryDemoModel";
import { RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID } from "./longTurnMemoryDemoModel";
import { runLogicPreviewWorkflow } from "./longTurnMemoryLogicPreviewWorkflow";

type PreviewState = {
  logicDebuggerVisible: boolean;
  logicDiagnosticsPanel: LogicDiagnosticsPanel;
  logicPreviewError: string | null;
  logicPreviewOutputValue: string;
  logicPreviewRunning: boolean;
  logicPreviewRuns: LogicPreviewRun[];
};

function applyAction<T>(current: T, action: T | ((previous: T) => T)): T {
  return typeof action === "function" ? (action as (previous: T) => T)(current) : action;
}

function createState(overrides: Partial<PreviewState> = {}) {
  const state: PreviewState = {
    logicDebuggerVisible: false,
    logicDiagnosticsPanel: null,
    logicPreviewError: "previous error",
    logicPreviewOutputValue: "",
    logicPreviewRunning: false,
    logicPreviewRuns: [],
    ...overrides
  };

  const set = <Key extends keyof PreviewState>(key: Key) => (
    action: PreviewState[Key] | ((previous: PreviewState[Key]) => PreviewState[Key])
  ) => {
    state[key] = applyAction(state[key], action);
  };

  return { state, set };
}

function previewResponse(outputPreview: unknown): LogicFunctionPreviewResponse {
  return ({
    ok: true,
    preview: true,
    generatedAt: "2026-06-18T00:00:00.000Z",
    run: {
      outputs: {
        fallback: true
      },
      blocks: [{
        blockId: RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID,
        outputPreview
      }]
    }
  } as unknown) as LogicFunctionPreviewResponse;
}

function baseOptions({
  api,
  createAgentMemorySelected = false,
  logicPreviewSaveInputs = true,
  set
}: {
  api: Parameters<typeof runLogicPreviewWorkflow>[0]["api"];
  createAgentMemorySelected?: boolean;
  logicPreviewSaveInputs?: boolean;
  set: ReturnType<typeof createState>["set"];
}): Parameters<typeof runLogicPreviewWorkflow>[0] {
  return {
    api,
    createAgentMemorySelected,
    logicActionBindings: {
      memoryText: "memoryText",
      embedding: "text-embedding-ada-002.embeddings",
      memoryTitle: "memoryTitle"
    } satisfies Record<LogicActionBindingKey, string>,
    logicPreviewMemoryText: "  Sample memory text  ",
    logicPreviewMemoryTitle: "",
    logicPreviewSaveInputs,
    now: () => "2026-06-18T00:00:00.000Z",
    setLogicDebuggerVisible: set("logicDebuggerVisible"),
    setLogicDiagnosticsPanel: set("logicDiagnosticsPanel"),
    setLogicPreviewError: set("logicPreviewError"),
    setLogicPreviewOutputValue: set("logicPreviewOutputValue"),
    setLogicPreviewRunning: set("logicPreviewRunning"),
    setLogicPreviewRuns: set("logicPreviewRuns"),
    visibleLogicInputOrder: ["memoryText", "memoryTitle"]
  };
}

describe("runLogicPreviewWorkflow", () => {
  it("runs the preview API and records the embedding output", async () => {
    const { state, set } = createState();
    const api = vi.fn().mockResolvedValue(previewResponse({
      embeddings: [0.1, 0.2]
    }));

    await runLogicPreviewWorkflow(baseOptions({ api, set }));

    expect(api).toHaveBeenCalledWith("/api/logic/previews", expect.objectContaining({
      input: {
        memoryText: "Sample memory text",
        memoryTitle: "Untitled memory"
      },
      mode: "read_only",
      dryRun: true
    }));
    expect(state.logicDebuggerVisible).toBe(true);
    expect(state.logicDiagnosticsPanel).toBe("trace");
    expect(state.logicPreviewError).toBeNull();
    expect(state.logicPreviewRunning).toBe(false);
    expect(JSON.parse(state.logicPreviewOutputValue)).toEqual({
      embeddings: [0.1, 0.2]
    });
    expect(state.logicPreviewRuns).toEqual([{
      memoryText: "Sample memory text",
      memoryTitle: "Untitled memory",
      output: state.logicPreviewOutputValue,
      completedAt: "2026-06-18T00:00:00.000Z"
    }]);
  });

  it("builds create-agent-memory action preview output when selected", async () => {
    const { state, set } = createState();
    const api = vi.fn().mockResolvedValue(previewResponse({
      embeddings: [0.3]
    }));

    await runLogicPreviewWorkflow(baseOptions({
      api,
      createAgentMemorySelected: true,
      logicPreviewSaveInputs: false,
      set
    }));

    expect(JSON.parse(state.logicPreviewOutputValue)).toMatchObject({
      proposed: true,
      actionTypeId: "create-agent-memory",
      input: {
        memoryText: "Sample memory text",
        memoryTitle: "Untitled memory"
      },
      outputPreview: {
        objectType: "AgentMemory",
        operation: "create",
        embeddingPreview: {
          embeddings: [0.3]
        }
      }
    });
    expect(state.logicPreviewRuns).toEqual([]);
  });

  it("records preview errors as output and saved run history", async () => {
    const { state, set } = createState();
    const api = vi.fn().mockRejectedValue(new Error("Preview unavailable"));

    await runLogicPreviewWorkflow(baseOptions({ api, set }));

    expect(state.logicPreviewError).toBe("Preview unavailable");
    expect(JSON.parse(state.logicPreviewOutputValue)).toEqual({
      ok: false,
      error: "Preview unavailable"
    });
    expect(state.logicPreviewRunning).toBe(false);
    expect(state.logicPreviewRuns[0]).toMatchObject({
      memoryText: "Sample memory text",
      memoryTitle: "Untitled memory",
      output: state.logicPreviewOutputValue,
      completedAt: "2026-06-18T00:00:00.000Z"
    });
  });
});
