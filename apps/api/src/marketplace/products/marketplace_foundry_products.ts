import { createHash } from "node:crypto";
import type {
  MarketplaceFoundryProductChangeKind,
  MarketplaceFoundryProductInstallationRecord,
  MarketplaceFoundryProductManagement,
  MarketplaceFoundryProductManagedInstallRequest,
  MarketplaceInstallation,
  MarketplaceProduct,
} from "#shared/marketplace";
import { MarketplaceError } from "../core/marketplace_error.js";

export interface MarketplaceFoundryProductExecution {
  deliveryMode: "managed" | "artifact";
  providerInstallationId?: string;
  changeId?: string;
  changedAt?: string;
}

export function validateMarketplaceFoundryProductDescriptor(product: MarketplaceProduct): void {
  const descriptor = product.foundryProduct;
  if (!descriptor) return;
  if (
    descriptor.provider !== "apollo"
    || descriptor.portability !== "cross_enrollment"
    || !safeIdentifier(descriptor.distributionId, 8, 200)
    || (descriptor.sourceEnrollment !== undefined
      && !safeIdentifier(descriptor.sourceEnrollment, 3, 200))
  ) {
    throw new MarketplaceError("Marketplace Foundry product distribution metadata is invalid.", 422);
  }
  const markingReferences = descriptor.markingReferences;
  if (markingReferences) {
    const invalidClassification = (markingReferences.classification ?? []).some((marking) => (
      !safeIdentifier(marking.markingId, 1, 200)
      || !Number.isSafeInteger(marking.rank)
      || marking.rank < 0
    ));
    const invalidMarkingId = [
      ...(markingReferences.organization ?? []),
      ...(markingReferences.mandatory ?? []),
    ].some((markingId) => !safeIdentifier(markingId, 1, 200));
    if (invalidClassification || invalidMarkingId) {
      throw new MarketplaceError("Marketplace Foundry product marking references are invalid.", 422);
    }
  }
}

export function marketplaceManagedFoundryProductExecution(
  request: MarketplaceFoundryProductManagedInstallRequest,
): MarketplaceFoundryProductExecution {
  if (request.provider !== "apollo") {
    throw new MarketplaceError("Managed Foundry products require the Apollo provider.", 422);
  }
  if (
    !safeIdentifier(request.providerInstallationId, 8, 200)
    || !safeIdentifier(request.changeId, 8, 200)
    || !isoTimestamp(request.changedAt)
  ) {
    throw new MarketplaceError("Managed Foundry product installation identity or change metadata is invalid.", 400);
  }
  return {
    deliveryMode: "managed",
    providerInstallationId: request.providerInstallationId.trim(),
    changeId: request.changeId.trim(),
    changedAt: request.changedAt,
  };
}

export function marketplaceFoundryProductManagement(
  product: MarketplaceProduct,
  installation: Pick<
    MarketplaceInstallation,
    "installationId" | "status" | "installedAt" | "completedAt" | "failureReason" | "transition" | "uninstall" | "job"
  >,
  execution?: MarketplaceFoundryProductExecution,
  previous?: MarketplaceFoundryProductManagement,
): MarketplaceFoundryProductManagement | undefined {
  const descriptor = product.foundryProduct;
  if (!descriptor) {
    if (execution) {
      throw new MarketplaceError("Apollo managed installation requires a portable Foundry product.", 422);
    }
    return undefined;
  }
  validateMarketplaceFoundryProductDescriptor(product);
  const deliveryMode = execution?.deliveryMode ?? previous?.deliveryMode ?? "artifact";
  const providerInstallationId = execution?.providerInstallationId ?? previous?.providerInstallationId;
  if (deliveryMode === "managed" && !providerInstallationId) {
    throw new MarketplaceError("Managed Foundry product installation requires providerInstallationId.", 400);
  }
  const kind = foundryProductChangeKind(installation);
  const previousChange = previous?.lastChange.kind === kind ? previous.lastChange : undefined;
  const changedAt = execution?.changedAt
    ?? installation.uninstall?.updatedAt
    ?? installation.completedAt
    ?? installation.installedAt;
  const lastChange: MarketplaceFoundryProductManagement["lastChange"] = {
    changeId: execution?.changeId
      ?? previousChange?.changeId
      ?? `${deliveryMode}:${installation.installationId}:${kind}`,
    kind,
    status: foundryProductChangeStatus(installation),
    changedAt,
    ...(foundryProductDiagnostic(installation)
      ? { message: foundryProductDiagnostic(installation) }
      : {}),
  };
  const reportId = deliveryMode === "managed" && providerInstallationId
    ? foundryProductReportId(installation.installationId, providerInstallationId, lastChange)
    : undefined;
  const previousReporting = reportId === previous?.reporting?.reportId
    ? previous?.reporting
    : undefined;
  return {
    provider: "apollo",
    distributionId: descriptor.distributionId,
    deliveryMode,
    maintenanceAuthority: deliveryMode === "managed" ? "provider" : "enrollment",
    ...(providerInstallationId ? { providerInstallationId } : {}),
    lastChange,
    ...(reportId ? {
      reporting: previousReporting ?? {
        reportId,
        status: "pending",
        attempts: 0,
        updatedAt: changedAt,
      },
    } : {}),
  };
}

