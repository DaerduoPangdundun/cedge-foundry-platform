import { describe, expect, it } from "vitest";
import {
  mapViewStateStorageKey,
  readMapViewState,
  writeMapViewState
} from "./mapViewState";

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => {
      values.delete(key);
    },
    setItem: (key, value) => {
      values.set(key, value);
    }
  };
}

describe("map view state", () => {
  it("isolates the remembered viewport by platform scope", () => {
    expect(mapViewStateStorageKey("?organizationId=org-a&spaceId=space-a&projectId=project-a"))
      .toBe("foundry.map.viewport.v1:org-a:space-a:project-a");
    expect(mapViewStateStorageKey("?projectId=project-b"))
      .toBe("foundry.map.viewport.v1:organization:space:project-b");
  });

  it("round-trips a valid viewport", () => {
    const storage = memoryStorage();
    writeMapViewState(storage, "viewport", {
      latitude: 1.3521,
      longitude: 103.8198,
      zoom: 10.5,
      bearing: 32,
      pitch: 45
    });

    expect(readMapViewState(storage, "viewport")).toEqual({
      latitude: 1.3521,
      longitude: 103.8198,
      zoom: 10.5,
      bearing: 32,
      pitch: 45
    });
  });

  it("fails closed for malformed or out-of-range viewports", () => {
    const storage = memoryStorage();
    storage.setItem("malformed", "{");
    storage.setItem("invalid", JSON.stringify({ latitude: 95, longitude: 200, zoom: -1 }));
    storage.setItem("invalid-orientation", JSON.stringify({
      latitude: 1.3,
      longitude: 103.8,
      zoom: 10,
      bearing: 200,
      pitch: 80
    }));

    expect(readMapViewState(storage, "malformed")).toBeNull();
    expect(readMapViewState(storage, "invalid")).toBeNull();
    expect(readMapViewState(storage, "invalid-orientation")).toBeNull();
  });
});
