import { createHash } from "node:crypto";
import type {
  CodeBuildArtifact,
  CodeBuildExecutionResponse
} from "#shared/code";
import type {
  LogicFunctionDefinition,
  LogicFunctionDeploymentConfiguration,
  LogicFunctionDeploymentRecord
} from "#shared/logic";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformLogicFunctionDeploymentPersistence } from "../../../core/persistence/platform_logic_function_deployment_persistence.js";
import { persistenceNamespace } from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { LogicServiceError } from "../models/platform_logic_errors.js";
import {
  assertFunctionBuildReference,
  type LogicDeployedArtifactExecutionRequest,
  type LogicIsolatedArtifactExecutor
} from "../execution/platform_logic_isolated_execution.js";

const ENVIRONMENT_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

export interface LogicFunctionDeploymentRuntime {
  inspect?(
    deployment: LogicFunctionDeploymentRecord,
    context: LogicFunctionDeploymentRuntimeContext
  ): Promise<{ running: boolean; runtimeId?: string; replicas: number }>;
  start(
    deployment: LogicFunctionDeploymentRecord,
    definition: LogicFunctionDefinition,
    context: LogicFunctionDeploymentRuntimeContext
  ): Promise<{ runtimeId: string; replicas: number }>;
  stop(
    deployment: LogicFunctionDeploymentRecord,
    context: LogicFunctionDeploymentRuntimeContext
  ): Promise<void>;
  execute(
    deployment: LogicFunctionDeploymentRecord,
    definition: LogicFunctionDefinition,
    request: LogicDeployedArtifactExecutionRequest,
    context: LogicFunctionDeploymentRuntimeContext
  ): Promise<CodeBuildExecutionResponse>;
}

export interface LogicFunctionDeploymentRuntimeContext {
  tenantScope: PlatformTenantScope;
  /**
   * The immutable artifact descriptor is carried only over the trusted
   * control-plane channel. It is intentionally not copied into the public
   * deployment record.
   */
  artifact?: CodeBuildArtifact;
}

export async function requireRunningLogicFunctionDeployment(options: {
  persistence: PlatformPersistenceService | undefined;
  storage: PlatformStorageOptions;
  definition: LogicFunctionDefinition;
  tenantScope?: PlatformTenantScope;
}): Promise<LogicFunctionDeploymentRecord> {
  const definition = options.definition;
  const source = definition.source;
  const artifact = source?.artifact;
  if (
    definition.runtime?.deployment !== "deployed"
    || source?.kind !== "code_repository"
    || !source.repositoryId
    || !artifact
  ) {
    throw new LogicServiceError("Function is not bound to a deployed Code Repository artifact", 409);
  }
  const deployment = await getLogicFunctionDeployment(
    options.persistence,
    options.storage,
    source.repositoryId,
    options.tenantScope
  );
  const replicas = deployment?.replicas;
  if (
    !deployment
    || deployment.desiredState !== "running"
    || deployment.observedState !== "running"
    || !deployment.runtimeId
    || !Number.isInteger(replicas)
    || replicas! < deployment.configuration.minReplicas
    || replicas! > deployment.configuration.maxReplicas
  ) {
    throw new LogicServiceError("deployed Function repository is not running", 503);
  }
  if (
    deployment.buildId !== artifact.buildId
    || deployment.artifactSha256 !== artifact.artifactSha256
    || deployment.functionVersions[definition.id] !== definition.version
  ) {
    throw new LogicServiceError(
      "running repository deployment does not contain the requested immutable Function version",
      409
    );
  }
  return deployment;
}

export async function getLogicFunctionDeployment(
  persistence: PlatformPersistenceService | undefined,
  storage: PlatformStorageOptions,
  repositoryId: string,
  tenantScope: PlatformTenantScope = {}
): Promise<LogicFunctionDeploymentRecord | null> {
  const store = requirePersistence(persistence);
  return requireDeploymentPersistence(store).getDeployment(
    persistenceNamespace(storage.namespace),
    repositoryId,
    platformTenantScope(tenantScope)
  );
}

