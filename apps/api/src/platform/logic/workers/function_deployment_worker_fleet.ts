import { randomUUID } from "node:crypto";
import type {
  CodeBuildArtifact,
  CodeBuildExecutionResponse
} from "#shared/code";
import type {
  LogicFunctionDefinition,
  LogicFunctionDeploymentRecord
} from "#shared/logic";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { mapWithConcurrency } from "../../../core/limits/platform_concurrency.js";
import type { LogicDeployedArtifactExecutionRequest } from "../execution/platform_logic_isolated_execution.js";

export const FUNCTION_DEPLOYMENT_FLEET_RECONCILE_CONCURRENCY = 4;
export const FUNCTION_DEPLOYMENT_FLEET_REPLICA_PROBE_CONCURRENCY = 8;
export const FUNCTION_DEPLOYMENT_FLEET_STOP_CONCURRENCY = 8;

export interface FunctionDeploymentWorkerArtifact {
  descriptor: CodeBuildArtifact;
  workspace: string;
  release(): Promise<void>;
}

export interface FunctionDeploymentWorkerArtifactProvider {
  prepare(
    deployment: LogicFunctionDeploymentRecord,
    descriptor: CodeBuildArtifact,
    tenantScope: PlatformTenantScope
  ): Promise<FunctionDeploymentWorkerArtifact>;
}

export interface FunctionDeploymentWorkerSecretResolver {
  resolve(ref: string, tenantScope: PlatformTenantScope): Promise<string | null>;
}

export interface FunctionDeploymentReplicaSpec {
  replicaId: string;
  deploymentId: string;
  runtimeKind: "typescript_v1" | "typescript_v2" | "python";
  entrypoints: string[];
  workspace: string;
  cpuCores: number;
  gpuCount: number;
  memoryMb: number;
  environment: Record<string, string>;
}

export interface FunctionDeploymentReplica {
  replicaId: string;
  execute(
    request: LogicDeployedArtifactExecutionRequest
  ): Promise<CodeBuildExecutionResponse>;
  health(): Promise<boolean>;
  stop(): Promise<void>;
}

export interface FunctionDeploymentReplicaRuntime {
  start(spec: FunctionDeploymentReplicaSpec): Promise<FunctionDeploymentReplica>;
}

interface FleetReplica {
  runtime: FunctionDeploymentReplica;
  inFlight: number;
  lastUsedAt: number;
}

interface Fleet {
  key: string;
  runtimeId: string;
  deployment: LogicFunctionDeploymentRecord;
  definition: LogicFunctionDefinition;
  artifact: FunctionDeploymentWorkerArtifact;
  environment: Record<string, string>;
  tenantScope: PlatformTenantScope;
  replicas: FleetReplica[];
}

export interface FunctionDeploymentWorkerFleetOptions {
  artifactProvider: FunctionDeploymentWorkerArtifactProvider;
  secretResolver: FunctionDeploymentWorkerSecretResolver;
  replicaRuntime: FunctionDeploymentReplicaRuntime;
  scaleDownIdleMs?: number;
  now?: () => number;
}

/**
 * Repository deployments are isolated by tenant and deployment identity. One
 * fleet can host every Function version from the immutable repository build.
 */
export class FunctionDeploymentWorkerFleet {
  readonly #artifactProvider: FunctionDeploymentWorkerArtifactProvider;
  readonly #secretResolver: FunctionDeploymentWorkerSecretResolver;
  readonly #replicaRuntime: FunctionDeploymentReplicaRuntime;
  readonly #scaleDownIdleMs: number;
  readonly #now: () => number;
  readonly #fleets = new Map<string, Fleet>();
  readonly #locks = new Map<string, Promise<void>>();

  constructor(options: FunctionDeploymentWorkerFleetOptions) {
    this.#artifactProvider = options.artifactProvider;
    this.#secretResolver = options.secretResolver;
    this.#replicaRuntime = options.replicaRuntime;
    this.#scaleDownIdleMs = boundedIdle(options.scaleDownIdleMs ?? 60_000);
    this.#now = options.now ?? Date.now;
  }

