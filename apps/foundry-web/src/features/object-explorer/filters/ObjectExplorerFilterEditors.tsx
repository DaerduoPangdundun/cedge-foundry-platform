import type { PlatformObjectRecord, PlatformObjectPropertyFilterOperator } from "#shared/objects";
import { ontologyPropertyTypeIsNumeric, ontologyPropertyTypeIsTemporal } from "#shared/ontology";
import { HTMLSelect, Icon, InputGroup, Tag } from "@blueprintjs/core";
import type { Locale } from "../../../i18n";
import type { OntologyProperty } from "../../../shared/types";
import type { ObjectExplorerCopy } from "../presentation/objectExplorerCopy";
import type { useObjectExplorerQuery } from "../controllers/useObjectExplorerQuery";
import { objectExplorerFilterOperators, objectExplorerPropertyLabel, type ObjectExplorerRelationOption } from "../domain/objectExplorerFilterModel";
import { operatorLabel, type RelationshipMode } from "./objectExplorerFilterPresentation";

export function PropertyFilterEditor({
  copy,
  locale,
  operator,
  property,
  value,
  onOperatorChange,
  onValueChange
}: {
  copy: ObjectExplorerCopy;
  locale: Locale;
  operator: PlatformObjectPropertyFilterOperator;
  property: OntologyProperty;
  value: string;
  onOperatorChange: (operator: PlatformObjectPropertyFilterOperator) => void;
  onValueChange: (value: string) => void;
}) {
  return (
    <>
      <span className="object-explorer-filter-editor-label">{objectExplorerPropertyLabel(property, locale)}</span>
      <FilterOperatorInput copy={copy} operator={operator} property={property} onChange={onOperatorChange} />
      <label>
        <span>{copy.value}</span>
        <PropertyValueInput copy={copy} property={property} value={value} onChange={onValueChange} />
      </label>
    </>
  );
}
export function RelationshipFilterEditor({
  copy,
  linkedObjectQuery,
  linkedObjectSearch,
  linkedObjectSelections,
  linkedProperties,
  linkedPropertyId,
  locale,
  mode,
  operator,
  relation,
  value,
  onLinkedObjectQueryChange,
  onLinkedObjectToggle,
  onLinkedPropertyChange,
  onModeChange,
  onOperatorChange,
  onValueChange
}: {
  copy: ObjectExplorerCopy;
  linkedObjectQuery: string;
  linkedObjectSearch: ReturnType<typeof useObjectExplorerQuery>;
  linkedObjectSelections: PlatformObjectRecord[];
  linkedProperties: OntologyProperty[];
  linkedPropertyId: string;
  locale: Locale;
  mode: RelationshipMode;
  operator: PlatformObjectPropertyFilterOperator;
  relation: ObjectExplorerRelationOption;
  value: string;
  onLinkedObjectQueryChange: (query: string) => void;
  onLinkedObjectToggle: (record: PlatformObjectRecord) => void;
  onLinkedPropertyChange: (propertyId: string) => void;
  onModeChange: (mode: RelationshipMode) => void;
  onOperatorChange: (operator: PlatformObjectPropertyFilterOperator) => void;
  onValueChange: (value: string) => void;
}) {
  const property = linkedProperties.find((item) => item.id === linkedPropertyId);
  return (
    <>
      <span className="object-explorer-filter-editor-label">{relation.label}</span>
      <label>
        <span>{copy.relationshipCondition}</span>
        <HTMLSelect fill value={mode} onChange={(event) => onModeChange(event.currentTarget.value as RelationshipMode)}>
          <option value="has">{copy.hasLink}</option>
          <option value="not_has">{copy.hasNoLink}</option>
          <option value="linked_property">{copy.linkedProperty}</option>
          <option value="linked_object">{copy.linkedObject}</option>
        </HTMLSelect>
      </label>
      {mode === "linked_property" ? (
        <>
          <label>
            <span>{copy.linkedProperty}</span>
            <HTMLSelect fill value={linkedPropertyId} onChange={(event) => onLinkedPropertyChange(event.currentTarget.value)}>
              <option value="">{copy.selectProperty}</option>
              {linkedProperties.map((item) => (
                <option key={item.id} value={item.id}>{objectExplorerPropertyLabel(item, locale)}</option>
              ))}
            </HTMLSelect>
          </label>
          {property ? (
            <>
              <FilterOperatorInput copy={copy} operator={operator} property={property} onChange={onOperatorChange} />
              <label>
                <span>{copy.value}</span>
                <PropertyValueInput copy={copy} property={property} value={value} onChange={onValueChange} />
              </label>
            </>
          ) : null}
        </>
      ) : mode === "linked_object" ? (
        <div className="object-explorer-linked-object-picker">
          <span>{copy.linkedObject}</span>
          <InputGroup
            leftIcon="search"
            placeholder={copy.searchObjects}
            value={linkedObjectQuery}
            onChange={(event) => onLinkedObjectQueryChange(event.currentTarget.value)}
          />
          {linkedObjectSelections.length ? (
            <div className="object-explorer-linked-object-selected">
              {linkedObjectSelections.map((record) => (
                <Tag key={record.objectId} onRemove={() => onLinkedObjectToggle(record)}>
                  {record.displayName || record.objectId}
                </Tag>
              ))}
            </div>
          ) : null}
          <div className="object-explorer-linked-object-results">
            {linkedObjectSearch.loading ? <small>{copy.searching}</small> : null}
            {linkedObjectSearch.error ? <small className="object-explorer-filter-error">{linkedObjectSearch.error}</small> : null}
            {!linkedObjectSearch.loading && !linkedObjectSearch.error && !linkedObjectSearch.records.length
              ? <small>{copy.noRecords}</small>
              : null}
            {linkedObjectSearch.records.map((record) => {
              const selected = linkedObjectSelections.some((item) => item.objectId === record.objectId);
              return (
                <button
                  className={selected ? "active" : ""}
                  key={record.objectId}
                  onClick={() => onLinkedObjectToggle(record)}
                  type="button"
                >
                  <Icon icon={selected ? "tick" : "cube"} />
                  <span>
                    <strong>{record.displayName || record.objectId}</strong>
                    <small>{record.objectId}</small>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </>
  );
}

function FilterOperatorInput({
  copy,
  operator,
  property,
  onChange
}: {
  copy: ObjectExplorerCopy;
  operator: PlatformObjectPropertyFilterOperator;
  property: OntologyProperty;
  onChange: (operator: PlatformObjectPropertyFilterOperator) => void;
}) {
  return (
    <label>
      <span>{copy.condition}</span>
      <HTMLSelect fill value={operator} onChange={(event) => onChange(event.currentTarget.value as PlatformObjectPropertyFilterOperator)}>
        {objectExplorerFilterOperators(property.type).map((item) => (
          <option key={item} value={item}>{operatorLabel(copy, item)}</option>
        ))}
      </HTMLSelect>
    </label>
  );
}

function PropertyValueInput({
  copy,
  property,
  value,
  onChange
}: {
  copy: ObjectExplorerCopy;
  property: OntologyProperty;
  value: string;
  onChange: (value: string) => void;
}) {
  if (property.type === "boolean") {
    return (
      <HTMLSelect fill value={value} onChange={(event) => onChange(event.currentTarget.value)}>
        <option value="true">{copy.trueValue}</option>
        <option value="false">{copy.falseValue}</option>
      </HTMLSelect>
    );
  }
  if (property.enumValues?.length) {
    return (
      <HTMLSelect fill value={value} onChange={(event) => onChange(event.currentTarget.value)}>
        {property.enumValues.map((enumValue) => <option key={enumValue} value={enumValue}>{enumValue}</option>)}
      </HTMLSelect>
    );
  }
  return (
    <InputGroup
      placeholder={copy.filterValuePlaceholder}
      type={ontologyPropertyTypeIsNumeric(property.type) ? "number" : ontologyPropertyTypeIsTemporal(property.type) ? "datetime-local" : "text"}
      value={value}
      onChange={(event) => onChange(event.currentTarget.value)}
    />
  );
}
