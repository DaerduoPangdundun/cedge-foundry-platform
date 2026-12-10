import { AnchorButton, Button, Callout, Classes, Dialog, FormGroup, HTMLSelect, Icon, Spinner, Tag, TextArea } from "@blueprintjs/core";
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { ontologyPropertyTypeAcceptsSourceType, ontologyResourceBinding, ontologySourceMappingMatchesTargetBinding, type OntologySourceFieldMapping } from "#shared/ontology";
import { EmptyState, Panel } from "../../../components/common";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/context";
import { apiPost } from "../../../shared/api";
import { localizedText } from "../../../shared/localized-text";
import type {
  DataSource,
  ObjectType,
  OntologyCatalogHealthIssue,
  OntologyHealthResponse,
  OntologySourceMapping,
  OntologySourcePromotionResponse
} from "../../../shared/types";
import { matchesQuery, statusIntent } from "../../../shared/utils";
import {
  activeOntologyHealthIssues, healthIssueKey
} from "../../../shared/ontology-health-model";
import { useOntologyHealthSearch, type OntologyHealthState } from "../../../shared/use-ontology-health";
import { ontologySourceMappingReviewLink, orderedOntologySourceMappings, sourceMappingForHealthIssue } from "./OntologyHealthModel";
import "./OntologyCatalogGovernancePanels.css";

const healthIssueLabels: Record<OntologyCatalogHealthIssue["code"], MessageKey> = {
  duplicate_semantic_id: "catalog.healthIssue.duplicate_semantic_id",
  duplicate_api_name: "catalog.healthIssue.duplicate_api_name",
  missing_display_field: "catalog.healthIssue.missing_display_field",
  missing_primary_key: "catalog.healthIssue.missing_primary_key",
  missing_properties: "catalog.healthIssue.missing_properties",
  invalid_property_mapping: "catalog.healthIssue.invalid_property_mapping",
  orphan_link_endpoint: "catalog.healthIssue.orphan_link_endpoint",
  invalid_link_cardinality: "catalog.healthIssue.invalid_link_cardinality",
  incompatible_interface_contract: "catalog.healthIssue.incompatible_interface_contract",
  source_missing: "catalog.healthIssue.source_missing",
  source_stale: "catalog.healthIssue.source_stale",
  source_inaccessible: "catalog.healthIssue.source_inaccessible",
  source_schema_change: "catalog.healthIssue.source_schema_change",
  source_schema_incompatible: "catalog.healthIssue.source_schema_incompatible",
  primary_key_non_unique: "catalog.healthIssue.primary_key_non_unique",
  primary_key_non_deterministic: "catalog.healthIssue.primary_key_non_deterministic",
  working_state_stale: "catalog.healthIssue.working_state_stale",
  unreviewed_protected_change: "catalog.healthIssue.unreviewed_protected_change",
  unsafe_breaking_usage: "catalog.healthIssue.unsafe_breaking_usage",
  indexing_failed: "catalog.healthIssue.indexing_failed",
  branch_registry_invalid: "catalog.healthIssue.branch_registry_invalid",
  runtime_registry_diverged: "catalog.healthIssue.runtime_registry_diverged"
};

type MappingSelection = {
  schemaKey: string;
  targetKey: string;
  targetPropertyIds: Record<string, string>;
  replaceDataSourceId?: string;
};

type SourcePromotionTarget = Pick<ObjectType,
  "id" | "label" | "resourceId" | "resourceType" | "resourceName" | "projectId" | "projectBinding"
  | "dataSources" | "primaryKey" | "displayField" | "properties"
>;

