import { createHash } from "node:crypto";
import type {
  MarketplaceInstallationPreflightIssue,
  MarketplaceProduct,
  MarketplaceProductResource,
  MarketplaceScenarioPackage
} from "#shared/marketplace";
import type { SimulationScenario } from "#shared/simulation";
import type { PlatformSimulationService } from "../../core/runtime/services/platform_runtime_object_services.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type {
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import {
  marketplaceProjectAccess,
  marketplaceProjectResourceMetadata,
  type MarketplaceProjectAccessRuntimeContext
} from "../core/marketplace_project_access.js";
import {
  marketplaceProductResourceManifest,
  marketplaceResourceKey
} from "../packages/marketplace_resource_manifest.js";
import {
  marketplaceScenarioPackageIssues,
  marketplaceScenarioPackages
} from "../packages/marketplace_scenario_package.js";

export const SIMULATION_SCENARIO_RESOURCE_TYPE = "runtime-simulation-scenario";
const SCENARIO_PACKAGE_SOURCE_VERSION = "simulation-scenario-package-v1";
const DETACHED_SCENARIO_ISOLATION = {
  mode: "detached",
  externalWrites: "proposal_only",
  snapshotPolicy: "none"
} as const;

export interface MarketplaceScenarioResourceRuntimeContext extends MarketplaceProjectAccessRuntimeContext {
  simulation?: Pick<PlatformSimulationService, "getScenario" | "listScenarios" | "listRuns">;
  scenarioProjects?: PlatformProjectService;
}

