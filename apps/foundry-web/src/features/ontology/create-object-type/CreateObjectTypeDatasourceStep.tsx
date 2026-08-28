import { Button, Callout, Icon, InputGroup, Intent } from "@blueprintjs/core";
import { useMemo, useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { CreateObjectTypeWizardValue, DataSource, OntologySourceMapping } from "../../../shared/types";
import {
  buildCreateObjectTypeDatasourceOptions,
  selectedCreateObjectTypeDatasourceLabel,
  type CreateObjectTypeDatasourceSchema
} from "./CreateObjectTypeModel";

type CreateObjectTypeDatasourceStepProps = {
  backingDatasetLocation: string;
  backingMode: CreateObjectTypeWizardValue["backingMode"];
  dataSources: DataSource[];
  datasourceId: string;
  hasBackingDataset: boolean;
  permissionRowOpen: boolean;
  sourceMappings?: OntologySourceMapping[];
  selectedDatasourceSchema: CreateObjectTypeDatasourceSchema;
  selectedDatasourceColumnCount: number;
  selectedDatasourceHasKnownSchema: boolean;
  onBackingModeChange: (mode: CreateObjectTypeWizardValue["backingMode"]) => void;
  onDatasourceIdChange: (id: string) => void;
  onOpenBackingDatasetDialog: () => void;
  onPermissionRowOpenChange: (open: boolean) => void;
};

function backingDatasetLocationDisplay(location: string): { label: string; parent?: string } {
  const normalized = location.trim().replace(/\\/g, "/").replace(/\/+$/g, "");
  if (!normalized) return { label: "" };
  const parts = normalized.split("/").filter(Boolean);
  const label = parts.at(-1) ?? normalized;
  const parentParts = parts.slice(0, -1);
  const parent = normalized.startsWith("/") ? `/${parentParts.join("/")}` : parentParts.join("/");
  return parent ? { label, parent } : { label };
}

export function CreateObjectTypeDatasourceStep({
  backingDatasetLocation,
  backingMode,
  dataSources,
  datasourceId,
  hasBackingDataset,
  permissionRowOpen,
  sourceMappings = [],
  selectedDatasourceSchema,
  selectedDatasourceColumnCount,
  selectedDatasourceHasKnownSchema,
  onBackingModeChange,
  onDatasourceIdChange,
  onOpenBackingDatasetDialog,
  onPermissionRowOpenChange
}: CreateObjectTypeDatasourceStepProps) {
  const i18n = useI18n();
  const [datasourcePickerOpen, setDatasourcePickerOpen] = useState(false);
  const [datasourceQuery, setDatasourceQuery] = useState("");
  const datasourceOptions = useMemo(
    () => buildCreateObjectTypeDatasourceOptions(dataSources, i18n, sourceMappings),
    [dataSources, i18n, sourceMappings]
  );
  const filteredDatasourceOptions = useMemo(() => {
    const query = datasourceQuery.trim().toLocaleLowerCase();
    if (!query) return datasourceOptions;
    return datasourceOptions.filter((source) => [
      source.label,
      source.id,
      source.kind,
      source.projectId,
      source.resourceName,
      source.description
    ].some((value) => value?.toLocaleLowerCase().includes(query)));
  }, [datasourceOptions, datasourceQuery]);
  const selectedDatasourceName = selectedCreateObjectTypeDatasourceLabel(datasourceOptions, datasourceId, i18n);
  const backingDatasetDisplay = backingDatasetLocationDisplay(backingDatasetLocation);

  return (
    <div className="object-wizard-stack">
      <label className="object-wizard-label">{i18n.t("objectWizard.datasource")}</label>
      <div className="object-wizard-choice-grid">
        <button className={backingMode === "generated" ? "object-wizard-choice active" : "object-wizard-choice"} onClick={onOpenBackingDatasetDialog} type="button">
          <Icon icon="build" />
          <span>
            <strong>{i18n.t("objectWizard.continueWithoutDatasource")}</strong>
            <small>{i18n.t("objectWizard.generateDataset")}</small>
          </span>
          {backingMode === "generated" ? <Icon icon="tick" /> : null}
        </button>
        <button
          className={backingMode === "existing" ? "object-wizard-choice active" : "object-wizard-choice"}
          onClick={() => {
            onBackingModeChange("existing");
            if (!datasourceId) setDatasourcePickerOpen(true);
          }}
          type="button"
        >
          <Icon icon="th" />
          <span>
            <strong>{i18n.t("objectWizard.useExistingDatasource")}</strong>
            <small>{i18n.t("objectWizard.selectExistingDatasource")}</small>
          </span>
          {backingMode === "existing" ? <Icon icon="tick" /> : null}
        </button>
      </div>
      {backingMode === "generated" ? (
        <div className="object-wizard-location">
          <label>
            <span>{i18n.t("objectWizard.permissionLocation")}</span>
            <Icon icon="help" />
          </label>
          {hasBackingDataset ? (
            <div className="object-wizard-location-card">
              <div className="object-wizard-location-main">
                <Icon icon="folder-close" />
                <span>
                  <strong>{backingDatasetDisplay.label}</strong>
                  {backingDatasetDisplay.parent ? <small>{backingDatasetDisplay.parent}</small> : null}
                </span>
                <Button icon="edit" onClick={onOpenBackingDatasetDialog}>
                  {i18n.t("objectWizard.replace")}
                </Button>
              </div>
              <button className="object-wizard-permission-row" onClick={() => onPermissionRowOpenChange(!permissionRowOpen)} type="button">
                <span>
                  <Icon icon="info-sign" />
                  <strong>{i18n.t("objectWizard.instancePermission")}</strong>
                </span>
                <Icon icon={permissionRowOpen ? "chevron-up" : "chevron-down"} />
              </button>
              {permissionRowOpen ? (
                <p className="object-wizard-permission-detail">{i18n.t("objectWizard.instancePermissionDescription")}</p>
              ) : null}
            </div>
          ) : (
            <div className="object-wizard-location-empty">
              <Icon icon="search" />
              <span className="object-wizard-location-value">{i18n.t("objectWizard.noLocationSelected")}</span>
              <Button icon="folder-open" onClick={onOpenBackingDatasetDialog}>
                {i18n.t("objectWizard.selectFolder")}
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="object-wizard-location object-wizard-existing-datasource">
          <label>
            <span>{i18n.t("objectWizard.selectDatasourceToBack")}</span>
          </label>
          <div className="object-wizard-location-card">
            <div className="object-wizard-location-main object-wizard-datasource-main">
              <Icon icon="panel-table" />
              <span>
                <strong>{selectedDatasourceName}</strong>
                <small>{datasourceId || i18n.t("objectWizard.noDatasourceSelected")}</small>
              </span>
              <Button
                icon={datasourceId ? "edit" : "search"}
                onClick={() => setDatasourcePickerOpen((open) => !open)}
              >
                {i18n.t(datasourceId ? "objectWizard.changeDatasource" : "objectWizard.chooseDatasource")}
              </Button>
            </div>
            <button className="object-wizard-permission-row" onClick={() => onPermissionRowOpenChange(!permissionRowOpen)} type="button">
              <span>
                <Icon icon="info-sign" />
                <strong>{i18n.t("objectWizard.instancePermission")}</strong>
              </span>
              <Icon icon={permissionRowOpen ? "chevron-up" : "chevron-down"} />
            </button>
            {permissionRowOpen ? (
              <p className="object-wizard-permission-detail">{i18n.t("objectWizard.instancePermissionDescription")}</p>
            ) : null}
          </div>
          {datasourcePickerOpen ? (
            <section
              aria-label={i18n.t("objectWizard.chooseDatasource")}
              className="object-wizard-datasource-picker"
            >
              <div className="object-wizard-datasource-picker__header">
                <div>
                  <strong>{i18n.t("objectWizard.chooseDatasource")}</strong>
                  <small>{i18n.t("objectWizard.datasourcePickerResults", { count: filteredDatasourceOptions.length })}</small>
                </div>
                <Button
                  aria-label={i18n.t("common.close")}
                  icon="cross"
                  minimal
                  onClick={() => setDatasourcePickerOpen(false)}
                />
              </div>
              <div className="object-wizard-datasource-search">
                <InputGroup
                  aria-label={i18n.t("objectWizard.searchDatasources")}
                  autoFocus
                  leftIcon="search"
                  onChange={(event) => setDatasourceQuery(event.currentTarget.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") setDatasourcePickerOpen(false);
                  }}
                  placeholder={i18n.t("objectWizard.searchDatasources")}
                  type="search"
                  value={datasourceQuery}
                />
              </div>
              <div
                aria-label={i18n.t("objectWizard.datasourcePickerResults", { count: filteredDatasourceOptions.length })}
                className="object-wizard-datasource-results"
                role="listbox"
              >
                {filteredDatasourceOptions.length ? filteredDatasourceOptions.map((source) => (
                  <button
                    aria-selected={source.id === datasourceId}
                    className={source.id === datasourceId
                      ? "object-wizard-datasource-result selected"
                      : "object-wizard-datasource-result"}
                    key={source.id}
                    onClick={() => {
                      onDatasourceIdChange(source.id);
                      setDatasourcePickerOpen(false);
                      setDatasourceQuery("");
                    }}
                    role="option"
                    type="button"
                  >
                    <Icon icon="panel-table" />
                    <span className="object-wizard-datasource-result__content">
                      <span className="object-wizard-datasource-result__title">
                        <strong>{source.label}</strong>
                        {source.id === datasourceId ? (
                          <span className="object-wizard-datasource-selected">
                            <Icon icon="tick" />
                            {i18n.t("objectWizard.selectedDatasource")}
                          </span>
                        ) : null}
                      </span>
                      <code>{source.id}</code>
                      {source.description ? <small>{source.description}</small> : null}
                      <span className="object-wizard-datasource-result__metadata">
                        <span>{source.kind}</span>
                        <span className={`status-${source.status}`}>{i18n.status(source.status)}</span>
                        <span className={`schema-${source.schemaStatus}`}>
                          {source.schemaStatus === "available"
                            ? i18n.t("objectWizard.datasourceSchemaColumns", { count: source.columnCount })
                            : source.schemaStatus === "unsupported"
                              ? i18n.t("objectWizard.datasourceSchemaUnsupported", { count: source.unsupportedFieldCount })
                              : i18n.t("objectWizard.datasourceSchemaUnavailable")}
                        </span>
                        {source.resourceName ? <span>{source.resourceName}</span> : null}
                        {source.projectId ? <span>{source.projectId}</span> : null}
                      </span>
                    </span>
                  </button>
                )) : (
                  <div className="object-wizard-datasource-empty">
                    <Icon icon="search" />
                    <strong>{i18n.t("objectWizard.noDatasourceMatches")}</strong>
                  </div>
                )}
              </div>
            </section>
          ) : null}
          {selectedDatasourceSchema.unsupportedFields.length ? (
            <Callout intent={Intent.DANGER} icon="error" title={i18n.t("objectWizard.datasourceNotSupported")}>
              {i18n.t("objectWizard.validation.datasourceComplexTypes", {
                fields: selectedDatasourceSchema.unsupportedFields.map((field) => field.sourceField).join(", ")
              })}
            </Callout>
          ) : selectedDatasourceHasKnownSchema ? (
            <Callout intent={Intent.PRIMARY} icon="automatic-updates">
              {i18n.t("objectWizard.datasourceColumnsMapped", { count: selectedDatasourceColumnCount })}
            </Callout>
          ) : datasourceId ? (
            <Callout intent={Intent.WARNING} icon="warning-sign">
              {i18n.t("objectWizard.validation.datasourceSchemaUnavailable")}
            </Callout>
          ) : null}
        </div>
      )}
    </div>
  );
}
