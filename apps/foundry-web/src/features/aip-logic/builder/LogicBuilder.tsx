import { Button, Icon, Intent } from "@blueprintjs/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { apiDelete, apiGet, apiPatch, apiPost } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";
import type {
  LogicDraftDeleteResponse,
  LogicDraftRecord,
  LogicDraftsResponse,
  LogicDraftStatus,
  LogicActionBlockPlacement,
  LogicBlockDefinition,
  LogicEvalRunRecord,
  LogicEvalSuiteDefinition,
  LogicFunctionDefinition,
  LogicParameterDefinition,
  LogicFunctionRunRecord,
  OntologyRegistryResponse,
  OntologyActionTypeCreateRequest,
  ActionType,
  ProjectLogicDraftResponse,
  ProjectLogicDraftRouteRequest
} from "../../../shared/types";
import { logicDisplayText } from "../shared/logic-format";
import {
  ConfiguredBuilderCanvas,
  InitialBuilderCanvas,
  LogicBuilderCanvasQuickControls,
  SemanticSearchBuilderCanvas,
  UseLlmBuilderCanvas
} from "./canvas/LogicBuilderCanvas";
import type { LogicBuilderAddBlockKind } from "./canvas/control-flow/control-flow-shared";
import { DraftDebuggerPanel, LogicBuilderBottomPanel } from "./debugger/LogicDebuggerPanels";
import { validateLogicDraft } from "./draft-validation";
import { parseRunInput } from "./logic-run-utils";
import type { LogicRunOptions } from "./logic-run-utils";
import { ConfiguredRunPanel } from "./run-panel/ConfiguredRunPanel";
import { InitialPreviewRunPanel } from "./run-panel/InitialPreviewRunPanel";
import {
  PublishConfigurationPanel,
  isLowerCamelCase,
  type LogicPublishConfiguration
} from "./publish/PublishConfigurationPanel";
import type { LogicUsagePublication } from "./usage/LogicUsagePanel";
import { BuilderSideRail, type BuilderSideRailItem } from "./shared/BuilderSideRail";
import type { LogicInputPatch } from "./canvas/shared/InputInterfaceCard";
import {
  draftBuilderConfigFromRecord,
  draftRunInputDraftsFromDefinition,
  draftSnapshotFromRecord,
  normalizeLogicBuilderDraftRecord
} from "./draft-state";
import type { LogicDraftBuilderConfig } from "./logic-models";
import {
  definitionWithPublishConfiguration,
  inferredPublicationObjectTypeIds,
  ontologySpaceIdFromRegistry,
  plainLogicText,
  publishConfigurationFromDefinition,
  publishSuccessStateFromDraft,
  usagePublicationFromDefinition,
  usagePublicationFromDraft,
  type PublishSuccessState
} from "./LogicBuilderPublicationModel";
import {
  useLogicBuilderProductContext,
  type LogicBuilderDeleteTarget,
  type LogicTopMenu
} from "./LogicBuilderProductContext";
import { normalizeConditionActionBranchPlacements } from "./action-block-model";
import { LogicBuilderPublishSuccessSurface, LogicBuilderUsageSurface, LogicBuilderVersionHistorySurface } from "./LogicBuilderSecondarySurfaces";
import { LogicBuilderPublishSuccessToast } from "./LogicBuilderPublishSuccessToast";

