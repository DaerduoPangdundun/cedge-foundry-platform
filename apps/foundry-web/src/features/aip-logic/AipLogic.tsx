import { Intent, Spinner } from "@blueprintjs/core";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiGet, apiPost } from "../../shared/api";
import { EmptyState } from "../../components/common";
import { useI18n } from "../../i18n/context";
import { withProjectIdQuery } from "../../shared/project-query";
import type {
  LogicBlockDefinition,
  LogicActionBlockPlacement,
  LogicDraftRecord,
  LogicEvalRunRecord,
  LogicEvalRunsResponse,
  LogicEvalSuiteDefinition,
  LogicEvalSuiteRunResponse,
  LogicFunctionDefinition,
  LogicFunctionPreviewResponse,
  LogicParameterDefinition,
  LogicFunctionRunRecord,
  LogicFunctionRunResponse,
  LogicRegistryResponse,
  LogicRunsResponse,
  AipControlSettingsResponse,
  ActionType,
  ActionTypeRegistryResponse,
  FileExplorerRecord,
  OntologyActionTypeCreateRequest,
  OntologyRegistryResponse,
  PlatformProjectResourceRecord,
  PlatformAuthSessionResponse,
  ProjectLogicDraftResponse,
  ProjectLogicDraftRouteRequest,
  ProjectLogicListResponse,
  Selection
} from "../../shared/types";
import { projectRecordFromFileRecord } from "../files/model/filesProjectModel";
import {
  applyDraftBuilderConfig,
  builderStageFromDraftDefinition,
  defaultDraftBuilderConfig,
  draftBuilderConfigFromDefinition,
  draftBuilderConfigFromRecord,
  draftLogicFunctionDefinition,
  filterLogicFunctions,
  localizeDraftDefinition,
  resolveActiveLogicFunction
} from "./AipLogicModel";
import type { LogicBuilderStage, LogicDraftBuilderConfig, LogicMode } from "./AipLogicModel";
import type { LogicBuilderAddBlockKind } from "./builder/canvas/control-flow/control-flow-shared";
import {
  addActionBlockToDraftDefinition,
  copyLogicBlockFromDraftDefinition,
  pasteLogicBlockClipboardIntoDraftDefinition,
  mergeActionTypesWithOntologyGeneratedActions,
  normalizeConditionActionBranchPlacements,
  type LogicBlockClipboard,
  updateActionInputBindingInDraftDefinition
} from "./builder/action-block-model";
import type { LogicInputPatch } from "./builder/canvas/shared/InputInterfaceCard";
import { DEFAULT_LOGIC_LLM_MODEL, effectiveLogicLlmModelOptions, normalizeLogicLlmModel } from "./builder/logic-models";
import type { LogicRunOptions } from "./builder/logic-run-utils";
import {
  aipLogicModeFromUrl,
  aipLogicModeUrl,
  aipLogicResourcePath,
  aipLogicRouteTargetCanFail,
  parseAipLogicRouteTarget,
  type AipLogicRouteTarget
} from "./aipLogicRoute";
import { logicDisplayText } from "./shared/logic-format";
import {
  addBuilderBlockToDraftDefinition,
  addInputToDraftDefinition,
  addStageBlockToDraftDefinition,
  createDraftDefinition,
  ensureDraftDefinitionForStage,
  normalizeLogicDraftRecord,
  removeInputFromDraftDefinition,
  reorderInputInDraftDefinition,
  updateBlockConditionInDraftDefinition,
  updateBlockConfigurationInDraftDefinition,
  updateBlockInputRefsInDraftDefinition,
  updateBlockLabelInDraftDefinition,
  updateBlockLoopConfigurationInDraftDefinition,
  updateInputInDraftDefinition
} from "./AipLogicDraftModel";
import {
  AipLogicHomeContextActions,
  AipLogicHomeView,
  filterLogicDrafts,
  logicActorDisplayNames,
  projectDisplayPath,
  runtimeLogicCreateIntentFromSelection,
  runtimeLogicProjectResourceFromSelection,
  visibleLogicHomeRows,
  type CreateLogicDialogState,
  type LogicFunctionView,
  type LogicHomeRow
} from "./AipLogicHome";
import "../../styles/aip-logic.css";

const LazyLogicBuilder = lazy(() =>
  import("./builder/LogicBuilder").then((module) => ({ default: module.LogicBuilder }))
);

export { CreateLogicProjectDialog } from "./AipLogicHome";

