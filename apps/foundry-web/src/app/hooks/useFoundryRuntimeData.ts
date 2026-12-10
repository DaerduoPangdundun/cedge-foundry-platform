import { useEffect, useRef, useState, type SetStateAction } from "react";
import { ApiError, apiGet } from "../../shared/api";
import { withProjectIdQuery } from "../../shared/project-query";
import { TOOLBOX_REGISTRY_PATH } from "../../shared/tool-registry";
import type {
  ActionType,
  ActionTypeRegistryResponse,
  AiDesignResponse,
  FileExplorerRecord,
  FoundryConfigWorkspaceResponse,
  FoundryData,
  HealthResponse,
  LogicRegistryResponse,
  LocalObjectType,
  OntologyCatalogResponse,
  OntologyRegistryResponse,
  PlatformRuntimeResponse,
  RuntimeCapabilitiesResponse,
  SectionId,
  ToolboxResponse
} from "../../shared/types";
import {
  hasRuntimeCapability,
  hasRuntimeService
} from "../../shared/runtime-capabilities";
import { upsertDraftObject } from "../../shared/foundry-draft-collection";
import {
  emptyFoundryData,
  type OntologyRouteDependency
} from "../AppModel";
import {
  readLocalDraftObjects,
  replaceDraftObjectsForProject
} from "../OntologyWorkspaceModel";
import { FoundryRuntimeRequestCoordinator } from "./foundryRuntimeRequestCoordinator";

export const FOUNDRY_RUNTIME_LOAD_TIMEOUT_MS = 10_000;
export const FOUNDRY_ONTOLOGY_LOAD_TIMEOUT_MS = 30_000;
export const FOUNDRY_ONTOLOGY_LOAD_RETRY_DELAY_MS = 350;

type FoundryRuntimeDataPatch = Partial<FoundryData>;
type FoundryRuntimeDataScope = { projectId: string; branchId: string };
const EMPTY_LOCAL_DRAFTS: LocalObjectType[] = [];
export type FoundryRuntimeDataDependency =
  | "runtimeCapabilities"
  | "health"
  | "design"
  | "ontology"
  | "actions"
  | "toolboxes"
  | "foundryConfig"
  | "dataConnection"
  | "logic"
  | "aipControl"
  | "applicationRegistry"
  | "assetGraph";

const PROJECT_SCOPED_RUNTIME_DATA_DEPENDENCIES = new Set<FoundryRuntimeDataDependency>([
  "runtimeCapabilities",
  "design",
  "ontology",
  "actions",
  "foundryConfig",
  "dataConnection",
  "logic",
  "applicationRegistry",
  "assetGraph"
]);

const SECTION_CRITICAL_RUNTIME_DATA_DEPENDENCIES: Record<SectionId, readonly FoundryRuntimeDataDependency[]> = {
  overview: ["runtimeCapabilities", "health", "ontology", "actions", "foundryConfig"],
  files: ["runtimeCapabilities", "health"],
  datasetPreview: ["runtimeCapabilities", "health", "foundryConfig"],
  resourceManagement: ["runtimeCapabilities", "health", "aipControl"],
  controlPanel: ["runtimeCapabilities", "health"],
  aipLogic: ["runtimeCapabilities", "health", "logic", "ontology", "actions", "aipControl"],
  agentStudio: ["runtimeCapabilities", "health", "aipControl", "logic", "actions", "design"],
  notepad: ["runtimeCapabilities", "health"],
  marketplace: ["runtimeCapabilities", "health"],
  dataConnection: ["runtimeCapabilities", "health", "dataConnection"],
  pipeline: ["runtimeCapabilities", "health", "dataConnection"],
  modelStudio: ["runtimeCapabilities", "health"],
  sqlStudio: ["runtimeCapabilities", "health", "dataConnection", "aipControl"],
  workflowLineage: ["runtimeCapabilities", "health", "ontology", "actions", "dataConnection", "foundryConfig"],
  machinery: ["runtimeCapabilities", "health", "ontology", "actions"],
  vertex: ["runtimeCapabilities", "health", "ontology"],
  analysis: ["runtimeCapabilities", "health", "ontology", "design", "dataConnection"],
  workshop: ["runtimeCapabilities", "health"],
  cad: ["runtimeCapabilities", "health"],
  map: ["runtimeCapabilities", "health", "applicationRegistry"],
  objectExplorer: ["runtimeCapabilities", "health", "ontology", "actions"],
  ontology: ["runtimeCapabilities", "health", "ontology", "actions", "logic", "foundryConfig", "aipControl"],
  code: ["runtimeCapabilities", "health"],
  developerConsole: ["runtimeCapabilities", "health", "applicationRegistry"],
  sources: ["runtimeCapabilities", "health", "ontology", "dataConnection"],
  governance: ["runtimeCapabilities", "health", "design", "foundryConfig", "actions"]
};

