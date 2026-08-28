import { Button, Icon, Tag } from "@blueprintjs/core";
import { ButtonGroup, HTMLSelect, InputGroup } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import type { I18nApi } from "../../../../i18n";
import { dataConnectionText } from "../../i18n/dataConnectionI18n";
import type {
  SourceSetupConnectionField,
  SourceConnectionMode,
  SourceSetupCredentialField,
  SourceSetupCredentialModeId,
  SourceSetupCredentialOption
} from "../domain/sourceCreationModel";
import { sourceConnectionModeLabel } from "../domain/sourceCreationModel";

export function SourceWizardGenericConnectionStep({
  connectionFields,
  connectionFieldValues,
  connectionMode,
  connectionModes,
  credentialFields,
  credentialMenuOpen,
  credentialMode,
  credentialOptions,
  credentialValues,
  i18n,
  selectedCredentialOption,
  setConnectionFieldValues,
  setConnectionMode,
  setCredentialMenuOpen,
  setCredentialMode,
  setCredentialValues
}: {
  connectionFields: SourceSetupConnectionField[];
  connectionFieldValues: Record<string, string>;
  connectionMode: SourceConnectionMode;
  connectionModes: SourceConnectionMode[];
  credentialFields: SourceSetupCredentialField[];
  credentialMenuOpen: boolean;
  credentialMode: SourceSetupCredentialModeId;
  credentialOptions: SourceSetupCredentialOption[];
  credentialValues: Record<string, string>;
  i18n: I18nApi;
  selectedCredentialOption: SourceSetupCredentialOption;
  setConnectionFieldValues: Dispatch<SetStateAction<Record<string, string>>>;
  setConnectionMode: Dispatch<SetStateAction<SourceConnectionMode>>;
  setCredentialMenuOpen: Dispatch<SetStateAction<boolean>>;
  setCredentialMode: Dispatch<SetStateAction<SourceSetupCredentialModeId>>;
  setCredentialValues: Dispatch<SetStateAction<Record<string, string>>>;
}) {
  return (
    <div className="dc-source-setup dc-source-setup-with-preview">
      <div className="dc-source-setup-form">
        <section className="dc-source-wizard-panel dc-source-setup-panel">
          <header><strong>{i18n.t("dataConnection.settings")}</strong></header>
          <div aria-label={i18n.t("dataConnection.term.connectorPath")} className="dc-source-connection-mode" role="group">
            <span>{i18n.t("dataConnection.term.connectorPath")}</span>
            <ButtonGroup fill>
              {connectionModes.map((mode) => (
                <Button
                  active={connectionMode === mode}
                  icon={mode === "direct" ? "cloud" : "console"}
                  key={mode}
                  onClick={() => setConnectionMode(mode)}
                  text={dataConnectionText(i18n, sourceConnectionModeLabel(mode))}
                />
              ))}
            </ButtonGroup>
          </div>
          <div className="dc-source-setup-fields">
            {connectionFields.map((field) => {
              const fieldValue = connectionFieldValues[field.key] ?? field.value;
              return (
                <label className="dc-source-setup-field" key={field.key}>
                  <span>
                    {dataConnectionText(i18n, field.label)}
                    {field.required ? <em>{i18n.t("dataConnection.required")}</em> : null}
                  </span>
                  {field.type === "select" ? (
                    <HTMLSelect
                      aria-required={field.required || undefined}
                      fill
                      onChange={(event) => {
                        const { value } = event.currentTarget;
                        setConnectionFieldValues((current) => ({ ...current, [field.key]: value }));
                      }}
                      value={fieldValue}
                    >
                      {(field.options ?? []).map((option) => (
                        <option key={option} value={option}>{dataConnectionText(i18n, option)}</option>
                      ))}
                    </HTMLSelect>
                  ) : (
                    <InputGroup
                      autoComplete={field.type === "secret" ? "new-password" : "off"}
                      aria-required={field.required || undefined}
                      onChange={(event) => {
                        const { value } = event.currentTarget;
                        setConnectionFieldValues((current) => ({ ...current, [field.key]: value }));
                      }}
                      type={field.type === "number" ? "number" : "text"}
                      value={fieldValue}
                    />
                  )}
                  <small>{dataConnectionText(i18n, field.help)}</small>
                </label>
              );
            })}
          </div>
        </section>
        <section className="dc-source-wizard-panel dc-source-setup-panel">
          <header><strong>{i18n.t("dataConnection.credentials")}</strong></header>
          <div className="dc-source-setup-fields">
            <div className="dc-source-setup-field dc-source-credential-picker">
              <span>{i18n.t("dataConnection.credentialType")}</span>
              <button
                aria-expanded={credentialMenuOpen}
                aria-haspopup="listbox"
                aria-label={i18n.t("dataConnection.openCredentialTypeOptions")}
                className="dc-source-credential-trigger"
                onClick={() => setCredentialMenuOpen((open) => !open)}
                type="button"
              >
                <span>{dataConnectionText(i18n, selectedCredentialOption.label)}</span>
                <Icon icon="caret-down" />
              </button>
              {credentialMenuOpen ? (
                <div className="dc-source-credential-menu" role="listbox">
                  {credentialOptions.map((option) => (
                    <button
                      aria-selected={credentialMode === option.id}
                      className={`${credentialMode === option.id ? "active" : ""} ${option.disabled ? "disabled" : ""}`}
                      disabled={option.disabled}
                      key={option.id}
                      onClick={() => {
                        setCredentialMode(option.id);
                        setCredentialMenuOpen(false);
                      }}
                      role="option"
                      type="button"
                    >
                      {dataConnectionText(i18n, option.label)}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            {credentialFields.map((field) => {
              const fieldValue = credentialValues[field.key] ?? dataConnectionText(i18n, field.value);
              const fieldError = field.required && !fieldValue.trim() ? field.error : undefined;
              return (
                <label className="dc-source-setup-field" key={field.key}>
                  <span>
                    {dataConnectionText(i18n, field.label)}
                    {field.required ? <em>{i18n.t("dataConnection.required")}</em> : null}
                    {field.token ? <Tag minimal>{dataConnectionText(i18n, field.token)}</Tag> : null}
                  </span>
                  <InputGroup
                    aria-invalid={fieldError ? true : undefined}
                    aria-required={field.required || undefined}
                    className={`${field.encrypted ? "encrypted" : ""} ${fieldError ? "invalid" : ""}`.trim()}
                    onChange={(event) => {
                      const { value } = event.currentTarget;
                      setCredentialValues((current) => ({ ...current, [field.key]: value }));
                    }}
                    type={field.encrypted ? "password" : "text"}
                    value={fieldValue}
                  />
                  {field.help ? <small>{dataConnectionText(i18n, field.help)}</small> : null}
                  {fieldError ? (
                    <span className="dc-source-credential-footer">
                      <small className="dc-source-setup-error">{dataConnectionText(i18n, fieldError)}</small>
                    </span>
                  ) : null}
                </label>
              );
            })}
          </div>
        </section>
      </div>

    </div>
  );
}
