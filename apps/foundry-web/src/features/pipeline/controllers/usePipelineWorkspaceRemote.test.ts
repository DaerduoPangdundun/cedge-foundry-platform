import { describe, expect, it } from "vitest";
import type { PipelineWorkspaceResponse, PipelineWorkspaceState } from "#shared/pipeline";
import {
  pipelineExpectedResourceUpdatedAt,
  pipelineRemoteWorkspaceLoadCanBecomeReady,
  pipelineRemoteWorkspaceHydrationAllowed,
  pipelineRemoteWorkspaceProjection,
  pipelineWorkspaceHydrationShouldStart,
  pipelineWorkspaceScopedUrl,
  pipelineWorkspaceResponseMatchesBinding
} from "./usePipelineWorkspaceRemote";

const viewport = { x: 1, y: 2, zoom: 1.1 };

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
      activeNodeId: "node-1",
      pipelineStarted: true,
      previewTab: "preview"
    },
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localOutputs: [],
    deployment: {
      status: "succeeded"
    }
  };
}

describe("usePipelineWorkspaceRemote", () => {
  it("matches remote workspace responses to the active project resource binding", () => {
    const response: PipelineWorkspaceResponse = {
      ok: true,
      kind: "pipeline_workspace",
      generatedAt: "2026-06-03T00:00:00.000Z",
      persisted: true,
      projectBinding: workspace().projectBinding,
      workspace: workspace(),
      resource: {
        projectId: "project-1",
        resourceId: "pipeline-1",
        resourceType: "data-pipeline",
        name: "Orders pipeline",
        status: "ready",
        updatedAt: "2026-06-03T00:00:00.000Z"
      }
    };

    expect(pipelineWorkspaceResponseMatchesBinding(response, {
      activeProjectId: "project-1",
      activeResourceId: "pipeline-1"
    })).toBe(true);
    expect(pipelineWorkspaceResponseMatchesBinding(response, {
      activeProjectId: "project-1",
      activeResourceId: "pipeline-2"
    })).toBe(false);
    expect(pipelineWorkspaceResponseMatchesBinding({
      ...response,
      persisted: false
    }, {
      activeProjectId: "project-1",
      activeResourceId: "pipeline-1"
    })).toBe(false);
  });

  it("can explicitly block remote workspace hydration for source handoff flows", () => {
    const response: PipelineWorkspaceResponse = {
      ok: true,
      kind: "pipeline_workspace",
      generatedAt: "2026-06-03T00:00:00.000Z",
      persisted: true,
      projectBinding: workspace().projectBinding,
      workspace: workspace(),
      resource: {
        projectId: "project-1",
        resourceId: "pipeline-1",
        resourceType: "data-pipeline",
        name: "Orders pipeline",
        status: "ready",
        updatedAt: "2026-06-03T00:00:00.000Z"
      }
    };

    const binding = {
      activeProjectId: "project-1",
      activeResourceId: "pipeline-1"
    };

    expect(pipelineRemoteWorkspaceHydrationAllowed(response, binding)).toBe(true);
    expect(pipelineRemoteWorkspaceHydrationAllowed(response, binding, {
      hydrateFromRemote: false
    })).toBe(false);
    expect(pipelineRemoteWorkspaceHydrationAllowed(response, binding, {
      suppressed: true
    })).toBe(false);
    expect(pipelineRemoteWorkspaceLoadCanBecomeReady(response, binding)).toBe(true);
    expect(pipelineRemoteWorkspaceLoadCanBecomeReady({
      ...response,
      persisted: false
    }, binding)).toBe(true);
    expect(pipelineRemoteWorkspaceLoadCanBecomeReady(response, binding, true)).toBe(false);
  });

  it("projects remote workspace state into cache and Builder view state", () => {
    const projection = pipelineRemoteWorkspaceProjection(workspace(), viewport);

    expect(projection.cache.layout.localDeploymentStatus).toBe("succeeded");
    expect(projection.view).toMatchObject({
      activeNodeId: "node-1",
      localDeploymentStatus: "succeeded",
      pipelineStarted: true,
      previewTab: "preview",
      viewport
    });
  });

  it("keeps bound data-pipeline workspaces in Builder mode even when saved layout is stale", () => {
    const staleWorkspace = workspace();
    staleWorkspace.layout = {
      activeNodeId: "node-1",
      pipelineStarted: false,
      pipelineStartMode: "foundryData",
      previewTab: "preview"
    };

    const projection = pipelineRemoteWorkspaceProjection(staleWorkspace, viewport);

    expect(projection.cache.layout.pipelineStarted).toBe(true);
    expect(projection.cache.layout.pipelineStartMode).toBeUndefined();
    expect(projection.view.pipelineStarted).toBe(true);
    expect(projection.view.pipelineStartMode).toBeNull();
  });

  it("opens bound data-pipeline workspaces in Builder mode when saved layout omits pipelineStarted", () => {
    const staleWorkspace = workspace();
    staleWorkspace.layout = {
      activeNodeId: "node-1",
      previewTab: "preview"
    };

    const projection = pipelineRemoteWorkspaceProjection(staleWorkspace, viewport);

    expect(projection.cache.layout.pipelineStarted).toBe(true);
    expect(projection.view.pipelineStarted).toBe(true);
  });

  it("builds save URLs from the workspace binding so newly created resources can be saved immediately", () => {
    expect(pipelineWorkspaceScopedUrl("/api/pipeline/workspace", workspace())).toBe(
      "/api/pipeline/workspace?projectId=project-1&resourceId=pipeline-1&resourceType=data-pipeline"
    );
  });

  it("only reuses a resource version for the exact workspace binding", () => {
    const version = {
      projectId: "project-1",
      resourceId: "pipeline-1",
      updatedAt: "2026-07-30T00:00:00.000Z"
    };

    expect(pipelineExpectedResourceUpdatedAt(workspace(), version)).toBe(version.updatedAt);
    expect(pipelineExpectedResourceUpdatedAt({
      ...workspace(),
      projectBinding: {
        ...workspace().projectBinding,
        resourceId: "pipeline-2"
      }
    }, version)).toBeUndefined();
    expect(pipelineExpectedResourceUpdatedAt(workspace(), null)).toBeUndefined();
  });

  it("hydrates each resource reentry only once despite callback identity changes", () => {
    expect(pipelineWorkspaceHydrationShouldStart({
      bindingKey: "project-1:pipeline-1:route",
      hydrateFromRemote: true,
      settledBindingKey: null
    })).toBe(true);
    expect(pipelineWorkspaceHydrationShouldStart({
      bindingKey: "project-1:pipeline-1:route",
      hydrateFromRemote: true,
      settledBindingKey: "project-1:pipeline-1:route"
    })).toBe(false);
    expect(pipelineWorkspaceHydrationShouldStart({
      bindingKey: "project-1:pipeline-1:reentry-2",
      hydrateFromRemote: true,
      settledBindingKey: "project-1:pipeline-1:route"
    })).toBe(true);
  });
});
