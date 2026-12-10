import type { MessageKey } from "../../../i18n";
import type {
  MarketplaceCatalogResponse,
  MarketplaceInstallation,
  MarketplaceLinkedProductInstallationReference,
  MarketplaceInstallationBatchResponse,
  MarketplaceInstallationBatchPreflightResponse,
  MarketplaceInstallationPreflightResponse,
  MarketplaceInstallationResponse,
  MarketplaceInstallationOperation,
  MarketplaceInstallRequest,
  MarketplaceInputPresetSelection,
  MarketplaceProduct,
  MarketplaceProductInstallationMode,
  MarketplaceProductVersion,
  MarketplaceResourceKind,
  MarketplaceStore,
  PlatformProjectRecord,
  PlatformProjectResourceRecord,
} from "../../../shared/types";

export type MarketplaceContentKey =
  | "ontologyObjects"
  | "actionTypes"
  | "toolboxes"
  | "scenarios"
  | "codeTemplates"
  | "dataSources"
  | "media"
  | "documents"
  | "developerApplications";

export type ProductInstallState =
  "available" | "installed" | "update_available" | "failed";

export type ProductDetailTab =
  | "versions"
  | "overview"
  | "changelogs"
  | "content"
  | "inputs"
  | "installations"
  | "linkedProducts";

export const contentOrder: Array<{
  key: MarketplaceContentKey;
  icon: string;
  labelKey: MessageKey;
}> = [
  {
    key: "ontologyObjects",
    icon: "cube",
    labelKey: "marketplace.contentOntology",
  },
  {
    key: "actionTypes",
    icon: "endorsed",
    labelKey: "marketplace.contentActions",
  },
  { key: "toolboxes", icon: "box", labelKey: "marketplace.contentToolboxes" },
  { key: "scenarios", icon: "flows", labelKey: "marketplace.contentScenarios" },
  { key: "codeTemplates", icon: "code", labelKey: "marketplace.contentCode" },
  {
    key: "dataSources",
    icon: "database",
    labelKey: "marketplace.contentSources",
  },
  { key: "media", icon: "media", labelKey: "marketplace.contentMedia" },
  {
    key: "documents",
    icon: "document",
    labelKey: "marketplace.contentDocuments",
  },
  {
    key: "developerApplications",
    icon: "application",
    labelKey: "marketplace.builder.developerApplications",
  },
];

const contentResourceKinds: Record<
  MarketplaceContentKey,
  MarketplaceResourceKind[]
> = {
  ontologyObjects: ["ontology_object_type"],
  actionTypes: ["action_type"],
  toolboxes: ["toolbox"],
  scenarios: ["scenario"],
  codeTemplates: ["code_template"],
  dataSources: ["data_source"],
  media: ["media"],
  documents: ["document"],
  developerApplications: ["developer_application"],
};

export const productStatusOptions: Array<{
  value: "all" | ProductInstallState;
  labelKey: MessageKey;
}> = [
  { value: "all", labelKey: "marketplace.filterAllStatuses" },
  { value: "available", labelKey: "marketplace.statusAvailable" },
  { value: "installed", labelKey: "marketplace.statusInstalled" },
  { value: "update_available", labelKey: "marketplace.statusUpdateAvailable" },
  { value: "failed", labelKey: "marketplace.statusFailedInstall" },
];

export function marketplaceInstallationStatusIntent(
  status: MarketplaceInstallation["status"],
): "success" | "warning" | "danger" {
  if (status === "installed") return "success";
  if (status === "failed") return "danger";
  return "warning";
}

export function marketplaceInstallationStatusLabelKey(
  status: MarketplaceInstallation["status"],
): MessageKey {
  if (status === "installed") return "marketplace.statusInstalled";
  if (status === "superseded") return "marketplace.statusSuperseded";
  if (status === "failed") return "marketplace.statusFailedInstall";
  if (status === "uninstalling") return "marketplace.statusUninstalling";
  if (status === "uninstalled") return "marketplace.statusUninstalled";
  return "marketplace.installing";
}

