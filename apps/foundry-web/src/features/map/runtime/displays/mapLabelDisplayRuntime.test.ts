import { describe, expect, it, vi } from "vitest";
import type { Map as MapLibreMap } from "maplibre-gl";
import type { MapPointLabelStyle } from "../../model/shared/mapTypes";
import { configureMapLabelLayer } from "./mapLabelDisplayRuntime";

const label: MapPointLabelStyle = {
  visibility: "always",
  presentation: "card",
  rows: [
    { type: "display-name" },
    { type: "property", propertyId: "callSign" },
    { type: "property", propertyId: "draft" }
  ],
  enableHeader: true,
  showMissingData: false,
  zoom: { min: 8, max: 20 }
};

describe("Map label display runtime", () => {
  it("installs a stretchable card image and applies card layout", () => {
    const addImage = vi.fn();
    const setLayoutProperty = vi.fn();
    const setPaintProperty = vi.fn();
    const map = {
      hasImage: vi.fn(() => false),
      addImage,
      setLayoutProperty,
      setPaintProperty
    } as unknown as MapLibreMap;
    configureMapLabelLayer(map, "labels", label, ["get", "displayName"]);
    expect(addImage).toHaveBeenCalledOnce();
    expect(setLayoutProperty).toHaveBeenCalledWith("labels", "icon-text-fit", "both");
    expect(setPaintProperty).toHaveBeenCalledWith("labels", "icon-opacity", 0.96);
  });
});
