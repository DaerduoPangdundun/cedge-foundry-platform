import { Button, Callout, Icon, Spinner, Tag } from "@blueprintjs/core";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { apiGet, apiPost } from "../../../shared/api";
import { EmptyState } from "../../../components/common";
import {
  useProductContextActions,
  useProductContextCrumb,
  useProductContextMenu,
} from "../../../components/layout/ProductContextActions";
import { useI18n } from "../../../i18n/context";
import "../../../styles/vendor/blueprint-deferred-forms.scss";
import { withProjectIdQuery } from "../../../shared/project-query";
import { projectCanWriteResources } from "../../../shared/project-records";
import { MARKETPLACE_OPERATION } from "../../../shared/types";
import type {
  FileExplorerRecord,
  FoundryConfigDraftRecord,
  FoundryConfigDraftsResponse,
  MarketplaceCatalogResponse,
  MarketplaceDependencyGraph,
  MarketplaceAutoUpgradePolicyDraftResponse,
  MarketplaceAutoUpgradePolicyRequest,
  MarketplaceInstallation,
  MarketplaceInstallationOperation,
  MarketplaceInstallationBatchPreflightResponse,
  MarketplaceInstallationBatchResponse,
  MarketplaceInstallationDraft,
  MarketplaceInstallationDraftResponse,
  MarketplaceInstallationDraftSaveRequest,
  MarketplaceInstallationDraftsResponse,
  MarketplaceInstallationPreflightResponse,
  MarketplaceInstallationResponse,
  MarketplaceInstallRequest,
  MarketplaceLinkedInstallationCandidatesResponse,
  MarketplaceLinkedProductAvailability,
  MarketplaceLinkedInstallationCandidate,
  MarketplaceLinkedProductInstallationReference,
  MarketplaceInputPresetSelection,
  MarketplaceInstallationTarget,
  MarketplacePlaceholderInputsResponse,
  MarketplaceProjectLockResponse,
  MarketplaceProjectUnlockResponse,
  MarketplaceProduct,
  MarketplaceProductInstallationMode,
  MarketplaceProductDeprecationDraftResponse,
  MarketplaceProductDeprecationRequest,
  MarketplaceProductAuthoringOptionsResponse,
  MarketplaceProductAuthoringPreviewResponse,
  MarketplaceProductAuthoringRequest,
  MarketplaceProductDraftResponse,
  MarketplaceProductExportResponse,
  MarketplaceProductImportDraftResponse,
  MarketplaceProductImportPreviewResponse,
  MarketplaceReleaseReadinessResponse,
  MarketplaceProductTransferFile,
  MarketplaceProductTransferReadinessResponse,
  MarketplaceProductVersion,
  MarketplaceProductVersionRecallDraftResponse,
  MarketplaceStoreAuthoringRequest,
  MarketplaceStoreDraftResponse,
  MarketplaceStoreSettingsDraftResponse,
  MarketplaceStoreSettingsRequest,
  MarketplaceStoreContentImportDraftResponse,
  MarketplaceStoreContentImportPreviewResponse,
  MarketplaceUninstallDraftResponse,
  MarketplaceUninstallPreviewResponse,
  PlatformAuthSessionResponse,
  PlatformProjectListResponse,
  PlatformProjectRecord,
  PlatformProjectResourceListResponse,
  PlatformProjectResourceRecord,
  PlatformRuntimeResponse,
  Selection,
} from "../../../shared/types";
import { matchesQuery } from "../../../shared/utils";
import {
  contentOrder,
  findMarketplaceStore,
  formatMarketplaceDate,
  latestInstallationForProduct,
  latestInstalledMarketplaceVersion,
  marketplaceInstallationCountFromStorage,
  marketplaceInstallationDraftPreflightReady,
  marketplaceInstallationBatchTargets,
  marketplaceInstallationAttemptId,
  marketplaceInstallationCanReconcile,
  marketplaceInstallationJobLabelKey,
  marketplaceInstallationLineageDistance,
  marketplaceUninstallStatusLabelKey,
  marketplaceInstallRequest,
  marketplaceInstallationsWithBatchResponse,
  marketplaceInstallationsWithResponse,
  marketplaceContentLabels,
  marketplaceInputValuesForTargetProject,
  marketplaceInputValuesWithLinkedReferences,
  marketplaceInputPresetDefaults,
  marketplaceLinkedInputValues,
  marketplaceInstallationPosition,
  marketplaceInstallationSelectionStoreId,
  marketplaceInstallationSupportsProjectLock,
  marketplaceProductCanJoinInstallationSelection,
  marketplaceProductContentCount,
  marketplaceProductsInDependencyOrder,
  marketplaceProductForVersion,
  marketplaceReleaseChannelAccepts,
  marketplaceRemainingInstallationQueue,
  marketplaceVersionsForProduct,
  productDetailTabs,
  productInstallState,
  productStatusDescriptionKey,
  productStatusIntent,
  productStatusLabelKey,
  toggleMarketplaceProductSelection,
  type ProductDetailTab,
  type ProductInstallState,
} from "../model/MarketplaceModel";
import { MarketplaceAuthoringDialog } from "../product-builder/MarketplaceAuthoringDialog";
import { MarketplaceHelpPanel } from "../help/MarketplaceHelpPanel";
import {
  MarketplaceInstallDialog,
  type MarketplaceLinkedProductConfigurationDraft,
} from "../install/MarketplaceInstallDialog";
import { MarketplaceDiscoveryHome } from "../catalog/MarketplaceDiscoveryHome";
import { MarketplaceVersionRecallDialog } from "../dialogs/MarketplaceVersionRecallDialog";
import { MarketplaceStoreAuthoringDialog } from "../dialogs/MarketplaceStoreAuthoringDialog";
import { MarketplaceStoreSettingsDialog } from "../dialogs/MarketplaceStoreSettingsDialog";
import { MarketplaceProductTransferDialog } from "../dialogs/MarketplaceProductTransferDialog";
import { MarketplaceAutoUpgradePolicyDialog } from "../dialogs/MarketplaceAutoUpgradePolicyDialog";
import { MarketplaceUninstallDialog } from "../dialogs/MarketplaceUninstallDialog";
import { MarketplaceForceDeleteUninstallDialog } from "../dialogs/MarketplaceForceDeleteUninstallDialog";
import { MarketplaceProjectUnlockDialog } from "../dialogs/MarketplaceProjectUnlockDialog";
import { MarketplaceProductDeprecationDialog } from "../dialogs/MarketplaceProductDeprecationDialog";
import { MarketplaceInstallationsPanel } from "../installations/MarketplaceInstallationsPanel";
import { MarketplaceLinkedProductsPanel } from "../detail/MarketplaceLinkedProductsPanel";
import { MarketplaceProductDraftGroupsPanel } from "../draft-groups/MarketplaceProductDraftGroupsPanel";
import {
  marketplaceProductNewVersionRequest,
  marketplaceProductReleaseChannels,
} from "../product-builder/MarketplaceProductBuilderModel";
import { loadMarketplaceCatalogPages } from "../services/marketplaceCatalogClient";
import { marketplaceRouteIntent } from "../services/marketplaceRouteIntent";
import {
  marketplaceInstallationDraftResumeState,
  marketplaceInstallationDraftSaveRequest,
} from "../install/MarketplaceInstallationDraftModel";
import "../../../styles/marketplace.css";
import { ontologyProjectCapabilities } from "../../../shared/ontology-authorization-model";
import { useMarketplaceGovernanceActions } from "./useMarketplaceGovernanceActions";
import { useMarketplaceInstallationActions } from "./useMarketplaceInstallationActions";
export {
  marketplaceInstallationCountFromStorage,
  marketplaceInstallationsWithResponse,
} from "../model/MarketplaceModel";
export { MarketplaceWorkshopApplicationSelector } from "../install/MarketplaceWorkshopApplicationSelector";

