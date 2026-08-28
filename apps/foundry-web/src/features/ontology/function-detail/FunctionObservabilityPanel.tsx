import { Button, FormGroup, HTMLSelect, HTMLTable, Icon, InputGroup, Tag } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { EmptyState, MiniStat } from "../../../components/common";
import type { I18nApi } from "../../../i18n";
import { useI18n } from "../../../i18n/context";
import { apiGet } from "../../../shared/api";
import type {
  LogicFunctionAlertSubscriptionRecord,
  LogicFunctionDefinition,
  LogicFunctionMonitorRecord,
  LogicFunctionMonitoringAlertRecord,
  LogicFunctionMonitoringSummary,
  LogicFunctionMonitorUpsertRequest
} from "../../../shared/types";

export function FunctionObservabilityTab({
  alerts,
  definition,
  error,
  loading,
  monitors,
  projectId,
  subscriptions,
  monitoring,
  mutating,
  onCreate,
  onReconcile,
  onToggleSubscription
}: {
  alerts: LogicFunctionMonitoringAlertRecord[];
  definition: LogicFunctionDefinition;
  error: string | null;
  loading: boolean;
  monitors: LogicFunctionMonitorRecord[];
  projectId: string | undefined;
  subscriptions: LogicFunctionAlertSubscriptionRecord[];
  monitoring: LogicFunctionMonitoringSummary | null;
  mutating: boolean;
  onCreate: (request: LogicFunctionMonitorUpsertRequest) => void;
  onReconcile: () => void;
  onToggleSubscription: (monitorId: string, enabled: boolean) => void;
}) {
  const i18n = useI18n();
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<LogicFunctionMonitorUpsertRequest["rules"][number]["kind"]>("failures");
  const [threshold, setThreshold] = useState("1");
  const [windowMinutes, setWindowMinutes] = useState("60");
  const [severity, setSeverity] = useState<LogicFunctionMonitorUpsertRequest["rules"][number]["severity"]>("warning");
  const [scopeKind, setScopeKind] = useState<NonNullable<LogicFunctionMonitorUpsertRequest["scope"]>["kind"]>("function");
  const [scopeResourceId, setScopeResourceId] = useState("");
  const [scopeCandidates, setScopeCandidates] = useState<FunctionMonitorScopeCandidates>({
    workshop: [],
    osdk_application: []
  });
  const [scopeCandidatesLoading, setScopeCandidatesLoading] = useState(false);
  const [scopeCandidatesError, setScopeCandidatesError] = useState<string | null>(null);
  useEffect(() => {
    if (!projectId) {
      setScopeCandidates({ workshop: [], osdk_application: [] });
      return;
    }
    const controller = new AbortController();
    setScopeCandidatesLoading(true);
    setScopeCandidatesError(null);
    const projectQuery = `projectId=${encodeURIComponent(projectId)}`;
    void Promise.all([
      apiGet<WorkshopMonitorDraftsResponse>(`/api/workshop/drafts?${projectQuery}`, { signal: controller.signal }),
      apiGet<WorkshopMonitorPublishedResponse>(`/api/workshop/published?${projectQuery}`, { signal: controller.signal }),
      apiGet<OsdkMonitorApplicationsResponse>(
        `/api/developer-applications?${projectQuery}&limit=500`,
        { signal: controller.signal }
      )
    ]).then(([drafts, published, applications]) => {
      const workshop = uniqueMonitorScopeOptions([
        ...drafts.drafts.map((draft) => ({
          id: draft.resourceId ?? draft.draftId,
          label: draft.title
        })),
        ...published.apps.map((app) => ({
          id: app.resourceId ?? app.draftId,
          label: app.title
        }))
      ]);
      const osdk = uniqueMonitorScopeOptions(applications.applications
        .filter((application) => application.status !== "archived")
        .map((application) => ({
          id: application.applicationId,
          label: application.displayName
        })));
      setScopeCandidates({ workshop, osdk_application: osdk });
    }).catch((scopeError: unknown) => {
      if (!controller.signal.aborted) {
        setScopeCandidatesError(scopeError instanceof Error ? scopeError.message : String(scopeError));
      }
    }).finally(() => {
      if (!controller.signal.aborted) setScopeCandidatesLoading(false);
    });
    return () => controller.abort();
  }, [projectId]);
  const resourceCandidates = scopeKind === "workshop" || scopeKind === "osdk_application"
    ? scopeCandidates[scopeKind]
    : [];
  const selectedScopeResourceId = resourceCandidates.some((candidate) => candidate.id === scopeResourceId)
    ? scopeResourceId
    : resourceCandidates[0]?.id ?? "";
  if (loading) {
    return <div className="detail-body"><EmptyState title={i18n.t("common.loading")} description="" /></div>;
  }
  const hasMetrics = Boolean(monitoring && monitoring.runs > 0);
  const canCreate = Boolean(
    title.trim()
    && Number.isFinite(Number(threshold))
    && Number(threshold) > 0
    && Number.isInteger(Number(windowMinutes))
    && Number(windowMinutes) > 0
    && (scopeKind === "function" || Boolean(projectId))
    && (scopeKind !== "workshop" && scopeKind !== "osdk_application" || Boolean(selectedScopeResourceId))
  );
  return (
    <div className="detail-body action-type-observability-body">
      {error ? <div className="ontology-function-mcp-error" role="alert">{error}</div> : null}
      {hasMetrics && monitoring ? (
        <div className="definition-grid">
          <MiniStat label={i18n.t("ontology.functionMonitoringRuns")} value={i18n.number(monitoring.runs)} />
          <MiniStat
            label={i18n.t("ontology.functionMonitoringP95")}
            value={monitoring.durationP95Ms === undefined ? "-" : `${i18n.number(monitoring.durationP95Ms)} ms`}
          />
          <MiniStat label={i18n.t("ontology.functionMonitoringFailures")} value={i18n.number(monitoring.failures)} />
          <MiniStat label={i18n.t("ontology.functionMonitoringUserFailures")} value={i18n.number(monitoring.userFacingFailures)} />
          <MiniStat label={i18n.t("ontology.functionMonitoringSystemFailures")} value={i18n.number(monitoring.nonUserFacingFailures)} />
        </div>
      ) : (
        <EmptyState
          title={i18n.t("ontology.observability")}
          description={i18n.t("ontology.functionNoMonitoringData")}
        />
      )}
      {monitoring?.failureCategories ? (
        <section className="object-resource-card">
          <header><h4>{i18n.t("ontology.functionMonitoringFailureCategories")}</h4></header>
          <HTMLTable compact striped className="data-table detail-table ontology-function-detail__table">
            <thead>
              <tr>
                <th>{i18n.t("ontology.functionMonitoringFailureCategory")}</th>
                <th>{i18n.t("ontology.functionMonitoringFailures")}</th>
              </tr>
            </thead>
            <tbody>
              {OFFICIAL_FAILURE_CATEGORIES.map((category) => (
                <tr key={category}>
                  <td>{displayToken(category)}</td>
                  <td>{i18n.number(monitoring.failureCategories?.[category] ?? 0)}</td>
                </tr>
              ))}
            </tbody>
          </HTMLTable>
        </section>
      ) : null}
      {monitoring ? (
        <section className="object-resource-card">
          <header>
            <h4>{i18n.t("ontology.functionVersionLabel")}</h4>
            <Tag minimal>{formatDate(monitoring.from, i18n.locale)} – {formatDate(monitoring.to, i18n.locale)}</Tag>
          </header>
          <HTMLTable compact striped className="data-table detail-table ontology-function-detail__table">
            <thead>
              <tr>
                <th>{i18n.t("ontology.functionVersionLabel")}</th>
                <th>{i18n.t("ontology.functionMonitoringRuns")}</th>
                <th>{i18n.t("ontology.functionMonitoringP95")}</th>
                <th>{i18n.t("ontology.functionMonitoringUserFailures")}</th>
                <th>{i18n.t("ontology.functionMonitoringSystemFailures")}</th>
              </tr>
            </thead>
            <tbody>
              {monitoring.versions.map((version) => (
                <tr key={version.version}>
                  <td><strong>{version.version}</strong></td>
                  <td>{i18n.number(version.runs)}</td>
                  <td>{version.durationP95Ms === undefined ? "-" : `${i18n.number(version.durationP95Ms)} ms`}</td>
                  <td>{i18n.number(version.userFacingFailures)}</td>
                  <td>{i18n.number(version.nonUserFacingFailures)}</td>
                </tr>
              ))}
            </tbody>
          </HTMLTable>
        </section>
      ) : null}

      <section className="object-resource-card">
        <header>
          <h4>{i18n.t("ontology.functionMonitoringRules")}</h4>
          <Button
            disabled={mutating || !monitors.length}
            loading={mutating}
            small
            text={i18n.t("ontology.functionMonitoringReconcile")}
            onClick={onReconcile}
          />
        </header>
        {monitors.length ? (
          <div className="stacked-list">
            {monitors.map((monitor) => {
              const subscribed = subscriptions.some((subscription) =>
                subscription.monitorId === monitor.monitorId && subscription.enabled
              );
              return (
                <div className="control-row" key={monitor.monitorId}>
                  <Icon icon="chart" />
                  <span>
                    <strong>{monitor.title}</strong>
                    <small>
                      {monitorScopeLabel(monitor, i18n)}
                      {" · "}
                      {i18n.t("ontology.functionMonitoringResolvedFunctions", {
                        count: monitor.resolvedFunctionIds?.length ?? 1
                      })}
                    </small>
                    <small>{monitor.rules.map((rule) => `${displayToken(rule.kind)} / ${i18n.number(rule.windowMinutes)} min`).join(", ")}</small>
                    {monitor.scopeDiagnostics?.map((diagnostic) => (
                      <small key={diagnostic} className="ontology-function-monitor-diagnostic">{diagnostic}</small>
                    ))}
                  </span>
                  <Button
                    disabled={mutating}
                    icon={subscribed ? "notifications-updated" : "notifications"}
                    minimal
                    small
                    text={subscribed
                      ? i18n.t("ontology.functionMonitoringUnsubscribe")
                      : i18n.t("ontology.functionMonitoringSubscribe")}
                    onClick={() => onToggleSubscription(monitor.monitorId, !subscribed)}
                  />
                </div>
              );
            })}
          </div>
        ) : (
          <EmptyState
            title={i18n.t("ontology.functionMonitoringRules")}
            description={i18n.t("ontology.functionMonitoringNoRules")}
          />
        )}
        <div className="ontology-function-config-form">
          <div className="ontology-function-config-grid">
            <FormGroup label={i18n.t("ontology.functionMonitoringTitle")}>
              <InputGroup disabled={mutating} value={title} onChange={(event) => setTitle(event.currentTarget.value)} />
            </FormGroup>
            <FormGroup label={i18n.t("ontology.functionMonitoringScope")}>
              <HTMLSelect
                disabled={mutating}
                value={scopeKind}
                onChange={(event) => {
                  setScopeKind(event.currentTarget.value as typeof scopeKind);
                  setScopeResourceId("");
                }}
              >
                <option value="function">{i18n.t("ontology.functionMonitoringScopeFunction")}</option>
                {projectId ? <option value="workflow_lineage">{i18n.t("ontology.functionMonitoringScopeWorkflowLineage")}</option> : null}
                {projectId ? <option value="workshop">{i18n.t("ontology.functionMonitoringScopeWorkshop")}</option> : null}
                {projectId ? <option value="osdk_application">{i18n.t("ontology.functionMonitoringScopeOsdkApplication")}</option> : null}
              </HTMLSelect>
            </FormGroup>
            {scopeKind === "workshop" || scopeKind === "osdk_application" ? (
              <FormGroup
                label={i18n.t("ontology.functionMonitoringScopeResource")}
                helperText={scopeCandidatesError ?? (
                  scopeCandidatesLoading
                    ? i18n.t("common.loading")
                    : resourceCandidates.length
                      ? undefined
                      : i18n.t("ontology.functionMonitoringScopeNoResources")
                )}
              >
                <HTMLSelect
                  disabled={mutating || scopeCandidatesLoading || !resourceCandidates.length}
                  value={selectedScopeResourceId}
                  onChange={(event) => setScopeResourceId(event.currentTarget.value)}
                >
                  {resourceCandidates.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>{candidate.label}</option>
                  ))}
                </HTMLSelect>
              </FormGroup>
            ) : null}
            <FormGroup label={i18n.t("ontology.functionMonitoringRuleType")}>
              <HTMLSelect disabled={mutating} value={kind} onChange={(event) => setKind(event.currentTarget.value as typeof kind)}>
                <option value="duration_p95">{i18n.t("ontology.functionMonitoringP95")}</option>
                <option value="failures">{i18n.t("ontology.functionMonitoringFailures")}</option>
                <option value="user_facing_failures">{i18n.t("ontology.functionMonitoringUserFailures")}</option>
                <option value="non_user_facing_failures">{i18n.t("ontology.functionMonitoringSystemFailures")}</option>
              </HTMLSelect>
            </FormGroup>
            <FormGroup label={i18n.t("ontology.functionMonitoringThreshold")}>
              <InputGroup disabled={mutating} inputMode="decimal" value={threshold} onChange={(event) => setThreshold(event.currentTarget.value)} />
            </FormGroup>
            <FormGroup label={i18n.t("ontology.functionMonitoringWindow")}>
              <InputGroup disabled={mutating} inputMode="numeric" value={windowMinutes} onChange={(event) => setWindowMinutes(event.currentTarget.value)} />
            </FormGroup>
            <FormGroup label={i18n.t("ontology.functionMonitoringSeverity")}>
              <HTMLSelect disabled={mutating} value={severity} onChange={(event) => setSeverity(event.currentTarget.value as typeof severity)}>
                <option value="warning">{displayToken("warning")}</option>
                <option value="critical">{displayToken("critical")}</option>
              </HTMLSelect>
            </FormGroup>
          </div>
          <Button
            disabled={mutating || !canCreate}
            intent="primary"
            loading={mutating}
            text={i18n.t("ontology.functionMonitoringCreate")}
            onClick={() => {
              onCreate({
                functionId: definition.id,
                title: title.trim(),
                scope: functionMonitorScopeRequest(
                  scopeKind,
                  definition.id,
                  projectId,
                  selectedScopeResourceId
                ),
                rules: [{
                  ruleId: `rule-${Date.now()}`,
                  kind,
                  threshold: Number(threshold),
                  windowMinutes: Number(windowMinutes),
                  severity,
                  enabled: true
                }]
              });
              setTitle("");
            }}
          />
        </div>
      </section>

      <section className="object-resource-card">
        <header><h4>{i18n.t("ontology.functionMonitoringAlerts")}</h4></header>
        {alerts.length ? (
          <div className="stacked-list">
            {alerts.map((alert) => (
              <div className="control-row" key={alert.alertId}>
                <Icon icon={alert.status === "active" ? "warning-sign" : "tick-circle"} />
                <span>
                  <strong>{displayToken(alert.status)}</strong>
                  <small>{i18n.number(alert.observedValue)} / {i18n.number(alert.threshold)}</small>
                </span>
                <Tag minimal intent={alert.status === "active" ? alert.severity === "critical" ? "danger" : "warning" : "success"}>
                  {displayToken(alert.severity)}
                </Tag>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            title={i18n.t("ontology.functionMonitoringAlerts")}
            description={i18n.t("ontology.functionMonitoringNoAlerts")}
          />
        )}
      </section>
    </div>
  );
}

interface FunctionMonitorScopeOption {
  id: string;
  label: string;
}

interface FunctionMonitorScopeCandidates {
  workshop: FunctionMonitorScopeOption[];
  osdk_application: FunctionMonitorScopeOption[];
}

interface WorkshopMonitorDraftsResponse {
  drafts: Array<{
    draftId: string;
    resourceId?: string;
    title: string;
  }>;
}

interface WorkshopMonitorPublishedResponse {
  apps: Array<{
    draftId: string;
    resourceId?: string;
    title: string;
  }>;
}

interface OsdkMonitorApplicationsResponse {
  applications: Array<{
    applicationId: string;
    displayName: string;
    status: string;
  }>;
}

function uniqueMonitorScopeOptions(options: FunctionMonitorScopeOption[]): FunctionMonitorScopeOption[] {
  return Array.from(new Map(
    options
      .filter((option) => option.id.trim())
      .map((option) => [option.id, option])
  ).values()).sort((left, right) => left.label.localeCompare(right.label) || left.id.localeCompare(right.id));
}

function functionMonitorScopeRequest(
  kind: NonNullable<LogicFunctionMonitorUpsertRequest["scope"]>["kind"],
  functionId: string,
  projectId: string | undefined,
  resourceId: string
): LogicFunctionMonitorUpsertRequest["scope"] {
  if (kind === "function" || !projectId) return { kind: "function", functionId };
  if (kind === "workflow_lineage") return { kind, projectId };
  return { kind, projectId, resourceId };
}

function monitorScopeLabel(monitor: LogicFunctionMonitorRecord, i18n: I18nApi): string {
  switch (monitor.scope?.kind) {
    case "workflow_lineage":
      return i18n.t("ontology.functionMonitoringScopeWorkflowLineage");
    case "workshop":
      return i18n.t("ontology.functionMonitoringScopeWorkshop");
    case "osdk_application":
      return i18n.t("ontology.functionMonitoringScopeOsdkApplication");
    default:
      return i18n.t("ontology.functionMonitoringScopeFunction");
  }
}

function displayToken(value: string): string {
  return value.replaceAll("_", " ");
}

const OFFICIAL_FAILURE_CATEGORIES = [
  "runtime_failure",
  "resource_limit_exceeded",
  "user_facing_error",
  "invalid_inputs_error",
  "invalid_output_error",
  "data_loading_not_allowed_error",
  "undeclared_object_types_edited_error",
  "structured_error",
  "deployment_error",
  "consistent_snapshot_error"
] as const;

function formatDate(value: string, locale: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(locale);
}
