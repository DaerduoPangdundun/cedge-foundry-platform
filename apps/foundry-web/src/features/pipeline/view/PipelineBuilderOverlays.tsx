import type { ComponentProps } from "react";
import { PipelineNodeContextMenu } from "../canvas/PipelineNodeContextMenu";
import { PipelineNodeRenameDialog } from "../canvas/PipelineNodeRenameDialog";
import { PipelineUploadDialog } from "../welcome/PipelineUploadDialog";
import { PipelineDataPickerDialog } from "../welcome/PipelineDataPickerDialog";

type NodeContextMenuProps = ComponentProps<typeof PipelineNodeContextMenu>;
type NodeRenameDialogProps = ComponentProps<typeof PipelineNodeRenameDialog>;
type PipelineUploadDialogProps = ComponentProps<typeof PipelineUploadDialog>;
type PipelineDataPickerDialogProps = ComponentProps<typeof PipelineDataPickerDialog>;

export function PipelineBuilderOverlays({
  contextMenuProps,
  dataPickerProps,
  renameDialogProps,
  uploadDialogProps
}: {
  contextMenuProps: NodeContextMenuProps | null;
  dataPickerProps: PipelineDataPickerDialogProps | null;
  renameDialogProps: NodeRenameDialogProps | null;
  uploadDialogProps: PipelineUploadDialogProps | null;
}) {
  return (
    <>
      {contextMenuProps ? <PipelineNodeContextMenu {...contextMenuProps} /> : null}
      {dataPickerProps ? <PipelineDataPickerDialog {...dataPickerProps} /> : null}
      {renameDialogProps ? <PipelineNodeRenameDialog {...renameDialogProps} /> : null}
      {uploadDialogProps ? <PipelineUploadDialog {...uploadDialogProps} /> : null}
    </>
  );
}
