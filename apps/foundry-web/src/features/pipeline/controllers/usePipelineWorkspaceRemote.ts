import { useCallback, useEffect, type MutableRefObject } from "react";
import type { PipelineDeploymentScope, PipelineOutputRuntimeCapabilities, PipelineWorkspaceResponse, PipelineWorkspaceState } from "#shared/pipeline";
import { useRef } from "react";
import { useMemo, useState } from "react";
import { withProjectResourceQuery } from "../../../shared/project-query";
import type { ScopedPipelineUrl } from "../clients/pipelineApiClient";
import { submitPipelineWorkspaceDeployment } from "../clients/pipelineDeploymentClient";
import {
  loadPipelineWorkspace,
  savePipelineWorkspaceState
} from "../clients/pipelineWorkspaceClient";
import { DATA_PIPELINE_RESOURCE_TYPE } from "../../../shared/project-resource-types";
import { pipelineWorkspaceCacheFromRemote, writePipelineWorkspaceCache } from "../workspace/pipelineWorkspacePersistence";
import type { CanvasViewport } from "../core/pipelineTypes";
import {
  pipelineWorkspaceViewStateFromCache,
  type PipelineWorkspaceViewState
} from "../workspace/pipelineWorkspaceViewModel";
import {
  pipelineWorkspaceHydrationBaseline,
  pipelineWorkspaceHydrationCanApply,
  type PipelineWorkspaceHydrationBaseline
} from "./pipelineWorkspaceHydrationGuard";

export interface PipelineWorkspaceRemoteBinding {
  activeProjectId: string | null | undefined;
  activeResourceId: string | null | undefined;
}

export interface PipelineRemoteWorkspaceProjection {
  cache: ReturnType<typeof pipelineWorkspaceCacheFromRemote>;
  view: PipelineWorkspaceViewState;
}

export interface PipelineWorkspaceResourceVersion {
  projectId: string;
  resourceId: string;
  updatedAt: string;
}

export interface UsePipelineWorkspaceRemoteInput extends PipelineWorkspaceRemoteBinding {
  getWorkspaceEditRevision: () => number;
  hydrateFromRemote?: boolean;
  layoutStorageKey: string;
  onApplyRemoteWorkspaceView: (view: PipelineWorkspaceViewState) => void;
  onRemoteWorkspaceHydrated?: () => void;
  reentryKey?: string;
  scopedPipelineUrl: ScopedPipelineUrl;
  suppressNextWorkspaceCacheWriteRef: MutableRefObject<boolean>;
  viewport: CanvasViewport;
}

export function pipelineWorkspaceResponseMatchesBinding(
  response: PipelineWorkspaceResponse,
  binding: PipelineWorkspaceRemoteBinding
): boolean {
  return Boolean(
    response.persisted &&
    binding.activeProjectId &&
    binding.activeResourceId &&
    response.projectBinding.projectId === binding.activeProjectId &&
    response.projectBinding.resourceId === binding.activeResourceId
  );
}

export function pipelineRemoteWorkspaceLoadCanBecomeReady(
  response: PipelineWorkspaceResponse,
  binding: PipelineWorkspaceRemoteBinding,
  suppressed = false
): boolean {
  return Boolean(
    !suppressed &&
    binding.activeProjectId &&
    binding.activeResourceId &&
    response.projectBinding.projectId === binding.activeProjectId &&
    response.projectBinding.resourceId === binding.activeResourceId
  );
}

export function pipelineRemoteWorkspaceHydrationAllowed(
  response: PipelineWorkspaceResponse,
  binding: PipelineWorkspaceRemoteBinding,
  {
    hydrateFromRemote = true,
    suppressed = false
  }: {
    hydrateFromRemote?: boolean;
    suppressed?: boolean;
  } = {}
): boolean {
  return Boolean(
    hydrateFromRemote &&
    !suppressed &&
    pipelineWorkspaceResponseMatchesBinding(response, binding)
  );
}

