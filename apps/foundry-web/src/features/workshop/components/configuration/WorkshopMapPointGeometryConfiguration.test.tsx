/** @vitest-environment happy-dom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../../i18n/context", () => ({
  useI18n: () => ({ t: (key: string) => key })
}));

import { WorkshopMapPointGeometryConfiguration } from "./WorkshopMapPointGeometryConfiguration";

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

describe("WorkshopMapPointGeometryConfiguration", () => {
  it("clears Track-only settings when switching back to a Geopoint", () => {
    const onChange = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => root!.render(<WorkshopMapPointGeometryConfiguration
      display={{
        id: "current-position",
        kind: "point",
        geometrySource: { type: "track", bindingId: "history" },
        interpolationMode: "last-known",
        maxTimeGapSeconds: 900,
        rotation: { mode: "automatic" }
      }}
      pointBindings={[{ id: "position", label: "position" }]}
      trackBindings={[{ id: "history", label: "history" }]}
      onChange={onChange}
    />));

    const select = container.querySelector("select")!;
    act(() => {
      select.value = "geopoint:position";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(onChange).toHaveBeenCalledWith({
      geometrySource: { type: "geopoint", bindingId: "position" },
      interpolationMode: undefined,
      maxTimeGapSeconds: undefined,
      rotation: { mode: "fixed", degrees: 0 }
    });
  });

  it("forces Object loading and disables clustering for a Track position", () => {
    const onChange = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => root!.render(<WorkshopMapPointGeometryConfiguration
      display={{
        id: "current-position",
        kind: "point",
        geometrySource: { type: "geopoint", bindingId: "position" },
        cluster: { enabled: true }
      }}
      pointBindings={[{ id: "position", label: "position" }]}
      trackBindings={[{ id: "history", label: "history" }]}
      onChange={onChange}
    />));

    const select = container.querySelector("select")!;
    act(() => {
      select.value = "track:history";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      geometrySource: { type: "track", bindingId: "history" },
      interpolationMode: "linear",
      maxTimeGapSeconds: 3_600,
      cluster: { enabled: false },
      loadingMethod: "object"
    }));
  });
});
