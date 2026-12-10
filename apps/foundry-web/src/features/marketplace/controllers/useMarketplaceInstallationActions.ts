import { type Dispatch, type FormEvent, type SetStateAction, useEffect } from "react";
import { apiPost } from "../../../shared/api";
import type { I18nApi } from "../../../i18n/core";
import { withProjectIdQuery } from "../../../shared/project-query";
import { MARKETPLACE_OPERATION } from "../../../shared/types";
import type {
  MarketplaceInstallRequest,
  MarketplaceCatalogResponse,
  MarketplaceDependencyGraph,
  MarketplaceInputPresetSelection,
  MarketplaceInstallation,
  MarketplaceInstallationBatchPreflightResponse,
  MarketplaceInstallationBatchResponse,
  MarketplaceInstallationDraft,
  MarketplaceInstallationDraftResponse,
  MarketplaceInstallationDraftSaveRequest,
  MarketplaceInstallationPreflightResponse,
  MarketplaceInstallationResponse,
  MarketplaceLinkedInstallationCandidate,
  MarketplaceLinkedProductAvailability,
  MarketplaceLinkedProductInstallationReference,
  MarketplacePlaceholderInputsResponse,
  MarketplaceProduct,
  MarketplaceProductInstallationMode,
  MarketplaceProductVersion,
  MarketplaceInstallationOperation,
  MarketplaceInstallationTarget,
  FoundryConfigDraftRecord,
  PlatformProjectResourceRecord,
  PlatformProjectRecord,
  Selection,
} from "../../../shared/types";
import type { MarketplaceLinkedProductConfigurationDraft } from "../install/MarketplaceInstallDialog";
import {
  latestInstalledMarketplaceVersion,
  marketplaceInputPresetDefaults,
  marketplaceInputValuesForTargetProject,
  marketplaceInputValuesWithLinkedReferences,
  marketplaceInstallRequest,
  marketplaceInstallationAttemptId,
  marketplaceInstallationBatchTargets,
  marketplaceInstallationDraftPreflightReady,
  marketplaceInstallationsWithBatchResponse,
  marketplaceInstallationsWithResponse,
  marketplaceLinkedInputValues,
  marketplaceProductForVersion,
  marketplaceProductsInDependencyOrder,
  marketplaceRemainingInstallationQueue,
  type ProductDetailTab,
} from "../model/MarketplaceModel";
import {
  marketplaceInstallationDraftResumeState,
  marketplaceInstallationDraftSaveRequest,
} from "../install/MarketplaceInstallationDraftModel";
import type { MarketplaceRouteIntent } from "../services/marketplaceRouteIntent";

type StateSetter<T> = Dispatch<SetStateAction<T>>;

