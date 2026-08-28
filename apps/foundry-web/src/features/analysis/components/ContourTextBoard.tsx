import { Button, Icon, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";

import type { ContourTextState } from "../models/ContourTextModel";
export {
  DEFAULT_CONTOUR_TEXT_STATE,
  contourDefaultTextState,
  type ContourTextState
} from "../models/ContourTextModel";

export function ContourTextBoard({
  boardMenuLabel,
  state,
  title,
  onChange,
  onSave
}: {
  boardMenuLabel: string;
  state: ContourTextState;
  title: string;
  onChange: (patch: Partial<ContourTextState>) => void;
  onSave: () => void;
}) {
  const i18n = useI18n();
  const displayTitle = state.title.trim() || title;
  const displayBody = state.body.trim() || i18n.t("contourAnalysis.textBoardEmptyPreview");

  return (
    <section className="contour-combine-board contour-text-board" aria-label={title}>
      <header className="contour-combine-header">
        <Icon icon="drag-handle-vertical" size={14} />
        <Icon icon="annotation" size={16} />
        <strong>{displayTitle}</strong>
        <Tag minimal>{state.saved ? i18n.t("contourAnalysis.expressionSaved") : i18n.t("contourAnalysis.unsaved")}</Tag>
        <span className="contour-combine-header-spacer" />
        <Button aria-label={boardMenuLabel} icon="cog" minimal small />
        <Button aria-label={boardMenuLabel} icon="more" minimal small />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      <div className="contour-combine-body contour-text-body">
        <aside className="contour-combine-config contour-text-config">
          <label className="contour-combine-input">
            <span>{i18n.t("contourAnalysis.textBoardTitle")}</span>
            <input
              onChange={(event) => onChange({ title: event.currentTarget.value, saved: false })}
              placeholder={title}
              value={state.title}
            />
          </label>
          <label className="contour-combine-input">
            <span>{i18n.t("contourAnalysis.textBoardBody")}</span>
            <textarea
              onChange={(event) => onChange({ body: event.currentTarget.value, saved: false })}
              placeholder={i18n.t("contourAnalysis.textBoardPlaceholder")}
              rows={8}
              value={state.body}
            />
          </label>
          <Button intent="primary" onClick={onSave}>{i18n.t("common.save")}</Button>
        </aside>
        <div className="contour-combine-preview contour-text-preview">
          <header>
            <strong>{i18n.t("contourAnalysis.preview")}</strong>
            <span>{i18n.t("contourAnalysis.textBoardPreviewDescription")}</span>
          </header>
          <article>
            <strong>{displayTitle}</strong>
            <p>{displayBody}</p>
          </article>
        </div>
      </div>
    </section>
  );
}
