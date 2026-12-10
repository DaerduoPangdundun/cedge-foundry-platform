import { Button, Callout, Icon, Spinner, Tag } from "@blueprintjs/core";
import { EmptyState } from "../../../components/common";
import "../../../styles/vendor/blueprint-deferred-forms.scss";
import { MARKETPLACE_OPERATION } from "../../../shared/types";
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
  marketplaceInstallationStatusIntent,
  marketplaceInstallationStatusLabelKey,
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
import { MarketplaceStoreStudio } from "../catalog/MarketplaceStoreStudio";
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
import { MarketplaceInstallationEvidence } from "../detail/MarketplaceInstallationEvidence";
import { MarketplacePublishingCenter } from "../publishing/MarketplacePublishingCenter";
import { MarketplaceProductDraftGroupsPanel } from "../draft-groups/MarketplaceProductDraftGroupsPanel";
import {
  marketplaceProductDisplay,
  marketplaceProductInputDisplay,
  marketplaceReleaseChannelLabel,
  marketplaceStoreDisplay,
} from "../model/MarketplaceDisplayModel";
import {
  marketplaceProductNewVersionRequest,
  marketplaceProductReleaseChannels,
} from "../product-builder/MarketplaceProductBuilderModel";
import "../../../styles/marketplace.css";
import {
  marketplaceUninstallRequiresOntologyEdit,
  type MarketplaceController,
} from "../controllers/useMarketplaceController";

type MarketplaceViewProps = { model: MarketplaceController };

