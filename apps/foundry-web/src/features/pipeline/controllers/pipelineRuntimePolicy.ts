export async function persistPipelineMappingBlueprintBeforeMaterialize(
  workspaceSaveState: "dirty" | "saving" | "saved",
  savePipelineWorkspace: () => Promise<boolean>
): Promise<boolean> {
  return workspaceSaveState === "saved" || await savePipelineWorkspace();
}

export function pipelineRemoteMembershipFilterActive({
  activeProjectId,
  sourceHandoffActive,
  persistedInputGraphActive
}: {
  activeProjectId: string | null | undefined;
  sourceHandoffActive: boolean;
  persistedInputGraphActive: boolean;
}): boolean {
  return Boolean(activeProjectId && !sourceHandoffActive && !persistedInputGraphActive);
}

export function pipelineMainWorkspaceHydrationEnabled(
  sourceHandoffActive: boolean,
  branchName: string
): boolean {
  return !sourceHandoffActive && branchName === "main";
}
