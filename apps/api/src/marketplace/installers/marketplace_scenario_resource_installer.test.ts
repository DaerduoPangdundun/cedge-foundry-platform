import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type {
  MarketplaceProduct,
  MarketplaceScenarioPackage,
  MarketplaceUninstallJob
} from "#shared/marketplace";
import type {
  SimulationProjectScope,
  SimulationScenario,
  SimulationScenarioResponse,
  SimulationScenariosResponse,
  SimulationRunsResponse
} from "#shared/simulation";
import type { PlatformPersistenceWriteOperation } from "../../core/persistence/platform_persistence_service.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import { foundryConfigDraftRecordOperation } from "../../platform/foundry-config/foundry_config_draft_store.js";
import { getFoundryConfigDraft } from "../../platform/foundry-config/foundry_config.js";
import { createPlatformProjectService } from "../../platform/projects/platform_projects.js";
import { projectTestServiceAccessElevation } from "../../platform/projects/platform_project_access_elevation.js";
import { marketplaceTestRuntimeProjectAccess } from "../core/marketplace_project_access.test_support.js";
import { installMarketplaceProduct, reconcileMarketplaceInstallation } from "../core/marketplace.js";
import { marketplaceOwnedUninstallResources } from "../uninstall/marketplace_uninstall.js";
import { reconcileMarketplaceUninstall } from "../uninstall/marketplace_uninstall_reconciliation.js";
import { writeMarketplaceUninstallJob } from "../uninstall/marketplace_uninstall_persistence.js";
import { marketplaceProductResourceManifest } from "../packages/marketplace_resource_manifest.js";
import {
  marketplaceScenarioPackageIssues,
  marketplaceScenarioPackages
} from "../packages/marketplace_scenario_package.js";
import { SIMULATION_SCENARIO_RESOURCE_TYPE } from "./marketplace_scenario_resource_installer.js";

const tenant = { organizationId: "org-simulation-scenario", spaceId: "space-simulation-scenario" };

test("accepts portable detached Simulation scenarios and rejects bindings or credentials", () => {
  assert.deepEqual(marketplaceScenarioPackageIssues(scenarioPackage()), []);
  const invalid = {
    ...scenarioPackage(),
    parameters: {
      projectId: "project-forged",
      apiToken: "must-not-be-packaged"
    }
  };
  const issues = marketplaceScenarioPackageIssues(invalid);
  assert.match(issues.join(" "), /project or runtime binding/);
  assert.match(issues.join(" "), /credential-like/);
  assert.deepEqual(marketplaceScenarioPackages(product().content), [scenarioPackage()]);
});

