import { isDeepStrictEqual } from "node:util";
import type {
  LogicDraftRecord,
  LogicFunctionDefinition,
  LogicFunctionReleaseMetadata,
  LogicFunctionRuntimeConfiguration,
  LogicFunctionVersionRecord
} from "#shared/logic";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { LogicServiceError } from "../models/platform_logic_errors.js";
import {
  compareFunctionVersions,
  functionSignatureCompatibilityProblems,
  parseFunctionVersion
} from "./platform_logic_function_management.js";
import {
  functionVersionBranchMetadata,
  resolveFunctionBranchVersion,
  visibleFunctionVersions,
  type LogicFunctionBranchDraftContext
} from "./platform_logic_function_branching.js";

export async function getPersistedLogicFunctionVersion(
  persistence: PlatformPersistenceService | undefined,
  storage: PlatformStorageOptions,
  functionId: string,
  version: string,
  tenantScope: PlatformTenantScope = {},
  branchName?: string
): Promise<LogicFunctionVersionRecord | null> {
  if (!persistence) {
    return null;
  }
  if (!persistence.logicDrafts) {
    throw new LogicServiceError("PostgreSQL Logic function version persistence is required", 503);
  }
  const record = await persistence.logicDrafts.getFunctionVersion(
    persistenceNamespace(storage.namespace),
    functionId,
    version,
    platformTenantScope(tenantScope)
  );
  if (!record) return null;
  return visibleFunctionVersions([record], branchName).at(0) ?? null;
}

export async function listPersistedLogicFunctionVersions(
  persistence: PlatformPersistenceService | undefined,
  storage: PlatformStorageOptions,
  functionId: string,
  tenantScope: PlatformTenantScope = {},
  branchName?: string
): Promise<LogicFunctionVersionRecord[]> {
  if (!persistence) return [];
  if (!persistence.logicDrafts) {
    throw new LogicServiceError("PostgreSQL Logic function version persistence is required", 503);
  }
  const versions = await persistence.logicDrafts.listFunctionVersions(
    persistenceNamespace(storage.namespace),
    functionId,
    500,
    platformTenantScope(tenantScope)
  );
  return visibleFunctionVersions(versions, branchName);
}

export async function immutableFunctionVersionWriteOperation(
  persistence: PlatformPersistenceService | undefined,
  storage: PlatformStorageOptions,
  definition: LogicFunctionDefinition,
  publishedAt: string,
  publishedBy: string,
  tenantScope: PlatformTenantScope = {},
  branchContext?: LogicFunctionBranchDraftContext,
  release?: LogicFunctionReleaseMetadata
): Promise<PlatformPersistenceWriteOperation> {
  if (!persistence) {
    throw new LogicServiceError("PostgreSQL persistence is required for Logic function publication", 503);
  }
  if (!persistence.logicDrafts) {
    throw new LogicServiceError("PostgreSQL Logic function version persistence is required", 503);
  }
  const namespace = persistenceNamespace(storage.namespace);
  const tenant = platformTenantScope(tenantScope);
  const existing = await persistence.logicDrafts.getFunctionVersion(
    namespace,
    definition.id,
    definition.version,
    tenant
  );
  const versions = await persistence.logicDrafts.listFunctionVersions(
    namespace,
    definition.id,
    500,
    tenant
  );
  const branch = functionVersionBranchMetadata(branchContext, versions);
  const visibleVersions = visibleFunctionVersions(versions, branch?.branchName);
  const payload: LogicFunctionVersionRecord = {
    functionId: definition.id,
    familyId: definition.familyId ?? definition.id,
    version: definition.version,
    definition,
    ...(branch ? { branch } : {}),
    release: release ?? functionReleaseMetadata(definition),
    ...versionRuntimeConfiguration(definition, visibleVersions, publishedAt, publishedBy),
    publishedAt,
    publishedBy
  };
  if (existing) {
    if (!isDeepStrictEqual(existing.definition, definition)) {
      throw new LogicServiceError(
        `logic function version is immutable: ${definition.id}@${definition.version}`,
        409
      );
    }
    return {
      kind: "logic-function-version.publish",
      namespace,
      ...tenant,
      version: existing
    };
  }
  return {
    kind: "logic-function-version.publish",
    namespace,
    ...tenant,
    version: payload
  };
}

export function logicDraftWithPublishedRuntimeConfiguration(
  draft: LogicDraftRecord,
  operation: PlatformPersistenceWriteOperation | undefined
): LogicDraftRecord {
  if (operation?.kind !== "logic-function-version.publish" || !operation.version.runtimeConfiguration) {
    return draft;
  }
  return {
    ...draft,
    definition: { ...draft.definition, runtimeConfiguration: operation.version.runtimeConfiguration }
  };
}

function functionReleaseMetadata(
  definition: LogicFunctionDefinition
): LogicFunctionReleaseMetadata {
  const artifact = definition.source?.artifact;
  return {
    kind: "publish",
    ...(artifact ? {
      buildId: artifact.buildId,
      artifactSha256: artifact.artifactSha256
    } : {})
  };
}

