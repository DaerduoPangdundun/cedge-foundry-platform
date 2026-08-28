import { Button, Icon } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";

export function ContourWorkspacePathOverview({
  roleCounts,
  sourceDataOpen,
  table,
  tableSizeLabel,
  onOpenChartBoard,
  onOpenFilterBoard,
  onOpenJoinBoard,
  onToggleSourceData
}: {
  roleCounts: Record<"dimension" | "measure" | "time", number>;
  sourceDataOpen: boolean;
  table: DatasetPreviewTable;
  tableSizeLabel: string;
  onOpenChartBoard: () => void;
  onOpenFilterBoard: () => void;
  onOpenJoinBoard: () => void;
  onToggleSourceData: () => void;
}) {
  const i18n = useI18n();
  const rowCount = table.totalRows || table.rows.length;
  const columnCount = table.columns.length;
  const overviewItems = [
    {
      icon: "th" as const,
      label: i18n.t("contourAnalysis.sourceRows"),
      value: i18n.number(rowCount)
    },
    {
      icon: "panel-table" as const,
      label: i18n.t("contourAnalysis.columns"),
      value: i18n.number(columnCount)
    },
    {
      icon: "properties" as const,
      label: i18n.t("contourAnalysis.dimensionColumns"),
      value: i18n.number(roleCounts.dimension)
    },
    {
      icon: "numerical" as const,
      label: i18n.t("contourAnalysis.measureColumns"),
      value: i18n.number(roleCounts.measure)
    },
    {
      icon: "timeline-events" as const,
      label: i18n.t("contourAnalysis.timeColumns"),
      value: i18n.number(roleCounts.time)
    }
  ];

  return (
    <section className="contour-analysis-path-overview" aria-label={i18n.t("contourAnalysis.columnsProfile")}>
      <div className="contour-analysis-path-overview__summary">
        <strong>{i18n.t("contourAnalysis.columnsProfile")}</strong>
        <span>{tableSizeLabel}</span>
      </div>
      <dl className="contour-analysis-path-overview__metrics">
        {overviewItems.map((item) => (
          <div key={item.label}>
            <dt>
              <Icon icon={item.icon} size={13} />
              <span>{item.label}</span>
            </dt>
            <dd>{item.value}</dd>
          </div>
        ))}
      </dl>
      <div className="contour-analysis-path-overview__actions">
        <Button
          active={sourceDataOpen}
          icon="panel-table"
          onClick={onToggleSourceData}
          small
        >
          {i18n.t(sourceDataOpen ? "contourAnalysis.hidePathData" : "contourAnalysis.showPathData")}
        </Button>
        <Button icon="filter" onClick={onOpenFilterBoard} small>{i18n.t("contourAnalysis.tool.filter")}</Button>
        <Button icon="timeline-area-chart" onClick={onOpenChartBoard} small>{i18n.t("contourAnalysis.visualize.chart")}</Button>
        <Button icon="series-add" onClick={onOpenJoinBoard} small>{i18n.t("contourAnalysis.tool.join")}</Button>
      </div>
    </section>
  );
}
