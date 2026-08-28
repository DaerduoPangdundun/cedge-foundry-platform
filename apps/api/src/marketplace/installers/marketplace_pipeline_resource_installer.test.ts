import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type {
  MarketplacePipelinePackage,
  MarketplaceProduct,
  MarketplaceUninstallJob,
} from "#shared/marketplace";
import type { PipelineWorkspaceState } from "#shared/pipeline";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import { foundryConfigDraftRecordOperation } from "../../platform/foundry-config/foundry_config_draft_store.js";
import { getFoundryConfigDraft } from "../../platform/foundry-config/foundry_config.js";
import { createPlatformProjectService } from "../../platform/projects/platform_projects.js";
import { marketplaceTestRuntimeProjectAccess } from "../core/marketplace_project_access.test_support.js";
import {
  installMarketplaceProduct,
  reconcileMarketplaceInstallation,
} from "../core/marketplace.js";
import { marketplacePipelinePackageIssues } from "../packages/marketplace_pipeline_package.js";
import { marketplaceProductResourceManifest } from "../packages/marketplace_resource_manifest.js";
import { marketplaceOwnedUninstallResources } from "../uninstall/marketplace_uninstall.js";
import { reconcileMarketplaceUninstall } from "../uninstall/marketplace_uninstall_reconciliation.js";
import { writeMarketplaceUninstallJob } from "../uninstall/marketplace_uninstall_persistence.js";
import {
  MARKETPLACE_PIPELINE_RESOURCE_TYPE,
  installedPipelineWorkspace,
  marketplacePipelineResources,
  prepareMarketplacePipelineResourceInstallation,
  preflightMarketplacePipelineResources,
} from "./marketplace_pipeline_resource_installer.js";

const tenant = { organizationId: "org-pipeline", spaceId: "space-pipeline" };

test("rejects project bindings and runtime deployment evidence in a portable Pipeline package", () => {
  const packaged = pipelinePackage();
  assert.deepEqual(marketplacePipelinePackageIssues(packaged), []);
  assert.match(
    marketplacePipelinePackageIssues({
      ...packaged,
      workspace: {
        ...packaged.workspace,
        projectBinding: {
          projectId: "source-project",
          resourceId: "source-resource",
          resourceType: "data-pipeline",
        },
      },
    } as unknown as MarketplacePipelinePackage).join(" "),
    /projectBinding is not portable/,
  );
  assert.match(
    marketplacePipelinePackageIssues({
      ...packaged,
      workspace: {
        ...packaged.workspace,
        deployment: { status: "succeeded", artifacts: [] },
      },
    } as unknown as MarketplacePipelinePackage).join(" "),
    /deployment evidence is not portable/,
  );
});

