// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PipelineToolActionEffect } from "../domain/pipelineToolActions";
import { usePipelineToolActionEffectHandler } from "./usePipelineToolActionEffectHandler";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;
let currentHandler: ((effect: PipelineToolActionEffect, targetLabel?: string) => boolean) | null = null;

afterEach(() => {
  if (root) {
    act(() => root?.unmount());
  }
  container?.remove();
  root = null;
  container = null;
  currentHandler = null;
  vi.clearAllMocks();
});

describe("usePipelineToolActionEffectHandler", () => {
  it("opens the parameters effect in the right panel", () => {
    const setOutputsCollapsed = vi.fn();
    const setOutputsPanelMode = vi.fn();
    const onNotice = vi.fn();
    renderEffectHandler({
      onNotice,
      parametersNotice: "Showing parameters",
      setOutputsCollapsed,
      setOutputsPanelMode
    });

    let handled = false;
    act(() => {
      handled = currentHandler?.({ kind: "openParametersPanel" }) ?? false;
    });

    expect(handled).toBe(true);
    expect(setOutputsCollapsed).toHaveBeenCalledWith(false);
    expect(setOutputsPanelMode).toHaveBeenCalledWith("parameters");
    expect(onNotice).toHaveBeenCalledWith("Showing parameters");
  });

  it("opens the custom functions effect in the right panel", () => {
    const setOutputsCollapsed = vi.fn();
    const setOutputsPanelMode = vi.fn();
    renderEffectHandler({ setOutputsCollapsed, setOutputsPanelMode });

    act(() => {
      currentHandler?.({ kind: "openCustomFunctionsPanel" });
    });

    expect(setOutputsCollapsed).toHaveBeenCalledWith(false);
    expect(setOutputsPanelMode).toHaveBeenCalledWith("customFunctions");
  });
});

function renderEffectHandler(
  overrides: Partial<Parameters<typeof usePipelineToolActionEffectHandler>[0]> = {}
) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  function Harness() {
    currentHandler = usePipelineToolActionEffectHandler({
      actionLabel: (actionId) => actionId,
      activeNode: null,
      activeNodeRequiredNotice: (actionLabel) => `Select a node before ${actionLabel}`,
      addDataReadyNotice: "Add data",
      assistExplainQuestion: "Explain this pipeline",
      beginJoinDraftFromNode: vi.fn(() => false),
      clearJoinState: vi.fn(),
      createLocalOutputForNode: vi.fn(() => false),
      currentSelectionLabel: "current selection",
      fitGraphToView: vi.fn(),
      graphNodes: [],
      layoutAppliedNotice: "Layout applied",
      onAssistQuestion: vi.fn(),
      onLayoutChanged: vi.fn(),
      onNotice: vi.fn(),
      openOutputTypeMenuForNode: vi.fn(() => false),
      openPipelineDataPicker: vi.fn(),
      openPipelineUploadDialog: vi.fn(),
      openTransformEditorForNode: vi.fn(() => false),
      removeLocalPipelineNode: vi.fn(() => false),
      removeUnavailableNotice: "Remove unavailable",
      parametersNotice: "Parameters opened",
      selectBatchInferenceNodeFor: vi.fn(() => false),
      setActionMenuOpen: vi.fn(),
      setActiveNodeId: vi.fn(),
      setModelPickerOpen: vi.fn(),
      setNodePositions: vi.fn(),
      setOutputTypeMenuOpen: vi.fn(),
      setOutputsCollapsed: vi.fn(),
      setOutputsPanelMode: vi.fn(),
      setPreviewCollapsed: vi.fn(),
      setPreviewTab: vi.fn(),
      setTransformEditorNodeId: vi.fn(),
      stageNotice: (actionLabel, targetLabel) => `${actionLabel} staged for ${targetLabel}`,
      startPipelineFromWelcome: vi.fn(),
      toolUnavailableNotice: (actionLabel) => `${actionLabel} unavailable`,
      ...overrides,
      beginUnionDraftFromNode: overrides.beginUnionDraftFromNode ?? vi.fn(() => false)
    });
    return null;
  }

  act(() => {
    root?.render(<Harness />);
  });
}