export function AipLogic({
  actions,
  aipControl,
  authSession,
  error = null,
  logic,
  loading = false,
  ontology,
  projectContext,
  query,
  selection,
  onCreateActionType,
  onOpenAipControl,
  onOpenWorkflowLineage,
  onSelect
}: {
  actions: ActionTypeRegistryResponse | null;
  aipControl: AipControlSettingsResponse | null;
  authSession: PlatformAuthSessionResponse | null;
  error?: string | null;
  logic: LogicRegistryResponse | null;
  loading?: boolean;
  ontology: OntologyRegistryResponse | null;
  projectContext: FileExplorerRecord | null;
  query: string;
  selection: Selection;
  onCreateActionType: (request: OntologyActionTypeCreateRequest) => void;
  onOpenAipControl: () => void;
  onOpenWorkflowLineage?: (resourceId: string) => void;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  const modelOptions = useMemo(
    () => effectiveLogicLlmModelOptions(aipControl?.effective.chatModelOptions),
    [aipControl?.effective.chatModelOptions]
  );
  const defaultModel = normalizeLogicLlmModel(aipControl?.effective.defaultChatModel ?? DEFAULT_LOGIC_LLM_MODEL, modelOptions);
  const [mode, setModeState] = useState<LogicMode>(() => initialLogicMode());
  const [builderStage, setBuilderStage] = useState<LogicBuilderStage>("initial");
  const [draftConfig, setDraftConfig] = useState<LogicDraftBuilderConfig>(() =>
    defaultDraftBuilderConfig(i18n, modelOptions, defaultModel)
  );
  const [activeDraftDefinition, setActiveDraftDefinition] = useState<LogicFunctionDefinition | null>(null);
  const [loadedDraft, setLoadedDraft] = useState<LogicDraftRecord | null>(null);
  const [logicBlockClipboard, setLogicBlockClipboard] = useState<LogicBlockClipboard | null>(null);
  const [draftLoadRevision, setDraftLoadRevision] = useState(0);
  const [search, setSearch] = useState("");
  const [functionView, setFunctionView] = useState<LogicFunctionView>("recents");
  const [createDialog, setCreateDialog] = useState<CreateLogicDialogState | null>(null);
  const [activeFunctionId, setActiveFunctionId] = useState<string | null>(null);
  const [runs, setRuns] = useState<LogicFunctionRunRecord[]>([]);
  const [evalRuns, setEvalRuns] = useState<LogicEvalRunRecord[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [loadingRuns, setLoadingRuns] = useState(false);
  const [loadingEvalRuns, setLoadingEvalRuns] = useState(false);
  const [runningFunctionId, setRunningFunctionId] = useState<string | null>(null);
  const [runningEvalSuiteId, setRunningEvalSuiteId] = useState<string | null>(null);
  const [logicRegistry, setLogicRegistry] = useState<LogicRegistryResponse | null>(logic);
  const [projectDrafts, setProjectDrafts] = useState<LogicDraftRecord[]>([]);
  const [loadingProjectLogic, setLoadingProjectLogic] = useState(false);
  const [projectLogicLoadedFor, setProjectLogicLoadedFor] = useState<string | null>(null);
  const routeTargetRef = useRef<AipLogicRouteTarget | null>(initialAipLogicRouteTarget());
  const pendingProjectResourceDraftRef = useRef<string | null>(null);
  const handledProjectResourceDraftRef = useRef<string | null>(null);
  const handledProjectCreateIntentRef = useRef<string | null>(null);

  useEffect(() => {
    setLogicRegistry(logic);
  }, [logic]);

  const effectiveLogic = logicRegistry ?? logic;
  const actionTypes = useMemo(
    () => mergeActionTypesWithOntologyGeneratedActions(actions?.actionTypes ?? [], ontology, i18n),
    [actions?.actionTypes, ontology, i18n]
  );
  const currentProjectId = projectRecordFromFileRecord(projectContext)?.projectId ?? projectContext?.id ?? null;
  const projectRequiredMessage = i18n.t("logic.createDialogProjectRequired");
  const displayedNotice = projectContext ? notice : projectRequiredMessage;
  const noticeIntent = !projectContext || displayedNotice === projectRequiredMessage || displayedNotice === i18n.t("logic.runFailed")
    ? Intent.DANGER
    : Intent.PRIMARY;
  const emptyLogicTitle = projectContext ? i18n.t("logic.noProjectLogic") : i18n.t("logic.projectContextMissingTitle");
  const emptyLogicDescription = projectContext
    ? i18n.t("logic.noProjectLogicDescription")
    : i18n.t("logic.projectContextMissingDescription");
  const selectedRuntimeLogicResource = useMemo(
    () => runtimeLogicProjectResourceFromSelection(selection, currentProjectId),
    [currentProjectId, selection]
  );
  const selectedRuntimeLogicCreateIntent = useMemo(
    () => runtimeLogicCreateIntentFromSelection(selection, currentProjectId),
    [currentProjectId, selection]
  );
  const allFunctions = effectiveLogic?.functions ?? [];
  const functions = useMemo(
    () => currentProjectId
      ? allFunctions.filter((definition) => definition.projectBinding?.projectId === currentProjectId)
      : [],
    [allFunctions, currentProjectId]
  );
  const combinedQuery = [query, search].filter(Boolean).join(" ");
  const filteredFunctions = useMemo(
    () => filterLogicFunctions(functions, combinedQuery, i18n),
    [combinedQuery, functions, i18n]
  );
  const projectDraftRows = useMemo(() => {
    const publishedFunctionIds = new Set(functions.map((definition) => definition.id));
    return projectDrafts.filter((draft) => !draft.publishedFunctionId || !publishedFunctionIds.has(draft.publishedFunctionId));
  }, [functions, projectDrafts]);
  const filteredDraftRows = useMemo(
    () => filterLogicDrafts(projectDraftRows, combinedQuery, i18n),
    [combinedQuery, i18n, projectDraftRows]
  );
  const displayedLogicRows = useMemo(
    () => visibleLogicHomeRows([
      ...filteredFunctions.map((definition): LogicHomeRow => ({
        kind: "function",
        id: definition.id,
        updatedAt: definition.updatedAt,
        definition
      })),
      ...filteredDraftRows.map((draft): LogicHomeRow => ({
        kind: "draft",
        id: draft.draftId,
        updatedAt: draft.updatedAt,
        draft
      }))
    ], functionView),
    [filteredDraftRows, filteredFunctions, functionView]
  );
  const activeFunction = resolveActiveLogicFunction(functions, filteredFunctions, activeFunctionId);
  const activeEvalFunctionId = activeFunction?.id ?? loadedDraft?.publishedFunctionId ?? null;
  const activeEvalSuites = activeEvalFunctionId
    ? (effectiveLogic?.evalSuites ?? []).filter((suite) => suite.functionId === activeEvalFunctionId)
    : [];
  const currentProjectDisplayPath = projectDisplayPath(projectContext, currentProjectId);
  const actorDisplayNames = useMemo(
    () => logicActorDisplayNames(authSession, projectContext),
    [authSession, projectContext]
  );
  const createDialogFileNameSuggestions = useMemo(() => {
    const names = [
      ...projectDraftRows.map((draft) => logicDisplayText(draft.title, i18n, draft.draftId)),
      ...functions.map((definition) => logicDisplayText(definition.title, i18n, definition.id))
    ];
    return [...new Set(names.map((name) => name.trim()).filter(Boolean))];
  }, [functions, i18n, projectDraftRows]);

  useEffect(() => {
    if (!currentProjectId) setCreateDialog(null);
  }, [currentProjectId]);

  useEffect(() => {
    if (!selectedRuntimeLogicCreateIntent || !projectContext) return;
    if (handledProjectCreateIntentRef.current === selectedRuntimeLogicCreateIntent.key) return;
    handledProjectCreateIntentRef.current = selectedRuntimeLogicCreateIntent.key;
    setMode("home");
    setActiveFunctionId(null);
    setActiveDraftDefinition(null);
    setLoadedDraft(null);
    setCreateDialog({
      fileName: selectedRuntimeLogicCreateIntent.suggestedFileName ?? "",
      mode: selectedRuntimeLogicCreateIntent.mode,
      submitting: false
    });
    setNotice(null);
  }, [projectContext, selectedRuntimeLogicCreateIntent?.key]);

  useEffect(() => {
    setDraftConfig((current) => {
      const normalized = normalizeLogicLlmModel(current.model, modelOptions);
      return normalized === current.model ? current : { ...current, model: normalized };
    });
  }, [modelOptions]);

  useEffect(() => {
    let cancelled = false;
    if (!currentProjectId) {
      setProjectDrafts([]);
      setLoadingProjectLogic(false);
      setProjectLogicLoadedFor(null);
      return;
    }
    setProjectDrafts([]);
    setLoadingProjectLogic(true);
    setProjectLogicLoadedFor(null);
    apiGet<ProjectLogicListResponse>(`/api/projects/${encodeURIComponent(currentProjectId)}/logic?limit=100`)
      .then((response) => {
        if (!cancelled) {
          setProjectDrafts(response.drafts);
          setProjectLogicLoadedFor(currentProjectId);
        }
      })
      .catch(() => {
        if (!cancelled) setNotice(i18n.t("logic.draftLoadFailed"));
      })
      .finally(() => {
        if (!cancelled) setLoadingProjectLogic(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentProjectId, i18n]);

  useEffect(() => {
    const resource = selectedRuntimeLogicResource;
    if (mode !== "home" || !resource || !projectContext) return;
    if (!currentProjectId || resource.projectId !== currentProjectId) return;
    const resourceKey = `${resource.projectId}:${resource.resourceId}`;
    if (handledProjectResourceDraftRef.current === resourceKey) return;
    if (loadingProjectLogic || projectLogicLoadedFor !== resource.projectId) return;
    const existingDraft = projectDrafts.find((draft) =>
      draft.resourceId === resource.resourceId ||
      draft.definition.projectBinding?.resourceId === resource.resourceId
    );
    if (existingDraft) {
      handledProjectResourceDraftRef.current = resourceKey;
      pendingProjectResourceDraftRef.current = null;
      restoreLogicDraft(existingDraft, { announce: false });
      return;
    }
    if (pendingProjectResourceDraftRef.current === resourceKey) return;

    let cancelled = false;
    pendingProjectResourceDraftRef.current = resourceKey;
    const fileName = resource.name.trim() || "AIP Logic";
    apiPost<ProjectLogicDraftResponse>(
      `/api/projects/${encodeURIComponent(currentProjectId)}/logic`,
      {
        resourceId: resource.resourceId,
        resourceName: fileName,
        title: fileName,
        definition: createDraftDefinition(fileName)
      } satisfies ProjectLogicDraftRouteRequest
    )
      .then((result) => {
        if (pendingProjectResourceDraftRef.current === resourceKey) pendingProjectResourceDraftRef.current = null;
        if (cancelled) return;
        handledProjectResourceDraftRef.current = resourceKey;
        openNewLogicDraft(result.draft, result.resource);
      })
      .catch((err) => {
        if (pendingProjectResourceDraftRef.current === resourceKey) pendingProjectResourceDraftRef.current = null;
        if (cancelled) return;
        setNotice(err instanceof Error ? err.message : i18n.t("logic.draftSaveFailed"));
      });
    return () => {
      cancelled = true;
    };
  }, [
    currentProjectId,
    i18n,
    mode,
    loadingProjectLogic,
    projectContext,
    projectLogicLoadedFor,
    projectDrafts,
    selectedRuntimeLogicResource?.projectId,
    selectedRuntimeLogicResource?.resourceId
  ]);

  useEffect(() => {
    let cancelled = false;
    if (!currentProjectId) {
      setRuns([]);
      setLoadingRuns(false);
      return;
    }
    setLoadingRuns(true);
    const params = new URLSearchParams({ limit: "20", projectId: currentProjectId });
    apiGet<LogicRunsResponse>(`/api/logic/runs?${params}`)
      .then((response) => {
        if (!cancelled) setRuns(response.runs);
      })
      .catch(() => {
        if (!cancelled) setNotice(i18n.t("logic.runLoadFailed"));
      })
      .finally(() => {
        if (!cancelled) setLoadingRuns(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentProjectId, i18n]);

  useEffect(() => {
    let cancelled = false;
    if (!currentProjectId) {
      setEvalRuns([]);
      setLoadingEvalRuns(false);
      return;
    }
    setLoadingEvalRuns(true);
    const params = new URLSearchParams({ limit: "20", projectId: currentProjectId });
    apiGet<LogicEvalRunsResponse>(`/api/logic/eval-runs?${params}`)
      .then((response) => {
        if (!cancelled) setEvalRuns(response.evalRuns);
      })
      .catch(() => {
        if (!cancelled) setNotice(i18n.t("logic.evalRunLoadFailed"));
      })
      .finally(() => {
        if (!cancelled) setLoadingEvalRuns(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentProjectId, i18n]);

  useEffect(() => {
    if (routeTargetRef.current) return;
    if (mode !== "builder" || activeFunctionId || activeDraftDefinition || loadedDraft) return;
    if (activeFunction) openFunction(activeFunction);
  }, [activeDraftDefinition, activeFunction, activeFunctionId, loadedDraft, mode]);

  useEffect(() => {
    const target = routeTargetRef.current;
    if (!target || !currentProjectId || target.projectId !== currentProjectId) return;

    const draft = projectDrafts.find((item) =>
      item.resourceId === target.resourceId ||
      item.draftId === target.resourceId ||
      item.definition.projectBinding?.resourceId === target.resourceId
    );
    if (draft) {
      routeTargetRef.current = null;
      restoreLogicDraft(draft, { announce: false });
      return;
    }

    const definition = functions.find((item) =>
      item.id === target.resourceId ||
      item.projectBinding?.resourceId === target.resourceId
    );
    if (definition) {
      routeTargetRef.current = null;
      openFunction(definition);
      return;
    }

    if (aipLogicRouteTargetCanFail({
      currentProjectId,
      logicLoaded: Boolean(effectiveLogic),
      loadingProjectLogic,
      projectLogicLoadedFor
    })) {
      routeTargetRef.current = null;
      setMode("home");
      setNotice(i18n.t("logic.draftLoadFailed"));
    }
  }, [currentProjectId, effectiveLogic, functions, i18n, loadingProjectLogic, projectDrafts, projectLogicLoadedFor]);

  function setMode(nextMode: LogicMode) {
    setModeState(nextMode);
    syncLogicModeToUrl(nextMode);
  }

  async function refreshCurrentProjectLogicDrafts(): Promise<void> {
    if (!currentProjectId) {
      setProjectDrafts([]);
      setProjectLogicLoadedFor(null);
      return;
    }
    try {
      const response = await apiGet<ProjectLogicListResponse>(`/api/projects/${encodeURIComponent(currentProjectId)}/logic?limit=100`);
      setProjectDrafts(response.drafts.map(normalizeLogicDraftRecord));
      setProjectLogicLoadedFor(currentProjectId);
    } catch {
      setNotice(i18n.t("logic.draftLoadFailed"));
    }
  }

  function openLogicHome() {
    setMode("home");
    setActiveFunctionId(null);
    setActiveDraftDefinition(null);
    setLoadedDraft(null);
    setNotice(null);
    onSelect(null);
    void refreshCurrentProjectLogicDrafts();
  }

  function openFunction(definition: LogicFunctionDefinition) {
    const normalizedDefinition = normalizeConditionActionBranchPlacements(definition);
    const baseConfig = defaultDraftBuilderConfig(i18n, modelOptions, defaultModel);
    setActiveFunctionId(normalizedDefinition.id);
    setDraftLoadRevision((current) => current + 1);
    setDraftConfig(draftBuilderConfigFromDefinition(normalizedDefinition, baseConfig, modelOptions));
    setActiveDraftDefinition(normalizedDefinition);
    setLoadedDraft(null);
    setBuilderStage(builderStageFromDraftDefinition(normalizedDefinition));
    setNotice(null);
    setMode("builder");
    onSelect({ type: "logicFunction", id: normalizedDefinition.id, payload: normalizedDefinition });
  }

  const createLogic = useCallback(() => {
    if (!projectContext) {
      setNotice(projectRequiredMessage);
      return;
    }
    setCreateDialog({
      fileName: "",
      mode: "create",
      submitting: false
    });
    setNotice(null);
  }, [projectContext, projectRequiredMessage]);

  function closeCreateDialog() {
    setCreateDialog(null);
  }

  function updateCreateDialog(patch: Partial<CreateLogicDialogState>) {
    setCreateDialog((current) => current ? { ...current, ...patch } : current);
  }

  async function submitCreateDialog() {
    if (!createDialog) return;
    const fileName = createDialog.fileName.trim();
    if (!fileName) return;
    if (!projectContext || !currentProjectId) {
      setNotice(projectRequiredMessage);
      setCreateDialog(null);
      return;
    }
    updateCreateDialog({ submitting: true });
    const definition = createDraftDefinition(fileName);
    try {
      const result = await apiPost<ProjectLogicDraftResponse>(
        `/api/projects/${encodeURIComponent(currentProjectId)}/logic`,
        {
          title: fileName,
          definition
        } satisfies ProjectLogicDraftRouteRequest
      );
      openNewLogicDraft(result.draft, result.resource);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : i18n.t("logic.draftSaveFailed"));
      updateCreateDialog({ submitting: false });
    }
  }

  function openNewLogicDraft(draft: LogicDraftRecord, resource?: PlatformProjectResourceRecord) {
    const normalizedDraft = normalizeLogicDraftRecord(draft);
    const baseConfig = defaultDraftBuilderConfig(i18n, modelOptions, defaultModel);
    setActiveFunctionId(null);
    setProjectDrafts((current) => [
      normalizedDraft,
      ...current.filter((item) => item.draftId !== normalizedDraft.draftId)
    ]);
    setDraftLoadRevision((current) => current + 1);
    setDraftConfig(
      draftBuilderConfigFromRecord(normalizedDraft.config, modelOptions) ??
        draftBuilderConfigFromDefinition(normalizedDraft.definition, baseConfig, modelOptions)
    );
    setActiveDraftDefinition(normalizedDraft.definition);
    setLoadedDraft(normalizedDraft);
    setBuilderStage("initial");
    setNotice(null);
    setCreateDialog(null);
    setMode("builder");
    onSelect({
      type: "logicDraft",
      id: normalizedDraft.draftId,
      payload: { draft: normalizedDraft, resource, project: projectContext, source: "aipLogic" }
    });
  }

  function openLogicDraft(draft: LogicDraftRecord) {
    restoreLogicDraft(draft, { announce: true });
  }

  function restoreLogicDraft(draft: LogicDraftRecord, options: { announce: boolean }) {
    const normalizedDraft = normalizeLogicDraftRecord(draft);
    const baseConfig = defaultDraftBuilderConfig(i18n, modelOptions, defaultModel);
    setActiveFunctionId(null);
    setDraftLoadRevision((current) => current + 1);
    setDraftConfig(
      draftBuilderConfigFromRecord(normalizedDraft.config, modelOptions) ??
        draftBuilderConfigFromDefinition(normalizedDraft.definition, baseConfig, modelOptions)
    );
    setActiveDraftDefinition(normalizedDraft.definition);
    setLoadedDraft(normalizedDraft);
    setBuilderStage(builderStageFromDraftDefinition(normalizedDraft.definition));
    if (options.announce) {
      setNotice(i18n.t("logic.draftLoaded", { title: logicDisplayText(normalizedDraft.title, i18n, normalizedDraft.draftId) }));
    }
    setMode("builder");
    onSelect({ type: "logicDraft", id: normalizedDraft.draftId, payload: normalizedDraft });
  }

  async function refreshLogicRegistry(): Promise<LogicRegistryResponse | null> {
    try {
      const response = await apiGet<LogicRegistryResponse>(withProjectIdQuery("/api/logic/functions", currentProjectId));
      setLogicRegistry(response);
      return response;
    } catch {
      setNotice(i18n.t("logic.runLoadFailed"));
      return null;
    }
  }

  async function handleDraftPublished(draft: LogicDraftRecord): Promise<void> {
    const normalizedDraft = normalizeLogicDraftRecord(draft);
    const baseConfig = defaultDraftBuilderConfig(i18n, modelOptions, defaultModel);
    await refreshLogicRegistry();
    await refreshCurrentProjectLogicDrafts();
    setActiveFunctionId(null);
    setActiveDraftDefinition(normalizedDraft.definition);
    setDraftConfig(
      draftBuilderConfigFromRecord(normalizedDraft.config, modelOptions) ??
        draftBuilderConfigFromDefinition(normalizedDraft.definition, baseConfig, modelOptions)
    );
    setLoadedDraft(normalizedDraft);
    setBuilderStage(builderStageFromDraftDefinition(normalizedDraft.definition));
    setNotice(i18n.t("logic.publishReadyTag"));
    setMode("builder");
    onSelect({ type: "logicDraft", id: normalizedDraft.draftId, payload: normalizedDraft });
  }

  function handleDraftDeleted(draft: LogicDraftRecord, deletedCurrent: boolean) {
    setProjectDrafts((current) => current.filter((item) => item.draftId !== draft.draftId));
    setNotice(i18n.t("logic.draftDeleted", { title: logicDisplayText(draft.title, i18n, draft.draftId) }));
    if (!deletedCurrent) return;
    setMode("home");
    setActiveFunctionId(null);
    setActiveDraftDefinition(null);
    setLoadedDraft(null);
    onSelect(null);
    void refreshLogicRegistry();
  }

  function handleDraftDefinitionChange(definition: LogicFunctionDefinition) {
    const normalizedDefinition = normalizeConditionActionBranchPlacements(definition);
    setActiveDraftDefinition(normalizedDefinition);
    setLoadedDraft((current) => current ? { ...current, title: normalizedDefinition.title, definition: normalizedDefinition } : current);
  }

  function handleDraftSaved(draft: LogicDraftRecord) {
    const normalizedDraft = normalizeLogicDraftRecord(draft);
    setProjectDrafts((current) => [
      normalizedDraft,
      ...current.filter((item) => item.draftId !== normalizedDraft.draftId)
    ]);
    setLoadedDraft((current) => current?.draftId === normalizedDraft.draftId ? normalizedDraft : current);
    setActiveDraftDefinition((current) => current?.id === normalizedDraft.definition.id ? normalizedDraft.definition : current);
  }

  function startDraftStage(stage: LogicBuilderStage) {
    setActiveDraftDefinition((current) =>
      addStageBlockToDraftDefinition(current ?? draftLogicFunctionDefinition, stage, defaultModel)
    );
    setLoadedDraft(null);
    setBuilderStage(stage);
    if (stage === "useLlm" || stage === "semanticSearch") {
      setDraftConfig(defaultDraftBuilderConfig(i18n, modelOptions, defaultModel));
    }
  }

  function addDraftInput() {
    setLoadedDraft(null);
    setActiveDraftDefinition((current) =>
      addInputToDraftDefinition(
        ensureDraftDefinitionForStage(builderStage, current),
        ""
      )
    );
  }

  function addDraftControlFlowBlock(kind: LogicBuilderAddBlockKind) {
    setLoadedDraft(null);
    setActiveDraftDefinition((current) =>
      addBuilderBlockToDraftDefinition(ensureDraftDefinitionForStage(builderStage, current), kind)
    );
  }

  function addDraftFunctionBlock(selectedFunction: LogicFunctionDefinition) {
    setLoadedDraft(null);
    setActiveDraftDefinition((current) =>
      addBuilderBlockToDraftDefinition(
        ensureDraftDefinitionForStage(builderStage, current),
        "execute_function",
        selectedFunction
      )
    );
  }

  function addDraftActionBlock(action: ActionType, placement?: LogicActionBlockPlacement) {
    setLoadedDraft(null);
    setActiveDraftDefinition((current) =>
      addActionBlockToDraftDefinition(ensureDraftDefinitionForStage(builderStage, current), action, placement)
    );
  }

  function copyDraftLogicBlock(blockId: string) {
    const definition = ensureDraftDefinitionForStage(builderStage, activeDraftDefinition);
    const clipboard = copyLogicBlockFromDraftDefinition(definition, blockId);
    if (clipboard) setLogicBlockClipboard(clipboard);
  }

  function pasteDraftLogicBlock(placement?: LogicActionBlockPlacement) {
    if (!logicBlockClipboard) return;
    setLoadedDraft(null);
    setActiveDraftDefinition((current) =>
      pasteLogicBlockClipboardIntoDraftDefinition(
        ensureDraftDefinitionForStage(builderStage, current),
        logicBlockClipboard,
        placement
      )
    );
  }

  function removeDraftInput(index: number) {
    setLoadedDraft(null);
    setActiveDraftDefinition((current) =>
      removeInputFromDraftDefinition(ensureDraftDefinitionForStage(builderStage, current), index)
    );
  }

  function reorderDraftInput(fromIndex: number, toIndex: number) {
    setLoadedDraft(null);
    setActiveDraftDefinition((current) =>
      reorderInputInDraftDefinition(ensureDraftDefinitionForStage(builderStage, current), fromIndex, toIndex)
    );
  }

  function updateDraftBlockLabel(blockId: string, label: string) {
    setLoadedDraft(null);
    setActiveDraftDefinition((current) =>
      updateBlockLabelInDraftDefinition(ensureDraftDefinitionForStage(builderStage, current), blockId, label)
    );
  }

  function updateDraftBlockCondition(blockId: string, condition: string) {
    setLoadedDraft(null);
    setActiveDraftDefinition((current) =>
      updateBlockConditionInDraftDefinition(ensureDraftDefinitionForStage(builderStage, current), blockId, condition)
    );
  }

  function updateDraftBlockConfiguration(
    blockId: string,
    blockPatch: Partial<LogicBlockDefinition>,
    outputPatch?: Partial<LogicParameterDefinition>
  ) {
    setLoadedDraft(null);
    setActiveDraftDefinition((current) =>
      updateBlockConfigurationInDraftDefinition(
        ensureDraftDefinitionForStage(builderStage, current),
        blockId,
        blockPatch,
        outputPatch
      )
    );
  }

  function updateDraftBlockLoopConfiguration(blockId: string, patch: Partial<NonNullable<LogicBlockDefinition["loop"]>>) {
    setLoadedDraft(null);
    setActiveDraftDefinition((current) =>
      updateBlockLoopConfigurationInDraftDefinition(ensureDraftDefinitionForStage(builderStage, current), blockId, patch)
    );
  }

  function updateDraftBlockInputRefs(blockId: string, inputRefs: string[]) {
    setLoadedDraft(null);
    setActiveDraftDefinition((current) =>
      updateBlockInputRefsInDraftDefinition(ensureDraftDefinitionForStage(builderStage, current), blockId, inputRefs)
    );
  }

  function updateDraftActionInputBinding(blockId: string, parameterId: string, valueRef: string) {
    setLoadedDraft(null);
    setActiveDraftDefinition((current) =>
      updateActionInputBindingInDraftDefinition(ensureDraftDefinitionForStage(builderStage, current), blockId, parameterId, valueRef)
    );
  }

  function updateDraftInput(index: number, patch: LogicInputPatch) {
    setLoadedDraft(null);
    setActiveDraftDefinition((current) =>
      updateInputInDraftDefinition(ensureDraftDefinitionForStage(builderStage, current), index, patch)
    );
  }

  async function runPreview(
    definition: LogicFunctionDefinition,
    options: { draft?: boolean; functionId?: string } & LogicRunOptions = {}
  ): Promise<LogicFunctionRunRecord | null> {
    const runnableDefinition = normalizeConditionActionBranchPlacements(definition);
    if (runnableDefinition !== definition) {
      setActiveDraftDefinition(runnableDefinition);
      setLoadedDraft((current) => current ? { ...current, title: runnableDefinition.title, definition: runnableDefinition } : current);
    }
    setRunningFunctionId(runnableDefinition.id);
    setNotice(null);
    try {
      const payload = {
        input: options.input ?? {},
        mode: options.mode ?? runnableDefinition.execution.defaultMode,
        dryRun: options.dryRun ?? false
      };
      const result = options.draft
        ? await apiPost<LogicFunctionPreviewResponse>(withProjectIdQuery("/api/logic/previews", currentProjectId), {
            ...payload,
            function: runnableDefinition
          })
        : await apiPost<LogicFunctionRunResponse>(withProjectIdQuery("/api/logic/runs", currentProjectId), {
            ...payload,
            functionId: options.functionId ?? runnableDefinition.id
          });
      if (!options.draft) {
        setRuns((current) => [result.run, ...current.filter((run) => run.runId !== result.run.runId)].slice(0, 20));
      }
      setActiveFunctionId(options.functionId ?? runnableDefinition.id);
      setNotice(i18n.t("logic.runCompleted", { status: i18n.status(result.run.status) }));
      onSelect({ type: "logicRun", id: result.run.runId, payload: result.run });
      return result.run;
    } catch {
      setNotice(i18n.t("logic.runFailed"));
      return null;
    } finally {
      setRunningFunctionId(null);
    }
  }

  async function runEvalSuite(suite: LogicEvalSuiteDefinition): Promise<LogicEvalRunRecord | null> {
    const evalFunction = activeFunction ?? functions.find((definition) => definition.id === suite.functionId) ?? null;
    if (!evalFunction) return null;
    setRunningEvalSuiteId(suite.id);
    setNotice(null);
    try {
      const result = await apiPost<LogicEvalSuiteRunResponse>(withProjectIdQuery("/api/logic/eval-runs", currentProjectId), {
        suiteId: suite.id,
        functionId: evalFunction.id,
        mode: evalFunction.execution.defaultMode,
        dryRun: false
      });
      setEvalRuns((current) => [result.evalRun, ...current.filter((run) => run.evalRunId !== result.evalRun.evalRunId)].slice(0, 20));
      setRuns((current) => [
        ...result.functionRuns,
        ...current.filter((run) => !result.functionRuns.some((item) => item.runId === run.runId))
      ].slice(0, 20));
      setNotice(i18n.t("logic.evalRunCompleted", {
        passed: i18n.number(result.evalRun.summary.passed),
        total: i18n.number(result.evalRun.summary.total)
      }));
      onSelect({ type: "logicEvalRun", id: result.evalRun.evalRunId, payload: result.evalRun });
      return result.evalRun;
    } catch {
      setNotice(i18n.t("logic.evalRunFailed"));
      return null;
    } finally {
      setRunningEvalSuiteId(null);
    }
  }

  if (mode === "builder") {
    const draftDefinition = activeDraftDefinition ?? draftLogicFunctionDefinition;
    const builderDefinition = applyDraftBuilderConfig(localizeDraftDefinition(draftDefinition, i18n), draftConfig, i18n);
    const semanticSearch = builderStage === "semanticSearch";
    const useLlm = builderStage === "useLlm";
    const initial = !semanticSearch && !useLlm;
    return (
      <Suspense fallback={(
        <div className="aip-logic-loading-state" role="status">
          <Spinner size={24} />
        </div>
      )}>
        <LazyLogicBuilder
        definition={builderDefinition}
        draftConfig={draftConfig}
        draftLoadRevision={draftLoadRevision}
        initial={initial}
        loadedDraft={loadedDraft}
        semanticSearch={semanticSearch}
        useLlm={useLlm}
        ontology={ontology}
        running={runningFunctionId === builderDefinition.id}
        runningEvalSuiteId={runningEvalSuiteId}
        evalSuites={activeEvalSuites}
        actionTypes={actionTypes}
        canPasteBlock={Boolean(logicBlockClipboard)}
        functionDefinitions={functions.filter((definition) => definition.id !== builderDefinition.id)}
        modelOptions={modelOptions}
        projectId={currentProjectId}
        projectName={projectContext?.name ?? i18n.t("logic.createDialogNoProject")}
        executionHistory={{ functionId: activeFunction?.id ?? loadedDraft?.publishedFunctionId ?? activeDraftDefinition?.id ?? null, runs, evalRuns, loadingRuns, loadingEvalRuns }}
        onRun={(options) => runPreview(builderDefinition, { ...options, draft: true })}
        onRunConfigured={(options) => runPreview(builderDefinition, {
          ...options,
          draft: false,
          functionId: loadedDraft?.publishedFunctionId
        })}
        onRunEvalSuite={runEvalSuite}
        onAddSemanticSearch={() => startDraftStage("semanticSearch")}
        onAddUseLlm={() => startDraftStage("useLlm")}
        onAddControlFlowBlock={addDraftControlFlowBlock}
        onAddFunction={addDraftFunctionBlock}
        onAddAction={addDraftActionBlock}
        onAddInput={addDraftInput}
        onCopyBlock={copyDraftLogicBlock}
        onDraftConfigChange={(patch) => setDraftConfig((current) => ({ ...current, ...patch }))}
        onDraftDefinitionChange={handleDraftDefinitionChange}
        onLoadDraft={openLogicDraft}
        onCreateActionType={onCreateActionType}
        onOpenAipControl={onOpenAipControl}
        onOpenWorkflowLineage={onOpenWorkflowLineage
          ? () => onOpenWorkflowLineage(builderDefinition.id)
          : undefined}
        onUpdateBlockLabel={updateDraftBlockLabel}
        onUpdateBlockCondition={updateDraftBlockCondition}
        onUpdateBlockConfiguration={updateDraftBlockConfiguration}
        onUpdateBlockInputRefs={updateDraftBlockInputRefs}
        onUpdateBlockLoopConfiguration={updateDraftBlockLoopConfiguration}
        onUpdateActionInputBinding={updateDraftActionInputBinding}
        onRemoveInput={removeDraftInput}
        onReorderInput={reorderDraftInput}
        onDraftPublished={handleDraftPublished}
        onDraftDeleted={handleDraftDeleted}
        onDraftSaved={handleDraftSaved}
        onUpdateInput={updateDraftInput}
        onProjectHome={openLogicHome}
        onPasteBlock={pasteDraftLogicBlock}
        />
      </Suspense>
    );
  }

  if (!effectiveLogic) {
    if (loading) {
      return (
        <div className="aip-logic-loading-state" role="status">
          <Spinner size={24} />
          <span>{i18n.t("logic.projectLogicLoading")}</span>
        </div>
      );
    }
    return <EmptyState title={i18n.t("logic.unavailableTitle")} description={error ?? i18n.t("logic.unavailableDescription")} />;
  }

  return (
    <AipLogicHomeView
      actions={(
        <AipLogicHomeContextActions
          createLabel={i18n.t("logic.createNew")}
          search={search}
          searchPlaceholder={i18n.t("logic.searchPlaceholder")}
          onCreate={createLogic}
          onSearchChange={setSearch}
        />
      )}
      actorDisplayNames={actorDisplayNames}
      createDialog={createDialog}
      createDialogFileNameSuggestions={createDialogFileNameSuggestions}
      currentProjectDisplayPath={currentProjectDisplayPath}
      currentProjectId={currentProjectId}
      displayedLogicRows={displayedLogicRows}
      displayedNotice={displayedNotice}
      emptyLogicDescription={emptyLogicDescription}
      emptyLogicTitle={emptyLogicTitle}
      functionView={functionView}
      loadingProjectLogic={loadingProjectLogic}
      noticeIntent={noticeIntent}
      projectContext={projectContext}
      runs={runs}
      onCloseCreateDialog={closeCreateDialog}
      onCreateLogic={createLogic}
      onFunctionViewChange={setFunctionView}
      onOpenFunction={openFunction}
      onOpenLogicDraft={openLogicDraft}
      onSubmitCreateDialog={submitCreateDialog}
      onUpdateCreateDialog={updateCreateDialog}
    />
  );
}




function initialLogicMode(): LogicMode {
  if (typeof window === "undefined") return "home";
  return aipLogicModeFromUrl(window.location.href);
}

function initialAipLogicRouteTarget(): AipLogicRouteTarget | null {
  return typeof window === "undefined" ? null : parseAipLogicRouteTarget(window.location.href);
}

function syncLogicModeToUrl(mode: LogicMode) {
  if (typeof window === "undefined") return;
  window.history.replaceState(null, "", aipLogicModeUrl(window.location.href, mode));
}
