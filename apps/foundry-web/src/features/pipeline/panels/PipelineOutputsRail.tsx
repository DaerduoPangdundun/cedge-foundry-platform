import { Icon } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";

export type PipelineOutputRailTool = {
  icon: string;
  id: "search" | "relationships" | "transforms" | "settings" | "schedules" | "files" | "checks" | "downloads";
  label: string;
};

export function PipelineOutputsRail({
  i18n,
  onCollapsedChange,
  onInspectTool
}: {
  i18n: I18nApi;
  onCollapsedChange: (collapsed: boolean) => void;
  onInspectTool: (tool: PipelineOutputRailTool) => void;
}) {
  const outputRailTools: PipelineOutputRailTool[] = [
    { icon: "search", id: "search", label: i18n.t("pipeline.output.rail.search") },
    { icon: "flows", id: "relationships", label: i18n.t("pipeline.output.rail.relationships") },
    { icon: "flow-linear", id: "transforms", label: i18n.t("pipeline.output.rail.transforms") },
    { icon: "cog", id: "settings", label: i18n.t("pipeline.output.rail.settings") },
    { icon: "calendar", id: "schedules", label: i18n.t("pipeline.output.rail.schedules") },
    { icon: "folder-open", id: "files", label: i18n.t("pipeline.output.rail.files") },
    { icon: "tick", id: "checks", label: i18n.t("pipeline.output.rail.checks") },
    { icon: "download", id: "downloads", label: i18n.t("pipeline.output.rail.downloads") }
  ];

  return (
    <aside className="pipeline-outputs-panel collapsed" aria-label={i18n.t("pipeline.output.title")}>
      <div className="pipeline-output-rail" role="toolbar" aria-label={i18n.t("pipeline.output.railAria")}>
        <button
          aria-label={i18n.t("pipeline.output.expand")}
          className="primary"
          data-tooltip={i18n.t("pipeline.output.title")}
          title={i18n.t("pipeline.output.expand")}
          type="button"
          onClick={() => onCollapsedChange(false)}
        >
          <Icon icon="chevron-left" />
        </button>
        {outputRailTools.map((tool) => (
          <button
            aria-label={tool.label}
            data-tooltip={tool.label}
            key={tool.id}
            title={tool.label}
            type="button"
            onClick={() => onInspectTool(tool)}
          >
            <Icon icon={tool.icon as never} />
          </button>
        ))}
      </div>
    </aside>
  );
}