test("materializes, reconciles, and uninstalls a portable Simulation scenario atomically", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-simulation-scenario-resource-"));
  const storage = { namespace: "marketplace-simulation-scenario-resource" };
  const persistence = createMemoryPlatformPersistence();
  const scenarios = new Map<string, SimulationScenario>();
  const baseWriteBatch = persistence.writeBatch;
  persistence.writeBatch = async (operations: PlatformPersistenceWriteOperation[]) => {
    await baseWriteBatch(operations);
    for (const operation of operations) {
      if (operation.kind === "simulation-scenario.upsert") {
        scenarios.set(operation.scenario.scenarioId, structuredClone(operation.scenario));
      } else if (operation.kind === "simulation-scenario.delete") {
        const existing = scenarios.get(operation.scenarioId);
        if (
          existing?.projectId === operation.projectId
          && (operation.resourceId === undefined || existing.resourceId === operation.resourceId)
          && (operation.resourceType === undefined || existing.resourceType === operation.resourceType)
        ) {
          scenarios.delete(operation.scenarioId);
        }
      }
    }
  };
  const simulation = {
    getScenario: async (
      scenarioId: string,
      scope?: SimulationProjectScope
    ): Promise<SimulationScenarioResponse | null> => {
      const scenario = scenarios.get(scenarioId);
      if (!scenario || !scenarioMatchesScope(scenario, scope)) return null;
      return {
        ok: true,
        kind: "simulation_scenario",
        generatedAt: "2026-08-07T00:00:00.000Z",
        scenario: structuredClone(scenario)
      };
    },
    listScenarios: async (
      _limit?: number,
      scope?: SimulationProjectScope
    ): Promise<SimulationScenariosResponse> => ({
      ok: true,
      kind: "simulation_scenarios",
      generatedAt: "2026-08-07T00:00:00.000Z",
      scenarios: [...scenarios.values()]
        .filter((scenario) => scenarioMatchesScope(scenario, scope))
        .map((scenario) => structuredClone(scenario))
    }),
    listRuns: async (
      _scenarioId: string,
      _limit?: number,
      _scope?: SimulationProjectScope
    ): Promise<SimulationRunsResponse> => ({
      ok: true,
      kind: "simulation_runs",
      generatedAt: "2026-08-07T00:00:00.000Z",
      runs: []
    })
  };

  try {
    const projects = createPlatformProjectService(appRoot, storage, persistence);
    const project = (await projects.createProject({
      name: "Simulation target",
      actor: "installer",
      ...tenant
    })).project;
    assert.ok(project);
    const packagedProduct = product();
    const context = {
      simulation,
      scenarioProjects: projects,
      ...marketplaceTestRuntimeProjectAccess()
    };

    const installed = await installMarketplaceProduct(
      appRoot,
      { stores: [], products: [packagedProduct] },
      {
        idempotencyKey: "marketplace-simulation-scenario-resource-0001",
        productId: packagedProduct.productId,
        version: packagedProduct.version,
        projectId: project.projectId,
        projectName: project.name,
        installedBy: "installer"
      },
      storage,
      persistence,
      { ...tenant, projectId: project.projectId },
      context
    );
    assert.equal(installed.installation.status, "installing");
    assert.equal(
      installed.installation.resourceStates?.find((state) => state.kind === "scenario")?.status,
      "pending"
    );

    const workspaceDraft = await getFoundryConfigDraft(
      appRoot,
      installed.installation.generatedDraftIds.at(-1)!,
      storage,
      persistence,
      { ...tenant, projectId: project.projectId }
    );
    await persistence.writeBatch([foundryConfigDraftRecordOperation({
      ...workspaceDraft,
      status: "published",
      revision: (workspaceDraft.revision ?? 1) + 1,
      publishedAt: "2026-08-07T00:00:00.000Z",
      publishedBy: "reviewer",
      publishedVersion: "v1",
      updatedAt: "2026-08-07T00:00:00.000Z"
    }, storage, undefined, tenant)]);

    const reconciled = await reconcileMarketplaceInstallation(
      appRoot,
      { stores: [], products: [packagedProduct] },
      installed.installation.installationId,
      "reviewer",
      storage,
      persistence,
      { ...tenant, projectId: project.projectId },
      context
    );
    assert.equal(reconciled.installation.status, "installed");
    const scenarioState = reconciled.installation.resourceStates?.find((state) =>
      state.kind === "scenario"
    );
    assert.equal(scenarioState?.status, "materialized");
    assert.ok(scenarioState?.resolvedResourceId);

    const targetScenario = scenarios.get(scenarioState!.resolvedResourceId!);
    assert.ok(targetScenario);
    assert.equal(targetScenario.projectId, project.projectId);
    assert.equal(targetScenario.resourceType, SIMULATION_SCENARIO_RESOURCE_TYPE);
    assert.deepEqual(targetScenario.isolation, {
      mode: "detached",
      externalWrites: "proposal_only",
      snapshotPolicy: "none"
    });
    assert.equal(
      (targetScenario.parameters.__marketplace as Record<string, unknown>).installationId,
      installed.installation.installationId
    );

    const resource = (await projects.getResource!(
      project.projectId,
      scenarioState!.resolvedResourceId!,
      { ...tenant, ...projectTestServiceAccessElevation("marketplace-test", "inspect installed scenario") }
    )).resource;
    assert.equal(resource.resourceType, SIMULATION_SCENARIO_RESOURCE_TYPE);
    assert.equal(resource.metadata?.artifactType, "simulation_scenario");
    assert.equal(resource.metadata?.marketplaceInstallationId, installed.installation.installationId);

    const uninstallResources = marketplaceOwnedUninstallResources(
      reconciled.installation,
      [await getFoundryConfigDraft(
        appRoot,
        workspaceDraft.draftId,
        storage,
        persistence,
        { ...tenant, projectId: project.projectId }
      )],
      packagedProduct
    );
    assert.deepEqual(
      uninstallResources.find((candidate) => candidate.kind === "scenario"),
      {
        kind: "scenario",
        resourceId: scenarioState!.resolvedResourceId,
        resourceName: "Yard throughput",
        status: "pending"
      }
    );

    const authorizationDraft = {
      draftId: "authorization-simulation-scenario",
      kind: "workspace" as const,
      title: "Uninstall Simulation scenario product",
      status: "published" as const,
      createdAt: "2026-08-07T00:00:00.000Z",
      updatedAt: "2026-08-07T00:00:00.000Z",
      createdBy: "owner",
      projectId: project.projectId,
      payload: { installationId: installed.installation.installationId },
      notes: [],
      publishedAt: "2026-08-07T00:00:00.000Z",
      publishedBy: "reviewer",
      publishedVersion: "v1"
    };
    await persistence.writeBatch([foundryConfigDraftRecordOperation(
      authorizationDraft,
      storage,
      undefined,
      tenant
    )]);
    const job: MarketplaceUninstallJob = {
      uninstallId: "uninstall-simulation-scenario-resource",
      installationId: installed.installation.installationId,
      projectId: project.projectId,
      status: "awaiting_authorization",
      authorizationDraftId: authorizationDraft.draftId,
      cleanupDraftIds: [],
      resources: uninstallResources,
      requestedAt: "2026-08-07T00:00:00.000Z",
      requestedBy: "owner",
      updatedAt: "2026-08-07T00:00:00.000Z"
    };
    await writeMarketplaceUninstallJob(
      persistence,
      persistenceNamespace(storage.namespace),
      job,
      tenant
    );

    const uninstalled = await reconcileMarketplaceUninstall(
      appRoot,
      job.uninstallId,
      "reviewer",
      storage,
      persistence,
      { ...tenant, projectId: project.projectId },
      context
    );
    assert.equal(uninstalled.installation.status, "uninstalled");
    assert.equal(uninstalled.installation.uninstall?.resources[0]?.status, "deleted");
    assert.equal(scenarios.has(scenarioState!.resolvedResourceId!), false);
    await assert.rejects(
      projects.getResource!(project.projectId, scenarioState!.resolvedResourceId!, {
        ...tenant,
        ...projectTestServiceAccessElevation("marketplace-test", "inspect reconciled scenario")
      }),
      (error: unknown) => Boolean(
        error
        && typeof error === "object"
        && "status" in error
        && (error as { status?: unknown }).status === 404
      )
    );
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

function product(): MarketplaceProduct {
  const value: MarketplaceProduct = {
    productId: "yard-simulation-scenario-product",
    storeId: "local",
    name: "Yard Simulation Scenario Product",
    summary: "Portable Simulation scenario",
    description: "Portable Simulation scenario",
    category: "Simulation",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "timeline-line-chart",
    tags: [],
    updatedAt: "2026-08-07T00:00:00.000Z",
    builder: "test",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: [],
      scenarioPackages: [scenarioPackage()]
    },
    inputs: [],
    changelog: []
  };
  value.resourceManifest = marketplaceProductResourceManifest(value);
  return value;
}

function scenarioPackage(): MarketplaceScenarioPackage {
  return {
    scenarioId: "yard-throughput",
    name: "Yard throughput",
    description: "Evaluate yard throughput assumptions.",
    profile: "throughput",
    ontologyVersion: "ontology-v1",
    rulePackId: "yard-rules-v1",
    allowedActionTypeIds: [],
    parameters: {
      horizonMinutes: 120,
      deterministicSeed: "yard-seed"
    }
  };
}

function scenarioMatchesScope(
  scenario: SimulationScenario,
  scope: SimulationProjectScope | undefined
): boolean {
  return (!scope?.projectId || scope.projectId === scenario.projectId)
    && (!scope?.resourceId || scope.resourceId === scenario.resourceId)
    && (!scope?.resourceType || scope.resourceType === scenario.resourceType)
    && (!scope?.organizationId || scope.organizationId === scenario.organizationId)
    && (!scope?.spaceId || scope.spaceId === scenario.spaceId);
}
