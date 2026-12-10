import type {
  PlatformObjectRecord,
  PlatformObjectPropertyFilterOperator
} from "#shared/objects";
import { Button, Icon, InputGroup, Popover, Tag } from "@blueprintjs/core";
import { useMemo, useState } from "react";
import type { Locale } from "../../../i18n";
import type { LinkType, ObjectType, OntologyProperty } from "../../../shared/types";
import type { ObjectExplorerCopy } from "../presentation/objectExplorerCopy";
import { useObjectExplorerQuery } from "../controllers/useObjectExplorerQuery";
import { objectExplorerReadBinding } from "../domain/objectExplorerSelection";
import {
  objectExplorerAddFilterNode,
  objectExplorerFilterTermCount,
  objectExplorerFindFilterGroup,
  objectExplorerFilterValue,
  objectExplorerPropertyLabel,
  objectExplorerRelations,
  objectExplorerRemoveFilterNode,
  objectExplorerSetFilterGroupOperator,
  type ObjectExplorerFilterGroup,
  type ObjectExplorerFilterTerm,
  type ObjectExplorerRelationOption
} from "../domain/objectExplorerFilterModel";

import { FilterGroupStructure } from "./ObjectExplorerFilterGroupStructure";
import { PropertyFilterEditor, RelationshipFilterEditor } from "./ObjectExplorerFilterEditors";
import {
  defaultPropertyValue,
  filterId,
  localizedDescription,
  localizedObjectTypeLabel,
  propertyFilter,
  propertyIcon,
  relationFilter,
  sortedProperties,
  type RelationshipMode
} from "./objectExplorerFilterPresentation";

