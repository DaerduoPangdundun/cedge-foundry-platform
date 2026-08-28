import type { PipelineBuilderAppViewProps } from "../view/PipelineBuilderAppView";
import type { PipelineBuilderRuntimeViewModelArgs } from "./pipelineBuilderRuntimeViewModelTypes";
import { buildPipelineNodeContextMenuProps } from "./pipelineNodeContextMenuRuntime";

export function buildPipelineBuilderOverlayProps(
  args: PipelineBuilderRuntimeViewModelArgs
): PipelineBuilderAppViewProps["overlaysProps"] {
  const {
    appendTargetName,
    applyPipelineDataSelection,
    buildNotice,
    cancelNodeRename,
    closePipelineUploadDialog,
    closePipelineDataPicker,
    dataConnection,
    dataConnectionInputs,
    dataPickerOpen,
    handleNodeRenameSubmit,
    handlePipelineUploadDragEnter,
    handlePipelineUploadDragLeave,
    handlePipelineUploadDragOver,
    handlePipelineUploadDrop,
    handlePipelineUploadInputChange,
    handlePipelineUploadSubmit,
    i18n,
    nodeRename,
    notice,
    pendingPipelineUploadFiles,
    pipelinePathPrefix,
    pipelineUploadDragActive,
    pipelineUploadInputRef,
    pipelineUploadOpen,
    pipelineUploadReading,
    pipelineUploading,
    removePipelineUploadFile,
    setBuildNotice,
    setNotice,
    setNodeRenameValue
  } = args;
  const contextMenuProps = buildPipelineNodeContextMenuProps(args);
  const renameDialogProps = nodeRename ? {
    i18n,
    state: nodeRename,
    onCancel: cancelNodeRename,
    onChange: setNodeRenameValue,
    onSubmit: handleNodeRenameSubmit
  } : null;
  const uploadDialogProps = pipelineUploadOpen ? {
    appendTargetName,
    destination: pipelinePathPrefix,
    dragActive: pipelineUploadDragActive,
    i18n,
    inputRef: pipelineUploadInputRef,
    pendingFiles: pendingPipelineUploadFiles,
    reading: pipelineUploadReading,
    uploading: pipelineUploading,
    onClose: closePipelineUploadDialog,
    onDragEnter: handlePipelineUploadDragEnter,
    onDragLeave: handlePipelineUploadDragLeave,
    onDragOver: handlePipelineUploadDragOver,
    onDrop: handlePipelineUploadDrop,
    onFileInputChange: handlePipelineUploadInputChange,
    onRemoveFile: removePipelineUploadFile,
    onSubmit: handlePipelineUploadSubmit
  } : null;
  const dataPickerProps = dataPickerOpen ? {
    bindings: dataConnectionInputs,
    i18n,
    isOpen: true,
    locationPath: pipelinePathPrefix,
    projectId: args.activeProjectId,
    sources: dataConnection.sources,
    sourceTypes: dataConnection.sourceTypes ?? [],
    syncs: dataConnection.syncs,
    onApply: applyPipelineDataSelection,
    onClose: closePipelineDataPicker
  } : null;

  return {
    contextMenuProps,
    dataPickerProps,
    notificationProps: {
      buildNotice,
      i18n,
      notice,
      onCloseBuildNotice: () => setBuildNotice(null),
      onCloseNotice: () => setNotice(null)
    },
    renameDialogProps,
    uploadDialogProps
  };
}
