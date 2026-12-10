import { useEffect, useMemo, useState } from "react";
import { Button, Callout, Checkbox, Classes, HTMLSelect, HTMLTable, Icon, InputGroup, Popover, Tag } from "@blueprintjs/core";
import {
  ontologyPropertyRenderHints,
  ontologyPropertyRenderHintsAreValid,
  ontologyPropertyValueFormattingKinds,
  type OntologyPropertyDefinition,
  type OntologyPropertyRenderHint,
  type OntologyPropertyValueFormatting
} from "#shared/ontology";
import { EmptyState } from "../../../components/common";
import { LocalizedDialog } from "../../../components/LocalizedDialog";
import type { I18nApi } from "../../../i18n";
import type { AipControlSettingsResponse, CreateObjectTypeProperty, ObjectTypeConfigForm, SharedProperty, ValueType } from "../../../shared/types";
import {
  displayVisibilityLabel,
  type ObjectPropertyAutomapResult,
  type ObjectPropertyRow,
  type ObjectSourceColumn
} from "./ObjectTypeDetailModel";
import { objectPropertyIcon } from "./ObjectPropertyIcon";
import { ObjectPropertyMappingWorkbench } from "./ObjectPropertyMappingWorkbench";
import { PropertyEditorDetails } from "./PropertyEditorDetails";