interface MarketplaceInstallationContext {
  activeInstallationDraftId: string | null;
  activeInstallationDraftUpdatedAt: string | null;
  canInstallMarketplaceProduct: boolean;
  catalog: MarketplaceCatalogResponse | null;
  currentProjectId: string | null;
  draftById: Map<string, FoundryConfigDraftRecord>;
  handledRouteIntentRef: { current: string | null };
  i18n: I18nApi;
  inputPresetSelections: Record<string, MarketplaceInputPresetSelection>;
  inputValues: Record<string, string>;
  installMode: MarketplaceProductInstallationMode;
  installPreflight: MarketplaceInstallationPreflightResponse | null;
  installProjectId: string;
  installTarget: MarketplaceInstallationTarget;
  installationBatchPreflight: MarketplaceInstallationBatchPreflightResponse | null;
  installationBatchProductIds: Set<string>;
  installationBatchRequests: MarketplaceInstallRequest[];
  installationBatchTotal: number;
  installationDrafts: MarketplaceInstallationDraft[];
  installationIdempotencyKey: string;
  installationProjects: PlatformProjectRecord[];
  installationQueue: MarketplaceProduct[];
  installations: MarketplaceInstallation[];
  installingProduct: MarketplaceProduct | null;
  linkedProductAvailability: MarketplaceLinkedProductAvailability[];
  linkedProductConfiguration: MarketplaceLinkedProductConfigurationDraft | null;
  linkedProductReferences: MarketplaceLinkedProductInstallationReference[];
  loadInstallProjectResources: (projectId: string) => Promise<PlatformProjectResourceRecord[]>;
  loadMarketplace: () => Promise<void>;
  onInstalled: () => Promise<void> | void;
  onOpenInstallation: (installation: MarketplaceInstallation) => Promise<void> | void;
  onSelect: (selection: Selection) => void;
  productVersions: MarketplaceProductVersion[];
  products: MarketplaceProduct[];
  projectRequiredMessage: string;
  requestedInstallationOperation: MarketplaceInstallationOperation | undefined;
  requestedSourceInstallationId: string | undefined;
  routeIntent: MarketplaceRouteIntent | null;
  setActiveInstallationDraftId: StateSetter<string | null>;
  setActiveInstallationDraftUpdatedAt: StateSetter<string | null>;
  setActiveInstallationId: StateSetter<string | null>;
  setActiveProductId: StateSetter<string | null>;
  setActiveProductVersion: StateSetter<string | null>;
  setActiveStoreId: StateSetter<string | null>;
  setCatalog: StateSetter<MarketplaceCatalogResponse | null>;
  setInputPresetSelections: StateSetter<Record<string, MarketplaceInputPresetSelection>>;
  setInputValues: StateSetter<Record<string, string>>;
  setInstallMode: StateSetter<MarketplaceProductInstallationMode>;
  setInstallPreflight: StateSetter<MarketplaceInstallationPreflightResponse | null>;
  setInstallProjectId: StateSetter<string>;
  setInstallTarget: StateSetter<MarketplaceInstallationTarget>;
  setInstallTargetFolders: StateSetter<PlatformProjectResourceRecord[]>;
  setInstallTargetResources: StateSetter<PlatformProjectResourceRecord[]>;
  setInstallationBatchPreflight: StateSetter<MarketplaceInstallationBatchPreflightResponse | null>;
  setInstallationBatchProductIds: StateSetter<Set<string>>;
  setInstallationBatchRequests: StateSetter<MarketplaceInstallRequest[]>;
  setInstallationBatchTotal: StateSetter<number>;
  setInstallationDependencyGraph: StateSetter<MarketplaceDependencyGraph | null>;
  setInstallationDraftSaving: StateSetter<boolean>;
  setInstallationDrafts: StateSetter<MarketplaceInstallationDraft[]>;
  setInstallationIdempotencyKey: StateSetter<string>;
  setInstallationQueue: StateSetter<MarketplaceProduct[]>;
  setInstallationStorage: StateSetter<MarketplaceInstallationResponse["storage"] | null>;
  setInstalling: StateSetter<boolean>;
  setInstallingProduct: StateSetter<MarketplaceProduct | null>;
  setLinkedProductConfiguration: StateSetter<MarketplaceLinkedProductConfigurationDraft | null>;
  setLinkedProductReferences: StateSetter<MarketplaceLinkedProductInstallationReference[]>;
  setNotice: StateSetter<string | null>;
  setPlaceholderGenerating: StateSetter<boolean>;
  setProductDetailTab: StateSetter<ProductDetailTab>;
  setProductQuery: StateSetter<string>;
  setRequestedInstallationOperation: StateSetter<MarketplaceInstallationOperation | undefined>;
  setRequestedSourceInstallationId: StateSetter<string | undefined>;
  setSelectedProductIds: StateSetter<Set<string>>;
  setSelectionMode: StateSetter<boolean>;
  setShowInstallations: StateSetter<boolean>;
}

