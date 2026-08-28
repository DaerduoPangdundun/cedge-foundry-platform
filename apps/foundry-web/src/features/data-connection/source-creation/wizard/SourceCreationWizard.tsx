import { Button, HTMLTable, Icon, InputGroup, Tag } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../../i18n/context";
import type { DataConnectionRegistryResponse } from "../../../../shared/types";
import {
  formatConnectionDate,
  sourceIcon,
  sourceTypeStatusIntent,
  sourceTypeStatusLabel,
  statusTag
} from "../../domain/dataConnectionModel";
import { dataConnectionText } from "../../i18n/dataConnectionI18n";
import {
  defaultSourceSetupCredentialMode,
  defaultConnectionMode,
  externalStackCardModels,
  externalStackSummaryModel,
  homeSetupCardActionModel,
  sourceForSourceType,
  sourceDisplaySystem,
  sourceMoreWayCardModels,
  sourceSetupConnectionFields,
  sourceSetupCredentialFields,
  sourceSetupCredentialOptions,
  protocolSourceTypeCardModels,
  sourceTypeCardModels,
  sourceTypeCssClass,
  sourceTypeIcon,
  sourceTypeSupportsWizardPersistence,
  sourceWizardLocationState,
  sourceWizardStepStateForSteps,
  sourceWizardSteps,
  type ConnectionTypeCardModel,
  type HomeSetupCardId,
  type Source,
  type SourceProjectMode,
  type SourceProjectPickerCategory,
  type SourceProjectPickerItem,
  type SourceSetupCredentialModeId,
  type SourceType,
  type SourceWizardMode,
  type SourceWizardStepId
} from "../domain/sourceCreationModel";


