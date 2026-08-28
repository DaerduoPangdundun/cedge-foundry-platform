import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionSourcePreviewRequest
} from "#shared/data-connection";
import type { ModelStudioWorkspaceResponse } from "#shared";
import type { ControlPanelApprovalRecord } from "#shared/control-panel";
import type { PipelineEventReplaySourceDeclaration, PipelinePreviewRequest, PipelineWorkspaceState } from "#shared/pipeline";
import type {
  PlatformControlPanelService,
  PlatformDataConnectionService,
  PlatformModelStudioService,
  PlatformProjectService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectResourceRecord } from "../../platform/projects/platform_project_contract.js";
import { executePipelineDeployment } from "../deployment/deployment.js";
import { createPipelineService } from "./service.js";
import { projectServiceAccessElevation } from "../../platform/projects/platform_project_access_elevation.js";
import {
  dataConnectionService,
  mirroredRow,
  mirrorDatasetPersistence,
  registry
} from "./service_test_support.js";

describe("pipeline service facade", () => {
  it("rejects a discovery-only service purpose at Pipeline execution boundaries", async () => {
    const service = createPipelineService({
      dataConnection: dataConnectionService(),
      projects: projectService()
    });
    const discovery = projectServiceAccessElevation(
      "platform:pipeline-build-scheduler",
      "discover scheduled pipeline resources",
      { projectId: "project-1" }
    );
    await assert.rejects(
      () => service.schedules({
        projectId: "project-1",
        resourceId: "pipeline-1",
        resourceType: "data-pipeline",
        ...discovery
      }),
      /does not allow capability 'pipeline.execute'/
    );
    await assert.rejects(
      () => service.deployWorkspace({
        deployedBy: "platform:pipeline-build-scheduler",
        scope: { mode: "allOutputs", outputCount: 0, outputIds: [], syncCount: 0, syncIds: [] }
      }, {
        projectId: "project-1",
        resourceId: "pipeline-1",
        resourceType: "data-pipeline",
        ...discovery
      }),
      /does not allow capability 'pipeline.execute'/
    );
  });

  it("composes graph, preview, workspace, and deploy through one runtime service contract", async () => {
    const projects = projectService();
    const service = createPipelineService({
      dataConnection: dataConnectionService(),
      modelStudio: modelStudioService(),
      projects
    });
    const scope = {
      projectId: "project-1",
      resourceId: "pipeline-1",
      resourceType: "data-pipeline",
      organizationId: "org-test",
      spaceId: "space-test"
    };

    const graph = await service.graph({ limit: 3 }, scope);
    assert.equal(graph.nodes.some((node) => node.id === "source:orders-source"), true);

    const preview = await service.preview({ nodeKind: "source", sourceId: "orders-source", limit: 2 }, scope);
    assert.equal(preview.ok, true);
    assert.equal(preview.title, "Orders");
    assert.equal(preview.rows.length, 2);

    const syncPreview = await service.preview({ nodeKind: "sync", syncId: "orders-sync", limit: 2 }, scope);
    assert.equal(syncPreview.ok, true);
    assert.equal(syncPreview.title, "Orders sync");
    assert.deepEqual(syncPreview.columns.map((column) => column.key), ["order_id", "amount"]);
    assert.deepEqual(syncPreview.provenance.syncIds, ["orders-sync"]);

    const outputPreview = await service.preview({ nodeKind: "output", target: "orders_output", limit: 2 }, scope);
    assert.equal(outputPreview.ok, true);
    assert.equal(outputPreview.nodeKind, "output");
    assert.deepEqual(outputPreview.columns.map((column) => column.key), ["order_id", "amount"]);
    assert.ok(outputPreview.provenance.diagnostics.some((item) => item.includes("Output target is backed by 1 sync contract")));

    const previewLimits: number[] = [];
    const syncPreviewRequests: DataConnectionSourcePreviewRequest[] = [];
    const samplingService = createPipelineService({
      dataConnection: dataConnectionService({ previewLimits, syncPreviewRequests }),
      projects
    });
    const sampledPreview = await samplingService.preview({
      nodeKind: "source",
      samplingStrategy: "profiledRows",
      sourceId: "orders-source"
    }, scope);
    assert.equal(sampledPreview.provenance.diagnostics.includes("Sampling strategy: profiledRows."), true);
    assert.deepEqual(previewLimits, [12]);

    const sampledSyncPreview = await samplingService.preview({
      nodeKind: "sync",
      samplingStrategy: "firstRows",
      syncId: "orders-sync"
    }, scope);
    assert.equal(sampledSyncPreview.provenance.diagnostics.includes("Sampling strategy: firstRows."), true);
    assert.deepEqual(previewLimits, [12, 5]);

    const incrementalSyncPreview = await samplingService.preview({
      nodeKind: "sync",
      syncId: "orders-sync",
      syncReadMode: "incremental"
    }, scope);
    assert.equal(incrementalSyncPreview.provenance.diagnostics.includes("Sync read mode: incremental."), true);
    assert.equal(syncPreviewRequests[syncPreviewRequests.length - 1]?.transactionType, "append");

    const missingSyncPreview = await createPipelineService({
      dataConnection: dataConnectionService({ missingSyncPreview: true }),
      projects
    }).preview({
      nodeKind: "sync",
      samplingStrategy: "firstRows",
      syncId: "orders-sync",
      syncReadMode: "incremental"
    }, scope);
    assert.equal(missingSyncPreview.ok, false);
    assert.equal(missingSyncPreview.provenance.diagnostics.includes("Sampling strategy: firstRows."), true);
    assert.equal(missingSyncPreview.provenance.diagnostics.includes("Sync read mode: incremental."), true);

    const missingSyncJoinPreview = await createPipelineService({
      dataConnection: dataConnectionService({ missingSyncPreview: true }),
      projects
    }).preview({
      nodeKind: "join",
      limit: 2,
      join: {
        leftSourceId: "orders-source",
        rightSourceId: "orders-source",
        leftInput: { nodeKind: "sync", syncId: "orders-sync" },
        rightInput: { nodeKind: "sync", syncId: "orders-sync" },
        joinType: "left",
        leftKey: "id",
        rightKey: "id"
      }
    }, scope);
    assert.equal(missingSyncJoinPreview.ok, true);
    assert.equal(missingSyncJoinPreview.provenance.actionable, false);
    assert.deepEqual(missingSyncJoinPreview.inputs?.left?.columns.map((column) => column.key), ["id", "status"]);
    assert.deepEqual(missingSyncJoinPreview.inputs?.right?.columns.map((column) => column.key), ["id", "status"]);
    assert.equal(
      missingSyncJoinPreview.provenance.diagnostics.some((item) => item.includes("Sync preview artifact unavailable for orders-sync")),
      true
    );

    const joinSyncPreviewRequests: DataConnectionSourcePreviewRequest[] = [];
    const joinPreview = await createPipelineService({
      dataConnection: dataConnectionService({ syncPreviewRequests: joinSyncPreviewRequests }),
      projects
    }).preview({
      nodeKind: "join",
      limit: 2,
      join: {
        leftSourceId: "orders-source",
        rightSourceId: "orders-source",
        leftInput: { nodeKind: "sync", syncId: "orders-sync" },
        rightInput: { nodeKind: "sync", syncId: "orders-sync" },
        joinType: "left",
        leftKey: "order_id",
        rightKey: "order_id"
      }
    }, scope);
    assert.equal(joinPreview.ok, true);
    assert.deepEqual(joinPreview.columns.map((column) => column.key), ["order_id", "amount", "right_order_id", "right_amount"]);
    assert.deepEqual(joinPreview.inputs?.left?.columns.map((column) => column.key), ["order_id", "amount"]);
    assert.deepEqual(joinPreview.inputs?.right?.columns.map((column) => column.key), ["order_id", "amount"]);
    assert.equal(joinSyncPreviewRequests.length, 2);

    const relationalJoinService = createPipelineService({
      dataConnection: dataConnectionService(),
      projects
    });
    const relationalJoin = async (
      joinType: "inner" | "left" | "right" | "full",
      leftKey = "order_id",
      rightKey = "amount"
    ) => relationalJoinService.preview({
      nodeKind: "join",
      limit: 10,
      join: {
        leftSourceId: "orders-source",
        rightSourceId: "orders-source",
        leftInput: { nodeKind: "sync", syncId: "orders-sync" },
        rightInput: { nodeKind: "sync", syncId: "orders-sync" },
        joinType,
        leftKey,
        rightKey
      }
    }, scope);

    const matchedInnerJoin = await relationalJoin("inner", "order_id", "order_id");
    assert.equal(matchedInnerJoin.ok, true);
    assert.equal(matchedInnerJoin.rowCount, 3);
    assert.deepEqual(matchedInnerJoin.rows[0], ["order-1", "17.25", "order-1", "17.25"]);

    const automaticKeyJoin = await relationalJoin("inner", "auto", "auto");
    assert.equal(automaticKeyJoin.ok, true);
    assert.equal(automaticKeyJoin.rowCount, 3);
    assert.equal(automaticKeyJoin.provenance.diagnostics.includes("Join keys: order_id = order_id"), true);

    const unmatchedInnerJoin = await relationalJoin("inner");
    assert.equal(unmatchedInnerJoin.ok, true);
    assert.equal(unmatchedInnerJoin.rowCount, 0);
    assert.deepEqual(unmatchedInnerJoin.rows, []);

    const unmatchedLeftJoin = await relationalJoin("left");
    assert.equal(unmatchedLeftJoin.rowCount, 3);
    assert.deepEqual(unmatchedLeftJoin.rows[0], ["order-1", "17.25", "", ""]);

    const unmatchedRightJoin = await relationalJoin("right");
    assert.equal(unmatchedRightJoin.rowCount, 3);
    assert.deepEqual(unmatchedRightJoin.rows[0], ["", "", "order-1", "17.25"]);

    const unmatchedFullJoin = await relationalJoin("full");
    assert.equal(unmatchedFullJoin.rowCount, 6);
    assert.deepEqual(unmatchedFullJoin.rows[0], ["order-1", "17.25", "", ""]);
    assert.deepEqual(unmatchedFullJoin.rows[3], ["", "", "order-1", "17.25"]);

    const invalidKeyJoin = await relationalJoin("inner", "missing_left", "missing_right");
    assert.equal(invalidKeyJoin.ok, false);
    assert.equal(
      invalidKeyJoin.provenance.diagnostics.some((item) => item.includes("Join keys could not be resolved")),
      true
    );

    const backendKnnJoin = await relationalJoinService.preview({
      nodeKind: "join",
      limit: 10,
      join: {
        leftSourceId: "orders-source",
        rightSourceId: "orders-source",
        leftInput: { nodeKind: "sync", syncId: "orders-sync" },
        rightInput: { nodeKind: "sync", syncId: "orders-sync" },
        joinType: "knn",
        leftKey: "order_id",
        rightKey: "order_id"
      }
    }, scope);
    assert.equal(backendKnnJoin.ok, false);
    assert.equal(
      backendKnnJoin.provenance.diagnostics.some((item) => item.includes("No synthetic similarity scores")),
      true
    );

    const saved = await service.saveWorkspace({ workspace: workspace(), savedBy: "tester" }, scope);
    assert.equal(saved.persisted, true);
    assert.equal(saved.workspace.projectBinding.resourceId, "pipeline-1");

    const deployed = await service.deployWorkspace({
      expectedResourceUpdatedAt: saved.resource.updatedAt,
      workspace: saved.workspace,
      deployedBy: "tester",
      scope: {
        mode: "selectedOutputs",
        outputCount: 1,
        outputIds: ["output:orders_output"],
        syncCount: 1,
        syncIds: ["sync-1"]
      }
    }, scope);
    assert.equal(deployed.resource.status, "active");
    assert.equal(deployed.deployment.status, "succeeded");
    assert.deepEqual(deployed.deployment.scope?.outputIds, ["output:orders_output"]);
    assert.ok(deployed.deployment.executionId);
    assert.equal(deployed.deployment.artifacts?.length, 1);
    assert.equal(deployed.deployment.artifacts?.[0]?.targetId, "output:orders_output");
    assert.equal(deployed.deployment.artifacts?.[0]?.rowCount, 3);
    assert.equal(deployed.deployment.artifacts?.[0]?.provenance.provider, "data_connection_preview");
  });

  it("builds a non-main branch with branch-aware input scope and leaves the main deployment untouched", async () => {
    const projects = projectService();
    const previewScopes: Array<{
      branchName?: string;
      fallbackBranchNames?: string[];
    }> = [];
    const service = createPipelineService({
      dataConnection: dataConnectionService({ previewScopes }),
      projects
    });
    const scope = {
      projectId: "project-1",
      resourceId: "pipeline-1",
      resourceType: "data-pipeline"
    };
    await service.saveWorkspace({
      workspace: workspace(),
      savedBy: "main-builder"
    }, scope);
    const branched = await service.mutateVersionControl!({
      operation: "createBranch",
      name: "feature/orders",
      globalBranchName: "global/orders-inputs",
      fromBranch: "main"
    }, "branch-builder", scope);
    const feature = branched.state.branches.find((branch) => branch.name === "feature/orders");
    assert.ok(feature);

    const deployed = await service.deployWorkspace({
      branchName: feature.name,
      expectedBranchHeadRevisionId: feature.headRevisionId,
      workspace: feature.workspace,
      deployedBy: "branch-builder",
      scope: {
        mode: "selectedOutputs",
        outputCount: 1,
        outputIds: ["output:orders_output"],
        syncCount: 1,
        syncIds: ["orders-sync"]
      }
    }, scope);

    assert.equal(deployed.resource.status, "draft");
    assert.equal(deployed.deployment.branchName, "feature/orders");
    assert.equal(deployed.deployment.dataBranchName, "global/orders-inputs");
    assert.deepEqual(deployed.deployment.fallbackDataBranchNames, ["main"]);
    assert.deepEqual(deployed.deployment.fallbackBranchNames, ["main"]);
    assert.equal(
      previewScopes.some((candidate) =>
        candidate.branchName === "global/orders-inputs"
        && candidate.fallbackBranchNames?.join(",") === "main"),
      true
    );
    const versionControl = await service.versionControl!(scope);
    assert.equal(
      versionControl.state.branches.find((branch) => branch.name === "main")?.workspace.deployment,
      undefined
    );
    assert.equal(
      versionControl.state.branches.find((branch) => branch.name === "feature/orders")
        ?.workspace.deployment?.executionId,
      deployed.deployment.executionId
    );
  });

  it("replays a trusted scheduled execution without materializing it twice", async () => {
    const previewLimits: number[] = [];
    const service = createPipelineService({
      dataConnection: dataConnectionService({ previewLimits }),
      projects: projectService()
    });
    const scope = {
      projectId: "project-1",
      resourceId: "pipeline-1",
      resourceType: "data-pipeline",
      organizationId: "org-test",
      spaceId: "space-test"
    };
    const request = {
      workspace: workspace(),
      deployedBy: "platform:pipeline-build-scheduler",
      scope: {
        mode: "selectedOutputs" as const,
        outputCount: 1,
        outputIds: ["output:orders_output"],
        syncCount: 1,
        syncIds: ["orders-sync"]
      }
    };

    const first = await service.deployWorkspace(
      request,
      scope,
      undefined,
      { executionId: "scheduled-execution-1" }
    );
    const materializationCalls = previewLimits.length;
    const replayed = await service.deployWorkspace(
      request,
      scope,
      undefined,
      { executionId: "scheduled-execution-1" }
    );

    assert.equal(first.deployment.executionId, "scheduled-execution-1");
    assert.equal(replayed.deployment.executionId, first.deployment.executionId);
    assert.equal(replayed.deployment.deployedAt, first.deployment.deployedAt);
    assert.equal(previewLimits.length, materializationCalls);
  });

  it("executes and materializes a selected relational join before reporting deploy success", async () => {
    const service = createPipelineService({
      dataConnection: dataConnectionService(),
      projects: projectService()
    });
    const scope = { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" };
    const joinWorkspace = workspace();
    joinWorkspace.localJoins = [{
      id: "join-orders",
      label: "Orders joined",
      leftNodeId: "sync:orders-sync",
      rightNodeId: "sync:orders-sync",
      joinType: "inner",
      leftKey: "order_id",
      rightKey: "order_id",
      x: 60,
      y: 40
    }];

    const deployed = await service.deployWorkspace({
      workspace: joinWorkspace,
      deployedBy: "tester",
      scope: {
        mode: "selectedOutputs",
        joinCount: 1,
        joinIds: ["join-orders"],
        outputCount: 0,
        outputIds: [],
        syncCount: 0,
        syncIds: []
      }
    }, scope);

    assert.equal(deployed.deployment.status, "succeeded");
    assert.deepEqual(deployed.deployment.scope?.joinIds, ["join-orders"]);
    assert.deepEqual(deployed.deployment.scope?.syncIds, ["orders-sync"]);
    assert.equal(deployed.deployment.artifacts?.[0]?.nodeKind, "join");
    assert.equal(deployed.deployment.artifacts?.[0]?.rowCount, 3);
    assert.deepEqual(deployed.deployment.artifacts?.[0]?.rows[0], ["order-1", "17.25", "order-1", "17.25"]);
    assert.equal(deployed.deployment.artifacts?.[0]?.provenance.provider, "derived_join_preview");
  });

  it("preserves project dataset lineage when deploying a local output", async () => {
    const service = createPipelineService({
      dataConnection: dataConnectionService(),
      projects: projectService()
    });
    const scope = { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" };
    const localWorkspace = workspace();
    localWorkspace.localOutputs = [{
      id: "local-output:orders",
      sourceNodeId: "local-transform:orders",
      targetName: "local_orders",
      createdAt: "2026-06-03T00:00:00.000Z",
      preview: {
        kind: "tabular",
        fileName: "local_orders.csv",
        sizeBytes: 128,
        columns: [{ key: "order_id", label: "order_id", type: "String" }],
        rows: [["order-1"]],
        rowCount: 1,
        datasetName: "local_orders",
        datasetReference: {
          datasetId: "project-resource:project-1:upload-1",
          sourceId: "upload-source-1",
          projectId: "project-1",
          resourceId: "upload-1",
          resourceType: "upload-files"
        }
      },
      materializationProvenance: {
        provider: "governed_mapping_blueprint",
        sourceIds: ["official-weather-source"],
        syncIds: ["official-weather-sync"],
        snapshotIds: ["official-weather-snapshot"],
        security: { markings: ["public"] },
        diagnostics: ["Validated official observation unit contract."]
      }
    }];

    const deployed = await service.deployWorkspace({
      workspace: localWorkspace,
      deployedBy: "tester",
      scope: {
        mode: "selectedOutputs",
        outputCount: 1,
        outputIds: ["local-output:orders"],
        syncCount: 0,
        syncIds: []
      }
    }, scope);

    assert.deepEqual(deployed.deployment.artifacts?.[0]?.provenance.sourceIds, [
      "official-weather-source",
      "upload-source-1",
      "upload-1",
      "project-resource:project-1:upload-1"
    ]);
    assert.equal(deployed.deployment.artifacts?.[0]?.provenance.provider, "governed_mapping_blueprint");
    assert.deepEqual(deployed.deployment.artifacts?.[0]?.provenance.syncIds, ["official-weather-sync"]);
    assert.deepEqual(deployed.deployment.artifacts?.[0]?.provenance.security.markings, ["public"]);
    assert.equal(deployed.deployment.artifacts?.[0]?.provenance.diagnostics.some((item) => item.includes("official-weather-snapshot")), true);
    assert.equal(
      deployed.deployment.artifacts?.[0]?.provenance.diagnostics.some((item) => item.includes("project resource upload-1")),
      true
    );
  });

  it("preserves a governed sync dependency, source identity, and security through a local transform deployment", async () => {
    const governedDataConnection = dataConnectionService();
    governedDataConnection.registry = async () => {
      const value = registry();
      return {
        ...value,
        sources: value.sources.map((source) => ({
          ...source,
          security: { policyId: "licensed-source-policy", markings: ["licensed", "source:orders"] }
        }))
      };
    };
    const service = createPipelineService({
      dataConnection: governedDataConnection,
      projects: projectService()
    });
    const scope = { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" };
    const localWorkspace = workspace();
    localWorkspace.localTransforms = [{
      id: "local-transform:orders",
      sourceNodeId: "sync:orders-sync",
      label: "Clean orders",
      createdAt: "2026-07-21T00:00:00.000Z",
      steps: [],
      preview: {
        kind: "tabular",
        fileName: "clean_orders.csv",
        sizeBytes: 64,
        columns: [{ key: "order_id", label: "order_id", type: "String" }],
        rows: [["order-1"]],
        rowCount: 1,
        datasetName: "clean_orders"
      }
    }];
    localWorkspace.localOutputs = [{
      id: "local-output:orders",
      sourceNodeId: "local-transform:orders",
      targetName: "clean_orders",
      createdAt: "2026-07-21T00:00:00.000Z",
      preview: localWorkspace.localTransforms[0]!.preview
    }];

    const deployed = await service.deployWorkspace({
      workspace: localWorkspace,
      deployedBy: "tester",
      scope: {
        mode: "selectedOutputs",
        outputCount: 1,
        outputIds: ["local-output:orders"],
        syncCount: 1,
        syncIds: ["orders-sync"]
      }
    }, scope);

    assert.deepEqual(deployed.deployment.artifacts?.[0]?.provenance.syncIds, ["orders-sync"]);
    assert.deepEqual(deployed.deployment.artifacts?.[0]?.provenance.sourceIds, ["orders-source"]);
    assert.deepEqual(deployed.deployment.artifacts?.[0]?.provenance.security, {
      policyId: "licensed-source-policy",
      markings: ["licensed", "source:orders"]
    });
    assert.equal(
      deployed.deployment.artifacts?.[0]?.provenance.diagnostics.some((item) => item.includes("upstream Source orders-source")),
      true
    );
    assert.deepEqual(deployed.deployment.scope?.syncIds, ["orders-sync"]);
  });

  it("materializes every uploaded CSV row server-side instead of deploying the 50-row preview", async () => {
    const service = createPipelineService({
      dataConnection: dataConnectionService(),
      projects: projectServiceWithUpload(
        "order_id,amount\norder-1,17.25\norder-2,44.50\norder-3,19.00\n",
        ["pipeline-builders"]
      )
    });
    const fullWorkspace = workspace();
    const preview = {
      kind: "tabular" as const,
      fileName: "orders.csv",
      mimeType: "text/csv",
      sizeBytes: 68,
      columns: [
        { key: "order_id", label: "order_id", type: "String" },
        { key: "amount", label: "amount", type: "Double" }
      ],
      rows: [["order-1", "17.25"]],
      rowCount: 3,
      datasetName: "orders"
    };
    fullWorkspace.localUploads = [{
      resourceId: "upload-1",
      resourceName: "orders.csv",
      uploadedAt: "2026-06-03T00:00:00.000Z",
      files: [preview]
    }];
    fullWorkspace.localOutputs = [{
      id: "local-output:orders-full",
      sourceNodeId: "local-upload:upload-1:0",
      targetName: "orders_full",
      createdAt: "2026-06-03T00:00:00.000Z",
      preview
    }];

    const deployed = await service.deployWorkspace({
      workspace: fullWorkspace,
      deployedBy: "tester",
      scope: {
        mode: "selectedOutputs",
        outputCount: 1,
        outputIds: ["local-output:orders-full"],
        syncCount: 0,
        syncIds: []
      }
    }, {
      projectId: "project-1",
      resourceId: "pipeline-1",
      resourceType: "data-pipeline",
      actor: "tester",
      actorGroups: ["pipeline-builders"]
    });

    const artifact = deployed.deployment.artifacts?.[0];
    assert.equal(artifact?.rowCount, 3);
    assert.deepEqual(artifact?.rows, [
      ["order-1", "17.25"],
      ["order-2", "44.50"],
      ["order-3", "19.00"]
    ]);
    assert.deepEqual(artifact?.provenance.sourceIds, ["upload-1", "file-orders"]);
    assert.equal(artifact?.provenance.diagnostics.some((item) => item.includes("all 3 rows")), true);
    assert.equal(artifact?.provenance.diagnostics.some((item) => item.includes("SHA-256 test-sha256")), true);
  });

  it("materializes a Dataset Preview handoff through its governed project file binding", async () => {
    const dataConnection = dataConnectionService();
    const projects = projectServiceWithUpload("order_id,amount\norder-1,17.25\norder-2,44.50\norder-3,19.00\n");
    const fullWorkspace = workspace();
    const preview = {
      kind: "tabular" as const,
      fileName: "orders.dataset",
      sizeBytes: 68,
      columns: [
        { key: "order_id", label: "order_id", type: "String" },
        { key: "amount", label: "amount", type: "Double" }
      ],
      rows: [["order-1", "17.25"]],
      rowCount: 3,
      datasetName: "orders",
      datasetReference: {
        datasetId: "upload-1",
        projectId: "project-1",
        resourceId: "upload-1",
        resourceType: "upload-files",
        fileId: "file-orders",
        fileName: "orders.csv",
        fileSha256: "test-sha256"
      }
    };
    fullWorkspace.localUploads = [{
      resourceId: "foundry-dataset:upload-1:orders",
      resourceName: "orders",
      uploadedAt: "2026-06-03T00:00:00.000Z",
      sourceDataset: preview.datasetReference,
      files: [preview]
    }];
    fullWorkspace.localOutputs = [{
      id: "local-output:dataset-preview-orders",
      sourceNodeId: "local-upload:foundry-dataset:upload-1:orders:0",
      targetName: "orders_full",
      createdAt: "2026-06-03T00:00:00.000Z",
      preview
    }];

    const deployed = await executePipelineDeployment(
      fullWorkspace,
      {
        mode: "selectedOutputs",
        outputCount: 1,
        outputIds: ["local-output:dataset-preview-orders"],
        syncCount: 0,
        syncIds: []
      },
      {
        projectId: "project-1",
        resourceId: "pipeline-1",
        resourceType: "data-pipeline",
        actor: "tester",
        sourceAccessMode: "operate"
      },
      { dataConnection, projects, namespace: "test" }
    );

    const artifact = deployed.artifacts[0];
    assert.equal(artifact?.rowCount, 3);
    assert.deepEqual(artifact?.provenance.sourceIds, ["upload-1", "file-orders"]);
  });

  it("rejects a truncated local preview when its full source cannot be resolved", async () => {
    const service = createPipelineService({ dataConnection: dataConnectionService(), projects: projectService() });
    const truncatedWorkspace = workspace();
    truncatedWorkspace.localOutputs = [{
      id: "local-output:truncated-transform",
      sourceNodeId: "local-transform:orders",
      targetName: "truncated_orders",
      createdAt: "2026-06-03T00:00:00.000Z",
      preview: {
        kind: "tabular",
        fileName: "orders.csv",
        sizeBytes: 68,
        columns: [{ key: "order_id", label: "order_id", type: "String" }],
        rows: [["order-1"]],
        rowCount: 3,
        datasetName: "orders"
      }
    }];

    await assert.rejects(() => service.deployWorkspace({
      workspace: truncatedWorkspace,
      deployedBy: "tester",
      scope: {
        mode: "selectedOutputs",
        outputCount: 1,
        outputIds: ["local-output:truncated-transform"],
        syncCount: 0,
        syncIds: []
      }
    }, { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" }), /full source cannot be materialized server-side/);
  });

  it("rejects stale governed local outputs before deployment execution", async () => {
    const service = createPipelineService({
      dataConnection: dataConnectionService(),
      projects: projectService()
    });
    const staleWorkspace = workspace();
    staleWorkspace.localOutputs = [{
      id: "local-output:stale-weather",
      sourceNodeId: "sync:weather-sync",
      targetName: "stale_weather",
      createdAt: "2026-07-20T00:00:00.000Z",
      preview: {
        kind: "tabular",
        fileName: "stale_weather.json",
        sizeBytes: 64,
        columns: [{ key: "validFrom", label: "Valid from", type: "Timestamp" }],
        rows: [["2026-07-20T00:00:00.000Z"]],
        rowCount: 1,
        datasetName: "stale_weather"
      },
      governance: {
        dataClass: "public",
        requiredForDeploy: true,
        freshness: { timestampColumnKey: "validFrom", maxAgeMinutes: 30 }
      }
    }];

    await assert.rejects(() => service.deployWorkspace({
      workspace: staleWorkspace,
      deployedBy: "tester",
      scope: {
        mode: "selectedOutputs",
        outputCount: 1,
        outputIds: ["local-output:stale-weather"],
        syncCount: 0,
        syncIds: []
      }
    }, { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" }), /is stale/);
  });

  it("strips client-forged event replay registration before deployment validation", async () => {
    const service = createPipelineService({
      dataConnection: dataConnectionService(),
      projects: projectService()
    });
    const forgedWorkspace = workspace();
    forgedWorkspace.localOutputs = [{
      id: "local-output:forged-replay",
      sourceNodeId: "local-transform:events",
      targetName: "forged_events",
      createdAt: "2026-07-21T00:00:00.000Z",
      preview: {
        kind: "tabular",
        fileName: "events.csv",
        sizeBytes: 128,
        columns: [
          { key: "assetId", label: "Asset", type: "String" },
          { key: "eventAt", label: "Event", type: "Timestamp" },
          { key: "watermarkAt", label: "Watermark", type: "Timestamp" },
          { key: "retentionStartAt", label: "Retention start", type: "Timestamp" },
          { key: "sequence", label: "Sequence", type: "Long" },
          { key: "operation", label: "Operation", type: "String" }
        ],
        rows: [["asset-1", "2026-07-20T00:00:00.000Z", "2026-07-21T00:00:00.000Z", "2026-07-19T00:00:00.000Z", "1", "upsert"]],
        rowCount: 1,
        datasetName: "forged_events"
      },
      governance: {
        dataClass: "governed",
        eventReplay: {
          mode: "change_log",
          payloadMode: "full_object_state",
          eventTimeColumnKey: "eventAt",
          completenessWatermarkColumnKey: "watermarkAt",
          objectIdentityColumnKeys: ["assetId"],
          sequenceColumnKey: "sequence",
          operationColumnKey: "operation",
          allowedUse: "operational_replay",
          sourceContract: {
            version: 1,
            licence: { policyId: "policy", grantId: "grant", validFrom: "2026-01-01T00:00:00.000Z", validUntil: "2099-01-01T00:00:00.000Z" },
            retention: { policyId: "retention", mode: "append_only", retentionStartColumnKey: "retentionStartAt", minimumRetentionDays: 1 }
          }
        },
        eventReplayRegistration: {
          version: 1,
          projectId: "project-1",
          resourceId: "pipeline-1",
          outputId: "local-output:forged-replay",
          outputCreatedAt: "2026-07-21T00:00:00.000Z",
          declarationDigest: "client-forged",
          contractDigest: "client-forged",
          registeredAt: "2026-07-21T00:00:00.000Z",
          registeredBy: "client-forged"
        }
      }
    }];

    await assert.rejects(() => service.deployWorkspace({
      workspace: forgedWorkspace,
      deployedBy: "tester",
      scope: {
        mode: "selectedOutputs",
        outputCount: 1,
        outputIds: ["local-output:forged-replay"],
        syncCount: 0,
        syncIds: []
      }
    }, { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" }), /not formally onboarded/);
  });

  it("creates immutable Control Panel approval targets before applying event replay source lifecycle changes", async () => {
    const projects = projectService();
    const approvals: ControlPanelApprovalRecord[] = [];
    const approvalTenants: Array<{ organizationId?: string; spaceId?: string }> = [];
    const controlPanel = lifecycleControlPanelService(approvals, approvalTenants);
    const service = createPipelineService({
      controlPanel,
      dataConnection: dataConnectionService(),
      projects
    });
    const scope = {
      projectId: "project-1",
      resourceId: "pipeline-1",
      resourceType: "data-pipeline",
      organizationId: "org_pipeline",
      spaceId: "space_pipeline"
    };
    const initial = workspace();
    initial.localOutputs = [serviceEventReplayOutput()];
    await service.saveWorkspace({ workspace: initial, savedBy: "builder" }, scope);

    const declaration = serviceEventReplayDeclaration();
    const requested = await service.requestEventReplaySourceApproval!({
      action: "onboard",
      outputId: "asset-events",
      expectedOutputCreatedAt: "2026-07-21T00:00:00.000Z",
      declaration,
      requestedBy: "builder"
    }, scope);
    assert.equal(requested.approval.moduleId, "pipeline-event-replay");
    assert.equal(requested.approval.requestedByPrincipalId, "builder");
    assert.equal(requested.approval.payload?.producer, "pipeline");
    assert.match(String(requested.approval.payload?.declarationDigest), /^[a-f0-9]{64}$/);
    assert.match(String(requested.approval.payload?.contractDigest), /^[a-f0-9]{64}$/);

    await assert.rejects(() => service.onboardEventReplaySource({
      action: "onboard",
      outputId: "asset-events",
      expectedOutputCreatedAt: "2026-07-21T00:00:00.000Z",
      declaration,
      registeredBy: "builder"
    }, scope), /requires approvalId/);

    requested.approval.status = "approved";
    requested.approval.reviewedAt = "2026-07-21T00:01:00.000Z";
    requested.approval.reviewedBy = "independent-reviewer";
    requested.approval.reviewedByPrincipalId = "independent-reviewer";
    requested.approval.updatedAt = requested.approval.reviewedAt;
    const onboarded = await service.onboardEventReplaySource({
      action: "onboard",
      approvalId: requested.approval.approvalId,
      outputId: "asset-events",
      expectedOutputCreatedAt: "2026-07-21T00:00:00.000Z",
      declaration,
      registeredBy: "builder"
    }, scope);
    assert.equal(onboarded.registration.approvalId, requested.approval.approvalId);
    assert.equal(onboarded.registration.approvedBy, "independent-reviewer");
    assert.equal(onboarded.workspace.localOutputs[0]?.governance?.eventReplayRegistrationHistory?.length, 1);
    assert.equal(requested.approval.consumption?.consumer, "pipeline-event-replay");
    assert.equal(requested.approval.consumption?.consumedBy, "builder");

    const retried = await service.onboardEventReplaySource({
      action: "onboard",
      approvalId: requested.approval.approvalId,
      outputId: "asset-events",
      expectedOutputCreatedAt: "2026-07-21T00:00:00.000Z",
      declaration,
      registeredBy: "builder"
    }, scope);
    assert.equal(retried.registration.registeredAt, onboarded.registration.registeredAt);
    assert.equal(retried.workspace.localOutputs[0]?.governance?.eventReplayRegistrationHistory?.length, 1);
    const governance = await service.eventReplaySourceGovernance!(scope);
    assert.deepEqual(governance.summary, {
      total: 1,
      active: 1,
      expiring: 0,
      expired: 0,
      revoked: 0,
      invalid: 0,
      unconsumedApprovals: 0
    });
    assert.equal(governance.items[0]?.approvalConsumption, "consumed");
    assert.equal(approvalTenants.length > 0, true);
    assert.equal(approvalTenants.every((tenant) =>
      tenant.organizationId === "org_pipeline" && tenant.spaceId === "space_pipeline"
    ), true);
  });

  it("rejects deployment when a requested output cannot be resolved or executed", async () => {
    const service = createPipelineService({
      dataConnection: dataConnectionService(),
      projects: projectService()
    });
    const scope = { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" };

    await assert.rejects(() => service.deployWorkspace({
      workspace: workspace(),
      deployedBy: "tester",
      scope: {
        mode: "selectedOutputs",
        outputCount: 1,
        outputIds: ["output:missing"],
        syncCount: 0,
        syncIds: []
      }
    }, scope), /output output:missing was not found/);
  });

  it("resolves published Model Studio versions for trained model graph and preview", async () => {
    const service = createPipelineService({
      dataConnection: dataConnectionService(),
      modelStudio: modelStudioService(),
      projects: projectService()
    });
    const scope = {
      projectId: "project-1",
      resourceId: "pipeline-1",
      resourceType: "data-pipeline"
    };
    const graph = await service.graph({
      trainedModels: [{
        sourceNodeId: "source:orders-source",
        model: {
          modelId: "model-order-risk",
          modelName: "Order risk",
          modelVersionId: "v1"
        }
      }]
    }, scope);
    const request = graph.nodes.find((node) => node.kind === "trainedModel")?.previewRequest as PipelinePreviewRequest | undefined;

    assert.equal(graph.summary.trainedModels, 1);
    assert.equal(request?.trainedModel?.model.modelResource?.resourceId, "model-order-risk");
    assert.equal(request?.trainedModel?.model.artifactUri, "model-artifacts://model-order-risk/v1");

    const modelPreview = await service.preview(request as PipelinePreviewRequest, scope);
    assert.equal(modelPreview.ok, true);
    assert.equal(modelPreview.nodeKind, "trainedModel");
    assert.equal(modelPreview.provenance.provider, "model_studio_inference_preview");
    assert.deepEqual(modelPreview.columns.map((column) => column.key), ["id", "status", "risk_score"]);
  });

  it("previews Data Connection sync outputs from the project mirror active view before artifact samples", async () => {
    const mirrorRows = [mirroredRow({
      payload: {
        "Order ID": "order-101",
        Amount: 99.5
      },
      sourcePrimaryKey: "orders:orders-sync:order-101"
    })];
    const service = createPipelineService({
      dataConnection: dataConnectionService(),
      dataConnectionMirrorDataset: mirrorDatasetPersistence(mirrorRows),
      projects: projectService(),
      storage: { namespace: "foundry-platform" }
    });
    const scope = {
      projectId: "project-1",
      resourceId: "pipeline-1",
      resourceType: "data-pipeline"
    };

    const syncPreview = await service.preview({
      nodeKind: "sync",
      syncId: "orders-sync",
      limit: 10,
      syncReadMode: "incremental"
    }, scope);
    assert.equal(syncPreview.ok, true);
    assert.equal(syncPreview.masked, false);
    assert.deepEqual(syncPreview.columns.map((column) => column.key), [
      "order_id",
      "amount",
      "_source_primary_key",
      "_updated_at",
      "_last_run_id",
      "_mirror_id"
    ]);
    assert.deepEqual(syncPreview.rows[0]?.slice(0, 2), ["order-101", "99.5"]);
    assert.equal(syncPreview.provenance.diagnostics.some((item) => item.includes("Data Connection mirror dataset")), true);
    assert.equal(syncPreview.provenance.diagnostics.includes("Sync read mode: incremental."), true);

    const outputPreview = await service.preview({
      nodeKind: "output",
      target: "orders_output",
      limit: 10
    }, scope);
    assert.equal(outputPreview.nodeKind, "output");
    assert.deepEqual(outputPreview.rows[0]?.slice(0, 2), ["order-101", "99.5"]);
    assert.equal(outputPreview.provenance.diagnostics.some((item) => item.includes("Output target is backed by 1 sync contract")), true);
    assert.equal(outputPreview.provenance.diagnostics.some((item) => item.includes("Data Connection mirror dataset")), true);

    const stableIdentityPreview = await service.preview({
      nodeKind: "output",
      target: "renamed or Unicode display target 镜像",
      syncId: "orders-sync",
      limit: 10
    }, scope);
    assert.equal(stableIdentityPreview.ok, true);
    assert.equal(stableIdentityPreview.nodeKind, "output");
    assert.deepEqual(stableIdentityPreview.rows[0]?.slice(0, 2), ["order-101", "99.5"]);
    assert.deepEqual(stableIdentityPreview.provenance.syncIds, ["orders-sync"]);
  });

  it("previews a configured sync from its saved child-source mirror rows", async () => {
    const aliasRegistry = registry();
    const baseSource = aliasRegistry.sources[0]!;
    const baseSync = aliasRegistry.syncs[0]!;
    aliasRegistry.sources = [
      {
        ...baseSource,
        id: "configured-source",
        name: "Configured Windchill",
        syncIds: ["configured-parts-sync"]
      },
      {
        ...baseSource,
        id: "saved-parts-source",
        name: "Parts",
        syncIds: ["saved-parts-sync"]
      }
    ];
    aliasRegistry.syncs = [
      {
        ...baseSync,
        id: "configured-parts-sync",
        sourceId: "configured-source",
        connectorSourceId: "connector-template",
        connectorSyncId: "sync-parts",
        name: "Windchill parts",
        target: "parts-output",
        objectRefs: ["entityset:ProdMgmt/Parts"]
      },
      {
        ...baseSync,
        id: "saved-parts-sync",
        sourceId: "saved-parts-source",
        connectorSourceId: "configured-source",
        connectorSyncId: "sync-parts",
        name: "Parts",
        target: "parts-output / raw/parts",
        objectRefs: ["entityset:ProdMgmt/Parts"]
      }
    ];
    const service = createPipelineService({
      dataConnection: dataConnectionService({
        registry: aliasRegistry,
        missingSyncPreview: true
      }),
      dataConnectionMirrorDataset: mirrorDatasetPersistence([mirroredRow({
        sourceId: "saved-parts-source",
        sourceInstanceId: "source-instance:saved-parts-source",
        sourcePrimaryKey: "saved-parts-sync:part-1",
        mirrorId: "source-mirror:project-1:dataset:parts:saved-parts-source:saved-parts-sync",
        targetDatasetId: "dataset:parts",
        targetObjectTypeId: "entityset:ProdMgmt/Parts",
        payload: { Number: "P-001", Name: "Pump" }
      })]),
      projects: projectService(),
      storage: { namespace: "foundry-platform" }
    });

    const preview = await service.preview({
      nodeKind: "sync",
      syncId: "configured-parts-sync",
      limit: 10
    }, {
      projectId: "project-1",
      resourceId: "pipeline-1",
      resourceType: "data-pipeline"
    });

    assert.equal(preview.ok, true);
    assert.deepEqual(preview.rows[0]?.slice(0, 2), ["P-001", "Pump"]);
    assert.deepEqual(preview.provenance.sourceIds, ["saved-parts-source"]);
    assert.deepEqual(preview.provenance.syncIds, [
      "configured-parts-sync",
      "saved-parts-sync"
    ]);
    assert.equal(preview.provenance.diagnostics.some((item) =>
      item.includes("Resolved materialized connector sync alias")
    ), true);
  });

  it("keeps project-resource workspace dependency inside the service boundary", async () => {
    const service = createPipelineService({
      dataConnection: dataConnectionService()
    });

    await assert.rejects(
      () => service.workspace({ projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" }),
      /pipeline workspace requires core.projects/
    );
  });
});

function modelStudioService(): PlatformModelStudioService {
  return {
    workspace: async () => modelWorkspace(),
    runtime: async () => ({
      status: "configured",
      endpoint: "http://model-runtime",
      isolation: "external_worker",
      executionMode: "training_worker",
      trainingExecutionSupported: true,
      defaultFrameworks: ["sklearn"],
      artifactRoot: "model-artifacts://",
      diagnostics: []
    }),
    createTrainingJob: async () => {
      throw new Error("not implemented");
    },
    promoteModelVersion: async () => {
      throw new Error("not implemented");
    }
  };
}

function modelWorkspace(): ModelStudioWorkspaceResponse {
  const now = "2026-06-03T00:00:00.000Z";
  return {
    ok: true,
    kind: "model_studio_workspace",
    generatedAt: now,
    runtime: {
      status: "configured",
      endpoint: "http://model-runtime",
      isolation: "external_worker",
      executionMode: "training_worker",
      trainingExecutionSupported: true,
      defaultFrameworks: ["sklearn"],
      artifactRoot: "model-artifacts://",
      diagnostics: []
    },
    summary: {
      models: 1,
      publishedModels: 1,
      trainingJobs: 0,
      runningJobs: 0,
      failedJobs: 0
    },
    models: [{
      modelId: "model-order-risk",
      name: "Order risk",
      status: "published",
      taskType: "classification",
      createdAt: now,
      updatedAt: now,
      createdBy: "tester",
      projectBinding: {
        projectId: "project-1",
        resourceId: "model-order-risk",
        resourceType: "model",
        resourceName: "Order risk"
      },
      latestVersionId: "v1",
      versions: [{
        versionId: "v1",
        modelId: "model-order-risk",
        status: "published",
        framework: "sklearn",
        createdAt: now,
        createdBy: "tester",
        artifactUri: "model-artifacts://model-order-risk/v1",
        adapter: {
          kind: "sklearn",
          entrypoint: "model/predict.py"
        },
        inputSchema: [
          { id: "id", label: "id", type: "string", required: true },
          { id: "status", label: "status", type: "string", required: true }
        ],
        outputSchema: [
          { id: "id", label: "id", type: "string", required: true },
          { id: "status", label: "status", type: "string", required: true },
          { id: "risk_score", label: "risk_score", type: "double", required: true }
        ],
        metrics: []
      }],
      consumers: []
    }],
    trainingJobs: [],
    nextActions: []
  };
}

function lifecycleControlPanelService(
  approvals: ControlPanelApprovalRecord[],
  tenants: Array<{ organizationId?: string; spaceId?: string }> = []
): PlatformControlPanelService {
  const service: PlatformControlPanelService = {
    forTenant: (tenant) => {
      tenants.push(tenant);
      return service;
    },
    modules: async () => ({ ok: true, kind: "control_panel_modules", generatedAt: "", modules: [] }),
    readSettings: async () => { throw new Error("not implemented"); },
    writeSettings: async () => { throw new Error("not implemented"); },
    approvals: async () => ({
      ok: true,
      kind: "control_panel_approvals",
      generatedAt: "",
      items: approvals,
      summary: {
        total: approvals.length,
        byStatus: {
          pending: approvals.filter((approval) => approval.status === "pending").length,
          approved: approvals.filter((approval) => approval.status === "approved").length,
          rejected: approvals.filter((approval) => approval.status === "rejected").length
        }
      },
      page: { limit: 100, nextCursor: null }
    }),
    getApproval: async (approvalId) => {
      const approval = approvals.find((candidate) => candidate.approvalId === approvalId);
      if (!approval) throw new Error(`Unknown approval ${approvalId}`);
      return approval;
    },
    createApproval: async (request) => {
      const now = "2026-07-21T00:00:00.000Z";
      const approval: ControlPanelApprovalRecord = {
        approvalId: `approval-${approvals.length + 1}`,
        kind: "control_panel_approval",
        moduleId: request.moduleId,
        title: request.title,
        status: "pending",
        createdAt: now,
        updatedAt: now,
        requestedAt: now,
        requestedBy: request.requestedBy,
        requestedByPrincipalId: request.requestedByPrincipalId,
        summary: request.summary,
        notes: request.notes,
        payload: request.payload
      };
      approvals.push(approval);
      return { ok: true, kind: "control_panel_approval", generatedAt: now, approval };
    },
    consumeApproval: async (approvalId, request) => {
      const approval = approvals.find((candidate) => candidate.approvalId === approvalId);
      if (!approval) throw new Error(`Unknown approval ${approvalId}`);
      if (approval.consumption) {
        if (approval.consumption.consumer === request.consumer && approval.consumption.idempotencyKey === request.idempotencyKey) {
          return { ok: true, kind: "control_panel_approval", generatedAt: approval.updatedAt, approval };
        }
        throw new Error("approval already consumed");
      }
      const consumedAt = "2026-07-21T00:02:00.000Z";
      approval.updatedAt = consumedAt;
      approval.consumption = {
        consumer: request.consumer,
        idempotencyKey: request.idempotencyKey,
        consumedAt,
        consumedBy: request.actor ?? "unknown",
        evidence: request.evidence
      };
      return { ok: true, kind: "control_panel_approval", generatedAt: consumedAt, approval };
    },
    decideApproval: async () => { throw new Error("not implemented"); }
  };
  return service;
}

function serviceEventReplayDeclaration(): PipelineEventReplaySourceDeclaration {
  return {
    mode: "change_log",
    payloadMode: "full_object_state",
    eventTimeColumnKey: "eventAt",
    completenessWatermarkColumnKey: "watermarkAt",
    objectIdentityColumnKeys: ["assetId"],
    sequenceColumnKey: "sequence",
    operationColumnKey: "operation",
    allowedUse: "operational_replay",
    sourceContract: {
      version: 1,
      licence: {
        policyId: "asset-event-operational-replay",
        grantId: "asset-event-grant",
        validFrom: "2026-01-01T00:00:00.000Z",
        validUntil: "2099-01-01T00:00:00.000Z"
      },
      retention: {
        policyId: "asset-event-retention",
        mode: "append_only",
        retentionStartColumnKey: "retentionStartAt",
        minimumRetentionDays: 1
      }
    }
  };
}

function serviceEventReplayOutput(): PipelineWorkspaceState["localOutputs"][number] {
  return {
    id: "asset-events",
    sourceNodeId: "asset-events-transform",
    targetName: "asset_events",
    createdAt: "2026-07-21T00:00:00.000Z",
    preview: {
      kind: "tabular",
      fileName: "asset-events.csv",
      sizeBytes: 256,
      columns: [
        { key: "assetId", label: "Asset", type: "String" },
        { key: "eventAt", label: "Event time", type: "Timestamp" },
        { key: "watermarkAt", label: "Watermark", type: "Timestamp" },
        { key: "retentionStartAt", label: "Retention start", type: "Timestamp" },
        { key: "sequence", label: "Sequence", type: "Long" },
        { key: "operation", label: "Operation", type: "String" }
      ],
      rows: [[
        "asset-1",
        "2026-07-20T00:00:00.000Z",
        "2026-07-21T00:00:00.000Z",
        "2026-07-19T00:00:00.000Z",
        "1",
        "upsert"
      ]],
      rowCount: 1,
      datasetName: "asset_events"
    },
    governance: { dataClass: "governed" }
  };
}

function workspace(): PipelineWorkspaceState {
  return {
    version: 1,
    projectBinding: {
      projectId: "project-1",
      resourceId: "pipeline-1",
      resourceType: "data-pipeline",
      resourceName: "Orders pipeline"
    },
    layout: { pipelineStarted: true },
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localOutputs: []
  };
}

function projectResource(): PlatformProjectResourceRecord {
  const now = "2026-06-03T00:00:00.000Z";
  return {
    projectId: "project-1",
    resourceId: "pipeline-1",
    name: "Orders pipeline",
    kind: "workspace",
    resourceType: "data-pipeline",
    status: "draft",
    icon: "flow-linear",
    createdAt: now,
    createdBy: "tester",
    updatedAt: now,
    updatedBy: "tester",
    tags: [],
    metadata: {}
  };
}

function projectService(): PlatformProjectService {
  let resource = projectResource();
  const resources = new Map<string, PlatformProjectResourceRecord>([[resource.resourceId, resource]]);
  return {
    listProjects: async () => ({ ok: true, kind: "platform_projects", generatedAt: "", total: 0, items: [] ,
                                           page: { limit: 100, nextCursor: null }}),
    getProject: async () => ({ ok: true, kind: "platform_project", generatedAt: "", project: null }),
    createProject: async () => ({ ok: true, kind: "platform_project", generatedAt: "", project: null }),
    listProjectMembers: async () => ({ ok: true, kind: "platform_project_members", generatedAt: "", total: 0, members: [] }),
    updateProjectMember: async () => ({ ok: true, kind: "platform_project", generatedAt: "", project: null }),
    removeProjectMember: async () => ({ ok: true, kind: "platform_project", generatedAt: "", project: null }),
    listResourceTypes: async () => ({ ok: true, kind: "platform_project_resource_types", generatedAt: "", total: 0, resourceTypes: [] }),
    listResources: async () => ({
      ok: true,
      kind: "platform_project_resources",
      generatedAt: "",
      total: resources.size,
      items: [...resources.values()],
      page: { limit: 100, nextCursor: null }}),
    getResource: async (_projectId, resourceId) => {
      const found = resources.get(resourceId);
      if (!found) {
        const error = new Error("project resource not found") as Error & { status?: number };
        error.status = 404;
        throw error;
      }
      return { ok: true, kind: "platform_project_resource", generatedAt: "", resource: found };
    },
    createResource: async (projectId, request) => {
      const created: PlatformProjectResourceRecord = {
        projectId,
        resourceId: String(request.resourceId),
        name: String(request.name),
        kind: request.kind === "folder" || request.kind === "repository" || request.kind === "workspace" || request.kind === "link"
          ? request.kind
          : "file",
        resourceType: String(request.resourceType),
        status: request.status === "active" || request.status === "draft" || request.status === "archived"
          ? request.status
          : "draft",
        icon: String(request.icon),
        ...(request.section ? { section: String(request.section) } : {}),
        createdAt: "2026-06-03T00:00:00.000Z",
        createdBy: String(request.actor),
        updatedAt: "2026-06-03T00:00:00.000Z",
        updatedBy: String(request.actor),
        tags: Array.isArray(request.tags) ? request.tags.map(String) : [],
        metadata: request.metadata as Record<string, unknown> | undefined
      };
      resources.set(created.resourceId, created);
      return { ok: true, kind: "platform_project_resource", generatedAt: "", resource: created };
    },
    updateResource: async (_projectId, resourceId, request) => {
      const existing = resources.get(resourceId);
      if (!existing) throw new Error("project resource not found");
      const updated = {
        ...existing,
        status: request.status === "active" || request.status === "draft" || request.status === "archived" ? request.status : existing.status,
        metadata: request.metadata && typeof request.metadata === "object" && !Array.isArray(request.metadata)
          ? request.metadata as Record<string, unknown>
          : existing.metadata
      };
      resources.set(resourceId, updated);
      if (resourceId === resource.resourceId) resource = updated;
      return { ok: true, kind: "platform_project_resource", generatedAt: "", resource: updated };
    },
    archiveResource: async () => ({ ok: true, kind: "platform_project_resource", generatedAt: "", resource }),
    listResourceFiles: async () => ({ ok: true, kind: "platform_project_resource_files", generatedAt: "", total: 0, items: [], page: { limit: 500, nextCursor: null } }),
    readResourceFile: async () => { throw new Error("not implemented"); }
  };
}

function projectServiceWithUpload(csv: string, expectedActorGroups?: string[]): PlatformProjectService {
  return {
    ...projectService(),
    listResourceFiles: async (projectId, resourceId, options) => {
      assert.equal(projectId, "project-1");
      assert.equal(resourceId, "upload-1");
      assert.equal(options?.actor, "tester");
      assert.deepEqual(options?.actorGroups, expectedActorGroups);
      return {
    ok: true,
    kind: "platform_project_resource_files",
    generatedAt: "2026-06-03T00:00:00.000Z",
    total: 1,
    items: [{
            projectId,
            resourceId,
            fileId: "file-orders",
            fileName: "orders.csv",
            mimeType: "text/csv",
            sizeBytes: Buffer.byteLength(csv),
            sha256: "test-sha256",
            createdAt: "2026-06-03T00:00:00.000Z",
            createdBy: "tester"
        }],
    page: { limit: 500, nextCursor: null }
};
    },
    readResourceFile: async (projectId, resourceId, fileId, options) => {
      assert.equal(projectId, "project-1");
      assert.equal(resourceId, "upload-1");
      assert.equal(fileId, "file-orders");
      assert.equal(options?.actor, "tester");
      assert.deepEqual(options?.actorGroups, expectedActorGroups);
      return {
        file: {
          projectId,
          resourceId,
          fileId,
          fileName: "orders.csv",
          mimeType: "text/csv",
          sizeBytes: Buffer.byteLength(csv),
          sha256: "test-sha256",
          createdAt: "2026-06-03T00:00:00.000Z",
          createdBy: "tester"
        },
        content: Buffer.from(csv, "utf8")
      };
    }
  };
}
