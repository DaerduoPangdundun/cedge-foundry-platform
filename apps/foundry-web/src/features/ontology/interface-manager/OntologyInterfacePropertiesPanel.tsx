import {
  Callout,
  Button,
  ButtonGroup,
  FormGroup,
  HTMLSelect,
  Icon,
  InputGroup,
  Switch,
  Tag,
  TextArea
} from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import {
  ontologySharedPropertyIdsEqual,
  normalizedOntologyPhysicalType,
  ontologyPropertyRenderHints,
  ontologyWritablePropertyTypes,
  type OntologyInterfacePropertyRequirement,
  type OntologyPropertyRenderHint,
  type OntologyPropertyType,
  type OntologyTypeDisplayVisibility
} from "#shared/ontology";
import type { OntologyInterface, OntologyRegistryResponse, ValueType } from "../../../shared/types";
import { useI18n } from "../../../i18n/context";
import {
  interfacePropertyIdentifiersConflict,
  type InterfaceContract
} from "./OntologyInterfaceModel";
import { apiName, displayText, sharedPropertyOptionLabel } from "./OntologyInterfaceUi";
import type { InterfaceCopy } from "./ontologyInterfaceCopy";

type PropertyEditorTab = "general" | "display" | "interaction";
export const newInterfacePropertySelectionId = "__new__";

export function interfacePropertyValueTypeIsCompatible(
  property: OntologyInterfacePropertyRequirement,
  valueTypes: ValueType[]
): boolean {
  if (!property.valueTypeId) return true;
  const valueType = valueTypes.find((candidate) => candidate.id === property.valueTypeId);
  return !valueType
    || normalizedOntologyPhysicalType(valueType.baseType) === normalizedOntologyPhysicalType(property.type ?? "");
}

export type InterfacePropertyContractIssues = {
  valueTypeIncompatible: boolean;
  sharedPropertyIncompatible: boolean;
  valueTypeSharedMismatch: boolean;
};

export function interfacePropertyContractIssues(
  property: OntologyInterfacePropertyRequirement,
  registry: OntologyRegistryResponse
): InterfacePropertyContractIssues {
  const selectedValueType = property.valueTypeId
    ? (registry.valueTypes ?? []).find((valueType) => valueType.id === property.valueTypeId)
    : undefined;
  const selectedSharedProperty = property.sharedPropertyId
    ? (registry.sharedProperties ?? []).find((sharedProperty) =>
      ontologySharedPropertyIdsEqual(sharedProperty.id, property.sharedPropertyId!))
    : undefined;
  return {
    valueTypeIncompatible: Boolean(selectedValueType)
      && normalizedOntologyPhysicalType(selectedValueType!.baseType) !== normalizedOntologyPhysicalType(property.type ?? ""),
    sharedPropertyIncompatible: Boolean(selectedSharedProperty)
      && normalizedOntologyPhysicalType(selectedSharedProperty!.type) !== normalizedOntologyPhysicalType(property.type ?? ""),
    valueTypeSharedMismatch: Boolean(selectedValueType && selectedSharedProperty?.valueTypeId)
      && selectedValueType!.id !== selectedSharedProperty!.valueTypeId
  };
}

export function interfacePropertyValueTypeOptions(
  property: OntologyInterfacePropertyRequirement,
  valueTypes: ValueType[],
  locale: string,
  emptyLabel = "—"
): Array<{ label: string; value: string }> {
  const currentId = property.valueTypeId;
  const options = valueTypes
    .filter((valueType) => normalizedOntologyPhysicalType(valueType.baseType) === normalizedOntologyPhysicalType(property.type ?? "")
      || valueType.id === currentId)
    .map((valueType) => ({
      label: `${displayText(valueType.label, locale) || valueType.apiName || valueType.id} (${valueType.id})`,
      value: valueType.id
    }));
  if (currentId && !options.some((option) => option.value === currentId)) {
    options.push({ label: `${currentId} (current)`, value: currentId });
  }
  options.unshift({ label: emptyLabel, value: "" });
  return options;
}

