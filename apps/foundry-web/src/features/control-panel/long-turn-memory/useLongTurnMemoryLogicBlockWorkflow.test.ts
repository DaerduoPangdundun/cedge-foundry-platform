import type { Dispatch, SetStateAction } from "react";
import { describe, expect, it } from "vitest";
import type { useI18n } from "../../../i18n/context";
import type {
  LogicActionBindingKey,
  LogicBlockOption,
  LogicDiagnosticsPanel,
  LogicInputKey
} from "./longTurnMemoryDemoModel";
import { useLongTurnMemoryLogicBlockWorkflow } from "./useLongTurnMemoryLogicBlockWorkflow";

const i18n = {
  t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key
} as ReturnType<typeof useI18n>;

type LogicBlockWorkflowState = {
  activeLogicInput: LogicInputKey;
  logicActionBindingMenu: LogicActionBindingKey | null;
  logicActionBindings: Record<LogicActionBindingKey, string>;
  logicAssistantAppliedFixes: Record<LogicInputKey, boolean>;
  logicBlockPickerOpen: boolean;
  logicBlockPreviewOption: LogicBlockOption | null;
  logicDiagnosticsPanel: LogicDiagnosticsPanel;
  logicExpressionMenuOpen: boolean;
  logicFunctionInputMenuOpen: boolean;
  logicInputOrder: LogicInputKey[];
  logicInsertedBlock: LogicBlockOption | null;
  logicInsertedBlockExpression: string;
  logicInsertedBlockItemCount: number;
  logicPreviewOutputValue: string;
  logicSelectedFunctionBlock: LogicBlockOption | null;
};

const createAgentMemoryBlock: LogicBlockOption = {
  category: "action",
  icon: "cube-add",
  id: "create-agent-memory",
  section: "Action",
  title: "Create Agent Memory"
};

const functionBlock: LogicBlockOption = {
  category: "function",
  icon: "function",
  id: "text-embedding-ada-002-primary",
  section: "Function",
  title: "text-embedding-ada-002"
};

function applyAction<T>(current: T, action: SetStateAction<T>): T {
  return typeof action === "function" ? (action as (previous: T) => T)(current) : action;
}

function createWorkflow(overrides: Partial<LogicBlockWorkflowState> = {}) {
  const state: LogicBlockWorkflowState = {
    activeLogicInput: "memoryText",
    logicActionBindingMenu: "embedding",
    logicActionBindings: {
      memoryText: "oldMemoryText",
      embedding: "",
      memoryTitle: "oldMemoryTitle"
    },
    logicAssistantAppliedFixes: { memoryText: false, memoryTitle: false },
    logicBlockPickerOpen: true,
    logicBlockPreviewOption: createAgentMemoryBlock,
    logicDiagnosticsPanel: "problems",
    logicExpressionMenuOpen: true,
    logicFunctionInputMenuOpen: true,
    logicInputOrder: ["memoryText", "memoryTitle"],
    logicInsertedBlock: createAgentMemoryBlock,
    logicInsertedBlockExpression: "",
    logicInsertedBlockItemCount: 3,
    logicPreviewOutputValue: "",
    logicSelectedFunctionBlock: null,
    ...overrides
  };
  const set = <Key extends keyof LogicBlockWorkflowState>(key: Key): Dispatch<SetStateAction<LogicBlockWorkflowState[Key]>> => (
    action
  ) => {
    state[key] = applyAction(state[key], action);
  };
  const workflow = useLongTurnMemoryLogicBlockWorkflow({
    embeddingOutputReference: "text-embedding-ada-002.embeddings",
    i18n,
    logicInputVariableName: "memoryBody",
    logicInsertedBlock: state.logicInsertedBlock,
    logicMemoryTitleInput: "memoryHeading",
    logicMemoryTitleInputAdded: true,
    setActiveLogicInput: set("activeLogicInput"),
    setLogicActionBindingMenu: set("logicActionBindingMenu"),
    setLogicActionBindings: set("logicActionBindings"),
    setLogicAssistantAppliedFixes: set("logicAssistantAppliedFixes"),
    setLogicBlockPickerOpen: set("logicBlockPickerOpen"),
    setLogicBlockPreviewOption: set("logicBlockPreviewOption"),
    setLogicDiagnosticsPanel: set("logicDiagnosticsPanel"),
    setLogicExpressionMenuOpen: set("logicExpressionMenuOpen"),
    setLogicFunctionInputMenuOpen: set("logicFunctionInputMenuOpen"),
    setLogicInputOrder: set("logicInputOrder"),
    setLogicInsertedBlock: set("logicInsertedBlock"),
    setLogicInsertedBlockExpression: set("logicInsertedBlockExpression"),
    setLogicInsertedBlockItemCount: set("logicInsertedBlockItemCount"),
    setLogicPreviewOutputValue: set("logicPreviewOutputValue"),
    setLogicSelectedFunctionBlock: set("logicSelectedFunctionBlock")
  });

  return { state, workflow };
}

