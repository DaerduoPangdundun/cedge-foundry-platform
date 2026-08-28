import type { PlatformObjectRecord } from "#shared/objects";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MapLayerState } from "../../model/shared/mapTypes";
import { loadMapLatestObjectRecords } from "./mapObjectRecordService";
import {
  applyMapLatestRecordUpdates,
  hasMapLatestPollingLayers,
  loadMapLatestRecordUpdates,
  shouldPollMapLatest
} from "./mapLatestPolling";

vi.mock("./mapObjectRecordService", () => ({
  loadMapLatestObjectRecords: vi.fn()
}));

const mockedLoadMapLatestObjectRecords = vi.mocked(loadMapLatestObjectRecords);

beforeEach(() => {
  mockedLoadMapLatestObjectRecords.mockReset();
});

describe("latest map polling", () => {
  it("loads each track object type once and refreshes only existing layer objects", async () => {
    const first = layer("layer-1", "vessel-1");
    const second = layer("layer-2", "vessel-2");
    const staticLayer = layer("layer-static", "port-1", false);
    mockedLoadMapLatestObjectRecords.mockResolvedValue([
      record("vessel-1", "fresh"),
      record("new-vessel", "not-on-map")
    ]);

    expect(hasMapLatestPollingLayers([first, staticLayer])).toBe(true);
    expect(shouldPollMapLatest([first], false, false)).toBe(false);
    expect(shouldPollMapLatest([first], true, true)).toBe(false);
    expect(shouldPollMapLatest([first], true, false)).toBe(true);
    const updates = await loadMapLatestRecordUpdates(
      [first, second, staticLayer],
      { projectId: "project-1" },
      200
    );

    expect(mockedLoadMapLatestObjectRecords).toHaveBeenCalledOnce();
    expect(mockedLoadMapLatestObjectRecords).toHaveBeenCalledWith(
      "Vessel",
      ["vessel-1", "vessel-2"],
      { projectId: "project-1" },
      200,
      undefined
    );

    const refreshed = applyMapLatestRecordUpdates(
      [first, second, staticLayer],
      updates
    );
    expect(refreshed[0]?.records[0]?.properties.status).toBe("fresh");
    expect(refreshed[1]?.records[0]?.properties.status).toBe("old");
    expect(refreshed[0]?.records.map((item) => item.objectId)).toEqual(["vessel-1"]);
    expect(refreshed[2]).toBe(staticLayer);
  });

  it("preserves records, layers, and the collection when a poll has no data changes", () => {
    const current = layer("layer-1", "vessel-1");
    const layers = [current];
    const updates = new Map([[
      "Vessel",
      new Map([["vessel-1", { ...current.records[0]! }]])
    ]]);

    const refreshed = applyMapLatestRecordUpdates(layers, updates);

    expect(refreshed).toBe(layers);
    expect(refreshed[0]).toBe(current);
    expect(refreshed[0]?.records[0]).toBe(current.records[0]);
  });

  it("uses updatedAt as the record-version contract for polling merges", () => {
    const current = layer("layer-1", "vessel-1");
    current.records[0] = {
      ...current.records[0]!,
      updatedAt: "2026-07-29T00:00:00.000Z"
    };
    const layers = [current];
    const updates = new Map([[
      "Vessel",
      new Map([["vessel-1", {
        ...current.records[0]!,
        properties: { status: "payload-reencoded" }
      }]])
    ]]);

    expect(applyMapLatestRecordUpdates(layers, updates)).toBe(layers);
  });

  it("does not poll layers without a track display", async () => {
    const staticLayer = layer("layer-static", "port-1", false);
    expect(hasMapLatestPollingLayers([staticLayer])).toBe(false);
    expect(await loadMapLatestRecordUpdates([staticLayer], {}, 200)).toEqual(new Map());
    expect(mockedLoadMapLatestObjectRecords).not.toHaveBeenCalled();
  });
});

function layer(id: string, objectId: string, trackVisible = true): MapLayerState {
  return {
    id,
    name: id,
    objectType: {
      id: "Vessel",
      properties: []
    } as unknown as MapLayerState["objectType"],
    records: [record(objectId, "old")],
    points: [],
    excludedObjectIds: [],
    status: "ready",
    visible: true,
    locked: false,
    color: "#2d72d2",
    style: {
      opacity: 1,
      displays: trackVisible ? [{
        id: "track-1",
        type: "track-line",
        visible: true,
        trackBindingId: "reportedTrack",
        interpolationMode: "last-known",
        maxTimeGapSeconds: 300,
        width: 2,
        radius: 6
      }] : [{
        id: "point-1",
        type: "circle",
        visible: true,
        radius: 7
      }]
    }
  };
}

function record(objectId: string, status: string): PlatformObjectRecord {
  return {
    objectTypeId: "Vessel",
    objectId,
    properties: { status }
  };
}