function foundryProductReportId(
  installationId: string,
  providerInstallationId: string,
  change: MarketplaceFoundryProductManagement["lastChange"],
): string {
  const digest = createHash("sha256")
    .update(JSON.stringify([
      "marketplace-foundry-product-status-report/v1",
      installationId,
      providerInstallationId,
      change.changeId,
      change.kind,
      change.status,
      change.changedAt,
    ]), "utf8")
    .digest("hex");
  return `marketplace-foundry-report-${digest.slice(0, 40)}`;
}

/** Recompute provider-facing lifecycle state after reconciliation or uninstall transitions. */
export function marketplaceInstallationWithRefreshedFoundryProductManagement(
  installation: MarketplaceInstallation,
): MarketplaceInstallation {
  const product = installation.productSnapshot;
  if (!product?.foundryProduct && !installation.foundryProduct) return installation;
  if (!product) {
    throw new MarketplaceError(
      "Portable Foundry product installation is missing its immutable product snapshot.",
      500,
    );
  }
  return {
    ...installation,
    foundryProduct: marketplaceFoundryProductManagement(
      product,
      installation,
      undefined,
      installation.foundryProduct,
    ),
  };
}

export function marketplaceFoundryProductInstallationRecord(
  installation: MarketplaceInstallation,
): MarketplaceFoundryProductInstallationRecord | undefined {
  const management = installation.foundryProduct;
  if (!management) return undefined;
  const health = management.lastChange.status === "failed" || management.reporting?.status === "retrying"
    ? "failed"
    : management.lastChange.status === "pending"
      || management.lastChange.status === "running"
      || management.reporting?.status === "pending"
      || management.reporting?.status === "reporting"
      ? "in_progress"
      : "healthy";
  const diagnostic = foundryProductDiagnostic(installation)
    ?? management.lastChange.message
    ?? (management.reporting?.status === "retrying"
      ? `Apollo status reporting is waiting to retry: ${management.reporting.lastError ?? "provider unavailable"}`
      : undefined);
  return {
    installation,
    management,
    health,
    ...(diagnostic ? { diagnostic } : {}),
  };
}

function foundryProductChangeKind(
  installation: Pick<MarketplaceInstallation, "transition" | "uninstall">,
): MarketplaceFoundryProductChangeKind {
  if (installation.uninstall) return "uninstall";
  return installation.transition?.operation === "upgrade" || installation.transition?.operation === "downgrade"
    ? "upgrade"
    : "install";
}

function foundryProductChangeStatus(
  installation: Pick<MarketplaceInstallation, "status" | "uninstall">,
): MarketplaceFoundryProductManagement["lastChange"]["status"] {
  if (installation.uninstall) {
    if (installation.uninstall.status === "failed") return "failed";
    if (installation.uninstall.status === "completed") return "succeeded";
    return "running";
  }
  if (installation.status === "failed") return "failed";
  if (installation.status === "installing" || installation.status === "uninstalling") return "running";
  return "succeeded";
}

function foundryProductDiagnostic(
  installation: Pick<MarketplaceInstallation, "failureReason" | "uninstall" | "job">,
): string | undefined {
  return installation.uninstall?.failureReason
    ?? installation.failureReason
    ?? (installation.job?.phase === "awaiting_review" ? "Installation is awaiting governed review." : undefined);
}

function safeIdentifier(value: unknown, minimum: number, maximum: number): boolean {
  const normalized = typeof value === "string" ? value.trim() : "";
  return normalized.length >= minimum
    && normalized.length <= maximum
    && /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/u.test(normalized);
}

function isoTimestamp(value: unknown): value is string {
  return typeof value === "string"
    && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString() === value;
}
