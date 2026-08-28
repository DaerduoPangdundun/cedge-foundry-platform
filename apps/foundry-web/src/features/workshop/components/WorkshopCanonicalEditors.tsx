import {
  Button,
  Callout,
  Card,
  FormGroup,
  HTMLSelect,
  InputGroup,
  Menu,
  MenuItem,
  NumericInput,
  Switch,
  Tag,
  TextArea,
} from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../../i18n/context";
import type {
  WorkshopDraftPayload,
  WorkshopVariable,
  WorkshopVariableType,
} from "#shared/workshop";
import { workshopOperationalRoleLabel, workshopVariableTypeLabel } from "../workshopDisplayLabels";

export function VariablesEditor({ objectTypes, variables, selected, onAdd, onSelect, onChange, onRemove }: {
  objectTypes: ReadonlyArray<{ id: string; apiName?: string }>;
  variables: WorkshopVariable[];
  selected: WorkshopVariable | null;
  onAdd: (kind: WorkshopVariableType["kind"]) => void;
  onSelect: (id: string) => void;
  onChange: (variable: WorkshopVariable) => void;
  onRemove: (id: string) => void;
}) {
  const i18n = useI18n();
  const objectTypeIds = selected?.type.kind === "object_set" || selected?.type.kind === "object_set_filter"
    ? selected.type.objectTypeIds
    : [];

  function setObjectTypeIds(nextObjectTypeIds: string[]): void {
    if (!selected || (selected.type.kind !== "object_set" && selected.type.kind !== "object_set_filter")) return;
    const definition = selected.definition.kind === "ontology_object_set"
      ? { ...selected.definition, objectTypeIds: nextObjectTypeIds }
      : selected.definition.kind === "object_set_filter"
        ? { ...selected.definition, objectTypeIds: nextObjectTypeIds }
        : selected.definition;
    onChange({
      ...selected,
      type: { ...selected.type, objectTypeIds: nextObjectTypeIds },
      definition,
    });
  }

  return <div className="workshop-canonical__editor-grid">
    <Card className="workshop-canonical__list">
      <div className="workshop-canonical__section-heading">{i18n.t("workshop.variableDag")}</div>
      <HTMLSelect fill onChange={(event) => onAdd(event.target.value as WorkshopVariableType["kind"])} value="">
        <option value="" disabled>{i18n.t("workshop.addVariable")}</option>
        {(["string", "boolean", "numeric", "date", "timestamp", "object_set", "object_set_filter", "struct", "array", "time_series_set"] as const)
          .map((kind) => <option key={kind} value={kind}>{workshopVariableTypeLabel(kind, i18n)}</option>)}
      </HTMLSelect>
      <Menu>{variables.map((variable) => <MenuItem key={variable.id} active={selected?.id === variable.id} text={variable.name} label={workshopVariableTypeLabel(variable.type.kind, i18n)} onClick={() => onSelect(variable.id)} />)}</Menu>
    </Card>
    <Card>
      {selected ? <>
        <div className="workshop-canonical__section-heading">{i18n.t("workshop.variableContract")}</div>
        <FormGroup label={i18n.t("workshop.displayName")}><InputGroup value={selected.name} onChange={(event) => onChange({ ...selected, name: event.target.value })} /></FormGroup>
        <FormGroup label={i18n.t("workshop.externalId")}><InputGroup value={selected.settings?.externalId ?? ""} onChange={(event) => onChange({ ...selected, settings: { ...selected.settings, externalId: event.target.value || undefined } })} /></FormGroup>
        <FormGroup label={i18n.t("workshop.variableId")}><InputGroup disabled value={selected.id} /></FormGroup>
        {selected.type.kind === "object_set" || selected.type.kind === "object_set_filter" ? <>
          <FormGroup label={i18n.t("workshop.objectTypes")} helperText={i18n.t("workshop.directObjectTypeBindings")}>
            <HTMLSelect fill value="" onChange={(event) => {
              const objectTypeId = event.target.value;
              if (objectTypeId && !objectTypeIds.includes(objectTypeId)) setObjectTypeIds([...objectTypeIds, objectTypeId]);
            }}>
              <option value="">{i18n.t("workshop.addObjectType")}</option>
              {objectTypes.filter((objectType) => !objectTypeIds.includes(objectType.id)).map((objectType) => (
                <option key={objectType.id} value={objectType.id}>{objectType.apiName ?? objectType.id}</option>
              ))}
            </HTMLSelect>
            <div className="workshop-canonical__binding-tags">
              {objectTypeIds.map((objectTypeId) => <Tag key={objectTypeId} onRemove={() => setObjectTypeIds(objectTypeIds.filter((candidate) => candidate !== objectTypeId))}>{objectTypeId}</Tag>)}
            </div>
          </FormGroup>
          {selected.definition.kind === "ontology_object_set" ? <>
            <FormGroup label={i18n.t("workshop.savedObjectSetId")} helperText={i18n.t("workshop.savedObjectSetHelp")}>
              <InputGroup value={selected.definition.savedObjectSetId ?? ""} onChange={(event) => onChange({
                ...selected,
                definition: selected.definition.kind === "ontology_object_set"
                  ? { ...selected.definition, savedObjectSetId: event.target.value || undefined }
                  : selected.definition,
              })} />
            </FormGroup>
            <FormGroup label={i18n.t("workshop.baseVariable")}>
              <HTMLSelect fill value={selected.definition.baseVariableId ?? ""} onChange={(event) => onChange({
                ...selected,
                definition: selected.definition.kind === "ontology_object_set"
                  ? { ...selected.definition, baseVariableId: event.target.value || undefined }
                  : selected.definition,
              })}>
                <option value="">{i18n.t("workshop.none")}</option>
                {variables.filter((variable) => variable.id !== selected.id && variable.type.kind === "object_set").map((variable) => <option key={variable.id} value={variable.id}>{variable.name}</option>)}
              </HTMLSelect>
            </FormGroup>
          </> : null}
        </> : null}
        {selected.type.kind === "array" ? <FormGroup label={i18n.t("workshop.arrayElementType")}>
          <HTMLSelect fill value={selected.type.elementType} onChange={(event) => onChange({
            ...selected,
            type: {
              kind: "array",
              elementType: event.target.value as Extract<WorkshopVariableType, { kind: "array" }>["elementType"],
            },
          })}>
            {(["string", "boolean", "numeric", "date", "timestamp", "geo_point", "geo_shape"] as const)
              .map((kind) => <option key={kind} value={kind}>{workshopVariableTypeLabel(kind, i18n)}</option>)}
          </HTMLSelect>
        </FormGroup> : null}
        {selected.definition.kind === "static" || selected.definition.kind === "module_input" ? <>
          <FormGroup label={i18n.t("workshop.valueSource")}>
            <HTMLSelect fill value={selected.definition.kind} onChange={(event) => onChange({
              ...selected,
              definition: event.target.value === "module_input"
                ? { kind: "module_input", defaultValue: workshopVariableDefaultValue(selected) }
                : { kind: "static", value: workshopVariableDefaultValue(selected) },
            })}>
              <option value="static">{i18n.t("workshop.staticValue")}</option>
              <option value="module_input">{i18n.t("workshop.moduleInput")}</option>
            </HTMLSelect>
          </FormGroup>
          <FormGroup label={selected.definition.kind === "static" ? i18n.t("workshop.value") : i18n.t("workshop.defaultValue")}>
            <WorkshopCanonicalVariableValueEditor
              type={selected.type}
              value={workshopVariableDefaultValue(selected)}
              onChange={(value) => onChange({
                ...selected,
                definition: selected.definition.kind === "static"
                  ? { kind: "static", value }
                  : { kind: "module_input", defaultValue: value },
              })}
            />
          </FormGroup>
        </> : selected.definition.kind !== "ontology_object_set" && selected.definition.kind !== "object_set_filter" ? <Callout className="workshop-canonical__definition-callout" icon="data-lineage" title={`${i18n.t("workshop.definition")}: ${selected.definition.kind}`}>
          {selected.definition.kind === "widget_output"
            ? i18n.t("workshop.widgetOutputDefinitionHelp")
            : i18n.t("workshop.derivedDefinitionHelp")}
        </Callout> : null}
        <details className="workshop-canonical__variable-settings-disclosure">
          <summary className="workshop-canonical__variable-settings-summary">
            <span>{i18n.t("workshop.runtimeSettings")}</span>
          </summary>
          <div className="workshop-canonical__variable-settings-body">
            <Switch checked={selected.settings?.routing ?? false} label={i18n.t("workshop.exposeUrlRouting")} onChange={(event) => onChange({ ...selected, settings: { ...selected.settings, routing: event.currentTarget.checked } })} />
            <Switch checked={selected.settings?.stateSaving ?? false} label={i18n.t("workshop.saveApplicationState")} onChange={(event) => onChange({ ...selected, settings: { ...selected.settings, stateSaving: event.currentTarget.checked } })} />
            <Switch checked={selected.settings?.requiredForPublish ?? false} label={i18n.t("workshop.requiredForPublish")} onChange={(event) => onChange({ ...selected, settings: { ...selected.settings, requiredForPublish: event.currentTarget.checked } })} />
            <FormGroup label={i18n.t("workshop.recomputePolicy")}><HTMLSelect fill value={selected.settings?.recompute ?? "automatic"} onChange={(event) => onChange({
              ...selected,
              settings: { ...selected.settings, recompute: event.target.value as NonNullable<WorkshopVariable["settings"]>["recompute"] },
            })}>
              <option value="automatic">{i18n.t("workshop.automatic")}</option>
              <option value="module_load_and_event">{i18n.t("workshop.moduleLoadAndEvent")}</option>
              <option value="event_only">{i18n.t("workshop.eventOnly")}</option>
            </HTMLSelect></FormGroup>
            <FormGroup label={i18n.t("workshop.operationalRole")}><HTMLSelect fill value={selected.settings?.operationalRole ?? ""} onChange={(event) => onChange({
              ...selected,
              settings: { ...selected.settings, operationalRole: (event.target.value || undefined) as NonNullable<WorkshopVariable["settings"]>["operationalRole"] },
            })}>
              <option value="">{i18n.t("workshop.unspecified")}</option>
              {(["context", "event", "risk", "focus", "evidence", "decision"] as const).map((role) => <option key={role} value={role}>{workshopOperationalRoleLabel(role, i18n)}</option>)}
            </HTMLSelect></FormGroup>
          </div>
        </details>
        <Button intent="danger" icon="trash" text={i18n.t("workshop.removeVariable")} onClick={() => onRemove(selected.id)} />
      </> : <Callout icon="info-sign" role="status">{i18n.t("workshop.selectVariableHelp")}</Callout>}
    </Card>
  </div>;
}