export function interfacePropertyWithBaseType(
  property: OntologyInterfacePropertyRequirement,
  nextType: OntologyPropertyType,
  registry: OntologyRegistryResponse
): OntologyInterfacePropertyRequirement {
  const selectedValueType = property.valueTypeId
    ? (registry.valueTypes ?? []).find((valueType) => valueType.id === property.valueTypeId)
    : undefined;
  const selectedSharedProperty = property.sharedPropertyId
    ? (registry.sharedProperties ?? []).find((sharedProperty) =>
      ontologySharedPropertyIdsEqual(sharedProperty.id, property.sharedPropertyId!))
    : undefined;
  return {
    ...property,
    type: nextType,
    ...(selectedValueType
      && normalizedOntologyPhysicalType(selectedValueType.baseType) !== normalizedOntologyPhysicalType(nextType)
      ? { valueTypeId: undefined }
      : {}),
    ...(selectedSharedProperty
      && normalizedOntologyPhysicalType(selectedSharedProperty.type) !== normalizedOntologyPhysicalType(nextType)
      ? { sharedPropertyId: undefined }
      : {})
  };
}

export function interfacePropertyForSelection(
  selectedId: string | null,
  properties: OntologyInterfacePropertyRequirement[]
): OntologyInterfacePropertyRequirement | null | undefined {
  if (!selectedId || selectedId === newInterfacePropertySelectionId) return undefined;
  return properties.find((property) => property.propertyId === selectedId) ?? null;
}

export function interfacePropertyConflict(
  draft: OntologyInterfacePropertyRequirement | null,
  selectedId: string | null,
  properties: OntologyInterfacePropertyRequirement[]
): "propertyId" | "apiName" | null {
  if (!draft) return null;
  const propertyId = draft.propertyId.trim();
  const apiName = draft.apiName?.trim() ?? "";
  const otherProperties = properties.filter((property) =>
    selectedId === newInterfacePropertySelectionId || property.propertyId !== selectedId
  );
  if (propertyId && otherProperties.some((property) =>
    property.propertyId.trim() === propertyId
    || ontologySharedPropertyIdsEqual(property.propertyId, propertyId)
    || ontologySharedPropertyIdsEqual(property.sharedPropertyId, propertyId)
  )) {
    return "propertyId";
  }
  if (apiName && otherProperties.some((property) => (property.apiName || property.propertyId).trim() === apiName)) {
    return "apiName";
  }
  return null;
}

