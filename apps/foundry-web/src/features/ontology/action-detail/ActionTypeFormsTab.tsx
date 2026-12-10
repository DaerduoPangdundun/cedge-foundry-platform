import {
  Button,
  ButtonGroup,
  Callout,
  Checkbox,
  Classes,
  FormGroup,
  HTMLSelect,
  HTMLTable,
  Icon,
  InputGroup,
  Switch,
  Tag,
  TextArea
} from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type { ActionFormSectionDefinition } from "#shared/actions";
import { EmptyState } from "../../../components/common";
import { LocalizedDialog } from "../../../components/LocalizedDialog";
import type { I18nApi } from "../../../i18n";
import { useI18n } from "../../../i18n/context";
import { resolvedActionFormSections } from "../../../shared/action-form-sections";
import type { ActionParameter, ActionType, ObjectType, OntologyInterface, ValueType } from "../../../shared/types";
import {
  actionStructParameterFields,
  actionStructValueTypeOptions,
  actionTypeParameterRevisionPayload,
  moveActionTypeParameterRevisionPayload,
  orderedActionTypeParameters
} from "./ActionTypeParameterModel";
import { ActionTypeParameterDropdownEditor } from "./ActionTypeParameterDropdownEditor";
import { ActionTypeParameterOverridesEditor } from "./ActionTypeParameterOverridesEditor";
import { ActionTypeFormSectionsEditor } from "./ActionTypeFormSectionsEditor";
import {
  actionTypeFormSectionsRevisionPayload,
  actionTypeParametersRevisionPayload,
  actionTypeRevertConfigurationRevisionPayload
} from "./ActionTypeRevisionModel";

type PreviewMode = "form" | "table";
type DefaultValueKind = "none" | NonNullable<ActionParameter["defaultValue"]>["kind"];
type MapGeographicBinding = "none" | "geopoint" | "geojson" | "latitude" | "longitude";

