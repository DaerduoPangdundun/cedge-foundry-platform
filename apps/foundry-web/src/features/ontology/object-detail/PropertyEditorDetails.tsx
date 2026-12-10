import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Button, Callout, HTMLSelect, Icon, InputGroup, Switch, Tag, Tooltip } from "@blueprintjs/core";
import {
  canonicalOntologySharedPropertyId,
  ontologyCanonicalPropertyTypes,
  ontologyPropertyPrimaryKeyEligibility,
  ontologyPropertyRenderHints,
  ontologyPropertyTitleKeyEligibility,
  ontologyPropertyValueFormattingKinds,
  ontologyStructFieldTypes,
  normalizedOntologyPhysicalType,
  type OntologyArrayItemType,
  type OntologyConditionalFormattingOperator,
  type OntologyConditionalFormattingRule,
  type OntologyDateTimeValueFormatting,
  type OntologyNumericValueFormatting,
  type OntologyPropertyDefinition,
  type OntologyPropertyTypeClass,
  type OntologyPropertyValueFormatting,
  type OntologyStructFieldDefinition
} from "#shared/ontology";
import type { I18nApi } from "../../../i18n";
import type { AipControlSettingsResponse, ObjectTypeConfigForm, SharedProperty, ValueType } from "../../../shared/types";
import { boolText } from "../../../shared/utils";
import { displayText } from "../../../shared/foundry-model";
import {
  displayVisibilityLabel,
  objectSourceColumnAvailable,
  type ObjectPropertyRow,
  type ObjectSourceColumn
} from "./ObjectTypeDetailModel";
import { objectPropertyIcon } from "./ObjectPropertyIcon";
import { VectorPropertySettings } from "./VectorPropertySettings";

