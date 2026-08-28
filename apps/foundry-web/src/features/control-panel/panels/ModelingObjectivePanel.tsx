import { Button, Callout, Card, FormGroup, HTMLSelect, Icon, InputGroup, Intent, NonIdealState, Spinner, Tag } from "@blueprintjs/core";
import type { IconName } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { apiGet, apiPost } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";
import { localizedText } from "../../../shared/localized-text";
import { withProjectIdQuery } from "../../../shared/project-query";
import type {
  AipRegisteredModel,
  ControlPanelApprovalCreateRequest,
  ControlPanelApprovalRecord,
  ControlPanelApprovalResponse,
  PlatformAuthSessionResponse,
  RuntimeBusinessCapability,
  RuntimeCapabilitiesResponse
} from "../../../shared/types";
import { PLATFORM_ADMIN_PERMISSION, sessionHasPlatformPermission } from "../shared/access";
import { loadCompleteControlPanelApprovalDirectory } from "../shared/approvals";
import { compactDateTimeLabel, serviceAccountErrorMessage, upsertApproval } from "../shared/utils";

type ModelingFilter = "all" | "ready" | "needsAttention" | "blocked" | "models";
type ModelingRowKind = "capability" | "model";
type ModelingRowState = "ready" | "attention" | "blocked";

type ModelingRow = {
  id: string;
  description: string;
  details: string[];
  icon: IconName;
  kind: ModelingRowKind;
  searchText: string;
  state: ModelingRowState;
  status: string;
  tags: string[];
  title: string;
};

