export interface PipelineWorkspaceHydrationBaseline {
  bindingKey: string;
  editRevision: number;
}

export function pipelineWorkspaceHydrationBaseline(
  current: PipelineWorkspaceHydrationBaseline | null,
  bindingKey: string,
  currentEditRevision: number
): PipelineWorkspaceHydrationBaseline {
  if (current?.bindingKey === bindingKey) return current;
  return {
    bindingKey,
    editRevision: currentEditRevision
  };
}

export function pipelineWorkspaceHydrationCanApply(
  baseline: PipelineWorkspaceHydrationBaseline,
  currentEditRevision: number
): boolean {
  return baseline.editRevision === currentEditRevision;
}
