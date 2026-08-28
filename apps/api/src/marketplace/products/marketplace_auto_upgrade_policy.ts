import { createHash } from "node:crypto";
import type {
  MarketplaceAutoUpgradePolicy,
  MarketplaceInstallation,
  MarketplaceInstallationResponse,
  MarketplaceMaintenanceDay,
  MarketplaceProductVersion
} from "#shared/marketplace";
import { compareMarketplaceProductVersion } from "./marketplace_product_versions.js";
import type { FoundryConfigDraftRecord } from "#shared/foundry-config";

const maintenanceDays = new Set<MarketplaceMaintenanceDay>([
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday"
]);

const maintenanceDayOrder: MarketplaceMaintenanceDay[] = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday"
];

const releaseChannelStability = new Map([
  ["release", 0],
  ["pre-stable", 1],
  ["stable", 2]
]);

const legacyReleaseChannelAliases = new Map([
  ["development", "release"],
  ["beta", "pre-stable"],
  ["test", "pre-stable"],
]);

export const marketplaceOfficialReleaseChannels = [
  "release",
  "pre-stable",
  "stable",
] as const;

export function marketplaceOfficialReleaseChannel(value: string): string | undefined {
  const normalized = value.trim().toLowerCase();
  const canonical = legacyReleaseChannelAliases.get(normalized) ?? normalized;
  return releaseChannelStability.has(canonical) ? canonical : undefined;
}

export interface MarketplaceAutoUpgradeCandidate {
  policy: MarketplaceAutoUpgradePolicy;
  sourceInstallation: MarketplaceInstallation;
  targetVersion: MarketplaceProductVersion;
}

export interface MarketplaceAutoUpgradeFailure {
  projectId: string;
  productId: string;
  sourceInstallationId: string;
  targetVersion: string;
  reason: string;
}

export interface MarketplaceAutoUpgradeManualAction {
  projectId: string;
  productId: string;
  sourceInstallationId: string;
  targetVersion: string;
  reason: string;
}

export interface MarketplaceAutoUpgradeRunResult {
  started: MarketplaceInstallationResponse[];
  failed: MarketplaceAutoUpgradeFailure[];
  manualActionRequired: MarketplaceAutoUpgradeManualAction[];
}

export function marketplaceAutoUpgradePoliciesFromPublishedHistory(
  published: FoundryConfigDraftRecord[]
): MarketplaceAutoUpgradePolicy[] {
  const latest = new Map<string, {
    policy: MarketplaceAutoUpgradePolicy;
    publishedAt: string;
    draftId: string;
  }>();
  for (const draft of published) {
    if (draft.status !== "published") continue;
    const policy = marketplaceAutoUpgradePolicyFromDraft(draft);
    if (!policy) continue;
    const coordinate = [
      policy.projectId,
      policy.productId,
      policy.installationId ?? "legacy-project-product-policy"
    ].join("\u0000");
    const publishedAt = draft.publishedAt ?? draft.updatedAt;
    const current = latest.get(coordinate);
    if (
      current
      && (
        current.publishedAt > publishedAt
        || (current.publishedAt === publishedAt && current.draftId > draft.draftId)
      )
    ) {
      continue;
    }
    latest.set(coordinate, { policy, publishedAt, draftId: draft.draftId });
  }
  return [...latest.values()]
    .sort((left, right) => right.publishedAt.localeCompare(left.publishedAt))
    .map((entry) => entry.policy);
}

