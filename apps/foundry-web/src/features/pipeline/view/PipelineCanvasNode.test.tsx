// @vitest-environment happy-dom
import { createElement } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { I18nApi } from "../../../i18n";
import { pipelineNodeDisplayLabels } from "../graph/pipelineNodeDisplayModel";
import type { PipelineNode } from "../core/pipelineTypes";
import { PipelineCanvasNode } from "./PipelineCanvasNode";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Icon: ({ icon }: { icon: string }) => createElement("span", { "data-icon": icon })
}));

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root) {
    act(() => root?.unmount());
  }
  container?.remove();
  root = null;
  container = null;
  vi.clearAllMocks();
});

describe("PipelineCanvasNode", () => {
  it("opens the node context menu from a direct right click", () => {
    const openNodeContextMenuFromNode = vi.fn();
    renderNode({ openNodeContextMenuFromNode });

    const node = container?.querySelector("[data-node-id='sync-parts']");
    expect(node).toBeInstanceOf(HTMLDivElement);
    const event = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: 44,
      clientY: 52
    });

    act(() => {
      node?.dispatchEvent(event);
    });

    expect(openNodeContextMenuFromNode).toHaveBeenCalledTimes(1);
    expect(openNodeContextMenuFromNode.mock.calls[0]?.[1]).toMatchObject({ id: "sync-parts" });
  });

  it("marks nodes that match the canvas search query", () => {
    renderNode({ searchQuery: "bom" });

    expect(container?.querySelector("[data-node-id='sync-parts']")?.classList.contains("search-match")).toBe(true);
    expect(container?.querySelector("[data-node-id='sync-parts']")?.classList.contains("search-dimmed")).toBe(false);
  });

  it("dims nodes that do not match the canvas search query", () => {
    renderNode({ searchQuery: "cad" });

    expect(container?.querySelector("[data-node-id='sync-parts']")?.classList.contains("search-dimmed")).toBe(true);
    expect(container?.querySelector("[data-node-id='sync-parts']")?.classList.contains("search-match")).toBe(false);
  });

  it("extends the official transform-board selection with Shift + Down Arrow", () => {
    const extendTransformBoardSelection = vi.fn(() => "transform-2");
    renderNode({ extendTransformBoardSelection, selectedAsTransformBoard: true });
    const node = container?.querySelector("[data-node-id='sync-parts']");

    act(() => {
      node?.dispatchEvent(new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "ArrowDown",
        shiftKey: true
      }));
    });

    expect(extendTransformBoardSelection).toHaveBeenCalledWith("sync-parts", "down");
    expect(node?.getAttribute("aria-pressed")).toBe("true");
  });

  it("expands an official collapsed color group on double click", () => {
    const onExpandColorGroup = vi.fn();
    renderNode({ node: colorGroupNode(), onExpandColorGroup });
    const node = container?.querySelector("[data-node-id='color-group:blue']");

    act(() => {
      node?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });

    expect(onExpandColorGroup).toHaveBeenCalledWith("blue");
  });
});

function renderNode({
  extendTransformBoardSelection = vi.fn(() => null),
  node = syncNode(),
  onExpandColorGroup = vi.fn(),
  openNodeContextMenuFromNode = vi.fn(),
  searchQuery,
  selectedAsTransformBoard = false
}: {
  extendTransformBoardSelection?: (nodeId: string, direction: "down" | "up") => string | null;
  node?: PipelineNode;
  onExpandColorGroup?: (color: "blue" | "green" | "orange" | "purple" | "gray") => void;
  openNodeContextMenuFromNode?: (event: ReactMouseEvent<HTMLDivElement>, node: PipelineNode) => void;
  searchQuery?: string;
  selectedAsTransformBoard?: boolean;
}) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <PipelineCanvasNode
        activeNodeId={null}
        centerNode={vi.fn()}
        consumeSuppressedNodeClick={() => false}
        draggingNodeId={null}
        extendTransformBoardSelection={extendTransformBoardSelection}
        finishNodeDrag={vi.fn()}
        handleNodeClick={vi.fn()}
        handleNodePointerDown={vi.fn()}
        handleNodePointerMove={vi.fn()}
        i18n={testI18n()}
        joinConfig={null}
        joinDraft={null}
        node={node}
        nodeDisplayLabels={pipelineNodeDisplayLabels(testI18n())}
        nodeRefs={{ current: {} }}
        openNodeContextMenuFromButton={vi.fn()}
        openNodeContextMenuFromNode={openNodeContextMenuFromNode}
        onExpandColorGroup={onExpandColorGroup}
        searchQuery={searchQuery}
        selectedAsTransformBoard={selectedAsTransformBoard}
        syncReadMode="snapshot"
      />
    );
  });
}

function colorGroupNode(): PipelineNode {
  return {
    ...syncNode(),
    id: "color-group:blue",
    label: "Blue group",
    provenance: {
      confidence: "derived",
      sourceContract: "pipeline_color_group_view"
    }
  };
}

function syncNode(): PipelineNode {
  return {
    id: "sync-parts",
    kind: "sync",
    label: "Windchill parts and BOM",
    payload: { mode: "batch" },
    status: "ready",
    syncId: "sync-parts",
    x: 10,
    y: 20
  } as PipelineNode;
}

function testI18n(): I18nApi {
  const labels: Record<string, string> = {
    "pipeline.columnsCount": "1 column",
    "pipeline.context.menu": "Pipeline node context menu",
    "pipeline.context.readMode.incremental": "Incremental",
    "pipeline.context.readMode.snapshot": "Snapshot",
    "pipeline.noSchema": "No schema",
    "pipeline.outputsCount": "1 output",
    "pipeline.preview.joinedDataset": "Joined dataset",
    "pipeline.schemaError": "Schema error"
  };
  return {
    locale: "en-US",
    number: (value: number) => String(value),
    t: (key: string) => labels[key] ?? key
  } as I18nApi;
}
