import { Button, Classes, Dialog, FormGroup, HTMLSelect, Icon, Spinner, Tag, TextArea } from "@blueprintjs/core";
import { useEffect, useMemo, useState, type ReactElement } from "react";
import { Panel } from "../../../components/common";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/context";
import { apiGet, apiPost, apiPut } from "../../../shared/api";
import { localizedText } from "../../../shared/localized-text";
import type {
  ObjectType,
  OntologyCatalogHealthIssue,
  OntologyHealthResponse,
  OntologySourceMapping,
  OntologySourcePromotionResponse
} from "../../../shared/types";
import { matchesQuery, statusIntent } from "../../../shared/utils";
import {
  activeOntologyHealthIssues
} from "../../../shared/ontology-health-model";
import { orderedOntologySourceMappings, sourceMappingForHealthIssue } from "./OntologyHealthModel";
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
  runtime_registry_diverged: "catalog.healthIssue.runtime_registry_diverged"
};

type MappingSelections = Record<string, { targetObjectTypeId: string; targetPropertyIds: Record<string, string> }>;

export function OntologySourceMappingsPanel({
  canEdit = true,
  sourceMappings,
  focusedMappingId,
  objectTypes,
  projectId,
  headerActions,
  onPromotionCreated
}: {
  canEdit?: boolean;
  sourceMappings: OntologySourceMapping[];
  focusedMappingId?: string | null;
  objectTypes: ObjectType[];
  projectId?: string;
  headerActions?: ReactElement;
  onPromotionCreated?: () => void;
}) {
  const i18n = useI18n();
  const [selections, setSelections] = useState<MappingSelections>({});
  const [promotingId, setPromotingId] = useState<string | null>(null);
  const [created, setCreated] = useState<{ mappingId: string; workingStateId: string } | null>(null);
  const [error, setError] = useState<{ mappingId: string; message: string } | null>(null);
  const [expandedMappingIds, setExpandedMappingIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!focusedMappingId) return;
    setExpandedMappingIds((current) => new Set(current).add(focusedMappingId));
  }, [focusedMappingId]);

  const orderedSourceMappings = useMemo(
    () => orderedOntologySourceMappings(sourceMappings, focusedMappingId),
    [focusedMappingId, sourceMappings]
  );

  function toggleMapping(mappingId: string) {
    setExpandedMappingIds((current) => {
      const next = new Set(current);
      if (next.has(mappingId)) next.delete(mappingId);
      else next.add(mappingId);
      return next;
    });
  }

  function selectionFor(mapping: OntologySourceMapping) {
    return selections[mapping.id] ?? defaultMappingSelection(mapping, objectTypes);
  }

  function selectTarget(mapping: OntologySourceMapping, targetObjectTypeId: string) {
    const target = objectTypes.find((candidate) => candidate.id === targetObjectTypeId);
    setSelections((current) => ({
      ...current,
      [mapping.id]: {
        targetObjectTypeId,
        targetPropertyIds: Object.fromEntries(mapping.fields.map((field) => [
          field.sourceField,
          target?.properties.some((property) => property.id === field.targetPropertyId)
            ? field.targetPropertyId!
            : target?.properties.find((property) => property.id === field.sourceField)?.id ?? ""
        ]))
      }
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

  async function promote(mapping: OntologySourceMapping) {
    const selection = selectionFor(mapping);
    const target = objectTypes.find((candidate) => candidate.id === selection.targetObjectTypeId);
    if (!canEdit || !projectId || !target) return;
    const fieldMappings = mapping.fields.flatMap((field) => {
      const targetPropertyId = selection.targetPropertyIds[field.sourceField];
      return targetPropertyId ? [{ ...field, targetPropertyId }] : [];
    });
    const primaryKeyField = fieldMappings.find((field) => field.targetPropertyId === target.primaryKey)?.sourceField;
    const displayField = fieldMappings.find((field) => field.targetPropertyId === target.displayField)?.sourceField;
    setPromotingId(mapping.id);
    setError(null);
    try {
      const response = await apiPost<OntologySourcePromotionResponse>(
        `/api/ontology/source-mappings/${encodeURIComponent(mapping.id)}/promotions?projectId=${encodeURIComponent(projectId)}`,
        {
          targetObjectTypeId: target.id,
          expectedSchemaDigest: mapping.schemaDigest,
          fieldMappings,
          primaryKeyField,
          displayField
        }
      );
      setCreated({ mappingId: mapping.id, workingStateId: response.workingState.workingStateId });
      onPromotionCreated?.();
    } catch (promotionError) {
      setError({ mappingId: mapping.id, message: promotionError instanceof Error ? promotionError.message : String(promotionError) });
    } finally {
      setPromotingId(null);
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
      <div className="ontology-source-mapping-list">
          {orderedSourceMappings.map((mapping) => {
            const governance = mapping.mirrorGovernance;
            const selection = selectionFor(mapping);
            const isExpanded = expandedMappingIds.has(mapping.id);
            const target = objectTypes.find((candidate) => candidate.id === selection.targetObjectTypeId);
            const selectedTargets = Object.values(selection.targetPropertyIds).filter(Boolean);
            const hasDuplicateTargets = new Set(selectedTargets).size !== selectedTargets.length;
            const primaryKeyMapped = Boolean(target && Object.entries(selection.targetPropertyIds).some(([, propertyId]) => propertyId === target.primaryKey));
            const displayFieldMapped = Boolean(target && Object.entries(selection.targetPropertyIds).some(([, propertyId]) => propertyId === target.displayField));
            const schemaDrifted = governance?.schemaChange?.status === "changed";
            const promotableStatus = mapping.status === "ready" || mapping.status === "mapped";
            const canPromote = Boolean(projectId && target && selectedTargets.length === mapping.fields.length && !hasDuplicateTargets
              && primaryKeyMapped && displayFieldMapped && promotableStatus && !schemaDrifted);
            return (
              <article
                className={`ontology-source-mapping-row${mapping.id === focusedMappingId ? " ontology-source-mapping-row--focused" : ""}`}
                key={mapping.id}
              >
                <div className="ontology-source-mapping-row__summary">
                  <Icon icon="database" />
                  <span className="ontology-source-mapping-row__identity">
                    <strong>{localizedText(mapping.label, i18n.locale) ?? mapping.entityId}</strong>
                    <small>{sourceMappingDescription(mapping, i18n.locale)}</small>
                    <Tag minimal className="ontology-source-mapping-row__source" title={mapping.sourceId}>
                      {i18n.t("catalog.sourceMappingSource", { source: compactSourceId(mapping.sourceId) })}
                    </Tag>
                  </span>
                  <span className="ontology-source-mapping-row__metadata">
                    <Tag minimal intent={statusIntent(mapping.status)}>{i18n.status(mapping.status)}</Tag>
                    <small>{i18n.t("catalog.sourceMappingArtifacts", { count: i18n.number(governance?.artifactIds.length ?? 1) })}</small>
                    <Button
                      minimal
                      small
                      icon={isExpanded ? "chevron-up" : "chevron-down"}
                      aria-expanded={isExpanded}
                      aria-label={i18n.t(isExpanded ? "catalog.sourceMappingCollapse" : "catalog.sourceMappingExpand")}
                      onClick={() => toggleMapping(mapping.id)}
                    />
                  </span>
                </div>
                {isExpanded ? <div className="ontology-source-mapping-row__governance">
                  <label>
                    <span>{i18n.t("catalog.sourceMappingTarget")}</span>
                    <HTMLSelect
                      fill
                      value={selection.targetObjectTypeId}
                      onChange={(event) => selectTarget(mapping, event.currentTarget.value)}
                    >
                      <option value="">{i18n.t("catalog.sourceMappingSelectTarget")}</option>
                      {objectTypes.map((objectType) => <option key={objectType.id} value={objectType.id}>{localizedText(objectType.label, i18n.locale) ?? objectType.id}</option>)}
                    </HTMLSelect>
                  </label>
                  {target ? (
                    <div className="ontology-source-field-mappings">
                      {mapping.fields.map((field) => (
                        <label key={field.sourceField}>
                          <span>{field.sourceField}</span>
                          <HTMLSelect
                            fill
                            value={selection.targetPropertyIds[field.sourceField] ?? ""}
                            onChange={(event) => selectProperty(mapping, field.sourceField, event.currentTarget.value)}
                          >
                            <option value="">{i18n.t("catalog.sourceMappingSelectProperty")}</option>
                            {target.properties.map((property) => <option key={property.id} value={property.id}>{localizedText(property.label, i18n.locale) ?? property.id}</option>)}
                          </HTMLSelect>
                        </label>
                      ))}
                    </div>
                  ) : null}
                  <div className="ontology-source-mapping-row__action">
                    <span>
                      {mapping.schemaDigest ? <small>{i18n.t("catalog.sourceMappingSchema", { digest: mapping.schemaDigest })}</small> : null}
                      {schemaDrifted ? <small className="ontology-governance-panel__error">{i18n.t("catalog.sourceMappingDriftBlocked")}</small> : null}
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
  sourceMappings,
  projectId,
  query = "",
  headerActions,
  onOpenSourceMapping,
  onOpenDataConnectionSchemaReview,
  canOpenResource,
  onOpenResource,
  onHealthChange
}: {
  canEdit?: boolean;
  healthIssues: OntologyCatalogHealthIssue[];
  sourceMappings: OntologySourceMapping[];
  projectId?: string;
  query?: string;
  headerActions?: ReactElement;
  onOpenSourceMapping?: (mapping: OntologySourceMapping) => void;
  onOpenDataConnectionSchemaReview?: (mapping: OntologySourceMapping) => void;
  canOpenResource?: (issue: OntologyCatalogHealthIssue) => boolean;
  onOpenResource?: (issue: OntologyCatalogHealthIssue) => void;
  onHealthChange?: (health: OntologyHealthResponse) => void;
}) {
  const i18n = useI18n();
  const [health, setHealth] = useState<OntologyHealthResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [evaluating, setEvaluating] = useState(false);
  const [updatingIssueId, setUpdatingIssueId] = useState<string | null>(null);
  const [waiverIssue, setWaiverIssue] = useState<OntologyHealthResponse["observations"][number] | null>(null);
  const [waiverReason, setWaiverReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const projectQuery = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";

  useEffect(() => {
    const controller = new AbortController();
    setHealth(null);
    setHealthLoading(true);
    setError(null);
    void apiGet<OntologyHealthResponse>(`/api/ontology/health${projectQuery}`, { signal: controller.signal })
      .then((nextHealth) => {
        if (!controller.signal.aborted) setHealth(nextHealth);
      })
      .catch((loadError: unknown) => {
        if (controller.signal.aborted) return;
        setError(loadError instanceof Error ? loadError.message : String(loadError));
      })
      .finally(() => {
        if (!controller.signal.aborted) setHealthLoading(false);
      });
    return () => controller.abort();
  }, [projectQuery]);

  async function evaluate() {
    if (!canEdit || !projectId) return;
    setEvaluating(true);
    setError(null);
    try {
      const nextHealth = await apiPost<OntologyHealthResponse>(`/api/ontology/health/evaluate${projectQuery}`);
      setHealth(nextHealth);
      onHealthChange?.(nextHealth);
    } catch (evaluationError) {
      setError(evaluationError instanceof Error ? evaluationError.message : String(evaluationError));
    } finally {
      setEvaluating(false);
    }
  }

  async function updateIssue(
    issue: OntologyHealthResponse["observations"][number],
    status: "open" | "acknowledged" | "waived",
    remediation?: string
  ) {
    if (!canEdit || !projectId) return;
    setUpdatingIssueId(issue.issueId);
    setError(null);
    try {
      const nextHealth = await apiPut<OntologyHealthResponse>(
        `/api/ontology/health/${encodeURIComponent(issue.issueId)}${projectQuery}`,
        {
          projectId,
          status,
          ...(remediation?.trim() ? { remediation: remediation.trim() } : {})
        }
      );
      setHealth(nextHealth);
      onHealthChange?.(nextHealth);
      setWaiverIssue(null);
      setWaiverReason("");
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : String(updateError));
    } finally {
      setUpdatingIssueId(null);
    }
  }

  const visibleIssues = useMemo<OntologyCatalogHealthIssue[]>(() => {
    return activeOntologyHealthIssues(health, healthIssues)
      .filter((issue) => matchesQuery(query, issue));
  }, [health, healthIssues, query]);
  const errorCount = visibleIssues.filter((issue) => issue.severity === "error").length;
  return (
    <section className="ontology-governance-panel ontology-governance-panel--health">
      <Panel
        className="ontology-resource-header-bar"
        icon="pulse"
        title={(
          <span className="ontology-resource-panel-title">
            {i18n.t("catalog.health")}
            <Tag intent={errorCount ? "danger" : visibleIssues.length ? "warning" : "success"} minimal>
              {i18n.number(visibleIssues.length)}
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
              disabled={!canEdit || !projectId || evaluating}
              text={i18n.t("common.refresh")}
              onClick={() => void evaluate()}
            />
          </span>
        )}
      >
        {null}
      </Panel>
      {error && visibleIssues.length ? <small className="ontology-governance-panel__error">{error}</small> : null}
      {healthLoading ? (
        <div className="ontology-health-empty ontology-health-empty--loading">
          <Spinner size={16} />
          <span>{i18n.t("common.loading")}</span>
        </div>
      ) : visibleIssues.length ? (
        <div className="ontology-health-issue-list">
          {visibleIssues.map((issue, index) => {
            const sourceMapping = sourceMappingForHealthIssue(issue, sourceMappings);
            return (
            <article className="ontology-health-issue-row" key={`${issue.code}:${issue.resourceId}:${index}`}>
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
                {sourceMapping && issue.code === "source_schema_change" && sourceMapping.sourceId.trim() && onOpenDataConnectionSchemaReview ? (
                  <Button
                    minimal
                    rightIcon="chevron-right"
                    small
                    text={i18n.t("catalog.health.openSchemaReview")}
                    onClick={() => onOpenDataConnectionSchemaReview(sourceMapping)}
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
                      disabled={!projectId || updatingIssueId !== null}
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
                      disabled={!projectId || updatingIssueId !== null}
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
      ) : query.trim() ? (
        <div className="ontology-health-empty">
          <Icon icon="search" />
          <span>{i18n.t("ontology.noObjects")}</span>
        </div>
      ) : error ? (
        <div className="ontology-health-empty ontology-health-empty--error">
          <Icon icon="error" intent="danger" />
          <span>{error}</span>
        </div>
      ) : (
        <div className="ontology-health-empty">
          <Icon icon="tick-circle" intent="success" />
          <span>{i18n.t("catalog.healthHealthy")}</span>
        </div>
      )}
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
    default:
      return kind;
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

function defaultMappingSelection(mapping: OntologySourceMapping, objectTypes: ObjectType[]) {
  const targetObjectTypeId = mapping.targetObjectTypeId ?? "";
  const target = objectTypes.find((candidate) => candidate.id === targetObjectTypeId);
  return {
    targetObjectTypeId,
    targetPropertyIds: Object.fromEntries(mapping.fields.map((field) => [
      field.sourceField,
      target?.properties.some((property) => property.id === field.targetPropertyId) ? field.targetPropertyId! : ""
    ]))
  };
}