test("materializes an idempotent prepared Pipeline Builder project resource", async () => {
  const appRoot = await mkdtemp(
    join(tmpdir(), "marketplace-pipeline-resource-"),
  );
  const storage = { namespace: "marketplace-pipeline-resource" };
  const persistence = createMemoryPlatformPersistence();
  try {
    const projects = createPlatformProjectService(
      appRoot,
      storage,
      persistence,
    );
    const project = (
      await projects.createProject({
        name: "Pipeline target",
        actor: "installer",
        ...tenant,
      })
    ).project;
    assert.ok(project);
    const product = pipelineProduct();
    const installationId = "installation-pipeline-0001";
    const context = {
      projectResources: projects,
      ...marketplaceTestRuntimeProjectAccess(),
    };
    assert.equal(marketplacePipelineResources(product).length, 1);
    assert.deepEqual(
      await preflightMarketplacePipelineResources(
        product,
        project.projectId,
        installationId,
        {},
        context,
        tenant,
      ),
      [],
    );

    const plan = await prepareMarketplacePipelineResourceInstallation(
      product,
      installationId,
      project.projectId,
      "installer",
      storage,
      persistence,
      tenant,
      context,
      {},
    );
    assert.ok(plan.operations.length > 0);
    await persistence.writeBatch(plan.operations);
    const state = [...plan.resourceStates.values()][0];
    assert.equal(state?.status, "materialized");
    assert.ok(state?.resolvedResourceId);
    const installed = (
      await projects.getResource!(
        project.projectId,
        state!.resolvedResourceId!,
        { ...tenant, ...context.projectAccess },
      )
    ).resource;
    assert.equal(installed.resourceType, MARKETPLACE_PIPELINE_RESOURCE_TYPE);
    assert.equal(installed.kind, "workspace");
    assert.equal(installed.metadata?.artifactType, "marketplace-data-pipeline");
    const workspace = installed.metadata
      ?.pipelineWorkspace as PipelineWorkspaceState;
    assert.deepEqual(workspace.projectBinding, {
      projectId: project.projectId,
      resourceId: state!.resolvedResourceId!,
      resourceType: "data-pipeline",
      resourceName: "Standard Process Log Pipeline",
    });
    assert.equal(workspace.layout.localDeploymentStatus, "idle");
    assert.equal(workspace.deployment, undefined);

    const replayPlan = await prepareMarketplacePipelineResourceInstallation(
      product,
      installationId,
      project.projectId,
      "installer",
      storage,
      persistence,
      tenant,
      context,
      {},
    );
    assert.equal(
      [...replayPlan.resourceStates.values()][0]?.resolvedResourceId,
      state!.resolvedResourceId,
    );
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

test("assigns only the target binding and resets prepared deployment state", async () => {
  const workspace = await installedPipelineWorkspace(
    pipelinePackage(),
    "target-project",
    "target-pipeline",
  );
  assert.equal(workspace.projectBinding.projectId, "target-project");
  assert.equal(workspace.projectBinding.resourceId, "target-pipeline");
  assert.equal(workspace.layout.localDeploymentStatus, "idle");
  assert.equal(workspace.deployment, undefined);
});

test("resolves a portable dataset socket only inside the target project", async () => {
  const appRoot = await mkdtemp(
    join(tmpdir(), "marketplace-pipeline-dataset-input-"),
  );
  const storage = { namespace: "marketplace-pipeline-dataset-input" };
  const persistence = createMemoryPlatformPersistence();
  try {
    const projects = createPlatformProjectService(
      appRoot,
      storage,
      persistence,
    );
    const project = (
      await projects.createProject({
        name: "Target",
        actor: "installer",
        ...tenant,
      })
    ).project!;
    const dataset = (
      await projects.createResource(project.projectId, {
        name: "State changes",
        kind: "file",
        resourceType: "dataset",
        status: "active",
        actor: "installer",
        metadata: {
          rowCount: 2,
          columns: [
            { id: "processId", type: "string" },
            { id: "state", type: "string" },
            { id: "timestamp", type: "timestamp" },
          ],
        },
        files: [
          {
            fileName: "changes.csv",
            mimeType: "text/csv",
            contentBase64: Buffer.from(
              "processId,state,timestamp\np-1,new,2026-08-13T00:00:00Z\n",
            ).toString("base64"),
          },
        ],
        ...tenant,
      })
    ).resource;
    const product = pipelineProduct();
    const packaged = product.content.pipelinePackages![0]!;
    packaged.datasetInputs = [
      {
        inputId: "changelog",
        nodeId: "marketplace-dataset-input:changelog",
        label: "Changelog",
        columns: [
          { key: "processId", label: "Process ID", type: "string" },
          { key: "state", label: "State", type: "string" },
          { key: "timestamp", label: "Timestamp", type: "timestamp" },
        ],
      },
    ];
    packaged.workspace.localOutputs = [
      {
        id: "process-log-output",
        sourceNodeId: "marketplace-dataset-input:changelog",
        targetName: "Process log",
        createdAt: "2026-08-13T00:00:00.000Z",
        preview: {
          kind: "tabular",
          fileName: "process-log.csv",
          sizeBytes: 0,
          columns: [],
          rows: [],
          rowCount: 0,
          datasetName: "Process log",
        },
      },
    ];
    product.inputs = [
      {
        id: "changelog",
        label: "Changelog",
        type: "project_dataset",
        required: true,
      },
    ];
    product.resourceManifest = marketplaceProductResourceManifest(product);
    const context = {
      projectResources: projects,
      ...marketplaceTestRuntimeProjectAccess(),
    };
    const incompatibleDataset = (
      await projects.createResource(project.projectId, {
        name: "Incompatible state changes",
        kind: "file",
        resourceType: "dataset",
        status: "active",
        actor: "installer",
        metadata: {
          rowCount: 1,
          columns: [
            { id: "processId", type: "string" },
            { id: "state", type: "integer" },
          ],
        },
        files: [
          {
            fileName: "incompatible.csv",
            mimeType: "text/csv",
            contentBase64: Buffer.from("processId,state\np-1,1\n").toString(
              "base64",
            ),
          },
        ],
        ...tenant,
      })
    ).resource;
    const incompatibleIssues = await preflightMarketplacePipelineResources(
      product,
      project.projectId,
      "installation-dataset-input-invalid",
      { changelog: incompatibleDataset.resourceId },
      context,
      tenant,
    );
    assert.equal(
      incompatibleIssues[0]?.code,
      "pipeline_dataset_binding_invalid",
    );
    assert.match(
      incompatibleIssues[0]?.message ?? "",
      /state.*expects string.*integer.*missing 'timestamp'/,
    );
    const inputValues = { changelog: dataset.resourceId };
    assert.deepEqual(
      await preflightMarketplacePipelineResources(
        product,
        project.projectId,
        "installation-dataset-input",
        inputValues,
        context,
        tenant,
      ),
      [],
    );
    const plan = await prepareMarketplacePipelineResourceInstallation(
      product,
      "installation-dataset-input",
      project.projectId,
      "installer",
      storage,
      persistence,
      tenant,
      context,
      inputValues,
    );
    await persistence.writeBatch(plan.operations);
    const resourceId = [...plan.resourceStates.values()][0]!
      .resolvedResourceId!;
    const installed = (
      await projects.getResource!(project.projectId, resourceId, {
        ...tenant,
        ...context.projectAccess,
      })
    ).resource;
    const workspace = installed.metadata
      ?.pipelineWorkspace as PipelineWorkspaceState;
    assert.equal(workspace.localUploads.length, 1);
    assert.equal(
      workspace.localUploads[0]?.sourceDataset?.resourceId,
      dataset.resourceId,
    );
    assert.equal(
      workspace.localUploads[0]?.sourceDataset?.fileSha256,
      undefined,
    );
    assert.equal(
      workspace.localOutputs[0]?.sourceNodeId,
      `local-upload:${dataset.resourceId}:0`,
    );
    assert.deepEqual(
      workspace.localUploads[0]?.files[0]?.columns.map((column) => column.key),
      ["processId", "state", "timestamp"],
    );
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

test("integrates Pipeline materialization and ownership-safe uninstall with Marketplace lifecycle", async () => {
  const appRoot = await mkdtemp(
    join(tmpdir(), "marketplace-pipeline-lifecycle-"),
  );
  const storage = { namespace: "marketplace-pipeline-lifecycle" };
  const persistence = createMemoryPlatformPersistence();
  try {
    const projects = createPlatformProjectService(
      appRoot,
      storage,
      persistence,
    );
    const project = (
      await projects.createProject({
        name: "Pipeline lifecycle target",
        actor: "installer",
        ...tenant,
      })
    ).project;
    assert.ok(project);
    const product = pipelineProduct();
    const context = {
      projectResources: projects,
      ...marketplaceTestRuntimeProjectAccess(),
    };
    const installed = await installMarketplaceProduct(
      appRoot,
      { stores: [], products: [product] },
      {
        idempotencyKey: "marketplace-pipeline-lifecycle-0001",
        productId: product.productId,
        version: product.version,
        projectId: project.projectId,
        projectName: project.name,
        installedBy: "installer",
      },
      storage,
      persistence,
      { ...tenant, projectId: project.projectId },
      context,
    );
    assert.equal(installed.installation.status, "installing");
    assert.equal(
      installed.installation.resourceStates?.find(
        (state) => state.kind === "data_pipeline",
      )?.status,
      "pending",
    );
    const workspaceDraft = await getFoundryConfigDraft(
      appRoot,
      installed.installation.generatedDraftIds.at(-1)!,
      storage,
      persistence,
      { ...tenant, projectId: project.projectId },
    );
    await persistence.writeBatch([
      foundryConfigDraftRecordOperation(
        {
          ...workspaceDraft,
          status: "published",
          revision: (workspaceDraft.revision ?? 1) + 1,
          publishedAt: "2026-08-13T00:00:00.000Z",
          publishedBy: "reviewer",
          publishedVersion: "1.0.0",
          updatedAt: "2026-08-13T00:00:00.000Z",
        },
        storage,
        undefined,
        tenant,
      ),
    ]);
    const reconciled = await reconcileMarketplaceInstallation(
      appRoot,
      { stores: [], products: [product] },
      installed.installation.installationId,
      "reviewer",
      storage,
      persistence,
      { ...tenant, projectId: project.projectId },
      context,
    );
    assert.equal(reconciled.installation.status, "installed");
    const state = reconciled.installation.resourceStates?.find(
      (candidate) => candidate.kind === "data_pipeline",
    );
    assert.equal(state?.status, "materialized");
    assert.ok(state?.resolvedResourceId);

    const uninstallResources = marketplaceOwnedUninstallResources(
      reconciled.installation,
      [
        await getFoundryConfigDraft(
          appRoot,
          workspaceDraft.draftId,
          storage,
          persistence,
          { ...tenant, projectId: project.projectId },
        ),
      ],
      product,
    );
    assert.equal(
      uninstallResources.filter((resource) => resource.kind === "data_pipeline")
        .length,
      1,
    );
    const authorizationDraft = {
      draftId: "authorization-pipeline-resource",
      kind: "workspace" as const,
      title: "Uninstall pipeline product",
      status: "published" as const,
      createdAt: "2026-08-13T00:00:00.000Z",
      updatedAt: "2026-08-13T00:00:00.000Z",
      createdBy: "owner",
      projectId: project.projectId,
      payload: { installationId: installed.installation.installationId },
      notes: [],
      publishedAt: "2026-08-13T00:00:00.000Z",
      publishedBy: "reviewer",
      publishedVersion: "1.0.0",
    };
    await persistence.writeBatch([
      foundryConfigDraftRecordOperation(
        authorizationDraft,
        storage,
        undefined,
        tenant,
      ),
    ]);
    const job: MarketplaceUninstallJob = {
      uninstallId: "uninstall-pipeline-resource",
      installationId: installed.installation.installationId,
      projectId: project.projectId,
      status: "awaiting_authorization",
      authorizationDraftId: authorizationDraft.draftId,
      cleanupDraftIds: [],
      resources: uninstallResources,
      requestedAt: "2026-08-13T00:00:00.000Z",
      requestedBy: "owner",
      updatedAt: "2026-08-13T00:00:00.000Z",
    };
    await writeMarketplaceUninstallJob(
      persistence,
      persistenceNamespace(storage.namespace),
      job,
      tenant,
    );
    const uninstalled = await reconcileMarketplaceUninstall(
      appRoot,
      job.uninstallId,
      "reviewer",
      storage,
      persistence,
      { ...tenant, projectId: project.projectId },
      context,
    );
    assert.equal(uninstalled.installation.status, "uninstalled");
    assert.equal(
      uninstalled.installation.uninstall?.resources.find(
        (resource) => resource.kind === "data_pipeline",
      )?.status,
      "deleted",
    );
    await assert.rejects(
      projects.getResource!(project.projectId, state!.resolvedResourceId!, {
        ...tenant,
        ...context.projectAccess,
      }),
      (error: unknown) =>
        Boolean(
          error &&
          typeof error === "object" &&
          "status" in error &&
          (error as { status?: unknown }).status === 404,
        ),
    );
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

function pipelineProduct(): MarketplaceProduct {
  const value: MarketplaceProduct = {
    productId: "standard-process-log-product",
    storeId: "local",
    name: "Standard Process Log",
    summary: "Prepared standard process log pipeline",
    description: "Prepared standard process log pipeline",
    category: "Machinery",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "data-lineage",
    tags: ["machinery"],
    updatedAt: "2026-08-13T00:00:00.000Z",
    builder: "test",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      pipelinePackages: [pipelinePackage()],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: [],
    },
    inputs: [],
    changelog: [],
  };
  value.resourceManifest = marketplaceProductResourceManifest(value);
  return value;
}

function pipelinePackage(): MarketplacePipelinePackage {
  return {
    pipelineId: "standard-process-log-pipeline",
    name: "Standard Process Log Pipeline",
    description:
      "Prepared Pipeline Builder workspace; build occurs in the target project.",
    workspace: {
      version: 1,
      layout: { pipelineStarted: false, localDeploymentStatus: "idle" },
      localUploads: [],
      localTransforms: [],
      localJoins: [],
      localOutputs: [],
    },
  };
}