export function pipelineRemoteWorkspaceProjection(
  workspace: PipelineWorkspaceState,
  viewport: CanvasViewport
): PipelineRemoteWorkspaceProjection {
  const cache = pipelineWorkspaceCacheFromRemote(workspace);
  const view = pipelineWorkspaceViewStateFromCache(cache, { viewport });
  if (
    workspace.projectBinding.projectId &&
    workspace.projectBinding.resourceId &&
    workspace.projectBinding.resourceType === DATA_PIPELINE_RESOURCE_TYPE
  ) {
    return {
      cache: {
        ...cache,
        layout: {
          ...cache.layout,
          pipelineStarted: true,
          pipelineStartMode: undefined
        }
      },
      view: {
        ...view,
        pipelineStarted: true,
        pipelineStartMode: null
      }
    };
  }
  return {
    cache,
    view
  };
}

export function pipelineWorkspaceScopedUrl(path: string, workspace: PipelineWorkspaceState): string {
  return withProjectResourceQuery(
    path,
    workspace.projectBinding.projectId,
    workspace.projectBinding.resourceId,
    workspace.projectBinding.resourceType
  );
}

export function pipelineExpectedResourceUpdatedAt(
  workspace: PipelineWorkspaceState,
  version: PipelineWorkspaceResourceVersion | null
): string | undefined {
  return (
    version?.projectId === workspace.projectBinding.projectId
    && version.resourceId === workspace.projectBinding.resourceId
  )
    ? version.updatedAt
    : undefined;
}

export function pipelineWorkspaceHydrationShouldStart({
  bindingKey,
  hydrateFromRemote,
  settledBindingKey
}: {
  bindingKey: string | null;
  hydrateFromRemote?: boolean;
  settledBindingKey: string | null;
}): boolean {
  return Boolean(
    hydrateFromRemote !== false
    && bindingKey
    && settledBindingKey !== bindingKey
  );
}