export async function saveLogicFunctionDeployment(options: {
  persistence: PlatformPersistenceService | undefined;
  storage: PlatformStorageOptions;
  definition: LogicFunctionDefinition;
  configuration: LogicFunctionDeploymentConfiguration;
  start: boolean;
  actor: string;
  tenantScope?: PlatformTenantScope;
  artifactExecutor: LogicIsolatedArtifactExecutor;
  runtime?: LogicFunctionDeploymentRuntime;
}): Promise<LogicFunctionDeploymentRecord> {
  const persistence = requirePersistence(options.persistence);
  const definition = options.definition;
  const source = definition.source;
  const artifact = source?.artifact;
  if (
    definition.runtime?.deployment !== "deployed"
    || source?.kind !== "code_repository"
    || !source.repositoryId
    || !artifact
  ) {
    throw new LogicServiceError(
      "deployed Function configuration requires a deployed Code Repository Function version",
      409
    );
  }
  const configuration = normalizedDeploymentConfiguration(options.configuration);
  const build = await options.artifactExecutor.getBuild(artifact.buildId);
  assertFunctionBuildReference(definition, build);
  const tenant = platformTenantScope(options.tenantScope);
  const existing = await getLogicFunctionDeployment(
    persistence,
    options.storage,
    source.repositoryId,
    tenant
  );
  if (
    existing
    && !options.start
    && existing.observedState !== "stopped"
  ) {
    throw new LogicServiceError(
      "stop the repository deployment before saving a stopped configuration",
      409
    );
  }
  if (
    existing
    && (
      existing.buildId !== artifact.buildId
      || existing.artifactSha256 !== artifact.artifactSha256
    )
    && existing.observedState === "running"
  ) {
    throw new LogicServiceError(
      "stop the repository deployment before selecting a different immutable build",
      409
    );
  }
  const now = new Date().toISOString();
  const base: LogicFunctionDeploymentRecord = {
    deploymentId: existing?.deploymentId ?? deploymentId(source.repositoryId),
    repositoryId: source.repositoryId,
    buildId: artifact.buildId,
    artifactSha256: artifact.artifactSha256,
    functionVersions: {
      ...(existing?.buildId === artifact.buildId ? existing.functionVersions : {}),
      [definition.id]: definition.version
    },
    configuration,
    desiredState: options.start ? "running" : "stopped",
    observedState: options.start ? "starting" : "stopped",
    revision: (existing?.revision ?? 0) + 1,
    createdAt: existing?.createdAt ?? now,
    createdBy: existing?.createdBy ?? options.actor,
    updatedAt: now,
    updatedBy: options.actor
  };
  await persistDeployment(persistence, options.storage, base, tenant, existing?.updatedAt);
  if (!options.start) return base;
  if (!options.runtime) {
    const failed = deploymentFailure(
      base,
      "deployment_runtime_unavailable",
      "No long-lived Function deployment runtime is attached."
    );
    await persistDeployment(persistence, options.storage, failed, tenant, base.updatedAt);
    return failed;
  }
  try {
    const started = await options.runtime.start(base, definition, {
      tenantScope: tenant,
      artifact: build.artifact!
    });
    if (
      !started.runtimeId?.trim()
      || !Number.isInteger(started.replicas)
      || started.replicas < configuration.minReplicas
      || started.replicas > configuration.maxReplicas
    ) {
      throw new Error("deployment runtime returned invalid identity or replica evidence");
    }
    const running: LogicFunctionDeploymentRecord = {
      ...base,
      observedState: "running",
      runtimeId: started.runtimeId,
      replicas: started.replicas,
      updatedAt: nextTimestamp(base.updatedAt)
    };
    await persistDeployment(persistence, options.storage, running, tenant, base.updatedAt);
    return running;
  } catch (error) {
    const failed = deploymentFailure(
      base,
      "deployment_start_failed",
      error instanceof Error ? error.message : String(error)
    );
    await persistDeployment(persistence, options.storage, failed, tenant, base.updatedAt);
    return failed;
  }
}

export async function stopLogicFunctionDeployment(options: {
  persistence: PlatformPersistenceService | undefined;
  storage: PlatformStorageOptions;
  repositoryId: string;
  actor: string;
  tenantScope?: PlatformTenantScope;
  runtime?: LogicFunctionDeploymentRuntime;
}): Promise<LogicFunctionDeploymentRecord> {
  const persistence = requirePersistence(options.persistence);
  const tenant = platformTenantScope(options.tenantScope);
  const existing = await getLogicFunctionDeployment(
    persistence,
    options.storage,
    options.repositoryId,
    tenant
  );
  if (!existing) throw new LogicServiceError("Function deployment not found", 404);
  const requiresRuntimeStop = existing.observedState !== "stopped"
    && !(
      existing.observedState === "failed"
      && existing.failureCode === "deployment_runtime_unavailable"
    );
  const stopping: LogicFunctionDeploymentRecord = {
    ...existing,
    desiredState: "stopped",
    observedState: requiresRuntimeStop ? "stopping" : "stopped",
    revision: existing.revision + 1,
    updatedAt: nextTimestamp(existing.updatedAt),
    updatedBy: options.actor
  };
  await persistDeployment(persistence, options.storage, stopping, tenant, existing.updatedAt);
  if (requiresRuntimeStop) {
    if (!options.runtime) {
      const failed = deploymentFailure(
        stopping,
        "deployment_runtime_unavailable",
        "Cannot confirm stop because the deployment runtime is not attached."
      );
      await persistDeployment(persistence, options.storage, failed, tenant, stopping.updatedAt);
      return failed;
    }
    try {
      await options.runtime.stop(existing, { tenantScope: tenant });
    } catch (error) {
      const failed = deploymentFailure(
        stopping,
        "deployment_stop_failed",
        error instanceof Error ? error.message : String(error)
      );
      await persistDeployment(persistence, options.storage, failed, tenant, stopping.updatedAt);
      return failed;
    }
  }
  const stopped: LogicFunctionDeploymentRecord = {
    ...stopping,
    observedState: "stopped",
    runtimeId: undefined,
    replicas: 0,
    failureCode: undefined,
    failureMessage: undefined,
    updatedAt: nextTimestamp(stopping.updatedAt)
  };
  await persistDeployment(persistence, options.storage, stopped, tenant, stopping.updatedAt);
  return stopped;
}

