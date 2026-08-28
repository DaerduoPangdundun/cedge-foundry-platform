// @vitest-environment happy-dom

import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  WorkflowLineageCustomColorGroup,
  WorkflowLineageGraphColorMode,
  WorkflowLineageGraphState,
  WorkflowLineagePresentationFrame,
  WorkflowLineageTextNode
} from "#shared/workflow-lineage";
import { createI18n } from "../../../../i18n";
import type { MessageKey } from "../../../../i18n";
import type { CanvasViewport, NodePosition } from "../../domain/WorkflowLineageModel";
import { useWorkflowLineagePresentation } from "./useWorkflowLineagePresentation";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type PresentationHook = ReturnType<typeof useWorkflowLineagePresentation>;
type HarnessState = {
  customColorGroups: WorkflowLineageCustomColorGroup[];
  graphColorMode: WorkflowLineageGraphColorMode;
  leftCollapsed: boolean;
  nodePositions: Record<string, NodePosition>;
  previewCollapsed: boolean;
  rightCollapsed: boolean;
  textNodes: WorkflowLineageTextNode[];
  viewport: CanvasViewport;
};

const mountedRoots: Array<{ host: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { host, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    host.remove();
  }
});

describe("useWorkflowLineagePresentation", () => {
  it("persists the official frame snapshot before exposing it locally", async () => {
    const persistGraphState = vi.fn<
      (graph: WorkflowLineageGraphState, successNotice: MessageKey) => Promise<boolean>
    >(async () => true);
    const harness = renderPresentationHarness(persistGraphState);

    await act(async () => {
      await harness.current.createPresentationFrame();
    });

    expect(persistGraphState).toHaveBeenCalledTimes(1);
    const persistedGraph = persistGraphState.mock.calls[0]?.[0] as WorkflowLineageGraphState;
    expect(persistedGraph.presentationFrames).toHaveLength(1);
    expect(persistedGraph.presentationFrames?.[0]).toMatchObject({
      name: "Frame (1)",
      colorMode: "custom",
      customColorGroups: [{
        id: "risk",
        name: "Risk",
        color: "#c23030",
        nodeIds: ["resource-one", "text-one"]
      }],
      nodePositions: { "resource-one": { x: 125, y: 240 } },
      textNodes: [{
        id: "text-one",
        markdown: "# Review",
        x: 30,
        y: 40,
        width: 260,
        height: 140,
        color: "#c23030"
      }],
      viewport: { x: -80, y: 45, zoom: 0.72 }
    });
    expect(harness.current.presentationFrames).toEqual(persistedGraph.presentationFrames);
    expect(harness.current.activePresentationFrameId).toBe(persistedGraph.presentationFrames?.[0]?.id);
  });

  it("does not leave phantom frames or edits when persistence fails", async () => {
    const persistGraphState = vi.fn<
      (graph: WorkflowLineageGraphState, successNotice: MessageKey) => Promise<boolean>
    >(async () => false);
    const harness = renderPresentationHarness(persistGraphState);

    await act(async () => {
      await harness.current.createPresentationFrame();
    });
    expect(harness.current.presentationFrames).toEqual([]);
    expect(harness.current.activePresentationFrameId).toBeNull();

    const existingFrame = presentationFrame("frame-one", "Frame (1)");
    act(() => harness.current.setPresentationFrames([existingFrame]));
    act(() => harness.current.startRenamingPresentationFrame(existingFrame));
    act(() => harness.current.setFrameNameDraft("Executive view"));
    await act(async () => {
      await harness.current.savePresentationFrameName();
    });
    expect(harness.current.presentationFrames[0]?.name).toBe("Frame (1)");
    expect(harness.current.renamingFrameId).toBe("frame-one");

    await act(async () => {
      await harness.current.removePresentationFrame("frame-one");
    });
    expect(harness.current.presentationFrames).toEqual([existingFrame]);
  });

  it("restores frame layout, colors, text and zoom without changing application panels", () => {
    const harness = renderPresentationHarness(vi.fn(async () => true));
    const frame = presentationFrame("frame-one", "Frame (1)");

    act(() => harness.current.applyPresentationFrame(frame));

    expect(harness.current.presentationMode).toBe(true);
    expect(harness.state()).toMatchObject({
      customColorGroups: frame.customColorGroups,
      graphColorMode: frame.colorMode,
      leftCollapsed: false,
      nodePositions: frame.nodePositions,
      previewCollapsed: false,
      rightCollapsed: false,
      textNodes: frame.textNodes,
      viewport: frame.viewport
    });

    act(() => harness.current.exitPresentationMode());
    expect(harness.state()).toMatchObject({
      leftCollapsed: false,
      previewCollapsed: false,
      rightCollapsed: false
    });
  });

  it("keeps generated names unique and selects an adjacent frame after deleting the active one", async () => {
    const persistGraphState = vi.fn<
      (graph: WorkflowLineageGraphState, successNotice: MessageKey) => Promise<boolean>
    >(async () => true);
    const harness = renderPresentationHarness(persistGraphState);
    const firstFrame = presentationFrame("frame-one", "Frame (1)");
    const secondFrame = presentationFrame("frame-two", "Frame (2)");

    act(() => {
      harness.current.setPresentationFrames([firstFrame, secondFrame]);
      harness.current.setActivePresentationFrameId(firstFrame.id);
    });
    await act(async () => {
      await harness.current.removePresentationFrame(firstFrame.id);
    });

    expect(harness.current.activePresentationFrameId).toBe(secondFrame.id);
    expect(harness.current.presentationFrames).toEqual([secondFrame]);

    await act(async () => {
      await harness.current.createPresentationFrame();
    });
    expect(harness.current.presentationFrames.map((frame) => frame.name))
      .toEqual(["Frame (2)", "Frame (3)"]);
  });
});

