// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import { ContourPivotTableBoard } from "./ContourAggregationBoardViews";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");

  function Button({
    active: _active,
    children,
    icon,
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

describe("ContourPivotTableBoard", () => {
  it("materializes pivot data and exports the visible pivot columns", async () => {
    renderPivotTableBoard();

    expect(container?.textContent).toContain("No pivot result yet");
    expect(container?.querySelector(".contour-pivot-result table")).toBeNull();
    expect(buttonByText("Export CSV").disabled).toBe(true);

    act(() => {
      buttonByText("Show data").click();
    });
    expect(container?.textContent).toContain("Compute the pivot result before opening result data.");

    act(() => {
      buttonByText("Compute").click();
    });

    expect(container?.textContent).toContain("Pivot result is current.");
    expect(container?.querySelector(".contour-pivot-result table")).toBeTruthy();
    expect(container?.textContent).toContain("count_distinct_of_part_id");
    expect(container?.textContent).toContain("eq-1");
    expect(container?.textContent).toContain("eq-2");
    expect(container?.textContent).toContain("Pivot result");
    expect(dataTableHeaders()).toEqual(["#", "equipment_id", "count_distinct_of_part_id"]);
    expect(buttonByText("Export CSV").disabled).toBe(false);

    mockCsvDownload();

    act(() => {
      buttonByText("Export CSV").click();
    });

    expect(capturedDownloadName).toBe("untitled-pivot-table-board.csv");
    expect(capturedBlob).toBeTruthy();
    expect(await capturedBlob?.text()).toBe("equipment_id,count_distinct_of_part_id\r\neq-1,2\r\neq-2,1");

    act(() => {
      buttonByText("Select columns").click();
    });

    expect(container?.querySelector(".contour-pivot-data-column-menu")).toBeTruthy();

    act(() => {
      menuItemByText("count_distinct_of_part_id").click();
    });

    expect(dataTableHeaders()).toEqual(["#", "equipment_id"]);

    act(() => {
      dataPanelButtonByText("Export").click();
    });

    expect(capturedDownloadName).toBe("untitled-pivot-table-board.csv");
    expect(capturedBlob).toBeTruthy();
    expect(await capturedBlob?.text()).toBe("equipment_id\r\neq-1\r\neq-2");

    act(() => {
      buttonByText("Source rows").click();
    });
    expect(container?.textContent).toContain("part-a");
    expect(dataTableHeaders()).toEqual(["#", "equipment_id", "part_id", "capacity"]);
  });
});

function renderPivotTableBoard() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <ContourPivotTableBoard
          addToDashboardLabel="Add to dashboard"
          boardMenuLabel="Board menu"
          computeLabel="Compute"
          showDataLabel="Show data"
          table={table}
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
  const button = Array.from(container?.querySelectorAll(".contour-pivot-data-panel button") ?? []).find((candidate) => candidate.textContent?.includes(text));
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
    return "blob:contour-pivot";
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
    { id: "equipment_id", label: "equipment_id", type: "string" },
    { id: "part_id", label: "part_id", type: "string" },
    { id: "capacity", label: "capacity", type: "integer" }
  ],
  rows: [
    { equipment_id: "eq-1", part_id: "part-a", capacity: "10" },
    { equipment_id: "eq-1", part_id: "part-b", capacity: "20" },
    { equipment_id: "eq-2", part_id: "part-b", capacity: "30" }
  ],
  totalRows: 3
};
