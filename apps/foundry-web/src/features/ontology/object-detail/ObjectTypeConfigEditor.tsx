import { Button, HTMLSelect, Icon, InputGroup, Tag } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";
import type { ObjectTypeConfigForm } from "../../../shared/types";
import { statusIntent } from "../../../shared/utils";
import type { ObjectPropertyRow, ObjectValidationItem, ObjectValidationStatus } from "./ObjectTypeDetailModel";
import { ObjectValidationSummary } from "./ObjectValidationSummary";

export function ObjectTypeConfigEditor({
  changed,
  form,
  i18n,
  properties,
  saving,
  locked,
  lockedReason,
  saveDisabled,
  validationItems,
  validationStatus,
  onChange,
  onReset,
  onSave
}: {
  changed: boolean;
  form: ObjectTypeConfigForm;
  i18n: I18nApi;
  properties: ObjectPropertyRow[];
  saving: boolean;
  locked?: boolean;
  lockedReason?: string;
  saveDisabled?: boolean;
  validationItems: ObjectValidationItem[];
  validationStatus: ObjectValidationStatus;
  onChange: (patch: Partial<ObjectTypeConfigForm>) => void;
  onReset: () => void;
  onSave: () => void;
}) {
  const objectNameMissing = !form.name.trim();
  const objectLabelMissing = !form.label.trim();

  return (
    <section className="datasource-config-card object-config-card">
      <header>
        <span>
          <Icon icon="cog" />
          <strong>{i18n.t("detail.config")}</strong>
          {changed ? <Tag minimal intent="warning">{i18n.t("detail.pendingConfig")}</Tag> : null}
          <Tag minimal intent={statusIntent(validationStatus)}>{i18n.status(validationStatus)}</Tag>
        </span>
        <div className="config-editor-actions">
          <Button small minimal icon="reset" disabled={locked || !changed || saving} onClick={onReset} text={i18n.t("detail.resetConfig")} />
          <Button small intent="success" icon="floppy-disk" disabled={locked || !changed || saving || saveDisabled} loading={saving} onClick={onSave} text={i18n.t("detail.saveConfigDraft")} />
        </div>
      </header>
      {locked && lockedReason ? (
        <div className="object-config-card__locked" role="status">
          <Icon icon="lock" />
          <span>{lockedReason}</span>
        </div>
      ) : null}
      <ObjectValidationSummary i18n={i18n} items={validationItems} status={validationStatus} />
      <fieldset className="config-editor-grid object-config-grid" disabled={locked}>
        <label className="config-field">
          <span>{i18n.t("detail.objectName")} <em>*</em></span>
          <InputGroup
            aria-invalid={objectNameMissing || undefined}
            className="config-input"
            required
            value={form.name}
            onChange={(event) => onChange({ name: event.currentTarget.value })}
          />
          {objectNameMissing ? <small className="config-field__error">{i18n.t("detail.validation.objectNameRequired")}</small> : null}
        </label>
        <label className="config-field">
          <span>{i18n.t("detail.objectLabel")} <em>*</em></span>
          <input
            aria-invalid={objectLabelMissing || undefined}
            className="config-input"
            required
            value={form.label}
            onChange={(event) => onChange({ label: event.currentTarget.value })}
          />
          {objectLabelMissing ? <small className="config-field__error">{i18n.t("detail.validation.objectLabelRequired")}</small> : null}
        </label>
        <label className="config-field config-field--wide">
          <span>{i18n.t("detail.description")}</span>
          <textarea className="config-textarea" rows={3} value={form.description} onChange={(event) => onChange({ description: event.currentTarget.value })} />
        </label>
        <label className="config-field">
          <span>{i18n.t("detail.developmentStatus")}</span>
          <HTMLSelect
            fill
            value={form.developmentStatus}
            onChange={(event) => {
              const developmentStatus = event.currentTarget.value as ObjectTypeConfigForm["developmentStatus"];
              onChange({
                developmentStatus,
                ...(developmentStatus === "promoted" ? { displayVisibility: "prominent" as const } : {})
              });
            }}
          >
            <option value="">{i18n.status("unknown")}</option>
            <option value="promoted">{i18n.status("promoted")}</option>
            <option value="active">{i18n.status("active")}</option>
            <option value="experimental">{i18n.status("experimental")}</option>
            <option value="deprecated">{i18n.status("deprecated")}</option>
            <option value="example">{i18n.status("example")}</option>
          </HTMLSelect>
        </label>
        {form.developmentStatus === "deprecated" ? (
          <>
            <label className="config-field config-field--wide">
              <span>{i18n.t("detail.deprecationReason")}</span>
              <textarea
                className="config-textarea"
                rows={3}
                required
                value={form.deprecationReason ?? ""}
                onChange={(event) => onChange({ deprecationReason: event.currentTarget.value })}
              />
            </label>
            <label className="config-field">
              <span>{i18n.t("detail.deprecationDeadline")}</span>
              <input
                className="config-input"
                required
                type="date"
                value={(form.deprecationDeadline ?? "").slice(0, 10)}
                onChange={(event) => onChange({
                  deprecationDeadline: event.currentTarget.value
                    ? `${event.currentTarget.value}T23:59:59.999Z`
                    : ""
                })}
              />
            </label>
            <label className="config-field">
              <span>{i18n.t("detail.deprecationReplacement")}</span>
              <input
                className="config-input"
                value={form.replacementObjectTypeId ?? ""}
                onChange={(event) => onChange({ replacementObjectTypeId: event.currentTarget.value })}
              />
            </label>
          </>
        ) : null}
        <label className="config-field">
          <span>{i18n.t("detail.visibility")}</span>
          <HTMLSelect
            fill
            value={form.displayVisibility}
            onChange={(event) => onChange({
              displayVisibility: event.currentTarget.value as ObjectTypeConfigForm["displayVisibility"]
            })}
          >
            <option value="">{i18n.status("unknown")}</option>
            <option value="prominent">{i18n.t("detail.visibilityProminent")}</option>
            <option value="normal">{i18n.t("detail.visibilityNormal")}</option>
            <option value="hidden">{i18n.t("detail.visibilityHidden")}</option>
          </HTMLSelect>
        </label>
        <label className="config-field">
          <span>{i18n.t("detail.primaryKey")}</span>
          <HTMLSelect fill value={form.primaryKey} onChange={(event) => onChange({ primaryKey: event.currentTarget.value })}>
            <option value="">{i18n.t("objectWizard.selectProperty")}</option>
            {properties.filter((property) => !property.derived).map((property) => (
              <option key={property.id} value={property.id}>{property.name} ({property.id})</option>
            ))}
          </HTMLSelect>
        </label>
        <label className="config-field">
          <span>{i18n.t("detail.displayField")}</span>
          <HTMLSelect fill value={form.displayField} onChange={(event) => onChange({ displayField: event.currentTarget.value })}>
            <option value="">{i18n.t("objectWizard.selectProperty")}</option>
            {properties.filter((property) => !property.derived).map((property) => (
              <option key={property.id} value={property.id}>{property.name} ({property.id})</option>
            ))}
          </HTMLSelect>
        </label>
        <label className="config-field">
          <span>{i18n.t("detail.keyPropertiesInput")}</span>
          <textarea className="config-textarea" rows={4} value={form.keyProperties} onChange={(event) => onChange({ keyProperties: event.currentTarget.value })} />
        </label>
        <label className="config-field">
          <span>{i18n.t("detail.lifecycleInput")}</span>
          <textarea className="config-textarea" rows={4} value={form.lifecycleStates} onChange={(event) => onChange({ lifecycleStates: event.currentTarget.value })} />
        </label>
        <label className="config-field">
          <span>{i18n.t("detail.mappedToolsInput")}</span>
          <textarea className="config-textarea" rows={4} value={form.mappedTools} onChange={(event) => onChange({ mappedTools: event.currentTarget.value })} />
        </label>
        <label className="config-field">
          <span>{i18n.t("detail.derivedSignalsInput")}</span>
          <textarea className="config-textarea" rows={4} value={form.derivedSignals} onChange={(event) => onChange({ derivedSignals: event.currentTarget.value })} />
        </label>
      </fieldset>
    </section>
  );
}
