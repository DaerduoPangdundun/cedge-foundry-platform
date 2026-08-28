// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import { contourFilterParameterExpression, type ContourFilterConfig, type ContourFilterParameter } from "../ContourAnalysisWorkspaceModel";
import { ContourFilterBoard } from "./ContourFilterBoard";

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

  function InputGroup(props: React.InputHTMLAttributes<HTMLInputElement>) {
    return React.createElement("input", props);
  }

  function Spinner() {
    return React.createElement("span", { "data-spinner": true });
  }

  return { Button, Icon, InputGroup, Spinner };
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

describe("ContourFilterBoard", () => {
  it("summarizes every saved filter rule", () => {
    renderFilterBoard({
      keepMode: "keep",
      matchMode: "all",
      caseSensitive: true,
      removeDuplicateRows: false,
      rules: [
        { columnId: "part_quality_grade", operator: "is", value: "D" },
        { columnId: "part_status", operator: "isNot", value: "Retired" }
      ]
    });

    expect(container?.textContent).toContain("all filters");
    expect(container?.textContent).toContain("part_quality_grade");
    expect(container?.textContent).toContain("D");
    expect(container?.textContent).toContain("part_status");
    expect(container?.textContent).toContain("is not");
    expect(container?.textContent).toContain("Retired");
  });

  it("summarizes saved parameter-backed filter values as readable parameter chips", () => {
    renderFilterBoard({
      keepMode: "keep",
      matchMode: "all",
      caseSensitive: true,
      removeDuplicateRows: false,
      rules: [
        { columnId: "plant", operator: "is", value: contourFilterParameterExpression({ name: "Plant" }) }
      ]
    }, [{ name: "Plant", defaultValue: "Austin" }]);

    expect(container?.textContent).toContain("Plant");
    expect(container?.textContent).not.toContain("parameter(\"Plant\")");
  });

  it("adds a type-aware filter rule for the next available column", () => {
    const onConfigChange = vi.fn();
    const onColumnMenuToggle = vi.fn();

    renderFilterBoard({
      keepMode: "keep",
      matchMode: "all",
      caseSensitive: true,
      removeDuplicateRows: false,
      rules: [
        { columnId: "part_quality_grade", operator: "is", value: "A" },
        { columnId: "part_status", operator: "isNot", value: "Retired" },
        { columnId: "plant", operator: "contains", value: "Aus" }
      ]
    }, [], { isSaved: false, onColumnMenuToggle, onConfigChange });

    act(() => {
      buttonByText("Add filter").click();
    });

    expect(onConfigChange).toHaveBeenCalledWith({
      rules: [
        { columnId: "part_quality_grade", operator: "is", value: "A" },
        { columnId: "part_status", operator: "isNot", value: "Retired" },
        { columnId: "plant", operator: "contains", value: "Aus" },
        { columnId: "inspection_date", operator: "onOrAfter", value: "2025-09-08" }
      ]
    });
    expect(onColumnMenuToggle).toHaveBeenCalledTimes(1);
  });

  it("closes from the header chrome", () => {
    const onClose = vi.fn();

    renderFilterBoard({
      keepMode: "keep",
      matchMode: "all",
      caseSensitive: true,
      removeDuplicateRows: false,
      rules: [
        { columnId: "plant", operator: "contains", value: "Aus" }
      ]
    }, [], { isSaved: false, onClose });

    act(() => {
      buttonByText("cross").click();
    });

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

function renderFilterBoard(
  config: ContourFilterConfig,
  parameters: ContourFilterParameter[] = [],
  options: {
    isSaved?: boolean;
    onClose?: () => void;
    onColumnMenuToggle?: () => void;
    onConfigChange?: (patch: Partial<ContourFilterConfig>) => void;
  } = {}
) {
  container = document.createElement("div");
  document.body.appendChild(container);
  const onColumnMenuToggle = options.onColumnMenuToggle ?? vi.fn();
  const onConfigChange = options.onConfigChange ?? vi.fn();
  const onClose = options.onClose ?? vi.fn();
  root = createRoot(container);
  act(() => {
    root?.render(
      <ContourFilterBoard
        addFilterLabel="Add filter"
        addParameterLabel="Add parameter or term"
        allFiltersLabel="all filters"
        anyFiltersLabel="any filters"
        boardMenuLabel="Board menu"
        calculateSummaryLabel="Calculate summary"
        calculatingLabel="Calculating"
        canEdit
        cancelLabel="Cancel"
        caseSensitiveLabel="Case sensitive"
        columnMenuOpen={false}
        configureBoardLabel="Configure board"
        config={config}
        dataLoading={false}
        dataOpen={false}
        dataSizeLabel="952 rows, 11 columns"
        datePlaceholderLabel="YYYY-MM-DD"
        enabledLabel="Enabled"
        filterOneLabel="Filter 1"
        hideDataLabel="Hide data"
        isSaved={options.isSaved ?? true}
        keepLabel="Keep"
        monthLabels={[
          "January",
          "February",
          "March",
          "April",
          "May",
          "June",
          "July",
          "August",
          "September",
          "October",
          "November",
          "December"
        ]}
        nextMonthLabel="Next month"
        operatorMenuOpen={false}
        parameters={parameters}
        previousMonthLabel="Previous month"
        removeDuplicateRowsLabel="Remove duplicate rows"
        removeLabel="Remove"
        removeRowsLabel="Remove rows"
        rowsThatMatchLabel="rows that match"
        saveLabel="Save"
        savedLabel="Saved"
        selectColumnLabel="Select column"
        showDataLabel="Show data"
        table={filterTable}
        title="Untitled filter"
        weekdayLabels={["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]}
        onCalculateSummary={vi.fn()}
        onCancel={vi.fn()}
        onClose={onClose}
        onColumnMenuToggle={onColumnMenuToggle}
        onColumnSelect={vi.fn()}
        onConfigChange={onConfigChange}
        onHideData={vi.fn()}
        onOperatorMenuToggle={vi.fn()}
        onOperatorSelect={vi.fn()}
        onRuleChange={vi.fn()}
        onSave={vi.fn()}
        onShowData={vi.fn()}
      />
    );
  });
}

function buttonByText(text: string) {
  const button = Array.from(container?.querySelectorAll("button") ?? [])
    .find((candidate) => candidate.textContent === text);
  if (!button) throw new Error(`Button not found: ${text}`);
  return button;
}

const filterTable: DatasetPreviewTable = {
  columns: [
    { id: "part_quality_grade", label: "part_quality_grade", type: "string" },
    { id: "part_status", label: "part_status", type: "string" },
    { id: "plant", label: "plant", type: "string" },
    { id: "inspection_date", label: "inspection_date", type: "date" }
  ],
  rows: [
    { part_quality_grade: "D", part_status: "Active", plant: "Austin" },
    { part_quality_grade: "A", part_status: "Retired", plant: "Detroit" }
  ],
  totalRows: 2
};
