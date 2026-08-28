import { describe, expect, it } from "vitest";
import type { WorkshopMapPoint } from "../model/mapRuntime";
import type { WorkshopRuntimeObject } from "../workshopTypes";
import {
  workshopMapBoxSelectedRecords,
  workshopMapBoxTileLayerIds
} from "./useWorkshopMapBoxSelection";

describe("Workshop Map box selection", () => {
  it("includes only ready, visible, unlocked object-tile style layers", () => {
    const getLayer = (id: string) => id === "tile-ready" ? { id } : undefined;
    const getStyle = () => ({ layers: [{
      id: "tile-ready",
      type: "circle" as const,
      metadata: { platformObjectTile: true, platformMapLayerId: "vessels" }
    }, {
      id: "tile-hidden",
      type: "circle" as const,
      metadata: { platformObjectTile: true, platformMapLayerId: "hidden" }
    }, {
      id: "not-object-tile",
      type: "circle" as const,
      metadata: { platformMapLayerId: "vessels" }
    }] });
    const baseLayer = {
      id: "vessels",
      visible: true,
      locked: false,
      status: "ready" as const
    };

    expect(workshopMapBoxTileLayerIds(
      { getLayer, getStyle } as never,
      [baseLayer as never, { ...baseLayer, id: "hidden", visible: false } as never]
    )).toEqual(["tile-ready"]);
  });

  it("deduplicates projected markers and rendered geoshapes", () => {
    const records = [record("inside"), record("shape"), record("outside")];
    expect(workshopMapBoxSelectedRecords({
      bounds: { left: 0, top: 0, right: 100, bottom: 100 },
      features: [{ properties: { objectTypeId: "Vessel", objectId: "shape" } }],
      points: [point("inside", 50, 50), point("outside", 150, 50), point("shape", 50, 50)],
      project: (longitude, latitude) => ({ x: longitude, y: latitude }),
      records
    }).map((item) => item.id)).toEqual(["inside", "shape"]);
  });

  it("keeps 100k-point selection linear and bounded", () => {
    const size = 100_000;
    const records = Array.from({ length: size }, (_, index) => record(String(index)));
    const points = Array.from({ length: size }, (_, index) => point(
      String(index),
      index % 1_000,
      Math.floor(index / 1_000)
    ));
    let projections = 0;
    const startedAt = performance.now();
    const selected = workshopMapBoxSelectedRecords({
      bounds: { left: 0, top: 0, right: 499, bottom: 99 },
      features: [],
      points,
      project: (longitude, latitude) => {
        projections += 1;
        return { x: longitude, y: latitude };
      },
      records
    });
    const elapsedMs = performance.now() - startedAt;

    expect(projections).toBe(size);
    expect(selected).toHaveLength(50_000);
    expect(elapsedMs).toBeLessThan(2_000);
  });
});

function record(id: string): WorkshopRuntimeObject {
  return {
    id,
    objectTypeId: "Vessel",
    title: id,
    properties: {},
    createdAt: "2026-01-01T00:00:00.000Z"
  };
}

function point(id: string, longitude: number, latitude: number): WorkshopMapPoint {
  return {
    objectId: id,
    objectTypeId: "Vessel",
    title: id,
    position: [longitude, latitude]
  };
}
