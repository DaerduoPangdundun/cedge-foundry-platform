// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorkshopMapDrawingRuntime } from "./useWorkshopMapDrawing";
import { useWorkshopMapDrawing } from "./useWorkshopMapDrawing";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

describe("Workshop Map drawing runtime", () => {
  it("keeps the search Shape until results are added, then completes the operation", () => {
    const onSearchWithin = vi.fn();
    const onDrawnShapeChange = vi.fn();
    const map = {
      addLayer: vi.fn(), addSource: vi.fn(), getLayer: vi.fn(() => undefined),
      getSource: vi.fn(() => undefined), isStyleLoaded: vi.fn(() => true),
      off: vi.fn(), on: vi.fn(), queryRenderedFeatures: vi.fn(() => [])
    };
    let runtime: WorkshopMapDrawingRuntime | null = null;
    function Harness() {
      runtime = useWorkshopMapDrawing({
        configuration: {
          enabled: true,
          outputType: "geojson_feature",
          geospatialObjectSearchEnabled: true,
          clearShapesAfterOperation: true
        },
        initialShapesOutput: JSON.stringify({
          type: "Feature",
          id: "shape-1",
          geometry: { type: "Point", coordinates: [103.8, 1.2] },
          properties: { id: "shape-1", kind: "point", color: "#137cbd", opacity: 0.25 }
        }),
        mapRef: { current: map } as never,
        mapState: "ready",
        onDrawnShapeChange,
        onSearchWithin
      });
      return null;
    }
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root?.render(<Harness />));
    const currentRuntime = (): WorkshopMapDrawingRuntime | null => runtime;
    act(() => currentRuntime()?.select("shape-1"));
    act(() => currentRuntime()?.searchWithin());
    expect(onSearchWithin).toHaveBeenCalledWith(expect.objectContaining({ id: "shape-1" }));
    expect(currentRuntime()?.shapes).toHaveLength(1);
    act(() => currentRuntime()?.completeOperation());
    expect(currentRuntime()?.shapes).toEqual([]);
    expect(onDrawnShapeChange).toHaveBeenCalledTimes(1);
  });

  it("clears the consumed Shape after select-intersecting when configured", () => {
    const onSelectIntersecting = vi.fn();
    const onDrawnShapeChange = vi.fn();
    const map = {
      addLayer: vi.fn(),
      addSource: vi.fn(),
      getLayer: vi.fn(() => undefined),
      getSource: vi.fn(() => undefined),
      isStyleLoaded: vi.fn(() => true),
      off: vi.fn(),
      on: vi.fn(),
      queryRenderedFeatures: vi.fn(() => [])
    };
    let runtime: WorkshopMapDrawingRuntime | null = null;

    function Harness() {
      runtime = useWorkshopMapDrawing({
        configuration: {
          enabled: true,
          outputType: "geojson",
          shapeBasedSelectionEnabled: true,
          clearShapesAfterOperation: true
        },
        initialShapesOutput: JSON.stringify({
          type: "FeatureCollection",
          features: [{
            type: "Feature",
            id: "shape-1",
            geometry: { type: "Point", coordinates: [103.8, 1.2] },
            properties: {
              id: "shape-1",
              kind: "point",
              color: "#137cbd",
              opacity: 0.25
            }
          }]
        }),
        mapRef: { current: map } as never,
        mapState: "ready",
        onDrawnShapeChange,
        onSelectIntersecting
      });
      return null;
    }

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root?.render(<Harness />));
    const currentRuntime = (): WorkshopMapDrawingRuntime | null => runtime;
    expect(currentRuntime()?.shapes).toHaveLength(1);

    act(() => currentRuntime()?.select("shape-1"));
    expect(currentRuntime()?.selectedShapeId).toBe("shape-1");
    act(() => currentRuntime()?.selectIntersecting());

    expect(onSelectIntersecting).toHaveBeenCalledWith(expect.objectContaining({ id: "shape-1" }));
    expect(currentRuntime()?.shapes).toEqual([]);
    expect(currentRuntime()?.selectedShapeId).toBeNull();
    expect(onDrawnShapeChange).toHaveBeenCalledTimes(1);
  });

  it("drags a selected Shape vertex and emits the modified geometry", () => {
    const handlers = new Map<string, (event?: never) => void>();
    const canvas = document.createElement("canvas");
    const dragPan = { disable: vi.fn(), enable: vi.fn() };
    const onDrawnShapeChange = vi.fn();
    const onShapesOutputChange = vi.fn();
    const map = {
      addLayer: vi.fn(),
      addSource: vi.fn(),
      dragPan,
      getCanvas: vi.fn(() => canvas),
      getLayer: vi.fn(() => ({})),
      getSource: vi.fn(() => undefined),
      isStyleLoaded: vi.fn(() => true),
      off: vi.fn((event: string) => handlers.delete(event)),
      on: vi.fn((event: string, handler: (event?: never) => void) => handlers.set(event, handler)),
      queryRenderedFeatures: vi.fn(() => [{
        properties: { id: "shape-1", shapeId: "shape-1", vertexKey: "line:1" }
      }])
    };
    const mapReference = { current: map } as never;
    let runtime: WorkshopMapDrawingRuntime | null = null;

    function Harness() {
      runtime = useWorkshopMapDrawing({
        configuration: {
          enabled: true,
          outputType: "geojson_feature",
          shapeEditingEnabled: true
        },
        initialShapesOutput: JSON.stringify({
          type: "Feature",
          id: "shape-1",
          geometry: {
            type: "LineString",
            coordinates: [[103.8, 1.2], [103.9, 1.3]]
          },
          properties: {
            id: "shape-1",
            kind: "line",
            color: "#137cbd",
            opacity: 0.25
          }
        }),
        mapRef: mapReference,
        mapState: "ready",
        onDrawnShapeChange,
        onShapesOutputChange
      });
      return null;
    }

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root?.render(<Harness />));
    const currentRuntime = (): WorkshopMapDrawingRuntime | null => runtime;
    act(() => currentRuntime()?.select("shape-1"));
    act(() => currentRuntime()?.startEditing());
    expect(currentRuntime()?.editingShapeId).toBe("shape-1");

    act(() => handlers.get("mousedown")?.({
      point: { x: 1, y: 1 },
      lngLat: { lng: 103.9, lat: 1.3 },
      preventDefault: vi.fn()
    } as never));
    act(() => handlers.get("mousemove")?.({
      point: { x: 2, y: 2 },
      lngLat: { lng: 104, lat: 1.4 }
    } as never));
    act(() => handlers.get("mouseup")?.());

    expect(currentRuntime()?.shapes[0]?.geometry).toEqual({
      type: "LineString",
      coordinates: [[103.8, 1.2], [104, 1.4]]
    });
    expect(dragPan.disable).toHaveBeenCalledTimes(1);
    expect(dragPan.enable).toHaveBeenCalledTimes(1);
    expect(onDrawnShapeChange).toHaveBeenCalledTimes(1);
    expect(onShapesOutputChange).toHaveBeenLastCalledWith(expect.stringContaining("104"));

    act(() => currentRuntime()?.startTranslating());
    expect(currentRuntime()?.modifyMode).toBe("translate");
    act(() => handlers.get("mousedown")?.({
      point: { x: 2, y: 2 },
      lngLat: { lng: 104, lat: 1.4 },
      preventDefault: vi.fn()
    } as never));
    act(() => handlers.get("mousemove")?.({
      point: { x: 3, y: 3 },
      lngLat: { lng: 104.1, lat: 1.5 }
    } as never));
    act(() => handlers.get("mouseup")?.());
    const translated = currentRuntime()?.shapes[0]?.geometry;
    expect(translated?.type).toBe("LineString");
    if (translated?.type === "LineString") {
      expect(translated.coordinates[0]?.[0]).toBeCloseTo(103.9);
      expect(translated.coordinates[0]?.[1]).toBeCloseTo(1.3);
      expect(translated.coordinates[1]?.[0]).toBeCloseTo(104.1);
      expect(translated.coordinates[1]?.[1]).toBeCloseTo(1.5);
    }

    act(() => expect(currentRuntime()?.bufferSelected(1)).toBe(true));
    expect(currentRuntime()?.shapes[0]?.kind).toBe("polygon");
    act(() => currentRuntime()?.replaceSelected());
    expect(currentRuntime()?.shapes).toEqual([]);
    expect(currentRuntime()?.activeShape).toBe("polygon");
  });
});
