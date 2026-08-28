import { Icon } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";

export function contourColumnTypeLabel(
  i18n: I18nApi,
  type: DatasetPreviewTable["columns"][number]["type"]
) {
  if (type === "integer") return i18n.t("contourAnalysis.columnType.long");
  if (type === "double") return i18n.t("contourAnalysis.columnType.double");
  if (type === "date") return i18n.t("contourAnalysis.columnType.date");
  return i18n.t("contourAnalysis.columnType.string");
}

export function findPreferredColumnByAliasOrder(
  columns: DatasetPreviewTable["columns"],
  aliases: string[]
) {
  for (const alias of aliases) {
    const match = columns.find((column) => {
      const id = column.id.toLowerCase();
      const label = column.label.toLowerCase();
      return alias.length === 1
        ? id === alias || label === alias
        : id.includes(alias) || label.includes(alias);
    });
    if (match) return match.id;
  }
  return undefined;
}

export function ContourHeatmapFieldSelect({
  label,
  menuId,
  menuOpen,
  options,
  selectedId,
  selectedLabel,
  onSelect,
  onToggle
}: {
  label: string;
  menuId: string;
  menuOpen: boolean;
  options: DatasetPreviewTable["columns"];
  selectedId: string;
  selectedLabel: string;
  onSelect: (columnId: string) => void;
  onToggle: () => void;
}) {
  const i18n = useI18n();
  return (
    <div className="contour-heatmap-field">
      <span>{label}</span>
      <button aria-expanded={menuOpen} aria-haspopup="listbox" onClick={onToggle} type="button">
        {selectedLabel}
        <Icon icon="chevron-down" size={12} />
      </button>
      {menuOpen ? (
        <div className="contour-heatmap-menu" role="listbox" aria-label={label}>
          {options.map((option) => (
            <button
              aria-selected={selectedId === option.id}
              className={selectedId === option.id ? "active" : ""}
              key={`${menuId}-${option.id}`}
              onClick={() => onSelect(option.id)}
              role="option"
              type="button"
            >
              <Icon icon={selectedId === option.id ? "tick" : "blank"} size={12} />
              <span>{option.label || option.id}</span>
              <small>{contourColumnTypeLabel(i18n, option.type)}</small>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function ContourTimeSeriesFieldSelect({
  label,
  menuId,
  menuOpen,
  options,
  selectedId,
  selectedLabel,
  onSelect,
  onToggle
}: {
  label: string;
  menuId: string;
  menuOpen: boolean;
  options: { id: string; label: string }[];
  selectedId: string;
  selectedLabel: string;
  onSelect: (columnId: string) => void;
  onToggle: () => void;
}) {
  return (
    <div className="contour-time-series-field">
      <span>{label}</span>
      <button aria-expanded={menuOpen} aria-haspopup="listbox" onClick={onToggle} type="button">
        <strong>{selectedLabel}</strong>
        <Icon icon="chevron-down" size={12} />
      </button>
      {menuOpen ? (
        <div className="contour-time-series-menu" role="listbox" aria-label={label}>
          {options.map((option) => (
            <button
              aria-selected={option.id === selectedId}
              className={option.id === selectedId ? "active" : ""}
              key={`${menuId}-${option.id}`}
              onClick={() => onSelect(option.id)}
              role="option"
              type="button"
            >
              <Icon icon={option.id === selectedId ? "tick" : "blank"} size={12} />
              <span>{option.label}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
