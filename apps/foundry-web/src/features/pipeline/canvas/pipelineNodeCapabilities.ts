import type { PipelineNode } from "../core/pipelineTypes";

export type PipelineNodeContextMenuCapabilities = {
  canAssignJobGroup?: boolean;
  canCollapseColors?: boolean;
  canConfigureSource?: boolean;
  canConfigureCheckpoint?: boolean;
  canCopyNode?: boolean;
  canDuplicateNode?: boolean;
  canExploreSource?: boolean;
  canExpandColors?: boolean;
  canHideNodes?: boolean;
  canImportSyncedData?: boolean;
  canPackageOutput?: boolean;
  canPasteNode?: boolean;
  canSample?: boolean;
  canSetReadMode?: boolean;
  canSetNodeColor?: boolean;
};

export type PipelineNodeCapabilities = {
  canAssignJobGroup: boolean;
  canCopyNode: boolean;
  canCollapseColors: boolean;
  canConfigureSource: boolean;
  canConfigureCheckpoint: boolean;
  canCopyRid: boolean;
  canDuplicateNode: boolean;
  canExpandColors: boolean;
  canExploreSource: boolean;
  canHideNodes: boolean;
  canImportSyncedData: boolean;
  canJoin: boolean;
  canOpen: boolean;
  canPackageOutput: boolean;
  canPasteNode: boolean;
  canRemove: boolean;
  canRename: boolean;
  canSample: boolean;
  canSetNodeColor: boolean;
  canSetReadMode: boolean;
  canShowOutputRuntime: boolean;
  canShowSampling: boolean;
  canTransform: boolean;
  canUnion: boolean;
};

export function pipelineNodeCapabilities(
  node: PipelineNode,
  capabilities: PipelineNodeContextMenuCapabilities = {}
): PipelineNodeCapabilities {
  const isSource = node.kind === "source";
  const isSync = node.kind === "sync";
  const isOutput = node.kind === "output";
  const isLocal = isLocalPipelineNode(node);
  const canRemoveLocalNode = isRemovableLocalPipelineNode(node);
  const canUseAsInput = isSync || isOutput || isLocal;

  return {
    canAssignJobGroup: (isOutput || isSync) && Boolean(capabilities.canAssignJobGroup),
    canCopyNode: Boolean(capabilities.canCopyNode),
    canCollapseColors: Boolean(capabilities.canCollapseColors),
    canConfigureSource: isSource && Boolean(capabilities.canConfigureSource),
    canConfigureCheckpoint: Boolean(node.localTransform) && Boolean(capabilities.canConfigureCheckpoint),
    canCopyRid: true,
    canDuplicateNode: Boolean(capabilities.canDuplicateNode),
    canExpandColors: Boolean(capabilities.canExpandColors),
    canExploreSource: isSource && Boolean(capabilities.canExploreSource),
    canHideNodes: Boolean(capabilities.canHideNodes),
    canImportSyncedData: isSource && Boolean(capabilities.canImportSyncedData),
    canJoin: canUseAsInput,
    canOpen: true,
    canPackageOutput: (isOutput || isSync) && Boolean(capabilities.canPackageOutput),
    canPasteNode: Boolean(capabilities.canPasteNode),
    canRemove: canRemoveLocalNode,
    canRename: isLocal,
    canSample: (isSync || isLocal) && Boolean(capabilities.canSample),
    canSetNodeColor: Boolean(capabilities.canSetNodeColor),
    canSetReadMode: isSync && Boolean(capabilities.canSetReadMode),
    canShowOutputRuntime: isOutput || isSync,
    canShowSampling: isSync || isLocal,
    canTransform: canUseAsInput,
    canUnion: canUseAsInput
  };
}

export function isLocalPipelineNode(node: PipelineNode): boolean {
  return Boolean(node.localPreview || node.localTransform || node.localResourceId);
}

export function isRemovableLocalPipelineNode(node: PipelineNode): boolean {
  return Boolean(node.localTransform || node.id.startsWith("local-upload:"));
}
