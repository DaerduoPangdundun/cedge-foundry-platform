import { Button, Icon, Tag } from "@blueprintjs/core";
import { lazy, Suspense, type ComponentProps } from "react";
import { useI18n } from "../../../i18n/context";
import type { ContourWorkspaceBoardResultDataBars } from "./ContourWorkspaceBoardResultDataBars";

const DeferredContourWorkspaceBoardResultDataBars = lazy(() =>
  import("./ContourWorkspaceBoardResultDataBars").then((module) => ({
    default: module.ContourWorkspaceBoardResultDataBars
  }))
);

const CONTOUR_RESULT_BOARD_FLAGS = [
  "hasCombineBoard",
  "hasConvertTypesBoard",
  "hasDuplicateBoard",
  "hasExpressionBoard",
  "hasFilterBoard",
  "hasFindReplaceBoard",
  "hasJoinBoard",
  "hasMacroBoard",
  "hasMultiColumnEditorBoard",
  "hasObfuscateBoard",
  "hasRemoveBoard",
  "hasRemoveDuplicatesBoard",
  "hasRenameBoard",
  "hasReorderBoard",
  "hasSortBoard",
  "hasSplitBoard",
  "hasTableBoard",
  "hasUngroupBoard",
  "hasUnionBoard",
  "hasUnpivotBoard"
] as const;

export type ContourWorkspaceResultDataBarsProps = ComponentProps<
  typeof ContourWorkspaceBoardResultDataBars
>;

type ContourResultDataViewState = Pick<
  ContourWorkspaceResultDataBarsProps,
  (typeof CONTOUR_RESULT_BOARD_FLAGS)[number] | "tableDataOpen"
>;

export function contourResultDataViewRequested(state: ContourResultDataViewState): boolean {
  return state.tableDataOpen || CONTOUR_RESULT_BOARD_FLAGS.some((flag) => state[flag]);
}

export function ContourWorkspaceResultDataBars(props: ContourWorkspaceResultDataBarsProps) {
  const i18n = useI18n();

  if (!contourResultDataViewRequested(props)) {
    return <ContourWorkspaceSourceResultBar {...props} />;
  }

  return (
    <Suspense
      fallback={(
        <footer
          aria-busy="true"
          className="contour-analysis-result-bar"
          role="status"
        >
          <Icon icon="time" size={13} />
          <span>{i18n.t("common.loading")}</span>
        </footer>
      )}
    >
      <DeferredContourWorkspaceBoardResultDataBars {...props} />
    </Suspense>
  );
}

function ContourWorkspaceSourceResultBar({
  activePathTableSizeLabel,
  canEdit,
  isResultingSetPath,
  onCalculateSummary,
  onToggleTableData
}: ContourWorkspaceResultDataBarsProps) {
  const i18n = useI18n();

  return (
    <footer className="contour-analysis-result-bar">
      <button className="active" type="button" onClick={() => onToggleTableData("source")}>
        <Icon icon="caret-up" size={12} />
        <span>{i18n.t("contourAnalysis.dataFor")}</span>
        <Tag minimal icon="panel-table">{i18n.t("contourAnalysis.result")}</Tag>
      </button>
      <button disabled={!canEdit} onClick={onCalculateSummary} type="button">
        {i18n.t("contourAnalysis.calculateSummary")}
      </button>
      {isResultingSetPath ? (
        <span className="contour-analysis-data-size">{activePathTableSizeLabel}</span>
      ) : null}
      <span />
      <Button aria-label={i18n.t("contourAnalysis.boardMenu")} icon="more" minimal small />
    </footer>
  );
}
