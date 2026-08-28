import type {
  MarketplaceCatalogSeed,
  MarketplaceInstallRequest,
  MarketplaceInstallation,
  MarketplaceProduct,
} from "#shared/marketplace";
import {
  marketplaceProductResourceManifest,
  marketplaceResourceKey,
} from "../packages/marketplace_resource_manifest.js";
import { marketplaceVersionSatisfiesRange } from "./marketplace_dependency_contract.js";
import { MarketplaceError } from "./marketplace_error.js";

const EMPTY_MARKETPLACE_CATALOG: MarketplaceCatalogSeed = {
  stores: [],
  products: [],
};

export function withMarketplaceCatalog(
  catalog: MarketplaceCatalogSeed = EMPTY_MARKETPLACE_CATALOG,
): Required<MarketplaceCatalogSeed> {
  const products = (catalog.products ?? []).map(
    withMarketplaceProductResourceManifest,
  );
  const productVersions = catalog.productVersions?.length
    ? catalog.productVersions.map((version) => ({
        ...version,
        product: withMarketplaceProductResourceManifest(version.product),
      }))
    : products.map((product) => ({
        productId: product.productId,
        version: product.version,
        releaseChannel: product.releaseChannel,
        status: "available" as const,
        publishedAt: product.updatedAt,
        product,
      }));
  return {
    stores: catalog.stores ?? [],
    products,
    autoUpgradePolicies: catalog.autoUpgradePolicies ?? [],
    productLifecyclePolicies: catalog.productLifecyclePolicies ?? [],
    remoteStorePolicies: catalog.remoteStorePolicies ?? [],
    productVersions,
    defaultProject: catalog.defaultProject ?? {
      projectId: "",
      projectName: "",
    },
  };
}

export function getMarketplaceProduct(
  productId: string,
  catalogSeed?: MarketplaceCatalogSeed,
  version?: string,
): MarketplaceProduct {
  const catalog = withMarketplaceCatalog(catalogSeed);
  const requestedVersion = stringValue(version);
  if (
    catalog.productLifecyclePolicies.some(
      (policy) =>
        policy.productId === productId && policy.status === "deprecated",
    )
  ) {
    throw new MarketplaceError(
      `marketplace product is deprecated: ${productId}`,
      410,
    );
  }
  const product = requestedVersion
    ? catalog.productVersions.find(
        (item) =>
          item.productId === productId &&
          item.version === requestedVersion &&
          item.status !== "recalled",
      )?.product
    : catalog.products.find((item) => item.productId === productId);
  if (!product) {
    throw new MarketplaceError(
      requestedVersion
        ? `marketplace product version not found or unavailable: ${productId}@${requestedVersion}`
        : "marketplace product not found",
      404,
    );
  }
  return product;
}

export function validateMarketplaceInputs(
  product: MarketplaceProduct,
  request: MarketplaceInstallRequest,
  catalog: MarketplaceCatalogSeed,
  projectId: string,
  existingInstallations: MarketplaceInstallation[],
  plannedUpstreamProducts: MarketplaceProduct[] = [],
): void {
  const inputValues =
    request.inputValues && typeof request.inputValues === "object"
      ? request.inputValues
      : {};
  for (const input of product.inputs) {
    if (
      input.type === "marketplace_resource" &&
      !input.resourceDependency?.sourceResourceKey?.trim()
    ) {
      throw new MarketplaceError(
        `Marketplace resource input '${input.id}' is missing its typed dependency.`,
        422,
      );
    }
    if (
      input.type !== "data_source" &&
      input.required &&
      !stringValue(inputValues[input.id]) &&
      !input.defaultValue
    ) {
      throw new MarketplaceError(`missing required input: ${input.id}`, 400);
    }
    const presetPolicy = input.presetPolicy;
    if (!presetPolicy) continue;
    const selection = request.inputPresetSelections?.[input.id];
    const selectedPreset = selection?.presetId
      ? presetPolicy.presets.find((preset) => preset.id === selection.presetId)
      : undefined;
    if (selection?.presetId && !selectedPreset) {
      throw new MarketplaceError(
        `Marketplace input '${input.id}' selected an unavailable preset.`,
        422,
      );
    }
    const value = stringValue(inputValues[input.id]);
    if (
      !presetPolicy.allowCustomValues
      && value
      && !presetPolicy.presets.some((preset) => preset.value === value)
    ) {
      throw new MarketplaceError(
        `Marketplace input '${input.id}' requires one of its published presets.`,
        422,
      );
    }
  }
  validateMarketplaceResourceInputs(
    product,
    catalog,
    projectId,
    request,
    existingInstallations,
    plannedUpstreamProducts,
  );
}

export function resolveMarketplaceInputPresets(
  product: MarketplaceProduct,
  request: MarketplaceInstallRequest,
  sourceInstallation?: MarketplaceInstallation,
): Pick<
  MarketplaceInstallRequest,
  "inputValues" | "inputPresetSelections" | "dataSourceBindings"
