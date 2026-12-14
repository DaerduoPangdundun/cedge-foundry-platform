import { Button, Callout, Dialog, DialogBody, DialogFooter, HTMLSelect, Icon, InputGroup, Radio, RadioGroup, Switch, Tag } from "@blueprintjs/core";
import type { OntologyObjectEditConflictStrategy, OntologyObjectIndexState } from "#shared/ontology";
import { useEffect, useMemo, useState } from "react";
import type { I18nApi } from "../../../i18n";
import type { DataSource, ObjectType, OntologySourceMapping, SaveObjectTypeConfig } from "../../../shared/types";
import { localizedText } from "../../../shared/localized-text";
import { ontologyRecordPreviewScope } from "../../../shared/object-record-preview";
import { PipelineNode } from "./ObjectDetailPrimitives";
import { ObjectRecordPreview } from "./ObjectRecordPreview";
import {
  buildObjectDataTabModel,
  type ObjectBackingDatasourceRow,
  type ObjectPropertyRow
} from "./ObjectTypeDetailModel";
import {
  conflictStrategyFor,
  conflictResolutionFor,
  datasourceTimestampProperties,
  mappingTargetsObject,
  objectEditPolicyIssues,
  objectTypeEditPolicyRevision,
  objectUserEditPolicy,
  updateConflictStrategy
} from "./ObjectEditPolicyModel";

