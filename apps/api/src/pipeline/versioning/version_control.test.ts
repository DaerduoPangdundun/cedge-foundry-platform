import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PipelineWorkspaceState } from "#shared/pipeline";
import type {
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import { savePipelineWorkspace } from "../core/workspace.js";
import {
  loadPipelineVersionControl,
  mutatePipelineVersionControl,
  pipelineEffectiveFallbackBranchNames,
  pipelineInputBranchResolution
} from "./version_control.js";

const filters = {
  projectId: "project-1",
  resourceId: "pipeline-1",
  resourceType: "data-pipeline"
};

describe("pipeline version control", () => {
  it("copies a branch, saves it independently, and merges an immutable proposal into main", async () => {
    const store = projectStore();
    const initial = await loadPipelineVersionControl(store.service, filters);
    assert.equal(initial.persisted, false);
    assert.equal(initial.state.branches[0]?.name, "main");
    assert.equal(initial.state.branches[0]?.globalBranchName, "main");

    const branched = await mutatePipelineVersionControl(store.service, filters, {
      operation: "createBranch",
      name: "feature/arrivals",
      globalBranchName: "global/arrivals-experiment",
      fromBranch: "main"
    }, "builder");
    const feature = branched.state.branches.find((branch) => branch.name === "feature/arrivals");
    assert.ok(feature);
    assert.equal(feature.baseBranchName, "main");
    assert.equal(feature.globalBranchName, "global/arrivals-experiment");

    const featureWorkspace = {
      ...feature.workspace,
      buildSettings: {
        mode: "batch" as const,
        computeProfile: "large" as const,
        profileManagement: "managed" as const,
        nativeAcceleration: true
      },
      dataConnectionInputs: [{
        sourceId: "source-arrivals",
        syncIds: ["sync-arrivals"]
      }]
    };
    const savedBranch = await mutatePipelineVersionControl(store.service, filters, {
      operation: "saveBranch",
      branchName: feature.name,
      expectedHeadRevisionId: feature.headRevisionId,
      workspace: featureWorkspace
    }, "builder");
    assert.deepEqual(
      savedBranch.state.branches.find((branch) => branch.name === feature.name)?.workspace.dataConnectionInputs,
      featureWorkspace.dataConnectionInputs
    );
    assert.deepEqual(
      savedBranch.state.branches.find((branch) => branch.name === feature.name)?.workspace.buildSettings,
      featureWorkspace.buildSettings
    );
    assert.deepEqual(
      savedBranch.state.branches.find((branch) => branch.name === "main")?.workspace.dataConnectionInputs,
      []
    );
    const savedFeature = savedBranch.state.branches.find((branch) => branch.name === feature.name);
    assert.ok(savedFeature);
    await assert.rejects(
      mutatePipelineVersionControl(store.service, filters, {
        operation: "saveBranch",
        branchName: feature.name,
        expectedHeadRevisionId: feature.headRevisionId,
        workspace: {
          ...featureWorkspace,
          layout: { ...featureWorkspace.layout, previewCollapsed: true }
        }
      }, "stale-builder"),
      (error: unknown) => {
        assert.equal((error as { status?: number }).status, 409);
        assert.match((error as Error).message, /changed since it was loaded/);
        return true;
      }
    );
    assert.equal(
      (await loadPipelineVersionControl(store.service, filters))
        .state.branches.find((branch) => branch.name === feature.name)?.headRevisionId,
      savedFeature.headRevisionId
    );

    const proposed = await mutatePipelineVersionControl(store.service, filters, {
      operation: "createProposal",
      title: "Add governed vessel arrivals",
      description: "Adds the governed arrival snapshot input.",
      sourceBranch: feature.name,
      targetBranch: "main"
    }, "builder");
    const proposal = proposed.state.proposals[0];
    assert.ok(proposal);
    assert.equal(proposal.status, "open");

    const merged = await mutatePipelineVersionControl(store.service, filters, {
      operation: "mergeProposal",
      proposalId: proposal.proposalId
    }, "reviewer");
    assert.equal(merged.state.proposals[0]?.status, "merged");
    assert.equal(merged.state.proposals[0]?.mergedBy, "reviewer");
    assert.deepEqual(
      merged.state.branches.find((branch) => branch.name === "main")?.workspace.dataConnectionInputs,
      featureWorkspace.dataConnectionInputs
    );
    assert.deepEqual(
      (store.resource().metadata?.pipelineWorkspace as PipelineWorkspaceState).dataConnectionInputs,
      featureWorkspace.dataConnectionInputs
    );
    assert.deepEqual(
      (store.resource().metadata?.pipelineWorkspace as PipelineWorkspaceState).buildSettings,
      featureWorkspace.buildSettings
    );
  });

  it("rejects a proposal merge when the target branch changed after proposal creation", async () => {
    const store = projectStore();
    const branched = await mutatePipelineVersionControl(store.service, filters, {
      operation: "createBranch",
      name: "feature/conflict",
      fromBranch: "main"
    }, "builder");
    const feature = branched.state.branches.find((branch) => branch.name === "feature/conflict");
    assert.ok(feature);
    const savedFeature = await mutatePipelineVersionControl(store.service, filters, {
      operation: "saveBranch",
      branchName: feature.name,
      expectedHeadRevisionId: feature.headRevisionId,
      workspace: {
        ...feature.workspace,
        layout: { ...feature.workspace.layout, pipelineStarted: true }
      }
    }, "builder");
    const proposal = (await mutatePipelineVersionControl(store.service, filters, {
      operation: "createProposal",
      title: "Conflict-safe change",
      sourceBranch: feature.name,
      targetBranch: "main"
    }, "builder")).state.proposals[0];
    assert.ok(proposal);

    const main = savedFeature.state.branches.find((branch) => branch.name === "main");
    assert.ok(main);
    await mutatePipelineVersionControl(store.service, filters, {
      operation: "saveBranch",
      branchName: "main",
      expectedHeadRevisionId: main.headRevisionId,
      workspace: {
        ...main.workspace,
        layout: { ...main.workspace.layout, previewCollapsed: true }
      }
    }, "another-builder");

    await assert.rejects(
      mutatePipelineVersionControl(store.service, filters, {
        operation: "mergeProposal",
        proposalId: proposal.proposalId
      }, "reviewer"),
      (error: unknown) => {
        assert.equal((error as { status?: number }).status, 409);
        assert.match((error as Error).message, /target branch changed/);
        return true;
      }
    );
  });

  it("enforces protected-main proposal-only writes on the existing workspace save route", async () => {
    const store = projectStore();
    const protectedState = await mutatePipelineVersionControl(store.service, filters, {
      operation: "setBranchProtection",
      branchName: "main",
      protected: true
    }, "administrator");
    assert.equal(protectedState.state.branches[0]?.protected, true);

    await assert.rejects(
      savePipelineWorkspace(store.service, filters, {
        expectedResourceUpdatedAt: store.resource().updatedAt,
        workspace: workspace(),
        savedBy: "builder"
      }),
      (error: unknown) => {
        assert.equal((error as { status?: number }).status, 409);
        assert.match((error as Error).message, /requires a proposal/);
        return true;
      }
    );
  });

  it("persists branch governance settings and requires an independent approval", async () => {
    const store = projectStore();
    const governed = await mutatePipelineVersionControl(store.service, filters, {
      operation: "setGovernanceSettings",
      protectedBranches: ["main"],
      fallbackBranches: [],
      approvalRequired: true,
      proposalTemplate: "## Summary\nDescribe the governed change."
    }, "administrator");
    assert.equal(governed.state.branches.find((branch) => branch.name === "main")?.protected, true);
    assert.equal(governed.state.approvalRequired, true);
    assert.match(governed.state.proposalTemplate, /Summary/);

    await mutatePipelineVersionControl(store.service, filters, {
      operation: "createBranch",
      name: "feature/approval",
      fromBranch: "main"
    }, "builder");
    const proposal = (await mutatePipelineVersionControl(store.service, filters, {
      operation: "createProposal",
      title: "Approval-required change",
      sourceBranch: "feature/approval",
      targetBranch: "main"
    }, "builder")).state.proposals[0];
    assert.ok(proposal);

    await assert.rejects(
      mutatePipelineVersionControl(store.service, filters, {
        operation: "approveProposal",
        proposalId: proposal.proposalId
      }, "builder"),
      /contributors cannot approve/
    );
    await assert.rejects(
      mutatePipelineVersionControl(store.service, filters, {
        operation: "mergeProposal",
        proposalId: proposal.proposalId
      }, "administrator"),
      /independent approval/
    );

    const approved = await mutatePipelineVersionControl(store.service, filters, {
      operation: "approveProposal",
      proposalId: proposal.proposalId
    }, "reviewer");
    assert.equal(approved.state.proposals[0]?.approvals[0]?.approvedBy, "reviewer");

    const merged = await mutatePipelineVersionControl(store.service, filters, {
      operation: "mergeProposal",
      proposalId: proposal.proposalId
    }, "administrator");
    assert.equal(merged.state.proposals[0]?.status, "merged");
  });

  it("persists ordered fallback branches and rejects invalid or archived targets", async () => {
    const store = projectStore();
    for (const [name, globalBranchName] of [
      ["feature/current", "global/current-inputs"],
      ["feature/reference", "global/reference-inputs"],
      ["release/stable", "global/stable-inputs"]
    ]) {
      await mutatePipelineVersionControl(store.service, filters, {
        operation: "createBranch",
        name,
        globalBranchName,
        fromBranch: "main"
      }, "builder");
    }

    const configured = await mutatePipelineVersionControl(store.service, filters, {
      operation: "setGovernanceSettings",
      protectedBranches: [],
      fallbackBranches: [{
        branchName: "feature/current",
        fallbackBranchNames: ["feature/reference", "release/stable", "main"]
      }],
      approvalRequired: false,
      proposalTemplate: ""
    }, "administrator");
    assert.deepEqual(configured.state.fallbackBranches, [{
      branchName: "feature/current",
      fallbackBranchNames: ["feature/reference", "release/stable", "main"]
    }]);
    assert.deepEqual(
      (await loadPipelineVersionControl(store.service, filters)).state.fallbackBranches,
      configured.state.fallbackBranches
    );
    assert.deepEqual(
      pipelineInputBranchResolution(configured.state, "feature/current"),
      {
        branchName: "global/current-inputs",
        fallbackBranchNames: [
          "global/reference-inputs",
          "global/stable-inputs",
          "main"
        ]
      }
    );

    await assert.rejects(
      mutatePipelineVersionControl(store.service, filters, {
        operation: "setGovernanceSettings",
        protectedBranches: [],
        fallbackBranches: [{
          branchName: "feature/current",
          fallbackBranchNames: ["feature/current"]
        }],
        approvalRequired: false,
        proposalTemplate: ""
      }, "administrator"),
      /cannot fall back to itself/
    );

    await mutatePipelineVersionControl(store.service, filters, {
      operation: "archiveBranch",
      branchName: "feature/reference"
    }, "administrator");
    const afterArchive = await loadPipelineVersionControl(store.service, filters);
    assert.deepEqual(afterArchive.state.fallbackBranches, [{
      branchName: "feature/current",
      fallbackBranchNames: ["release/stable", "main"]
    }]);
    const externalFallback = await mutatePipelineVersionControl(store.service, filters, {
      operation: "setGovernanceSettings",
      protectedBranches: [],
      fallbackBranches: [{
        branchName: "feature/current",
        fallbackBranchNames: ["code/shared-inputs", "main"]
      }],
      approvalRequired: false,
      proposalTemplate: ""
    }, "administrator");
    assert.deepEqual(
      pipelineInputBranchResolution(externalFallback.state, "feature/current"),
      {
        branchName: "global/current-inputs",
        fallbackBranchNames: ["code/shared-inputs", "main"]
      }
    );
  });

  it("resolves explicit fallback order and defaults non-main branches to main", async () => {
    const store = projectStore();
    for (const name of ["feature/current", "release/stable"]) {
      await mutatePipelineVersionControl(store.service, filters, {
        operation: "createBranch",
        name,
        fromBranch: "main"
      }, "builder");
    }
    const unconfigured = await loadPipelineVersionControl(store.service, filters);
    assert.deepEqual(
      pipelineEffectiveFallbackBranchNames(unconfigured.state, "feature/current"),
      ["main"]
    );
    assert.deepEqual(pipelineEffectiveFallbackBranchNames(unconfigured.state, "main"), []);

    const configured = await mutatePipelineVersionControl(store.service, filters, {
      operation: "setGovernanceSettings",
      protectedBranches: [],
      fallbackBranches: [{
        branchName: "feature/current",
        fallbackBranchNames: ["release/stable", "main"]
      }],
      approvalRequired: false,
      proposalTemplate: ""
    }, "administrator");
    assert.deepEqual(
      pipelineEffectiveFallbackBranchNames(configured.state, "feature/current"),
      ["release/stable", "main"]
    );
  });

  it("archives and restores branches and can branch from an immutable revision", async () => {
    const store = projectStore();
    const initial = await loadPipelineVersionControl(store.service, filters);
    const mainRevisionId = initial.state.branches[0]?.headRevisionId;
    assert.ok(mainRevisionId);

    await mutatePipelineVersionControl(store.service, filters, {
      operation: "createBranch",
      name: "feature/from-history",
      fromBranch: "main",
      fromRevisionId: mainRevisionId
    }, "builder");
    const archived = await mutatePipelineVersionControl(store.service, filters, {
      operation: "archiveBranch",
      branchName: "feature/from-history"
    }, "administrator");
    assert.equal(
      archived.state.branches.find((branch) => branch.name === "feature/from-history")?.status,
      "archived"
    );

    const restored = await mutatePipelineVersionControl(store.service, filters, {
      operation: "restoreBranch",
      branchName: "feature/from-history"
    }, "administrator");
    assert.equal(
      restored.state.branches.find((branch) => branch.name === "feature/from-history")?.status,
      "active"
    );
  });
});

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
    dataConnectionInputs: [],
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localOutputs: []
  };
}