> {
  const inputValues = { ...(request.inputValues ?? {}) };
  const inputPresetSelections = { ...(request.inputPresetSelections ?? {}) };
  const dataSourceBindings = { ...(request.dataSourceBindings ?? {}) };
  for (const input of product.inputs) {
    const policy = input.presetPolicy;
    if (!policy) continue;
    const sourceSelection = sourceInstallation?.inputPresetSelections?.[input.id];
    const requestedSelection = inputPresetSelections[input.id];
    const trackLatestDefault = sourceSelection?.trackDefault === true
      && requestedSelection === undefined;
    const presetId = trackLatestDefault
      ? policy.defaultPresetId
      : requestedSelection?.presetId;
    const selectedPreset = presetId
      ? policy.presets.find((preset) => preset.id === presetId)
      : undefined;
    if (presetId && !selectedPreset) {
      throw new MarketplaceError(
        `Marketplace input '${input.id}' selected an unavailable preset.`,
        422,
      );
    }
    const defaultPreset = policy.defaultPresetId
      ? policy.presets.find((preset) => preset.id === policy.defaultPresetId)
      : undefined;
    if (selectedPreset) {
      inputValues[input.id] = selectedPreset.value;
      inputPresetSelections[input.id] = {
        presetId: selectedPreset.id,
        ...(requestedSelection?.trackDefault || trackLatestDefault
          ? { trackDefault: true }
          : {})
      };
    } else if (!stringValue(inputValues[input.id]) && defaultPreset) {
      inputValues[input.id] = defaultPreset.value;
      inputPresetSelections[input.id] = {
        presetId: defaultPreset.id,
        ...(requestedSelection?.trackDefault ? { trackDefault: true } : {})
      };
    }
    const resolvedValue = stringValue(inputValues[input.id]);
    if (input.type === "data_source" && resolvedValue) {
      dataSourceBindings[input.id] = {
        ...(dataSourceBindings[input.id] ?? {}),
        dataSourceId: resolvedValue,
      };
    }
  }
  return {
    inputValues,
    ...(Object.keys(inputPresetSelections).length ? { inputPresetSelections } : {}),
    ...(Object.keys(dataSourceBindings).length ? { dataSourceBindings } : {}),
  };
}

function validateMarketplaceResourceInputs(
  product: MarketplaceProduct,
  catalog: MarketplaceCatalogSeed,
  projectId: string,
  request: MarketplaceInstallRequest,
  existingInstallations: MarketplaceInstallation[],
  plannedUpstreamProducts: MarketplaceProduct[] = [],
): void {
  for (const input of product.inputs.filter(
    (candidate) => candidate.type === "marketplace_resource",
  )) {
    const value = stringValue(request.inputValues?.[input.id]);
    if (!value) continue;
    const dependency = input.resourceDependency;
    const validMapping = (product.linkedProducts ?? []).some((link) => {
      const mapping = link.resourceMappings?.find(
        (candidate) =>
          candidate.inputId === input.id &&
          candidate.sourceResourceKey === dependency?.sourceResourceKey &&
          candidate.upstreamResourceKey === value,
      );
      if (!mapping) return false;
      if (link.source === "installation" && !link.sourceInstallationId)
        return false;
      const reference = request.linkedProductReferences?.find(
        (candidate) =>
          candidate.upstreamProductId === link.upstreamProductId &&
          candidate.upstreamStoreId === link.upstreamStoreId,
      );
      const installed = existingInstallations.find(
        (candidate) =>
          candidate.status === "installed" &&
          candidate.productId === link.upstreamProductId &&
          (reference
            ? candidate.installationId === reference.installationId &&
              candidate.projectId === reference.projectId
            : link.sourceInstallationId
              ? candidate.installationId === link.sourceInstallationId
              : candidate.projectId === projectId),
      );
      const plannedUpstream = plannedUpstreamProducts.find(
        (candidate) => candidate.productId === link.upstreamProductId,
      );
      if (!installed && !plannedUpstream) return false;
      let upstream: MarketplaceProduct;
      if (installed) {
        try {
          upstream = getMarketplaceProduct(
            link.upstreamProductId,
            catalog,
            installed.version,
          );
        } catch {
          return false;
        }
      } else if (plannedUpstream) {
        upstream = plannedUpstream;
      } else {
        return false;
      }
      if (link.upstreamStoreId !== upstream.storeId) return false;
      if (
        link.source === "same_store" &&
        link.upstreamStoreId !== product.storeId
      )
        return false;
      if (
        link.source === "cross_store" &&
        link.upstreamStoreId === product.storeId
      )
        return false;
      if (
        !marketplaceVersionSatisfiesRange(upstream.version, link.versionRange)
      )
        return false;
      const resource = marketplaceProductResourceManifest(
        upstream,
      ).resources.find(
        (candidate) =>
          marketplaceResourceKey(candidate.kind, candidate.resourceId) ===
          value,
      );
      if (
        !resource ||
        resource.strategy === "unsupported" ||
        resource.strategy === "metadata_only"
      )
        return false;
      if (installed) {
        const state = installed.resourceStates?.find(
          (candidate) =>
            candidate.resourceKey === value &&
            candidate.kind === resource.kind &&
            candidate.resourceId === resource.resourceId,
        );
        if (
          !state ||
          !["materialized", "resolved", "registered"].includes(state.status)
        )
          return false;
      }
      return (
        !dependency?.requiredKind || resource.kind === dependency.requiredKind
      );
    });
    if (!validMapping) {
      throw new MarketplaceError(
        `Marketplace resource input '${input.id}' must map to an installed governed upstream output.`,
        422,
      );
    }
  }
}

function withMarketplaceProductResourceManifest(
  product: MarketplaceProduct,
): MarketplaceProduct {
  return product.resourceManifest
    ? product
    : {
        ...product,
        resourceManifest: marketplaceProductResourceManifest(product),
      };
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