export const productDetailTabs: Array<{
  value: ProductDetailTab;
  labelKey: MessageKey;
}> = [
  { value: "versions", labelKey: "marketplace.detailTabVersions" },
  { value: "overview", labelKey: "marketplace.detailTabOverview" },
  { value: "changelogs", labelKey: "marketplace.detailTabChangelogs" },
  { value: "content", labelKey: "marketplace.detailTabContent" },
  { value: "inputs", labelKey: "marketplace.detailTabInputs" },
  { value: "installations", labelKey: "marketplace.detailTabInstallations" },
  { value: "linkedProducts", labelKey: "marketplace.detailTabLinkedProducts" },
];

export function formatMarketplaceDate(value: string, locale: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(locale, { dateStyle: "medium" });
}

export function generatedDraftCount(product: MarketplaceProduct): number {
  const materializedResourceCount = product.resourceManifest?.resources.filter(
    (resource) => resource.strategy === "foundry_config_draft",
  ).length;
  return (
    (materializedResourceCount ??
      product.content.ontologyObjects.length +
        product.content.actionTypes.length) + 1
  );
}

export function marketplaceProductOutputCount(
  product: MarketplaceProduct,
): number {
  if (product.resourceManifest)
    return product.resourceManifest.resources.length;
  return contentOrder.reduce(
    (count, item) => count + marketplaceProductContentCount(product, item.key),
    0,
  );
}

export function marketplaceProductContentCount(
  product: MarketplaceProduct,
  key: MarketplaceContentKey,
): number {
  if (product.resourceManifest) {
    const kinds = new Set(contentResourceKinds[key]);
    return product.resourceManifest.resources.filter((resource) =>
      kinds.has(resource.kind),
    ).length;
  }
  if (key === "media") {
    return new Set([
      ...(product.content.media ?? []),
      ...(product.content.mediaPackages ?? []).map(
        (packaged) => packaged.mediaId,
      ),
    ]).size;
  }
  if (key === "documents") {
    return new Set([
      ...(product.content.documents ?? []),
      ...(product.content.documentPackages ?? []).map(
        (packaged) => packaged.documentId,
      ),
    ]).size;
  }
  if (key === "developerApplications") {
    return product.content.developerApplicationPackages?.length ?? 0;
  }
  return product.content[key].length;
}

export function marketplaceProductContentResources(
  product: MarketplaceProduct,
  key: MarketplaceContentKey,
): unknown[] {
  if (key === "media") {
    return [
      ...(product.content.mediaPackages ?? []),
      ...(product.content.media ?? []),
    ];
  }
  if (key === "documents") {
    return [
      ...(product.content.documentPackages ?? []),
      ...(product.content.documents ?? []),
    ];
  }
  if (key === "developerApplications") {
    return product.content.developerApplicationPackages ?? [];
  }
  return product.content[key] ?? [];
}

export function featuredMarketplaceProducts(
  products: MarketplaceProduct[],
  installations: MarketplaceInstallation[],
  limit = 3,
  featuredProductIds: string[] = [],
): MarketplaceProduct[] {
  if (featuredProductIds.length) {
    const productsById = new Map(products.map((product) => [product.productId, product]));
    return featuredProductIds
      .map((productId) => productsById.get(productId))
      .filter((product): product is MarketplaceProduct => Boolean(product))
      .slice(0, limit);
  }
  return [...products]
    .sort((left, right) => {
      const leftState = productInstallState(left, installations);
      const rightState = productInstallState(right, installations);
      const stateRank = (state: ProductInstallState) => {
        if (state === "update_available") return 0;
        if (state === "available") return 1;
        if (state === "failed") return 2;
        return 3;
      };
      const stateDifference = stateRank(leftState) - stateRank(rightState);
      if (stateDifference !== 0) return stateDifference;
      return (
        new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime()
      );
    })
    .slice(0, limit);
}

