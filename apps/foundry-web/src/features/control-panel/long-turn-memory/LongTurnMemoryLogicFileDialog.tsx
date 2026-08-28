import { Button, FormGroup, InputGroup, Intent } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";

export function LogicFileDialog({
  fileName,
  onClose,
  onFileNameChange,
  onSave,
  open
}: {
  fileName: string;
  onClose: () => void;
  onFileNameChange: (value: string) => void;
  onSave: () => void;
  open: boolean;
}) {
  const i18n = useI18n();
  if (!open) return null;
  return (
    <div
      className="aip-control-long-turn-logic-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      <section className="aip-control-long-turn-logic-dialog" aria-modal="true" role="dialog" onMouseDown={(event) => event.stopPropagation()}>
        <header>
          <strong>{i18n.t("aipControl.longTurnMemory.chooseLogicFileLocation")}</strong>
          <Button icon="cross" minimal aria-label={i18n.t("common.close")} onClick={onClose} />
        </header>
        <div>
          <FormGroup label={i18n.t("aipControl.longTurnMemory.fileName")} labelFor="agent-memory-logic-file-name">
            <InputGroup
              id="agent-memory-logic-file-name"
              leftIcon="flows"
              value={fileName}
              onChange={(event) => onFileNameChange(event.currentTarget.value)}
            />
          </FormGroup>
          <FormGroup label={i18n.t("aipControl.longTurnMemory.location")} labelFor="agent-memory-logic-location">
            <div className="aip-control-long-turn-logic-location">
              <Button icon="folder-close" rightIcon="caret-down" fill id="agent-memory-logic-location">
                [Gena] AIP Agents
              </Button>
              <Button rightIcon="caret-down">{i18n.t("aipControl.longTurnMemory.browse")}</Button>
            </div>
          </FormGroup>
        </div>
        <footer>
          <Button onClick={onClose}>{i18n.t("common.cancel")}</Button>
          <Button intent={Intent.SUCCESS} disabled={!fileName.trim()} onClick={onSave}>
            {i18n.t("common.save")}
          </Button>
        </footer>
      </section>
    </div>
  );
}
