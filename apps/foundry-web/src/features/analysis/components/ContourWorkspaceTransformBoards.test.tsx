// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import type { ContourAnalysisBoardState } from "../ContourAnalysisModel";
import {
  ContourWorkspaceTransformBoards,
  type ContourWorkspaceTransformBoardsProps
} from "./ContourWorkspaceTransformBoards";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("./lazyContourTransformBoards", async () => {
  const React = await import("react");
  const board = (name: string) => ({
    onDownload,
    onSave
  }: {
    onDownload?: () => void;
    onSave?: () => void;
  }) => React.createElement("button", { onClick: onSave ?? onDownload }, name);

  return {
    ContourCombineColumnsBoard: board("ContourCombineColumnsBoard"),
    ContourDuplicateColumnBoard: board("ContourDuplicateColumnBoard"),
    ContourExportBoard: board("ContourExportBoard"),
    ContourExpressionBoard: board("ContourExpressionBoard"),
    ContourMacroBoard: board("ContourMacroBoard"),
    ContourObfuscateBoard: board("ContourObfuscateBoard"),
    ContourRemoveColumnsBoard: board("ContourRemoveColumnsBoard"),
    ContourRemoveDuplicatesBoard: board("ContourRemoveDuplicatesBoard"),
    ContourRenameColumnsBoard: board("ContourRenameColumnsBoard"),
    ContourReorderColumnsBoard: board("ContourReorderColumnsBoard"),
    ContourSortRowsBoard: board("ContourSortRowsBoard"),
    ContourSplitColumnBoard: board("ContourSplitColumnBoard"),
    ContourTextBoard: board("ContourTextBoard"),
    ContourUngroupRowsBoard: board("ContourUngroupRowsBoard"),
    ContourUnionRowsBoard: board("ContourUnionRowsBoard"),
    ContourUnpivotColumnsBoard: board("ContourUnpivotColumnsBoard")
  };
});

vi.mock("./ContourWorkspaceShell", async () => {
  const React = await import("react");
  return {
    ContourFlowArrow: () => React.createElement("span", { "data-flow-arrow": true })
  };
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

describe("ContourWorkspaceTransformBoards", () => {
  it("persists a text-board save through the deferred renderer boundary", () => {
    const enqueueAnalysisAutosave = vi.fn();
    const setNotice = vi.fn();
    const setTextState = vi.fn();
    const savedBoardState = {
      activeBoardInstance: null,
      calculationBoardOpen: false,
      textBoardOpen: true
    } as ContourAnalysisBoardState;
    const currentBoardState = vi.fn(() => savedBoardState);
    const props = transformProps({
      currentBoardState,
      enqueueAnalysisAutosave,
      setNotice,
      text: {
        open: true,
        setState: setTextState,
        state: { body: "Notes", saved: false, title: "Shift" }
      }
    });

    renderTransformBoards(props);
    act(() => buttonByText("ContourTextBoard").click());

    const nextState = { body: "Notes", saved: true, title: "Shift" };
    expect(setTextState).toHaveBeenCalledWith(nextState);
    expect(currentBoardState).toHaveBeenCalledWith({ textBoardOpen: true });
    expect(enqueueAnalysisAutosave).toHaveBeenCalledWith(
      savedBoardState,
      "text-save",
      { textState: nextState }
    );
    expect(setNotice).toHaveBeenCalledTimes(1);
    expect(container?.querySelectorAll("[data-flow-arrow]")).toHaveLength(1);
  });

  it("keeps export download ownership intact after the render split", () => {
    const download = vi.fn();
    const props = transformProps({
      exportBoard: {
        ...closedBinding(),
        download,
        open: true,
        sourceTitle: "Parts",
        state: {
          exported: false,
          fileName: "parts.csv",
          format: "csv",
          includeHeaders: true
        }
      }
    });

    renderTransformBoards(props);
    act(() => buttonByText("ContourExportBoard").click());

    expect(download).toHaveBeenCalledTimes(1);
    expect(container?.querySelectorAll("[data-flow-arrow]")).toHaveLength(1);
  });
});

function renderTransformBoards(props: ContourWorkspaceTransformBoardsProps) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(<ContourWorkspaceTransformBoards {...props} />));
}

function buttonByText(text: string): HTMLButtonElement {
  const button = Array.from(container?.querySelectorAll("button") ?? [])
    .find((candidate) => candidate.textContent === text);
  if (!button) throw new Error(`Missing button ${text}`);
  return button as HTMLButtonElement;
}

function closedBinding() {
  return {
    open: false,
    setState: vi.fn(),
    state: {},
    table: { columns: [], rows: [], totalRows: 0 }
  };
}

function transformProps(
  overrides: Partial<ContourWorkspaceTransformBoardsProps> = {}
): ContourWorkspaceTransformBoardsProps {
  const binding = closedBinding();
  return {
    combine: binding,
    currentBoardState: () => ({ activeBoardInstance: null, calculationBoardOpen: false }),
    duplicate: binding,
    enqueueAnalysisAutosave: vi.fn(),
    exportBoard: { ...binding, download: vi.fn(), sourceTitle: "Source" },
    expression: { ...binding, parameters: [] },
    flowArrowProps: {
      canEditPath: true,
      canInsertBoard: true,
      canPasteBoard: false,
      onEditPath: vi.fn(),
      onInsertBoard: vi.fn(),
      onPasteBoard: vi.fn()
    },
    i18n: createI18n("en-US"),
    inspectionExpression: { ...binding, parameters: [] },
    macro: binding,
    obfuscate: { ...binding, columnLabel: "" },
    remove: binding,
    removeDuplicates: { ...binding, removedCount: 0 },
    rename: { ...binding, renameCount: 0 },
    reorder: binding,
    setNotice: vi.fn(),
    showTableData: vi.fn(),
    sort: { ...binding, columnLabel: "" },
    split: binding,
    text: { open: false, setState: vi.fn(), state: {} },
    ungroup: binding,
    union: { ...binding, activePathName: "Source", currentDatasetName: "Source" },
    unpivot: { ...binding, valueColumnCount: 0 },
    ...overrides
  } as unknown as ContourWorkspaceTransformBoardsProps;
}
