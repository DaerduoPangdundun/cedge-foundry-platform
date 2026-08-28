// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import { ContourSummaryBoard } from "./ContourSummaryBoardViews";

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

afterEach(() => {
  if (root) {
    act(() => root?.unmount());
  }
  container?.remove();
  root = undefined;
  container = undefined;
});

describe("ContourSummaryBoard", () => {
  it("renders row counts, field coverage, and numeric signals", () => {
    renderSummaryBoard();

    expect(container?.querySelector(".contour-summary-board")).toBeTruthy();
    expect(container?.textContent).toContain("Untitled summary board");
    expect(container?.textContent).toContain("Summary is not computed yet");
    expect(container?.textContent).not.toContain("Field coverage");

    act(() => {
      buttonByText("Calculate summary").click();
    });

    expect(container?.textContent).toContain("Summary is current.");
    expect(container?.textContent).toContain("Rows");
    expect(container?.textContent).toContain("3");
    expect(container?.textContent).toContain("Columns");
    expect(container?.textContent).toContain("Field coverage");
    expect(container?.textContent).toContain("region");
    expect(container?.textContent).toContain("Numeric signals");
    expect(container?.textContent).toContain("score");
    expect(container?.querySelectorAll(".contour-summary-board-bar span")).toHaveLength(3);
  });
});

function renderSummaryBoard() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <ContourSummaryBoard
          addToDashboardLabel="Add to dashboard"
          boardMenuLabel="Board menu"
          roleCounts={{ dimension: 2, measure: 1, time: 0 }}
          table={table}
          title="Untitled summary board"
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
    { id: "region", label: "region", type: "string" },
    { id: "score", label: "score", type: "double" },
    { id: "status", label: "status", type: "string" }
  ],
  rows: [
    { region: "North", score: "10", status: "ok" },
    { region: "South", score: "20", status: "" },
    { region: "North", score: "30", status: "ok" }
  ],
  totalRows: 3
};