export function PropertyEditorDetails({
  canEdit = true,
  changed,
  configForm,
  aipControl,
  displayName,
  i18n,
  inlineEditActions = [],
  properties,
  property,
  sharedProperties = [],
  sourceColumns,
  valueTypes = [],
  saveDisabled,
  saving,
  onConfigChange,
  onCopyConditionalFormatting = () => false,
  onClose,
  onDelete,
  onMapProperty,
  onPropertyChange,
  onReset,
  onSave
}: {
  canEdit?: boolean;
  changed: boolean;
  configForm: ObjectTypeConfigForm;
  aipControl: AipControlSettingsResponse | null;
  displayName: string;
  i18n: I18nApi;
  inlineEditActions?: Array<{ id: string; title: string; editablePropertyIds: string[] }>;
  properties: ObjectPropertyRow[];
  property: ObjectPropertyRow;
  sharedProperties?: SharedProperty[];
  sourceColumns: ObjectSourceColumn[];
  valueTypes?: ValueType[];
  saveDisabled?: boolean;
  saving: boolean;
  onConfigChange: (patch: Partial<ObjectTypeConfigForm>) => void;
  onCopyConditionalFormatting?: (targetPropertyId: string) => boolean;
  onClose: () => void;
  onDelete: () => void;
  onMapProperty: (sourceField?: string) => boolean;
  onPropertyChange: (patch: Partial<OntologyPropertyDefinition>) => void;
  onReset: () => void;
  onSave: () => void;
}) {
  const [activeTab, setActiveTab] = useState<PropertyDetailTab>("general");
  const [copyConditionalTarget, setCopyConditionalTarget] = useState("");
  const [newTypeClassKind, setNewTypeClassKind] = useState("");
  const [newTypeClassName, setNewTypeClassName] = useState("");
  const titlePropertyName = propertyNameForId(properties, configForm.displayField, i18n);
  const primaryPropertyName = propertyNameForId(properties, configForm.primaryKey, i18n);
  const isTitleProperty = configForm.displayField === property.id;
  const isPrimaryProperty = configForm.primaryKey === property.id;
  const editableProperty = !property.derived;
  const propertyIsActive = property.developmentStatus === "active";
  const objectIsActive = configForm.developmentStatus === "active";
  const deleteDisabled = !editableProperty || propertyIsActive || isTitleProperty || isPrimaryProperty;
  const propertyApiName = property.apiName.trim();
  const propertyApiNameRequired = !propertyApiName;
  const propertyApiNameConflict = Boolean(propertyApiName) && properties.some((candidate) =>
    candidate.id !== property.id
    && ((candidate.apiName ?? "").trim() || candidate.id.trim()) === propertyApiName
  );
  const primaryKeyEligibility = ontologyPropertyPrimaryKeyEligibility(property.type);
  const titleKeyEligibility = ontologyPropertyTitleKeyEligibility(property.type, property.arrayItemType);
  const renderHints = property.renderHints ?? [];
  const valueFormatting = property.valueFormatting;
  const valueFormattingKinds = ontologyPropertyValueFormattingKinds(property.type);
  const conditionalFormatting = property.conditionalFormatting ?? [];
  const typeClasses = property.typeClasses ?? [];
  const sharedPropertiesForProperty = (sharedProperties ?? [])
    .filter((sharedProperty) => normalizedOntologyPhysicalType(sharedProperty.type) === normalizedOntologyPhysicalType(property.type)
      || canonicalOntologySharedPropertyId(sharedProperty.id) === canonicalOntologySharedPropertyId(property.sharedPropertyId ?? ""))
    .sort((left, right) => (left.name ?? left.id).localeCompare(right.name ?? right.id));
  const selectedSharedProperty = property.sharedPropertyId
    ? (sharedProperties ?? []).find((sharedProperty) =>
      canonicalOntologySharedPropertyId(sharedProperty.id) === canonicalOntologySharedPropertyId(property.sharedPropertyId!))
    : undefined;
  const inheritedValueTypeId = selectedSharedProperty?.valueTypeId;
  const effectiveValueTypeId = property.valueTypeId ?? inheritedValueTypeId;
  const valueTypesForProperty = (valueTypes ?? [])
    .filter((valueType) => normalizedOntologyPhysicalType(valueType.baseType) === normalizedOntologyPhysicalType(property.type) || valueType.id === effectiveValueTypeId)
    .sort((left, right) => (left.name ?? left.label?.toString() ?? left.id).localeCompare(right.name ?? right.label?.toString() ?? right.id));
  const selectedValueType = (valueTypes ?? []).find((valueType) => valueType.id === effectiveValueTypeId);
  const valueTypeIncompatible = Boolean(
    selectedValueType
    && normalizedOntologyPhysicalType(selectedValueType.baseType) !== normalizedOntologyPhysicalType(property.type)
  );
  const sharedPropertyIncompatible = Boolean(
    selectedSharedProperty
    && normalizedOntologyPhysicalType(selectedSharedProperty.type) !== normalizedOntologyPhysicalType(property.type)
  );
  const valueTypeSharedMismatch = Boolean(
    property.valueTypeId && inheritedValueTypeId && property.valueTypeId !== inheritedValueTypeId
  );
  const effectiveSaveDisabled = Boolean(
    saveDisabled
    || propertyApiNameRequired
    || propertyApiNameConflict
    || valueTypeIncompatible
    || sharedPropertyIncompatible
    || valueTypeSharedMismatch
  );
  const inlineEditOptions = inlineEditActions.filter((action) =>
    action.editablePropertyIds.includes(property.id)
  );

  function toggleRenderHint(hint: typeof ontologyPropertyRenderHints[number], checked: boolean) {
    onPropertyChange({
      renderHints: checked
        ? [...new Set([...renderHints, hint])]
        : renderHints.filter((candidate) => candidate !== hint)
    });
  }

  function setValueFormattingKind(kind: string) {
    if (!kind) {
      onPropertyChange({ valueFormatting: undefined });
      return;
    }
    const next: OntologyPropertyValueFormatting = kind === "numeric"
      ? { kind: "numeric", style: "number", useGrouping: true, notation: "standard" }
      : kind === "date_time"
        ? { kind: "date_time", style: "date_time_short", timeZone: "viewer" }
        : { kind: kind as "foundry_id" | "resource_rid" | "artifact_gid" };
    onPropertyChange({ valueFormatting: next });
  }

  function updateNumericFormatting(patch: Partial<OntologyNumericValueFormatting>) {
    if (valueFormatting?.kind !== "numeric") return;
    onPropertyChange({ valueFormatting: { ...valueFormatting, ...patch } });
  }

  function updateDateTimeFormatting(patch: Partial<OntologyDateTimeValueFormatting>) {
    if (valueFormatting?.kind !== "date_time") return;
    onPropertyChange({ valueFormatting: { ...valueFormatting, ...patch } });
  }

  function updateConditionalFormatting(rules: OntologyConditionalFormattingRule[]) {
    onPropertyChange({ conditionalFormatting: rules.length ? rules : undefined });
  }

  function addConditionalFormattingRule() {
    updateConditionalFormatting([
      ...conditionalFormatting,
      {
        id: nextConditionalFormattingRuleId(property.id, conditionalFormatting),
        kind: "standard",
        propertyId: property.id,
        operator: "equals",
        operand: { kind: "constant", value: "" },
        formatting: { intent: "primary", alignment: "left" }
      }
    ]);
  }

  function replaceConditionalFormattingRule(ruleId: string, next: OntologyConditionalFormattingRule) {
    updateConditionalFormatting(conditionalFormatting.map((rule) => rule.id === ruleId ? next : rule));
  }

  function updateTypeClasses(next: OntologyPropertyTypeClass[]) {
    onPropertyChange({ typeClasses: next.length ? next : undefined });
  }

  function addTypeClass() {
    const kind = newTypeClassKind.trim();
    const name = newTypeClassName.trim();
    if (!kind || !name || typeClasses.some((item) => item.kind === kind && item.name === name)) return;
    updateTypeClasses([...typeClasses, { kind, name }]);
    setNewTypeClassKind("");
    setNewTypeClassName("");
  }

  useEffect(() => {
    setActiveTab("general");
    setCopyConditionalTarget("");
    setNewTypeClassKind("");
    setNewTypeClassName("");
  }, [property.id]);

  function setAsPrimaryKey() {
    const keyProperties = uniqueConfigLines([property.id, ...splitConfigLines(configForm.keyProperties)]);
    onConfigChange({
      primaryKey: property.id,
      keyProperties: keyProperties.join("\n")
    });
  }

  return (
    <aside className="property-editor-details" aria-label={i18n.t("detail.propertyEditor")}>
      <header>
        <span>
          <Icon icon={objectPropertyIcon(property)} />
          <strong>{property.name}</strong>
          <small>{displayName}</small>
        </span>
        <Button small minimal icon="cross" aria-label={i18n.t("common.cancel")} onClick={onClose} />
      </header>
      {property.type.trim().toLowerCase() === "vector" ? (
        <VectorPropertySettings aipControl={aipControl} i18n={i18n} property={property} />
      ) : (
        <>
          <nav className="property-editor-detail-tabs" aria-label={i18n.t("detail.propertyEditor")}>
            {([
              ["general", i18n.t("detail.general")],
              ["source", i18n.t("detail.sourceTab")],
              ["display", i18n.t("detail.displayTab")],
              ["interaction", i18n.t("detail.interactionTab")],
              ["dependents", i18n.t("detail.dependents")]
            ] as Array<[PropertyDetailTab, string]>).map(([tab, label]) => (
              <button
                aria-selected={activeTab === tab}
                className={activeTab === tab ? "active" : ""}
                key={tab}
                onClick={() => setActiveTab(tab)}
                role="tab"
                type="button"
              >
                {label}
              </button>
            ))}
          </nav>
          {activeTab === "general" ? <fieldset className="property-editor-general" disabled={!canEdit}>
            <label className="property-editor-field property-editor-field--wide">
              <span>{i18n.t("detail.description")}</span>
              <textarea
                disabled={!editableProperty}
                rows={3}
                value={property.description || ""}
                placeholder={i18n.t("detail.noDescription")}
                onChange={(event) => onPropertyChange({ description: event.currentTarget.value })}
              />
            </label>
            <label className="property-editor-field">
              <span>{i18n.t("detail.baseType")}</span>
              <HTMLSelect
                disabled={!editableProperty}
                fill
                value={property.type}
                onChange={(event) => onPropertyChange({
                  type: event.currentTarget.value as OntologyPropertyDefinition["type"]
                })}
              >
                {!(ontologyCanonicalPropertyTypes as readonly string[]).includes(property.type)
                  ? <option value={property.type}>{property.type}</option>
                  : null}
                {ontologyCanonicalPropertyTypes.map((type) => <option key={type} value={type}>{type}</option>)}
              </HTMLSelect>
            </label>
            <label className="property-editor-field">
              <span>{i18n.t("detail.valueType")}</span>
              <HTMLSelect
                aria-label={i18n.t("detail.valueType")}
                disabled={!editableProperty || Boolean(inheritedValueTypeId && !valueTypeSharedMismatch)}
                fill
                value={effectiveValueTypeId ?? ""}
                onChange={(event) => onPropertyChange({ valueTypeId: event.currentTarget.value || undefined })}
              >
                <option value="">{i18n.t("detail.valueTypeNone")}</option>
                {effectiveValueTypeId && !valueTypesForProperty.some((valueType) => valueType.id === effectiveValueTypeId) ? (
                  <option value={effectiveValueTypeId}>{effectiveValueTypeId}</option>
                ) : null}
                {valueTypesForProperty.map((valueType) => (
                  <option key={valueType.id} value={valueType.id}>
                    {valueType.name ?? displayText(valueType.label, i18n) ?? valueType.id}
                  </option>
                ))}
              </HTMLSelect>
              {inheritedValueTypeId && selectedSharedProperty ? (
                <small>{i18n.t("detail.sharedProperty")} · {selectedSharedProperty.name ?? displayText(selectedSharedProperty.label, i18n) ?? selectedSharedProperty.id}</small>
              ) : null}
              {valueTypeIncompatible ? (
                <Callout intent="danger">
                  {i18n.t("detail.validation.propertyValueTypeIncompatible", {
                    property: property.id,
                    valueType: effectiveValueTypeId ?? "",
                    propertyType: property.type,
                    valueTypeBaseType: selectedValueType?.baseType ?? ""
                  })}
                </Callout>
              ) : null}
              {valueTypeSharedMismatch ? (
                <Callout intent="danger">
                  {i18n.t("detail.validation.propertyValueTypeSharedMismatch", {
                    property: property.id,
                    valueType: effectiveValueTypeId ?? "",
                    sharedProperty: selectedSharedProperty?.id ?? "",
                    sharedValueType: selectedSharedProperty?.valueTypeId ?? ""
                  })}
                </Callout>
              ) : null}
            </label>
            <PropertyEditorStaticRow label={i18n.t("detail.identifier")} value={property.id} />
            <label className="property-editor-field">
              <span>{i18n.t("detail.propertyName")}</span>
              <InputGroup
                disabled={!editableProperty}
                value={property.name}
                onChange={(event) => onPropertyChange({ label: event.currentTarget.value })}
              />
            </label>
            <label className="property-editor-field">
              <span>{i18n.t("detail.apiName")}</span>
              <InputGroup
                disabled={!editableProperty || propertyIsActive}
                intent={propertyApiNameRequired || propertyApiNameConflict ? "danger" : undefined}
                aria-invalid={propertyApiNameRequired || propertyApiNameConflict}
                title={propertyIsActive ? i18n.t("detail.activePropertyApiNameLocked") : undefined}
                value={property.apiName}
                onChange={(event) => onPropertyChange({ apiName: event.currentTarget.value })}
              />
              {propertyApiNameRequired || propertyApiNameConflict ? (
                <Callout className="property-editor-api-name-conflict" intent="danger">
                  {propertyApiNameRequired
                    ? i18n.t("detail.validation.propertyApiNameRequired")
                    : i18n.t("detail.validation.propertyApiNamesUnique", { apiName: propertyApiName })}
                </Callout>
              ) : null}
            </label>
            <PropertyEditorStaticRow label="RID" value={property.rid ?? i18n.t("common.notAvailable")} />
            <label className="property-editor-field">
              <span>{i18n.t("detail.status")}</span>
              <HTMLSelect
                disabled={!editableProperty}
                fill
                value={property.developmentStatus === "unknown" ? "" : property.developmentStatus}
                onChange={(event) => onPropertyChange({
                  developmentStatus: event.currentTarget.value
                    ? event.currentTarget.value as OntologyPropertyDefinition["developmentStatus"]
                    : undefined
                })}
              >
                <option value="">{i18n.status("unknown")}</option>
                <option value="active">{i18n.status("active")}</option>
                <option value="experimental">{i18n.status("experimental")}</option>
                <option value="deprecated">{i18n.status("deprecated")}</option>
                <option value="example">{i18n.status("example")}</option>
              </HTMLSelect>
            </label>
            <PropertyEditorStaticRow label={i18n.t("detail.column")} value={property.columnLabel} />
            {property.type === "array" ? (
              <label className="property-editor-field">
                <span>{i18n.t("objectWizard.arrayItemType")}</span>
                <HTMLSelect
                  disabled={!editableProperty}
                  fill
                  value={property.arrayItemType ?? ""}
                  onChange={(event) => onPropertyChange({
                    arrayItemType: event.currentTarget.value as OntologyArrayItemType
                  })}
                >
                  <option value="">{i18n.t("objectWizard.selectArrayItemType")}</option>
                  {ontologyCanonicalPropertyTypes
                    .filter((type) => type !== "array" && type !== "vector" && type !== "time_series")
                    .map((type) => <option key={type} value={type}>{type}</option>)}
                </HTMLSelect>
              </label>
            ) : null}
            {property.type === "struct" || (property.type === "array" && property.arrayItemType === "struct") ? (
              <StructFieldsEditor
                disabled={!editableProperty}
                fields={property.structFields ?? []}
                i18n={i18n}
                sharedProperties={sharedProperties}
                sourceColumns={sourceColumns}
                onChange={(structFields) => onPropertyChange({ structFields, structTypeId: undefined })}
              />
            ) : null}
            {property.type === "media_reference" ? (
              <label className="property-editor-field">
                <span>{i18n.t("objectWizard.mediaSourceRid")}</span>
                <InputGroup
                  disabled={!editableProperty}
                  value={property.mediaSourceRid ?? ""}
                  onChange={(event) => onPropertyChange({ mediaSourceRid: event.currentTarget.value })}
                />
              </label>
            ) : null}
            <div className="property-editor-switch-row">
              <span>{i18n.t("detail.allowMultiple")}</span>
              <Switch checked={property.type === "array"} disabled innerLabel={i18n.t("common.no")} innerLabelChecked={i18n.t("common.yes")} />
            </div>
            <section className="property-editor-config-section">
              <h4>{i18n.t("detail.configuration")}</h4>
              <PropertyEditorSwitchRow
                checked={isTitleProperty}
                currentValue={titlePropertyName}
                disabled={!editableProperty || isTitleProperty || titleKeyEligibility === "invalid"}
                label={i18n.t("detail.titleKey")}
                onChange={() => onConfigChange({ displayField: property.id })}
              />
              <PropertyEditorSwitchRow
                checked={isPrimaryProperty}
                currentValue={primaryPropertyName}
                disabled={!editableProperty || objectIsActive || isPrimaryProperty || primaryKeyEligibility === "invalid"}
                label={i18n.t("detail.primaryKey")}
                onChange={setAsPrimaryKey}
              />
              <div className="property-editor-switch-row">
                <span>
                  {i18n.t("detail.requireValues")}
                  <Tooltip content={i18n.t("detail.requireValuesDescription")}>
                    <Icon
                      aria-label={i18n.t("detail.requireValuesDescription")}
                      icon="info-sign"
                      title={i18n.t("detail.requireValuesDescription")}
                    />
                  </Tooltip>
                </span>
                <Switch
                  checked={property.required}
                  disabled={!editableProperty}
                  innerLabel={i18n.t("common.no")}
                  innerLabelChecked={i18n.t("common.yes")}
                  onChange={(event) => onPropertyChange({ required: event.currentTarget.checked })}
                />
              </div>
            </section>
            <section className="property-editor-config-section">
              <h4>{i18n.t("detail.sharedProperty")}</h4>
              <label className="property-editor-field">
                <span>{i18n.t("detail.sharedProperty")}</span>
                <HTMLSelect
                  aria-label={i18n.t("detail.sharedProperty")}
                  disabled={!editableProperty}
                  fill
                  value={property.sharedPropertyId ?? ""}
                  onChange={(event) => onPropertyChange({ sharedPropertyId: event.currentTarget.value || undefined })}
                >
                  <option value="">{i18n.t("detail.sharedPropertyNone")}</option>
                  {property.sharedPropertyId && !sharedPropertiesForProperty.some((sharedProperty) => sharedProperty.id === property.sharedPropertyId) ? (
                    <option value={property.sharedPropertyId}>{property.sharedPropertyId}</option>
                  ) : null}
                  {sharedPropertiesForProperty.map((sharedProperty) => (
                    <option key={sharedProperty.id} value={sharedProperty.id}>
                      {sharedProperty.name ?? displayText(sharedProperty.label, i18n) ?? sharedProperty.id}
                    </option>
                  ))}
                </HTMLSelect>
                {sharedPropertyIncompatible ? (
                  <Callout intent="danger">
                    {i18n.t("detail.validation.propertySharedPropertyIncompatible", {
                      property: property.id,
                      sharedProperty: selectedSharedProperty?.id ?? "",
                      propertyType: property.type,
                      sharedPropertyType: selectedSharedProperty?.type ?? ""
                    })}
                  </Callout>
                ) : null}
              </label>
              <PropertyEditorStaticRow label={i18n.t("detail.propertySource")} value={property.source} />
            </section>
          </fieldset> : null}
          {activeTab === "source" ? (
            <PropertyEditorTabPanel disabled={!canEdit}>
              <label className="property-editor-field property-editor-field--wide">
                <span>{i18n.t("objectWizard.sourceField")}</span>
                <HTMLSelect
                  disabled={!editableProperty}
                  fill
                  value={property.isMapped ? property.source : ""}
                  onChange={(event) => onMapProperty(event.currentTarget.value || undefined)}
                >
                  <option value="">{i18n.t("detail.unmappedColumn")}</option>
                  {property.isMapped && !sourceColumns.some((column) => column.sourceField === property.source)
                    ? <option value={property.source}>{property.source}</option>
                    : null}
                  {sourceColumns.map((column) => {
                    const disabled = !objectSourceColumnAvailable(column, property, properties);
                    const type = column.sourceType ? ` · ${column.sourceType}` : "";
                    return (
                      <option disabled={disabled} key={column.sourceField} value={column.sourceField}>
                        {column.sourceField}{type}{disabled ? ` · ${i18n.t("detail.columnUnavailable")}` : ""}
                      </option>
                    );
                  })}
                </HTMLSelect>
              </label>
              <Button
                disabled={!editableProperty || !property.isMapped}
                icon="unlink"
                onClick={() => onMapProperty(undefined)}
                text={i18n.t("detail.unlinkProperty")}
              />
              <PropertyEditorStaticRow label={i18n.t("detail.baseType")} value={property.type} />
              <div className="property-editor-switch-row">
                <span>{i18n.t("detail.showMappedColumns")}</span>
                <Switch checked={property.isMapped} disabled innerLabel={i18n.t("common.no")} innerLabelChecked={i18n.t("common.yes")} />
              </div>
            </PropertyEditorTabPanel>
          ) : null}
          {activeTab === "display" ? (
            <PropertyEditorTabPanel disabled={!canEdit}>
              <label className="property-editor-field">
                <span>{i18n.t("detail.visibility")}</span>
                <HTMLSelect
                  disabled={!editableProperty}
                  fill
                  value={property.displayVisibility === "unknown" ? "" : property.displayVisibility}
                  onChange={(event) => onPropertyChange({
                    displayVisibility: event.currentTarget.value
                      ? event.currentTarget.value as OntologyPropertyDefinition["displayVisibility"]
                      : undefined
                  })}
                >
                  <option value="">{i18n.status("unknown")}</option>
                  <option value="prominent">{i18n.t("detail.visibilityProminent")}</option>
                  <option value="normal">{i18n.t("detail.visibilityNormal")}</option>
                  <option value="hidden">{i18n.t("detail.visibilityHidden")}</option>
                </HTMLSelect>
              </label>
              <label className="property-editor-field">
                <span>{i18n.t("detail.propertyName")}</span>
                <InputGroup
                  disabled={!editableProperty}
                  value={property.name}
                  onChange={(event) => onPropertyChange({ label: event.currentTarget.value })}
                />
              </label>
              <PropertyEditorSwitchRow
                checked={isTitleProperty}
                currentValue={titlePropertyName}
                disabled={!editableProperty || isTitleProperty || titleKeyEligibility === "invalid"}
                label={i18n.t("detail.titleKey")}
                onChange={() => onConfigChange({ displayField: property.id })}
              />
              <label className="property-editor-field property-editor-field--wide">
                <span>{i18n.t("detail.description")}</span>
                <textarea
                  disabled={!editableProperty}
                  rows={4}
                  value={property.description || ""}
                  placeholder={i18n.t("detail.noDescription")}
                  onChange={(event) => onPropertyChange({ description: event.currentTarget.value })}
                />
              </label>
              <section className="property-editor-config-section property-editor-field--wide">
                <h4>{i18n.t("detail.valueFormatting")}</h4>
                <label className="property-editor-field property-editor-field--wide">
                  <span>{i18n.t("detail.valueFormattingType")}</span>
                  <HTMLSelect
                    disabled={!editableProperty || !valueFormattingKinds.length}
                    fill
                    value={valueFormatting?.kind ?? ""}
                    onChange={(event) => setValueFormattingKind(event.currentTarget.value)}
                  >
                    <option value="">{i18n.t("detail.valueFormattingNone")}</option>
                    {valueFormattingKinds.map((kind) => (
                      <option key={kind} value={kind}>{i18n.t(`detail.valueFormatting.${kind}`)}</option>
                    ))}
                  </HTMLSelect>
                </label>
                {valueFormatting?.kind === "numeric" ? (
                  <>
                    <label className="property-editor-field property-editor-field--wide">
                      <span>{i18n.t("detail.numericFormattingStyle")}</span>
                      <HTMLSelect
                        disabled={!editableProperty}
                        fill
                        value={valueFormatting.style}
                        onChange={(event) => updateNumericFormatting({
                          style: event.currentTarget.value as OntologyNumericValueFormatting["style"]
                        })}
                      >
                        {(["number", "currency", "unit", "percentage", "prefix_suffix", "fixed_values"] as const)
                          .map((style) => (
                            <option key={style} value={style}>{i18n.t(`detail.numericFormatting.${style}`)}</option>
                          ))}
                      </HTMLSelect>
                    </label>
                    {valueFormatting.style === "currency" ? (
                      <ValueFormattingInput
                        disabled={!editableProperty}
                        label={i18n.t("detail.currencyCode")}
                        value={valueFormatting.currencyCode ?? ""}
                        onChange={(currencyCode) => updateNumericFormatting({ currencyCode })}
                      />
                    ) : null}
                    {valueFormatting.style === "unit" ? (
                      <ValueFormattingInput
                        disabled={!editableProperty}
                        label={i18n.t("detail.unit")}
                        value={valueFormatting.unit ?? ""}
                        onChange={(unit) => updateNumericFormatting({ unit })}
                      />
                    ) : null}
                    {valueFormatting.style === "prefix_suffix" ? (
                      <>
                        <ValueFormattingInput
                          disabled={!editableProperty}
                          label={i18n.t("detail.prefix")}
                          value={valueFormatting.prefix ?? ""}
                          onChange={(prefix) => updateNumericFormatting({ prefix })}
                        />
                        <ValueFormattingInput
                          disabled={!editableProperty}
                          label={i18n.t("detail.suffix")}
                          value={valueFormatting.suffix ?? ""}
                          onChange={(suffix) => updateNumericFormatting({ suffix })}
                        />
                      </>
                    ) : null}
                    {valueFormatting.style === "fixed_values" ? (
                      <label className="property-editor-field property-editor-field--wide">
                        <span>{i18n.t("detail.fixedValues")}</span>
                        <textarea
                          disabled={!editableProperty}
                          rows={4}
                          placeholder={i18n.t("detail.fixedValuesPlaceholder")}
                          value={serializeFixedValues(valueFormatting.fixedValues)}
                          onChange={(event) => updateNumericFormatting({
                            fixedValues: parseFixedValues(event.currentTarget.value)
                          })}
                        />
                      </label>
                    ) : null}
                    <label className="property-editor-field">
                      <span>{i18n.t("detail.notation")}</span>
                      <HTMLSelect
                        disabled={!editableProperty}
                        fill
                        value={valueFormatting.notation ?? "standard"}
                        onChange={(event) => updateNumericFormatting({
                          notation: event.currentTarget.value as OntologyNumericValueFormatting["notation"]
                        })}
                      >
                        {(["standard", "compact", "scientific", "engineering"] as const).map((notation) => (
                          <option key={notation} value={notation}>{i18n.t(`detail.notation.${notation}`)}</option>
                        ))}
                      </HTMLSelect>
                    </label>
                    <div className="property-editor-switch-row">
                      <span>{i18n.t("detail.useGrouping")}</span>
                      <Switch
                        checked={valueFormatting.useGrouping !== false}
                        disabled={!editableProperty}
                        onChange={(event) => updateNumericFormatting({ useGrouping: event.currentTarget.checked })}
                      />
                    </div>
                  </>
                ) : null}
                {valueFormatting?.kind === "date_time" ? (
                  <>
                    <label className="property-editor-field property-editor-field--wide">
                      <span>{i18n.t("detail.dateTimeFormattingStyle")}</span>
                      <HTMLSelect
                        disabled={!editableProperty}
                        fill
                        value={valueFormatting.style}
                        onChange={(event) => updateDateTimeFormatting({
                          style: event.currentTarget.value as OntologyDateTimeValueFormatting["style"]
                        })}
                      >
                        {(["date", "date_time_long", "date_time_short", "iso_instant", "relative", "time"] as const)
                          .map((style) => (
                            <option key={style} value={style}>{i18n.t(`detail.dateTimeFormatting.${style}`)}</option>
                          ))}
                      </HTMLSelect>
                    </label>
                    <ValueFormattingInput
                      disabled={!editableProperty}
                      label={i18n.t("detail.timeZone")}
                      value={valueFormatting.timeZone ?? "viewer"}
                      onChange={(timeZone) => updateDateTimeFormatting({ timeZone })}
                    />
                  </>
                ) : null}
                {valueFormatting ? (
                  <div className="property-editor-static-row">
                    <span>{i18n.t("detail.previewResult")}</span>
                    <strong>{valueFormattingPreview(valueFormatting, i18n.locale)}</strong>
                  </div>
                ) : null}
              </section>
              <section className="property-editor-config-section property-editor-field--wide">
                <div className="property-editor-section-heading">
                  <h4>{i18n.t("detail.conditionalFormatting")}</h4>
                  <Button
                    small
                    icon="add"
                    disabled={!editableProperty}
                    onClick={addConditionalFormattingRule}
                    text={i18n.t("detail.addConditionalRule")}
                  />
                </div>
                <small>{i18n.t("detail.conditionalFormattingDescription")}</small>
                {conditionalFormatting.length ? (
                  <div className="property-editor-copy-rules">
                    <HTMLSelect
                      aria-label={i18n.t("detail.copyRulesTarget")}
                      disabled={!editableProperty}
                      value={copyConditionalTarget}
                      onChange={(event) => setCopyConditionalTarget(event.currentTarget.value)}
                    >
                      <option value="">{i18n.t("detail.copyRulesTarget")}</option>
                      {properties.filter((candidate) => candidate.id !== property.id && !candidate.derived)
                        .map((candidate) => (
                          <option key={candidate.id} value={candidate.id}>{candidate.name}</option>
                        ))}
                    </HTMLSelect>
                    <Button
                      small
                      disabled={!editableProperty || !copyConditionalTarget}
                      onClick={() => {
                        if (onCopyConditionalFormatting(copyConditionalTarget)) setCopyConditionalTarget("");
                      }}
                      text={i18n.t("detail.copyRules")}
                    />
                  </div>
                ) : null}
                {conditionalFormatting.map((rule) => (
                  <ConditionalFormattingRuleEditor
                    i18n={i18n}
                    key={rule.id}
                    properties={properties}
                    rule={rule}
                    disabled={!editableProperty}
                    onChange={(next) => replaceConditionalFormattingRule(rule.id, next)}
                    onDelete={() => updateConditionalFormatting(
                      conditionalFormatting.filter((candidate) => candidate.id !== rule.id)
                    )}
                  />
                ))}
              </section>
              <section className="property-editor-config-section property-editor-field--wide">
                <h4>{i18n.t("detail.typeClasses")}</h4>
                <small>{i18n.t("detail.typeClassesDescription")}</small>
                {typeClasses.map((typeClass, index) => (
                  <div className="property-editor-type-class" key={`${typeClass.kind}:${typeClass.name}:${index}`}>
                    <InputGroup
                      aria-label={i18n.t("detail.typeClassKind")}
                      disabled={!editableProperty}
                      value={typeClass.kind}
                      onChange={(event) => updateTypeClasses(typeClasses.map((candidate, candidateIndex) =>
                        candidateIndex === index ? { ...candidate, kind: event.currentTarget.value } : candidate
                      ))}
                    />
                    <InputGroup
                      aria-label={i18n.t("detail.typeClassName")}
                      disabled={!editableProperty}
                      value={typeClass.name}
                      onChange={(event) => updateTypeClasses(typeClasses.map((candidate, candidateIndex) =>
                        candidateIndex === index ? { ...candidate, name: event.currentTarget.value } : candidate
                      ))}
                    />
                    <Button
                      aria-label={i18n.t("detail.removeTypeClass")}
                      icon="trash"
                      minimal
                      small
                      disabled={!editableProperty}
                      onClick={() => updateTypeClasses(typeClasses.filter((_, candidateIndex) => candidateIndex !== index))}
                    />
                  </div>
                ))}
                <div className="property-editor-type-class">
                  <InputGroup
                    aria-label={i18n.t("detail.typeClassKind")}
                    disabled={!editableProperty}
                    placeholder={i18n.t("detail.typeClassKind")}
                    value={newTypeClassKind}
                    onChange={(event) => setNewTypeClassKind(event.currentTarget.value)}
                  />
                  <InputGroup
                    aria-label={i18n.t("detail.typeClassName")}
                    disabled={!editableProperty}
                    placeholder={i18n.t("detail.typeClassName")}
                    value={newTypeClassName}
                    onChange={(event) => setNewTypeClassName(event.currentTarget.value)}
                  />
                  <Button
                    aria-label={i18n.t("detail.addTypeClass")}
                    disabled={!editableProperty || !newTypeClassKind.trim() || !newTypeClassName.trim()}
                    icon="add"
                    minimal
                    small
                    onClick={addTypeClass}
                  />
                </div>
              </section>
              <section className="property-editor-config-section property-editor-field--wide">
                <h4>{i18n.t("detail.renderHints")}</h4>
                <small>{i18n.t("detail.renderHintsDescription")}</small>
                {ontologyPropertyRenderHints.map((hint) => (
                  <div className="property-editor-switch-row" key={hint}>
                    <span>{i18n.t(`detail.renderHint.${hint}`)}</span>
                    <Switch
                      checked={renderHints.includes(hint)}
                      disabled={!editableProperty}
                      onChange={(event) => toggleRenderHint(hint, event.currentTarget.checked)}
                    />
                  </div>
                ))}
              </section>
            </PropertyEditorTabPanel>
          ) : null}
          {activeTab === "interaction" ? (
            <PropertyEditorTabPanel disabled={!canEdit}>
              <section className="property-editor-config-section property-editor-field--wide">
                <h4>{i18n.t("detail.inlineEditAction")}</h4>
                <small>{i18n.t("detail.inlineEditActionDescription")}</small>
                <HTMLSelect
                  aria-label={i18n.t("detail.inlineEditAction")}
                  disabled={!editableProperty}
                  fill
                  value={property.inlineEditActionTypeId ?? ""}
                  onChange={(event) => onPropertyChange({
                    inlineEditActionTypeId: event.currentTarget.value || undefined
                  })}
                >
                  <option value="">{i18n.t("detail.inlineEditActionNone")}</option>
                  {inlineEditOptions.map((action) => (
                    <option key={action.id} value={action.id}>{action.title}</option>
                  ))}
                </HTMLSelect>
                {!inlineEditOptions.length ? (
                  <small>{i18n.t("detail.inlineEditActionUnavailable")}</small>
                ) : null}
              </section>
              <PropertyEditorSwitchRow
                checked={isPrimaryProperty}
                currentValue={primaryPropertyName}
                disabled={!editableProperty || objectIsActive || isPrimaryProperty || primaryKeyEligibility === "invalid"}
                label={i18n.t("detail.primaryKey")}
                onChange={setAsPrimaryKey}
              />
              <div className="property-editor-switch-row">
                <span>
                  {i18n.t("detail.requireValues")}
                  <small>{i18n.t("detail.requireValuesDescription")}</small>
                </span>
                <Switch
                  checked={property.required}
                  disabled={!editableProperty}
                  innerLabel={i18n.t("common.no")}
                  innerLabelChecked={i18n.t("common.yes")}
                  onChange={(event) => onPropertyChange({ required: event.currentTarget.checked })}
                />
              </div>
              <div className="property-editor-switch-row">
                <span>{i18n.t("detail.allowMultiple")}</span>
                <Switch checked={property.type === "array"} disabled innerLabel={i18n.t("common.no")} innerLabelChecked={i18n.t("common.yes")} />
              </div>
            </PropertyEditorTabPanel>
          ) : null}
          {activeTab === "dependents" ? (
            <PropertyEditorTabPanel>
              <PropertyEditorStaticRow label={i18n.t("detail.identifier")} value={property.id} />
              <PropertyEditorStaticRow label={i18n.t("detail.titleKey")} value={isTitleProperty ? displayName : titlePropertyName} />
              <PropertyEditorStaticRow label={i18n.t("detail.primaryKey")} value={isPrimaryProperty ? displayName : primaryPropertyName} />
              <PropertyEditorStaticRow label={i18n.t("detail.sharedProperty")} value={property.source} />
            </PropertyEditorTabPanel>
          ) : null}
        </>
      )}
      <div className="property-editor-detail-tags">
        <Tag minimal intent={property.derived ? "primary" : "success"}>{property.role}</Tag>
        {property.required ? <Tag minimal icon="key">{i18n.t("detail.primaryKey")}</Tag> : null}
        {property.title ? <Tag minimal icon="bookmark">{i18n.t("objectWizard.titleProperty")}</Tag> : null}
      </div>
      {canEdit ? <footer className="property-editor-detail-actions">
        <Tooltip content={deleteDisabled
          ? i18n.t(propertyIsActive ? "detail.activePropertyCannotDelete" : "detail.keyPropertyCannotDelete")
          : i18n.t("detail.deleteProperty")}>
          <Button
            small
            minimal
            intent="danger"
            icon="trash"
            disabled={deleteDisabled || saving}
            onClick={onDelete}
            text={i18n.t("detail.deleteProperty")}
          />
        </Tooltip>
        {changed ? <Tag minimal intent="warning">{i18n.t("detail.pendingConfig")}</Tag> : <span />}
        <Button small minimal icon="reset" disabled={!changed || saving} onClick={onReset} text={i18n.t("detail.resetConfig")} />
        <Button small intent="success" icon="floppy-disk" disabled={!changed || saving || effectiveSaveDisabled} loading={saving} onClick={onSave} text={i18n.t("detail.saveConfigDraft")} />
      </footer> : null}
    </aside>
  );
}

