import { Button, Dialog, DialogBody, DialogFooter, FormGroup, InputGroup } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";

export interface PipelineSamplingPercentageEditorState {
  value: string;
}

function parsedPercentage(value: string): number | null {
  if (!/^\d+$/.test(value.trim())) return null;
  const percentage = Number(value);
  return Number.isInteger(percentage) && percentage >= 1 && percentage <= 100 ? percentage : null;
}

export function PipelineSamplingPercentageDialog({
  editor,
  i18n,
  onChange,
  onClose,
  onSave
}: {
  editor: PipelineSamplingPercentageEditorState | null;
  i18n: I18nApi;
  onChange: (editor: PipelineSamplingPercentageEditorState) => void;
  onClose: () => void;
  onSave: (percentage: number) => void;
}) {
  const percentage = editor ? parsedPercentage(editor.value) : null;
  return (
    <Dialog
      isOpen={Boolean(editor)}
      onClose={onClose}
      title={i18n.t("pipeline.context.sampling.configurePercentage")}
    >
      <DialogBody>
        <FormGroup
          helperText={i18n.t("pipeline.context.sampling.percentageHelp")}
          label={i18n.t("pipeline.context.sampling.percentageLabel")}
        >
          <InputGroup
            autoFocus
            fill
            inputMode="numeric"
            max="100"
            min="1"
            onChange={(event) => {
              if (editor) onChange({ value: event.currentTarget.value });
            }}
            type="number"
            value={editor?.value ?? ""}
          />
        </FormGroup>
      </DialogBody>
      <DialogFooter
        actions={(
          <>
            <Button onClick={onClose}>{i18n.t("common.cancel")}</Button>
            <Button
              disabled={percentage === null}
              intent="primary"
              onClick={() => {
                if (percentage !== null) onSave(percentage);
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