export function foundryRuntimeDataDependenciesForSection(section: SectionId): FoundryRuntimeDataDependency[] {
  return [...new Set(SECTION_CRITICAL_RUNTIME_DATA_DEPENDENCIES[section])];
}

export function foundryRuntimeDataDependencyLoaded(
  data: FoundryData,
  dependency: FoundryRuntimeDataDependency,
  hasProjectContext = true
): boolean {
  if (!hasProjectContext && PROJECT_SCOPED_RUNTIME_DATA_DEPENDENCIES.has(dependency)) return true;
  switch (dependency) {
    case "runtimeCapabilities":
      return Boolean(data.runtime);
    case "health":
      return !hasRuntimeCapability(data.runtime, "core.system") || Boolean(data.health);
    case "design":
      return !hasRuntimeService(data.runtime, "ai") || Boolean(data.design);
    case "ontology":
      return !hasRuntimeService(data.runtime, "ontology") || Boolean(data.ontology && data.ontologyCatalog);
    case "actions":
      return !hasRuntimeService(data.runtime, "actions") || Boolean(data.actions);
    case "toolboxes":
      return !hasRuntimeService(data.runtime, "tools") || Boolean(data.toolboxes);
    case "foundryConfig":
      return !hasRuntimeService(data.runtime, "foundryConfig") || Boolean(data.foundryConfig);
    case "dataConnection":
      return !hasRuntimeService(data.runtime, "dataConnection") || Boolean(data.dataConnection);
    case "logic":
      return !hasRuntimeService(data.runtime, "logic") || Boolean(data.logic);
    case "aipControl":
      return !hasRuntimeCapability(data.runtime, "core.aip-control") || Boolean(data.aipControl);
    case "applicationRegistry":
      return !hasRuntimeService(data.runtime, "applications") || Boolean(data.applicationRegistry);
    case "assetGraph":
      return !hasRuntimeCapability(data.runtime, "core.asset-graph") || Boolean(data.assetGraph);
  }
}

export function foundryRuntimeDataDependencyRequestKey(
  dependency: FoundryRuntimeDataDependency,
  requestId: number,
  requestProjectId: string,
  ontologyBranchId = "main"
): string {
  return `${requestId}:${requestProjectId}:${ontologyBranchId}:${dependency}`;
}

export function foundryRuntimeDataRequestScopeKey(
  requestId: number,
  requestProjectId: string,
  ontologyBranchId = "main"
): string {
  return `${requestId}:${requestProjectId}:${ontologyBranchId}`;
}

export function withFoundryRuntimeLoadTimeout<T>(
  load: (signal: AbortSignal) => Promise<T>,
  timeoutMs = FOUNDRY_RUNTIME_LOAD_TIMEOUT_MS,
  parentSignal?: AbortSignal
): Promise<T> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const controller = new AbortController();
    const cleanup = () => {
      clearTimeout(timeoutId);
      parentSignal?.removeEventListener("abort", handleParentAbort);
    };
    const rejectOnce = (error: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const handleParentAbort = () => {
      const reason = parentSignal?.reason ?? new DOMException("Runtime data request aborted", "AbortError");
      controller.abort(reason);
      rejectOnce(reason);
    };
    const timeoutId = setTimeout(() => {
      if (settled) return;
      const error = new Error(`Runtime data request timed out after ${timeoutMs} ms`);
      controller.abort(error);
      settled = true;
      cleanup();
      reject(new Error(`Runtime data request timed out after ${timeoutMs} ms`));
    }, timeoutMs);

    if (parentSignal?.aborted) {
      handleParentAbort();
      return;
    }
    parentSignal?.addEventListener("abort", handleParentAbort, { once: true });
    Promise.resolve().then(() => {
      if (controller.signal.aborted) {
        throw controller.signal.reason ?? new DOMException("Runtime data request aborted", "AbortError");
      }
      return load(controller.signal);
    }).then(
      (value) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      },
      rejectOnce
    );
  });
}

export function foundryRuntimeDataLoadIsRetryable(error: unknown): boolean {
  if (!(error instanceof ApiError)) {
    return !(error instanceof DOMException && error.name === "AbortError");
  }
  return error.status === 408 || error.status === 429 || error.status >= 500;
}