type PropertyDetailTab = "general" | "source" | "display" | "interaction" | "dependents";

function PropertyEditorTabPanel({ children, disabled }: { children: ReactNode; disabled?: boolean }) {
  return <fieldset className="property-editor-general property-editor-tab-panel" disabled={disabled}>{children}</fieldset>;
}

function PropertyEditorStaticRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="property-editor-static-row">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function ConditionalFormattingRuleEditor({
  disabled,
  i18n,
  onChange,
  onDelete,
  properties,
  rule
}: {
  disabled: boolean;
  i18n: I18nApi;
  onChange: (rule: OntologyConditionalFormattingRule) => void;
  onDelete: () => void;
  properties: ObjectPropertyRow[];
  rule: OntologyConditionalFormattingRule;
}) {
  function changeKind(kind: OntologyConditionalFormattingRule["kind"]) {
    const formatting = { ...rule.formatting };
    if (kind === "always") onChange({ id: rule.id, kind, formatting });
    else if (kind === "math") onChange({ id: rule.id, kind, expression: "", formatting });
    else {
      onChange({
        id: rule.id,
        kind,
        propertyId: properties[0]?.id ?? "",
        operator: "equals",
        operand: { kind: "constant", value: "" },
        formatting
      });
    }
  }

  function updateFormatting(patch: Partial<OntologyConditionalFormattingRule["formatting"]>) {
    onChange({ ...rule, formatting: { ...rule.formatting, ...patch } });
  }

  return (
    <section className="conditional-formatting-rule">
      <div className="property-editor-section-heading">
        <strong>{rule.id}</strong>
        <Button
          aria-label={i18n.t("detail.deleteConditionalRule")}
          disabled={disabled}
          icon="trash"
          minimal
          small
          onClick={onDelete}
        />
      </div>
      <label className="property-editor-field">
        <span>{i18n.t("detail.ruleType")}</span>
        <HTMLSelect
          disabled={disabled}
          fill
          value={rule.kind}
          onChange={(event) => changeKind(event.currentTarget.value as OntologyConditionalFormattingRule["kind"])}
        >
          <option value="standard">{i18n.t("detail.ruleType.standard")}</option>
          <option value="always">{i18n.t("detail.ruleType.always")}</option>
          <option value="math">{i18n.t("detail.ruleType.math")}</option>
        </HTMLSelect>
      </label>
      {rule.kind === "standard" ? (
        <>
          <label className="property-editor-field">
            <span>{i18n.t("detail.ruleProperty")}</span>
            <HTMLSelect
              disabled={disabled}
              fill
              value={rule.propertyId}
              onChange={(event) => onChange({ ...rule, propertyId: event.currentTarget.value })}
            >
              {properties.filter((property) => !property.derived).map((property) => (
                <option key={property.id} value={property.id}>{property.name}</option>
              ))}
            </HTMLSelect>
          </label>
          <label className="property-editor-field">
            <span>{i18n.t("detail.ruleOperator")}</span>
            <HTMLSelect
              disabled={disabled}
              fill
              value={rule.operator}
              onChange={(event) => onChange({
                ...rule,
                operator: event.currentTarget.value as OntologyConditionalFormattingOperator
              })}
            >
              {(["equals", "not_equals", "greater_than", "greater_than_or_equal", "less_than", "less_than_or_equal", "contains", "is_empty"] as const)
                .map((operator) => (
                  <option key={operator} value={operator}>{i18n.t(`detail.ruleOperator.${operator}`)}</option>
                ))}
            </HTMLSelect>
          </label>
          {rule.operator !== "is_empty" ? (
            <>
              <label className="property-editor-field">
                <span>{i18n.t("detail.compareAgainst")}</span>
                <HTMLSelect
                  disabled={disabled}
                  fill
                  value={rule.operand?.kind ?? "constant"}
                  onChange={(event) => onChange({
                    ...rule,
                    operand: event.currentTarget.value === "property"
                      ? { kind: "property", propertyId: properties[0]?.id ?? "" }
                      : { kind: "constant", value: "" }
                  })}
                >
                  <option value="constant">{i18n.t("detail.compareAgainst.constant")}</option>
                  <option value="property">{i18n.t("detail.compareAgainst.property")}</option>
                </HTMLSelect>
              </label>
              {rule.operand?.kind === "property" ? (
                <label className="property-editor-field">
                  <span>{i18n.t("detail.comparisonProperty")}</span>
                  <HTMLSelect
                    disabled={disabled}
                    fill
                    value={rule.operand.propertyId}
                    onChange={(event) => onChange({
                      ...rule,
                      operand: { kind: "property", propertyId: event.currentTarget.value }
                    })}
                  >
                    {properties.filter((property) => !property.derived).map((property) => (
                      <option key={property.id} value={property.id}>{property.name}</option>
                    ))}
                  </HTMLSelect>
                </label>
              ) : (
                <ValueFormattingInput
                  disabled={disabled}
                  label={i18n.t("detail.comparisonValue")}
                  value={String(rule.operand?.value ?? "")}
                  onChange={(value) => onChange({ ...rule, operand: { kind: "constant", value } })}
                />
              )}
            </>
          ) : null}
          <div className="property-editor-switch-row">
            <span>{i18n.t("detail.negateRule")}</span>
            <Switch
              checked={Boolean(rule.negate)}
              disabled={disabled}
              onChange={(event) => onChange({ ...rule, negate: event.currentTarget.checked })}
            />
          </div>
        </>
      ) : null}
      {rule.kind === "math" ? (
        <>
          <ValueFormattingInput
            disabled={disabled}
            label={i18n.t("detail.mathExpression")}
            value={rule.expression}
            onChange={(expression) => onChange({ ...rule, expression })}
          />
          <div className="property-editor-switch-row">
            <span>{i18n.t("detail.negateRule")}</span>
            <Switch
              checked={Boolean(rule.negate)}
              disabled={disabled}
              onChange={(event) => onChange({ ...rule, negate: event.currentTarget.checked })}
            />
          </div>
        </>
      ) : null}
      <label className="property-editor-field">
        <span>{i18n.t("detail.formattingIntent")}</span>
        <HTMLSelect
          disabled={disabled}
          fill
          value={rule.formatting.intent ?? "none"}
          onChange={(event) => updateFormatting({
            intent: event.currentTarget.value as NonNullable<typeof rule.formatting.intent>
          })}
        >
          {(["none", "primary", "success", "warning", "danger"] as const).map((intent) => (
            <option key={intent} value={intent}>{i18n.t(`detail.formattingIntent.${intent}`)}</option>
          ))}
        </HTMLSelect>
      </label>
      <ValueFormattingInput
        disabled={disabled}
        label={i18n.t("detail.customColor")}
        value={rule.formatting.color ?? ""}
        onChange={(color) => updateFormatting({ color: color || undefined })}
      />
      <label className="property-editor-field">
        <span>{i18n.t("detail.alignment")}</span>
        <HTMLSelect
          disabled={disabled}
          fill
          value={rule.formatting.alignment ?? "left"}
          onChange={(event) => updateFormatting({
            alignment: event.currentTarget.value as NonNullable<typeof rule.formatting.alignment>
          })}
        >
          {(["left", "center", "right"] as const).map((alignment) => (
            <option key={alignment} value={alignment}>{i18n.t(`detail.alignment.${alignment}`)}</option>
          ))}
        </HTMLSelect>
      </label>
    </section>
  );
}

