import type { ComponentProps, Dispatch, ReactNode, SetStateAction } from "react";
import type { I18nApi } from "../../../i18n";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import type { ContourAnalysisBoardState } from "../ContourAnalysisModel";
import type { ContourAnalysisMetadataConfigSnapshot } from "../ContourAnalysisWorkspaceModel";
import type { ContourCombineColumnsState } from "../models/ContourCombineColumnsModel";
import type { ContourDuplicateColumnState } from "../models/ContourDuplicateColumnModel";
import type { ContourExportState } from "../models/ContourExportModel";
import type { ContourExpressionState } from "../models/ContourExpressionModel";
import type { ContourMacroState } from "../models/ContourMacroModel";
import type { ContourObfuscateState } from "../models/ContourObfuscateModel";
import type { ContourRemoveColumnsState } from "../models/ContourRemoveColumnsModel";
import type { ContourRemoveDuplicatesState } from "../models/ContourRemoveDuplicatesModel";
import type { ContourRenameColumnsState } from "../models/ContourRenameColumnsModel";
import type { ContourReorderColumnsState } from "../models/ContourReorderColumnsModel";
import type { ContourSortRowsState } from "../models/ContourSortRowsModel";
import type { ContourSplitColumnState } from "../models/ContourSplitColumnModel";
import type { ContourTextState } from "../models/ContourTextModel";
import {
  DEFAULT_CONTOUR_UNGROUP_SEPARATOR,
  type ContourUngroupRowsState
} from "../models/ContourUngroupRowsModel";
import type { ContourUnionRowsState } from "../models/ContourUnionRowsModel";
import type { ContourUnpivotColumnsState } from "../models/ContourUnpivotColumnsModel";
import type { ContourTableDataTarget } from "../hooks/useContourWorkspaceDataPanelController";
import type { ContourParameter } from "./ContourParametersPanel";
import {
  ContourCombineColumnsBoard,
  ContourDuplicateColumnBoard,
  ContourExportBoard,
  ContourExpressionBoard,
  ContourMacroBoard,
  ContourObfuscateBoard,
  ContourRemoveColumnsBoard,
  ContourRemoveDuplicatesBoard,
  ContourRenameColumnsBoard,
  ContourReorderColumnsBoard,
  ContourSortRowsBoard,
  ContourSplitColumnBoard,
  ContourTextBoard,
  ContourUngroupRowsBoard,
  ContourUnionRowsBoard,
  ContourUnpivotColumnsBoard
} from "./lazyContourTransformBoards";
import { ContourFlowArrow } from "./ContourWorkspaceShell";

type BoardBinding<State> = {
  open: boolean;
  setState: Dispatch<SetStateAction<State>>;
  state: State;
  table: DatasetPreviewTable;
};

type TextBoardBinding = Omit<BoardBinding<ContourTextState>, "table">;

type EnqueueAnalysisAutosave = (
  boardState: ContourAnalysisBoardState,
  reason: string,
  configSnapshot?: ContourAnalysisMetadataConfigSnapshot
) => void;

export type ContourWorkspaceTransformBoardsProps = {
  combine: BoardBinding<ContourCombineColumnsState>;
  currentBoardState: (overrides?: Partial<ContourAnalysisBoardState>) => ContourAnalysisBoardState;
  duplicate: BoardBinding<ContourDuplicateColumnState>;
  enqueueAnalysisAutosave: EnqueueAnalysisAutosave;
  exportBoard: BoardBinding<ContourExportState> & {
    download: () => void;
    sourceTitle: string;
  };
  expression: BoardBinding<ContourExpressionState> & { parameters: ContourParameter[] };
  flowArrowProps: ComponentProps<typeof ContourFlowArrow>;
  i18n: I18nApi;
  inspectionExpression: BoardBinding<ContourExpressionState> & { parameters: ContourParameter[] };
  macro: BoardBinding<ContourMacroState>;
  obfuscate: BoardBinding<ContourObfuscateState> & { columnLabel: string };
  remove: BoardBinding<ContourRemoveColumnsState>;
  removeDuplicates: BoardBinding<ContourRemoveDuplicatesState> & { removedCount: number };
  rename: BoardBinding<ContourRenameColumnsState> & { renameCount: number };
  reorder: BoardBinding<ContourReorderColumnsState>;
  setNotice: (notice: string | null) => void;
  showTableData: (target?: ContourTableDataTarget, loadingDurationMs?: number) => void;
  sort: BoardBinding<ContourSortRowsState> & { columnLabel: string };
  split: BoardBinding<ContourSplitColumnState>;
  text: TextBoardBinding;
  ungroup: BoardBinding<ContourUngroupRowsState>;
  union: BoardBinding<ContourUnionRowsState> & {
    activePathName: string;
    currentDatasetName: string;
  };
  unpivot: BoardBinding<ContourUnpivotColumnsState> & { valueColumnCount: number };
};

