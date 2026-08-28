import { Button, HTMLTable, Icon, InputGroup, ProgressBar, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type { DataConnectionSourcePreviewResponse } from "#shared/data-connection";
import type { I18nApi } from "../../../../i18n";
import { dataConnectionText } from "../../i18n/dataConnectionI18n";
import {
  sourceExploreSyncPlanSteps,
  type SourceExploreResource,
  type SourceExploreSyncContract
} from "../../domain/dataConnectionModel";

export function SourceLiveExploreSource({
  compact = false,
  i18n,
  onOpenPlanner,
  onPlanWriteBack,
  onPreviewResource,
  onSaveResource,
  previewResource,
  previewResourceId,
  resourceFilter,
  resourceDiscoveryFailed,
  resourceDiscoveryLoading,
  resourcePreview,
  resourcePreviewFailed,
  resourcePreviewLoading,
  saveResourceFailedIds,
  saveResourceDisabled,
  savedResourceIds,
  selectedResourceIds,
  selectedResources,
  selectedSyncContracts,
  selectedSyncRunSummary,
  setResourceFilter,
  setSyncPaneOpen,
  savingResourceIds,
  sourceRoot,
  syncCreationRunning,
  syncPaneOpen,
  syncPaneResources,
  syncRunFailed,
  runSelectedResourceSyncs,
  toggleResource,
  visibleResources,
  writebackAvailable
}: {
  compact?: boolean;
  i18n: I18nApi;
  onOpenPlanner: (objectRefs?: string[]) => void;
  onPlanWriteBack: (request: {
    currentValue?: string;
    fieldName: string;
    objectRef: string;
    recordId: string;
    value: string;
  }) => void;
  onPreviewResource: (resource: SourceExploreResource) => void;
  onSaveResource: (resource: SourceExploreResource) => void;
  previewResource: SourceExploreResource | null;
  previewResourceId: string | null;
  resourceFilter: string;
  resourceDiscoveryFailed: boolean;
  resourceDiscoveryLoading: boolean;
  resourcePreview: DataConnectionSourcePreviewResponse | null;
  resourcePreviewFailed: boolean;
  resourcePreviewLoading: boolean;
  saveResourceFailedIds: Set<string>;
  saveResourceDisabled: boolean;
  savedResourceIds: Set<string>;
  selectedResourceIds: Set<string>;
  selectedResources: SourceExploreResource[];
  selectedSyncContracts: SourceExploreSyncContract[];
  selectedSyncRunSummary: { blocked: number; completed: number } | null;
  setResourceFilter: (filter: string) => void;
  setSyncPaneOpen: (updater: boolean | ((open: boolean) => boolean)) => void;
  savingResourceIds: Set<string>;
  sourceRoot: string;
  syncCreationRunning: boolean;
  syncPaneOpen: boolean;
  syncPaneResources: SourceExploreResource[];
  syncRunFailed: boolean;
  runSelectedResourceSyncs: () => void;
  toggleResource: (resource: SourceExploreResource) => void;
  visibleResources: SourceExploreResource[];
  writebackAvailable: boolean;
}) {
  const syncPaneObjectRefs = syncPaneResources.map((resource) => resource.objectRef).filter((value): value is string => Boolean(value));
  const syncScopeResourceCount = syncPaneResources.length;
  const primarySyncActionDisabled = resourceDiscoveryLoading || resourceDiscoveryFailed
    || (compact ? !syncPaneObjectRefs.length : !syncPaneResources.length || syncCreationRunning);
  const resourceScopeGroups = useMemo(() => resourceScopeSummary(visibleResources, i18n), [i18n, visibleResources]);
  const [writebackFieldName, setWritebackFieldName] = useState("");
  const [writebackValue, setWritebackValue] = useState("");
  const writebackFields = useMemo(
    () => (resourcePreview?.fields ?? []).filter((field) => !/^(item id|id)$/i.test(field.name)),
    [resourcePreview?.fields]
  );
  const writebackRecordId = useMemo(
    () => connectorRecordId(resourcePreview),
    [resourcePreview]
  );
  const writebackCurrentValue = useMemo(
    () => currentPreviewFieldValue(resourcePreview, writebackFieldName),
    [resourcePreview, writebackFieldName]
  );

  useEffect(() => {
    const firstField = writebackFields[0]?.name ?? "";
    setWritebackFieldName((current) => current && writebackFields.some((field) => field.name === current) ? current : firstField);
  }, [writebackFields]);

  useEffect(() => {
    setWritebackValue(writebackCurrentValue);
  }, [writebackCurrentValue]);

  function submitWritebackPlan() {
    if (!previewResource?.objectRef || !writebackFieldName || !writebackRecordId) return;
    onPlanWriteBack({
      currentValue: writebackCurrentValue,
      fieldName: writebackFieldName,
      objectRef: previewResource.objectRef,
      recordId: writebackRecordId,
      value: writebackValue
    });
  }

  function renderWritebackPanel() {
    if (!writebackAvailable || !previewResource?.objectRef || !resourcePreview?.rows.length) return null;
    const disabled = !writebackRecordId || !writebackFieldName;
    return (
      <section className="dc-explore-writeback-panel" aria-label={i18n.t("dataConnection.operationWritebackRecords")}>
        <header>
          <span>
            <Icon icon="edit" />
            <strong>{i18n.t("dataConnection.operationWritebackRecords")}</strong>
          </span>
          <Tag minimal>{i18n.t("dataConnection.operationDryRunBadge")}</Tag>
        </header>
        <div className="dc-explore-writeback-fields">
          <label>
            <span>{i18n.t("dataConnection.writebackRecord")}</span>
            <input readOnly value={writebackRecordId} />
          </label>
          <label>
            <span>{i18n.t("dataConnection.writebackField")}</span>
            <select onChange={(event) => setWritebackFieldName(event.currentTarget.value)} value={writebackFieldName}>
              {writebackFields.map((field) => (
                <option key={field.name} value={field.name}>{field.name}</option>
              ))}
            </select>
          </label>
          <label>
            <span>{i18n.t("dataConnection.writebackProposedValue")}</span>
            <input onChange={(event) => setWritebackValue(event.currentTarget.value)} value={writebackValue} />
          </label>
          <Button
            disabled={disabled}
            icon="clipboard"
            intent="primary"
            onClick={submitWritebackPlan}
            small
            text={i18n.t("dataConnection.writebackPlan")}
          />
        </div>
      </section>
    );
  }

  function renderObjectPreview() {
    if (!previewResource) {
      return (
        <section className="dc-explore-object-preview empty">
          <Icon icon="eye-open" size={28} />
          <strong>{i18n.t("dataConnection.selectResourceToPreviewData")}</strong>
        </section>
      );
    }

    return (
      <section className="dc-explore-object-preview" aria-label={i18n.t("dataConnection.previewingSource")}>
        <header>
          <span>
            <Icon icon="eye-open" />
            <strong>{previewResource.name}</strong>
          </span>
          {previewResource.objectRef ? <Tag minimal>{previewResource.objectRef}</Tag> : null}
        </header>
        {resourcePreviewLoading ? (
          <div className="dc-explore-object-preview-status">
            <span className="dc-sync-loading-spinner" aria-hidden="true" />
            <strong>{i18n.t("dataConnection.loadingPreview")}</strong>
          </div>
        ) : resourcePreviewFailed ? (
          <div className="dc-explore-object-preview-status">
            <Icon icon="warning-sign" />
            <strong>{i18n.t("dataConnection.previewUnavailable")}</strong>
          </div>
        ) : resourcePreview?.rows.length ? (
          <div className="dc-explore-object-preview-table">
            <table>
              <thead>
                <tr>
                  <th className="dc-explore-object-preview-row-number"></th>
                  {resourcePreview.fields.map((field) => (
                    <th key={field.name}>
                      <strong>{field.name}</strong>
                      <span>{field.type}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {resourcePreview.rows.map((row, rowIndex) => (
                  <tr key={`${previewResource.id}-${rowIndex}`}>
                    <th className="dc-explore-object-preview-row-number">{rowIndex + 1}</th>
                    {resourcePreview.fields.map((field, cellIndex) => (
                      <td key={`${field.name}-${cellIndex}`}>{row[cellIndex] ?? ""}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="dc-explore-object-preview-status">
            <Icon icon="th" />
            <strong>{i18n.t("dataConnection.noRowsLoaded")}</strong>
          </div>
        )}
        {renderWritebackPanel()}
      </section>
    );
  }

  function renderSelectedResources() {
    if (!compact) {
      return (
        <div className="dc-explore-selected dc-explore-selected-create-sync">
          <p>{i18n.t("dataConnection.syncDefinition")}</p>
          <section className="dc-explore-sync-contracts" aria-label={i18n.t("dataConnection.syncPlanContractTitle")}>
            <strong>{i18n.t("dataConnection.syncPlanContractTitle")}</strong>
            {selectedSyncContracts.map((contract) => (
              <div className="dc-explore-sync-contract" key={contract.id}>
                <Icon icon="flow-linear" />
                <span>
                  <strong>{contract.name}</strong>
                  <small>{contract.id}</small>
                  {contract.target ? <small>{i18n.t("dataConnection.targetDatasets")}: {contract.target}</small> : null}
                </span>
              </div>
            ))}
          </section>
          <div className="dc-explore-sync-actions">
            <Button
              disabled={primarySyncActionDisabled}
              fill
              icon="play"
              intent="primary"
              loading={syncCreationRunning}
              onClick={runSelectedResourceSyncs}
              text={i18n.t("dataConnection.runSyncNow")}
            />
            <Button
              disabled={!syncPaneObjectRefs.length || syncCreationRunning}
              fill
              icon="flow-linear"
              onClick={() => onOpenPlanner(syncPaneObjectRefs)}
              text={i18n.t("dataConnection.reviewSyncContracts")}
            />
          </div>
          {syncCreationRunning ? (
            <div className="dc-explore-sync-run-state running" role="status">
              <ProgressBar intent="primary" />
              <span>{i18n.t("dataConnection.syncFlow.syncingDataFromSource", { sourceName: sourceRoot })}</span>
            </div>
          ) : null}
          {syncRunFailed ? (
            <div className="dc-explore-sync-run-state error" role="alert">
              <Icon icon="warning-sign" />
              <span>{i18n.t("dataConnection.operationRequestFailed")}</span>
            </div>
          ) : null}
          {selectedSyncRunSummary ? (
            <div className="dc-explore-sync-run-state success" role="status">
              <Icon icon="tick-circle" />
              <span>
                <strong>{i18n.t("dataConnection.operationCompleted")}</strong>
                <small>{i18n.t("dataConnection.operationCompleted")}: {selectedSyncRunSummary.completed}</small>
              </span>
              {selectedSyncRunSummary.blocked ? <Tag intent="danger">{i18n.t("dataConnection.failure")}: {selectedSyncRunSummary.blocked}</Tag> : null}
            </div>
          ) : null}
          {syncPaneResources.map((resource) => (
            <div className="dc-explore-selected-row" key={resource.id}>
              <Icon icon={resource.kind === "table" ? "th" : resource.kind === "key" ? "key" : "document"} />
              <span>
                <strong>{resource.name}</strong>
                <small>{resource.objectRef ?? resource.path}</small>
                <small>{resource.path}</small>
              </span>
              <Button icon="minus" minimal onClick={() => toggleResource(resource)} small title={i18n.t("dataConnection.removeResource")} />
            </div>
          ))}
        </div>
      );
    }

    return (
      <div className="dc-explore-selected">
        <section className="dc-explore-sync-plan" aria-label={i18n.t("dataConnection.syncPlanningPath")}>
          <strong>{i18n.t("dataConnection.syncPlanningPath")}</strong>
          {sourceExploreSyncPlanSteps.map((step) => (
            <div className="dc-explore-sync-plan-step" key={step.id}>
              <Icon icon={step.icon as never} />
              <span>
                <strong>{i18n.t(step.titleKey)}</strong>
                <small>{i18n.t(step.descriptionKey)}</small>
              </span>
            </div>
          ))}
        </section>
        {syncPaneResources.map((resource) => (
          <div className="dc-explore-selected-row" key={resource.id}>
            <Icon icon={resource.kind === "table" ? "th" : resource.kind === "key" ? "key" : "document"} />
            <span>
              <strong>{resource.name}</strong>
              <small>{resource.path}</small>
            </span>
            <Button icon="cross" minimal onClick={() => toggleResource(resource)} small title={i18n.t("dataConnection.removeResource")} />
          </div>
        ))}
        <Button icon="flow-linear" intent="primary" onClick={() => onOpenPlanner(syncPaneObjectRefs)} text={i18n.t("dataConnection.reviewSyncContracts")} />
      </div>
    );
  }

  return (
    <div className={`dc-explore-source-layout ${syncPaneOpen ? "sync-pane-open" : "sync-pane-collapsed"}`}>
      <aside className="dc-explore-folder-pane">
        {!compact ? <section className="dc-explore-help">
          <strong>{i18n.t("dataConnection.exploreThisSource")}</strong>
          <p>{i18n.t("dataConnection.exploreSourceHelp")}</p>
        </section> : null}
        <section className="dc-explore-step">
          <header><span>1</span><strong>{i18n.t("dataConnection.selectSyncScope")}</strong></header>
          <div className="dc-explore-folder-input">
            <span>{sourceRoot}</span>
            <Icon icon="tick" />
          </div>
          <button className="dc-explore-folder-row active" type="button">
            <Icon icon="folder-close" />
            <span>{sourceRoot}</span>
          </button>
          <div className="dc-explore-scope-list" aria-label={i18n.t("dataConnection.selectSyncScope")}>
            {resourceScopeGroups.map((scope) => (
              <button className="dc-explore-scope-row" key={scope.key} type="button">
                <Icon icon={scope.icon as never} />
                <span>
                  <strong>{scope.label}</strong>
                  <small>{scope.description}</small>
                </span>
                <Tag minimal>{scope.count}</Tag>
              </button>
            ))}
          </div>
        </section>
      </aside>
      <section className="dc-explore-preview-pane">
        <header className="dc-explore-preview-header">
          <span className="dc-explore-step-number">2</span>
          <strong>{i18n.t("dataConnection.preview")}</strong>
          <div className="dc-explore-create-sync">
            <span>{i18n.t("dataConnection.syncPlanScope")}</span>
            <Tag icon="folder-close" minimal>{sourceRoot}</Tag>
            <span>{i18n.t("dataConnection.and")}</span>
            <Tag icon="filter" minimal>{i18n.t(resourceFilter ? "dataConnection.oneFilter" : "dataConnection.zeroFilters")}</Tag>
            <Tag icon="add-to-artifact" minimal>{i18n.t("dataConnection.selectedResourcesCount", { count: syncScopeResourceCount })}</Tag>
            <Button
              disabled={primarySyncActionDisabled}
              icon="arrow-right"
              intent="primary"
              loading={!compact && syncCreationRunning}
              onClick={() => compact ? onOpenPlanner(syncPaneObjectRefs) : runSelectedResourceSyncs()}
              small
              text={i18n.t(compact ? "dataConnection.reviewSyncContracts" : "dataConnection.runSyncNow")}
            />
          </div>
        </header>
        <div className="dc-explore-filter-row">
          <InputGroup
            leftIcon="filter"
            onChange={(event) => setResourceFilter(event.currentTarget.value)}
            placeholder={i18n.t("dataConnection.filterFiles")}
            rightElement={resourceFilter ? <Button icon="cross" minimal onClick={() => setResourceFilter("")} title={i18n.t("dataConnection.clearSearch")} /> : undefined}
            value={resourceFilter}
          />
        </div>
        <div className="dc-explore-table">
          <HTMLTable compact>
            <thead>
              <tr>
                <th>{i18n.t("dataConnection.name")}<Icon icon="sort-asc" /></th>
                <th>{i18n.t("dataConnection.type")}</th>
                <th>{i18n.t("dataConnection.path")}<Icon icon="sort" /></th>
                <th>{i18n.t("dataConnection.size")}<Icon icon="sort" /></th>
                <th>{i18n.t("dataConnection.lastUpdated")}<Icon icon="sort" /></th>
                <th>{i18n.t("dataConnection.syncStatus")}</th>
              </tr>
            </thead>
            <tbody>
              {visibleResources.map((resource) => {
                const isSaved = savedResourceIds.has(resource.id) || (resource.objectRef ? savedResourceIds.has(resource.objectRef) : false);
                const isSaving = savingResourceIds.has(resource.id);
                const saveFailed = saveResourceFailedIds.has(resource.id);
                const syncStatus = resourceSyncStatus({
                  i18n,
                  isSaved,
                  isSaving,
                  isSelected: selectedResourceIds.has(resource.id),
                  saveFailed
                });
                return (
                  <tr className={[
                    selectedResourceIds.has(resource.id) ? "selected" : "",
                    previewResourceId === resource.id ? "previewing" : ""
                  ].filter(Boolean).join(" ")} key={resource.id}>
                    <td>
                      <button className="dc-explore-resource-action" onClick={() => toggleResource(resource)} type="button" title={i18n.t("dataConnection.addResource")}>
                        <Icon icon={selectedResourceIds.has(resource.id) ? "tick-circle" : "add"} />
                      </button>
                      <Icon icon={resource.kind === "table" ? "th" : resource.kind === "key" ? "key" : "document"} />
                      <button
                        className="dc-explore-resource-name"
                        disabled={!resource.objectRef}
                        onClick={() => onPreviewResource(resource)}
                        type="button"
                      >
                        <strong>{resource.name}</strong>
                      </button>
                    </td>
                    <td><Tag minimal>{resourceScopeLabel(resource, i18n)}</Tag></td>
                    <td>{resource.path}</td>
                    <td>{resource.size}</td>
                    <td>{resource.lastUpdated}</td>
                    <td>
                      <div className="dc-explore-resource-status-cell">
                        <Tag icon={syncStatus.icon as never} intent={syncStatus.intent} minimal>{syncStatus.label}</Tag>
                        <Button
                          disabled={saveResourceDisabled || !resource.objectRef || isSaved}
                          icon={isSaved ? "tick" : saveFailed ? "warning-sign" : "floppy-disk"}
                          loading={isSaving}
                          minimal
                          onClick={() => onSaveResource(resource)}
                          small
                          text={i18n.t(isSaved ? "dataConnection.saved" : "dataConnection.saveSource")}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </HTMLTable>
          {resourceDiscoveryLoading ? (
            <div className="dc-browser-empty" role="status">
              <span className="dc-sync-loading-spinner" aria-hidden="true" />
              {i18n.status("loading")}
            </div>
          ) : resourceDiscoveryFailed ? (
            <div className="dc-browser-empty" role="alert">
              <Icon icon="warning-sign" />
              {i18n.t("dataConnection.operationRequestFailed")}
            </div>
          ) : !visibleResources.length ? (
            <div className="dc-browser-empty">{i18n.t("dataConnection.noResourcesMatch")}</div>
          ) : null}
        </div>
        {renderObjectPreview()}
      </section>
      <aside className={`dc-explore-sync-pane ${syncPaneOpen ? "open" : "collapsed"}`}>
        <header>
          <Button
            icon={syncPaneOpen ? "chevron-right" : "chevron-left"}
            minimal
            onClick={() => setSyncPaneOpen((open) => !open)}
            small
            title={i18n.t(syncPaneOpen ? "dataConnection.collapseResourcesPane" : "dataConnection.expandResourcesPane")}
          />
          {syncPaneOpen ? <strong>{i18n.t(compact ? "dataConnection.resourcesToSyncToFoundry" : "dataConnection.resourcesToSyncIntoFoundry")}</strong> : null}
        </header>
        {syncPaneOpen ? syncPaneResources.length ? renderSelectedResources() : (
          <div className="dc-explore-empty-sync">
            <span><Icon icon="add" /></span>
            <strong>{i18n.t(compact ? "dataConnection.addResourcesToCreateFoundrySync" : "dataConnection.selectSyncScope")}</strong>
            <p>{i18n.t(compact ? "dataConnection.addResourcesToCreateFoundrySyncDescription" : "dataConnection.syncDefinition")}</p>
          </div>
        ) : (
          <button className="dc-explore-sync-rail" onClick={() => setSyncPaneOpen(true)} type="button" title={i18n.t(compact ? "dataConnection.resourcesToSyncToFoundry" : "dataConnection.resourcesToSyncIntoFoundry")}>
            <Icon icon="add-to-artifact" />
            <span>{selectedResources.length}</span>
          </button>
        )}
      </aside>
    </div>
  );
}

function connectorRecordId(preview: DataConnectionSourcePreviewResponse | null): string {
  if (!preview?.rows.length) return "";
  const idIndex = preview.fields.findIndex((field) => /^(item id|id)$/i.test(field.name));
  return idIndex >= 0 ? String(preview.rows[0]?.[idIndex] ?? "") : "";
}

function currentPreviewFieldValue(
  preview: DataConnectionSourcePreviewResponse | null,
  fieldName: string
): string {
  const fieldIndex = preview?.fields.findIndex((field) => field.name === fieldName) ?? -1;
  return fieldIndex >= 0 ? String(preview?.rows[0]?.[fieldIndex] ?? "") : "";
}

type ResourceScopeKey = "file" | "key" | "project" | "resource" | "table" | "tracker";

type ResourceSyncStatus = {
  icon: string;
  intent: "danger" | "none" | "primary" | "success" | "warning";
  label: string;
};

function resourceScopeKey(resource: SourceExploreResource): ResourceScopeKey {
  const refType = resource.objectRef?.split(":")[0]?.toLowerCase();
  if (refType === "tracker" || refType === "project") return refType;
  if (resource.kind === "file" || resource.kind === "key" || resource.kind === "table") return resource.kind;
  return "resource";
}

function resourceScopeLabel(resource: SourceExploreResource, i18n: I18nApi): string {
  const labels: Record<ResourceScopeKey, string> = {
    file: i18n.t("dataConnection.resourceScope.file"),
    key: i18n.t("dataConnection.resourceScope.key"),
    project: i18n.t("dataConnection.resourceScope.project"),
    resource: i18n.t("dataConnection.resourceScope.resource"),
    table: i18n.t("dataConnection.resourceScope.table"),
    tracker: i18n.t("dataConnection.resourceScope.tracker")
  };
  return labels[resourceScopeKey(resource)];
}

function resourceScopeIcon(scope: ResourceScopeKey): string {
  if (scope === "tracker" || scope === "table") return "th";
  if (scope === "project") return "folder-close";
  if (scope === "key") return "key";
  if (scope === "file") return "document";
  return "cube";
}

function resourceScopeDescription(scope: ResourceScopeKey, i18n: I18nApi): string {
  if (scope === "tracker") return i18n.t("dataConnection.resourceScope.trackerDescription");
  if (scope === "project") return i18n.t("dataConnection.resourceScope.projectDescription");
  return i18n.t("dataConnection.resourceScope.resourceDescription");
}

function resourceScopeSummary(resources: SourceExploreResource[], i18n: I18nApi) {
  const summaries = new Map<ResourceScopeKey, { count: number; description: string; icon: string; key: ResourceScopeKey; label: string }>();
  for (const resource of resources) {
    const key = resourceScopeKey(resource);
    const current = summaries.get(key);
    if (current) {
      current.count += 1;
    } else {
      summaries.set(key, {
        count: 1,
        description: resourceScopeDescription(key, i18n),
        icon: resourceScopeIcon(key),
        key,
        label: resourceScopeLabel(resource, i18n)
      });
    }
  }
  return Array.from(summaries.values());
}

function resourceSyncStatus({
  i18n,
  isSaved,
  isSaving,
  isSelected,
  saveFailed
}: {
  i18n: I18nApi;
  isSaved: boolean;
  isSaving: boolean;
  isSelected: boolean;
  saveFailed: boolean;
}): ResourceSyncStatus {
  if (saveFailed) return { icon: "warning-sign", intent: "danger", label: i18n.t("dataConnection.resourceStatus.saveFailed") };
  if (isSaving) return { icon: "cloud-upload", intent: "warning", label: i18n.t("dataConnection.resourceStatus.saving") };
  if (isSelected) return { icon: "tick-circle", intent: "primary", label: i18n.t("dataConnection.resourceStatus.selectedForSync") };
  if (isSaved) return { icon: "tick", intent: "success", label: i18n.t("dataConnection.resourceStatus.saved") };
  return { icon: "plus", intent: "none", label: i18n.t("dataConnection.resourceStatus.available") };
}
