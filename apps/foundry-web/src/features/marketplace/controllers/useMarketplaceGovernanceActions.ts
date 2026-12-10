import { useEffect } from "react";
import { apiGet, apiPost } from "../../../shared/api";
import { withProjectIdQuery } from "../../../shared/project-query";
import { MARKETPLACE_OPERATION } from "../../../shared/types";
import type {
  MarketplaceAutoUpgradePolicyDraftResponse,
  MarketplaceAutoUpgradePolicyRequest,
  MarketplaceCatalogResponse,
  MarketplaceInstallation,
  MarketplaceInstallationResponse,
  MarketplaceProduct,
  MarketplaceProductAuthoringOptionsResponse,
  MarketplaceProductAuthoringPreviewResponse,
  MarketplaceProductAuthoringRequest,
  MarketplaceProductDeprecationDraftResponse,
  MarketplaceProductDeprecationRequest,
  MarketplaceProductDraftResponse,
  MarketplaceProductExportResponse,
  MarketplaceProductImportDraftResponse,
  MarketplaceProductImportPreviewResponse,
  MarketplaceProductTransferFile,
  MarketplaceProductVersionRecallDraftResponse,
  MarketplaceProjectLockResponse,
  MarketplaceProjectUnlockResponse,
  MarketplaceReleaseReadinessResponse,
  MarketplaceStoreAuthoringRequest,
  MarketplaceStoreContentImportDraftResponse,
  MarketplaceStoreContentImportPreviewResponse,
  MarketplaceStoreDraftResponse,
  MarketplaceStoreSettingsDraftResponse,
  MarketplaceStoreSettingsRequest,
  MarketplaceUninstallDraftResponse,
  MarketplaceUninstallPreviewResponse,
  PlatformProjectRecord,
} from "../../../shared/types";
import { marketplaceInstallationsWithResponse } from "../model/MarketplaceModel";
import { marketplaceProductNewVersionRequest } from "../product-builder/MarketplaceProductBuilderModel";

type MarketplaceGovernanceContext = Record<string, any>;

