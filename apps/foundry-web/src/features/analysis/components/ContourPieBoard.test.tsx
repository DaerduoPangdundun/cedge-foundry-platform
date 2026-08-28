// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import { ContourPieBoard } from "./ContourVisualizationBoardViews";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");

  function Button({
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

describe("ContourPieBoard", () => {
  it("renders category slices and exports the aggregated data panel", async () => {
    renderPieBoard();

    expect(container?.querySelector(".contour-pie-board")).toBeTruthy();
    expect(container?.querySelectorAll(".contour-pie-legend-row").length).toBe(4);
    expect(container?.textContent).toContain("Share by vibe");
    expect(container?.textContent).toContain("Gothic");
    expect(container?.textContent).toContain("40%");

    mockCsvDownload();

    act(() => {
      buttonByText("Export CSV").click();
    });

    expect(capturedDownloadName).toBe("untitled-pie-chart-board.csv");
    expect(capturedBlob).toBeTruthy();
    expect(await capturedBlob?.text()).toBe(expectedPieCsv);

    act(() => {
      buttonByText("Show data").click();
    });

    expect(container?.textContent).toContain("Aggregated pie slices");
    expect(container?.textContent).toContain("Rustic");

    act(() => {
      dataPanelButtonByText("Export").click();
    });

    expect(capturedDownloadName).toBe("untitled-pie-chart-board.csv");
    expect(capturedBlob).toBeTruthy();
    expect(await capturedBlob?.text()).toBe(expectedPieCsv);
  });
});

const expectedPieCsv = [
  "Category,value,Percentage,Source rows",
  "Gothic,2,40%,2",
  "Ancient,1,20%,1",
  "Damp,1,20%,1",
  "Rustic,1,20%,1"
].join("\r\n");

function renderPieBoard() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <ContourPieBoard
          addToDashboardLabel="Add to dashboard"
          boardMenuLabel="Board menu"
          showDataLabel="Show data"
          table={table}
          title="Untitled pie chart board"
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
  const button = Array.from(container?.querySelectorAll(".contour-pie-data-panel button") ?? []).find((candidate) => candidate.textContent?.includes(text));
  if (!button) throw new Error(`Missing data panel button ${text}`);
  return button as HTMLButtonElement;
}

function mockCsvDownload() {
  URL.createObjectURL = ((blob: Blob) => {
    capturedBlob = blob;
    return "blob:contour-pie";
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
    { id: "name", label: "name", type: "string" },
    { id: "vibe", label: "vibe", type: "string" },
    { id: "capacity", label: "capacity", type: "integer" }
  ],
  rows: [
    { name: "Blood Manor", vibe: "Gothic", capacity: "10" },
    { name: "North Hall", vibe: "Gothic", capacity: "2" },
    { name: "The Wicker Hollow", vibe: "Rustic", capacity: "2" },
    { name: "The Soggy Bog", vibe: "Damp", capacity: "1" },
    { name: "Dusthaven Crypts", vibe: "Ancient", capacity: "2" }
  ],
  totalRows: 5
};
