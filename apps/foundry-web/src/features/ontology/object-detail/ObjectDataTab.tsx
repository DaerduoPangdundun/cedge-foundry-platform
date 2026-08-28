import { Button, Callout, Dialog, DialogBody, DialogFooter, HTMLSelect, Icon, InputGroup, Radio, RadioGroup, Spinner, Switch, Tag } from "@blueprintjs/core";
import type { OntologyObjectEditConflictStrategy, OntologyObjectIndexState } from "#shared/ontology";
import type { PlatformObjectQueryResponse, PlatformObjectRecord } from "#shared/objects";
import { useEffect, useMemo, useState } from "react";
import type { I18nApi } from "../../../i18n";
import { apiGet } from "../../../shared/api";
import type { DataSource, ObjectType, OntologySourceMapping } from "../../../shared/types";
import { localizedText } from "../../../shared/localized-text";
import { PipelineNode } from "./ObjectDetailPrimitives";
import {
  buildObjectDataTabModel,
  type ObjectBackingDatasourceRow,
  type ObjectPropertyRow
} from "./ObjectTypeDetailModel";
import {
  conflictStrategyFor,
  conflictResolutionFor,
  datasourceTimestampProperties,
  objectEditPolicyIssues,
  objectTypeEditPolicyRevision,
  objectUserEditPolicy,
  updateConflictStrategy
} from "./ObjectEditPolicyModel";