export function useMarketplaceGovernanceActions(context: MarketplaceGovernanceContext) {
  const {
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
    unlockingInstallation
  } = context;

  async function openProductAuthoring({
    developerApplicationId,
    sourceProduct,
  }: {
    developerApplicationId?: string;
    sourceProduct?: MarketplaceProduct;
  } = {}) {
    if (!currentProjectId) {
      setNotice(projectRequiredMessage);
      return;
    }
    if (!canAuthorMarketplaceProduct) {
      setNotice(`Marketplace product authoring requires ${MARKETPLACE_OPERATION.createProduct}, ${MARKETPLACE_OPERATION.editProduct}, and ${MARKETPLACE_OPERATION.uploadAttachment}.`);
      return;
    }
    setNotice(null);
    try {
      const options = await apiGet<MarketplaceProductAuthoringOptionsResponse>(
        withProjectIdQuery(
          "/api/marketplace/authoring/options",
          currentProjectId,
        ),
      );
      setAuthoringOptions(options);
      setAuthoringPreview(null);
      setAuthoringRequest((current: MarketplaceProductAuthoringRequest) => sourceProduct
        ? marketplaceProductNewVersionRequest(sourceProduct)
        : ({
          ...current,
          storeId: options.stores?.some(
            (store) => store.storeId === current.storeId,
          )
            ? current.storeId
            : (options.stores?.find((store) => store.storeId === activeStoreId)
                ?.storeId ??
              options.stores?.[0]?.storeId ??
              ""),
          builder: current.builder || "Foundry DevOps",
          ...(developerApplicationId
            ? { developerApplicationIds: [developerApplicationId] }
            : {}),
        }));
      setAuthoringOpen(true);
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : "Unable to load product dependencies.",
      );
    }
  }

  useEffect(() => {
    if (!currentProjectId || marketplaceAuthoringHandoffRef.current) return;
    const applicationId = new URLSearchParams(window.location.search)
      .get("marketplaceDeveloperApplicationId")
      ?.trim();
    if (!applicationId) return;
    marketplaceAuthoringHandoffRef.current = true;
    void openProductAuthoring({ developerApplicationId: applicationId }).finally(() => {
      const next = new URL(window.location.href);
      next.searchParams.delete("marketplaceDeveloperApplicationId");
      window.history.replaceState(window.history.state, "", next);
    });
  }, [currentProjectId]);

  function selectedApplicationActionIds(workshopAppIds: string[]): string[] {
    const selected = new Set(workshopAppIds);
    return [
      ...new Set<string>(
        (authoringOptions?.applications ?? [])
          .filter((application: MarketplaceProductAuthoringOptionsResponse["applications"][number]) => selected.has(application.appId))
          .flatMap((application: MarketplaceProductAuthoringOptionsResponse["applications"][number]) => application.actionTypeIds),
      ),
    ].sort();
  }

  function toggleAuthoringApplication(appId: string, checked: boolean) {
    setAuthoringPreview(null);
    setAuthoringRequest((current: MarketplaceProductAuthoringRequest) => {
      const workshopAppIds = checked
        ? [...new Set([...current.workshopAppIds, appId])]
        : current.workshopAppIds.filter((id: string) => id !== appId);
      return {
        ...current,
        workshopAppIds,
        actionTypeIds: selectedApplicationActionIds(workshopAppIds),
      };
    });
  }

  async function previewAuthoredProduct() {
    if (!currentProjectId) return;
    setAuthoringSaving(true);
    try {
      const preview = await apiPost<MarketplaceProductAuthoringPreviewResponse>(
        withProjectIdQuery(
          "/api/marketplace/products/preview",
          currentProjectId,
        ),
        authoringRequest,
      );
      setAuthoringPreview(preview);
    } catch (err) {
      setNotice(
        err instanceof Error ? err.message : "Unable to validate product.",
      );
    } finally {
      setAuthoringSaving(false);
    }
  }

  async function createAuthoredProductDraft() {
    if (!currentProjectId) return;
    setAuthoringSaving(true);
    try {
      const result = await apiPost<MarketplaceProductDraftResponse>(
        withProjectIdQuery(
          "/api/marketplace/products/drafts",
          currentProjectId,
        ),
        authoringRequest,
      );
      setAuthoringOpen(false);
      setAuthoringPreview(null);
      setNotice(
        `Product draft '${result.draft.title}' is ready for Foundry Config review.`,
      );
      onSelect({
        type: "foundryConfigDraft",
        id: result.draft.draftId,
        payload: result.draft,
      });
      await loadMarketplace();
    } catch (err) {
      setNotice(
        err instanceof Error ? err.message : "Unable to create product draft.",
      );
    } finally {
      setAuthoringSaving(false);
    }
  }

  async function createVersionRecallDraft() {
    if (!currentProjectId || !recallingVersion || !recallReason.trim()) return;
    setRecallSaving(true);
    setNotice(null);
    try {
      const result =
        await apiPost<MarketplaceProductVersionRecallDraftResponse>(
          withProjectIdQuery(
            `/api/marketplace/products/${encodeURIComponent(recallingVersion.productId)}/versions/${encodeURIComponent(recallingVersion.version)}/recall-drafts`,
            currentProjectId,
          ),
          { reason: recallReason.trim() },
        );
      setRecallingVersion(null);
      setRecallReason("");
      setNotice(i18n.t("marketplace.recallDraftReady"));
      onSelect({
        type: "foundryConfigDraft",
        id: result.draft.draftId,
        payload: result.draft,
      });
      await loadMarketplace();
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : i18n.t("marketplace.recallDraftFailed"),
      );
    } finally {
      setRecallSaving(false);
    }
  }

  async function createAutoUpgradePolicyDraft(
    request: MarketplaceAutoUpgradePolicyRequest,
  ) {
    if (!currentProjectId || !activeProduct || !activeProjectInstallation) return;
    setAutoUpgradeSaving(true);
    setNotice(null);
    try {
      const result = await apiPost<MarketplaceAutoUpgradePolicyDraftResponse>(
        withProjectIdQuery(
          `/api/marketplace/products/${encodeURIComponent(activeProduct.productId)}/auto-upgrade-policy-drafts`,
          currentProjectId,
        ),
        {
          ...request,
          installationId: activeProjectInstallation.installationId,
        },
      );
      setAutoUpgradeOpen(false);
      setNotice(i18n.t("marketplace.autoUpgradeDraftReady"));
      onSelect({
        type: "foundryConfigDraft",
        id: result.draft.draftId,
        payload: result.draft,
      });
      await loadMarketplace();
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : i18n.t("marketplace.autoUpgradeDraftFailed"),
      );
    } finally {
      setAutoUpgradeSaving(false);
    }
  }

  async function createProductDeprecationDraft(
    request: MarketplaceProductDeprecationRequest,
  ) {
    if (!currentProjectId || !activeProduct) return;
    setProductDeprecationSaving(true);
    setNotice(null);
    try {
      const result = await apiPost<MarketplaceProductDeprecationDraftResponse>(
        withProjectIdQuery(
          `/api/marketplace/products/${encodeURIComponent(activeProduct.productId)}/deprecation-drafts`,
          currentProjectId,
        ),
        request,
      );
      setProductDeprecationOpen(false);
      setNotice(i18n.t("marketplace.deprecationDraftReady"));
      onSelect({
        type: "foundryConfigDraft",
        id: result.draft.draftId,
        payload: result.draft,
      });
      await loadMarketplace();
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : i18n.t("marketplace.deprecationDraftFailed"),
      );
    } finally {
      setProductDeprecationSaving(false);
    }
  }

  async function retryMarketplaceInstallation(
    installation: MarketplaceInstallation,
  ) {
    if (!currentProjectId || installation.projectId !== currentProjectId)
      return;
    setRetryingInstallationId(installation.installationId);
    setNotice(null);
    try {
      const result = await apiPost<MarketplaceInstallationResponse>(
        withProjectIdQuery(
          `/api/marketplace/installations/${encodeURIComponent(installation.installationId)}/retry`,
          currentProjectId,
        ),
        {},
      );
      setCatalog((current: MarketplaceCatalogResponse | null) =>
        current
          ? {
              ...current,
              installations: marketplaceInstallationsWithResponse(
                current.installations,
                result,
              ),
            }
          : current,
      );
      setActiveInstallationId(result.installation.installationId);
      setNotice(i18n.t("marketplace.retryStarted"));
      onSelect({
        type: "marketplaceInstallation",
        id: result.installation.installationId,
        payload: result.installation,
      });
    } catch (err) {
      setNotice(
        err instanceof Error ? err.message : i18n.t("marketplace.retryFailed"),
      );
    } finally {
      setRetryingInstallationId(null);
    }
  }

  async function reconcileMarketplaceInstallation(
    installation: MarketplaceInstallation,
  ) {
    if (!currentProjectId || installation.projectId !== currentProjectId)
      return;
    setReconcilingInstallationId(installation.installationId);
    setNotice(null);
    try {
      const result = await apiPost<MarketplaceInstallationResponse>(
        withProjectIdQuery(
          `/api/marketplace/installations/${encodeURIComponent(installation.installationId)}/reconcile`,
          currentProjectId,
        ),
        {},
      );
      setCatalog((current: MarketplaceCatalogResponse | null) =>
        current
          ? {
              ...current,
              installations: marketplaceInstallationsWithResponse(
                current.installations,
                result,
              ),
            }
          : current,
      );
      setActiveInstallationId(result.installation.installationId);
      setNotice(
        i18n.t(
          result.installation.status === "installed"
            ? "marketplace.reconcileComplete"
            : result.installation.status === "failed"
              ? "marketplace.reconcileFailed"
              : "marketplace.reconcilePending",
        ),
      );
      onSelect({
        type: "marketplaceInstallation",
        id: result.installation.installationId,
        payload: result.installation,
      });
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : i18n.t("marketplace.reconcileFailed"),
      );
    } finally {
      setReconcilingInstallationId(null);
    }
  }

  async function unlockMarketplaceInstallationProject() {
    if (
      !currentProjectId ||
      !unlockingInstallation ||
      unlockingInstallation.projectId !== currentProjectId
    )
      return;
    setUnlockingProject(true);
    setNotice(null);
    try {
      const result = await apiPost<MarketplaceProjectUnlockResponse>(
        withProjectIdQuery(
          `/api/marketplace/installations/${encodeURIComponent(unlockingInstallation.installationId)}/unlock-project`,
          currentProjectId,
        ),
        { confirmation: "unlock project", reason: unlockProjectReason.trim() },
      );
      setInstallationProjects((current: PlatformProjectRecord[]) =>
        current.map((project: PlatformProjectRecord) => {
          if (project.projectId !== result.projectId) return project;
          const metadata = { ...(project.metadata ?? {}) };
          delete metadata.marketplaceProjectLock;
          metadata.marketplaceProjectUnlock = {
            schemaVersion: "marketplace-project-unlock/v1",
            installationId: result.installationId,
            reason: result.reason,
            unlockedAt: result.unlockedAt,
            unlockedBy: result.unlockedBy,
          };
          return {
            ...project,
            metadata,
            updatedAt: result.unlockedAt,
            updatedBy: result.unlockedBy,
          };
        }),
      );
      setUnlockingInstallation(null);
      setUnlockProjectReason("");
      setUnlockProjectConfirmation("");
      setNotice(i18n.t("marketplace.unlockProjectComplete"));
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : i18n.t("marketplace.unlockProjectFailed"),
      );
    } finally {
      setUnlockingProject(false);
    }
  }

  async function lockMarketplaceInstallationProject(
    installation: MarketplaceInstallation,
  ) {
    if (!currentProjectId || installation.projectId !== currentProjectId) return;
    setLockingProjectInstallationId(installation.installationId);
    setNotice(null);
    try {
      const result = await apiPost<MarketplaceProjectLockResponse>(
        withProjectIdQuery(
          `/api/marketplace/installations/${encodeURIComponent(installation.installationId)}/lock-project`,
          currentProjectId,
        ),
        {},
      );
      setInstallationProjects((current: PlatformProjectRecord[]) =>
        current.map((project: PlatformProjectRecord) => project.projectId !== result.projectId
          ? project
          : {
              ...project,
              metadata: {
                ...(project.metadata ?? {}),
                marketplaceProjectLock: {
                  schemaVersion: "marketplace-project-lock/v1",
                  installationId: installation.installationId,
                  productId: installation.productId,
                  productVersion: installation.version,
                  lockedAt: result.lockedAt,
                  lockedBy: result.lockedBy,
                },
              },
              updatedAt: result.lockedAt,
              updatedBy: result.lockedBy,
            }),
      );
      setNotice(i18n.t("marketplace.lockProjectComplete"));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : i18n.t("marketplace.lockProjectFailed"));
    } finally {
      setLockingProjectInstallationId(null);
    }
  }

  async function createUninstallDraft() {
    if (
      !currentProjectId ||
      !uninstallingInstallation ||
      uninstallingInstallation.projectId !== currentProjectId ||
      !uninstallReason.trim() ||
      uninstallConfirmation.trim().toLowerCase() !== "delete installation" ||
      !uninstallPreview ||
      (marketplaceUninstallRequiresOntologyEdit(uninstallPreview) &&
        !ontologyCapabilities.edit)
    )
      return;
    setUninstallSaving(true);
    setNotice(null);
    try {
      const result = await apiPost<MarketplaceUninstallDraftResponse>(
        withProjectIdQuery(
          `/api/marketplace/installations/${encodeURIComponent(uninstallingInstallation.installationId)}/uninstall-drafts`,
          currentProjectId,
        ),
        {
          reason: uninstallReason.trim(),
          confirmation: uninstallConfirmation.trim(),
        },
      );
      setUninstallingInstallation(null);
      setUninstallReason("");
      setUninstallConfirmation("");
      setUninstallPreview(null);
      setNotice(i18n.t("marketplace.uninstallDraftReady"));
      onSelect({
        type: "foundryConfigDraft",
        id: result.draft.draftId,
        payload: result.draft,
      });
      await loadMarketplace();
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : i18n.t("marketplace.uninstallDraftFailed"),
      );
    } finally {
      setUninstallSaving(false);
    }
  }

  async function openUninstallDialog(installation: MarketplaceInstallation) {
    if (!currentProjectId || installation.projectId !== currentProjectId)
      return;
    setUninstallingInstallation(installation);
    setUninstallReason("");
    setUninstallConfirmation("");
    setUninstallPreview(null);
    setUninstallPreviewLoading(true);
    setNotice(null);
    try {
      setUninstallPreview(
        await apiGet<MarketplaceUninstallPreviewResponse>(
          withProjectIdQuery(
            `/api/marketplace/installations/${encodeURIComponent(installation.installationId)}/uninstall-preview`,
            currentProjectId,
          ),
        ),
      );
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : i18n.t("marketplace.uninstallPreviewFailed"),
      );
    } finally {
      setUninstallPreviewLoading(false);
    }
  }

  async function retryMarketplaceUninstall(
    installation: MarketplaceInstallation,
  ) {
    if (
      !currentProjectId ||
      installation.projectId !== currentProjectId ||
      installation.uninstall?.status !== "failed"
    )
      return;
    setRetryingUninstallId(installation.uninstall.uninstallId);
    setNotice(null);
    try {
      const result = await apiPost<MarketplaceInstallationResponse>(
        withProjectIdQuery(
          `/api/marketplace/uninstalls/${encodeURIComponent(installation.uninstall.uninstallId)}/retry`,
          currentProjectId,
        ),
        {},
      );
      setCatalog((current: MarketplaceCatalogResponse | null) =>
        current
          ? {
              ...current,
              installations: marketplaceInstallationsWithResponse(
                current.installations,
                result,
              ),
            }
          : current,
      );
      setActiveInstallationId(result.installation.installationId);
      setNotice(i18n.t("marketplace.uninstallRetryStarted"));
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : i18n.t("marketplace.uninstallRetryFailed"),
      );
    } finally {
      setRetryingUninstallId(null);
    }
  }

  function openForceDeleteUninstallDialog(
    installation: MarketplaceInstallation,
  ) {
    if (
      !currentProjectId ||
      installation.projectId !== currentProjectId ||
      installation.uninstall?.status !== "failed"
    )
      return;
    setForceDeletingInstallation(installation);
    setForceDeleteReason("");
    setForceDeleteConfirmation("");
  }

  async function forceDeleteMarketplaceUninstall() {
    const uninstall = forceDeletingInstallation?.uninstall;
    if (
      !currentProjectId ||
      !forceDeletingInstallation ||
      forceDeletingInstallation.projectId !== currentProjectId ||
      uninstall?.status !== "failed" ||
      !forceDeleteReason.trim() ||
      forceDeleteConfirmation.trim().toLowerCase() !==
        "force delete installation"
    )
      return;
    setForceDeleting(true);
    setNotice(null);
    try {
      const result = await apiPost<MarketplaceInstallationResponse>(
        withProjectIdQuery(
          `/api/marketplace/uninstalls/${encodeURIComponent(uninstall.uninstallId)}/force-delete`,
          currentProjectId,
        ),
        {
          reason: forceDeleteReason.trim(),
          confirmation: forceDeleteConfirmation.trim(),
        },
      );
      setCatalog((current: MarketplaceCatalogResponse | null) =>
        current
          ? {
              ...current,
              installations: marketplaceInstallationsWithResponse(
                current.installations,
                result,
              ),
            }
          : current,
      );
      setActiveInstallationId(result.installation.installationId);
      setForceDeletingInstallation(null);
      setForceDeleteReason("");
      setForceDeleteConfirmation("");
      setNotice(i18n.t("marketplace.forceDeleteUninstallComplete"));
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : i18n.t("marketplace.forceDeleteUninstallFailed"),
      );
    } finally {
      setForceDeleting(false);
    }
  }

  async function createStoreDraft(request: MarketplaceStoreAuthoringRequest) {
    if (!currentProjectId) return;
    setStoreAuthoringSaving(true);
    setNotice(null);
    try {
      const result = await apiPost<MarketplaceStoreDraftResponse>(
        withProjectIdQuery("/api/marketplace/stores/drafts", currentProjectId),
        request,
      );
      setStoreAuthoringOpen(false);
      setNotice(i18n.t("marketplace.storeDraftReady"));
      onSelect({
        type: "foundryConfigDraft",
        id: result.draft.draftId,
        payload: result.draft,
      });
      await loadMarketplace();
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : i18n.t("marketplace.storeDraftFailed"),
      );
    } finally {
      setStoreAuthoringSaving(false);
    }
  }

  async function createStoreSettingsDraft(request: MarketplaceStoreSettingsRequest) {
    if (!currentProjectId || !activeStore) return;
    setStoreSettingsSaving(true);
    setNotice(null);
    try {
      const result = await apiPost<MarketplaceStoreSettingsDraftResponse>(
        withProjectIdQuery(
          `/api/marketplace/stores/${encodeURIComponent(activeStore.storeId)}/settings-drafts`,
          currentProjectId
        ),
        request
      );
      setStoreSettingsOpen(false);
      setNotice(i18n.t("marketplace.storeSettingsDraftReady"));
      onSelect({
        type: "foundryConfigDraft",
        id: result.draft.draftId,
        payload: result.draft
      });
      await loadMarketplace();
    } catch (err) {
      setNotice(err instanceof Error
        ? err.message
        : i18n.t("marketplace.storeSettingsDraftFailed"));
    } finally {
      setStoreSettingsSaving(false);
    }
  }

  async function exportProductVersion() {
    if (!currentProjectId || !activeProduct || !productTransferReadiness?.ready || !canExportMarketplaceProduct) return;
    setProductExportBusy(true);
    setNotice(null);
    try {
      const result = await apiPost<MarketplaceProductExportResponse>(
        withProjectIdQuery(
          `/api/marketplace/products/${encodeURIComponent(activeProduct.productId)}/versions/${encodeURIComponent(activeProduct.version)}/export`,
          currentProjectId
        ),
        {}
      );
      const anchor = document.createElement("a");
      anchor.href = result.downloadUrl;
      anchor.download = result.fileName;
      anchor.click();
      setNotice(i18n.t("marketplace.productExportReady"));
    } catch (error) {
      setNotice(error instanceof Error
        ? error.message
        : i18n.t("marketplace.productExportFailed"));
    } finally {
      setProductExportBusy(false);
    }
  }

  async function exportSelectedStoreContents() {
    if (!currentProjectId || !activeStore || activeStore.kind !== "local" || !productTransferReadiness?.ready || !canExportMarketplaceProduct) return;
    const selectedProducts = products.filter((product: MarketplaceProduct) =>
      selectedProductIds.has(product.productId) && product.storeId === activeStore.storeId
    );
    if (!selectedProducts.length) return;
    setProductExportBusy(true);
    setNotice(null);
    try {
      const result = await apiPost<MarketplaceProductExportResponse>(
        withProjectIdQuery(
          `/api/marketplace/stores/${encodeURIComponent(activeStore.storeId)}/exports`,
          currentProjectId
        ),
        { products: selectedProducts.map((product: MarketplaceProduct) => ({ productId: product.productId, version: product.version })) }
      );
      const anchor = document.createElement("a");
      anchor.href = result.downloadUrl;
      anchor.download = result.fileName;
      anchor.click();
      setSelectionMode(false);
      setSelectedProductIds(new Set());
      setNotice(i18n.t("marketplace.storeContentsExportReady", { count: selectedProducts.length }));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : i18n.t("marketplace.productExportFailed"));
    } finally {
      setProductExportBusy(false);
    }
  }

  async function previewProductImport(artifact: MarketplaceProductTransferFile) {
    if (!currentProjectId || !activeStore || !productTransferReadiness?.ready || !canImportMarketplaceProduct) return;
    setProductImportBusy(true);
    setProductImportPreview(null);
    setNotice(null);
    try {
      const storeContents = artifact.schemaVersion === "marketplace-store-content-transfer/v1";
      setProductImportPreview(await apiPost<MarketplaceProductImportPreviewResponse | MarketplaceStoreContentImportPreviewResponse>(
        withProjectIdQuery(
          `/api/marketplace/stores/${encodeURIComponent(activeStore.storeId)}/imports/${storeContents ? "content/" : ""}preview`,
          currentProjectId
        ),
        { artifact }
      ));
    } catch (error) {
      setNotice(error instanceof Error
        ? error.message
        : i18n.t("marketplace.productImportFailed"));
    } finally {
      setProductImportBusy(false);
    }
  }

  async function createProductImportDraft(artifact: MarketplaceProductTransferFile) {
    if (!currentProjectId || !activeStore || !productTransferReadiness?.ready || !canImportMarketplaceProduct) return;
    setProductImportBusy(true);
    setNotice(null);
    try {
      const storeContents = artifact.schemaVersion === "marketplace-store-content-transfer/v1";
      const result = await apiPost<MarketplaceProductImportDraftResponse | MarketplaceStoreContentImportDraftResponse>(
        withProjectIdQuery(
          `/api/marketplace/stores/${encodeURIComponent(activeStore.storeId)}/imports/${storeContents ? "content/" : ""}drafts`,
          currentProjectId
        ),
        { artifact }
      );
      setProductImportOpen(false);
      setProductImportPreview(null);
      setNotice(storeContents
        ? i18n.t("marketplace.storeContentsImportDraftsReady", { count: "drafts" in result ? result.drafts.length : 0 })
        : i18n.t("marketplace.productImportDraftReady"));
      const selectedDraft = "drafts" in result ? result.drafts[0] : result.draft;
      if (!selectedDraft) throw new Error(i18n.t("marketplace.productImportFailed"));
      onSelect({
        type: "foundryConfigDraft",
        id: selectedDraft.draftId,
        payload: selectedDraft
      });
      await loadMarketplace();
    } catch (error) {
      setNotice(error instanceof Error
        ? error.message
        : i18n.t("marketplace.productImportFailed"));
    } finally {
      setProductImportBusy(false);
    }
  }

  async function checkMarketplaceReleaseReadiness() {
    if (!currentProjectId || !canExportMarketplaceProduct) return;
    setReleaseReadinessBusy(true);
    setNotice(null);
    try {
      setReleaseReadiness(await apiGet<MarketplaceReleaseReadinessResponse>(
        withProjectIdQuery("/api/marketplace/release-readiness", currentProjectId),
      ));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      setReleaseReadinessBusy(false);
    }
  }

  return {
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
  };
}
