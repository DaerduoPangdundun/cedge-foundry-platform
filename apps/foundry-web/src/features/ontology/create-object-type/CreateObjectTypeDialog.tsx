import { Button, Callout, Intent } from "@blueprintjs/core";
import type { OntologyObjectTypeCreationPreviewRequest } from "#shared/ontology";
import { useMemo } from "react";
import { useI18n } from "../../../i18n/context";
import type { CreateObjectTypeDialogProps } from "./CreateObjectTypeModel";
import {
  CreateObjectTypeWizardFooter,
  CreateObjectTypeWizardProgress,
  CreateObjectTypeWizardStepHeader
} from "./CreateObjectTypeDialogLayout";
import { CreateObjectTypeStepContent } from "./CreateObjectTypeStepContent";
import { ObjectTypeBackingDatasetDialog } from "./ObjectTypeBackingDatasetDialog";
import "./CreateObjectTypeDialog.css";
import "../../../styles/vendor/blueprint-deferred-forms.scss";
import { useCreateObjectTypeWizardState } from "./useCreateObjectTypeWizardState";

const creationPreviewEndpoint = "/api/ontology/object-types/creation-preview";

export function CreateObjectTypeDialog({
  actionTypes: _actionTypes,
  dataSources,
  existingObjectTypeIds,
  groups,
  interfaces,
  valueTypes,
  initialState,
  open,
  projectContext,
  projectOptions,
  saving,
  sourceMappings,
  submitterPrincipals,
  onClose,
  onCreate
}: CreateObjectTypeDialogProps) {
  const i18n = useI18n();
  const initialCreationPreviewSeed = useMemo(
    () => ({ name: initialState?.name ?? "" }) satisfies Pick<OntologyObjectTypeCreationPreviewRequest, "name">,
    [initialState?.name]
  );
  const wizard = useCreateObjectTypeWizardState({
    creationPreviewEndpoint,
    dataSources,
    groups,
    existingObjectTypeIds,
    i18n,
    initialState,
    initialCreationPreviewSeed,
    open,
    projectContext,
    projectOptions,
    sourceMappings,
    submitterPrincipals,
    onCreate
  });

  if (!open) return null;

  return (
    <div className="object-wizard-backdrop" role="presentation">
      <section className="object-wizard-dialog" aria-modal="true" role="dialog" aria-label={i18n.t("objectWizard.title")}>
        <header className="object-wizard-header">
          <h2>{i18n.t("objectWizard.title")}</h2>
          <Button aria-label={i18n.t("common.cancel")} disabled={saving} icon="cross" minimal onClick={onClose} />
        </header>
        <div className="object-wizard-body">
          <CreateObjectTypeWizardProgress
            activeStep={wizard.activeStep}
            canNavigateToStep={wizard.canNavigateToStep}
            i18n={i18n}
            stepValidity={wizard.stepValidity}
            onStepSelect={wizard.goToStep}
          />
          <main className="object-wizard-content">
            <CreateObjectTypeWizardStepHeader
              activeStep={wizard.activeStep}
              currentStepIssues={wizard.currentStepIssues}
              i18n={i18n}
            />
            {wizard.creationPreviewError ? (
              <Callout
                className="object-wizard-error"
                icon="warning-sign"
                intent={Intent.WARNING}
              >
                {wizard.creationPreviewError}
              </Callout>
            ) : null}
            <CreateObjectTypeStepContent
              dataSources={dataSources}
              interfaces={interfaces}
              valueTypes={valueTypes}
              sourceMappings={sourceMappings}
              wizard={wizard}
            />
          </main>
        </div>
        <CreateObjectTypeWizardFooter
          activeStep={wizard.activeStep}
          canContinue={wizard.canContinue}
          canCreate={wizard.canCreate}
          canCreateDraft={wizard.canCreateDraft}
          i18n={i18n}
          saving={saving}
          onBack={wizard.goToPreviousStep}
          onCreate={wizard.createFromCurrentStep}
          onNext={wizard.goToNextStep}
        />
        <ObjectTypeBackingDatasetDialog
          backingDatasetLocation={wizard.backingDatasetLocation}
          backingDatasetLocations={wizard.backingDatasetLocations}
          backingDatasetName={wizard.backingDatasetName}
          locationPickerOpen={wizard.locationPickerOpen}
          open={wizard.backingDatasetOpen}
          projectScoped={Boolean(projectContext?.id)}
          onBackingDatasetLocationChange={wizard.setBackingDatasetLocation}
          onBackingDatasetNameChange={wizard.updateBackingDatasetName}
          onClose={() => wizard.setBackingDatasetOpen(false)}
          onLocationPickerOpenChange={wizard.setLocationPickerOpen}
          onSave={wizard.saveBackingDataset}
        />
      </section>
    </div>
  );
}
