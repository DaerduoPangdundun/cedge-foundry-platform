import type { LogicDraftRecord, LogicDraftUpsertRequest, LogicFunctionDefinition } from "#shared/logic";
import { persistenceNamespace } from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { nextFunctionPreviewVersion, normalizeFunctionBranchContext } from "../functions/platform_logic_function_branching.js";
import { functionSignatureCompatibilityProblems, parseFunctionVersion } from "../functions/platform_logic_function_management.js";
import { resolvePersistedLogicFunctionVersion } from "../functions/platform_logic_function_versions.js";
import { LogicServiceError } from "../models/platform_logic_errors.js";

export async function advanceAipLogicDraftVersion<T extends LogicDraftUpsertRequest>(
  request: T,
  existing: LogicDraftRecord | null,
  persistence: PlatformPersistenceService | undefined,
  storage: PlatformStorageOptions,
  tenantScope: PlatformTenantScope
): Promise<T> {
  if (request.advanceAipLogicVersion !== true) return request;
  if (request.status !== "publish_ready" || !isAipLogicDefinition(request.definition)) {
    throw new LogicServiceError("Automatic AIP Logic versions require an AIP Logic publication", 400);
  }
  if (!existing?.publishedFunctionId) return request;
  const branch = normalizeFunctionBranchContext(request.branch ?? existing.branch, request.definition);
  const previous = await resolvePersistedLogicFunctionVersion(persistence, storage, existing.publishedFunctionId, {
    tenantScope, branchName: branch?.branchName, versionTarget: branch?.versionTarget
  });
  const current = previous && parseFunctionVersion(previous.version);
  const binding = previous?.definition.projectBinding;
  if (!previous || !current || !isAipLogicDefinition(previous.definition) || binding?.projectId !== existing.projectId
    || binding?.resourceId !== existing.resourceId || previous.branch?.branchName !== branch?.branchName
    || previous.branch?.versionTarget !== branch?.versionTarget) {
    throw new LogicServiceError("The current published AIP Logic version is unavailable", 409);
  }
  const breaking = functionSignatureCompatibilityProblems(previous.definition, request.definition).length > 0;
  if (branch && breaking) {
    throw new LogicServiceError("Breaking AIP Logic changes require a new branch version target", 409);
  }
  const next = branch
    ? await availablePreviewVersion(previous.version, branch.versionTarget, previous.functionId, persistence, storage, tenantScope)
    : breaking ? `${current.major + 1}.0.0` : `${current.major}.${current.minor}.${current.patch + 1}`;
  return { ...request, definition: { ...request.definition, version: next } };
}

function isAipLogicDefinition({ source, runtime }: LogicFunctionDefinition): boolean {
  return (!source || source.kind === "aip_logic") && (!runtime || runtime.kind === "aip_logic");
}

async function availablePreviewVersion(
  current: string,
  target: string,
  functionId: string,
  persistence: PlatformPersistenceService | undefined,
  storage: PlatformStorageOptions,
  tenantScope: PlatformTenantScope
): Promise<string> {
  const versions = persistence?.logicDrafts;
  if (!versions) throw new LogicServiceError("AIP Logic version persistence is unavailable", 503);
  const namespace = persistenceNamespace(storage.namespace);
  let version = nextFunctionPreviewVersion(current, target);
  while (await versions.getFunctionVersion(namespace, functionId, version, tenantScope)) {
    version = nextFunctionPreviewVersion(version, target);
  }
  return version;
}
