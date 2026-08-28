import { useEffect, useMemo, useState } from "react";
import { Button, Callout, Classes, HTMLSelect, HTMLTable, Icon, InputGroup, Tag } from "@blueprintjs/core";
import {
  ontologyCanonicalPropertyTypes,
  ontologyPropertyRenderHints,
  ontologyPropertyValueFormattingKinds,
  type OntologyPropertyDefinition,
  type OntologyArrayItemType,
  type OntologyPropertyRenderHint,
  type OntologyPropertyValueFormatting
} from "#shared/ontology";
import { EmptyState } from "../../../components/common";
import { LocalizedDialog } from "../../../components/LocalizedDialog";
import type { I18nApi } from "../../../i18n";
import type { AipControlSettingsResponse, CreateObjectTypeProperty, ObjectTypeConfigForm, SharedProperty, ValueType } from "../../../shared/types";
import {
  displayVisibilityLabel,
  ontologyPropertyTypeAcceptsSourceType,
  type ObjectPropertyAutomapResult,
  type ObjectPropertyRow,
  type ObjectSourceColumn
} from "./ObjectTypeDetailModel";
import { objectPropertyIcon } from "./ObjectPropertyIcon";
import { ObjectPropertyMappingWorkbench } from "./ObjectPropertyMappingWorkbench";
import { PropertyEditorDetails } from "./PropertyEditorDetails";

