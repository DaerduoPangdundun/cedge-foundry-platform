import { Icon } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { ContourVisualizeBoardId } from "../ContourAnalysisModel";
import { CONTOUR_VISUALIZE_BOARDS } from "../AnalysisViewModel";
export function ContourVisualizePanel({
  activeBoardId,
  boards,
  noPreviewLabel,
  searchLabel,
  searchPlaceholder,
  toolLabel,
  value,
  onChange,
  onClose,
  onSelect
}: {
  activeBoardId: ContourVisualizeBoardId;
  boards: ReadonlyArray<(typeof CONTOUR_VISUALIZE_BOARDS)[number]>;
  noPreviewLabel: string;
  searchLabel: string;
  searchPlaceholder: string;
  toolLabel: string;
  value: string;
  onChange: (value: string) => void;
  onClose: () => void;
  onSelect: (boardId: ContourVisualizeBoardId) => void;
}) {
  const i18n = useI18n();
  return (
    <section className="contour-suggested-panel contour-visualize-panel" aria-label={toolLabel}>
      <div className="contour-suggested-search">
        <Icon icon="search" />
        <input
          aria-label={searchLabel}
          onChange={(event) => onChange(event.currentTarget.value)}
          placeholder={searchPlaceholder}
          type="search"
          value={value}
        />
        <button onClick={onClose} type="button">
          <Icon icon="timeline-bar-chart" size={13} />
          <span>{toolLabel}</span>
          <Icon icon="cross" size={12} />
        </button>
      </div>
      <div className="contour-visualize-body">
        <div className="contour-visualize-list">
          {boards.map((board) => (
            <button
              className={board.id === activeBoardId ? "active" : ""}
              key={board.id}
              onClick={() => onSelect(board.id)}
              type="button"
            >
              <Icon icon={board.icon as never} />
              <span>
                <strong>{i18n.t(board.labelKey)}</strong>
                <small>{i18n.t(board.descriptionKey)}</small>
              </span>
              <span className="contour-suggested-capabilities" aria-hidden="true">
                {board.capabilityIcons.map((icon) => <Icon icon={icon as never} key={icon} size={13} />)}
              </span>
            </button>
          ))}
        </div>
        <div className="contour-visualize-preview">
          <Icon icon="calculator" size={48} />
          <strong>{noPreviewLabel}</strong>
        </div>
      </div>
    </section>
  );
}
