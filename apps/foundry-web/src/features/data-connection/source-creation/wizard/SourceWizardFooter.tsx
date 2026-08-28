import { Button } from "@blueprintjs/core";
import type { I18nApi, MessageKey } from "../../../../i18n";
import type {
  Source,
  SourceWizardStep,
  SourceWizardStepId
} from "../domain/sourceCreationModel";

export function SourceWizardFooter({
  currentStepIndex,
  connectionDetailsReady,
  draftSavePending,
  i18n,
  isLastStep,
  onOpenLiveSource,
  onSaveDraft,
  onStepChange,
  previousStep,
  proceedToNextStep,
  sourceNameInputValue,
  sourceSavePending,
  step,
  summaryActionSource
}: {
  currentStepIndex: number;
  connectionDetailsReady: boolean;
  draftSavePending: boolean;
  i18n: I18nApi;
  isLastStep: boolean;
  onOpenLiveSource: (source: Source, tab?: "overview" | "exploreSource") => void;
  onSaveDraft: () => void;
  onStepChange: (step: SourceWizardStepId) => void;
  previousStep: SourceWizardStep;
  proceedToNextStep: () => void;
  sourceNameInputValue: string;
  sourceSavePending: boolean;
  step: SourceWizardStepId;
  summaryActionSource?: Source;
}) {
  const nextActionLabelKey: MessageKey = step === "connectionDetails"
    ? "dataConnection.saveAndContinue"
    : step === "summary"
        ? "dataConnection.finish"
        : "dataConnection.continue";
  const nextActionDisabled = sourceSavePending
    || isLastStep
    || (step === "nameLocation" && sourceNameInputValue.trim().length === 0)
    || (step === "connectionDetails" && !connectionDetailsReady);
  const saveDraftButton = (
    <Button
      disabled={draftSavePending || sourceSavePending}
      icon="floppy-disk"
      loading={draftSavePending}
      minimal
      onClick={onSaveDraft}
      text={i18n.t("dataConnection.saveDraft")}
    />
  );

  return (
    <div className="dc-source-wizard-footer">
      <Button disabled={currentStepIndex <= 0} onClick={() => onStepChange(previousStep.id)} text={i18n.t("dataConnection.back")} />
      <div className="dc-source-wizard-footer-actions">
        {step === "summary" ? (
          <>
            {saveDraftButton}
            <Button
              disabled={!summaryActionSource}
              intent="primary"
              onClick={() => {
                if (summaryActionSource) onOpenLiveSource(summaryActionSource, "exploreSource");
              }}
              rightIcon="arrow-right"
              text={i18n.t("dataConnection.explore")}
            />
          </>
        ) : (
          <div className="dc-source-wizard-next-action">
            {saveDraftButton}
            <Button
              disabled={nextActionDisabled}
              intent="primary"
              onClick={proceedToNextStep}
              loading={sourceSavePending}
              text={i18n.t(nextActionLabelKey)}
            />
          </div>
        )}
      </div>
    </div>
  );
}