export function toggleMarketplaceProductSelection(
  selectedProductIds: Set<string>,
  productId: string,
): Set<string> {
  const next = new Set(selectedProductIds);
  if (next.has(productId)) next.delete(productId);
  else next.add(productId);
  return next;
}

export function marketplaceInstallationSelectionStoreId(
  selectedProductIds: Set<string>,
  products: MarketplaceProduct[],
): string | undefined {
  return products.find((product) => selectedProductIds.has(product.productId))?.storeId;
}

export function marketplaceProductCanJoinInstallationSelection(
  selectedProductIds: Set<string>,
  product: MarketplaceProduct,
  products: MarketplaceProduct[],
): boolean {
  if (selectedProductIds.has(product.productId)) return true;
  const storeId = marketplaceInstallationSelectionStoreId(selectedProductIds, products);
  return !storeId || storeId === product.storeId;
}

export function marketplaceInstallationSupportsProjectLock(
  installationMode: MarketplaceProductInstallationMode | undefined,
): boolean {
  return installationMode === "production" || installationMode === "singleton";
}

export function marketplaceInputValuesForTargetProject(
  product: MarketplaceProduct,
  currentValues: Record<string, string>,
  project: PlatformProjectRecord,
): Record<string, string> {
  const projectInputValues = Object.fromEntries(
    product.inputs
      .filter((input) => input.type === "project")
      .map((input) => [input.id, project.name]),
  );
  return {
    ...currentValues,
    ...projectInputValues,
    targetProject: project.name,
  };
}

export function marketplaceLinkedInputValues(
  product: MarketplaceProduct,
  batchProductIds: Set<string>,
  installations: MarketplaceInstallation[],
  projectId: string,
  linkedProductReferences: MarketplaceLinkedProductInstallationReference[] = [],
): Record<string, string> {
  return Object.fromEntries(
    (product.linkedProducts ?? []).flatMap((linked) => {
      const reference = linkedProductReferences.find((candidate) =>
        candidate.upstreamProductId === linked.upstreamProductId
        && candidate.upstreamStoreId === linked.upstreamStoreId
      );
      const installed = installations.some(
        (installation) =>
          installation.status === "installed" &&
          installation.productId === linked.upstreamProductId &&
          (reference
            ? installation.installationId === reference.installationId
              && installation.projectId === reference.projectId
            : installation.projectId === projectId
              && (!linked.sourceInstallationId
                || installation.installationId === linked.sourceInstallationId)),
      );
      const selectedInBatch =
        !reference &&
        linked.source !== "installation" &&
        batchProductIds.has(linked.upstreamProductId);
      if (!selectedInBatch && !installed) {
        return [];
      }
      return [
        ...linked.mappings.map(
          (mapping) => [mapping.inputId, mapping.upstreamObjectTypeId] as const,
        ),
        ...(linked.resourceMappings ?? []).map(
          (mapping) => [mapping.inputId, mapping.upstreamResourceKey] as const,
        ),
      ];
    }),
  );
}

export function marketplaceInputValuesWithLinkedReferences(
  product: MarketplaceProduct,
  currentValues: Record<string, string>,
  batchProductIds: Set<string>,
  installations: MarketplaceInstallation[],
  projectId: string,
  linkedProductReferences: MarketplaceLinkedProductInstallationReference[],
): Record<string, string> {
  const next = { ...currentValues };
  for (const link of product.linkedProducts ?? []) {
    if (batchProductIds.has(link.upstreamProductId)) continue;
    const referenced = linkedProductReferences.some((reference) =>
      reference.upstreamProductId === link.upstreamProductId
      && reference.upstreamStoreId === link.upstreamStoreId
    );
    if (referenced) continue;
    for (const mapping of link.mappings) {
      if (next[mapping.inputId] === mapping.upstreamObjectTypeId) next[mapping.inputId] = "";
    }
    for (const mapping of link.resourceMappings ?? []) {
      if (next[mapping.inputId] === mapping.upstreamResourceKey) next[mapping.inputId] = "";
    }
  }
  return {
    ...next,
    ...marketplaceLinkedInputValues(
      product,
      batchProductIds,
      installations,
      projectId,
      linkedProductReferences,
    ),
  };
}

