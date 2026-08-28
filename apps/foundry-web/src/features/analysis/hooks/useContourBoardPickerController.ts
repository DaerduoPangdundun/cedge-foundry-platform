import { useCallback, useMemo, useState } from "react";
import type { I18nApi } from "../../../i18n";
import type { ContourSuggestedBoardId, ContourVisualizeBoardId } from "../ContourAnalysisModel";
import {
  CONTOUR_CATALOG_SEARCH_ITEMS,
  CONTOUR_EDIT_COLUMNS_TOOLS,
  CONTOUR_TRANSFORM_TOOLS,
  contourCatalogItemMatches,
  type ContourEditColumnsToolId,
  type ContourFilterToolItem,
  type ContourTransformToolId
} from "../ContourAnalysisCatalogModel";
import {
  CONTOUR_SUGGESTED_BOARDS,
  CONTOUR_VISUALIZE_BOARDS
} from "../AnalysisViewModel";

export function useContourBoardPickerController({
  canEdit,
  hasFindReplaceBoard,
  i18n,
  onCloseJoinMenus,
  onClosePathMenus,
  onNotice,
  requestedActiveSuggestedBoard,
  requestedActiveVisualizeBoard
}: {
  canEdit: boolean;
  hasFindReplaceBoard: boolean;
  i18n: I18nApi;
  onCloseJoinMenus: () => void;
  onClosePathMenus: () => void;
  onNotice: (notice: string) => void;
  requestedActiveSuggestedBoard: ContourSuggestedBoardId;
  requestedActiveVisualizeBoard: ContourVisualizeBoardId;
}) {
  const [suggestedBoardOpen, setSuggestedBoardOpen] = useState(false);
  const [filterToolOpen, setFilterToolOpen] = useState(false);
  const [suggestedBoardSearch, setSuggestedBoardSearch] = useState("");
  const [activeSuggestedBoard, setActiveSuggestedBoard] = useState<ContourSuggestedBoardId>(requestedActiveSuggestedBoard);
  const [hoveredSuggestedBoard, setHoveredSuggestedBoard] = useState<string | null>(null);
  const [visualizeBoardOpen, setVisualizeBoardOpen] = useState(false);
  const [visualizeBoardSearch, setVisualizeBoardSearch] = useState("");
  const [activeVisualizeBoard, setActiveVisualizeBoard] = useState<ContourVisualizeBoardId>(requestedActiveVisualizeBoard);
  const [connectionToolOpen, setConnectionToolOpen] = useState(false);
  const [transformToolOpen, setTransformToolOpen] = useState(false);
  const [transformToolSearch, setTransformToolSearch] = useState("");
  const [activeTransformTool, setActiveTransformTool] = useState<ContourTransformToolId>("findReplace");
  const [editColumnsOpen, setEditColumnsOpen] = useState(false);
  const [editColumnsSearch, setEditColumnsSearch] = useState("");
  const [activeEditColumnsTool, setActiveEditColumnsTool] = useState<ContourEditColumnsToolId>("columnEditor");

  const suggestedBoards = useMemo(() => {
    const query = suggestedBoardSearch.trim().toLowerCase();
    if (!query) return CONTOUR_SUGGESTED_BOARDS;
    return [
      ...CONTOUR_CATALOG_SEARCH_ITEMS,
      ...CONTOUR_SUGGESTED_BOARDS
    ].filter((board) => contourCatalogItemMatches(board, query, i18n.t));
  }, [i18n, suggestedBoardSearch]);

  const activeBoard = CONTOUR_SUGGESTED_BOARDS.find((board) => board.id === (hoveredSuggestedBoard ?? activeSuggestedBoard))
    ?? CONTOUR_SUGGESTED_BOARDS[0];
  const activeSuggestedCatalogItem = suggestedBoards.find((board) => board.id === (hoveredSuggestedBoard ?? activeSuggestedBoard))
    ?? suggestedBoards[0]
    ?? activeBoard;

  const filterToolItems = useMemo<ContourFilterToolItem[]>(() => {
    const filterBoard = CONTOUR_SUGGESTED_BOARDS.find((board) => board.id === "filter");
    const chartBoard = CONTOUR_VISUALIZE_BOARDS.find((board) => board.id === "chart");
    const distributionBoard = CONTOUR_VISUALIZE_BOARDS.find((board) => board.id === "distribution");
    const pieBoard = CONTOUR_VISUALIZE_BOARDS.find((board) => board.id === "pie");
    const expressionBoard = CONTOUR_CATALOG_SEARCH_ITEMS.find((board) => board.id === "expression");
    const heatmapBoard = CONTOUR_VISUALIZE_BOARDS.find((board) => board.id === "heatmap");
    const mapBoard = CONTOUR_VISUALIZE_BOARDS.find((board) => board.id === "map");
    const timeSeriesBoard = CONTOUR_VISUALIZE_BOARDS.find((board) => board.id === "timeSeries");
    return [filterBoard, chartBoard, distributionBoard, pieBoard, expressionBoard, heatmapBoard, mapBoard, timeSeriesBoard]
      .filter((item): item is ContourFilterToolItem => Boolean(item));
  }, []);
  const activeFilterToolItem = filterToolItems.find((item) => item.id === (hoveredSuggestedBoard ?? "filter"))
    ?? filterToolItems[0]
    ?? activeBoard;

  const connectionToolItems = useMemo(() => {
    const query = suggestedBoardSearch.trim().toLowerCase();
    const items = CONTOUR_CATALOG_SEARCH_ITEMS.filter((board) => (
      board.id === "join"
        || board.id === "enrich"
        || board.id === "link"
        || board.id === "union"
        || board.id === "setMath"
        || board.id === "export"
    ));
    if (!query) return items;
    return items.filter((board) => contourCatalogItemMatches(board, query, i18n.t));
  }, [i18n, suggestedBoardSearch]);
  const activeConnectionToolItem = connectionToolItems.find((item) => item.id === (hoveredSuggestedBoard ?? "join"))
    ?? connectionToolItems[0]
    ?? activeBoard;

  const transformTools = useMemo(() => {
    const query = transformToolSearch.trim().toLowerCase();
    if (!query) return CONTOUR_TRANSFORM_TOOLS;
    return CONTOUR_TRANSFORM_TOOLS.filter((tool) => contourCatalogItemMatches(tool, query, i18n.t));
  }, [i18n, transformToolSearch]);
  const activeTransformToolItem = transformTools.find((tool) => tool.id === activeTransformTool)
    ?? transformTools[0]
    ?? CONTOUR_TRANSFORM_TOOLS[0];

  const visualizeBoards = useMemo(() => {
    const query = visualizeBoardSearch.trim().toLowerCase();
    if (!query) return CONTOUR_VISUALIZE_BOARDS;
    return CONTOUR_VISUALIZE_BOARDS.filter((board) => {
      const label = i18n.t(board.labelKey).toLowerCase();
      const description = i18n.t(board.descriptionKey).toLowerCase();
      return label.includes(query) || description.includes(query);
    });
  }, [i18n, visualizeBoardSearch]);

  const editColumnsTools = useMemo(() => {
    const query = editColumnsSearch.trim().toLowerCase();
    if (!query) return CONTOUR_EDIT_COLUMNS_TOOLS;
    return CONTOUR_EDIT_COLUMNS_TOOLS.filter((tool) => contourCatalogItemMatches(tool, query, i18n.t));
  }, [editColumnsSearch, i18n]);
  const activeEditColumnsItem = editColumnsTools.find((tool) => tool.id === activeEditColumnsTool)
    ?? editColumnsTools[0]
    ?? CONTOUR_EDIT_COLUMNS_TOOLS[0];

  function assertCanEdit() {
    if (canEdit) return true;
    onNotice(i18n.t("contourAnalysis.viewingModeNotice"));
    return false;
  }

  const closeBoardPickers = useCallback(() => {
    setSuggestedBoardOpen(false);
    setFilterToolOpen(false);
    setHoveredSuggestedBoard(null);
    setConnectionToolOpen(false);
    setTransformToolOpen(false);
    setVisualizeBoardOpen(false);
    setEditColumnsOpen(false);
    onCloseJoinMenus();
  }, [onCloseJoinMenus]);

  const resetBoardPickers = useCallback(({
    activeSuggestedBoard: nextActiveSuggestedBoard,
    activeVisualizeBoard: nextActiveVisualizeBoard
  }: {
    activeSuggestedBoard: ContourSuggestedBoardId;
    activeVisualizeBoard: ContourVisualizeBoardId;
  }) => {
    setSuggestedBoardOpen(false);
    setFilterToolOpen(false);
    setSuggestedBoardSearch("");
    setActiveSuggestedBoard(nextActiveSuggestedBoard);
    setHoveredSuggestedBoard(null);
    setConnectionToolOpen(false);
    setTransformToolOpen(false);
    setTransformToolSearch("");
    setActiveTransformTool("findReplace");
    setVisualizeBoardOpen(false);
    setVisualizeBoardSearch("");
    setActiveVisualizeBoard(nextActiveVisualizeBoard);
    setEditColumnsOpen(false);
    setEditColumnsSearch("");
    setActiveEditColumnsTool("columnEditor");
  }, []);

  const closeBoardPickerMenus = useCallback(() => {
    setSuggestedBoardOpen(false);
    setFilterToolOpen(false);
    setConnectionToolOpen(false);
    setTransformToolOpen(false);
    setVisualizeBoardOpen(false);
    setEditColumnsOpen(false);
  }, []);

  function toggleSuggestedBoards() {
    if (!assertCanEdit()) return;
    setVisualizeBoardOpen(false);
    setEditColumnsOpen(false);
    setFilterToolOpen(false);
    onClosePathMenus();
    setSuggestedBoardOpen((open) => {
      const nextOpen = !open;
      if (nextOpen && hasFindReplaceBoard) {
        setSuggestedBoardSearch("");
        setActiveSuggestedBoard("table");
      }
    setHoveredSuggestedBoard(null);
    setTransformToolOpen(false);
    return nextOpen;
    });
  }

  function toggleFilterTool() {
    if (!assertCanEdit()) return;
    setSuggestedBoardOpen(false);
    onClosePathMenus();
    setHoveredSuggestedBoard("filter");
    setTransformToolOpen(false);
    setVisualizeBoardOpen(false);
    setEditColumnsOpen(false);
    setFilterToolOpen((open) => !open);
  }

  function toggleConnectionTool() {
    if (!assertCanEdit()) return;
    setSuggestedBoardOpen(false);
    setFilterToolOpen(false);
    setHoveredSuggestedBoard("join");
    setTransformToolOpen(false);
    setVisualizeBoardOpen(false);
    setEditColumnsOpen(false);
    onClosePathMenus();
    setConnectionToolOpen((open) => !open);
  }

  function toggleVisualizeBoards() {
    if (!assertCanEdit()) return;
    setSuggestedBoardOpen(false);
    setFilterToolOpen(false);
    setConnectionToolOpen(false);
    setHoveredSuggestedBoard(null);
    setTransformToolOpen(false);
    setEditColumnsOpen(false);
    onClosePathMenus();
    setVisualizeBoardOpen((open) => !open);
  }

  function toggleTransformTool() {
    if (!assertCanEdit()) return;
    setSuggestedBoardOpen(false);
    setFilterToolOpen(false);
    setConnectionToolOpen(false);
    setHoveredSuggestedBoard(null);
    setVisualizeBoardOpen(false);
    setEditColumnsOpen(false);
    onClosePathMenus();
    setTransformToolOpen((open) => !open);
  }

  function toggleEditColumns() {
    if (!assertCanEdit()) return;
    setSuggestedBoardOpen(false);
    setFilterToolOpen(false);
    setConnectionToolOpen(false);
    setHoveredSuggestedBoard(null);
    setTransformToolOpen(false);
    setVisualizeBoardOpen(false);
    onClosePathMenus();
    setEditColumnsOpen((open) => !open);
  }

  return {
    activeEditColumnsItem,
    activeEditColumnsTool,
    activeFilterToolItem,
    activeConnectionToolItem,
    activeSuggestedBoard,
    activeSuggestedCatalogItem,
    activeTransformTool,
    activeTransformToolItem,
    activeVisualizeBoard,
    closeBoardPickerMenus,
    closeBoardPickers,
    connectionToolItems,
    connectionToolOpen,
    editColumnsOpen,
    editColumnsSearch,
    editColumnsTools,
    filterToolItems,
    filterToolOpen,
    hoveredSuggestedBoard,
    resetBoardPickers,
    setActiveEditColumnsTool,
    setActiveSuggestedBoard,
    setActiveTransformTool,
    setActiveVisualizeBoard,
    setEditColumnsOpen,
    setEditColumnsSearch,
    setFilterToolOpen,
    setConnectionToolOpen,
    setHoveredSuggestedBoard,
    setSuggestedBoardOpen,
    setSuggestedBoardSearch,
    setTransformToolOpen,
    setTransformToolSearch,
    setVisualizeBoardOpen,
    setVisualizeBoardSearch,
    suggestedBoardOpen,
    suggestedBoardSearch,
    suggestedBoards,
    toggleEditColumns,
    toggleFilterTool,
    toggleConnectionTool,
    toggleSuggestedBoards,
    toggleTransformTool,
    toggleVisualizeBoards,
    transformToolOpen,
    transformToolSearch,
    transformTools,
    visualizeBoardOpen,
    visualizeBoardSearch,
    visualizeBoards
  };
}
