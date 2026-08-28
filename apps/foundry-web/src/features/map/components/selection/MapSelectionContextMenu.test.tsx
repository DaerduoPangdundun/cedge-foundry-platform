// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../i18n";
import { I18nProvider } from "../../../../i18n/context";
import type { MapSelection } from "../../model/shared/mapTypes";
import { MapSelectionContextMenu } from "./MapSelectionContextMenu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Icon: ({ icon }: { icon: string }) => <span>{icon}</span>
}));

describe("MapSelectionContextMenu", () => {
  it("opens the governed Search Around from the object context menu", async () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    const onClose = vi.fn();
    const onSearchAround = vi.fn();
    const onSelectCurrentType = vi.fn();
    await act(async () => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MapSelectionContextMenu
          annotationCount={0}
          canCreateShape
          canFilterToSelection
          canSearchAround
          canSelectCurrentType
          layers={[]}
          onClose={onClose}
          onCreateShape={vi.fn()}
          onDelete={vi.fn()}
          onFilterToSelection={vi.fn()}
          onInvert={vi.fn()}
          onMoveToExistingLayer={vi.fn()}
          onMoveToNewLayer={vi.fn()}
          onSearchAround={onSearchAround}
          onSelectAll={vi.fn()}
          onSelectCurrentType={onSelectCurrentType}
          onSelectIntersecting={vi.fn()}
          position={{ align: "left", x: 20, y: 30 }}
          selections={[selection()]}
        />
      </I18nProvider>
    ));

    const button = [...container.querySelectorAll("button")]
      .find((candidate) => candidate.textContent?.includes("Search Around"));
    expect(button).toBeTruthy();
    await act(async () => button!.click());
    expect(onSearchAround).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();

    await act(async () => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MapSelectionContextMenu
          annotationCount={0}
          canCreateShape
          canFilterToSelection
          canSearchAround
          canSelectCurrentType
          layers={[]}
          onClose={onClose}
          onCreateShape={vi.fn()}
          onDelete={vi.fn()}
          onFilterToSelection={vi.fn()}
          onInvert={vi.fn()}
          onMoveToExistingLayer={vi.fn()}
          onMoveToNewLayer={vi.fn()}
          onSearchAround={onSearchAround}
          onSelectAll={vi.fn()}
          onSelectCurrentType={onSelectCurrentType}
          onSelectIntersecting={vi.fn()}
          position={{ align: "left", x: 20, y: 30 }}
          selections={[selection()]}
        />
      </I18nProvider>
    ));
    const selectCurrentType = [...container.querySelectorAll("button")]
      .find((candidate) => candidate.textContent?.includes("current type"));
    expect(selectCurrentType).toBeTruthy();
    await act(async () => selectCurrentType!.click());
    expect(onSelectCurrentType).toHaveBeenCalledOnce();
    act(() => root.unmount());
  });

  it("omits Search Around when the selected rendering mode is incompatible", async () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MapSelectionContextMenu
          annotationCount={0}
          canCreateShape={false}
          canFilterToSelection={false}
          canSearchAround={false}
          canSelectCurrentType={false}
          layers={[]}
          onClose={vi.fn()}
          onCreateShape={vi.fn()}
          onDelete={vi.fn()}
          onFilterToSelection={vi.fn()}
          onInvert={vi.fn()}
          onMoveToExistingLayer={vi.fn()}
          onMoveToNewLayer={vi.fn()}
          onSearchAround={vi.fn()}
          onSelectAll={vi.fn()}
          onSelectCurrentType={vi.fn()}
          onSelectIntersecting={vi.fn()}
          position={{ align: "left", x: 20, y: 30 }}
          selections={[{ ...selection(), renderSource: "tile" }]}
        />
      </I18nProvider>
    ));

    expect(container.textContent).not.toContain("Search Around");
    const createShape = [...container.querySelectorAll("button")]
      .find((candidate) => candidate.textContent?.includes("Create shape from selection"));
    const filter = [...container.querySelectorAll("button")]
      .find((candidate) => candidate.textContent?.includes("Filter to selected objects"));
    expect(createShape?.disabled).toBe(true);
    expect(createShape?.title).toContain("Tile-rendered objects");
    expect(filter?.disabled).toBe(true);
    expect(filter?.title).toContain("Tile-rendered objects");
    act(() => root.unmount());
  });
});

function selection(): MapSelection {
  return {
    bindingId: "position",
    displayName: "Vessel",
    objectId: "vessel-1",
    objectTypeId: "Vessel",
    point: {
      bindingId: "position",
      displayName: "Vessel",
      id: "Vessel:vessel-1:position",
      latitude: 1.3,
      longitude: 103.8,
      objectId: "vessel-1",
      objectTypeId: "Vessel"
    },
    renderSource: "object"
  };
}