export async function resolvePersistedLogicFunctionVersion(
  persistence: PlatformPersistenceService | undefined,
  storage: PlatformStorageOptions,
  functionId: string,
  options: {
    branchName?: string;
    requestedVersion?: string;
    requestedRange?: string;
    versionTarget?: string;
    tenantScope?: PlatformTenantScope;
  }
): Promise<LogicFunctionVersionRecord | null> {
  const versions = await listPersistedLogicFunctionVersions(
    persistence,
    storage,
    functionId,
    options.tenantScope,
    options.branchName
  );
  return resolveFunctionBranchVersion(versions, options);
}

export function effectiveLogicFunctionVersion(
  record: LogicFunctionVersionRecord
): LogicFunctionVersionRecord {
  if (!record.runtimeConfiguration) return record;
  return {
    ...record,
    definition: {
      ...record.definition,
      runtimeConfiguration: record.runtimeConfiguration
    }
  };
}

export async function persistLogicFunctionVersionRuntimeConfiguration(
  persistence: PlatformPersistenceService | undefined,
  storage: PlatformStorageOptions,
  functionId: string,
  version: string,
  runtimeConfiguration: LogicFunctionRuntimeConfiguration,
  tenantScope: PlatformTenantScope = {}
): Promise<LogicFunctionVersionRecord> {
  if (!persistence) {
    throw new LogicServiceError("PostgreSQL persistence is required for Logic function version configuration", 503);
  }
  if (!persistence.logicDrafts) {
    throw new LogicServiceError("PostgreSQL Logic function version persistence is required", 503);
  }
  const namespace = persistenceNamespace(storage.namespace);
  const tenant = platformTenantScope(tenantScope);
  const existing = await persistence.logicDrafts.getFunctionVersion(namespace, functionId, version, tenant);
  if (!existing) {
    throw new LogicServiceError(`logic function version not found: ${functionId}@${version}`, 404);
  }
  await persistence.writeBatch([{
    kind: "logic-function-version-configuration.upsert",
    namespace,
    ...tenant,
    functionId,
    version,
    runtimeConfiguration
  }]);
  return effectiveLogicFunctionVersion({
    ...existing,
    runtimeConfiguration
  });
}

function versionRuntimeConfiguration(
  definition: LogicFunctionDefinition,
  versions: LogicFunctionVersionRecord[],
  publishedAt: string,
  publishedBy: string
): Pick<LogicFunctionVersionRecord, "runtimeConfiguration" | "compatibility"> {
  const priorVersions = versions
    .filter((record) => compareFunctionVersions(record.version, definition.version) < 0)
    .sort((left, right) => compareFunctionVersions(right.version, left.version));
  const previous = priorVersions[0];
  const compatibility = previous ? {
    comparedToVersion: previous.version,
    compatible: functionSignatureCompatibilityProblems(previous.definition, definition).length === 0,
    problems: functionSignatureCompatibilityProblems(previous.definition, definition)
  } : {
    compatible: true,
    problems: []
  };
  const parsed = parseFunctionVersion(definition.version);
  const inheritanceSource = parsed?.prerelease
    ? previous
    : priorVersions.find((record) => !parseFunctionVersion(record.version)?.prerelease);
  const inherited = supportsConfigurationInheritance(definition)
    ? inheritanceSource?.runtimeConfiguration ?? inheritanceSource?.definition.runtimeConfiguration
    : undefined;
  const declared = definition.runtimeConfiguration;
  if (!declared && !inherited) return { compatibility };
  if (declared && (!inherited || !sameConfigurationValues(declared, inherited))) {
    return {
      compatibility,
      runtimeConfiguration: {
        ...declared,
        source: "version_override",
        updatedAt: declared.updatedAt ?? publishedAt,
        updatedBy: declared.updatedBy ?? publishedBy
      }
    };
  }
  const source = inherited ?? declared;
  return {
    compatibility,
    ...(source && inheritanceSource ? {
      runtimeConfiguration: {
        ...configurationValues(source),
        source: "inherited",
        inheritedFromVersion: inheritanceSource.version,
        updatedAt: publishedAt,
        updatedBy: publishedBy
      }
    } : {})
  };
}

function supportsConfigurationInheritance(definition: LogicFunctionDefinition): boolean {
  const runtime = definition.runtime;
  if (!runtime) return false;
  if (runtime.configurationInheritance?.supported !== undefined) {
    return runtime.configurationInheritance.supported;
  }
  if (runtime.kind === "typescript_v2") return true;
  const templateVersion = runtime.configurationInheritance?.templateVersion;
  if (!templateVersion) return false;
  if (runtime.kind === "typescript_v1") {
    return compareFunctionVersions(templateVersion, "3.512.0") >= 0;
  }
  if (runtime.kind === "python") {
    return compareFunctionVersions(templateVersion, "0.423.0") >= 0;
  }
  return false;
}

function sameConfigurationValues(
  left: LogicFunctionRuntimeConfiguration,
  right: LogicFunctionRuntimeConfiguration
): boolean {
  return isDeepStrictEqual(configurationValues(left), configurationValues(right));
}

function configurationValues(
  configuration: LogicFunctionRuntimeConfiguration
): LogicFunctionRuntimeConfiguration {
  const {
    source: _source,
    inheritedFromVersion: _inheritedFromVersion,
    updatedAt: _updatedAt,
    updatedBy: _updatedBy,
    ...values
  } = configuration;
  return values;
}