export function InterfacePropertiesPanel({
  canEdit,
  contract,
  copy,
  ontologyInterface,
  registry,
  saving,
  onSave
}: {
  canEdit: boolean;
  contract: InterfaceContract;
  copy: InterfaceCopy;
  ontologyInterface: OntologyInterface;
  registry: OntologyRegistryResponse;
  saving: boolean;
  onSave: (requirements: OntologyInterfacePropertyRequirement[]) => Promise<void>;
}) {
  const i18n = useI18n();
  const zh = i18n.locale === "zh-CN";
  const ownProperties = useMemo(
    () => ontologyInterface.propertyRequirements ?? [],
    [ontologyInterface.propertyRequirements]
  );
  const ownIds = useMemo(
    () => new Set(ownProperties.map((property) => property.propertyId)),
    [ownProperties]
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<OntologyInterfacePropertyRequirement | null>(null);
  const [editorTab, setEditorTab] = useState<PropertyEditorTab>("general");
  const [query, setQuery] = useState("");
  const propertyConflict = interfacePropertyConflict(draft, selectedId, contract.propertyRequirements);
  const propertyContractIssues = draft ? interfacePropertyContractIssues(draft, registry) : undefined;
  const contractIssuePresent = Boolean(propertyContractIssues && Object.values(propertyContractIssues).some(Boolean));
  const visibleProperties = contract.propertyRequirements.filter((property) => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) return true;
    return [
      property.propertyId,
      property.apiName,
      displayText(property.label, i18n.locale),
      displayText(property.description, i18n.locale)
    ].filter(Boolean).join(" ").toLowerCase().includes(normalizedQuery);
  });

  useEffect(() => {
    const selected = interfacePropertyForSelection(selectedId, ownProperties);
    if (selected === undefined) return;
    if (selected === null) {
      setSelectedId(null);
      setDraft(null);
      return;
    }
    setDraft({ ...selected, apiName: selected.apiName || selected.propertyId });
  }, [ontologyInterface.id, ownProperties, selectedId]);

  const selectProperty = (property: OntologyInterfacePropertyRequirement) => {
    if (!ownIds.has(property.propertyId)) return;
    setSelectedId(property.propertyId);
    setDraft({ ...property, apiName: property.apiName || property.propertyId });
    setEditorTab("general");
  };

  const startNewProperty = () => {
    const property: OntologyInterfacePropertyRequirement = {
      propertyId: "",
      apiName: "",
      label: "",
      description: "",
      type: "string",
      required: false,
      primaryKeyConstraint: "allowed",
      renderHints: [],
      typeClasses: [],
      visibility: "normal"
    };
    setSelectedId(newInterfacePropertySelectionId);
    setDraft(property);
    setEditorTab("general");
  };

  const saveDraft = async () => {
    if (!draft?.propertyId.trim() || !draft.apiName?.trim() || propertyConflict) return;
    const requirements = selectedId === newInterfacePropertySelectionId
      ? [...ownProperties, draft]
      : ownProperties.map((property) => property.propertyId === selectedId ? draft : property);
    await onSave(requirements);
    setSelectedId(draft.propertyId);
  };

  const removeDraft = async () => {
    if (!draft || selectedId === newInterfacePropertySelectionId) {
      setSelectedId(null);
      setDraft(null);
      return;
    }
    await onSave(ownProperties.filter((property) => property.propertyId !== selectedId));
    setSelectedId(null);
    setDraft(null);
  };

  const addSharedProperty = async (sharedPropertyId: string) => {
    const shared = registry.sharedProperties?.find((property) =>
      ontologySharedPropertyIdsEqual(property.id, sharedPropertyId)
    );
    if (!shared) return;
    if (interfacePropertyIdentifiersConflict(
      shared.id,
      shared.apiName || shared.id,
      contract.propertyRequirements
    )) return;
    await onSave([...ownProperties, {
      propertyId: shared.id,
      apiName: shared.apiName || shared.id,
      label: shared.label,
      description: shared.description,
      type: shared.type,
      required: false,
      sharedPropertyId: shared.id,
      valueTypeId: shared.valueTypeId,
      visibility: "normal"
    }]);
  };

  return (
    <div className={`ontology-interface-properties-workspace${canEdit && draft ? " has-editor" : ""}`}>
      <section className="ontology-interface-properties-table">
        <header className="ontology-interface-properties-toolbar">
          <strong>{copy.properties} <Tag minimal>{contract.propertyRequirements.length}</Tag></strong>
          {canEdit ? (
            <>
              <Button disabled={saving} icon="plus" minimal text={copy.newProperty} onClick={startNewProperty} />
              <Tag minimal intent="primary">{copy.recommended}</Tag>
              <HTMLSelect
                aria-label={copy.addSharedProperty}
                disabled={saving}
                value=""
                onChange={(event) => void addSharedProperty(event.currentTarget.value).catch(() => undefined)}
              >
                <option value="">{copy.addSharedProperty}</option>
                {(registry.sharedProperties ?? [])
                  .filter((shared) => !interfacePropertyIdentifiersConflict(
                    shared.id,
                    shared.apiName || shared.id,
                    contract.propertyRequirements
                  ))
                  .map((shared) => (
                    <option key={shared.id} value={shared.id}>
                      {sharedPropertyOptionLabel(shared, i18n.locale)}
                    </option>
                  ))}
              </HTMLSelect>
            </>
          ) : null}
          <InputGroup
            aria-label={zh ? "筛选" : "Filter"}
            leftIcon="search"
            placeholder={zh ? "搜索属性" : "Search properties"}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
        </header>
        <div className="ontology-interface-properties-columns">
          <span>{zh ? "名称" : "Name"}</span>
          <span>{zh ? "可选性" : "Optionality"}</span>
          <span>{copy.visibility}</span>
          {canEdit ? <Icon icon="cog" /> : null}
        </div>
        <div className="ontology-interface-properties-rows">
          {visibleProperties.map((property) => {
            const inherited = !ownIds.has(property.propertyId);
            const editable = canEdit && !inherited;
            const active = editable && selectedId === property.propertyId;
            return (
              <div
                aria-disabled={editable ? saving : undefined}
                className={active ? "ontology-interface-property-table-row is-active" : "ontology-interface-property-table-row"}
                key={property.propertyId}
                role={editable ? "button" : undefined}
                tabIndex={editable && !saving ? 0 : undefined}
                onClick={editable && !saving ? () => selectProperty(property) : undefined}
                onKeyDown={editable && !saving ? (event) => {
                  if (event.currentTarget === event.target && (event.key === "Enter" || event.key === " ")) {
                    event.preventDefault();
                    selectProperty(property);
                  }
                } : undefined}
              >
                <span>
                  <Icon icon="citation" />
                  <strong>{displayText(property.label, i18n.locale) || property.propertyId}</strong>
                  {inherited ? <Tag minimal>{copy.inherited}</Tag> : null}
                </span>
                <Tag minimal intent={property.required ? "none" : "primary"}>
                  {property.required ? copy.required : copy.optional}
                </Tag>
                <Tag icon="eye-open" minimal intent="primary">
                  {visibilityLabel(property.visibility ?? "normal", zh)}
                </Tag>
                {editable ? <Button
                  aria-label={zh ? "属性操作" : "Property actions"}
                  disabled={saving}
                  icon="more"
                  minimal
                  onClick={(event) => {
                    event.stopPropagation();
                    selectProperty(property);
                  }}
                /> : null}
              </div>
            );
          })}
        </div>
      </section>

      {canEdit && draft ? (
        <aside className="ontology-interface-property-side-panel">
          <header>
            <Icon icon="properties" />
            <span>
              <Icon icon="citation" />
              <strong>{displayText(draft.label, i18n.locale) || (zh ? "新建属性" : "New property")}</strong>
            </span>
              <Button
                aria-label={copy.remove}
                disabled={saving}
                icon="trash"
              intent="danger"
              minimal
              onClick={() => void removeDraft().catch(() => undefined)}
            />
            <Button aria-label={copy.close} disabled={saving} icon="cross" minimal onClick={() => {
              setDraft(null);
              setSelectedId(null);
            }} />
          </header>
          <nav aria-label={zh ? "属性配置" : "Property configuration"}>
            {([
              ["general", zh ? "常规" : "General"],
              ["display", zh ? "显示" : "Display"],
              ["interaction", zh ? "交互" : "Interaction"]
            ] as Array<[PropertyEditorTab, string]>).map(([id, label]) => (
              <Button
                active={editorTab === id}
                disabled={saving}
                key={id}
                minimal
                text={label}
                onClick={() => setEditorTab(id)}
              />
            ))}
          </nav>
          <fieldset
            className="ontology-interface-property-side-panel__fieldset"
            disabled={saving}
            style={{ border: 0, margin: 0, minInlineSize: 0, padding: 0 }}
          >
          <div className="ontology-interface-property-side-panel__body">
            {editorTab === "general" ? (
              <PropertyGeneralEditor
                conflict={propertyConflict}
                copy={copy}
                draft={draft}
                registry={registry}
                zh={zh}
                onChange={setDraft}
              />
            ) : null}
            {editorTab === "display" ? (
              <PropertyDisplayEditor draft={draft} zh={zh} onChange={setDraft} />
            ) : null}
            {editorTab === "interaction" ? (
              <PropertyInteractionEditor draft={draft} zh={zh} onChange={setDraft} />
            ) : null}
          </div>
          </fieldset>
          <footer>
            <span>{selectedId === newInterfacePropertySelectionId ? "RID —" : `RID ${ontologyInterface.id}.${draft.propertyId}`}</span>
            <Button
              disabled={saving || !draft.propertyId.trim() || !draft.apiName?.trim() || Boolean(propertyConflict) || contractIssuePresent}
              intent="primary"
              loading={saving}
              text={copy.saveChanges}
              onClick={() => void saveDraft().catch(() => undefined)}
            />
          </footer>
        </aside>
      ) : null}
    </div>
  );
}

