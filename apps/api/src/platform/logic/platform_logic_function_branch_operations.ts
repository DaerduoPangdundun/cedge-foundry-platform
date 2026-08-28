import type {
  LogicDraftResponse,
  LogicDraftUpsertRequest,
  LogicFunctionBranchOperationRequest,
  LogicFunctionId,
  LogicFunctionVersionRecord
} from "#shared/logic";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";
import type { PlatformProjectContextFilters } from "../projects/project_context_filtering.js";
import { LogicServiceError } from "./platform_logic_errors.js";
import {
  compareFunctionVersions,
  parseFunctionVersion
} from "./platform_logic_function_management.js";
import { listPersistedLogicFunctionVersions } from "./platform_logic_function_versions.js";
import { findPersistedPublishedLogicDraft } from "./platform_logic_published_drafts.js";

export interface PlatformLogicFunctionBranchOperations {
  rebaseFunctionBranch(
    functionId: LogicFunctionId,
    request: LogicFunctionBranchOperationRequest,
    actor: string,
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<LogicDraftResponse>;
  mergeFunctionBranch(
    functionId: LogicFunctionId,
    request: LogicFunctionBranchOperationRequest,
    actor: string,
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<LogicDraftResponse>;
}

export async function functionBranchRebaseDraftRequest(
  persistence: PlatformPersistenceService | undefined,
  storage: PlatformStorageOptions,
  functionId: string,
  request: LogicFunctionBranchOperationRequest,
  tenantScope: PlatformTenantScope
): Promise<LogicDraftUpsertRequest> {
  const selected = await selectedBranchVersion(
    persistence,
    storage,
    functionId,
    request,
    tenantScope
  );
  if (!selected.branch?.rebaseRequired) {
    throw new LogicServiceError("Function branch is already based on the latest main version", 409);
  }
  const mainVersions = await listPersistedLogicFunctionVersions(
    persistence,
    storage,
    functionId,
    tenantScope
  );
  const latestMain = latestStableVersion(mainVersions);
  if (!latestMain) {
    throw new LogicServiceError("Function branch cannot rebase without a stable main version", 409);
  }
  const previewVersion = nextPreviewVersion(selected.version, request.versionTarget);
  return branchDraftRequest(functionId, selected, request, {
    version: previewVersion,
    baseMainVersion: latestMain.version
  });
}

export async function functionBranchMergeDraftRequest(
  appRoot: string,
  persistence: PlatformPersistenceService | undefined,
  storage: PlatformStorageOptions,
  functionId: string,
  request: LogicFunctionBranchOperationRequest,
  tenantScope: PlatformTenantScope
): Promise<LogicDraftUpsertRequest> {
  const selected = await selectedBranchVersion(
    persistence,
    storage,
    functionId,
    request,
    tenantScope
  );
  if (selected.branch?.mergeReady !== true) {
    const reasons = selected.branch?.mergeBlockedReasons?.join(", ") || "branch is not merge-ready";
    throw new LogicServiceError(`Function branch merge blocked: ${reasons}`, 409);
  }
  const mainDraft = await findPersistedPublishedLogicDraft(
    appRoot,
    storage,
    persistence,
    functionId,
    tenantScope
  );
  if (!mainDraft || mainDraft.branch) {
    throw new LogicServiceError("Function branch merge requires a published main Function family", 409);
  }
  return {
    draftId: mainDraft.draftId,
    ...projectBindingFields(selected),
    status: "publish_ready",
    title: selected.definition.title,
    definition: {
      ...selected.definition,
      id: functionId,
      familyId: functionId,
      version: request.versionTarget,
      status: "stable"
    },
    validationProblems: []
  };
}

async function selectedBranchVersion(
  persistence: PlatformPersistenceService | undefined,
  storage: PlatformStorageOptions,
  functionId: string,
  request: LogicFunctionBranchOperationRequest,
  tenantScope: PlatformTenantScope
): Promise<LogicFunctionVersionRecord> {
  const branchName = request.branchName?.trim();
  const versionTarget = request.versionTarget?.trim();
  if (!branchName || !versionTarget) {
    throw new LogicServiceError("Function branchName and versionTarget are required", 400);
  }
  const versions = await listPersistedLogicFunctionVersions(
    persistence,
    storage,
    functionId,
    tenantScope,
    branchName
  );
  const selected = versions
    .filter((record) =>
      record.branch?.branchName === branchName
      && record.branch.versionTarget === versionTarget
    )
    .sort((left, right) => compareFunctionVersions(right.version, left.version))[0];
  if (!selected) {
    throw new LogicServiceError(
      `Function branch target not found: ${functionId} ${branchName} -> ${versionTarget}`,
      404
    );
  }
  return selected;
}

function branchDraftRequest(
  functionId: string,
  selected: LogicFunctionVersionRecord,
  request: LogicFunctionBranchOperationRequest,
  next: { version: string; baseMainVersion: string }
): LogicDraftUpsertRequest {
  return {
    draftId: branchDraftId(functionId, request.branchName, next.version),
    ...projectBindingFields(selected),
    branch: {
      branchName: request.branchName,
      versionTarget: request.versionTarget,
      baseMainVersion: next.baseMainVersion
    },
    status: "publish_ready",
    title: selected.definition.title,
    definition: {
      ...selected.definition,
      id: functionId,
      familyId: functionId,
      version: next.version,
      status: "preview"
    },
    validationProblems: []
  };
}

function nextPreviewVersion(currentVersion: string, versionTarget: string): string {
  const current = parseFunctionVersion(currentVersion);
  const target = parseFunctionVersion(versionTarget);
  if (!current?.prerelease || !target || target.prerelease) {
    throw new LogicServiceError("Function branch requires a prerelease and stable version target", 409);
  }
  const identifiers = current.prerelease.split(".");
  const last = identifiers.at(-1);
  if (last && /^\d+$/.test(last)) {
    identifiers[identifiers.length - 1] = String(Number(last) + 1);
  } else {
    identifiers.push("1");
  }
  return `${target.major}.${target.minor}.${target.patch}-${identifiers.join(".")}`;
}

function latestStableVersion(
  versions: readonly LogicFunctionVersionRecord[]
): LogicFunctionVersionRecord | undefined {
  return [...versions]
    .filter((record) => !record.branch && !parseFunctionVersion(record.version)?.prerelease)
    .sort((left, right) => compareFunctionVersions(right.version, left.version))[0];
}

function projectBindingFields(
  record: LogicFunctionVersionRecord
): Pick<LogicDraftUpsertRequest, "projectId" | "resourceId"> {
  return {
    projectId: record.definition.projectBinding?.projectId,
    resourceId: record.definition.projectBinding?.resourceId
  };
}

function branchDraftId(functionId: string, branchName: string, version: string): string {
  const token = `${functionId}-${branchName}-${version}`
    .replace(/[^a-zA-Z0-9_.-]/g, "-")
    .slice(-110);
  return `branch-${token}`;
}