function nextConditionalFormattingRuleId(
  propertyId: string,
  rules: readonly OntologyConditionalFormattingRule[]
): string {
  const ids = new Set(rules.map((rule) => rule.id));
  let index = rules.length + 1;
  while (ids.has(`${propertyId}-format-${index}`)) index += 1;
  return `${propertyId}-format-${index}`;
}

function ValueFormattingInput({
  disabled = false,
  label,
  onChange,
  value
}: {
  disabled?: boolean;
  label: string;
  onChange: (value: string) => void;
  value: string;
}) {
  return (
    <label className="property-editor-field">
      <span>{label}</span>
      <InputGroup disabled={disabled} value={value} onChange={(event) => onChange(event.currentTarget.value)} />
    </label>
  );
}

function parseFixedValues(value: string): Array<{ value: number; label: string }> {
  return value.split("\n").flatMap((line) => {
    const separator = line.indexOf("=");
    if (separator < 1) return [];
    const numericValue = Number(line.slice(0, separator).trim());
    const label = line.slice(separator + 1).trim();
    return Number.isFinite(numericValue) && label ? [{ value: numericValue, label }] : [];
  });
}

function serializeFixedValues(values: Array<{ value: number; label: string }> | undefined): string {
  return values?.map((entry) => `${entry.value}=${entry.label}`).join("\n") ?? "";
}

