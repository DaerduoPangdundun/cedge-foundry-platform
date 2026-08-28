import { lazy, Suspense, type ComponentProps } from "react";
import { useI18n } from "../../../i18n/context";
import type { ContourWorkspacePrimaryBoardViews } from "./ContourWorkspacePrimaryBoardViews";
import { ContourWorkspacePathOverview } from "./ContourWorkspacePathOverview";
import {
  ContourBoardInsertionLoading,
  ContourWorkspaceSourceCard
} from "./ContourWorkspaceShell";

const DeferredContourWorkspacePrimaryBoardViews = lazy(() =>
  import("./ContourWorkspacePrimaryBoardViews").then((module) => ({
    default: module.ContourWorkspacePrimaryBoardViews
  }))
);

const CONTOUR_PRIMARY_BOARD_FLAGS = [
  "hasCalculationBoard",
  "hasChartBoard",
  "hasDistributionBoard",
  "hasGridBoard",
  "hasGroupByBoard",
  "hasHeatmapBoard",
  "hasHistogramBoard",
  "hasMapBoard",
  "hasMultiColumnEditorBoard",
  "hasPieBoard",
  "hasPivotTableBoard",
  "hasSummaryBoard",
  "hasTableBoard",
  "hasTimeSeriesBoard"
] as const;

export type ContourWorkspacePrimaryBoardsProps = Omit<
  ComponentProps<typeof ContourWorkspacePrimaryBoardViews>,
  "renderShell"
>;

type ContourPrimaryBoardViewState = Pick<
  ContourWorkspacePrimaryBoardsProps,
  (typeof CONTOUR_PRIMARY_BOARD_FLAGS)[number] | "boardInsertPending" | "boardInsertTarget"
>;

export function contourPrimaryBoardViewRequested(state: ContourPrimaryBoardViewState): boolean {
  return CONTOUR_PRIMARY_BOARD_FLAGS.some((flag) => state[flag])
    || (state.boardInsertPending && state.boardInsertTarget !== "findReplace");
}

export function ContourWorkspacePrimaryBoards(props: ContourWorkspacePrimaryBoardsProps) {
  const i18n = useI18n();
  const renderDeferredViews = contourPrimaryBoardViewRequested(props);

  return (
    <>
      <ContourWorkspaceSourceCard
        activePathName={props.activePathName}
        activePathTableSizeLabel={props.activePathTableSizeLabel}
        canEdit={props.canEdit}
        datasetName={props.datasetName}
        datasetPath={props.datasetPath}
        isResultingSetPath={props.isResultingSetPath}
        resourceId={props.resourceId}
        selected={props.sourceCardSelected}
        sourceDataOpen={props.sourceDataOpen}
        sourceDescriptionLabel={props.sourceDescriptionLabel}
        tableSizeLabel={props.tableSizeLabel}
        updatedAtLabel={props.updatedAtLabel}
        onSelect={props.onSelectSourceCard}
        onToggleData={props.onToggleSourceData}
      />
      <ContourWorkspacePathOverview
        roleCounts={props.roleCounts}
        sourceDataOpen={props.sourceDataOpen}
        table={props.table}
        tableSizeLabel={props.isResultingSetPath ? props.activePathTableSizeLabel : props.tableSizeLabel}
        onOpenChartBoard={props.onOpenChartBoard}
        onOpenFilterBoard={props.onOpenFilterBoard}
        onOpenJoinBoard={props.onOpenJoinBoard}
        onToggleSourceData={props.onToggleSourceData}
      />
      {renderDeferredViews ? (
        <Suspense fallback={<ContourBoardInsertionLoading label={i18n.t("common.loading")} />}>
          <DeferredContourWorkspacePrimaryBoardViews {...props} renderShell={false} />
        </Suspense>
      ) : null}
    </>
  );
}
