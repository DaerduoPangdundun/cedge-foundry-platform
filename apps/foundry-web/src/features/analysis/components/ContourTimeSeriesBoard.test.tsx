// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import { ContourTimeSeriesBoard } from "./ContourVisualizationBoardViews";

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

describe("ContourTimeSeriesBoard", () => {
  it("renders date buckets and exports the aggregated data panel", async () => {
    renderTimeSeriesBoard();

    expect(container?.querySelector(".contour-time-series-board")).toBeTruthy();
    expect(container?.querySelectorAll(".contour-time-series-point").length).toBeGreaterThan(0);
    expect(container?.textContent).toContain("score over updated_at");
    expect(container?.textContent).toContain("2026-06-30");

    mockCsvDownload();

    act(() => {
      buttonByText("Export CSV").click();
    });

    expect(capturedDownloadName).toBe("untitled-time-series-board.csv");
    expect(capturedBlob).toBeTruthy();
    expect(await capturedBlob?.text()).toBe(expectedTimeSeriesCsv);

    act(() => {
      buttonByText("Show data").click();
    });

    expect(container?.textContent).toContain("Aggregated time buckets");

    act(() => {
      dataPanelButtonByText("Export").click();
    });

    expect(capturedDownloadName).toBe("untitled-time-series-board.csv");
    expect(capturedBlob).toBeTruthy();
    expect(await capturedBlob?.text()).toBe(expectedTimeSeriesCsv);
  });
});

const expectedTimeSeriesCsv = [
  "Time bucket,Series,value,Source rows",
  "2026-06-30,Series,15,2",
  "2026-07-01,Series,30,1"
].join("\r\n");

function renderTimeSeriesBoard() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <ContourTimeSeriesBoard
          addToDashboardLabel="Add to dashboard"
          boardMenuLabel="Board menu"
          showDataLabel="Show data"
          table={table}
          title="Untitled time series board"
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
  const button = Array.from(container?.querySelectorAll(".contour-time-series-data-panel button") ?? []).find((candidate) => candidate.textContent?.includes(text));
  if (!button) throw new Error(`Missing data panel button ${text}`);
  return button as HTMLButtonElement;
}

function mockCsvDownload() {
  URL.createObjectURL = ((blob: Blob) => {
    capturedBlob = blob;
    return "blob:contour-time-series";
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
    { id: "updated_at", label: "updated_at", type: "date" },
    { id: "score", label: "score", type: "double" },
    { id: "status", label: "status", type: "string" }
  ],
  rows: [
    { updated_at: "2026-06-30", score: "10", status: "Ready" },
    { updated_at: "2026-06-30", score: "20", status: "Ready" },
    { updated_at: "2026-07-01", score: "30", status: "Imported" }
  ],
  totalRows: 3
};
