import { Button, Icon, Intent } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import { formatDate } from "../shared/logic-format";
import type { PublishSuccessState } from "./LogicBuilderPublicationModel";

export function LogicBuilderPublishSuccessDialog({
  canGenerateEval,
  state,
  onClose,
  onCreateAction,
  onGenerateEval
}: {
  canGenerateEval: boolean;
  state: PublishSuccessState;
  onClose: () => void;
  onCreateAction: () => void;
  onGenerateEval: () => void;
}) {
  const i18n = useI18n();
  return (
    <div className="logic-publish-success-modal" role="presentation">
      <section aria-label={i18n.t("logic.publishSuccessTitle")} className="logic-publish-success-dialog" role="dialog">
        <header>
          <span><Icon icon="function" />{i18n.t("logic.publishSuccessHeader")}</span>
          <Button aria-label={i18n.t("common.close")} icon="cross" minimal small onClick={onClose} />
        </header>
        <div className="logic-publish-success-body">
          <div className="logic-publish-success-status">
            <Icon icon="tick-circle" />
            <h2>{i18n.t("logic.publishSuccessTitle")}</h2>
            <p>{i18n.t("logic.publishSuccessDescription")}</p>
          </div>

          <button className="logic-publish-success-function" onClick={onClose} type="button">
            <Icon icon="function" />
            <span>
              <strong>{state.title}</strong>
              <small>{i18n.t("logic.publishSuccessFunctionMeta", {
                date: formatDate(state.publishedAt),
                version: state.version
              })}</small>
            </span>
            <Icon icon="arrow-top-right" />
          </button>

          <div className="logic-publish-success-eval">
            <Icon icon="info-sign" />
            <span>
              <strong>{i18n.t("logic.publishSuccessEvalTitle")}</strong>
              <small>{i18n.t("logic.publishSuccessEvalDescription")}</small>
            </span>
            <Button disabled={!canGenerateEval} intent={Intent.PRIMARY} onClick={onGenerateEval} small>
              {i18n.t("logic.publishSuccessGenerateEvals")}
            </Button>
          </div>
        </div>
        <footer>
          <div className="logic-publish-success-next">
            <strong>{i18n.t("logic.publishSuccessNext")}</strong>
            <Button className="logic-publish-success-create-action" icon="clean" onClick={onCreateAction}>
              {i18n.t("logic.usageCreateActionButton")}
            </Button>
            <small className="logic-publish-success-runtime-note">
              <Icon icon="info-sign" />
              {i18n.t("logic.publishSuccessDeploymentUnavailable")}
            </small>
          </div>
          <Button className="logic-publish-success-done" intent={Intent.PRIMARY} onClick={onClose}>
            {i18n.t("logic.publishSuccessDone")}
          </Button>
        </footer>
      </section>
    </div>
  );
}
