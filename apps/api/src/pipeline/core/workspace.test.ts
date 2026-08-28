import assert from "node:assert/strict";
import test from "node:test";
import type { PipelineEventReplaySourceDeclaration, PipelineWorkspaceState } from "#shared/pipeline";
import type { ControlPanelApprovalRecord } from "#shared/control-panel";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceRecord,
  PlatformProjectResourceUpdateRequest,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import {
  deployPipelineWorkspace,
  loadPipelineWorkspace,
  onboardPipelineEventReplaySource,
  savePipelineWorkspace,
  validatePipelineParameterDefinitions,
  validatePipelineParameterDeployment,
  validatePipelineOutputGovernance
} from "./workspace.js";
import { projectManageAccessElevation } from "../../platform/projects/platform_project_access_elevation.js";
import {
  pipelineEventReplayContractDigest,
  pipelineEventReplayDeclarationDigest,
  registerPipelineEventReplaySource
} from "../scheduling/event_replay_source_contract.js";
import { mutatePipelineVersionControl } from "../versioning/version_control.js";

test("pipeline parameter placeholders save but block deployment when referenced", () => {
  const workspace: PipelineWorkspaceState = {
    version: 1,
    projectBinding: {
      projectId: "project-1",
      resourceId: "pipeline-1",
      resourceType: "data-pipeline",
      resourceName: "Pipeline"
    },
    layout: {},
    localUploads: [],
    localJoins: [],
    localOutputs: [],
    parameters: [{
      id: "separator",
      name: "Separator",
      kind: "constant",
      valueType: "String"
    }],
    localTransforms: [{
      id: "transform-1",
      sourceNodeId: "source-1",
      label: "Transform",
      createdAt: "2026-07-29T00:00:00.000Z",
      steps: [{
        id: "concat-1",
        kind: "concatenateStrings",
        columnKey: "name",
        expressionValues: [{ kind: "parameter", parameterId: "separator" }]
      }],
      preview: {
        kind: "tabular",
        fileName: "transform.csv",
        sizeBytes: 1,
        columns: [],
        rows: [],
        rowCount: 0,
        datasetName: "Transform"
      }
    }]
  };

  assert.doesNotThrow(() => validatePipelineParameterDefinitions(workspace));
  assert.throws(
    () => validatePipelineParameterDeployment(workspace),
    /requires a value before deployment/
  );
});

test("pipeline parameter definitions reject malformed typed values on save", () => {
  const workspace = {
    version: 1,
    projectBinding: {
      projectId: "project-1",
      resourceId: "pipeline-1",
      resourceType: "data-pipeline",
      resourceName: "Pipeline"
    },
    layout: {},
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localOutputs: [],
    parameters: [{
      id: "count",
      name: "Count",
      kind: "constant",
      valueType: "Integer",
      value: "invalid"
    }]
  } as unknown as PipelineWorkspaceState;

  assert.throws(
    () => validatePipelineParameterDefinitions(workspace),
    /invalid definition/
  );
});

test("custom functions save as governed workspace definitions and block invalid deployment calls", () => {
  const state = workspace();
  state.customFunctions = [{
    id: "full-name",
    kind: "expression",
    name: "Full name",
    arguments: [{ id: "first", name: "first", valueType: "String" }],
    definition: {
      language: "calculation",
      source: "first",
      expression: { kind: "input", path: "first" }
    }
  }];
  state.localTransforms = [{
    id: "transform-1",
    sourceNodeId: "source-1",
    label: "Transform",
    createdAt: "2026-07-29T00:00:00.000Z",
    steps: [{
      id: "call-1",
      kind: "customFunction",
      columnKey: "",
      customFunctionId: "full-name"
    }],
    preview: {
      kind: "tabular",
      fileName: "transform.csv",
      sizeBytes: 1,
      columns: [],
      rows: [],
      rowCount: 0,
      datasetName: "Transform"
    }
  }];

  assert.doesNotThrow(() => validatePipelineParameterDefinitions(state));
  assert.throws(
    () => validatePipelineParameterDeployment(state),
    /requires argument 'first'/
  );
});