export function ObjectDataTab({
  backingDatasources,
  dataSources,
  displayName,
  editsAllowed,
  i18n,
  objectIndex,
  objectType,
  projectId,
  onSaveConfig,
  saving,
  properties,
  sourceMappings
}: {
  backingDatasources: ObjectBackingDatasourceRow[];
  dataSources: DataSource[];
  displayName: string;
  editsAllowed: boolean;
  i18n: I18nApi;
  objectIndex?: OntologyObjectIndexState;
  objectType: ObjectType;
  projectId: string | null;
  onSaveConfig: (objectType: ObjectType) => Promise<void>;
  saving: boolean;
  properties: ObjectPropertyRow[];
  sourceMappings: OntologySourceMapping[];
}) {
  const [previewRecords, setPreviewRecords] = useState<PlatformObjectRecord[]>([]);
  const [previewTotal, setPreviewTotal] = useState<number | null>(null);
  const [previewTotalIsLowerBound, setPreviewTotalIsLowerBound] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewQuery, setPreviewQuery] = useState("");
  const [previewSearchOpen, setPreviewSearchOpen] = useState(false);
  const [previewMode, setPreviewMode] = useState<"records" | "schema">("records");
  const [datasourceMutation, setDatasourceMutation] = useState<{ mode: "add" | "replace"; sourceId?: string } | null>(null);
  const [datasourceCandidateId, setDatasourceCandidateId] = useState("");
  const [datasourceQuery, setDatasourceQuery] = useState("");
  const model = buildObjectDataTabModel(
    backingDatasources,
    displayName,
    i18n,
    properties,
    objectType,
    previewRecords
  );
  const configuredPolicy = useMemo(() => objectUserEditPolicy(objectType), [objectType]);
  const [policy, setPolicy] = useState(configuredPolicy);
  const [manualEditsAllowed, setManualEditsAllowed] = useState(editsAllowed);
  const [backingExpanded, setBackingExpanded] = useState(true);
  const [storageExpanded, setStorageExpanded] = useState(true);
  const indexStatus = objectIndex?.status ?? objectType.objectCountStatus ?? "unavailable";
  const indexIntent = indexStatus === "ready"
    ? "success"
    : indexStatus === "indexing"
      ? "primary"
      : indexStatus === "stale"
        ? "warning"
        : "danger";
  const [collapsedConflictSources, setCollapsedConflictSources] = useState<string[]>([]);
  useEffect(() => setPolicy(configuredPolicy), [configuredPolicy]);
  useEffect(() => setManualEditsAllowed(editsAllowed), [editsAllowed]);
  useEffect(() => {
    const scopedProjectId = projectId?.trim();
    if (!scopedProjectId || !objectType.id) {
      setPreviewRecords([]);
      setPreviewTotal(null);
      setPreviewTotalIsLowerBound(false);
      setPreviewError(null);
      setPreviewLoading(false);
      return;
    }
    let cancelled = false;
    const params = new URLSearchParams({
      objectTypeId: objectType.id,
      projectId: scopedProjectId,
      limit: "8"
    });
    const query = previewQuery.trim();
    if (query) params.set("q", query);
    setPreviewLoading(true);
    setPreviewError(null);
    void apiGet<PlatformObjectQueryResponse>(`/api/objects?${params.toString()}`)
      .then((response) => {
        if (cancelled) return;
        setPreviewRecords(response.items);
        setPreviewTotal(response.total ?? response.items.length);
        setPreviewTotalIsLowerBound(response.totalMode === "lower_bound" && response.page.nextCursor !== null);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setPreviewRecords([]);
        setPreviewTotal(null);
        setPreviewTotalIsLowerBound(false);
        setPreviewError(error instanceof Error ? error.message : i18n.t("common.notAvailable"));
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [objectType.id, previewQuery, projectId]);
  useEffect(() => {
    setPreviewMode("records");
    setPreviewQuery("");
    setPreviewSearchOpen(false);
  }, [objectType.id]);
  const policyChanged = manualEditsAllowed !== editsAllowed
    || JSON.stringify(policy) !== JSON.stringify(configuredPolicy);
  const policyIssues = manualEditsAllowed
    ? objectEditPolicyIssues(objectType, policy, sourceMappings)
    : [];
  const mappedDatasourceIds = useMemo(() => new Set(sourceMappings
    .filter((mapping) => mapping.targetObjectTypeId === objectType.id)
    .map((mapping) => mapping.dataSourceId)), [objectType.id, sourceMappings]);
  const configuredDatasourceIds = new Set(objectType.dataSources ?? []);
  const datasourceCandidates = useMemo(() => {
    const query = datasourceQuery.trim().toLocaleLowerCase();
    return dataSources.filter((source) => {
      if (datasourceMutation?.mode === "add" && configuredDatasourceIds.has(source.id)) return false;
      if (datasourceMutation?.mode === "replace" && source.id === datasourceMutation.sourceId) return false;
      if (!query) return true;
      const label = localizedText(source.label, i18n.locale) ?? source.name ?? source.id;
      return [label, source.id, localizedText(source.description, i18n.locale)]
        .some((value) => value?.toLocaleLowerCase().includes(query));
    });
  }, [dataSources, datasourceMutation, datasourceQuery, i18n.locale, objectType.dataSources]);

  function openDatasourceMutation(mode: "add" | "replace", sourceId?: string) {
    setDatasourceMutation({ mode, sourceId });
    setDatasourceCandidateId("");
    setDatasourceQuery("");
  }

  function closeDatasourceMutation() {
    setDatasourceMutation(null);
    setDatasourceCandidateId("");
    setDatasourceQuery("");
  }

  function createDatasourceMutationDraft() {
    if (saving || !datasourceMutation || !datasourceCandidateId || !mappedDatasourceIds.has(datasourceCandidateId)) return;
    const current = objectType.dataSources ?? [];
    const next = datasourceMutation.mode === "add"
      ? [...new Set([...current, datasourceCandidateId])]
      : current.map((id) => id === datasourceMutation.sourceId ? datasourceCandidateId : id);
    onSaveConfig({ ...objectType, dataSources: next });
    closeDatasourceMutation();
  }

  return (
    <div className="detail-body datasource-workspace">
      <section className="datasource-config-card backing-datasource-card">
        <header>
          <span>
            <Icon icon="th" />
            <strong>{i18n.t("detail.backingDatasource")}</strong>
          </span>
          <Button
            small
            minimal
            icon={backingExpanded ? "chevron-up" : "chevron-down"}
            aria-label={i18n.t("detail.backingDatasource")}
            onClick={() => setBackingExpanded((expanded) => !expanded)}
          />
        </header>
        {backingExpanded ? <p>{i18n.t("detail.backingDatasourceDescription")}</p> : null}
        {backingExpanded ? <div className="backing-datasource-list">
          {backingDatasources.map((source) => (
            <div className="backing-datasource-row" key={source.id}>
              <div className="backing-datasource-entry">
                <Icon icon={source.sourceKind === "project-dataset" ? "folder-open" : "th"} />
                <span>
                  <strong>{source.name}</strong>
                  <small>{source.path}</small>
                </span>
              </div>
              <dl className="backing-datasource-facts">
                <div>
                  <dt>{i18n.t("table.status")}</dt>
                  <dd><Tag minimal intent={source.statusIntent}>{source.status}</Tag></dd>
                </div>
                <div>
                  <dt>{i18n.t("detail.properties")}</dt>
                  <dd>{i18n.number(source.coverageCount)}</dd>
                </div>
                <div>
                  <dt>{i18n.t("detail.data")}</dt>
                  <dd>{source.description}</dd>
                </div>
              </dl>
              <div className="backing-datasource-actions">
                <Button
                  disabled={saving}
                  small
                  outlined
                  icon="edit"
                  onClick={() => openDatasourceMutation("replace", source.id)}
                  text={i18n.t("detail.replaceBackingDatasource")}
                />
              </div>
            </div>
          ))}
        </div> : null}
        {backingExpanded ? (
          <Button
            className="datasource-add-button"
            disabled={saving}
            small
            outlined
            icon="plus"
            onClick={() => openDatasourceMutation("add")}
            text={i18n.t("detail.addBackingDatasource")}
          />
        ) : null}
      </section>

      <section className="datasource-config-card edits-config-card">
        <header>
          <span>
            <Icon icon="exchange" />
            <strong>{i18n.t("detail.edits")}</strong>
          </span>
          <Button
            small
            intent="primary"
            loading={saving}
            disabled={saving || !policyChanged || policyIssues.length > 0}
            text={i18n.t("common.save")}
            onClick={() => onSaveConfig(objectTypeEditPolicyRevision(
              objectType,
              policy,
              sourceMappings,
              manualEditsAllowed
            ))}
          />
        </header>
        <div className="edit-toggle-row">
          <span>
            <strong>{i18n.t("detail.allowEdits")}</strong>
            <small>{i18n.t("detail.allowEditsDescription")}</small>
          </span>
          <Switch
            aria-label={i18n.t("detail.allowEdits")}
            checked={manualEditsAllowed}
            disabled={saving}
            onChange={(event) => setManualEditsAllowed(event.currentTarget.checked)}
          />
        </div>
        <div className="object-edits-history">
          <header>
            <strong>{i18n.t("detail.objectEditsHistory")}</strong>
            <a
              className="bp6-button bp6-minimal bp6-small capability-doc-link"
              href="https://www.palantir.com/docs/foundry/object-link-types/allow-editing"
              rel="noreferrer"
              target="_blank"
            >{i18n.t("common.learnMore")}</a>
          </header>
          <div className="object-edits-history__body">
            <p>{i18n.t("detail.objectEditsHistoryDescription")}</p>
            <div className="edit-toggle-row edit-toggle-row--compact">
              <span>
                <strong>{i18n.t("detail.enableObjectEditHistory")}</strong>
                <small>{i18n.t("detail.enableObjectEditHistoryDescription")}</small>
              </span>
              <Switch
                aria-label={i18n.t("detail.enableObjectEditHistory")}
                checked={policy.historyEnabled}
                disabled={!manualEditsAllowed || saving}
                onChange={(event) => setPolicy((current) => ({
                  ...current,
                  historyEnabled: event.currentTarget.checked
                }))}
              />
            </div>
            <div className="edit-toggle-row edit-toggle-row--compact is-disabled">
              <span>
                <strong>{i18n.t("detail.storeAllProperties")}</strong>
                <small>{i18n.t("detail.storeAllPropertiesDescription")}</small>
              </span>
              <Switch
                aria-label={i18n.t("detail.storeAllProperties")}
                checked={policy.storeAllProperties}
                disabled={!manualEditsAllowed || !policy.historyEnabled || saving}
                onChange={(event) => setPolicy((current) => ({
                  ...current,
                  storeAllProperties: event.currentTarget.checked
                }))}
              />
            </div>
          </div>
        </div>

        <div className="conflict-resolution-panel">
          <header>
            <strong>{i18n.t("detail.conflictResolution")}</strong>
          </header>
          <div className="conflict-resolution-panel__body">
            <p>{i18n.t("detail.conflictResolutionDescription")}</p>
            {backingDatasources.map((source) => {
              const collapsed = collapsedConflictSources.includes(source.id);
              const resolution = conflictResolutionFor(policy, source.id);
              const strategy = conflictStrategyFor(policy, source.id);
              const timestampProperties = datasourceTimestampProperties(objectType, source.id, sourceMappings);
              const propertyIds = sourceMappings
                .filter((mapping) => mapping.dataSourceId === source.id && mapping.targetObjectTypeId === objectType.id)
                .flatMap((mapping) => mapping.fields)
                .map((field) => field.targetPropertyId)
                .filter((propertyId): propertyId is string => Boolean(propertyId));
              return (
              <div className="conflict-source-card" key={source.id}>
                <header>
                  <span>
                    <Icon icon="th" />
                    <strong>{source.name}</strong>
                  </span>
                  <Button
                    small
                    minimal
                    icon={collapsed ? "chevron-down" : "chevron-up"}
                    aria-label={i18n.t("detail.collapseConflictSource")}
                    onClick={() => setCollapsedConflictSources((current) => collapsed
                      ? current.filter((sourceId) => sourceId !== source.id)
                      : [...current, source.id])}
                  />
                </header>
                {collapsed ? null : (
                  <>
                <span className="conflict-source-properties">
                  {i18n.t("common.properties", { count: i18n.number(properties.length) })}
                </span>
                <div className="conflict-strategy-row">
                  <span className="conflict-strategy-label">
                    {i18n.t("detail.conflictResolutionStrategy")}
                    <Icon icon="help" />
                  </span>
                  <RadioGroup
                    className="conflict-strategy-options"
                    disabled={!manualEditsAllowed || saving}
                    name={`object-conflict-resolution-${source.id}`}
                    selectedValue={strategy}
                    onChange={(event) => setPolicy((current) => updateConflictStrategy(
                      current,
                      source.id,
                      propertyIds,
                      event.currentTarget.value as OntologyObjectEditConflictStrategy,
                      resolution?.sourceTimestampPropertyId
                    ))}
                  >
                    <Radio
                      labelElement={<span><strong>{i18n.t("detail.applyUserEdits")}</strong> <Tag minimal>{i18n.t("common.default")}</Tag></span>}
                      value="apply_user_edits"
                    />
                    <Radio label={i18n.t("detail.applyMostRecentValue")} value="apply_most_recent" />
                  </RadioGroup>
                  {strategy === "apply_most_recent" ? (
                    <label className="conflict-timestamp-property">
                      <span>{i18n.t("detail.sourceTimestampProperty")}</span>
                      <HTMLSelect
                        fill
                        disabled={!manualEditsAllowed || timestampProperties.length === 0 || saving}
                        value={resolution?.sourceTimestampPropertyId ?? ""}
                        onChange={(event) => setPolicy((current) => updateConflictStrategy(
                          current,
                          source.id,
                          propertyIds,
                          strategy,
                          event.currentTarget.value
                        ))}
                      >
                        <option value="">{i18n.t("detail.selectSourceTimestampProperty")}</option>
                        {timestampProperties.map((property) => (
                          <option key={property.id} value={property.id}>
                            {typeof property.label === "string" ? property.label : property.label.default}
                          </option>
                        ))}
                      </HTMLSelect>
                      <small>{i18n.t("detail.sourceTimestampPropertyDescription")}</small>
                    </label>
                  ) : null}
                </div>
                  </>
                )}
              </div>
              );
            })}
            {policyIssues.length ? (
              <Callout intent="warning" icon="warning-sign">
                {i18n.t("detail.mostRecentTimestampRequired")}
              </Callout>
            ) : null}
          </div>
        </div>

        <div className="edit-toggle-row action-log-toggle">
          <span>
            <strong>{i18n.t("detail.onlyAllowActionTypesWithLogs")}</strong>
            <small>{i18n.t("detail.onlyAllowActionTypesWithLogsDescription")}</small>
          </span>
          <Switch
            aria-label={i18n.t("detail.onlyAllowActionTypesWithLogs")}
            checked={policy.requireActionLogs}
            disabled={!manualEditsAllowed || saving}
            onChange={(event) => setPolicy((current) => ({
              ...current,
              requireActionLogs: event.currentTarget.checked
            }))}
          />
        </div>
      </section>

      <section className="datasource-config-card object-storage-card">
        <header>
          <span>
            <Icon icon="database" />
            <strong>{i18n.t("detail.objectStorageV2")}</strong>
          </span>
          <Button
            small
            minimal
            icon={storageExpanded ? "chevron-up" : "chevron-down"}
            aria-label={i18n.t("detail.objectStorageV2")}
            onClick={() => setStorageExpanded((expanded) => !expanded)}
          />
        </header>
        {storageExpanded ? (
          <>
        <p>{model.hasRealBackingDatasource ? i18n.t("detail.objectStorageV2Description") : i18n.t("detail.objectStorageV2NotConfiguredDescription")}</p>
        <div className={model.hasRealBackingDatasource ? "object-storage-row" : "object-storage-row is-placeholder"}>
          <Icon icon="database" />
          <span>
            <strong>{i18n.t("detail.objectStorageV2")}</strong>
            <small>{model.hasRealBackingDatasource ? i18n.t("detail.defaultObjectDataStore") : i18n.t("detail.noRealBackingDatasource")}</small>
          </span>
          <dl>
            <div>
              <dt>{i18n.t("detail.data")}</dt>
              <dd><Tag minimal intent={model.storageDataStatusIntent} icon={model.storageDataStatusIntent === "primary" ? "tick-circle" : "warning-sign"}>{model.storageDataStatus}</Tag></dd>
            </div>
            <div>
              <dt>{i18n.t("detail.schema")}</dt>
              <dd><Tag minimal intent={model.storageSchemaStatusIntent}>{model.storageSchemaStatus}</Tag></dd>
            </div>
          </dl>
        </div>

        <div className="object-storage-row object-index-evidence-row">
          <Icon icon="search" />
          <span>
            <strong>{i18n.t("detail.objectIndexEvidence")}</strong>
            <small>{i18n.t("detail.objectIndexEvidenceDescription")}</small>
          </span>
          <dl>
            <div>
              <dt>{i18n.t("table.status")}</dt>
              <dd><Tag minimal intent={indexIntent}>{i18n.t(`ontology.objectIndex.${indexStatus}`)}</Tag></dd>
            </div>
            <div>
              <dt>{i18n.t("detail.objectCount")}</dt>
              <dd>{indexStatus === "ready" && Number.isFinite(objectType.objectCount)
                ? i18n.number(objectType.objectCount ?? 0)
                : i18n.t("common.notAvailable")}</dd>
            </div>
            <div>
              <dt>{i18n.t("detail.activeOntologyVersion")}</dt>
              <dd>{objectIndex?.activeOntologyVersionId ?? i18n.t("common.notAvailable")}</dd>
            </div>
            <div>
              <dt>{i18n.t("detail.indexSnapshot")}</dt>
              <dd>{objectIndex?.snapshotId ?? i18n.t("common.notAvailable")}</dd>
            </div>
            <div>
              <dt>{i18n.t("detail.snapshotOntologyVersion")}</dt>
              <dd>{objectIndex?.snapshotOntologyVersionId ?? i18n.t("common.notAvailable")}</dd>
            </div>
            <div>
              <dt>{i18n.t("detail.indexedAt")}</dt>
              <dd>{objectIndex?.indexedAt
                ? new Date(objectIndex.indexedAt).toLocaleString(i18n.locale)
                : i18n.t("common.notAvailable")}</dd>
            </div>
          </dl>
        </div>

        <div className="live-pipeline-section">
          <header>
            <strong>{i18n.t("detail.livePipeline")}</strong>
          </header>
          <p>{model.livePipelineAvailable
            ? i18n.t("detail.livePipelineDescription")
            : model.hasRealBackingDatasource
              ? i18n.t("detail.livePipelineMetadataUnavailableDescription")
              : i18n.t("detail.livePipelineUnavailableDescription")}</p>
          {model.livePipelineAvailable ? (
            <div className="live-pipeline-canvas">
              <div className="ontology-pipeline-flow">
                {model.pipelineNodes.map((node) => (
                  <PipelineNode
                    key={node.id}
                    label={node.label}
                    icon={node.icon}
                    progress={node.progress}
                    status={node.status}
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="live-pipeline-empty">
              <Icon icon="warning-sign" size={26} />
              <strong>{model.hasRealBackingDatasource ? i18n.status("unknown") : i18n.t("detail.livePipelineNotConfigured")}</strong>
              <span>{model.hasRealBackingDatasource
                ? i18n.t("detail.livePipelineMetadataUnavailableDescription")
                : i18n.t("detail.livePipelineUnavailableDescription")}</span>
            </div>
          )}
        </div>
          </>
        ) : null}
      </section>

      <section className="object-preview-tray" aria-label={i18n.t("detail.objectPreview")}>
        <header className="object-preview-toolbar">
          <span className="object-preview-object">
            <Icon icon="cube" />
            <span>
              <strong>{i18n.t(previewMode === "records" ? "detail.objectPreview" : "detail.schemaSamplePreview")}</strong>
              <small>{previewMode === "records"
                ? i18n.t("preview.callout")
                : i18n.t(model.hasRealBackingDatasource
                  ? "detail.schemaSamplePreviewWithDatasource"
                  : "detail.schemaSamplePreviewNoDatasource")}</small>
            </span>
          </span>
          <span className="object-preview-actions">
            {previewSearchOpen ? (
              <InputGroup
                aria-label={i18n.t("common.search")}
                autoFocus
                leftIcon="search"
                placeholder={i18n.t("common.search")}
                small
                value={previewQuery}
                onChange={(event) => setPreviewQuery(event.currentTarget.value)}
              />
            ) : null}
            <Button
              active={previewSearchOpen}
              disabled={!projectId || previewMode === "schema"}
              small
              minimal
              icon="search"
              aria-label={i18n.t("common.search")}
              onClick={() => {
                setPreviewSearchOpen((current) => !current);
                if (previewSearchOpen) setPreviewQuery("");
              }}
              title={!projectId ? i18n.t("common.notAvailable") : undefined}
            />
            <Button
              active={previewMode === "records"}
              aria-pressed={previewMode === "records"}
              small
              icon="cube"
              onClick={() => setPreviewMode("records")}
              text={i18n.t("detail.previewObjects")}
            />
            <Button
              active={previewMode === "schema"}
              aria-pressed={previewMode === "schema"}
              small
              icon="properties"
              onClick={() => {
                setPreviewMode("schema");
                setPreviewSearchOpen(false);
              }}
              text={i18n.t("detail.schemaOnly")}
            />
            <span className="object-preview-view-label"><Icon icon="th" />{i18n.t("detail.previewTable")}</span>
          </span>
        </header>
        <div className="object-preview-table-wrap">
          {previewLoading ? (
            <div className="object-preview-empty">
              <Spinner size={28} />
            </div>
          ) : model.previewColumns.length && (previewMode === "schema" || model.previewRows.length) ? (
            <table className="object-preview-table">
              <thead>
                <tr>
                  <th>{i18n.t("detail.rowNumber")}</th>
                  {model.previewColumns.map((column) => (
                    <th key={column.id}>
                      <span>{column.label}</span>
                      <small>{column.type}</small>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(previewMode === "records" ? model.previewRows : []).map((row, rowIndex) => (
                  <tr key={row.id}>
                    <td>{rowIndex + 1}</td>
                    {model.previewColumns.map((column) => (
                      <td key={column.id}>{row.values[column.id]}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : previewError ? (
            <div className="object-preview-empty">
              <Icon icon="warning-sign" size={34} />
              <strong>{previewError}</strong>
            </div>
          ) : (
            <div className="object-preview-empty">
              <Icon icon="search" size={34} />
              <strong>
                {previewQuery.trim()
                  ? i18n.t("launch.noResults")
                  : model.previewColumns.length
                    ? i18n.t("detail.schemaOnly")
                    : i18n.t("detail.noPreviewColumns")}
              </strong>
            </div>
          )}
        </div>
        <footer>
          <span>{previewMode === "schema"
            ? i18n.t("detail.previewSchemaNoRows")
            : i18n.t(previewTotalIsLowerBound
              ? "detail.previewRowsSummaryLowerBound"
              : "detail.previewRowsSummary", {
              shown: i18n.number(model.previewRows.length),
              total: i18n.number(previewTotal ?? model.previewRows.length)
            })}</span>
          <span>{i18n.t("datasetPreview.columnsShown", { columns: i18n.number(model.previewColumns.length) })}</span>
          <span>{i18n.t(previewMode === "records" ? "detail.previewObjects" : "detail.schemaSampleOnly")}</span>
        </footer>
      </section>
      <Dialog
        className="backing-datasource-dialog"
        isOpen={datasourceMutation !== null}
        title={i18n.t(datasourceMutation?.mode === "replace"
          ? "detail.replaceBackingDatasource"
          : "detail.addBackingDatasource")}
        onClose={saving ? undefined : closeDatasourceMutation}
      >
        <DialogBody>
          <p>{i18n.t("detail.datasourceMutationDescription")}</p>
          <Callout intent="warning" icon="warning-sign">
            {i18n.t("detail.datasourceMutationImpact")}
          </Callout>
          <InputGroup
            fill
            leftIcon="search"
            disabled={saving}
            placeholder={i18n.t("detail.datasourceSearch")}
            value={datasourceQuery}
            onChange={(event) => setDatasourceQuery(event.currentTarget.value)}
          />
          <div className="backing-datasource-dialog__list" role="radiogroup" aria-label={i18n.t("detail.backingDatasource")}>
            {datasourceCandidates.map((source) => {
              const mapped = mappedDatasourceIds.has(source.id);
              const label = localizedText(source.label, i18n.locale) ?? source.name ?? source.id;
              return (
                <button
                  aria-checked={datasourceCandidateId === source.id}
                  className={[
                    "backing-datasource-candidate",
                    mapped ? undefined : "is-unmapped",
                    datasourceCandidateId === source.id ? "selected" : undefined
                  ].filter(Boolean).join(" ")}
                  disabled={!mapped || saving}
                  key={source.id}
                  onClick={() => {
                    if (!saving) setDatasourceCandidateId(source.id);
                  }}
                  role="radio"
                  type="button"
                >
                  <Icon icon={mapped ? "data-connection" : "disable"} />
                  <span>
                    <strong>{label}</strong>
                    <small>{source.id}</small>
                  </span>
                  <Tag minimal intent={mapped ? "success" : "danger"}>
                    {i18n.t(mapped ? "detail.datasourceMappedCandidate" : "detail.datasourceMappingRequired")}
                  </Tag>
                </button>
              );
            })}
            {!datasourceCandidates.length ? (
              <div className="backing-datasource-dialog__empty">{i18n.t("detail.datasourceNoCandidates")}</div>
            ) : null}
          </div>
        </DialogBody>
        <DialogFooter actions={(
          <>
            <Button disabled={saving} text={i18n.t("common.cancel")} onClick={closeDatasourceMutation} />
            <Button
              intent="primary"
              icon="changes"
              disabled={!datasourceCandidateId || !mappedDatasourceIds.has(datasourceCandidateId) || saving}
              text={i18n.t("detail.datasourceCreateDraft")}
              onClick={createDatasourceMutationDraft}
            />
          </>
        )} />
      </Dialog>
    </div>
  );
}