export function normalizedDeploymentConfiguration(
  input: LogicFunctionDeploymentConfiguration
): LogicFunctionDeploymentConfiguration {
  const cpuCores = boundedNumber(input.cpuCores, "cpuCores", 0.1, 8);
  const gpuCount = boundedInteger(input.gpuCount, "gpuCount", 0, 8);
  const memoryMb = boundedInteger(input.memoryMb, "memoryMb", 512, 65_536);
  const minReplicas = boundedInteger(input.minReplicas, "minReplicas", 1, 100);
  const maxReplicas = boundedInteger(input.maxReplicas, "maxReplicas", minReplicas, 100);
  if (!Array.isArray(input.environment) || input.environment.length > 100) {
    throw new LogicServiceError("deployment environment must contain at most 100 variables", 400);
  }
  const names = new Set<string>();
  const environment = input.environment.map((entry) => {
    const name = entry.name?.trim();
    const hasValue = typeof entry.value === "string";
    const hasSecret = typeof entry.secretRef === "string" && Boolean(entry.secretRef.trim());
    if (!ENVIRONMENT_NAME.test(name) || hasValue === hasSecret || names.has(name)) {
      throw new LogicServiceError(
        "deployment environment variables require unique valid names and exactly one value or secretRef",
        400
      );
    }
    names.add(name);
    if (hasValue && Buffer.byteLength(entry.value!) > 16_384) {
      throw new LogicServiceError(`deployment environment variable ${name} is too large`, 400);
    }
    return hasValue
      ? { name, value: entry.value }
      : { name, secretRef: entry.secretRef!.trim() };
  });
  return {
    cpuCores,
    gpuCount,
    memoryMb,
    minReplicas,
    maxReplicas,
    environment
  };
}

async function persistDeployment(
  persistence: PlatformPersistenceService,
  storage: PlatformStorageOptions,
  deployment: LogicFunctionDeploymentRecord,
  tenant: PlatformTenantScope,
  expectedUpdatedAt?: string
): Promise<void> {
  await requireDeploymentPersistence(persistence).upsertDeployment(
    persistenceNamespace(storage.namespace),
    tenant,
    deployment,
    expectedUpdatedAt
  );
}

function deploymentFailure(
  deployment: LogicFunctionDeploymentRecord,
  failureCode: string,
  failureMessage: string
): LogicFunctionDeploymentRecord {
  return {
    ...deployment,
    observedState: "failed",
    failureCode,
    failureMessage,
    updatedAt: nextTimestamp(deployment.updatedAt)
  };
}

function deploymentRecordId(repositoryId: string): string {
  return createHash("sha256").update(repositoryId).digest("hex");
}

function deploymentId(repositoryId: string): string {
  return `function-deployment-${deploymentRecordId(repositoryId).slice(0, 24)}`;
}

function boundedInteger(value: number, label: string, minimum: number, maximum: number): number {
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new LogicServiceError(`${label} must be between ${minimum} and ${maximum}`, 400);
  }
  return value;
}

function boundedNumber(value: number, label: string, minimum: number, maximum: number): number {
  if (!Number.isFinite(value) || value < minimum || value > maximum) {
    throw new LogicServiceError(`${label} must be between ${minimum} and ${maximum}`, 400);
  }
  return value;
}

function nextTimestamp(previous: string): string {
  const now = Date.now();
  const previousMs = Date.parse(previous);
  return new Date(Number.isFinite(previousMs) ? Math.max(now, previousMs + 1) : now).toISOString();
}

function requirePersistence(
  persistence: PlatformPersistenceService | undefined
): PlatformPersistenceService {
  if (!persistence) {
    throw new LogicServiceError("Function deployment persistence is required", 503);
  }
  return persistence;
}

function requireDeploymentPersistence(
  persistence: PlatformPersistenceService
): PlatformLogicFunctionDeploymentPersistence {
  if (!persistence.logicFunctionDeployments) {
    throw new LogicServiceError("Function deployment persistence is required", 503);
  }
  return persistence.logicFunctionDeployments;
}
