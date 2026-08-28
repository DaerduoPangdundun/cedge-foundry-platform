import { useState, type MutableRefObject } from "react";

export type ContourTableDataTarget = "source" | "table" | "multiColumn" | "findReplace" | "convertTypes" | "filter" | "join" | "union" | "expression" | "combine" | "duplicate" | "split" | "ungroup" | "remove" | "rename" | "reorder" | "obfuscate" | "unpivot" | "macro" | "sort" | "removeDuplicates";

export function useContourWorkspaceDataPanelController({
  canShowTableData,
  clearTableDataTimer,
  onCloseSourceCardMenus,
  onOpenDataPanel,
  tableDataTimerRef
}: {
  canShowTableData: () => boolean;
  clearTableDataTimer: () => void;
  onCloseSourceCardMenus: () => void;
  onOpenDataPanel: () => void;
  tableDataTimerRef: MutableRefObject<number | null>;
}) {
  const [tableDataOpen, setTableDataOpen] = useState(false);
  const [tableDataLoading, setTableDataLoading] = useState(false);
  const [tableDataTarget, setTableDataTarget] = useState<ContourTableDataTarget>("table");
  const [sourceCardSelected, setSourceCardSelected] = useState(false);

  function closeTableData() {
    clearTableDataTimer();
    setTableDataOpen(false);
    setTableDataLoading(false);
  }

  function resetTableData(target: ContourTableDataTarget = "table") {
    clearTableDataTimer();
    setTableDataOpen(false);
    setTableDataLoading(false);
    setTableDataTarget(target);
    setSourceCardSelected(false);
  }

  function showTableData(target: ContourTableDataTarget = "table", loadingDurationMs = 680) {
    if (target === "table" && !canShowTableData()) return;
    clearTableDataTimer();
    setTableDataTarget(target);
    setSourceCardSelected(target === "source");
    onOpenDataPanel();
    setTableDataOpen(true);
    setTableDataLoading(true);
    tableDataTimerRef.current = window.setTimeout(() => {
      tableDataTimerRef.current = null;
      setTableDataLoading(false);
    }, loadingDurationMs);
  }

  function hideTableData() {
    closeTableData();
  }

  function toggleTableData(target: ContourTableDataTarget = "table", loadingDurationMs = 680) {
    if (tableDataOpen && tableDataTarget === target) {
      hideTableData();
      return;
    }
    showTableData(target, loadingDurationMs);
  }

  function selectSourceCard() {
    setSourceCardSelected(true);
    if (tableDataOpen && tableDataTarget === "table") {
      closeTableData();
    }
    onCloseSourceCardMenus();
  }

  return {
    hideTableData,
    resetTableData,
    selectSourceCard,
    setSourceCardSelected,
    setTableDataTarget,
    showTableData,
    sourceCardSelected,
    tableDataLoading,
    tableDataOpen,
    tableDataTarget,
    toggleTableData
  };
}