function PropertyGeneralEditor({
  conflict,
  copy,
  draft,
  registry,
  zh,
  onChange
}: {
  conflict: "propertyId" | "apiName" | null;
  copy: InterfaceCopy;
  draft: OntologyInterfacePropertyRequirement;
  registry: OntologyRegistryResponse;
  zh: boolean;
  onChange: (draft: OntologyInterfacePropertyRequirement) => void;
}) {
  const i18n = useI18n();
  const valueTypes = registry.valueTypes ?? [];
  const contractIssues = interfacePropertyContractIssues(draft, registry);
  return (
    <>
      <h3>{zh ? "概览" : "Overview"}</h3>
      <FormGroup label={zh ? "名称" : "Name"}>
        <InputGroup
          value={displayText(draft.label, i18n.locale)}
          onChange={(event) => {
            const label = event.currentTarget.value;
            const generated = apiName(label);
            onChange({
              ...draft,
              label,
              ...(!draft.apiName || draft.apiName === apiName(displayText(draft.label, i18n.locale))
                ? { apiName: generated, propertyId: generated }
                : {})
            });
          }}
        />
      </FormGroup>
      <FormGroup label={copy.descriptionOptional}>
        <TextArea
          fill
          value={displayText(draft.description, i18n.locale)}
          onChange={(event) => onChange({ ...draft, description: event.currentTarget.value })}
        />
      </FormGroup>
      <FormGroup label={copy.baseType}>
        <HTMLSelect
          fill
          value={String(draft.type ?? "string")}
          onChange={(event) => onChange(interfacePropertyWithBaseType(
            draft,
            event.currentTarget.value as OntologyPropertyType,
            registry
          ))}
        >
          {ontologyWritablePropertyTypes.map((type) => <option key={type} value={type}>{type}</option>)}
        </HTMLSelect>
      </FormGroup>
      <FormGroup label={copy.valueTypeOptional}>
        <HTMLSelect
          aria-invalid={contractIssues.valueTypeIncompatible || undefined}
          fill
          value={draft.valueTypeId ?? ""}
          onChange={(event) => onChange({ ...draft, valueTypeId: event.currentTarget.value || undefined })}
        >
          {interfacePropertyValueTypeOptions(draft, valueTypes, i18n.locale, copy.valueTypeNone).map((option) => (
            <option key={option.value || "none"} value={option.value}>{option.label}</option>
          ))}
        </HTMLSelect>
        {contractIssues.valueTypeIncompatible ? <Callout icon="error" intent="danger">{copy.valueTypeIncompatible}</Callout> : null}
        {contractIssues.valueTypeSharedMismatch ? <Callout icon="error" intent="danger">{copy.valueTypeSharedMismatch}</Callout> : null}
      </FormGroup>
      {contractIssues.sharedPropertyIncompatible ? (
        <Callout icon="error" intent="danger">{copy.sharedPropertyIncompatible}</Callout>
      ) : null}
      <FormGroup
        helperText={conflict ? copy.duplicatePropertyApiName : undefined}
        intent={conflict ? "danger" : "none"}
        label={copy.apiName}
      >
        <InputGroup
          intent={conflict ? "danger" : "none"}
          value={draft.apiName ?? ""}
          onChange={(event) => onChange({
            ...draft,
            apiName: event.currentTarget.value,
            propertyId: event.currentTarget.value
          })}
        />
      </FormGroup>
      <h3>{zh ? "配置" : "Configuration"}</h3>
      <FormGroup label={zh ? "可选性" : "Optionality"}>
        <HTMLSelect
          value={draft.required ? "required" : "optional"}
          onChange={(event) => onChange({ ...draft, required: event.currentTarget.value === "required" })}
        >
          <option value="required">{copy.required}</option>
          <option value="optional">{copy.optional}</option>
        </HTMLSelect>
      </FormGroup>
      <FormGroup label={zh ? "主键约束" : "Primary key constraint"}>
        <HTMLSelect
          fill
          value={draft.primaryKeyConstraint ?? "allowed"}
          onChange={(event) => onChange({
            ...draft,
            primaryKeyConstraint: event.currentTarget.value as "allowed" | "required" | "forbidden"
          })}
        >
          <option value="allowed">{zh ? "允许成为主键" : "May be a primary key"}</option>
          <option value="required">{zh ? "必须是主键" : "Must be a primary key"}</option>
          <option value="forbidden">{zh ? "不能是主键" : "Cannot be a primary key"}</option>
        </HTMLSelect>
      </FormGroup>
    </>
  );
}

