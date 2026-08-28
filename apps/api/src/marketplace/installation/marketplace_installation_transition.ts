import type {
  MarketplaceInstallation,
  MarketplaceInstallationTransition,
  MarketplaceInstallRequest,
  MarketplaceProduct,
  MarketplaceProductInstallationMode,
} from "#shared/marketplace";
import { MarketplaceError } from "../core/marketplace_error.js";
import { compareMarketplaceProductVersion } from "../products/marketplace_product_versions.js";

export function resolveMarketplaceInstallationTransition(
  product: MarketplaceProduct,
  projectId: string,
  request: MarketplaceInstallRequest,
  existingInstallations: MarketplaceInstallation[],
): MarketplaceInstallationTransition {
  const operation = request.operation ?? "install";
  if (operation === "install") {
    if (request.sourceInstallationId) {
      throw new MarketplaceError(
        "new marketplace installation cannot reference a source installation",
        400,
      );
    }
    return { operation, toVersion: product.version };
  }

  const sourceInstallationId = stringValue(request.sourceInstallationId);
  if (!sourceInstallationId) {
    throw new MarketplaceError(
      `marketplace ${operation} requires sourceInstallationId`,
      400,
    );
  }
  const source = existingInstallations.find(
    (installation) => installation.installationId === sourceInstallationId,
  );
  if (!source) {
    throw new MarketplaceError(
      "marketplace source installation not found in project scope",
      404,
    );
  }
  if (
    source.projectId !== projectId ||
    source.productId !== product.productId
  ) {
    throw new MarketplaceError(
      "marketplace source installation does not match target project and product",
      403,
    );
  }
  if (operation === "retry") {
    if (source.status !== "failed") {
      throw new MarketplaceError(
        "marketplace retry requires a failed source installation",
        409,
      );
    }
    if (product.version !== source.version) {
      throw new MarketplaceError(
        "marketplace retry must use the failed installation version",
        409,
      );
    }
    return {
      operation,
      sourceInstallationId,
      fromVersion: source.version,
      toVersion: product.version,
    };
  }
  if (source.status !== "installed") {
    throw new MarketplaceError(
      "marketplace source installation must be installed before version transition",
      409,
    );
  }

  if (operation === "edit") {
    if (product.version !== source.version) {
      throw new MarketplaceError(
        "marketplace edit must use the installed product version",
        409,
      );
    }
    const requestedMode =
      request.installationMode ?? product.installationMode ?? "production";
    const sourceMode =
      source.installationMode ?? product.installationMode ?? "production";
    if (requestedMode !== sourceMode) {
      throw new MarketplaceError(
        "marketplace edit must preserve the installed installation mode",
        409,
      );
    }
    if (!sameMarketplaceInstallationTarget(request.target, source.target)) {
      throw new MarketplaceError(
        "marketplace edit must preserve the installed output target",
        409,
      );
    }
    return {
      operation,
      sourceInstallationId,
      fromVersion: source.version,
      toVersion: product.version,
    };
  }

  const comparison = compareMarketplaceProductVersion(
    product.version,
    source.version,
  );
  if (comparison === 0) {
    throw new MarketplaceError(
      "marketplace version transition requires a different target version",
      409,
    );
  }
  if (operation === "upgrade" && comparison < 0) {
    throw new MarketplaceError(
      "marketplace upgrade target must be newer than the installed version",
      409,
    );
  }
  if (operation === "downgrade" && comparison > 0) {
    throw new MarketplaceError(
      "marketplace downgrade target must be older than the installed version",
      409,
    );
  }
  return {
    operation,
    sourceInstallationId,
    fromVersion: source.version,
    toVersion: product.version,
  };
}

function sameMarketplaceInstallationTarget(
  requested: MarketplaceInstallRequest["target"],
  installed: MarketplaceInstallation["target"],
): boolean {
  const requestedMarkings = [...(requested?.securityMarkingIds ?? [])].sort();
  const installedMarkings = [...(installed?.securityMarkingIds ?? [])].sort();
  return (
    stringValue(requested?.folderId) === stringValue(installed?.folderId) &&
    stringValue(requested?.ontologyId) === stringValue(installed?.ontologyId) &&
    stringValue(requested?.installationSuffix) ===
      stringValue(installed?.installationSuffix) &&
    stringValue(requested?.ontologyInstallPrefix) ===
      stringValue(installed?.ontologyInstallPrefix) &&
    (requested?.ontologyInstallPrefixMode ?? "display_name") ===
      (installed?.ontologyInstallPrefixMode ?? "display_name") &&
    Boolean(requested?.lockProject) === Boolean(installed?.lockProject) &&
    Boolean(requested?.preserveSourceOntologyApiNames) ===
      Boolean(installed?.preserveSourceOntologyApiNames) &&
    requestedMarkings.length === installedMarkings.length &&
    requestedMarkings.every(
      (marking, index) => marking === installedMarkings[index],
    )
  );
}

export function supersedeMarketplaceInstallationSource(
  replacement: MarketplaceInstallation,
  existingInstallations: MarketplaceInstallation[],
  supersededAt = new Date().toISOString(),
): MarketplaceInstallation | undefined {
  const operation = replacement.transition?.operation;
  if (
    replacement.status !== "installed" ||
    replacement.installationMode !== "singleton" ||
    (operation !== "upgrade" &&
      operation !== "downgrade" &&
      operation !== "edit")
  ) {
    return undefined;
  }
  const sourceInstallationId =
    replacement.transition?.sourceInstallationId?.trim();
  if (!sourceInstallationId) {
    throw new MarketplaceError(
      "singleton Marketplace version transition is missing its source installation",
      500,
    );
  }
  const source = existingInstallations.find(
    (installation) => installation.installationId === sourceInstallationId,
  );
  if (!source) {
    throw new MarketplaceError(
      "singleton Marketplace version transition source installation disappeared before completion",
      409,
    );
  }
  if (
    source.status === "superseded" &&
    source.supersededByInstallationId === replacement.installationId
  ) {
    return undefined;
  }
  if (source.status !== "installed") {
    throw new MarketplaceError(
      "singleton Marketplace version transition source must remain installed until the replacement completes",
      409,
    );
  }
  return {
    ...source,
    status: "superseded",
    supersededByInstallationId: replacement.installationId,
    supersededAt,
  };
}

export function validateMarketplaceProductInstallationMode(
  product: MarketplaceProduct,
  transition: MarketplaceInstallationTransition,
  existingInstallations: MarketplaceInstallation[],
  installationMode: MarketplaceProductInstallationMode = product.installationMode ??
    "production",
): void {
  if (installationMode !== "singleton") return;
  const conflicting = existingInstallations.find(
    (installation) =>
      installation.productId === product.productId &&
      installation.installationId !== transition.sourceInstallationId &&
      (installation.status === "installing" ||
        installation.status === "installed"),
  );
  if (!conflicting) return;
  throw new MarketplaceError(
    `singleton marketplace product is already installed in the current space: ${conflicting.installationId}`,
    409,
  );
}

export function marketplaceInstallationModeForRequest(
  product: MarketplaceProduct,
  request: MarketplaceInstallRequest,
): MarketplaceProductInstallationMode {
  const requested =
    request.installationMode ?? product.installationMode ?? "production";
  if (
    requested === "production" ||
    requested === "singleton" ||
    requested === "bootstrap"
  ) {
    return requested;
  }
  throw new MarketplaceError(
    `unsupported marketplace installation mode: ${String(requested)}`,
    400,
  );
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
