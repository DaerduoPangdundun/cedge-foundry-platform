import { describe, expect, it, vi } from "vitest";
import {
  defaultMapUserSettings,
  parseMapUserSettings,
  writeMapUserSettings
} from "./mapUserSettings";

describe("map user settings", () => {
  it("defaults invalid or missing settings without failing the map", () => {
    expect(parseMapUserSettings(null)).toEqual(defaultMapUserSettings);
    expect(parseMapUserSettings("{")).toEqual(defaultMapUserSettings);
    expect(parseMapUserSettings('{"units":"yards","geoJsonPanelEnabled":true}')).toEqual({
      units: "metric",
      geoJsonPanelEnabled: true
    });
  });

  it("round trips supported user settings", () => {
    const setItem = vi.fn();
    writeMapUserSettings({ setItem }, {
      units: "nautical",
      geoJsonPanelEnabled: true
    });
    expect(parseMapUserSettings(setItem.mock.calls[0]?.[1])).toEqual({
      units: "nautical",
      geoJsonPanelEnabled: true
    });
  });
});
