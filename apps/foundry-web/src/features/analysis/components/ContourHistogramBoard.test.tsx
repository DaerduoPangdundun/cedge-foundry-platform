// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import { ContourHistogramBoard } from "./ContourHistogramBoard";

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

describe("ContourHistogramBoard", () => {
  it("computes a visual summary from the current histogram", () => {
    const onShowData = vi.fn();

    renderHistogramBoard({ onShowData });

    expect(container?.querySelector(".contour-histogram-board")).toBeTruthy();
    expect(container?.querySelectorAll(".contour-histogram-bar")).toHaveLength(3);
    expect(container?.textContent).not.toContain("Summary is current for this visualization.");

    act(() => {
      buttonByText("Show data").click();
    });

    expect(onShowData).toHaveBeenCalledTimes(1);

    act(() => {
      buttonByText("Calculate summary").click();
    });

    expect(container?.textContent).toContain("Summary is current for this visualization.");
    expect(container?.textContent).toContain("Axis: vibe");
    expect(container?.textContent).toContain("3 buckets");
    expect(container?.textContent).toContain("5 rows covered");
    expect(container?.textContent).toContain("Top bucket: stable (3)");
  });
});

function renderHistogramBoard(overrides: Partial<Parameters<typeof ContourHistogramBoard>[0]> = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const props: Parameters<typeof ContourHistogramBoard>[0] = {
    addToDashboardLabel: "Add to dashboard",
    boardMenuLabel: "Board menu",
    canEdit: true,
    columnId: "vibe",
    columnMenuOpen: false,
    dataLoading: false,
    dataOpen: false,
    filterValue: null,
    phase: "ready",
    showDataLabel: "Show data",
    table: histogramTable,
    title: "Untitled histogram board",
    updatingTransform: false,
    onApplyFilter: vi.fn(),
    onCloseConfig: vi.fn(),
    onColumnMenuToggle: vi.fn(),
    onColumnSelect: vi.fn(),
    onHideData: vi.fn(),
    onRemoveFilter: vi.fn(),
    onShowData: vi.fn(),
    onUpdateConfig: vi.fn(),
    ...overrides
  };

  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <ContourHistogramBoard {...props} />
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

const histogramTable: DatasetPreviewTable = {
  columns: [
    { id: "part_id", label: "part_id", type: "string" },
    { id: "vibe", label: "vibe", type: "string" }
  ],
  rows: [
    { part_id: "PART-001", vibe: "stable" },
    { part_id: "PART-002", vibe: "stable" },
    { part_id: "PART-003", vibe: "stable" },
    { part_id: "PART-004", vibe: "watch" },
    { part_id: "PART-005", vibe: "blocked" }
  ],
  totalRows: 5
};