export function ContourWorkspaceTransformBoards({
  combine,
  currentBoardState,
  duplicate,
  enqueueAnalysisAutosave,
  exportBoard,
  expression,
  flowArrowProps,
  i18n,
  inspectionExpression,
  macro,
  obfuscate,
  remove,
  removeDuplicates,
  rename,
  reorder,
  setNotice,
  showTableData,
  sort,
  split,
  text,
  ungroup,
  union,
  unpivot
}: ContourWorkspaceTransformBoardsProps) {
  function renderBoard(board: ReactNode) {
    return (
      <>
        <ContourFlowArrow {...flowArrowProps} />
        {board}
      </>
    );
  }

  function persistTransform(
    overrides: Partial<ContourAnalysisBoardState>,
    reason: string,
    configSnapshot?: ContourAnalysisMetadataConfigSnapshot
  ) {
    enqueueAnalysisAutosave(currentBoardState(overrides), reason, configSnapshot);
  }

  return (
    <>
      {union.open ? renderBoard(
        <ContourUnionRowsBoard
          boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
          datasetOptions={[union.currentDatasetName, union.activePathName].filter((name, index, names) => Boolean(name) && names.indexOf(name) === index)}
          mode={union.state.mode}
          state={union.state}
          table={union.table}
          title={i18n.t(union.state.operationFamily === "setMath" ? "contourAnalysis.untitledSetMathBoard" : "contourAnalysis.untitledUnionBoard")}
          onChange={(patch) => union.setState((state) => ({ ...state, ...patch, saved: false }))}
          onSave={() => {
            const selectedDatasetName = union.state.selectedDatasetName ?? union.currentDatasetName;
            const resultName = i18n.t("contourAnalysis.unionResultTitle", {
              source: union.activePathName,
              target: selectedDatasetName
            });
            const nextState = {
              ...union.state,
              selectedDatasetName,
              resultName,
              saved: true
            };
            union.setState(nextState);
            persistTransform({ unionBoardOpen: true }, "union-save", { unionState: nextState });
            showTableData("union", 520);
            setNotice(i18n.t("contourAnalysis.unionSavedNotice", { dataset: selectedDatasetName }));
          }}
        />
      ) : null}

      {text.open ? renderBoard(
        <ContourTextBoard
          boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
          state={text.state}
          title={i18n.t("contourAnalysis.untitledTextBoard")}
          onChange={(patch) => text.setState((state) => ({ ...state, ...patch, saved: false }))}
          onSave={() => {
            const nextState = { ...text.state, saved: true };
            text.setState(nextState);
            persistTransform({ textBoardOpen: true }, "text-save", { textState: nextState });
            setNotice(i18n.t("contourAnalysis.textBoardSavedNotice"));
          }}
        />
      ) : null}

      {expression.open ? renderBoard(
        <ContourExpressionBoard
          parameters={expression.parameters}
          state={expression.state}
          table={expression.table}
          onChange={(patch) => expression.setState((state) => ({ ...state, ...patch, saved: false }))}
          onSave={() => {
            const columnName = expression.state.columnName.trim() || "new_column";
            const nextState = { ...expression.state, columnName, saved: true };
            expression.setState(nextState);
            persistTransform({ expressionBoardOpen: true }, "expression-save", { expressionState: nextState });
            showTableData("expression", 520);
            setNotice(i18n.t("contourAnalysis.expressionSavedNotice", { column: columnName }));
          }}
        />
      ) : null}

      {inspectionExpression.open ? renderBoard(
        <ContourExpressionBoard
          parameters={inspectionExpression.parameters}
          state={inspectionExpression.state}
          table={inspectionExpression.table}
          onChange={(patch) => inspectionExpression.setState((state) => ({ ...state, ...patch, saved: false }))}
          onSave={() => {
            const columnName = inspectionExpression.state.columnName.trim() || "new_column";
            const nextState = { ...inspectionExpression.state, columnName, saved: true };
            inspectionExpression.setState(nextState);
            persistTransform(
              { expressionBoardOpen: true, inspectionExpressionBoardOpen: true },
              "expression-inspection-save",
              { inspectionExpressionState: nextState }
            );
            showTableData("expression", 520);
            setNotice(i18n.t("contourAnalysis.expressionSavedNotice", { column: columnName }));
          }}
        />
      ) : null}

      {combine.open ? renderBoard(
        <ContourCombineColumnsBoard
          boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
          state={combine.state}
          table={combine.table}
          title={i18n.t("contourAnalysis.untitledCombineBoard")}
          onChange={(patch) => combine.setState((state) => ({ ...state, ...patch }))}
          onSave={() => {
            const outputColumnId = combine.state.outputColumnId.trim() || "combined_column";
            const nextState = { ...combine.state, outputColumnId, saved: true };
            combine.setState(nextState);
            persistTransform({ combineBoardOpen: true }, "combine-save", { combineState: nextState });
            showTableData("combine", 520);
            setNotice(i18n.t("contourAnalysis.combineSavedNotice", { column: outputColumnId }));
          }}
        />
      ) : null}

      {duplicate.open ? renderBoard(
        <ContourDuplicateColumnBoard
          boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
          state={duplicate.state}
          table={duplicate.table}
          title={i18n.t("contourAnalysis.untitledDuplicateBoard")}
          onChange={(patch) => duplicate.setState((state) => ({ ...state, ...patch }))}
          onSave={() => {
            const outputColumnId = duplicate.state.outputColumnId.trim() || "column_copy";
            const nextState = { ...duplicate.state, outputColumnId, saved: true };
            duplicate.setState(nextState);
            persistTransform({ duplicateBoardOpen: true }, "duplicate-save", { duplicateState: nextState });
            showTableData("duplicate", 520);
            setNotice(i18n.t("contourAnalysis.duplicateSavedNotice", { column: outputColumnId }));
          }}
        />
      ) : null}

      {split.open ? renderBoard(
        <ContourSplitColumnBoard
          boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
          state={split.state}
          table={split.table}
          title={i18n.t("contourAnalysis.untitledSplitBoard")}
          onChange={(patch) => split.setState((state) => ({ ...state, ...patch }))}
          onSave={() => {
            const outputColumnPrefix = split.state.outputColumnPrefix.trim() || "split_part";
            const nextState = { ...split.state, outputColumnPrefix, saved: true };
            split.setState(nextState);
            persistTransform({ splitBoardOpen: true }, "split-save", { splitState: nextState });
            showTableData("split", 520);
            setNotice(i18n.t("contourAnalysis.splitSavedNotice", { column: split.state.sourceColumnId }));
          }}
        />
      ) : null}

      {ungroup.open ? renderBoard(
        <ContourUngroupRowsBoard
          boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
          state={ungroup.state}
          table={ungroup.table}
          title={i18n.t("contourAnalysis.untitledUngroupBoard")}
          onChange={(patch) => ungroup.setState((state) => ({ ...state, ...patch }))}
          onSave={() => {
            const nextState = {
              ...ungroup.state,
              separator: ungroup.state.separator || DEFAULT_CONTOUR_UNGROUP_SEPARATOR,
              saved: true
            };
            ungroup.setState(nextState);
            persistTransform({ ungroupBoardOpen: true }, "ungroup-save", { ungroupState: nextState });
            showTableData("ungroup", 520);
            setNotice(i18n.t("contourAnalysis.ungroupSavedNotice", { column: ungroup.state.sourceColumnId }));
          }}
        />
      ) : null}

      {remove.open ? renderBoard(
        <ContourRemoveColumnsBoard
          boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
          state={remove.state}
          table={remove.table}
          title={i18n.t("contourAnalysis.untitledRemoveBoard")}
          onChange={(patch) => remove.setState((state) => ({ ...state, ...patch }))}
          onSave={() => {
            const nextState = { ...remove.state, saved: true };
            remove.setState(nextState);
            persistTransform({ removeBoardOpen: true }, "remove-save", { removeState: nextState });
            showTableData("remove", 520);
            setNotice(i18n.t("contourAnalysis.removeSavedNotice", {
              count: i18n.number(remove.state.removedColumnIds.length)
            }));
          }}
        />
      ) : null}

      {rename.open ? renderBoard(
        <ContourRenameColumnsBoard
          boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
          state={rename.state}
          table={rename.table}
          title={i18n.t("contourAnalysis.untitledRenameBoard")}
          onChange={(patch) => rename.setState((state) => ({ ...state, ...patch }))}
          onSave={() => {
            const nextState = { ...rename.state, saved: true };
            rename.setState(nextState);
            persistTransform({ renameBoardOpen: true }, "rename-save", { renameState: nextState });
            showTableData("rename", 520);
            setNotice(i18n.t("contourAnalysis.renameSavedNotice", {
              count: i18n.number(rename.renameCount)
            }));
          }}
        />
      ) : null}

      {reorder.open ? renderBoard(
        <ContourReorderColumnsBoard
          boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
          state={reorder.state}
          table={reorder.table}
          title={i18n.t("contourAnalysis.untitledReorderBoard")}
          onChange={(patch) => reorder.setState((state) => ({ ...state, ...patch }))}
          onSave={() => {
            const nextState = { ...reorder.state, saved: true };
            reorder.setState(nextState);
            persistTransform({ reorderBoardOpen: true }, "reorder-save", { reorderState: nextState });
            showTableData("reorder", 520);
            setNotice(i18n.t("contourAnalysis.reorderSavedNotice"));
          }}
        />
      ) : null}

      {obfuscate.open ? renderBoard(
        <ContourObfuscateBoard
          boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
          state={obfuscate.state}
          table={obfuscate.table}
          title={i18n.t("contourAnalysis.untitledObfuscateBoard")}
          onChange={(patch) => obfuscate.setState((state) => ({ ...state, ...patch }))}
          onSave={() => {
            const nextState = { ...obfuscate.state, saved: true };
            obfuscate.setState(nextState);
            persistTransform({ obfuscateBoardOpen: true }, "obfuscate-save", { obfuscateState: nextState });
            showTableData("obfuscate", 520);
            setNotice(i18n.t("contourAnalysis.obfuscateSavedNotice", {
              column: obfuscate.columnLabel || obfuscate.state.columnId
            }));
          }}
        />
      ) : null}

      {unpivot.open ? renderBoard(
        <ContourUnpivotColumnsBoard
          boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
          state={unpivot.state}
          table={unpivot.table}
          title={i18n.t("contourAnalysis.untitledUnpivotBoard")}
          onChange={(patch) => unpivot.setState((state) => ({ ...state, ...patch }))}
          onSave={() => {
            const nextState = { ...unpivot.state, saved: true };
            unpivot.setState(nextState);
            persistTransform({ unpivotBoardOpen: true }, "unpivot-save", { unpivotState: nextState });
            showTableData("unpivot", 520);
            setNotice(i18n.t("contourAnalysis.unpivotSavedNotice", {
              count: i18n.number(unpivot.valueColumnCount)
            }));
          }}
        />
      ) : null}

      {macro.open ? renderBoard(
        <ContourMacroBoard
          boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
          state={macro.state}
          table={macro.table}
          title={i18n.t("contourAnalysis.untitledMacroBoard")}
          onChange={(patch) => macro.setState((state) => ({ ...state, ...patch }))}
          onSave={() => {
            const nextState = { ...macro.state, saved: true };
            macro.setState(nextState);
            persistTransform({ macroBoardOpen: true }, "macro-save", { macroState: nextState });
            showTableData("macro", 520);
            setNotice(i18n.t("contourAnalysis.macroSavedNotice"));
          }}
        />
      ) : null}

      {sort.open ? renderBoard(
        <ContourSortRowsBoard
          boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
          state={sort.state}
          table={sort.table}
          title={i18n.t("contourAnalysis.untitledSortBoard")}
          onChange={(patch) => sort.setState((state) => ({ ...state, ...patch }))}
          onSave={() => {
            const nextState = { ...sort.state, saved: true };
            sort.setState(nextState);
            persistTransform({ sortBoardOpen: true }, "sort-save", { sortState: nextState });
            showTableData("sort", 520);
            setNotice(i18n.t("contourAnalysis.sortSavedNotice", {
              column: sort.columnLabel || sort.state.columnId
            }));
          }}
        />
      ) : null}

      {removeDuplicates.open ? renderBoard(
        <ContourRemoveDuplicatesBoard
          boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
          state={removeDuplicates.state}
          table={removeDuplicates.table}
          title={i18n.t("contourAnalysis.untitledRemoveDuplicatesBoard")}
          onChange={(patch) => removeDuplicates.setState((state) => ({ ...state, ...patch }))}
          onSave={() => {
            const nextState = { ...removeDuplicates.state, saved: true };
            removeDuplicates.setState(nextState);
            persistTransform(
              { removeDuplicatesBoardOpen: true },
              "remove-duplicates-save",
              { removeDuplicatesState: nextState }
            );
            showTableData("removeDuplicates", 520);
            setNotice(i18n.t("contourAnalysis.removeDuplicatesSavedNotice", {
              count: i18n.number(removeDuplicates.removedCount)
            }));
          }}
        />
      ) : null}

      {exportBoard.open ? renderBoard(
        <ContourExportBoard
          boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
          sourceTitle={exportBoard.sourceTitle}
          state={exportBoard.state}
          table={exportBoard.table}
          title={i18n.t("contourAnalysis.untitledExportBoard")}
          onChange={(patch) => exportBoard.setState((state) => ({ ...state, ...patch }))}
          onDownload={exportBoard.download}
        />
      ) : null}
    </>
  );
}
