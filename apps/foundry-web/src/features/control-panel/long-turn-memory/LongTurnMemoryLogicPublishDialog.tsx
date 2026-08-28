import { Button, Callout, Icon, Intent } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";

export function LogicPublishDialog({
  fileName,
  functionDisplayName,
  onClose,
  onCreateAction,
  onCreateAutomation,
  onGenerateEvals,
  open,
  publishedTimeLabel
}: {
  fileName: string;
  functionDisplayName: string;
  onClose: () => void;
  onCreateAction: () => void;
  onCreateAutomation: () => void;
  onGenerateEvals: () => void;
  open: boolean;
  publishedTimeLabel: string;
}) {
  const i18n = useI18n();
  if (!open) return null;
  return (
    <div
      className="aip-control-long-turn-logic-publish-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="aip-control-long-turn-logic-publish-modal" aria-modal="true" role="dialog" onMouseDown={(event) => event.stopPropagation()}>
        <header>
          <strong><Icon icon="function" />{i18n.t("aipControl.longTurnMemory.logicPublishing")}</strong>
          <Button icon="cross" minimal aria-label={i18n.t("common.close")} onClick={onClose} />
        </header>
        <div className="aip-control-long-turn-logic-publish-body">
          <section className="aip-control-long-turn-logic-publish-success">
            <Icon icon="tick-circle" />
            <h3>{i18n.t("aipControl.longTurnMemory.logicFunctionPublished")}</h3>
            <p>{i18n.t("aipControl.longTurnMemory.logicFunctionPublishedHint")}</p>
          </section>
          <article className="aip-control-long-turn-logic-published-card">
            <Icon icon="function" />
            <span>
              <strong>{functionDisplayName || fileName}</strong>
              <small>v1.0.0 {i18n.t("aipControl.longTurnMemory.logicPublishedAt", { time: publishedTimeLabel })}</small>
            </span>
            <Button icon="share" minimal small aria-label={i18n.t("aipControl.longTurnMemory.openPublishedFunction")} />
          </article>
          <Callout icon="info-sign" intent={Intent.PRIMARY}>
            <strong>{i18n.t("aipControl.longTurnMemory.logicNotEvaluatedYet")}</strong>
            <p>{i18n.t("aipControl.longTurnMemory.logicNotEvaluatedYetHint")}</p>
            <Button intent={Intent.PRIMARY} rightIcon="flash" onClick={onGenerateEvals}>
              {i18n.t("aipControl.longTurnMemory.logicGenerateWithAip")}
            </Button>
          </Callout>
          <section className="aip-control-long-turn-logic-publish-next">
            <strong>{i18n.t("aipControl.longTurnMemory.logicPublishNext")}</strong>
            <Button icon="clean" fill onClick={onCreateAction}>
              {i18n.t("aipControl.longTurnMemory.logicCreateAction")}
            </Button>
            <span>{i18n.t("aipControl.longTurnMemory.logicPublishAnd")}</span>
            <Button icon="automatic-updates" fill onClick={onCreateAutomation}>
              {i18n.t("aipControl.longTurnMemory.logicCreateAutomation")}
            </Button>
            <div className="aip-control-long-turn-logic-app-shortcuts">
              <span>{i18n.t("aipControl.longTurnMemory.logicUseInApps")}</span>
              <div>
                <Button icon="panel-stats" minimal aria-label={i18n.t("section.workshop.label")} />
                <Button icon="document" minimal aria-label={i18n.t("aipControl.longTurnMemory.appShortcut.quiver")} />
                <Button icon="dashboard" minimal aria-label={i18n.t("aipControl.longTurnMemory.appShortcut.dashboard")} />
              </div>
            </div>
          </section>
        </div>
        <footer>
          <Button intent={Intent.PRIMARY} onClick={onClose}>{i18n.t("common.done")}</Button>
        </footer>
      </section>
    </div>
  );
}
