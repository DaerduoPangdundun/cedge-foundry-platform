// @vitest-environment happy-dom

import { act, Fragment } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import {
  CONTOUR_BOARD_COPY_EVENT,
  CONTOUR_BOARD_CLIPBOARD_STORAGE_KEY,
  ContourBoardFullscreenButton,
  ContourBoardMenuButton,
  ContourFlowArrow,
  ContourWorkspaceSourceCard
} from "./ContourWorkspaceShell";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");

  function Button({
    active: _active,
    children,
    icon,
    minimal: _minimal,
    rightIcon: _rightIcon,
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

describe("ContourFlowArrow", () => {
  it("collapses the leading connector when two flow arrows are adjacent", () => {
    renderFlowArrows();

    const arrows = Array.from(container?.querySelectorAll(".contour-analysis-flow-arrow") ?? []);

    expect(arrows).toHaveLength(2);
    expect(arrows[0]?.classList.contains("is-collapsed")).toBe(true);
    expect(arrows[1]?.classList.contains("is-collapsed")).toBe(false);
  });

  it("collapses all leading connectors when several flow arrows are adjacent", () => {
    renderFlowArrows({ count: 3 });

    const arrows = Array.from(container?.querySelectorAll(".contour-analysis-flow-arrow") ?? []);

    expect(arrows).toHaveLength(3);
    expect(arrows[0]?.classList.contains("is-collapsed")).toBe(true);
    expect(arrows[1]?.classList.contains("is-collapsed")).toBe(true);
    expect(arrows[2]?.classList.contains("is-collapsed")).toBe(false);
    expect(arrows[0]?.hasAttribute("hidden")).toBe(true);
    expect(arrows[1]?.hasAttribute("hidden")).toBe(true);
    expect(arrows[2]?.hasAttribute("hidden")).toBe(false);
  });

  it("collapses a connector when only empty shells sit before the next connector", () => {
    renderFlowArrows({ count: 2, includeEmptyShell: true });

    const arrows = Array.from(container?.querySelectorAll(".contour-analysis-flow-arrow") ?? []);

    expect(arrows).toHaveLength(2);
    expect(arrows[0]?.classList.contains("is-collapsed")).toBe(true);
    expect(arrows[1]?.classList.contains("is-collapsed")).toBe(false);
  });

  it("collapses a connector immediately after the upstream board picker", () => {
    renderFlowArrows({ count: 2, includeUpstreamPickerBeforeSecond: true });

    const arrows = Array.from(container?.querySelectorAll(".contour-analysis-flow-arrow") ?? []);

    expect(arrows).toHaveLength(2);
    expect(arrows[1]?.classList.contains("is-collapsed")).toBe(true);
    expect(arrows[1]?.hasAttribute("hidden")).toBe(true);
  });

  it("does not render default down chevrons between boards", () => {
    renderFlowArrows();

    expect(container?.querySelector('[data-icon="chevron-down"]')).toBeNull();
  });

  it("routes insert-board clicks through the path connector action", () => {
    const onInsertBoard = vi.fn();

    renderFlowArrows({ count: 1, canInsertBoard: true, onInsertBoard });

    act(() => {
      buttonByText("Insert board").click();
    });

    expect(onInsertBoard).toHaveBeenCalledTimes(1);
  });

  it("routes edit-path clicks through the path connector action", () => {
    const onEditPath = vi.fn();

    renderFlowArrows({ count: 1, canEditPath: true, onEditPath });

    act(() => {
      buttonByText("Edit path").click();
    });

    expect(onEditPath).toHaveBeenCalledTimes(1);
  });

  it("routes paste-board clicks through the path connector action", () => {
    const onPasteBoard = vi.fn();

    renderFlowArrows({ count: 1, canPasteBoard: true, onPasteBoard });

    act(() => {
      buttonByText("Paste board").click();
    });

    expect(onPasteBoard).toHaveBeenCalledTimes(1);
  });

  it("does not expose insert-board as an active action without a handler", () => {
    renderFlowArrows({ count: 1 });

    expect(buttonByText("Insert board").disabled).toBe(true);
  });

  it("does not expose edit-path as an active action without a handler", () => {
    renderFlowArrows({ count: 1 });

    expect(buttonByText("Edit path").disabled).toBe(true);
  });

  it("does not expose paste-board as an active action without a handler", () => {
    renderFlowArrows({ count: 1 });

    expect(buttonByText("Paste board").disabled).toBe(true);
  });
});

describe("ContourBoardFullscreenButton", () => {
  it("toggles expanded board chrome on the containing section", () => {
    renderFullscreenButton();

    const board = container?.querySelector("section");
    const button = container?.querySelector("button");

    expect(board?.classList.contains("is-contour-board-expanded")).toBe(false);
    expect(button?.getAttribute("aria-pressed")).toBe("false");

    act(() => {
      button?.click();
    });

    expect(board?.classList.contains("is-contour-board-expanded")).toBe(true);
    expect(board?.getAttribute("data-contour-board-expanded")).toBe("true");
    expect(button?.getAttribute("aria-pressed")).toBe("true");

    act(() => {
      button?.click();
    });

    expect(board?.classList.contains("is-contour-board-expanded")).toBe(false);
    expect(board?.getAttribute("data-contour-board-expanded")).toBe("false");
    expect(button?.getAttribute("aria-pressed")).toBe("false");
  });
});

describe("ContourBoardMenuButton", () => {
  it("opens board actions and reports staged actions", () => {
    renderBoardMenuButton();

    const button = container?.querySelector("button");

    expect(container?.querySelector('[role="menu"]')).toBeNull();
    expect(button?.getAttribute("aria-expanded")).toBe("false");

    act(() => {
      button?.click();
    });

    expect(container?.querySelector('[role="menu"]')).toBeTruthy();
    expect(button?.getAttribute("aria-expanded")).toBe("true");

    act(() => {
      buttonByText("View details").click();
    });

    expect(container?.textContent).toContain("Resource identity, location, size, and schema summary.");

    act(() => {
      button?.click();
    });
    act(() => {
      buttonByText("Copy to new analysis").click();
    });

    expect(container?.textContent).toContain("Untitled board is staged for a new analysis.");
  });

  it("copies a board payload for path paste actions", () => {
    const copyListener = vi.fn();
    window.addEventListener(CONTOUR_BOARD_COPY_EVENT, copyListener);
    localStorage.removeItem(CONTOUR_BOARD_CLIPBOARD_STORAGE_KEY);

    renderBoardMenuButton();

    act(() => {
      container?.querySelector("button")?.click();
    });
    act(() => {
      buttonByText("Copy to new analysis").click();
    });

    const stored = JSON.parse(localStorage.getItem(CONTOUR_BOARD_CLIPBOARD_STORAGE_KEY) ?? "{}") as { title?: string };
    expect(stored.title).toBe("Untitled board");
    expect(copyListener).toHaveBeenCalledTimes(1);

    window.removeEventListener(CONTOUR_BOARD_COPY_EVENT, copyListener);
  });
});

describe("ContourWorkspaceSourceCard", () => {
  it("uses source-specific data toggle copy", () => {
    renderSourceCard({ sourceDataOpen: false });

    expect(buttonByText("Show source data")).toBeTruthy();
    expect(container?.textContent).not.toContain("Show data");
  });

  it("uses source-specific hide copy when source data is open", () => {
    renderSourceCard({ sourceDataOpen: true });

    expect(buttonByText("Hide source data")).toBeTruthy();
    expect(container?.textContent).not.toContain("Hide data");
  });
});

function renderFlowArrows({
  count = 2,
  includeEmptyShell = false,
  includeUpstreamPickerBeforeSecond = false,
  canEditPath,
  canInsertBoard,
  canPasteBoard,
  onEditPath,
  onInsertBoard,
  onPasteBoard
}: {
  count?: number;
  includeEmptyShell?: boolean;
  includeUpstreamPickerBeforeSecond?: boolean;
  canEditPath?: boolean;
  canInsertBoard?: boolean;
  canPasteBoard?: boolean;
  onEditPath?: () => void;
  onInsertBoard?: () => void;
  onPasteBoard?: () => void;
} = {}) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const arrows = Array.from({ length: count }, (_, index) => (
    <Fragment key={index}>
      {includeEmptyShell && index > 0 ? <section style={{ height: "0px" }} /> : null}
      {includeUpstreamPickerBeforeSecond && index === 1 ? (
        <section className="contour-analysis-board has-upstream-board" style={{ height: "120px" }} />
      ) : null}
      <ContourFlowArrow
        canEditPath={canEditPath}
        canInsertBoard={canInsertBoard}
        canPasteBoard={canPasteBoard}
        onEditPath={onEditPath}
        onInsertBoard={onInsertBoard}
        onPasteBoard={onPasteBoard}
      />
    </Fragment>
  ));

  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        {arrows}
        <section style={{ height: "120px" }} />
      </I18nProvider>
    );
  });
}