function valueFormattingPreview(formatting: OntologyPropertyValueFormatting, locale: string): string {
  if (formatting.kind === "foundry_id") return "Ada Lovelace";
  if (formatting.kind === "resource_rid") return "Dataset · Port movements";
  if (formatting.kind === "artifact_gid") return "Artifact · Vessel report";
  if (formatting.kind === "date_time") {
    const date = new Date("2026-07-25T08:24:00.000Z");
    if (formatting.style === "iso_instant") return date.toISOString();
    if (formatting.style === "relative") {
      return new Intl.RelativeTimeFormat(locale, { numeric: "always" }).format(-8, "minute");
    }
    const timeZone = formatting.timeZone && formatting.timeZone !== "viewer"
      ? formatting.timeZone
      : undefined;
    try {
      if (formatting.style === "date") {
        return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone }).format(date);
      }
      if (formatting.style === "time") {
        return new Intl.DateTimeFormat(locale, { timeStyle: "short", timeZone }).format(date);
      }
      return new Intl.DateTimeFormat(locale, {
        dateStyle: formatting.style === "date_time_long" ? "full" : "medium",
        timeStyle: formatting.style === "date_time_long" ? "long" : "short",
        timeZone
      }).format(date);
    } catch {
      return date.toISOString();
    }
  }
  if (formatting.kind !== "numeric") return formatting.kind;
  if (formatting.style === "fixed_values") {
    return formatting.fixedValues?.[0]?.label ?? "—";
  }
  const sample = formatting.style === "percentage" ? 0.42 : 123456.789;
  const options: Intl.NumberFormatOptions = {
    notation: formatting.notation ?? "standard",
    useGrouping: formatting.useGrouping !== false
  };
  if (formatting.style === "currency") {
    options.style = "currency";
    options.currency = formatting.currencyCode || "USD";
  } else if (formatting.style === "percentage") {
    options.style = "percent";
  }
  let rendered: string;
  try {
    rendered = new Intl.NumberFormat(locale, options).format(sample);
  } catch {
    rendered = String(sample);
  }
  if (formatting.style === "unit") rendered = `${rendered} ${formatting.unit || "kg"}`;
  if (formatting.style === "prefix_suffix") {
    rendered = `${formatting.prefix ?? ""}${rendered}${formatting.suffix ?? ""}`;
  }
  return rendered;
}