export function ObjectDataTab({
  backingDatasources,
  branchId = "main",
  canEdit = true,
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
  branchId?: string;
  canEdit?: boolean;
  dataSources: DataSource[];
  displayName: string;
  editsAllowed: boolean;
  i18n: I18nApi;
  objectIndex?: OntologyObjectIndexState;
  objectType: ObjectType;
  projectId: string | null;
  onSaveConfig: SaveObjectTypeConfig;
  saving: boolean;
  properties: ObjectPropertyRow[];
  sourceMappings: OntologySourceMapping[];
}) {
  const [datasourceMutation, setDatasourceMutation] = useState<{ mode: "add" | "replace"; sourceId?: string } | null>(null);
  const [datasourceCandidateId, setDatasourceCandidateId] = useState("");
  const [datasourceQuery, setDatasourceQuery] = useState("");
  const [datasourceSaveError, setDatasourceSaveError] = useState("");
  const model = buildObjectDataTabModel(
    backingDatasources,
    displayName,
    i18n,
    properties,
    objectType
  );
  const previewScope = ontologyRecordPreviewScope(objectType, projectId, branchId);
  const configuredPolicy = useMemo(() => objectUserEditPolicy(objectType), [objectType]);
  const [policy, setPolicy] = useState(configuredPolicy);
  const [manualEditsAllowed, setManualEditsAllowed] = useState(editsAllowed);
  const editsDisabled = saving || !canEdit;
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
  const policyChanged = manualEditsAllowed !== editsAllowed
    || JSON.stringify(policy) !== JSON.stringify(configuredPolicy);
  const policyIssues = manualEditsAllowed
    ? objectEditPolicyIssues(objectType, policy, sourceMappings)
    : [];
  const mappedDatasourceIds = useMemo(() => new Set(sourceMappings
    .filter((mapping) => mappingTargetsObject(mapping, objectType))
    .map((mapping) => mapping.dataSourceId)), [objectType, sourceMappings]);
  const configuredDatasourceIds = new Set(objectType.dataSources ?? []);
  const datasourceCandidates = useMemo(() => {
    const query = datasourceQuery.trim().toLocaleLowerCase();
    return dataSources.filter((source) => {
      if (configuredDatasourceIds.has(source.id)) return false;
      if (!query) return true;
      const label = localizedText(source.label, i18n.locale) ?? source.name ?? source.id;
      return [label, source.id, localizedText(source.description, i18n.locale)]
        .some((value) => value?.toLocaleLowerCase().includes(query));
    });
  }, [dataSources, datasourceQuery, i18n.locale, objectType.dataSources]);
  const canCreateDatasourceDraft = datasourceCandidateId
    && !configuredDatasourceIds.has(datasourceCandidateId)
    && mappedDatasourceIds.has(datasourceCandidateId)
    && dataSources.some(source => source.id === datasourceCandidateId)
    && (datasourceMutation?.mode === "add"
      || Boolean(datasourceMutation?.sourceId && configuredDatasourceIds.has(datasourceMutation.sourceId)));

  function openDatasourceMutation(mode: "add" | "replace", sourceId?: string) {
    setDatasourceMutation({ mode, sourceId });
    setDatasourceCandidateId("");
    setDatasourceQuery("");
    setDatasourceSaveError("");
  }

  function closeDatasourceMutation() {
    setDatasourceMutation(null);
    setDatasourceCandidateId("");
    setDatasourceQuery("");
    setDatasourceSaveError("");
  }

  async function createDatasourceMutationDraft() {
    if (editsDisabled || !datasourceMutation || !canCreateDatasourceDraft) return;
    const current = objectType.dataSources ?? [];
    const next = datasourceMutation.mode === "add"
      ? [...current, datasourceCandidateId]
      : current.map((id) => id === datasourceMutation.sourceId ? datasourceCandidateId : id);
    setDatasourceSaveError("");
    const result = await onSaveConfig({ ...objectType, dataSources: next }, { retainLocalOnFailure: false });
    if (result.status === "failed") setDatasourceSaveError(result.message);
    else closeDatasourceMutation();
  }

  return (
    <div className="datasource-workspace">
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
                  <small title={source.path}>{source.path}</small>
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
              {canEdit ? <div className="backing-datasource-actions">
                <Button
                  disabled={saving}
                  small
                  outlined
                  icon="edit"
                  onClick={() => openDatasourceMutation("replace", source.id)}
                  text={i18n.t("detail.replaceBackingDatasource")}
                />
              </div> : null}
            </div>
          ))}
        </div> : null}
        {canEdit && backingExpanded ? (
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
          {canEdit ? <Button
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
          /> : null}
        </header>
        <div className="edit-toggle-row">
          <span>
            <strong>{i18n.t("detail.allowEdits")}</strong>
            <small>{i18n.t("detail.allowEditsDescription")}</small>
          </span>
          <Switch
            aria-label={i18n.t("detail.allowEdits")}
            checked={manualEditsAllowed}
            disabled={editsDisabled}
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
                disabled={!manualEditsAllowed || editsDisabled}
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
                disabled={!manualEditsAllowed || !policy.historyEnabled || editsDisabled}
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
                    disabled={!manualEditsAllowed || editsDisabled}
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
                        disabled={!manualEditsAllowed || timestampProperties.length === 0 || editsDisabled}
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
            disabled={!manualEditsAllowed || editsDisabled}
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

      <ObjectRecordPreview
        key={JSON.stringify(previewScope)}
        columns={model.previewColumns}
        hasRealBackingDatasource={model.hasRealBackingDatasource}
        i18n={i18n}
        scope={previewScope}
      />
      <Dialog
        className="backing-datasource-dialog"
        isOpen={canEdit && datasourceMutation !== null}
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
          {datasourceSaveError ? <Callout intent="danger" role="alert">{datasourceSaveError}</Callout> : null}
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
                    if (!saving) {
                      setDatasourceCandidateId(source.id);
                      setDatasourceSaveError("");
                    }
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
              aria-label={i18n.t("detail.datasourceCreateDraft")}
              intent="primary"
              icon="changes"
              disabled={!canCreateDatasourceDraft || saving}
              loading={saving}
              text={i18n.t("detail.datasourceCreateDraft")}
              onClick={createDatasourceMutationDraft}
            />
          </>
        )} />
      </Dialog>
    </div>
  );
}
