import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { I18nApi } from "../../../../i18n";
import { dataConnectionText } from "../../i18n/dataConnectionI18n";
import {
  createDataConnectionSource,
  rotateDataConnectionSourceCredential
} from "../../shared/services/dataConnectionClient";
import {
  defaultConnectionMode,
  defaultSourceSetupCredentialMode,
  sourceProjectPickerRuntimeItems,
  sourceSetupConnectionFields,
  sourceSetupCredentialFields,
  sourceSetupEgressPolicySuggestion,
  sourceWizardPersistedActionSource,
  sourceWizardSetupSource,
  sourceWizardShouldRestoreProjectDraft,
  sourceWizardConnectionDetailsReady,
  sourceWizardLocationState,
  sourceWizardStepStateForSteps,
  sourceWizardSteps,
  type Source,
  type SourceProjectMode,
  type SourceProjectPickerItem,
  type SourceSetupCredentialModeId,
  type SourceType,
  type SourceWizardMode,
  type SourceWizardStepId
} from "../domain/sourceCreationModel";
import { sourceWizardSuggestedName } from "../domain/sourceWizardModel";
import type { SourceBlueprintImportPreview } from "../dialogs/sourceBlueprintImport";
import {
  sourceFromCreatedSource,
  sourceCredentialValuesFromWizard,
  sourceRequestFromWizard
} from "../domain/sourceWizardPersistentSource";
import {
  createSourceWizardDraftSnapshot,
  sourceWizardDraftSelectedProject,
  sourceWizardDraftStorageKey,
} from "../domain/sourceWizardDraftPersistence";
import {
  clearSourceWizardProjectDraft,
  readSourceWizardProjectDraft,
  writeSourceWizardProjectDraft
} from "../domain/sourceWizardProjectDraftResource";

