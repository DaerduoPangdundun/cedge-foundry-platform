import { Button, HTMLSelect, Icon, InputGroup, Tag, type IconName } from "@blueprintjs/core";
import {
  ontologyCanonicalPropertyTypes,
  ontologyStructFieldTypes,
  type OntologyArrayItemType
} from "#shared/ontology";
import type { I18nApi } from "../../../i18n";
import { useI18n } from "../../../i18n/context";
import type { CreateObjectTypeProperty, ValueType } from "../../../shared/types";

const propertyTypeIcons: Record<string, IconName> = {
  array: "array",
  attachment: "paperclip",
  boolean: "tick-circle",
  byte: "numerical",
  cipher: "lock",
  date: "calendar",
  decimal: "numerical",
  double: "numerical",
  datetime: "time",
  enum: "tag",
  float: "numerical",
  geopoint: "map-marker",
  geoshape: "polygon-filter",
  geotemporal_series: "timeline-events",
  integer: "numerical",
  long: "numerical",
  marking: "shield",
  media_reference: "media",
  number: "numerical",
  object: "cube",
  short: "numerical",
  string: "citation",
  struct: "cube",
  time_series: "series-configuration",
  timestamp: "time",
  vector: "vector"
};

export const createObjectTypePropertyTypeOptions = ontologyCanonicalPropertyTypes;
const arrayItemTypeOptions = ontologyCanonicalPropertyTypes.filter(
  (type) => type !== "array" && type !== "vector" && type !== "time_series"
) as readonly OntologyArrayItemType[];

export function createObjectTypePropertySourceDisplay(
  property: Pick<CreateObjectTypeProperty, "sourceField">,
  i18n: I18nApi
): { hasSourceField: boolean; label: string } {
  const sourceField = property.sourceField?.trim();
  return sourceField
    ? { hasSourceField: true, label: sourceField }
    : { hasSourceField: false, label: i18n.t("objectWizard.userInputActions") };
}

export function createObjectTypePropertyTypeIcon(type: string | undefined): IconName {
  return propertyTypeIcons[type?.trim().toLowerCase() ?? ""] ?? propertyTypeIcons.string;
}