export function marketplaceAutoUpgradePolicyFromDraft(
  draft: FoundryConfigDraftRecord
): MarketplaceAutoUpgradePolicy | undefined {
  const value = recordValue(draft.payload?.marketplaceAutoUpgradePolicy);
  if (!value) return undefined;
  const maintenanceWindow = recordValue(value.maintenanceWindow);
  const mode = stringValue(maintenanceWindow?.mode);
  const enabled = value.enabled;
  const installationId = stringValue(value.installationId);
  if (
    !stringValue(value.productId)
    || !stringValue(value.projectId)
    || typeof enabled !== "boolean"
    || !stringValue(value.releaseChannel)
    || !stringValue(value.requestedAt)
    || !stringValue(value.requestedBy)
  ) {
    return undefined;
  }
  if (mode === "always_open") {
    return {
      productId: stringValue(value.productId),
      projectId: stringValue(value.projectId),
      ...(installationId ? { installationId } : {}),
      enabled,
      releaseChannel: stringValue(value.releaseChannel),
      maintenanceWindow: { mode: "always_open" },
      requestedAt: stringValue(value.requestedAt),
      requestedBy: stringValue(value.requestedBy)
    };
  }
  if (mode && mode !== "scheduled") return undefined;
  const day = stringValue(maintenanceWindow?.day) as MarketplaceMaintenanceDay;
  const startTime = stringValue(maintenanceWindow?.startTime);
  const endTime = stringValue(maintenanceWindow?.endTime);
  const timeZone = stringValue(maintenanceWindow?.timeZone);
  if (
    !maintenanceDays.has(day)
    || !validTime(startTime)
    || !validTime(endTime)
    || startTime === endTime
    || !timeZone
  ) {
    return undefined;
  }
  try {
    new Intl.DateTimeFormat("en", { timeZone }).format();
  } catch {
    return undefined;
  }
  return {
    productId: stringValue(value.productId),
    projectId: stringValue(value.projectId),
    ...(installationId ? { installationId } : {}),
    enabled,
    releaseChannel: stringValue(value.releaseChannel),
    maintenanceWindow: {
      mode: "scheduled",
      day,
      startTime,
      endTime,
      timeZone
    },
    requestedAt: stringValue(value.requestedAt),
    requestedBy: stringValue(value.requestedBy)
  };
}

export function isMarketplaceMaintenanceDay(
  value: string
): value is MarketplaceMaintenanceDay {
  return maintenanceDays.has(value as MarketplaceMaintenanceDay);
}

export function validMarketplaceMaintenanceTime(value: string): boolean {
  return validTime(value);
}

export function marketplaceMaintenanceWindowContains(
  now: Date,
  window: MarketplaceAutoUpgradePolicy["maintenanceWindow"]
): boolean {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) return false;
  if (window.mode === "always_open") return true;
  const startMinutes = maintenanceTimeMinutes(window.startTime);
  const endMinutes = maintenanceTimeMinutes(window.endTime);
  if (
    startMinutes === undefined
    || endMinutes === undefined
    || startMinutes === endMinutes
  ) {
    return false;
  }
  const timeZone = window.timeZone.trim();
  if (!timeZone) return false;
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "long",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23"
    }).formatToParts(now);
  } catch {
    return false;
  }
  const values = new Map(parts.map((part) => [part.type, part.value]));
  const currentDay = maintenanceDayOrder.indexOf(
    values.get("weekday")?.toLowerCase() as MarketplaceMaintenanceDay
  );
  const configuredDay = maintenanceDayOrder.indexOf(window.day);
  const hour = Number(values.get("hour"));
  const minute = Number(values.get("minute"));
  if (
    currentDay < 0
    || configuredDay < 0
    || !Number.isInteger(hour)
    || !Number.isInteger(minute)
    || hour < 0
    || hour > 23
    || minute < 0
    || minute > 59
  ) {
    return false;
  }
  const currentMinutes = hour * 60 + minute;
  const dayOffset = (currentDay - configuredDay + maintenanceDayOrder.length)
    % maintenanceDayOrder.length;
  if (startMinutes < endMinutes) {
    return dayOffset === 0
      && currentMinutes >= startMinutes
      && currentMinutes < endMinutes;
  }
  return (
    (dayOffset === 0 && currentMinutes >= startMinutes)
    || (dayOffset === 1 && currentMinutes < endMinutes)
  );
}