function renderPresentationHarness(
  persistGraphState: (graph: WorkflowLineageGraphState, successNotice: MessageKey) => Promise<boolean>
) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  mountedRoots.push({ host, root });
  let current: PresentationHook | undefined;
  let state: HarnessState | undefined;

  function Harness() {
    const [customColorGroups, setCustomColorGroups] = useState<WorkflowLineageCustomColorGroup[]>([{
      id: "risk",
      name: "Risk",
      color: "#c23030",
      nodeIds: ["resource-one", "text-one"]
    }]);
    const [graphColorMode, setGraphColorMode] = useState<WorkflowLineageGraphColorMode>("custom");
    const [leftCollapsed] = useState(false);
    const [nodePositions, setNodePositions] = useState<Record<string, NodePosition>>({
      "resource-one": { x: 125, y: 240 }
    });
    const [previewCollapsed] = useState(false);
    const [rightCollapsed] = useState(false);
    const [textNodes, setTextNodes] = useState<WorkflowLineageTextNode[]>([{
      id: "text-one",
      markdown: "# Review",
      x: 30,
      y: 40,
      width: 260,
      height: 140,
      color: "#c23030"
    }]);
    const [viewport, setViewport] = useState<CanvasViewport>({ x: -80, y: 45, zoom: 0.72 });
    state = {
      customColorGroups,
      graphColorMode,
      leftCollapsed,
      nodePositions,
      previewCollapsed,
      rightCollapsed,
      textNodes,
      viewport
    };
    const currentGraphState = (): WorkflowLineageGraphState => ({
      version: 3,
      colorMode: graphColorMode,
      customColorGroups,
      dependencyScope: "all",
      filter: "all",
      leftCollapsed,
      nodePositions,
      previewCollapsed,
      rightCollapsed,
      selectedNodeIds: [],
      textNodes,
      viewport
    });
    current = useWorkflowLineagePresentation({
      customColorGroups,
      currentGraphState,
      graphColorMode,
      graphSaved: true,
      i18n: createI18n("en-US"),
      nodePositions,
      persistGraphState,
      setCustomColorGroups,
      setEditingTextNodeId: vi.fn(),
      setGraphColorMode,
      setNodePositions,
      setNotice: vi.fn(),
      setSelectedNodeId: vi.fn(),
      setSelectedNodeIds: vi.fn(),
      setSelectedTextNodeId: vi.fn(),
      setTextNodeContextMenu: vi.fn(),
      setTextNodes,
      setViewport,
      textNodes,
      viewport
    });
    return null;
  }

  act(() => root.render(<Harness />));
  return {
    get current() {
      if (!current) throw new Error("Presentation hook did not render.");
      return current;
    },
    state() {
      if (!state) throw new Error("Presentation state did not render.");
      return state;
    }
  };
}

function presentationFrame(id: string, name: string): WorkflowLineagePresentationFrame {
  return {
    id,
    name,
    colorMode: "nodeType",
    customColorGroups: [{
      id: "frame-color",
      name: "Frame color",
      color: "#2d72d2",
      nodeIds: ["resource-one", "text-one"]
    }],
    nodePositions: { "resource-one": { x: 400, y: 500 } },
    textNodes: [{
      id: "text-one",
      markdown: "Frame note",
      x: 300,
      y: 350,
      width: 220,
      height: 120,
      color: "#2d72d2"
    }],
    viewport: { x: -160, y: 90, zoom: 1.15 }
  };
}