export interface MarketplaceScenarioResourceInstallationPlan {
  operations: PlatformPersistenceWriteOperation[];
  resourceStates: ReadonlyMap<string, {
    status: "materialized" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>;
}

export function marketplaceScenarioResources(
  product: MarketplaceProduct
): MarketplaceProductResource[] {
  return marketplaceProductResourceManifest(product).resources.filter((resource) =>
    resource.kind === "scenario"
    && resource.strategy === "simulation_scenario_registry"
    && resource.source?.version === SCENARIO_PACKAGE_SOURCE_VERSION
  );
}

export async function preflightMarketplaceScenarioResources(
  product: MarketplaceProduct,
  projectId: string,
  installationId: string | undefined,
  context: MarketplaceScenarioResourceRuntimeContext,
  tenant: PlatformTenantScope
): Promise<MarketplaceInstallationPreflightIssue[]> {
  const resources = marketplaceScenarioResources(product);
  if (!resources.length) return [];
  const projects = projectService(context);
  if (!context.simulation?.getScenario || !projects?.getResourceCreateOperations) {
    return [{
      code: "scenario_registry_unavailable",
      message: "Portable Simulation scenarios require the Simulation and project resource services."
    }];
  }

  const packages = scenarioPackagesById(product);
  const issues: MarketplaceInstallationPreflightIssue[] = [];
  try {
    await projects.getProject(projectId, { ...tenant });
    for (const resource of resources) {
      const packaged = packages.get(resource.resourceId);
      if (!packaged) {
        issues.push({
          code: "scenario_definition_invalid",
          message: `Marketplace Simulation scenario '${resource.resourceId}' has no portable package definition.`
        });
        continue;
      }
      const packageIssues = marketplaceScenarioPackageIssues(packaged);
      if (packageIssues.length) {
        issues.push({
          code: "scenario_definition_invalid",
          message: `Marketplace Simulation scenario '${resource.resourceId}' is invalid: ${packageIssues.join("; ")}`
        });
        continue;
      }
      if (!installationId) continue;
      const target = marketplaceScenarioTargetIdentity(installationId, projectId, resource, tenant);
      const existingScenario = await context.simulation.getScenario(target.scenarioId, {
        ...tenant,
        ...marketplaceProjectAccess(context),
        projectId,
        resourceId: target.resourceId,
        resourceType: SIMULATION_SCENARIO_RESOURCE_TYPE
      });
      if (existingScenario && !ownsMarketplaceScenario(existingScenario.scenario, installationId, projectId, target.resourceId)) {
        issues.push({
          code: "scenario_resource_conflict",
          message: `Marketplace Simulation scenario '${resource.resourceId}' collides with an existing target scenario.`
        });
      }
      const existingResource = await readProjectResource(projects, projectId, target.resourceId, tenant, context);
      if (existingResource && !ownsMarketplaceScenarioProjectResource(existingResource, installationId)) {
        issues.push({
          code: "scenario_resource_conflict",
          message: `Marketplace Simulation scenario '${resource.resourceId}' collides with an existing target project resource.`
        });
      }
    }
  } catch (error) {
    issues.push({
      code: "scenario_registry_unavailable",
      message: `The target Simulation or project resource service could not be read: ${errorMessage(error)}`
    });
  }
  return issues;
}

export async function prepareMarketplaceScenarioResourceInstallation(
  product: MarketplaceProduct,
  installationId: string,
  projectId: string,
  actor: string,
  storage: PlatformStorageOptions,
  _persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope,
  context: MarketplaceScenarioResourceRuntimeContext
): Promise<MarketplaceScenarioResourceInstallationPlan> {
  const resources = marketplaceScenarioResources(product);
  if (!resources.length) return { operations: [], resourceStates: new Map() };
  const projects = projectService(context);
  if (!context.simulation?.getScenario || !projects?.getResourceCreateOperations) {
    throw new Error("Portable Simulation scenarios require the Simulation and project resource services.");
  }

  const packages = scenarioPackagesById(product);
  const operations: PlatformPersistenceWriteOperation[] = [];
  const resourceStates = new Map<string, {
    status: "materialized" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>();
  const namespace = persistenceNamespace(storage.namespace);

  for (const resource of resources) {
    const packaged = packages.get(resource.resourceId);
    if (!packaged) throw new Error(`Marketplace Simulation scenario '${resource.resourceId}' has no portable package definition.`);
    const packageIssues = marketplaceScenarioPackageIssues(packaged);
    if (packageIssues.length) {
      throw new Error(`Marketplace Simulation scenario '${resource.resourceId}' is invalid: ${packageIssues.join("; ")}`);
    }
    const target = marketplaceScenarioTargetIdentity(installationId, projectId, resource, tenant);
    const existingScenario = await context.simulation.getScenario(target.scenarioId, {
      ...tenant,
      ...marketplaceProjectAccess(context),
      projectId,
      resourceId: target.resourceId,
      resourceType: SIMULATION_SCENARIO_RESOURCE_TYPE
    });
    if (existingScenario && !ownsMarketplaceScenario(existingScenario.scenario, installationId, projectId, target.resourceId)) {
      throw new Error(`Marketplace Simulation scenario target '${target.scenarioId}' is not owned by this installation.`);
    }
    const existingResource = await readProjectResource(projects, projectId, target.resourceId, tenant, context);
    if (existingResource && !ownsMarketplaceScenarioProjectResource(existingResource, installationId)) {
      throw new Error(`Marketplace Simulation scenario project resource '${target.resourceId}' is not owned by this installation.`);
    }
    if (existingResource?.status === "archived") {
      throw new Error(`Marketplace Simulation scenario target '${target.resourceId}' is archived.`);
    }

    const scenario = scenarioForTarget(
      packaged,
      product,
      resource,
      installationId,
      projectId,
      target,
      actor,
      tenant,
      existingScenario?.scenario
    );
    if (!existingResource) {
      const planned = await projects.getResourceCreateOperations(projectId, {
        resourceId: target.resourceId,
        name: packaged.name,
        kind: "workspace",
        resourceType: SIMULATION_SCENARIO_RESOURCE_TYPE,
        icon: "timeline-line-chart",
        status: "draft",
        section: "simulation",
        ...marketplaceProjectAccess(context),
        actor: context.projectAccess?.actor ?? actor,
        ...tenant,
        tags: [
          "simulation",
          "scenario",
          "marketplace",
          `marketplace:${installationId}`
        ],
        metadata: marketplaceProjectResourceMetadata(context, {
          artifactType: "simulation_scenario",
          scenarioId: target.scenarioId,
          profile: packaged.profile,
          marketplaceInstallationId: installationId,
          marketplaceProductId: product.productId,
          marketplaceProductVersion: product.version,
          marketplaceResourceKind: resource.kind,
          marketplaceSourceResourceId: resource.resourceId
        })
      });
      operations.push(...planned.operations);
    }
    if (!existingScenario || !sameScenario(existingScenario.scenario, scenario)) {
      operations.push({
        ...tenant,
        kind: "simulation-scenario.upsert",
        namespace,
        scenario
      });
    }
    if (!existingScenario || !sameScenario(existingScenario.scenario, scenario)) {
      operations.push({
        kind: "event.append",
        event: {
          ...tenant,
          namespace,
          area: "simulation",
          eventType: existingScenario
            ? "simulation.scenario.marketplace_reused"
            : "simulation.scenario.marketplace_created",
          recordId: target.scenarioId,
          payload: {
            scenarioId: target.scenarioId,
            projectId,
            resourceId: target.resourceId,
            resourceType: SIMULATION_SCENARIO_RESOURCE_TYPE,
            profile: packaged.profile,
            installationId,
            productId: product.productId,
            productVersion: product.version,
            actor
          }
        }
      });
    }
    resourceStates.set(marketplaceResourceKey(resource.kind, resource.resourceId), {
      status: "materialized",
      resolvedResourceId: target.resourceId,
      reason: existingScenario
        ? "The target-project Simulation scenario and resource were already materialized and were reconciled idempotently."
        : "The portable Simulation scenario was materialized in the target project; execution remains detached and proposal-only."
    });
  }
  return { operations, resourceStates };
}

export function marketplaceScenarioResourceLockKey(
  storage: PlatformStorageOptions,
  tenant: PlatformTenantScope,
  projectId: string
): string {
  return [
    "marketplace-simulation-scenario-registry",
    persistenceNamespace(storage.namespace),
    tenant.organizationId ?? "default-organization",
    tenant.spaceId ?? "default-space",
    projectId
  ].join("\u0000");
}

export function marketplaceScenarioTargetIdentity(
  installationId: string,
  projectId: string,
  resource: MarketplaceProductResource,
  tenant: PlatformTenantScope
): { scenarioId: string; resourceId: string } {
  const digest = createHash("sha256")
    .update(JSON.stringify([
      "marketplace-simulation-scenario-target",
      tenant.organizationId ?? "",
      tenant.spaceId ?? "",
      projectId,
      installationId,
      resource.kind,
      resource.resourceId
    ]))
    .digest("hex")
    .slice(0, 40);
  const id = `marketplace-scenario-${digest}`;
  return { scenarioId: id, resourceId: id };
}

export function ownsMarketplaceScenario(
  scenario: Pick<SimulationScenario, "projectId" | "resourceId" | "resourceType" | "parameters">,
  installationId: string,
  projectId: string,
  resourceId: string
): boolean {
  const marketplace = objectRecord(scenario.parameters.__marketplace);
  return scenario.projectId === projectId
    && scenario.resourceId === resourceId
    && scenario.resourceType === SIMULATION_SCENARIO_RESOURCE_TYPE
    && marketplace.installationId === installationId;
}

export function ownsMarketplaceScenarioProjectResource(
  resource: Pick<PlatformProjectResourceRecord, "resourceType" | "metadata">,
  installationId: string
): boolean {
  const metadata = resource.metadata ?? {};
  return resource.resourceType === SIMULATION_SCENARIO_RESOURCE_TYPE
    && metadata.artifactType === "simulation_scenario"
    && metadata.marketplaceInstallationId === installationId
    && metadata.marketplaceResourceKind === "scenario";
}

function scenarioPackagesById(product: MarketplaceProduct): Map<string, MarketplaceScenarioPackage> {
  return new Map(marketplaceScenarioPackages(product.content).map((packaged) => [packaged.scenarioId, packaged]));
}

function scenarioForTarget(
  packaged: MarketplaceScenarioPackage,
  product: MarketplaceProduct,
  resource: MarketplaceProductResource,
  installationId: string,
  projectId: string,
  target: { scenarioId: string; resourceId: string },
  actor: string,
  tenant: PlatformTenantScope,
  existing?: SimulationScenario
): SimulationScenario {
  const now = new Date().toISOString();
  return {
    scenarioId: target.scenarioId,
    name: packaged.name,
    ...(packaged.description ? { description: packaged.description } : {}),
    profile: packaged.profile,
    status: existing?.status ?? "draft",
    ...(packaged.ontologyVersion ? { ontologyVersion: packaged.ontologyVersion } : {}),
    ...(packaged.rulePackId ? { rulePackId: packaged.rulePackId } : {}),
    allowedActionTypeIds: [...packaged.allowedActionTypeIds],
    parameters: {
      ...structuredClone(packaged.parameters),
      __marketplace: {
        installationId,
        productId: product.productId,
        productVersion: product.version,
        resourceId: resource.resourceId
      }
    },
    isolation: DETACHED_SCENARIO_ISOLATION,
    projectId,
    resourceId: target.resourceId,
    resourceType: SIMULATION_SCENARIO_RESOURCE_TYPE,
    ...(tenant.organizationId ? { organizationId: tenant.organizationId } : {}),
    ...(tenant.spaceId ? { spaceId: tenant.spaceId } : {}),
    createdBy: existing?.createdBy ?? actor,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now
  };
}

function sameScenario(left: SimulationScenario, right: SimulationScenario): boolean {
  return JSON.stringify({ ...left, createdAt: undefined, updatedAt: undefined })
    === JSON.stringify({ ...right, createdAt: undefined, updatedAt: undefined });
}

async function readProjectResource(
  projects: PlatformProjectService,
  projectId: string,
  resourceId: string,
  tenant: PlatformTenantScope,
  context: MarketplaceScenarioResourceRuntimeContext
): Promise<PlatformProjectResourceRecord | null> {
  if (!projects.getResource) throw new Error("Simulation project resource reads are unavailable.");
  try {
    return (await projects.getResource(projectId, resourceId, {
      ...tenant,
      ...marketplaceProjectAccess(context)
    })).resource;
  } catch (error) {
    const status = error && typeof error === "object" && "status" in error
      ? (error as { status?: unknown }).status
      : undefined;
    if (status === 404 || status === 410) return null;
    throw error;
  }
}

function projectService(context: MarketplaceScenarioResourceRuntimeContext): PlatformProjectService | undefined {
  return context.scenarioProjects;
}

function objectRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