export function useMarketplaceInstallationActions(context: MarketplaceInstallationContext) {
  const {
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
    setShowInstallations
  } = context;

  function handleSelectDraft(draftId: string) {
    const draft = draftById.get(draftId);
    onSelect({
      type: "foundryConfigDraft",
      id: draftId,
      payload: draft ?? { draftId },
    });
  }

  function selectProduct(product: MarketplaceProduct) {
    setActiveStoreId(product.storeId);
    setActiveProductId(product.productId);
    setActiveProductVersion(null);
    setActiveInstallationId(null);
    setProductDetailTab("overview");
    onSelect({
      type: "marketplaceProduct",
      id: product.productId,
      payload: product,
    });
  }

  function openInstall(product: MarketplaceProduct) {
    openInstallationProducts([product]);
  }

  function inputValuesForProduct(
    product: MarketplaceProduct,
    targetProject: PlatformProjectRecord,
    batchProductIds = installationBatchProductIds,
  ) {
    const presetDefaults = marketplaceInputPresetDefaults(product);
    const productInputs = Object.fromEntries(
      product.inputs.map((input) => [
        input.id,
        presetDefaults.values[input.id] ??
          input.defaultValue ??
          (input.type === "project" ? targetProject.name : ""),
      ]),
    );
    return marketplaceInputValuesForTargetProject(
      product,
      {
        targetProject: targetProject.name,
        ...productInputs,
        ...marketplaceLinkedInputValues(
          product,
          batchProductIds,
          installations,
          targetProject.projectId,
        ),
      },
      targetProject,
    );
  }

  function openInstallationProducts(selectedProducts: MarketplaceProduct[]) {
    if (!canInstallMarketplaceProduct) {
      setNotice(`Marketplace installation requires ${MARKETPLACE_OPERATION.installIn} on the target project.`);
      return;
    }
    const selectedStoreIds = new Set(selectedProducts.map((product) => product.storeId));
    if (selectedStoreIds.size > 1) {
      setNotice(i18n.t("marketplace.installationJobSameStore"));
      return;
    }
    const targetProject =
      installationProjects.find(
        (project) => project.projectId === currentProjectId,
      ) ?? installationProjects[0];
    const orderedProducts =
      marketplaceProductsInDependencyOrder(selectedProducts);
    const firstProduct = orderedProducts[0];
    if (!targetProject || !firstProduct) {
      setNotice(projectRequiredMessage);
      return;
    }
    setInstallProjectId(targetProject.projectId);
    const sourceInstallation = latestInstalledMarketplaceVersion(
      firstProduct.productId,
      targetProject.projectId,
      installations,
    );
    setInstallTarget(
      sourceInstallation?.target ?? {
        ontologyId: `ri.ontology.main.ontology.${targetProject.projectId}`,
        preserveSourceOntologyApiNames: true,
      },
    );
    setInstallMode(
      sourceInstallation?.installationMode ??
        firstProduct.installationMode ??
        "production",
    );
    const batchProductIds = new Set(
      orderedProducts.map((product) => product.productId),
    );
    setInputValues(
      inputValuesForProduct(firstProduct, targetProject, batchProductIds),
    );
    setInputPresetSelections(
      marketplaceInputPresetDefaults(firstProduct).selections,
    );
    setInstallPreflight(null);
    setInstallationBatchPreflight(null);
    setInstallationDependencyGraph(null);
    setInstallationQueue(orderedProducts);
    setInstallationBatchProductIds(batchProductIds);
    setInstallationBatchRequests([]);
    setLinkedProductReferences([]);
    setLinkedProductConfiguration(null);
    setActiveInstallationDraftId(null);
    setActiveInstallationDraftUpdatedAt(null);
    setInstallationIdempotencyKey(marketplaceInstallationAttemptId());
    setRequestedInstallationOperation(undefined);
    setRequestedSourceInstallationId(sourceInstallation?.installationId);
    setInstallationBatchTotal(orderedProducts.length);
    setInstallingProduct(firstProduct);
  }

  function includeLinkedProductInInstallationJob(
    availability: MarketplaceLinkedProductAvailability,
    candidate?: MarketplaceLinkedInstallationCandidate,
  ) {
    const configuration = linkedProductConfigurationFor(availability, candidate);
    if (!configuration) return;
    const missingInputIds = candidate?.upgradeMissingInputIds
      ?? availability.newInstallationMissingInputIds;
    if (missingInputIds.length) {
      setLinkedProductConfiguration(configuration);
      setNotice(null);
      return;
    }
    stageLinkedProductConfiguration(configuration);
  }

  function linkedProductConfigurationFor(
    availability: MarketplaceLinkedProductAvailability,
    candidate?: MarketplaceLinkedInstallationCandidate,
    request?: MarketplaceInstallRequest,
  ): MarketplaceLinkedProductConfigurationDraft | null {
    const sourceInstallation = candidate?.installation
      ?? installations.find((installation) =>
        installation.installationId === request?.sourceInstallationId
      );
    const targetProjectId = request?.projectId
      ?? sourceInstallation?.projectId
      ?? installProjectId;
    const targetProject = installationProjects.find((project) =>
      project.projectId === targetProjectId
    );
    if (!targetProject) {
      setNotice(i18n.t("marketplace.linkedUpgradeProjectNotWritable"));
      return null;
    }
    const baseProduct = products.find((product) =>
      product.productId === availability.upstreamProductId
      && product.storeId === availability.upstreamStoreId
    );
    const targetVersion = request?.version
      ?? candidate?.upgradeVersion
      ?? availability.newInstallationVersion;
    if (!baseProduct || !targetVersion) {
      setNotice(i18n.t("marketplace.linkedVersionUnavailable"));
      return null;
    }
    const upstreamProduct = marketplaceProductForVersion(
      baseProduct,
      productVersions,
      targetVersion,
    );
    if (upstreamProduct.version !== targetVersion) {
      setNotice(i18n.t("marketplace.linkedVersionUnavailable"));
      return null;
    }
    const nextBatchProductIds = new Set(installationBatchProductIds);
    nextBatchProductIds.add(upstreamProduct.productId);
    const upstreamInputValues = request?.inputValues
      ? marketplaceInputValuesForTargetProject(
          upstreamProduct,
          { ...request.inputValues },
          targetProject,
        )
      : sourceInstallation
        ? marketplaceInputValuesForTargetProject(
          upstreamProduct,
          { ...sourceInstallation.inputValues },
          targetProject,
        )
        : inputValuesForProduct(upstreamProduct, targetProject, nextBatchProductIds);
    return {
      availability,
      ...(candidate ? { candidate } : {}),
      product: upstreamProduct,
      ...(sourceInstallation ? { sourceInstallation } : {}),
      projectId: targetProject.projectId,
      projectName: targetProject.name,
      installationMode: request?.installationMode
        ?? sourceInstallation?.installationMode
        ?? upstreamProduct.installationMode
        ?? "production",
      target: request?.target
        ?? sourceInstallation?.target
        ?? {
          ontologyId: `ri.ontology.main.ontology.${targetProject.projectId}`,
          preserveSourceOntologyApiNames: true,
        },
      inputValues: upstreamInputValues,
      inputPresetSelections: request?.inputPresetSelections
        ?? sourceInstallation?.inputPresetSelections
        ?? marketplaceInputPresetDefaults(upstreamProduct).selections,
    };
  }

  function stageLinkedProductConfiguration(
    configuration: MarketplaceLinkedProductConfigurationDraft,
  ) {
    const sourceInstallation = configuration.sourceInstallation;
    const upstreamProduct = configuration.product;
    const upstreamRequest = marketplaceInstallRequest(
      upstreamProduct,
      configuration.projectId,
      configuration.projectName,
      configuration.inputValues,
      sourceInstallation,
      configuration.installationMode,
      undefined,
      configuration.target,
      sourceInstallation ? "upgrade" : "install",
      configuration.inputPresetSelections,
      sourceInstallation?.linkedProductReferences,
    );
    const nextBatchProductIds = new Set(installationBatchProductIds);
    const alreadyIncluded = nextBatchProductIds.has(upstreamProduct.productId);
    nextBatchProductIds.add(upstreamProduct.productId);
    setInstallationBatchRequests((current) => [
      upstreamRequest,
      ...current.filter((request) => request.productId !== upstreamProduct.productId),
    ]);
    setInstallationBatchProductIds(nextBatchProductIds);
    if (!alreadyIncluded) setInstallationBatchTotal((current) => current + 1);
    const nextReferences = linkedProductReferences.filter((reference) =>
      reference.upstreamProductId !== configuration.availability.upstreamProductId
      || reference.upstreamStoreId !== configuration.availability.upstreamStoreId
    );
    setLinkedProductReferences(nextReferences);
    if (installingProduct) {
      setInputValues((current) => marketplaceInputValuesWithLinkedReferences(
        installingProduct,
        current,
        nextBatchProductIds,
        linkedProductAvailability.flatMap((linked) =>
          linked.candidates.map((item) => item.installation)
        ),
        installProjectId,
        nextReferences,
      ));
    }
    setInstallPreflight(null);
    setInstallationBatchPreflight(null);
    setInstallationDependencyGraph(null);
    setLinkedProductConfiguration(null);
  }

  function configureIncludedLinkedProduct(
    availability: MarketplaceLinkedProductAvailability,
  ) {
    const request = installationBatchRequests.find((item) =>
      item.productId === availability.upstreamProductId
    );
    if (!request) {
      setNotice(i18n.t("marketplace.linkedIncludedRequestUnavailable"));
      return;
    }
    const candidate = request.sourceInstallationId
      ? availability.candidates.find((item) =>
          item.installation.installationId === request.sourceInstallationId
        )
      : undefined;
    const configuration = linkedProductConfigurationFor(
      availability,
      candidate,
      request,
    );
    if (!configuration) return;
    setLinkedProductConfiguration(configuration);
    setNotice(null);
  }

  function currentInstallationDraftRequest(): MarketplaceInstallRequest | null {
    if (!installingProduct) return null;
    const project = installationProjects.find((item) => item.projectId === installProjectId);
    if (!project) return null;
    const sourceInstallation = requestedSourceInstallationId
      ? installations.find((installation) => installation.installationId === requestedSourceInstallationId)
      : latestInstalledMarketplaceVersion(
          installingProduct.productId,
          project.projectId,
          installations,
        );
    return marketplaceInstallRequest(
      installingProduct,
      project.projectId,
      project.name,
      inputValues,
      sourceInstallation,
      installMode,
      undefined,
      installTarget,
      requestedInstallationOperation,
      inputPresetSelections,
      linkedProductReferences,
    );
  }

  async function saveCurrentInstallationDraft() {
    const currentRequest = currentInstallationDraftRequest();
    const project = installationProjects.find((item) => item.projectId === installProjectId);
    if (!installingProduct || !currentRequest || !project || linkedProductConfiguration) {
      setNotice(i18n.t("marketplace.installationDraftCannotSave"));
      return;
    }
    setInstallationDraftSaving(true);
    setNotice(null);
    try {
      const existingDraft = installationDrafts.find((draft) => draft.draftId === activeInstallationDraftId);
      const selectedProducts = [...installationQueue];
      for (const request of installationBatchRequests) {
        const product = products.find((candidate) =>
          candidate.productId === request.productId && candidate.version === request.version
        ) ?? productVersions.find((candidate) =>
          candidate.productId === request.productId && candidate.version === request.version
        )?.product;
        if (product) selectedProducts.push(product);
      }
      const body: MarketplaceInstallationDraftSaveRequest = marketplaceInstallationDraftSaveRequest({
        draft: existingDraft ?? null,
        idempotencyKey: installationIdempotencyKey,
        projectId: project.projectId,
        projectName: project.name,
        selectedProducts,
        currentProduct: installingProduct,
        queue: installationQueue,
        currentRequest,
        stagedRequests: installationBatchRequests,
      });
      const response = await apiPost<MarketplaceInstallationDraftResponse>(
        withProjectIdQuery("/api/marketplace/installation-drafts", project.projectId),
        body,
      );
      setInstallationDrafts((current) => [
        response.draft,
        ...current.filter((draft) => draft.draftId !== response.draft.draftId),
      ]);
      setActiveInstallationDraftId(response.draft.draftId);
      setActiveInstallationDraftUpdatedAt(response.draft.updatedAt);
      setNotice(i18n.t("marketplace.installationDraftSaved"));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : i18n.t("marketplace.installationDraftSaveFailed"));
    } finally {
      setInstallationDraftSaving(false);
    }
  }

  function resumeInstallationDraft(draft: MarketplaceInstallationDraft) {
    try {
      const state = marketplaceInstallationDraftResumeState(
        draft,
        products,
        productVersions,
        installationProjects,
      );
      setInstallProjectId(state.targetProject.projectId);
      setInstallingProduct(state.currentProduct);
      setInstallationQueue(state.queue);
      setInstallationBatchTotal(draft.productSelections.length);
      setInstallationBatchProductIds(state.batchProductIds);
      setInstallationBatchRequests(state.stagedRequests);
      setInstallationIdempotencyKey(draft.idempotencyKey);
      setRequestedInstallationOperation(state.currentRequest.operation);
      setRequestedSourceInstallationId(state.currentRequest.sourceInstallationId);
      setInstallMode(state.currentRequest.installationMode ?? state.currentProduct.installationMode ?? "production");
      setInstallTarget(state.currentRequest.target ?? {});
      setInputValues(state.currentRequest.inputValues ?? {});
      setInputPresetSelections(state.currentRequest.inputPresetSelections ?? {});
      setLinkedProductReferences(state.currentRequest.linkedProductReferences ?? []);
      setLinkedProductConfiguration(null);
      setInstallPreflight(null);
      setInstallationBatchPreflight(null);
      setInstallationDependencyGraph(null);
      setActiveInstallationDraftId(draft.draftId);
      setActiveInstallationDraftUpdatedAt(draft.updatedAt);
      setNotice(i18n.t("marketplace.installationDraftResumed"));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : i18n.t("marketplace.installationDraftResumeFailed"));
    }
  }

  async function archiveInstallationDraft(draft: MarketplaceInstallationDraft) {
    try {
      await apiPost<MarketplaceInstallationDraftResponse>(
        withProjectIdQuery(
          `/api/marketplace/installation-drafts/${encodeURIComponent(draft.draftId)}/archive`,
          draft.projectId,
        ),
        {},
      );
      setInstallationDrafts((current) => current.filter((item) => item.draftId !== draft.draftId));
      setNotice(i18n.t("marketplace.installationDraftArchived"));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : i18n.t("marketplace.installationDraftArchiveFailed"));
    }
  }

  async function archiveActiveInstallationDraft() {
    const draft = installationDrafts.find((item) => item.draftId === activeInstallationDraftId);
    if (!draft) return;
    await archiveInstallationDraft({
      ...draft,
      updatedAt: activeInstallationDraftUpdatedAt ?? draft.updatedAt,
    });
    setActiveInstallationDraftId(null);
    setActiveInstallationDraftUpdatedAt(null);
  }

  function editMarketplaceInstallation(installation: MarketplaceInstallation) {
    const baseProduct = products.find(
      (product) => product.productId === installation.productId,
    );
    if (!baseProduct) {
      setNotice(i18n.t("marketplace.editInstallationProductUnavailable"));
      return;
    }
    const versionProduct =
      productVersions.find(
        (version) =>
          version.productId === installation.productId &&
          version.version === installation.version,
      )?.product ??
      (baseProduct.version === installation.version ? baseProduct : undefined);
    const targetProject = installationProjects.find(
      (project) => project.projectId === installation.projectId,
    );
    if (!versionProduct || !targetProject) {
      setNotice(i18n.t("marketplace.editInstallationProductUnavailable"));
      return;
    }
    setInstallProjectId(targetProject.projectId);
    setInstallTarget(installation.target ?? {});
    setInstallMode(
      installation.installationMode ??
        versionProduct.installationMode ??
        "production",
    );
    setInputValues(
      marketplaceInputValuesForTargetProject(
        versionProduct,
        { ...installation.inputValues },
        targetProject,
      ),
    );
    setInputPresetSelections(installation.inputPresetSelections ?? {});
    setInstallPreflight(null);
    setInstallationBatchPreflight(null);
    setInstallationDependencyGraph(null);
    setInstallationQueue([versionProduct]);
    setInstallationBatchProductIds(new Set([versionProduct.productId]));
    setInstallationBatchRequests([]);
    setLinkedProductReferences(installation.linkedProductReferences ?? []);
    setLinkedProductConfiguration(null);
    setActiveInstallationDraftId(null);
    setActiveInstallationDraftUpdatedAt(null);
    setInstallationIdempotencyKey(marketplaceInstallationAttemptId());
    setInstallationBatchTotal(1);
    setRequestedInstallationOperation("edit");
    setRequestedSourceInstallationId(installation.installationId);
    setInstallingProduct(versionProduct);
  }

  useEffect(() => {
    if (
      !routeIntent ||
      !catalog ||
      handledRouteIntentRef.current === routeIntent.productId
    )
      return;
    const product = products.find(
      (candidate) => candidate.productId === routeIntent.productId,
    );
    if (!product) {
      handledRouteIntentRef.current = routeIntent.productId;
      setProductQuery(routeIntent.productId);
      setNotice(
        `Marketplace product ${routeIntent.productId} is not available in the current catalog.`,
      );
      return;
    }
    if (routeIntent.action === "install" && !installationProjects.length)
      return;
    handledRouteIntentRef.current = routeIntent.productId;
    selectProduct(product);
    if (routeIntent.action === "install") openInstallationProducts([product]);
  }, [catalog, installationProjects, products, routeIntent]);

  async function generatePlaceholderInputs(
    inputIds: string[],
    folderId: string,
  ) {
    if (!installingProduct || !installProjectId || !installationIdempotencyKey)
      return;
    setPlaceholderGenerating(true);
    setNotice(null);
    try {
      const response = await apiPost<MarketplacePlaceholderInputsResponse>(
        withProjectIdQuery(
          "/api/marketplace/installations/placeholders",
          installProjectId,
        ),
        {
          idempotencyKey: `${installationIdempotencyKey}:placeholders:${folderId}`,
          productId: installingProduct.productId,
          version: installingProduct.version,
          projectId: installProjectId,
          folderId,
          inputIds,
        },
      );
      setInputValues((current) => ({
        ...current,
        ...Object.fromEntries(
          response.inputs.map((input) => [input.inputId, input.resourceId]),
        ),
      }));
      setInstallPreflight(null);
      const resources = await loadInstallProjectResources(installProjectId);
      setInstallTargetResources(resources);
      setInstallTargetFolders(
        resources.filter((resource) => resource.kind === "folder"),
      );
      setNotice(
        i18n.t("marketplace.placeholderGenerationComplete", {
          count: response.inputs.length,
        }),
      );
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : i18n.t("marketplace.placeholderGenerationFailed"),
      );
    } finally {
      setPlaceholderGenerating(false);
    }
  }

  async function handleInstall(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!installingProduct) return;
    if (linkedProductConfiguration) {
      setNotice(i18n.t("marketplace.linkedApplyConfigurationFirst"));
      return;
    }
    const installProject = installationProjects.find(
      (project) => project.projectId === installProjectId,
    );
    if (!installProject) {
      setNotice(projectRequiredMessage);
      return;
    }
    setInstalling(true);
    setNotice(null);
    try {
      const sourceInstallation = requestedSourceInstallationId
        ? installations.find((installation) => installation.installationId === requestedSourceInstallationId)
        : latestInstalledMarketplaceVersion(
            installingProduct.productId,
            installProject.projectId,
            installations,
          );
      const usesInstallationBatch = installationBatchTotal > 1
        || linkedProductReferences.length > 0;
      const installRequest = marketplaceInstallRequest(
        installingProduct,
        installProject.projectId,
        installProject.name,
        inputValues,
        sourceInstallation,
        installMode,
        usesInstallationBatch ? undefined : installationIdempotencyKey,
        installTarget,
        requestedInstallationOperation,
        inputPresetSelections,
        linkedProductReferences,
      );
      const preflightReady = marketplaceInstallationDraftPreflightReady(
        usesInstallationBatch,
        installPreflight,
        installationBatchPreflight,
      );
      if (!preflightReady) {
        let preflight: MarketplaceInstallationPreflightResponse | null;
        if (usesInstallationBatch) {
          const batchItems = [...installationBatchRequests, installRequest];
          const primaryProjectId = marketplaceInstallationBatchTargets(batchItems).projectId
            || installProject.projectId;
          const primaryProject = installationProjects.find(
            (project) => project.projectId === primaryProjectId,
          ) ?? installProject;
          const batchPreflight =
            await apiPost<MarketplaceInstallationBatchPreflightResponse>(
              withProjectIdQuery(
                "/api/marketplace/installation-batches/preflight",
                primaryProject.projectId,
              ),
              {
                idempotencyKey: installationIdempotencyKey,
                projectId: primaryProject.projectId,
                projectName: primaryProject.name,
                items: batchItems,
              },
            );
          setInstallationDependencyGraph(
            batchPreflight.dependencyGraph ?? null,
          );
          setInstallationBatchPreflight(batchPreflight);
          preflight =
            batchPreflight.items.find(
              (item) => item.productId === installingProduct.productId,
            ) ?? null;
        } else {
          setInstallationBatchPreflight(null);
          setInstallationDependencyGraph(null);
          preflight = await apiPost<MarketplaceInstallationPreflightResponse>(
            withProjectIdQuery(
              "/api/marketplace/installations/preflight",
              installProject.projectId,
            ),
            installRequest,
          );
        }
        setInstallPreflight(preflight);
        return;
      }
      const remainingProducts = marketplaceRemainingInstallationQueue(
        installationQueue,
        installingProduct.productId,
      );
      if (usesInstallationBatch) {
        const batchRequests = [...installationBatchRequests, installRequest];
        if (remainingProducts.length) {
          const nextProduct = remainingProducts[0]!;
          setInstallationBatchRequests(batchRequests);
          setInstallationQueue(remainingProducts);
          setInstallingProduct(nextProduct);
          setInstallMode(
            latestInstalledMarketplaceVersion(
              nextProduct.productId,
              installProject.projectId,
              installations,
            )?.installationMode ??
              nextProduct.installationMode ??
              "production",
          );
          const nextSourceInstallation = latestInstalledMarketplaceVersion(
            nextProduct.productId,
            installProject.projectId,
            installations,
          );
          setRequestedInstallationOperation(undefined);
          setRequestedSourceInstallationId(nextSourceInstallation?.installationId);
          setInstallTarget(
            nextSourceInstallation?.target ?? {
              ontologyId: `ri.ontology.main.ontology.${installProject.projectId}`,
              preserveSourceOntologyApiNames: true,
            },
          );
          setInputValues(inputValuesForProduct(nextProduct, installProject));
          setInputPresetSelections(
            nextSourceInstallation?.inputPresetSelections
              ?? marketplaceInputPresetDefaults(nextProduct).selections,
          );
          setInstallPreflight(null);
          setInstallationBatchPreflight(null);
          setInstallationDependencyGraph(null);
          setLinkedProductReferences([]);
          setLinkedProductConfiguration(null);
          return;
        }
        const primaryProjectId = marketplaceInstallationBatchTargets(batchRequests).projectId
          || installProject.projectId;
        const primaryProject = installationProjects.find(
          (candidate) => candidate.projectId === primaryProjectId,
        );
        if (!primaryProject) {
          throw new Error(
            `Marketplace installation target project '${primaryProjectId}' is unavailable.`,
          );
        }
        const result = await apiPost<MarketplaceInstallationBatchResponse>(
          withProjectIdQuery(
            "/api/marketplace/installation-batches",
            primaryProject.projectId,
          ),
          {
            idempotencyKey: installationIdempotencyKey,
            projectId: primaryProject.projectId,
            projectName: primaryProject.name,
            items: batchRequests,
          },
        );
        setCatalog((current) =>
          current
            ? {
                ...current,
                installations: marketplaceInstallationsWithBatchResponse(
                  current.installations,
                  result,
                ),
              }
            : current,
        );
        setInstallationStorage(result.storage ?? null);
        await Promise.resolve(onInstalled()).catch(() => undefined);
        setInstallingProduct(null);
        setInputPresetSelections({});
        setInstallationQueue([]);
        setInstallationBatchRequests([]);
        setLinkedProductReferences([]);
        setLinkedProductConfiguration(null);
        setInstallationIdempotencyKey("");
        setRequestedInstallationOperation(undefined);
        setRequestedSourceInstallationId(undefined);
        setInstallationBatchProductIds(new Set());
        setInstallationBatchTotal(0);
        setInstallPreflight(null);
        setInstallationBatchPreflight(null);
        setInstallationDependencyGraph(null);
        setLinkedProductConfiguration(null);
        setSelectionMode(false);
        setSelectedProductIds(new Set());
        await archiveActiveInstallationDraft();
        const installedResults = result.batch.installations;
        const lastInstallation = installedResults.at(-1);
        if (lastInstallation) {
          setActiveProductId(lastInstallation.productId);
          setActiveInstallationId(lastInstallation.installationId);
          setShowInstallations(true);
          onSelect({
            type: "marketplaceInstallation",
            id: lastInstallation.installationId,
            payload: lastInstallation,
          });
          await Promise.resolve(onOpenInstallation(lastInstallation)).catch(
            () => undefined,
          );
        }
        setNotice(
          result.batch.status === "failed"
            ? (result.batch.failureReason ?? i18n.t("marketplace.installFailed"))
            : i18n.t("marketplace.installBatchComplete", {
                count: installedResults.length,
              }),
        );
        await loadMarketplace();
        return;
      }
      const result = await apiPost<MarketplaceInstallationResponse>(
        withProjectIdQuery(
          "/api/marketplace/installations",
          installProject.projectId,
        ),
        installRequest,
      );
      setCatalog((current) =>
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
      setInstallationStorage(result.storage ?? null);
      await Promise.resolve(onInstalled()).catch(() => undefined);
      if (remainingProducts.length) {
        const nextProduct = remainingProducts[0]!;
        const nextSourceInstallation = latestInstalledMarketplaceVersion(
          nextProduct.productId,
          installProject.projectId,
          installations,
        );
        setInstallationQueue(remainingProducts);
        setInstallingProduct(nextProduct);
        setInstallMode(
          nextSourceInstallation?.installationMode ??
            nextProduct.installationMode ??
            "production",
        );
        setRequestedInstallationOperation(undefined);
        setRequestedSourceInstallationId(nextSourceInstallation?.installationId);
        setInstallTarget(
          nextSourceInstallation?.target ?? {
            ontologyId: `ri.ontology.main.ontology.${installProject.projectId}`,
            preserveSourceOntologyApiNames: true,
          },
        );
        setInputValues(inputValuesForProduct(nextProduct, installProject));
        setInputPresetSelections(
          nextSourceInstallation?.inputPresetSelections
            ?? marketplaceInputPresetDefaults(nextProduct).selections,
        );
        setInstallPreflight(null);
        setInstallationBatchPreflight(null);
        setInstallationDependencyGraph(null);
        setNotice(
          i18n.t("marketplace.installComplete", {
            name: result.installation.productName,
          }),
        );
        return;
      }
      setInstallingProduct(null);
      setInputPresetSelections({});
      setInstallationQueue([]);
      setInstallationIdempotencyKey("");
      setRequestedInstallationOperation(undefined);
      setRequestedSourceInstallationId(undefined);
      setInstallationBatchProductIds(new Set());
      setInstallationBatchTotal(0);
      setInstallPreflight(null);
      setInstallationBatchPreflight(null);
      setInstallationDependencyGraph(null);
      setLinkedProductConfiguration(null);
      setSelectionMode(false);
      setSelectedProductIds(new Set());
      await archiveActiveInstallationDraft();
      setActiveProductId(installingProduct.productId);
      setActiveInstallationId(result.installation.installationId);
      setShowInstallations(true);
      setNotice(
        i18n.t("marketplace.installComplete", {
          name: result.installation.productName,
        }),
      );
      onSelect({
        type: "marketplaceInstallation",
        id: result.installation.installationId,
        payload: result.installation,
      });
      await Promise.resolve(onOpenInstallation(result.installation)).catch(
        () => undefined,
      );
      await loadMarketplace();
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : i18n.t("marketplace.installFailed"),
      );
    } finally {
      setInstalling(false);
    }
  }

  return {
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
  };
}