function StructFieldsEditor({
  disabled,
  fields,
  i18n,
  sharedProperties,
  sourceColumns,
  onChange
}: {
  disabled: boolean;
  fields: OntologyStructFieldDefinition[];
  i18n: I18nApi;
  sharedProperties: SharedProperty[];
  sourceColumns: ObjectSourceColumn[];
  onChange: (fields: OntologyStructFieldDefinition[]) => void;
}) {
  const updateField = (index: number, patch: Partial<OntologyStructFieldDefinition>) => {
    onChange(fields.map((field, candidateIndex) => {
      if (candidateIndex !== index) return field;
      const apiNameChanged = patch.apiName !== undefined && patch.apiName !== field.apiName;
      return { ...field, ...patch, ...(apiNameChanged ? { rid: undefined } : {}) };
    }));
  };
  const addField = () => {
    const usedIds = new Set(fields.map((field) => field.id));
    let ordinal = fields.length + 1;
    let id = `field_${ordinal}`;
    while (usedIds.has(id)) id = `field_${++ordinal}`;
    onChange([...fields, { id, apiName: id, label: id, type: "string" }]);
  };
  return (
    <section className="property-editor-config-section property-editor-struct-fields">
      <header>
        <span>
          <h4>{i18n.t("detail.structFields")}</h4>
          <small>{i18n.t("detail.structFieldsDescription")}</small>
        </span>
        <Button disabled={disabled} icon="add" minimal small text={i18n.t("detail.addStructField")} onClick={addField} />
      </header>
      {fields.map((field, index) => {
        const compatibleSharedProperties = sharedProperties.filter((sharedProperty) =>
          normalizedOntologyPhysicalType(sharedProperty.type) === normalizedOntologyPhysicalType(field.type)
        );
        return (
          <div className="property-editor-struct-field" key={field.rid ?? `${field.id}:${index}`}>
            <div className="property-editor-struct-field__header">
              <strong>{displayText(field.label, i18n) ?? field.id}</strong>
              <Tag minimal>{field.type}</Tag>
              <Button
                aria-label={i18n.t("common.delete")}
                disabled={disabled}
                icon="trash"
                intent="danger"
                minimal
                small
                onClick={() => onChange(fields.filter((_, candidateIndex) => candidateIndex !== index))}
              />
            </div>
            <label className="property-editor-field">
              <span>{i18n.t("table.name")}</span>
              <InputGroup disabled={disabled} value={displayText(field.label, i18n) ?? ""} onChange={(event) => updateField(index, { label: event.currentTarget.value })} />
            </label>
            <label className="property-editor-field">
              <span>{i18n.t("detail.apiName")}</span>
              <InputGroup disabled={disabled} value={field.apiName} onChange={(event) => updateField(index, { apiName: event.currentTarget.value })} />
            </label>
            <label className="property-editor-field">
              <span>{i18n.t("detail.type")}</span>
              <HTMLSelect disabled={disabled} fill value={field.type} onChange={(event) => updateField(index, {
                type: event.currentTarget.value as OntologyStructFieldDefinition["type"],
                sharedPropertyId: undefined
              })}>
                {ontologyStructFieldTypes.map((type) => <option key={type} value={type}>{type}</option>)}
              </HTMLSelect>
            </label>
            <label className="property-editor-field">
              <span>{i18n.t("detail.sourceColumn")}</span>
              <HTMLSelect disabled={disabled} fill value={field.sourceField ?? ""} onChange={(event) => updateField(index, { sourceField: event.currentTarget.value || undefined })}>
                <option value="">{i18n.t("common.notAvailable")}</option>
                {sourceColumns.map((column) => <option key={column.sourceField} value={column.sourceField}>{column.sourceField}</option>)}
              </HTMLSelect>
            </label>
            <label className="property-editor-field">
              <span>{i18n.t("managerNav.sharedProperties")}</span>
              <HTMLSelect disabled={disabled} fill value={field.sharedPropertyId ?? ""} onChange={(event) => updateField(index, { sharedPropertyId: event.currentTarget.value || undefined })}>
                <option value="">{i18n.t("common.notAvailable")}</option>
                {compatibleSharedProperties.map((sharedProperty) => (
                  <option key={sharedProperty.id} value={canonicalOntologySharedPropertyId(sharedProperty.id)}>
                    {displayText(sharedProperty.label, i18n) ?? sharedProperty.id}
                  </option>
                ))}
              </HTMLSelect>
            </label>
            <div className="property-editor-switch-row">
              <span>{i18n.t("detail.structMainField")}</span>
              <Switch checked={field.mainField === true} disabled={disabled} onChange={(event) => updateField(index, { mainField: event.currentTarget.checked || undefined })} />
            </div>
            {field.rid ? <PropertyEditorStaticRow label="RID" value={field.rid} /> : null}
          </div>
        );
      })}
      {!fields.length ? <Callout intent="warning">{i18n.t("detail.validation.structFieldsRequired")}</Callout> : null}
    </section>
  );
}

function PropertyEditorSwitchRow({
  checked,
  currentValue,
  disabled,
  label,
  onChange
}: {
  checked: boolean;
  currentValue: string;
  disabled?: boolean;
  label: string;
  onChange: () => void;
}) {
  return (
    <div className="property-editor-switch-row">
      <span>
        {label}
        <small>{currentValue}</small>
      </span>
      <Switch checked={checked} disabled={disabled} innerLabel="Off" innerLabelChecked="On" onChange={() => onChange()} />
    </div>
  );
}

function propertyNameForId(properties: ObjectPropertyRow[], propertyId: string, i18n: I18nApi): string {
  if (!propertyId) return i18n.t("common.notAvailable");
  return properties.find((property) => property.id === propertyId)?.name ?? propertyId;
}

function splitConfigLines(value: string): string[] {
  return value.split(/[\n,]/).map((item) => item.trim()).filter(Boolean);
}

function uniqueConfigLines(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}