export function OntologySourceMappingsPanel({
  branchId,
  canEdit = true,
  dataSources,
  sourceMappings,
  isSearching,
  focusedMappingId,
  objectTypes,
  projectId,
  headerActions,
  loading = false,
  loadError,
  onRetry,
  onPromotionCreated
}: {
  branchId: string;
  canEdit?: boolean;
  dataSources: DataSource[];
  sourceMappings: OntologySourceMapping[];
  isSearching: boolean;
  focusedMappingId?: string | null;
  objectTypes: SourcePromotionTarget[];
  projectId?: string;
  headerActions?: ReactElement;
  loading?: boolean;
  loadError?: string;
  onRetry?: () => void;
  onPromotionCreated?: (workingStateId: string) => void;
}) {
  const i18n = useI18n();
  const [selections, setSelections] = useState<Record<string, MappingSelection>>({});
  const [promotingId, setPromotingId] = useState<string | null>(null);
  const [created, setCreated] = useState<{ mappingId: string; workingStateId: string } | null>(null);
  const [error, setError] = useState<{ mappingId: string; message: string } | null>(null);
  const [expandedMappingIds, setExpandedMappingIds] = useState<Set<string>>(() => new Set());
  const requestInFlight = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (!focusedMappingId) return;
    setExpandedMappingIds((current) => new Set(current).add(focusedMappingId));
  }, [focusedMappingId]);

  const orderedSourceMappings = useMemo(
    () => orderedOntologySourceMappings(sourceMappings, focusedMappingId),
    [focusedMappingId, sourceMappings]
  );
  const datasourcesById = useMemo(() => new Map(dataSources.map((source) => [source.id, source])), [dataSources]);
  const promotionTargets = useMemo(() => {
    const targets = new Map<string, SourcePromotionTarget>();
    for (const objectType of objectTypes) {
      const key = sourcePromotionTargetKey(objectType);
      const owner = objectType.projectId ?? objectType.projectBinding?.projectId;
      if (!targets.has(key) || (owner && owner === projectId)) targets.set(key, objectType);
    }
    return targets;
  }, [objectTypes, projectId]);
  const promotionOptions = useMemo(() => {
    const counts = new Map<string, number>();
    const options = [...promotionTargets].map(([key, objectType]) => {
      const binding = ontologyResourceBinding(objectType);
      const name = localizedText(objectType.label, i18n.locale) ?? objectType.id;
      const resource = objectType.resourceName ?? objectType.projectBinding?.resourceName ?? binding.resourceId ?? binding.resourceType;
      const label = resource ? `${name} · ${resource}` : name;
      counts.set(label, (counts.get(label) ?? 0) + 1);
      return { key, label, identity: [objectType.id, binding.resourceId, binding.resourceType].filter(Boolean).join(" / ") };
    });
    return options.map(({ key, label, identity }) => ({
      key,
      label: counts.get(label) === 1 ? label : `${label} (${identity})`
    }));
  }, [i18n.locale, promotionTargets]);

  function toggleMapping(mappingId: string) {
    setExpandedMappingIds((current) => {
      const next = new Set(current);
      if (next.has(mappingId)) next.delete(mappingId);
      else next.add(mappingId);
      return next;
    });
  }

  function selectionFor(mapping: OntologySourceMapping) {
    const selection = selections[mapping.id];
    if (selection?.schemaKey === sourceMappingSchemaKey(mapping)) {
      return selection.targetKey && !promotionTargets.has(selection.targetKey) ? defaultMappingSelection(mapping) : selection;
    }
    const matchingTargets = [...promotionTargets.values()].filter((target) => target.id === mapping.targetObjectTypeId
      && ontologySourceMappingMatchesTargetBinding(mapping, target));
    return defaultMappingSelection(mapping, matchingTargets.length === 1 ? matchingTargets[0] : undefined);
  }

  function selectTarget(mapping: OntologySourceMapping, targetKey: string) {
    setSelections((current) => ({
      ...current,
      [mapping.id]: defaultMappingSelection(mapping, promotionTargets.get(targetKey))
    }));
    setCreated(null);
    setError(null);
  }

  function selectProperty(mapping: OntologySourceMapping, sourceField: string, targetPropertyId: string) {
    const selection = selectionFor(mapping);
    setSelections((current) => ({
      ...current,
      [mapping.id]: {
        ...selection,
        targetPropertyIds: { ...selection.targetPropertyIds, [sourceField]: targetPropertyId }
      }
    }));
    setCreated(null);
    setError(null);
  }

  function selectReplacement(mapping: OntologySourceMapping, replaceDataSourceId: string) {
    setSelections((current) => ({
      ...current,
      [mapping.id]: { ...selectionFor(mapping), replaceDataSourceId }
    }));
    setCreated(null);
    setError(null);
  }

  async function promote(mapping: OntologySourceMapping) {
    const selection = selectionFor(mapping);
    const target = promotionTargets.get(selection.targetKey);
    const plan = target && sourcePromotionPlan(mapping, target, selection, datasourcesById.get(mapping.dataSourceId));
    if (!canEdit || !projectId || !target || !plan || requestInFlight.current) return;
    const targetBinding = ontologyResourceBinding(target);
    requestInFlight.current = true;
    setPromotingId(mapping.id);
    setError(null);
    try {
      const scope = new URLSearchParams({ projectId, branchId });
      const response = await apiPost<OntologySourcePromotionResponse>(
        `/api/ontology/source-mappings/${encodeURIComponent(mapping.id)}/promotions?${scope}`,
        {
          targetObjectTypeId: target.id,
          targetObjectTypeBinding: targetBinding,
          expectedSchemaDigest: mapping.schemaDigest,
          ...plan,
          ...(selection.replaceDataSourceId ? { replaceDataSourceId: selection.replaceDataSourceId } : {})
        }
      );
      if (mounted.current) {
        setCreated({ mappingId: mapping.id, workingStateId: response.workingState.workingStateId });
        onPromotionCreated?.(response.workingState.workingStateId);
      }
    } catch (promotionError) {
      if (mounted.current) {
        setError({ mappingId: mapping.id, message: promotionError instanceof Error ? promotionError.message : String(promotionError) });
      }
    } finally {
      requestInFlight.current = false;
      if (mounted.current) setPromotingId(null);
    }
  }

  return (
    <section className="ontology-governance-panel ontology-governance-panel--source-mappings">
      <Panel
        className="ontology-resource-header-bar"
        icon="data-connection"
        title={(
          <span className="ontology-resource-panel-title">
            {i18n.t("catalog.sourceMappings")}
            <Tag minimal>{i18n.number(sourceMappings.length)}</Tag>
          </span>
        )}
        headingDescription={i18n.t("catalog.sourceMappingsDescription")}
        headingAccessory={headerActions}
      >
        {null}
      </Panel>
      {loading ? <div role="status" aria-label={i18n.t("status.loading")}><Spinner size={24} /></div> : null}
      {loadError ? (
        <Callout role="alert" intent="warning" title={i18n.t("status.error")}>
          <p>{loadError}</p>
          {onRetry ? <Button small icon="refresh" text={i18n.t("common.refresh")} onClick={onRetry} /> : null}
        </Callout>
      ) : null}
      {!loading && !loadError && !orderedSourceMappings.length ? (
        <EmptyState
          title={i18n.t(isSearching ? "ontology.catalog.noSearchResults" : "catalog.sourceMappings")}
          description={i18n.t(isSearching ? "ontology.catalog.noSearchResultsDescription" : "ontology.auxEditor.emptyCategory")}
        />
      ) : null}
      <div className="ontology-source-mapping-list">
          {orderedSourceMappings.map((mapping) => {
            const governance = mapping.mirrorGovernance;
            const review = ontologySourceMappingReviewLink(mapping, projectId);
            const selection = selectionFor(mapping);
            const isExpanded = expandedMappingIds.has(mapping.id);
            const target = promotionTargets.get(selection.targetKey);
            const targetDatasources = target?.dataSources ?? [];
            const canReplace = targetDatasources.length > 0 && !targetDatasources.includes(mapping.dataSourceId);
            const backingDataSource = datasourcesById.get(mapping.dataSourceId);
            const schemaDrifted = governance?.schemaChange?.status === "changed";
            const canPromote = Boolean(projectId && target && sourcePromotionPlan(mapping, target, selection, backingDataSource));
            const artifacts = [...new Set([...(governance?.artifactIds ?? []), mapping.artifactId].filter(Boolean))];
            const editDisabled = !canEdit || promotingId !== null;
            const mappedFieldByProperty = new Map(mapping.fields.map((field) => [
              selection.targetPropertyIds[field.sourceField], field.sourceField
            ]));
            const title = localizedText(mapping.label, i18n.locale) ?? mapping.entityId;
            return (
              <article
                className={`ontology-source-mapping-row${mapping.id === focusedMappingId ? " ontology-source-mapping-row--focused" : ""}`}
                key={mapping.id}
              >
                <div className="ontology-source-mapping-row__summary">
                  <Icon icon="database" />
                  <span className="ontology-source-mapping-row__identity">
                    <strong title={title}>{title}</strong>
                    <small>{sourceMappingDescription(mapping, i18n.locale)}</small>
                    <Tag minimal className="ontology-source-mapping-row__source" title={mapping.sourceId}>
                      {i18n.t("catalog.sourceMappingSource", { source: compactSourceId(mapping.sourceId) })}
                    </Tag>
                  </span>
                  <span className="ontology-source-mapping-row__metadata">
                    <Tag minimal intent={statusIntent(mapping.status)}>{i18n.status(mapping.status)}</Tag>
                    <small>{i18n.t("catalog.sourceMappingArtifacts", { count: i18n.number(artifacts.length) })}</small>
                  </span>
                  <Button
                    className="ontology-source-mapping-row__toggle"
                    minimal
                    small
                    icon={isExpanded ? "chevron-up" : "chevron-down"}
                    aria-expanded={isExpanded}
                    aria-label={i18n.t(isExpanded ? "catalog.sourceMappingCollapse" : "catalog.sourceMappingExpand")}
                    onClick={() => toggleMapping(mapping.id)}
                  />
                </div>
                {isExpanded ? <div className="ontology-source-mapping-row__governance">
                  {artifacts.length || review ? (
                    <div className="ontology-source-mapping-row__evidence">
                      {artifacts.length ? (
                        <details>
                          <summary>{i18n.t("catalog.sourceMappingArtifacts", { count: i18n.number(artifacts.length) })}</summary>
                          <ul>{artifacts.map((artifactId) => <li key={artifactId}><code>{artifactId}</code></li>)}</ul>
                        </details>
                      ) : null}
                      {review ? (
                        <AnchorButton small minimal icon="share" role="link" href={review.href}
                          text={i18n.t(review.section === "dataConnection" ? "catalog.health.openSchemaReview" : "section.datasetPreview.label")} />
                      ) : null}
                    </div>
                  ) : null}
                  <label>
                    <span>{i18n.t("catalog.sourceMappingTarget")}</span>
                    <HTMLSelect
                      aria-label={i18n.t("catalog.sourceMappingTarget")}
                      disabled={editDisabled}
                      fill
                      value={selection.targetKey}
                      onChange={(event) => selectTarget(mapping, event.currentTarget.value)}
                    >
                      <option value="">{i18n.t("catalog.sourceMappingSelectTarget")}</option>
                      {promotionOptions.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
                    </HTMLSelect>
                  </label>
                  {canReplace ? (
                    <label>
                      <span>{i18n.t("detail.backingDatasource")}</span>
                      <HTMLSelect
                        aria-label={i18n.t("detail.backingDatasource")}
                        disabled={editDisabled}
                        fill
                        value={selection.replaceDataSourceId ?? ""}
                        onChange={(event) => selectReplacement(mapping, event.currentTarget.value)}
                      >
                        <option value="">{i18n.t("detail.addBackingDatasource")}</option>
                        {targetDatasources.map((id) => (
                          <option key={id} value={id}>
                            {i18n.t("detail.replaceBackingDatasource")} · {localizedText(datasourcesById.get(id)?.label, i18n.locale) ?? id}
                          </option>
                        ))}
                      </HTMLSelect>
                    </label>
                  ) : null}
                  {target ? (
                    <div className="ontology-source-field-mappings">
                      {mapping.fields.map((field) => (
                        <label key={field.sourceField}>
                          <span>
                            {field.sourceField}{field.sourceType ? ` · ${field.sourceType}` : ""}
                          </span>
                          <HTMLSelect
                            aria-label={field.sourceField}
                            disabled={editDisabled}
                            fill
                            value={selection.targetPropertyIds[field.sourceField] ?? ""}
                            onChange={(event) => selectProperty(mapping, field.sourceField, event.currentTarget.value)}
                          >
                            <option value="">{i18n.t("catalog.sourceMappingSelectProperty")}</option>
                            {target.properties.map((property) => {
                              const assignedField = mappedFieldByProperty.get(property.id);
                              return (
                                <option
                                  key={property.id}
                                  value={property.id}
                                  disabled={!sourceFieldAcceptsProperty(field, property) || Boolean(assignedField && assignedField !== field.sourceField)}
                                >
                                  {localizedText(property.label, i18n.locale) ?? property.id}
                                </option>
                              );
                            })}
                          </HTMLSelect>
                        </label>
                      ))}
                    </div>
                  ) : null}
                  <div className="ontology-source-mapping-row__action">
                    <span>
                      {mapping.schemaDigest ? <small>{i18n.t("catalog.sourceMappingSchema", { digest: mapping.schemaDigest })}</small> : null}
                      {schemaDrifted ? <small className="ontology-governance-panel__error">{i18n.t("catalog.sourceMappingDriftBlocked")}</small> : null}
                      {!backingDataSource ? <small>{i18n.t("catalog.healthIssue.source_missing")}</small> : null}
                      {backingDataSource && backingDataSource.status !== "ready" ? <small>{i18n.t("catalog.healthIssue.source_inaccessible")}</small> : null}
                      {!projectId ? <small>{i18n.t("catalog.sourceMappingProjectRequired")}</small> : null}
                      {created?.mappingId === mapping.id ? <small className="ontology-governance-panel__success">{i18n.t("catalog.sourceMappingPromotionCreated", { id: created.workingStateId })}</small> : null}
                      {error?.mappingId === mapping.id ? <small className="ontology-governance-panel__error">{error.message}</small> : null}
                    </span>
                    <Button
                      icon="arrow-up"
                      intent="primary"
                      loading={promotingId === mapping.id}
                      disabled={!canEdit || !canPromote || promotingId !== null}
                      text={i18n.t("catalog.sourceMappingPromote")}
                      onClick={() => void promote(mapping)}
                    />
                  </div>
                </div> : null}
              </article>
            );
          })}
      </div>
    </section>
  );
}

