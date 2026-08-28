import { Button, HTMLSelect, Icon, Tag } from "@blueprintjs/core";
import type { PlatformAgentApplicationVariable } from "#shared/agents";
import { useI18n } from "../../../i18n/context";
import type {
  ApplicationVariableKind,
  RuntimeObjectTypeOption
} from "../model/types";

export function ApplicationVariablePanel({
  activeApplicationVariable,
  objectTypeOptions,
  objectTypePickerOpen,
  savingObjectSet,
  variable,
  onBindObjectType,
  onClose,
  onDelete,
  onObjectTypePickerToggle,
  onRefreshObjectTypes,
  onUpdateVariable
}: {
  activeApplicationVariable: ApplicationVariableKind | null;
  objectTypeOptions: RuntimeObjectTypeOption[];
  objectTypePickerOpen: boolean;
  savingObjectSet: boolean;
  variable: PlatformAgentApplicationVariable | null;
  onBindObjectType: (objectType: RuntimeObjectTypeOption) => void;
  onClose: () => void;
  onDelete: () => void;
  onObjectTypePickerToggle: () => void;
  onRefreshObjectTypes: () => void;
  onUpdateVariable: (patch: Partial<PlatformAgentApplicationVariable>) => void;
}) {
  const i18n = useI18n();
  if (activeApplicationVariable === null) return null;

  const isObjectSet = (variable?.kind ?? activeApplicationVariable) === "objectSet";
  const title = variable?.name ?? (isObjectSet ? i18n.t("agentStudio.runtimeCapabilitySet") : i18n.t("agentStudio.stringVariable"));
  const selectedObjectType = variable?.objectTypeId
    ? objectTypeOptions.find((objectType) => objectType.id === variable.objectTypeId)
    : undefined;

  function renderObjectTypeGroup(titleText: string, items: RuntimeObjectTypeOption[]) {
    return (
      <section className="agent-studio-editor__object-type-group" aria-label={titleText}>
        <strong>{titleText}</strong>
        {items.map((item) => (
          <button key={item.optionKey ?? item.id} onClick={() => onBindObjectType(item)} type="button">
            <span>
              <Icon icon={item.icon as never} />
            </span>
            <span>
              {item.label}
              <small>{item.apiName ?? item.id}</small>
              {item.objectResourceId || item.dataSources?.[0] ? (
                <small>{item.objectResourceId ?? item.dataSources?.[0]}</small>
              ) : null}
            </span>
            {typeof item.objectCount === "number"
              ? <small>{item.objectCount}</small>
              : typeof item.sampleCount === "number" ? <small>{item.sampleCount}</small> : null}
          </button>
        ))}
      </section>
    );
  }

  return (
    <section className="agent-studio-editor__variable-panel" aria-label={i18n.t("agentStudio.applicationVariable")}>
      <header>
        <span className={`agent-studio-editor__variable-kind ${isObjectSet ? "object" : "string"}`} aria-hidden="true">
          {isObjectSet ? <Icon icon="cube" /> : "\""}
        </span>
        <input
          aria-label={i18n.t("agentStudio.applicationVariableName")}
          onChange={(event) => onUpdateVariable({ name: event.currentTarget.value })}
          value={title}
        />
        <Button minimal small intent="danger" icon="trash" aria-label={i18n.t("agentStudio.deleteVariable")} onClick={onDelete} />
        <Button
          minimal
          small
          icon="cross"
          aria-label={i18n.t("agentStudio.closeVariable")}
          onClick={onClose}
        />
      </header>

      <div className="agent-studio-editor__variable-body">
        <label className="agent-studio-editor__variable-field">
          <span>{i18n.t("agentStudio.applicationVariableDescription")}</span>
          <small>{i18n.t("agentStudio.applicationVariableDescriptionHelp")}</small>
          <textarea
            onChange={(event) => onUpdateVariable({ description: event.currentTarget.value })}
            placeholder={i18n.t("agentStudio.applicationVariableDescriptionPlaceholder")}
            rows={3}
            value={variable?.description ?? ""}
          />
        </label>

        <label className="agent-studio-editor__variable-field">
          <span>{i18n.t("agentStudio.parameterAccessMode")}</span>
          <small>{i18n.t("agentStudio.parameterAccessModeHelp")}</small>
          <HTMLSelect
            fill
            onChange={(event) => onUpdateVariable({
              accessMode: event.currentTarget.value === "READ_WRITE" ? "READ_WRITE" : "READ_ONLY"
            })}
            value={variable?.accessMode === "READ_WRITE" ? "READ_WRITE" : "READ_ONLY"}
          >
            <option value="READ_ONLY">{i18n.t("agentStudio.readOnly")}</option>
            <option value="READ_WRITE">{i18n.t("agentStudio.readWrite")}</option>
          </HTMLSelect>
        </label>

        <div className="agent-studio-editor__variable-field agent-studio-editor__object-type-field">
          <span>{i18n.t("agentStudio.expectedObjectType")}</span>
          <small>{i18n.t("agentStudio.expectedObjectTypeHelp")}</small>
          <button
            className="agent-studio-editor__object-type-select"
            onClick={onObjectTypePickerToggle}
            type="button"
          >
            <strong>{selectedObjectType?.label ?? variable?.objectTypeId ?? i18n.t("agentStudio.chooseObjectType")}</strong>
            {selectedObjectType ? <Tag minimal>{i18n.t("agentStudio.experimental")}</Tag> : null}
            <Icon icon="caret-down" />
          </button>
          {isObjectSet && variable?.savedObjectSetId ? (
            <p className="agent-studio-editor__variable-note">
              {i18n.t("agentStudio.boundObjectSet", { id: variable.savedObjectSetId.slice(0, 8), count: variable.objectSetTotal ?? 0 })}
            </p>
          ) : null}
          {isObjectSet && savingObjectSet ? <p className="agent-studio-editor__variable-note">{i18n.t("agentStudio.savingBackendObjectSet")}</p> : null}
          {objectTypePickerOpen ? (
            <div className="agent-studio-editor__object-type-popover">
              <label className="agent-studio-editor__object-type-search">
                <Icon icon="search" />
                <input aria-label={i18n.t("agentStudio.searchObjectTypes")} placeholder={i18n.t("agentStudio.searchShort")} />
              </label>
              <div className="agent-studio-editor__object-type-filters">
                <button type="button">{i18n.t("agentStudio.runtimeOntology")} <Icon icon="caret-down" size={10} /></button>
                <button onClick={onRefreshObjectTypes} type="button"><Icon icon="refresh" size={12} /></button>
                <button type="button">{i18n.t("agentStudio.statusFilter")} <Icon icon="caret-down" size={10} /></button>
              </div>
              {objectTypeOptions.length
                ? renderObjectTypeGroup(i18n.t("agentStudio.runtimeObjectTypes"), objectTypeOptions)
                : (
                  <p className="agent-studio-editor__variable-note">
                    {i18n.t("agentStudio.noRuntimeObjectTypes")}
                  </p>
                )}
            </div>
          ) : null}
        </div>

        {isObjectSet ? (
          <>
            <div className="agent-studio-editor__toggle-row">
              <strong>{i18n.t("agentStudio.llmCanSeeObjectSetRid")}</strong>
              <label>
                <input
                  checked={variable?.llmVisible ?? false}
                  onChange={(event) => onUpdateVariable({ llmVisible: event.currentTarget.checked })}
                  type="checkbox"
                />
                <span />
              </label>
            </div>
            <p className="agent-studio-editor__variable-note">
              {i18n.t("agentStudio.objectSetRidVisibilityHelp")}
            </p>
            <div className="agent-studio-editor__object-access-card">
              <div className="agent-studio-editor__object-access-title">
                <span aria-hidden="true"><Icon icon="key" size={12} /></span>
                <strong>{i18n.t("agentStudio.giveLlmObjectAccess")}</strong>
              </div>
              <p>{i18n.t("agentStudio.objectAccessDescription")}</p>
              <Button
                className="agent-studio-editor__object-access-button"
                fill
                small
                icon="plus"
                text={i18n.t("agentStudio.addOntologyContext")}
              />
            </div>
          </>
        ) : null}

        {!isObjectSet ? (
          <>
            <label className="agent-studio-editor__variable-field">
              <span>{i18n.t("agentStudio.defaultValue")}</span>
              <small>{i18n.t("agentStudio.defaultValueHelp")}</small>
              <input
                aria-label={i18n.t("agentStudio.defaultStringValue")}
                onChange={(event) => onUpdateVariable({ defaultValue: event.currentTarget.value })}
                value={typeof variable?.defaultValue === "string" ? variable.defaultValue : ""}
              />
            </label>
            <div className="agent-studio-editor__toggle-row">
              <strong>{i18n.t("agentStudio.llmCanSeeStringValue")}</strong>
              <label>
                <input
                  checked={variable?.llmVisible ?? true}
                  onChange={(event) => onUpdateVariable({ llmVisible: event.currentTarget.checked })}
                  type="checkbox"
                />
                <span />
              </label>
            </div>
            <p className="agent-studio-editor__variable-note">
              {i18n.t("agentStudio.stringValueVisibilityHelp")}
            </p>
          </>
        ) : null}
      </div>
    </section>
  );
}