export function ObjectPropertiesTab({
  canEdit = true,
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
  canEdit?: boolean;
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
  useEffect(() => {
    if (!createDialogRequested) return;
    if (canEdit) setActiveWorkspace("mapping");
    onCreateDialogRequestHandled();
  }, [canEdit, createDialogRequested, onCreateDialogRequestHandled]);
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
  const visibleEditableIds = useMemo(
    () => new Set(visibleProperties.filter((property) => !property.derived).map((property) => property.id)),
    [visibleProperties]
  );
  const activeSelectedPropertyIds = useMemo(
    () => new Set(canEdit ? selectedPropertyIds.filter((propertyId) => visibleEditableIds.has(propertyId)) : []),
    [canEdit, selectedPropertyIds, visibleEditableIds]
  );
  useEffect(() => {
    setSelectedPropertyIds((current) => {
      const next = canEdit ? current.filter((propertyId) => visibleEditableIds.has(propertyId)) : [];
      return next.length === current.length ? current : next;
    });
  }, [canEdit, visibleEditableIds]);
  const allVisibleSelected = visibleEditableIds.size > 0 && activeSelectedPropertyIds.size === visibleEditableIds.size;
  const isBulkSelected = (property: ObjectPropertyRow) => !property.derived && activeSelectedPropertyIds.has(property.id);
  const selectedProperties = visibleProperties.filter(isBulkSelected);
  const bulkValueFormattingKinds = selectedProperties.length
    ? ontologyPropertyValueFormattingKinds(selectedProperties[0]!.type).filter((kind) =>
        selectedProperties.every((property) => ontologyPropertyValueFormattingKinds(property.type).includes(kind)))
    : [];

  function bulkUpdate(patch: Partial<OntologyPropertyDefinition>) {
    activeSelectedPropertyIds.forEach((propertyId) => onUpdateProperty(propertyId, patch));
  }

  function canChangeRenderHint(operation: "add" | "remove", hint: OntologyPropertyRenderHint) {
    return selectedProperties.every((property) =>
      ontologyPropertyRenderHintsAreValid(bulkRenderHints(property, operation, hint)));
  }

  function bulkUpdateRenderHint(value: string) {
    const [operation, hint] = value.split(":") as ["add" | "remove", OntologyPropertyRenderHint];
    if (!hint) return;
    const updates = selectedProperties.map((property) => ({
      id: property.id,
      renderHints: bulkRenderHints(property, operation, hint)
    }));
    if (updates.some(({ renderHints }) => !ontologyPropertyRenderHintsAreValid(renderHints))) return;
    updates.forEach(({ id, renderHints }) => onUpdateProperty(id, { renderHints }));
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

      {canEdit && changed && (activeWorkspace === "mapping" || !propertyEditorVisible) ? (
        <div className="property-editor-draft-actions">
          <Button small minimal icon="reset" disabled={saving} onClick={onReset} text={i18n.t("detail.resetConfig")} />
          <Button
            small
            intent="success"
            icon="floppy-disk"
            disabled={saving || saveDisabled}
            loading={saving}
            onClick={onSave}
            text={i18n.t("detail.saveConfigDraft")}
          />
        </div>
      ) : null}

      {activeWorkspace === "mapping" ? (
        <ObjectPropertyMappingWorkbench
          canEdit={canEdit}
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
      <section className={`property-editor-panel workspace-properties${propertyEditorVisible ? " has-detail" : ""}`}>
        <header className="property-editor-toolbar">
          <div className="property-editor-selection-toolbar">
            <Checkbox
              aria-label={i18n.t("detail.selectAllVisibleProperties")}
              checked={allVisibleSelected}
              indeterminate={activeSelectedPropertyIds.size > 0 && !allVisibleSelected}
              disabled={!canEdit || visibleEditableIds.size === 0}
              onChange={() => setSelectedPropertyIds(allVisibleSelected ? [] : [...visibleEditableIds])}
            />
            {activeSelectedPropertyIds.size ? (
            <>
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
              <Popover placement="bottom-end" content={(
                <div className="property-editor-selection-menu">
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
                      <option
                        disabled={!canChangeRenderHint("add", hint)}
                        key={`add:${hint}`}
                        value={`add:${hint}`}
                      >
                        + {i18n.t(`detail.renderHint.${hint}`)}
                      </option>
                    ))}
                    <option
                      disabled={!canChangeRenderHint("remove", "searchable")}
                      value="remove:searchable"
                    >
                      − {i18n.t("detail.renderHint.searchable")}
                    </option>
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
              )}>
                <Button small minimal icon="more" aria-label={i18n.t("table.operations")} />
              </Popover>
            </>
            ) : (
              <div className="property-editor-title">
                <strong>{i18n.t("detail.properties")}</strong>
                <Tag minimal>{i18n.number(configuredPropertyCount)}</Tag>
              </div>
            )}
          </div>
          <div className="property-editor-actions">
            <InputGroup
              aria-label={i18n.t("common.search")}
              className="property-editor-search"
              leftIcon="search"
              onChange={(event) => setSearchQuery(event.currentTarget.value)}
              placeholder={i18n.t("common.search")}
              value={searchQuery}
            />
            {canEdit && !activeSelectedPropertyIds.size ? (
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
              aria-pressed={mappedOnly}
              title={i18n.t("detail.showMappedColumns")}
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
                  <th>{i18n.t("table.status")}</th>
                  <th>{i18n.t("detail.visibility")}</th>
                  <th>{i18n.t("detail.renderHints")}</th>
                  <th>{i18n.t("detail.valueFormatting")}</th>
                  <th aria-label={i18n.t("table.operations")}><Icon icon="cog" /></th>
                </tr>
              </thead>
              <tbody>
                {visibleProperties.map((property) => (
                  <tr
                    aria-selected={isBulkSelected(property)
                      || (propertyEditorVisible && selectedProperty?.id === property.id)}
                    className={[
                      isBulkSelected(property) ? "bulk-selected" : "",
                      propertyEditorVisible && selectedProperty?.id === property.id ? "selected" : ""
                    ].filter(Boolean).join(" ")}
                    key={`${property.derived ? "signal" : "property"}:${property.id}`}
                    onClick={() => {
                      onSelectProperty(property.id);
                      onOpenEditor();
                    }}
                  >
                    <td onClick={(event) => event.stopPropagation()}>
                      <Checkbox
                        aria-label={i18n.t("detail.selectProperty", { property: property.name })}
                        checked={isBulkSelected(property)}
                        disabled={!canEdit || property.derived}
                        onChange={(event) => {
                          const checked = event.currentTarget.checked;
                          setSelectedPropertyIds((current) => checked
                            ? [...new Set([...current.filter((propertyId) => visibleEditableIds.has(propertyId)), property.id])]
                            : current.filter((propertyId) => propertyId !== property.id));
                        }}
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
                        {i18n.number(property.renderHints?.length ?? 0)} {i18n.t("detail.renderHints")}
                      </Tag>
                    </td>
                    <td>
                      <Tag minimal intent={property.valueFormatting ? "primary" : "warning"} rightIcon="caret-down">
                        {property.valueFormatting
                          ? i18n.t(`detail.valueFormatting.${property.valueFormatting.kind}`)
                          : i18n.t("detail.valueFormattingNone")}
                      </Tag>
                    </td>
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
            <EmptyState
              title={i18n.t(properties.length ? "objectWizard.noPropertyMatches" : "detail.noProperties")}
              description={i18n.t(properties.length ? "ontology.catalog.noSearchResultsDescription" : "detail.noPropertiesDescription")}
            />
          </div>
        )}

        {propertyEditorVisible && selectedProperty ? (
          <PropertyEditorDetails
            canEdit={canEdit}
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
            onMapProperty={(sourceField) => onMapProperty(selectedProperty.id, sourceField)}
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
        isOpen={canEdit && Boolean(pendingDeleteProperty)}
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

function bulkRenderHints(
  property: ObjectPropertyRow,
  operation: "add" | "remove",
  hint: OntologyPropertyRenderHint
): OntologyPropertyRenderHint[] {
  const current = property.renderHints ?? [];
  return operation === "add"
    ? [...new Set([...current, hint])]
    : current.filter((candidate) => candidate !== hint);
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
