import { lazy, Suspense } from "react";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import type {
  ContourCalculationConfig,
  ContourCalculationResult
} from "../ContourAnalysisModel";
import type { ContourDistributionBin, ContourHistogramPhase } from "../AnalysisViewModel";
import type { ContourAppliedMultiColumnState } from "../ContourAnalysisWorkspaceModel";
import type { ContourSecondCalculationPatch } from "../hooks/useContourCalculationController";
import { ContourTableBoard, type ContourTableBoardPhase } from "./ContourTableBoards";
import { ContourWorkspacePathOverview } from "./ContourWorkspacePathOverview";
import {
  ContourBoardInsertionLoading,
  ContourFlowArrow,
  ContourWorkspaceSourceCard
} from "./ContourWorkspaceShell";

const ContourCalculationBoard = lazy(() =>
  import("./ContourCalculationBoard").then((module) => ({ default: module.ContourCalculationBoard }))
);
const ContourDistributionBoard = lazy(() =>
  import("./ContourDistributionBoard").then((module) => ({ default: module.ContourDistributionBoard }))
);
const ContourHistogramBoard = lazy(() =>
  import("./ContourHistogramBoard").then((module) => ({ default: module.ContourHistogramBoard }))
);
const ContourMultiColumnEditorBoard = lazy(() =>
  import("./ContourMultiColumnEditorBoard").then((module) => ({ default: module.ContourMultiColumnEditorBoard }))
);

const ContourSummaryBoard = lazy(() => import("./ContourSummaryBoardViews").then((module) => ({ default: module.ContourSummaryBoard })));
const ContourChartBoard = lazy(() => import("./ContourChartDashboardBoardViews").then((module) => ({ default: module.ContourChartBoard })));
const ContourGridBoard = lazy(() => import("./ContourGridBoardViews").then((module) => ({ default: module.ContourGridBoard })));
const ContourHeatmapBoard = lazy(() => import("./ContourVisualizationBoardViews").then((module) => ({ default: module.ContourHeatmapBoard })));
const ContourPieBoard = lazy(() => import("./ContourVisualizationBoardViews").then((module) => ({ default: module.ContourPieBoard })));
const ContourMapBoard = lazy(() => import("./ContourVisualizationBoardViews").then((module) => ({ default: module.ContourMapBoard })));
const ContourTimeSeriesBoard = lazy(() => import("./ContourVisualizationBoardViews").then((module) => ({ default: module.ContourTimeSeriesBoard })));
const ContourGroupByBoard = lazy(() => import("./ContourAggregationBoardViews").then((module) => ({ default: module.ContourGroupByBoard })));
const ContourPivotTableBoard = lazy(() => import("./ContourAggregationBoardViews").then((module) => ({ default: module.ContourPivotTableBoard })));

