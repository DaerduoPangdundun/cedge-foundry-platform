import { Button } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";
import {
  createObjectTypeStepClassName,
  createObjectTypeStepTitleKey,
  steps
} from "./CreateObjectTypeModel";

export function CreateObjectTypeWizardProgress({
  activeStep,
  canNavigateToStep,
  i18n,
  stepValidity,
  onStepSelect
}: {
  activeStep: number;
  canNavigateToStep: (step: number) => boolean;
  i18n: I18nApi;
  stepValidity: boolean[];
  onStepSelect: (step: number) => void;
}) {
  return (
    <nav className="object-wizard-steps" aria-label={i18n.t("objectWizard.stepsAria")}>
      {steps.map((step, index) => {
        const canNavigate = canNavigateToStep(index);
        return (
          <button
            aria-current={index === activeStep ? "step" : undefined}
            aria-disabled={!canNavigate}
            className={createObjectTypeStepClassName({
              activeStep,
              canNavigate,
              index,
              valid: stepValidity[index] ?? true
            })}
            disabled={!canNavigate}
            key={step.id}
            onClick={() => onStepSelect(index)}
            type="button"
          >
            <span>{index + 1}</span>
            <strong>{i18n.t(step.titleKey)}</strong>
          </button>
        );
      })}
    </nav>
  );
}

export function CreateObjectTypeWizardStepHeader({
  activeStep,
  currentStepIssues,
  i18n
}: {
  activeStep: number;
  currentStepIssues: string[];
  i18n: I18nApi;
}) {
  return (
    <>
      <div className="object-wizard-step-title">
        <small>{i18n.t("objectWizard.stepLabel", { count: activeStep + 1 })}</small>
        <h3>{i18n.t(createObjectTypeStepTitleKey(activeStep))}</h3>
      </div>
      {currentStepIssues.length ? (
        <div className="visually-hidden" role="status">
          {i18n.t("objectWizard.validation.title")}{" "}
          {currentStepIssues.join(" ")}
        </div>
      ) : null}
    </>
  );
}

export function CreateObjectTypeWizardFooter({
  activeStep,
  canContinue,
  canCreate,
  canCreateDraft,
  i18n,
  saving,
  onBack,
  onCreate,
  onNext
}: {
  activeStep: number;
  canContinue: boolean;
  canCreate: boolean;
  canCreateDraft: boolean;
  i18n: I18nApi;
  saving: boolean;
  onBack: () => void;
  onCreate: () => void;
  onNext: () => void;
}) {
  const footerState = createObjectTypeFooterState({ activeStep, canContinue, canCreateDraft });
  return (
    <footer className="object-wizard-footer">
      <div>
        {footerState.showBack ? (
          <Button disabled={saving} onClick={onBack}>{i18n.t("objectWizard.back")}</Button>
        ) : null}
        {footerState.showCreate ? (
          <Button
            disabled={saving || (activeStep === steps.length - 1 ? !(canCreate || canCreateDraft) : !canCreateDraft)}
            intent="success"
            loading={saving}
            onClick={onCreate}
            title={activeStep === steps.length - 1 ? undefined : i18n.t("objectWizard.createIncompleteDescription")}
          >
            {i18n.t("objectWizard.create")}
          </Button>
        ) : null}
        {footerState.showNext ? (
          <Button disabled={saving} intent="primary" onClick={onNext}>{i18n.t("objectWizard.next")}</Button>
        ) : null}
      </div>
    </footer>
  );
}

export function createObjectTypeFooterState({
  activeStep,
  canContinue,
  canCreateDraft
}: {
  activeStep: number;
  canContinue: boolean;
  canCreateDraft: boolean;
}) {
  const finalStep = activeStep === steps.length - 1;
  return {
    showBack: activeStep > 0,
    showCreate: finalStep || (!canContinue && canCreateDraft),
    showNext: !finalStep && canContinue
  };
}