export async function withFoundryRuntimeLoadRetry<T>(
  load: (signal?: AbortSignal) => Promise<T>,
  maxAttempts = 2,
  delayMs = FOUNDRY_ONTOLOGY_LOAD_RETRY_DELAY_MS,
  signal?: AbortSignal
): Promise<T> {
  const attempts = Math.max(1, maxAttempts);
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await load(signal);
    } catch (error) {
      if (signal?.aborted || attempt >= attempts || !foundryRuntimeDataLoadIsRetryable(error)) throw error;
      if (delayMs > 0) {
        await new Promise<void>((resolve, reject) => {
          const timeoutId = setTimeout(() => {
            signal?.removeEventListener("abort", handleAbort);
            resolve();
          }, delayMs);
          const handleAbort = () => {
            clearTimeout(timeoutId);
            reject(signal?.reason ?? new DOMException("Runtime data retry aborted", "AbortError"));
          };
          if (signal?.aborted) {
            handleAbort();
            return;
          }
          signal?.addEventListener("abort", handleAbort, { once: true });
        });
      }
    }
  }
  throw new Error("Runtime data retry loop exhausted unexpectedly");
}

export function foundryRuntimeDataDependencyLabel(dependency: FoundryRuntimeDataDependency): string {
  switch (dependency) {
    case "runtimeCapabilities":
      return "Runtime capabilities";
    case "health":
      return "Health";
    case "design":
      return "Design registry";
    case "ontology":
      return "Ontology registry";
    case "actions":
      return "Action registry";
    case "toolboxes":
      return "Toolbox registry";
    case "foundryConfig":
      return "Foundry Config";
    case "dataConnection":
      return "Data Connection registry";
    case "logic":
      return "Logic registry";
    case "aipControl":
      return "Control Panel settings";
    case "applicationRegistry":
      return "Application registry";
    case "assetGraph":
      return "Asset graph";
  }
}

export function foundryRuntimeDataDependencyErrorMessage(
  dependency: FoundryRuntimeDataDependency,
  error: unknown
): string {
  const label = foundryRuntimeDataDependencyLabel(dependency);
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return `${label} requires a signed-in session. Sign in again to load this project data.`;
    }
    if (error.status === 403) {
      return `${label} is blocked by project access for this account: ${error.message}`;
    }
    return `${label} failed to load: ${error.message}`;
  }
  return `${label} failed to load: ${error instanceof Error ? error.message : "Unknown error"}`;
}

async function loadRuntimeMetadata(signal: AbortSignal): Promise<PlatformRuntimeResponse | null> {
  return withFoundryRuntimeLoadTimeout(
    (requestSignal) => apiGet<PlatformRuntimeResponse>("/api/runtime", { retry: false, signal: requestSignal }),
    FOUNDRY_RUNTIME_LOAD_TIMEOUT_MS,
    signal
  ).catch(() => null);
}

export function platformRuntimeWithCapabilities(
  runtime: PlatformRuntimeResponse,
  capabilities: RuntimeCapabilitiesResponse | null
): PlatformRuntimeResponse {
  return capabilities
    ? {
        ...runtime,
        capabilityDescriptors: capabilities.capabilities ?? runtime.capabilityDescriptors,
        businessCapabilities: capabilities.businessCapabilities ?? runtime.businessCapabilities,
        businessCapabilityValidation: capabilities.businessCapabilityValidation ?? runtime.businessCapabilityValidation
      }
    : runtime;
}

export function mergeFoundryRuntimeDataPatch(
  current: FoundryData,
  patch: FoundryRuntimeDataPatch
): FoundryData {
  return { ...current, ...patch };
}

export function foundryRuntimeDataForRuntimeRefresh(
  current: FoundryData,
  runtime: PlatformRuntimeResponse | null,
  preserveProjectData: boolean,
  preserveBranchData = preserveProjectData
): FoundryData {
  const next = { ...emptyFoundryData(), runtime };
  if (!runtime) return next;

  if (hasRuntimeCapability(runtime, "core.system")) next.health = current.health;
  if (hasRuntimeService(runtime, "tools")) next.toolboxes = current.toolboxes;
  if (hasRuntimeCapability(runtime, "core.aip-control")) next.aipControl = current.aipControl;

  if (!preserveProjectData) return next;

  if (hasRuntimeService(runtime, "ontology")) {
    next.ontology = current.ontology;
    next.ontologyCatalog = current.ontologyCatalog;
  }
  if (hasRuntimeService(runtime, "actions")) next.actions = current.actions;
  if (hasRuntimeService(runtime, "ai")) next.design = current.design;
  if (preserveBranchData && hasRuntimeService(runtime, "foundryConfig")) next.foundryConfig = current.foundryConfig;
  if (hasRuntimeService(runtime, "dataConnection")) next.dataConnection = current.dataConnection;
  if (hasRuntimeService(runtime, "logic")) next.logic = current.logic;
  if (hasRuntimeService(runtime, "applications")) next.applicationRegistry = current.applicationRegistry;
  if (hasRuntimeCapability(runtime, "core.asset-graph")) next.assetGraph = current.assetGraph;

  return next;
}