export function OntologyHealthPanel({
  canEdit = true,
  healthIssues,
  healthState,
  sourceMappings,
  projectId,
  query = "",
  headerActions,
  onOpenSourceMapping,
  canOpenResource,
  onOpenResource
}: {
  canEdit?: boolean;
  healthIssues: OntologyCatalogHealthIssue[];
  healthState: OntologyHealthState;
  sourceMappings: OntologySourceMapping[];
  projectId?: string;
  query?: string;
  headerActions?: ReactElement;
  onOpenSourceMapping?: (mapping: OntologySourceMapping) => void;
  canOpenResource?: (issue: OntologyCatalogHealthIssue) => boolean;
  onOpenResource?: (issue: OntologyCatalogHealthIssue) => void;
}) {
  const i18n = useI18n();
  const { report: health, loading: healthLoading, evaluating, updatingIssueId } = healthState;
  const search = useOntologyHealthSearch(healthState, query);
  const report = search.enabled ? search.report : health;
  const loading = healthLoading || search.loading;
  const paging = search.enabled ? search.loadingMore : healthState.loadingMore;
  const [waiverIssue, setWaiverIssue] = useState<OntologyHealthResponse["observations"][number] | null>(null);
  const [waiverReason, setWaiverReason] = useState("");
  const error = healthState.scopeUnavailable || search.scopeUnavailable
    ? i18n.t("catalog.health.branchReportUnavailable") : search.error ?? healthState.error;
  const busy = loading || paging || evaluating || updatingIssueId !== null;

  async function updateIssue(
    issue: OntologyHealthResponse["observations"][number],
    status: "open" | "acknowledged" | "waived",
    remediation?: string
  ) {
    if (canEdit && await healthState.updateIssue(issue.issueId, status, remediation)) {
      setWaiverIssue(null);
      setWaiverReason("");
    }
  }

  const visibleIssues = useMemo<OntologyCatalogHealthIssue[]>(() => {
    const local = activeOntologyHealthIssues(health, healthIssues).filter(issue => matchesQuery(query, issue));
    if (!search.enabled) return local;
    return [...activeOntologyHealthIssues(report), ...local.filter(issue => !isDurableHealthObservation(issue))];
  }, [health, healthIssues, query, report, search.enabled]);
  const knownActive = report?.observations.filter(issue => issue.status === "open" || issue.status === "acknowledged").length ?? 0;
  const remainingCatalogFindings = !search.enabled && health?.scope && health.scope.branchId !== "main" && healthIssues.length > 0;
  const issueCount = report?.nextCursor ? report.summary.open + report.summary.acknowledged : visibleIssues.length;
  const canLoadMore = Boolean(report?.nextCursor && (issueCount > knownActive || remainingCatalogFindings));
  const errorCount = visibleIssues.filter((issue) => issue.severity === "error").length;
  return (
    <section className="ontology-governance-panel ontology-governance-panel--health">
      <Panel
        className="ontology-resource-header-bar"
        icon="pulse"
        title={(
          <span className="ontology-resource-panel-title">
            {i18n.t("catalog.health")}
            <Tag intent={errorCount ? "danger" : issueCount ? "warning" : "success"} minimal>
              {i18n.number(issueCount)}
            </Tag>
          </span>
        )}
        headingDescription={i18n.t("catalog.healthDescription")}
        headingAccessory={(
          <span className="ontology-resource-header-actions">
            {headerActions}
            <Button
              icon="refresh"
              minimal
              loading={evaluating}
              disabled={!canEdit || !projectId || busy}
              text={i18n.t("common.refresh")}
              onClick={healthState.refresh}
            />
          </span>
        )}
      >
        {null}
      </Panel>
      {error && visibleIssues.length ? <small className="ontology-governance-panel__error">{error}</small> : null}
      {loading ? (
        <div className="ontology-health-empty ontology-health-empty--loading">
          <Spinner size={16} />
          <span>{i18n.t("common.loading")}</span>
        </div>
      ) : visibleIssues.length ? (
        <div className="ontology-health-issue-list">
          {visibleIssues.map((issue) => {
            const sourceMapping = sourceMappingForHealthIssue(issue, sourceMappings);
            const review = sourceMapping && issue.code === "source_schema_change"
              ? ontologySourceMappingReviewLink(sourceMapping, projectId) : undefined;
            const physicalResourceId = issue.resourceScope?.resourceId;
            return (
            <article className="ontology-health-issue-row" key={isDurableHealthObservation(issue) ? issue.issueId : healthIssueKey(issue)}>
              <Icon icon={issue.severity === "error" ? "error" : "warning-sign"} intent={issue.severity === "error" ? "danger" : "warning"} />
              <div className="ontology-health-issue-row__body">
                <span className="ontology-health-issue-row__identity">
                  <strong>{i18n.t(healthIssueLabels[issue.code])}</strong>
                  <small>{localizedHealthIssueDetail(issue, i18n)}</small>
                </span>
                {sourceMapping ? (
                  <div className="ontology-health-issue-row__resource">
                    <strong>{localizedText(sourceMapping.label, i18n.locale) ?? sourceMapping.entityId}</strong>
                    <Tag minimal>{sourceMapping.entityId}</Tag>
                    <Tag minimal intent={statusIntent(sourceMapping.status)}>{i18n.status(sourceMapping.status)}</Tag>
                  </div>
                ) : null}
                <div className="ontology-health-issue-row__metadata">
                  <code title={issue.resourceId}>{compactSourceId(issue.resourceId)}</code>
                  <Tag minimal>{localizedHealthResourceKind(issue.resourceKind, i18n)}</Tag>
                  {physicalResourceId ? <Tag minimal title={physicalResourceId}>{compactSourceId(physicalResourceId)}</Tag> : null}
                  {sourceMapping?.observedAt ? (
                    <span>{i18n.t("catalog.health.sourceObservedAt", {
                      value: new Intl.DateTimeFormat(i18n.locale, {
                        dateStyle: "medium",
                        timeStyle: "short"
                      }).format(new Date(sourceMapping.observedAt))
                    })}</span>
                  ) : null}
                  {sourceMapping ? (
                    <span>{i18n.t("catalog.health.sourceRows", {
                      count: i18n.number(sourceMapping.rowCount ?? 0)
                    })}</span>
                  ) : null}
                  {isDurableHealthObservation(issue) ? (
                    <>
                      <Tag minimal>{i18n.t(`catalog.health.status.${issue.status}`)}</Tag>
                      {issue.owner ? <span>{i18n.t("catalog.health.owner", { value: issue.owner })}</span> : null}
                      {issue.remediation ? <span>{i18n.t("catalog.health.remediation", { value: issue.remediation })}</span> : null}
                      <span>{i18n.t("catalog.health.occurrences", { count: i18n.number(issue.occurrenceCount) })}</span>
                      <span>{i18n.t("catalog.health.lastObserved", {
                        value: new Intl.DateTimeFormat(i18n.locale, {
                          dateStyle: "medium",
                          timeStyle: "short"
                        }).format(new Date(issue.lastObservedAt))
                      })}</span>
                    </>
                  ) : null}
                </div>
                {issue.evidence.length ? (
                  <details className="ontology-health-issue-row__evidence">
                    <summary>{i18n.t("catalog.health.evidence", { count: i18n.number(issue.evidence.length) })}</summary>
                    <ul>{issue.evidence.map((evidence, evidenceIndex) => <li key={`${evidenceIndex}:${evidence}`}><code>{evidence}</code></li>)}</ul>
                  </details>
                ) : null}
              </div>
              <span className="ontology-health-issue-row__actions">
                <Tag intent={issue.severity === "error" ? "danger" : "warning"} minimal>
                  {issue.blocksPublication ? i18n.t("catalog.health.blocksPublication") : i18n.status(issue.severity)}
                </Tag>
                {sourceMapping && onOpenSourceMapping ? (
                  <Button
                    minimal
                    rightIcon="chevron-right"
                    small
                    text={i18n.t("catalog.health.openSourceMapping")}
                    onClick={() => onOpenSourceMapping(sourceMapping)}
                  />
                ) : null}
                {review ? (
                  <AnchorButton
                    minimal
                    rightIcon="chevron-right"
                    role="link"
                    small
                    text={i18n.t(review.section === "dataConnection" ? "catalog.health.openSchemaReview" : "section.datasetPreview.label")}
                    href={review.href}
                  />
                ) : null}
                {!sourceMapping && canOpenResource?.(issue) && onOpenResource ? (
                  <Button
                    minimal
                    rightIcon="chevron-right"
                    small
                    text={i18n.t("catalog.health.openResource")}
                    onClick={() => onOpenResource(issue)}
                  />
                ) : null}
                {canEdit && isDurableHealthObservation(issue) ? (
                  <>
                    <Button
                      minimal
                      small
                      icon={issue.status === "acknowledged" ? "undo" : "endorsed"}
                      loading={updatingIssueId === issue.issueId}
                      disabled={!projectId || busy}
                      text={i18n.t(issue.status === "acknowledged"
                        ? "catalog.health.reopen"
                        : "catalog.health.acknowledge")}
                      onClick={() => void updateIssue(
                        issue,
                        issue.status === "acknowledged" ? "open" : "acknowledged"
                      )}
                    />
                    <Button
                      minimal
                      small
                      icon="disable"
                      disabled={!projectId || busy}
                      text={i18n.t("catalog.health.waive")}
                      onClick={() => {
                        setWaiverIssue(issue);
                        setWaiverReason("");
                      }}
                    />
                  </>
                ) : null}
              </span>
            </article>
            );
          })}
        </div>
      ) : error ? (
        <div className="ontology-health-empty ontology-health-empty--error">
          <Icon icon="error" intent="danger" />
          <span>{error}</span>
        </div>
      ) : canLoadMore ? null : query.trim() ? (
        <div className="ontology-health-empty">
          <Icon icon="search" />
          <span>{i18n.t("ontology.noObjects")}</span>
        </div>
      ) : (
        <div className="ontology-health-empty">
          <Icon icon="tick-circle" intent="success" />
          <span>{i18n.t("catalog.healthHealthy")}</span>
        </div>
      )}
      {canLoadMore ? (
        <div className="ontology-health-pagination">
          <Button
            disabled={busy}
            loading={paging}
            text={i18n.t("catalog.health.loadMore")}
            onClick={search.enabled ? search.loadMore : healthState.loadMore}
          />
        </div>
      ) : null}
      <Dialog
        isOpen={canEdit && waiverIssue !== null}
        title={i18n.t("catalog.health.waiveTitle")}
        onClose={() => {
          if (updatingIssueId !== null) return;
          setWaiverIssue(null);
          setWaiverReason("");
        }}
      >
        <div className={Classes.DIALOG_BODY}>
          <p>{i18n.t("catalog.health.waiveDescription")}</p>
          <FormGroup label={i18n.t("catalog.health.waiveReason")} labelFor="ontology-health-waiver-reason">
            <TextArea
              disabled={updatingIssueId !== null}
              fill
              id="ontology-health-waiver-reason"
              value={waiverReason}
              onChange={(event) => setWaiverReason(event.currentTarget.value)}
            />
          </FormGroup>
        </div>
        <div className={Classes.DIALOG_FOOTER}>
          <div className={Classes.DIALOG_FOOTER_ACTIONS}>
            <Button
              disabled={updatingIssueId !== null}
              text={i18n.t("common.cancel")}
              onClick={() => {
                setWaiverIssue(null);
                setWaiverReason("");
              }}
            />
            <Button
              intent="warning"
              icon="disable"
              loading={waiverIssue ? updatingIssueId === waiverIssue.issueId : false}
              disabled={!waiverIssue || !waiverReason.trim() || updatingIssueId !== null}
              text={i18n.t("catalog.health.confirmWaive")}
              onClick={() => {
                if (waiverIssue) void updateIssue(waiverIssue, "waived", waiverReason);
              }}
            />
          </div>
        </div>
      </Dialog>
    </section>
  );
}