export function usePipelineWorkspaceRemote(input: UsePipelineWorkspaceRemoteInput) {
  const hydrationBaselineRef = useRef<PipelineWorkspaceHydrationBaseline | null>(null);
  const resourceVersionRef = useRef<PipelineWorkspaceResourceVersion | null>(null);
  const acknowledgeResourceMetadataUpdate = useCallback((version: PipelineWorkspaceResourceVersion, previousUpdatedAt: string) => {
    const current = resourceVersionRef.current;
    if (current?.projectId === version.projectId
      && current.resourceId === version.resourceId
      && current.updatedAt === previousUpdatedAt) {
      resourceVersionRef.current = version;
    }
  }, []);
  const [settledBindingKey, setSettledBindingKey] = useState<string | null>(null);
  const [readyBindingKey, setReadyBindingKey] = useState<string | null>(null);
  const [outputCapabilities, setOutputCapabilities] = useState<PipelineOutputRuntimeCapabilities | undefined>();
  const hydrationBindingKey = useMemo(() => (
    input.activeProjectId && input.activeResourceId
      ? `${input.activeProjectId}:${input.activeResourceId}:${input.reentryKey ?? ""}`
      : null
  ), [input.activeProjectId, input.activeResourceId, input.reentryKey]);
  const loading = pipelineWorkspaceHydrationShouldStart({
    bindingKey: hydrationBindingKey,
    hydrateFromRemote: input.hydrateFromRemote,
    settledBindingKey
  });
  const applyRemotePipelineWorkspace = useCallback((workspace: PipelineWorkspaceState) => {
    const { cache, view } = pipelineRemoteWorkspaceProjection(workspace, input.viewport);
    writePipelineWorkspaceCache(input.layoutStorageKey, cache);
    input.suppressNextWorkspaceCacheWriteRef.current = true;
    input.onApplyRemoteWorkspaceView(view);
  }, [
    input.layoutStorageKey,
    input.onApplyRemoteWorkspaceView,
    input.suppressNextWorkspaceCacheWriteRef,
    input.viewport
  ]);

  useEffect(() => {
    if (!pipelineWorkspaceHydrationShouldStart({
      bindingKey: hydrationBindingKey,
      hydrateFromRemote: input.hydrateFromRemote,
      settledBindingKey
    })) return undefined;
    if (!input.activeProjectId || !input.activeResourceId || !hydrationBindingKey) return undefined;
    const bindingKey = [
      input.activeProjectId,
      input.activeResourceId
    ].join(":");
    const baseline = pipelineWorkspaceHydrationBaseline(
      hydrationBaselineRef.current,
      bindingKey,
      input.getWorkspaceEditRevision()
    );
    hydrationBaselineRef.current = baseline;
    const controller = new AbortController();
    loadPipelineWorkspace(input.scopedPipelineUrl, controller.signal)
      .then((response) => {
        const suppressed = !pipelineWorkspaceHydrationCanApply(
          baseline,
          input.getWorkspaceEditRevision()
        );
        if (controller.signal.aborted || !pipelineRemoteWorkspaceLoadCanBecomeReady(response, input, suppressed)) return;
        setOutputCapabilities(response.outputCapabilities);
        if (pipelineRemoteWorkspaceHydrationAllowed(response, input, {
          hydrateFromRemote: input.hydrateFromRemote,
          suppressed
        })) {
          applyRemotePipelineWorkspace(response.workspace);
          input.onRemoteWorkspaceHydrated?.();
        }
        resourceVersionRef.current = {
          projectId: response.projectBinding.projectId,
          resourceId: response.projectBinding.resourceId,
          updatedAt: response.resource.updatedAt
        };
        if (hydrationBindingKey) setReadyBindingKey(hydrationBindingKey);
      })
      .catch(() => {
        // The editor keeps the current in-memory draft; durable workspace state must come from platform save.
      })
      .finally(() => {
        if (!controller.signal.aborted && hydrationBindingKey) {
          setSettledBindingKey(hydrationBindingKey);
        }
      });
    return () => controller.abort();
  }, [
    applyRemotePipelineWorkspace,
    input.activeProjectId,
    input.activeResourceId,
    input.getWorkspaceEditRevision,
    input.hydrateFromRemote,
    input.onRemoteWorkspaceHydrated,
    input.reentryKey,
    input.scopedPipelineUrl,
    hydrationBindingKey,
    settledBindingKey
  ]);

  const saveRemoteWorkspace = useCallback(async (workspace: PipelineWorkspaceState) => {
    const expectedResourceUpdatedAt = pipelineExpectedResourceUpdatedAt(
      workspace,
      resourceVersionRef.current
    );
    const response = await savePipelineWorkspaceState(
      (path) => pipelineWorkspaceScopedUrl(path, workspace),
      {
        ...(expectedResourceUpdatedAt ? { expectedResourceUpdatedAt } : {}),
        workspace
      }
    );
    resourceVersionRef.current = {
      projectId: response.projectBinding.projectId,
      resourceId: response.projectBinding.resourceId,
      updatedAt: response.resource.updatedAt
    };
    setOutputCapabilities(response.outputCapabilities);
    return response;
  }, []);

  const deployRemoteWorkspace = useCallback(async (
    workspace: PipelineWorkspaceState,
    scope?: PipelineDeploymentScope,
    branch?: {
      branchName: string;
      expectedBranchHeadRevisionId: string;
    }
  ) => {
    const response = await submitPipelineWorkspaceDeployment(
      (path) => pipelineWorkspaceScopedUrl(path, workspace),
      workspace,
      scope,
      pipelineExpectedResourceUpdatedAt(workspace, resourceVersionRef.current),
      branch
    );
    resourceVersionRef.current = {
      projectId: response.projectBinding.projectId,
      resourceId: response.projectBinding.resourceId,
      updatedAt: response.resource.updatedAt
    };
    setOutputCapabilities(response.outputCapabilities);
    return response;
  }, []);

  return {
    acknowledgeResourceMetadataUpdate,
    applyRemotePipelineWorkspace,
    deployRemoteWorkspace,
    loading,
    outputCapabilities: readyBindingKey === hydrationBindingKey
      ? outputCapabilities
      : undefined,
    ready: input.hydrateFromRemote === false
      || !hydrationBindingKey
      || readyBindingKey === hydrationBindingKey,
    saveRemoteWorkspace
  };
}