export function ControlPanelModelingObjective({
  aipEnabled,
  authSession,
  defaultChatModelName,
  defaultEmbeddingModelName,
  models,
  projectId
}: {
  aipEnabled: boolean;
  authSession: PlatformAuthSessionResponse | null;
  defaultChatModelName: string;
  defaultEmbeddingModelName: string;
  models: AipRegisteredModel[];
  projectId?: string | null;
}) {
  const i18n = useI18n();
  const canRead = sessionHasPlatformPermission(authSession, PLATFORM_ADMIN_PERMISSION);
  const [capabilities, setCapabilities] = useState<RuntimeBusinessCapability[]>([]);
  const [approvals, setApprovals] = useState<ControlPanelApprovalRecord[]>([]);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ModelingFilter>("all");
  const [loading, setLoading] = useState(false);
  const [creatingApprovalRowId, setCreatingApprovalRowId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function loadModelingObjectives() {
    if (!canRead) return;
    setLoading(true);
    setError(null);
    try {
      const [response, approvalsResponse] = await Promise.all([
        apiGet<RuntimeCapabilitiesResponse>(withProjectIdQuery("/api/runtime/capabilities", projectId)),
        loadCompleteControlPanelApprovalDirectory({ status: "pending", moduleId: "modeling-objective" })
      ]);
      setCapabilities(response.businessCapabilities ?? []);
      setGeneratedAt(response.businessCapabilityValidation?.generatedAt ?? null);
      setApprovals(approvalsResponse.items);
    } catch (loadError) {
      setError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.modeling.loadFailed")));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadModelingObjectives();
  }, [canRead, projectId]);

  const enabledModels = models.filter((model) => model.status === "enabled");
  const chatModels = enabledModels.filter((model) => model.kind === "chat" || model.kind === "omni");
  const embeddingModels = enabledModels.filter((model) => model.kind === "embedding");
  const blockedCapabilities = capabilities.filter((capability) => capability.status === "blocked");
  const readyCapabilities = capabilities.filter((capability) => capability.status === "ready" && !capability.gaps.length);
  const attentionCapabilities = capabilities.filter((capability) => capability.status !== "ready" || capability.gaps.length || capability.nextActions.length);

  const modelRows = useMemo(() => models.map((model) => modelObjectiveRow(model, i18n)), [i18n, models]);
  const capabilityRows = useMemo(() => capabilities.map((capability) => capabilityObjectiveRow(capability, i18n.locale, i18n)), [capabilities, i18n]);
  const objectiveRows = useMemo(() => [...modelRows, ...capabilityRows]
    .sort((left, right) => modelingStateRank(left.state) - modelingStateRank(right.state) || left.title.localeCompare(right.title)), [
    capabilityRows,
    modelRows
  ]);
  const visibleRows = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return objectiveRows.filter((row) => {
      if (filter === "ready" && row.state !== "ready") return false;
      if (filter === "needsAttention" && row.state !== "attention") return false;
      if (filter === "blocked" && row.state !== "blocked") return false;
      if (filter === "models" && row.kind !== "model") return false;
      return !normalizedQuery || row.searchText.toLowerCase().includes(normalizedQuery);
    });
  }, [filter, objectiveRows, query]);

  const filterOptions: Array<{ id: ModelingFilter; label: string; count: number }> = [
    { id: "all", label: i18n.t("aipControl.modeling.filter.all"), count: objectiveRows.length },
    { id: "ready", label: i18n.t("aipControl.modeling.filter.ready"), count: objectiveRows.filter((row) => row.state === "ready").length },
    { id: "needsAttention", label: i18n.t("aipControl.modeling.filter.needsAttention"), count: objectiveRows.filter((row) => row.state === "attention").length },
    { id: "blocked", label: i18n.t("aipControl.modeling.filter.blocked"), count: objectiveRows.filter((row) => row.state === "blocked").length },
    { id: "models", label: i18n.t("aipControl.modeling.filter.models"), count: modelRows.length }
  ];
  const pendingApprovalsByRowId = useMemo(() => new Set(approvals
    .filter((approval) => approval.status === "pending")
    .map((approval) => approval.payload?.modelingObjectiveRowId)
    .filter((modelingObjectiveRowId): modelingObjectiveRowId is string => typeof modelingObjectiveRowId === "string")), [approvals]);

  async function requestModelingApproval(row: ModelingRow) {
    if (!canRead || row.state === "ready" || pendingApprovalsByRowId.has(row.id)) return;
    setCreatingApprovalRowId(row.id);
    setError(null);
    setMessage(null);
    try {
      const body: ControlPanelApprovalCreateRequest = {
        moduleId: "modeling-objective",
        title: i18n.t("aipControl.modeling.approvalTitle", { title: row.title }),
        requestedBy: authSession?.user?.username ?? authSession?.principal?.id,
        summary: row.description,
        notes: [i18n.t("aipControl.modeling.approvalNotes", { state: modelingStateLabel(row.state, i18n) })],
        payload: {
          modelingObjectiveRowId: row.id,
          rowKind: row.kind,
          state: row.state,
          status: row.status,
          details: row.details,
          tags: row.tags,
          title: row.title
        }
      };
      const response = await apiPost<ControlPanelApprovalResponse>("/api/control-panel/approvals", body);
      setApprovals((current) => upsertApproval(current, response.approval));
      setMessage(i18n.t("aipControl.modeling.approvalRequested"));
    } catch (approvalError) {
      setError(serviceAccountErrorMessage(approvalError, i18n.t("aipControl.modeling.approvalRequestFailed")));
    } finally {
      setCreatingApprovalRowId(null);
    }
  }

  function downloadModelingObjectiveCsv() {
    const csv = buildModelingObjectiveCsv(visibleRows);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `modeling-objectives-${dateSlug(new Date())}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("aipControl.modeling.title")}</h1>
            <p>{i18n.t("aipControl.modeling.subtitle")}</p>
          </div>
          <Button icon="refresh" loading={loading} disabled={!canRead} onClick={() => void loadModelingObjectives()}>
            {i18n.t("common.refresh")}
          </Button>
        </div>
      </header>
      <div className="control-panel-home-body">
        {!canRead ? (
          <Callout intent={Intent.WARNING} title={i18n.t("aipControl.modeling.permissionTitle")}>
            {i18n.t("aipControl.modeling.permissionDescription")}
          </Callout>
        ) : null}
        {error ? <Callout intent={Intent.DANGER} title={i18n.t("aipControl.modeling.errorTitle")}>{error}</Callout> : null}
        {message ? <Callout intent={Intent.SUCCESS}>{message}</Callout> : null}

        <section className="control-panel-service-metrics" aria-label={i18n.t("aipControl.modeling.metrics")}>
          <div><strong>{aipEnabled ? i18n.t("aipControl.enabled") : i18n.t("aipControl.disabled")}</strong><span>{i18n.t("aipControl.modeling.aipStatus")}</span></div>
          <div><strong>{chatModels.length}</strong><span>{i18n.t("aipControl.modeling.chatModels")}</span></div>
          <div><strong>{embeddingModels.length}</strong><span>{i18n.t("aipControl.modeling.embeddingModels")}</span></div>
          <div><strong>{capabilities.length}</strong><span>{i18n.t("aipControl.modeling.businessCapabilities")}</span></div>
        </section>

        <section className="control-panel-home-panel">
          <header>
            <div>
              <h2>{i18n.t("aipControl.modeling.readiness")}</h2>
              <p>{i18n.t("aipControl.modeling.readinessDescription")}</p>
            </div>
            <span>{generatedAt ? compactDateTimeLabel(generatedAt) : i18n.t("common.notAvailable")}</span>
          </header>
          <div className="aip-control-modeling-readiness-grid">
            <ModelingReadinessCard icon="chat" label={i18n.t("aipControl.modeling.defaultChatModel")} value={defaultChatModelName} intent={chatModels.length ? Intent.SUCCESS : Intent.WARNING} />
            <ModelingReadinessCard icon="vector" label={i18n.t("aipControl.modeling.defaultEmbeddingModel")} value={defaultEmbeddingModelName} intent={embeddingModels.length ? Intent.SUCCESS : Intent.WARNING} />
            <ModelingReadinessCard icon="projects" label={i18n.t("aipControl.modeling.readyCapabilities")} value={`${readyCapabilities.length}/${capabilities.length}`} intent={attentionCapabilities.length ? Intent.WARNING : Intent.SUCCESS} />
            <ModelingReadinessCard icon="issue" label={i18n.t("aipControl.modeling.gaps")} value={capabilities.reduce((total, capability) => total + capability.gaps.length, 0)} intent={capabilities.some((capability) => capability.gaps.length) ? Intent.WARNING : Intent.SUCCESS} />
            <ModelingReadinessCard icon="disable" label={i18n.t("aipControl.modeling.blocked")} value={blockedCapabilities.length} intent={blockedCapabilities.length ? Intent.DANGER : Intent.SUCCESS} />
            <ModelingReadinessCard icon="time" label={i18n.t("aipControl.modeling.nextActions")} value={capabilities.reduce((total, capability) => total + capability.nextActions.length, 0)} intent={capabilities.some((capability) => capability.nextActions.length) ? Intent.WARNING : Intent.SUCCESS} />
          </div>
        </section>

        <Card className="aip-control-modeling-toolbar">
          <FormGroup label={i18n.t("common.search")} labelFor="control-panel-modeling-search">
            <InputGroup
              id="control-panel-modeling-search"
              leftIcon="search"
              placeholder={i18n.t("aipControl.modeling.searchPlaceholder")}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </FormGroup>
          <FormGroup label={i18n.t("aipControl.modeling.filterLabel")} labelFor="control-panel-modeling-filter">
            <HTMLSelect id="control-panel-modeling-filter" fill value={filter} onChange={(event) => setFilter(event.currentTarget.value as ModelingFilter)}>
              {filterOptions.map((option) => (
                <option key={option.id} value={option.id}>{option.label} ({option.count})</option>
              ))}
            </HTMLSelect>
          </FormGroup>
          <Button icon="download" disabled={!visibleRows.length} onClick={downloadModelingObjectiveCsv}>
            {i18n.t("aipControl.modeling.download")}
          </Button>
        </Card>

        <section className="control-panel-home-panel">
          <header>
            <h2>{i18n.t("aipControl.modeling.objectiveQueue")}</h2>
            <span>{i18n.t("aipControl.modeling.visibleCount", { count: visibleRows.length })}</span>
          </header>
          {loading ? (
            <div className="aip-control-modeling-loading"><Spinner size={24} />{i18n.t("common.loading")}</div>
          ) : visibleRows.length ? (
            <div className="aip-control-modeling-list">
              {visibleRows.map((row) => {
                const hasPendingApproval = pendingApprovalsByRowId.has(row.id);
                const canRequestApproval = row.state !== "ready";
                return (
                  <Card className="aip-control-modeling-row" key={row.id}>
                  <span className="control-panel-task-card-icon"><Icon icon={row.icon} /></span>
                  <span>
                    <strong>{row.title}</strong>
                    <em>{row.description}</em>
                    <small>{row.kind} / {row.status}</small>
                  </span>
                  <Tag minimal intent={modelingStateIntent(row.state)}>{modelingStateLabel(row.state, i18n)}</Tag>
                  <div className="aip-control-modeling-tags">
                    {row.details.slice(0, 4).map((detail) => <Tag key={detail} minimal>{detail}</Tag>)}
                    {row.tags.slice(0, 4).map((tag) => <Tag key={tag} minimal intent={Intent.PRIMARY}>{tag}</Tag>)}
                  </div>
                  {canRequestApproval ? (
                    <Button
                      className="aip-control-modeling-row-action"
                      icon={hasPendingApproval ? "time" : "endorsed"}
                      minimal={hasPendingApproval}
                      disabled={hasPendingApproval || !canRead}
                      loading={creatingApprovalRowId === row.id}
                      onClick={() => void requestModelingApproval(row)}
                    >
                      {hasPendingApproval ? i18n.t("aipControl.modeling.approvalPending") : i18n.t("aipControl.modeling.requestApproval")}
                    </Button>
                  ) : null}
                  </Card>
                );
              })}
            </div>
          ) : (
            <NonIdealState icon="learning" title={i18n.t("aipControl.modeling.empty")} description={i18n.t("aipControl.modeling.emptyDescription")} />
          )}
        </section>
      </div>
    </>
  );
}

function modelObjectiveRow(model: AipRegisteredModel, i18n: ReturnType<typeof useI18n>): ModelingRow {
  const state: ModelingRowState = model.status === "disabled" ? "blocked" : model.status === "enabled" ? "ready" : "attention";
  return {
    id: `model-${model.id}`,
    description: `${model.provider} / ${model.model}`,
    details: [model.apiBase ?? "", model.apiPath ?? "", ...(model.credentialRefs ?? []).map((credential) => credential.label ?? credential.ref), model.notes ?? ""].filter(Boolean),
    icon: model.kind === "embedding" ? "vector" : "chat",
    kind: "model",
    searchText: `${model.id} ${model.displayName} ${model.provider} ${model.model} ${model.kind} ${model.status} ${model.apiBase ?? ""} ${model.apiPath ?? ""} ${model.notes ?? ""}`,
    state,
    status: model.status,
    tags: [model.kind, model.provider],
    title: model.displayName || i18n.t("aipControl.modeling.model")
  };
}

function capabilityObjectiveRow(capability: RuntimeBusinessCapability, locale: string, i18n: ReturnType<typeof useI18n>): ModelingRow {
  const title = localizedText(capability.title, locale) ?? capability.id;
  const description = localizedText(capability.summary, locale) ?? capability.id;
  const state: ModelingRowState = capability.status === "blocked"
    ? "blocked"
    : capability.status === "ready" && !capability.gaps.length ? "ready" : "attention";
  return {
    id: `capability-${capability.id}`,
    description,
    details: [...capability.gaps, ...capability.nextActions, ...capability.scenarios],
    icon: "learning",
    kind: "capability",
    searchText: `${capability.id} ${title} ${description} ${capability.domain} ${capability.status} ${capability.demoFit} ${capability.objectTypes.join(" ")} ${capability.tools.join(" ")} ${capability.actionTypes.join(" ")} ${capability.gaps.join(" ")}`,
    state,
    status: capability.status,
    tags: [capability.domain, capability.demoFit, ...capability.frontendSections.slice(0, 2)],
    title: title || i18n.t("aipControl.modeling.capability")
  };
}

function ModelingReadinessCard({
  icon,
  intent,
  label,
  value
}: {
  icon: IconName;
  intent: Intent;
  label: string;
  value: number | string;
}) {
  return (
    <Card className={`aip-control-modeling-readiness-card is-${intent}`}>
      <Icon icon={icon} />
      <span>{label}</span>
      <strong>{value}</strong>
    </Card>
  );
}

function modelingStateIntent(state: ModelingRowState): Intent {
  if (state === "blocked") return Intent.DANGER;
  if (state === "attention") return Intent.WARNING;
  return Intent.SUCCESS;
}

function modelingStateLabel(state: ModelingRowState, i18n: ReturnType<typeof useI18n>): string {
  if (state === "blocked") return i18n.t("aipControl.modeling.state.blocked");
  if (state === "attention") return i18n.t("aipControl.modeling.state.attention");
  return i18n.t("aipControl.modeling.state.ready");
}

function modelingStateRank(state: ModelingRowState): number {
  if (state === "blocked") return 0;
  if (state === "attention") return 1;
  return 2;
}

function buildModelingObjectiveCsv(rows: ModelingRow[]): string {
  const header = ["id", "title", "kind", "state", "status", "description", "details", "tags"];
  const lines = rows.map((row) => [
    row.id,
    row.title,
    row.kind,
    row.state,
    row.status,
    row.description,
    row.details.join("; "),
    row.tags.join("; ")
  ].map(csvCell).join(","));
  return [header.join(","), ...lines].join("\n");
}

function dateSlug(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return `"${text.replace(/"/g, '""')}"`;
}
