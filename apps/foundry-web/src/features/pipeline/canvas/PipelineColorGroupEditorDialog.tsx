import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  FormGroup,
  HTMLSelect,
  InputGroup
} from "@blueprintjs/core";
import { pipelineNodeViewColors } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import type {
  PipelineColorGroupDefinition,
  PipelineNodeViewColor
} from "../core/pipelineTypes";

export interface PipelineColorGroupEditorState {
  previousColor: PipelineNodeViewColor | null;
  color: PipelineNodeViewColor;
  name: string;
}

export function PipelineColorGroupEditorDialog({
  editor,
  existingGroups,
  i18n,
  onChange,
  onClose,
  onDelete,
  onSave
}: {
  editor: PipelineColorGroupEditorState | null;
  existingGroups: PipelineColorGroupDefinition[];
  i18n: I18nApi;
  onChange: (editor: PipelineColorGroupEditorState) => void;
  onClose: () => void;
  onDelete?: () => void;
  onSave: (group: PipelineColorGroupDefinition) => void;
}) {
  return (
    <Dialog
      isOpen={Boolean(editor)}
      onClose={onClose}
      title={i18n.t(editor?.previousColor
        ? "pipeline.legend.editColor"
        : "pipeline.legend.addColor")}
    >
      <DialogBody>
        <FormGroup label={i18n.t("pipeline.legend.groupName")}>
          <InputGroup
            autoFocus
            value={editor?.name ?? ""}
            onChange={(event) => {
              if (!editor) return;
              onChange({ ...editor, name: event.currentTarget.value });
            }}
          />
        </FormGroup>
        <FormGroup label={i18n.t("pipeline.legend.groupColor")}>
          <HTMLSelect
            fill
            value={editor?.color}
            onChange={(event) => {
              if (!editor) return;
              onChange({
                ...editor,
                color: event.currentTarget.value as PipelineNodeViewColor
              });
            }}
          >
            {pipelineNodeViewColors.map((color) => (
              <option
                disabled={existingGroups.some((group) =>
                  group.color === color && group.color !== editor?.previousColor)}
                key={color}
                value={color}
              >
                {i18n.t(`pipeline.legend.color.${color}`)}
              </option>
            ))}
          </HTMLSelect>
        </FormGroup>
      </DialogBody>
      <DialogFooter
        actions={(
          <>
            {editor?.previousColor && onDelete ? (
              <Button intent="danger" onClick={onDelete}>
                {i18n.t("pipeline.legend.deleteColor")}
              </Button>
            ) : null}
            <Button onClick={onClose}>
              {i18n.t("common.cancel")}
            </Button>
            <Button
              disabled={!editor?.name.trim()}
              intent="primary"
              onClick={() => {
                if (!editor?.name.trim()) return;
                onSave({
                  color: editor.color,
                  name: editor.name.trim()
                });
              }}
            >
              {i18n.t("common.save")}
            </Button>
          </>
        )}
      />
    </Dialog>
  );
}
