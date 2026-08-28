// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import { ContourMapBoard } from "./ContourVisualizationBoardViews";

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

describe("ContourMapBoard", () => {
  it("renders coordinate points and exports the visible mapped data columns", async () => {
    renderMapBoard();

    expect(container?.querySelector(".contour-map-board")).toBeTruthy();
    expect(container?.querySelectorAll(".contour-map-point").length).toBe(3);
    expect(container?.textContent).toContain("lat by lng");
    expect(container?.textContent).toContain("Colored by vibe");
    expect(container?.textContent).toContain("Restless");

    mockCsvDownload();

    act(() => {
      buttonByText("Export CSV").click();
    });

    expect(capturedDownloadName).toBe("untitled-map-board.csv");
    expect(capturedBlob).toBeTruthy();
    expect(await capturedBlob?.text()).toBe([
      "Latitude,Longitude,Label,lat,lng,name,vibe",
      "41.2,-73.9,Blood Manor,41.2,-73.9,Blood Manor,Restless",
      "40.8,-74.1,Whispering Estate,40.8,-74.1,Whispering Estate,Quiet",
      "42.1,-72.8,North Hall,42.1,-72.8,North Hall,Restless"
    ].join("\r\n"));

    act(() => {
      buttonByText("Show data").click();
    });

    expect(container?.textContent).toContain("Mapped point source preview");
    expect(container?.textContent).toContain("Blood Manor");
    expect(dataTableHeaders()).toEqual(["#", "Latitude", "Longitude", "Label", "lat", "lng", "name", "vibe"]);

    act(() => {
      buttonByText("Select columns").click();
    });

    expect(container?.querySelector(".contour-pivot-data-column-menu")).toBeTruthy();

    act(() => {
      menuItemByText("vibe").click();
    });

    expect(dataTableHeaders()).toEqual(["#", "Latitude", "Longitude", "Label", "lat", "lng", "name"]);

    act(() => {
      dataPanelButtonByText("Export").click();
    });

    expect(capturedDownloadName).toBe("untitled-map-board.csv");
    expect(capturedBlob).toBeTruthy();
    expect(await capturedBlob?.text()).toBe([
      "Latitude,Longitude,Label,lat,lng,name",
      "41.2,-73.9,Blood Manor,41.2,-73.9,Blood Manor",
      "40.8,-74.1,Whispering Estate,40.8,-74.1,Whispering Estate",
      "42.1,-72.8,North Hall,42.1,-72.8,North Hall"
    ].join("\r\n"));
  });
});

function renderMapBoard() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <ContourMapBoard
          addToDashboardLabel="Add to dashboard"
          boardMenuLabel="Board menu"
          showDataLabel="Show data"
          table={table}
          title="Untitled map board"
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
  const button = Array.from(container?.querySelectorAll(".contour-map-data-panel button") ?? []).find((candidate) => candidate.textContent?.includes(text));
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
    .map((header) => header.querySelector("span")?.textContent?.trim() || header.textContent?.trim() || "#")
    .filter(Boolean);
}

function mockCsvDownload() {
  URL.createObjectURL = ((blob: Blob) => {
    capturedBlob = blob;
    return "blob:contour-map";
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
    { id: "lat", label: "lat", type: "double" },
    { id: "lng", label: "lng", type: "double" },
    { id: "vibe", label: "vibe", type: "string" }
  ],
  rows: [
    { name: "Blood Manor", lat: "41.2", lng: "-73.9", vibe: "Restless" },
    { name: "Whispering Estate", lat: "40.8", lng: "-74.1", vibe: "Quiet" },
    { name: "North Hall", lat: "42.1", lng: "-72.8", vibe: "Restless" }
  ],
  totalRows: 3
};