export function MarketplaceView({ model }: MarketplaceViewProps) {
  const {
    activeAutoUpgradePolicy, activeInstallation, activeInstallationId, activeMarketplaceProjectLock, activeProduct, activeProductBase, activeProductInstallationDraft, activeProductVersionRecord,
    activeProductVersions, activeProjectInstallation, activeStore, archiveInstallationDraft, authSession, authoringOpen, authoringOptions, authoringPreview,
    authoringRequest, authoringSaving, autoUpgradeOpen, autoUpgradeSaving, canAuthorMarketplaceProduct, canEditMarketplaceProduct, canEditMarketplaceStore, canExportMarketplaceProduct,
    canFinalizeMarketplaceProduct, canInstallMarketplaceProduct, canLinkMarketplaceStores, catalog, categoryOptions, checkMarketplaceReleaseReadiness, configureIncludedLinkedProduct, createAuthoredProductDraft, createAutoUpgradePolicyDraft,
    createProductDeprecationDraft, createProductImportDraft, createStoreDraft, createStoreSettingsDraft, createUninstallDraft, createVersionRecallDraft, currentProjectId, draftById, draftRecords,
    editMarketplaceInstallation, exportProductVersion, exportSelectedStoreContents, forceDeleteConfirmation, forceDeleteMarketplaceUninstall, forceDeleteReason, forceDeleting, forceDeletingInstallation,
    generatePlaceholderInputs, handleInstall, handleSelectDraft, helpOpen, i18n, includeLinkedProductInInstallationJob, inputPresetSelections, inputValues,
    inputValuesForProduct, installMode, installPreflight, installProjectId, installTarget, installTargetFolders, installTargetResources, installationBatchPreflight,
    installationBatchProductIds, installationBatchRequests, installationBatchTotal, installationDependencyGraph, installationDraftSaving, installationDrafts, installationProjects, installationQueue,
    installations, installing, installingProduct, linkedCandidatesLoading, linkedProductAvailability, linkedProductConfiguration, linkedProductReferences, loadMarketplace,
    loading, lockMarketplaceInstallationProject, lockingProjectInstallationId, notice, onOpenInstallation, onSelect, ontologyCapabilities, openForceDeleteUninstallDialog,
    openInstall, openInstallationProducts, openProductAuthoring, openUninstallDialog, placeholderGenerating, previewAuthoredProduct, previewProductImport, productCategory,
    productDeprecationOpen, productDeprecationSaving, productDetailTab, productExportBusy, productImportBusy, productImportOpen, productImportPreview, productQuery, productVersions, publishingCenterOpen,
    productTransferReadiness, products, projectRequiredMessage, recallReason, recallSaving, recallingVersion, reconcileMarketplaceInstallation, reconcilingInstallationId,
    releaseReadiness, requestedInstallationOperation, requestedSourceInstallationId, resumeInstallationDraft, retryMarketplaceInstallation, retryMarketplaceUninstall, retryingInstallationId, retryingUninstallId,
    saveCurrentInstallationDraft, selectProduct, selectedApplicationActionIds, selectedProductIds, selectionMode, setActiveInstallationDraftId, setActiveInstallationDraftUpdatedAt, setActiveInstallationId,
    setActiveProductId, setActiveProductVersion, setActiveStoreId, setAuthoringOpen, setAuthoringPreview, setAuthoringRequest, setAutoUpgradeOpen, setForceDeleteConfirmation,
    setForceDeleteReason, setForceDeletingInstallation, setHelpOpen, setInputPresetSelections, setInputValues, setInstallMode, setInstallPreflight, setInstallProjectId,
    setInstallTarget, setInstallTargetFolders, setInstallTargetResources, setInstallationBatchPreflight, setInstallationBatchProductIds, setInstallationBatchRequests, setInstallationBatchTotal, setInstallationDependencyGraph,
    setInstallationIdempotencyKey, setInstallationQueue, setInstallingProduct, setLinkedProductConfiguration, setLinkedProductReferences, setNotice, setProductCategory, setProductDeprecationOpen,
    setProductDetailTab, setProductImportOpen, setProductImportPreview, setProductQuery, setProductStatusFilter, setPublishingCenterOpen, setRecallReason, setRecallingVersion, setRequestedInstallationOperation,
    setRequestedSourceInstallationId, setSelectedProductIds, setSelectionMode, setShowInstallations, setStoreAuthoringOpen, setStoreSettingsOpen, setUninstallConfirmation, setUninstallPreview,
    setUninstallReason, setUninstallingInstallation, setUnlockProjectConfirmation, setUnlockProjectReason, setUnlockingInstallation, showInstallations, showMarketplaceHome, stageLinkedProductConfiguration,
    storageInstallationCount, storeAuthoringOpen, storeAuthoringSaving, storeSettingsOpen, storeSettingsSaving, stores, toggleAuthoringApplication, uninstallConfirmation,
    uninstallPreview, uninstallPreviewLoading, uninstallReason, uninstallSaving, uninstallingInstallation, unlockMarketplaceInstallationProject, unlockProjectConfirmation, unlockProjectReason,
    unlockingInstallation, unlockingProject, visibleProducts, visibleStores,
  } = model;
  const activeProductDisplay = activeProduct
    ? marketplaceProductDisplay(activeProduct, i18n)
    : null;

  return (
    <div className="marketplace-page">
      {helpOpen ? (
        <MarketplaceHelpPanel
          onOpenInstallations={() => {
            setShowInstallations(true);
            setHelpOpen(false);
          }}
          onRefresh={() => {
            setHelpOpen(false);
            void loadMarketplace();
          }}
        />
      ) : null}

      {publishingCenterOpen ? (
        <MarketplacePublishingCenter
          busy={model.releaseReadinessBusy}
          canCheckRelease={canExportMarketplaceProduct}
          canFinalize={canFinalizeMarketplaceProduct}
          drafts={draftRecords}
          onBuildProduct={() => {
            setPublishingCenterOpen(false);
            void openProductAuthoring();
          }}
          onClose={() => setPublishingCenterOpen(false)}
          onCreateStore={() => {
            setPublishingCenterOpen(false);
            setStoreAuthoringOpen(true);
          }}
          onOpenDraft={(draft) => {
            setPublishingCenterOpen(false);
            handleSelectDraft(draft.draftId);
          }}
          onRecheck={() => void checkMarketplaceReleaseReadiness()}
          products={products}
          readiness={releaseReadiness}
          stores={stores}
          versions={productVersions}
        />
      ) : null}

      {notice ? (
        <Callout
          className="marketplace-notice"
          icon="info-sign"
          intent="primary"
        >
          {notice}
        </Callout>
      ) : null}

      {loading && !catalog ? (
        <div className="marketplace-loading">
          <Spinner />
          <span>{i18n.t("marketplace.loading")}</span>
        </div>
      ) : (
        <div
          className={
            showInstallations
              ? "marketplace-main marketplace-main--with-installations"
              : "marketplace-main"
          }
        >
          {showInstallations ? (
            <MarketplaceInstallationsPanel
              activeInstallationId={activeInstallation?.installationId ?? null}
              installationCount={storageInstallationCount}
              installations={installations}
              onClose={() => {
                setShowInstallations(false);
                setActiveInstallationId(null);
              }}
              onSelect={(installation, product) => {
                if (product) {
                  setActiveStoreId(product.storeId);
                  setActiveProductId(product.productId);
                  setActiveProductVersion(installation.version);
                }
                setActiveInstallationId(installation.installationId);
                onSelect({
                  type: "marketplaceInstallation",
                  id: installation.installationId,
                  payload: installation,
                });
                void onOpenInstallation(installation);
              }}
              products={products}
            />
          ) : null}

          {activeProduct ? (
            <section className="marketplace-product-page">
              <Button
                className="marketplace-back-link"
                icon="arrow-left"
                minimal
                onClick={() => {
                  setActiveProductId(null);
                  setActiveProductVersion(null);
                  setActiveInstallationId(null);
                  setProductDetailTab("overview");
                }}
                text={i18n.t("marketplace.backToStore")}
              />
              <header className="marketplace-product-page__header">
                <div className="marketplace-product-page__identity">
                  <Icon icon={activeProduct.icon as never} />
                  <div>
                    <h1>{activeProductDisplay?.name ?? activeProduct.name}</h1>
                    <p>{activeProductDisplay?.description ?? activeProduct.description}</p>
                  </div>
                  <Tag minimal>{activeProduct.version}</Tag>
                </div>
                <div className="marketplace-product-page__actions">
                  {activeProductInstallationDraft ? (
                    <Button
                      icon="edit"
                      onClick={() => resumeInstallationDraft(activeProductInstallationDraft)}
                      text={i18n.t("marketplace.resumeInstallationDraft")}
                      title={i18n.t("marketplace.installationDraftUpdated", {
                        date: new Intl.DateTimeFormat(i18n.locale).format(
                          new Date(activeProductInstallationDraft.updatedAt),
                        ),
                      })}
                    />
                  ) : null}
                  {activeStore?.kind === "local" && activeStore.projectId === currentProjectId ? (
                    <Button
                      disabled={!canAuthorMarketplaceProduct}
                      icon="new-object"
                      onClick={() => void openProductAuthoring({ sourceProduct: activeProductBase ?? activeProduct })}
                      text={i18n.t("marketplace.startNewVersion")}
                      title={!canAuthorMarketplaceProduct ? MARKETPLACE_OPERATION.editProduct : undefined}
                    />
                  ) : null}
                  {activeInstallation ? (
                    <Button
                      icon="folder-open"
                      intent="primary"
                      onClick={() =>
                        void onOpenInstallation(activeInstallation)
                      }
                      text={i18n.t("marketplace.openProduct")}
                    />
                  ) : null}
                  {activeProjectInstallation ? (
                    <Button
                      disabled={!canEditMarketplaceProduct}
                      icon="automatic-updates"
                      intent={
                        activeAutoUpgradePolicy?.enabled ? "success" : "none"
                      }
                      onClick={() => setAutoUpgradeOpen(true)}
                      text={
                        activeAutoUpgradePolicy?.enabled
                          ? i18n.t("marketplace.autoUpgradeOn")
                          : i18n.t("marketplace.autoUpgradeSettings")
                      }
                      title={!canEditMarketplaceProduct ? MARKETPLACE_OPERATION.editProduct : undefined}
                    />
                  ) : null}
                  <Button
                    disabled={
                      !installationProjects.length ||
                      activeProductVersionRecord?.status === "recalled" ||
                      !canInstallMarketplaceProduct
                    }
                    icon="download"
                    intent={activeInstallation ? "none" : "primary"}
                    onClick={() => openInstall(activeProduct)}
                    text={
                      activeInstallation
                        ? i18n.t("marketplace.reinstall")
                        : i18n.t("marketplace.install")
                    }
                    title={
                      !canInstallMarketplaceProduct
                        ? MARKETPLACE_OPERATION.installIn
                        : activeProductVersionRecord?.status === "recalled"
                        ? i18n.t("marketplace.recalledCannotInstall")
                        : !installationProjects.length
                          ? projectRequiredMessage
                          : undefined
                    }
                  />
                </div>
              </header>
              <nav
                className="marketplace-product-tabs"
                aria-label={i18n.t("marketplace.productDetails")}
              >
                {productDetailTabs.map((tab) => (
                  <Button
                    className={productDetailTab === tab.value ? "active" : ""}
                    key={tab.value}
                    minimal
                    onClick={() => setProductDetailTab(tab.value)}
                  >
                    {i18n.t(tab.labelKey)}
                  </Button>
                ))}
              </nav>
              <div className="marketplace-product-page__body">
                <main className="marketplace-product-page__content">
                  <div
                    className="marketplace-product-gallery"
                    aria-label={i18n.t("marketplace.productPreview")}
                  >
                    <div>
                      <Icon icon={activeProduct.icon as never} />
                      <strong>{activeProductDisplay?.name ?? activeProduct.name}</strong>
                    </div>
                    <div>
                      <Icon icon="flows" />
                      <strong>{i18n.t("marketplace.resourceImpact")}</strong>
                    </div>
                  </div>
                  <section className="marketplace-product-page__section">
                    {productDetailTab === "versions" ? (
                      <>
                        <h2>{i18n.t("marketplace.detailTabVersions")}</h2>
                        <div className="marketplace-version-list">
                          {activeProductVersions.map((version) => {
                            const selected =
                              version.version === activeProduct.version;
                            const installed = installations.some(
                              (installation) =>
                                installation.productId === version.productId &&
                                installation.version === version.version &&
                                installation.status !== "failed",
                            );
                            return (
                              <Button
                                className={`marketplace-version-row${selected ? " is-current" : ""}`}
                                key={`${version.productId}:${version.version}`}
                                minimal
                                onClick={() => {
                                  setActiveProductVersion(version.version);
                                  setActiveInstallationId(null);
                                  onSelect({
                                    type: "marketplaceProduct",
                                    id: version.productId,
                                    payload: version.product,
                                  });
                                }}
                              >
                                <span className="marketplace-version-row__icon">
                                  <Icon
                                    icon={
                                      version.status === "recalled"
                                        ? "disable"
                                        : "tag"
                                    }
                                  />
                                </span>
                                <span>
                                  <strong>v{version.version}</strong>
                                  <small>
                                    {formatMarketplaceDate(
                                      version.publishedAt,
                                      i18n.locale,
                                    )}
                                  </small>
                                </span>
                                <Tag minimal>{version.releaseChannel}</Tag>
                                <Tag
                                  minimal
                                  intent={
                                    version.status === "recalled"
                                      ? "danger"
                                      : installed
                                        ? "success"
                                        : selected
                                          ? "primary"
                                          : "none"
                                  }
                                >
                                  {version.status === "recalled"
                                    ? i18n.t("marketplace.versionRecalled")
                                    : installed
                                      ? i18n.t("marketplace.statusInstalled")
                                      : selected
                                        ? i18n.t("marketplace.versionSelected")
                                        : i18n.t(
                                            "marketplace.versionAvailable",
                                          )}
                                </Tag>
                              </Button>
                            );
                          })}
                        </div>
                        {activeProductVersionRecord &&
                        activeProductVersionRecord.status !== "recalled" &&
                        activeStore?.kind === "local" &&
                        activeStore.projectId === currentProjectId ? (
                          <div className="marketplace-version-governance">
                            <Button
                              disabled={!productTransferReadiness?.ready || !canExportMarketplaceProduct}
                              icon="export"
                              loading={productExportBusy}
                              minimal
                              onClick={() => void exportProductVersion()}
                              text={i18n.t("marketplace.exportProduct")}
                              title={!canExportMarketplaceProduct
                                ? MARKETPLACE_OPERATION.exportProduct
                                : productTransferReadiness?.checks.find((check) => check.status === "blocked")?.message}
                            />
                            <Button
                              disabled={!canEditMarketplaceProduct}
                              icon="warning-sign"
                              intent="danger"
                              minimal
                              onClick={() => {
                                setRecallingVersion(activeProductVersionRecord);
                                setRecallReason("");
                              }}
                              text={i18n.t("marketplace.recallVersion")}
                              title={!canEditMarketplaceProduct ? MARKETPLACE_OPERATION.editProduct : undefined}
                            />
                            <Button
                              disabled={!canEditMarketplaceProduct}
                              icon="disable"
                              intent="danger"
                              minimal
                              onClick={() => setProductDeprecationOpen(true)}
                              text={i18n.t("marketplace.deprecateProduct")}
                              title={!canEditMarketplaceProduct ? MARKETPLACE_OPERATION.editProduct : undefined}
                            />
                            <small>
                              {i18n.t("marketplace.recallRequiresReview")}
                            </small>
                          </div>
                        ) : null}
                      </>
                    ) : null}
                    {productDetailTab === "overview" ? (
                      <>
                        <h2>{i18n.t("marketplace.detailTabOverview")}</h2>
                        <p>{activeProductDisplay?.description ?? activeProduct.description}</p>
                        <div className="marketplace-content-grid">
                          {contentOrder.map((item) => (
                            <div
                              className="marketplace-content-pill"
                              key={item.key}
                            >
                              <Icon icon={item.icon as never} />
                              <span>{i18n.t(item.labelKey)}</span>
                              <strong>
                                {marketplaceProductContentCount(
                                  activeProduct,
                                  item.key,
                                )}
                              </strong>
                            </div>
                          ))}
                        </div>
                      </>
                    ) : null}
                    {productDetailTab === "changelogs" ? (
                      <>
                        <h2>{i18n.t("marketplace.changelog")}</h2>
                        <ul>
                          {activeProduct.changelog.map((entry) => (
                            <li key={entry}>{entry}</li>
                          ))}
                        </ul>
                      </>
                    ) : null}
                    {productDetailTab === "content" ? (
                      <>
                        <h2>{i18n.t("marketplace.contents")}</h2>
                        <div className="marketplace-output-list">
                          {contentOrder.map((item) => (
                            <section key={item.key}>
                              <header>
                                <Icon icon={item.icon as never} />
                                <strong>{i18n.t(item.labelKey)}</strong>
                                <Tag minimal>
                                  {marketplaceProductContentCount(
                                    activeProduct,
                                    item.key,
                                  )}
                                </Tag>
                              </header>
                              {marketplaceContentLabels(activeProduct, item.key)
                                .length ? (
                                <ul>
                                  {marketplaceContentLabels(
                                    activeProduct,
                                    item.key,
                                  ).map((label) => (
                                    <li key={label}>{label}</li>
                                  ))}
                                </ul>
                              ) : (
                                <small>
                                  {i18n.t("marketplace.noOutputsInCategory")}
                                </small>
                              )}
                            </section>
                          ))}
                        </div>
                      </>
                    ) : null}
                    {productDetailTab === "inputs" ? (
                      <>
                        <h2>{i18n.t("marketplace.inputs")}</h2>
                        <ul>
                          {activeProduct.inputs.map((input) => {
                            const inputDisplay = marketplaceProductInputDisplay(activeProduct, input, i18n);
                            return (
                              <li
                                className="marketplace-input-row"
                                key={input.id}
                              >
                                <span>
                                  <strong>{inputDisplay.label}</strong>
                                  <small>{inputDisplay.description}</small>
                                </span>
                                <div>
                                  <Tag minimal>{inputDisplay.type}</Tag>
                                <Tag
                                  minimal
                                  intent={input.required ? "warning" : "none"}
                                >
                                  {input.required
                                    ? i18n.t("marketplace.required")
                                    : i18n.t("marketplace.optional")}
                                </Tag>
                                </div>
                              </li>
                            );
                          })}
                          {!activeProduct.inputs.length ? (
                            <li>{i18n.t("marketplace.noInputs")}</li>
                          ) : null}
                        </ul>
                      </>
                    ) : null}
                    {productDetailTab === "installations" ? (
                      <>
                        <h2>{i18n.t("marketplace.installations")}</h2>
                        {activeInstallation ? (
                          <div className="marketplace-installation-detail">
                            <div className="marketplace-installation-detail__header">
                              <h3>
                                {i18n.t("marketplace.installationDetails")}
                              </h3>
                              <Tag
                                minimal
                                intent={
                                  marketplaceInstallationStatusIntent(activeInstallation.status)
                                }
                              >
                                {i18n.t(marketplaceInstallationStatusLabelKey(activeInstallation.status))}
                              </Tag>
                              {activeInstallation.projectId ===
                                currentProjectId &&
                              activeInstallation.status === "failed" ? (
                                <Button
                                  icon="repeat"
                                  loading={
                                    retryingInstallationId ===
                                    activeInstallation.installationId
                                  }
                                  onClick={() =>
                                    void retryMarketplaceInstallation(
                                      activeInstallation,
                                    )
                                  }
                                  text={i18n.t("marketplace.retryInstallation")}
                                />
                              ) : null}
                              {marketplaceInstallationCanReconcile(
                                activeInstallation,
                                currentProjectId,
                              ) ? (
                                <Button
                                  icon="refresh"
                                  loading={
                                    reconcilingInstallationId ===
                                    activeInstallation.installationId
                                  }
                                  onClick={() =>
                                    void reconcileMarketplaceInstallation(
                                      activeInstallation,
                                    )
                                  }
                                  text={i18n.t(
                                    "marketplace.reconcileInstallation",
                                  )}
                                />
                              ) : null}
                              {activeInstallation.projectId ===
                                currentProjectId &&
                              activeInstallation.status === "installed" ? (
                                <Button
                                  icon="edit"
                                  onClick={() =>
                                    editMarketplaceInstallation(
                                      activeInstallation,
                                    )
                                  }
                                  text={i18n.t("marketplace.editInstallation")}
                                />
                              ) : null}
                              {activeMarketplaceProjectLock?.installationId ===
                                activeInstallation.installationId &&
                              activeInstallation.projectId ===
                                currentProjectId ? (
                                <Button
                                  icon="unlock"
                                  intent="warning"
                                  onClick={() =>
                                    setUnlockingInstallation(activeInstallation)
                                  }
                                  text={i18n.t("marketplace.unlockProject")}
                                />
                              ) : null}
                              {!activeMarketplaceProjectLock
                              && activeInstallation.projectId === currentProjectId
                              && activeInstallation.status === "installed"
                              && marketplaceInstallationSupportsProjectLock(
                                activeInstallation.installationMode ?? activeProduct.installationMode,
                              ) ? (
                                <Button
                                  icon="lock"
                                  loading={lockingProjectInstallationId === activeInstallation.installationId}
                                  onClick={() => void lockMarketplaceInstallationProject(activeInstallation)}
                                  text={i18n.t("marketplace.lockProjectNow")}
                                />
                              ) : null}
                              {activeInstallation.projectId ===
                                currentProjectId &&
                              (activeInstallation.status === "installed" ||
                                activeInstallation.status === "superseded") ? (
                                <Button
                                  icon="trash"
                                  intent="danger"
                                  minimal
                                  onClick={() =>
                                    void openUninstallDialog(activeInstallation)
                                  }
                                  text={i18n.t("marketplace.uninstall")}
                                />
                              ) : null}
                              {activeInstallation.projectId ===
                                currentProjectId &&
                              activeInstallation.uninstall?.status ===
                                "failed" ? (
                                <>
                                  <Button
                                    icon="repeat"
                                    loading={
                                      retryingUninstallId ===
                                      activeInstallation.uninstall.uninstallId
                                    }
                                    onClick={() =>
                                      void retryMarketplaceUninstall(
                                        activeInstallation,
                                      )
                                    }
                                    text={i18n.t("marketplace.retryUninstall")}
                                  />
                                  <Button
                                    icon="trash"
                                    intent="danger"
                                    minimal
                                    onClick={() =>
                                      openForceDeleteUninstallDialog(
                                        activeInstallation,
                                      )
                                    }
                                    text={i18n.t(
                                      "marketplace.forceDeleteUninstall",
                                    )}
                                  />
                                </>
                              ) : null}
                            </div>
                            <dl>
                              <div>
                                <dt>{i18n.t("marketplace.installationId")}</dt>
                                <dd title={activeInstallation.installationId}>
                                  {activeInstallation.installationId.slice(
                                    0,
                                    8,
                                  )}
                                </dd>
                              </div>
                              <div>
                                <dt>{i18n.t("marketplace.targetProject")}</dt>
                                <dd>{activeInstallation.projectName}</dd>
                              </div>
                              <div>
                                <dt>
                                  {i18n.t("marketplace.installationMode")}
                                </dt>
                                <dd>
                                  {i18n.t(
                                    `marketplace.builder.mode.${activeInstallation.installationMode ?? activeProduct.installationMode ?? "production"}`,
                                  )}
                                </dd>
                              </div>
                              {marketplaceInstallationSupportsProjectLock(
                                activeInstallation.installationMode ?? activeProduct.installationMode,
                              ) ? (
                                <div>
                                  <dt>
                                    {i18n.t("marketplace.projectLockStatus")}
                                  </dt>
                                  <dd>
                                    {i18n.t(
                                      activeMarketplaceProjectLock?.installationId ===
                                        activeInstallation.installationId
                                        ? "marketplace.projectLocked"
                                        : "marketplace.projectUnlocked",
                                    )}
                                  </dd>
                                </div>
                              ) : null}
                              <div>
                                <dt>{i18n.t("marketplace.installedAt")}</dt>
                                <dd>
                                  {formatMarketplaceDate(
                                    activeInstallation.installedAt,
                                    i18n.locale,
                                  )}
                                </dd>
                              </div>
                              {activeInstallation.job ? (
                                <div>
                                  <dt>{i18n.t("marketplace.jobPhase")}</dt>
                                  <dd>
                                    {i18n.t(
                                      marketplaceInstallationJobLabelKey(
                                        activeInstallation.job.phase,
                                      ),
                                    )}
                                  </dd>
                                </div>
                              ) : null}
                              {activeInstallation.uninstall ? (
                                <div>
                                  <dt>
                                    {i18n.t("marketplace.uninstallStatus")}
                                  </dt>
                                  <dd>
                                    {i18n.t(
                                      marketplaceUninstallStatusLabelKey(
                                        activeInstallation.uninstall.status,
                                      ),
                                    )}
                                  </dd>
                                </div>
                              ) : null}
                              {activeInstallation.failureReason ? (
                                <div>
                                  <dt>{i18n.t("marketplace.failureReason")}</dt>
                                  <dd title={activeInstallation.failureReason}>
                                    {activeInstallation.failureReason}
                                  </dd>
                                </div>
                              ) : null}
                            </dl>
                            <MarketplaceInstallationEvidence installation={activeInstallation} />
                            {activeInstallation.uninstall?.resources.length ? (
                              <section className="marketplace-uninstall-results">
                                <strong>
                                  {i18n.t(
                                    "marketplace.uninstallResourceResults",
                                  )}
                                </strong>
                                <ul>
                                  {activeInstallation.uninstall.resources.map(
                                    (resource) => (
                                      <li
                                        key={`${resource.kind}:${resource.resourceId}`}
                                      >
                                        <Icon
                                          icon={
                                            resource.kind === "runtime_plugin"
                                              ? "application"
                                              : "cube"
                                          }
                                        />
                                        <span>
                                          <strong>
                                            {resource.resourceName}
                                          </strong>
                                          <small>
                                            {resource.kind} ·{" "}
                                            {resource.resourceId}
                                            {resource.reason
                                              ? ` · ${resource.reason}`
                                              : ""}
                                          </small>
                                        </span>
                                        <Tag
                                          minimal
                                          intent={
                                            resource.status === "deleted"
                                              ? "success"
                                              : resource.status === "failed"
                                                ? "danger"
                                                : "warning"
                                          }
                                        >
                                          {resource.status}
                                        </Tag>
                                      </li>
                                    ),
                                  )}
                                </ul>
                              </section>
                            ) : null}
                          </div>
                        ) : (
                          <EmptyState
                            title={i18n.t("marketplace.noInstallations")}
                            description={i18n.t(
                              "marketplace.noInstallationsDescription",
                            )}
                          />
                        )}
                      </>
                    ) : null}
                    {productDetailTab === "linkedProducts" ? (
                      <>
                        <h2>{i18n.t("marketplace.detailTabLinkedProducts")}</h2>
                        <MarketplaceLinkedProductsPanel
                          downstream={activeProduct}
                          installations={installations}
                          onInstallTogether={(upstream) =>
                            openInstallationProducts([upstream, activeProduct])
                          }
                          onOpenProduct={selectProduct}
                          products={products}
                          projectId={currentProjectId}
                        />
                      </>
                    ) : null}
                  </section>
                </main>
                <aside className="marketplace-product-sidebar">
                  <dl className="marketplace-facts">
                    <div>
                      <dt>{i18n.t("marketplace.currentVersion")}</dt>
                      <dd>{activeProduct.version}</dd>
                    </div>
                    <div>
                      <dt>{i18n.t("marketplace.installationMode")}</dt>
                      <dd>
                        {i18n.t(
                          `marketplace.builder.mode.${activeProduct.installationMode ?? "production"}`,
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>{i18n.t("marketplace.releaseChannel")}</dt>
                      <dd>{marketplaceReleaseChannelLabel(activeProduct.releaseChannel, i18n)}</dd>
                    </div>
                    <div>
                      <dt>{i18n.t("marketplace.store")}</dt>
                      <dd>
                        {(() => {
                          const store = findMarketplaceStore(stores, activeProduct);
                          return store ? marketplaceStoreDisplay(store, i18n).name : activeProduct.storeId;
                        })()}
                      </dd>
                    </div>
                  </dl>
                  <section>
                    <div className="marketplace-product-sidebar__heading">
                      <h2>
                        {i18n.t("marketplace.inputsWithCount", {
                          count: activeProduct.inputs.length,
                        })}
                      </h2>
                    </div>
                    <div className="marketplace-sidebar-summary">
                      {activeProduct.inputs.map((input) => {
                        const inputDisplay = marketplaceProductInputDisplay(activeProduct, input, i18n);
                        return (
                          <div key={input.id}>
                            <Icon icon="cube" />
                            <span>{inputDisplay.label}</span>
                            <Tag minimal>{inputDisplay.type}</Tag>
                          </div>
                        );
                      })}
                      {!activeProduct.inputs.length ? (
                        <small>{i18n.t("marketplace.noInputs")}</small>
                      ) : null}
                    </div>
                  </section>
                  <section>
                    <div className="marketplace-product-sidebar__heading">
                      <h2>{i18n.t("marketplace.contents")}</h2>
                    </div>
                    <div className="marketplace-sidebar-summary">
                      {contentOrder
                        .filter(
                          (item) =>
                            marketplaceProductContentCount(
                              activeProduct,
                              item.key,
                            ) > 0,
                        )
                        .map((item) => (
                          <div key={item.key}>
                            <Icon icon={item.icon as never} />
                            <span>{i18n.t(item.labelKey)}</span>
                            <Tag minimal>
                              {marketplaceProductContentCount(
                                activeProduct,
                                item.key,
                              )}
                            </Tag>
                          </div>
                        ))}
                    </div>
                  </section>
                  {activeInstallation ? (
                    <div className="marketplace-installation-detail__drafts">
                      <strong>
                        {i18n.t("marketplace.trackGeneratedDrafts")}
                      </strong>
                      <div>
                        {activeInstallation.generatedDraftIds.map((draftId) => {
                          const draft = draftById.get(draftId);
                          return (
                            <Button
                              key={draftId}
                              minimal
                              onClick={() => handleSelectDraft(draftId)}
                            >
                              <Icon
                                icon={draft ? "document" : "warning-sign"}
                              />
                              <span>
                                <strong>
                                  {draft?.title ?? draftId.slice(0, 8)}
                                </strong>
                                <small>
                                  {draft
                                    ? `${draft.kind} - ${i18n.status(draft.status)}`
                                    : i18n.t("marketplace.draftUnavailable")}
                                </small>
                              </span>
                            </Button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}
                </aside>
              </div>
            </section>
          ) : showMarketplaceHome ? (
            <MarketplaceDiscoveryHome
              activeStore={activeStore ?? null}
              categories={categoryOptions}
              draftGroupsPanel={activeStore?.kind === "local"
                && activeStore.projectId === currentProjectId
                && currentProjectId
                ? (
                    <MarketplaceProductDraftGroupsPanel
                      canCreate={canAuthorMarketplaceProduct}
                      canPublish={canFinalizeMarketplaceProduct}
                      onChanged={loadMarketplace}
                      onNotice={setNotice}
                      products={products}
                      projectId={currentProjectId}
                      store={activeStore}
                    />
                  )
                : undefined}
              storeStudio={activeStore?.kind === "local" ? (
                <MarketplaceStoreStudio
                  canBuildProduct={canAuthorMarketplaceProduct}
                  canEditStore={canEditMarketplaceStore || canLinkMarketplaceStores}
                  onBuildProduct={() => void openProductAuthoring()}
                  onOpenPublishing={() => {
                    setPublishingCenterOpen(true);
                    if (canExportMarketplaceProduct) void checkMarketplaceReleaseReadiness();
                  }}
                  onOpenSettings={() => setStoreSettingsOpen(true)}
                  products={products}
                  store={activeStore}
                />
              ) : undefined}
              installations={installations}
              installationDrafts={installationDrafts}
              onCategoryChange={setProductCategory}
              onClearStore={() => {
                setActiveStoreId(null);
                setActiveProductId(null);
                setActiveProductVersion(null);
                setActiveInstallationId(null);
                setProductCategory("all");
                setProductStatusFilter("all");
                setShowInstallations(false);
                onSelect({
                  type: "marketplaceCatalog",
                  id: "all-stores",
                  payload: catalog,
                });
              }}
              onProductQueryChange={setProductQuery}
              onCreateInstallations={() =>
                openInstallationProducts(
                  products.filter((product) =>
                    selectedProductIds.has(product.productId),
                  ),
                )
              }
              onExportSelected={activeStore?.kind === "local"
                && activeStore.projectId === currentProjectId
                && canExportMarketplaceProduct
                && productTransferReadiness?.ready
                ? () => void exportSelectedStoreContents()
                : undefined}
              exportSelectedBusy={productExportBusy}
              onSelectionModeChange={(enabled) => {
                setSelectionMode(enabled);
                if (!enabled) setSelectedProductIds(new Set());
              }}
              onSelectProduct={selectProduct}
              onSelectStore={(store) => {
                setActiveStoreId(store.storeId);
                setActiveProductId(null);
                setActiveProductVersion(null);
                setActiveInstallationId(null);
                setProductCategory("all");
                setProductStatusFilter("all");
                setShowInstallations(false);
                onSelect({
                  type: "marketplaceStore",
                  id: store.storeId,
                  payload: store,
                });
              }}
              onShowInstallations={() => setShowInstallations(true)}
              onResumeInstallationDraft={resumeInstallationDraft}
              onArchiveInstallationDraft={(draft) => void archiveInstallationDraft(draft)}
              onToggleProduct={(product) => {
                if (!marketplaceProductCanJoinInstallationSelection(
                  selectedProductIds,
                  product,
                  products,
                )) {
                  setNotice(i18n.t("marketplace.installationJobSameStore"));
                  return;
                }
                setSelectedProductIds((current) =>
                  toggleMarketplaceProductSelection(current, product.productId),
                );
              }}
              productCategory={productCategory}
              productQuery={productQuery}
              products={visibleProducts}
              selectedProductIds={selectedProductIds}
              selectionStoreId={marketplaceInstallationSelectionStoreId(selectedProductIds, products)}
              selectionMode={selectionMode}
              stores={visibleStores}
            />
          ) : null}
        </div>
      )}

      {installingProduct ? (
        <MarketplaceInstallDialog
          product={installingProduct}
          stores={stores}
          projects={installationProjects}
          targetProjectId={installProjectId}
          installationPosition={marketplaceInstallationPosition(
            installationBatchTotal,
            installationQueue.length,
          )}
          installationTotal={Math.max(1, installationBatchTotal)}
          inputValues={inputValues}
          inputPresetSelections={inputPresetSelections}
          preflight={installPreflight}
          batchPreflight={installationBatchPreflight}
          dependencyGraph={installationDependencyGraph}
          linkedProductAvailability={linkedProductAvailability}
          linkedProductReferences={linkedProductReferences}
          batchProductIds={[...installationBatchProductIds]}
          stagedBatchProductIds={installationBatchRequests
            .map((request) => request.productId)
            .filter((productId): productId is string => Boolean(productId))}
          linkedCandidatesLoading={linkedCandidatesLoading}
          linkedProductConfiguration={linkedProductConfiguration}
          sourceInstallation={requestedSourceInstallationId
            ? installations.find((installation) =>
                installation.installationId === requestedSourceInstallationId
              )
            : latestInstalledMarketplaceVersion(
                installingProduct.productId,
                installProjectId,
                installations,
              )}
          installationOperation={requestedInstallationOperation}
          installationMode={installMode}
          target={installTarget}
          targetFolders={installTargetFolders}
          targetResources={installTargetResources}
          availableSecurityMarkingIds={
            authSession?.principal?.markingIds ??
            authSession?.user?.markingIds ??
            []
          }
          busy={installing}
          draftSaving={installationDraftSaving}
          placeholderBusy={placeholderGenerating}
          onGeneratePlaceholderInputs={(inputIds, folderId) =>
            void generatePlaceholderInputs(inputIds, folderId)
          }
          onTargetProjectChange={(projectId) => {
            const project = installationProjects.find(
              (item) => item.projectId === projectId,
            );
            setInstallProjectId(projectId);
            if (project) {
              const sourceInstallation = latestInstalledMarketplaceVersion(
                installingProduct.productId,
                project.projectId,
                installations,
              );
              setRequestedInstallationOperation(undefined);
              setRequestedSourceInstallationId(sourceInstallation?.installationId);
              setInstallTarget(
                sourceInstallation?.target ?? {
                  ontologyId: `ri.ontology.main.ontology.${projectId}`,
                  preserveSourceOntologyApiNames: true,
                },
              );
              setInstallMode(
                sourceInstallation?.installationMode ??
                  installingProduct.installationMode ??
                  "production",
              );
              setInputValues(
                inputValuesForProduct(
                  installingProduct,
                  project,
                  installationBatchProductIds,
                ),
              );
              setInputPresetSelections(
                sourceInstallation?.inputPresetSelections
                  ?? marketplaceInputPresetDefaults(installingProduct).selections,
              );
            }
            setInstallPreflight(null);
            setInstallationBatchPreflight(null);
            setInstallationDependencyGraph(null);
          }}
          onInstallationModeChange={(installationMode) => {
            setInstallMode(installationMode);
            if (installationMode === "bootstrap") {
              setInstallTarget((current) => ({ ...current, lockProject: false }));
            }
            setInstallPreflight(null);
            setInstallationBatchPreflight(null);
            setInstallationDependencyGraph(null);
          }}
          onTargetChange={(target) => {
            setInstallTarget(target);
            setInstallPreflight(null);
            setInstallationBatchPreflight(null);
            setInstallationDependencyGraph(null);
          }}
          onInputValuesChange={(values) => {
            setInputValues(values);
            setInstallPreflight(null);
            setInstallationBatchPreflight(null);
            setInstallationDependencyGraph(null);
          }}
          onInputPresetSelectionsChange={(selections) => {
            setInputPresetSelections(selections);
            setInstallPreflight(null);
            setInstallationBatchPreflight(null);
            setInstallationDependencyGraph(null);
          }}
          onLinkedProductReferencesChange={(references) => {
            setLinkedProductReferences(references);
            setInputValues((current) =>
              marketplaceInputValuesWithLinkedReferences(
                installingProduct,
                current,
                installationBatchProductIds,
                linkedProductAvailability.flatMap((availability) =>
                  availability.candidates.map((candidate) => candidate.installation)
                ),
                installProjectId,
                references,
              )
            );
            setInstallPreflight(null);
            setInstallationBatchPreflight(null);
            setInstallationDependencyGraph(null);
          }}
          onIncludeLinkedProduct={includeLinkedProductInInstallationJob}
          onConfigureIncludedLinkedProduct={configureIncludedLinkedProduct}
          onLinkedProductConfigurationChange={(configuration) => {
            setLinkedProductConfiguration(configuration);
            setInstallPreflight(null);
            setInstallationBatchPreflight(null);
            setInstallationDependencyGraph(null);
          }}
          onApplyLinkedProductConfiguration={() => {
            if (linkedProductConfiguration) {
              stageLinkedProductConfiguration(linkedProductConfiguration);
            }
          }}
          onCancelLinkedProductConfiguration={() => setLinkedProductConfiguration(null)}
          onSaveDraft={() => void saveCurrentInstallationDraft()}
          onClose={() => {
            setInstallingProduct(null);
            setInstallationQueue([]);
            setInstallationBatchRequests([]);
            setLinkedProductReferences([]);
            setLinkedProductConfiguration(null);
            setInstallationIdempotencyKey("");
            setRequestedInstallationOperation(undefined);
            setRequestedSourceInstallationId(undefined);
            setInstallationBatchProductIds(new Set());
            setInstallationBatchTotal(0);
            setInstallTarget({});
            setInputPresetSelections({});
            setInstallTargetFolders([]);
            setInstallTargetResources([]);
            setInstallPreflight(null);
            setInstallationBatchPreflight(null);
            setInstallationDependencyGraph(null);
            setActiveInstallationDraftId(null);
            setActiveInstallationDraftUpdatedAt(null);
          }}
          onSubmit={handleInstall}
        />
      ) : null}

      {authoringOpen ? (
        <MarketplaceAuthoringDialog
          request={authoringRequest}
          options={authoringOptions}
          preview={authoringPreview}
          saving={authoringSaving}
          selectedActionTypeIds={selectedApplicationActionIds(
            authoringRequest.workshopAppIds,
          )}
          onRequestChange={(request) => {
            setAuthoringPreview(null);
            setAuthoringRequest(request);
          }}
          onToggleApplication={toggleAuthoringApplication}
          onClose={() => setAuthoringOpen(false)}
          onSubmit={() =>
            void (authoringPreview?.validation.ok
              ? createAuthoredProductDraft()
              : previewAuthoredProduct())
          }
        />
      ) : null}

      {storeAuthoringOpen ? (
        <MarketplaceStoreAuthoringDialog
          busy={storeAuthoringSaving}
          onClose={() => {
            if (!storeAuthoringSaving) setStoreAuthoringOpen(false);
          }}
          onSubmit={(request) => void createStoreDraft(request)}
        />
      ) : null}

      {storeSettingsOpen && activeStore ? (
        <MarketplaceStoreSettingsDialog
          busy={storeSettingsSaving}
          canEditStore={canEditMarketplaceStore}
          canLinkStores={canLinkMarketplaceStores}
          onClose={() => {
            if (!storeSettingsSaving) setStoreSettingsOpen(false);
          }}
          onSubmit={(request) => void createStoreSettingsDraft(request)}
          products={products}
          store={activeStore}
          stores={stores}
        />
      ) : null}

      {productImportOpen && activeStore ? (
        <MarketplaceProductTransferDialog
          busy={productImportBusy}
          onClose={() => {
            if (!productImportBusy) {
              setProductImportOpen(false);
              setProductImportPreview(null);
            }
          }}
          onCreateDraft={(artifact) => void createProductImportDraft(artifact)}
          onPreview={(artifact) => void previewProductImport(artifact)}
          preview={productImportPreview}
          store={activeStore}
        />
      ) : null}

      {productDeprecationOpen && activeProduct ? (
        <MarketplaceProductDeprecationDialog
          busy={productDeprecationSaving}
          onClose={() => {
            if (!productDeprecationSaving) setProductDeprecationOpen(false);
          }}
          onSubmit={(request) => void createProductDeprecationDraft(request)}
          product={activeProduct}
          replacementProducts={products.filter(
            (product) => product.productId !== activeProduct.productId,
          )}
        />
      ) : null}

      {autoUpgradeOpen && activeProduct ? (
        <MarketplaceAutoUpgradePolicyDialog
          busy={autoUpgradeSaving}
          channels={[...marketplaceProductReleaseChannels]}
          currentPolicy={activeAutoUpgradePolicy}
          onClose={() => {
            if (!autoUpgradeSaving) setAutoUpgradeOpen(false);
          }}
          onSubmit={(request) => void createAutoUpgradePolicyDraft(request)}
        />
      ) : null}

      {uninstallingInstallation ? (
        <MarketplaceUninstallDialog
          authorizationBlocked={Boolean(
            uninstallPreview &&
            marketplaceUninstallRequiresOntologyEdit(uninstallPreview) &&
            !ontologyCapabilities.edit,
          )}
          busy={uninstallSaving}
          confirmation={uninstallConfirmation}
          installation={uninstallingInstallation}
          preview={uninstallPreview}
          previewLoading={uninstallPreviewLoading}
          onClose={() => {
            if (uninstallSaving) return;
            setUninstallingInstallation(null);
            setUninstallReason("");
            setUninstallConfirmation("");
            setUninstallPreview(null);
          }}
          onConfirmationChange={setUninstallConfirmation}
          onReasonChange={setUninstallReason}
          onSubmit={() => void createUninstallDraft()}
          reason={uninstallReason}
        />
      ) : null}

      {forceDeletingInstallation ? (
        <MarketplaceForceDeleteUninstallDialog
          busy={forceDeleting}
          confirmation={forceDeleteConfirmation}
          installation={forceDeletingInstallation}
          onClose={() => {
            if (forceDeleting) return;
            setForceDeletingInstallation(null);
            setForceDeleteReason("");
            setForceDeleteConfirmation("");
          }}
          onConfirmationChange={setForceDeleteConfirmation}
          onReasonChange={setForceDeleteReason}
          onSubmit={() => void forceDeleteMarketplaceUninstall()}
          reason={forceDeleteReason}
        />
      ) : null}

      {unlockingInstallation ? (
        <MarketplaceProjectUnlockDialog
          busy={unlockingProject}
          confirmation={unlockProjectConfirmation}
          installation={unlockingInstallation}
          onClose={() => {
            if (unlockingProject) return;
            setUnlockingInstallation(null);
            setUnlockProjectReason("");
            setUnlockProjectConfirmation("");
          }}
          onConfirmationChange={setUnlockProjectConfirmation}
          onReasonChange={setUnlockProjectReason}
          onSubmit={() => void unlockMarketplaceInstallationProject()}
          reason={unlockProjectReason}
        />
      ) : null}

      {recallingVersion ? (
        <MarketplaceVersionRecallDialog
          busy={recallSaving}
          onClose={() => {
            if (recallSaving) return;
            setRecallingVersion(null);
            setRecallReason("");
          }}
          onReasonChange={setRecallReason}
          onSubmit={() => void createVersionRecallDraft()}
          reason={recallReason}
          version={recallingVersion}
        />
      ) : null}
    </div>
  );
}