export function marketplaceDatasetInputSchema(
  product: MarketplaceProduct,
  inputId: string,
): Array<{ key: string; label: string; type: string }> {
  const schemas = (product.content.pipelinePackages ?? []).flatMap((packaged) =>
    (packaged.datasetInputs ?? [])
      .filter((input) => input.inputId === inputId)
      .map((input) =>
        input.columns.map((column) => ({
          key: column.key,
          label: column.label || column.key,
          type: column.type,
        })),
      ),
  );
  if (!schemas.length) return [];
  return schemas[0]!;
}

export function marketplaceAutoSelectDatasetInputs(
  product: MarketplaceProduct,
  resources: PlatformProjectResourceRecord[],
  folderId: string,
): {
  values: Record<string, string>;
  matchedInputIds: string[];
  ambiguousInputIds: string[];
  missingInputIds: string[];
} {
  const datasets = resources.filter(
    (resource) =>
      resource.status === "active" &&
      resource.resourceType === "dataset" &&
      resource.metadata?.parentFolderId === folderId,
  );
  const values: Record<string, string> = {};
  const matchedInputIds: string[] = [];
  const ambiguousInputIds: string[] = [];
  const missingInputIds: string[] = [];
  for (const input of product.inputs.filter(
    (candidate) => candidate.type === "project_dataset",
  )) {
    const schema = marketplaceDatasetInputSchema(product, input.id);
    const compatible = datasets.filter((resource) =>
      marketplaceDatasetResourceMatchesSchema(resource, schema),
    );
    const expectedNames = new Set([
      normalizedMarketplaceDatasetName(input.id),
      normalizedMarketplaceDatasetName(input.label),
      normalizedMarketplaceDatasetName(`${input.label} dataset`),
    ]);
    const exact = compatible.filter((resource) =>
      expectedNames.has(normalizedMarketplaceDatasetName(resource.name)),
    );
    const selected =
      exact.length === 1
        ? exact[0]
        : exact.length === 0 && compatible.length === 1
          ? compatible[0]
          : undefined;
    if (selected) {
      values[input.id] = selected.resourceId;
      matchedInputIds.push(input.id);
    } else if (exact.length > 1 || compatible.length > 1) {
      ambiguousInputIds.push(input.id);
    } else {
      missingInputIds.push(input.id);
    }
  }
  return { values, matchedInputIds, ambiguousInputIds, missingInputIds };
}

export function marketplaceDatasetInputCandidates(
  product: MarketplaceProduct,
  resources: PlatformProjectResourceRecord[],
  inputId: string,
): PlatformProjectResourceRecord[] {
  const schema = marketplaceDatasetInputSchema(product, inputId);
  return resources.filter(
    (resource) =>
      resource.status === "active" &&
      resource.resourceType === "dataset" &&
      marketplaceDatasetResourceMatchesSchema(resource, schema),
  );
}

export function marketplaceInputDownstreamResources(
  product: MarketplaceProduct,
  inputId: string,
): Array<{ resourceKey: string; label: string; kind: string }> {
  const input = product.inputs.find((candidate) => candidate.id === inputId);
  const explicitKeys = input?.downstreamResourceKeys ?? [];
  const pipelineKeys = (product.content.pipelinePackages ?? []).flatMap(
    (packaged) =>
      (packaged.datasetInputs ?? []).some(
        (datasetInput) => datasetInput.inputId === inputId,
      )
        ? [`data_pipeline:${packaged.pipelineId}`]
        : [],
  );
  const ontologyKeys =
    input?.dataSourceDependency?.objectMappings.map(
      (mapping) => `ontology_object_type:${mapping.objectTypeId}`,
    ) ?? [];
  const keys = [
    ...new Set([...explicitKeys, ...pipelineKeys, ...ontologyKeys]),
  ];
  const manifestResources = new Map(
    (product.resourceManifest?.resources ?? []).map((resource) => [
      `${resource.kind}:${resource.resourceId}`,
      resource,
    ]),
  );
  return keys.map((resourceKey) => {
    const resource = manifestResources.get(resourceKey);
    const separator = resourceKey.indexOf(":");
    return {
      resourceKey,
      label:
        resource?.label ||
        (separator >= 0 ? resourceKey.slice(separator + 1) : resourceKey),
      kind:
        resource?.kind ||
        (separator >= 0 ? resourceKey.slice(0, separator) : "resource"),
    };
  });
}