export type { LogicDraftBuilderConfig } from "./logic-models";
type DraftSaveOptions = {
  inputDrafts?: Record<string, string>;
  lastPreviewRunId?: string;
};
export function LogicBuilder({
  definition,
  draftConfig,
  draftLoadRevision,
  initial,
  loadedDraft,
  semanticSearch,
  useLlm,
  ontology,
  running,
  runningEvalSuiteId,
  evalSuites,
  actionTypes,
  canPasteBlock,
  functionDefinitions = [],
  modelOptions,
  projectId,
  projectName,
  onRun,
  onRunConfigured,
  executionHistory,
  onRunEvalSuite,
  onAddSemanticSearch,
  onAddUseLlm,
  onAddControlFlowBlock,
  onAddFunction,
  onAddAction,
  onAddInput,
  onCopyBlock,
  onDraftConfigChange,
  onDraftDefinitionChange,
  onLoadDraft,
  onCreateActionType,
  onOpenAipControl,
  onOpenWorkflowLineage,
  onUpdateBlockLabel,
  onUpdateBlockCondition,
  onUpdateBlockConfiguration = () => undefined,
  onUpdateBlockInputRefs,
  onUpdateBlockLoopConfiguration,
  onUpdateActionInputBinding,
  onRemoveInput,
  onReorderInput,
  onDraftPublished,
  onDraftDeleted,
  onDraftSaved,
  onUpdateInput,
  onProjectHome,
  onPasteBlock
}: {
  definition: LogicFunctionDefinition;
  draftConfig: LogicDraftBuilderConfig;
  draftLoadRevision: number;
  initial: boolean;
  loadedDraft: LogicDraftRecord | null;
  semanticSearch: boolean;
  useLlm: boolean;
  ontology: OntologyRegistryResponse | null;
  running: boolean;
  runningEvalSuiteId: string | null;
  evalSuites: LogicEvalSuiteDefinition[];
  actionTypes: ActionType[];
  canPasteBlock: boolean;
  functionDefinitions?: LogicFunctionDefinition[];
  modelOptions: string[];
  projectId: string | null;
  projectName: string;
  onRun: (options?: LogicRunOptions) => Promise<LogicFunctionRunRecord | null>;
  onRunConfigured?: (options?: LogicRunOptions) => Promise<LogicFunctionRunRecord | null>;
  executionHistory?: { functionId: string | null; runs: LogicFunctionRunRecord[]; evalRuns: LogicEvalRunRecord[]; loadingRuns: boolean; loadingEvalRuns: boolean };
  onRunEvalSuite: (suite: LogicEvalSuiteDefinition) => Promise<LogicEvalRunRecord | null>;
  onAddSemanticSearch: () => void;
  onAddUseLlm: () => void;
  onAddControlFlowBlock: (kind: LogicBuilderAddBlockKind) => void;
  onAddFunction?: (definition: LogicFunctionDefinition) => void;
  onAddAction: (action: ActionType, placement?: LogicActionBlockPlacement) => void;
  onAddInput: () => void;
  onCopyBlock: (blockId: string) => void;
  onDraftConfigChange: (patch: Partial<LogicDraftBuilderConfig>) => void;
  onDraftDefinitionChange?: (definition: LogicFunctionDefinition) => void;
  onLoadDraft: (draft: LogicDraftRecord) => void;
  onCreateActionType: (request: OntologyActionTypeCreateRequest) => void;
  onOpenAipControl: () => void;
  onOpenWorkflowLineage?: () => void;
  onUpdateBlockLabel: (blockId: string, label: string) => void;
  onUpdateBlockCondition: (blockId: string, condition: string) => void;
  onUpdateBlockConfiguration?: (
    blockId: string,
    blockPatch: Partial<LogicBlockDefinition>,
    outputPatch?: Partial<LogicParameterDefinition>
  ) => void;
  onUpdateBlockInputRefs: (blockId: string, inputRefs: string[]) => void;
  onUpdateBlockLoopConfiguration: (blockId: string, patch: Partial<NonNullable<LogicBlockDefinition["loop"]>>) => void;
  onUpdateActionInputBinding: (blockId: string, parameterId: string, valueRef: string) => void;
  onRemoveInput: (index: number) => void;
  onReorderInput: (fromIndex: number, toIndex: number) => void;
  onDraftPublished?: (draft: LogicDraftRecord) => void | Promise<void>;
  onDraftDeleted?: (draft: LogicDraftRecord, deletedCurrent: boolean) => void;
  onDraftSaved?: (draft: LogicDraftRecord) => void;
  onUpdateInput: (index: number, patch: LogicInputPatch) => void;
  onProjectHome: () => void;
  onPasteBlock: (placement?: LogicActionBlockPlacement) => void;
}) {
  const i18n = useI18n();
  const [debuggerOpen, setDebuggerOpen] = useState(false);
  const [debuggerCollapsed, setDebuggerCollapsed] = useState(false);
  const [draftPreviewRun, setDraftPreviewRun] = useState<LogicFunctionRunRecord | null>(null);
  const [draftPreviewRunCount, setDraftPreviewRunCount] = useState(0);
  const [draftPreviewLoading, setDraftPreviewLoading] = useState(false);
  const [draftSaveLoading, setDraftSaveLoading] = useState(false);
  const [draftPublishLoading, setDraftPublishLoading] = useState(false);
  const [activeTopMenu, setActiveTopMenu] = useState<LogicTopMenu | null>(null);
  const [draftMenuOpen, setDraftMenuOpen] = useState(false);
  const [draftMenuLoading, setDraftMenuLoading] = useState(false);
  const [draftMenuError, setDraftMenuError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<LogicDraftRecord[]>([]);
  const [deleteDraftTarget, setDeleteDraftTarget] = useState<LogicBuilderDeleteTarget | null>(null);
  const [draftDeleteLoading, setDraftDeleteLoading] = useState(false);
  const [backendDraftId, setBackendDraftId] = useState<string | null>(() => loadedDraft?.draftId ?? null);
  const [savedAt, setSavedAt] = useState<string | null>(() => loadedDraft?.updatedAt ?? null);
  const [titleEditing, setTitleEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const titleCommitInFlightRef = useRef(false);
  const titleEditCancelledRef = useRef(false);
  const previousInputTypesRef = useRef<Record<string, string>>({});
  const loadedDraftHydrationKeyRef = useRef<string | null>(null);
  const [saveFlash, setSaveFlash] = useState(false);
  const [publishMessage, setPublishMessage] = useState<{ text: string; intent: Intent } | null>(null);
  const [draftInputDrafts, setDraftInputDrafts] = useState<Record<string, string>>(() =>
    draftRunInputDraftsFromDefinition(
      definition,
      loadedDraft
        ? draftSnapshotFromRecord(
            loadedDraft,
            draftBuilderConfigFromRecord(loadedDraft.config, draftConfig, modelOptions)
          )
        : null
    )
  );
  const [draftInputError, setDraftInputError] = useState<string | null>(null);
  const useLlmBlock = definition.blocks.find((block) => block.kind === "use_llm" || block.id === "use-llm") ?? null;
  const useLlmBlockLabel = useLlmBlock ? logicDisplayText(useLlmBlock.label, i18n) : i18n.t("logic.useLlm");
  const semanticSearchBlock = definition.blocks.find((block) => block.id === "semantic-search") ?? null;
  const semanticSearchOutputLabel = semanticSearchBlock ? logicDisplayText(semanticSearchBlock.label, i18n, i18n.t("logic.semanticSearch")) : i18n.t("logic.semanticSearch");
  const definitionTitle = logicDisplayText(definition.title, i18n, definition.id);
  const definitionDescription = logicDisplayText(definition.description, i18n, "");
  const defaultOntologySpaceId = ontologySpaceIdFromRegistry(ontology);
  const [publishConfigOpen, setPublishConfigOpen] = useState(false);
  const [publishAttempted, setPublishAttempted] = useState(false);
  const [activeRailItem, setActiveRailItem] = useState<BuilderSideRailItem | null>(null);
  const [publishSuccess, setPublishSuccess] = useState<PublishSuccessState | null>(null);
  const [publishConfig, setPublishConfig] = useState<LogicPublishConfiguration>(() =>
    publishConfigurationFromDefinition(definition, definitionTitle, definitionDescription, defaultOntologySpaceId, actionTypes)
  );
  const inputSignature = useMemo(
    () => definition.inputs.map((item) => `${item.id}:${item.type}:${item.required}`).join("|"),
    [definition.inputs]
  );
  const usagePublication =
    usagePublicationFromDraft(loadedDraft) ?? usagePublicationFromDefinition(definition, definitionTitle);
  const previewMode = !usagePublication;
  const showingUsagePanel = activeRailItem === "usage" && !publishConfigOpen;
  const showingVersionsPanel = activeRailItem === "versions" && !publishConfigOpen;
  const canRenameTitle = previewMode;
  const validationProblems = useMemo(
    () => previewMode ? validateLogicDraft(definition, draftConfig, draftInputDrafts, i18n) : [],
    [definition, draftConfig, draftInputDrafts, i18n, previewMode]
  );
  const structuralValidationProblems = useMemo(
    () => previewMode ? validateLogicDraft(definition, draftConfig, draftInputDrafts, i18n, { validateInputDrafts: false }) : [],
    [definition, draftConfig, draftInputDrafts, i18n, previewMode]
  );
  const publishBlockingErrors = structuralValidationProblems.filter((problem) => problem.severity === "error").length;
  const draftPreviewRan = Boolean(draftPreviewRun);
  const draftRunAvailable = useLlm && debuggerOpen && draftPreviewRan;
  const draftRunOpen = draftRunAvailable && !debuggerCollapsed;
  const debuggerExpanded = draftRunAvailable && !debuggerCollapsed;
  const debuggerTabEnabled = draftRunAvailable || (useLlm && !draftPreviewLoading);
  useEffect(() => {
    if (!titleEditing) setTitleDraft(definitionTitle);
  }, [definitionTitle, titleEditing]);
  useEffect(() => {
    if (publishConfigOpen) return;
    setPublishConfig(publishConfigurationFromDefinition(definition, definitionTitle, definitionDescription, defaultOntologySpaceId, actionTypes));
  }, [actionTypes, definition, definitionDescription, definitionTitle, defaultOntologySpaceId, publishConfigOpen]);
  useEffect(() => {
    if (!titleEditing) return;
    titleInputRef.current?.focus();
    titleInputRef.current?.select();
  }, [titleEditing]);
  useEffect(() => {
    setDebuggerOpen(false);
    setDebuggerCollapsed(false);
    setDraftPreviewRun(null);
    setDraftPreviewRunCount(0);
    setDraftInputDrafts(draftRunInputDraftsFromDefinition(definition));
    setDraftInputError(null);
    setActiveRailItem(null);
  }, [initial, semanticSearch, useLlm]);

  useEffect(() => {
    setDraftInputDrafts((current) => {
      const defaults = draftRunInputDraftsFromDefinition(definition);
      const previousInputTypes = previousInputTypesRef.current;
      const next = Object.fromEntries(definition.inputs.map((item) => [
        item.id,
        previousInputTypes[item.id] && previousInputTypes[item.id] !== item.type
          ? defaults[item.id] ?? ""
          : current[item.id] ?? defaults[item.id] ?? ""
      ]));
      const currentKeys = Object.keys(current);
      const nextKeys = Object.keys(next);
      const changed = currentKeys.length !== nextKeys.length || nextKeys.some((key) => current[key] !== next[key]);
      return changed ? next : current;
    });
    previousInputTypesRef.current = Object.fromEntries(definition.inputs.map((item) => [item.id, item.type]));
    setDraftInputError(null);
    setDraftPreviewRun(null);
    setActiveRailItem((current) => current === "usage" ? null : current);
    setDebuggerOpen(false);
    setDebuggerCollapsed(false);
  }, [definition.id, inputSignature]);

  useEffect(() => {
    if (!loadedDraft) return;
    const loadedConfig = draftBuilderConfigFromRecord(loadedDraft.config, draftConfig, modelOptions);
    const snapshot = draftSnapshotFromRecord(loadedDraft, loadedConfig);
    const hydrationKey = `${draftLoadRevision}:${loadedDraft.draftId}:${definition.id}`;
    setBackendDraftId(loadedDraft.draftId);
    setSavedAt(loadedDraft.updatedAt);
    setSaveFlash(false);
    setPublishMessage(
      loadedDraft.status === "publish_ready"
        ? { text: i18n.t("logic.publishReadyTag"), intent: Intent.SUCCESS }
        : null
    );
    if (loadedDraftHydrationKeyRef.current === hydrationKey) return;
    loadedDraftHydrationKeyRef.current = hydrationKey;
    setDraftInputDrafts(draftRunInputDraftsFromDefinition(definition, snapshot));
    setDraftInputError(null);
    setDraftPreviewRun(null);
    setDebuggerOpen(false);
    setDebuggerCollapsed(false);
  }, [draftLoadRevision, loadedDraft?.draftId, loadedDraft?.updatedAt, definition.id, i18n, draftConfig, modelOptions, loadedDraft?.status, loadedDraft?.config]);

  function markDirty() {
    setSaveFlash(false);
    setPublishMessage(null);
  }

  function updateDraftInputDraft(inputId: string, value: string) {
    markDirty();
    setDraftInputDrafts((current) => ({ ...current, [inputId]: value }));
    setDraftInputError(null);
    setDraftPreviewRun(null);
    setDebuggerOpen(false);
    setDebuggerCollapsed(false);
  }

  function resetDraftInputDrafts() {
    markDirty();
    setDraftInputDrafts(draftRunInputDraftsFromDefinition(definition));
    setDraftInputError(null);
    setDraftPreviewRun(null);
    setDebuggerOpen(false);
    setDebuggerCollapsed(false);
  }

  function clearDraftInputDrafts() {
    markDirty();
    setDraftInputDrafts(Object.fromEntries(definition.inputs.map((item) => [item.id, ""])));
    setDraftInputError(null);
    setDraftPreviewRun(null);
    setDebuggerOpen(false);
    setDebuggerCollapsed(false);
  }

  function updateDraftConfig(patch: Partial<LogicDraftBuilderConfig>) {
    markDirty();
    onDraftConfigChange(patch);
    setDraftPreviewRun(null);
    setDebuggerOpen(false);
    setDebuggerCollapsed(false);
  }

  function openPublishConfig() {
    setPublishConfig(publishConfigurationFromDefinition(definition, definitionTitle, definitionDescription, defaultOntologySpaceId, actionTypes));
    setPublishAttempted(false);
    setPublishConfigOpen(true);
    setActiveRailItem("config");
    setPublishMessage(null);
  }

  function closePublishConfig() {
    setPublishConfigOpen(false);
    setPublishAttempted(false);
    setActiveRailItem((current) => current === "config" ? null : current);
  }

  function updatePublishConfig(patch: Partial<LogicPublishConfiguration>) {
    setPublishConfig((current) => ({ ...current, ...patch }));
  }

  function handleRailSelect(item: BuilderSideRailItem) {
    if (item === "config") {
      openPublishConfig();
      return;
    }
    if (item === "preview") {
      closePublishConfig();
      setActiveRailItem(null);
      return;
    }
    if (item === "usage") {
      closePublishConfig();
      setActiveRailItem("usage");
      return;
    }
    closePublishConfig();
    setActiveRailItem(item);
  }

  async function publishDraft() {
    setPublishAttempted(true);
    if (!publishConfig.ontologySpaceId) {
      setPublishMessage({ text: i18n.t("logic.publishOntologySpaceRequired"), intent: Intent.DANGER });
      return;
    }
    if (!publishConfig.name.trim()) {
      setPublishMessage({ text: i18n.t("logic.publishNameRequired"), intent: Intent.DANGER });
      return;
    }
    if (!isLowerCamelCase(publishConfig.apiName)) {
      setPublishMessage({ text: i18n.t("logic.publishApiNameInvalid"), intent: Intent.DANGER });
      return;
    }
    if (!publishConfig.surfaces.length) {
      setPublishMessage({ text: i18n.t("logic.publishSurfaceRequired"), intent: Intent.DANGER });
      return;
    }
    const publishDefinition = definitionWithPublishConfiguration(definition, publishConfig, actionTypes);
    onDraftDefinitionChange?.(publishDefinition);
    await preparePublish(publishDefinition);
  }

  async function loadDrafts() {
    setDraftMenuOpen(true);
    setDraftMenuLoading(true);
    setDraftMenuError(null);
    if (!projectId) {
      setDrafts([]);
      setDraftMenuLoading(false);
      return;
    }
    try {
      const params = new URLSearchParams({ limit: "12", projectId });
      const response = await apiGet<LogicDraftsResponse>(`/api/logic/drafts?${params}`);
      setDrafts(response.drafts.map(normalizeLogicBuilderDraftRecord));
    } catch {
      setDraftMenuError(i18n.t("logic.draftLoadFailed"));
    } finally {
      setDraftMenuLoading(false);
    }
  }

  function toggleDraftMenu() {
    if (draftMenuOpen) {
      setDraftMenuOpen(false);
      return;
    }
    void loadDrafts();
  }

  function toggleTopMenu(menu: LogicTopMenu) {
    setActiveTopMenu((current) => current === menu ? null : menu);
  }

  function runPreviewFromTopMenu() {
    setActiveTopMenu(null);
    void runDraftPreview();
  }

  function loadDraft(draft: LogicDraftRecord) {
    const normalizedDraft = normalizeLogicBuilderDraftRecord(draft);
    const snapshot = draftSnapshotFromRecord(
      normalizedDraft,
      draftBuilderConfigFromRecord(normalizedDraft.config, draftConfig, modelOptions)
    );
    setBackendDraftId(normalizedDraft.draftId);
    setSavedAt(normalizedDraft.updatedAt);
    setSaveFlash(false);
    setDraftInputDrafts(draftRunInputDraftsFromDefinition(normalizedDraft.definition, snapshot));
    setDraftInputError(null);
    setDraftPreviewRun(null);
    setDebuggerOpen(false);
    setDebuggerCollapsed(false);
    setPublishMessage(
      normalizedDraft.status === "publish_ready"
        ? { text: i18n.t("logic.publishReadyTag"), intent: Intent.SUCCESS }
        : null
    );
    setDraftMenuOpen(false);
    onLoadDraft(normalizedDraft);
  }

  function requestDeleteDraft(target: LogicBuilderDeleteTarget) {
    setDeleteDraftTarget(target);
    setDraftMenuOpen(false);
    setActiveTopMenu(null);
  }

  async function confirmDeleteDraft() {
    if (!deleteDraftTarget) return;
    setDraftDeleteLoading(true);
    try {
      const result = await apiDelete<LogicDraftDeleteResponse>(
        `/api/logic/drafts/${encodeURIComponent(deleteDraftTarget.draftId)}`
      );
      const deletedCurrent = result.draft.draftId === backendDraftId;
      setDrafts((current) => current.filter((draft) => draft.draftId !== result.draft.draftId));
      if (deletedCurrent) {
        setBackendDraftId(null);
        setSavedAt(null);
        setSaveFlash(false);
        setPublishMessage(null);
      }
      setDeleteDraftTarget(null);
      onDraftDeleted?.(result.draft, deletedCurrent);
    } catch {
      setDraftMenuError(i18n.t("logic.draftDeleteFailed"));
    } finally {
      setDraftDeleteLoading(false);
    }
  }

  async function syncProjectResourceName(draft: LogicDraftRecord, title: string): Promise<void> {
    if (!draft.projectId || !draft.resourceId) return;
    try {
      await apiPatch(
        `/api/projects/${encodeURIComponent(draft.projectId)}/resources/${encodeURIComponent(draft.resourceId)}`,
        { name: title }
      );
    } catch {
      // The draft title is the source of truth for the builder; resource rename can lag without blocking editing.
    }
  }

  async function commitTitleDraft(): Promise<void> {
    if (!titleEditing) return;
    if (titleEditCancelledRef.current) {
      titleEditCancelledRef.current = false;
      return;
    }
    if (titleCommitInFlightRef.current) return;
    titleCommitInFlightRef.current = true;
    try {
      const nextTitle = titleDraft.trim();
      setTitleEditing(false);
      if (!nextTitle || nextTitle === definitionTitle) {
        setTitleDraft(definitionTitle);
        return;
      }
      const renamedDefinition: LogicFunctionDefinition = {
        ...definition,
        title: nextTitle,
        updatedAt: new Date().toISOString()
      };
      onDraftDefinitionChange?.(renamedDefinition);
      markDirty();
      const savedDraft = await saveDraft(undefined, renamedDefinition);
      if (savedDraft) await syncProjectResourceName(savedDraft, nextTitle);
    } finally {
      titleCommitInFlightRef.current = false;
    }
  }

  async function saveDraft(
    statusOverride?: LogicDraftStatus,
    definitionOverride?: LogicFunctionDefinition,
    options: DraftSaveOptions = {}
  ): Promise<LogicDraftRecord | null> {
    const status = statusOverride ?? (structuralValidationProblems.some((problem) => problem.severity === "error") ? "draft" : "validated");
    const rawDraftDefinition = definitionOverride ?? definition;
    const draftDefinition = normalizeConditionActionBranchPlacements(rawDraftDefinition);
    if (draftDefinition !== rawDraftDefinition) onDraftDefinitionChange?.(draftDefinition);
    const inputDrafts = options.inputDrafts ?? draftInputDrafts;
    const draftProjectId = projectId ?? loadedDraft?.projectId ?? draftDefinition.projectBinding?.projectId ?? null;
    const draftResourceId = loadedDraft?.resourceId ?? draftDefinition.projectBinding?.resourceId;
    if (!draftProjectId) {
      setPublishMessage({ text: i18n.t("logic.createDialogProjectRequired"), intent: Intent.DANGER });
      return null;
    }
    setDraftSaveLoading(true);
    try {
      const payload = {
        draftId: backendDraftId ?? undefined,
        ...(backendDraftId && savedAt ? { expectedUpdatedAt: savedAt } : {}),
        ...(status === "publish_ready" ? { advanceAipLogicVersion: true } : {}),
        projectId: draftProjectId ?? undefined,
        resourceId: draftResourceId,
        status,
        title: draftDefinition.title,
        definition: draftDefinition,
        config: draftConfig,
        inputDrafts,
        validationProblems: structuralValidationProblems,
        lastPreviewRunId: options.lastPreviewRunId ?? draftPreviewRun?.runId
      } satisfies ProjectLogicDraftRouteRequest;
      const result = await apiPost<ProjectLogicDraftResponse>(
        `/api/projects/${encodeURIComponent(draftProjectId)}/logic`,
        payload
      );
      setBackendDraftId(result.draft.draftId);
      setSavedAt(result.draft.updatedAt);
      setSaveFlash(true);
      setDrafts((current) => [
        result.draft,
        ...current.filter((draft) => draft.draftId !== result.draft.draftId)
      ].slice(0, 12));
      loadedDraftHydrationKeyRef.current = `${draftLoadRevision}:${result.draft.draftId}:${draftDefinition.id}`;
      onDraftSaved?.(result.draft);
      return result.draft;
    } catch (error) {
      setSaveFlash(false);
      setPublishMessage({
        text: error instanceof Error && error.message.trim()
          ? error.message
          : i18n.t("logic.draftSaveFailed"),
        intent: Intent.DANGER
      });
      return null;
    } finally {
      setDraftSaveLoading(false);
    }
  }

  async function preparePublish(definitionOverride?: LogicFunctionDefinition) {
    if (publishBlockingErrors > 0) {
      setPublishMessage({
        text: i18n.t("logic.publishBlockedTag", { count: i18n.number(publishBlockingErrors) }),
        intent: Intent.DANGER
      });
      return;
    }
    setDraftPublishLoading(true);
    setPublishMessage(null);
    try {
      const draft = await saveDraft("publish_ready", definitionOverride);
      if (draft) {
        closePublishConfig();
        setPublishSuccess(publishSuccessStateFromDraft(draft, definitionOverride ?? definition));
        setActiveRailItem("usage");
        await onDraftPublished?.(draft);
        setPublishMessage({ text: i18n.t("logic.publishSuccessToast"), intent: Intent.SUCCESS });
      }
    } finally {
      setDraftPublishLoading(false);
    }
  }

  async function runDraftPreview() {
    const parsed = parseRunInput(definition, draftInputDrafts, i18n);
    if (parsed.error) {
      setDraftInputError(parsed.error);
      return null;
    }
    setDraftInputError(null);
    setDraftPreviewLoading(true);
    try {
      const run = await onRun({ input: parsed.input });
      if (run) {
        setDraftPreviewRun(run);
        setDraftPreviewRunCount((current) => current + 1);
        setDebuggerOpen(true);
        setDebuggerCollapsed(false);
        await saveDraft(undefined, undefined, {
          inputDrafts: draftInputDrafts,
          lastPreviewRunId: run.runId
        });
      }
      return run;
    } finally {
      setDraftPreviewLoading(false);
    }
  }

  function openDebuggerPanel() {
    if (!previewMode || draftRunAvailable) {
      setDebuggerCollapsed(false);
      return;
    }
    if (useLlm && !draftPreviewLoading) void runDraftPreview();
  }

  async function generatePublishEval() {
    const suite = evalSuites[0];
    if (!suite) {
      setPublishMessage({ text: i18n.t("logic.publishNoEvalSuite"), intent: Intent.WARNING });
      return;
    }
    setPublishSuccess(null);
    await onRunEvalSuite(suite);
  }

  function createPublishedAction() {
    if (!publishSuccess) return;
    openActionTypeWizard(publishSuccess);
  }

  function openActionTypeWizard(publication: LogicUsagePublication & { draftId?: string }) {
    const logicProjectId = projectId ?? loadedDraft?.projectId;
    const draftId = publication.draftId ?? loadedDraft?.draftId;
    const resourceId = loadedDraft?.resourceId ?? definition.projectBinding?.resourceId;
    const objectTypeIds = inferredPublicationObjectTypeIds(definition, actionTypes);
    setPublishSuccess(null);
    onCreateActionType({
      kind: "actionType",
      source: "aipLogicPublishedFunction",
      title: publication.title || i18n.t("actionTypeWizard.newActionName"),
      publishedFunction: {
        functionId: publication.functionId,
        title: publication.title,
        version: publication.version,
        publishedAt: publication.publishedAt,
        ...(objectTypeIds.length ? { objectTypeIds } : {}),
        inputs: definition.inputs.map((input) => ({
          id: input.id,
          label: plainLogicText(input.label) || input.id,
          type: input.type,
          required: input.required,
          ...(input.structFields?.length ? {
            structFields: input.structFields.map((field) => ({
              id: field.id,
              name: field.name,
              type: field.type,
              required: field.required
            }))
          } : {})
        })),
        ...(logicProjectId ? { projectId: logicProjectId } : {}),
        ...(resourceId ? { resourceId } : {}),
        ...(resourceId ? { resourceType: "runtime-logic" } : {}),
        ...(draftId ? { draftId } : {})
      },
      returnTo: {
        section: "aipLogic",
        ...(logicProjectId ? { projectId: logicProjectId } : {}),
        ...(draftId ? { draftId } : {}),
        functionId: publication.functionId
      }
    });
  }

  async function runConfiguredPanel(options?: LogicRunOptions): Promise<LogicFunctionRunRecord | null> {
    const run = await (onRunConfigured ?? onRun)(options);
    if (run) {
      setDraftPreviewRun(run);
      setDebuggerOpen(true);
      setDebuggerCollapsed(false);
    }
    return run;
  }

  function selectConfiguredRun(run: LogicFunctionRunRecord) {
    setDraftPreviewRun(run);
  }

  async function selectConfiguredRunById(runId: string): Promise<LogicFunctionRunRecord | null> {
    const run = draftPreviewRun?.runId === runId
      ? draftPreviewRun
      : executionHistory?.runs.find((candidate) => candidate.runId === runId && candidate.functionId === executionHistory.functionId) ?? null;
    if (run) setDraftPreviewRun(run);
    return run;
  }

  const configuredRuns = draftPreviewRun ? [draftPreviewRun] : [];
  const configuredOutputKey = definition.outputs[0]?.id ?? useLlmBlockLabel ?? definition.id;
  useLogicBuilderProductContext({
    activeTopMenu,
    backendDraftId,
    canRenameTitle,
    definitionInputCount: definition.inputs.length,
    definitionTitle,
    definitionUpdatedAt: definition.updatedAt,
    draftDeleteLoading,
    draftMenuError,
    draftMenuLoading,
    draftMenuOpen,
    draftPreviewLoading,
    draftPublishLoading,
    draftSaveLoading,
    drafts,
    handlers: {
      clearDraftInputDrafts,
      commitTitleDraft,
      loadDraft,
      loadDrafts,
      onOpenAipControl,
      onProjectHome,
      openPublishConfig,
      requestDeleteDraft,
      resetDraftInputDrafts,
      runPreviewFromTopMenu,
      saveDraft,
      toggleDraftMenu,
      toggleTopMenu
    },
    onOpenWorkflowLineage,
    previewMode,
    projectName,
    publishMessage,
    running,
    saveFlash,
    savedAt,
    setActiveTopMenu,
    setTitleDraft,
    setTitleEditing,
    titleDraft,
    titleEditCancelledRef,
    titleEditing,
    titleInputRef
  });
  return (
    <div
      className={`logic-builder${previewMode ? " is-initial" : ""}${semanticSearch ? " is-semantic-search" : ""}${useLlm ? " is-use-llm" : ""}${draftRunOpen ? " is-debugger-open" : ""}${debuggerExpanded ? "" : " is-debugger-collapsed"}${publishConfigOpen ? " is-publish-config-open" : ""}`}
    >
      {deleteDraftTarget ? (
        <div className="logic-builder-delete-modal" role="presentation" onMouseDown={() => !draftDeleteLoading && setDeleteDraftTarget(null)}>
          <section
            aria-busy={draftDeleteLoading}
            aria-label={i18n.t("logic.deleteDraftTitle")}
            aria-modal="true"
            className="logic-builder-delete-dialog"
            onMouseDown={(event) => event.stopPropagation()}
            role="dialog"
          >
            <header>
              <span>
                <Icon icon="trash" />
                <strong>{i18n.t("logic.deleteDraftTitle")}</strong>
              </span>
              <Button
                aria-label={i18n.t("common.close")}
                disabled={draftDeleteLoading}
                icon="cross"
                minimal
                small
                onClick={() => setDeleteDraftTarget(null)}
                type="button"
              />
            </header>
            <div className="logic-builder-delete-dialog__body">
              <p>{i18n.t("logic.deleteDraftConfirm", { title: deleteDraftTarget.title })}</p>
            </div>
            <footer>
              <Button disabled={draftDeleteLoading} onClick={() => setDeleteDraftTarget(null)} type="button">
                {i18n.t("common.cancel")}
              </Button>
              <Button intent={Intent.DANGER} loading={draftDeleteLoading} onClick={() => { void confirmDeleteDraft(); }} type="button">
                {i18n.t("logic.deleteDraft")}
              </Button>
            </footer>
          </section>
        </div>
      ) : null}
      <div className="logic-builder-workspace">
        <section className="logic-builder-canvas-pane">
          <div className="logic-builder-flow">
            <ConfiguredBuilderCanvas
              actionTypes={actionTypes}
              canPasteBlock={canPasteBlock}
              components={{ InitialBuilderCanvas, SemanticSearchBuilderCanvas, UseLlmBuilderCanvas }}
              debuggerOpen={false}
              definition={definition}
              draftConfig={draftConfig}
              functionDefinitions={functionDefinitions}
              modelOptions={modelOptions}
              ontology={ontology}
              semanticSearch={semanticSearch}
              useLlm={useLlm}
              useLlmBlockLabel={useLlmBlockLabel}
              onAddAction={onAddAction}
              onAddControlFlowBlock={onAddControlFlowBlock}
              onAddFunction={onAddFunction}
              onAddInput={onAddInput}
              onAddSemanticSearch={onAddSemanticSearch}
              onAddUseLlm={onAddUseLlm}
              onCopyBlock={onCopyBlock}
              onDraftConfigChange={updateDraftConfig}
              onOpenAipControl={onOpenAipControl}
              onPasteBlock={onPasteBlock}
              onRemoveInput={onRemoveInput}
              onReorderInput={onReorderInput}
              onRunPreview={() => { void runDraftPreview(); }}
              onUpdateActionInputBinding={onUpdateActionInputBinding}
              onUpdateBlockCondition={onUpdateBlockCondition}
              onUpdateBlockConfiguration={onUpdateBlockConfiguration}
              onUpdateBlockInputRefs={onUpdateBlockInputRefs}
              onUpdateBlockLabel={onUpdateBlockLabel}
              onUpdateBlockLoopConfiguration={onUpdateBlockLoopConfiguration}
              onUpdateInput={onUpdateInput}
            />
          </div>
          <LogicBuilderCanvasQuickControls />
          <LogicBuilderBottomPanel definition={definition} problems={validationProblems} run={draftRunAvailable ? draftPreviewRun : null} />
        </section>

        <section className={`logic-builder-debugger${debuggerExpanded ? "" : " is-collapsed"}${draftRunOpen ? " is-draft-run" : ""}`}>
          {!debuggerExpanded ? (
            <button
              className="logic-builder-debugger-tab"
              disabled={!debuggerTabEnabled}
              onClick={openDebuggerPanel}
              type="button"
            >
              <Icon icon="double-chevron-left" />
              <span>{i18n.t("logic.debugger")}</span>
              <Icon icon="panel-table" />
            </button>
          ) : (
            <DraftDebuggerPanel definition={definition} run={draftPreviewRun} onClose={() => setDebuggerCollapsed(true)} />
          )}
        </section>

        <aside className={`logic-builder-run-panel${previewMode ? " is-preview" : ""}${publishConfigOpen ? " is-publish-config" : ""}${showingUsagePanel ? " is-usage" : ""}${showingVersionsPanel ? " is-versions" : ""}`}>
          {publishConfigOpen ? (
            <PublishConfigurationPanel
              attempted={publishAttempted}
              actionTypes={actionTypes}
              config={publishConfig}
              definition={definition}
              loading={draftPublishLoading}
              ontology={ontology}
              projectName={projectName}
              onClose={closePublishConfig}
              onConfigChange={updatePublishConfig}
              onPublish={() => { void publishDraft(); }}
            />
          ) : showingVersionsPanel ? (
            <LogicBuilderVersionHistorySurface definition={definition} projectId={projectId} />
          ) : showingUsagePanel ? (
            <LogicBuilderUsageSurface
              definition={definition}
              publication={usagePublication}
              onCreateAction={() => {
                if (usagePublication) openActionTypeWizard(usagePublication);
              }}
              onPublish={openPublishConfig}
            />
          ) : previewMode ? (
            <InitialPreviewRunPanel
              definition={definition}
              inputDrafts={draftInputDrafts}
              inputError={draftInputError}
              ontology={ontology}
              outputLabel={useLlm ? useLlmBlockLabel || i18n.t("logic.useLlm") : semanticSearch ? semanticSearchOutputLabel : null}
              problems={validationProblems}
              ran={draftPreviewRan}
              run={draftPreviewRun}
              runCount={draftPreviewRunCount}
              running={running || draftPreviewLoading}
              onClearInputDrafts={clearDraftInputDrafts}
              onInputDraftChange={updateDraftInputDraft}
              onResetInputDrafts={resetDraftInputDrafts}
              onRun={() => { void runDraftPreview(); }}
            />
          ) : (
            <ConfiguredRunPanel
              definition={definition} railItem={activeRailItem}
              evalRuns={executionHistory?.evalRuns.filter((run) => run.functionId === executionHistory.functionId) ?? []}
              evalSuites={evalSuites}
              initialInputDrafts={draftInputDrafts}
              loadingEvalRuns={executionHistory?.loadingEvalRuns ?? false}
              loadingRuns={executionHistory?.loadingRuns || draftPreviewLoading}
              notice={publishMessage?.text ?? null}
              ontology={ontology}
              outputKey={configuredOutputKey}
              running={running}
              runningEvalSuiteId={runningEvalSuiteId}
              runs={executionHistory?.runs.filter((run) => run.functionId === executionHistory.functionId) ?? configuredRuns}
              selectedRun={draftPreviewRun}
              selectedRunId={draftPreviewRun?.runId ?? null}
              onRun={runConfiguredPanel}
              onRunEvalSuite={onRunEvalSuite}
              onSelectEvalRun={() => undefined}
              onSelectRun={selectConfiguredRun}
              onSelectRunById={selectConfiguredRunById}
            />
          )}
        </aside>

        <BuilderSideRail
          activeItem={publishConfigOpen ? "config" : activeRailItem ?? (previewMode ? "preview" : undefined)}
          initial={previewMode}
          onSelect={handleRailSelect}
        />
      </div>
      {publishSuccess ? (
        <>
          <LogicBuilderPublishSuccessToast
            canGenerateEval={Boolean(evalSuites.length) && !runningEvalSuiteId}
            onClose={() => setPublishSuccess(null)}
            onGenerateEval={() => { void generatePublishEval(); }}
          />
          <LogicBuilderPublishSuccessSurface
            canGenerateEval={Boolean(evalSuites.length) && !runningEvalSuiteId}
            state={publishSuccess}
            onClose={() => setPublishSuccess(null)}
            onCreateAction={createPublishedAction}
            onGenerateEval={() => { void generatePublishEval(); }}
          />
        </>
      ) : null}
    </div>
  );
}