export function useFoundryRuntimeData(options: {
  projectContext: FileExplorerRecord | null;
  projectContextInitialized: boolean;
  section: SectionId;
  ontologyBranchId?: string;
  loadRequestIdRef: { current: number };
  isCurrentLoadRequest: (requestId: number, projectId: string) => boolean;
  isCurrentProjectScope: (projectId: string) => boolean;
}) {
  const projectId = options.projectContext?.id ?? "";
  const branchId = options.ontologyBranchId ?? "main";
  const [data, setData] = useState<FoundryData>(emptyFoundryData);
  const [dataScope, setDataScope] = useState<FoundryRuntimeDataScope | null>(null);
  const [settledOntologyRouteLoads, setSettledOntologyRouteLoads] = useState<Partial<Record<OntologyRouteDependency, number>>>({});
  const activeBranchRef = useRef(branchId);
  activeBranchRef.current = branchId;
  const runtimeScopeLoaded = dataScope?.projectId === projectId && dataScope.branchId === branchId;
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [localDraftsByBranch, setLocalDraftsByBranch] = useState(() => new Map([["main", readLocalDraftObjects()]]));
  const localDraftObjects = localDraftsByBranch.get(branchId) ?? EMPTY_LOCAL_DRAFTS;
  const [draftActionTypes, setDraftActionTypes] = useState<ActionType[]>([]);
  const [dirty, setDirty] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const dependencyRequestsRef = useRef(new FoundryRuntimeRequestCoordinator<FoundryRuntimeDataDependency>());
  const runtimeMetadataControllerRef = useRef<AbortController | null>(null);
  const errorDependencyRef = useRef<FoundryRuntimeDataDependency | null>(null);

  function setLocalDraftObjects(update: SetStateAction<LocalObjectType[]>) {
    setLocalDraftsByBranch((current) => {
      const branchDrafts = current.get(branchId) ?? EMPTY_LOCAL_DRAFTS;
      const updated = typeof update === "function" ? update(branchDrafts) : update;
      return new Map(current).set(branchId, updated);
    });
  }

  const reportDependencyError = (dependency: FoundryRuntimeDataDependency, caught: unknown) => {
    errorDependencyRef.current = dependency;
    setError(foundryRuntimeDataDependencyErrorMessage(dependency, caught));
  };

  const clearDependencyError = (dependency: FoundryRuntimeDataDependency) => {
    if (errorDependencyRef.current !== dependency) return;
    errorDependencyRef.current = null;
    setError(null);
  };

  const optionalGet = <T,>(
    enabled: boolean,
    path: string,
    signal: AbortSignal,
    options?: {
      dependency?: FoundryRuntimeDataDependency;
      reportError?: boolean;
      retryAttempts?: number;
      retryDelayMs?: number;
      timeoutMs?: number;
    }
  ): Promise<T | null> => {
    if (!enabled) return Promise.resolve(null);
    const request = (retrySignal?: AbortSignal) => withFoundryRuntimeLoadTimeout(
      (requestSignal) => apiGet<T>(path, { retry: false, signal: requestSignal }),
      options?.timeoutMs,
      retrySignal
    );
    return withFoundryRuntimeLoadRetry(
      request,
      options?.retryAttempts ?? 1,
      options?.retryDelayMs,
      signal
    ).then((value) => {
      if (signal.aborted) return null;
      if (options?.reportError && options.dependency) clearDependencyError(options.dependency);
      return value;
    }).catch((error) => {
      if (signal.aborted) return null;
      if (options?.reportError && options.dependency) {
        reportDependencyError(options.dependency, error);
      }
      return null;
    });
  };

  const applyPatch = (
    requestId: number,
    requestProjectId: string,
    patch: FoundryRuntimeDataPatch,
    signal?: AbortSignal
  ) => {
    if (signal?.aborted || !options.isCurrentLoadRequest(requestId, requestProjectId)) return;
    setData((current) => mergeFoundryRuntimeDataPatch(current, patch));
  };

  function markOntologyRouteLoadSettled(
    dependency: OntologyRouteDependency,
    requestId: number,
    requestProjectId: string,
    signal: AbortSignal
  ) {
    if (signal.aborted || !options.isCurrentLoadRequest(requestId, requestProjectId)) return;
    setSettledOntologyRouteLoads(current => ({ ...current, [dependency]: requestId }));
  }

  const applyFoundryConfig = async (
    requestId: number,
    requestProjectId: string,
    foundryConfig: FoundryConfigWorkspaceResponse | null,
    signal: AbortSignal
  ): Promise<void> => {
    if (!foundryConfig || signal.aborted || !options.isCurrentLoadRequest(requestId, requestProjectId)) return;
    const { draftActionTypesFromWorkspace, draftObjectsFromWorkspace } = await import("../../shared/foundry-draft-model");
    if (signal.aborted || !options.isCurrentLoadRequest(requestId, requestProjectId)) return;
    const backendDraftObjects = draftObjectsFromWorkspace(foundryConfig);
    setDraftActionTypes(draftActionTypesFromWorkspace(foundryConfig));
    if (backendDraftObjects.length || foundryConfig) {
      setLocalDraftObjects((current) => {
        return replaceDraftObjectsForProject(current, requestProjectId, backendDraftObjects);
      });
      const latestDraft = backendDraftObjects[0];
      const latestSavedAt = latestDraft?.editedAt ?? foundryConfig.latestPublished?.latestPublishedAt;
      if (typeof latestSavedAt === "string") {
        setSavedAt(latestSavedAt);
      }
      setDirty(false);
    }
    applyPatch(requestId, requestProjectId, { foundryConfig }, signal);
  };

  async function loadRuntimeDataDependency(
    dependency: FoundryRuntimeDataDependency,
    runtime: PlatformRuntimeResponse,
    requestId: number,
    requestProjectId: string,
    reportError: boolean,
    signal: AbortSignal
  ): Promise<void> {
    if (signal.aborted || !options.isCurrentLoadRequest(requestId, requestProjectId)) return;
    if (!requestProjectId && PROJECT_SCOPED_RUNTIME_DATA_DEPENDENCIES.has(dependency)) {
      clearDependencyError(dependency);
      return;
    }
    switch (dependency) {
      case "runtimeCapabilities": {
        const capabilities = await optionalGet<RuntimeCapabilitiesResponse>(
          Boolean(requestProjectId),
          withProjectIdQuery("/api/runtime/capabilities", requestProjectId),
          signal,
          { dependency, reportError }
        );
        if (capabilities) {
          applyPatch(requestId, requestProjectId, { runtime: platformRuntimeWithCapabilities(runtime, capabilities) }, signal);
        }
        return;
      }
      case "health": {
        const health = await optionalGet<HealthResponse>(hasRuntimeCapability(runtime, "core.system"), "/api/health", signal, {
          dependency,
          reportError
        });
        if (health) applyPatch(requestId, requestProjectId, { health }, signal);
        return;
      }
      case "design": {
        const design = await optionalGet<AiDesignResponse>(
          hasRuntimeService(runtime, "ai") && Boolean(requestProjectId),
          withProjectIdQuery("/api/ai/design", requestProjectId),
          signal,
          { dependency, reportError }
        );
        if (design) applyPatch(requestId, requestProjectId, { design }, signal);
        return;
      }
      case "ontology": {
        const enabled = hasRuntimeService(runtime, "ontology");
        const [ontology, ontologyCatalog] = await Promise.all([
          optionalGet<OntologyRegistryResponse>(
            enabled,
            withProjectIdQuery("/api/ontology", requestProjectId),
            signal,
            {
              dependency,
              reportError: false,
              retryAttempts: 2,
              timeoutMs: FOUNDRY_ONTOLOGY_LOAD_TIMEOUT_MS
            }
          ),
          optionalGet<OntologyCatalogResponse>(
            enabled,
            withProjectIdQuery("/api/ontology/catalog", requestProjectId),
            signal,
            {
              dependency,
              reportError: false,
              retryAttempts: 2,
              timeoutMs: FOUNDRY_ONTOLOGY_LOAD_TIMEOUT_MS
            }
          )
        ]);
        if (!signal.aborted && (ontology || ontologyCatalog)) {
          clearDependencyError(dependency);
          applyPatch(requestId, requestProjectId, {
            ...(ontology ? { ontology } : {}),
            ...(ontologyCatalog ? { ontologyCatalog } : {})
          }, signal);
        } else if (!signal.aborted && enabled && reportError) {
          reportDependencyError(dependency, new Error("Ontology registry and catalog are unavailable."));
        }
        markOntologyRouteLoadSettled(dependency, requestId, requestProjectId, signal);
        return;
      }
      case "actions": {
        const actions = await optionalGet<ActionTypeRegistryResponse>(
          hasRuntimeService(runtime, "actions"),
          withProjectIdQuery("/api/action-types", requestProjectId),
          signal,
          { dependency, reportError }
        );
        if (actions) applyPatch(requestId, requestProjectId, { actions }, signal);
        markOntologyRouteLoadSettled(dependency, requestId, requestProjectId, signal);
        return;
      }
      case "toolboxes": {
        const toolboxes = await optionalGet<ToolboxResponse>(hasRuntimeService(runtime, "tools"), TOOLBOX_REGISTRY_PATH, signal, {
          dependency,
          reportError
        });
        if (toolboxes) applyPatch(requestId, requestProjectId, { toolboxes }, signal);
        return;
      }
      case "foundryConfig": {
        const foundryConfig = await optionalGet<FoundryConfigWorkspaceResponse>(
          hasRuntimeService(runtime, "foundryConfig") && Boolean(requestProjectId),
          withProjectIdQuery("/api/foundry-config/workspace", requestProjectId, options.ontologyBranchId),
          signal,
          { dependency, reportError }
        );
        await applyFoundryConfig(requestId, requestProjectId, foundryConfig, signal);
        markOntologyRouteLoadSettled(dependency, requestId, requestProjectId, signal);
        return;
      }
      case "dataConnection": {
        const dataConnection = await optionalGet<FoundryData["dataConnection"]>(
          hasRuntimeService(runtime, "dataConnection") && Boolean(requestProjectId),
          withProjectIdQuery("/api/data-connection", requestProjectId),
          signal,
          { dependency, reportError }
        );
        if (dataConnection) applyPatch(requestId, requestProjectId, { dataConnection }, signal);
        return;
      }
      case "logic": {
        const logic = await optionalGet<LogicRegistryResponse>(
          hasRuntimeService(runtime, "logic") && Boolean(requestProjectId),
          withProjectIdQuery("/api/logic/functions", requestProjectId),
          signal,
          { dependency, reportError }
        );
        if (logic) applyPatch(requestId, requestProjectId, { logic }, signal);
        markOntologyRouteLoadSettled(dependency, requestId, requestProjectId, signal);
        return;
      }
      case "aipControl": {
        const aipControl = await optionalGet<FoundryData["aipControl"]>(
          hasRuntimeCapability(runtime, "core.aip-control"),
          "/api/aip-control/settings",
          signal,
          { dependency, reportError }
        );
        if (aipControl) applyPatch(requestId, requestProjectId, { aipControl }, signal);
        return;
      }
      case "applicationRegistry": {
        const applicationRegistry = await optionalGet<FoundryData["applicationRegistry"]>(
          hasRuntimeService(runtime, "applications") && Boolean(requestProjectId),
          withProjectIdQuery("/api/apps?limit=50", requestProjectId),
          signal,
          { dependency, reportError }
        );
        if (applicationRegistry) applyPatch(requestId, requestProjectId, { applicationRegistry }, signal);
        return;
      }
      case "assetGraph": {
        const assetGraph = await optionalGet<FoundryData["assetGraph"]>(
          hasRuntimeCapability(runtime, "core.asset-graph") && Boolean(requestProjectId),
          withProjectIdQuery("/api/assets/graph?limit=200", requestProjectId),
          signal,
          { dependency, reportError }
        );
        if (assetGraph) applyPatch(requestId, requestProjectId, { assetGraph }, signal);
        return;
      }
    }
  }

  async function loadRuntimeDataDependencies(
    runtime: PlatformRuntimeResponse,
    requestId: number,
    requestProjectId: string,
    dependencies: readonly FoundryRuntimeDataDependency[],
    reportErrors = false
  ): Promise<void> {
    const branchId = options.ontologyBranchId ?? "main";
    const scopeKey = foundryRuntimeDataRequestScopeKey(requestId, requestProjectId, branchId);
    const loadOnce = (dependency: FoundryRuntimeDataDependency) =>
      dependencyRequestsRef.current.run(
        foundryRuntimeDataDependencyRequestKey(dependency, requestId, requestProjectId, branchId),
        scopeKey,
        dependency,
        (signal) => loadRuntimeDataDependency(dependency, runtime, requestId, requestProjectId, reportErrors, signal)
      );
    await Promise.all(dependencies.map((dependency) =>
      loadOnce(dependency)
    ));
  }

  async function loadSectionRuntimeData(section: SectionId): Promise<void> {
    const dependencies = foundryRuntimeDataDependenciesForSection(section);
    const failedDependency = errorDependencyRef.current;
    if (failedDependency && !dependencies.includes(failedDependency)) {
      clearDependencyError(failedDependency);
    }
    if (!data.runtime || !runtimeScopeLoaded || !options.projectContextInitialized) return;
    const requestProjectId = options.projectContext?.id ?? "";
    const requestId = options.loadRequestIdRef.current;
    dependencyRequestsRef.current.retainOnly(
      foundryRuntimeDataRequestScopeKey(requestId, requestProjectId, options.ontologyBranchId),
      dependencies
    );
    const missingDependencies = dependencies.filter((dependency) =>
      !foundryRuntimeDataDependencyLoaded(data, dependency, Boolean(requestProjectId))
    );
    await loadRuntimeDataDependencies(data.runtime, requestId, requestProjectId, missingDependencies, true);
  }

  async function loadAipControl(): Promise<void> {
    if (!data.runtime || !options.projectContextInitialized) return;
    const requestProjectId = options.projectContext?.id ?? "";
    const requestId = options.loadRequestIdRef.current;
    if (foundryRuntimeDataDependencyLoaded(data, "aipControl", Boolean(requestProjectId))) return;
    await loadRuntimeDataDependencies(data.runtime, requestId, requestProjectId, ["aipControl"], true);
  }

  async function load() {
    const requestProjectId = options.projectContext?.id ?? "";
    const requestId = options.loadRequestIdRef.current + 1;
    options.loadRequestIdRef.current = requestId;
    runtimeMetadataControllerRef.current?.abort();
    dependencyRequestsRef.current.cancelAll();
    const metadataController = new AbortController();
    runtimeMetadataControllerRef.current = metadataController;
    setRefreshing(true);
    errorDependencyRef.current = null;
    setError(null);
    try {
      const runtime = await loadRuntimeMetadata(metadataController.signal);
      if (metadataController.signal.aborted || !options.isCurrentLoadRequest(requestId, requestProjectId)) return;
      const preserveProjectData = dataScope?.projectId === requestProjectId;
      setData((current) => foundryRuntimeDataForRuntimeRefresh(current, runtime, preserveProjectData, runtimeScopeLoaded));
      if (!runtimeScopeLoaded) setDraftActionTypes([]);
      setDataScope({ projectId: requestProjectId, branchId });
    } catch (err) {
      if (options.isCurrentLoadRequest(requestId, requestProjectId)) {
        setError(err instanceof Error ? err.message : "Failed to load configuration");
      }
    } finally {
      if (runtimeMetadataControllerRef.current === metadataController) {
        runtimeMetadataControllerRef.current = null;
      }
      if (!metadataController.signal.aborted && options.loadRequestIdRef.current === requestId) {
        setRefreshing(false);
      }
    }
  }

  useEffect(() => {
    return () => {
      runtimeMetadataControllerRef.current?.abort();
      runtimeMetadataControllerRef.current = null;
      dependencyRequestsRef.current.cancelAll();
    };
  }, [options.projectContext?.id, options.ontologyBranchId]);

  async function refreshFoundryConfig(): Promise<FoundryConfigWorkspaceResponse | null> {
    if (!data.runtime || !options.projectContextInitialized || !hasRuntimeService(data.runtime, "foundryConfig")) return null;
    const requestProjectId = options.projectContext?.id ?? "";
    if (!requestProjectId) return null;
    const requestId = options.loadRequestIdRef.current;
    const isCurrentRequest = () => activeBranchRef.current === branchId
      && options.isCurrentLoadRequest(requestId, requestProjectId);
    if (!isCurrentRequest()) return null;
    const foundryConfig = await apiGet<FoundryConfigWorkspaceResponse>(
      withProjectIdQuery("/api/foundry-config/workspace", requestProjectId, branchId)
    );
    if (!isCurrentRequest()) return null;
    const { draftActionTypesFromWorkspace, draftObjectsFromWorkspace } = await import("../../shared/foundry-draft-model");
    if (!isCurrentRequest()) return null;
    setData((current) => ({ ...current, foundryConfig }));
    const backendDraftObjects = draftObjectsFromWorkspace(foundryConfig);
    setDraftActionTypes(draftActionTypesFromWorkspace(foundryConfig));
    setLocalDraftObjects((current) => {
      return replaceDraftObjectsForProject(current, requestProjectId, backendDraftObjects);
    });
    const latestDraft = backendDraftObjects[0];
    if (latestDraft?.editedAt) {
      setSavedAt(latestDraft.editedAt);
    }
    return foundryConfig;
  }

  async function refreshOntologyRegistry(): Promise<OntologyRegistryResponse | null> {
    if (!data.runtime || !options.projectContextInitialized || !hasRuntimeService(data.runtime, "ontology")) return null;
    const requestProjectId = options.projectContext?.id ?? "";
    const [ontology, ontologyCatalog] = await Promise.all([
      apiGet<OntologyRegistryResponse>(withProjectIdQuery("/api/ontology", requestProjectId)).catch(() => null),
      apiGet<OntologyCatalogResponse>(withProjectIdQuery("/api/ontology/catalog", requestProjectId)).catch(() => null)
    ]);
    if (!options.isCurrentProjectScope(requestProjectId)) return null;
    if (ontology || ontologyCatalog) {
      setData((current) => ({
        ...current,
        ...(ontology ? { ontology } : {}),
        ...(ontologyCatalog ? { ontologyCatalog } : {})
      }));
    }
    return ontology;
  }

  async function refreshActionTypeRegistry(): Promise<ActionTypeRegistryResponse | null> {
    if (!data.runtime || !options.projectContextInitialized || !hasRuntimeService(data.runtime, "actions")) return null;
    const requestProjectId = options.projectContext?.id ?? "";
    const actions = await apiGet<ActionTypeRegistryResponse>(
      withProjectIdQuery("/api/action-types", requestProjectId)
    ).catch(() => null);
    if (!options.isCurrentProjectScope(requestProjectId)) return null;
    if (actions) {
      setData((current) => ({ ...current, actions }));
    }
    return actions;
  }

  async function refreshLogicRegistry(): Promise<LogicRegistryResponse | null> {
    if (!data.runtime || !options.projectContextInitialized || !hasRuntimeService(data.runtime, "logic")) return null;
    const requestProjectId = options.projectContext?.id ?? "";
    if (!requestProjectId) return null;
    const logic = await apiGet<LogicRegistryResponse>(
      withProjectIdQuery("/api/logic/functions", requestProjectId)
    ).catch(() => null);
    if (!options.isCurrentProjectScope(requestProjectId)) return null;
    if (logic) {
      setData((current) => ({ ...current, logic }));
    }
    return logic;
  }

  async function refreshOntologyManager(): Promise<void> {
    if (!data.runtime || !options.projectContextInitialized) return;
    const requestProjectId = options.projectContext?.id ?? "";
    setRefreshing(true);
    try {
      await Promise.all([
        refreshOntologyRegistry(),
        refreshActionTypeRegistry(),
        refreshLogicRegistry(),
        hasRuntimeService(data.runtime, "foundryConfig")
          ? refreshFoundryConfig().catch(() => null)
          : Promise.resolve(null)
      ]);
    } finally {
      if (options.isCurrentProjectScope(requestProjectId)) {
        setRefreshing(false);
      }
    }
  }

  function rememberDraftObject(objectType: LocalObjectType) {
    setLocalDraftObjects((items) => {
      return upsertDraftObject(items, objectType);
    });
  }

  const failedDependency = errorDependencyRef.current;
  const sectionError = failedDependency && !foundryRuntimeDataDependenciesForSection(options.section).includes(failedDependency)
    ? null
    : error;

  return {
    data: runtimeScopeLoaded || !data.foundryConfig ? data : { ...data, foundryConfig: null },
    draftActionTypes: runtimeScopeLoaded ? draftActionTypes : [],
    dirty,
    error: sectionError,
    load,
    loadAipControl,
    loadSectionRuntimeData,
    localDraftObjects,
    ontologyRouteDependencySettled: (dependency: OntologyRouteDependency) =>
      settledOntologyRouteLoads[dependency] === options.loadRequestIdRef.current,
    refreshActionTypeRegistry,
    refreshFoundryConfig,
    refreshLogicRegistry,
    refreshOntologyManager,
    refreshOntologyRegistry,
    refreshing,
    rememberDraftObject,
    runtimeScopeLoaded,
    savedAt,
    setData,
    setDirty,
    setLocalDraftObjects,
    setRefreshing,
    setSavedAt
  };
}
