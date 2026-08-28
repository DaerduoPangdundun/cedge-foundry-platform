import { useMemo, useRef, useState } from "react";
import type { PlatformAgentDraftRecord } from "#shared/agents";
import type { FileExplorerRecord, Selection } from "../../../shared/types";
import {
  createRuntimeAgentResource
} from "../services/agentStudioPersistence";
import {
  projectResourceBindingFromResource,
  runtimeAgentBindingFromDraft,
  runtimeAgentBindingFromProjectContext,
  runtimeAgentBindingFromSelection,
  type RuntimeAgentResourceBinding
} from "../model/resourceBinding";

export function useAgentRuntimeBinding({
  activeAgent,
  currentProject,
  currentProjectId,
  currentProjectName,
  projectContext,
  projectRequiredMessage,
  selection,
  onSelect
}: {
  activeAgent: PlatformAgentDraftRecord | null;
  currentProject: FileExplorerRecord | null;
  currentProjectId: string | null;
  currentProjectName: string;
  projectContext: FileExplorerRecord | null;
  projectRequiredMessage: string;
  selection: Selection;
  onSelect: (selection: Selection) => void;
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

  function requestScopeStillCurrent(projectId: string | null, resourceId?: string): boolean {
    const scope = currentAgentScopeRef.current;
    if (projectId !== scope.projectId) return false;
    if (!resourceId) return true;
    return scope.activeResourceId === resourceId || scope.selectedResourceId === resourceId;
  }

  function openAgentRequestStillCurrent(requestId: number, projectId: string | null): boolean {
    return requestId === openAgentRequestRef.current && requestScopeStillCurrent(projectId);
  }

  async function reserveRuntimeAgentResource(name: string): Promise<RuntimeAgentResourceBinding> {
    if (!currentProject || !currentProjectId) throw new Error(projectRequiredMessage);
    const response = await createRuntimeAgentResource({
      currentProject,
      currentProjectName,
      name,
      projectId: currentProjectId
    });
    const binding = projectResourceBindingFromResource(response.resource);
    if (!binding) throw new Error(projectRequiredMessage);
    setRuntimeAgentBinding(binding);
    onSelect({ type: "projectCreatedResource", id: binding.resourceId, payload: response.resource });
    return binding;
  }

  async function ensureRuntimeAgentBinding(name: string): Promise<RuntimeAgentResourceBinding> {
    const existing = currentRuntimeAgentBinding();
    if (existing) return existing;
    return reserveRuntimeAgentResource(name);
  }

  return {
    currentRuntimeAgentBinding,
    ensureRuntimeAgentBinding,
    liveRuntimeAgentBinding,
    openAgentRequestRef,
    openAgentRequestStillCurrent,
    requestScopeStillCurrent,
    reserveRuntimeAgentResource,
    runRequestRef,
    runtimeAgentBinding,
    selectedRuntimeAgentBinding,
    setRuntimeAgentBinding
  };
}