function WorkshopCanonicalVariableValueEditor({ onChange, type, value }: {
  onChange: (value: unknown) => void;
  type: WorkshopVariableType;
  value: unknown;
}): JSX.Element {
  const i18n = useI18n();
  const [jsonValue, setJsonValue] = useState(() => formatCanonicalVariableEditorValue(value));

  useEffect(() => {
    setJsonValue(formatCanonicalVariableEditorValue(value));
  }, [value]);

  if (type.kind === "boolean") {
    return <Switch checked={value === true} label={value === true ? i18n.t("common.yes") : i18n.t("common.no")} onChange={(event) => onChange(event.currentTarget.checked)} />;
  }
  if (type.kind === "numeric") {
    return <NumericInput fill value={typeof value === "number" ? value : Number(value) || 0} onValueChange={(nextValue) => onChange(nextValue)} />;
  }
  if (type.kind === "string" || type.kind === "date" || type.kind === "timestamp") {
    return <InputGroup type={type.kind === "date" ? "date" : type.kind === "timestamp" ? "datetime-local" : "text"} value={typeof value === "string" ? value : ""} onChange={(event) => onChange(event.target.value)} />;
  }
  return <TextArea
    fill
    rows={6}
    value={jsonValue}
    onChange={(event) => setJsonValue(event.target.value)}
    onBlur={() => {
      try {
        onChange(JSON.parse(jsonValue));
      } catch {
        setJsonValue(formatCanonicalVariableEditorValue(value));
      }
    }}
  />;
}

