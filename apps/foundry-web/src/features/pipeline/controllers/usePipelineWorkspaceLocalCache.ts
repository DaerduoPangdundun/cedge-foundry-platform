import { useEffect, useLayoutEffect, useRef, type MutableRefObject } from "react";
import {
  readPipelineWorkspaceCache,
  writePipelineWorkspaceCache
} from "../workspace/pipelineWorkspacePersistence";
import type { CanvasViewport } from "../core/pipelineTypes";
import {
  pipelineWorkspaceCacheFromViewState,
  pipelineWorkspaceViewStateFromCache,
  type PipelineWorkspaceViewState
} from "../workspace/pipelineWorkspaceViewModel";

export interface PipelineWorkspaceLocalProjection {
  view: PipelineWorkspaceViewState;
}

export interface UsePipelineWorkspaceLocalCacheInput {
  currentWorkspaceView: () => PipelineWorkspaceViewState;
  forcePipelineStarted?: boolean;
  hydrateFromCache?: boolean;
  layoutStorageKey: string;
  onApplyLocalWorkspaceView: (view: PipelineWorkspaceViewState) => void;
  persistToCache?: boolean;
  viewport: CanvasViewport;
}

export interface PipelineWorkspaceCacheWriteSuppressors {
  suppressNextWorkspaceCacheWriteRef: MutableRefObject<boolean>;
}

export function pipelineLocalWorkspaceHydrationKey(
  layoutStorageKey: string,
  forcePipelineStarted = false
): string {
  return `${layoutStorageKey}:${forcePipelineStarted ? "started" : "default"}`;
}

export function pipelineWorkspaceLocalProjection(
  layoutStorageKey: string,
  viewport: CanvasViewport,
  { forcePipelineStarted = false }: { forcePipelineStarted?: boolean } = {}
): PipelineWorkspaceLocalProjection {
  const cache = readPipelineWorkspaceCache(layoutStorageKey);
  const view = pipelineWorkspaceViewStateFromCache(cache, { viewport });
  if (forcePipelineStarted) {
    return {
      view: {
        ...view,
        pipelineStarted: true,
        pipelineStartMode: null
      }
    };
  }
  return {
    view
  };
}

export function usePipelineWorkspaceLocalCache(
  input: UsePipelineWorkspaceLocalCacheInput
): PipelineWorkspaceCacheWriteSuppressors {
  const suppressNextWorkspaceCacheWriteRef = useRef(false);
  const hydratedKeyRef = useRef<string | null>(null);

  useLayoutEffect(() => {
    if (input.hydrateFromCache === false) return;
    const hydrationKey = pipelineLocalWorkspaceHydrationKey(
      input.layoutStorageKey,
      input.forcePipelineStarted
    );
    if (hydratedKeyRef.current === hydrationKey) return;
    hydratedKeyRef.current = hydrationKey;
    suppressNextWorkspaceCacheWriteRef.current = true;
    input.onApplyLocalWorkspaceView(pipelineWorkspaceLocalProjection(input.layoutStorageKey, input.viewport, {
      forcePipelineStarted: input.forcePipelineStarted
    }).view);
  }, [
    input.forcePipelineStarted,
    input.hydrateFromCache,
    input.layoutStorageKey,
    input.onApplyLocalWorkspaceView,
    input.viewport
  ]);

  useEffect(() => {
    if (input.persistToCache === false) return;
    if (suppressNextWorkspaceCacheWriteRef.current) {
      suppressNextWorkspaceCacheWriteRef.current = false;
      return;
    }
    writePipelineWorkspaceCache(
      input.layoutStorageKey,
      pipelineWorkspaceCacheFromViewState(input.currentWorkspaceView())
    );
  }, [
    input.currentWorkspaceView,
    input.layoutStorageKey,
    input.persistToCache
  ]);

  return {
    suppressNextWorkspaceCacheWriteRef
  };
}