function marketplaceDatasetResourceMatchesSchema(
  resource: PlatformProjectResourceRecord,
  required: Array<{ key: string; type: string }>,
): boolean {
  if (!required.length) return false;
  const rawColumns = Array.isArray(resource.metadata?.columns)
    ? resource.metadata.columns
    : [];
  const columns = new Map(
    rawColumns.flatMap((value) => {
      if (!value || typeof value !== "object" || Array.isArray(value))
        return [];
      const column = value as Record<string, unknown>;
      const key =
        typeof column.key === "string"
          ? column.key
          : typeof column.id === "string"
            ? column.id
            : typeof column.name === "string"
              ? column.name
              : "";
      const type =
        typeof column.type === "string"
          ? column.type
          : typeof column.dataType === "string"
            ? column.dataType
            : "";
      return key ? [[key, type] as const] : [];
    }),
  );
  return required.every((column) => columns.get(column.key) === column.type);
}

function normalizedMarketplaceDatasetName(value: string): string {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]+/gu, "");
}

export function marketplaceProductsInDependencyOrder(
  products: MarketplaceProduct[],
): MarketplaceProduct[] {
  const byId = new Map(products.map((product) => [product.productId, product]));
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const ordered: MarketplaceProduct[] = [];
  const visit = (product: MarketplaceProduct) => {
    if (visited.has(product.productId)) return;
    if (visiting.has(product.productId)) return;
    visiting.add(product.productId);
    for (const linked of product.linkedProducts ?? []) {
      const upstream = byId.get(linked.upstreamProductId);
      if (upstream) visit(upstream);
    }
    visiting.delete(product.productId);
    visited.add(product.productId);
    ordered.push(product);
  };
  for (const product of products) visit(product);
  return ordered;
}

export function marketplaceRemainingInstallationQueue(
  queue: MarketplaceProduct[],
  completedProductId: string,
): MarketplaceProduct[] {
  const completedIndex = queue.findIndex(
    (product) => product.productId === completedProductId,
  );
  if (completedIndex < 0) return queue;
  return [
    ...queue.slice(0, completedIndex),
    ...queue.slice(completedIndex + 1),
  ];
}

export function marketplaceInstallationBatchTargets(
  requests: MarketplaceInstallRequest[],
): { projectId: string; projectIds: string[] } {
  const projectIds = [...new Set(requests.map((request) => request.projectId?.trim() ?? "").filter(Boolean))];
  return { projectId: projectIds[0] ?? "", projectIds };
}

export function marketplaceInstallationPosition(
  total: number,
  remaining: number,
): number {
  if (total <= 0) return 1;
  return Math.min(total, Math.max(1, total - remaining + 1));
}

export function marketplaceInstallationJobLabelKey(
  phase: NonNullable<MarketplaceInstallation["job"]>["phase"],
): MessageKey {
  if (phase === "creating_outputs") return "marketplace.jobCreatingOutputs";
  if (phase === "awaiting_review") return "marketplace.jobAwaitingReview";
  if (phase === "completed") return "marketplace.jobCompleted";
  return "marketplace.jobFailed";
}

