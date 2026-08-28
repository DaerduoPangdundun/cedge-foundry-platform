import { Button, Callout, FormGroup, Icon, InputGroup, Intent, Tag, TextArea } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type {
  LogicActionWizardStep
} from "./longTurnMemoryLogicDemoModel";

export function LogicActionWizardDialog({
  actionTypeDescription,
  actionTypeName,
  actionTypeTitle,
  onActionTypeDescriptionChange,
  onActionTypeNameChange,
  onClose,
  onComplete,
  onStepChange,
  open,
  step
}: {
  actionTypeDescription: string;
  actionTypeName: string;
  actionTypeTitle: string;
  onActionTypeDescriptionChange: (value: string) => void;
  onActionTypeNameChange: (value: string) => void;
  onClose: () => void;
  onComplete: () => void;
  onStepChange: (step: LogicActionWizardStep) => void;
  open: boolean;
  step: LogicActionWizardStep;
}) {
  const i18n = useI18n();
  if (!open) return null;
  return (
    <div
      className="aip-control-long-turn-action-wizard-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="aip-control-long-turn-action-wizard" aria-modal="true" role="dialog" onMouseDown={(event) => event.stopPropagation()}>
        <header>
          <strong>{i18n.t("aipControl.longTurnMemory.createNewActionType")}</strong>
          <Button icon="cross" minimal aria-label={i18n.t("common.close")} onClick={onClose} />
        </header>
        <div className="aip-control-long-turn-action-wizard-body">
          <aside className="aip-control-long-turn-action-wizard-steps">
            {([
              ["actionType", "actionTypeWizardActionType", "cube-add"] as const,
              ["metadata", "actionTypeWizardMetadata", "annotation"] as const,
              ["submission", "actionTypeWizardSubmissionCriteria", "endorsed"] as const
            ]).map(([stepId, labelKey, icon], index) => (
              <Button
                key={stepId}
                className={`aip-control-long-turn-action-wizard-step${step === stepId ? " is-active" : ""}`}
                minimal
                onClick={() => onStepChange(stepId)}
              >
                <span>{index + 1}</span>
                <Icon icon={icon} />
                <strong>{i18n.t(`aipControl.longTurnMemory.${labelKey}`)}</strong>
              </Button>
            ))}
          </aside>
          <main className="aip-control-long-turn-action-wizard-main">
            {step === "actionType" ? (
              <section>
                <h3>{i18n.t("aipControl.longTurnMemory.actionTypeWizardActionType")}</h3>
                <p>{i18n.t("aipControl.longTurnMemory.actionTypeWizardActionTypeHint")}</p>
                <article className="aip-control-long-turn-action-wizard-choice is-selected">
                  <Icon icon="function" />
                  <span>
                    <strong>{actionTypeTitle}</strong>
                    <small>{i18n.t("aipControl.longTurnMemory.logicPublishedFunction")}</small>
                  </span>
                  <Tag intent={Intent.SUCCESS} minimal>{i18n.t("aipControl.longTurnMemory.logicPublished")}</Tag>
                </article>
              </section>
            ) : step === "metadata" ? (
              <section>
                <h3>{i18n.t("aipControl.longTurnMemory.configureActionTypeMetadata")}</h3>
                <p>{i18n.t("aipControl.longTurnMemory.configureActionTypeMetadataHint")}</p>
                <FormGroup label={i18n.t("aipControl.longTurnMemory.actionTypeName")} labelFor="agent-memory-action-type-name">
                  <InputGroup
                    id="agent-memory-action-type-name"
                    autoFocus
                    value={actionTypeName}
                    onChange={(event) => onActionTypeNameChange(event.currentTarget.value)}
                  />
                </FormGroup>
                <FormGroup label={i18n.t("aipControl.longTurnMemory.descriptionOptional")} labelFor="agent-memory-action-type-description">
                  <TextArea
                    id="agent-memory-action-type-description"
                    fill
                    rows={3}
                    placeholder={i18n.t("aipControl.longTurnMemory.enterDescription")}
                    value={actionTypeDescription}
                    onChange={(event) => onActionTypeDescriptionChange(event.currentTarget.value)}
                  />
                </FormGroup>
                <div className="aip-control-long-turn-action-wizard-icons">
                  <span>{i18n.t("aipControl.longTurnMemory.iconOptional")}</span>
                  <Button icon="clean" minimal className="is-selected" aria-label={i18n.t("aipControl.longTurnMemory.iconClean")} />
                  <Button icon="cube-add" minimal aria-label={i18n.t("aipControl.longTurnMemory.iconCubeAdd")} />
                  <Button icon="predictive-analysis" minimal aria-label={i18n.t("aipControl.longTurnMemory.iconPredictiveAnalysis")} />
                </div>
              </section>
            ) : (
              <section>
                <h3>{i18n.t("aipControl.longTurnMemory.actionTypeWizardSubmissionCriteria")}</h3>
                <p>{i18n.t("aipControl.longTurnMemory.actionTypeWizardSubmissionHint")}</p>
                <Callout intent={Intent.PRIMARY} icon="info-sign">
                  {i18n.t("aipControl.longTurnMemory.actionTypeWizardSubmissionDefault")}
                </Callout>
              </section>
            )}
          </main>
        </div>
        <footer>
          <Button minimal onClick={onComplete}>{i18n.t("aipControl.longTurnMemory.skip")}</Button>
          <div>
            <Button
              disabled={step === "actionType"}
              onClick={() => onStepChange(step === "submission" ? "metadata" : "actionType")}
            >
              {i18n.t("common.back")}
            </Button>
            <Button
              intent={Intent.PRIMARY}
              disabled={!actionTypeTitle}
              onClick={() => {
                if (step === "actionType") {
                  onStepChange("metadata");
                } else {
                  onComplete();
                }
              }}
            >
              {i18n.t(step === "actionType" ? "common.next" : "common.save")}
            </Button>
          </div>
        </footer>
      </section>
    </div>
  );
}

export function LogicActionSaveConfirmDialog({
  onClose,
  onConfirm,
  open,
  saving
}: {
  onClose: () => void;
  onConfirm: () => void;
  open: boolean;
  saving: boolean;
}) {
  const i18n = useI18n();
  if (!open) return null;
  return (
    <div
      className="aip-control-long-turn-action-save-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <section className="aip-control-long-turn-action-save-modal" aria-modal="true" role="dialog" onMouseDown={(event) => event.stopPropagation()}>
        <header>
          <strong>{i18n.t("aipControl.longTurnMemory.saveChangesToOntology")}</strong>
          <Button
            icon="cross"
            minimal
            disabled={saving}
            aria-label={i18n.t("common.close")}
            onClick={onClose}
          />
        </header>
        <div>
          <p>{i18n.t("aipControl.longTurnMemory.saveChangesToOntologyPrompt")}</p>
        </div>
        <footer>
          <Button disabled={saving} onClick={onClose}>
            {i18n.t("common.cancel")}
          </Button>
          <Button intent={Intent.SUCCESS} loading={saving} onClick={onConfirm}>
            {i18n.t("common.save")}
          </Button>
        </footer>
      </section>
    </div>
  );
}
