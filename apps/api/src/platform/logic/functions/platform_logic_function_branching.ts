import type {
  LogicDraftRecord,
  LogicFunctionBranchMetadata,
  LogicFunctionDefinition,
  LogicFunctionVersionRecord
} from "#shared/logic";
import {
  compareFunctionVersions,
  functionVersionSatisfiesRange,
  parseFunctionVersion
} from "./platform_logic_function_management.js";
import { LogicServiceError } from "../models/platform_logic_errors.js";

const BRANCH_NAME_PATTERN = /^(?!\/)(?!.*(?:^|\/)\.\.?($|\/))[A-Za-z0-9](?:[A-Za-z0-9._/-]{0,126}[A-Za-z0-9])?$/;

export type LogicFunctionBranchDraftContext = Omit<
  LogicFunctionBranchMetadata,
  "branchedPrerelease" | "rebaseRequired" | "newerMainVersions" | "mergeReady" | "mergeBlockedReasons"
>;

export function normalizeFunctionBranchContext(
  value: LogicFunctionBranchDraftContext | undefined,
  definition: LogicFunctionDefinition
): LogicFunctionBranchDraftContext | undefined {
  if (!value) return undefined;
  const branchName = value.branchName?.trim();
  const versionTarget = value.versionTarget?.trim();
  const baseMainVersion = value.baseMainVersion?.trim() || undefined;
  if (!branchName || isMainBranch(branchName) || !BRANCH_NAME_PATTERN.test(branchName)) {
    throw new LogicServiceError("branched Function publication requires a valid non-main branchName", 400);
  }
  if (definition.runtime?.kind !== "aip_logic" && definition.runtime?.kind !== "typescript_v1") {
    throw new LogicServiceError(
      `branched Function publication is not supported for runtime ${definition.runtime?.kind ?? "unknown"}`,
      409
    );
  }
  const target = versionTarget && parseFunctionVersion(versionTarget);
  if (!target || target.prerelease) {
    throw new LogicServiceError("branched Function versionTarget must be a stable semantic version", 400);
  }
  const preview = parseFunctionVersion(definition.version);
  if (!preview?.prerelease) {
    throw new LogicServiceError("branched Function publication requires an unstable prerelease version", 400);
  }
  if (
    preview.major !== target.major
    || preview.minor !== target.minor
    || preview.patch !== target.patch
  ) {
    throw new LogicServiceError(
      `branched Function prerelease ${definition.version} must target ${versionTarget}`,
      409
    );
  }
  if (baseMainVersion) {
    const base = parseFunctionVersion(baseMainVersion);
    if (!base || base.prerelease) {
      throw new LogicServiceError("branched Function baseMainVersion must be a stable semantic version", 400);
    }
  }
  return {
    branchName,
    versionTarget,
    ...(baseMainVersion ? { baseMainVersion } : {})
  };
}

export function functionVersionBranchMetadata(
  context: LogicFunctionBranchDraftContext | undefined,
  mainVersions: readonly LogicFunctionVersionRecord[]
): LogicFunctionBranchMetadata | undefined {
  if (!context) return undefined;
  const latestMain = mainVersions
    .filter((record) => !record.branch && !parseFunctionVersion(record.version)?.prerelease)
    .sort((left, right) => compareFunctionVersions(right.version, left.version))[0];
  return {
    branchName: context.branchName,
    versionTarget: context.versionTarget,
    ...(context.baseMainVersion ?? latestMain?.version
      ? { baseMainVersion: context.baseMainVersion ?? latestMain?.version }
      : {}),
    branchedPrerelease: true
  };
}