export type MarketplaceProps = {
  authSession: PlatformAuthSessionResponse | null;
  projectContext: FileExplorerRecord | null;
  query: string;
  runtime: PlatformRuntimeResponse | null;
  onInstalled: () => Promise<void> | void;
  onOpenInstallation: (
    installation: MarketplaceInstallation,
  ) => Promise<void> | void;
  onSelect: (selection: Selection) => void;
};

type MarketplaceUiDefaultRole = "viewer" | "editor" | "owner";

const marketplaceUiRoleRank = { viewer: 1, member: 2, owner: 3 } as const;
const marketplaceUiDefaultRoleRank = { viewer: 1, editor: 2, owner: 3 } as const;

function marketplaceOperationAllowed(
  authSession: PlatformAuthSessionResponse | null,
  project: Pick<FileExplorerRecord, "role"> | null,
  operation: string,
  normallyGrantedTo: MarketplaceUiDefaultRole,
): boolean {
  const permissions = new Set([
    ...(authSession?.user?.permissions ?? []),
    ...(authSession?.principal?.permissions ?? []),
  ]);
  if (permissions.has("platform.admin") || permissions.has(operation)) return true;
  return Boolean(
    project
    && marketplaceUiRoleRank[project.role] >= marketplaceUiDefaultRoleRank[normallyGrantedTo],
  );
}