export function ObjectExplorerFilterBuilder({
  copy,
  filterRoot,
  links,
  locale,
  objectType,
  objectTypes,
  projectId,
  onChange
}: {
  copy: ObjectExplorerCopy;
  filterRoot: ObjectExplorerFilterGroup;
  links: LinkType[];
  locale: Locale;
  objectType: ObjectType;
  objectTypes: ObjectType[];
  projectId?: string;
  onChange: (root: ObjectExplorerFilterGroup) => void;
}) {
  const [itemQuery, setItemQuery] = useState("");
  const [selectedPropertyId, setSelectedPropertyId] = useState("");
  const [selectedRelationId, setSelectedRelationId] = useState("");
  const [relationshipMode, setRelationshipMode] = useState<RelationshipMode>("has");
  const [linkedPropertyId, setLinkedPropertyId] = useState("");
  const [operator, setOperator] = useState<PlatformObjectPropertyFilterOperator>("equals");
  const [value, setValue] = useState("");
  const [linkedObjectQuery, setLinkedObjectQuery] = useState("");
  const [linkedObjectSelections, setLinkedObjectSelections] = useState<PlatformObjectRecord[]>([]);
  const [targetGroupId, setTargetGroupId] = useState(filterRoot.id);
  const targetGroup = objectExplorerFindFilterGroup(filterRoot, targetGroupId) ?? filterRoot;
  const filterCount = objectExplorerFilterTermCount(filterRoot);
  const properties = useMemo(() => sortedProperties(objectType.properties ?? [], locale), [locale, objectType.properties]);
  const relations = useMemo(
    () => objectExplorerRelations(objectType, links, objectTypes, locale, projectId),
    [links, locale, objectType, objectTypes, projectId]
  );
  const query = itemQuery.trim().toLowerCase();
  const visibleProperties = properties.filter((property) =>
    !query || `${property.id} ${objectExplorerPropertyLabel(property, locale)}`.toLowerCase().includes(query)
  );
  const visibleRelations = relations.filter((relation) =>
    !query || `${relation.label} ${relation.linkTypeId}`.toLowerCase().includes(query)
  );
  const selectedProperty = properties.find((property) => property.id === selectedPropertyId);
  const selectedRelation = relations.find((relation) => relation.id === selectedRelationId);
  const linkedProperties = useMemo(
    () => sortedProperties(selectedRelation?.linkedObjectType?.properties ?? [], locale),
    [locale, selectedRelation?.linkedObjectType?.properties]
  );
  const selectedLinkedProperty = linkedProperties.find((property) => property.id === linkedPropertyId);
  const activeValueProperty = selectedProperty ?? selectedLinkedProperty;
  const parsedValue = activeValueProperty ? objectExplorerFilterValue(activeValueProperty.type, value) : null;
  const linkedObjectIds = linkedObjectSelections.map((record) => record.objectId);
  const linkedType = selectedRelation?.linkedObjectType;
  const linkedObjectSearch = useObjectExplorerQuery({
    ...(linkedType && objectExplorerReadBinding(linkedType, projectId)),
    objectTypeId: linkedType && relationshipMode === "linked_object"
      ? linkedType.id
      : null,
    projectId,
    query: linkedObjectQuery
  });

  function chooseProperty(property: OntologyProperty) {
    setSelectedPropertyId(property.id);
    setSelectedRelationId("");
    setOperator("equals");
    setValue(defaultPropertyValue(property));
    setLinkedObjectQuery("");
    setLinkedObjectSelections([]);
  }

  function chooseRelation(relation: ObjectExplorerRelationOption) {
    setSelectedRelationId(relation.id);
    setSelectedPropertyId("");
    setRelationshipMode("has");
    setLinkedPropertyId("");
    setOperator("equals");
    setValue("");
    setLinkedObjectQuery("");
    setLinkedObjectSelections([]);
  }

  function addFilter() {
    const next = selectedProperty
      ? propertyFilter(selectedProperty, parsedValue, operator, locale)
      : selectedRelation
        ? relationFilter(
          selectedRelation,
          relationshipMode,
          selectedLinkedProperty,
          parsedValue,
          linkedObjectIds,
          linkedObjectSelections.map((record) => record.displayName || record.objectId),
          operator,
          locale
        )
        : null;
    if (!next) return;
    onChange(objectExplorerAddFilterNode(filterRoot, targetGroup.id, next));
    setSelectedPropertyId("");
    setSelectedRelationId("");
    setLinkedPropertyId("");
    setValue("");
    setLinkedObjectQuery("");
    setLinkedObjectSelections([]);
  }

  function addNestedGroup(groupId: string, groupOperator: ObjectExplorerFilterGroup["operator"]) {
    const id = filterId();
    onChange(objectExplorerAddFilterNode(filterRoot, groupId, {
      id,
      kind: "group",
      operator: groupOperator,
      children: []
    }));
    setTargetGroupId(id);
  }

  function removeGroup(groupId: string) {
    onChange(objectExplorerRemoveFilterNode(filterRoot, groupId));
    if (targetGroupId === groupId) setTargetGroupId(filterRoot.id);
  }

  const canApply = selectedProperty
    ? parsedValue !== null
    : selectedRelation
      ? relationshipMode === "has" || relationshipMode === "not_has"
        ? true
        : relationshipMode === "linked_object"
          ? linkedObjectIds.length > 0
          : Boolean(selectedLinkedProperty && parsedValue !== null)
      : false;

  return (
    <Popover
      content={
        <section className="object-explorer-filter-builder">
          <header>
            <div>
              <h2>{copy.addFilter}</h2>
              <p>{copy.filterDescription}</p>
            </div>
            {filterCount ? <Tag minimal>{filterCount}</Tag> : null}
          </header>
          <FilterGroupStructure
            copy={copy}
            group={filterRoot}
            root
            selectedGroupId={targetGroup.id}
            onAddGroup={addNestedGroup}
            onOperatorChange={(groupId, groupOperator) =>
              onChange(objectExplorerSetFilterGroupOperator(filterRoot, groupId, groupOperator))
            }
            onRemoveGroup={removeGroup}
            onRemoveNode={(nodeId) => onChange(objectExplorerRemoveFilterNode(filterRoot, nodeId))}
            onSelectGroup={setTargetGroupId}
          />
          <div className="object-explorer-filter-builder-body">
            <div className="object-explorer-filter-properties">
              <InputGroup
                leftIcon="search"
                placeholder={copy.searchPropertiesAndLinks}
                value={itemQuery}
                onChange={(event) => setItemQuery(event.currentTarget.value)}
              />
              <div>
                {visibleProperties.length ? <small className="object-explorer-filter-section-label">{copy.properties}</small> : null}
                {visibleProperties.map((property) => (
                  <button
                    className={selectedPropertyId === property.id ? "active" : ""}
                    key={property.id}
                    onClick={() => chooseProperty(property)}
                    type="button"
                  >
                    <Icon icon={propertyIcon(property.type)} />
                    <span>
                      <strong>{objectExplorerPropertyLabel(property, locale)}</strong>
                      <small>{localizedDescription(property, property.id)}</small>
                    </span>
                    <Icon icon="chevron-right" />
                  </button>
                ))}
                {visibleRelations.length ? <small className="object-explorer-filter-section-label">{copy.relationships}</small> : null}
                {visibleRelations.map((relation) => (
                  <button
                    className={selectedRelationId === relation.id ? "active" : ""}
                    key={relation.id}
                    onClick={() => chooseRelation(relation)}
                    type="button"
                  >
                    <Icon icon="flows" />
                    <span>
                      <strong>{relation.label}</strong>
                      <small>
                        {relation.direction === "outgoing" ? copy.outgoing : copy.incoming}
                        {" · "}
                        {relation.linkedObjectType
                          ? localizedObjectTypeLabel(relation.linkedObjectType, locale)
                          : relation.linkedObjectTypeId}
                      </small>
                    </span>
                    <Icon icon="chevron-right" />
                  </button>
                ))}
              </div>
            </div>
            <div className="object-explorer-filter-editor">
              {selectedProperty ? (
                <PropertyFilterEditor
                  copy={copy}
                  locale={locale}
                  operator={operator}
                  property={selectedProperty}
                  value={value}
                  onOperatorChange={setOperator}
                  onValueChange={setValue}
                />
              ) : selectedRelation ? (
                <RelationshipFilterEditor
                  copy={copy}
                  linkedObjectQuery={linkedObjectQuery}
                  linkedObjectSearch={linkedObjectSearch}
                  linkedObjectSelections={linkedObjectSelections}
                  linkedProperties={linkedProperties}
                  linkedPropertyId={linkedPropertyId}
                  locale={locale}
                  mode={relationshipMode}
                  operator={operator}
                  relation={selectedRelation}
                  value={value}
                  onLinkedPropertyChange={(propertyId) => {
                    const property = linkedProperties.find((item) => item.id === propertyId);
                    setLinkedPropertyId(propertyId);
                    setOperator("equals");
                    setValue(property ? defaultPropertyValue(property) : "");
                  }}
                  onModeChange={(mode) => {
                    setRelationshipMode(mode);
                    setLinkedPropertyId("");
                    setOperator("equals");
                    setValue("");
                    setLinkedObjectQuery("");
                    setLinkedObjectSelections([]);
                  }}
                  onLinkedObjectQueryChange={setLinkedObjectQuery}
                  onLinkedObjectToggle={(record) => setLinkedObjectSelections((current) =>
                    current.some((item) => item.objectId === record.objectId)
                      ? current.filter((item) => item.objectId !== record.objectId)
                      : [...current, record]
                  )}
                  onOperatorChange={setOperator}
                  onValueChange={setValue}
                />
              ) : (
                <div className="object-explorer-filter-editor-empty">
                  <Icon icon="filter-list" size={26} />
                  <strong>{copy.selectPropertyOrLink}</strong>
                  <span>{copy.selectPropertyDescription}</span>
                </div>
              )}
              {(selectedProperty || selectedRelation) ? (
                <Button disabled={!canApply} intent="primary" onClick={addFilter}>
                  {copy.applyFilter}
                </Button>
              ) : null}
            </div>
          </div>
        </section>
      }
      placement="bottom-end"
    >
      <Button icon="filter">{copy.filter}{filterCount ? ` (${filterCount})` : ""}</Button>
    </Popover>
  );
}