export function visibleFunctionVersions(
  versions: readonly LogicFunctionVersionRecord[],
  branchName?: string
): LogicFunctionVersionRecord[] {
  const normalizedBranch = branchName?.trim();
  if (!normalizedBranch || isMainBranch(normalizedBranch)) {
    return versions.filter((record) => !record.branch);
  }
  const branchVersions = versions.filter((record) => record.branch?.branchName === normalizedBranch);
  if (!branchVersions.length) return [];
  const newestBranchRecord = [...branchVersions]
    .sort((left, right) => compareFunctionVersions(right.version, left.version))[0]!;
  const baseMainVersion = newestBranchRecord.branch?.baseMainVersion;
  const mainVersions = versions.filter((record) =>
    !record.branch
    && (!baseMainVersion || compareFunctionVersions(record.version, baseMainVersion) <= 0)
  );
  const newerMainVersions = baseMainVersion
    ? versions
      .filter((record) => !record.branch && compareFunctionVersions(record.version, baseMainVersion) > 0)
      .map((record) => record.version)
      .sort(compareFunctionVersions)
    : [];
  const publishedMainVersions = new Set(
    versions
      .filter((record) => !record.branch && !parseFunctionVersion(record.version)?.prerelease)
      .map((record) => record.version)
  );
  return [...mainVersions, ...branchVersions.map((record) => ({
    ...record,
    branch: {
      ...record.branch!,
      rebaseRequired: newerMainVersions.length > 0,
      ...(newerMainVersions.length ? { newerMainVersions } : {}),
      ...functionBranchMergeMetadata(
        newerMainVersions.length > 0,
        publishedMainVersions.has(record.branch!.versionTarget)
      )
    }
  }))];
}

function functionBranchMergeMetadata(
  rebaseRequired: boolean,
  versionTargetPublished: boolean
): Pick<LogicFunctionBranchMetadata, "mergeReady" | "mergeBlockedReasons"> {
  const mergeBlockedReasons: NonNullable<LogicFunctionBranchMetadata["mergeBlockedReasons"]> = [];
  if (rebaseRequired) mergeBlockedReasons.push("rebase_required");
  if (versionTargetPublished) mergeBlockedReasons.push("version_target_published");
  return {
    mergeReady: mergeBlockedReasons.length === 0,
    ...(mergeBlockedReasons.length ? { mergeBlockedReasons } : {})
  };
}

export function resolveFunctionBranchVersion(
  versions: readonly LogicFunctionVersionRecord[],
  options: {
    branchName?: string;
    requestedVersion?: string;
    requestedRange?: string;
    versionTarget?: string;
  }
): LogicFunctionVersionRecord | null {
  const visible = visibleFunctionVersions(versions, options.branchName);
  if (options.requestedVersion) {
    return visible.find((record) => record.version === options.requestedVersion) ?? null;
  }
  if (options.requestedRange) {
    return visible
      .filter((record) => functionVersionSatisfiesRange(record.version, options.requestedRange!))
      .sort((left, right) => compareFunctionVersions(right.version, left.version))[0]
      ?? null;
  }
  const candidates = options.versionTarget
    ? visible.filter((record) => record.branch?.versionTarget === options.versionTarget)
    : visible.filter((record) => Boolean(record.branch));
  return [...candidates].sort((left, right) => compareFunctionVersions(right.version, left.version))[0]
    ?? [...visible].sort((left, right) => compareFunctionVersions(right.version, left.version))[0]
    ?? null;
}

export function nextFunctionPreviewVersion(currentVersion: string, versionTarget: string): string {
  const current = parseFunctionVersion(currentVersion);
  const target = parseFunctionVersion(versionTarget);
  if (!current?.prerelease || !target || target.prerelease) {
    throw new LogicServiceError("Function branch requires a prerelease and stable version target", 409);
  }
  const identifiers = current.prerelease.split(".");
  const last = identifiers.at(-1);
  if (last && /^\d+$/.test(last)) {
    identifiers[identifiers.length - 1] = (BigInt(last) + 1n).toString();
  } else {
    identifiers.push("1");
  }
  return `${target.major}.${target.minor}.${target.patch}-${identifiers.join(".")}`;
}

export function isMainBranch(branchName: string): boolean {
  return branchName === "main" || branchName === "master";
}

export function functionBranchName(scope: unknown): string | undefined {
  if (!scope || typeof scope !== "object" || !("branchName" in scope)) return undefined;
  const value = (scope as { branchName?: unknown }).branchName;
  return typeof value === "string" && value.trim() && !isMainBranch(value.trim())
    ? value.trim()
    : undefined;
}

export function functionVersionTarget(scope: unknown): string | undefined {
  if (!scope || typeof scope !== "object" || !("versionTarget" in scope)) return undefined;
  const value = (scope as { versionTarget?: unknown }).versionTarget;
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function functionDraftVisibleOnBranch(
  draft: Pick<LogicDraftRecord, "branch">,
  branchName?: string
): boolean {
  return branchName
    ? !draft.branch || draft.branch.branchName === branchName
    : !draft.branch;
}