export function CreateObjectTypePropertiesTable({
  primaryKeyId,
  properties,
  titlePropertyId,
  onAddProperty,
  onPropertyChange,
  onRemoveProperty
}: {
  primaryKeyId: string;
  properties: CreateObjectTypeProperty[];
  valueTypes?: ValueType[];
  titlePropertyId: string;
  onAddProperty: () => void;
  onPropertyChange: (index: number, patch: Partial<CreateObjectTypeProperty>) => void;
  onRemoveProperty: (index: number) => void;
}) {
  const i18n = useI18n();

  return (
    <div className="object-wizard-properties-table">
      <div className="object-wizard-properties-panel">
        <div className="object-wizard-property-head">
          <span>{i18n.t("objectWizard.source")}</span>
          <span>{i18n.t("objectWizard.propertyName")}</span>
        </div>
        {properties.map((property, index) => {
          const sourceDisplay = createObjectTypePropertySourceDisplay(property, i18n);
          return (
            <div className="object-wizard-property-row" key={`property-row-${index}`}>
              <div className={`object-wizard-source-cell${sourceDisplay.hasSourceField ? "" : " is-user-input"}`}>
                <Icon icon={sourceDisplay.hasSourceField ? "th" : "user"} />
                {sourceDisplay.hasSourceField ? <Icon icon="chevron-right" /> : null}
                <span>{sourceDisplay.label}</span>
              </div>
              <div className="object-wizard-property-cell">
                <HTMLSelect aria-label={i18n.t("objectWizard.propertyType")} value={property.type} onChange={(event) => onPropertyChange(index, { type: event.currentTarget.value })}>
                  {createObjectTypePropertyTypeOptions.map((type) => (
                    <option key={type} value={type}>{formatCreateObjectTypePropertyTypeLabel(type)}</option>
                  ))}
                </HTMLSelect>
                <span className="object-wizard-property-type-icon" aria-hidden="true">
                  <Icon icon={createObjectTypePropertyTypeIcon(property.type)} />
                  <Icon icon="caret-down" />
                </span>
                <InputGroup value={property.id} onChange={(event) => onPropertyChange(index, { id: event.currentTarget.value })} />
                {property.id === primaryKeyId ? <Tag className="object-wizard-primary-tag" minimal>{i18n.t("objectWizard.primaryKey")}</Tag> : null}
                {property.id === titlePropertyId ? <Tag className="object-wizard-title-tag" minimal>{i18n.t("objectWizard.titleProperty")}</Tag> : null}
                {property.type === "array" ? (
                  <HTMLSelect
                    aria-label={i18n.t("objectWizard.arrayItemType")}
                    value={property.arrayItemType ?? ""}
                    onChange={(event) => onPropertyChange(index, {
                      arrayItemType: event.currentTarget.value as OntologyArrayItemType
                    })}
                  >
                    <option value="">{i18n.t("objectWizard.selectArrayItemType")}</option>
                    {arrayItemTypeOptions.map((type) => (
                      <option key={type} value={type}>{formatCreateObjectTypePropertyTypeLabel(type)}</option>
                    ))}
                  </HTMLSelect>
                ) : null}
                {property.type === "struct" || (property.type === "array" && property.arrayItemType === "struct") ? (
                  <div className="object-wizard-struct-fields">
                    {(property.structFields ?? []).map((field, fieldIndex) => (
                      <div className="object-wizard-struct-field" key={`${field.id}:${fieldIndex}`}>
                        <InputGroup
                          aria-label={i18n.t("detail.apiName")}
                          value={field.apiName}
                          onChange={(event) => onPropertyChange(index, {
                            structFields: property.structFields?.map((candidate, candidateIndex) => candidateIndex === fieldIndex
                              ? { ...candidate, id: event.currentTarget.value, apiName: event.currentTarget.value, label: event.currentTarget.value, rid: undefined }
                              : candidate)
                          })}
                        />
                        <HTMLSelect
                          aria-label={i18n.t("detail.type")}
                          value={field.type}
                          onChange={(event) => onPropertyChange(index, {
                            structFields: property.structFields?.map((candidate, candidateIndex) => candidateIndex === fieldIndex
                              ? { ...candidate, type: event.currentTarget.value as typeof candidate.type }
                              : candidate)
                          })}
                        >
                          {ontologyStructFieldTypes.map((type) => <option key={type} value={type}>{formatCreateObjectTypePropertyTypeLabel(type)}</option>)}
                        </HTMLSelect>
                        <Button
                          aria-label={i18n.t("common.delete")}
                          disabled={(property.structFields?.length ?? 0) <= 1}
                          icon="trash"
                          minimal
                          onClick={() => onPropertyChange(index, { structFields: property.structFields?.filter((_, candidateIndex) => candidateIndex !== fieldIndex) })}
                        />
                      </div>
                    ))}
                    <Button
                      icon="add"
                      minimal
                      small
                      text={i18n.t("detail.addStructField")}
                      onClick={() => {
                        const id = nextStructFieldId(property.structFields?.map((field) => field.id) ?? []);
                        onPropertyChange(index, {
                          structFields: [...(property.structFields ?? []), { id, apiName: id, label: id, type: "string" }],
                          structTypeId: undefined
                        });
                      }}
                    />
                  </div>
                ) : null}
                {property.type === "media_reference" ? (
                  <input
                    aria-label={i18n.t("objectWizard.mediaSourceRid")}
                    placeholder={i18n.t("objectWizard.mediaSourceRid")}
                    value={property.mediaSourceRid ?? ""}
                    onChange={(event) => onPropertyChange(index, { mediaSourceRid: event.currentTarget.value })}
                  />
                ) : null}
              </div>
              <Button disabled={properties.length === 1} icon="trash" minimal onClick={() => onRemoveProperty(index)} />
            </div>
          );
        })}
      </div>
      <Button className="object-wizard-property-action" icon="add" minimal onClick={onAddProperty}>
        {i18n.t("objectWizard.addProperty")}
      </Button>
    </div>
  );
}

function nextStructFieldId(ids: string[]): string {
  const used = new Set(ids);
  let ordinal = ids.length + 1;
  let id = `field_${ordinal}`;
  while (used.has(id)) id = `field_${++ordinal}`;
  return id;
}

export function formatCreateObjectTypePropertyTypeLabel(type: string): string {
  return type
    .split("_")
    .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join(" ");
}