export function marketplaceAutoUpgradeCandidates(
  policies: MarketplaceAutoUpgradePolicy[],
  productVersions: MarketplaceProductVersion[],
  installations: MarketplaceInstallation[],
  now = new Date(),
  options: { failedIdempotencyKeys?: ReadonlySet<string> } = {}
): MarketplaceAutoUpgradeCandidate[] {
  const candidates: MarketplaceAutoUpgradeCandidate[] = [];
  const seen = new Set<string>();
  const installedSources = installations.filter((installation) => installation.status === "installed");
  const effectiveScopedPolicies = new Map<string, MarketplaceAutoUpgradePolicy>();
  for (const installation of installedSources) {
    const policy = policies
      .filter((candidate) =>
        candidate.installationId
        && candidate.productId === installation.productId
        && candidate.projectId === installation.projectId
        && marketplaceInstallationLineageDistance(
          installations,
          candidate.installationId,
          installation.installationId,
        ) !== undefined
      )
      .sort((left, right) => {
        const leftDistance = marketplaceInstallationLineageDistance(
          installations,
          left.installationId!,
          installation.installationId,
        )!;
        const rightDistance = marketplaceInstallationLineageDistance(
          installations,
          right.installationId!,
          installation.installationId,
        )!;
        return leftDistance - rightDistance || right.requestedAt.localeCompare(left.requestedAt);
      })[0];
    if (policy) {
      effectiveScopedPolicies.set(marketplaceInstallationPolicyKey(installation), policy);
    }
  }
  for (const policy of policies) {
    if (!policy.enabled || !marketplaceMaintenanceWindowContains(now, policy.maintenanceWindow)) {
      continue;
    }
    const targetVersion = productVersions
      .filter((version) =>
        version.productId === policy.productId
        && marketplaceReleaseChannelAccepts(policy.releaseChannel, version.releaseChannel)
        && version.status === "available"
      )
      .sort((left, right) =>
        compareMarketplaceProductVersion(right.version, left.version)
        || right.publishedAt.localeCompare(left.publishedAt)
      )[0];
    if (!targetVersion) continue;
    const sources = installedSources
      .filter((installation) =>
        installation.productId === policy.productId
        && installation.projectId === policy.projectId
        && (policy.installationId
          ? effectiveScopedPolicies.get(marketplaceInstallationPolicyKey(installation)) === policy
          : !effectiveScopedPolicies.has(marketplaceInstallationPolicyKey(installation)))
      )
      .sort((left, right) => left.installationId.localeCompare(right.installationId));
    for (const sourceInstallation of sources) {
      if (compareMarketplaceProductVersion(targetVersion.version, sourceInstallation.version) <= 0) {
        continue;
      }
      const candidate: MarketplaceAutoUpgradeCandidate = {
        policy,
        sourceInstallation,
        targetVersion
      };
      const idempotencyKey = marketplaceAutoUpgradeIdempotencyKey(candidate);
      if (options.failedIdempotencyKeys?.has(idempotencyKey)) continue;
      if (installations.some((installation) =>
        installation.projectId === sourceInstallation.projectId
        && installation.productId === sourceInstallation.productId
        && installation.version === targetVersion.version
        && installation.transition?.sourceInstallationId === sourceInstallation.installationId
        && ["installing", "installed", "uninstalling", "failed"].includes(installation.status)
      )) {
        continue;
      }
      const key = `${sourceInstallation.installationId}\u0000${targetVersion.version}`;
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push(candidate);
    }
  }
  return candidates.sort((left, right) =>
    left.sourceInstallation.projectId.localeCompare(right.sourceInstallation.projectId)
    || left.sourceInstallation.productId.localeCompare(right.sourceInstallation.productId)
    || left.sourceInstallation.installationId.localeCompare(right.sourceInstallation.installationId)
    || compareMarketplaceProductVersion(left.targetVersion.version, right.targetVersion.version)
  );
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

function marketplaceInstallationPolicyKey(installation: MarketplaceInstallation): string {
  return `${installation.projectId}\u0000${installation.productId}\u0000${installation.installationId}`;
}

/**
 * Official Marketplace channels are hierarchical: Release tracks every
 * standard channel, Pre-Stable tracks Pre-Stable and Stable, and Stable tracks
 * only Stable. Historical Development/Beta/Test values remain readable through
 * aliases, while unknown provider-defined channels stay exact-match.
 */
export function marketplaceReleaseChannelAccepts(
  trackedChannel: string,
  candidateChannel: string
): boolean {
  const tracked = trackedChannel.trim();
  const candidate = candidateChannel.trim();
  const trackedKey = legacyReleaseChannelAliases.get(tracked.toLowerCase()) ?? tracked.toLowerCase();
  const candidateKey = legacyReleaseChannelAliases.get(candidate.toLowerCase()) ?? candidate.toLowerCase();
  const trackedStability = releaseChannelStability.get(trackedKey);
  const candidateStability = releaseChannelStability.get(candidateKey);
  if (trackedStability === undefined || candidateStability === undefined) {
    return tracked === candidate;
  }
  return candidateStability >= trackedStability;
}

export function marketplaceAutoUpgradeIdempotencyKey(
  candidate: MarketplaceAutoUpgradeCandidate
): string {
  const digest = createHash("sha256")
    .update(JSON.stringify({
      projectId: candidate.sourceInstallation.projectId,
      productId: candidate.sourceInstallation.productId,
      sourceInstallationId: candidate.sourceInstallation.installationId,
      targetVersion: candidate.targetVersion.version
    }))
    .digest("hex");
  return `marketplace-auto-upgrade:${digest}`;
}

function validTime(value: string): boolean {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(value);
}

function maintenanceTimeMinutes(value: string): number | undefined {
  if (!validTime(value)) return undefined;
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
}

function recordValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
