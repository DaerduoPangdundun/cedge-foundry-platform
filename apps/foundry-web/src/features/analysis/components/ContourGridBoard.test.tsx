// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import { ContourGridBoard } from "./ContourGridBoardViews";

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

describe("ContourGridBoard", () => {
  it("builds a two-dimensional category grid and exports the visible data panel columns", async () => {
    renderGridBoard();

    expect(container?.querySelector(".contour-grid-board")).toBeTruthy();
    expect(container?.textContent).toContain("location by vibe");
    expect(container?.textContent).toContain("Transylvania");
    expect(container?.textContent).toContain("Gothic");
    expect(container?.textContent).toContain("2 rows");

    act(() => {
      buttonByText("Row count").click();
    });
    act(() => {
      buttonByText("Sum scare_aura").click();
    });

    expect(container?.textContent).toContain("Sum scare_aura");
    expect(container?.textContent).toContain("14");

    mockCsvDownload();

    act(() => {
      buttonByText("Export CSV").click();
    });

    expect(capturedDownloadName).toBe("untitled-grid-board.csv");
    expect(capturedBlob).toBeTruthy();
    expect(await capturedBlob?.text()).toBe("Rows,Gothic,Rustic\r\nTransylvania,14,0\r\nBlack Forest,0,9");

    act(() => {
      buttonByText("Show data").click();
    });

    expect(container?.textContent).toContain("Data for Untitled grid board");
    expect(container?.textContent).toContain("Transylvania");
    expect(container?.textContent).toContain("14");
    expect(dataTableHeaders()).toEqual(["#", "Rows", "Gothic", "Rustic"]);

    act(() => {
      buttonByText("Select columns").click();
    });

    expect(container?.querySelector(".contour-pivot-data-column-menu")).toBeTruthy();

    act(() => {
      menuItemByText("Rustic").click();
    });

    expect(dataTableHeaders()).toEqual(["#", "Rows", "Gothic"]);

    act(() => {
      dataPanelButtonByText("Export").click();
    });

    expect(capturedDownloadName).toBe("untitled-grid-board.csv");
    expect(capturedBlob).toBeTruthy();
    expect(await capturedBlob?.text()).toBe("Rows,Gothic\r\nTransylvania,14\r\nBlack Forest,0");
  });
});

function renderGridBoard() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <ContourGridBoard
          addToDashboardLabel="Add to dashboard"
          boardMenuLabel="Board menu"
          showDataLabel="Show data"
          table={table}
          title="Untitled grid board"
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
  const button = Array.from(container?.querySelectorAll(".contour-grid-data-panel button") ?? []).find((candidate) => candidate.textContent?.includes(text));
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
    return "blob:contour-grid";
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
    { id: "location", label: "location", type: "string" },
    { id: "vibe", label: "vibe", type: "string" },
    { id: "scare_aura", label: "scare_aura", type: "integer" }
  ],
  rows: [
    { name: "Blood Manor", location: "Transylvania", vibe: "Gothic", scare_aura: "7" },
    { name: "Bell Tower", location: "Transylvania", vibe: "Gothic", scare_aura: "7" },
    { name: "Wicker Hollow", location: "Black Forest", vibe: "Rustic", scare_aura: "9" }
  ],
  totalRows: 3
};