function isDurableHealthObservation(
  issue: OntologyCatalogHealthIssue
): issue is OntologyHealthResponse["observations"][number] {
  return "issueId" in issue && "status" in issue && "lastObservedAt" in issue;
}

function localizedHealthIssueDetail(
  issue: OntologyCatalogHealthIssue,
  i18n: ReturnType<typeof useI18n>
): string {
  if (issue.code === "primary_key_non_unique") {
    return i18n.t("catalog.health.detail.primary_key_non_unique");
  }
  if (issue.code === "source_stale") {
    return i18n.t("catalog.health.detail.source_stale");
  }
  if (i18n.locale === "en-US") return issue.detail;
  return i18n.t("catalog.health.detail.generic", {
    issue: i18n.t(healthIssueLabels[issue.code])
  });
}

function localizedHealthResourceKind(
  kind: OntologyCatalogHealthIssue["resourceKind"],
  i18n: ReturnType<typeof useI18n>
): string {
  switch (kind) {
    case "object_type":
      return i18n.t("managerNav.objectTypes");
    case "link_type":
      return i18n.t("managerNav.linkTypes");
    case "source_mapping":
      return i18n.t("managerNav.sourceMappings");
    case "interface":
      return i18n.t("managerNav.interfaces");
    case "action_type":
      return i18n.t("managerNav.actionTypes");
    case "function":
      return i18n.t("managerNav.functions");
    case "working_state":
      return i18n.t("catalog.health.resourceKind.workingState");
    case "runtime":
      return i18n.t("actions.runtimeRegistry");
  }
}