export function useMarketplaceController({
  authSession,
  projectContext,
  query,
  runtime,
  onInstalled,
  onOpenInstallation,
  onSelect,
}: MarketplaceProps) {
  const i18n = useI18n();
  const ontologyCapabilities = ontologyProjectCapabilities(
    authSession,
    projectContext,
  );
  const [catalog, setCatalog] = useState<MarketplaceCatalogResponse | null>(
    null,
  );
  const [installationStorage, setInstallationStorage] = useState<
    MarketplaceInstallationResponse["storage"] | null
  >(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [productQuery, setProductQuery] = useState("");
  const [productCategory, setProductCategory] = useState("all");
  const [productStatusFilter, setProductStatusFilter] = useState<
    "all" | ProductInstallState
  >("all");
  const [showInstallations, setShowInstallations] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [activeStoreId, setActiveStoreId] = useState<string | null>(null);
  const [activeProductId, setActiveProductId] = useState<string | null>(null);
  const [activeProductVersion, setActiveProductVersion] = useState<
    string | null
  >(null);
  const [productDetailTab, setProductDetailTab] =
    useState<ProductDetailTab>("overview");
  const [activeInstallationId, setActiveInstallationId] = useState<
    string | null
  >(null);
  const [installingProduct, setInstallingProduct] =
    useState<MarketplaceProduct | null>(null);
  const [installationQueue, setInstallationQueue] = useState<
    MarketplaceProduct[]
  >([]);
  const [installationBatchTotal, setInstallationBatchTotal] = useState(0);
  const [installationBatchProductIds, setInstallationBatchProductIds] =
    useState<Set<string>>(() => new Set());
  const [installationBatchRequests, setInstallationBatchRequests] = useState<
    MarketplaceInstallRequest[]
  >([]);
  const [installationIdempotencyKey, setInstallationIdempotencyKey] =
    useState("");
  const [installationDrafts, setInstallationDrafts] = useState<MarketplaceInstallationDraft[]>([]);
  const [activeInstallationDraftId, setActiveInstallationDraftId] = useState<string | null>(null);
  const [activeInstallationDraftUpdatedAt, setActiveInstallationDraftUpdatedAt] = useState<string | null>(null);
  const [installationDraftSaving, setInstallationDraftSaving] = useState(false);
  const [requestedInstallationOperation, setRequestedInstallationOperation] =
    useState<MarketplaceInstallationOperation | undefined>(undefined);
  const [requestedSourceInstallationId, setRequestedSourceInstallationId] =
    useState<string | undefined>(undefined);
  const [installationProjects, setInstallationProjects] = useState<
    PlatformProjectRecord[]
  >([]);
  const [linkedReferenceProjects, setLinkedReferenceProjects] = useState<
    PlatformProjectRecord[]
  >([]);
  const routeIntent = useMemo(
    () =>
      marketplaceRouteIntent(
        typeof window === "undefined" ? "" : window.location.search,
      ),
    [],
  );
  const handledRouteIntentRef = useRef<string | null>(null);
  const [installProjectId, setInstallProjectId] = useState("");
  const [installMode, setInstallMode] =
    useState<MarketplaceProductInstallationMode>("production");
  const [installTarget, setInstallTarget] =
    useState<MarketplaceInstallationTarget>({});
  const [installTargetFolders, setInstallTargetFolders] = useState<
    PlatformProjectResourceRecord[]
  >([]);
  const [installTargetResources, setInstallTargetResources] = useState<
    PlatformProjectResourceRecord[]
  >([]);
  const [placeholderGenerating, setPlaceholderGenerating] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedProductIds, setSelectedProductIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [draftRecords, setDraftRecords] = useState<FoundryConfigDraftRecord[]>(
    [],
  );
  const [inputValues, setInputValues] = useState<Record<string, string>>({});
  const [inputPresetSelections, setInputPresetSelections] = useState<
    Record<string, MarketplaceInputPresetSelection>
  >({});
  const [installPreflight, setInstallPreflight] =
    useState<MarketplaceInstallationPreflightResponse | null>(null);
  const [installationBatchPreflight, setInstallationBatchPreflight] =
    useState<MarketplaceInstallationBatchPreflightResponse | null>(null);
  const [installationDependencyGraph, setInstallationDependencyGraph] =
    useState<MarketplaceDependencyGraph | null>(null);
  const [linkedProductAvailability, setLinkedProductAvailability] =
    useState<MarketplaceLinkedProductAvailability[]>([]);
  const [linkedProductReferences, setLinkedProductReferences] = useState<
    MarketplaceLinkedProductInstallationReference[]
  >([]);
  const [linkedCandidatesLoading, setLinkedCandidatesLoading] = useState(false);
  const [linkedProductConfiguration, setLinkedProductConfiguration] =
    useState<MarketplaceLinkedProductConfigurationDraft | null>(null);
  const [installing, setInstalling] = useState(false);
  const [authoringOpen, setAuthoringOpen] = useState(false);
  const [storeAuthoringOpen, setStoreAuthoringOpen] = useState(false);
  const [storeAuthoringSaving, setStoreAuthoringSaving] = useState(false);
  const [storeSettingsOpen, setStoreSettingsOpen] = useState(false);
  const [storeSettingsSaving, setStoreSettingsSaving] = useState(false);
  const [productImportOpen, setProductImportOpen] = useState(false);
  const [productImportBusy, setProductImportBusy] = useState(false);
  const [productImportPreview, setProductImportPreview] =
    useState<MarketplaceProductImportPreviewResponse | MarketplaceStoreContentImportPreviewResponse | null>(null);
  const [productExportBusy, setProductExportBusy] = useState(false);
  const [productTransferReadiness, setProductTransferReadiness] =
    useState<MarketplaceProductTransferReadinessResponse | null>(null);
  const [releaseReadiness, setReleaseReadiness] =
    useState<MarketplaceReleaseReadinessResponse | null>(null);
  const [releaseReadinessBusy, setReleaseReadinessBusy] = useState(false);
  const [publishingCenterOpen, setPublishingCenterOpen] = useState(false);
  const [authoringOptions, setAuthoringOptions] =
    useState<MarketplaceProductAuthoringOptionsResponse | null>(null);
  const [authoringPreview, setAuthoringPreview] =
    useState<MarketplaceProductAuthoringPreviewResponse | null>(null);
  const [authoringSaving, setAuthoringSaving] = useState(false);
  const [recallingVersion, setRecallingVersion] =
    useState<MarketplaceProductVersion | null>(null);
  const [recallReason, setRecallReason] = useState("");
  const [recallSaving, setRecallSaving] = useState(false);
  const [autoUpgradeOpen, setAutoUpgradeOpen] = useState(false);
  const [autoUpgradeSaving, setAutoUpgradeSaving] = useState(false);
  const [uninstallingInstallation, setUninstallingInstallation] =
    useState<MarketplaceInstallation | null>(null);
  const [uninstallReason, setUninstallReason] = useState("");
  const [uninstallConfirmation, setUninstallConfirmation] = useState("");
  const [uninstallPreview, setUninstallPreview] =
    useState<MarketplaceUninstallPreviewResponse | null>(null);
  const [uninstallPreviewLoading, setUninstallPreviewLoading] = useState(false);
  const [uninstallSaving, setUninstallSaving] = useState(false);
  const [retryingUninstallId, setRetryingUninstallId] = useState<string | null>(
    null,
  );
  const [forceDeletingInstallation, setForceDeletingInstallation] =
    useState<MarketplaceInstallation | null>(null);
  const [forceDeleteReason, setForceDeleteReason] = useState("");
  const [forceDeleteConfirmation, setForceDeleteConfirmation] = useState("");
  const [forceDeleting, setForceDeleting] = useState(false);
  const [retryingInstallationId, setRetryingInstallationId] = useState<
    string | null
  >(null);
  const [reconcilingInstallationId, setReconcilingInstallationId] = useState<
    string | null
  >(null);
  const [unlockingInstallation, setUnlockingInstallation] =
    useState<MarketplaceInstallation | null>(null);
  const [unlockProjectReason, setUnlockProjectReason] = useState("");
  const [unlockProjectConfirmation, setUnlockProjectConfirmation] =
    useState("");
  const [unlockingProject, setUnlockingProject] = useState(false);
  const [lockingProjectInstallationId, setLockingProjectInstallationId] =
    useState<string | null>(null);
  const [productDeprecationOpen, setProductDeprecationOpen] = useState(false);
  const [productDeprecationSaving, setProductDeprecationSaving] =
    useState(false);
  const [authoringRequest, setAuthoringRequest] =
    useState<MarketplaceProductAuthoringRequest>({
      productId: "",
      storeId: "",
      name: "",
      summary: "",
      description: "",
      category: "Applications",
      version: "1.0.0",
      releaseChannel: "release",
      installationMode: "production",
      productSettings: {
        preserveFolderStructure: false,
        buildDatasets: false,
        buildModels: false,
      },
      icon: "applications",
      tags: [],
      builder: "",
      workshopAppIds: [],
      vertexGraphs: [],
      manualActionTypeIds: [],
      ontologyObjectTypeIds: [],
      externalOntologyObjectTypeIds: [],
      actionTypeIds: [],
    });

  const currentProjectId = projectContext?.id ?? null;
  const projectCanMutateMarketplace = Boolean(
    currentProjectId && projectContext?.role !== "viewer",
  );
  const canCreateMarketplaceStore = projectCanMutateMarketplace
    && marketplaceOperationAllowed(authSession, projectContext, MARKETPLACE_OPERATION.createLocalStore, "editor");
  const canEditMarketplaceStore = projectCanMutateMarketplace
    && marketplaceOperationAllowed(authSession, projectContext, MARKETPLACE_OPERATION.editLocalStore, "editor");
  const canLinkMarketplaceStores = marketplaceOperationAllowed(
    authSession,
    projectContext,
    MARKETPLACE_OPERATION.linkToLocalStore,
    "viewer",
  );
  const canManageMarketplaceStore = canEditMarketplaceStore || canLinkMarketplaceStores;
  const canAuthorMarketplaceProduct = projectCanMutateMarketplace
    && [
      MARKETPLACE_OPERATION.createProduct,
      MARKETPLACE_OPERATION.editProduct,
      MARKETPLACE_OPERATION.uploadAttachment,
    ].every((operation) => marketplaceOperationAllowed(authSession, projectContext, operation, "editor"));
  const canExportMarketplaceProduct = projectCanMutateMarketplace
    && marketplaceOperationAllowed(authSession, projectContext, MARKETPLACE_OPERATION.exportProduct, "owner");
  const canImportMarketplaceProduct = projectCanMutateMarketplace
    && marketplaceOperationAllowed(authSession, projectContext, MARKETPLACE_OPERATION.importProduct, "owner");
  const canInstallMarketplaceProduct = projectCanMutateMarketplace
    && [
      [MARKETPLACE_OPERATION.readLocalStore, "viewer"],
      [MARKETPLACE_OPERATION.installFromLocalStore, "viewer"],
      [MARKETPLACE_OPERATION.useResourceAsInput, "viewer"],
      [MARKETPLACE_OPERATION.installIn, "editor"],
    ].every(([operation, role]) => marketplaceOperationAllowed(
      authSession,
      projectContext,
      operation,
      role as MarketplaceUiDefaultRole,
    ));
  const canEditMarketplaceProduct = projectCanMutateMarketplace
    && marketplaceOperationAllowed(authSession, projectContext, MARKETPLACE_OPERATION.editProduct, "editor");
  const canFinalizeMarketplaceProduct = projectCanMutateMarketplace
    && marketplaceOperationAllowed(authSession, projectContext, MARKETPLACE_OPERATION.finalizeProduct, "owner");
  const projectRequiredMessage = i18n.t("marketplace.projectRequired");
  const marketplaceLoadFailedMessage = i18n.t("marketplace.loadFailed");
  const marketplaceLoadAbortRef = useRef<AbortController | null>(null);
  const marketplaceAuthoringHandoffRef = useRef(false);
  const cancelMarketplaceLoad = useCallback(() => {
    const activeController = marketplaceLoadAbortRef.current;
    marketplaceLoadAbortRef.current = null;
    activeController?.abort();
  }, []);

  const loadMarketplace = useCallback(async () => {
    cancelMarketplaceLoad();
    const controller = new AbortController();
    marketplaceLoadAbortRef.current = controller;
    setLoading(true);
    setNotice(null);
    try {
      const [marketplaceResult, draftsResult, projectsResult] =
        await Promise.allSettled([
          loadMarketplaceCatalogPages(
            currentProjectId,
            (path, requestSignal) =>
              apiGet<MarketplaceCatalogResponse>(path, {
                signal: requestSignal,
              }),
            controller.signal,
          ),
          apiGet<FoundryConfigDraftsResponse>(
            withProjectIdQuery(
              "/api/foundry-config/drafts?limit=200",
              currentProjectId,
            ),
            { signal: controller.signal },
          ),
          apiGet<PlatformProjectListResponse>("/api/projects?limit=100", {
            signal: controller.signal,
          }),
        ]);
      if (
        controller.signal.aborted ||
        marketplaceLoadAbortRef.current !== controller
      )
        return;
      if (marketplaceResult.status === "rejected") {
        throw marketplaceResult.reason;
      }
      const result = marketplaceResult.value;
      const writableProjects = projectsResult.status === "fulfilled"
        ? projectsResult.value.items.filter(
            (project) => project.status === "active" && projectCanWriteResources(project),
          )
        : [];
      const draftProjectIds = [...new Set([
        ...writableProjects.map((project) => project.projectId),
        ...(currentProjectId ? [currentProjectId] : []),
      ])];
      const installationDraftResults = await Promise.allSettled(
        draftProjectIds.map((projectId) =>
          apiGet<MarketplaceInstallationDraftsResponse>(
            withProjectIdQuery("/api/marketplace/installation-drafts?limit=50", projectId),
            { signal: controller.signal },
          )
        ),
      );
      if (
        controller.signal.aborted ||
        marketplaceLoadAbortRef.current !== controller
      ) return;
      setCatalog(result);
      setInstallationStorage(result.storage ?? null);
      setDraftRecords(
        draftsResult.status === "fulfilled" ? draftsResult.value.items : [],
      );
      setInstallationDrafts(
        installationDraftResults.flatMap((draftResult) =>
          draftResult.status === "fulfilled" ? draftResult.value.drafts : []
        ).sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)),
      );
      const installationDraftFailure = installationDraftResults.find(
        (draftResult) => draftResult.status === "rejected",
      );
      if (installationDraftFailure?.status === "rejected") {
        setNotice(
          installationDraftFailure.reason instanceof Error
            ? installationDraftFailure.reason.message
            : marketplaceLoadFailedMessage,
        );
      }
      setInstallationProjects(writableProjects);
      setLinkedReferenceProjects(
        projectsResult.status === "fulfilled"
          ? projectsResult.value.items.filter((project) => project.status === "active")
          : [],
      );
      setActiveStoreId((current) =>
        current && result.stores.some((store) => store.storeId === current)
          ? current
          : null,
      );
      setActiveProductId((current) =>
        current &&
        result.products.some((product) => product.productId === current)
          ? current
          : null,
      );
      setActiveProductVersion((current) =>
        current &&
        result.productVersions?.some((version) => version.version === current)
          ? current
          : null,
      );
    } catch (err) {
      if (
        controller.signal.aborted ||
        marketplaceLoadAbortRef.current !== controller
      )
        return;
      setNotice(
        err instanceof Error ? err.message : marketplaceLoadFailedMessage,
      );
    } finally {
      if (marketplaceLoadAbortRef.current === controller) {
        marketplaceLoadAbortRef.current = null;
        setLoading(false);
      }
    }
  }, [cancelMarketplaceLoad, currentProjectId, marketplaceLoadFailedMessage]);

  useEffect(() => {
    void loadMarketplace();
    return cancelMarketplaceLoad;
  }, [cancelMarketplaceLoad, loadMarketplace]);

  useEffect(() => {
    const productIds = [...new Set((installingProduct?.linkedProducts ?? []).map((link) =>
      link.upstreamProductId
    ))];
    const projectIds = linkedReferenceProjects.map((project) => project.projectId);
    if (!installingProduct || !installProjectId || !productIds.length || !projectIds.length) {
      setLinkedProductAvailability([]);
      setLinkedCandidatesLoading(false);
      return;
    }
    const controller = new AbortController();
    const params = new URLSearchParams({
      downstreamProductId: installingProduct.productId,
      downstreamVersion: installingProduct.version,
      projectIds: projectIds.join(","),
    });
    setLinkedCandidatesLoading(true);
    void apiGet<MarketplaceLinkedInstallationCandidatesResponse>(
      withProjectIdQuery(
        `/api/marketplace/linked-installation-candidates?${params.toString()}`,
        installProjectId,
      ),
      { signal: controller.signal },
    ).then((response) => {
      if (!controller.signal.aborted) setLinkedProductAvailability(response.linkedProducts);
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        setLinkedProductAvailability([]);
        setNotice(error instanceof Error ? error.message : i18n.t("marketplace.loadFailed"));
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLinkedCandidatesLoading(false);
    });
    return () => controller.abort();
  }, [installProjectId, installingProduct, linkedReferenceProjects, i18n]);

  useEffect(() => {
    if (!currentProjectId) {
      setProductTransferReadiness(null);
      return;
    }
    let active = true;
    setProductTransferReadiness(null);
    void apiGet<MarketplaceProductTransferReadinessResponse>(
      withProjectIdQuery(
        "/api/marketplace/product-transfer/readiness",
        currentProjectId,
      ),
    ).then((result) => {
      if (active) setProductTransferReadiness(result);
    }).catch((error) => {
      if (!active) return;
      setProductTransferReadiness({
        ready: false,
        checkedAt: new Date().toISOString(),
        checks: [{
          id: "foundry_config",
          status: "blocked",
          message: error instanceof Error ? error.message : String(error),
        }],
      });
    });
    return () => {
      active = false;
    };
  }, [currentProjectId]);

  const loadInstallProjectResources = useCallback(
    async (projectId: string): Promise<PlatformProjectResourceRecord[]> => {
      const resources: PlatformProjectResourceRecord[] = [];
      let cursor = "";
      do {
        const response = await apiGet<PlatformProjectResourceListResponse>(
          `/api/projects/${encodeURIComponent(projectId)}/resources?limit=500&view=directory&placement=files${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
        );
        resources.push(...response.items);
        cursor = response.page.nextCursor ?? "";
      } while (cursor);
      return resources.filter(
        (resource) =>
          resource.status !== "archived" && resource.status !== "deleted",
      );
    },
    [],
  );

  useEffect(() => {
    if (!installProjectId) {
      setInstallTargetFolders([]);
      setInstallTargetResources([]);
      return;
    }
    let active = true;
    void (async () => {
      const resources = await loadInstallProjectResources(installProjectId);
      if (active) {
        setInstallTargetResources(resources);
        setInstallTargetFolders(
          resources.filter((resource) => resource.kind === "folder"),
        );
      }
    })().catch(() => {
      if (active) {
        setInstallTargetFolders([]);
        setInstallTargetResources([]);
      }
    });
    return () => {
      active = false;
    };
  }, [installProjectId, loadInstallProjectResources]);

  const stores = catalog?.stores ?? [];
  const products = catalog?.products ?? [];
  const productVersions = catalog?.productVersions ?? [];
  const installations = catalog?.installations ?? [];
  const storageInstallationCount = marketplaceInstallationCountFromStorage(
    installationStorage,
    catalog?.storage,
    installations.length,
  );
  const installedProductIds = useMemo(
    () => new Set(installations.map((installation) => installation.productId)),
    [installations],
  );
  const draftById = useMemo(
    () => new Map(draftRecords.map((draft) => [draft.draftId, draft])),
    [draftRecords],
  );
  const categoryOptions = useMemo(
    () => [
      "all",
      ...Array.from(
        new Set(products.map((product) => product.category)),
      ).sort(),
    ],
    [products],
  );
  const visibleStores = useMemo(
    () =>
      stores.filter((store) =>
        matchesQuery(query, store.name, store.description, store.tags),
      ),
    [query, stores],
  );
  const visibleProducts = useMemo(
    () =>
      products.filter(
        (product) =>
          (!activeStoreId || product.storeId === activeStoreId) &&
          (productCategory === "all" || product.category === productCategory) &&
          (productStatusFilter === "all" ||
            productInstallState(product, installations) ===
              productStatusFilter) &&
          (!showInstallations || installedProductIds.has(product.productId)) &&
          matchesQuery(
            productQuery || query,
            product.name,
            product.summary,
            product.description,
            product.tags,
            product.category,
          ),
      ),
    [
      activeStoreId,
      installations,
      installedProductIds,
      productCategory,
      productQuery,
      productStatusFilter,
      products,
      query,
      showInstallations,
    ],
  );
  const activeProductBase = activeProductId
    ? (products.find((product) => product.productId === activeProductId) ??
      null)
    : null;
  const catalogProductVersions = activeProductId
    ? marketplaceVersionsForProduct(activeProductId, productVersions)
    : [];
  const activeProductVersions =
    activeProductBase && !catalogProductVersions.length
      ? [
          {
            productId: activeProductBase.productId,
            version: activeProductBase.version,
            releaseChannel: activeProductBase.releaseChannel,
            status: "available" as const,
            publishedAt: activeProductBase.updatedAt,
            product: activeProductBase,
          },
        ]
      : catalogProductVersions;
  const activeProjectInstallation = activeProductBase && currentProjectId
    ? latestInstalledMarketplaceVersion(
        activeProductBase.productId,
        currentProjectId,
        installations,
      )
    : undefined;
  const activeAutoUpgradePolicy = activeProductBase && currentProjectId && activeProjectInstallation
    ? (catalog?.autoUpgradePolicies ?? [])
        .filter((policy) =>
          policy.productId === activeProductBase.productId
          && policy.projectId === currentProjectId
          && (!policy.installationId || marketplaceInstallationLineageDistance(
            installations,
            policy.installationId,
            activeProjectInstallation.installationId,
          ) !== undefined)
        )
        .sort((left, right) => {
          const leftDistance = left.installationId
            ? marketplaceInstallationLineageDistance(
                installations,
                left.installationId,
                activeProjectInstallation.installationId,
              ) ?? Number.MAX_SAFE_INTEGER
            : Number.MAX_SAFE_INTEGER;
          const rightDistance = right.installationId
            ? marketplaceInstallationLineageDistance(
                installations,
                right.installationId,
                activeProjectInstallation.installationId,
              ) ?? Number.MAX_SAFE_INTEGER
            : Number.MAX_SAFE_INTEGER;
          return leftDistance - rightDistance || right.requestedAt.localeCompare(left.requestedAt);
        })[0]
    : undefined;
  const trackedProductVersion = !activeProductVersion && activeAutoUpgradePolicy
    ? activeProductVersions.find((version) =>
        version.status === "available"
        && marketplaceReleaseChannelAccepts(
          activeAutoUpgradePolicy.releaseChannel,
          version.releaseChannel,
        )
      )?.version ?? null
    : null;
  const activeProduct = activeProductBase
    ? marketplaceProductForVersion(
        activeProductBase,
        activeProductVersions,
        activeProductVersion ?? trackedProductVersion,
      )
    : null;
  const activeStore =
    stores.find((store) => store.storeId === activeStoreId) ??
    findMarketplaceStore(stores, activeProduct);
  const activeProductVersionRecord =
    activeProductVersions.find(
      (version) => version.version === activeProduct?.version,
    ) ?? null;
  const activeProductInstallationDraft = activeProduct
    ? installationDrafts.find((draft) =>
        draft.productSelections.some((selection) =>
          selection.productId === activeProduct.productId
        )
      )
    : undefined;
  const showMarketplaceHome = !activeProduct;
  const activeProductState = activeProduct
    ? productInstallState(activeProduct, installations)
    : "available";
  const selectedInstallation = activeInstallationId
    ? installations.find(
        (installation) => installation.installationId === activeInstallationId,
      )
    : undefined;
  const activeInstallation =
    selectedInstallation &&
    (!activeProduct ||
      selectedInstallation.productId === activeProduct.productId)
      ? selectedInstallation
      : activeProduct
        ? latestInstallationForProduct(activeProduct, installations)
        : undefined;
  const activeInstallationProject = activeInstallation
    ? installationProjects.find(
        (project) => project.projectId === activeInstallation.projectId,
      )
    : undefined;
  const activeMarketplaceProjectLock = marketplaceProjectLockMetadata(
    activeInstallationProject?.metadata,
  );
  const {
    handleSelectDraft,
    selectProduct,
    openInstall,
    inputValuesForProduct,
    openInstallationProducts,
    includeLinkedProductInInstallationJob,
    stageLinkedProductConfiguration,
    configureIncludedLinkedProduct,
    saveCurrentInstallationDraft,
    resumeInstallationDraft,
    archiveInstallationDraft,
    editMarketplaceInstallation,
    generatePlaceholderInputs,
    handleInstall,
  } = useMarketplaceInstallationActions({
    activeInstallationDraftId,
    activeInstallationDraftUpdatedAt,
    canInstallMarketplaceProduct,
    catalog,
    currentProjectId,
    draftById,
    handledRouteIntentRef,
    i18n,
    inputPresetSelections,
    inputValues,
    installMode,
    installPreflight,
    installProjectId,
    installTarget,
    installationBatchPreflight,
    installationBatchProductIds,
    installationBatchRequests,
    installationBatchTotal,
    installationDrafts,
    installationIdempotencyKey,
    installationProjects,
    installationQueue,
    installations,
    installingProduct,
    linkedProductAvailability,
    linkedProductConfiguration,
    linkedProductReferences,
    loadInstallProjectResources,
    loadMarketplace,
    onInstalled,
    onOpenInstallation,
    onSelect,
    productVersions,
    products,
    projectRequiredMessage,
    requestedInstallationOperation,
    requestedSourceInstallationId,
    routeIntent,
    setActiveInstallationDraftId,
    setActiveInstallationDraftUpdatedAt,
    setActiveInstallationId,
    setActiveProductId,
    setActiveProductVersion,
    setActiveStoreId,
    setCatalog,
    setInputPresetSelections,
    setInputValues,
    setInstallMode,
    setInstallPreflight,
    setInstallProjectId,
    setInstallTarget,
    setInstallTargetFolders,
    setInstallTargetResources,
    setInstallationBatchPreflight,
    setInstallationBatchProductIds,
    setInstallationBatchRequests,
    setInstallationBatchTotal,
    setInstallationDependencyGraph,
    setInstallationDraftSaving,
    setInstallationDrafts,
    setInstallationIdempotencyKey,
    setInstallationQueue,
    setInstallationStorage,
    setInstalling,
    setInstallingProduct,
    setLinkedProductConfiguration,
    setLinkedProductReferences,
    setNotice,
    setPlaceholderGenerating,
    setProductDetailTab,
    setProductQuery,
    setRequestedInstallationOperation,
    setRequestedSourceInstallationId,
    setSelectedProductIds,
    setSelectionMode,
    setShowInstallations,
  });

  const {
    openProductAuthoring,
    selectedApplicationActionIds,
    toggleAuthoringApplication,
    previewAuthoredProduct,
    createAuthoredProductDraft,
    createVersionRecallDraft,
    createAutoUpgradePolicyDraft,
    createProductDeprecationDraft,
    retryMarketplaceInstallation,
    reconcileMarketplaceInstallation,
    unlockMarketplaceInstallationProject,
    lockMarketplaceInstallationProject,
    createUninstallDraft,
    openUninstallDialog,
    retryMarketplaceUninstall,
    openForceDeleteUninstallDialog,
    forceDeleteMarketplaceUninstall,
    createStoreDraft,
    createStoreSettingsDraft,
    exportProductVersion,
    exportSelectedStoreContents,
    previewProductImport,
    createProductImportDraft,
    checkMarketplaceReleaseReadiness,
  } = useMarketplaceGovernanceActions({
    activeProduct,
    activeProjectInstallation,
    activeStore,
    activeStoreId,
    authoringOptions,
    authoringRequest,
    canAuthorMarketplaceProduct,
    canExportMarketplaceProduct,
    canImportMarketplaceProduct,
    currentProjectId,
    forceDeleteConfirmation,
    forceDeleteReason,
    forceDeletingInstallation,
    i18n,
    loadMarketplace,
    marketplaceAuthoringHandoffRef,
    marketplaceUninstallRequiresOntologyEdit,
    onSelect,
    ontologyCapabilities,
    productTransferReadiness,
    products,
    projectRequiredMessage,
    recallReason,
    recallingVersion,
    selectedProductIds,
    setActiveInstallationId,
    setAuthoringOpen,
    setAuthoringOptions,
    setAuthoringPreview,
    setAuthoringRequest,
    setAuthoringSaving,
    setAutoUpgradeOpen,
    setAutoUpgradeSaving,
    setCatalog,
    setForceDeleteConfirmation,
    setForceDeleteReason,
    setForceDeleting,
    setForceDeletingInstallation,
    setInstallationProjects,
    setLockingProjectInstallationId,
    setNotice,
    setProductDeprecationOpen,
    setProductDeprecationSaving,
    setProductExportBusy,
    setProductImportBusy,
    setProductImportOpen,
    setProductImportPreview,
    setRecallReason,
    setRecallSaving,
    setRecallingVersion,
    setReconcilingInstallationId,
    setReleaseReadiness,
    setReleaseReadinessBusy,
    setRetryingInstallationId,
    setRetryingUninstallId,
    setSelectedProductIds,
    setSelectionMode,
    setStoreAuthoringOpen,
    setStoreAuthoringSaving,
    setStoreSettingsOpen,
    setStoreSettingsSaving,
    setUninstallConfirmation,
    setUninstallPreview,
    setUninstallPreviewLoading,
    setUninstallReason,
    setUninstallSaving,
    setUninstallingInstallation,
    setUnlockProjectConfirmation,
    setUnlockProjectReason,
    setUnlockingInstallation,
    setUnlockingProject,
    uninstallConfirmation,
    uninstallPreview,
    uninstallReason,
    uninstallingInstallation,
    unlockProjectReason,
    unlockingInstallation,
  });

  const contextActions = useMemo(
    () => (
      <div className="marketplace-context-actions">
        <Button
          disabled={!canCreateMarketplaceStore}
          icon="shop"
          minimal
          onClick={() => setStoreAuthoringOpen(true)}
          text={i18n.t("marketplace.createStore")}
          title={!currentProjectId ? projectRequiredMessage : !canCreateMarketplaceStore ? MARKETPLACE_OPERATION.createLocalStore : undefined}
        />
        <Button
          active={publishingCenterOpen}
          disabled={!currentProjectId}
          icon="git-push"
          loading={releaseReadinessBusy}
          minimal
          onClick={() => {
            setPublishingCenterOpen((current) => !current);
            setHelpOpen(false);
            if (!publishingCenterOpen && canExportMarketplaceProduct) void checkMarketplaceReleaseReadiness();
          }}
          text={i18n.t("marketplace.publishing.title")}
          title={!currentProjectId
            ? projectRequiredMessage
            : !canExportMarketplaceProduct
              ? i18n.t("marketplace.publishing.readOnly")
              : undefined}
        />
        {activeStore?.kind === "local" && activeStore.projectId === currentProjectId ? (
          <>
            <Button
              disabled={!productTransferReadiness?.ready || !canImportMarketplaceProduct}
              icon="import"
              minimal
              onClick={() => {
                setProductImportPreview(null);
                setProductImportOpen(true);
              }}
              text={i18n.t("marketplace.importProduct")}
              title={!canImportMarketplaceProduct
                ? MARKETPLACE_OPERATION.importProduct
                : productTransferReadiness?.checks.find((check) => check.status === "blocked")?.message}
            />
            <Button
              disabled={!canManageMarketplaceStore}
              icon="cog"
              minimal
              onClick={() => setStoreSettingsOpen(true)}
              text={i18n.t("marketplace.storeSettings")}
              title={!canManageMarketplaceStore
                ? `${MARKETPLACE_OPERATION.editLocalStore} / ${MARKETPLACE_OPERATION.linkToLocalStore}`
                : undefined}
            />
          </>
        ) : null}
        <Button
          disabled={!canAuthorMarketplaceProduct}
          icon="build"
          minimal
          onClick={() => void openProductAuthoring()}
          text={i18n.t("marketplace.createProduct")}
          title={!currentProjectId ? projectRequiredMessage : !canAuthorMarketplaceProduct ? MARKETPLACE_OPERATION.createProduct : undefined}
        />
        <Button
          active={showInstallations}
          icon="download"
          minimal
          onClick={() => {
            setShowInstallations((current) => !current);
            setHelpOpen(false);
          }}
          text={i18n.t("marketplace.installations")}
        />
        <Button
          active={helpOpen}
          icon="help"
          minimal
          onClick={() => {
            setHelpOpen((current) => !current);
          }}
          text={i18n.t("marketplace.help")}
        />
      </div>
    ),
    [
      currentProjectId,
      activeStore,
      canAuthorMarketplaceProduct,
      canCreateMarketplaceStore,
      canEditMarketplaceStore,
      canManageMarketplaceStore,
      canExportMarketplaceProduct,
      canImportMarketplaceProduct,
      helpOpen,
      i18n,
      projectRequiredMessage,
      productTransferReadiness,
      publishingCenterOpen,
      releaseReadinessBusy,
      showInstallations,
    ],
  );
  useProductContextCrumb(null);
  useProductContextMenu(false);
  useProductContextActions(contextActions);

    return {
    activeAutoUpgradePolicy, activeInstallation, activeInstallationId, activeMarketplaceProjectLock, activeProduct, activeProductBase, activeProductInstallationDraft, activeProductVersionRecord,
    activeProductVersions, activeProjectInstallation, activeStore, archiveInstallationDraft, authSession, authoringOpen, authoringOptions, authoringPreview,
    authoringRequest, authoringSaving, autoUpgradeOpen, autoUpgradeSaving, canAuthorMarketplaceProduct, canEditMarketplaceProduct, canEditMarketplaceStore, canExportMarketplaceProduct,
    canFinalizeMarketplaceProduct, canInstallMarketplaceProduct, canLinkMarketplaceStores, catalog, categoryOptions, configureIncludedLinkedProduct, createAuthoredProductDraft, createAutoUpgradePolicyDraft,
    createProductDeprecationDraft, createProductImportDraft, createStoreDraft, createStoreSettingsDraft, createUninstallDraft, createVersionRecallDraft, currentProjectId, draftById,
    editMarketplaceInstallation, exportProductVersion, exportSelectedStoreContents, forceDeleteConfirmation, forceDeleteMarketplaceUninstall, forceDeleteReason, forceDeleting, forceDeletingInstallation,
    generatePlaceholderInputs, handleInstall, handleSelectDraft, helpOpen, i18n, includeLinkedProductInInstallationJob, inputPresetSelections, inputValues,
    inputValuesForProduct, installMode, installPreflight, installProjectId, installTarget, installTargetFolders, installTargetResources, installationBatchPreflight,
    installationBatchProductIds, installationBatchRequests, installationBatchTotal, installationDependencyGraph, installationDraftSaving, installationDrafts, installationProjects, installationQueue,
    installations, installing, installingProduct, linkedCandidatesLoading, linkedProductAvailability, linkedProductConfiguration, linkedProductReferences, loadMarketplace,
    loading, lockMarketplaceInstallationProject, lockingProjectInstallationId, notice, onOpenInstallation, onSelect, ontologyCapabilities, openForceDeleteUninstallDialog,
    openInstall, openInstallationProducts, openProductAuthoring, openUninstallDialog, placeholderGenerating, previewAuthoredProduct, previewProductImport, productCategory,
    productDeprecationOpen, productDeprecationSaving, productDetailTab, productExportBusy, productImportBusy, productImportOpen, productImportPreview, productQuery, productVersions, publishingCenterOpen,
    productTransferReadiness, products, projectRequiredMessage, recallReason, recallSaving, recallingVersion, reconcileMarketplaceInstallation, reconcilingInstallationId,
    releaseReadiness, releaseReadinessBusy, requestedInstallationOperation, requestedSourceInstallationId, resumeInstallationDraft, retryMarketplaceInstallation, retryMarketplaceUninstall, retryingInstallationId, retryingUninstallId,
    saveCurrentInstallationDraft, selectProduct, selectedApplicationActionIds, selectedProductIds, selectionMode, setActiveInstallationDraftId, setActiveInstallationDraftUpdatedAt, setActiveInstallationId,
    setActiveProductId, setActiveProductVersion, setActiveStoreId, setAuthoringOpen, setAuthoringPreview, setAuthoringRequest, setAutoUpgradeOpen, setForceDeleteConfirmation,
    setForceDeleteReason, setForceDeletingInstallation, setHelpOpen, setInputPresetSelections, setInputValues, setInstallMode, setInstallPreflight, setInstallProjectId,
    setInstallTarget, setInstallTargetFolders, setInstallTargetResources, setInstallationBatchPreflight, setInstallationBatchProductIds, setInstallationBatchRequests, setInstallationBatchTotal, setInstallationDependencyGraph,
    setInstallationIdempotencyKey, setInstallationQueue, setInstallingProduct, setLinkedProductConfiguration, setLinkedProductReferences, setNotice, setProductCategory, setProductDeprecationOpen,
    setProductDetailTab, setProductImportOpen, setProductImportPreview, setProductQuery, setProductStatusFilter, setPublishingCenterOpen, setRecallReason, setRecallingVersion, setRequestedInstallationOperation,
    setRequestedSourceInstallationId, setSelectedProductIds, setSelectionMode, setShowInstallations, setStoreAuthoringOpen, setStoreSettingsOpen, setUninstallConfirmation, setUninstallPreview,
    setUninstallReason, setUninstallingInstallation, setUnlockProjectConfirmation, setUnlockProjectReason, setUnlockingInstallation, showInstallations, showMarketplaceHome, stageLinkedProductConfiguration,
    storageInstallationCount, storeAuthoringOpen, storeAuthoringSaving, storeSettingsOpen, storeSettingsSaving, stores, draftRecords, toggleAuthoringApplication, uninstallConfirmation,
    uninstallPreview, uninstallPreviewLoading, uninstallReason, uninstallSaving, uninstallingInstallation, unlockMarketplaceInstallationProject, unlockProjectConfirmation, unlockProjectReason,
    unlockingInstallation, unlockingProject, visibleProducts, visibleStores, checkMarketplaceReleaseReadiness,
  };
}

export function marketplaceUninstallRequiresOntologyEdit(
  preview: MarketplaceUninstallPreviewResponse,
): boolean {
  return preview.resources.some(
    (resource) =>
      resource.kind === "ontology_object_type" ||
      resource.kind === "action_type",
  );
}

export type MarketplaceController = ReturnType<typeof useMarketplaceController>;

function marketplaceProjectLockMetadata(
  metadata: PlatformProjectRecord["metadata"],
): { installationId: string } | undefined {
  const candidate = metadata?.marketplaceProjectLock;
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate))
    return undefined;
  const installationId = (candidate as { installationId?: unknown })
    .installationId;
  return typeof installationId === "string" && installationId
    ? { installationId }
    : undefined;
}
