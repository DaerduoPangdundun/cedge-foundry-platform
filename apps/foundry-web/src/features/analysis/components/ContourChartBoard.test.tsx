// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import { ContourChartBoard } from "./ContourChartDashboardBoardViews";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");

  function Button({
    active: _active,
    children,
    icon,
    minimal: _minimal,
    rightIcon,
    small: _small,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & Record<string, unknown>) {
    return React.createElement("button", props, children ?? String(icon ?? ""), rightIcon ? React.createElement("span", { "data-icon": rightIcon }) : null);
  }

  function Icon({ icon, ...props }: HTMLAttributes<HTMLSpanElement> & { icon?: string }) {
    return React.createElement("span", { "data-icon": icon, ...props });
  }

  return { Button, Icon };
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

describe("ContourChartBoard", () => {
  it("adds an overlay series with its own y-axis field", () => {
    renderChartBoard();

    expect(container?.querySelector(".contour-chart-board")).toBeTruthy();
    expect(container?.querySelectorAll(".contour-chart-series--main .contour-chart-point").length).toBe(3);
    expect(container?.querySelector(".contour-chart-series--overlay")).toBeFalsy();
    expect(container?.textContent).not.toContain("Chart summary is current.");
    expect(container?.textContent).not.toContain("Add to dashboard - Dashboard draft");
    expect(buttonByText("Add to dashboard").getAttribute("aria-pressed")).toBe("false");

    act(() => {
      buttonByText("Add to dashboard").click();
    });

    expect(container?.textContent).toContain("Add to dashboard - Dashboard draft");
    expect(buttonByText("Add to dashboard").getAttribute("aria-pressed")).toBe("true");

    act(() => {
      buttonByText("Add overlay").click();
    });

    expect(container?.textContent).toContain("Overlay Y-axis");
    expect(container?.querySelectorAll(".contour-chart-series--overlay .contour-chart-point").length).toBe(3);
    expect(container?.textContent).toContain("Overlay series added");

    act(() => {
      buttonByText("Series 2").click();
    });
    act(() => {
      buttonByText("capacity").click();
    });

    expect(container?.textContent).toContain("Unique count of capacity");
    expect(container?.querySelectorAll(".contour-chart-legend-item").length).toBe(2);

    act(() => {
      buttonByText("Calculate summary").click();
    });

    expect(container?.textContent).toContain("Chart summary is current.");
    expect(container?.textContent).toContain("3 chart groups");
    expect(container?.textContent).toContain("3 rows covered");
  });
});

function renderChartBoard() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <ContourChartBoard
          addToDashboardLabel="Add to dashboard"
          boardMenuLabel="Board menu"
          computeLabel="Compute"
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

const table: DatasetPreviewTable = {
  columns: [
    { id: "avg_purity", label: "avg_purity", type: "double" },
    { id: "equipment_id", label: "equipment_id", type: "string" },
    { id: "part_id", label: "part_id", type: "string" },
    { id: "capacity", label: "capacity", type: "integer" }
  ],
  rows: [
    { avg_purity: "1", equipment_id: "eq-1", part_id: "part-a", capacity: "10" },
    { avg_purity: "2", equipment_id: "eq-1", part_id: "part-b", capacity: "20" },
    { avg_purity: "3", equipment_id: "eq-2", part_id: "part-c", capacity: "20" }
  ],
  totalRows: 3
};