export function useSourceCreationWizardController({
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
}: {
  i18n: I18nApi;
  onSavedSource?: (source?: Source) => void;
  onStepChange: (step: SourceWizardStepId) => void;
  projectId: string | null;
  projectLocationItems: SourceProjectPickerItem[];
  source?: Source;
  sourceTemplate?: Source;
  sourceType: SourceType;
  step: SourceWizardStepId;
  wizardMode: SourceWizardMode;
}) {
  const setupSource = sourceWizardSetupSource({ mode: wizardMode, source, sourceTemplate });
  const [connectionMode, setConnectionMode] = useState(() => defaultConnectionMode(sourceType, source));
  const [credentialMode, setCredentialMode] = useState<SourceSetupCredentialModeId>(() => defaultSourceSetupCredentialMode(sourceType));
  const [credentialMenuOpen, setCredentialMenuOpen] = useState(false);
  const [connectionFieldValues, setConnectionFieldValues] = useState<Record<string, string>>({});
  const [credentialValues, setCredentialValues] = useState<Record<string, string>>({});
  const [savedWizardSource, setSavedWizardSource] = useState<Source | undefined>(undefined);
  const [sourceSavePending, setSourceSavePending] = useState(false);
  const [sourceSaveError, setSourceSaveError] = useState("");
  const [sourceSavedVisible, setSourceSavedVisible] = useState(false);
  const [draftSavePending, setDraftSavePending] = useState(false);
  const [draftSavedVisible, setDraftSavedVisible] = useState(false);
  const [sourceName, setSourceName] = useState(() => source?.name ?? "");
  const [sourceNameEdited, setSourceNameEdited] = useState(() => Boolean(source?.name?.trim()));
  const sourceNameInputRef = useRef<HTMLInputElement | null>(null);
  const sourceIdentityRef = useRef(`source-${window.crypto.randomUUID()}`);
  const restoredDraftKeyRef = useRef<string | null>(null);
  const [projectMode, setProjectMode] = useState<SourceProjectMode>("existing");

  const sourceSaveFailureMessage = useCallback((error: unknown): string => {
    const message = error instanceof Error ? error.message.trim() : "";
    return message ? `${i18n.t("dataConnection.sourceSaveFailed")}: ${message}` : i18n.t("dataConnection.sourceSaveFailed");
  }, [i18n]);
  const sourceCredentialSaveFailureMessage = useCallback((error: unknown): string => {
    const message = error instanceof Error ? error.message.trim() : "";
    const summary = i18n.t("dataConnection.sourceCredentialSaveFailedAfterSourceSaved");
    return message ? `${summary}: ${message}` : summary;
  }, [i18n]);
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [projectQuickPickerOpen, setProjectQuickPickerOpen] = useState(false);
  const projectItems = sourceProjectPickerRuntimeItems(projectLocationItems);
  const defaultProject = projectItems.find((project) => project.type === "folder" && project.name.toLowerCase() === "raw")
    ?? projectItems[0]
    ?? sourceProjectPickerRuntimeItems([])[0] as SourceProjectPickerItem;
  const [selectedProject, setSelectedProject] = useState<SourceProjectPickerItem>(() => defaultProject);
  const draftStorageKey = useMemo(() => sourceWizardDraftStorageKey({ projectId, sourceTypeId: sourceType.id }), [projectId, sourceType.id]);
  const wizardSteps = sourceWizardSteps;
  const { currentStepIndex, heading, headingKey, isLastStep, nextStep, previousStep } = sourceWizardStepStateForSteps(step, wizardSteps);
  const localizedSourceTypeName = dataConnectionText(i18n, sourceType.name);
  const suggestedSourceName = useMemo(() => sourceWizardSuggestedName(sourceType.id, localizedSourceTypeName), [localizedSourceTypeName, sourceType.id]);
  const sourceNameInputValue = sourceNameEdited ? sourceName : suggestedSourceName;
  const { sourceDisplayName, projectLabel, projectLabelKey, projectPath } = sourceWizardLocationState({
    sourceName,
    sourceTypeName: localizedSourceTypeName,
    source,
    projectMode,
    selectedProject
  });
  const localizedSourceDisplayName = dataConnectionText(i18n, sourceDisplayName);
  const hasCommittedSourceName = Boolean(sourceName.trim() || source?.name?.trim());
  const localizedSidebarSourceDisplayName = hasCommittedSourceName ? localizedSourceDisplayName : i18n.t("dataConnection.untitled");
  const showSourceTypeSubtitle = localizedSourceTypeName.trim() !== localizedSidebarSourceDisplayName.trim();
  const localizedProjectPath = sourceDisplayName ? projectPath.split(sourceDisplayName).join(localizedSourceDisplayName) : projectPath;
  const connectionFields = useMemo(
    () => sourceSetupConnectionFields(sourceType, setupSource),
    [setupSource, sourceType]
  );
  const credentialFields = useMemo(
    () => sourceSetupCredentialFields(sourceType, credentialMode),
    [credentialMode, sourceType]
  );
  const connectionDetailsReady = sourceWizardConnectionDetailsReady({
    connectionFields,
    connectionFieldValues,
    credentialAlreadyConfigured: Boolean(setupSource?.credentialRef),
    credentialFields,
    credentialValues
  });
  const quickProjectItems = useMemo(() => {
    const recentProjects = projectItems.filter((project) => project.categories.includes("recent"));
    const rankedProjects = [selectedProject, ...(recentProjects.length ? recentProjects : projectItems)];
    const seen = new Set<string>();
    return rankedProjects
      .filter((project) => {
        const key = project.path || project.id;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 5);
  }, [projectItems, selectedProject]);

  useEffect(() => {
    setSelectedProject((current) => projectItems.some((project) => project.id === current.id) ? current : defaultProject);
  }, [defaultProject, projectItems]);

  useEffect(() => {
    setSourceName(source?.name ?? "");
    setSourceNameEdited(Boolean(source?.name?.trim()));
  }, [source?.name, sourceType.id]);

  useEffect(() => {
    if (step !== "nameLocation") return undefined;
    const focusTimer = window.setTimeout(() => {
      sourceNameInputRef.current?.focus();
      sourceNameInputRef.current?.select();
    }, 0);
    return () => window.clearTimeout(focusTimer);
  }, [step, sourceType.id]);

  useEffect(() => {
    if (!sourceSavedVisible) return undefined;
    const hideTimer = window.setTimeout(() => setSourceSavedVisible(false), 3200);
    return () => window.clearTimeout(hideTimer);
  }, [sourceSavedVisible]);

  useEffect(() => {
    if (!draftSavedVisible) return undefined;
    const hideTimer = window.setTimeout(() => setDraftSavedVisible(false), 3200);
    return () => window.clearTimeout(hideTimer);
  }, [draftSavedVisible]);

  useEffect(() => {
    if (step !== "nameLocation") setProjectQuickPickerOpen(false);
  }, [step]);

  useEffect(() => {
    sourceIdentityRef.current = `source-${window.crypto.randomUUID()}`;
    restoredDraftKeyRef.current = null;
    setConnectionMode(defaultConnectionMode(sourceType, source));
    setCredentialMode(defaultSourceSetupCredentialMode(sourceType));
    setCredentialMenuOpen(false);
    setConnectionFieldValues({});
    setCredentialValues({});
  }, [source, sourceType]);

  useEffect(() => {
    setCredentialValues({});
  }, [credentialMode]);

  useEffect(() => {
    setConnectionFieldValues({});
    setSavedWizardSource(undefined);
  }, [source?.id, sourceTemplate?.id, sourceType.id]);

  const restoreWizardDraft = useCallback((draft: Awaited<ReturnType<typeof readSourceWizardProjectDraft>>) => {
    if (!draft || draft.sourceTypeId !== sourceType.id) return;

    restoredDraftKeyRef.current = draftStorageKey;

    const draftProject = sourceWizardDraftSelectedProject(draft, projectItems);
    if (!draftProject) {
      setSourceSaveError(`Saved source draft location is unavailable: ${draft.selectedProjectId}`);
      return;
    }
    setSelectedProject(draftProject);
    setProjectMode(draft.projectMode);
    setCredentialMode(draft.credentialMode);
    setConnectionFieldValues(draft.connectionFieldValues);
    setSourceName(draft.sourceName);
    setSourceNameEdited(draft.sourceNameEdited);
    if (wizardSteps.some((candidate) => candidate.id === draft.step)) {
      onStepChange(draft.step);
    }
  }, [
    defaultProject,
    draftStorageKey,
    onStepChange,
    projectItems,
    sourceType.id,
    wizardSteps
  ]);

  useEffect(() => {
    if (!sourceWizardShouldRestoreProjectDraft(wizardMode) || source || restoredDraftKeyRef.current === draftStorageKey) return undefined;
    let cancelled = false;
    restoredDraftKeyRef.current = draftStorageKey;

    async function restoreDraft() {
      if (!projectId) return;
      const projectDraft = await readSourceWizardProjectDraft({ projectId, sourceTypeId: sourceType.id });
      if (cancelled) return;
      restoreWizardDraft(projectDraft);
    }

    void restoreDraft().catch((error) => setSourceSaveError(sourceSaveFailureMessage(error)));
    return () => {
      cancelled = true;
    };
  }, [
    draftStorageKey,
    projectId,
    restoreWizardDraft,
    source,
    sourceType.id,
    wizardMode
  ]);

  const proceedToNextStep = useCallback(async () => {
    if (step === "nameLocation" && !sourceNameEdited) {
      setSourceName(suggestedSourceName);
      setSourceNameEdited(true);
    }
    if (step === "connectionDetails") {
      setSourceSaveError("");
      if (!projectId) {
        setSourceSaveError(i18n.t("dataConnection.authoritativeSourceRequired" as never));
        return;
      }
      const sourceRequest = sourceRequestFromWizard({
        connectionFields,
        connectionFieldValues,
        connectionMode,
        credentialMode,
        egressPolicyId: sourceSetupEgressPolicySuggestion(sourceType, setupSource).id,
        localizedSourceDisplayName,
        selectedProject,
        sourceId: sourceIdentityRef.current,
        sourceTypeId: sourceType.id
      });
      const credentialValuesToSave = sourceCredentialValuesFromWizard({
        credentialFields,
        credentialValues
      });
      setSourceSavePending(true);
      let persistedSource: Source | undefined;
      try {
        const saved = await createDataConnectionSource({
          projectId,
          source: sourceRequest
        });
        await clearSourceWizardProjectDraft({ projectId, sourceTypeId: sourceType.id }).catch(() => undefined);
        const nextSavedSource = sourceFromCreatedSource({
          response: saved
        });
        persistedSource = nextSavedSource;
        setSavedWizardSource(nextSavedSource);
        if (credentialValuesToSave) {
          try {
            await rotateDataConnectionSourceCredential({
              projectId,
              sourceId: nextSavedSource.id,
              values: credentialValuesToSave,
              label: `${nextSavedSource.name} source credential`
            });
          } catch (error) {
            setSourceSaveError(sourceCredentialSaveFailureMessage(error));
            return;
          }
        }
        setCredentialValues({});
        onSavedSource?.(nextSavedSource);
      } catch (error) {
        if (!persistedSource) setSavedWizardSource(undefined);
        setSourceSaveError(sourceSaveFailureMessage(error));
        return;
      } finally {
        setSourceSavePending(false);
      }
      setSourceSavedVisible(true);
    }
    onStepChange(nextStep.id);
  }, [
    connectionFieldValues,
    connectionFields,
    connectionMode,
    credentialFields,
    credentialMode,
    credentialValues,
    i18n,
    localizedSourceDisplayName,
    nextStep.id,
    onSavedSource,
    onStepChange,
    projectId,
    selectedProject,
    sourceSaveFailureMessage,
    sourceCredentialSaveFailureMessage,
    sourceNameEdited,
    sourceType,
    setupSource,
    step,
    suggestedSourceName
  ]);

  const selectProjectLocation = useCallback((project: SourceProjectPickerItem) => {
    setSelectedProject(project);
    setProjectMode("existing");
    setProjectQuickPickerOpen(false);
  }, []);

  const applySourceBlueprint = useCallback((preview: SourceBlueprintImportPreview) => {
    if (preview.sourceTypeId !== sourceType.id) {
      setSourceSaveError(`Source blueprint requires ${preview.sourceTypeId}, not ${sourceType.id}.`);
      return;
    }
    sourceIdentityRef.current = preview.sourceId;
    setSourceName(preview.sourceName);
    setSourceNameEdited(true);
    setConnectionMode(preview.connectionMode);
    setCredentialMode(preview.credentialMode);
    setCredentialValues({});
    setConnectionFieldValues(preview.connectionFieldValues);
    setSavedWizardSource(undefined);
    setSourceSaveError("");
    onStepChange("connectionDetails");
  }, [onStepChange, sourceType.id]);

  const saveWizardDraft = useCallback(async () => {
    const draft = createSourceWizardDraftSnapshot({
      connectionFieldValues,
      credentialMode,
      projectId,
      projectMode,
      selectedProjectId: selectedProject.id,
      sourceName: sourceNameInputValue,
      sourceNameEdited: true,
      sourceTypeId: sourceType.id,
      step
    });
    setDraftSavePending(true);
    setSourceSaveError("");
    try {
      if (!projectId) throw new Error("Project scope is required to save a source draft");
      await writeSourceWizardProjectDraft({
        draft,
        projectId,
        sourceName: sourceNameInputValue,
        sourceTypeId: sourceType.id
      });
      setSourceName(sourceNameInputValue);
      setSourceNameEdited(true);
      setDraftSavedVisible(true);
    } catch (error) {
      setSourceSaveError(sourceSaveFailureMessage(error));
    } finally {
      setDraftSavePending(false);
    }
  }, [
    connectionFieldValues,
    credentialMode,
    draftStorageKey,
    projectId,
    projectMode,
    selectedProject.id,
    sourceNameInputValue,
    sourceType.id,
    step
  ]);

  const summaryActionSource = sourceWizardPersistedActionSource({ savedSource: savedWizardSource, source });

  return {
    applySourceBlueprint,
    connectionFieldValues,
    connectionMode,
    connectionModes: sourceType.configuration?.connectionModes ?? [],
    credentialMenuOpen,
    credentialMode,
    credentialValues,
    connectionDetailsReady,
    currentStepIndex,
    draftSavePending,
    draftSavedVisible,
    heading,
    headingKey,
    isLastStep,
    localizedProjectPath,
    localizedSidebarSourceDisplayName,
    localizedSourceDisplayName,
    localizedSourceTypeName,
    nextStep,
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
    setProjectMode,
    setProjectPickerOpen,
    setProjectQuickPickerOpen,
    setSelectedProject,
    setSourceName,
    setSourceNameEdited,
    setDraftSavedVisible,
    setSourceSaveError,
    setSourceSavedVisible,
    setupSource,
    showSourceTypeSubtitle,
    sourceSavePending,
    sourceSaveError,
    summaryActionSource,
    sourceDisplayName,
    sourceName,
    sourceNameEdited,
    sourceNameInputRef,
    sourceNameInputValue,
    sourceSavedVisible,
    suggestedSourceName,
    wizardSteps
  };
}

export type SourceCreationWizardController = ReturnType<typeof useSourceCreationWizardController>;
