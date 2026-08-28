import { Button, Icon } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";

export function TransformEditorToolbar({
  i18n,
  isDirty,
  name,
  onApplyAll,
  onClose,
  onNameChange
}: {
  i18n: I18nApi;
  isDirty: boolean;
  name: string;
  onApplyAll: () => void;
  onClose: () => void;
  onNameChange: (name: string) => void;
}) {
  return (
    <header className="pipeline-transform-toolbar">
      <div className="pipeline-transform-name">
        <Icon icon="flow-linear" />
        <input
          aria-label={i18n.t("pipeline.transform.nameLabel")}
          value={name}
          onChange={(event) => onNameChange(event.currentTarget.value)}
        />
      </div>
      <div className="pipeline-transform-actions">
        <Button disabled={!isDirty} icon="floppy-disk" intent={isDirty ? "primary" : "success"} onClick={onApplyAll} small>
          {isDirty ? i18n.t("pipeline.transform.applyAll") : i18n.t("pipeline.transform.applied")}
        </Button>
        <Button icon="cross" onClick={onClose} small>{i18n.t("pipeline.transform.close")}</Button>
      </div>
    </header>
  );
}