function compactSourceId(sourceId: string): string {
  const sourceMarker = sourceId.lastIndexOf("-source-");
  const meaningfulId = sourceMarker >= 0 ? sourceId.slice(sourceMarker + 1) : sourceId;
  if (meaningfulId.length <= 34) return meaningfulId;
  return `${meaningfulId.slice(0, 18)}…${meaningfulId.slice(-8)}`;
}

function sourceMappingDescription(mapping: OntologySourceMapping, locale: string): string {
  const description = localizedText(mapping.description, locale) ?? mapping.id;
  return description.replace(/\s+artifact\s+\S+\.?$/i, ".");
}

function sourceMappingSchemaKey(mapping: OntologySourceMapping): string {
  return JSON.stringify([mapping.schemaDigest, mapping.fieldFingerprint]);
}

function sourcePromotionTargetKey(objectType: SourcePromotionTarget): string {
  const binding = ontologyResourceBinding(objectType);
  return JSON.stringify([objectType.id, binding.resourceId, binding.resourceType]);
}

function sourceFieldAcceptsProperty(
  field: OntologySourceFieldMapping,
  property: SourcePromotionTarget["properties"][number]
): boolean {
  return !field.sourceType || ontologyPropertyTypeAcceptsSourceType(property.type, field.sourceType);
}

