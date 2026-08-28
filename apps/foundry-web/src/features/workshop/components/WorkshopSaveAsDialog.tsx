// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import { useEffect, useState } from "react";
import { Button, Icon } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";

export function WorkshopSaveAsDialog({
  activeProjectName,
  initialFileName,
  onCancel,
  onSave
}: {
  activeProjectName: string;
  initialFileName: string;
  onCancel: () => void;
  onSave: (fileName: string) => void;
}) {
  const i18n = useI18n();
  const [fileName, setFileName] = useState(initialFileName);
  const trimmedFileName = fileName.trim();

  useEffect(() => {
    setFileName(initialFileName);
  }, [initialFileName]);

  return (
    <div className="workshop-save-as-backdrop" onMouseDown={onCancel}>
      <form
        aria-labelledby="workshop-save-as-title"
        aria-modal="true"
        className="workshop-save-as-dialog"
        onMouseDown={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          if (trimmedFileName) onSave(trimmedFileName);
        }}
        role="dialog"
      >
        <header className="workshop-save-as-dialog__header">
          <strong id="workshop-save-as-title">{i18n.t("workshop.saveAs.title")}</strong>
          <Button minimal small icon="cross" aria-label={i18n.t("common.close")} onClick={onCancel} type="button" />
        </header>

        <div className="workshop-save-as-dialog__body">
          <label className="workshop-save-as-field">
            <span>{i18n.t("workshop.saveAs.fileName")}</span>
            <span className="workshop-save-as-input-shell">
              <Icon icon="application" />
              <input
                autoFocus
                className="workshop-save-as-file-input"
                onChange={(event) => setFileName(event.currentTarget.value)}
                value={fileName}
              />
              <Icon className="workshop-save-as-valid-icon" icon="tick-circle" />
            </span>
          </label>

          <label className="workshop-save-as-field">
            <span>{i18n.t("workshop.saveAs.location")}</span>
            <span className="workshop-save-as-location-row">
              <span className="workshop-save-as-location" title={activeProjectName}>
                <Icon icon="folder-close" />
                <span>{activeProjectName}</span>
              </span>
              <Button
                className="workshop-save-as-browse"
                disabled
                small
                outlined
                title={i18n.t("common.notAvailable")}
                type="button"
              >
                {i18n.t("workshop.saveAs.browse")}
              </Button>
            </span>
          </label>
        </div>

        <footer className="workshop-save-as-dialog__footer">
          <Button onClick={onCancel} type="button">{i18n.t("common.cancel")}</Button>
          <Button className="workshop-save-as-save" disabled={!trimmedFileName} intent="success" type="submit">
            {i18n.t("common.save")}
          </Button>
        </footer>
      </form>
    </div>
  );
}
