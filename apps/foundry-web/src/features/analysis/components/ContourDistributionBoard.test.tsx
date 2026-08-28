// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import { ContourDistributionBoard } from "./ContourDistributionBoard";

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

  function Spinner() {
    return React.createElement("span", { "data-spinner": true });
  }

  return { Button, Icon, Spinner };
});

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) {
    act(() => root?.unmount());
  }
  container?.remove();
  root = undefined;
  container = undefined;
});

describe("ContourDistributionBoard", () => {
  it("renders numeric distribution buckets and applies a selected range", () => {
    const onApplyBin = vi.fn();
    const onShowData = vi.fn();

    renderDistributionBoard({
      onApplyBin,
      onShowData
    });

    expect(container?.querySelector(".contour-distribution-board")).toBeTruthy();
    expect(container?.querySelectorAll(".contour-distribution-bar")).toHaveLength(8);
    expect(container?.textContent).not.toContain("Summary is current for this visualization.");

    act(() => {
      (container?.querySelector(".contour-distribution-bar") as HTMLButtonElement).click();
    });

    expect(onApplyBin).toHaveBeenCalledWith(expect.objectContaining({
      count: expect.any(Number),
      label: expect.any(String)
    }));

    act(() => {
      buttonByText("Show data").click();
    });

    expect(onShowData).toHaveBeenCalledTimes(1);

    act(() => {
      buttonByText("Calculate summary").click();
    });

    expect(container?.textContent).toContain("Summary is current for this visualization.");
    expect(container?.textContent).toContain("Axis: average_purity");
    expect(container?.textContent).toContain("8 bins");
    expect(container?.textContent).toContain("4 rows covered");
  });

  it("lets the distribution data panel choose visible columns", () => {
    renderDistributionBoard({ dataOpen: true });

    expect(dataTableHeaders()).toEqual(["#", "part_id", "average_purity", "defect_count"]);

    act(() => {
      buttonByText("Select columns").click();
    });

    expect(container?.querySelector(".contour-histogram-data-column-menu")).toBeTruthy();

    act(() => {
      menuItemByText("defect_count").click();
    });

    expect(dataTableHeaders()).toEqual(["#", "part_id", "average_purity"]);
  });
});

function renderDistributionBoard(overrides: Partial<Parameters<typeof ContourDistributionBoard>[0]> = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const props: Parameters<typeof ContourDistributionBoard>[0] = {
    addToDashboardLabel: "Add to dashboard",
    boardMenuLabel: "Board menu",
    canEdit: true,
    columnId: "average_purity",
    columnMenuOpen: false,
    dataLoading: false,
    dataOpen: false,
    metricColumnId: "defect_count",
    selectedBin: null,
    phase: "ready",
    showDataLabel: "Show data",
    table: distributionTable,
    title: "Untitled distribution board",
    updatingTransform: false,
    onApplyBin: vi.fn(),
    onCloseConfig: vi.fn(),
    onColumnMenuToggle: vi.fn(),
    onColumnSelect: vi.fn(),
    onHideData: vi.fn(),
    onMetricColumnSelect: vi.fn(),
    onRemoveBin: vi.fn(),
    onShowData: vi.fn(),
    onUpdateConfig: vi.fn(),
    ...overrides
  };

  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <ContourDistributionBoard {...props} />
      </I18nProvider>
    );
  });
}

function buttonByText(text: string): HTMLButtonElement {
  const button = Array.from(container?.querySelectorAll("button") ?? [])
    .find((candidate) => candidate.textContent?.includes(text));
  if (!button) throw new Error(`Button not found: ${text}`);
  return button as HTMLButtonElement;
}

function menuItemByText(text: string): HTMLButtonElement {
  const button = Array.from(container?.querySelectorAll(".contour-histogram-data-column-menu button") ?? [])
    .find((candidate) => candidate.textContent?.includes(text));
  if (!button) throw new Error(`Menu item not found: ${text}`);
  return button as HTMLButtonElement;
}

function dataTableHeaders(): string[] {
  return Array.from(container?.querySelectorAll(".contour-histogram-data-grid th") ?? [])
    .map((header) => header.textContent?.trim() || "#");
}

const distributionTable: DatasetPreviewTable = {
  columns: [
    { id: "part_id", label: "part_id", type: "string" },
    { id: "average_purity", label: "average_purity", type: "double" },
    { id: "defect_count", label: "defect_count", type: "integer" }
  ],
  rows: [
    { part_id: "PART-001", average_purity: "10", defect_count: "2" },
    { part_id: "PART-002", average_purity: "20", defect_count: "4" },
    { part_id: "PART-003", average_purity: "30", defect_count: "6" },
    { part_id: "PART-004", average_purity: "40", defect_count: "8" }
  ],
  totalRows: 4
};