function workshopVariableDefaultValue(variable: WorkshopVariable): unknown {
  if (variable.definition.kind === "static") return variable.definition.value;
  if (variable.definition.kind === "module_input") return variable.definition.defaultValue;
  return undefined;
}

function formatCanonicalVariableEditorValue(value: unknown): string {
  try {
    return JSON.stringify(value ?? null, null, 2);
  } catch {
    return "null";
  }
}

export function SettingsEditor({ module, onChange }: {
  module: WorkshopDraftPayload;
  onChange: (updater: (current: WorkshopDraftPayload) => WorkshopDraftPayload) => void;
}) {
  const i18n = useI18n();
  return <Card className="workshop-canonical__settings-card">
    <div className="workshop-canonical__section-heading">{i18n.t("workshop.moduleContract")}</div>
    <section className="workshop-canonical__settings-section">
      <FormGroup label={i18n.t("workshop.inspector.description")}>
        <TextArea
          autoResize
          className="workshop-canonical__description-field"
          fill
          placeholder={i18n.t("workshop.descriptionPlaceholder")}
          rows={6}
          value={module.description ?? ""}
          onChange={(event) => onChange((current) => ({ ...current, description: event.target.value }))}
        />
      </FormGroup>
    </section>
    <section className="workshop-canonical__settings-section">
      <div className="workshop-canonical__settings-subheading">{i18n.t("workshop.navigationAndState")}</div>
      <FormGroup label={i18n.t("workshop.defaultPage")}><HTMLSelect fill value={module.settings.defaultPageId} onChange={(event) => onChange((current) => ({ ...current, settings: { ...current.settings, defaultPageId: event.target.value } }))}>{module.layout.pages.map((page) => <option key={page.id} value={page.id}>{page.title}</option>)}</HTMLSelect></FormGroup>
      <Switch checked={module.settings.routing.enabled} label={i18n.t("workshop.enableUrlRouting")} onChange={(event) => onChange((current) => ({ ...current, settings: { ...current.settings, routing: { ...current.settings.routing, enabled: event.currentTarget.checked } } }))} />
      <Switch checked={module.settings.stateSaving.enabled} label={i18n.t("workshop.enableSavedApplicationStates")} onChange={(event) => onChange((current) => ({ ...current, settings: { ...current.settings, stateSaving: { ...current.settings.stateSaving, enabled: event.currentTarget.checked } } }))} />
    </section>
  </Card>;
}
