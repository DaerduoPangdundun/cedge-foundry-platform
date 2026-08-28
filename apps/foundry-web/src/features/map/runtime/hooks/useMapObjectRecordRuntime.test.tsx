// @vitest-environment happy-dom

import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MapLayerState } from "../../model/shared/mapTypes";
import { loadAllMapObjectRecords } from "../services/mapObjectRecordService";
import { useMapObjectRecordRuntime } from "./useMapObjectRecordRuntime";

vi.mock("../services/mapObjectRecordService", () => ({
  loadAllMapObjectRecords: vi.fn()
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const scope = { projectId: "project-one" };
const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

beforeEach(() => {
  vi.mocked(loadAllMapObjectRecords).mockReset();
});

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("useMapObjectRecordRuntime", () => {
  it("uses Object loading for Function-backed styling", async () => {
    vi.mocked(loadAllMapObjectRecords).mockResolvedValue([{
      objectTypeId: "Vessel",
      objectId: "vessel-one",
      displayName: "Vessel One",
      properties: { longitude: 103.8, latitude: 1.3 }
    }]);
    const state = await renderHarness();

    await act(async () => Promise.resolve());
    expect(state.current[0]?.objectRecordsStatus).toBe("ready");
    expect(state.current[0]?.status).toBe("ready");
    expect(state.current[0]?.records).toHaveLength(1);
  });

  it("shares one governed ObjectSet load across layers of the same object type", async () => {
    vi.mocked(loadAllMapObjectRecords).mockResolvedValue([{
      objectTypeId: "Vessel",
      objectId: "vessel-one",
      displayName: "Vessel One",
      properties: { longitude: 103.8, latitude: 1.3 }
    }]);
    const state = await renderHarness([layer("vessels-primary"), layer("vessels-secondary")]);

    await act(async () => Promise.resolve());
    expect(loadAllMapObjectRecords).toHaveBeenCalledTimes(1);
    expect(state.current.map((candidate) => candidate.objectRecordsStatus)).toEqual([
      "ready",
      "ready"
    ]);
    expect(state.current.map((candidate) => candidate.records.length)).toEqual([1, 1]);
  });

  it("loads validated draft preview layers through the project draft endpoint", async () => {
    vi.mocked(loadAllMapObjectRecords).mockResolvedValue([]);
    const draftLayer = {
      ...layer("draft-schools"),
      previewMode: "validated_draft" as const,
      objectTileProviderStatus: undefined,
      objectTileProvider: undefined,
      style: {
        ...layer("draft-schools").style,
        displays: layer("draft-schools").style.displays.map((display) => ({
          ...display,
          loadingMethod: "object" as const
        }))
      }
    };

    await renderHarness([draftLayer]);
    await act(async () => Promise.resolve());

    expect(loadAllMapObjectRecords).toHaveBeenCalledWith(
      "Vessel",
      scope,
      expect.any(AbortSignal),
      expect.any(Function),
      true
    );
  });

  it("renders governed ObjectSet pages progressively before the final page", async () => {
    let resolveFinal: ((records: Awaited<ReturnType<typeof loadAllMapObjectRecords>>) => void) | undefined;
    vi.mocked(loadAllMapObjectRecords).mockImplementation(
      async (_objectTypeId, _scope, _signal, onProgress) => {
        onProgress?.([{
          objectTypeId: "Vessel",
          objectId: "vessel-one",
          displayName: "Vessel One",
          properties: { longitude: 103.8, latitude: 1.3 }
        }]);
        return new Promise((resolve) => {
          resolveFinal = resolve;
        });
      }
    );
    const state = await renderHarness();

    await act(async () => Promise.resolve());
    expect(state.current[0]?.objectRecordsStatus).toBe("loading");
    expect(state.current[0]?.records.map((record) => record.objectId)).toEqual(["vessel-one"]);

    await act(async () => resolveFinal?.([{
      objectTypeId: "Vessel",
      objectId: "vessel-one",
      displayName: "Vessel One",
      properties: { longitude: 103.8, latitude: 1.3 }
    }, {
      objectTypeId: "Vessel",
      objectId: "vessel-two",
      displayName: "Vessel Two",
      properties: { longitude: 103.9, latitude: 1.4 }
    }]));
    expect(state.current[0]?.objectRecordsStatus).toBe("ready");
    expect(state.current[0]?.records).toHaveLength(2);
  });

  it("fails the Object render when Function input loading fails", async () => {
    vi.mocked(loadAllMapObjectRecords).mockRejectedValue(new Error("query failed"));
    const state = await renderHarness();

    await act(async () => Promise.resolve());
    expect(state.current[0]?.objectRecordsStatus).toBe("error");
    expect(state.current[0]?.status).toBe("error");
    expect(state.current[0]?.message).toBe("query failed");
  });
});

async function renderHarness(initialLayers: MapLayerState[] = [layer()]) {
  const state = { current: [] as MapLayerState[] };
  const container = document.createElement("div");
  const root = createRoot(container);
  mountedRoots.push({ container, root });
  await act(async () => root.render(
    <Harness state={state} initialLayers={initialLayers} />
  ));
  return state;
}

function Harness({
  state,
  initialLayers
}: {
  state: { current: MapLayerState[] };
  initialLayers: MapLayerState[];
}) {
  const [layers, setLayers] = useState<MapLayerState[]>(initialLayers);
  useMapObjectRecordRuntime({
    fallbackError: "fallback",
    layers,
    scope,
    setLayers
  });
  state.current = layers;
  return null;
}

function layer(id = "vessels"): MapLayerState {
  return {
    id,
    name: "Vessels",
    objectType: {
      id: "Vessel",
      primaryKey: "id",
      displayField: "name",
      properties: [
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
    points: [],
    excludedObjectIds: [],
    membershipMode: "all",
    status: "loading",
    visible: true,
    locked: false,
    color: "#2d72d2",
    style: {
      opacity: 1,
      color: {
        mode: "continuous",
        valueSource: {
          type: "function",
          functionId: "recommended-speed",
          version: "1.0.0",
          objectInputId: "vessel",
          outputId: "speed",
          identityPath: "objectId"
        },
        min: 0,
        max: 20,
        startColor: "#137c8b",
        endColor: "#d9822b"
      },
      displays: [{
        id: "point",
        type: "circle",
        visible: true,
        radius: 5,
        loadingMethod: "auto"
      }]
    },
    objectTileProviderStatus: "ready",
    objectTileProvider: {
      providerId: "provider-one",
      objectSetId: "set-one",
      objectTypeId: "Vessel",
      bindingIds: ["position"],
      sourceId: "vessel-tiles",
      sourceLayer: "objects",
      urlTemplate: "/api/object-tiles/set-one/position/{z}/{x}/{y}.mvt",
      minZoom: 0,
      maxZoom: 22,
      featureLimit: 20_000,
      coverage: {
        objectSetMembers: 1,
        indexedObjects: 1,
        spatialObjects: 1,
        spatialFeatures: 1,
        state: "available"
      }
    },
    objectRecordsStatus: "idle"
  };
}
