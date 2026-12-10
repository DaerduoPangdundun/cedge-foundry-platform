import { Button, Icon, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import type { ContourTableDataTarget } from "../hooks/useContourWorkspaceDataPanelController";
import { ContourTableDataDrawer } from "./ContourTableBoards";

export function ContourWorkspaceBoardResultDataBars({
  activeDataTitle,
  activePathTable,
  activePathTableSizeLabel,
  appliedMultiColumnState,
  canEdit,
  combineDataOpen,
  combineDataTable,
  combineDataTableSizeLabel,
  combineDataTitle,
  duplicateDataOpen,
  duplicateDataTable,
  duplicateDataTableSizeLabel,
  duplicateDataTitle,
  splitDataOpen,
  splitDataTable,
  splitDataTableSizeLabel,
  splitDataTitle,
  ungroupDataOpen,
  ungroupDataTable,
  ungroupDataTableSizeLabel,
  ungroupDataTitle,
  removeDataOpen,
  removeDataTable,
  removeDataTableSizeLabel,
  removeDataTitle,
  renameDataOpen,
  renameDataTable,
  renameDataTableSizeLabel,
  renameDataTitle,
  reorderDataOpen,
  reorderDataTable,
  reorderDataTableSizeLabel,
  reorderDataTitle,
  obfuscateDataOpen,
  obfuscateDataTable,
  obfuscateDataTableSizeLabel,
  obfuscateDataTitle,
  unpivotDataOpen,
  unpivotDataTable,
  unpivotDataTableSizeLabel,
  unpivotDataTitle,
  macroDataOpen,
  macroDataTable,
  macroDataTableSizeLabel,
  macroDataTitle,
  sortDataOpen,
  sortDataTable,
  sortDataTableSizeLabel,
  sortDataTitle,
  removeDuplicatesDataOpen,
  removeDuplicatesDataTable,
  removeDuplicatesDataTableSizeLabel,
  removeDuplicatesDataTitle,
  convertTypesDataOpen,
  convertTypesDataTable,
  convertTypesDataTitle,
  filterDataOpen,
  filterDataTable,
  filterDataTitle,
  expressionDataOpen,
  expressionDataTable,
  expressionDataTableSizeLabel,
  expressionDataTitle,
  findReplaceDataOpen,
  findReplaceDataTable,
  findReplaceDataTitle,
  findReplaceSavePending,
  hasConvertTypesBoard,
  hasCombineBoard,
  hasDuplicateBoard,
  hasSplitBoard,
  hasUngroupBoard,
  hasRemoveBoard,
  hasRenameBoard,
  hasReorderBoard,
  hasObfuscateBoard,
  hasUnpivotBoard,
  hasMacroBoard,
  hasSortBoard,
  hasRemoveDuplicatesBoard,
  hasExpressionBoard,
  hasFilterBoard,
  hasFindReplaceBoard,
  hasJoinBoard,
  hasUnionBoard,
  hasMultiColumnEditorBoard,
  hasTableBoard,
  isResultingSetPath,
  joinDataOpen,
  joinDataTable,
  joinDataTableSizeLabel,
  joinDataTitle,
  unionDataOpen,
  unionDataTable,
  unionDataTableSizeLabel,
  unionDataTitle,
  multiColumnApplyPending,
  multiColumnDataOpen,
  multiColumnDataTable,
  multiColumnDataTitle,
  table,
  tableDataOpen,
  tableDataTarget,
  tableDataLoading,
  tableSizeLabel,
  onCalculateSummary,
  onConvertToPipelineBuilder,
  onHideTableData,
  onOpenSourceAnalysis,
  onSaveAsDataset,
  saveAsDatasetLabel,
  saveAsDatasetPending,
  sourceAnalysisName,
  onStartPathFromResult,
  onToggleTableData
}: {
  activeDataTitle: string;
  activePathTable: DatasetPreviewTable;
  activePathTableSizeLabel: string;
  appliedMultiColumnState: unknown;
  canEdit: boolean;
  combineDataOpen: boolean;
  combineDataTable: DatasetPreviewTable;
  combineDataTableSizeLabel: string;
  combineDataTitle: string;
  duplicateDataOpen: boolean;
  duplicateDataTable: DatasetPreviewTable;
  duplicateDataTableSizeLabel: string;
  duplicateDataTitle: string;
  splitDataOpen: boolean;
  splitDataTable: DatasetPreviewTable;
  splitDataTableSizeLabel: string;
  splitDataTitle: string;
  ungroupDataOpen: boolean;
  ungroupDataTable: DatasetPreviewTable;
  ungroupDataTableSizeLabel: string;
  ungroupDataTitle: string;
  removeDataOpen: boolean;
  removeDataTable: DatasetPreviewTable;
  removeDataTableSizeLabel: string;
  removeDataTitle: string;
  renameDataOpen: boolean;
  renameDataTable: DatasetPreviewTable;
  renameDataTableSizeLabel: string;
  renameDataTitle: string;
  reorderDataOpen: boolean;
  reorderDataTable: DatasetPreviewTable;
  reorderDataTableSizeLabel: string;
  reorderDataTitle: string;
  obfuscateDataOpen: boolean;
  obfuscateDataTable: DatasetPreviewTable;
  obfuscateDataTableSizeLabel: string;
  obfuscateDataTitle: string;
  unpivotDataOpen: boolean;
  unpivotDataTable: DatasetPreviewTable;
  unpivotDataTableSizeLabel: string;
  unpivotDataTitle: string;
  macroDataOpen: boolean;
  macroDataTable: DatasetPreviewTable;
  macroDataTableSizeLabel: string;
  macroDataTitle: string;
  sortDataOpen: boolean;
  sortDataTable: DatasetPreviewTable;
  sortDataTableSizeLabel: string;
  sortDataTitle: string;
  removeDuplicatesDataOpen: boolean;
  removeDuplicatesDataTable: DatasetPreviewTable;
  removeDuplicatesDataTableSizeLabel: string;
  removeDuplicatesDataTitle: string;
  convertTypesDataOpen: boolean;
  convertTypesDataTable: DatasetPreviewTable;
  convertTypesDataTitle: string;
  filterDataOpen: boolean;
  filterDataTable: DatasetPreviewTable;
  filterDataTitle: string;
  expressionDataOpen: boolean;
  expressionDataTable: DatasetPreviewTable;
  expressionDataTableSizeLabel: string;
  expressionDataTitle: string;
  findReplaceDataOpen: boolean;
  findReplaceDataTable: DatasetPreviewTable;
  findReplaceDataTitle: string;
  findReplaceSavePending: boolean;
  hasConvertTypesBoard: boolean;
  hasCombineBoard: boolean;
  hasDuplicateBoard: boolean;
  hasSplitBoard: boolean;
  hasUngroupBoard: boolean;
  hasRemoveBoard: boolean;
  hasRenameBoard: boolean;
  hasReorderBoard: boolean;
  hasObfuscateBoard: boolean;
  hasUnpivotBoard: boolean;
  hasMacroBoard: boolean;
  hasSortBoard: boolean;
  hasRemoveDuplicatesBoard: boolean;
  hasExpressionBoard: boolean;
  hasFilterBoard: boolean;
  hasFindReplaceBoard: boolean;
  hasJoinBoard: boolean;
  hasUnionBoard: boolean;
  hasMultiColumnEditorBoard: boolean;
  hasTableBoard: boolean;
  isResultingSetPath: boolean;
  joinDataOpen: boolean;
  joinDataTable: DatasetPreviewTable;
  joinDataTableSizeLabel: string;
  joinDataTitle: string;
  unionDataOpen: boolean;
  unionDataTable: DatasetPreviewTable;
  unionDataTableSizeLabel: string;
  unionDataTitle: string;
  multiColumnApplyPending: boolean;
  multiColumnDataOpen: boolean;
  multiColumnDataTable: DatasetPreviewTable;
  multiColumnDataTitle: string;
  table: DatasetPreviewTable;
  tableDataOpen: boolean;
  tableDataTarget: ContourTableDataTarget;
  tableDataLoading: boolean;
  tableSizeLabel: string;
  onCalculateSummary: () => void;
  onConvertToPipelineBuilder: () => void;
  onHideTableData: () => void;
  onOpenSourceAnalysis?: () => void;
  onSaveAsDataset: () => void;
  saveAsDatasetLabel?: string;
  saveAsDatasetPending?: boolean;
  sourceAnalysisName?: string;
  onStartPathFromResult: () => void;
  onToggleTableData: (target: ContourTableDataTarget, loadingDurationMs?: number) => void;
}) {
  const i18n = useI18n();
  const multiColumnTableSizeLabel = i18n.t("contourAnalysis.rowsColumnsSize", {
    rows: i18n.number(multiColumnDataTable.totalRows || multiColumnDataTable.rows.length),
    columns: i18n.number(multiColumnDataTable.columns.length)
  });
  const filterTableSizeLabel = tableRowsColumnsSizeLabel(i18n, filterDataTable);
  const convertTypesTableSizeLabel = tableRowsColumnsSizeLabel(i18n, convertTypesDataTable);
  const findReplaceTableSizeLabel = tableRowsColumnsSizeLabel(i18n, findReplaceDataTable);

  if (tableDataOpen && (tableDataTarget === "table" || tableDataTarget === "source")) {
    return (
      <ContourTableDataDrawer
        loading={tableDataLoading}
        previewingRowsLabel={previewingRowsLabel(i18n, table)}
        sizeLabel={tableSizeLabel}
        table={table}
        title={activeDataTitle}
        onClose={onHideTableData}
      />
    );
  }

  if (hasRemoveDuplicatesBoard) {
    return (
      <>
        {removeDuplicatesDataOpen ? (
          <ContourTableDataDrawer
            loading={tableDataLoading}
            previewingRowsLabel={previewingRowsLabel(i18n, removeDuplicatesDataTable)}
            actionLabel={i18n.t("contourAnalysis.calculateSummary")}
            table={removeDuplicatesDataTable}
            title={removeDuplicatesDataTitle}
            titleIcon="panel-table"
            onClose={onHideTableData}
          />
        ) : null}
        {removeDuplicatesDataOpen ? null : (
          <BoardResultAndDataBar
            canEdit={canEdit}
            dataOpen={removeDuplicatesDataOpen}
            icon="clean"
            onCalculateSummary={onCalculateSummary}
            onConvertToPipelineBuilder={onConvertToPipelineBuilder}
            onOpenSourceAnalysis={onOpenSourceAnalysis}
            onSaveAsDataset={onSaveAsDataset}
            saveAsDatasetLabel={saveAsDatasetLabel}
            saveAsDatasetPending={saveAsDatasetPending}
            sourceAnalysisName={sourceAnalysisName}
            onStartPathFromResult={onStartPathFromResult}
            resultTable={removeDuplicatesDataTable}
            sizeLabel={removeDuplicatesDataTableSizeLabel}
            sourceTable={table}
            title={removeDuplicatesDataTitle}
            onToggleData={() => onToggleTableData("removeDuplicates")}
          />
        )}
      </>
    );
  }

  if (hasSortBoard) {
    return (
      <>
        {sortDataOpen ? (
          <ContourTableDataDrawer
            loading={tableDataLoading}
            previewingRowsLabel={previewingRowsLabel(i18n, sortDataTable)}
            actionLabel={i18n.t("contourAnalysis.calculateSummary")}
            table={sortDataTable}
            title={sortDataTitle}
            titleIcon="panel-table"
            onClose={onHideTableData}
          />
        ) : null}
        {sortDataOpen ? null : (
          <BoardResultAndDataBar
            canEdit={canEdit}
            dataOpen={sortDataOpen}
            icon="sort-alphabetical"
            onCalculateSummary={onCalculateSummary}
            onConvertToPipelineBuilder={onConvertToPipelineBuilder}
            onOpenSourceAnalysis={onOpenSourceAnalysis}
            onSaveAsDataset={onSaveAsDataset}
            saveAsDatasetLabel={saveAsDatasetLabel}
            saveAsDatasetPending={saveAsDatasetPending}
            sourceAnalysisName={sourceAnalysisName}
            onStartPathFromResult={onStartPathFromResult}
            resultTable={sortDataTable}
            sizeLabel={sortDataTableSizeLabel}
            sourceTable={table}
            title={sortDataTitle}
            onToggleData={() => onToggleTableData("sort")}
          />
        )}
      </>
    );
  }

  if (hasMacroBoard) {
    return (
      <>
        {macroDataOpen ? (
          <ContourTableDataDrawer
            loading={tableDataLoading}
            previewingRowsLabel={previewingRowsLabel(i18n, macroDataTable)}
            actionLabel={i18n.t("contourAnalysis.calculateSummary")}
            table={macroDataTable}
            title={macroDataTitle}
            titleIcon="panel-table"
            onClose={onHideTableData}
          />
        ) : null}
        {macroDataOpen ? null : (
          <BoardResultAndDataBar
            canEdit={canEdit}
            dataOpen={macroDataOpen}
            icon="flows"
            onCalculateSummary={onCalculateSummary}
            onConvertToPipelineBuilder={onConvertToPipelineBuilder}
            onOpenSourceAnalysis={onOpenSourceAnalysis}
            onSaveAsDataset={onSaveAsDataset}
            saveAsDatasetLabel={saveAsDatasetLabel}
            saveAsDatasetPending={saveAsDatasetPending}
            sourceAnalysisName={sourceAnalysisName}
            onStartPathFromResult={onStartPathFromResult}
            resultTable={macroDataTable}
            sizeLabel={macroDataTableSizeLabel}
            sourceTable={table}
            title={macroDataTitle}
            onToggleData={() => onToggleTableData("macro")}
          />
        )}
      </>
    );
  }

  if (hasUnpivotBoard) {
    return (
      <>
        {unpivotDataOpen ? (
          <ContourTableDataDrawer
            loading={tableDataLoading}
            previewingRowsLabel={previewingRowsLabel(i18n, unpivotDataTable)}
            actionLabel={i18n.t("contourAnalysis.calculateSummary")}
            table={unpivotDataTable}
            title={unpivotDataTitle}
            titleIcon="panel-table"
            onClose={onHideTableData}
          />
        ) : null}
        {unpivotDataOpen ? null : (
          <BoardResultAndDataBar
            canEdit={canEdit}
            dataOpen={unpivotDataOpen}
            icon="pivot-table"
            onCalculateSummary={onCalculateSummary}
            onConvertToPipelineBuilder={onConvertToPipelineBuilder}
            onOpenSourceAnalysis={onOpenSourceAnalysis}
            onSaveAsDataset={onSaveAsDataset}
            saveAsDatasetLabel={saveAsDatasetLabel}
            saveAsDatasetPending={saveAsDatasetPending}
            sourceAnalysisName={sourceAnalysisName}
            onStartPathFromResult={onStartPathFromResult}
            resultTable={unpivotDataTable}
            sizeLabel={unpivotDataTableSizeLabel}
            sourceTable={table}
            title={unpivotDataTitle}
            onToggleData={() => onToggleTableData("unpivot")}
          />
        )}
      </>
    );
  }

  if (hasObfuscateBoard) {
    return (
      <>
        {obfuscateDataOpen ? (
          <ContourTableDataDrawer
            loading={tableDataLoading}
            previewingRowsLabel={previewingRowsLabel(i18n, obfuscateDataTable)}
            actionLabel={i18n.t("contourAnalysis.calculateSummary")}
            table={obfuscateDataTable}
            title={obfuscateDataTitle}
            titleIcon="shield"
            onClose={onHideTableData}
          />
        ) : null}
        {obfuscateDataOpen ? null : (
          <BoardResultAndDataBar
            canEdit={canEdit}
            dataOpen={obfuscateDataOpen}
            icon="shield"
            onCalculateSummary={onCalculateSummary}
            onConvertToPipelineBuilder={onConvertToPipelineBuilder}
            onOpenSourceAnalysis={onOpenSourceAnalysis}
            onSaveAsDataset={onSaveAsDataset}
            saveAsDatasetLabel={saveAsDatasetLabel}
            saveAsDatasetPending={saveAsDatasetPending}
            sourceAnalysisName={sourceAnalysisName}
            onStartPathFromResult={onStartPathFromResult}
            resultTable={obfuscateDataTable}
            sizeLabel={obfuscateDataTableSizeLabel}
            sourceTable={table}
            title={obfuscateDataTitle}
            onToggleData={() => onToggleTableData("obfuscate")}
          />
        )}
      </>
    );
  }

  if (hasReorderBoard) {
    return (
      <>
        {reorderDataOpen ? (
          <ContourTableDataDrawer
            loading={tableDataLoading}
            previewingRowsLabel={previewingRowsLabel(i18n, reorderDataTable)}
            actionLabel={i18n.t("contourAnalysis.calculateSummary")}
            table={reorderDataTable}
            title={reorderDataTitle}
            titleIcon="panel-table"
            onClose={onHideTableData}
          />
        ) : null}
        {reorderDataOpen ? null : (
          <BoardResultAndDataBar
            canEdit={canEdit}
            dataOpen={reorderDataOpen}
            icon="column-layout"
            onCalculateSummary={onCalculateSummary}
            onConvertToPipelineBuilder={onConvertToPipelineBuilder}
            onOpenSourceAnalysis={onOpenSourceAnalysis}
            onSaveAsDataset={onSaveAsDataset}
            saveAsDatasetLabel={saveAsDatasetLabel}
            saveAsDatasetPending={saveAsDatasetPending}
            sourceAnalysisName={sourceAnalysisName}
            onStartPathFromResult={onStartPathFromResult}
            resultTable={reorderDataTable}
            sizeLabel={reorderDataTableSizeLabel}
            sourceTable={table}
            title={reorderDataTitle}
            onToggleData={() => onToggleTableData("reorder")}
          />
        )}
      </>
    );
  }

  if (hasRenameBoard) {
    return (
      <>
        {renameDataOpen ? (
          <ContourTableDataDrawer
            loading={tableDataLoading}
            previewingRowsLabel={previewingRowsLabel(i18n, renameDataTable)}
            actionLabel={i18n.t("contourAnalysis.calculateSummary")}
            table={renameDataTable}
            title={renameDataTitle}
            titleIcon="edit"
            onClose={onHideTableData}
          />
        ) : null}
        {renameDataOpen ? null : (
          <BoardResultAndDataBar
            canEdit={canEdit}
            dataOpen={renameDataOpen}
            icon="edit"
            onCalculateSummary={onCalculateSummary}
            onConvertToPipelineBuilder={onConvertToPipelineBuilder}
            onOpenSourceAnalysis={onOpenSourceAnalysis}
            onSaveAsDataset={onSaveAsDataset}
            saveAsDatasetLabel={saveAsDatasetLabel}
            saveAsDatasetPending={saveAsDatasetPending}
            sourceAnalysisName={sourceAnalysisName}
            onStartPathFromResult={onStartPathFromResult}
            resultTable={renameDataTable}
            sizeLabel={renameDataTableSizeLabel}
            sourceTable={table}
            title={renameDataTitle}
            onToggleData={() => onToggleTableData("rename")}
          />
        )}
      </>
    );
  }

  if (hasRemoveBoard) {
    return (
      <>
        {removeDataOpen ? (
          <ContourTableDataDrawer
            loading={tableDataLoading}
            previewingRowsLabel={previewingRowsLabel(i18n, removeDataTable)}
            actionLabel={i18n.t("contourAnalysis.calculateSummary")}
            table={removeDataTable}
            title={removeDataTitle}
            titleIcon="remove-column"
            onClose={onHideTableData}
          />
        ) : null}
        {removeDataOpen ? null : (
          <BoardResultAndDataBar
            canEdit={canEdit}
            dataOpen={removeDataOpen}
            icon="remove-column"
            onCalculateSummary={onCalculateSummary}
            onConvertToPipelineBuilder={onConvertToPipelineBuilder}
            onOpenSourceAnalysis={onOpenSourceAnalysis}
            onSaveAsDataset={onSaveAsDataset}
            saveAsDatasetLabel={saveAsDatasetLabel}
            saveAsDatasetPending={saveAsDatasetPending}
            sourceAnalysisName={sourceAnalysisName}
            onStartPathFromResult={onStartPathFromResult}
            resultTable={removeDataTable}
            sizeLabel={removeDataTableSizeLabel}
            sourceTable={table}
            title={removeDataTitle}
            onToggleData={() => onToggleTableData("remove")}
          />
        )}
      </>
    );
  }

  if (hasSplitBoard && !hasUngroupBoard) {
    return (
      <>
        {splitDataOpen ? (
          <ContourTableDataDrawer
            loading={tableDataLoading}
            previewingRowsLabel={previewingRowsLabel(i18n, splitDataTable)}
            actionLabel={i18n.t("contourAnalysis.calculateSummary")}
            table={splitDataTable}
            title={splitDataTitle}
            titleIcon="split-columns"
            onClose={onHideTableData}
          />
        ) : null}
        {splitDataOpen ? null : (
          <BoardResultAndDataBar
            canEdit={canEdit}
            dataOpen={splitDataOpen}
            icon="split-columns"
            onCalculateSummary={onCalculateSummary}
            onConvertToPipelineBuilder={onConvertToPipelineBuilder}
            onOpenSourceAnalysis={onOpenSourceAnalysis}
            onSaveAsDataset={onSaveAsDataset}
            saveAsDatasetLabel={saveAsDatasetLabel}
            saveAsDatasetPending={saveAsDatasetPending}
            sourceAnalysisName={sourceAnalysisName}
            onStartPathFromResult={onStartPathFromResult}
            resultTable={splitDataTable}
            sizeLabel={splitDataTableSizeLabel}
            sourceTable={table}
            title={splitDataTitle}
            onToggleData={() => onToggleTableData("split")}
          />
        )}
      </>
    );
  }

  if (hasUngroupBoard) {
    return (
      <>
        {ungroupDataOpen ? (
          <ContourTableDataDrawer
            loading={tableDataLoading}
            previewingRowsLabel={previewingRowsLabel(i18n, ungroupDataTable)}
            actionLabel={i18n.t("contourAnalysis.calculateSummary")}
            table={ungroupDataTable}
            title={ungroupDataTitle}
            titleIcon="split-columns"
            onClose={onHideTableData}
          />
        ) : null}
        {ungroupDataOpen ? null : (
          <BoardResultAndDataBar
            canEdit={canEdit}
            dataOpen={ungroupDataOpen}
            icon="split-columns"
            onCalculateSummary={onCalculateSummary}
            onConvertToPipelineBuilder={onConvertToPipelineBuilder}
            onOpenSourceAnalysis={onOpenSourceAnalysis}
            onSaveAsDataset={onSaveAsDataset}
            saveAsDatasetLabel={saveAsDatasetLabel}
            saveAsDatasetPending={saveAsDatasetPending}
            sourceAnalysisName={sourceAnalysisName}
            onStartPathFromResult={onStartPathFromResult}
            resultTable={ungroupDataTable}
            sizeLabel={ungroupDataTableSizeLabel}
            sourceTable={table}
            title={ungroupDataTitle}
            onToggleData={() => onToggleTableData("ungroup")}
          />
        )}
      </>
    );
  }

  if (hasDuplicateBoard) {
    return (
      <>
        {duplicateDataOpen ? (
          <ContourTableDataDrawer
            loading={tableDataLoading}
            previewingRowsLabel={previewingRowsLabel(i18n, duplicateDataTable)}
            actionLabel={i18n.t("contourAnalysis.calculateSummary")}
            table={duplicateDataTable}
            title={duplicateDataTitle}
            titleIcon="duplicate"
            onClose={onHideTableData}
          />
        ) : null}
        {duplicateDataOpen ? null : (
          <BoardResultAndDataBar
            canEdit={canEdit}
            dataOpen={duplicateDataOpen}
            icon="duplicate"
            onCalculateSummary={onCalculateSummary}
            onConvertToPipelineBuilder={onConvertToPipelineBuilder}
            onOpenSourceAnalysis={onOpenSourceAnalysis}
            onSaveAsDataset={onSaveAsDataset}
            saveAsDatasetLabel={saveAsDatasetLabel}
            saveAsDatasetPending={saveAsDatasetPending}
            sourceAnalysisName={sourceAnalysisName}
            onStartPathFromResult={onStartPathFromResult}
            resultTable={duplicateDataTable}
            sizeLabel={duplicateDataTableSizeLabel}
            sourceTable={table}
            title={duplicateDataTitle}
            onToggleData={() => onToggleTableData("duplicate")}
          />
        )}
      </>
    );
  }

  if (hasCombineBoard) {
    return (
      <>
        {combineDataOpen ? (
          <ContourTableDataDrawer
            loading={tableDataLoading}
            previewingRowsLabel={previewingRowsLabel(i18n, combineDataTable)}
            actionLabel={i18n.t("contourAnalysis.calculateSummary")}
            table={combineDataTable}
            title={combineDataTitle}
            titleIcon="merge-columns"
            onClose={onHideTableData}
          />
        ) : null}
        {combineDataOpen ? null : (
          <BoardResultAndDataBar
            canEdit={canEdit}
            dataOpen={combineDataOpen}
            icon="merge-columns"
            onCalculateSummary={onCalculateSummary}
            onConvertToPipelineBuilder={onConvertToPipelineBuilder}
            onOpenSourceAnalysis={onOpenSourceAnalysis}
            onSaveAsDataset={onSaveAsDataset}
            saveAsDatasetLabel={saveAsDatasetLabel}
            saveAsDatasetPending={saveAsDatasetPending}
            sourceAnalysisName={sourceAnalysisName}
            onStartPathFromResult={onStartPathFromResult}
            resultTable={combineDataTable}
            sizeLabel={combineDataTableSizeLabel}
            sourceTable={table}
            title={combineDataTitle}
            onToggleData={() => onToggleTableData("combine")}
          />
        )}
      </>
    );
  }

  if (hasExpressionBoard) {
    return (
      <>
        {expressionDataOpen ? (
          <ContourTableDataDrawer
            loading={tableDataLoading}
            previewingRowsLabel={previewingRowsLabel(i18n, expressionDataTable)}
            actionLabel={i18n.t("contourAnalysis.calculateSummary")}
            table={expressionDataTable}
            title={expressionDataTitle}
            titleIcon="panel-table"
            onClose={onHideTableData}
          />
        ) : null}
        {expressionDataOpen ? null : (
          <BoardResultAndDataBar
            canEdit={canEdit}
            dataOpen={expressionDataOpen}
            icon="function"
            onCalculateSummary={onCalculateSummary}
            onConvertToPipelineBuilder={onConvertToPipelineBuilder}
            onOpenSourceAnalysis={onOpenSourceAnalysis}
            onSaveAsDataset={onSaveAsDataset}
            saveAsDatasetLabel={saveAsDatasetLabel}
            saveAsDatasetPending={saveAsDatasetPending}
            sourceAnalysisName={sourceAnalysisName}
            onStartPathFromResult={onStartPathFromResult}
            resultTable={expressionDataTable}
            sizeLabel={expressionDataTableSizeLabel}
            sourceTable={table}
            title={expressionDataTitle}
            onToggleData={() => onToggleTableData("expression")}
          />
        )}
      </>
    );
  }

  if (hasUnionBoard) {
    return (
      <>
        {unionDataOpen ? (
          <ContourTableDataDrawer
            loading={tableDataLoading}
            previewingRowsLabel={previewingRowsLabel(i18n, unionDataTable)}
            actionLabel={i18n.t("contourAnalysis.calculateSummary")}
            table={unionDataTable}
            title={unionDataTitle}
            titleIcon="add-row-bottom"
            onClose={onHideTableData}
          />
        ) : null}
        {unionDataOpen ? null : (
          <BoardResultAndDataBar
            canEdit={canEdit}
            dataOpen={unionDataOpen}
            icon="add-row-bottom"
            onCalculateSummary={onCalculateSummary}
            onConvertToPipelineBuilder={onConvertToPipelineBuilder}
            onOpenSourceAnalysis={onOpenSourceAnalysis}
            onSaveAsDataset={onSaveAsDataset}
            saveAsDatasetLabel={saveAsDatasetLabel}
            saveAsDatasetPending={saveAsDatasetPending}
            sourceAnalysisName={sourceAnalysisName}
            onStartPathFromResult={onStartPathFromResult}
            resultTable={unionDataTable}
            sizeLabel={unionDataTableSizeLabel}
            sourceTable={table}
            title={unionDataTitle}
            onToggleData={() => onToggleTableData("union")}
          />
        )}
      </>
    );
  }

  if (hasJoinBoard && !filterDataOpen) {
    return (
      <>
        {joinDataOpen ? (
          <ContourTableDataDrawer
            loading={tableDataLoading}
            previewingRowsLabel={previewingRowsLabel(i18n, joinDataTable)}
            actionLabel={i18n.t("contourAnalysis.calculateSummary")}
            table={joinDataTable}
            title={joinDataTitle}
            titleIcon="join-table"
            onClose={onHideTableData}
          />
        ) : null}
        {joinDataOpen ? null : (
          <BoardResultAndDataBar
            canUseActions={false}
            dataOpen={joinDataOpen}
            icon="join-table"
            resultTable={joinDataTable}
            sizeLabel={joinDataTableSizeLabel}
            sourceTable={table}
            title={joinDataTitle}
            onConvertToPipelineBuilder={onConvertToPipelineBuilder}
            onSaveAsDataset={onSaveAsDataset}
            saveAsDatasetLabel={saveAsDatasetLabel}
            saveAsDatasetPending={saveAsDatasetPending}
            onToggleData={() => onToggleTableData("join")}
          />
        )}
      </>
    );
  }

  if (hasFilterBoard) {
    return (
      <>
        {filterDataOpen ? (
          <ContourTableDataDrawer
            loading={tableDataLoading}
            previewingRowsLabel={previewingRowsLabel(i18n, filterDataTable)}
            actionLabel={i18n.t("contourAnalysis.calculateSummary")}
            table={filterDataTable}
            title={filterDataTitle}
            titleIcon="search"
            onClose={onHideTableData}
          />
        ) : null}
        {filterDataOpen ? null : (
          <BoardResultAndDataBar
            canEdit={canEdit}
            dataOpen={filterDataOpen}
            icon="filter"
            onCalculateSummary={onCalculateSummary}
            onConvertToPipelineBuilder={onConvertToPipelineBuilder}
            onOpenSourceAnalysis={onOpenSourceAnalysis}
            onSaveAsDataset={onSaveAsDataset}
            saveAsDatasetLabel={saveAsDatasetLabel}
            saveAsDatasetPending={saveAsDatasetPending}
            sourceAnalysisName={sourceAnalysisName}
            onStartPathFromResult={onStartPathFromResult}
            resultTable={filterDataTable}
            sizeLabel={filterTableSizeLabel}
            sourceTable={table}
            title={filterDataTitle}
            onToggleData={() => onToggleTableData("filter")}
          />
        )}
      </>
    );
  }

  if (hasConvertTypesBoard) {
    return (
      <>
        {convertTypesDataOpen ? (
          <ContourTableDataDrawer
            loading={tableDataLoading}
            previewingRowsLabel={previewingRowsLabel(i18n, convertTypesDataTable)}
            actionLabel={i18n.t("contourAnalysis.calculateSummary")}
            table={convertTypesDataTable}
            title={convertTypesDataTitle}
            titleIcon="flows"
            onClose={onHideTableData}
          />
        ) : null}
        {convertTypesDataOpen ? null : (
          <BoardResultAndDataBar
            canEdit={canEdit}
            dataOpen={convertTypesDataOpen}
            icon="flows"
            onCalculateSummary={onCalculateSummary}
            onConvertToPipelineBuilder={onConvertToPipelineBuilder}
            onOpenSourceAnalysis={onOpenSourceAnalysis}
            onSaveAsDataset={onSaveAsDataset}
            saveAsDatasetLabel={saveAsDatasetLabel}
            saveAsDatasetPending={saveAsDatasetPending}
            sourceAnalysisName={sourceAnalysisName}
            onStartPathFromResult={onStartPathFromResult}
            resultTable={convertTypesDataTable}
            sizeLabel={convertTypesTableSizeLabel}
            sourceTable={table}
            title={convertTypesDataTitle}
            onToggleData={() => onToggleTableData("convertTypes")}
          />
        )}
      </>
    );
  }

  if (hasFindReplaceBoard) {
    return (
      <>
        {findReplaceDataOpen ? (
          <ContourTableDataDrawer
            loading={tableDataLoading}
            previewingRowsLabel={previewingRowsLabel(i18n, findReplaceDataTable)}
            actionLabel={i18n.t("contourAnalysis.calculateSummary")}
            table={findReplaceDataTable}
            title={findReplaceDataTitle}
            titleIcon="search"
            onClose={onHideTableData}
          />
        ) : null}
        {findReplaceDataOpen ? null : findReplaceSavePending ? <ResultBar canUseActions={false} /> : null}
        {findReplaceDataOpen || findReplaceSavePending ? null : (
          <ResultBar
            canUseActions={canEdit}
            onConvertToPipelineBuilder={onConvertToPipelineBuilder}
            onOpenSourceAnalysis={onOpenSourceAnalysis}
            onSaveAsDataset={onSaveAsDataset}
            saveAsDatasetLabel={saveAsDatasetLabel}
            saveAsDatasetPending={saveAsDatasetPending}
            sourceAnalysisName={sourceAnalysisName}
            onStartPathFromResult={onStartPathFromResult}
            resultTable={findReplaceDataTable}
            sizeLabel={findReplaceTableSizeLabel}
            sourceTable={table}
            title={findReplaceDataTitle}
          />
        )}
        {findReplaceDataOpen ? null : (
          <DataBar
            actionDisabled={!canEdit || findReplaceSavePending}
            dataOpen={findReplaceDataOpen}
            icon="search"
            menuDisabled={findReplaceSavePending}
            onCalculateSummary={onCalculateSummary}
            title={findReplaceDataTitle}
            onToggleData={() => onToggleTableData("findReplace")}
          />
        )}
      </>
    );
  }

  if (hasMultiColumnEditorBoard) {
    return (
      <>
        {multiColumnDataOpen ? (
          <ContourTableDataDrawer
            loading={tableDataLoading}
            previewingRowsLabel={previewingRowsLabel(i18n, multiColumnDataTable)}
            actionLabel={i18n.t("contourAnalysis.calculateSummary")}
            table={multiColumnDataTable}
            title={multiColumnDataTitle}
            titleIcon="multi-select"
            onClose={onHideTableData}
          />
        ) : null}
        {multiColumnDataOpen ? null : appliedMultiColumnState ? (
          <ResultBar
            canUseActions={canEdit && !multiColumnApplyPending}
            onConvertToPipelineBuilder={onConvertToPipelineBuilder}
            onOpenSourceAnalysis={onOpenSourceAnalysis}
            onSaveAsDataset={onSaveAsDataset}
            saveAsDatasetLabel={saveAsDatasetLabel}
            saveAsDatasetPending={saveAsDatasetPending}
            sourceAnalysisName={sourceAnalysisName}
            onStartPathFromResult={onStartPathFromResult}
            resultTable={multiColumnDataTable}
            sizeLabel={multiColumnApplyPending ? tableSizeLabel : multiColumnTableSizeLabel}
            sourceTable={table}
            title={multiColumnDataTitle}
          />
        ) : null}
        {multiColumnDataOpen ? null : (
          <DataBar
            dataOpen={multiColumnDataOpen}
            icon="multi-select"
            sizeLabel={appliedMultiColumnState
              ? multiColumnApplyPending
                ? tableSizeLabel
                : undefined
              : tableSizeLabel}
            showAction={Boolean(appliedMultiColumnState) && !multiColumnApplyPending}
            actionDisabled={!canEdit}
            title={multiColumnDataTitle}
            onCalculateSummary={onCalculateSummary}
            onToggleData={() => onToggleTableData("multiColumn", 5200)}
          />
        )}
      </>
    );
  }

  if (hasTableBoard) {
    return (
      <>
        {tableDataOpen ? (
          <ContourTableDataDrawer
            loading={tableDataLoading}
            previewingRowsLabel={previewingRowsLabel(i18n, table)}
            actionLabel={tableDataTarget === "source" ? i18n.t("contourAnalysis.calculateSummary") : undefined}
            sizeLabel={tableDataTarget === "source" ? undefined : tableSizeLabel}
            table={table}
            title={activeDataTitle}
            onClose={onHideTableData}
          />
        ) : (
          <>
            <ResultBar
              canUseActions={canEdit}
              onConvertToPipelineBuilder={onConvertToPipelineBuilder}
              onOpenSourceAnalysis={onOpenSourceAnalysis}
              onSaveAsDataset={onSaveAsDataset}
              saveAsDatasetLabel={saveAsDatasetLabel}
              saveAsDatasetPending={saveAsDatasetPending}
              sourceAnalysisName={sourceAnalysisName}
              onStartPathFromResult={onStartPathFromResult}
              resultTable={table}
              sizeLabel={tableSizeLabel}
              sourceTable={table}
              title={activeDataTitle}
            />
            <DataBar
              dataOpen={tableDataOpen}
              icon="panel-table"
              title={activeDataTitle}
              showAction={tableDataTarget === "source"}
              actionDisabled={!canEdit}
              onCalculateSummary={onCalculateSummary}
              sizeLabel={tableDataTarget === "source" ? undefined : tableSizeLabel}
              onToggleData={() => onToggleTableData(tableDataTarget)}
            />
          </>
        )}
      </>
    );
  }

  return (
    <footer className="contour-analysis-result-bar">
      <button className="active" type="button">
        <Icon icon="caret-up" size={12} />
        <span>{i18n.t("contourAnalysis.dataFor")}</span>
        <Tag minimal icon="panel-table">{i18n.t("contourAnalysis.result")}</Tag>
      </button>
      <button disabled={!canEdit} onClick={onCalculateSummary} type="button">{i18n.t("contourAnalysis.calculateSummary")}</button>
      {isResultingSetPath ? <span className="contour-analysis-data-size">{activePathTableSizeLabel}</span> : null}
      <span />
      <Button aria-label={i18n.t("contourAnalysis.boardMenu")} icon="more" minimal small />
    </footer>
  );
}

function BoardResultAndDataBar({
  canEdit = false,
  canUseActions = true,
  dataOpen,
  icon,
  onCalculateSummary,
  onConvertToPipelineBuilder,
  onOpenSourceAnalysis,
  onSaveAsDataset,
  saveAsDatasetLabel,
  saveAsDatasetPending,
  sourceAnalysisName,
  onStartPathFromResult,
  resultTable,
  sizeLabel,
  sourceTable,
  title,
  onToggleData
}: {
  canEdit?: boolean;
  canUseActions?: boolean;
  dataOpen: boolean;
  icon: string;
  onCalculateSummary?: () => void;
  onConvertToPipelineBuilder: () => void;
  onOpenSourceAnalysis?: () => void;
  onSaveAsDataset: () => void;
  saveAsDatasetLabel?: string;
  saveAsDatasetPending?: boolean;
  sourceAnalysisName?: string;
  onStartPathFromResult?: () => void;
  resultTable: DatasetPreviewTable;
  sizeLabel?: string;
  sourceTable: DatasetPreviewTable;
  title: string;
  onToggleData: () => void;
}) {
  return (
    <>
      <ResultBar
        canUseActions={canUseActions}
        onConvertToPipelineBuilder={onConvertToPipelineBuilder}
        onOpenSourceAnalysis={onOpenSourceAnalysis}
        onSaveAsDataset={onSaveAsDataset}
        saveAsDatasetLabel={saveAsDatasetLabel}
        saveAsDatasetPending={saveAsDatasetPending}
        sourceAnalysisName={sourceAnalysisName}
        onStartPathFromResult={onStartPathFromResult}
        resultTable={resultTable}
        sizeLabel={sizeLabel}
        sourceTable={sourceTable}
        title={title}
      />
      <DataBar
        actionDisabled={!canEdit}
        dataOpen={dataOpen}
        icon={icon}
        onCalculateSummary={onCalculateSummary}
        title={title}
        onToggleData={onToggleData}
      />
    </>
  );
}

function ResultBar({
  canUseActions,
  onConvertToPipelineBuilder,
  onOpenSourceAnalysis,
  onSaveAsDataset,
  saveAsDatasetLabel,
  saveAsDatasetPending = false,
  sourceAnalysisName,
  onStartPathFromResult,
  resultTable,
  sizeLabel,
  sourceTable,
  title
}: {
  canUseActions: boolean;
  onConvertToPipelineBuilder?: () => void;
  onOpenSourceAnalysis?: () => void;
  onSaveAsDataset?: () => void;
  saveAsDatasetLabel?: string;
  saveAsDatasetPending?: boolean;
  sourceAnalysisName?: string;
  onStartPathFromResult?: () => void;
  resultTable?: DatasetPreviewTable;
  sizeLabel?: string;
  sourceTable?: DatasetPreviewTable;
  title?: string;
}) {
  const i18n = useI18n();
  const resultRows = resultTable ? tableRowCount(resultTable) : null;
  const sourceRows = sourceTable ? tableRowCount(sourceTable) : null;
  const resultColumns = resultTable?.columns.length ?? null;
  const sourceColumns = sourceTable?.columns.length ?? null;
  const columnDelta = resultColumns != null && sourceColumns != null ? resultColumns - sourceColumns : null;
  return (
    <footer className="contour-analysis-result-bar contour-analysis-result-bar--board">
      <div className="contour-analysis-result-summary">
        <Icon icon="panel-table" size={15} />
        <span>
          <strong>{i18n.t("contourAnalysis.result")}</strong>
          <small>{title ?? sizeLabel ?? i18n.t("contourAnalysis.calculateSummary")}</small>
        </span>
      </div>
      {resultTable ? (
        <dl className="contour-analysis-result-inspector" aria-label={i18n.t("contourAnalysis.result")}>
          <div>
            <dt>{i18n.t("contourAnalysis.rows")}</dt>
            <dd>{i18n.number(resultRows ?? 0)}</dd>
          </div>
          <div>
            <dt>{i18n.t("contourAnalysis.columns")}</dt>
            <dd>{i18n.number(resultColumns ?? 0)}</dd>
          </div>
          <div>
            <dt>{i18n.t("contourAnalysis.sourceRows")}</dt>
            <dd>{sourceRows == null ? "-" : i18n.number(sourceRows)}</dd>
          </div>
          <div>
            <dt>{i18n.t("contourAnalysis.columns")}</dt>
            <dd>{columnDelta == null ? "-" : formatSignedNumber(i18n, columnDelta)}</dd>
          </div>
        </dl>
      ) : null}
      <span />
      {sourceAnalysisName ? (
        <button disabled={!onOpenSourceAnalysis} onClick={onOpenSourceAnalysis} type="button">
          <Icon icon="history" size={15} />
          <span>{i18n.t("contourAnalysis.fromSourceAnalysis", { name: sourceAnalysisName })}</span>
        </button>
      ) : null}
      <button disabled={!canUseActions || !onConvertToPipelineBuilder} onClick={onConvertToPipelineBuilder} type="button">
        <Icon icon="flows" size={15} />
        <span>{i18n.t("contourAnalysis.convertToPipelineBuilder")}</span>
      </button>
      <button disabled={!canUseActions || !onStartPathFromResult} onClick={onStartPathFromResult} type="button">
        <Icon icon="new-link" size={15} />
        <span>{i18n.t("contourAnalysis.startNewPath")}</span>
      </button>
      <Button disabled={saveAsDatasetPending || !canUseActions || !onSaveAsDataset} loading={saveAsDatasetPending} onClick={onSaveAsDataset}>
        {saveAsDatasetLabel ?? i18n.t("contourAnalysis.saveAsDataset")}
      </Button>
    </footer>
  );
}

function DataBar({
  actionDisabled,
  dataOpen,
  icon,
  menuDisabled = false,
  onCalculateSummary,
  showAction = true,
  sizeLabel,
  title,
  onToggleData
}: {
  actionDisabled?: boolean;
  dataOpen: boolean;
  icon: string;
  menuDisabled?: boolean;
  onCalculateSummary?: () => void;
  showAction?: boolean;
  sizeLabel?: string;
  title: string;
  onToggleData: () => void;
}) {
  const i18n = useI18n();
  return (
    <footer className="contour-analysis-data-bar">
      <button
        aria-expanded={dataOpen}
        className="active contour-analysis-data-target"
        onClick={onToggleData}
        type="button"
      >
        <Icon icon="caret-up" size={12} />
        <span>{i18n.t("contourAnalysis.dataFor")}</span>
        <Tag minimal icon={icon as never}>{title}</Tag>
      </button>
      {showAction ? (
        <button disabled={actionDisabled || !onCalculateSummary} onClick={onCalculateSummary} type="button">{i18n.t("contourAnalysis.calculateSummary")}</button>
      ) : sizeLabel ? (
        <span className="contour-analysis-data-size">{sizeLabel}</span>
      ) : null}
      <span />
      <Button aria-label={i18n.t("contourAnalysis.boardMenu")} disabled={menuDisabled} icon="more" minimal small />
    </footer>
  );
}

function previewingRowsLabel(i18n: ReturnType<typeof useI18n>, table: DatasetPreviewTable) {
  return i18n.t("contourAnalysis.previewingRows", {
    rows: i18n.number(Math.min(table.totalRows || table.rows.length, 1000))
  });
}

function tableRowsColumnsSizeLabel(i18n: ReturnType<typeof useI18n>, table: DatasetPreviewTable) {
  return i18n.t("contourAnalysis.rowsColumnsSize", {
    rows: i18n.number(table.totalRows || table.rows.length),
    columns: i18n.number(table.columns.length)
  });
}

function tableRowCount(table: DatasetPreviewTable) {
  return table.totalRows || table.rows.length;
}

function formatSignedNumber(i18n: ReturnType<typeof useI18n>, value: number) {
  const formatted = i18n.number(Math.abs(value));
  if (value > 0) return `+${formatted}`;
  if (value < 0) return `-${formatted}`;
  return formatted;
}