  async start(input: {
    deployment: LogicFunctionDeploymentRecord;
    definition: LogicFunctionDefinition;
    artifact: CodeBuildArtifact;
    tenantScope: PlatformTenantScope;
  }): Promise<{ runtimeId: string; replicas: number }> {
    return this.#exclusive(fleetKey(input.deployment, input.tenantScope), async () => {
      assertStartInput(input.deployment, input.definition, input.artifact);
      const key = fleetKey(input.deployment, input.tenantScope);
      const current = this.#fleets.get(key);
      if (current) {
        if (sameRelease(current, input.deployment, input.artifact)) {
          await this.#ensureHealthyMinimum(current);
          return { runtimeId: current.runtimeId, replicas: current.replicas.length };
        }
        await this.#stopFleet(current);
        this.#fleets.delete(key);
      }
      const environment = await resolveEnvironment(
        input.deployment,
        input.tenantScope,
        this.#secretResolver
      );
      const artifact = await this.#artifactProvider.prepare(
        input.deployment,
        input.artifact,
        input.tenantScope
      );
      const fleet: Fleet = {
        key,
        runtimeId: `functions-runtime:${randomUUID()}`,
        deployment: input.deployment,
        definition: input.definition,
        artifact,
        environment,
        tenantScope: input.tenantScope,
        replicas: []
      };
      try {
        while (fleet.replicas.length < input.deployment.configuration.minReplicas) {
          fleet.replicas.push(await this.#startReplica(fleet));
        }
        this.#fleets.set(key, fleet);
        return { runtimeId: fleet.runtimeId, replicas: fleet.replicas.length };
      } catch (error) {
        await this.#stopFleet(fleet);
        throw error;
      }
    });
  }

  async execute(input: {
    deployment: LogicFunctionDeploymentRecord;
    definition: LogicFunctionDefinition;
    execution: LogicDeployedArtifactExecutionRequest;
    tenantScope: PlatformTenantScope;
  }): Promise<CodeBuildExecutionResponse> {
    const key = fleetKey(input.deployment, input.tenantScope);
    const fleet = this.#fleets.get(key);
    if (!fleet) throw new Error("Function deployment is not present on this worker");
    assertExecutionInput(fleet, input.deployment, input.definition, input.execution);
    let replica = leastBusyReplica(fleet.replicas);
    if (
      replica
      && replica.inFlight > 0
      && fleet.replicas.length < fleet.deployment.configuration.maxReplicas
    ) {
      replica = await this.#exclusive(key, async () => {
        const available = leastBusyReplica(fleet.replicas);
        if (
          available
          && available.inFlight > 0
          && fleet.replicas.length < fleet.deployment.configuration.maxReplicas
        ) {
          const created = await this.#startReplica(fleet);
          fleet.replicas.push(created);
          return created;
        }
        return available;
      });
    }
    if (!replica) throw new Error("Function deployment has no healthy replicas");
    replica.inFlight += 1;
    try {
      const response = await replica.runtime.execute(input.execution);
      assertExecutionResponse(input.execution, response);
      return response;
    } finally {
      replica.inFlight -= 1;
      replica.lastUsedAt = this.#now();
    }
  }

  async stop(input: {
    deployment: LogicFunctionDeploymentRecord;
    tenantScope: PlatformTenantScope;
  }): Promise<void> {
    const key = fleetKey(input.deployment, input.tenantScope);
    await this.#exclusive(key, async () => {
      const fleet = this.#fleets.get(key);
      if (!fleet) return;
      await this.#stopFleet(fleet);
      this.#fleets.delete(key);
    });
  }

  async reconcile(): Promise<Array<{ deploymentId: string; replicas: number }>> {
    return mapWithConcurrency(
      [...this.#fleets.entries()],
      FUNCTION_DEPLOYMENT_FLEET_RECONCILE_CONCURRENCY,
      async ([key, fleet]) => this.#exclusive(key, async () => {
        const healthy = await this.#healthyReplicas(fleet.replicas);
        await this.#ensureHealthyMinimum(fleet, healthy);
        const idle = fleet.replicas
          .filter((replica) =>
            replica.inFlight === 0
            && this.#now() - replica.lastUsedAt >= this.#scaleDownIdleMs
          )
          .sort((left, right) => left.lastUsedAt - right.lastUsedAt);
        while (
          fleet.replicas.length > fleet.deployment.configuration.minReplicas
          && idle.length
        ) {
          const replica = idle.shift()!;
          fleet.replicas = fleet.replicas.filter((item) => item !== replica);
          await replica.runtime.stop();
        }
        return {
          deploymentId: fleet.deployment.deploymentId,
          replicas: fleet.replicas.length
        };
      })
    );
  }

  async shutdown(): Promise<void> {
    await mapWithConcurrency(
      [...this.#fleets.entries()],
      FUNCTION_DEPLOYMENT_FLEET_RECONCILE_CONCURRENCY,
      async ([key, fleet]) => this.#exclusive(key, async () => {
        await this.#stopFleet(fleet);
        this.#fleets.delete(key);
      })
    );
  }

  status(): Array<{ deploymentId: string; runtimeId: string; replicas: number }> {
    return [...this.#fleets.values()].map((fleet) => ({
      deploymentId: fleet.deployment.deploymentId,
      runtimeId: fleet.runtimeId,
      replicas: fleet.replicas.length
    }));
  }

  isRunning(
    deployment: LogicFunctionDeploymentRecord,
    tenantScope: PlatformTenantScope
  ): boolean {
    return this.#fleets.has(fleetKey(deployment, tenantScope));
  }

  inspect(
    deployment: LogicFunctionDeploymentRecord,
    tenantScope: PlatformTenantScope
  ): { running: boolean; runtimeId?: string; replicas: number } {
    const fleet = this.#fleets.get(fleetKey(deployment, tenantScope));
    return fleet
      ? { running: true, runtimeId: fleet.runtimeId, replicas: fleet.replicas.length }
      : { running: false, replicas: 0 };
  }

  async #ensureHealthyMinimum(fleet: Fleet, healthy?: FleetReplica[]): Promise<void> {
    fleet.replicas = healthy ?? await this.#healthyReplicas(fleet.replicas);
    while (fleet.replicas.length < fleet.deployment.configuration.minReplicas) {
      fleet.replicas.push(await this.#startReplica(fleet));
    }
  }

  async #healthyReplicas(replicas: readonly FleetReplica[]): Promise<FleetReplica[]> {
    const probes = await mapWithConcurrency(
      replicas,
      FUNCTION_DEPLOYMENT_FLEET_REPLICA_PROBE_CONCURRENCY,
      async (replica) => ({ replica, healthy: await replica.runtime.health() })
    );
    const healthy: FleetReplica[] = [];
    for (const { replica, healthy: isHealthy } of probes) {
      if (isHealthy) healthy.push(replica);
      else await replica.runtime.stop().catch(() => undefined);
    }
    return healthy;
  }

  async #startReplica(fleet: Fleet): Promise<FleetReplica> {
    const runtime = fleet.definition.runtime;
    if (
      !runtime
      || !["typescript_v1", "typescript_v2", "python"].includes(runtime.kind)
      || !fleet.artifact.descriptor.entrypoints.length
    ) {
      throw new Error("Function deployment runtime descriptor is invalid");
    }
    const replicaId = `function-replica:${randomUUID()}`;
    const replica = await this.#replicaRuntime.start({
      replicaId,
      deploymentId: fleet.deployment.deploymentId,
      runtimeKind: runtime.kind as FunctionDeploymentReplicaSpec["runtimeKind"],
      entrypoints: fleet.artifact.descriptor.entrypoints,
      workspace: fleet.artifact.workspace,
      cpuCores: fleet.deployment.configuration.cpuCores,
      gpuCount: fleet.deployment.configuration.gpuCount,
      memoryMb: fleet.deployment.configuration.memoryMb,
      environment: fleet.environment
    });
    if (!(await replica.health())) {
      await replica.stop().catch(() => undefined);
      throw new Error("Function replica failed its startup health check");
    }
    return { runtime: replica, inFlight: 0, lastUsedAt: this.#now() };
  }

  async #stopFleet(fleet: Fleet): Promise<void> {
    const results = await mapWithConcurrency(
      fleet.replicas,
      FUNCTION_DEPLOYMENT_FLEET_STOP_CONCURRENCY,
      async (replica) => {
        try {
          await replica.runtime.stop();
          return { status: "fulfilled" } as const;
        } catch (reason) {
          return { status: "rejected", reason } as const;
        }
      }
    );
    fleet.replicas = [];
    await fleet.artifact.release();
    const failures = results.filter((result) => result.status === "rejected");
    if (failures.length) throw new Error(`failed to stop ${failures.length} Function replicas`);
  }

  async #exclusive<T>(key: string, operation: () => Promise<T>): Promise<T> {
    const prior = this.#locks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const barrier = new Promise<void>((resolve) => { release = resolve; });
    const tail = prior.catch(() => undefined).then(() => barrier);
    this.#locks.set(key, tail);
    await prior.catch(() => undefined);
    try {
      return await operation();
    } finally {
      release();
      if (this.#locks.get(key) === tail) this.#locks.delete(key);
    }
  }
}

