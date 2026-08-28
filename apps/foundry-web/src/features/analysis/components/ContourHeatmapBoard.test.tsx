// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import { ContourHeatmapBoard } from "./ContourVisualizationBoardViews";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");

  function Button({
    active: _active,
    children,
    icon,
    intent: _intent,
    minimal: _minimal,
    small: _small,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & Record<string, unknown>) {
    return React.createElement("button", props, children ?? String(icon ?? ""));
  }

  function Icon({ icon, ...props }: HTMLAttributes<HTMLSpanElement> & { icon?: string }) {
    return React.createElement("span", { "data-icon": icon, ...props });
  }

  return { Button, Icon };
});

let root: Root | undefined;
let container: HTMLDivElement | undefined;
let capturedBlob: Blob | undefined;
let capturedDownloadName = "";
const originalCreateObjectUrl = URL.createObjectURL;
const originalRevokeObjectUrl = URL.revokeObjectURL;

afterEach(() => {
  if (root) {
    act(() => root?.unmount());
  }
  container?.remove();
  URL.createObjectURL = originalCreateObjectUrl;
  URL.revokeObjectURL = originalRevokeObjectUrl;
  vi.restoreAllMocks();
  capturedBlob = undefined;
  capturedDownloadName = "";
  root = undefined;
  container = undefined;
});

describe("ContourHeatmapBoard", () => {
  it("builds a numeric heatmap and exports the visible source data columns", async () => {
    renderHeatmapBoard();

    expect(container?.querySelector(".contour-heatmap-board")).toBeTruthy();
    expect(container?.textContent).toContain("y by x");
    expect(container?.textContent).toContain("Average score per cell");
    expect(container?.textContent).toContain("Peak value");

    mockCsvDownload();

    act(() => {
      buttonByText("Export CSV").click();
    });

    expect(capturedDownloadName).toBe("untitled-heatmap-board.csv");
    expect(capturedBlob).toBeTruthy();
    expect(await capturedBlob?.text()).toBe("x,y,score,label\r\n1,1,8,North\r\n1,2,4,South\r\n2,1,12,East");

    act(() => {
      buttonByText("Show data").click();
    });

    expect(container?.textContent).toContain("Coordinate source preview");
    expect(dataTableHeaders()).toEqual(["#", "x", "y", "score", "label"]);

    act(() => {
      buttonByText("Select columns").click();
    });

    expect(container?.querySelector(".contour-pivot-data-column-menu")).toBeTruthy();

    act(() => {
      menuItemByText("label").click();
    });

    expect(dataTableHeaders()).toEqual(["#", "x", "y", "score"]);

    act(() => {
      dataPanelButtonByText("Export").click();
    });

    expect(capturedDownloadName).toBe("untitled-heatmap-board.csv");
    expect(capturedBlob).toBeTruthy();
    expect(await capturedBlob?.text()).toBe("x,y,score\r\n1,1,8\r\n1,2,4\r\n2,1,12");
  });
});

function renderHeatmapBoard() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <ContourHeatmapBoard
          addToDashboardLabel="Add to dashboard"
          boardMenuLabel="Board menu"
          showDataLabel="Show data"
          table={table}
          title="Untitled heatmap board"
        />
      </I18nProvider>
    );
  });
}

function buttonByText(text: string): HTMLButtonElement {
  const button = Array.from(container?.querySelectorAll("button") ?? []).find((candidate) => candidate.textContent?.includes(text));
  if (!button) throw new Error(`Missing button ${text}`);
  return button as HTMLButtonElement;
}

function dataPanelButtonByText(text: string): HTMLButtonElement {
  const button = Array.from(container?.querySelectorAll(".contour-heatmap-data-panel button") ?? []).find((candidate) => candidate.textContent?.includes(text));
  if (!button) throw new Error(`Missing data panel button ${text}`);
  return button as HTMLButtonElement;
}

function menuItemByText(text: string): HTMLButtonElement {
  const button = Array.from(container?.querySelectorAll(".contour-pivot-data-column-menu button") ?? [])
    .find((candidate) => candidate.textContent?.includes(text));
  if (!button) throw new Error(`Missing menu item ${text}`);
  return button as HTMLButtonElement;
}

function dataTableHeaders(): string[] {
  return Array.from(container?.querySelectorAll(".contour-pivot-data-grid th") ?? [])
    .map((header) => header.querySelector("span")?.textContent?.trim() || "#");
}

function mockCsvDownload() {
  URL.createObjectURL = ((blob: Blob) => {
    capturedBlob = blob;
    return "blob:contour-heatmap";
  }) as typeof URL.createObjectURL;
  URL.revokeObjectURL = vi.fn() as typeof URL.revokeObjectURL;
  const createElement = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation((tagName: string, options?: ElementCreationOptions) => {
    const element = createElement(tagName, options);
    if (tagName.toLowerCase() === "a" && element instanceof HTMLAnchorElement) {
      element.click = () => {
        capturedDownloadName = element.download;
      };
    }
    return element;
  });
}

const table: DatasetPreviewTable = {
  columns: [
    { id: "x", label: "x", type: "double" },
    { id: "y", label: "y", type: "double" },
    { id: "score", label: "score", type: "integer" },
    { id: "label", label: "label", type: "string" }
  ],
  rows: [
    { x: "1", y: "1", score: "8", label: "North" },
    { x: "1", y: "2", score: "4", label: "South" },
    { x: "2", y: "1", score: "12", label: "East" }
  ],
  totalRows: 3
};
