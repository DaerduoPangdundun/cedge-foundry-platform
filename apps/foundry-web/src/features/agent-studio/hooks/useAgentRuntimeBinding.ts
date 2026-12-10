import { useCallback, useMemo, useRef, useState } from "react";
import type { PlatformAgentDraftRecord } from "#shared/agents";
import type { FileExplorerRecord, Selection } from "../../../shared/types";
import {
  runtimeAgentBindingFromDraft,
  runtimeAgentBindingFromProjectContext,
  runtimeAgentBindingFromSelection,
  type RuntimeAgentResourceBinding
} from "../model/resourceBinding";

export function useAgentRuntimeBinding({
  activeAgent,
  currentProjectId,
  projectContext,
  selection
}: {
  activeAgent: PlatformAgentDraftRecord | null;
  currentProjectId: string | null;
  projectContext: FileExplorerRecord | null;
  selection: Selection;
}) {
  const [runtimeAgentBinding, setRuntimeAgentBinding] = useState<RuntimeAgentResourceBinding | null>(() => (
    runtimeAgentBindingFromSelection(selection) ?? runtimeAgentBindingFromProjectContext(projectContext)
  ));
  const openAgentRequestRef = useRef(0);
  const runRequestRef = useRef(0);
  const currentAgentScopeRef = useRef<{
    projectId: string | null;
    activeResourceId: string | null;
    selectedResourceId: string | null;
  }>({
    projectId: null,
    activeResourceId: null,
    selectedResourceId: null
  });

  const selectedRuntimeAgentBinding = useMemo(() => {
    const binding = runtimeAgentBindingFromSelection(selection) ?? runtimeAgentBindingFromProjectContext(projectContext);
    return binding?.projectId === currentProjectId ? binding : null;
  }, [currentProjectId, projectContext, selection]);
  const liveRuntimeAgentBinding = runtimeAgentBindingFromDraft(activeAgent) ?? runtimeAgentBinding ?? selectedRuntimeAgentBinding;

  currentAgentScopeRef.current = {
    projectId: currentProjectId,
    activeResourceId: liveRuntimeAgentBinding?.projectId === currentProjectId ? liveRuntimeAgentBinding.resourceId : null,
    selectedResourceId: selectedRuntimeAgentBinding?.projectId === currentProjectId ? selectedRuntimeAgentBinding.resourceId : null
  };

  function currentRuntimeAgentBinding(agent: PlatformAgentDraftRecord | null = activeAgent): RuntimeAgentResourceBinding | null {
    const binding = runtimeAgentBindingFromDraft(agent) ?? runtimeAgentBinding ?? selectedRuntimeAgentBinding;
    return binding?.projectId === currentProjectId ? binding : null;
  }

  const requestScopeStillCurrent = useCallback((projectId: string | null, resourceId?: string): boolean => {
    const scope = currentAgentScopeRef.current;
    if (projectId !== scope.projectId) return false;
    if (!resourceId) return true;
    return scope.activeResourceId === resourceId || scope.selectedResourceId === resourceId;
  }, []);

  function openAgentRequestStillCurrent(requestId: number, projectId: string | null): boolean {
    return requestId === openAgentRequestRef.current && requestScopeStillCurrent(projectId);
  }

  return {
    currentRuntimeAgentBinding,
    liveRuntimeAgentBinding,
    openAgentRequestRef,
    openAgentRequestStillCurrent,
    requestScopeStillCurrent,
    runRequestRef,
    runtimeAgentBinding,
    selectedRuntimeAgentBinding,
    setRuntimeAgentBinding
  };
}
