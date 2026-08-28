import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  canvasWheelZoomFactor,
  canvasWorldSize,
  maxNodeDragX,
  nodeBoundsCenter,
  nodeDragPosition,
  nodeLogicalBounds,
  pipelineNodePositionsAfterDrag,
  pipelineNodesWithDragPreview,
  shouldZoomCanvasWheel,
  viewportForCenteredPoint,
  viewportForFitBounds,
  viewportForPan,
  viewportForScroll,
  viewportForZoom
} from "./pipelineCanvasController";
import type { CanvasPanState, NodeDragState, PipelineNode } from "../core/pipelineTypes";

const node: PipelineNode = {
  id: "node-1",
  kind: "source",
  label: "Orders",
  subtitle: "local source",
  status: "ready",
  x: 20,
  y: 30,
  payload: {
    id: "node-1",
    name: "Orders",
    kind: "local_store",
    status: "ready",
    runtime: "local_store",
    system: "Project files",
    description: "Orders",
    owner: "foundry-web",
    authMode: "local_runtime",
    ontologyDataSources: [],
    capabilities: [],
    syncIds: [],
    agentIds: [],
    webhookIds: [],
    health: {
      configured: true,
      diagnostics: []
    }
  },
  provenance: {
    sourceContract: "test",
    confidence: "derived"
  }
};

describe("pipelineCanvasController", () => {
  it("keeps zoom anchored to the same world point and clamps limits", () => {
    expect(viewportForZoom({ x: 10, y: 20, zoom: 1 }, 2, { x: 110, y: 120 })).toEqual({
      x: -70,
      y: -60,
      zoom: 1.8
    });
    expect(viewportForZoom({ x: 0, y: 0, zoom: 1 }, 0.1, { x: 50, y: 50 }).zoom).toBe(0.55);
  });

  it("fits measured node bounds into the canvas", () => {
    const viewport = viewportForFitBounds([
      { left: 100, right: 300, top: 100, bottom: 200, centerY: 150 },
      { left: 500, right: 700, top: 350, bottom: 450, centerY: 400 }
    ], { width: 1000, height: 700 });

    expect(viewport).toEqual({
      x: 0,
      y: 6.25,
      zoom: 1.25
    });
    expect(viewportForFitBounds([], { width: 1000, height: 700 })).toBeNull();
  });

  it("derives fallback bounds and centers nodes", () => {
    const worldSize = canvasWorldSize({ canvasWidth: 800, canvasHeight: 600, worldWidth: 1000 });
    const bounds = nodeLogicalBounds(node, worldSize);

    expect(worldSize).toEqual({ width: 1000, height: 600 });
    expect(bounds).toEqual({
      left: 200,
      right: 385,
      top: 180,
      bottom: 228,
      centerY: 204
    });
    expect(nodeBoundsCenter(node, worldSize, bounds)).toEqual({ x: 292.5, y: 204 });
    expect(viewportForCenteredPoint({ x: 0, y: 0, zoom: 1.2 }, { width: 800, height: 600 }, { x: 200, y: 150 })).toEqual({
      x: 160,
      y: 120,
      zoom: 1.2
    });
  });

  it("calculates node drag and pan movement", () => {
    const drag: NodeDragState = {
      nodeId: "node-1",
      pointerId: 7,
      startClientX: 0,
      startClientY: 0,
      originX: 20,
      originY: 30,
      maxX: 80,
      moved: false
    };
    const pan: CanvasPanState = {
      pointerId: 7,
      startClientX: 0,
      startClientY: 0,
      originX: 10,
      originY: 15,
      moved: false
    };

    expect(maxNodeDragX(200, 1000)).toBe(80);
    expect(nodeDragPosition(drag, { x: 100, y: -60 }, 1, { width: 1000, height: 600 })).toEqual({ x: 30, y: 20 });
    expect(nodeDragPosition(drag, { x: -600, y: 0 }, 1, { width: 1000, height: 600 })).toEqual({ x: -40, y: 30 });
    expect(nodeDragPosition(drag, { x: 900, y: 0 }, 1, { width: 1000, height: 600 })).toEqual({ x: 110, y: 30 });
    expect(nodeDragPosition(drag, { x: 0, y: -600 }, 1, { width: 1000, height: 600 })).toEqual({ x: 20, y: -70 });
    expect(nodeDragPosition(drag, { x: 0, y: 840 }, 1, { width: 1000, height: 600 })).toEqual({ x: 20, y: 170 });
    expect(nodeDragPosition(drag, { x: Number.NaN, y: Number.POSITIVE_INFINITY }, Number.POSITIVE_INFINITY, { width: 1000, height: 600 })).toEqual({
      x: 20,
      y: 30
    });
    expect(viewportForPan({ x: 0, y: 0, zoom: 1.4 }, pan, { x: 12, y: -8 })).toEqual({ x: 22, y: 7, zoom: 1.4 });
    expect(viewportForScroll({ x: 10, y: 20, zoom: 1.1 }, { x: 3, y: -5 })).toEqual({ x: 7, y: 25, zoom: 1.1 });
  });

  it("keeps drag movement transient until one committed workspace update", () => {
    const preview = {
      nodeId: "node-1",
      position: { x: 8, y: 46 }
    };
    const previewNodes = pipelineNodesWithDragPreview([node], preview);
    const originalPositions = { "node-1": { x: 20, y: 30 } };

    expect(previewNodes[0]).toMatchObject({ id: "node-1", x: 8, y: 46 });
    expect(node).toMatchObject({ x: 20, y: 30 });
    expect(pipelineNodePositionsAfterDrag(originalPositions, preview)).toEqual({
      "node-1": { x: 8, y: 46 }
    });
  });

  it("keeps high-frequency pointer movement outside durable workspace state", () => {
    const source = readFileSync(
      new URL("./usePipelineCanvasController.ts", import.meta.url),
      "utf8"
    );
    const pointerMoveSource = source.slice(
      source.indexOf("const handleNodePointerMove"),
      source.indexOf("const finishNodeDrag")
    );
    const finishDragSource = source.slice(
      source.indexOf("const finishNodeDrag"),
      source.indexOf("const consumeSuppressedNodeClick")
    );

    expect(pointerMoveSource).toContain("setDragPreview(preview)");
    expect(pointerMoveSource).not.toContain("setNodePositions(");
    expect(finishDragSource).toContain("onNodePositionCommit();");
    expect(finishDragSource).toContain("setNodePositions((current)");
    expect(finishDragSource).toContain("pipelineNodePositionsAfterDrag");
  });

  it("classifies wheel gestures", () => {
    expect(shouldZoomCanvasWheel({ ctrlKey: false, deltaX: 2, deltaY: 10 })).toBe(true);
    expect(shouldZoomCanvasWheel({ ctrlKey: true, deltaX: 20, deltaY: 1 })).toBe(true);
    expect(shouldZoomCanvasWheel({ ctrlKey: false, deltaX: 20, deltaY: 1 })).toBe(false);
    expect(canvasWheelZoomFactor(10)).toBe(0.92);
    expect(canvasWheelZoomFactor(-10)).toBe(1.08);
  });
});
