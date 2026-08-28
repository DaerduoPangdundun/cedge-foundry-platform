import { Icon } from "@blueprintjs/core";
import type { PipelinePreviewColumn } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";

export function TransformPreviewColumnMenu({
  column,
  i18n,
  menuOpen,
  onClose,
  onCopyColumnName,
  onOpenProfile
}: {
  column: PipelinePreviewColumn;
  i18n: I18nApi;
  menuOpen: boolean;
  onClose: () => void;
  onCopyColumnName: (column: PipelinePreviewColumn) => void;
  onOpenProfile: (columnKey: string) => void;
}) {
  if (!menuOpen) return null;
  return (
    <div className="pipeline-preview-column-menu pipeline-transform-column-menu" role="menu">
      <button type="button" role="menuitem" onClick={onClose}>
        <Icon icon={"pin" as never} />
        <span>{i18n.t("pipeline.preview.column.pin")}</span>
      </button>
      <button type="button" role="menuitem" onClick={onClose}>
        <Icon icon={"lock" as never} />
        <span>{i18n.t("pipeline.preview.column.encrypt")}</span>
      </button>
      <button type="button" role="menuitem" onClick={() => onOpenProfile(column.key)}>
        <Icon icon="filter" />
        <span>{i18n.t("pipeline.preview.column.filter")}</span>
        <Icon icon="caret-right" />
      </button>
      <button type="button" role="menuitem" onClick={onClose}>
        <Icon icon={"sort-asc" as never} />
        <span>{i18n.t("pipeline.preview.column.sortAsc")}</span>
      </button>
      <button type="button" role="menuitem" onClick={onClose}>
        <Icon icon={"sort-desc" as never} />
        <span>{i18n.t("pipeline.preview.column.sortDesc")}</span>
      </button>
      <button type="button" role="menuitem" onClick={() => onOpenProfile(column.key)}>
        <Icon icon="timeline-events" />
        <span>{i18n.t("pipeline.preview.column.viewStats")}</span>
      </button>
      <button type="button" role="menuitem" onClick={onClose}>
        <Icon icon="citation" />
        <span>{i18n.t("pipeline.preview.column.viewCellContent")}</span>
      </button>
      <span className="pipeline-preview-column-menu-divider" />
      <button type="button" role="menuitem" onClick={() => onCopyColumnName(column)}>
        <Icon icon="duplicate" />
        <span>{i18n.t("pipeline.preview.column.copyColumnName")}</span>
      </button>
      <button type="button" role="menuitem" onClick={onClose}>
        <Icon icon="expand-all" />
        <span>{i18n.t("pipeline.preview.column.expand")}</span>
      </button>
    </div>
  );
}