export function marketplaceUninstallStatusLabelKey(
  status: NonNullable<MarketplaceInstallation["uninstall"]>["status"],
): MessageKey {
  if (status === "awaiting_authorization")
    return "marketplace.uninstallAwaitingAuthorization";
  if (status === "creating_cleanup_drafts")
    return "marketplace.uninstallCreatingCleanup";
  if (status === "awaiting_cleanup_review")
    return "marketplace.uninstallAwaitingCleanupReview";
  if (status === "completed") return "marketplace.uninstallCompleted";
  return "marketplace.uninstallFailed";
}

export function marketplaceContentLabels(
  product: MarketplaceProduct,
  key: MarketplaceContentKey,
): string[] {
  if (product.resourceManifest) {
    const kinds = new Set(contentResourceKinds[key]);
    return product.resourceManifest.resources
      .filter((resource) => kinds.has(resource.kind))
      .map((resource) => resource.label || resource.resourceId);
  }
  if (key === "ontologyObjects") {
    return product.content.ontologyObjects.map((packaged) =>
      typeof packaged.definition.label === "string"
        ? packaged.definition.label
        : packaged.definition.label.default,
    );
  }
  if (key === "actionTypes") {
    return product.content.actionTypes.map(
      (packaged) => packaged.definition.title,
    );
  }
  if (key === "media") {
    return [
      ...(product.content.mediaPackages ?? []).map((packaged) => packaged.name),
      ...(product.content.media ?? []),
    ];
  }
  if (key === "documents") {
    return [
      ...(product.content.documentPackages ?? []).map(
        (packaged) => packaged.name,
      ),
      ...(product.content.documents ?? []),
    ];
  }
  if (key === "developerApplications") {
    return (product.content.developerApplicationPackages ?? []).map(
      (packaged) => packaged.package.application.displayName,
    );
  }
  return [...product.content[key]];
}

export function marketplaceVersionsForProduct(
  productId: string,
  versions: MarketplaceProductVersion[],
): MarketplaceProductVersion[] {
  return versions
    .filter((version) => version.productId === productId)
    .sort(
      (left, right) =>
        right.publishedAt.localeCompare(left.publishedAt) ||
        compareVersion(right.version, left.version),
    );
}

export function marketplaceProductForVersion(
  product: MarketplaceProduct,
  versions: MarketplaceProductVersion[],
  selectedVersion: string | null,
): MarketplaceProduct {
  if (!selectedVersion) return product;
  return (
    versions.find(
      (version) =>
        version.productId === product.productId &&
        version.version === selectedVersion,
    )?.product ?? product
  );
}

export function marketplaceReleaseChannelAccepts(
  trackedChannel: string,
  candidateChannel: string,
): boolean {
  const aliases = new Map([
    ["development", "release"],
    ["beta", "pre-stable"],
    ["test", "pre-stable"],
  ]);
  const stability = new Map([
    ["release", 0],
    ["pre-stable", 1],
    ["stable", 2],
  ]);
  const tracked = aliases.get(trackedChannel.trim().toLowerCase())
    ?? trackedChannel.trim().toLowerCase();
  const candidate = aliases.get(candidateChannel.trim().toLowerCase())
    ?? candidateChannel.trim().toLowerCase();
  const trackedRank = stability.get(tracked);
  const candidateRank = stability.get(candidate);
  return trackedRank === undefined || candidateRank === undefined
    ? trackedChannel.trim() === candidateChannel.trim()
    : candidateRank >= trackedRank;
}

export function marketplaceInstallationLineageDistance(
  installations: MarketplaceInstallation[],
  ancestorInstallationId: string,
  descendantInstallationId: string,
): number | undefined {
  let currentId = ancestorInstallationId;
  const visited = new Set<string>();
  let distance = 0;
  while (!visited.has(currentId)) {
    if (currentId === descendantInstallationId) return distance;
    visited.add(currentId);
    const current = installations.find((installation) =>
      installation.installationId === currentId
    );
    if (!current?.supersededByInstallationId) return undefined;
    currentId = current.supersededByInstallationId;
    distance += 1;
  }
  return undefined;
}