function PropertyDisplayEditor({
  draft,
  zh,
  onChange
}: {
  draft: OntologyInterfacePropertyRequirement;
  zh: boolean;
  onChange: (draft: OntologyInterfacePropertyRequirement) => void;
}) {
  return (
    <>
      <h3>{zh ? "可见性" : "Visibility"}</h3>
      <ButtonGroup fill>
        {(["prominent", "normal", "hidden"] as OntologyTypeDisplayVisibility[]).map((visibility) => (
          <Button
            active={(draft.visibility ?? "normal") === visibility}
            key={visibility}
            text={visibilityLabel(visibility, zh)}
            onClick={() => onChange({ ...draft, visibility })}
          />
        ))}
      </ButtonGroup>
      <h3>{zh ? "渲染提示" : "Render hints"}</h3>
      <div className="ontology-interface-property-options">
        {ontologyPropertyRenderHints.map((hint) => (
          <Switch
            checked={draft.renderHints?.includes(hint) ?? false}
            key={hint}
            label={hint}
            onChange={(event) => onChange({
              ...draft,
              renderHints: toggleValue(draft.renderHints ?? [], hint, event.currentTarget.checked)
            })}
          />
        ))}
      </div>
    </>
  );
}

function PropertyInteractionEditor({
  draft,
  zh,
  onChange
}: {
  draft: OntologyInterfacePropertyRequirement;
  zh: boolean;
  onChange: (draft: OntologyInterfacePropertyRequirement) => void;
}) {
  return (
    <>
      <h3>{zh ? "类型类" : "Type classes"}</h3>
      <p>{zh ? "类型类为应用提供额外的语义元数据。" : "Type classes provide additional semantic metadata to applications."}</p>
      <InputGroup
        placeholder={zh ? "以逗号分隔类型类" : "Comma-separated type classes"}
        value={(draft.typeClasses ?? []).join(", ")}
        onChange={(event) => onChange({
          ...draft,
          typeClasses: event.currentTarget.value.split(",").map((value) => value.trim()).filter(Boolean)
        })}
      />
    </>
  );
}

function visibilityLabel(visibility: OntologyTypeDisplayVisibility, zh: boolean) {
  if (visibility === "prominent") return zh ? "突出" : "Prominent";
  if (visibility === "hidden") return zh ? "隐藏" : "Hidden";
  return zh ? "普通" : "Normal";
}

function toggleValue<T>(values: T[], value: T, checked: boolean): T[] {
  return checked ? [...new Set([...values, value])] : values.filter((item) => item !== value);
}
