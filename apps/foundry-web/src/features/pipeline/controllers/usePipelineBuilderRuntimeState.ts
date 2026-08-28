import { useCallback, useEffect, useMemo, useRef } from "react";
import type { I18nApi } from "../../../i18n";
import { DATA_PIPELINE_RESOURCE_TYPE } from "../../../shared/project-resource-types";
import { withProjectResourceQuery } from "../../../shared/project-query";
import { runtimeWorkspaceName } from "../../../shared/runtime-ui";
import type {
  DataConnectionRegistryResponse,
  FileExplorerRecord,
  PlatformRuntimeResponse,
  Selection
} from "../../../shared/types";
import { pipelineDatasetWorkspaceViewStateFromSelection } from "../integrations/pipelineContourHandoff";
import { defaultViewport } from "../core/pipelineConstants";
import { pipelineBindingFromUrl } from "../workspace/pipelineResourceBinding";
import { pipelineWorkspaceDefaultViewState } from "../workspace/pipelineWorkspaceViewModel";
import { usePipelineBuilderUiController } from "./usePipelineBuilderUiController";
import { usePipelineResourceBindingController } from "./usePipelineResourceBindingController";
import { usePipelineWorkspaceState } from "./usePipelineWorkspaceState";

export function pipelineBuilderInitialWorkspaceView({
  contourHandoffView,
  resourceWorkspaceActive = false,
  sourceHandoffActive,
  storedWorkspaceView
}: {
  contourHandoffView: ReturnType<typeof pipelineDatasetWorkspaceViewStateFromSelection>;
  resourceWorkspaceActive?: boolean;
  sourceHandoffActive: boolean;
  storedWorkspaceView: ReturnType<typeof pipelineWorkspaceDefaultViewState>;
}) {
  if (sourceHandoffActive) return pipelineWorkspaceDefaultViewState({ viewport: defaultViewport });
  if (contourHandoffView) return contourHandoffView;
  if (!resourceWorkspaceActive) return pipelineWorkspaceDefaultViewState({ viewport: defaultViewport });
  return {
    ...storedWorkspaceView,
    pipelineStarted: true,
    pipelineStartMode: null
  };
}

export function pipelineDatasetHandoffSelectionKey(selection: Selection): string | null {
  if (!selection) return null;
  return selection.type === "pipelineDatasetHandoff" || selection.type === "pipelineContourHandoff"
    ? `${selection.type}:${selection.id}`
    : null;
}

export function usePipelineBuilderRuntimeState({
  dataConnection,
  defaultTransformPathName,
  i18n,
  projectContext,
  query,
  runtime,
  selection,
  sourceHandoffActive = false
}: {
  dataConnection: DataConnectionRegistryResponse | null;
  defaultTransformPathName: string;
  i18n: I18nApi;
  projectContext: FileExplorerRecord | null;
  query: string;
  runtime: PlatformRuntimeResponse | null;
  selection: Selection;
  sourceHandoffActive?: boolean;
}) {
  const binding = usePipelineResourceBindingController({
    labels: {
      projectName: i18n.t("pipeline.projectName"),
      projectSegment: i18n.t("pipeline.projectSegment")
    },
    projectContext,
    selection
  });
  const routePipelineBinding = typeof window === "undefined" ? null : pipelineBindingFromUrl(window.location.href);
  const routeResourceWorkspaceActive = Boolean(routePipelineBinding && !sourceHandoffActive);
  const handoffSelectionKey = pipelineDatasetHandoffSelectionKey(selection);
  const contourHandoffView = useMemo(
    () => pipelineDatasetWorkspaceViewStateFromSelection(selection),
    [handoffSelectionKey, selection]
  );
  const ui = usePipelineBuilderUiController({
    defaultTransformPathName,
    forceStoredWorkspaceStarted: routeResourceWorkspaceActive || Boolean(binding.activeProjectId && binding.activeResourceId && !sourceHandoffActive),
    layoutStorageKey: binding.layoutStorageKey,
    query
  });
  const workspace = usePipelineWorkspaceState(pipelineBuilderInitialWorkspaceView({
    contourHandoffView,
    resourceWorkspaceActive: routeResourceWorkspaceActive || Boolean(binding.activeProjectId && binding.activeResourceId && !sourceHandoffActive),
    sourceHandoffActive,
    storedWorkspaceView: ui.storedWorkspaceView
  }));
  const appliedHandoffSelectionKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!handoffSelectionKey || !contourHandoffView) {
      appliedHandoffSelectionKeyRef.current = null;
      return;
    }
    if (appliedHandoffSelectionKeyRef.current === handoffSelectionKey) return;
    appliedHandoffSelectionKeyRef.current = handoffSelectionKey;
    workspace.applyWorkspaceView(contourHandoffView);
  }, [contourHandoffView, handoffSelectionKey, workspace.applyWorkspaceView]);
  const runtimeLabel = runtimeWorkspaceName(runtime, i18n);
  const scopedPipelineUrl = useCallback((path: string) =>
    pipelineRuntimeScopedUrl(path, binding.activeProjectId, binding.activeResourceId, sourceHandoffActive),
  [binding.activeProjectId, binding.activeResourceId, sourceHandoffActive]);

  return {
    binding,
    contourHandoffActive: Boolean(contourHandoffView),
    routeResourceWorkspaceActive,
    runtimeLabel,
    scopedPipelineUrl,
    sources: dataConnection?.sources ?? [],
    syncs: dataConnection?.syncs ?? [],
    ui,
    workspace
  };
}

export function pipelineRuntimeScopedUrl(
  path: string,
  projectId: string | null | undefined,
  resourceId: string | null | undefined,
  sourceHandoffActive = false
): string {
  if (sourceHandoffActive) {
    return withProjectResourceQuery(path, projectId, null, null);
  }
  return withProjectResourceQuery(
    path,
    projectId,
    resourceId,
    DATA_PIPELINE_RESOURCE_TYPE
  );
}