describe("useLongTurnMemoryLogicBlockWorkflow", () => {
  it("applies assistant fixes to the selected Logic input", () => {
    const { state, workflow } = createWorkflow();

    workflow.applyLogicAssistantFix("memoryTitle");

    expect(state.activeLogicInput).toBe("memoryTitle");
    expect(state.logicAssistantAppliedFixes).toEqual({ memoryText: false, memoryTitle: true });
    expect(state.logicDiagnosticsPanel).toBe("trace");
    expect(state.logicPreviewOutputValue).toBe("aipControl.longTurnMemory.logicAssistantMemoryTitleApplied");
  });

  it("inserts function blocks as selected embedding providers", () => {
    const { state, workflow } = createWorkflow();

    workflow.insertLogicBlock(functionBlock);

    expect(state.logicSelectedFunctionBlock).toBe(functionBlock);
    expect(state.logicActionBindings.embedding).toBe("text-embedding-ada-002.embeddings");
    expect(state.logicFunctionInputMenuOpen).toBe(false);
    expect(state.logicActionBindingMenu).toBeNull();
    expect(state.logicBlockPickerOpen).toBe(false);
    expect(state.logicBlockPreviewOption).toBeNull();
    expect(state.logicPreviewOutputValue).toContain("\"block\":\"text-embedding-ada-002\"");
  });

  it("inserts Create Agent Memory blocks and binds visible inputs", () => {
    const { state, workflow } = createWorkflow();

    workflow.insertLogicBlock(createAgentMemoryBlock);

    expect(state.logicInsertedBlock).toBe(createAgentMemoryBlock);
    expect(state.logicInsertedBlockExpression).toBe("memoryText, memoryTitle");
    expect(state.logicInsertedBlockItemCount).toBe(1);
    expect(state.logicExpressionMenuOpen).toBe(false);
    expect(state.logicFunctionInputMenuOpen).toBe(false);
    expect(state.logicActionBindingMenu).toBeNull();
    expect(state.logicBlockPickerOpen).toBe(false);
    expect(state.logicBlockPreviewOption).toBeNull();
    expect(state.logicActionBindings).toEqual({
      memoryText: "memoryBody",
      embedding: "text-embedding-ada-002.embeddings",
      memoryTitle: "memoryHeading"
    });
    expect(state.logicAssistantAppliedFixes).toEqual({ memoryText: true, memoryTitle: true });
    expect(state.logicDiagnosticsPanel).toBe("trace");
  });

  it("updates action bindings with user-facing feedback", () => {
    const { state, workflow } = createWorkflow();

    workflow.updateLogicActionBinding("memoryText", "");

    expect(state.logicActionBindings.memoryText).toBe("");
    expect(state.logicActionBindingMenu).toBeNull();
    expect(state.logicPreviewOutputValue).toContain("aipControl.longTurnMemory.logicActionBindingUpdated");
    expect(state.logicPreviewOutputValue).toContain("aipControl.longTurnMemory.noValueSet");
  });

  it("selects expressions and moves visible inputs through derived helpers", () => {
    const { state, workflow } = createWorkflow();

    workflow.selectLogicExpression("memoryTitle");
    expect(state.logicInsertedBlockExpression).toBe("memoryHeading");
    expect(state.activeLogicInput).toBe("memoryTitle");
    expect(state.logicExpressionMenuOpen).toBe(false);
    expect(state.logicPreviewOutputValue).toContain("\"expression\":\"memoryHeading\"");

    workflow.moveLogicInput("memoryTitle");
    expect(state.activeLogicInput).toBe("memoryTitle");
    expect(state.logicInputOrder).toEqual(["memoryTitle", "memoryText"]);
  });
});

