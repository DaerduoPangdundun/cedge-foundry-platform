// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MapLayerState } from "../../model/shared/mapTypes";
import { queryMapObjectRecords } from "../services/mapObjectRecordService";
import { useMapFindRuntime, type MapFindRuntimeState } from "./useMapFindRuntime";

vi.mock("../services/mapObjectRecordService", () => ({
  queryMapObjectRecords: vi.fn()
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(queryMapObjectRecords).mockReset();
});

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("useMapFindRuntime", () => {
  it("keeps successful layer results when another layer query fails", async () => {
    vi.mocked(queryMapObjectRecords).mockImplementation(async (objectTypeId) => {
      if (objectTypeId === "Aircraft") throw new Error("aircraft query unavailable");
      return {
        ok: true,
        kind: "object_query",
        generatedAt: "2026-07-28T00:00:00.000Z",
        items: [{
          objectTypeId: "Vessel",
          objectId: "vessel-one",
          displayName: "Jolly Rover",
          properties: { longitude: 103.8, latitude: 1.3 }
        }],
        total: 1,
        page: { limit: 1, nextCursor: null }
      };
    });
    const state = { current: null as MapFindRuntimeState | null };
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push({ container, root });

    await act(async () => root.render(<Harness state={state} />));
    await act(async () => vi.advanceTimersByTimeAsync(250));

    expect(state.current?.results).toHaveLength(1);
    expect(state.current?.results[0]?.record.objectId).toBe("vessel-one");
    expect(state.current?.error).toBe("aircraft query unavailable");
  });
});

function Harness({
  state
}: {
  state: { current: MapFindRuntimeState | null };
}) {
  state.current = useMapFindRuntime(
    [layer("vessels", "Vessel"), layer("aircraft", "Aircraft")],
    "Jolly",
    { projectId: "project-one" }
  );
  return null;
}

function layer(id: string, objectTypeId: string): MapLayerState {
  return {
    id,
    name: id,
    objectType: {
      id: objectTypeId,
      primaryKey: "id",
      displayField: "name",
      properties: [
        { id: "name", type: "string" },
        { id: "longitude", type: "double" },
        { id: "latitude", type: "double" }
      ],
      spatial: {
        pointBindings: [{
          bindingId: "position",
          longitudePropertyId: "longitude",
          latitudePropertyId: "latitude"
        }]
      }
    } as MapLayerState["objectType"],
    records: [],
    points: [{
      id: `${id}:object-one:position`,
      objectTypeId,
      objectId: objectTypeId === "Vessel" ? "vessel-one" : "aircraft-one",
      displayName: id,
      bindingId: "position",
      longitude: 103.8,
      latitude: 1.3
    }],
    excludedObjectIds: [],
    membershipMode: "all",
    status: "ready",
    visible: true,
    locked: false,
    color: "#2d72d2",
    style: { opacity: 1, displays: [] }
  };
}