export function findMarketplaceStore(
  stores: MarketplaceStore[],
  product: MarketplaceProduct | null,
): MarketplaceStore | undefined {
  return product
    ? stores.find((store) => store.storeId === product.storeId)
    : undefined;
}

export function latestInstallationForProduct(
  product: MarketplaceProduct,
  installations: MarketplaceInstallation[],
): MarketplaceInstallation | undefined {
  return installations
    .filter((installation) => installation.productId === product.productId)
    .sort(
      (left, right) =>
        new Date(right.installedAt).getTime() -
        new Date(left.installedAt).getTime(),
    )[0];
}

export function latestInstalledMarketplaceVersion(
  productId: string,
  projectId: string,
  installations: MarketplaceInstallation[],
): MarketplaceInstallation | undefined {
  return installations
    .filter(
      (installation) =>
        installation.productId === productId &&
        installation.projectId === projectId &&
        installation.status === "installed",
    )
    .sort(
      (left, right) =>
        new Date(right.installedAt).getTime() -
        new Date(left.installedAt).getTime(),
    )[0];
}

export function productInstallState(
  product: MarketplaceProduct,
  installations: MarketplaceInstallation[],
): ProductInstallState {
  const installation = latestInstallationForProduct(product, installations);
  if (!installation) return "available";
  if (installation.status === "uninstalled") return "available";
  if (installation.status === "superseded") return "available";
  if (installation.status === "failed") return "failed";
  if (
    installation.version !== product.version &&
    compareVersion(product.version, installation.version) > 0
  ) {
    return "update_available";
  }
  return "installed";
}

export function productStatusLabelKey(state: ProductInstallState): MessageKey {
  if (state === "installed") return "marketplace.statusInstalled";
  if (state === "update_available") return "marketplace.statusUpdateAvailable";
  if (state === "failed") return "marketplace.statusFailedInstall";
  return "marketplace.statusAvailable";
}

export function productStatusDescriptionKey(
  state: ProductInstallState,
): MessageKey {
  if (state === "installed") return "marketplace.statusInstalledDescription";
  if (state === "update_available")
    return "marketplace.statusUpdateAvailableDescription";
  if (state === "failed") return "marketplace.statusFailedDescription";
  return "marketplace.statusAvailableDescription";
}

export function productStatusIntent(
  state: ProductInstallState,
): "none" | "success" | "warning" | "danger" | "primary" {
  if (state === "installed") return "success";
  if (state === "update_available") return "warning";
  if (state === "failed") return "danger";
  return "primary";
}

export function marketplaceInstallationsWithResponse(
  installations: MarketplaceInstallation[],
  response: MarketplaceInstallationResponse,
): MarketplaceInstallation[] {
  return [
    response.installation,
    ...installations.filter(
      (installation) =>
        installation.installationId !== response.installation.installationId,
    ),
  ];
}

export function marketplaceInstallationsWithBatchResponse(
  installations: MarketplaceInstallation[],
  response: MarketplaceInstallationBatchResponse,
): MarketplaceInstallation[] {
  const batchIds = new Set(
    response.batch.installations.map(
      (installation) => installation.installationId,
    ),
  );
  return [
    ...response.batch.installations.slice().reverse(),
    ...installations.filter(
      (installation) => !batchIds.has(installation.installationId),
    ),
  ];
}

export function marketplaceInstallationCountFromStorage(
  installationStorage:
    MarketplaceInstallationResponse["storage"] | null | undefined,
  catalogStorage: MarketplaceCatalogResponse["storage"] | null | undefined,
  fallbackCount: number,
): number {
  return (
    installationStorage?.activeView?.rowCount ??
    catalogStorage?.activeView?.rowCount ??
    fallbackCount
  );
}