function pipelineResource(): PlatformProjectResourceRecord {
  const timestamp = "2026-07-29T00:00:00.000Z";
  return {
    projectId: "project-1",
    resourceId: "pipeline-1",
    resourceType: "data-pipeline",
    name: "Orders pipeline",
    kind: "workspace",
    status: "draft",
    icon: "flow-linear",
    tags: [],
    metadata: {
      pipelineWorkspace: workspace()
    },
    createdAt: timestamp,
    createdBy: "creator",
    updatedAt: timestamp,
    updatedBy: "creator"
  };
}

function projectStore(): {
  resource: () => PlatformProjectResourceRecord;
  service: PlatformProjectService;
} {
  let resource = pipelineResource();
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
    getResource: async () => ({ ok: true, kind: "platform_project_resource", generatedAt: "", resource }),
    createResource: async () => { throw new Error("not implemented"); },
    updateResource: async (_projectId, _resourceId, request) => {
      resource = {
        ...resource,
        metadata: request.metadata && typeof request.metadata === "object" && !Array.isArray(request.metadata)
          ? request.metadata as Record<string, unknown>
          : resource.metadata,
        updatedAt: new Date().toISOString(),
        updatedBy: typeof request.actor === "string" ? request.actor : resource.updatedBy
      };
      return { ok: true, kind: "platform_project_resource", generatedAt: "", resource };
    },
    archiveResource: async () => { throw new Error("not implemented"); },
    listResourceFiles: async () => ({ ok: true, kind: "platform_project_resource_files", generatedAt: "", total: 0, items: [], page: { limit: 500, nextCursor: null } }),
    readResourceFile: async () => { throw new Error("not implemented"); }
  };
  return {
    resource: () => resource,
    service
  };
}
