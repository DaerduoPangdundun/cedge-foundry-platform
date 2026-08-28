// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { I18nApi } from "../../../i18n";
import type { FileExplorerRecord, SectionId, Selection } from "../../../shared/types";
import { useFilesCatalogController } from "./useFilesCatalogController";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Root[] = [];
const i18n = { t: (key: string) => key } as I18nApi;

afterEach(() => {
  for (const root of mountedRoots.splice(0)) {
    act(() => root.unmount());
  }
});

describe("useFilesCatalogController", () => {
  it("opens a Portfolio as its filtered Projects catalog", () => {
    const onNavigate = vi.fn<(section: SectionId) => void>();
    const onSelect = vi.fn<(selection: Selection) => void>();
    let controller!: ReturnType<typeof useFilesCatalogController>;
    mountController((value) => { controller = value; }, onNavigate, onSelect);

    act(() => controller.handleOpen(portfolioRecord()));

    expect(controller.catalogMode).toBe("browse");
    expect(controller.activeTab).toBe("projects");
    expect(controller.spaceFilter).toBe("Official Demo");
    expect(onNavigate).not.toHaveBeenCalled();
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({
      type: "foundryFileportfolio",
      id: "portfolio-Official Demo"
    }));
  });
});

function mountController(
  onValue: (value: ReturnType<typeof useFilesCatalogController>) => void,
  onNavigate: (section: SectionId) => void,
  onSelect: (selection: Selection) => void
) {
  const host = document.createElement("div");
  const root = createRoot(host);
  mountedRoots.push(root);
  act(() => {
    root.render(<Hook onNavigate={onNavigate} onSelect={onSelect} onValue={onValue} />);
  });
}

function Hook({
  onNavigate,
  onSelect,
  onValue
}: {
  onNavigate: (section: SectionId) => void;
  onSelect: (selection: Selection) => void;
  onValue: (value: ReturnType<typeof useFilesCatalogController>) => void;
}) {
  onValue(useFilesCatalogController({
    i18n,
    onNavigate,
    onNoticeChange: vi.fn(),
    onProjectChanged: vi.fn(),
    onProjectContextChange: vi.fn(),
    onProjectResourcesInitialized: vi.fn(),
    onSelect
  }));
  return null;
}

function portfolioRecord(): FileExplorerRecord {
  return {
    id: "portfolio-Official Demo",
    kind: "portfolio",
    name: "Official Demo",
    portfolio: "Official Demo",
    role: "owner",
    icon: "folder-shared-open",
    payload: []
  };
}