async function resolveEnvironment(
  deployment: LogicFunctionDeploymentRecord,
  tenantScope: PlatformTenantScope,
  resolver: FunctionDeploymentWorkerSecretResolver
): Promise<Record<string, string>> {
  const environment: Record<string, string> = {};
  for (const variable of deployment.configuration.environment) {
    if (typeof variable.value === "string") {
      environment[variable.name] = variable.value;
      continue;
    }
    const ref = variable.secretRef?.trim();
    if (!ref) throw new Error(`Function environment ${variable.name} has no value or secret reference`);
    const value = await resolver.resolve(ref, tenantScope);
    if (value === null) throw new Error(`Function environment secret ${ref} was not found in the tenant scope`);
    environment[variable.name] = value;
  }
  return environment;
}

function assertStartInput(
  deployment: LogicFunctionDeploymentRecord,
  definition: LogicFunctionDefinition,
  artifact: CodeBuildArtifact
): void {
  const source = definition.source;
  if (
    deployment.desiredState !== "running"
    || source?.repositoryId !== deployment.repositoryId
    || source.artifact?.buildId !== deployment.buildId
    || source.artifact.artifactSha256 !== deployment.artifactSha256
    || artifact.sha256 !== deployment.artifactSha256
    || !artifact.entrypoints.includes(source.artifact.entrypoint)
    || deployment.functionVersions[definition.id] !== definition.version
    || definition.runtime?.deployment !== "deployed"
  ) {
    throw new Error("Function deployment start identity does not match its immutable release");
  }
}