export function ActionTypeFormsTab({
  actionType,
  canEdit = true,
  displayName,
  interfaces,
  objectTypes,
  valueTypes,
  parameters,
  onCreateActionTypeDraft
}: {
  actionType: ActionType;
  canEdit?: boolean;
  displayName: string;
  interfaces: OntologyInterface[];
  objectTypes: ObjectType[];
  valueTypes: ValueType[];
  parameters: ActionParameter[];
  onCreateActionTypeDraft: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const i18n = useI18n();
  const orderedParameters = useMemo(
    () => orderedActionTypeParameters(actionType, parameters),
    [actionType, parameters]
  );
  const [selectedParameterId, setSelectedParameterId] = useState(orderedParameters[0]?.id ?? "");
  const [previewMode, setPreviewMode] = useState<PreviewMode>(actionType.form?.layout ?? "form");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>();
  const [label, setLabel] = useState("");
  const [description, setDescription] = useState("");
  const [type, setType] = useState<NonNullable<ActionParameter["type"]>>("string");
  const [required, setRequired] = useState(false);
  const [inputMode, setInputMode] = useState<NonNullable<ActionParameter["inputMode"]>>("user_input");
  const [visibility, setVisibility] = useState<NonNullable<ActionParameter["visibility"]>>("visible");
  const [enumValues, setEnumValues] = useState("");
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [mediaSourceRid, setMediaSourceRid] = useState("");
  const [objectTypeId, setObjectTypeId] = useState("");
  const [interfaceId, setInterfaceId] = useState("");
  const [allowedObjectTypeIds, setAllowedObjectTypeIds] = useState<string[]>([]);
  const [structTypeId, setStructTypeId] = useState("");
  const [mapGeographicBinding, setMapGeographicBinding] = useState<MapGeographicBinding>("none");
  const [dropdown, setDropdown] = useState<ActionParameter["dropdown"]>();
  const [defaultValueKind, setDefaultValueKind] = useState<DefaultValueKind>("none");
  const [defaultValue, setDefaultValue] = useState("");
  const [defaultObjectParameterId, setDefaultObjectParameterId] = useState("");
  const [defaultPropertyId, setDefaultPropertyId] = useState("");
  const [overrides, setOverrides] = useState<NonNullable<ActionParameter["overrides"]>>([]);
  const [saving, setSaving] = useState(false);
  const [revertSaving, setRevertSaving] = useState(false);
  const [sectionsSaving, setSectionsSaving] = useState(false);
  const [layoutSaving, setLayoutSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revertError, setRevertError] = useState<string | null>(null);
  const [layoutError, setLayoutError] = useState<string | null>(null);
  const revertEnabled = actionType.revertButtonAfterSubmission === true;
  const revertCapable = actionType.executor?.revertSupported === true;

  useEffect(() => {
    setSelectedParameterId((current) => (
      orderedParameters.some((parameter) => parameter.id === current) ? current : orderedParameters[0]?.id ?? ""
    ));
  }, [orderedParameters]);

  useEffect(() => {
    setPreviewMode(actionType.form?.layout ?? "form");
  }, [actionType.id, actionType.form?.layout]);

  const selectedParameter = orderedParameters.find((parameter) => parameter.id === selectedParameterId);
  const selectedParameterIndex = orderedParameters.findIndex((parameter) => parameter.id === selectedParameterId);
  const selectedInterface = interfaces.find((ontologyInterface) => ontologyInterface.id === interfaceId);
  const interfaceImplementationIds = selectedInterface?.implementedBy ?? [];
  const defaultSourceParameter = orderedParameters.find((parameter) => parameter.id === defaultObjectParameterId);
  const defaultSourceObjectType = objectTypes.find((objectType) =>
    objectType.id === defaultSourceParameter?.objectType
  );
  const defaultSourceProperties = defaultSourceObjectType?.properties ?? [];
  const visibleParameters = useMemo(
    () => orderedParameters.filter((parameter) => parameter.visibility !== "hidden"),
    [orderedParameters]
  );
  const previewSections = useMemo(
    () => resolvedActionFormSections(actionType, {}),
    [actionType]
  );
  const structValueTypeOptions = useMemo(
    () => actionStructValueTypeOptions(valueTypes),
    [valueTypes]
  );
  const eligibleOverrideParameters = useMemo(() => {
    if (!editingId) return orderedParameters;
    const index = orderedParameters.findIndex((parameter) => parameter.id === editingId);
    return index < 0 ? orderedParameters : orderedParameters.slice(0, index);
  }, [editingId, orderedParameters]);

  function openEditor(parameter?: ActionParameter) {
    setEditingId(parameter?.id);
    setLabel(parameter?.label ?? "");
    setDescription(parameter?.description ?? "");
    setType(parameter?.type ?? "string");
    setRequired(parameter?.required ?? false);
    setInputMode(parameter?.inputMode ?? (parameter?.enumValues?.length ? "multiple_choice" : "user_input"));
    setVisibility(parameter?.visibility ?? "visible");
    setEnumValues(parameter?.enumValues?.join(", ") ?? "");
    setAllowMultiple(parameter?.allowMultiple === true);
    setMediaSourceRid(parameter?.mediaSourceRid ?? "");
    setObjectTypeId(parameter?.objectType ?? "");
    setInterfaceId(parameter?.interfaceId ?? "");
    setAllowedObjectTypeIds(parameter?.allowedObjectTypeIds ?? []);
    setStructTypeId(parameter?.structTypeId ?? "");
    setMapGeographicBinding(actionParameterMapGeographicBinding(parameter));
    setDropdown(parameter?.dropdown);
    setDefaultValueKind(parameter?.defaultValue?.kind ?? "none");
    setDefaultValue(parameter?.defaultValue?.kind === "static" ? String(parameter.defaultValue.value ?? "") : "");
    setDefaultObjectParameterId(parameter?.defaultValue?.objectParameterId ?? "");
    setDefaultPropertyId(parameter?.defaultValue?.propertyId ?? "");
    setOverrides(parameter?.overrides ?? []);
    setError(null);
    setDialogOpen(true);
  }

  async function saveParameter() {
    if (!label.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const structSchema = type === "struct"
        ? actionStructParameterFields(valueTypes, structTypeId)
        : { fields: [], blockers: [] };
      if (structSchema.blockers.length) {
        throw new Error(structSchema.blockers.join(" "));
      }
      await onCreateActionTypeDraft(actionTypeParameterRevisionPayload(actionType, {
        id: editingId,
        label,
        description,
        type,
        required,
        inputMode,
        visibility,
        enumValues: enumValues.split(","),
        allowMultiple,
        mediaSourceRid,
        objectType: objectTypeId,
        interfaceId,
        allowedObjectTypeIds,
        structTypeId,
        structFields: structSchema.fields,
        typeClasses: actionParameterTypeClasses(
          orderedParameters.find((parameter) => parameter.id === editingId),
          mapGeographicBinding
        ),
        dropdown,
        overrides,
        defaultValueDefinition: parameterDefaultValueDefinition(
          defaultValueKind,
          defaultValue,
          defaultObjectParameterId,
          defaultPropertyId,
          i18n.t("actionDetail.forms.defaultObjectPropertyRequired")
        )
      }, previewMode));
      setDialogOpen(false);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function saveRevertConfiguration(enabled: boolean) {
    setRevertSaving(true);
    setRevertError(null);
    try {
      await onCreateActionTypeDraft(actionTypeRevertConfigurationRevisionPayload(actionType, enabled));
    } catch (saveError) {
      setRevertError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setRevertSaving(false);
    }
  }

  async function savePreviewLayout() {
    if (previewMode === (actionType.form?.layout ?? "form")) return;
    setLayoutSaving(true);
    setLayoutError(null);
    try {
      await onCreateActionTypeDraft(actionTypeParametersRevisionPayload(actionType, orderedParameters, previewMode));
    } catch (saveError) {
      setLayoutError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setLayoutSaving(false);
    }
  }

  async function moveSelectedParameter(direction: "up" | "down") {
    if (!selectedParameter) return;
    setSaving(true);
    setError(null);
    try {
      await onCreateActionTypeDraft(moveActionTypeParameterRevisionPayload(
        actionType,
        selectedParameter.id,
        direction
      ));
    } catch (moveError) {
      setError(moveError instanceof Error ? moveError.message : String(moveError));
    } finally {
      setSaving(false);
    }
  }

  const busy = saving || revertSaving || sectionsSaving || layoutSaving;

  return (
    <>
      <div className="detail-body action-type-builder-body action-type-forms-body">
        <section className="datasource-config-card action-type-builder-list">
          <header>
            <span>
              <Icon icon="properties" />
              <strong>{i18n.t("actionDetail.forms.title")}</strong>
              <Tag minimal>{i18n.number(parameters.length)}</Tag>
            </span>
            {canEdit ? <Button disabled={busy} icon="add" minimal small text={i18n.t("actionDetail.addNewParameter")} onClick={() => openEditor()} /> : null}
          </header>
          <Callout className="action-type-builder-callout" icon="info-sign">
            {i18n.t("actionDetail.forms.description")}
          </Callout>
          <ActionTypeFormSectionsEditor
            canEdit={canEdit}
            parameters={orderedParameters}
            saving={sectionsSaving}
            sections={actionType.form?.sections ?? []}
            onSave={async (sections: ActionFormSectionDefinition[]) => {
              setSectionsSaving(true);
              setError(null);
              try {
                await onCreateActionTypeDraft(actionTypeFormSectionsRevisionPayload(actionType, sections));
              } catch (saveError) {
                setError(saveError instanceof Error ? saveError.message : String(saveError));
                throw saveError;
              } finally {
                setSectionsSaving(false);
              }
            }}
          />
          <div className="action-type-builder-list__items">
            {orderedParameters.map((parameter) => (
              <Button
                alignText="left"
                className={parameter.id === selectedParameterId
                  ? "action-type-builder-row is-selected"
                  : "action-type-builder-row"}
                fill
                key={parameter.id}
                minimal
                disabled={busy}
                onClick={() => setSelectedParameterId(parameter.id)}
              >
                <span className="action-type-builder-row__icon">
                  <Icon icon={parameter.type === "array" ? "add-column-right" : "citation"} />
                </span>
                <span className="action-type-builder-row__copy">
                  <strong>{parameter.label ?? parameter.id}</strong>
                  <small>{parameter.id}</small>
                </span>
                {parameter.visibility === "hidden" ? (
                  <Tag minimal>{i18n.t("actionDetail.forms.hidden")}</Tag>
                ) : null}
                <Tag minimal>
                  {parameter.inputMode
                    ? i18n.t(parameter.inputMode === "user_input"
                      ? "actionDetail.forms.inputMode.userInput"
                      : parameter.inputMode === "multiple_choice"
                        ? "actionDetail.forms.inputMode.multipleChoice"
                        : "actionDetail.forms.inputMode.readOnly")
                    : parameter.type
                      ? parameterTypeLabel(parameter.type, i18n)
                      : parameter.objectType ?? i18n.t("actionDetail.ontologyContext")}
                </Tag>
              </Button>
            ))}
            {!parameters.length ? (
              <EmptyState
                title={i18n.t("actionDetail.noParameters")}
                description={i18n.t("actionDetail.noParametersDescription")}
              />
            ) : null}
          </div>
          <div className="action-type-revert-configuration">
            <div>
              <strong>{i18n.t("actionDetail.forms.allowRevert")}</strong>
              <small>{i18n.t("actionDetail.forms.allowRevertDescription")}</small>
            </div>
            <Switch
              aria-label={i18n.t("actionDetail.forms.allowRevert")}
              checked={revertEnabled}
              disabled={!canEdit || busy || revertSaving || (!revertCapable && !revertEnabled)}
              onChange={(event) => void saveRevertConfiguration(event.currentTarget.checked)}
            />
          </div>
          <Callout
            className="action-type-revert-callout"
            icon="history"
            intent={revertCapable ? "primary" : "warning"}
          >
            {revertCapable
              ? i18n.t("actionDetail.forms.revertRuntimeCheck")
              : i18n.t("actionDetail.forms.revertExecutorRequired")}
          </Callout>
          {revertError ? <Callout intent="danger">{revertError}</Callout> : null}
        </section>

        <aside className="datasource-config-card action-type-form-preview-card">
          <header>
            <span>
              <Icon icon="eye-open" />
              <strong>{i18n.t("actionDetail.preview")}</strong>
            </span>
            <span>
              {canEdit && selectedParameter ? (
                <>
                  <Button
                    aria-label={i18n.t("actionDetail.forms.moveParameterUp")}
                    disabled={busy || selectedParameterIndex <= 0}
                    icon="arrow-up"
                    minimal
                    small
                    title={i18n.t("actionDetail.forms.moveParameterUp")}
                    onClick={() => void moveSelectedParameter("up")}
                  />
                  <Button
                    aria-label={i18n.t("actionDetail.forms.moveParameterDown")}
                    disabled={busy || selectedParameterIndex < 0 || selectedParameterIndex >= orderedParameters.length - 1}
                    icon="arrow-down"
                    minimal
                    small
                    title={i18n.t("actionDetail.forms.moveParameterDown")}
                    onClick={() => void moveSelectedParameter("down")}
                  />
                  <Button disabled={busy} icon="edit" minimal small onClick={() => openEditor(selectedParameter)} />
                </>
              ) : null}
              <ButtonGroup aria-label={i18n.t("actionDetail.previewMode")} minimal>
                <Button active={previewMode === "form"} disabled={busy} small text={i18n.t("actionDetail.previewForm")} onClick={() => setPreviewMode("form")} />
                <Button active={previewMode === "table"} disabled={busy} small text={i18n.t("actionDetail.previewTable")} onClick={() => setPreviewMode("table")} />
              </ButtonGroup>
              {canEdit && previewMode !== (actionType.form?.layout ?? "form") ? (
                <Button
                  disabled={busy || layoutSaving}
                  icon="floppy-disk"
                  intent="primary"
                  loading={layoutSaving}
                  minimal
                  small
                  onClick={() => void savePreviewLayout()}
                />
              ) : null}
            </span>
          </header>
          {layoutError ? <Callout intent="danger">{layoutError}</Callout> : null}
          <div className="action-type-form-preview-card__body">
            <div className="action-type-form-preview-card__title">
              <strong>{displayName}</strong>
              <small>{i18n.t("actionDetail.forms.previewHelp")}</small>
            </div>
            {previewMode === "form" ? (
              <form className="action-type-official-form-preview">
                {previewSections.map((section) => (
                  <section className={`action-type-form-preview-section columns-${section.columns}`} key={section.id}>
                    {section.title ? (
                      <header>
                        <strong>{section.title}</strong>
                        {section.description ? <small>{section.description}</small> : null}
                        {section.collapsible ? (
                          <Tag minimal>
                            {i18n.t(section.initiallyCollapsed
                              ? "actionDetail.forms.sections.initiallyCollapsed"
                              : "actionDetail.forms.sections.collapsible")}
                          </Tag>
                        ) : null}
                      </header>
                    ) : null}
                    <div className="action-type-form-preview-section__columns">
                      {[1, ...(section.columns === 2 ? [2] : [])].map((column) => (
                        <div key={column}>
                          {section.parameters
                            .filter((parameter) => section.secondColumnParameterIds.includes(parameter.id) === (column === 2))
                            .slice(0, 8)
                            .map((parameter) => (
                              <FormGroup
                                key={parameter.id}
                                label={`${parameter.label ?? parameter.id}${parameter.required ? " *" : ""}`}
                                labelFor={`action-form-preview-${parameter.id}`}
                                helperText={parameter.description}
                              >
                                <ParameterPreview parameter={parameter} />
                              </FormGroup>
                            ))}
                        </div>
                      ))}
                    </div>
                  </section>
                ))}
                <footer>
                  <Button disabled text={i18n.t("common.cancel")} />
                  <Button disabled intent="primary" text={i18n.t("actionDetail.submit")} />
                </footer>
              </form>
            ) : (
              <HTMLTable compact className="action-type-official-table-preview">
                <thead>
                  <tr>
                    {visibleParameters.slice(0, 5).map((parameter) => (
                      <th key={parameter.id}>{parameter.label ?? parameter.id}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    {visibleParameters.slice(0, 5).map((parameter) => (
                      <td key={parameter.id}>{staticDefault(parameter) || i18n.t("common.notAvailable")}</td>
                    ))}
                  </tr>
                </tbody>
              </HTMLTable>
            )}
          </div>
        </aside>
      </div>

      <LocalizedDialog
        className="action-parameter-editor-dialog"
        isOpen={canEdit && dialogOpen}
        title={i18n.t(editingId ? "actionDetail.forms.editParameter" : "actionDetail.forms.addParameter")}
        onClose={() => !saving && setDialogOpen(false)}
      >
        <div className={Classes.DIALOG_BODY}>
          {editingId ? (
            <FormGroup label={i18n.t("detail.apiName")} labelFor="action-parameter-id">
              <InputGroup id="action-parameter-id" disabled value={editingId} />
            </FormGroup>
          ) : null}
          <FormGroup label={i18n.t("table.name")} labelFor="action-parameter-label">
            <InputGroup disabled={saving} id="action-parameter-label" value={label} onChange={(event) => setLabel(event.currentTarget.value)} />
          </FormGroup>
          <FormGroup label={i18n.t("detail.description")} labelFor="action-parameter-description">
            <TextArea disabled={saving} id="action-parameter-description" fill value={description} onChange={(event) => setDescription(event.currentTarget.value)} />
          </FormGroup>
          <FormGroup label={i18n.t("table.kind")} labelFor="action-parameter-type">
            <HTMLSelect
              disabled={saving}
              fill
              id="action-parameter-type"
              value={type}
              onChange={(event) => {
                const nextType = event.currentTarget.value as NonNullable<ActionParameter["type"]>;
                setType(nextType);
                if (nextType !== "object_ref") setObjectTypeId("");
                if (nextType !== "interface_ref" && nextType !== "object_type") {
                  setInterfaceId("");
                  setAllowedObjectTypeIds([]);
                }
                if (nextType !== "struct") setStructTypeId("");
                if (!mapGeographicBindingsForType(nextType).includes(mapGeographicBinding)) {
                  setMapGeographicBinding("none");
                }
                if (nextType === "attachment" || nextType === "media_reference") {
                  setInputMode("user_input");
                  setDefaultValueKind("none");
                }
              }}
            >
              {["string", "number", "boolean", "enum", "attachment", "media_reference", "object_ref", "interface_ref", "object_type", "struct", "array"].map((value) =>
                <option key={value} value={value}>{parameterTypeLabel(value, i18n)}</option>
              )}
            </HTMLSelect>
          </FormGroup>
          {type === "attachment" ? (
            <Checkbox
              disabled={saving}
              checked={allowMultiple}
              label={i18n.t("actionDetail.forms.allowMultipleAttachments")}
              onChange={(event) => setAllowMultiple(event.currentTarget.checked)}
            />
          ) : null}
          {type === "media_reference" ? (
            <FormGroup
              label={i18n.t("actionDetail.forms.mediaSetRid")}
              labelFor="action-parameter-media-source"
              helperText={i18n.t("actionDetail.forms.mediaSetRidHelp")}
            >
              <InputGroup
                disabled={saving}
                id="action-parameter-media-source"
                value={mediaSourceRid}
                onChange={(event) => setMediaSourceRid(event.currentTarget.value)}
              />
            </FormGroup>
          ) : null}
          {type === "object_ref" ? (
            <FormGroup label={i18n.t("actionDetail.forms.objectType")} labelFor="action-parameter-object-type">
              <HTMLSelect
                disabled={saving}
                fill
                id="action-parameter-object-type"
                value={objectTypeId}
                onChange={(event) => {
                  setObjectTypeId(event.currentTarget.value);
                  if (dropdown) setDropdown({ ...dropdown, objectTypeId: event.currentTarget.value, filters: [] });
                }}
              >
                <option value="">{i18n.t("actionDetail.forms.selectObjectType")}</option>
                {objectTypes.map((objectType) => (
                  <option key={objectType.id} value={objectType.id}>{objectType.name ?? objectType.id}</option>
                ))}
              </HTMLSelect>
            </FormGroup>
          ) : null}
          {type === "interface_ref" || type === "object_type" ? (
            <FormGroup
              label={i18n.t("actionTypeWizard.interfaceLabel")}
              labelFor="action-parameter-interface"
              helperText={i18n.t("actionTypeWizard.selectInterface")}
            >
              <HTMLSelect
                disabled={saving}
                fill
                id="action-parameter-interface"
                value={interfaceId}
                onChange={(event) => {
                  const nextInterfaceId = event.currentTarget.value;
                  const nextInterface = interfaces.find((candidate) => candidate.id === nextInterfaceId);
                  setInterfaceId(nextInterfaceId);
                  setAllowedObjectTypeIds(nextInterface?.implementedBy ?? []);
                }}
              >
                <option value="">{i18n.t("actionTypeWizard.selectInterface")}</option>
                {interfaces.map((ontologyInterface) => (
                  <option key={ontologyInterface.id} value={ontologyInterface.id}>
                    {ontologyInterface.name ?? ontologyInterface.id}
                  </option>
                ))}
                {interfaceId && !interfaces.some((ontologyInterface) => ontologyInterface.id === interfaceId) ? (
                  <option value={interfaceId}>{interfaceId}</option>
                ) : null}
              </HTMLSelect>
              {interfaceId && interfaceImplementationIds.length ? (
                <div className="action-type-interface-implementations">
                  {interfaceImplementationIds.map((objectTypeId) => (
                    <Checkbox
                      key={objectTypeId}
                      disabled={saving}
                      checked={allowedObjectTypeIds.includes(objectTypeId)}
                      label={objectTypes.find((objectType) => objectType.id === objectTypeId)?.name ?? objectTypeId}
                      onChange={(event) => setAllowedObjectTypeIds((current) => event.currentTarget.checked
                        ? [...new Set([...current, objectTypeId])]
                        : current.filter((candidate) => candidate !== objectTypeId)
                      )}
                    />
                  ))}
                </div>
              ) : null}
            </FormGroup>
          ) : null}
          {type === "struct" ? (
            <FormGroup
              label={i18n.t("actionDetail.forms.structValueType")}
              labelFor="action-parameter-struct-type"
              helperText={i18n.t("actionDetail.forms.structValueTypeHelp")}
            >
              <HTMLSelect
                disabled={saving}
                fill
                id="action-parameter-struct-type"
                value={structTypeId}
                onChange={(event) => setStructTypeId(event.currentTarget.value)}
              >
                <option value="">{i18n.t("actionDetail.forms.selectStructValueType")}</option>
                {structValueTypeOptions.map((valueType) => (
                    <option key={valueType.id} value={valueType.id}>
                      {valueType.name
                        ?? (typeof valueType.label === "string"
                          ? valueType.label
                          : valueType.label?.default)
                        ?? valueType.id}
                    </option>
                  ))}
                {structTypeId && !structValueTypeOptions.some((valueType) => valueType.id === structTypeId) ? (
                  <option value={structTypeId}>{structTypeId}</option>
                ) : null}
              </HTMLSelect>
              {structTypeId ? (
                <div className="action-parameter-struct-fields">
                  {actionStructParameterFields(valueTypes, structTypeId).fields.map((field) => (
                    <Tag key={field.id} minimal>
                      {field.label}: {field.type}
                    </Tag>
                  ))}
                </div>
              ) : null}
            </FormGroup>
          ) : null}
          {(type === "string" || type === "number") ? (
            <FormGroup
              label={i18n.t("actionDetail.forms.mapGeographicBinding")}
              labelFor="action-parameter-map-geographic-binding"
              helperText={i18n.t("actionDetail.forms.mapGeographicBindingHelp")}
            >
              <HTMLSelect
                disabled={saving}
                fill
                id="action-parameter-map-geographic-binding"
                value={mapGeographicBinding}
                onChange={(event) => setMapGeographicBinding(
                  event.currentTarget.value as MapGeographicBinding
                )}
              >
                <option value="none">{i18n.t("common.none")}</option>
                {mapGeographicBindingsForType(type).map((binding) => (
                  <option key={binding} value={binding}>
                    {mapGeographicBindingLabel(binding, i18n)}
                  </option>
                ))}
              </HTMLSelect>
            </FormGroup>
          ) : null}
          <FormGroup label={i18n.t("actionDetail.forms.inputConstraint")} labelFor="action-parameter-input-mode">
            <HTMLSelect disabled={saving} fill id="action-parameter-input-mode" value={inputMode} onChange={(event) => setInputMode(event.currentTarget.value as NonNullable<ActionParameter["inputMode"]>)}>
              <option value="user_input">{i18n.t("actionDetail.forms.inputMode.userInput")}</option>
              {type !== "attachment" && type !== "media_reference"
                ? <option value="multiple_choice">{i18n.t("actionDetail.forms.inputMode.multipleChoice")}</option>
                : null}
              <option value="read_only">{i18n.t("actionDetail.forms.inputMode.readOnly")}</option>
            </HTMLSelect>
          </FormGroup>
          {inputMode === "multiple_choice" ? (
            <FormGroup
              label={i18n.t("actionDetail.forms.choices")}
              labelFor="action-parameter-enum-values"
              helperText={i18n.t("actionDetail.forms.commaSeparatedValues")}
            >
              <InputGroup disabled={saving} id="action-parameter-enum-values" value={enumValues} onChange={(event) => setEnumValues(event.currentTarget.value)} />
            </FormGroup>
          ) : null}
          {(inputMode === "multiple_choice" || type === "object_ref" || type === "interface_ref") ? (
            <ActionTypeParameterDropdownEditor
              dropdown={dropdown}
              objectTypeId={objectTypeId}
              objectTypes={objectTypes}
              parameterId={editingId}
              parameters={orderedParameters}
              parameterType={type}
              disabled={saving}
              onChange={setDropdown}
              onObjectTypeChange={setObjectTypeId}
            />
          ) : null}
          {type !== "attachment" && type !== "media_reference" ? (
          <FormGroup label={i18n.t("actionDetail.forms.defaultValueSource")} labelFor="action-parameter-default-kind">
            <HTMLSelect
              disabled={saving}
              fill
              id="action-parameter-default-kind"
              value={defaultValueKind}
              onChange={(event) => setDefaultValueKind(event.currentTarget.value as DefaultValueKind)}
            >
              <option value="none">{i18n.t("actionDetail.forms.default.none")}</option>
              <option value="static">{i18n.t("actionDetail.forms.default.static")}</option>
              {type === "object_ref" ? <option value="current_object">{i18n.t("actionDetail.forms.default.currentObject")}</option> : null}
              <option value="current_user">{i18n.t("actionDetail.forms.default.currentUser")}</option>
              <option value="current_time">{i18n.t("actionDetail.forms.default.currentTime")}</option>
              <option value="object_property">{i18n.t("actionDetail.forms.default.objectProperty")}</option>
            </HTMLSelect>
          </FormGroup>
          ) : null}
          {defaultValueKind === "static" ? (
            <FormGroup label={i18n.t("actionDetail.forms.staticDefault")} labelFor="action-parameter-default">
              <InputGroup disabled={saving} id="action-parameter-default" value={defaultValue} onChange={(event) => setDefaultValue(event.currentTarget.value)} />
            </FormGroup>
          ) : null}
          {defaultValueKind === "object_property" ? (
            <>
              <FormGroup label={i18n.t("actionDetail.forms.objectParameter")} labelFor="action-parameter-default-object">
                <HTMLSelect
                  disabled={saving}
                  fill
                  id="action-parameter-default-object"
                  value={defaultObjectParameterId}
                  onChange={(event) => {
                    setDefaultObjectParameterId(event.currentTarget.value);
                    setDefaultPropertyId("");
                  }}
                >
                  <option value="">{i18n.t("actionDetail.forms.selectObjectParameter")}</option>
                  {orderedParameters
                    .filter((parameter) => parameter.type === "object_ref" && parameter.id !== editingId)
                    .map((parameter) => <option key={parameter.id} value={parameter.id}>{parameter.label ?? parameter.id}</option>)}
                </HTMLSelect>
              </FormGroup>
              <FormGroup
                label={i18n.t("actionDetail.forms.property")}
                labelFor="action-parameter-default-property"
                helperText={defaultObjectParameterId && !defaultSourceObjectType
                  ? i18n.t("actionDetail.forms.objectParameterTypeRequired")
                  : undefined}
              >
                <HTMLSelect
                  disabled={saving || !defaultSourceObjectType}
                  fill
                  id="action-parameter-default-property"
                  value={defaultPropertyId}
                  onChange={(event) => setDefaultPropertyId(event.currentTarget.value)}
                >
                  <option value="">{i18n.t("actionDetail.forms.selectProperty")}</option>
                  {defaultSourceProperties.map((property) => (
                    <option key={property.id} value={property.id}>{property.name ?? property.id}</option>
                  ))}
                </HTMLSelect>
              </FormGroup>
            </>
          ) : null}
          <FormGroup label={i18n.t("actionDetail.forms.display")} labelFor="action-parameter-visibility">
            <HTMLSelect disabled={saving} fill id="action-parameter-visibility" value={visibility} onChange={(event) => setVisibility(event.currentTarget.value as NonNullable<ActionParameter["visibility"]>)}>
              <option value="visible">{i18n.t("actionDetail.forms.visibility.visible")}</option>
              <option value="hidden">{i18n.t("actionDetail.forms.visibility.hidden")}</option>
            </HTMLSelect>
          </FormGroup>
          <Checkbox disabled={saving} checked={required} label={i18n.t("actionDetail.forms.required")} onChange={(event) => setRequired(event.currentTarget.checked)} />
          <ActionTypeParameterOverridesEditor
            disabled={saving}
            eligibleParameters={eligibleOverrideParameters}
            parameterInputMode={inputMode}
            parameterType={type}
            overrides={overrides}
            onChange={setOverrides}
          />
          {error ? <Callout intent="danger">{error}</Callout> : null}
        </div>
        <div className={Classes.DIALOG_FOOTER}>
          <div className={Classes.DIALOG_FOOTER_ACTIONS}>
            <Button disabled={saving} text={i18n.t("common.cancel")} onClick={() => setDialogOpen(false)} />
            <Button disabled={saving || !label.trim()} intent="primary" loading={saving} text={i18n.t("actionDetail.metadata.createDraft")} onClick={() => void saveParameter()} />
          </div>
        </div>
      </LocalizedDialog>
    </>
  );
}

function parameterDefaultValueDefinition(
  kind: DefaultValueKind,
  staticValue: string,
  objectParameterId: string,
  propertyId: string,
  objectPropertyRequiredMessage: string
): ActionParameter["defaultValue"] | undefined {
  if (kind === "none") return undefined;
  if (kind === "static") return { kind, value: staticValue };
  if (kind === "object_property") {
    if (!objectParameterId.trim() || !propertyId.trim()) {
      throw new Error(objectPropertyRequiredMessage);
    }
    return {
      kind,
      objectParameterId: objectParameterId.trim(),
      propertyId: propertyId.trim()
    };
  }
  return { kind };
}

function actionParameterMapGeographicBinding(
  parameter?: ActionParameter
): MapGeographicBinding {
  const name = parameter?.typeClasses?.find(({ kind }) => (
    kind.trim().toLowerCase() === "geo"
  ))?.name.trim().toLowerCase();
  return name === "geopoint"
    || name === "geojson"
    || name === "latitude"
    || name === "longitude"
    ? name
    : "none";
}

function actionParameterTypeClasses(
  parameter: ActionParameter | undefined,
  binding: MapGeographicBinding
): NonNullable<ActionParameter["typeClasses"]> {
  return [
    ...(parameter?.typeClasses ?? []).filter(({ kind }) => (
      kind.trim().toLowerCase() !== "geo"
    )),
    ...(binding === "none" ? [] : [{ kind: "geo", name: binding }])
  ];
}

function mapGeographicBindingsForType(
  type: ActionParameter["type"]
): MapGeographicBinding[] {
  if (type === "string") return ["geopoint", "geojson"];
  if (type === "number") return ["latitude", "longitude"];
  return [];
}

function ParameterPreview({ parameter }: { parameter: ActionParameter }) {
  const i18n = useI18n();
  const defaultValue = staticDefault(parameter);
  if (parameter.inputMode === "multiple_choice" || parameter.enumValues?.length) {
    return (
      <HTMLSelect disabled fill id={`action-form-preview-${parameter.id}`} value={defaultValue}>
        <option value="">{i18n.t("actionDetail.forms.preview.select")}</option>
        {(parameter.enumValues ?? []).map((value) => <option key={value} value={value}>{value}</option>)}
      </HTMLSelect>
    );
  }
  if (parameter.type === "array") {
    return <Button disabled fill icon="add" id={`action-form-preview-${parameter.id}`} text={i18n.t("actionDetail.forms.preview.addItem")} />;
  }
  if (parameter.type === "struct") {
    return (
      <div className="action-parameter-struct-preview" id={`action-form-preview-${parameter.id}`}>
        {(parameter.structFields ?? []).map((field) => (
          <FormGroup key={field.id} label={field.label} helperText={field.type}>
            <InputGroup disabled placeholder={field.id} />
          </FormGroup>
        ))}
      </div>
    );
  }
  if (parameter.type === "attachment" || parameter.type === "media_reference") {
    return (
      <Button
        disabled
        fill
        icon={parameter.type === "attachment" ? "paperclip" : "media"}
        id={`action-form-preview-${parameter.id}`}
        text={i18n.t(parameter.type === "attachment"
          ? "actionDetail.forms.preview.chooseAttachment"
          : "actionDetail.forms.preview.chooseMedia")}
      />
    );
  }
  return (
    <InputGroup
      id={`action-form-preview-${parameter.id}`}
      disabled
      value={defaultValue}
      placeholder={parameter.type
        ? parameterTypeLabel(parameter.type, i18n)
        : parameter.objectType ?? i18n.t("common.notAvailable")}
    />
  );
}

function parameterTypeLabel(type: string, i18n: I18nApi): string {
  if (type === "string") return i18n.t("actionDetail.forms.type.string");
  if (type === "number") return i18n.t("actionDetail.forms.type.number");
  if (type === "boolean") return i18n.t("actionDetail.forms.type.boolean");
  if (type === "enum") return i18n.t("actionDetail.forms.type.enum");
  if (type === "file") return i18n.t("actionDetail.forms.type.file");
  if (type === "attachment") return i18n.t("actionDetail.forms.type.attachment");
  if (type === "media_reference") return i18n.t("actionDetail.forms.type.media_reference");
  if (type === "object_ref") return i18n.t("actionDetail.forms.type.object_ref");
  if (type === "interface_ref") return i18n.t("actionDetail.forms.type.interface_ref");
  if (type === "object_type") return i18n.t("actionDetail.forms.type.object_type");
  if (type === "struct") return i18n.t("actionDetail.forms.type.struct");
  if (type === "array") return i18n.t("actionDetail.forms.type.array");
  return type;
}

function mapGeographicBindingLabel(
  binding: MapGeographicBinding,
  i18n: I18nApi
): string {
  if (binding === "geopoint") return i18n.t("actionDetail.forms.mapBinding.geopoint");
  if (binding === "geojson") return i18n.t("actionDetail.forms.mapBinding.geojson");
  if (binding === "latitude") return i18n.t("actionDetail.forms.mapBinding.latitude");
  if (binding === "longitude") return i18n.t("actionDetail.forms.mapBinding.longitude");
  return i18n.t("common.none");
}

function staticDefault(parameter: ActionParameter): string {
  return parameter.defaultValue?.kind === "static" ? String(parameter.defaultValue.value ?? "") : "";
}
