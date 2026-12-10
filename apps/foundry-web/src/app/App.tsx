import { OntologyProductContextSlots } from "./shell/OntologyProductContextSlots";
import { Button, Callout, Spinner, Tag } from "@blueprintjs/core";
import { platformAccountMeetsAccessPolicy } from "#shared/identity";
import type { PlatformApplicationResponse } from "#shared/applications";
import type { OntologyWorkingStateResponse } from "#shared/ontology";
import { ontologyScopedResourceKey } from "#shared/ontology";
import { projectBindingFromUnknown } from "../shared/project-binding-model";
import { ontologyCatalogObjectDefinitions } from "../shared/ontology-definition-selection";
import type { SqlStudioWorkspaceResponse } from "#shared/sql-studio";
import { Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { WorkflowLineageLoading } from "../features/workflow-lineage/loading/WorkflowLineageLoading";
import { apiGet } from "../shared/api";
import { createWorkspaceSelectionCommitter } from "./workspaceSelectionCommit";
import { businessCapabilitiesForSelection } from "../shared/business-capabilities";
import {
  PROJECT_CONTEXT_STORAGE_KEY,
  readStorageItem
} from "../shared/constants";
import type { I18nApi } from "../i18n";
import { I18nProvider } from "../i18n/context";
import { preloadRegisteredSection, renderRegisteredSection } from "./shell/section-renderers";
import { isFullPageSection, isHomeSection, isPlatformSection, shouldCollapseProductRail } from "../shared/section-registry";
import type {
  ActionDetailTab,
  FileExplorerRecord,
  FoundryConfigDraftResponse,
  FunctionDetailTab,
  LinkDetailTab,
  LogicFunctionDefinition,
  MarketplaceInstallation,
  ObjectDetailTab,
  OntologyActionTypeCreateRequest,
  OntologyCreateKind,
  OntologyManagerView,
  OntologyResourceCategory,
  ObjectType,
  PlatformAuthSessionResponse,
  SectionId,
  Selection
} from "../shared/types";
import { count } from "../shared/utils";
import { selectionDetailRows } from "../shared/inspector-model";
import { isOntologyResourceSelection } from "../shared/selection-model";
import { objectTypePropertyIds } from "../shared/ontology-object-model";
import { projectReferenceMatchesFileRecord } from "../shared/project-records";
import type { CreateObjectTypeInitialState } from "../shared/create-object-type-model";
import {
  ProductContextActionsProvider,
  type ProductApplicationHomeHandler,
  type ProductContextMode
} from "../components/layout/ProductContextActions";
import { ProductTopBar } from "../components/layout/ProductTopBar";
import { createWorkspaceDeparture } from "../components/layout/workspaceDeparture";
import { installWorkspaceHistoryDeparture } from "../components/layout/workspaceHistoryDeparture";
import { TopNav } from "../components/layout/TopNav";
import { withProjectIdQuery, withProjectResourceQuery } from "../shared/project-query";
import { parseAipLogicRouteTarget } from "../shared/aip-logic-route";
import { replaceWorkflowLineageResourceEntryRoute } from "../features/workflow-lineage/persistence/WorkflowLineageDraftSession";
import {
  emptyFoundryData,
  ontologyActionDetailTabForRoute,
  ontologyActionTypeRoutePath,
  ontologyAuxiliaryResourceRoutePath,
  ontologyFunctionDetailTabForRoute,
  ontologyFunctionRoutePath,
  ontologyLinkDetailTabForRoute,
  ontologyLinkTypeRoutePath,
  ontologyManagerViewForRoute,
  ontologyObjectDetailTabForRoute,
  ontologyObjectTypeRoutePath,
  ontologyResourceCategoryRoutePath,
  ontologyReviewRoutePath,
  ontologyReviewRouteTarget,
  ontologyRoutePathWithoutReview,
  ontologySearchSelectionRoutePath,
  ontologySourceMappingRoutePath,
  projectIdForSearchResult,
  projectScopedDesignJsonPath,
  routeProjectIdShouldYieldToCurrentProject,
  unresolvedRouteProjectShouldRemainExplicit,
  sectionForSearchResult,
  selectionForSearchResult,
  selectionProjectResourceScope,
  selectionForOntologyViewChange,
  workflowLineageCodeRepositoryFocusIdForSelection,
  workflowLineageFocusIdForSelection,
  upsertLogicFunctionInRegistry,
  type SearchResult,
  type WorkspaceNotice
} from "./AppModel";
import { useFoundryRuntimeData } from "./hooks/useFoundryRuntimeData";
import { useOntologyBranchRoute } from "./hooks/useOntologyBranchRoute";
import { useOntologyWorkspaceActions } from "./hooks/useOntologyWorkspaceActions";
import { useOntologySelectionView } from "./hooks/useOntologySelectionView";
import { clearOntologyResourceRouteSelection, replaceBrowserRoutePath, useOntologyWorkspaceRoute } from "./hooks/useOntologyWorkspaceRoute";
import { useWorkspaceAuth } from "./hooks/useWorkspaceAuth";
import {AuthOperationLifetimeContext} from '../shared/authOperationLifetime';
import { useWorkspacePreferences } from "./hooks/useWorkspacePreferences";
import { useWorkspaceProjectContext } from "./hooks/useWorkspaceProjectContext";
import {
  loadWorkspaceProjectDirectory,
  workspaceProjectDirectoryReloadDelayMs
} from "./hooks/workspaceProjectDirectory";
import {
  shouldShowWorkspaceRegistryLoading,
  useWorkspaceRuntimeView
} from "./hooks/useWorkspaceRuntimeView";
import { useWorkspaceSectionNavigation } from "./hooks/useWorkspaceSectionNavigation";
import { useWorkspaceDocumentMetadata } from "./hooks/useWorkspaceDocumentMetadata";
import { freeApplicationSelectionTitle } from "../features/free-application/bridge/freeApplicationWorkspaceModel";
import {
  defaultLogicFileName,
  localizedAccountDisplayName,
  sessionHasPlatformAdminAuthority
} from "./AppSessionModel";
import {
  ontologyProjectCapabilities
} from "../shared/ontology-authorization-model";
import {
  projectIdFromWorkspaceRoute,
  workspaceApplicationHomeRoute,
  workspaceDataConnectionReturnPath,
  workspaceHistoryStateWithProjectId,
  workspacePathWithoutProjectId,
  workspaceProjectFilesPath
} from "../shared/workspace-route-state";
import { clearDatasetPreviewCreateRouteTarget } from "../features/dataset-preview/routing/datasetPreviewRoute";
import { draftMatchesProject } from "./OntologyWorkspaceModel";
import { actionTypeCreateRequestFromSelection } from "../shared/ontology-action-type-model";
import { ontologyLinkReturnTargetForRoute, parseOntologyCanonicalRoute } from "../shared/ontology-route";
import { sqlStudioTableForRouteTarget, sqlStudioTableRouteTargetFromHref } from "../features/sql-studio/model/sqlStudioRoute";
import type { AccountAdministrationTarget } from "../features/auth/account-settings/accountSettingsTypes";
import { activeOntologyHealthIssueCount } from "../shared/ontology-health-model";
import { useOntologyHealth } from "../shared/use-ontology-health";
import { useOntologyWorkingCatalog } from "../shared/use-ontology-working-catalog";

const AccountSettingsPanel = lazy(() =>
  import("../features/auth/AccountSettingsPanel").then((module) => ({ default: module.AccountSettingsPanel }))
);
const FoundryAuthScreen = lazy(() =>
  import("../features/auth/FoundryAuthScreen").then((module) => ({ default: module.FoundryAuthScreen }))
);
const RuntimeAssistDrawer = lazy(() =>
  import("../features/assist/RuntimeAssistDrawer").then((module) => ({ default: module.RuntimeAssistDrawer }))
);
const InspectorPane = lazy(() =>
  import("../components/layout/InspectorPane").then((module) => ({ default: module.InspectorPane }))
);
const ObjectPreviewDock = lazy(() =>
  import("../components/layout/ObjectPreviewDock").then((module) => ({ default: module.ObjectPreviewDock }))
);
const ManagerNavigation = lazy(() =>
  import("../components/layout/ManagerNavigation").then((module) => ({ default: module.ManagerNavigation }))
);
const WorkspaceBanner = lazy(() =>
  import("../components/layout/WorkspaceBanner").then((module) => ({ default: module.WorkspaceBanner }))
);
const CreateObjectTypeDialog = lazy(() =>
  import("../features/ontology/create-object-type/CreateObjectTypeDialog").then((module) => ({ default: module.CreateObjectTypeDialog }))
);
const ObjectTypeDatasourceAttachmentDialog = lazy(() =>
  import("../features/ontology/attach-datasource/ObjectTypeDatasourceAttachmentDialog").then((module) => ({
    default: module.ObjectTypeDatasourceAttachmentDialog
  }))
);
const DeleteObjectTypePreflightDialog = lazy(() =>
  import("../features/ontology/delete-preflight/DeleteObjectTypePreflightDialog").then((module) => ({
    default: module.DeleteObjectTypePreflightDialog
  }))
);
const ReviewChangesDialog = lazy(() =>
  import("../features/ontology/review-changes/ReviewChangesDialog").then((module) => ({ default: module.ReviewChangesDialog }))
);

type RuntimeAssistDrawerRequest = {
  id: string;
  question: string;
};

export function FoundryWorkspaceApp() {
  const commitWorkspaceSelection = useMemo(() => createWorkspaceSelectionCommitter(), []);
  const workspaceDeparture = useMemo(createWorkspaceDeparture, []);
  useEffect(() => installWorkspaceHistoryDeparture(window, workspaceDeparture), [workspaceDeparture]);
  const [ontologyView, setOntologyView] = useState<OntologyManagerView>(() =>
    typeof window === "undefined" ? "discover" : ontologyManagerViewForRoute(window.location.href)
  );
  const [objectDetailTab, setObjectDetailTab] = useState<ObjectDetailTab>(() =>
    typeof window === "undefined" ? "overview" : ontologyObjectDetailTabForRoute(window.location.href)
  );
  const [actionDetailTab, setActionDetailTab] = useState<ActionDetailTab>(() =>
    typeof window === "undefined" ? "overview" : ontologyActionDetailTabForRoute(window.location.href)
  );
  const [functionDetailTab, setFunctionDetailTab] = useState<FunctionDetailTab>(() =>
    typeof window === "undefined" ? "overview" : ontologyFunctionDetailTabForRoute(window.location.href)
  );
  const [linkDetailTab, setLinkDetailTab] = useState<LinkDetailTab>(() =>
    typeof window === "undefined" ? "overview" : ontologyLinkDetailTabForRoute(window.location.href)
  );
  const {
    navigateToSection: commitSectionNavigation,
    section
  } = useWorkspaceSectionNavigation({
    onPopStateSection: (nextSection) => {
      if (nextSection !== "ontology" || typeof window === "undefined") return;
      const href = window.location.href;
      restoreOntologyBranchRoute(href);
      const view = ontologyManagerViewForRoute(href);
      setOntologyView(view);
      if (view === "resources") {
        const route = parseOntologyCanonicalRoute(href);
        const type = route?.resourceType === "linkType" ? "link" : route?.resourceType ?? "ontologyResourceCategory";
        const id = route?.resourceId ?? route?.category;
        setSelection((current) => current?.type === type && current.id === id && route?.projectId === projectContext?.id
          ? current
          : null);
      } else {
        setSelection((current) => selectionForOntologyViewChange(view, current));
      }
      setObjectDetailTab(ontologyObjectDetailTabForRoute(href));
      setActionDetailTab(ontologyActionDetailTabForRoute(href));
      setFunctionDetailTab(ontologyFunctionDetailTabForRoute(href));
      setLinkDetailTab(ontologyLinkDetailTabForRoute(href));
    }
  });
  const [workspaceNotice, setWorkspaceNotice] = useState<string | WorkspaceNotice | null>(null);
  const [projectDirectoryReloadVersion, setProjectDirectoryReloadVersion] = useState(0);
  const projectDirectoryReloadAttemptRef = useRef(0);
  const [selection, setSelection] = useState<Selection>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [productContextActions, setProductContextActions] = useState<ReactNode | null>(null);
  const [productContextCrumb, setProductContextCrumb] = useState<ReactNode | null>(null);
  const [productContextMenu, setProductContextMenu] = useState<ReactNode | null>(null);
  const [productContextMode, setProductContextMode] = useState<ProductContextMode>("default");
  const [productApplicationHome, setProductApplicationHome] = useState<ProductApplicationHomeHandler | null>(null);
  const [applicationHomeEpoch, setApplicationHomeEpoch] = useState(0);
  const {
    i18n,
    i18nReady,
    locale,
    productRailExpanded,
    setLocale,
    setProductRailExpanded,
    setTheme,
    theme
  } = useWorkspacePreferences();
  const {
    authError,
    authLoading,
    authSession,
    authOperationLifetime,
    loadAuthSession,
    logout,
    setAuthSession
  } = useWorkspaceAuth({
    i18n,
    onAuthRequired: () => setAccountOpen(false)
  });
  const securityEnrollmentRequired = authSession?.session?.mfaEnrollmentRequired === true
    && !platformAccountMeetsAccessPolicy(authSession);
  const {
    filesDirectoryRequestedRef,
    filesHomeVisible,
    handleFilesProjectContextChange,
    handleProjectContextChange,
    isCurrentLoadRequest,
    isCurrentProjectScope,
    loadRequestIdRef,
    openSqlStudioProjectFilesLink,
    platformProjectsLoaded,
    preferredProjectContextId,
    projectContext,
    projectContextIdRef,
    projectContextInitialized,
    projectContextOptions,
    setFilesHomeVisible,
    setPlatformProjects,
    setPlatformProjectsLoaded,
    userProjectContextOptions
  } = useWorkspaceProjectContext({
    initialFilesHomeVisible: section === "files" && !readStorageItem(PROJECT_CONTEXT_STORAGE_KEY),
    isOntologyResourceSelectionActive: () => isOntologyResourceSelection(selection),
    onOntologyResourceProjectChange: () => {
      setSelection(null);
      setOntologyView("discover");
      setObjectDetailTab("overview");
      setActionDetailTab("overview");
      setFunctionDetailTab("overview");
    }
  });
  const ontologyCapabilities = ontologyProjectCapabilities(authSession, projectContext);
  useWorkspaceDocumentMetadata({
    locale,
    projectName: projectContext?.name,
    selection
  });
  const { ontologyBranchId, restoreOntologyBranchRoute, setOntologyBranchId } = useOntologyBranchRoute(projectContext?.id);
  const {
    data,
    draftActionTypes,
    dirty,
    error,
    load,
    loadAipControl,
    loadSectionRuntimeData,
    localDraftObjects,
    ontologyRouteDependencySettled,
    refreshActionTypeRegistry,
    refreshFoundryConfig,
    refreshOntologyManager,
    refreshOntologyRegistry,
    refreshing,
    rememberDraftObject,
    runtimeScopeLoaded,
    savedAt,
    setData,
    setDirty,
    setLocalDraftObjects,
    setSavedAt
  } = useFoundryRuntimeData({
    projectContext,
    projectContextInitialized,
    section,
    loadRequestIdRef,
    isCurrentLoadRequest,
    isCurrentProjectScope,
    ontologyBranchId
  });
  const [query, setQuery] = useState("");
  const navigationOpen = true;
  const [assistOpen, setAssistOpen] = useState(false);
  const [assistMounted, setAssistMounted] = useState(false);
  const [assistRequest, setAssistRequest] = useState<RuntimeAssistDrawerRequest | null>(null);
  const [objectTypeWizardOpen, setObjectTypeWizardOpen] = useState(false);
  const [objectTypeWizardInitialState, setObjectTypeWizardInitialState] = useState<CreateObjectTypeInitialState | null>(null);
  const [objectTypeDatasourceAttachment, setObjectTypeDatasourceAttachment] = useState<{
    incoming: CreateObjectTypeInitialState;
    target: ObjectType;
  } | null>(null);
  const sqlTableRouteSelectionKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!authSession?.authenticated || !projectContextInitialized) return;
    void load();
  }, [authSession?.authenticated, ontologyBranchId, projectContext?.id, projectContextInitialized]);

  useEffect(() => {
    if (selection || (section !== "analysis" && section !== "pipeline")) return;
    if (
      section === "analysis" &&
      typeof window !== "undefined" &&
      new URL(window.location.href).searchParams.get("queue")?.trim()
    ) return;
    let cancelled = false;
    void import("../shared/contour-analysis-session").then(({ restoreWorkspaceSelectionForSection }) => {
      if (cancelled) return;
      const restoredSelection = restoreWorkspaceSelectionForSection(section);
      if (restoredSelection) setSelection(restoredSelection);
    });
    return () => {
      cancelled = true;
    };
  }, [section, selection]);

  useEffect(() => {
    if (
      !authSession?.authenticated ||
      !projectContextInitialized ||
      (section !== "analysis" && section !== "pipeline")
    ) {
      sqlTableRouteSelectionKeyRef.current = null;
      return undefined;
    }

    const routeTarget = sqlStudioTableRouteTargetFromHref();
    if (!routeTarget) {
      sqlTableRouteSelectionKeyRef.current = null;
      return undefined;
    }

    const routeSelectionKey = `${section}:${projectContext?.id ?? ""}:${routeTarget}`;
    if (selection && sqlTableRouteSelectionKeyRef.current === routeSelectionKey) return undefined;

    const controller = new AbortController();
    apiGet<SqlStudioWorkspaceResponse>(
      withProjectIdQuery("/api/sql-studio", projectContext?.id),
      { signal: controller.signal }
    )
      .then(async (response) => {
        if (controller.signal.aborted) return;
        const table = sqlStudioTableForRouteTarget(response, routeTarget);
        if (!table) return;
        const { workspaceSqlTableRouteSelection } = await import("./workspaceSqlTableRouteSelection");
        if (controller.signal.aborted) return;
        const nextSelection = workspaceSqlTableRouteSelection({
          projectId: response.project.id,
          section,
          table
        });
        if (!nextSelection) return;
        sqlTableRouteSelectionKeyRef.current = routeSelectionKey;
        const { rememberWorkspaceSectionSelection } = await import("../shared/contour-analysis-session");
        if (controller.signal.aborted) return;
        rememberWorkspaceSectionSelection(nextSelection);
        setSelection(nextSelection);
      })
      .catch(() => undefined);

    return () => controller.abort();
  }, [authSession?.authenticated, projectContext?.id, projectContextInitialized, section, selection]);

  useEffect(() => {
    if (!authSession?.authenticated || !projectContextInitialized || !runtimeScopeLoaded) return;
    void loadSectionRuntimeData(section);
  }, [authSession?.authenticated, ontologyBranchId, projectContext?.id, projectContextInitialized, runtimeScopeLoaded, section]);

  useEffect(() => {
    if (!authSession?.authenticated) return;
    const controller = new AbortController();
    let retryTimer: number | undefined;
    setPlatformProjectsLoaded(false);
    const routedProjectId = typeof window === "undefined"
      ? null
      : projectIdFromWorkspaceRoute(window.location.href, window.history.state);
    void loadWorkspaceProjectDirectory(routedProjectId, { signal: controller.signal })
      .then((projects) => {
        if (controller.signal.aborted) return;
        projectDirectoryReloadAttemptRef.current = 0;
        setPlatformProjects(projects);
        setPlatformProjectsLoaded(true);
        setWorkspaceNotice((current) => (
          typeof current !== "string"
          && current?.message === i18n.t("workspace.projectDirectoryUnavailable")
            ? null
            : current
        ));
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        projectDirectoryReloadAttemptRef.current += 1;
        const delayMs = workspaceProjectDirectoryReloadDelayMs(
          error,
          projectDirectoryReloadAttemptRef.current
        );
        setWorkspaceNotice((current) => current ?? {
          intent: "warning",
          message: i18n.t("workspace.projectDirectoryUnavailable")
        });
        retryTimer = window.setTimeout(() => {
          setProjectDirectoryReloadVersion((version) => version + 1);
        }, delayMs);
      });
    return () => {
      controller.abort();
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    };
  }, [authSession?.authenticated, i18n, projectDirectoryReloadVersion]);

  const {
    activeSection,
    assistName,
    availableSections,
    effectiveData,
    productRailItems,
    reviewDrafts,
    reviewEditCount,
    runtimeView,
    savedLabel,
    searchPlaceholder,
    status,
    workspaceName
  } = useWorkspaceRuntimeView({
    data,
    draftActionTypes,
    error,
    i18n,
    localDraftObjects,
    locale,
    projectContextId: projectContext?.id,
    refreshing,
    savedAt,
    section,
    applicationTitle: freeApplicationSelectionTitle(selection, projectContext?.id)
  });
  const ontologyReviewSubmitCount = reviewDrafts.filter((draft) => draft.status !== "in_review").length;
  const ontologyInReviewCount = reviewDrafts.filter((draft) => draft.status === "in_review").length;

  const workingOntologyCatalog = useOntologyWorkingCatalog(
    projectContext?.id, ontologyBranchId,
    [effectiveData.ontology?.version, data.foundryConfig?.generatedAt].join(":"),
    section === "ontology" && projectContextInitialized
  );
  const ontologyManagerData = useMemo(() => {
    if (workingOntologyCatalog.status === "published") return effectiveData;
    const catalog = workingOntologyCatalog.catalog;
    if (!catalog) return { ...effectiveData, ontology: null, ontologyCatalog: null };
    const branchRegistry = catalog.workingContext.registry;
    const canonicalObjectTypes = branchRegistry.objectTypes;
    const branchObjectKeys = new Set(canonicalObjectTypes.map(ontologyScopedResourceKey));
    const draftObjectTypes = (effectiveData.ontologyCatalog?.draftObjectTypes ?? []).filter(draft =>
      !branchObjectKeys.has(ontologyScopedResourceKey(draft))
    );
    return { ...effectiveData, ontology: branchRegistry, ontologyCatalog: {
      ...catalog, canonicalObjectTypes, draftObjectTypes, summary: { ...catalog.summary,
        canonicalObjectTypes: canonicalObjectTypes.length, draftObjectTypes: draftObjectTypes.length }
    } };
  }, [effectiveData, workingOntologyCatalog.catalog, workingOntologyCatalog.status]);
  const ontologyCatalog = ontologyManagerData.ontologyCatalog ?? {
    canonicalObjectTypes: [],
    draftObjectTypes: [],
    sourceMappings: [],
    healthIssues: []
  };
  const ontologyCatalogDefinitions = useMemo(() => ontologyCatalogObjectDefinitions(
    ontologyManagerData.ontology?.objectTypes ?? [], projectContext?.id
  ), [ontologyManagerData.ontology?.objectTypes, projectContext?.id]);
  const ontologyHealth = useOntologyHealth(
    projectContext?.id, ontologyBranchId, effectiveData.ontology?.version,
    section === "ontology" && projectContextInitialized
  );
  const designJsonPath = projectScopedDesignJsonPath(projectContext?.id);
  const [initialOntologyReviewRoute] = useState(
    () => typeof window === "undefined" || section !== "ontology"
      ? { open: false }
      : ontologyReviewRouteTarget(window.location.href)
  );
  const [linkedOntologyReview, setLinkedOntologyReview] = useState<{
    draftId: string;
    scope?: { projectId: string; branchId: string };
  } | null>(() => initialOntologyReviewRoute.draftId ? { draftId: initialOntologyReviewRoute.draftId } : null);
  const [terminalOntologyReview, setTerminalOntologyReview] = useState<{
    draft: FoundryConfigDraftResponse["draft"];
    workingState: OntologyWorkingStateResponse["workingState"];
  } | null>(null);
  const {
    deletePreflight,
    deletePreflightError,
    deletePreflightLoading,
    deletePreflightObject,
    deletePreflightOpen,
    handleCreateActionTypeDraft,
    handleCreateObjectTypeDeleteDraft,
    handleDeleteObjectType,
    handleFoundryDraftAction,
    handleImportOntologyBlueprint,
    handleNewDraftObject,
    handleOpenDeleteDependency,
    handleOpenOntologyReviewDraft,
    handleOpenOntologyReviewChanges,
    handleAdministrativeApproveOntologyWorkingState,
    handleRebaseOntologyWorkingState,
    handleReviewOntologyWorkingStateResource,
    handleResolveOntologyWorkingStateConflicts,
    handleSaveOntologySchemaMigrationPlan,
    handleReviewChanges,
    handleSaveObjectTypeConfig,
    handleSaveOntologyAuxiliaryResourceDraft,
    handleSavePendingOntologyChanges,
    handleSaveWorkspace,
    reviewChangesError,
    reviewChangesOpen,
    reviewFocusDraftIds,
    reviewWorkspaceDrafts,
    ontologyWorkingStates,
    saving,
    closeDeletePreflight,
    setReviewChangesOpen
  } = useOntologyWorkspaceActions({
    capabilities: ontologyCapabilities,
    canUseAdministrativeSelfApproval: sessionHasPlatformAdminAuthority(authSession),
    data,
    dirty,
    effectiveData: ontologyManagerData,
    i18n,
    initialReviewOpen: initialOntologyReviewRoute.open && !initialOntologyReviewRoute.draftId,
    localDraftObjects,
    ontologyBranchId,
    projectContextId: projectContext?.id,
    refreshActionTypeRegistry,
    refreshFoundryConfig,
    refreshOntologyRegistry,
    rememberDraftObject,
    reviewDrafts,
    savedAt,
    setDirty,
    setLocalDraftObjects,
    setSavedAt,
    setWorkspaceNotice,
    onNavigateToSection: navigateToSection,
    onOntologyViewChange: setOntologyView,
    onQueryChange: setQuery,
    onSelect: setSelection
  });
  const focusedTerminalReview = terminalOntologyReview
    && terminalOntologyReview.workingState.projectId === projectContext?.id
    && reviewFocusDraftIds?.[0] === terminalOntologyReview.draft.draftId ? terminalOntologyReview : null;
  const [routeProjectId, setRouteProjectId] = useState(() =>
    typeof window === "undefined" ? null : projectIdFromWorkspaceRoute(window.location.href, window.history.state)
  );

  function syncRouteProjectId(projectId: string | null | undefined) {
    if (typeof window === "undefined") return;
    window.history.replaceState(
      workspaceHistoryStateWithProjectId(window.history.state, projectId),
      "",
      workspacePathWithoutProjectId(window.location.href)
    );
    setRouteProjectId(projectId?.trim() || null);
  }

  useEffect(() => {
    const projectId = projectContext?.id;
    if (section !== "ontology" || !projectId || !linkedOntologyReview || linkedOntologyReview.scope) return;
    const { draftId } = linkedOntologyReview;
    const controller = new AbortController();
    void apiGet<FoundryConfigDraftResponse>(
      withProjectIdQuery(`/api/foundry-config/drafts/${encodeURIComponent(draftId)}`, projectId),
      { signal: controller.signal }
    ).then(async ({ draft }) => {
      if (controller.signal.aborted) return;
      if (draft.status === "published" || draft.status === "rejected") {
        const { workingState } = await apiGet<OntologyWorkingStateResponse>(
          withProjectIdQuery(`/api/ontology/working-states/${encodeURIComponent(draftId)}`, projectId),
          { signal: controller.signal }
        );
        if (controller.signal.aborted) return;
        setTerminalOntologyReview({ draft, workingState });
        handleOpenOntologyReviewDraft(draftId, { refreshWorkspace: false });
        setLinkedOntologyReview(null);
        return;
      }
      const branchId = draft.branchId ?? "main";
      setLinkedOntologyReview({ draftId, scope: { projectId, branchId } });
      setOntologyBranchId(branchId);
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      setLinkedOntologyReview(null);
      setWorkspaceNotice({
        message: error instanceof Error ? error.message : i18n.t("workspace.draftActionFailed"),
        scope: "ontology",
        intent: "warning"
      });
    });
    return () => controller.abort();
  }, [linkedOntologyReview, projectContext?.id, section, i18n]);

  useEffect(() => {
    if (!linkedOntologyReview?.scope || section !== "ontology") return;
    const scope = linkedOntologyReview.scope;
    if (projectContext?.id !== scope.projectId || ontologyBranchId !== scope.branchId) {
      setLinkedOntologyReview(null);
      return;
    }
    if (!data.foundryConfig) return;
    handleOpenOntologyReviewDraft(linkedOntologyReview.draftId);
    setLinkedOntologyReview(null);
  }, [linkedOntologyReview, projectContext?.id, section, ontologyBranchId, data.foundryConfig]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (section !== "ontology") {
      if (reviewChangesOpen) setReviewChangesOpen(false);
      if (linkedOntologyReview) setLinkedOntologyReview(null);
      return;
    }
    if (linkedOntologyReview) return;
    replaceBrowserRoutePath(reviewChangesOpen
      ? ontologyReviewRoutePath(window.location.href, reviewFocusDraftIds?.[0])
      : ontologyRoutePathWithoutReview(window.location.href));
  }, [linkedOntologyReview, reviewChangesOpen, reviewFocusDraftIds, section, setReviewChangesOpen]);

  function handleRouteProjectContextChange(nextProject: FileExplorerRecord | null) {
    if (nextProject?.id !== projectContext?.id) restoreOntologyBranchRoute(null);
    syncRouteProjectId(nextProject?.id ?? null);
    handleProjectContextChange(nextProject);
  }

  function handleRouteFilesProjectContextChange(nextProject: FileExplorerRecord | null) {
    if (nextProject?.id !== projectContext?.id) restoreOntologyBranchRoute(null);
    if (typeof window !== "undefined") {
      const nextPath = nextProject
        ? workspaceProjectFilesPath(window.location.href, nextProject.id)
        : workspaceApplicationHomeRoute(window.location.href, window.history.state, "files", null).path;
      replaceBrowserRoutePath(nextPath);
    }
    syncRouteProjectId(nextProject?.id ?? null);
    handleFilesProjectContextChange(nextProject);
  }

  useEffect(() => {
    if (!routeProjectId) return;
    if (!platformProjectsLoaded) return;
    const preferredProject = preferredProjectContextId
      ? projectContextOptions.find((project) => projectReferenceMatchesFileRecord(project, preferredProjectContextId)) ?? null
      : null;
    const replacementProject = projectContext?.id && projectContext.id !== routeProjectId
      ? projectContext
      : preferredProject?.id && preferredProject.id !== routeProjectId
        ? preferredProject
        : null;
    if (
      replacementProject
      && routeProjectIdShouldYieldToCurrentProject(
        routeProjectId,
        replacementProject.id,
        preferredProject?.id,
        new URL(window.location.href).searchParams.has("projectId")
          || new URL(window.location.href).searchParams.has("resourceId")
          || Boolean(parseOntologyCanonicalRoute(window.location.href)?.projectId)
      )
    ) {
      syncRouteProjectId(replacementProject.id);
      handleProjectContextChange(replacementProject);
      return;
    }
    if (projectContext?.id === routeProjectId) return;
    const routedProject = projectContextOptions.find((project) => projectReferenceMatchesFileRecord(project, routeProjectId))
      ?? null;
    if (!routedProject) {
      if (unresolvedRouteProjectShouldRemainExplicit(routeProjectId, window.location.href)) return;
      syncRouteProjectId(null);
      return;
    }
    handleProjectContextChange(routedProject);
  }, [
    platformProjectsLoaded,
    preferredProjectContextId,
    projectContext,
    projectContextOptions,
    routeProjectId
  ]);

  useEffect(() => {
    function handlePopStateProjectContext() {
      setRouteProjectId(projectIdFromWorkspaceRoute(window.location.href, window.history.state));
    }
    window.addEventListener("popstate", handlePopStateProjectContext);
    return () => window.removeEventListener("popstate", handlePopStateProjectContext);
  }, []);

  useEffect(() => {
    if (projectContextInitialized || !platformProjectsLoaded || routeProjectId) return;
    const persistedProject = preferredProjectContextId
      ? projectContextOptions.find((project) => projectReferenceMatchesFileRecord(project, preferredProjectContextId)) ?? null
      : null;
    handleProjectContextChange(persistedProject);
  }, [
    platformProjectsLoaded,
    preferredProjectContextId,
    projectContextInitialized,
    projectContextOptions,
    routeProjectId,
  ]);

  useEffect(() => {
    if (section !== "files" || !filesHomeVisible || !projectContextInitialized || !projectContext) return;
    if (filesDirectoryRequestedRef.current) return;
    setFilesHomeVisible(false);
  }, [filesHomeVisible, projectContext, projectContextInitialized, section]);

  const isHomeApp = isHomeSection(section);
  const isFilesApp = section === "files";
  const isPipelineApp = section === "pipeline";
  const isWorkflowLineageApp = section === "workflowLineage";
  const isWorkshopApp = section === "workshop";
  const isDeveloperConsoleApp = section === "developerConsole";
  const isPlatformApp = isPlatformSection(section);
  const isFullPageApp = isFullPageSection(section);
  const isOntologyLanding = section === "ontology" && ontologyView !== "resources";
  const isOntologyObjectDetail = section === "ontology" && ontologyView === "resources";
  const activeActionTypeCreateRequest = actionTypeCreateRequestFromSelection(selection);
  const contextualActionTypeObjectId = activeActionTypeCreateRequest?.initialObjectTypeId?.trim() || null;
  const contextualAuxiliaryCreateObjectId = selection?.type === "ontologyCreateRequest"
    && selection.payload
    && typeof selection.payload === "object"
    && !Array.isArray(selection.payload)
    && (selection.payload as Record<string, unknown>).kind === "linkType"
    && typeof (selection.payload as Record<string, unknown>).initialObjectTypeId === "string"
      ? ((selection.payload as Record<string, unknown>).initialObjectTypeId as string).trim() || null
      : null;
  const isActionTypeCreateWorkflow = section === "ontology"
    && selection?.type === "ontologyActionTypeCreateRequest"
    && !contextualActionTypeObjectId;
  const collapseWorkspaceTopNav = section === "ontology" && !isActionTypeCreateWorkflow;
  const showWorkspaceTopNav = !isFullPageApp && !collapseWorkspaceTopNav;
  const showProductContextChrome = !isHomeApp && !isActionTypeCreateWorkflow && (!isDeveloperConsoleApp || Boolean(projectContext));
  const productContextName = (isFilesApp && filesHomeVisible) ? "" : projectContext?.name ?? "";
  const managerSectionIcon = section === "ontology" ? "cube" : activeSection.icon;
  const productContextSectionTitle = section === "ontology" ? i18n.t("app.ontologyTitle") : activeSection.label;
  const productRailExpandedForLayout = productRailExpanded;

  useEffect(() => {
    function openRelevantWorkflowLineage(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== "i") return;
      const url = new URL(window.location.href);
      const logicTarget = parseAipLogicRouteTarget(url);
      const entrySource = logicTarget || section === "aipLogic"
        ? "aipLogic"
        : section === "workshop"
          ? "workshop"
          : section === "ontology"
            ? "ontologyManager"
            : section === "pipeline"
              ? "pipelineBuilder"
              : section === "code"
                ? "codeRepository"
                : null;
      if (!entrySource) return;
      const selectionFocusId = workflowLineageFocusIdForSelection(selection);
      const codeRepositoryFocusId = workflowLineageCodeRepositoryFocusIdForSelection(selection);
      const focusId = entrySource === "pipelineBuilder"
        ? url.searchParams.get("resourceId")?.trim()
          || url.searchParams.get("objectTypeId")?.trim()
          || selectionFocusId
        : entrySource === "codeRepository"
          ? url.searchParams.get("resourceId")?.trim() || codeRepositoryFocusId
          : logicTarget?.resourceId
            ?? url.searchParams.get("resourceId")?.trim()
            ?? url.searchParams.get("workshopAppId")?.trim()
            ?? url.searchParams.get("objectTypeId")?.trim()
            ?? selection?.id?.trim();
      if (!focusId) return;
      event.preventDefault();
      replaceWorkflowLineageResourceEntryRoute(focusId, entrySource);
      commitSectionNavigation("workflowLineage");
    }
    window.addEventListener("keydown", openRelevantWorkflowLineage, { capture: true });
    return () => window.removeEventListener("keydown", openRelevantWorkflowLineage, { capture: true });
  }, [section, selection]);
  const visibleWorkspaceNotice = useMemo<WorkspaceNotice | null>(() => {
    if (!workspaceNotice) return null;
    const notice = typeof workspaceNotice === "string"
      ? { message: workspaceNotice, intent: "primary" as const }
      : workspaceNotice;
    return !notice.scope || notice.scope === section ? notice : null;
  }, [section, workspaceNotice]);

  useEffect(() => {
    if (!workspaceNotice || typeof workspaceNotice === "string") return;
    if (workspaceNotice.scope && workspaceNotice.scope !== section) {
      setWorkspaceNotice(null);
    }
  }, [section, workspaceNotice]);

  const {
    selectedObjectDetailStats,
    selectedOntologyActionType,
    selectedOntologyFunction,
    selectedOntologyObjectType,
    selectedOntologyResourceCategory,
    showObjectPreviewDock
  } = useOntologySelectionView({
    effectiveData: ontologyManagerData,
    isOntologyObjectDetail,
    projectId: projectContext?.id,
    selection
  });
  const ontologyResourceProblem = useOntologyWorkspaceRoute({
    section, projectContext, ontologyBranchId, runtimeScopeLoaded, data, effectiveData: ontologyManagerData,
    workingOntologyCatalog,
    loadFailed: Boolean(error && !refreshing),
    contextualObjectTypeId: contextualActionTypeObjectId ?? contextualAuxiliaryCreateObjectId,
    selectedObjectTypeId: selectedOntologyObjectType?.id,
    selectedFunctionId: selectedOntologyFunction?.id,
    ontologyRouteDependencySettled,
    ontologyView, selection, objectDetailTab, actionDetailTab, functionDetailTab, linkDetailTab,
    setOntologyView, setSelection, setObjectDetailTab, setActionDetailTab, setFunctionDetailTab, setLinkDetailTab
  });
  useEffect(() => {
    if (!isOntologyObjectDetail) return;
    if (selection?.type === "objectType" && ontologyManagerData.ontology && !selectedOntologyObjectType) {
      setSelection(null);
      setObjectDetailTab("overview");
    }
    if (selection?.type === "actionType" && effectiveData.actions && !selectedOntologyActionType) {
      setSelection(null);
      setActionDetailTab("overview");
    }
    if (selection?.type === "function" && effectiveData.logic && !selectedOntologyFunction) {
      setSelection(null);
      setFunctionDetailTab("overview");
    }
  }, [
    effectiveData.actions,
    effectiveData.logic,
    ontologyManagerData.ontology,
    isOntologyObjectDetail,
    selectedOntologyActionType,
    selectedOntologyFunction,
    selectedOntologyObjectType,
    selection
  ]);
  useEffect(() => {
    if (section !== "ontology" || ontologyView === "resources" || !isOntologyResourceSelection(selection)) return;
    setOntologyView("resources");
    setObjectDetailTab("overview");
    setActionDetailTab("overview");
    setFunctionDetailTab("overview");
  }, [ontologyView, section, selection]);
  useEffect(() => {
    if (!runtimeView) return;
    if (!availableSections.has(section)) {
      commitSectionNavigation("overview");
    }
  }, [availableSections, commitSectionNavigation, runtimeView, section]);

  useEffect(() => {
    if (shouldCollapseProductRail(section)) {
      setProductRailExpanded(false);
    }
  }, [section]);

  function navigateToSection(nextSection: SectionId) {
    const resolvedSection = nextSection === section || !runtimeView || availableSections.has(nextSection) ? nextSection : "overview";
    if (resolvedSection === "files") {
      filesDirectoryRequestedRef.current = false;
      setFilesHomeVisible(!Boolean(projectContextIdRef.current || projectContext?.id || preferredProjectContextId));
    }
    commitSectionNavigation(resolvedSection);
  }

  function openAccountAdministration(target: AccountAdministrationTarget) {
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("section", "controlPanel");
      url.searchParams.set("controlPanelView", target);
      url.searchParams.delete("controlPanelModule");
      window.history.replaceState(
        window.history.state,
        "",
        `${url.pathname}${url.search}${url.hash}`
      );
    }
    setAccountOpen(false);
    commitSectionNavigation("controlPanel");
    if (typeof window !== "undefined") {
      window.dispatchEvent(new PopStateEvent("popstate"));
    }
  }

  function handleSectionChange(nextSection: SectionId) {
    if (nextSection === "ontology") {
      clearOntologyResourceRouteSelection();
      setOntologyView("discover");
      setSelection((current) => selectionForOntologyViewChange("discover", current));
      setObjectDetailTab("overview");
      setActionDetailTab("overview");
      setFunctionDetailTab("overview");
    }
    navigateToSection(nextSection);
  }

  function handleProductTopBarSectionChange(nextSection: SectionId) {
    workspaceDeparture.run(() => {
      if (nextSection === "dataConnection" && typeof window !== "undefined") {
        const returnPath = workspaceDataConnectionReturnPath(window.location.href, window.history.state);
        if (returnPath) window.history.replaceState(window.history.state, "", returnPath);
      }
      handleSectionChange(nextSection);
    });
  }

  function handleApplicationHome() {
    workspaceDeparture.run(openApplicationHome);
  }

  function openApplicationHome() {
    const originalLocation = window.location.href;
    void commitWorkspaceSelection(null, () => {
    if (window.location.href !== originalLocation) return;
    if (typeof window !== "undefined") {
      const routeProjectId = projectIdFromWorkspaceRoute(window.location.href, window.history.state)
        ?? projectContext?.id
        ?? null;
      const applicationHomeRoute = workspaceApplicationHomeRoute(
        window.location.href,
        window.history.state,
        section,
        routeProjectId
      );
      window.history.replaceState(
        applicationHomeRoute.historyState,
        "",
        applicationHomeRoute.path
      );
      setRouteProjectId(applicationHomeRoute.projectId);
    }
    setSelection(null);
    setQuery("");
    setInspectorOpen(false);
    setWorkspaceNotice(null);
    if (section === "datasetPreview") {
      handleSectionChange("files");
      return;
    }
    if (section === "files") {
      handleFilesProjectContextChange(null);
      setApplicationHomeEpoch((current) => current + 1);
      return;
    }
    if (productApplicationHome) {
      productApplicationHome();
      return;
    }
    handleSectionChange(section);
    setApplicationHomeEpoch((current) => current + 1);
    });
  }

  function openAssistDrawer() {
    setAssistMounted(true);
    setAssistOpen(true);
  }

  function openAssistQuestion(question: string) {
    setAssistRequest({
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      question
    });
    openAssistDrawer();
  }

  function handleOpenAipLogicApp() {
    if (projectContext) {
      setSelection({
        type: "projectNewResource",
        id: "runtime-logic",
        payload: {
          category: "application",
          project: projectContext,
          projectId: projectContext.id,
          resourceType: "runtime-logic",
          source: "globalSearchAipLogicApp",
          suggestedFileName: defaultLogicFileName()
        }
      });
    } else {
      setSelection(null);
    }
    setQuery("");
    navigateToSection("aipLogic");
  }

  function handleSearchResultOpen(result: SearchResult) {
    const targetSection = sectionForSearchResult(result);
    const nextSelection = selectionForSearchResult(result);
    const resultKind = result.kind.toLowerCase();
    setQuery(result.title);
    if (targetSection === "ontology") {
      const path = ontologySearchSelectionRoutePath(window.location.href, nextSelection, projectContext?.id);
      if (path) replaceBrowserRoutePath(path);
      else clearOntologyResourceRouteSelection();
      setOntologyView(resultKind.startsWith("ontology") ? "resources" : "discover");
      setObjectDetailTab("overview");
      setLinkDetailTab("overview");
      setActionDetailTab("overview");
      setFunctionDetailTab("overview");
    }
    setSelection(nextSelection);
    if (targetSection === "files") {
      const resultProjectId = projectIdForSearchResult(result);
      const resultProject = resultProjectId
        ? projectContextOptions.find((project) => project.id === resultProjectId) ?? null
        : null;
      if (resultProject) {
        handleRouteFilesProjectContextChange(resultProject);
      } else {
        setFilesHomeVisible(false);
      }
    }
    navigateToSection(targetSection);
  }

  async function handleLogout() {
    await logout();
    setAccountOpen(false);
    setData(emptyFoundryData());
    setSelection(null);
  }

  function handleManagerSectionChange(nextSection: SectionId) {
    if (nextSection === "ontology") {
      setOntologyView("resources");
      setObjectDetailTab("overview");
      setActionDetailTab("overview");
      setFunctionDetailTab("overview");
    }
    navigateToSection(nextSection);
  }

  function handleOntologyViewChange(nextView: OntologyManagerView) {
    setOntologyView(nextView);
    if (nextView !== "resources") {
      clearOntologyResourceRouteSelection();
      setSelection((current) => selectionForOntologyViewChange(nextView, current));
      setObjectDetailTab("overview");
      setActionDetailTab("overview");
      setFunctionDetailTab("overview");
    }
    navigateToSection("ontology");
  }

  function handleOntologyResourceCategoryChange(category: OntologyResourceCategory) {
    setOntologyView("resources");
    setObjectDetailTab("overview");
    setActionDetailTab("overview");
    setFunctionDetailTab("overview");
    setQuery("");
    if (typeof window !== "undefined") {
      replaceBrowserRoutePath(ontologyResourceCategoryRoutePath(
        window.location.href,
        category,
        projectContext?.id
      ));
    }
    setSelection({ type: "ontologyResourceCategory", id: category, payload: { category } });
    navigateToSection("ontology");
  }

  function handleCreateActionTypeRequest(request: OntologyActionTypeCreateRequest) {
    if (!ontologyCapabilities.edit) {
      setWorkspaceNotice({
        message: "This project requires ontology.edit to create or modify ontology definitions.",
        scope: "ontology",
        intent: "warning"
      });
      return;
    }
    const contextualObjectId = request.initialObjectTypeId?.trim() || null;
    setOntologyView("resources");
    if (!contextualObjectId) {
      setObjectDetailTab("overview");
      setActionDetailTab("overview");
      setFunctionDetailTab("overview");
      setQuery("");
      clearOntologyResourceRouteSelection();
    }
    navigateToSection("ontology");
    setSelection({
      type: "ontologyActionTypeCreateRequest",
      id: "new-action",
      payload: request
    });
  }

  useEffect(() => {
    if (section !== "ontology" || ontologyView !== "discover" || !data.runtime || !projectContextInitialized) return;
    void refreshOntologyManager();
  }, [section, ontologyView, data.runtime?.id, projectContextInitialized, projectContext?.id]);

  async function handleCreateOntologyResource(kind: OntologyCreateKind) {
    if (!ontologyCapabilities.edit) {
      setWorkspaceNotice({
        message: "This project requires ontology.edit to create or modify ontology definitions.",
        scope: "ontology",
        intent: "warning"
      });
      return;
    }
    const resourceLabels: Record<OntologyCreateKind, string> = {
      objectType: i18n.t("createMenu.objectType.title"),
      linkType: i18n.t("createMenu.linkType.title"),
      actionType: i18n.t("createMenu.actionType.title"),
      sharedProperty: i18n.t("createMenu.sharedProperty.title"),
      group: i18n.t("createMenu.group.title"),
      interface: i18n.t("createMenu.interface.title"),
      function: i18n.t("createMenu.function.title"),
      valueType: i18n.t("createMenu.valueType.title"),
      ontologyCode: i18n.t("createMenu.ontologyCode.title")
    };

    if (kind === "objectType") {
      navigateToSection("ontology");
      setOntologyView("discover");
      setObjectTypeWizardInitialState(null);
      setObjectTypeWizardOpen(true);
      return;
    }

    if (kind === "actionType") {
      handleCreateActionTypeRequest({
        kind: "actionType",
        source: "createMenu",
        title: i18n.t("actionTypeWizard.newActionName")
      });
      return;
    }

    const resourceCategoryByCreateKind: Partial<Record<OntologyCreateKind, OntologyResourceCategory>> = {
      linkType: "linkTypes",
      sharedProperty: "sharedProperties",
      group: "groups",
      interface: "interfaces",
      function: "functions",
      valueType: "valueTypes",
      ontologyCode: "ontologyCode"
    };
    const resourceCategory = resourceCategoryByCreateKind[kind];
    setOntologyView("resources");
    navigateToSection("ontology");
    if (kind === "linkType" || kind === "sharedProperty" || kind === "valueType") {
      setWorkspaceNotice(null);
    } else {
      setWorkspaceNotice(i18n.t("workspace.createResourcePending", { resource: resourceLabels[kind] }));
    }
    setSelection({
      type: "ontologyCreateRequest",
      id: kind,
      payload: {
        kind,
        title: resourceLabels[kind],
        ...(resourceCategory ? { category: resourceCategory } : {})
      }
    });
  }

  function handleSelect(nextSelection: Selection) {
    void commitWorkspaceSelection(nextSelection, () => {
    if (section === "ontology" && typeof window !== "undefined") {
      if (nextSelection?.type === "objectType") {
        replaceBrowserRoutePath(ontologyObjectTypeRoutePath(
          window.location.href,
          nextSelection.id,
          projectContext?.id,
          "overview",
          projectBindingFromUnknown(nextSelection.payload)
        ));
      } else if (nextSelection?.type === "actionType") {
        replaceBrowserRoutePath(ontologyActionTypeRoutePath(
          window.location.href,
          nextSelection.id,
          projectContext?.id
        ));
      } else if (nextSelection?.type === "function") {
        replaceBrowserRoutePath(ontologyFunctionRoutePath(
          window.location.href,
          nextSelection.id,
          projectContext?.id
        ));
      } else if (nextSelection?.type === "link") {
        const currentHref = window.location.href;
        const linkBinding = projectBindingFromUnknown(nextSelection.payload);
        const returnTarget = selection?.type === "objectType"
          ? { objectTypeId: selection.id, tab: objectDetailTab,
            binding: parseOntologyCanonicalRoute(currentHref)?.binding ?? projectBindingFromUnknown(selection.payload) }
          : ontologyLinkReturnTargetForRoute(currentHref);
        const sameLink = selection?.type === "link" && selection.id === nextSelection.id
          && ontologyScopedResourceKey(projectBindingFromUnknown(selection.payload) ?? {}) === ontologyScopedResourceKey(linkBinding ?? {});
        const nextTab = sameLink ? linkDetailTab : "overview";
        setLinkDetailTab(nextTab);
        replaceBrowserRoutePath(
          ontologyLinkTypeRoutePath(
            currentHref,
            nextSelection.id,
            returnTarget,
            projectContext?.id,
            nextTab,
            linkBinding
          )
        );
      } else if (nextSelection && [
        "ontologyProperty",
        "ontologySharedProperty",
        "ontologyGroup",
        "ontologyInterface",
        "ontologyValueType",
        "ontologyCodeRepository"
      ].includes(nextSelection.type)) {
        replaceBrowserRoutePath(ontologyAuxiliaryResourceRoutePath(
          window.location.href,
          nextSelection.type,
          nextSelection.id,
          projectContext?.id,
          projectBindingFromUnknown(nextSelection.payload)
        ));
      } else if (nextSelection?.type === "sourceMapping") {
        replaceBrowserRoutePath(ontologySourceMappingRoutePath(
          window.location.href,
          nextSelection.id,
          projectContext?.id
        ));
      } else if (nextSelection?.type === "ontologyResourceCategory") {
        replaceBrowserRoutePath(ontologyResourceCategoryRoutePath(
          window.location.href,
          nextSelection.id as OntologyResourceCategory,
          projectContext?.id
        ));
      }
    }
    setSelection(nextSelection);
    if (nextSelection?.type === "datasetObjectCreateRequest") {
      const createRequestHref = typeof window === "undefined" ? null : window.location.href;
      const createRequestStillOpen = () => !createRequestHref || window.location.href === createRequestHref;
      void import("../shared/create-object-type-model").then(async ({ createObjectTypeInitialStateFromSelection }) => {
        const objectTypeInitialState = createObjectTypeInitialStateFromSelection(nextSelection);
        if (!objectTypeInitialState || !createRequestStillOpen()) return;
        const requestedObjectTypeId = objectTypeInitialState.id?.trim();
        const sourceProjectId = objectTypeInitialState.projectBinding?.projectId ?? projectContext?.id;
        if (requestedObjectTypeId && objectTypeInitialState.datasourceId && sourceProjectId) {
          if (!isCurrentProjectScope(sourceProjectId)) return;
          const localTarget = localDraftObjects.find(draft => draft.id === requestedObjectTypeId && draftMatchesProject(draft, sourceProjectId));
          const registry = runtimeScopeLoaded ? effectiveData.ontology : null;
          const currentRegistry = registry ?? (localTarget ? null : await refreshOntologyRegistry());
          if (!createRequestStillOpen() || !isCurrentProjectScope(sourceProjectId)) return;
          if (!currentRegistry && !localTarget) {
            clearDatasetPreviewCreateRouteTarget();
            setWorkspaceNotice({
              message: i18n.t("ontology.unavailableDescription"),
              scope: "datasetPreview",
              intent: "danger"
            });
            return;
          }
          const existingObjectType = localTarget ?? currentRegistry?.objectTypes.find(objectType => objectType.id === requestedObjectTypeId);
          if (existingObjectType) {
            setObjectTypeDatasourceAttachment({ incoming: objectTypeInitialState, target: existingObjectType });
            return;
          }
        }
        setObjectTypeWizardInitialState(objectTypeInitialState);
        setObjectTypeWizardOpen(true);
      });
    }
    if (nextSelection?.type !== "platformApplication") return;
    const scope = selectionProjectResourceScope(nextSelection);
    void apiGet<PlatformApplicationResponse>(
      withProjectResourceQuery(
        `/api/apps/${encodeURIComponent(nextSelection.id)}`,
        scope.projectId ?? projectContext?.id,
        scope.resourceId,
        scope.resourceType
      )
    )
      .then((response) => {
        if (response.app) {
          setSelection((current) =>
            current?.type === "platformApplication" && current.id === response.app?.applicationId
              ? { type: "platformApplication", id: response.app.applicationId, payload: response.app }
              : current
          );
        }
      })
      .catch(() => undefined);
    });
  }

  function handleLogicFunctionPublished(definition: LogicFunctionDefinition) {
    setData((current) => ({
      ...current,
      logic: upsertLogicFunctionInRegistry(current.logic, definition)
    }));
  }

  async function handleMarketplaceInstalled() {
    await load();
  }

  async function handleOpenMarketplaceInstallation(installation: MarketplaceInstallation) {
    const [foundryConfig, ontologyRegistry, actionTypeRegistry] = await Promise.all([
      refreshFoundryConfig(),
      refreshOntologyRegistry(),
      refreshActionTypeRegistry()
    ]);
    const { marketplaceInstallationSelection } = await import("./MarketplaceInstallationModel");
    const nextSelection = marketplaceInstallationSelection(
      installation,
      foundryConfig ?? data.foundryConfig,
      ontologyRegistry ?? data.ontology,
      actionTypeRegistry ?? data.actions,
    );
    setQuery("");
    setSelection(nextSelection);
    if (nextSelection?.type === "objectType" || nextSelection?.type === "actionType") {
      setOntologyView("resources");
      setObjectDetailTab("overview");
      setActionDetailTab("overview");
      setFunctionDetailTab("overview");
      navigateToSection("ontology");
    }
  }

  const objectTypeWizardDataSources = useMemo(() => {
    const dataSources = ontologyManagerData.ontology?.dataSources ?? [];
    const initialDatasource = objectTypeWizardInitialState?.datasource;
    if (!initialDatasource || dataSources.some((source) => source.id === initialDatasource.id)) return dataSources;
    return [initialDatasource, ...dataSources];
  }, [ontologyManagerData.ontology?.dataSources, objectTypeWizardInitialState]);
  const objectTypeWizardSubmitterPrincipals = useMemo(() => {
    const principals: Array<{ scope: "organization" | "user" | "group"; principalId: string; label: string }> = [];
    const organizationId = authSession?.user?.organizationId || authSession?.session?.organizationId;
    if (organizationId) principals.push({ scope: "organization", principalId: organizationId, label: organizationId });
    const userId = authSession?.user?.userId || authSession?.principal?.id;
    const userLabel = authSession?.user?.displayName || authSession?.principal?.displayName || userId;
    if (userId && userLabel) principals.push({ scope: "user", principalId: userId, label: userLabel });
    const groupIds = Array.from(new Set([
      ...(authSession?.principal?.groups ?? []),
      ...(authSession?.user?.groups ?? [])
    ].map((groupId) => groupId.trim()).filter(Boolean)));
    groupIds.forEach((groupId) => principals.push({ scope: "group", principalId: groupId, label: groupId }));
    return principals;
  }, [authSession?.principal?.displayName, authSession?.principal?.groups, authSession?.principal?.id, authSession?.session?.organizationId, authSession?.user?.displayName, authSession?.user?.groups, authSession?.user?.organizationId, authSession?.user?.userId]);

  const sectionProjectContext = isFilesApp && filesHomeVisible ? null : projectContext;
  const onSectionProjectContextChange = (project: FileExplorerRecord | null) => workspaceDeparture.run(
    () => (isFilesApp ? handleRouteFilesProjectContextChange : handleRouteProjectContextChange)(project)
  );

  const sectionContent = renderRegisteredSection({
    section,
    i18n,
    authSession,
    data: ontologyManagerData,
    publishedOntology: data.ontology,
    query,
    projectContext: sectionProjectContext,
    projectOptions: projectContextOptions,
    projectContextInitialized,
    selection,
    theme,
      objectDetailTab,
      actionDetailTab,
      functionDetailTab,
      linkDetailTab,
    ontologyView,
    ontologyResourceProblem,
    ontologyWorkingStates,
    refreshing,
    runtimeDataError: error,
    saving,
    onAssistOpen: openAssistDrawer,
    onAssistQuestion: openAssistQuestion,
    onNavigate: handleSectionChange,
    onManagerNavigate: handleManagerSectionChange,
    onProjectContextChange: onSectionProjectContextChange,
    ontologyBranchId,
    onQueryChange: setQuery,
    onSelect: handleSelect,
    onBackHome: () => handleSectionChange("overview"),
    onInstalled: handleMarketplaceInstalled,
    onOpenMarketplaceInstallation: handleOpenMarketplaceInstallation,
      onObjectDetailTabChange: setObjectDetailTab,
      onActionDetailTabChange: setActionDetailTab,
      onFunctionDetailTabChange: setFunctionDetailTab,
      onLinkDetailTabChange: setLinkDetailTab,
    onOntologyRefresh: () => {
      workingOntologyCatalog.refresh();
      void (runtimeScopeLoaded ? refreshOntologyManager() : load());
    },
    ontologyHealth,
    workingOntologyCatalog,
    onSaveObjectConfig: handleSaveObjectTypeConfig,
    onDeleteObjectType: (objectType) => void handleDeleteObjectType(objectType),
    onCreateActionTypeDraft: handleCreateActionTypeDraft,
    onSaveAuxiliaryResourceDraft: handleSaveOntologyAuxiliaryResourceDraft,
    onImportOntologyBlueprint: handleImportOntologyBlueprint,
    onOpenOntologyReviewDraft: handleOpenOntologyReviewDraft,
    onOpenLineageProposal: (draftId) => {
      handleManagerSectionChange("ontology");
      setLinkedOntologyReview({ draftId });
    },
    onOntologyViewChange: handleOntologyViewChange,
    onCreateActionTypeFromLogic: handleCreateActionTypeRequest,
    onLogicFunctionPublished: handleLogicFunctionPublished,
    onDraftAction: (draft, action) => void handleFoundryDraftAction(draft, action),
    onFoundryConfigChanged: () => refreshFoundryConfig().then(() => undefined),
    onDataConnectionChanged: () => void load(),
    onAipControlChanged: (response) => setData((current) => ({ ...current, aipControl: response })),
    onAipControlRequested: () => void loadAipControl()
  });

  const selectedInspectorRows = selection ? selectionDetailRows(selection, i18n) : [];
  const selectedBusinessCapabilities = selection ? businessCapabilitiesForSelection(effectiveData.runtime, selection) : [];
  const inspectorAvailable = !isFullPageApp && Boolean(selection);
  const inspectorVisible = inspectorAvailable && inspectorOpen && !collapseWorkspaceTopNav;
  const showInspectorLaunch = inspectorAvailable && !inspectorOpen && !collapseWorkspaceTopNav;
  const accountDisplayName = localizedAccountDisplayName(authSession, i18n);
  const showWorkspaceRegistryLoading = shouldShowWorkspaceRegistryLoading({
    fullPage: isFullPageApp,
    healthLoaded: Boolean(data.health),
    refreshing,
    runtimeLoaded: Boolean(data.runtime),
    section
  });

  useEffect(() => {
    if (!inspectorAvailable || collapseWorkspaceTopNav) setInspectorOpen(false);
  }, [collapseWorkspaceTopNav, inspectorAvailable]);

  if (isWorkflowLineageApp && (!i18nReady || authLoading)) {
    return <I18nProvider value={i18n}><WorkflowLineageLoading label={i18nReady ? `${i18n.t("common.loading")} ${i18n.t("workflowLineage.title")}` : "Loading application"} /></I18nProvider>;
  }

  if (!i18nReady) {
    return (
      <I18nProvider value={i18n}>
        <main className="auth-shell auth-shell--foundry"><div className="loading-state"><Spinner /></div></main>
      </I18nProvider>
    );
  }

  if (authLoading || !authSession?.authenticated) {
    return (
      <I18nProvider value={i18n}>
        <Suspense fallback={<main className="auth-shell auth-shell--foundry"><div className="loading-state"><Spinner /></div></main>}>
          <FoundryAuthScreen
            auth={authSession}
            error={authError}
            loading={authLoading}
            onAuthenticated={setAuthSession}
            onRetry={() => void loadAuthSession()}
          />
        </Suspense>
      </I18nProvider>
    );
  }

  return (
    <I18nProvider value={i18n}>
      <AuthOperationLifetimeContext.Provider value={authOperationLifetime}>
      <div className={`app-shell top-menu-shell ${theme === "dark" ? "bp6-dark" : ""} ${isPlatformApp ? "files-shell" : ""} ${isHomeApp ? "home-shell" : ""} ${isPipelineApp ? "pipeline-shell" : ""} ${isWorkflowLineageApp ? "workflow-lineage-shell-mode" : ""} ${isWorkshopApp ? "workshop-shell-mode" : ""} ${isDeveloperConsoleApp ? "developer-console-shell-mode" : ""} ${isActionTypeCreateWorkflow ? "action-type-workflow-shell" : ""} ${productRailExpandedForLayout ? "product-expanded" : "product-collapsed"}`} data-theme={theme}>
      <ProductTopBar
        accountDisplayName={accountDisplayName}
        activeSection={section}
        assistOpen={assistOpen} assistAvailable={Boolean(data.runtime?.capabilities.includes("core.assistant")) && !error}
        contextActions={productContextActions}
        contextCrumb={productContextCrumb}
        contextMenu={productContextMenu}
        contextMode={productContextMode}
        contextName={productContextName}
        contextSectionTitle={productContextSectionTitle}
        globalSearchDisabled={accountOpen}
        items={productRailItems}
        locale={locale}
        projectId={projectContext?.id}
        query={query}
        searchPlaceholder={searchPlaceholder}
        showContextChrome={showProductContextChrome}
        showPlatformUtilities={isHomeApp}
        workspaceName={workspaceName}
        onAccountOpen={() => setAccountOpen(true)}
        onAssistOpen={openAssistDrawer}
        onApplicationHome={handleApplicationHome}
        onLocaleChange={setLocale}
        onQueryChange={setQuery}
        onSearchResultOpen={(result) => workspaceDeparture.run(() => handleSearchResultOpen(result))}
        onSectionChange={handleProductTopBarSectionChange}
        onSectionPreload={(targetSection) => void preloadRegisteredSection(targetSection)}
      />
      <ProductContextActionsProvider
        registerDepartureGuard={workspaceDeparture.register}
        setActions={setProductContextActions}
        setApplicationHome={setProductApplicationHome}
        setCrumb={setProductContextCrumb}
        setMenu={setProductContextMenu}
        setMode={setProductContextMode}
      >
        {collapseWorkspaceTopNav ? (
          <OntologyProductContextSlots
            branchId={ontologyBranchId}
            editCount={reviewEditCount}
            inReviewCount={ontologyInReviewCount}
            i18n={i18n}
            isLanding={isOntologyLanding}
            submitCount={ontologyReviewSubmitCount}
            saving={saving}
            canEditOntology={ontologyCapabilities.edit}
            onCreateOntologyResource={(kind) => void handleCreateOntologyResource(kind)}
            onSaveWorkspace={() => void handleOpenOntologyReviewChanges()}
            onBranchChange={setOntologyBranchId}
            projectId={projectContext?.id}
          />
        ) : null}
        <div className={`${navigationOpen ? "main-grid nav-open" : "main-grid nav-collapsed"} ${productRailExpandedForLayout ? "product-expanded" : "product-collapsed"} inspector-closed${inspectorVisible ? " inspector-floating-open" : ""}${isPlatformApp ? " files-app-grid" : isHomeApp ? " home-app-grid" : " workspace-app-grid"}${isActionTypeCreateWorkflow ? " action-type-workflow-grid" : ""}${collapseWorkspaceTopNav ? " no-workspace-top-nav" : ""}`}>
        {showWorkspaceTopNav ? (
            <TopNav
            canEditOntology={ontologyCapabilities.edit}
            dirty={dirty}
            editCount={reviewEditCount}
            ontologyInReviewCount={ontologyInReviewCount}
            ontologySubmitCount={ontologyReviewSubmitCount}
            foundryConfig={data.foundryConfig}
            isFilesApp={isFilesApp}
            isOntologyApp={section === "ontology"}
            showOntologySaveControls={section === "ontology" && !isOntologyLanding}
            locale={locale}
            query={query}
            refreshing={refreshing}
            savedLabel={savedLabel}
            searchPlaceholder={searchPlaceholder}
            sectionIcon={managerSectionIcon}
            sectionTitle={productContextSectionTitle}
            accountDisplayName={accountDisplayName}
            accountSubtitle={authSession?.user?.email || authSession?.user?.username || authSession?.principal?.source}
            saving={saving}
            status={status}
            theme={theme}
            businessCapabilityValidation={effectiveData.runtime?.businessCapabilityValidation}
            onCreateOntologyResource={(kind) => void handleCreateOntologyResource(kind)}
            onAccountOpen={() => setAccountOpen(true)}
            onLocaleChange={setLocale}
            onOpenAipLogicApp={handleOpenAipLogicApp}
            onNavigateSection={handleSectionChange}
            onQueryChange={setQuery}
            onRefresh={() => void load()}
            onLogout={() => void handleLogout()}
            onSaveWorkspace={() => {
              if (section === "ontology") {
                void handleOpenOntologyReviewChanges();
              } else {
                void handleSaveWorkspace();
              }
            }}
            onThemeToggle={() => setTheme(theme === "light" ? "dark" : "light")}
          />
        ) : null}
        {!isFullPageApp && !isActionTypeCreateWorkflow ? (
          <Suspense fallback={null}>
            <ManagerNavigation
              actionCount={count(effectiveData.actions?.actionTypes)}
              assistName={assistName}
              availableSections={availableSections}
              functionCount={count(effectiveData.logic?.functions)}
              groupCount={count(ontologyManagerData.ontology?.groups)}
              interfaceCount={count(ontologyManagerData.ontology?.interfaces)}
              linkCount={ontologyManagerData.ontologyCatalog?.links.length ?? count(ontologyManagerData.ontology?.links)}
              objectCount={ontologyCatalogDefinitions.length}
              sourceMappingCount={ontologyManagerData.ontologyCatalog?.sourceMappings.length}
              ontologyHealthIssueCount={activeOntologyHealthIssueCount(
                ontologyHealth.report,
                ontologyCatalog.healthIssues
              )}
              ontologyCodeRepositoryCount={count(ontologyManagerData.ontology?.ontologyCodeRepositories)}
              objectDetailStats={selectedObjectDetailStats}
              objectDetailTab={objectDetailTab}
              actionDetailTab={actionDetailTab}
              functionDetailTab={functionDetailTab}
              ontologyView={ontologyView}
              propertyCount={ontologyCatalogDefinitions.reduce(
                (sum, objectType) => sum + objectTypePropertyIds(objectType).length,
                0
              )}
              sharedPropertyCount={count(ontologyManagerData.ontology?.sharedProperties)}
              valueTypeCount={count(ontologyManagerData.ontology?.valueTypes)}
              projectContext={projectContext}
              projectOptions={projectContextOptions}
              section={section}
              selectedObjectType={selectedOntologyObjectType}
              selectedObjectInterfaceCount={selectedOntologyObjectType
                ? (ontologyManagerData.ontology?.interfaces ?? []).filter((ontologyInterface) =>
                  selectedOntologyObjectType.interfaces?.includes(ontologyInterface.id)
                  || ontologyInterface.implementedBy.includes(selectedOntologyObjectType.id)
                  || ontologyInterface.implementations?.some(
                    (implementation) => implementation.objectTypeId === selectedOntologyObjectType.id
                  )
                ).length
                : 0}
              selectedActionType={selectedOntologyActionType}
              selectedFunction={selectedOntologyFunction}
              selectedResourceCategory={selectedOntologyResourceCategory}
              workspaceName={workspaceName}
              onAssistOpen={openAssistDrawer}
              onObjectDetailTabChange={setObjectDetailTab}
              onActionDetailTabChange={setActionDetailTab}
              onFunctionDetailTabChange={setFunctionDetailTab}
              onOntologyResourceCategoryChange={handleOntologyResourceCategoryChange}
              onOntologyViewChange={handleOntologyViewChange}
              onProjectContextChange={(project) => workspaceDeparture.run(() => handleRouteProjectContextChange(project))}
              onSectionChange={(nextSection) => workspaceDeparture.run(() => handleManagerSectionChange(nextSection))}
            />
          </Suspense>
        ) : null}

        <main className={`${isPlatformApp ? "files-app-pane" : isHomeApp ? "home-app-pane" : "content-pane"}${showObjectPreviewDock ? " has-object-preview-dock" : ""}`}>
          {!isFullPageApp && !isOntologyLanding && !isOntologyObjectDetail ? (
            <Suspense fallback={null}>
              <WorkspaceBanner
                activeSection={activeSection}
                goal={data.design?.nextBuildPriorities[0]}
                saving={saving}
                canOpenDesignJson={Boolean(designJsonPath)}
                onOpenDesignJson={() => {
                  if (!designJsonPath) return;
                  window.open(designJsonPath, "_blank", "noopener,noreferrer");
                }}
                onReviewChanges={() => void handleReviewChanges()}
              />
            </Suspense>
          ) : null}

          {visibleWorkspaceNotice ? (
            <Callout className="workspace-notice" icon="info-sign" intent={visibleWorkspaceNotice.intent ?? "primary"}>
              <div className="workspace-notice__content">
                <span className="workspace-notice__message">{visibleWorkspaceNotice.message}</span>
                <Button
                  aria-label={i18n.t("common.close")}
                  className="workspace-notice__close"
                  icon="cross"
                  minimal
                  small
                  onClick={() => setWorkspaceNotice(null)}
                />
              </div>
            </Callout>
          ) : null}

          {error ? (
            <Callout intent="warning" icon="warning-sign">
              {error}
            </Callout>
          ) : null}

          {showWorkspaceRegistryLoading ? (
            <div className="loading-state">
              <Spinner />
              <span>{i18n.t("workspace.loadingRegistry")}</span>
            </div>
          ) : (
            <Fragment key={`${section}:${applicationHomeEpoch}`}>
              {sectionContent}
            </Fragment>
          )}
          {showObjectPreviewDock && selectedOntologyObjectType ? (
            <Suspense fallback={null}>
              <ObjectPreviewDock
                key={JSON.stringify([projectContext?.id, ontologyBranchId, ontologyScopedResourceKey(selectedOntologyObjectType)])}
                branchId={ontologyBranchId}
                objectType={selectedOntologyObjectType}
                projectId={projectContext?.id}
                section={section}
                onSelect={handleSelect}
              />
            </Suspense>
          ) : null}
        </main>

      </div>
      {showInspectorLaunch ? (
        <Button
          className="inspector-launch"
          icon="properties"
          onClick={() => setInspectorOpen(true)}
          text={i18n.t("inspector.title")}
          title={i18n.t("inspector.title")}
        />
      ) : null}
      {inspectorVisible ? (
        <Suspense fallback={null}>
          <InspectorPane
            businessCapabilities={selectedBusinessCapabilities}
            businessCapabilityValidation={effectiveData.runtime?.businessCapabilityValidation}
            onClose={() => setInspectorOpen(false)}
            onSelect={handleSelect}
            selectedRows={selectedInspectorRows}
            selection={selection}
          />
        </Suspense>
      ) : null}
      {assistMounted ? (
        <Suspense fallback={null}>
          <RuntimeAssistDrawer
            account={authSession?.user ?? null}
            data={effectiveData}
            open={assistOpen}
            railExpanded={productRailExpandedForLayout}
            request={assistRequest}
            section={section}
            selection={selection}
            status={status}
            onClose={() => setAssistOpen(false)}
          />
        </Suspense>
      ) : null}
      {accountOpen ? (
        <Suspense fallback={null}>
          <AccountSettingsPanel
            open={accountOpen}
            session={authSession}
            securityEnrollmentRequired={securityEnrollmentRequired}
            onClose={() => {
              setAccountOpen(false);
            }}
            onLogout={() => void handleLogout()}
            onOpenAdministration={(target) => workspaceDeparture.run(() => openAccountAdministration(target))}
            onSessionRefresh={setAuthSession}
          />
        </Suspense>
      ) : null}
      {objectTypeWizardOpen && ontologyCapabilities.edit && (workingOntologyCatalog.status === "published" || workingOntologyCatalog.status === "ready") ? (
        <Suspense fallback={null}>
          <CreateObjectTypeDialog
            actionTypes={effectiveData.actions?.actionTypes ?? []}
            dataSources={objectTypeWizardDataSources}
            groups={ontologyManagerData.ontology?.groups ?? []}
            interfaces={ontologyManagerData.ontology?.interfaces ?? []}
            valueTypes={ontologyManagerData.ontology?.valueTypes}
            existingObjectTypeIds={[
              ...(ontologyManagerData.ontology?.objectTypes ?? []).map((objectType) => objectType.id),
              ...localDraftObjects.map((objectType) => objectType.id)
            ]}
            initialState={objectTypeWizardInitialState}
            open={objectTypeWizardOpen}
            projectContext={projectContext}
            projectOptions={projectContextOptions}
            saving={saving}
            sourceMappings={ontologyCatalog.sourceMappings}
            submitterPrincipals={objectTypeWizardSubmitterPrincipals}
            onClose={() => {
              clearDatasetPreviewCreateRouteTarget();
              setObjectTypeWizardOpen(false);
              setObjectTypeWizardInitialState(null);
            }}
            onCreate={(value) => {
              clearDatasetPreviewCreateRouteTarget();
              setObjectTypeWizardOpen(false);
              setObjectTypeWizardInitialState(null);
              void handleNewDraftObject(value);
            }}
          />
        </Suspense>
      ) : null}
      {objectTypeDatasourceAttachment ? (
        <Suspense fallback={null}>
          <ObjectTypeDatasourceAttachmentDialog
            i18n={i18n}
            incoming={objectTypeDatasourceAttachment.incoming}
            open
            saving={saving}
            target={objectTypeDatasourceAttachment.target}
            onClose={() => {
              clearDatasetPreviewCreateRouteTarget();
              setObjectTypeDatasourceAttachment(null);
            }}
            onAttach={async (objectType, alreadyAttached) => {
              const result = alreadyAttached
                ? { status: "saved" as const, objectType }
                : await handleSaveObjectTypeConfig(objectType, { retainLocalOnFailure: false });
              if (result.status === "failed") return result;
              setObjectTypeDatasourceAttachment(current => current === objectTypeDatasourceAttachment ? null : current);
              if (result.status === "scopeChanged") return result;
              clearDatasetPreviewCreateRouteTarget();
              navigateToSection("ontology");
              setOntologyView("resources");
              setObjectDetailTab("data");
              if (typeof window !== "undefined") {
                replaceBrowserRoutePath(ontologyObjectTypeRoutePath(
                  window.location.href,
                  result.objectType.id,
                  projectContext?.id,
                  "data"
                ));
              }
              setSelection({ type: "objectType", id: result.objectType.id, payload: result.objectType });
              return result;
            }}
          />
        </Suspense>
      ) : null}
      {deletePreflightOpen ? (
        <Suspense fallback={null}>
          <DeleteObjectTypePreflightDialog
            error={deletePreflightError}
            loading={deletePreflightLoading}
            objectType={deletePreflightObject}
            open={deletePreflightOpen}
            preflight={deletePreflight}
            saving={saving}
            onClose={closeDeletePreflight}
            onCreateDraft={() => void handleCreateObjectTypeDeleteDraft()}
            onOpenDependency={handleOpenDeleteDependency}
          />
        </Suspense>
      ) : null}
      {reviewChangesOpen ? (
        <Suspense fallback={null}>
          <ReviewChangesDialog
            canUseAdministrativeSelfApproval={sessionHasPlatformAdminAuthority(authSession)}
            capabilities={ontologyCapabilities}
            drafts={focusedTerminalReview ? [focusedTerminalReview.draft] : reviewWorkspaceDrafts}
            error={reviewChangesError}
            focusDraftIds={reviewFocusDraftIds ?? undefined}
            open={reviewChangesOpen}
            projectId={projectContext?.id}
            saving={saving}
            workingStates={focusedTerminalReview ? [focusedTerminalReview.workingState] : ontologyWorkingStates}
            onClose={() => {
              setTerminalOntologyReview(null);
              setReviewChangesOpen(false);
            }}
            onDraftAction={(draft, action, workingState) => void handleFoundryDraftAction(draft, action, workingState)}
            onAdministrativeApproveAll={(workingState) => void handleAdministrativeApproveOntologyWorkingState(workingState)}
            onRebase={(workingState) => void handleRebaseOntologyWorkingState(workingState)}
            onResourceReview={(workingState, resource, decision) => void handleReviewOntologyWorkingStateResource(workingState, resource, decision)}
            onResolveConflicts={(workingState, strategy) => void handleResolveOntologyWorkingStateConflicts(workingState, strategy)}
            onSaveMigrationPlan={(workingState, instructions) => void handleSaveOntologySchemaMigrationPlan(workingState, instructions)}
            onSaveToOntology={(draftIds) => void handleSavePendingOntologyChanges(draftIds)}
          />
        </Suspense>
      ) : null}
      </ProductContextActionsProvider>
      </div>
      </AuthOperationLifetimeContext.Provider>
    </I18nProvider>
  );
}