function assertExecutionInput(
  fleet: Fleet,
  deployment: LogicFunctionDeploymentRecord,
  definition: LogicFunctionDefinition,
  execution: LogicDeployedArtifactExecutionRequest
): void {
  if (
    !sameRelease(fleet, deployment, fleet.artifact.descriptor)
    || deployment.functionVersions[definition.id] !== definition.version
    || execution.buildId !== fleet.deployment.buildId
    || execution.artifactSha256 !== fleet.deployment.artifactSha256
    || execution.entrypoint !== definition.source?.artifact?.entrypoint
    || execution.functionName !== definition.source?.artifact?.functionName
    || !fleet.artifact.descriptor.entrypoints.includes(execution.entrypoint)
  ) {
    throw new Error("Function execution does not match the running immutable deployment");
  }
}

function assertExecutionResponse(
  request: LogicDeployedArtifactExecutionRequest,
  response: CodeBuildExecutionResponse
): void {
  if (
    response.buildId !== request.buildId
    || response.artifactSha256 !== request.artifactSha256
    || response.entrypoint !== request.entrypoint
    || response.functionName !== request.functionName
  ) {
    throw new Error("Function replica returned mismatched immutable execution evidence");
  }
}

function sameRelease(
  fleet: Fleet,
  deployment: LogicFunctionDeploymentRecord,
  artifact: CodeBuildArtifact
): boolean {
  return fleet.deployment.buildId === deployment.buildId
    && fleet.deployment.artifactSha256 === deployment.artifactSha256
    && fleet.deployment.revision === deployment.revision
    && fleet.artifact.descriptor.sha256 === artifact.sha256
    && fleet.artifact.descriptor.entrypoints.length === artifact.entrypoints.length
    && fleet.artifact.descriptor.entrypoints.every((entrypoint) =>
      artifact.entrypoints.includes(entrypoint)
    );
}

function fleetKey(
  deployment: LogicFunctionDeploymentRecord,
  tenantScope: PlatformTenantScope
): string {
  const organizationId = tenantScope.organizationId?.trim() ?? "";
  const spaceId = tenantScope.spaceId?.trim() ?? "";
  if (!organizationId || !spaceId) {
    throw new Error("Function deployment worker requires organizationId and spaceId");
  }
  return `${organizationId}\0${spaceId}\0${deployment.deploymentId}`;
}

function leastBusyReplica(replicas: FleetReplica[]): FleetReplica | undefined {
  return [...replicas].sort((left, right) =>
    left.inFlight - right.inFlight || left.lastUsedAt - right.lastUsedAt
  )[0];
}

function boundedIdle(value: number): number {
  if (!Number.isInteger(value) || value < 1_000 || value > 86_400_000) {
    throw new Error("Function deployment scale-down idle interval is invalid");
  }
  return value;
}