export function ContourWorkspacePrimaryBoardViews({
  activePathName,
  activePathTableSizeLabel,
  appliedMultiColumnState,
  boardInsertPending,
  boardInsertTarget,
  calculationComputing,
  calculationConfig,
  calculationResult,
  canEdit,
  datasetName,
  datasetPath,
  distributionMetricColumnId,
  distributionSelectedBin,
  hasCalculationBoard,
  hasChartBoard,
  chartConfig,
  onSaveChartConfig,
  hasDistributionBoard,
  hasGridBoard,
  hasGroupByBoard,
  hasHeatmapBoard,
  hasHistogramBoard,
  hasMapBoard,
  hasPieBoard,
  hasMultiColumnEditorBoard,
  hasPivotTableBoard,
  hasSummaryBoard,
  hasTableBoard,
  hasTimeSeriesBoard,
  histogramColumnId,
  histogramColumnMenuOpen,
  histogramDataLoading,
  histogramDataOpen,
  histogramFilterValue,
  histogramPhase,
  histogramTable,
  histogramUpdatingTransform,
  isResultingSetPath,
  multiColumnApplyPending,
  multiColumnDataOpen,
  renderShell = true,
  resourceId,
  roleCounts,
  secondCalculationConfig,
  secondCalculationOpen,
  secondCalculationResult,
  sourceCardSelected,
  sourceDataOpen,
  sourceDescriptionLabel,
  table,
  tableBoardDataTitle,
  tableBoardPhase,
  tableSizeLabel,
  updatedAtLabel,
  canEditPath,
  canPasteBoard,
  onEditPathFromPath,
  onInsertBoardFromPath,
  onPasteBoardFromPath,
  onApplyDistributionBin,
  onApplyHistogramFilter,
  onApplyMultiColumnEditor,
  onCalculateMultiColumnSummary,
  onCalculationAggregateChange,
  onCalculationColumnChange,
  onCalculationDescriptionChange,
  onCalculationLabelChange,
  onCloseHistogramConfig,
  onComputeCalculation,
  onHideHistogramData,
  onHideTableData,
  onOpenChartBoard,
  onOpenFilterBoard,
  onOpenJoinBoard,
  onRemoveDistributionBin,
  onRemoveHistogramFilter,
  onSecondCalculationChange,
  onSelectDistributionMetricColumn,
  onSelectHistogramColumn,
  onSelectSourceCard,
  onShowDatasetPreview,
  onShowHistogramData,
  onShowTableData,
  onToggleHistogramColumnMenu,
  onUpdateHistogramConfig,
  onToggleSourceData
}: {
  activePathName: string;
  activePathTableSizeLabel: string;
  appliedMultiColumnState: ContourAppliedMultiColumnState | null;
  boardInsertPending: boolean;
  boardInsertTarget: string;
  calculationComputing: boolean;
  calculationConfig: ContourCalculationConfig;
  calculationResult: ContourCalculationResult | null;
  canEdit: boolean;
  datasetName: string;
  datasetPath: string;
  distributionMetricColumnId: string | null;
  distributionSelectedBin: ContourDistributionBin | null;
  hasCalculationBoard: boolean;
  hasChartBoard: boolean;
  chartConfig?: import("../models/ContourChartConfigModel").ContourChartConfig;
  onSaveChartConfig?: (config: import("../models/ContourChartConfigModel").ContourChartConfig) => void;
  hasDistributionBoard: boolean;
  hasGridBoard: boolean;
  hasGroupByBoard: boolean;
  hasHeatmapBoard: boolean;
  hasHistogramBoard: boolean;
  hasMapBoard: boolean;
  hasPieBoard: boolean;
  hasMultiColumnEditorBoard: boolean;
  hasPivotTableBoard: boolean;
  hasSummaryBoard: boolean;
  hasTableBoard: boolean;
  hasTimeSeriesBoard: boolean;
  histogramColumnId: string | null;
  histogramColumnMenuOpen: boolean;
  histogramDataLoading: boolean;
  histogramDataOpen: boolean;
  histogramFilterValue: string | null;
  histogramPhase: ContourHistogramPhase;
  histogramTable: DatasetPreviewTable;
  histogramUpdatingTransform: boolean;
  isResultingSetPath: boolean;
  multiColumnApplyPending: boolean;
  multiColumnDataOpen: boolean;
  renderShell?: boolean;
  resourceId: string;
  roleCounts: Record<"dimension" | "measure" | "time", number>;
  secondCalculationConfig: ContourCalculationConfig;
  secondCalculationOpen: boolean;
  secondCalculationResult: ContourCalculationResult | null;
  sourceCardSelected: boolean;
  sourceDataOpen: boolean;
  sourceDescriptionLabel: string;
  table: DatasetPreviewTable;
  tableBoardDataTitle: string;
  tableBoardPhase: ContourTableBoardPhase;
  tableSizeLabel: string;
  updatedAtLabel: string;
  canEditPath: boolean;
  canPasteBoard: boolean;
  onEditPathFromPath: () => void;
  onInsertBoardFromPath: () => void;
  onPasteBoardFromPath: () => void;
  onApplyDistributionBin: (bin: ContourDistributionBin) => void;
  onApplyHistogramFilter: (value: string) => void;
  onApplyMultiColumnEditor: (state: ContourAppliedMultiColumnState) => void;
  onCalculateMultiColumnSummary: () => void;
  onCalculationAggregateChange: (aggregate: ContourCalculationConfig["aggregate"]) => void;
  onCalculationColumnChange: (columnId: string) => void;
  onCalculationDescriptionChange: (description: string) => void;
  onCalculationLabelChange: (label: string) => void;
  onCloseHistogramConfig: () => void;
  onComputeCalculation: () => void;
  onHideHistogramData: () => void;
  onHideTableData: () => void;
  onOpenChartBoard: () => void;
  onOpenFilterBoard: () => void;
  onOpenJoinBoard: () => void;
  onRemoveDistributionBin: () => void;
  onRemoveHistogramFilter: () => void;
  onSecondCalculationChange: (patch: ContourSecondCalculationPatch) => void;
  onSelectDistributionMetricColumn: (columnId: string | null) => void;
  onSelectHistogramColumn: (columnId: string) => void;
  onSelectSourceCard: () => void;
  onShowDatasetPreview: () => void;
  onShowHistogramData: () => void;
  onShowTableData: (loadingDurationMs?: number) => void;
  onToggleHistogramColumnMenu: () => void;
  onUpdateHistogramConfig: () => void;
  onToggleSourceData: () => void;
}) {
  const i18n = useI18n();

  return (
    <>
      {renderShell ? (
        <>
          <ContourWorkspaceSourceCard
            activePathName={activePathName}
            activePathTableSizeLabel={activePathTableSizeLabel}
            canEdit={canEdit}
            datasetName={datasetName}
            datasetPath={datasetPath}
            isResultingSetPath={isResultingSetPath}
            resourceId={resourceId}
            selected={sourceCardSelected}
            sourceDataOpen={sourceDataOpen}
            sourceDescriptionLabel={sourceDescriptionLabel}
            tableSizeLabel={tableSizeLabel}
            updatedAtLabel={updatedAtLabel}
            onSelect={onSelectSourceCard}
            onToggleData={onToggleSourceData}
          />
          <ContourWorkspacePathOverview
            roleCounts={roleCounts}
            sourceDataOpen={sourceDataOpen}
            table={table}
            tableSizeLabel={isResultingSetPath ? activePathTableSizeLabel : tableSizeLabel}
            onOpenChartBoard={onOpenChartBoard}
            onOpenFilterBoard={onOpenFilterBoard}
            onOpenJoinBoard={onOpenJoinBoard}
            onToggleSourceData={onToggleSourceData}
          />
        </>
      ) : null}
      {boardInsertPending && boardInsertTarget !== "findReplace" ? (
        <>
          <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
          <ContourBoardInsertionLoading label={i18n.t("contourAnalysis.insertingBoard")} />
          <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
        </>
      ) : null}

      <Suspense fallback={<ContourBoardInsertionLoading label={i18n.t("common.loading")} />}>
      {hasSummaryBoard ? (
        <>
          <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
          <ContourSummaryBoard
            addToDashboardLabel={i18n.t("contourAnalysis.addToDashboard")}
            boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
            roleCounts={roleCounts}
            table={table}
            title={i18n.t("contourAnalysis.untitledSummaryBoard")}
          />
          <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
        </>
      ) : null}

      {hasTableBoard ? (
        <>
          <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
          <ContourTableBoard
            addToDashboardLabel={i18n.t("contourAnalysis.addToDashboard")}
            boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
            previewLabel={i18n.t("contourAnalysis.tablePreviewSummary", {
              rows: i18n.number(Math.min(table.totalRows || table.rows.length, 1000)),
              shown: i18n.number(Math.min(table.columns.length, 11)),
              total: i18n.number(table.columns.length)
            })}
            phase={tableBoardPhase}
            showDataLabel={i18n.t("contourAnalysis.showData")}
            table={table}
            title={tableBoardDataTitle}
            onShowData={() => onShowTableData()}
          />
          <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
        </>
      ) : null}

      {hasHistogramBoard ? (
        <>
          <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
          <ContourHistogramBoard
            addToDashboardLabel={i18n.t("contourAnalysis.addToDashboard")}
            boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
            canEdit={canEdit}
            columnId={histogramColumnId}
            columnMenuOpen={histogramColumnMenuOpen}
            dataLoading={histogramDataLoading}
            dataOpen={histogramDataOpen}
            filterValue={histogramFilterValue}
            phase={histogramPhase}
            showDataLabel={i18n.t("contourAnalysis.showData")}
            table={histogramTable}
            title={i18n.t("contourAnalysis.untitledHistogramBoard")}
            updatingTransform={histogramUpdatingTransform}
            onApplyFilter={onApplyHistogramFilter}
            onCloseConfig={onCloseHistogramConfig}
            onColumnMenuToggle={onToggleHistogramColumnMenu}
            onColumnSelect={onSelectHistogramColumn}
            onHideData={onHideHistogramData}
            onRemoveFilter={onRemoveHistogramFilter}
            onShowData={onShowHistogramData}
            onUpdateConfig={onUpdateHistogramConfig}
          />
          <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
        </>
      ) : null}

      {hasDistributionBoard ? (
        <>
          <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
          <ContourDistributionBoard
            addToDashboardLabel={i18n.t("contourAnalysis.addToDashboard")}
            boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
            canEdit={canEdit}
            columnId={histogramColumnId}
            columnMenuOpen={histogramColumnMenuOpen}
            dataLoading={histogramDataLoading}
            dataOpen={histogramDataOpen}
            metricColumnId={distributionMetricColumnId}
            selectedBin={distributionSelectedBin}
            phase={histogramPhase}
            showDataLabel={i18n.t("contourAnalysis.showData")}
            table={histogramTable}
            title={i18n.t("contourAnalysis.untitledDistributionBoard")}
            updatingTransform={histogramUpdatingTransform}
            onApplyBin={onApplyDistributionBin}
            onCloseConfig={onCloseHistogramConfig}
            onColumnMenuToggle={onToggleHistogramColumnMenu}
            onColumnSelect={onSelectHistogramColumn}
            onHideData={onHideHistogramData}
            onMetricColumnSelect={onSelectDistributionMetricColumn}
            onRemoveBin={onRemoveDistributionBin}
            onShowData={onShowHistogramData}
            onUpdateConfig={onUpdateHistogramConfig}
          />
          <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
        </>
      ) : null}

      {hasGridBoard ? (
        <>
          <ContourGridBoard
            addToDashboardLabel={i18n.t("contourAnalysis.addToDashboard")}
            boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
            showDataLabel={i18n.t("contourAnalysis.showData")}
            table={table}
            title={i18n.t("contourAnalysis.untitledGridBoard")}
          />
          <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
        </>
      ) : null}

      {hasPieBoard ? (
        <>
          <ContourPieBoard
            addToDashboardLabel={i18n.t("contourAnalysis.addToDashboard")}
            boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
            showDataLabel={i18n.t("contourAnalysis.showData")}
            table={table}
            title={i18n.t("contourAnalysis.untitledPieBoard")}
          />
          <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
        </>
      ) : null}

      {hasGroupByBoard ? (
        <>
          <ContourGroupByBoard
            addToDashboardLabel={i18n.t("contourAnalysis.addToDashboard")}
            boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
            computeLabel={i18n.t("contourAnalysis.compute")}
            showDataLabel={i18n.t("contourAnalysis.showData")}
            table={table}
          />
          <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
        </>
      ) : null}

      {hasHeatmapBoard ? (
        <>
          <ContourHeatmapBoard
            addToDashboardLabel={i18n.t("contourAnalysis.addToDashboard")}
            boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
            showDataLabel={i18n.t("contourAnalysis.showData")}
            table={table}
            title={i18n.t("contourAnalysis.untitledHeatmapBoard")}
          />
          <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
        </>
      ) : null}

      {hasMapBoard ? (
        <>
          <ContourMapBoard
            addToDashboardLabel={i18n.t("contourAnalysis.addToDashboard")}
            boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
            showDataLabel={i18n.t("contourAnalysis.showData")}
            table={table}
            title={i18n.t("contourAnalysis.untitledMapBoard")}
          />
          <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
        </>
      ) : null}

      {hasTimeSeriesBoard ? (
        <>
          <ContourTimeSeriesBoard
            addToDashboardLabel={i18n.t("contourAnalysis.addToDashboard")}
            boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
            showDataLabel={i18n.t("contourAnalysis.showData")}
            table={table}
            title={i18n.t("contourAnalysis.untitledTimeSeriesBoard")}
          />
          <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
        </>
      ) : null}

      {hasCalculationBoard ? (
        <>
          <ContourCalculationBoard
            addCalculationLabel={i18n.t("contourAnalysis.addCalculation")}
            addToDashboardLabel={i18n.t("contourAnalysis.addToDashboard")}
            aggregateLabel={i18n.t("contourAnalysis.calculationAggregate")}
            aggregateLabels={{
              uniqueCount: i18n.t("contourAnalysis.uniqueCount"),
              count: i18n.t("contourAnalysis.count"),
              sum: i18n.t("contourAnalysis.sum"),
              average: i18n.t("contourAnalysis.average"),
              median: i18n.t("contourAnalysis.median"),
              standardDeviation: i18n.t("contourAnalysis.standardDeviation"),
              variance: i18n.t("contourAnalysis.variance"),
              min: i18n.t("contourAnalysis.min"),
              max: i18n.t("contourAnalysis.max")
            }}
            boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
            canEdit={canEdit}
            columnLabel={i18n.t("contourAnalysis.calculationColumn")}
            conditionalFormattingLabel={i18n.t("contourAnalysis.conditionalFormatting")}
            config={calculationConfig}
            computing={calculationComputing}
            computeLabel={i18n.t("contourAnalysis.compute")}
            dataTabLabel={i18n.t("contourAnalysis.dataTab")}
            filterColumnsLabel={i18n.t("contourAnalysis.filterColumns")}
            formatTabLabel={i18n.t("contourAnalysis.formatTab")}
            labelValue={i18n.t("contourAnalysis.calculationLabel")}
            labelsLabel={i18n.t("contourAnalysis.labels")}
            noColumnsLabel={i18n.t("contourAnalysis.noColumns")}
            optionalLabel={i18n.t("contourAnalysis.optional")}
            previewRowsLabel={calculationResult
              ? i18n.t("contourAnalysis.previewCalculationRows", {
                rows: i18n.number(calculationResult.inputRows),
                total: i18n.number(calculationResult.totalRows)
              })
              : i18n.t("contourAnalysis.previewCalculationPending")}
            result={calculationResult}
            selectColumnLabel={i18n.t("contourAnalysis.selectColumn")}
            shortDescriptionLabel={i18n.t("contourAnalysis.shortDescription")}
            showDataLabel={i18n.t("contourAnalysis.showData")}
            secondCalculationOpen={secondCalculationOpen}
            secondConfig={secondCalculationConfig}
            secondResult={secondCalculationResult}
            table={table}
            title={i18n.t("contourAnalysis.untitledCalculationBoard")}
            titleLabel={i18n.t("contourAnalysis.title")}
            calculationTwoLabel={i18n.t("contourAnalysis.calculationTwo")}
            numericFormattingLabel={i18n.t("contourAnalysis.numericFormatting")}
            roundingLabel={i18n.t("contourAnalysis.rounding")}
            specialFormattingLabel={i18n.t("contourAnalysis.specialFormatting")}
            uniqueCountLabel={i18n.t("contourAnalysis.uniqueCount")}
            valueLabel={i18n.t("contourAnalysis.calculationOne")}
            addRuleLabel={i18n.t("contourAnalysis.addRule")}
            onAggregateChange={onCalculationAggregateChange}
            onColumnChange={onCalculationColumnChange}
            onCompute={onComputeCalculation}
            onDescriptionChange={onCalculationDescriptionChange}
            onLabelChange={onCalculationLabelChange}
            onSecondCalculationChange={onSecondCalculationChange}
            onShowData={onShowDatasetPreview}
          />
          <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
        </>
      ) : null}

      {hasPivotTableBoard ? (
        <>
          <ContourPivotTableBoard
            addToDashboardLabel={i18n.t("contourAnalysis.addToDashboard")}
            boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
            computeLabel={i18n.t("contourAnalysis.compute")}
            showDataLabel={i18n.t("contourAnalysis.showData")}
            table={histogramTable}
          />
          <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
        </>
      ) : null}

      {hasChartBoard ? (
        <>
          <ContourChartBoard
            initialConfig={chartConfig}
            onSaveConfig={canEdit ? onSaveChartConfig : undefined}
            addToDashboardLabel={i18n.t("contourAnalysis.addToDashboard")}
            boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
            computeLabel={i18n.t("contourAnalysis.compute")}
            table={histogramTable}
          />
          <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
        </>
      ) : null}

      {hasMultiColumnEditorBoard ? (
        <>
          <ContourMultiColumnEditorBoard
            allColumnsLabel={i18n.t("contourAnalysis.allColumns")}
            appliedState={appliedMultiColumnState}
            applyPending={multiColumnApplyPending}
            boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
            bulkRenameColumnsLabel={i18n.t("contourAnalysis.bulkRenameColumns")}
            cancelLabel={i18n.t("common.cancel")}
            dataOpen={multiColumnDataOpen}
            duplicateRowsLabel={i18n.t("contourAnalysis.removeDuplicateRows")}
            hideDataLabel={i18n.t("contourAnalysis.hideData")}
            keepAllLabel={i18n.t("contourAnalysis.keepAll")}
            keepColumnLabel={i18n.t("contourAnalysis.keepColumn")}
            keepNewColumnsDescription={i18n.t("contourAnalysis.keepNewColumnsDescription")}
            keepNewColumnsLabel={i18n.t("contourAnalysis.keepNewColumnsByDefault")}
            keptColumnsLabel={i18n.t("contourAnalysis.keptColumns")}
            oldNameLabel={i18n.t("contourAnalysis.oldName")}
            removeAllLabel={i18n.t("contourAnalysis.removeAll")}
            removeColumnLabel={i18n.t("contourAnalysis.removeColumn")}
            removeNewColumnsDescription={i18n.t("contourAnalysis.removeNewColumnsDescription")}
            removeNewColumnsLabel={i18n.t("contourAnalysis.removeNewColumnsByDefault")}
            saveLabel={i18n.t("common.save")}
            searchColumnsLabel={i18n.t("contourAnalysis.searchColumns")}
            showDataLabel={i18n.t("contourAnalysis.showData")}
            table={table}
            title={i18n.t("contourAnalysis.untitledMultiColumnEditorBoard")}
            onApply={onApplyMultiColumnEditor}
            onCalculateSummary={onCalculateMultiColumnSummary}
            onHideData={onHideTableData}
            onShowData={() => onShowTableData(5200)}
          />
          <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
        </>
      ) : null}
      </Suspense>
    </>
  );
}