export function marketplaceInstallRequest(
  product: MarketplaceProduct,
  projectId: string,
  projectName: string,
  inputValues: Record<string, string>,
  sourceInstallation?: MarketplaceInstallation,
  installationMode: MarketplaceProductInstallationMode = sourceInstallation?.installationMode ??
    product.installationMode ??
    "production",
  idempotencyKey?: string,
  target: NonNullable<
    MarketplaceInstallRequest["target"]
  > = sourceInstallation?.target ?? {},
  requestedOperation?: MarketplaceInstallationOperation,
  inputPresetSelections?: Record<string, MarketplaceInputPresetSelection>,
  linkedProductReferences?: MarketplaceLinkedProductInstallationReference[],
): MarketplaceInstallRequest {
  const operation =
    requestedOperation ??
    marketplaceVersionTransitionOperation(product, sourceInstallation);
  const transition =
    sourceInstallation && operation !== "install"
      ? {
          operation,
          sourceInstallationId: sourceInstallation.installationId,
        }
      : {};
  return {
    ...(idempotencyKey ? { idempotencyKey } : {}),
    productId: product.productId,
    version: product.version,
    installationMode,
    ...transition,
    projectId,
    projectName: inputValues.targetProject || projectName,
    target,
    inputValues,
    ...(linkedProductReferences?.length ? { linkedProductReferences } : {}),
    ...(inputPresetSelections && Object.keys(inputPresetSelections).length
      ? { inputPresetSelections }
      : {}),
    dataSourceBindings: Object.fromEntries(
      product.inputs
        .filter((input) => input.type === "data_source")
        .map((input) => [
          input.id,
          { dataSourceId: inputValues[input.id] ?? input.defaultValue ?? "" },
        ]),
    ),
  };
}

export function marketplaceInstallationDraftPreflightReady(
  usesInstallationBatch: boolean,
  installationPreflight: MarketplaceInstallationPreflightResponse | null,
  batchPreflight: MarketplaceInstallationBatchPreflightResponse | null,
): boolean {
  return usesInstallationBatch
    ? batchPreflight?.status === "ready"
    : installationPreflight?.status === "ready";
}

export function marketplaceInputPresetDefaults(product: MarketplaceProduct): {
  values: Record<string, string>;
  selections: Record<string, MarketplaceInputPresetSelection>;
} {
  const values: Record<string, string> = {};
  const selections: Record<string, MarketplaceInputPresetSelection> = {};
  for (const input of product.inputs) {
    const policy = input.presetPolicy;
    const defaultPreset = policy?.defaultPresetId
      ? policy.presets.find((preset) => preset.id === policy.defaultPresetId)
      : undefined;
    if (!defaultPreset) continue;
    values[input.id] = defaultPreset.value;
    selections[input.id] = { presetId: defaultPreset.id };
  }
  return { values, selections };
}

export function marketplaceInstallationAttemptId(): string {
  const randomId =
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `marketplace-install:${randomId}`;
}

export function marketplaceInstallationCanReconcile(
  installation: MarketplaceInstallation,
  projectId: string | null | undefined,
): boolean {
  return (
    Boolean(projectId) &&
    installation.projectId === projectId &&
    installation.status === "installing" &&
    installation.job?.phase === "awaiting_review"
  );
}

export function marketplaceVersionTransitionOperation(
  product: MarketplaceProduct,
  sourceInstallation?: MarketplaceInstallation,
): "install" | "upgrade" | "downgrade" {
  if (!sourceInstallation || sourceInstallation.status !== "installed")
    return "install";
  const comparison = compareVersion(
    product.version,
    sourceInstallation.version,
  );
  if (comparison > 0) return "upgrade";
  if (comparison < 0) return "downgrade";
  return "install";
}

function compareVersion(left: string, right: string): number {
  const leftParts = versionParts(left);
  const rightParts = versionParts(right);
  const length = Math.max(leftParts.length, rightParts.length);
  for (let index = 0; index < length; index += 1) {
    const diff = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function versionParts(value: string): number[] {
  return value
    .split(/[^\d]+/)
    .filter(Boolean)
    .map((part) => Number(part));
}
