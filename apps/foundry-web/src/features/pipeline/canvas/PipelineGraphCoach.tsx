import { Button, Icon } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";

export function PipelineGraphCoach({ i18n, onClose }: { i18n: I18nApi; onClose: () => void }) {
  return (
    <div className="pipeline-graph-coach pipeline-canvas-floating-ui" role="status">
      <span>{i18n.t("pipeline.coach.uploaded")}</span>
      <span className="pipeline-graph-coach__icons" aria-hidden>
        <Icon icon="flow-linear" />
        <Icon icon="git-merge" />
        <Icon icon="add" />
      </span>
      <Button aria-label={i18n.t("common.close")} icon="cross" minimal onClick={onClose} small />
    </div>
  );
}