function renderSourceCard({ sourceDataOpen }: { sourceDataOpen: boolean }) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <ContourWorkspaceSourceCard
          activePathName="Windchill Parts"
          activePathTableSizeLabel="25 rows, 11 columns, 1 file"
          canEdit
          datasetName="Windchill Parts"
          datasetPath="/demo/raw_data/windchill_parts"
          isResultingSetPath={false}
          resourceId="windchill_wrs_core_entityset_prodmgmt_parts"
          selected
          sourceDataOpen={sourceDataOpen}
          sourceDescriptionLabel="Input dataset"
          tableSizeLabel="25 rows, 11 columns, 1 file"
          updatedAtLabel="2026-07-08"
          onSelect={() => undefined}
          onToggleData={() => undefined}
        />
      </I18nProvider>
    );
  });
}

function renderFullscreenButton() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <section>
          <ContourBoardFullscreenButton label="Fullscreen" />
        </section>
      </I18nProvider>
    );
  });
}

function renderBoardMenuButton() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <section>
          <ContourBoardMenuButton boardTitle="Untitled board" label="Board menu" />
        </section>
      </I18nProvider>
    );
  });
}

function buttonByText(text: string) {
  const button = Array.from(container?.querySelectorAll("button") ?? []).find((candidate) => candidate.textContent?.includes(text));
  if (!button) throw new Error(`Missing button ${text}`);
  return button;
}
