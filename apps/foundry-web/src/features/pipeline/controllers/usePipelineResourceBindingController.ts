import { useEffect, useMemo, useState } from "react";
import type { FileExplorerRecord, Selection } from "../../../shared/types";
import {
  pipelineBindingFromUrl,
  pipelineBindingFromSelection,
  pipelineLayoutStorageKey,
  pipelineUrlWithResourceBinding,
  type PipelineResourceBinding
} from "../workspace/pipelineResourceBinding";

export interface PipelineResourceBindingLabels {
  projectSegment: string;
  projectName: string;
}

export interface PipelineResourceBindingController {
  activeProjectId: string | null;
  activeResourceId: string | null;
  layoutStorageKey: string;
  pipelineBinding: PipelineResourceBinding | null;
  pipelineNameLabel: string;
  pipelinePathPrefix: string;
  projectId: string | null;
  projectPathSegments: string[];
  selectedPipelineBinding: PipelineResourceBinding | null;
}

export function nextRetainedPipelineBinding(
  current: PipelineResourceBinding | null,
  selected: PipelineResourceBinding | null,
  projectId: string | null
): PipelineResourceBinding | null {
  if (selected) return selected;
  if (!current) return current;
  if (!projectId || current.projectId !== projectId) return null;
  return current;
}

export function resolveSelectedPipelineBinding(
  routeBinding: PipelineResourceBinding | null,
  selection: Selection,
  projectId: string | null
): PipelineResourceBinding | null {
  return routeBinding ?? pipelineBindingFromSelection(selection, projectId);
}

export function pipelineResourceBindingControllerModel({
  labels,
  projectContext,
  retainedPipelineBinding,
  selectedPipelineBinding
}: {
  labels: PipelineResourceBindingLabels;
  projectContext: FileExplorerRecord | null;
  retainedPipelineBinding: PipelineResourceBinding | null;
  selectedPipelineBinding: PipelineResourceBinding | null;
}): Omit<PipelineResourceBindingController, "selectedPipelineBinding"> {
  const projectId = projectContext?.id ?? null;
  const pipelineBinding = selectedPipelineBinding ?? (
    retainedPipelineBinding && projectId && retainedPipelineBinding.projectId === projectId
      ? retainedPipelineBinding
      : null
  );
  const activeProjectId = pipelineBinding?.projectId ?? projectId;
  const activeResourceId = pipelineBinding?.resourceId ?? null;
  const pipelineNameLabel = pipelineBinding?.resourceName ?? labels.projectName;
  const projectPathSegments = [
    projectContext?.name ?? activeProjectId ?? labels.projectName
  ];
  const pipelinePathSegments = [
    projectContext?.portfolio ?? labels.projectSegment,
    projectContext?.name ?? activeProjectId ?? labels.projectName,
    ...(pipelineBinding ? [pipelineNameLabel] : [])
  ];
  return {
    activeProjectId,
    activeResourceId,
    layoutStorageKey: pipelineLayoutStorageKey(activeProjectId, activeResourceId),
    pipelineBinding,
    pipelineNameLabel,
    pipelinePathPrefix: `/${pipelinePathSegments.join("/")}`,
    projectId,
    projectPathSegments
  };
}

export function usePipelineResourceBindingController({
  labels,
  projectContext,
  selection
}: {
  labels: PipelineResourceBindingLabels;
  projectContext: FileExplorerRecord | null;
  selection: Selection;
}): PipelineResourceBindingController {
  const projectId = projectContext?.id ?? null;
  const routePipelineBinding = useMemo(
    // The URL is the explicit resource navigation contract. Project context can
    // still be carrying the previously open application while Files switches
    // into Pipeline, so it must not veto the project/resource pair in the URL.
    () => typeof window === "undefined" ? null : pipelineBindingFromUrl(window.location.href),
    [projectId]
  );
  const selectedPipelineBinding = useMemo(
    () => resolveSelectedPipelineBinding(routePipelineBinding, selection, projectId),
    [projectId, routePipelineBinding, selection]
  );
  const [retainedPipelineBinding, setRetainedPipelineBinding] = useState<PipelineResourceBinding | null>(
    selectedPipelineBinding
  );

  useEffect(() => {
    setRetainedPipelineBinding((current) => nextRetainedPipelineBinding(current, selectedPipelineBinding, projectId));
  }, [projectId, selectedPipelineBinding]);

  useEffect(() => {
    if (typeof window === "undefined" || !selectedPipelineBinding) return;
    const currentBinding = pipelineBindingFromUrl(window.location.href);
    if (
      currentBinding?.projectId === selectedPipelineBinding.projectId &&
      currentBinding.resourceId === selectedPipelineBinding.resourceId &&
      currentBinding.resourceType === selectedPipelineBinding.resourceType &&
      currentBinding.resourceName === selectedPipelineBinding.resourceName
    ) {
      return;
    }
    window.history.replaceState(
      window.history.state,
      "",
      pipelineUrlWithResourceBinding(window.location.href, selectedPipelineBinding)
    );
  }, [projectId, selectedPipelineBinding]);

  const model = pipelineResourceBindingControllerModel({
    labels,
    projectContext,
    retainedPipelineBinding,
    selectedPipelineBinding
  });

  return {
    ...model,
    selectedPipelineBinding
  };
}