function pipelineResource(): PlatformProjectResourceRecord {
  const now = "2026-06-02T10:00:00.000Z";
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

function workspace(): PipelineWorkspaceState {
  return {
    version: 1,
    projectBinding: {
      projectId: "project-1",
      resourceId: "pipeline-1",
      resourceType: "data-pipeline",
      resourceName: "Orders pipeline"
    },
    layout: {
      pipelineStarted: true,
      localDeploymentStatus: "dirty"
    },
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localOutputs: [],
    customFunctions: [{
      id: "constant-label",
      kind: "expression",
      name: "Constant label",
      arguments: [],
      definition: {
        language: "calculation",
        source: "'governed'",
        expression: { kind: "literal", value: "governed" }
      }
    }]
  };
}

interface ProjectServiceCaptures {
  getResourceOptions: PlatformProjectAccessOptions[];
  updateResourceRequests: Array<
    PlatformProjectResourceUpdateRequest & PlatformProjectAccessOptions
  >;
}

function projectService(initial = pipelineResource(), captures?: ProjectServiceCaptures): PlatformProjectService {
  let resource = initial;
  const materializedResources = new Map<string, PlatformProjectResourceRecord>();
  let updateCount = 0;
  const service: PlatformProjectService = {
    listProjects: async () => ({ ok: true, kind: "platform_projects", generatedAt: "", total: 0, items: [] ,
                                           page: { limit: 100, nextCursor: null }}),
    getProject: async () => { throw new Error("not implemented"); },
    createProject: async () => { throw new Error("not implemented"); },
    listProjectMembers: async () => ({ ok: true, kind: "platform_project_members", generatedAt: "", total: 0, members: [] }),
    updateProjectMember: async () => { throw new Error("not implemented"); },
    removeProjectMember: async () => { throw new Error("not implemented"); },
    listResourceTypes: async () => ({ ok: true, kind: "platform_project_resource_types", generatedAt: "", total: 0, resourceTypes: [] }),
    listResources: async () => ({ ok: true, kind: "platform_project_resources", generatedAt: "", total: 1, items: [resource] ,
                                            page: { limit: 100, nextCursor: null }}),
    getResource: async (_projectId, resourceId, options = {}) => {
      captures?.getResourceOptions.push(options);
      if (resourceId !== resource.resourceId) {
        const materialized = materializedResources.get(resourceId);
        if (materialized) {
          return { ok: true, kind: "platform_project_resource", generatedAt: "", resource: materialized };
        }
        const error = new Error("project resource not found") as Error & { status?: number };
        error.status = 404;
        throw error;
      }
      return { ok: true, kind: "platform_project_resource", generatedAt: "", resource };
    },
    createResource: async (projectId, request) => {
      const created: PlatformProjectResourceRecord = {
        projectId,
        resourceId: String(request.resourceId),
        name: String(request.name),
        kind: "file",
        resourceType: String(request.resourceType),
        status: "active",
        icon: String(request.icon),
        section: String(request.section),
        createdAt: "2026-06-02T10:00:00.000Z",
        createdBy: String(request.actor),
        updatedAt: "2026-06-02T10:00:00.000Z",
        updatedBy: String(request.actor),
        tags: request.tags as string[],
        metadata: request.metadata as Record<string, unknown>
      };
      materializedResources.set(created.resourceId, created);
      return { ok: true, kind: "platform_project_resource", generatedAt: "", resource: created };
    },
    updateResource: async (_projectId, resourceId, request) => {
      if (resourceId !== resource.resourceId) {
        const materialized = materializedResources.get(resourceId);
        if (!materialized) throw new Error("project resource not found");
        const updated: PlatformProjectResourceRecord = {
          ...materialized,
          name: request.name ?? materialized.name,
          metadata: request.metadata as Record<string, unknown>,
          updatedAt: "2026-06-02T10:02:00.000Z"
        };
        materializedResources.set(resourceId, updated);
        return { ok: true, kind: "platform_project_resource", generatedAt: "", resource: updated };
      }
      if (request.expectedUpdatedAt && request.expectedUpdatedAt !== resource.updatedAt) {
        const error = new Error("project resource changed since it was loaded") as Error & { status?: number };
        error.status = 409;
        throw error;
      }
      updateCount += 1;
      captures?.updateResourceRequests.push(request);
      resource = {
        ...resource,
        status: request.status === "active" || request.status === "draft" || request.status === "archived" ? request.status : resource.status,
        updatedAt: new Date(
          Date.parse("2026-06-02T10:00:00.000Z") + updateCount * 5 * 60 * 1000
        ).toISOString(),
        updatedBy: typeof request.actor === "string" ? request.actor : resource.updatedBy,
        metadata: request.metadata && typeof request.metadata === "object" && !Array.isArray(request.metadata)
          ? request.metadata as Record<string, unknown>
          : resource.metadata
      };
      return { ok: true, kind: "platform_project_resource", generatedAt: "", resource };
    },
    replaceResourceFiles: (async (_projectId: string, resourceId: string) => {
      const materialized = materializedResources.get(resourceId);
      if (!materialized) throw new Error("project resource not found");
      materializedResources.set(resourceId, {
        ...materialized,
        updatedAt: "2026-06-02T10:01:00.000Z"
      });
      return {};
    }) as unknown as NonNullable<PlatformProjectService["replaceResourceFiles"]>,
    archiveResource: async () => { throw new Error("not implemented"); },
    listResourceFiles: async () => ({ ok: true, kind: "platform_project_resource_files", generatedAt: "", total: 0, items: [], page: { limit: 500, nextCursor: null } }),
    readResourceFile: async () => { throw new Error("not implemented"); }
  };
  return service;
}

test("pipeline workspace saves and reloads through project resource metadata", async () => {
  const projects = projectService();
  const filters = { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" };
  const savedWorkspace = workspace();
  savedWorkspace.layout.nodeFolders = [{
    id: "inputs",
    name: "Inputs",
    nodeIds: ["sync-wind-speed"]
  }];
  savedWorkspace.layout.collapsedColorGroups = ["blue"];
  savedWorkspace.layout.colorGroups = [{
    color: "blue",
    name: "Reviewed inputs"
  }];
  savedWorkspace.layout.nodeViewStates = {
    "sync-wind-speed": { color: "blue" }
  };
  savedWorkspace.dataConnectionInputs = [{
    sourceId: "source-weather",
    syncIds: ["sync-wind-speed"]
  }];
  savedWorkspace.mappingBlueprints = [{
    id: "mapping-blueprint:pipeline-1:weather",
    name: "Weather",
    importedAt: "2026-07-21T00:00:00.000Z",
    sourceJson: "{}",
    inputSourceIds: ["source-weather"],
    outputNames: ["weather-output"],
    targetObjectTypeId: "WeatherObservation",
    maxObservationAgeMinutes: 30,
    status: "prepared"
  }];

  const saved = await savePipelineWorkspace(projects, filters, {
    workspace: savedWorkspace,
    savedBy: "tester"
  });
  assert.equal(saved.persisted, true);
  assert.equal(saved.workspace.layout.pipelineStarted, true);
  assert.equal(saved.resource.updatedAt, "2026-06-02T10:05:00.000Z");

  const loaded = await loadPipelineWorkspace(projects, filters);
  assert.equal(loaded.persisted, true);
  assert.equal(loaded.workspace.projectBinding.resourceName, "Orders pipeline");
  assert.equal(loaded.workspace.layout.localDeploymentStatus, "dirty");
  assert.deepEqual(loaded.workspace.dataConnectionInputs, [{
    sourceId: "source-weather",
    syncIds: ["sync-wind-speed"]
  }]);
  assert.deepEqual(loaded.workspace.layout.nodeFolders, [{
    id: "inputs",
    name: "Inputs",
    nodeIds: ["sync-wind-speed"]
  }]);
  assert.deepEqual(loaded.workspace.layout.collapsedColorGroups, ["blue"]);
  assert.deepEqual(loaded.workspace.layout.colorGroups, [{
    color: "blue",
    name: "Reviewed inputs"
  }]);
  assert.deepEqual(loaded.workspace.layout.nodeViewStates, {
    "sync-wind-speed": { color: "blue" }
  });
  assert.equal(loaded.workspace.mappingBlueprints?.[0]?.targetObjectTypeId, "WeatherObservation");
});

test("pipeline workspace rejects missing and stale resource versions after both clients load the same state", async () => {
  const projects = projectService();
  const filters = { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" };
  const initialSave = await savePipelineWorkspace(projects, filters, {
    workspace: workspace(),
    savedBy: "initial-builder"
  });
  const firstClient = await loadPipelineWorkspace(projects, filters);
  const secondClient = await loadPipelineWorkspace(projects, filters);
  assert.equal(firstClient.resource.updatedAt, initialSave.resource.updatedAt);
  assert.equal(secondClient.resource.updatedAt, initialSave.resource.updatedAt);

  await assert.rejects(
    savePipelineWorkspace(projects, filters, {
      workspace: firstClient.workspace,
      savedBy: "missing-version-builder"
    }),
    (error: unknown) => {
      assert.equal((error as { status?: number }).status, 409);
      assert.match((error as Error).message, /reload before saving/);
      return true;
    }
  );

  const firstSave = await savePipelineWorkspace(projects, filters, {
    expectedResourceUpdatedAt: firstClient.resource.updatedAt,
    workspace: firstClient.workspace,
    savedBy: "first-builder"
  });
  assert.notEqual(firstSave.resource.updatedAt, firstClient.resource.updatedAt);

  await assert.rejects(
    savePipelineWorkspace(projects, filters, {
      expectedResourceUpdatedAt: secondClient.resource.updatedAt,
      workspace: secondClient.workspace,
      savedBy: "second-builder"
    }),
    (error: unknown) => {
      assert.equal((error as { status?: number }).status, 409);
      assert.match((error as Error).message, /reload before saving/);
      return true;
    }
  );
});

test("pipeline workspace and deployment preserve job groups across persistence round trips", async () => {
  const service = projectService();
  const state = workspace();
  state.buildSettings = {
    mode: "batch",
    computeProfile: "medium",
    profileManagement: "fixed",
    nativeAcceleration: false,
    jobGroups: [{
      id: "priority",
      name: "Priority outputs",
      outputIds: ["output-a", "output-b"],
      computeProfile: "large"
    }]
  };

  const saved = await savePipelineWorkspace(service, {
    projectId: "project-1",
    resourceId: "pipeline-1",
    resourceType: "data-pipeline"
  }, {
    workspace: state,
    savedBy: "tester"
  });
  assert.deepEqual(saved.workspace.buildSettings?.jobGroups, state.buildSettings.jobGroups);

  const deployed = await deployPipelineWorkspace(
    service,
    {
      projectId: "project-1",
      resourceId: "pipeline-1",
      resourceType: "data-pipeline"
    },
    saved.workspace,
    "tester",
    {
      mode: "selectedOutputs",
      outputIds: ["output-a", "output-b"],
      outputCount: 2,
      syncIds: [],
      syncCount: 0,
      jobGroups: [{
        id: "priority",
        name: "Priority outputs",
        outputIds: ["output-a", "output-b"],
        computeProfile: "large"
      }]
    },
    {
      executionId: "execution-job-groups",
      startedAt: "2026-07-30T00:00:00.000Z",
      durationMs: 10,
      scope: {
        mode: "selectedOutputs",
        outputIds: ["output-a", "output-b"],
        outputCount: 2,
        syncIds: [],
        syncCount: 0
      },
      artifacts: [{
        targetId: "output-a",
        nodeKind: "localOutput",
        datasetName: "Output A",
        materializedAt: "2026-07-30T00:00:00.000Z",
        rowCount: 1,
        columns: [],
        rows: [[]],
        provenance: {
          provider: "test",
          sourceIds: [],
          syncIds: [],
          security: { markings: [] },
          diagnostics: []
        }
      }]
    },
    saved.resource.updatedAt
  );

  assert.deepEqual(deployed.workspace.buildSettings?.jobGroups, state.buildSettings.jobGroups);
  assert.deepEqual(deployed.deployment.scope?.jobGroups, state.buildSettings.jobGroups);
});

test("pipeline workspace forwards project access options to resource reads and writes", async () => {
  const captures: ProjectServiceCaptures = {
    getResourceOptions: [],
    updateResourceRequests: []
  };
  const projects = projectService(pipelineResource(), captures);
  const filters = {
    projectId: "project-1",
    resourceId: "pipeline-1",
    resourceType: "data-pipeline",
    actor: "tester",
    actorGroups: ["platform-admins"],
    organizationId: "platform",
    spaceId: "platform-default",
    ...projectManageAccessElevation("tester")
  };

  await savePipelineWorkspace(projects, filters, {
    workspace: workspace(),
    savedBy: "tester"
  });

  assert.deepEqual(captures.getResourceOptions[0], {
    actor: "tester",
    actorGroups: ["platform-admins"],
    organizationId: "platform",
    spaceId: "platform-default",
    ...projectManageAccessElevation("tester")
  });
  assert.equal(captures.updateResourceRequests[0]?.actor, "tester");
  assert.deepEqual(captures.updateResourceRequests[0]?.actorGroups, ["platform-admins"]);
  assert.equal(captures.updateResourceRequests[0]?.organizationId, "platform");
  assert.equal(captures.updateResourceRequests[0]?.spaceId, "platform-default");
  assert.equal(captures.updateResourceRequests[0]?.unrestricted, true);
});

test("pipeline workspace reports empty unsaved resources as not persisted", async () => {
  const loaded = await loadPipelineWorkspace(projectService(), {
    projectId: "project-1",
    resourceId: "pipeline-1",
    resourceType: "data-pipeline"
  });

  assert.equal(loaded.persisted, false);
  assert.equal(loaded.workspace.projectBinding.resourceName, "Orders pipeline");
  assert.deepEqual(loaded.workspace.localUploads, []);
});

test("pipeline deploy marks the resource active and persists deployment state", async () => {
  const projects = projectService();
  const filters = { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" };

  const deployed = await deployPipelineWorkspace(projects, filters, workspace(), "tester", {
    mode: "selectedOutputs",
    outputCount: 1,
    outputIds: ["output-a"],
    syncCount: 1,
    syncIds: ["sync-a"]
  }, {
    executionId: "execution-a",
    startedAt: "2026-06-03T00:00:00.000Z",
    durationMs: 420,
    scope: {
      mode: "selectedOutputs",
      outputCount: 1,
      outputIds: ["output-a"],
      syncCount: 1,
      syncIds: ["sync-a"]
    },
    artifacts: [{
      targetId: "output-a",
      nodeKind: "output",
      datasetName: "orders",
      materializedAt: "2026-06-03T00:00:00.000Z",
      rowCount: 1,
      columns: [{ key: "id", label: "id", type: "String" }],
      rows: [["order-1"]],
      provenance: {
        provider: "connector_snapshot",
        sourceIds: ["source-a"],
        syncIds: ["sync-a"],
        security: { markings: ["source:test"] },
        diagnostics: []
      }
    }]
  });

  assert.equal(deployed.persisted, true);
  assert.equal(deployed.resource.status, "active");
  assert.equal(deployed.deployment.status, "succeeded");
  assert.deepEqual(deployed.deployment.scope, {
    mode: "selectedOutputs",
    joinCount: 0,
    joinIds: [],
    outputCount: 1,
    outputIds: ["output-a"],
    syncCount: 1,
    syncIds: ["sync-a"]
  });
  assert.deepEqual(deployed.workspace.deployment?.scope?.syncIds, ["sync-a"]);
  assert.equal(deployed.workspace.layout.localDeploymentStatus, "succeeded");
  assert.equal(deployed.deployment.executionId, "execution-a");
  assert.equal(deployed.deployment.startedAt, "2026-06-03T00:00:00.000Z");
  assert.equal(deployed.deployment.durationMs, 420);
  assert.equal(deployed.deployment.artifacts?.[0]?.rowCount, 1);
});

test("pipeline branch deploy persists isolated branch state without replacing main deployment", async () => {
  const captures: ProjectServiceCaptures = {
    getResourceOptions: [],
    updateResourceRequests: []
  };
  const projects = projectService(pipelineResource(), captures);
  const filters = { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" };
  const mainWorkspace = workspace();
  mainWorkspace.layout.previewCollapsed = false;
  const savedMain = await savePipelineWorkspace(projects, filters, {
    workspace: mainWorkspace,
    savedBy: "main-builder"
  });
  const branched = await mutatePipelineVersionControl(projects, filters, {
    operation: "createBranch",
    name: "feature/orders",
    globalBranchName: "global/orders-inputs",
    fromBranch: "main"
  }, "branch-builder");
  const feature = branched.state.branches.find((branch) => branch.name === "feature/orders");
  assert.ok(feature);
  const featureWorkspace = structuredClone(feature.workspace);
  featureWorkspace.layout.previewCollapsed = true;

  const deployed = await deployPipelineWorkspace(
    projects,
    filters,
    featureWorkspace,
    "branch-builder",
    {
      mode: "selectedOutputs",
      outputCount: 1,
      outputIds: ["output-feature"],
      syncCount: 0,
      syncIds: []
    },
    {
      executionId: "execution-feature",
      startedAt: "2026-07-30T00:00:00.000Z",
      durationMs: 15,
      scope: {
        mode: "selectedOutputs",
        outputCount: 1,
        outputIds: ["output-feature"],
        syncCount: 0,
        syncIds: []
      },
      artifacts: [{
        targetId: "output-feature",
        nodeKind: "output",
        datasetName: "Feature output",
        materializedAt: "2026-07-30T00:00:00.000Z",
        rowCount: 1,
        columns: [],
        rows: [[]],
        provenance: {
          provider: "test",
          sourceIds: [],
          syncIds: [],
          security: { markings: [] },
          diagnostics: []
        }
      }]
    },
    undefined,
    feature.name,
    feature.headRevisionId,
    ["main"],
    feature.globalBranchName,
    ["main"]
  );

  assert.equal(deployed.resource.status, "draft");
  assert.equal(deployed.deployment.branchName, "feature/orders");
  assert.equal(deployed.deployment.dataBranchName, "global/orders-inputs");
  assert.deepEqual(deployed.deployment.fallbackDataBranchNames, ["main"]);
  assert.deepEqual(deployed.deployment.fallbackBranchNames, ["main"]);
  assert.equal(deployed.workspace.layout.previewCollapsed, true);
  const persistedMetadata = captures.updateResourceRequests.at(-1)?.metadata as Record<string, unknown>;
  const persistedMain = persistedMetadata.pipelineWorkspace as PipelineWorkspaceState;
  assert.equal(persistedMain.layout.previewCollapsed, savedMain.workspace.layout.previewCollapsed);
  assert.equal(persistedMain.deployment, undefined);
  assert.equal(persistedMetadata.pipelineDeployment, undefined);
  const versionControl = persistedMetadata.pipelineVersionControl as {
    branches: Array<{ name: string; workspace: PipelineWorkspaceState }>;
  };
  assert.equal(
    versionControl.branches.find((branch) => branch.name === "main")?.workspace.deployment,
    undefined
  );
  assert.equal(
    versionControl.branches.find((branch) => branch.name === "feature/orders")?.workspace.deployment?.executionId,
    "execution-feature"
  );

  await assert.rejects(
    () => deployPipelineWorkspace(
      projects,
      filters,
      featureWorkspace,
      "stale-builder",
      {
        mode: "selectedOutputs",
        outputCount: 1,
        outputIds: ["output-feature"],
        syncCount: 0,
        syncIds: []
      },
      {
        executionId: "execution-stale",
        startedAt: "2026-07-30T00:01:00.000Z",
        durationMs: 1,
        scope: {
          mode: "selectedOutputs",
          outputCount: 1,
          outputIds: ["output-feature"],
          syncCount: 0,
          syncIds: []
        },
        artifacts: [{
          targetId: "output-feature",
          nodeKind: "output",
          datasetName: "Feature output",
          materializedAt: "2026-07-30T00:01:00.000Z",
          rowCount: 1,
          columns: [],
          rows: [[]],
          provenance: {
            provider: "test",
            sourceIds: [],
            syncIds: [],
            security: { markings: [] },
            diagnostics: []
          }
        }]
      },
      undefined,
      feature.name,
      feature.headRevisionId,
      ["main"]
    ),
    (error: unknown) => {
      assert.equal((error as { status?: number }).status, 409);
      assert.match((error as Error).message, /changed since it was loaded/);
      return true;
    }
  );
});

test("pipeline deploy cannot persist success without materialized artifacts", async () => {
  await assert.rejects(() => deployPipelineWorkspace(
    projectService(),
    { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" },
    workspace(),
    "tester",
    { mode: "selectedOutputs", outputCount: 0, outputIds: [], syncCount: 0, syncIds: [] },
    {
      executionId: "execution-empty",
      startedAt: "2026-06-03T00:00:00.000Z",
      durationMs: 0,
      scope: { mode: "selectedOutputs", outputCount: 0, outputIds: [], syncCount: 0, syncIds: [] },
      artifacts: []
    }
  ), /cannot succeed without materialized artifacts/);
});

test("pipeline output governance blocks stale, empty, and synthetic production materializations", () => {
  const governed = workspace();
  governed.localOutputs = [{
    id: "weather-output",
    sourceNodeId: "weather-transform",
    targetName: "official_weather",
    createdAt: "2026-07-21T00:00:00.000Z",
    preview: {
      kind: "tabular",
      fileName: "official_weather.json",
      sizeBytes: 128,
      columns: [{ key: "validFrom", label: "Valid from", type: "Timestamp" }],
      rows: [["2026-07-21T00:00:00.000Z"]],
      rowCount: 1,
      datasetName: "official_weather"
    },
    governance: {
      dataClass: "public",
      requiredForDeploy: true,
      freshness: { timestampColumnKey: "validFrom", maxAgeMinutes: 30 }
    }
  }];

  assert.throws(
    () => validatePipelineOutputGovernance(governed, Date.parse("2026-07-21T01:00:00.000Z")),
    /is stale: latest observation is 60 minutes old/
  );
  assert.doesNotThrow(
    () => validatePipelineOutputGovernance(governed, Date.parse("2026-07-21T00:20:00.000Z"))
  );
  governed.localOutputs[0].preview = { ...governed.localOutputs[0].preview, rows: [], rowCount: 0 };
  assert.throws(() => validatePipelineOutputGovernance(governed), /contains no materialized rows/);
  governed.localOutputs[0].preview = {
    ...governed.localOutputs[0].preview,
    rows: [[new Date().toISOString()]],
    rowCount: 1
  };
  governed.localOutputs[0].governance = { dataClass: "synthetic", requiredForDeploy: true };
  assert.throws(() => validatePipelineOutputGovernance(governed), /is synthetic/);
});

test("pipeline output governance validates deterministic operational event replay declarations", () => {
  const governed = workspace();
  governed.localOutputs = [{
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
      rows: [
        ["asset-1", "2026-07-20T00:00:00.000Z", "2026-07-21T00:00:00.000Z", "2026-07-19T00:00:00.000Z", "1", "upsert"],
        ["asset-1", "2026-07-20T01:00:00.000Z", "2026-07-21T00:00:00.000Z", "2026-07-19T00:00:00.000Z", "2", "delete"]
      ],
      rowCount: 2,
      datasetName: "asset_events"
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
          licence: {
            policyId: "test-operational-replay",
            grantId: "grant-test",
            validFrom: "2026-01-01T00:00:00.000Z",
            validUntil: "2099-01-01T00:00:00.000Z"
          },
          retention: {
            policyId: "test-replay-retention",
            mode: "append_only",
            retentionStartColumnKey: "retentionStartAt",
            minimumRetentionDays: 1
          }
        }
      }
    }
  }];

  const replayOutput = governed.localOutputs[0]!;
  replayOutput.governance!.eventReplayRegistration = registerPipelineEventReplaySource({
    projectId: "project-1",
    resourceId: "pipeline-1",
    outputId: replayOutput.id,
    outputCreatedAt: replayOutput.createdAt
  }, replayOutput.governance!.eventReplay!, "tester", "2026-07-21T00:00:00.000Z");

  assert.doesNotThrow(() => validatePipelineOutputGovernance(governed));
  governed.localOutputs[0].preview.rows[1][4] = "1";
  governed.localOutputs[0].preview.rows[1][1] = governed.localOutputs[0].preview.rows[0][1];
  assert.throws(() => validatePipelineOutputGovernance(governed), /ordering is not deterministic/);
  governed.localOutputs[0].preview.rows[1][4] = "2";
  governed.localOutputs[0].governance!.eventReplay!.allowedUse = "analytics_only";
  assert.throws(() => validatePipelineOutputGovernance(governed), /not licensed for operational event replay/);
  governed.localOutputs[0].governance!.eventReplay!.allowedUse = "operational_replay";
  governed.localOutputs[0].preview.rows[0]![3] = "2026-07-20T12:00:00.000Z";
  governed.localOutputs[0].preview.rows[1]![3] = "2026-07-20T12:00:00.000Z";
  assert.throws(() => validatePipelineOutputGovernance(governed), /does not prove the declared minimum replay retention window/);
});

test("event replay source onboarding attests the contract, dirties deployment, and rejects forged workspace registration", async () => {
  const projects = projectService();
  const filters = { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" };
  const initial = workspace();
  initial.localOutputs = [eventReplayOutput()];
  await savePipelineWorkspace(projects, filters, { workspace: initial, savedBy: "builder" });

  const declaration = eventReplayDeclaration();
  const onboarded = await onboardPipelineEventReplaySource(projects, filters, {
    outputId: "asset-events",
    expectedOutputCreatedAt: "2026-07-21T00:00:00.000Z",
    declaration,
    registeredBy: "governance-operator"
  });
  assert.equal(onboarded.kind, "pipeline_event_replay_source_onboard");
  assert.equal(onboarded.registration.registeredBy, "governance-operator");
  assert.match(onboarded.registration.contractDigest, /^[a-f0-9]{64}$/);
  assert.equal(onboarded.workspace.deployment?.status, undefined);
  assert.equal(onboarded.workspace.layout.localDeploymentStatus, "dirty");
  assert.doesNotThrow(() => validatePipelineOutputGovernance(onboarded.workspace, Date.parse("2026-07-21T00:00:00.000Z")));

  const forged = structuredClone(onboarded.workspace);
  forged.localOutputs[0]!.governance!.eventReplay = {
    ...declaration,
    sourceContract: {
      ...declaration.sourceContract,
      licence: { ...declaration.sourceContract.licence, grantId: "forged-grant" }
    }
  };
  forged.localOutputs[0]!.governance!.eventReplayRegistration = {
    ...onboarded.registration,
    declarationDigest: "forged",
    contractDigest: "forged",
    registeredBy: "forged-actor"
  };
  const current = await loadPipelineWorkspace(projects, filters);
  const saved = await savePipelineWorkspace(projects, filters, {
    expectedResourceUpdatedAt: current.resource.updatedAt,
    workspace: forged,
    savedBy: "builder"
  });
  assert.equal(saved.workspace.localOutputs[0]!.governance!.eventReplayRegistration, undefined);
  assert.throws(
    () => validatePipelineOutputGovernance(saved.workspace, Date.parse("2026-07-21T00:00:00.000Z")),
    /not formally onboarded/
  );
});

test("event replay source lifecycle binds independent approvals and retains renewal, supersession, and revocation history", async () => {
  const projects = projectService();
  const filters = { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" };
  const initial = workspace();
  initial.localOutputs = [eventReplayOutput()];
  await savePipelineWorkspace(projects, filters, { workspace: initial, savedBy: "builder" });

  const declaration = eventReplayDeclaration();
  const onboardingApproval = lifecycleApproval("approval-onboard", "onboard", declaration);
  const onboarded = await onboardPipelineEventReplaySource(projects, filters, {
    action: "onboard",
    approvalId: onboardingApproval.approvalId,
    outputId: "asset-events",
    expectedOutputCreatedAt: "2026-07-21T00:00:00.000Z",
    declaration,
    registeredBy: "pipeline-builder"
  }, onboardingApproval);
  assert.equal(onboarded.registration.lifecycleAction, "onboard");
  assert.equal(onboarded.registration.approvedBy, "independent-reviewer");
  assert.equal(onboarded.workspace.localOutputs[0]?.governance?.eventReplayRegistrationHistory?.length, 1);

  const renewedDeclaration = structuredClone(declaration);
  renewedDeclaration.sourceContract.licence.grantId = "asset-event-grant-renewed";
  renewedDeclaration.sourceContract.licence.validUntil = "2100-01-01T00:00:00.000Z";
  const renewalApproval = lifecycleApproval(
    "approval-renew",
    "renew",
    renewedDeclaration,
    onboarded.registration.contractDigest
  );
  const renewed = await onboardPipelineEventReplaySource(projects, filters, {
    action: "renew",
    approvalId: renewalApproval.approvalId,
    outputId: "asset-events",
    expectedOutputCreatedAt: "2026-07-21T00:00:00.000Z",
    declaration: renewedDeclaration,
    registeredBy: "pipeline-builder"
  }, renewalApproval);
  assert.equal(renewed.registration.lifecycleAction, "renew");
  assert.equal(renewed.registration.predecessorContractDigest, onboarded.registration.contractDigest);
  assert.equal(renewed.workspace.localOutputs[0]?.governance?.eventReplayRegistrationHistory?.length, 2);

  const structurallyChanged = structuredClone(renewedDeclaration);
  structurallyChanged.eventTimeColumnKey = "differentEventAt";
  await assert.rejects(() => onboardPipelineEventReplaySource(projects, filters, {
    action: "renew",
    approvalId: "approval-invalid-renewal",
    outputId: "asset-events",
    expectedOutputCreatedAt: "2026-07-21T00:00:00.000Z",
    declaration: structurallyChanged,
    registeredBy: "pipeline-builder"
  }, lifecycleApproval(
    "approval-invalid-renewal",
    "renew",
    structurallyChanged,
    renewed.registration.contractDigest
  )), /may only replace licence grant evidence/);

  const supersededDeclaration = structuredClone(renewedDeclaration);
  supersededDeclaration.sourceContract.retention.minimumRetentionDays = 2;
  const supersessionApproval = lifecycleApproval(
    "approval-supersede",
    "supersede",
    supersededDeclaration,
    renewed.registration.contractDigest
  );
  const superseded = await onboardPipelineEventReplaySource(projects, filters, {
    action: "supersede",
    approvalId: supersessionApproval.approvalId,
    outputId: "asset-events",
    expectedOutputCreatedAt: "2026-07-21T00:00:00.000Z",
    declaration: supersededDeclaration,
    registeredBy: "pipeline-builder"
  }, supersessionApproval);
  assert.equal(superseded.registration.lifecycleAction, "supersede");
  assert.equal(superseded.workspace.localOutputs[0]?.governance?.eventReplayRegistrationHistory?.length, 3);

  const revocationApproval = lifecycleApproval(
    "approval-revoke",
    "revoke",
    supersededDeclaration,
    superseded.registration.contractDigest
  );
  const revoked = await onboardPipelineEventReplaySource(projects, filters, {
    action: "revoke",
    approvalId: revocationApproval.approvalId,
    outputId: "asset-events",
    expectedOutputCreatedAt: "2026-07-21T00:00:00.000Z",
    declaration: supersededDeclaration,
    registeredBy: "pipeline-builder"
  }, revocationApproval);
  assert.equal(revoked.registration.lifecycleStatus, "revoked");
  assert.equal(revoked.workspace.localOutputs[0]?.governance?.eventReplayRegistrationHistory?.length, 4);
  assert.throws(
    () => validatePipelineOutputGovernance(revoked.workspace, Date.parse("2026-07-21T00:00:00.000Z")),
    /onboarding attestation is invalid/
  );

  const selfApproved = lifecycleApproval("approval-self", "onboard", declaration);
  selfApproved.reviewedBy = selfApproved.requestedBy;
  selfApproved.reviewedByPrincipalId = selfApproved.requestedByPrincipalId;
  const freshProjects = projectService();
  await savePipelineWorkspace(freshProjects, filters, { workspace: initial, savedBy: "builder" });
  await assert.rejects(() => onboardPipelineEventReplaySource(freshProjects, filters, {
    action: "onboard",
    approvalId: selfApproved.approvalId,
    outputId: "asset-events",
    expectedOutputCreatedAt: "2026-07-21T00:00:00.000Z",
    declaration,
    registeredBy: "pipeline-builder"
  }, selfApproved), /platform administrator review exception/);

  selfApproved.reviewException = {
    kind: "platform_admin_self_approval",
    actorPrincipalId: selfApproved.reviewedByPrincipalId!,
    reason: "Platform administrator break-glass self approval"
  };
  const adminSelfApproved = await onboardPipelineEventReplaySource(freshProjects, filters, {
    action: "onboard",
    approvalId: selfApproved.approvalId,
    outputId: "asset-events",
    expectedOutputCreatedAt: "2026-07-21T00:00:00.000Z",
    declaration,
    registeredBy: "pipeline-builder"
  }, selfApproved);
  assert.equal(adminSelfApproved.registration.approvalId, selfApproved.approvalId);
});

test("pipeline workspace requires a concrete data-pipeline resource scope", async () => {
  await assert.rejects(
    () => loadPipelineWorkspace(projectService(), { projectId: "project-1", resourceType: "data-pipeline" }),
    /requires projectId, resourceId, and resourceType data-pipeline/
  );
});

function eventReplayDeclaration(): PipelineEventReplaySourceDeclaration {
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
        policyId: "operational-replay-policy",
        grantId: "grant-asset-events",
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

function lifecycleApproval(
  approvalId: string,
  action: "onboard" | "renew" | "supersede" | "revoke",
  declaration: PipelineEventReplaySourceDeclaration,
  currentContractDigest?: string
): ControlPanelApprovalRecord {
  const scope = {
    projectId: "project-1",
    resourceId: "pipeline-1",
    outputId: "asset-events",
    outputCreatedAt: "2026-07-21T00:00:00.000Z"
  };
  return {
    approvalId,
    kind: "control_panel_approval",
    moduleId: "pipeline-event-replay",
    title: `${action} asset events`,
    status: "approved",
    createdAt: "2026-07-21T00:00:00.000Z",
    updatedAt: "2026-07-21T00:01:00.000Z",
    requestedAt: "2026-07-21T00:00:00.000Z",
    requestedBy: "pipeline-builder",
    requestedByPrincipalId: "user_pipeline_builder",
    reviewedAt: "2026-07-21T00:01:00.000Z",
    reviewedBy: "independent-reviewer",
    reviewedByPrincipalId: "user_independent_reviewer",
    payload: {
      producer: "pipeline",
      action,
      ...scope,
      declarationDigest: pipelineEventReplayDeclarationDigest(declaration),
      contractDigest: pipelineEventReplayContractDigest(scope, declaration),
      ...(currentContractDigest ? { currentContractDigest } : {})
    }
  };
}

function eventReplayOutput(): PipelineWorkspaceState["localOutputs"][number] {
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
      rows: [["asset-1", "2026-07-20T00:00:00.000Z", "2026-07-21T00:00:00.000Z", "2026-07-19T00:00:00.000Z", "1", "upsert"]],
      rowCount: 1,
      datasetName: "asset_events"
    },
    governance: { dataClass: "governed" }
  };
}
