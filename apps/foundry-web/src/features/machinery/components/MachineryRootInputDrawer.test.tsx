// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMachinerySampleProcess } from "../domain/MachinerySampleProcess";
import { MachineryRootInputDrawer } from "./MachineryRootInputDrawer";

vi.mock("../../../i18n/context", async () => {
  const { createI18n } = await import("../../../i18n");
  return { useI18n: () => createI18n("en-US") };
});

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  return {
    Button: ({ children, intent: _intent, ...props }: Record<string, unknown>) =>
      React.createElement("button", { ...props, type: "button" }, children as ReactNode),
    Callout: ({ children }: { children?: ReactNode }) => React.createElement("div", null, children),
    Drawer: ({ children, isOpen }: { children?: ReactNode; isOpen?: boolean }) =>
      isOpen ? React.createElement("aside", null, children) : null,
    FormGroup: ({ children, label }: { children?: ReactNode; label?: ReactNode }) =>
      React.createElement("label", null, label, children),
    HTMLSelect: ({ children, fill: _fill, ...props }: Record<string, unknown>) =>
      React.createElement("select", props, children as ReactNode),
    Icon: ({ icon, size }: { icon?: string; size?: number }) =>
      React.createElement("span", { "data-icon": icon, "data-size": size }),
    Spinner: () => React.createElement("span", { "data-spinner": true }),
    Tag: ({ children }: { children?: ReactNode }) => React.createElement("span", null, children),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

describe("MachineryRootInputDrawer", () => {
  it("requires an explicit compatible Saved ObjectSet for every root process", () => {
    const definition = createMachinerySampleProcess();
    const processObject = definition.processObjects[0]!;
    const onApply = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(
      <MachineryRootInputDrawer
        isOpen
        objectSets={[
          {
            objectSetId: "saved-object-set:port-a",
            sourceObjectSetId: "saved-object-set:port-a",
            name: "Port calls",
            objectTypeId: processObject.objectTypeId,
            query: { objectTypeId: processObject.objectTypeId, limit: 100 },
            objectIds: [],
            total: 12,
            membershipVersion: "v1",
            savedAt: "2026-08-14T00:00:00Z",
            updatedAt: "2026-08-14T00:00:00Z",
          },
          {
            objectSetId: "saved-object-set:port-b",
            sourceObjectSetId: "saved-object-set:port-b",
            name: "Port calls",
            objectTypeId: processObject.objectTypeId,
            query: { objectTypeId: processObject.objectTypeId, limit: 100 },
            objectIds: [],
            total: 12,
            membershipVersion: "v1",
            savedAt: "2026-08-14T00:00:00Z",
            updatedAt: "2026-08-14T00:00:00Z",
          },
          {
            objectSetId: "set-vessels",
            sourceObjectSetId: "set-vessels",
            name: "Vessels",
            objectTypeId: "Vessel",
            query: { objectTypeId: "Vessel", limit: 100 },
            objectIds: [],
            total: 3,
            membershipVersion: "v1",
            savedAt: "2026-08-14T00:00:00Z",
            updatedAt: "2026-08-14T00:00:00Z",
          },
        ]}
        processObjects={[processObject]}
        value={{}}
        onApply={onApply}
        onClose={() => undefined}
      />,
    ));

    const select = container.querySelector<HTMLSelectElement>("select");
    expect(container.querySelector(
      '.machinery-drawer-header-icon [data-icon="filter-list"][data-size="16"]',
    )).not.toBeNull();
    const scrollBody = container.querySelector(".machinery-root-input-drawer-body");
    const fixedActions = container.querySelector(".machinery-root-input-actions");
    expect(scrollBody?.contains(fixedActions)).toBe(false);
    expect(scrollBody?.nextElementSibling).toBe(fixedActions);
    expect(container.querySelector('button[aria-label="Close"][title="Close"]')).not.toBeNull();
    expect([...container.querySelectorAll("[data-icon]")].map((icon) => icon.getAttribute("data-icon")))
      .toEqual(["filter-list", "info-sign", "cube"]);
    expect(select?.querySelector('option[value="saved-object-set:port-a"]')?.textContent)
      .toBe("Port calls (12) · port-a");
    expect(select?.querySelector('option[value="saved-object-set:port-b"]')?.textContent)
      .toBe("Port calls (12) · port-b");
    expect(select?.querySelector('option[value="set-vessels"]')).toBeNull();
    const apply = [...container.querySelectorAll("button")].find((button) => button.textContent === "Apply inputs");
    expect(apply?.disabled).toBe(true);

    act(() => {
      if (!select) return;
      select.value = "saved-object-set:port-a";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(apply?.disabled).toBe(false);
    act(() => apply?.click());
    expect(onApply).toHaveBeenCalledWith({ [processObject.id]: "saved-object-set:port-a" });
  });
});