import { ConnectorLogo } from '../catalog/ConnectorLogo';
import { SourceWizardDiagram } from "./SourceWizardDiagram";
import { ConnectionTypeCard } from "../catalog/ConnectionTypeCard";
import { SourceWizardDialogs } from "./SourceWizardDialogs";
import { SourceWizardFooter } from "./SourceWizardFooter";
import { SourceWizardGenericConnectionStep } from "./SourceWizardGenericConnectionStep";
import { SourceWizardNameLocationStep } from "./SourceWizardNameLocationStep";
import { SourceWizardSummaryStep } from "./SourceWizardSummaryStep";
import { SourceWizardToasts } from "./SourceWizardToasts";
import { useSourceCreationWizardController } from "./useSourceCreationWizardController";
import { SourceBlueprintImportDialog } from "../dialogs/SourceBlueprintImportDialog";
export function SourceCreationWizard({
  existingSources,
  projectLocationItems,
  projectId,
  sourceTemplate,
  sourceType,
  source,
  step,
  wizardMode = "create",
  onBack,
  onOpenLiveSource,
  onSavedSource,
  onStepChange
}: {
  existingSources: Source[];
  projectLocationItems: SourceProjectPickerItem[];
  projectId: string | null;
  sourceTemplate?: Source;
  sourceType: SourceType;
  source?: Source;
  step: SourceWizardStepId;
  wizardMode?: SourceWizardMode;
  onBack: () => void;
  onOpenLiveSource: (source: Source, tab?: "overview" | "exploreSource") => void;
  onSavedSource?: (source?: Source) => void;
  onStepChange: (step: SourceWizardStepId) => void;
}) {
  const i18n = useI18n();
  const [sourceBlueprintImportOpen, setSourceBlueprintImportOpen] = useState(false);
  const controller = useSourceCreationWizardController({
    i18n,
    onSavedSource,
    onStepChange,
    projectId,
    projectLocationItems,
    source,
    sourceTemplate,
    sourceType,
    step,
    wizardMode
  });
  if (!sourceTypeSupportsWizardPersistence(sourceType)) {
    throw new Error(`Source type ${sourceType.id} does not expose a wizard persistence contract`);
  }
  const {
    applySourceBlueprint,
    connectionFieldValues,
    connectionMode,
    connectionModes,
    credentialMenuOpen,
    credentialMode,
    credentialValues,
    connectionDetailsReady,
    currentStepIndex,
    draftSavePending,
    draftSavedVisible,
    headingKey,
    isLastStep,
    localizedProjectPath,
    localizedSidebarSourceDisplayName,
    localizedSourceDisplayName,
    localizedSourceTypeName,
    previousStep,
    proceedToNextStep,
    projectItems,
    projectLabel,
    projectLabelKey,
    projectMode,
    projectPath,
    projectPickerOpen,
    projectQuickPickerOpen,
    quickProjectItems,
    selectedProject,
    selectProjectLocation,
    saveWizardDraft,
    setConnectionFieldValues,
    setConnectionMode,
    setCredentialMenuOpen,
    setCredentialMode,
    setCredentialValues,
    setProjectPickerOpen,
    setProjectQuickPickerOpen,
    setSourceName,
    setSourceNameEdited,
    setSourceSaveError,
    setSourceSavedVisible,
    setupSource,
    showSourceTypeSubtitle,
    sourceSavePending,
    sourceSaveError,
    summaryActionSource,
    sourceNameInputRef,
    sourceNameInputValue,
    sourceNameEdited,
    sourceSavedVisible,
    wizardSteps
  } = controller;

  function renderWizardFooter() {
    return (
      <SourceWizardFooter
        currentStepIndex={currentStepIndex}
        connectionDetailsReady={connectionDetailsReady}
        draftSavePending={draftSavePending}
        i18n={i18n}
        isLastStep={isLastStep}
        onOpenLiveSource={onOpenLiveSource}
        onSaveDraft={saveWizardDraft}
        onStepChange={onStepChange}
        previousStep={previousStep}
        proceedToNextStep={proceedToNextStep}
        sourceNameInputValue={sourceNameInputValue}
        sourceSavePending={sourceSavePending}
        step={step}
        summaryActionSource={summaryActionSource}
      />
    );
  }

  function renderStepBody() {
    if (step === "overview") {
      return (
        <>
          <section className="dc-source-wizard-panel dc-source-wizard-hero">
            <div className="dc-source-wizard-hero-icons">
              <ConnectorLogo icon={sourceTypeIcon(sourceType.icon)} iconUrl={sourceType.iconUrl} />
              <Icon icon={source?.status === "ready" ? "tick-circle" : "small-plus"} />
            </div>
            <h3>{i18n.t("dataConnection.creatingNewSource")}</h3>
            <p>{i18n.t("dataConnection.sourceDefinition")}</p>
          </section>
          <section className="dc-source-wizard-panel">
            <header>
              <strong>{i18n.t("dataConnection.whatWeWillDo")}</strong>
            </header>
            <SourceWizardDiagram source={source} sourceType={sourceType} />
            <ol className="dc-source-wizard-list">
              <li>{i18n.t("dataConnection.stepSetupMetadata")}</li>
              <li>{i18n.t("dataConnection.stepGovernedCredentials")}</li>
              <li>{i18n.t("dataConnection.stepPreviewSchema")}</li>
              <li>{i18n.t("dataConnection.stepOpenSourcePage")}</li>
            </ol>
            <p className="dc-source-wizard-note">{i18n.t("dataConnection.sourceDoesNotImportAutomatically")}</p>
          </section>
          <div className="dc-source-wizard-info"><Icon icon="info-sign" /> {i18n.t("dataConnection.previewStepInfo")}</div>
          <section className="dc-source-wizard-help">
            <strong>{i18n.t("dataConnection.ifYouNeedHelp")}</strong>
            <div>
              <article>
                <Icon icon="manual" />
                <span>
                  <strong>{i18n.t("dataConnection.sourceDocumentation")}</strong>
                  <small>{i18n.t("dataConnection.sourceDocumentationDescription")}</small>
                </span>
                <Button icon="share" minimal small text={i18n.t("dataConnection.openDocs")} />
              </article>
              <article>
                <Icon icon="person" />
                <span>
                  <strong>{i18n.t("dataConnection.contactSystemAdmins")}</strong>
                  <small>{i18n.t("dataConnection.contactSystemAdminsDescription")}</small>
                </span>
              </article>
            </div>
          </section>
        </>
      );
    }

    if (step === "nameLocation") {
      return (
        <SourceWizardNameLocationStep
          i18n={i18n}
          projectLabel={projectLabel}
          projectLabelKey={projectLabelKey}
          projectMode={projectMode}
          projectQuickPickerOpen={projectQuickPickerOpen}
          quickProjectItems={quickProjectItems}
          selectProjectLocation={selectProjectLocation}
          selectedProject={selectedProject}
          setProjectPickerOpen={setProjectPickerOpen}
          setProjectQuickPickerOpen={setProjectQuickPickerOpen}
          setSourceName={setSourceName}
          setSourceNameEdited={setSourceNameEdited}
          sourceNameInputRef={sourceNameInputRef}
          sourceNameInputValue={sourceNameInputValue}
          sourceType={sourceType}
        />
      );
    }

    if (step === "connectionDetails") {
      const connectionFields = sourceSetupConnectionFields(sourceType, setupSource);
      const credentialOptions = sourceSetupCredentialOptions(sourceType);
      const selectedCredentialOption = credentialOptions.find((option) => option.id === credentialMode) ?? credentialOptions[0];
      const credentialFields = sourceSetupCredentialFields(sourceType, credentialMode);
      return (
        <SourceWizardGenericConnectionStep
          connectionFields={connectionFields}
          connectionFieldValues={connectionFieldValues}
          connectionMode={connectionMode}
          connectionModes={connectionModes}
          credentialFields={credentialFields}
          credentialMenuOpen={credentialMenuOpen}
          credentialMode={credentialMode}
          credentialOptions={credentialOptions}
          credentialValues={credentialValues}
          i18n={i18n}
          selectedCredentialOption={selectedCredentialOption}
          setConnectionFieldValues={setConnectionFieldValues}
          setConnectionMode={setConnectionMode}
          setCredentialMenuOpen={setCredentialMenuOpen}
          setCredentialMode={setCredentialMode}
          setCredentialValues={setCredentialValues}
        />
      );
    }

    return (
      <SourceWizardSummaryStep
        i18n={i18n}
        onOpenLiveSource={onOpenLiveSource}
        source={summaryActionSource}
      />
    );
  }

  return (
    <>
      <SourceWizardToasts
        draftSavedVisible={draftSavedVisible}
        i18n={i18n}
        setSourceSaveError={setSourceSaveError}
        sourceSaveError={sourceSaveError}
        sourceSavedVisible={sourceSavedVisible}
      />
      <main className={`dc-source-wizard-surface ${sourceTypeCssClass(sourceType)}`}>
        <aside className="dc-source-wizard-sidebar">
          <Button icon="arrow-left" minimal onClick={onBack} text={i18n.t("dataConnection.back")} />
          <div className="dc-source-wizard-title">
            <span className="dc-source-catalog-avatar">
              <ConnectorLogo icon={sourceTypeIcon(sourceType.icon)} iconUrl={sourceType.iconUrl} />
            </span>
            <div>
              <strong>{localizedSidebarSourceDisplayName}</strong>
              {showSourceTypeSubtitle ? <span>{localizedSourceTypeName}</span> : null}
            </div>
          </div>
          <nav aria-label={i18n.t("dataConnection.sourceCreationSteps", { type: localizedSourceTypeName })}>
            {wizardSteps.map((candidate, index) => (
              <button className={candidate.id === step ? "active" : ""} key={candidate.id} onClick={() => onStepChange(candidate.id)} type="button">
                <span>{index + 1}</span>
                <strong>{i18n.t(candidate.labelKey)}</strong>
              </button>
            ))}
          </nav>
        </aside>
        <section className="dc-source-wizard-main">
          <div className="dc-source-wizard-topline">
            <h1>{i18n.t(headingKey)}</h1>
            <Button
              icon="import"
              disabled={!projectId || Boolean(source)}
              onClick={() => setSourceBlueprintImportOpen(true)}
              text={i18n.t("dataConnection.import.action")}
            />
          </div>
          <div className="dc-source-wizard-content">
            {renderStepBody()}
          </div>
          {renderWizardFooter()}
        </section>
      </main>
      <SourceWizardDialogs
        projectItems={projectItems}
        projectPickerOpen={projectPickerOpen}
        selectedProject={selectedProject}
        selectProjectLocation={selectProjectLocation}
        setProjectPickerOpen={setProjectPickerOpen}
      />
      {sourceBlueprintImportOpen && projectId ? (
        <SourceBlueprintImportDialog
          existingSources={existingSources}
          projectId={projectId}
          sourceType={sourceType}
          onApply={applySourceBlueprint}
          onClose={() => setSourceBlueprintImportOpen(false)}
        />
      ) : null}
    </>
  );
}

