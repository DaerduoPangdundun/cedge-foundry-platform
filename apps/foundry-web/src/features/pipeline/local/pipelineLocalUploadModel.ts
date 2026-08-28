import type {
  NodePosition,
  PendingPipelineUploadFile,
  PipelineLocalUploadRecord,
  PipelineNode
} from "../core/pipelineTypes";

export function pipelineUploadResourceName(pendingFiles: PendingPipelineUploadFile[], pipelineName: string): string {
  const fileNames = pendingFiles.map((file) => file.fileName);
  return fileNames.length === 1 ? fileNames[0] : `${pipelineName} uploads`;
}

export function localUploadRecordFromResource(
  resource: { resourceId: string; name: string; createdAt: string },
  pendingFiles: PendingPipelineUploadFile[]
): PipelineLocalUploadRecord {
  return {
    resourceId: resource.resourceId,
    resourceName: resource.name,
    uploadedAt: resource.createdAt,
    files: pendingFiles.map((file) => file.preview)
  };
}

export function localUploadRecordAfterAppend(
  existing: PipelineLocalUploadRecord,
  pendingFiles: PendingPipelineUploadFile[],
  uploadedAt: string
): PipelineLocalUploadRecord {
  return {
    ...existing,
    uploadedAt,
    files: [...existing.files, ...pendingFiles.map((file) => file.preview)]
  };
}

export function reusablePipelineUploadRecord(
  records: PipelineLocalUploadRecord[]
): PipelineLocalUploadRecord | null {
  return [...records].sort((left, right) =>
    right.files.length - left.files.length
    || left.uploadedAt.localeCompare(right.uploadedAt)
    || left.resourceId.localeCompare(right.resourceId)
  )[0] ?? null;
}

export function pipelineUploadDuplicateFileNames(
  existing: PipelineLocalUploadRecord,
  pendingFiles: PendingPipelineUploadFile[]
): string[] {
  const existingNames = new Set(existing.files.map((file) => file.fileName.toLowerCase()));
  return [...new Set(pendingFiles
    .map((file) => file.fileName)
    .filter((fileName) => existingNames.has(fileName.toLowerCase()))
  )];
}

export function nodePositionsWithoutLocalUploadNodes(
  current: Record<string, NodePosition>,
  localUploadNodes: PipelineNode[]
): Record<string, NodePosition> {
  if (!localUploadNodes.length) return current;
  const next = { ...current };
  let changed = false;
  for (const node of localUploadNodes) {
    if (!(node.id in next)) continue;
    delete next[node.id];
    changed = true;
  }
  return changed ? next : current;
}

export function localUploadNodeId(resourceId: string, fileIndex: number): string {
  return `local-upload:${resourceId}:${fileIndex}`;
}

export function localUploadNodeParts(nodeId: string): { resourceId: string; fileIndex: number } | null {
  const match = /^local-upload:(.+):(\d+)$/.exec(nodeId);
  if (!match) return null;
  return { resourceId: match[1], fileIndex: Number(match[2]) };
}
