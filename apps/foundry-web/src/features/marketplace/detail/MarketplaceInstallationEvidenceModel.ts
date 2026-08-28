import type {
  MarketplaceInstallation,
} from "../../../shared/types";

type MarketplaceInstallationResourceState = NonNullable<MarketplaceInstallation["resourceStates"]>[number];

export interface MarketplaceInstallationEvidenceSummary {
  activeDrafts: number;
  attention: number;
  governedDrafts: number;
  inputCount: number;
  materialized: number;
  pendingDrafts: number;
  references: number;
  resources: number;
  transactionStatus: string;
}

const appliedStatuses = new Set<MarketplaceInstallationResourceState["status"]>([
  "materialized",
  "registered",
  "resolved",
]);

export function marketplaceInstallationEvidenceSummary(
  installation: MarketplaceInstallation,
): MarketplaceInstallationEvidenceSummary {
  const states = installation.resourceStates ?? [];
  const activeDrafts = installation.activation?.activeDraftIds.length ?? 0;
  const pendingDrafts = installation.activation?.pendingDraftIds.length ?? 0;
  return {
    activeDrafts,
    attention: states.filter((state) => ["blocked", "failed", "pending"].includes(state.status)).length,
    governedDrafts: activeDrafts + pendingDrafts,
    inputCount: Object.keys(installation.inputValues).length,
    materialized: states.filter((state) => appliedStatuses.has(state.status)).length,
    pendingDrafts,
    references: states.filter((state) => state.status === "metadata_only").length,
    resources: states.length,
    transactionStatus: installation.resourceTransaction?.status ?? "not_recorded",
  };
}

export function marketplaceInstallationResourceIntent(
  status: MarketplaceInstallationResourceState["status"],
): "success" | "primary" | "warning" | "danger" | "none" {
  if (appliedStatuses.has(status)) return "success";
  if (status === "metadata_only") return "primary";
  if (status === "pending") return "warning";
  if (status === "failed" || status === "blocked") return "danger";
  return "none";
}
