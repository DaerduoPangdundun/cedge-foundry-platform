import { describe, expect, it } from "vitest";
import { parseMapViewport } from "./mapViewportResource";

describe("Map viewport resource", () => {
  it("restores optional bearing and pitch", () => {
    expect(parseMapViewport({
      latitude: 1.3521,
      longitude: 103.8198,
      zoom: 10.5,
      bearing: 32,
      pitch: 45
    })).toEqual({
      latitude: 1.3521,
      longitude: 103.8198,
      zoom: 10.5,
      bearing: 32,
      pitch: 45
    });
  });

  it("keeps legacy viewports and rejects invalid orientation", () => {
    expect(parseMapViewport({
      latitude: 1.3521,
      longitude: 103.8198,
      zoom: 10.5
    })).toEqual({
      latitude: 1.3521,
      longitude: 103.8198,
      zoom: 10.5
    });
    expect(parseMapViewport({
      latitude: 1.3521,
      longitude: 103.8198,
      zoom: 10.5,
      bearing: 181,
      pitch: 61
    })).toBeNull();
  });
});
