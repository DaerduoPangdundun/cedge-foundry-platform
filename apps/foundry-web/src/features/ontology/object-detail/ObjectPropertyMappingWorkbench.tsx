import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button, Callout, Checkbox, HTMLSelect, Icon, InputGroup, Tag } from "@blueprintjs/core";
import {
  normalizedOntologyPhysicalType,
  ontologyCanonicalPropertyTypes,
  ontologyStructFieldTypes,
  type OntologyArrayItemType,
  type OntologyStructFieldDefinition
} from "#shared/ontology";
import type { I18nApi } from "../../../i18n";
import type { CreateObjectTypeProperty } from "../../../shared/types";
import {
  objectSourceColumnAvailable,
  type ObjectPropertyAutomapResult,
  type ObjectPropertyRow,
  type ObjectSourceColumn
} from "./ObjectTypeDetailModel";
import { objectPropertyIcon } from "./ObjectPropertyIcon";

export function ObjectPropertyMappingWorkbench({
  canEdit = true,
  displayName,
  i18n,
  mappedColumnCount,
  objectCountLabel,
  properties,
  selectedProperty,
  sourceColumns,
  onAutomapProperties,
  onCreateProperty,
  onMapProperty,
  onSelectProperty
}: {
  canEdit?: boolean;
  displayName: string;
  i18n: I18nApi;
  mappedColumnCount: number;
  objectCountLabel: string;
  properties: ObjectPropertyRow[];
  selectedProperty: ObjectPropertyRow | null;
  sourceColumns: ObjectSourceColumn[];
  onAutomapProperties: () => ObjectPropertyAutomapResult;
  onCreateProperty: (property: CreateObjectTypeProperty) => void;
  onMapProperty: (propertyId: string, sourceField?: string) => boolean;
  onSelectProperty: (propertyId: string) => void;
}) {
  const [composerOpen, setComposerOpen] = useState(false);
  const [draft, setDraft] = useState<CreateObjectTypeProperty>(() => emptyPropertyDraft());
  const [apiNameTouched, setApiNameTouched] = useState(false);
  const [sourceSearch, setSourceSearch] = useState("");
  const [sourceSearchOpen, setSourceSearchOpen] = useState(false);
  const [propertySearch, setPropertySearch] = useState("");
  const [automapResult, setAutomapResult] = useState<ObjectPropertyAutomapResult | null>(null);
  const sourceList = useRef<HTMLDivElement>(null);
  const propertyList = useRef<HTMLDivElement>(null);
  const linesOverlay = useRef<HTMLDivElement>(null);
  const [connectors, setConnectors] = useState<MappingConnector[]>([]);
  const effectiveSourceColumns = useMemo<ObjectSourceColumn[]>(
    () => sourceColumns.length ? sourceColumns : properties
      .filter((property) => property.isMapped)
      .map((property) => ({
        sourceField: property.source,
        sourceType: property.type,
        nullable: !property.required,
        mappedPropertyId: property.id,
        mappingIds: [],
        ambiguous: false
      })),
    [properties, sourceColumns]
  );

  const normalizedId = draft.id.trim();
  const propertyAlreadyExists = properties.some((property) =>
    property.id.trim() === normalizedId || (property.apiName ?? property.id).trim() === normalizedId
  );
  const propertyConfigurationMissing =
    (draft.type === "array" && !draft.arrayItemType)
    || ((draft.type === "struct" || (draft.type === "array" && draft.arrayItemType === "struct"))
      && !draft.structFields?.length)
    || (draft.type === "media_reference" && !draft.mediaSourceRid?.trim());
  const draftColumn = effectiveSourceColumns.find((column) => column.sourceField === draft.sourceField);
  const unavailableDraftColumn = Boolean(draft.sourceField
    && (!draftColumn || !objectSourceColumnAvailable(draftColumn, { id: normalizedId, type: draft.type }, properties)));
  const createDisabled = !normalizedId || !draft.label?.trim() || propertyAlreadyExists
    || propertyConfigurationMissing || unavailableDraftColumn;
  const visibleSourceColumns = useMemo(
    () => filterSourceColumns(effectiveSourceColumns, sourceSearch),
    [effectiveSourceColumns, sourceSearch]
  );
  const visibleProperties = useMemo(
    () => filterProperties(properties, propertySearch),
    [properties, propertySearch]
  );
  const mappedSources = new Set(properties.filter((property) => property.isMapped && !property.derived)
    .map((property) => property.source));
  const measureConnectors = useCallback(() => {
    if (!sourceList.current || !propertyList.current || !linesOverlay.current) return;
    const next = mappingConnectors(sourceList.current, propertyList.current, linesOverlay.current);
    setConnectors((current) => current.length === next.length && current.every((line, index) => {
      const target = next[index]!;
      return line.source === target.source && line.x1 === target.x1 && line.x2 === target.x2
        && line.y1 === target.y1 && line.y2 === target.y2;
    }) ? current : next);
  }, []);
  useLayoutEffect(measureConnectors, [measureConnectors, visibleSourceColumns, visibleProperties, sourceSearchOpen]);
  useLayoutEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measureConnectors);
    for (const element of [sourceList.current, propertyList.current, linesOverlay.current]) {
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [measureConnectors]);
  function closeComposer() {
    setComposerOpen(false);
    setDraft(emptyPropertyDraft());
    setApiNameTouched(false);
  }

  function openComposer(column?: ObjectSourceColumn) {
    if (!column) {
      setDraft(emptyPropertyDraft());
      setApiNameTouched(false);
    } else {
      const inferredId = inferPropertyApiName(column.sourceField);
      setDraft({
        id: inferredId,
        label: displayNameFromSourceField(column.sourceField),
        type: canonicalSourceType(column.sourceType),
        required: column.nullable === false,
        sourceField: column.sourceField
      });
      setApiNameTouched(false);
    }
    setComposerOpen(true);
  }

  function createProperty() {
    if (createDisabled) return;
    onCreateProperty({
      ...draft,
      id: normalizedId,
      label: draft.label?.trim(),
      sourceField: draft.sourceField?.trim()
    });
    setAutomapResult(null);
    closeComposer();
  }

  return (
    <section className="property-mapping-workbench" aria-label={i18n.t("detail.columnMapping")}>
      <header className="property-mapping-workbench__context" hidden>
        <span>
          <Icon icon="data-lineage" />
          <strong>{i18n.t("detail.columnMapping")}</strong>
        </span>
        <small>
          {i18n.t("detail.columnsMapped", {
            mapped: i18n.number(mappedColumnCount),
            total: i18n.number(effectiveSourceColumns.length || properties.length)
          })} · {objectCountLabel}
        </small>
      </header>

      <div className="property-mapping-workbench__canvas">
        <section className="property-mapping-datasource-pane" aria-label={i18n.t("detail.propertySource")}>
          <header>
            {sourceSearchOpen ? (
              <InputGroup
                aria-label={i18n.t("common.search")}
                autoFocus
                leftIcon="search"
                onChange={(event) => setSourceSearch(event.currentTarget.value)}
                placeholder={i18n.t("common.search")}
                small
                value={sourceSearch}
              />
            ) : (
              <span><Icon icon="th" /><strong>{displayName}</strong></span>
            )}
            <span className="property-mapping-datasource-actions">
              <Button
                aria-label={i18n.t("detail.automapAll")}
                disabled={!canEdit || !sourceColumns.length}
                icon="edit"
                minimal
                onClick={() => setAutomapResult(onAutomapProperties())}
                small
                title={i18n.t("detail.automapAll")}
              />
              <Button
                active={sourceSearchOpen}
                aria-label={i18n.t("common.search")}
                aria-pressed={sourceSearchOpen}
                icon={sourceSearchOpen ? "cross" : "search"}
                minimal
                onClick={() => {
                  setSourceSearchOpen((open) => !open);
                  if (sourceSearchOpen) setSourceSearch("");
                }}
                small
              />
            </span>
          </header>
          <div
            className="property-mapping-list property-mapping-list--source"
            onScroll={measureConnectors}
            ref={sourceList}
          >
            {visibleSourceColumns.map((column) => {
              const mapped = mappedSources.has(column.sourceField);
              return (
                <div className={mapped ? "property-mapping-row mapped" : "property-mapping-row"} key={column.sourceField}>
                  <span>
                    <strong>{column.sourceField}</strong>
                    <small title={column.sourceType || i18n.t("detail.baseType")}>
                      {column.sourceType || i18n.t("detail.baseType")}
                    </small>
                  </span>
                  {mapped ? (
                    <span className="property-mapping-anchor mapped" aria-hidden="true">
                      <i data-mapping-anchor={column.ambiguous ? undefined : column.sourceField} />
                    </span>
                  ) : (
                    <Button
                      aria-label={`${i18n.t("detail.createProperty")}: ${column.sourceField}`}
                      disabled={!canEdit || column.ambiguous || Boolean(column.mappedPropertyId)}
                      icon="add"
                      minimal
                      onClick={() => openComposer(column)}
                      small
                    />
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <div className="property-mapping-lines" aria-hidden="true" ref={linesOverlay}>
          <svg>
            {connectors.map(({ source, x1, x2, y1, y2 }) => (
              <line key={source} data-source={source} x1={x1} x2={x2} y1={y1} y2={y2} />
            ))}
          </svg>
        </div>

        <section className="property-mapping-properties-pane" aria-label={i18n.t("detail.properties")}>
          <header className="property-mapping-object-header">
            <span className="property-mapping-object-icon"><Icon icon="cube" /></span>
            <span>
              <strong>{displayName}</strong>
              <small>{objectCountLabel}</small>
            </span>
          </header>
          <div className="property-mapping-properties-toolbar">
            <span><Icon icon="properties" /><strong>{i18n.t("detail.properties")}</strong><Tag minimal>{properties.length}</Tag></span>
            {canEdit ? <Button icon="add" minimal onClick={() => openComposer()} small text={i18n.t("detail.addProperty")} /> : null}
          </div>
          <InputGroup
            aria-label={i18n.t("common.search")}
            leftIcon="search"
            onChange={(event) => setPropertySearch(event.currentTarget.value)}
            placeholder={i18n.t("common.search")}
            small
            value={propertySearch}
          />

          {canEdit && composerOpen ? (
            <div className="property-mapping-property-composer" aria-label={i18n.t("detail.createProperty")}>
              <header>
                <strong>{i18n.t("detail.createProperty")}</strong>
                <Button aria-label={i18n.t("common.cancel")} icon="cross" minimal onClick={closeComposer} small />
              </header>
              <label>
                <span>{i18n.t("objectWizard.propertyName")}</span>
                <InputGroup
                  autoFocus
                  id="ontology-property-label"
                  onChange={(event) => {
                    const label = event.currentTarget.value;
                    setDraft((current) => ({
                      ...current,
                      label,
                      id: apiNameTouched ? current.id : inferPropertyApiName(label)
                    }));
                  }}
                  placeholder={i18n.t("ontology.propertyMapping.labelPlaceholder")}
                  value={draft.label ?? ""}
                />
              </label>
              <label>
                <span>{i18n.t("detail.apiName")}</span>
                <InputGroup
                  id="ontology-property-id"
                  onChange={(event) => {
                    const id = event.currentTarget.value;
                    setApiNameTouched(true);
                    setDraft((current) => ({ ...current, id }));
                  }}
                  placeholder="windSpeedKnots"
                  value={draft.id}
                />
              </label>
              {propertyAlreadyExists ? <Callout intent="danger">{i18n.t("detail.propertyAlreadyExists")}</Callout> : null}
              <label>
                <span>{i18n.t("objectWizard.propertyType")}</span>
                <HTMLSelect
                  fill
                  id="ontology-property-type"
                  onChange={(event) => {
                    const type = event.currentTarget.value;
                    setDraft((current) => ({
                      ...current,
                      type,
                      ...(type !== "array" ? { arrayItemType: undefined } : {}),
                      ...(type === "struct"
                        ? { structFields: current.structFields?.length ? current.structFields : [defaultStructField()] }
                        : { structFields: undefined, structTypeId: undefined }),
                      ...(type !== "media_reference" ? { mediaSourceRid: undefined } : {})
                    }));
                  }}
                  value={draft.type}
                >
                  {ontologyCanonicalPropertyTypes.map((type) => <option key={type} value={type}>{type}</option>)}
                </HTMLSelect>
              </label>
              {draft.type === "array" ? (
                <label>
                  <span>{i18n.t("objectWizard.arrayItemType")}</span>
                  <HTMLSelect
                    fill
                    id="ontology-property-array-item-type"
                    onChange={(event) => {
                      const arrayItemType = event.currentTarget.value as OntologyArrayItemType;
                      setDraft((current) => ({
                        ...current,
                        arrayItemType,
                        ...(arrayItemType === "struct"
                          ? { structFields: current.structFields?.length ? current.structFields : [defaultStructField()] }
                          : { structFields: undefined, structTypeId: undefined })
                      }));
                    }}
                    value={draft.arrayItemType ?? ""}
                  >
                    <option value="">{i18n.t("objectWizard.selectArrayItemType")}</option>
                    {ontologyCanonicalPropertyTypes
                      .filter((type) => type !== "array" && type !== "vector" && type !== "time_series")
                      .map((type) => <option key={type} value={type}>{type}</option>)}
                  </HTMLSelect>
                </label>
              ) : null}
              {draft.type === "struct" || (draft.type === "array" && draft.arrayItemType === "struct") ? (
                <div className="property-mapping-struct-fields">
                  <strong>{i18n.t("detail.structFields")}</strong>
                  {(draft.structFields ?? []).map((field, index) => (
                    <div className="property-mapping-struct-field" key={`${field.id}:${index}`}>
                      <InputGroup
                        aria-label={i18n.t("detail.apiName")}
                        value={field.apiName}
                        onChange={(event) => setDraft((current) => ({
                          ...current,
                          structFields: current.structFields?.map((candidate, candidateIndex) => candidateIndex === index
                            ? { ...candidate, id: event.currentTarget.value, apiName: event.currentTarget.value, label: event.currentTarget.value, rid: undefined }
                            : candidate)
                        }))}
                      />
                      <HTMLSelect
                        aria-label={i18n.t("detail.type")}
                        value={field.type}
                        onChange={(event) => setDraft((current) => ({
                          ...current,
                          structFields: current.structFields?.map((candidate, candidateIndex) => candidateIndex === index
                            ? { ...candidate, type: event.currentTarget.value as OntologyStructFieldDefinition["type"] }
                            : candidate)
                        }))}
                      >
                        {ontologyStructFieldTypes.map((type) => <option key={type} value={type}>{type}</option>)}
                      </HTMLSelect>
                      <Button
                        aria-label={i18n.t("common.delete")}
                        disabled={(draft.structFields?.length ?? 0) <= 1}
                        icon="trash"
                        minimal
                        onClick={() => setDraft((current) => ({
                          ...current,
                          structFields: current.structFields?.filter((_, candidateIndex) => candidateIndex !== index)
                        }))}
                      />
                    </div>
                  ))}
                  <Button
                    icon="add"
                    minimal
                    small
                    text={i18n.t("detail.addStructField")}
                    onClick={() => setDraft((current) => ({
                      ...current,
                      structFields: [...(current.structFields ?? []), nextStructField(current.structFields ?? [])],
                      structTypeId: undefined
                    }))}
                  />
                </div>
              ) : null}
              {draft.type === "media_reference" ? (
                <label>
                  <span>{i18n.t("objectWizard.mediaSourceRid")}</span>
                  <InputGroup
                    id="ontology-property-media-source"
                    onChange={(event) => {
                      const mediaSourceRid = event.currentTarget.value;
                      setDraft((current) => ({ ...current, mediaSourceRid }));
                    }}
                    value={draft.mediaSourceRid ?? ""}
                  />
                </label>
              ) : null}
              <label>
                <span>{i18n.t("objectWizard.sourceField")}</span>
                <HTMLSelect
                  fill
                  id="ontology-property-source-field"
                  onChange={(event) => {
                    const sourceField = event.currentTarget.value;
                    setDraft((current) => ({ ...current, sourceField }));
                  }}
                  value={draft.sourceField ?? ""}
                >
                  <option value="">{i18n.t("detail.unmappedColumn")}</option>
                  {effectiveSourceColumns.map((column) => (
                    <option
                      disabled={!objectSourceColumnAvailable(column, { id: normalizedId, type: draft.type }, properties)}
                      key={column.sourceField}
                      value={column.sourceField}
                    >
                      {column.sourceField}{column.sourceType ? ` · ${column.sourceType}` : ""}
                    </option>
                  ))}
                </HTMLSelect>
              </label>
              {unavailableDraftColumn ? (
                <Callout intent="warning">
                  {draft.sourceField} · {i18n.t("detail.columnUnavailable")}
                </Callout>
              ) : null}
              <Checkbox
                checked={draft.required}
                label={i18n.t("objectWizard.required")}
                onChange={(event) => {
                  const required = event.currentTarget.checked;
                  setDraft((current) => ({ ...current, required }));
                }}
              />
              <footer>
                <Button onClick={closeComposer} small text={i18n.t("common.cancel")} />
                <Button
                  disabled={createDisabled}
                  intent="primary"
                  onClick={createProperty}
                  small
                  text={i18n.t("detail.createProperty")}
                />
              </footer>
            </div>
          ) : null}

          <div
            className="property-mapping-list property-mapping-list--properties"
            onScroll={measureConnectors}
            ref={propertyList}
          >
            {visibleProperties.map((property) => (
              <div
                aria-selected={selectedProperty?.id === property.id}
                className={selectedProperty?.id === property.id ? "property-mapping-row selected" : "property-mapping-row"}
                key={`${property.derived ? "signal" : "property"}:${property.id}`}
              >
                <span className={property.isMapped ? "property-mapping-status mapped" : "property-mapping-status"}>
                  <i aria-hidden="true" data-mapping-anchor={property.isMapped && !property.derived ? property.source : undefined} />
                  {!property.derived ? (
                    <HTMLSelect
                      aria-label={i18n.t("detail.mapPropertyToColumn", { property: property.name })}
                      disabled={!canEdit}
                      onChange={(event) => {
                        if (onMapProperty(property.id, event.currentTarget.value || undefined)) setAutomapResult(null);
                      }}
                      value={property.isMapped ? property.source : ""}
                    >
                      <option value="">{i18n.t("detail.unmappedColumn")}</option>
                      {property.isMapped && !effectiveSourceColumns.some((column) => column.sourceField === property.source)
                        ? <option value={property.source} disabled>{property.source}</option>
                        : null}
                      {effectiveSourceColumns.map((column) => (
                        <option
                          disabled={!objectSourceColumnAvailable(column, property, properties)}
                          key={column.sourceField}
                          value={column.sourceField}
                        >
                          {column.sourceField}
                        </option>
                      ))}
                    </HTMLSelect>
                  ) : null}
                </span>
                <Button
                  minimal
                  onClick={() => onSelectProperty(property.id)}
                  type="button"
                >
                  <Icon icon={objectPropertyIcon(property)} />
                  <span>
                    <strong>{property.name}</strong>
                    <small title={property.columnLabel}>{property.columnLabel}</small>
                  </span>
                  {property.title ? <Icon icon="bookmark" title={i18n.t("objectWizard.titleProperty")} /> : null}
                </Button>
              </div>
            ))}
          </div>
          {automapResult ? (
            <Callout intent={automapResult.mappedCount ? "success" : "warning"}>
              {i18n.t("detail.automapResult", {
                mapped: i18n.number(automapResult.mappedCount),
                skipped: i18n.number(automapResult.skippedCount)
              })}
            </Callout>
          ) : null}
        </section>
      </div>
    </section>
  );
}

type MappingConnector = { source: string; x1: number; x2: number; y1: number; y2: number };

function visibleMappingAnchors(list: HTMLDivElement): Map<string, DOMRect> {
  const viewport = list.getBoundingClientRect();
  const anchors = new Map<string, DOMRect>();
  const seen = new Set<string>();
  for (const anchor of list.querySelectorAll<HTMLElement>("[data-mapping-anchor]")) {
    const source = anchor.dataset.mappingAnchor!;
    if (seen.has(source)) {
      anchors.delete(source);
      continue;
    }
    seen.add(source);
    const box = anchor.getBoundingClientRect();
    const centerY = box.top + box.height / 2;
    if (box.height > 0 && centerY >= viewport.top && centerY <= viewport.bottom) anchors.set(source, box);
  }
  return anchors;
}

function mappingConnectors(
  sourceList: HTMLDivElement,
  propertyList: HTMLDivElement,
  overlay: HTMLDivElement
): MappingConnector[] {
  const bounds = overlay.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return [];
  const propertyAnchors = visibleMappingAnchors(propertyList);
  const connectors: MappingConnector[] = [];
  for (const [source, start] of visibleMappingAnchors(sourceList)) {
    const end = propertyAnchors.get(source);
    if (end) connectors.push({
      source,
      x1: start.right - bounds.left,
      x2: end.left - bounds.left,
      y1: start.top + start.height / 2 - bounds.top,
      y2: end.top + end.height / 2 - bounds.top
    });
  }
  return connectors;
}

function emptyPropertyDraft(): CreateObjectTypeProperty {
  return { id: "", label: "", type: "string", required: false, sourceField: "" };
}

function defaultStructField(): OntologyStructFieldDefinition {
  return { id: "field_1", apiName: "field_1", label: "Field 1", type: "string" };
}

function nextStructField(fields: OntologyStructFieldDefinition[]): OntologyStructFieldDefinition {
  const used = new Set(fields.map((field) => field.id));
  let ordinal = fields.length + 1;
  let id = `field_${ordinal}`;
  while (used.has(id)) id = `field_${++ordinal}`;
  return { id, apiName: id, label: `Field ${ordinal}`, type: "string" };
}

function filterSourceColumns(columns: ObjectSourceColumn[], query: string) {
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized) return columns;
  return columns.filter((column) =>
    `${column.sourceField} ${column.sourceType ?? ""}`.toLocaleLowerCase().includes(normalized)
  );
}

function filterProperties(properties: ObjectPropertyRow[], query: string) {
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized) return properties;
  return properties.filter((property) =>
    `${property.name} ${property.apiName} ${property.type} ${property.source}`.toLocaleLowerCase().includes(normalized)
  );
}

function inferPropertyApiName(value: string): string {
  const words = value.trim().split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (!words.length) return "";
  return words
    .map((word, index) => {
      const normalized = word === word.toLocaleUpperCase() ? word.toLocaleLowerCase() : word;
      return index === 0
        ? `${normalized.charAt(0).toLocaleLowerCase()}${normalized.slice(1)}`
        : `${normalized.charAt(0).toLocaleUpperCase()}${normalized.slice(1)}`;
    })
    .join("");
}

function displayNameFromSourceField(value: string): string {
  const words = value.replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(/[_\-\s]+/).filter(Boolean);
  return words.map((word, index) =>
    index === 0
      ? `${word.charAt(0).toLocaleUpperCase()}${word.slice(1)}`
      : word.toLocaleLowerCase()
  ).join(" ");
}

function canonicalSourceType(sourceType?: string): string {
  const normalized = normalizedOntologyPhysicalType(sourceType ?? "");
  return normalized && (ontologyCanonicalPropertyTypes as readonly string[]).includes(normalized)
    ? normalized
    : "string";
}
