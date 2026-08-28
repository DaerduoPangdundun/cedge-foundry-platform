import { Button, Icon, InputGroup } from "@blueprintjs/core";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { SqlStudioWorksheetScope } from "../model/sqlStudioTypes";

export function SaveWorksheetDialog({
  existingNames,
  location,
  name,
  scope,
  saving,
  onClose,
  onLocationChange,
  onNameChange,
  onScopeChange,
  onSave
}: {
  existingNames: string[];
  location: string;
  name: string;
  scope: SqlStudioWorksheetScope;
  saving: boolean;
  onClose: () => void;
  onLocationChange: (value: string) => void;
  onNameChange: (value: string) => void;
  onScopeChange: (scope: SqlStudioWorksheetScope) => void;
  onSave: () => void;
}) {
  const i18n = useI18n();
  const [locationMenuOpen, setLocationMenuOpen] = useState(false);
  const fileNameInputRef = useRef<HTMLInputElement | null>(null);
  const normalizedName = name.trim().toLowerCase();
  const collidesWithExistingResource = existingNames.some((existingName) => existingName.trim().toLowerCase() === normalizedName);
  const nameError = Boolean(name.trim()) && collidesWithExistingResource;

  useEffect(() => {
    const input = fileNameInputRef.current;
    input?.focus();
    input?.select();

  }, []);

  return (
    <div className="sql-studio-dialog-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !saving) onClose();
    }}>
      <section aria-modal="true" className="sql-studio-save-dialog" role="dialog">
        <header>
          <strong>{i18n.t("sqlStudio.saveDialog.title")}</strong>
          <Button aria-label={i18n.t("common.close")} disabled={saving} icon="cross" minimal onClick={onClose} />
        </header>
        <div className="sql-studio-save-scope">
          <span>{i18n.t("sqlStudio.saveDialog.scope")}</span>
          <div role="group" aria-label={i18n.t("sqlStudio.saveDialog.scope")}>
            <button
              aria-pressed={scope === "private"}
              className={scope === "private" ? "is-active" : ""}
              type="button"
              onClick={() => onScopeChange("private")}
            >
              <Icon icon="lock" />
              <span>
                <strong>{i18n.t("sqlStudio.scope.private")}</strong>
                <small>{i18n.t("sqlStudio.saveDialog.privateDescription")}</small>
              </span>
            </button>
            <button
              aria-pressed={scope === "project"}
              className={scope === "project" ? "is-active" : ""}
              type="button"
              onClick={() => onScopeChange("project")}
            >
              <Icon icon="briefcase" />
              <span>
                <strong>{i18n.t("sqlStudio.scope.project")}</strong>
                <small>{i18n.t("sqlStudio.saveDialog.projectDescription")}</small>
              </span>
            </button>
          </div>
        </div>
        <label>
          <span>{i18n.t("sqlStudio.saveDialog.fileName")}</span>
          <InputGroup
            className={`sql-studio-save-name-input ${nameError ? "is-invalid" : ""}`}
            inputRef={fileNameInputRef}
            intent={nameError ? "danger" : undefined}
            leftIcon="document"
            rightElement={nameError ? undefined : <Icon className="sql-studio-save-valid-icon" icon="tick-circle" />}
            value={name}
            onChange={(event) => onNameChange(event.currentTarget.value)}
          />
          {nameError ? (
            <small className="sql-studio-save-name-error">
              <Icon icon="error" />
              {i18n.t("sqlStudio.saveDialog.duplicateName")}
            </small>
          ) : null}
        </label>
        <label>
          <span>{i18n.t("sqlStudio.saveDialog.location")}</span>
          <div className="sql-studio-save-location-row">
              <div className="sql-studio-save-location-field">
                <Icon icon="folder-close" />
                <span>{location}</span>
                <select aria-label={i18n.t("sqlStudio.saveDialog.location")} value={location} onChange={(event) => onLocationChange(event.currentTarget.value)}>
                  <option value="analytics_tables">analytics_tables</option>
                  <option value="raw_data">raw_data</option>
                </select>
                <Icon icon="caret-down" />
              </div>
              <div className="sql-studio-save-browse-picker">
                <Button
                  aria-expanded={locationMenuOpen}
                  aria-haspopup="menu"
                  className="sql-studio-save-browse"
                  rightIcon="caret-down"
                  onClick={() => setLocationMenuOpen((open) => !open)}
                >
                  {i18n.t("sqlStudio.saveDialog.browse")}
                </Button>
                {locationMenuOpen ? (
                  <div className="sql-studio-save-location-menu" role="menu">
                    {["analytics_tables", "raw_data"].map((item) => (
                      <button
                        className={location === item ? "is-active" : ""}
                        key={item}
                        role="menuitemradio"
                        type="button"
                        onClick={() => {
                          onLocationChange(item);
                          setLocationMenuOpen(false);
                        }}
                      >
                        <Icon icon={location === item ? "tick" : "folder-close"} />
                        <span>{item}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
          </div>
        </label>
        <footer>
          <Button disabled={saving} onClick={onClose}>{i18n.t("common.close")}</Button>
          <Button disabled={!name.trim() || nameError} intent="primary" loading={saving} onClick={onSave}>{i18n.t("common.save")}</Button>
        </footer>
      </section>
    </div>
  );
}