function defaultMappingSelection(
  mapping: OntologySourceMapping,
  target?: SourcePromotionTarget
): MappingSelection {
  const counts = new Map<string, number>();
  const defaults = mapping.fields.map((field) => {
    const property = (target?.properties.find((item) => item.id === field.targetPropertyId)
      ?? target?.properties.find((item) => item.id === field.sourceField));
    if (!property || !sourceFieldAcceptsProperty(field, property)) return [field.sourceField, ""] as const;
    counts.set(property.id, (counts.get(property.id) ?? 0) + 1);
    return [field.sourceField, property.id] as const;
  });
  return {
    schemaKey: sourceMappingSchemaKey(mapping),
    targetKey: target ? sourcePromotionTargetKey(target) : "",
    targetPropertyIds: Object.fromEntries(defaults.map(([fieldId, propertyId]) => [
      fieldId, counts.get(propertyId) === 1 ? propertyId : ""
    ]))
  };
}

function sourcePromotionPlan(
  mapping: OntologySourceMapping,
  target: SourcePromotionTarget,
  selection: MappingSelection,
  dataSource?: DataSource
) {
  if (dataSource?.status !== "ready"
    || (mapping.status !== "ready" && mapping.status !== "mapped")
    || mapping.mirrorGovernance?.schemaChange?.status === "changed") return null;
  const fieldMappings: OntologySourceFieldMapping[] = [];
  const fieldCounts = new Map<string, number>();
  for (const { sourceField } of mapping.fields) {
    const name = sourceField.trim();
    fieldCounts.set(name, (fieldCounts.get(name) ?? 0) + 1);
  }
  const targets = new Set<string>();
  for (const field of mapping.fields) {
    const targetPropertyId = selection.targetPropertyIds[field.sourceField];
    if (!targetPropertyId) continue;
    const property = target.properties.find((candidate) => candidate.id === targetPropertyId);
    const sourceField = field.sourceField.trim();
    if (!sourceField || fieldCounts.get(sourceField) !== 1
      || !property || targets.has(targetPropertyId) || !sourceFieldAcceptsProperty(field, property)) return null;
    fieldMappings.push({ sourceField, targetPropertyId });
    targets.add(targetPropertyId);
  }
  const primaryKeyField = fieldMappings.find((field) => field.targetPropertyId === target.primaryKey)?.sourceField;
  const displayField = fieldMappings.find((field) => field.targetPropertyId === target.displayField)?.sourceField;
  return primaryKeyField && displayField ? { fieldMappings, primaryKeyField, displayField } : null;
}
