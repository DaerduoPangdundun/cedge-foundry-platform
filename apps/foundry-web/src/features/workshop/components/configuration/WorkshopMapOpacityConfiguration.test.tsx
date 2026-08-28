/** @vitest-environment happy-dom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../../i18n/context", () => ({
  useI18n: () => ({ t: (key: string) => key })
}));

import { WorkshopMapOpacityConfiguration } from "./WorkshopMapOpacityConfiguration";

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

describe("WorkshopMapOpacityConfiguration", () => {
  it("offers the official time mode for Track-backed layers", () => {
    const onChange = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => root!.render(<WorkshopMapOpacityConfiguration
      layer={{
        id: "vessels",
        inputObjectSetVariableId: "vessels",
        opacity: 0.8,
        displays: [{
          id: "current-position",
          kind: "point",
          geometrySource: { type: "track", bindingId: "history" }
        }]
      }}
      objectType={{ id: "Vessel" } as never}
      onChange={onChange}
    />));

    const select = container.querySelector("select")!;
    expect(select.querySelector('option[value="time"]')?.hasAttribute("disabled")).toBe(false);
    act(() => {
      select.value = "time";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith({
      opacityStyle: {
        mode: "time",
        activeOpacity: 0.8,
        inactiveOpacity: 0.15,
        activeBufferSeconds: 0,
        fadeDurationSeconds: 300,
        hideUntilOccurred: false
      }
    });
  });

  it("shows every official temporal opacity field", () => {
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => root!.render(<WorkshopMapOpacityConfiguration
      layer={{
        id: "events",
        inputObjectSetVariableId: "events",
        opacityStyle: {
          mode: "time",
          activeOpacity: 1,
          inactiveOpacity: 0.15,
          activeBufferSeconds: 60,
          fadeDurationSeconds: 300,
          hideUntilOccurred: true
        }
      }}
      objectType={{ id: "Event", event: { startTimePropertyId: "occurredAt" } } as never}
      onChange={() => {}}
    />));

    expect(container.textContent).toContain("map.activeOpacity");
    expect(container.textContent).toContain("map.inactiveOpacity");
    expect(container.textContent).toContain("map.activeTimeBuffer");
    expect(container.textContent).toContain("map.fadeDuration");
    expect(container.textContent).toContain("map.hideUntilOccurred");
  });
});
