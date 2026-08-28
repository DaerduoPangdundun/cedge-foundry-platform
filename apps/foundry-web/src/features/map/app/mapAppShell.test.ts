import { describe, expect, it } from "vitest";
import {
  mapAppRootClass,
  mapAppSavingPolicy,
  mapBasemapPickerVisible
} from "./mapAppShell";

describe("Map app shell", () => {
  it("exposes the embedded base layer picker independently of the layers panel", () => {
    expect(mapAppRootClass({
      embedded: true,
      embeddedOptions: { showBaseLayerPicker: true },
      theme: "light"
    })).toContain("map-application--embedded-basemap");
  });

  it("exposes the embedded legend independently of the layer-management panel", () => {
    const rootClass = mapAppRootClass({
      embedded: true,
      embeddedOptions: { showLegendPanel: true },
      theme: "light"
    });
    expect(rootClass).toContain("map-application--embedded-legend");
    expect(rootClass).not.toContain("map-application--embedded-layers");
  });

  it("uses the Timeline class and keeps the deprecated Series option compatible", () => {
    expect(mapAppRootClass({
      embedded: true,
      embeddedOptions: { showTimelinePanel: true },
      theme: "light"
    })).toContain("map-application--embedded-timeline");
    expect(mapAppRootClass({
      embedded: true,
      embeddedOptions: { showSeriesPanel: true },
      theme: "light"
    })).toContain("map-application--embedded-timeline");
  });

  it("shows the official basemap picker in full Map and only by opt-in when embedded", () => {
    expect(mapBasemapPickerVisible({ embedded: false })).toBe(true);
    expect(mapBasemapPickerVisible({ embedded: true })).toBe(false);
    expect(mapBasemapPickerVisible({
      embedded: true,
      embeddedOptions: { showBaseLayerPicker: true }
    })).toBe(true);
  });

  it("keeps embedded saving opt-in and requires a name before bypassing the dialog", () => {
    expect(mapAppSavingPolicy({ embedded: true })).toEqual({
      enabled: false,
      defaultResourceName: "",
      defaultFolderId: "",
      saveWithoutDialog: false
    });
    expect(mapAppSavingPolicy({
      embedded: true,
      embeddedOptions: {
        saving: {
          enabled: true,
          defaultResourceName: "  Operational map  ",
          defaultFolderId: " folder-ops ",
          showResourceDialog: false
        }
      }
    })).toEqual({
      enabled: true,
      defaultResourceName: "Operational map",
      defaultFolderId: "folder-ops",
      saveWithoutDialog: true
    });
  });
});