export function ObjectPropertiesTab({
  changed,
  configForm,
  configuredPropertyCount,
  aipControl,
  displayName,
  editorOpen,
  i18n,
  inlineEditActions = [],
  mappedColumnCount,
  properties,
  sharedProperties = [],
  objectCountLabel,
  saveDisabled,
  saving,
  selectedProperty,
  sourceColumns,
  valueTypes = [],
  createDialogRequested = false,
  onCloseEditor,
  onConfigChange,
  onCopyConditionalFormatting = () => false,
  onCreateProperty,
  onCreateDialogRequestHandled = () => undefined,
  onDeleteProperty,
  onAutomapProperties,
  onMapProperty,
  onOpenEditor,
  onReset,
  onSave,
  onSelectProperty,
  onUpdateProperty
}: {
  changed: boolean;
  configForm: ObjectTypeConfigForm;
  configuredPropertyCount: number;
  aipControl: AipControlSettingsResponse | null;
  displayName: string;
  editorOpen: boolean;
  i18n: I18nApi;
  inlineEditActions?: Array<{ id: string; title: string; editablePropertyIds: string[] }>;
  mappedColumnCount: number;
  properties: ObjectPropertyRow[];
  sharedProperties?: SharedProperty[];
  objectCountLabel: string;
  saveDisabled?: boolean;
  saving: boolean;
  selectedProperty: ObjectPropertyRow | null;
  sourceColumns: ObjectSourceColumn[];
  valueTypes?: ValueType[];
  createDialogRequested?: boolean;
  onCloseEditor: () => void;
  onConfigChange: (patch: Partial<ObjectTypeConfigForm>) => void;
  onCopyConditionalFormatting?: (sourcePropertyId: string, targetPropertyId: string) => boolean;
  onCreateProperty: (property: CreateObjectTypeProperty) => void;
  onCreateDialogRequestHandled?: () => void;
  onDeleteProperty: (propertyId: string) => void;
  onAutomapProperties: () => ObjectPropertyAutomapResult;
  onMapProperty: (propertyId: string, sourceField?: string) => boolean;
  onOpenEditor: () => void;
  onReset: () => void;
  onSave: () => void;
  onSelectProperty: (propertyId: string) => void;
  onUpdateProperty: (propertyId: string, patch: Partial<OntologyPropertyDefinition>) => void;
}) {
  const propertyEditorVisible = editorOpen && Boolean(selectedProperty);
  const [activeWorkspace, setActiveWorkspace] = useState<"properties" | "mapping">("properties");
  const [mappedOnly, setMappedOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedPropertyIds, setSelectedPropertyIds] = useState<string[]>([]);
  const [pendingDeleteProperty, setPendingDeleteProperty] = useState<ObjectPropertyRow | null>(null);
  const [automapResult, setAutomapResult] = useState<ObjectPropertyAutomapResult | null>(null);
  useEffect(() => {
    if (!createDialogRequested) return;
    setActiveWorkspace("mapping");
    onCreateDialogRequestHandled();
  }, [createDialogRequested, onCreateDialogRequestHandled]);
  useEffect(() => {
    const editablePropertyIds = new Set(properties
      .filter((property) => !property.derived)
      .map((property) => property.id));
    setSelectedPropertyIds((current) => {
      const next = current.filter((propertyId) => editablePropertyIds.has(propertyId));
      return next.length === current.length ? current : next;
    });
  }, [properties]);
  const visibleProperties = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    return properties.filter((property) => {
      if (mappedOnly && !property.isMapped) return false;
      if (!query) return true;
      return [
        property.name,
        property.id,
        property.type,
        property.role,
        property.source,
        property.columnLabel
      ].some((value) => value.toLocaleLowerCase().includes(query));
    });
  }, [mappedOnly, properties, searchQuery]);
  const visibleEditableIds = visibleProperties.filter((property) => !property.derived).map((property) => property.id);
  const activeSelectedPropertyIds = useMemo(
    () => new Set(selectedPropertyIds.filter((propertyId) => properties.some((property) =>
      property.id === propertyId && !property.derived))),
    [properties, selectedPropertyIds]
  );
  const allVisibleSelected = visibleEditableIds.length > 0
    && visibleEditableIds.every((propertyId) => activeSelectedPropertyIds.has(propertyId));
  const selectedProperties = properties.filter((property) => activeSelectedPropertyIds.has(property.id));
  const bulkValueFormattingKinds = selectedProperties.length
    ? ontologyPropertyValueFormattingKinds(selectedProperties[0]!.type).filter((kind) =>
        selectedProperties.every((property) => ontologyPropertyValueFormattingKinds(property.type).includes(kind)))
    : [];

  function bulkUpdate(patch: Partial<OntologyPropertyDefinition>) {
    activeSelectedPropertyIds.forEach((propertyId) => onUpdateProperty(propertyId, patch));
  }

  function bulkUpdateRenderHint(value: string) {
    const [operation, hint] = value.split(":") as ["add" | "remove", OntologyPropertyRenderHint];
    if (!hint) return;
    selectedProperties.forEach((property) => {
      const current = property.renderHints ?? [];
      onUpdateProperty(property.id, {
        renderHints: operation === "add"
          ? [...new Set([...current, hint])]
          : current.filter((candidate) => candidate !== hint)
      });
    });
  }

  return (
    <div className={activeWorkspace === "mapping"
      ? "detail-body property-editor-shell mapping-workspace"
      : "detail-body property-editor-shell"}>
      {activeWorkspace === "mapping" ? (
        <header className="property-mapping-official-topbar">
          <Button
            icon="arrow-left"
            onClick={() => setActiveWorkspace("properties")}
            text={i18n.t("common.back")}
          />
          <strong>{i18n.t("detail.properties")}</strong>
          <span><Icon icon="cube" /> {displayName}</span>
        </header>
      ) : (
      <button
        aria-label={i18n.t("detail.columnMapping")}
        aria-selected={false}
        className="property-mapping-banner"
        onClick={() => setActiveWorkspace("mapping")}
        role="tab"
        type="button"
      >
        <span className="property-mapping-banner__icon"><Icon icon="data-lineage" /></span>
        <span className="property-mapping-banner__copy">
          <strong>{i18n.t("detail.columnMapping")}</strong>
          <small>
            {i18n.t("detail.columnsMapped", {
              mapped: i18n.number(mappedColumnCount),
              total: i18n.number(configuredPropertyCount)
            })} · {displayName} · {objectCountLabel}
          </small>
        </span>
        <Icon icon="arrow-right" />
      </button>
      )}

      {activeWorkspace === "mapping" ? (
        <ObjectPropertyMappingWorkbench
          displayName={displayName}
          i18n={i18n}
          mappedColumnCount={mappedColumnCount}
          objectCountLabel={objectCountLabel}
          properties={properties}
          selectedProperty={selectedProperty}
          sourceColumns={sourceColumns}
          onAutomapProperties={onAutomapProperties}
          onCreateProperty={onCreateProperty}
          onMapProperty={onMapProperty}
          onSelectProperty={onSelectProperty}
        />
      ) : (
      <section className={`${propertyEditorVisible ? "property-editor-panel has-detail" : "property-editor-panel"} workspace-${activeWorkspace}`}>
        <header className="property-editor-toolbar">
          {activeSelectedPropertyIds.size ? (
            <div className="property-editor-selection-toolbar">
              <Button
                className="property-editor-selection-toggle"
                small
                icon="minus"
                intent="primary"
                aria-label={i18n.t("detail.clearSelection")}
                onClick={() => setSelectedPropertyIds([])}
              />
              <strong>{i18n.t("detail.bulkSelected", { count: i18n.number(activeSelectedPropertyIds.size) })}</strong>
              <Button small minimal onClick={() => setSelectedPropertyIds([])} text={i18n.t("detail.clearSelection")} />
              <span className="property-editor-bulk-action">
                <Icon icon="edit" />
                <HTMLSelect
                  aria-label={i18n.t("table.status")}
                  onChange={(event) => {
                    if (event.currentTarget.value) {
                      bulkUpdate({ developmentStatus: event.currentTarget.value as OntologyPropertyDefinition["developmentStatus"] });
                      event.currentTarget.value = "";
                    }
                  }}
                >
                  <option value="">{i18n.t("detail.bulkSetStatus")}</option>
                  <option value="experimental">{i18n.status("experimental")}</option>
                  <option value="active">{i18n.status("active")}</option>
                  <option value="deprecated">{i18n.status("deprecated")}</option>
                  <option value="example">{i18n.status("example")}</option>
                </HTMLSelect>
              </span>
              <span className="property-editor-bulk-action">
                <Icon icon="edit" />
                <HTMLSelect
                  aria-label={i18n.t("detail.visibility")}
                  onChange={(event) => {
                    if (event.currentTarget.value) {
                      bulkUpdate({ displayVisibility: event.currentTarget.value as OntologyPropertyDefinition["displayVisibility"] });
                      event.currentTarget.value = "";
                    }
                  }}
                >
                  <option value="">{i18n.t("detail.bulkSetVisibility")}</option>
                  <option value="prominent">{displayVisibilityLabel("prominent", i18n)}</option>
                  <option value="normal">{displayVisibilityLabel("normal", i18n)}</option>
                  <option value="hidden">{displayVisibilityLabel("hidden", i18n)}</option>
                </HTMLSelect>
              </span>
              <details className="property-editor-selection-overflow">
                <summary aria-label={i18n.t("table.operations")}>
                  <Icon icon="more" />
                </summary>
                <div>
                  <HTMLSelect
                    aria-label={i18n.t("detail.bulkRenderHints")}
                    onChange={(event) => {
                      if (event.currentTarget.value) {
                        bulkUpdateRenderHint(event.currentTarget.value);
                        event.currentTarget.value = "";
                      }
                    }}
                  >
                    <option value="">{i18n.t("detail.bulkRenderHints")}</option>
                    {ontologyPropertyRenderHints.map((hint) => (
                      <option key={`add:${hint}`} value={`add:${hint}`}>
                        + {i18n.t(`detail.renderHint.${hint}`)}
                      </option>
                    ))}
                    <option value="remove:searchable">− {i18n.t("detail.renderHint.searchable")}</option>
                  </HTMLSelect>
                  <HTMLSelect
                    aria-label={i18n.t("detail.bulkValueFormatting")}
                    disabled={!bulkValueFormattingKinds.length}
                    onChange={(event) => {
                      const kind = event.currentTarget.value as OntologyPropertyValueFormatting["kind"];
                      if (kind) {
                        bulkUpdate({ valueFormatting: defaultValueFormatting(kind) });
                        event.currentTarget.value = "";
                      }
                    }}
                  >
                    <option value="">{i18n.t("detail.bulkValueFormatting")}</option>
                    {bulkValueFormattingKinds.map((kind) => (
                      <option key={kind} value={kind}>{i18n.t(`detail.valueFormatting.${kind}`)}</option>
                    ))}
                  </HTMLSelect>
                </div>
              </details>
            </div>
          ) : (
            <label className="property-editor-title">
              <input
                aria-label={i18n.t("detail.selectAllVisibleProperties")}
                checked={allVisibleSelected}
                onChange={(event) => {
                  const checked = event.currentTarget.checked;
                  setSelectedPropertyIds((current) => checked
                    ? [...new Set([...current.filter((propertyId) => activeSelectedPropertyIds.has(propertyId)), ...visibleEditableIds])]
                    : current.filter((propertyId) => !visibleEditableIds.includes(propertyId)));
                }}
                type="checkbox"
              />
              <strong>{activeWorkspace === "properties" ? i18n.t("detail.properties") : i18n.t("detail.columnMapping")}</strong>
              <Tag minimal>{i18n.number(configuredPropertyCount)}</Tag>
            </label>
          )}
          <div className="property-editor-actions">
            <InputGroup
              className="property-editor-search"
              leftIcon="search"
              onChange={(event) => setSearchQuery(event.currentTarget.value)}
              placeholder={i18n.t("common.search")}
              value={searchQuery}
            />
            {activeWorkspace === "properties" && !activeSelectedPropertyIds.size ? (
              <Button
                small
                icon="add"
                onClick={() => {
                  setActiveWorkspace("mapping");
                }}
                text={i18n.t("detail.createProperty")}
              />
            ) : null}
            <Button
              active={mappedOnly}
              small
              minimal
              icon="filter"
              intent={mappedOnly ? "primary" : "none"}
              aria-label={i18n.t("detail.filterProperties")}
              onClick={() => setMappedOnly((current) => !current)}
            />
          </div>
        </header>

        {visibleProperties.length ? (
          <div className="property-editor-table-wrap">
            <HTMLTable interactive className="property-editor-table">
              <thead>
                <tr>
                  <th aria-label={i18n.t("detail.selectionColumn")}></th>
                  <th>{i18n.t("detail.propertyName")}</th>
                  {activeWorkspace === "properties" ? (
                    <>
                      <th>{i18n.t("table.status")}</th>
                      <th>{i18n.t("detail.visibility")}</th>
                      <th>{i18n.t("detail.renderHints")}</th>
                      <th>{i18n.t("detail.valueFormatting")}</th>
                    </>
                  ) : (
                    <>
                      <th>{i18n.t("detail.propertySource")}</th>
                      <th>{i18n.t("detail.baseType")}</th>
                      <th>{i18n.t("detail.column")}</th>
                    </>
                  )}
                  <th aria-label={i18n.t("table.operations")}><Icon icon="cog" /></th>
                </tr>
              </thead>
              <tbody>
                {visibleProperties.map((property) => (
                  <tr
                    aria-selected={activeSelectedPropertyIds.has(property.id)
                      || (propertyEditorVisible && selectedProperty?.id === property.id)}
                    className={[
                      activeSelectedPropertyIds.has(property.id) ? "bulk-selected" : "",
                      propertyEditorVisible && selectedProperty?.id === property.id ? "selected" : ""
                    ].filter(Boolean).join(" ")}
                    key={property.id}
                    onClick={() => {
                      onSelectProperty(property.id);
                      onOpenEditor();
                    }}
                  >
                    <td>
                      <input
                        aria-label={i18n.t("detail.selectProperty", { property: property.name })}
                        checked={activeSelectedPropertyIds.has(property.id)}
                        disabled={property.derived}
                        onChange={(event) => {
                          const checked = event.currentTarget.checked;
                          setSelectedPropertyIds((current) => checked
                            ? [...new Set([...current.filter((propertyId) => activeSelectedPropertyIds.has(propertyId)), property.id])]
                            : current.filter((propertyId) => propertyId !== property.id));
                        }}
                        onClick={(event) => event.stopPropagation()}
                        type="checkbox"
                      />
                    </td>
                    <td>
                      <div className="property-name-cell">
                        <Icon icon={objectPropertyIcon(property)} />
                        <span>
                          <strong>{property.name}</strong>
                          <small>{property.role}</small>
                        </span>
                        {property.title ? <Icon className="property-title-marker" icon="bookmark" title={i18n.t("objectWizard.titleProperty")} /> : null}
                      </div>
                    </td>
                    {activeWorkspace === "properties" ? (
                      <>
                        <td>
                          <Tag minimal intent={propertyStatusIntent(property.developmentStatus)}>
                            {i18n.status(property.developmentStatus)}
                          </Tag>
                        </td>
                        <td>
                          <Tag
                            className="property-visibility-tag"
                            intent="primary"
                            minimal
                            icon="eye-open"
                            rightIcon="caret-down"
                          >
                            {displayVisibilityLabel(property.displayVisibility, i18n)}
                          </Tag>
                        </td>
                        <td>
                          <Tag minimal intent="primary" rightIcon="caret-down">
                            {property.renderHints?.length
                              ? `${i18n.number(property.renderHints.length)} ${i18n.t("detail.renderHints")}`
                              : `${i18n.number(0)} ${i18n.t("detail.renderHints")}`}
                          </Tag>
                        </td>
                        <td>
                          <Tag minimal intent={property.valueFormatting ? "primary" : "warning"} rightIcon="caret-down">
                            {property.valueFormatting
                              ? i18n.t(`detail.valueFormatting.${property.valueFormatting.kind}`)
                              : i18n.t("detail.valueFormattingNone")}
                          </Tag>
                        </td>
                      </>
                    ) : (
                      <>
                        <td>
                          <span className="property-mapping-source">
                            <Icon icon={property.isMapped ? "data-lineage" : "edit"} />
                            {property.source}
                          </span>
                        </td>
                        <td><Tag minimal>{property.type}</Tag></td>
                        <td>
                          {!property.derived ? (
                            <HTMLSelect
                              aria-label={i18n.t("detail.mapPropertyToColumn", { property: property.name })}
                              value={property.isMapped ? property.source : ""}
                              onClick={(event) => event.stopPropagation()}
                              onChange={(event) => {
                                event.stopPropagation();
                                onMapProperty(property.id, event.currentTarget.value || undefined);
                                setAutomapResult(null);
                              }}
                            >
                              <option value="">{i18n.t("detail.unmappedColumn")}</option>
                              {property.isMapped && !sourceColumns.some((column) => column.sourceField === property.source)
                                ? <option value={property.source}>{property.source}</option>
                                : null}
                              {sourceColumns.map((column) => {
                                const disabled = sourceColumnUnavailable(column, property, properties);
                                return (
                                  <option disabled={disabled} key={column.sourceField} value={column.sourceField}>
                                    {sourceColumnLabel(column, disabled, i18n)}
                                  </option>
                                );
                              })}
                            </HTMLSelect>
                          ) : property.columnLabel}
                        </td>
                      </>
                    )}
                    <td>
                      <Button
                        small
                        minimal
                        icon="more"
                        aria-label={i18n.t("detail.propertyOperations", { property: property.name })}
                        onClick={(event) => {
                          event.stopPropagation();
                          onSelectProperty(property.id);
                          onOpenEditor();
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </HTMLTable>
          </div>
        ) : (
          <div className="property-editor-empty">
            <EmptyState title={i18n.t("detail.noProperties")} description={i18n.t("detail.noPropertiesDescription")} />
          </div>
        )}

        {propertyEditorVisible && selectedProperty ? (
          <PropertyEditorDetails
            changed={changed}
            configForm={configForm}
            aipControl={aipControl}
            displayName={displayName}
            i18n={i18n}
            inlineEditActions={inlineEditActions}
            properties={properties}
            property={selectedProperty}
            sharedProperties={sharedProperties}
            sourceColumns={sourceColumns}
            valueTypes={valueTypes}
            saveDisabled={saveDisabled}
            saving={saving}
            onConfigChange={onConfigChange}
            onCopyConditionalFormatting={(targetPropertyId) =>
              onCopyConditionalFormatting(selectedProperty.id, targetPropertyId)}
            onClose={onCloseEditor}
            onDelete={() => setPendingDeleteProperty(selectedProperty)}
            onMapProperty={(sourceField) => {
              const mapped = onMapProperty(selectedProperty.id, sourceField);
              if (mapped) setAutomapResult(null);
              return mapped;
            }}
            onPropertyChange={(patch) => onUpdateProperty(selectedProperty.id, patch)}
            onReset={onReset}
            onSave={onSave}
          />
        ) : (
          <button
            className="property-editor-side-toggle"
            disabled={!selectedProperty}
            onClick={() => {
              if (selectedProperty) {
                onSelectProperty(selectedProperty.id);
                onOpenEditor();
              }
            }}
            type="button"
          >
            <Icon icon="chevron-left" />
            <span>{i18n.t("detail.propertyEditor")}</span>
          </button>
        )}
      </section>
      )}

      <LocalizedDialog
        isOpen={Boolean(pendingDeleteProperty)}
        title={i18n.t("detail.deletePropertyConfirmTitle")}
        onClose={() => setPendingDeleteProperty(null)}
      >
        <div className={Classes.DIALOG_BODY}>
          <Callout intent="danger" title={i18n.t("detail.deletePropertyConfirmHeading")}>
            {i18n.t("detail.deletePropertyConfirmDescription", {
              property: pendingDeleteProperty?.name ?? ""
            })}
          </Callout>
          {pendingDeleteProperty ? (
            <dl className="property-delete-impact">
              <dt>{i18n.t("detail.apiName")}</dt>
              <dd><code>{pendingDeleteProperty.apiName}</code></dd>
              <dt>{i18n.t("detail.baseType")}</dt>
              <dd>{pendingDeleteProperty.type}</dd>
              <dt>{i18n.t("detail.propertySource")}</dt>
              <dd>{pendingDeleteProperty.source}</dd>
            </dl>
          ) : null}
          <p>{i18n.t("detail.deletePropertyConfirmImpact")}</p>
        </div>
        <div className={Classes.DIALOG_FOOTER}>
          <div className={Classes.DIALOG_FOOTER_ACTIONS}>
            <Button text={i18n.t("common.cancel")} onClick={() => setPendingDeleteProperty(null)} />
            <Button
              intent="danger"
              text={i18n.t("detail.deleteProperty")}
              onClick={() => {
                if (!pendingDeleteProperty) return;
                onDeleteProperty(pendingDeleteProperty.id);
                setPendingDeleteProperty(null);
              }}
            />
          </div>
        </div>
      </LocalizedDialog>
    </div>
  );
}

function propertyStatusIntent(status: ObjectPropertyRow["developmentStatus"]): "success" | "warning" | "danger" | "none" {
  if (status === "active") return "none";
  if (status === "experimental") return "warning";
  if (status === "deprecated") return "danger";
  return "none";
}

function defaultValueFormatting(
  kind: OntologyPropertyValueFormatting["kind"]
): OntologyPropertyValueFormatting {
  if (kind === "numeric") return { kind, style: "number" };
  if (kind === "date_time") return { kind, style: "date_time_short", timeZone: "viewer" };
  return { kind };
}

function sourceColumnUnavailable(
  column: ObjectSourceColumn,
  property: ObjectPropertyRow,
  properties: readonly ObjectPropertyRow[]
): boolean {
  return column.ambiguous
    || Boolean(column.mappedPropertyId && column.mappedPropertyId !== property.id)
    || Boolean(column.sourceType && !ontologyPropertyTypeAcceptsSourceType(property.type, column.sourceType))
    || properties.some((candidate) =>
      candidate.id !== property.id
      && candidate.isMapped
      && candidate.source === column.sourceField
    );
}

function sourceColumnLabel(column: ObjectSourceColumn, disabled: boolean, i18n: I18nApi): string {
  const type = column.sourceType ? ` · ${column.sourceType}` : "";
  return disabled
    ? `${column.sourceField}${type} · ${i18n.t("detail.columnUnavailable")}`
    : `${column.sourceField}${type}`;
}
