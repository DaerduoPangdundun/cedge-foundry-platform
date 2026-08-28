import { Button, Callout, Card, FormGroup, HTMLSelect, Icon, InputGroup, Intent, NonIdealState, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { apiGet, apiPost } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";
import type { MessageKey } from "../../../i18n/locales/en-US";
import type { ControlPanelSettingsResponse, PlatformAuthSessionResponse } from "../../../shared/types";
import { PLATFORM_ADMIN_PERMISSION, sessionHasPlatformPermission } from "../shared/access";
import { compactDateTimeLabel, serviceAccountErrorMessage } from "../shared/utils";
import {
  buildDatasetKernelRepairSummary,
  DATASET_KERNEL_REPAIR_RECEIPT_LIMIT,
  datasetKernelRepairInventoryPath,
  DEFAULT_DATASET_KERNEL_REPAIR_NAMESPACE,
  type DatasetKernelPersistenceResponse,
  type DatasetKernelRepairLifecycleAction,
  type DatasetKernelRepairReviewRow,
  type DatasetKernelRepairSummary,
  normalizeDatasetKernelRepairNamespace
} from "./PersistencePanelModel";

type PersistenceTable = "records" | "events" | "resources" | "files" | "schemaBaseline";

type PersistenceStatus = {
  backend?: string;
  database?: string;
  enabled?: boolean;
  error?: string;
  host?: string;
  state?: string;
  user?: string;
};

type PersistenceUsageRow = {
  area?: string;
  bytes?: number;
  events?: number;
  eventType?: string;
  files?: number;
  latestCreatedAt?: string;
  latestUpdatedAt?: string;
  namespace?: string;
  projectId?: string;
  recordType?: string;
  records?: number;
  resourceType?: string;
  resources?: number;
  status?: string;
};

type PersistenceScaleEvidenceStatus = {
  findings?: Array<{
    code?: string;
    severity?: "attention" | "critical" | string;
  }>;
  latest?: {
    archiveProbeExportedRows?: number;
    archiveProbeFamilies?: number;
    archiveProbeResidualRows?: number;
    benchmarkAttentionSnapshots?: number;
    benchmarkCriticalSnapshots?: number;
    benchmarkOkSnapshots?: number;
    queryPlanAttentionSnapshots?: number;
    queryPlanCriticalSnapshots?: number;
    queryPlanOkSnapshots?: number;
    completedAt?: string;
  };
  latestSnapshot?: {
    checkedAt?: string;
    status?: string;
    ageMs?: number;
    plannedChecks?: number;
    attentionChecks?: number;
    criticalChecks?: number;
    productionReviewStatus?: string;
    productionReviewCheckedQueries?: number;
    productionReviewAttentionQueries?: number;
    partitionMaintenanceStatus?: string;
    partitionParentRebuildFamilies?: number;
    partitionDeferredParentRebuildFamilies?: number;
  };
  outputDir?: string;
  requiredCompletedActualEvidenceContractStatus?: string;
  requiredCompletedFreshnessStatus?: "fresh" | "stale" | "missing" | string;
  requiredCompletedProfileContractStatus?: string;
  requiredCompletedRunProfile?: string;
  requiredCompletedRunStatus?: string;
  requiredProfile?: string;
  status?: "ok" | "attention" | "critical" | "missing" | string;
};

type PersistenceSummary = {
  advisoryLocks?: {
    scope?: "process";
    active?: number;
    waiting?: number;
    acquired?: number;
    timedOut?: number;
    failed?: number;
    rejected?: number;
    queueCapacity?: number;
    connectionSlotsActive?: number;
    connectionSlotsWaiting?: number;
    connectionSlotCapacity?: number;
    reservedPoolConnections?: number;
    averageWaitMs?: number;
    maxWaitMs?: number;
  };
  connectionPool?: {
    scope?: "process";
    max?: number;
    total?: number;
    idle?: number;
    waiting?: number;
    connectionTimeoutMs?: number;
    configurationSource?: "default" | "environment" | "mixed";
  };
  generatedAt?: string;
  ok?: boolean;
  projectResourceFiles?: PersistenceUsageRow[];
  projectResources?: PersistenceUsageRow[];
  records?: PersistenceUsageRow[];
  scaleEvidence?: PersistenceScaleEvidenceStatus;
  schemaBaseline?: string[];
  schemaBaselineLifecycle?: {
    status?: "ready" | "drift";
    activeModules?: number;
    retiredModules?: number;
    retiredInDatabase?: number;
    unregisteredModules?: number;
    driftedModules?: number;
    modules?: Array<{
      version?: string;
      filename?: string;
      lifecycle?: "active" | "retired" | "unregistered";
      health?: "ready" | "drift";
      databaseStatus?: string;
      completedAt?: string;
    }>;
  };
  events?: PersistenceUsageRow[];
  status?: PersistenceStatus;
  totals?: {
    events?: number;
    logicDrafts?: number;
    ontologyDefinitions?: number;
    projectResourceFileBytes?: number;
    projectResourceFiles?: number;
    projectResources?: number;
    records?: number;
    schemaBaselineModules?: number;
    values?: number;
  };
};

type PersistenceSettings = {
  health?: { ok?: boolean; status?: PersistenceStatus };
  persistence?: PersistenceStatus;
  status?: string;
  summary?: PersistenceSummary;
  surface?: string;
};

type MaterializationFailureReviewStatus = "open" | "claimed" | "resolved";
type MaterializationFailureReviewAction = "claim" | "resolve" | "reopen";
type MaterializationFailureResolution = "configuration_fixed" | "not_actionable" | "retry_scheduled" | "superseded" | "other";

type MaterializationFailureReviewState = {
  jobId?: string;
  status?: MaterializationFailureReviewStatus;
  actor?: string;
  updatedAt?: string;
  resolution?: MaterializationFailureResolution;
  reason?: string;
};

type MaterializationFailureJob = {
  jobId: string;
  materializationId?: string;
  kind?: string;
  status?: string;
  updatedAt?: string;
  diagnostics?: string[];
  target?: {
    projectId?: string;
    projectionId?: string;
    kind?: string;
  };
};

type MaterializationFailureResponse = {
  generatedAt?: string;
  namespace?: string;
  jobs?: MaterializationFailureJob[];
  failureReviews?: {
    totalFailed?: number;
    open?: number;
    claimed?: number;
    resolved?: number;
    states?: MaterializationFailureReviewState[];
  };
};

const DEFAULT_MATERIALIZATION_NAMESPACE = "foundry";

function formatByteCount(value: number | undefined): string {
  if (!Number.isFinite(value) || !value || value <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let amount = value;
  let unitIndex = 0;
  while (amount >= 1024 && unitIndex < units.length - 1) {
    amount /= 1024;
    unitIndex += 1;
  }
  const digits = amount >= 10 || unitIndex === 0 ? 0 : 1;
  return `${amount.toFixed(digits)} ${units[unitIndex]}`;
}

function statusIntent(state: string | undefined, ok: boolean | undefined): Intent {
  if (ok === true || state === "ready") return Intent.SUCCESS;
  if (state === "error" || ok === false) return Intent.DANGER;
  return Intent.WARNING;
}

function rowTime(row: PersistenceUsageRow): string | undefined {
  return row.latestUpdatedAt ?? row.latestCreatedAt;
}

export function ControlPanelPersistence({ authSession }: { authSession: PlatformAuthSessionResponse | null }) {
  const i18n = useI18n();
  const canRead = sessionHasPlatformPermission(authSession, PLATFORM_ADMIN_PERMISSION);
  const [settings, setSettings] = useState<PersistenceSettings | null>(null);
  const [table, setTable] = useState<PersistenceTable>("records");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [repairNamespace, setRepairNamespace] = useState(DEFAULT_DATASET_KERNEL_REPAIR_NAMESPACE);
  const [repairSummary, setRepairSummary] = useState<DatasetKernelRepairSummary | null>(null);
  const [repairActionReviewId, setRepairActionReviewId] = useState<string | null>(null);
  const [externalActionReviewId, setExternalActionReviewId] = useState<string | null>(null);
  const [dispatchingRepairs, setDispatchingRepairs] = useState(false);
  const [materializationFailures, setMaterializationFailures] = useState<MaterializationFailureResponse | null>(null);
  const [materializationFailureActionJobId, setMaterializationFailureActionJobId] = useState<string | null>(null);
  const [materializationFailureResolution, setMaterializationFailureResolution] = useState<MaterializationFailureResolution>("not_actionable");
  const [error, setError] = useState<string | null>(null);

  const summary = settings?.summary;
  const persistence = settings?.persistence ?? settings?.health?.status ?? summary?.status;
  const healthOk = settings?.health?.ok ?? summary?.ok;
  const totals = summary?.totals ?? {};
  const scaleEvidence = summary?.scaleEvidence;
  const advisoryLocks = summary?.advisoryLocks;
  const connectionPool = summary?.connectionPool;
  const schemaLifecycle = summary?.schemaBaselineLifecycle;
  const materializationReviewByJobId = useMemo(() => new Map(
    (materializationFailures?.failureReviews?.states ?? [])
      .filter((state): state is MaterializationFailureReviewState & { jobId: string } => Boolean(state.jobId))
      .map((state) => [state.jobId, state])
  ), [materializationFailures]);
  const tableRows = useMemo<PersistenceUsageRow[]>(() => {
    if (table === "records") return summary?.records ?? [];
    if (table === "events") return summary?.events ?? [];
    if (table === "resources") return summary?.projectResources ?? [];
    if (table === "files") return summary?.projectResourceFiles ?? [];
    if (summary?.schemaBaselineLifecycle?.modules?.length) {
      return summary.schemaBaselineLifecycle.modules.map((module): PersistenceUsageRow => ({
        recordType: module.version,
        namespace: module.filename,
        area: module.lifecycle,
        status: `${module.health ?? "drift"} / ${module.databaseStatus ?? "unknown"}`,
        ...(module.completedAt ? { latestUpdatedAt: module.completedAt } : {})
      }));
    }
    return (summary?.schemaBaseline ?? []).map((module): PersistenceUsageRow => ({ namespace: module, status: "schema-baseline" }));
  }, [summary, table]);
  const filteredRows = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) return tableRows;
    return tableRows.filter((row) => JSON.stringify(row).toLowerCase().includes(normalizedQuery));
  }, [query, tableRows]);

  async function loadPersistence() {
    if (!canRead) return;
    setLoading(true);
    setError(null);
    try {
      const [response, datasetKernelResponse, materializationFailureResponse] = await Promise.all([
        apiGet<ControlPanelSettingsResponse<PersistenceSettings>>(
          "/api/control-panel/modules/persistence/settings"
        ),
        apiGet<DatasetKernelPersistenceResponse>(
          datasetKernelRepairInventoryPath(repairNamespace)
        ),
        apiGet<MaterializationFailureResponse>(
          `/api/runtime/persistence/materializations?namespace=${encodeURIComponent(DEFAULT_MATERIALIZATION_NAMESPACE)}&status=failed&limit=50`
        )
      ]);
      setSettings(response.settings);
      setRepairSummary(buildDatasetKernelRepairSummary(datasetKernelResponse));
      setMaterializationFailures(materializationFailureResponse);
    } catch (loadError) {
      setError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.persistence.loadFailed")));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadPersistence();
  }, [canRead]);

  function exportPersistenceCsv() {
    const blob = new Blob([buildPersistenceUsageCsv(filteredRows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `control-panel-persistence-${table}-${dateSlug(new Date())}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  async function submitRepairLifecycle(row: DatasetKernelRepairReviewRow, action: DatasetKernelRepairLifecycleAction) {
    if (!repairSummary) return;
    const namespace = normalizeDatasetKernelRepairNamespace(repairSummary.namespace);
    setRepairActionReviewId(row.reviewId);
    setError(null);
    try {
      const response = await apiPost<DatasetKernelPersistenceResponse>(
        "/api/runtime/persistence/dataset-kernel/repairs/reviews/lifecycle",
        {
          namespace,
          reviewId: row.reviewId,
          action,
          reason: "control-panel persistence operator action",
          repairReceiptLimit: DATASET_KERNEL_REPAIR_RECEIPT_LIMIT
        }
      );
      setRepairSummary(buildDatasetKernelRepairSummary({
        generatedAt: response.generatedAt,
        namespace,
        repairDispatchPlan: repairDispatchPlanFromSummary(repairSummary),
        repairReceiptInventory: response.repairReceiptInventory
      }));
    } catch (actionError) {
      setError(serviceAccountErrorMessage(actionError, i18n.t("aipControl.persistence.repairActionFailed")));
    } finally {
      setRepairActionReviewId(null);
    }
  }

  async function dispatchDatasetKernelRepairs() {
    if (!repairSummary) return;
    const namespace = normalizeDatasetKernelRepairNamespace(repairSummary.namespace);
    setDispatchingRepairs(true);
    setError(null);
    try {
      const response = await apiPost<DatasetKernelPersistenceResponse>(
        "/api/runtime/persistence/dataset-kernel/repairs/dispatch",
        {
          namespace,
          primitiveLimit: 100,
          activeViewLimit: 20,
          publishLimit: 20,
          repairReceiptLimit: DATASET_KERNEL_REPAIR_RECEIPT_LIMIT
        }
      );
      setRepairSummary(buildDatasetKernelRepairSummary(response));
    } catch (dispatchError) {
      setError(serviceAccountErrorMessage(dispatchError, i18n.t("aipControl.persistence.repairDispatchFailed")));
    } finally {
      setDispatchingRepairs(false);
    }
  }

  async function submitExternalRepairReference(row: DatasetKernelRepairReviewRow) {
    if (!repairSummary) return;
    const namespace = normalizeDatasetKernelRepairNamespace(repairSummary.namespace);
    setExternalActionReviewId(row.reviewId);
    setError(null);
    try {
      const response = await apiPost<DatasetKernelPersistenceResponse>(
        "/api/runtime/persistence/dataset-kernel/repairs/reviews/external-reference",
        {
          namespace,
          reviewId: row.reviewId,
          externalSystem: row.provider ?? "storage",
          externalReferenceKind: row.reviewLane ?? "manual_review",
          externalReferenceId: row.reviewSubject ?? row.reviewId,
          externalStatus: "pending",
          evidence: [`control-panel external owner handoff: ${row.recommendedReviewAction ?? row.reviewId}`],
          repairReceiptLimit: DATASET_KERNEL_REPAIR_RECEIPT_LIMIT
        }
      );
      setRepairSummary(buildDatasetKernelRepairSummary({
        generatedAt: response.generatedAt,
        namespace,
        repairDispatchPlan: repairDispatchPlanFromSummary(repairSummary),
        repairReceiptInventory: response.repairReceiptInventory
      }));
    } catch (externalError) {
      setError(serviceAccountErrorMessage(externalError, i18n.t("aipControl.persistence.externalReferenceFailed")));
    } finally {
      setExternalActionReviewId(null);
    }
  }

  async function submitMaterializationFailureReview(
    job: MaterializationFailureJob,
    action: MaterializationFailureReviewAction
  ) {
    setMaterializationFailureActionJobId(job.jobId);
    setError(null);
    try {
      await apiPost(
        "/api/runtime/persistence/materializations/failures/reviews/lifecycle",
        {
          namespace: materializationFailures?.namespace ?? DEFAULT_MATERIALIZATION_NAMESPACE,
          jobId: job.jobId,
          action,
          ...(action === "resolve" ? { resolution: materializationFailureResolution } : {}),
          reason: job.diagnostics?.at(-1) ?? "control-panel materialization failure review"
        }
      );
      setMaterializationFailures(await apiGet<MaterializationFailureResponse>(
        `/api/runtime/persistence/materializations?namespace=${encodeURIComponent(materializationFailures?.namespace ?? DEFAULT_MATERIALIZATION_NAMESPACE)}&status=failed&limit=50`
      ));
    } catch (actionError) {
      setError(serviceAccountErrorMessage(actionError, i18n.t("aipControl.persistence.materializationReviewActionFailed")));
    } finally {
      setMaterializationFailureActionJobId(null);
    }
  }

  return (
    <>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("aipControl.persistence.title")}</h1>
            <p>{i18n.t("aipControl.persistence.subtitle")}</p>
          </div>
          <Button icon="refresh" loading={loading} disabled={!canRead} onClick={() => void loadPersistence()}>
            {i18n.t("common.refresh")}
          </Button>
        </div>
      </header>
      <div className="control-panel-home-body">
        {!canRead ? (
          <Callout intent={Intent.WARNING} title={i18n.t("aipControl.persistence.permissionTitle")}>
            {i18n.t("aipControl.persistence.permissionDescription")}
          </Callout>
        ) : null}
        {error ? <Callout intent={Intent.DANGER} title={i18n.t("aipControl.persistence.errorTitle")}>{error}</Callout> : null}

        <section className="control-panel-service-metrics" aria-label={i18n.t("aipControl.persistence.metrics")}>
          <div><strong>{totals.records ?? 0}</strong><span>{i18n.t("aipControl.persistence.records")}</span></div>
          <div><strong>{totals.events ?? 0}</strong><span>{i18n.t("aipControl.persistence.events")}</span></div>
          <div><strong>{totals.projectResources ?? 0}</strong><span>{i18n.t("aipControl.persistence.projectResources")}</span></div>
          <div><strong>{formatByteCount(totals.projectResourceFileBytes)}</strong><span>{i18n.t("aipControl.persistence.fileBytes")}</span></div>
        </section>

        <section className="control-panel-home-panel">
          <header>
            <div>
              <h2>{i18n.t("aipControl.persistence.materializationFailureReviews")}</h2>
              <span>{materializationFailures?.generatedAt ? compactDateTimeLabel(materializationFailures.generatedAt) : i18n.t("common.notAvailable")}</span>
            </div>
            <FormGroup label={i18n.t("aipControl.persistence.materializationReviewResolution")} labelFor="control-panel-materialization-resolution">
              <HTMLSelect
                id="control-panel-materialization-resolution"
                value={materializationFailureResolution}
                onChange={(event) => setMaterializationFailureResolution(event.currentTarget.value as MaterializationFailureResolution)}
              >
                <option value="configuration_fixed">{i18n.t("aipControl.persistence.materializationResolution.configurationFixed")}</option>
                <option value="not_actionable">{i18n.t("aipControl.persistence.materializationResolution.notActionable")}</option>
                <option value="retry_scheduled">{i18n.t("aipControl.persistence.materializationResolution.retryScheduled")}</option>
                <option value="superseded">{i18n.t("aipControl.persistence.materializationResolution.superseded")}</option>
                <option value="other">{i18n.t("aipControl.persistence.materializationResolution.other")}</option>
              </HTMLSelect>
            </FormGroup>
          </header>
          {loading ? (
            <div className="aip-control-persistence-loading"><Spinner size={24} />{i18n.t("common.loading")}</div>
          ) : materializationFailures ? (
            <>
              <div className="aip-control-persistence-repair-summary">
                <PersistenceHealthCard label={i18n.t("aipControl.persistence.materializationFailedTotal")} value={String(materializationFailures.failureReviews?.totalFailed ?? 0)} intent={(materializationFailures.failureReviews?.totalFailed ?? 0) ? Intent.WARNING : Intent.SUCCESS} />
                <PersistenceHealthCard label={i18n.t("aipControl.persistence.materializationReviewOpen")} value={String(materializationFailures.failureReviews?.open ?? 0)} intent={(materializationFailures.failureReviews?.open ?? 0) ? Intent.WARNING : Intent.SUCCESS} />
                <PersistenceHealthCard label={i18n.t("aipControl.persistence.materializationReviewClaimed")} value={String(materializationFailures.failureReviews?.claimed ?? 0)} intent={(materializationFailures.failureReviews?.claimed ?? 0) ? Intent.PRIMARY : Intent.NONE} />
                <PersistenceHealthCard label={i18n.t("aipControl.persistence.materializationReviewResolved")} value={String(materializationFailures.failureReviews?.resolved ?? 0)} intent={Intent.SUCCESS} />
              </div>
              {materializationFailures.jobs?.length ? (
                <div className="aip-control-persistence-repair-list">
                  {materializationFailures.jobs.map((job) => {
                    const review = materializationReviewByJobId.get(job.jobId);
                    const reviewStatus = review?.status ?? "open";
                    return (
                      <Card className="aip-control-persistence-repair-row" key={job.jobId}>
                        <span className="control-panel-task-card-icon"><Icon icon="error" /></span>
                        <span>
                          <strong>{job.materializationId ?? job.jobId}</strong>
                          <em>{[job.kind, job.target?.kind, job.target?.projectId, job.target?.projectionId].filter(Boolean).join(" / ")}</em>
                          <small>{job.diagnostics?.at(-1) ?? job.jobId}</small>
                        </span>
                        <Tag minimal intent={reviewStatus === "resolved" ? Intent.SUCCESS : reviewStatus === "claimed" ? Intent.PRIMARY : Intent.WARNING}>
                          {i18n.t(`aipControl.persistence.materializationReviewStatus.${reviewStatus}` as MessageKey)}
                        </Tag>
                        <span className="aip-control-persistence-repair-actions">
                          <Button
                            small
                            icon="hand"
                            disabled={reviewStatus !== "open" || Boolean(materializationFailureActionJobId)}
                            loading={materializationFailureActionJobId === job.jobId && reviewStatus === "open"}
                            onClick={() => void submitMaterializationFailureReview(job, "claim")}
                          >
                            {i18n.t("aipControl.persistence.materializationReviewClaim")}
                          </Button>
                          <Button
                            small
                            icon="tick-circle"
                            intent={Intent.SUCCESS}
                            disabled={reviewStatus !== "claimed" || Boolean(materializationFailureActionJobId)}
                            loading={materializationFailureActionJobId === job.jobId && reviewStatus === "claimed"}
                            onClick={() => void submitMaterializationFailureReview(job, "resolve")}
                          >
                            {i18n.t("aipControl.persistence.materializationReviewResolve")}
                          </Button>
                          <Button
                            small
                            icon="undo"
                            disabled={reviewStatus !== "resolved" || Boolean(materializationFailureActionJobId)}
                            loading={materializationFailureActionJobId === job.jobId && reviewStatus === "resolved"}
                            onClick={() => void submitMaterializationFailureReview(job, "reopen")}
                          >
                            {i18n.t("aipControl.persistence.materializationReviewReopen")}
                          </Button>
                        </span>
                      </Card>
                    );
                  })}
                </div>
              ) : (
                <NonIdealState icon="endorsed" title={i18n.t("aipControl.persistence.noMaterializationFailures")} description={i18n.t("aipControl.persistence.noMaterializationFailuresDescription")} />
              )}
            </>
          ) : (
            <NonIdealState icon="database" title={i18n.t("aipControl.persistence.noMaterializationFailureInventory")} description={i18n.t("aipControl.persistence.noMaterializationFailureInventoryDescription")} />
          )}
        </section>

        <section className="control-panel-home-panel">
          <header>
            <h2>{i18n.t("aipControl.persistence.health")}</h2>
            <span>{summary?.generatedAt ? compactDateTimeLabel(summary.generatedAt) : i18n.t("common.notAvailable")}</span>
          </header>
          {loading ? (
            <div className="aip-control-persistence-loading"><Spinner size={24} />{i18n.t("common.loading")}</div>
          ) : settings ? (
            <div className="aip-control-persistence-health-grid">
              <PersistenceHealthCard label={i18n.t("aipControl.persistence.state")} value={persistence?.state ?? i18n.t("common.notAvailable")} intent={statusIntent(persistence?.state, healthOk)} />
              <PersistenceHealthCard label={i18n.t("aipControl.persistence.backend")} value={persistence?.backend ?? i18n.t("common.notAvailable")} />
              <PersistenceHealthCard label={i18n.t("aipControl.persistence.database")} value={persistence?.database ?? i18n.t("common.notAvailable")} />
              <PersistenceHealthCard label={i18n.t("aipControl.persistence.host")} value={persistence?.host ?? i18n.t("common.notAvailable")} />
              <PersistenceHealthCard label={i18n.t("aipControl.persistence.user")} value={persistence?.user ?? i18n.t("common.notAvailable")} />
              <PersistenceHealthCard
                label={i18n.t("aipControl.persistence.schemaBaseline")}
                value={schemaLifecycle
                  ? `${schemaLifecycle.activeModules ?? 0} / ${schemaLifecycle.retiredModules ?? 0}`
                  : String(totals.schemaBaselineModules ?? 0)}
                intent={schemaLifecycle?.status === "drift" ? Intent.DANGER : Intent.SUCCESS}
              />
              <PersistenceHealthCard
                label={i18n.t("aipControl.persistence.activeLocks")}
                value={`${advisoryLocks?.active ?? 0} / ${advisoryLocks?.waiting ?? 0}`}
                intent={(advisoryLocks?.waiting ?? 0) > 0 ? Intent.WARNING : Intent.SUCCESS}
              />
              <PersistenceHealthCard
                label={i18n.t("aipControl.persistence.lockOutcomes")}
                value={`${advisoryLocks?.acquired ?? 0} / ${advisoryLocks?.timedOut ?? 0} / ${advisoryLocks?.rejected ?? 0} / ${advisoryLocks?.failed ?? 0}`}
                intent={(advisoryLocks?.failed ?? 0) > 0 ? Intent.DANGER : ((advisoryLocks?.timedOut ?? 0) + (advisoryLocks?.rejected ?? 0)) > 0 ? Intent.WARNING : Intent.SUCCESS}
              />
              <PersistenceHealthCard
                label={i18n.t("aipControl.persistence.lockQueueCapacity")}
                value={String(advisoryLocks?.queueCapacity ?? 0)}
              />
              <PersistenceHealthCard
                label={i18n.t("aipControl.persistence.lockConnectionSlots")}
                value={`${advisoryLocks?.connectionSlotsActive ?? 0} / ${advisoryLocks?.connectionSlotsWaiting ?? 0} / ${advisoryLocks?.connectionSlotCapacity ?? 0} / ${advisoryLocks?.reservedPoolConnections ?? 0}`}
                intent={(advisoryLocks?.connectionSlotsWaiting ?? 0) > 0 ? Intent.WARNING : Intent.SUCCESS}
              />
              <PersistenceHealthCard
                label={i18n.t("aipControl.persistence.connectionPool")}
                value={`${connectionPool?.total ?? 0} / ${connectionPool?.idle ?? 0} / ${connectionPool?.waiting ?? 0} / ${connectionPool?.max ?? 0}`}
                intent={(connectionPool?.waiting ?? 0) > 0 ? Intent.WARNING : Intent.SUCCESS}
              />
              <PersistenceHealthCard
                label={i18n.t("aipControl.persistence.connectionPoolConfig")}
                value={`${connectionPool?.configurationSource ?? "default"} / ${connectionPool?.connectionTimeoutMs ?? 0} ms`}
              />
              <PersistenceHealthCard
                label={i18n.t("aipControl.persistence.lockWait")}
                value={`${advisoryLocks?.averageWaitMs ?? 0} / ${advisoryLocks?.maxWaitMs ?? 0} ms`}
                intent={(advisoryLocks?.maxWaitMs ?? 0) >= 3_000 ? Intent.WARNING : Intent.NONE}
              />
              <PersistenceHealthCard
                label={i18n.t("aipControl.persistence.scaleEvidence")}
                value={scaleEvidence?.status ?? i18n.t("common.notAvailable")}
                intent={scaleEvidenceIntent(scaleEvidence?.status)}
              />
              <PersistenceHealthCard
                label={i18n.t("aipControl.persistence.scaleSnapshot")}
                value={scaleSnapshotLabel(scaleEvidence, i18n.t("common.notAvailable"))}
                intent={scaleEvidenceIntent(scaleEvidence?.latestSnapshot?.status)}
              />
              <PersistenceHealthCard
                label={i18n.t("aipControl.persistence.evidenceFreshness")}
                value={scaleEvidence?.requiredCompletedFreshnessStatus ?? i18n.t("common.notAvailable")}
                intent={freshnessIntent(scaleEvidence?.requiredCompletedFreshnessStatus)}
              />
              <PersistenceHealthCard
                label={i18n.t("aipControl.persistence.evidenceProfile")}
                value={scaleEvidenceProfileLabel(scaleEvidence, i18n.t("common.notAvailable"))}
                intent={scaleEvidenceIntent(scaleEvidence?.requiredCompletedProfileContractStatus)}
              />
              <PersistenceHealthCard
                label={i18n.t("aipControl.persistence.queryPlanWindows")}
                value={windowEvidenceLabel(
                  scaleEvidence?.latest?.queryPlanOkSnapshots,
                  scaleEvidence?.latest?.queryPlanAttentionSnapshots,
                  scaleEvidence?.latest?.queryPlanCriticalSnapshots,
                  i18n.t("common.notAvailable")
                )}
                intent={windowEvidenceIntent(
                  scaleEvidence?.latest?.queryPlanAttentionSnapshots,
                  scaleEvidence?.latest?.queryPlanCriticalSnapshots,
                  scaleEvidence?.latest?.queryPlanOkSnapshots
                )}
              />
              <PersistenceHealthCard
                label={i18n.t("aipControl.persistence.benchmarkWindows")}
                value={windowEvidenceLabel(
                  scaleEvidence?.latest?.benchmarkOkSnapshots,
                  scaleEvidence?.latest?.benchmarkAttentionSnapshots,
                  scaleEvidence?.latest?.benchmarkCriticalSnapshots,
                  i18n.t("common.notAvailable")
                )}
                intent={windowEvidenceIntent(
                  scaleEvidence?.latest?.benchmarkAttentionSnapshots,
                  scaleEvidence?.latest?.benchmarkCriticalSnapshots,
                  scaleEvidence?.latest?.benchmarkOkSnapshots
                )}
              />
              <PersistenceHealthCard
                label={i18n.t("aipControl.persistence.archiveProof")}
                value={archiveProofLabel(scaleEvidence, i18n.t("common.notAvailable"))}
                intent={archiveProofIntent(scaleEvidence)}
              />
            </div>
          ) : (
            <NonIdealState icon="database" title={i18n.t("aipControl.persistence.empty")} description={i18n.t("aipControl.persistence.emptyDescription")} />
          )}
          {persistence?.error ? (
            <Callout className="aip-control-persistence-error" intent={Intent.DANGER} title={i18n.t("aipControl.persistence.errorTitle")}>
              {persistence.error}
            </Callout>
          ) : null}
          {scaleEvidence ? (
            <Callout
              className="aip-control-persistence-error"
              intent={scaleEvidenceIntent(scaleEvidence.status)}
              title={i18n.t(scaleEvidence.status === "ok"
                ? "aipControl.persistence.scaleEvidenceReadyTitle"
                : "aipControl.persistence.scaleEvidenceAttentionTitle")}
            >
              {i18n.t("aipControl.persistence.scaleEvidenceStatusSummary", {
                completed: scaleEvidence.latest?.completedAt
                  ? compactDateTimeLabel(scaleEvidence.latest.completedAt)
                  : i18n.t("common.notAvailable"),
                profile: scaleEvidence.requiredCompletedRunProfile ?? i18n.t("common.notAvailable"),
                required: scaleEvidence.requiredProfile ?? i18n.t("common.notAvailable"),
                findings: scaleEvidence.findings?.length ?? 0,
                outputDir: scaleEvidence.outputDir ?? i18n.t("common.notAvailable")
              })}
              {scaleEvidence.findings?.length ? (
                <div className="aip-control-tag-row">
                  {scaleEvidence.findings.map((finding, index) => (
                    <Tag
                      key={`${finding.code ?? "scale-evidence-finding"}-${index}`}
                      intent={finding.severity === "critical" ? Intent.DANGER : Intent.WARNING}
                      minimal
                    >
                      {finding.code ?? finding.severity ?? i18n.t("common.notAvailable")}
                    </Tag>
                  ))}
                </div>
              ) : null}
            </Callout>
          ) : null}
          {schemaLifecycle ? (
            <Callout
              className="aip-control-persistence-error"
              intent={schemaLifecycle.status === "drift" ? Intent.DANGER : Intent.SUCCESS}
              title={i18n.t(schemaLifecycle.status === "drift"
                ? "aipControl.persistence.schemaLifecycleDrift"
                : "aipControl.persistence.schemaLifecycleReady")}
            >
              {i18n.t("aipControl.persistence.schemaLifecycleSummary", {
                active: schemaLifecycle.activeModules ?? 0,
                retired: schemaLifecycle.retiredModules ?? 0,
                retained: schemaLifecycle.retiredInDatabase ?? 0,
                unknown: schemaLifecycle.unregisteredModules ?? 0,
                drifted: schemaLifecycle.driftedModules ?? 0
              })}
            </Callout>
          ) : null}
        </section>

        <Card className="aip-control-persistence-toolbar">
          <FormGroup label={i18n.t("common.search")} labelFor="control-panel-persistence-search">
            <InputGroup
              id="control-panel-persistence-search"
              leftIcon="search"
              placeholder={i18n.t("aipControl.persistence.searchPlaceholder")}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </FormGroup>
          <FormGroup label={i18n.t("aipControl.persistence.table")} labelFor="control-panel-persistence-table">
            <HTMLSelect
              id="control-panel-persistence-table"
              fill
              value={table}
              onChange={(event) => setTable(event.currentTarget.value as PersistenceTable)}
            >
              <option value="records">{i18n.t("aipControl.persistence.records")} ({summary?.records?.length ?? 0})</option>
              <option value="events">{i18n.t("aipControl.persistence.events")} ({summary?.events?.length ?? 0})</option>
              <option value="resources">{i18n.t("aipControl.persistence.projectResources")} ({summary?.projectResources?.length ?? 0})</option>
              <option value="files">{i18n.t("aipControl.persistence.files")} ({summary?.projectResourceFiles?.length ?? 0})</option>
              <option value="schemaBaseline">{i18n.t("aipControl.persistence.schemaBaseline")} ({schemaLifecycle?.modules?.length ?? summary?.schemaBaseline?.length ?? 0})</option>
            </HTMLSelect>
          </FormGroup>
          <Button icon="download" disabled={!filteredRows.length} onClick={exportPersistenceCsv}>
            {i18n.t("aipControl.persistence.download")}
          </Button>
        </Card>

        <section className="control-panel-home-panel">
          <header>
            <div>
              <h2>{i18n.t("aipControl.persistence.repairQueue")}</h2>
              <span>{repairSummary?.generatedAt ? compactDateTimeLabel(repairSummary.generatedAt) : i18n.t("common.notAvailable")}</span>
            </div>
            <div className="aip-control-persistence-repair-header-actions">
              <FormGroup label={i18n.t("aipControl.persistence.repairNamespace")} labelFor="control-panel-persistence-repair-namespace">
                <InputGroup
                  id="control-panel-persistence-repair-namespace"
                  leftIcon="cube"
                  value={repairNamespace}
                  onChange={(event) => setRepairNamespace(event.currentTarget.value)}
                />
              </FormGroup>
              <Button icon="refresh" disabled={loading || !canRead} onClick={() => void loadPersistence()}>
                {i18n.t("common.refresh")}
              </Button>
              <Button
                icon="wrench"
                loading={dispatchingRepairs}
                disabled={!repairSummary || repairSummary.dispatchCount === 0 || Boolean(repairActionReviewId) || Boolean(externalActionReviewId)}
                onClick={() => void dispatchDatasetKernelRepairs()}
              >
                {i18n.t("aipControl.persistence.dispatchRepairs")}
              </Button>
            </div>
          </header>
          {loading ? (
            <div className="aip-control-persistence-loading"><Spinner size={24} />{i18n.t("common.loading")}</div>
          ) : repairSummary ? (
            <>
              <div className="aip-control-persistence-repair-summary">
                <PersistenceHealthCard label={i18n.t("aipControl.persistence.repairRouting")} value={repairSummary.controlAction ?? i18n.t("common.notAvailable")} intent={repairRoutingIntent(repairSummary.routingOwner)} />
                <PersistenceHealthCard label={i18n.t("aipControl.persistence.manualReviews")} value={String(repairSummary.manualReviewCount)} intent={repairSummary.manualReviewCount ? Intent.WARNING : Intent.SUCCESS} />
                <PersistenceHealthCard label={i18n.t("aipControl.persistence.actionableReviews")} value={String(repairSummary.actionableReviewCount)} intent={repairSummary.actionableReviewCount ? Intent.WARNING : Intent.SUCCESS} />
                <PersistenceHealthCard label={i18n.t("aipControl.persistence.claimedReviews")} value={String(repairSummary.claimedReviewCount)} intent={repairSummary.claimedReviewCount ? Intent.PRIMARY : Intent.NONE} />
                <PersistenceHealthCard label={i18n.t("aipControl.persistence.externalReferences")} value={String(repairSummary.externalReferenceCount)} intent={repairSummary.externalReferenceCount ? Intent.PRIMARY : Intent.NONE} />
                <PersistenceHealthCard label={i18n.t("aipControl.persistence.storageOwnedReviews")} value={String(repairSummary.storageOwnedReviewCount)} intent={repairSummary.storageOwnedReviewCount ? Intent.WARNING : Intent.SUCCESS} />
                <PersistenceHealthCard label={i18n.t("aipControl.persistence.repairReceipts")} value={String(repairSummary.repairReceiptCount)} intent={repairSummary.repairReceiptCount ? Intent.PRIMARY : Intent.NONE} />
                <PersistenceHealthCard label={i18n.t("aipControl.persistence.materializationQueued")} value={String(repairSummary.materializationQueuedCount)} intent={repairSummary.materializationQueuedCount ? Intent.WARNING : Intent.SUCCESS} />
                <PersistenceHealthCard label={i18n.t("aipControl.persistence.dispatches")} value={String(repairSummary.dispatchCount)} intent={repairSummary.dispatchCount ? Intent.WARNING : Intent.SUCCESS} />
                <PersistenceHealthCard label={i18n.t("aipControl.persistence.queuedDispatches")} value={String(repairSummary.queuedDispatchCount)} intent={repairSummary.queuedDispatchCount ? Intent.PRIMARY : Intent.NONE} />
                <PersistenceHealthCard label={i18n.t("aipControl.persistence.manualReviewDispatches")} value={String(repairSummary.manualReviewDispatchCount)} intent={repairSummary.manualReviewDispatchCount ? Intent.WARNING : Intent.NONE} />
              </div>
              <RepairCountStrip title={i18n.t("aipControl.persistence.dispatchActions")} counts={repairSummary.dispatchActionCounts} emptyLabel={i18n.t("common.notAvailable")} />
              <RepairCountStrip title={i18n.t("aipControl.persistence.proofSteps")} counts={repairSummary.proofStepCounts} emptyLabel={i18n.t("common.notAvailable")} />
              <RepairCountStrip title={i18n.t("aipControl.persistence.externalStatus")} counts={repairSummary.externalStatusCounts} emptyLabel={i18n.t("common.notAvailable")} />
              {repairSummary.rows.length ? (
                <div className="aip-control-persistence-repair-list">
                  {repairSummary.rows.map((row) => (
                    <Card className="aip-control-persistence-repair-row" key={row.reviewId}>
                      <span className="control-panel-task-card-icon"><Icon icon={repairReviewIcon(row.status)} /></span>
                      <span>
                        <strong>{row.reviewSubject ?? row.reviewId}</strong>
                        <em>{[row.provider, row.reviewLane, row.governedStatus, row.priority].filter(Boolean).join(" / ") || row.reviewId}</em>
                        <small>{row.recommendedReviewAction ?? row.reviewId}</small>
                      </span>
                      <Tag minimal intent={repairReviewIntent(row.status)}>{i18n.t(repairReviewStatusLabelKey(row.status))}</Tag>
                      <span className="aip-control-persistence-repair-actions">
                        <Button
                          small
                          icon="hand"
                          disabled={!row.canClaim || Boolean(repairActionReviewId)}
                          loading={repairActionReviewId === row.reviewId && row.nextAction === "claim"}
                          onClick={() => void submitRepairLifecycle(row, "claim")}
                        >
                          {i18n.t("aipControl.persistence.claimReview")}
                        </Button>
                        <Button
                          small
                          icon="exchange"
                          disabled={!row.canMarkExternal || Boolean(repairActionReviewId) || Boolean(externalActionReviewId)}
                          loading={externalActionReviewId === row.reviewId}
                          onClick={() => void submitExternalRepairReference(row)}
                        >
                          {i18n.t("aipControl.persistence.waitExternalReview")}
                        </Button>
                        <Button
                          small
                          icon="tick-circle"
                          disabled={!row.canClose || Boolean(repairActionReviewId)}
                          loading={repairActionReviewId === row.reviewId && row.nextAction === "close"}
                          onClick={() => void submitRepairLifecycle(row, "close")}
                        >
                          {i18n.t("aipControl.persistence.closeReview")}
                        </Button>
                        <Button
                          small
                          icon="undo"
                          disabled={!row.canReopen || Boolean(repairActionReviewId)}
                          loading={repairActionReviewId === row.reviewId && row.nextAction === "reopen"}
                          onClick={() => void submitRepairLifecycle(row, "reopen")}
                        >
                          {i18n.t("aipControl.persistence.reopenReview")}
                        </Button>
                      </span>
                    </Card>
                  ))}
                </div>
              ) : (
                <NonIdealState icon="endorsed" title={i18n.t("aipControl.persistence.noRepairReviews")} description={i18n.t("aipControl.persistence.noRepairReviewsDescription")} />
              )}
            </>
          ) : (
            <NonIdealState icon="database" title={i18n.t("aipControl.persistence.noRepairInventory")} description={i18n.t("aipControl.persistence.noRepairInventoryDescription")} />
          )}
        </section>

        <section className="control-panel-home-panel">
          <header>
            <h2>{i18n.t("aipControl.persistence.usage")}</h2>
            <span>{i18n.t("aipControl.persistence.visibleCount", { count: filteredRows.length })}</span>
          </header>
          {filteredRows.length ? (
            <div className="aip-control-persistence-usage-list">
              {filteredRows.map((row, index) => (
                <Card className="aip-control-persistence-usage-row" key={`${table}-${index}-${row.namespace ?? row.recordType ?? row.eventType}`}>
                  <span className="control-panel-task-card-icon"><Icon icon={table === "events" ? "timeline-events" : table === "files" ? "document" : "database"} /></span>
                  <span>
                    <strong>{row.recordType ?? row.eventType ?? row.resourceType ?? row.namespace ?? i18n.t("common.notAvailable")}</strong>
                    <em>{[row.namespace, row.area, row.projectId, row.status].filter(Boolean).join(" / ") || i18n.t("common.notAvailable")}</em>
                    <small>{rowTime(row) ? compactDateTimeLabel(rowTime(row)) : i18n.t("common.notAvailable")}</small>
                  </span>
                  <span className="aip-control-persistence-row-metrics">
                    <Tag minimal>{row.records ?? row.events ?? row.resources ?? row.files ?? 1}</Tag>
                    {row.bytes !== undefined ? <Tag minimal>{formatByteCount(row.bytes)}</Tag> : null}
                  </span>
                </Card>
              ))}
            </div>
          ) : (
            <NonIdealState icon="search" title={i18n.t("aipControl.persistence.noUsage")} description={i18n.t("aipControl.persistence.noUsageDescription")} />
          )}
        </section>
      </div>
    </>
  );
}

function repairRoutingIntent(owner: string | undefined): Intent {
  if (owner === "storage") return Intent.WARNING;
  if (owner === "external") return Intent.PRIMARY;
  return Intent.NONE;
}

function repairDispatchPlanFromSummary(summary: DatasetKernelRepairSummary) {
  return {
    dispatchCount: summary.dispatchCount,
    queuedCount: summary.queuedDispatchCount,
    manualReviewCount: summary.manualReviewDispatchCount,
    dispatchActionCounts: summary.dispatchActionCounts
  };
}

function repairReviewIntent(status: DatasetKernelRepairReviewRow["status"]): Intent {
  if (status === "closed") return Intent.SUCCESS;
  if (status === "external_pending" || status === "external_decided") return Intent.PRIMARY;
  if (status === "orphan") return Intent.DANGER;
  return Intent.WARNING;
}

function repairReviewIcon(status: DatasetKernelRepairReviewRow["status"]) {
  if (status === "closed") return "endorsed";
  if (status === "external_pending" || status === "external_decided") return "exchange";
  if (status === "orphan") return "warning-sign";
  if (status === "claimed") return "person";
  return "wrench";
}

function repairReviewStatusLabelKey(status: DatasetKernelRepairReviewRow["status"]): MessageKey {
  if (status === "claimed") return "aipControl.persistence.repairStatus.claimed";
  if (status === "closed") return "aipControl.persistence.repairStatus.closed";
  if (status === "external_pending") return "aipControl.persistence.repairStatus.external_pending";
  if (status === "external_decided") return "aipControl.persistence.repairStatus.external_decided";
  if (status === "orphan") return "aipControl.persistence.repairStatus.orphan";
  return "aipControl.persistence.repairStatus.open";
}

function RepairCountStrip({
  counts,
  emptyLabel,
  title
}: {
  counts: Record<string, number>;
  emptyLabel: string;
  title: string;
}) {
  const entries = Object.entries(counts);
  return (
    <div className="aip-control-persistence-repair-counts">
      <span>{title}</span>
      {entries.length ? entries.map(([key, value]) => <Tag key={key} minimal>{key}: {value}</Tag>) : <Tag minimal>{emptyLabel}</Tag>}
    </div>
  );
}

function dateSlug(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return `"${text.replace(/"/g, '""')}"`;
}

function buildPersistenceUsageCsv(rows: PersistenceUsageRow[]): string {
  const csvRows = [
    ["namespace", "area", "project_id", "record_type", "event_type", "resource_type", "status", "records", "events", "resources", "files", "bytes", "latest_created_at", "latest_updated_at"],
    ...rows.map((row) => [
      row.namespace ?? "",
      row.area ?? "",
      row.projectId ?? "",
      row.recordType ?? "",
      row.eventType ?? "",
      row.resourceType ?? "",
      row.status ?? "",
      row.records ?? "",
      row.events ?? "",
      row.resources ?? "",
      row.files ?? "",
      row.bytes ?? "",
      row.latestCreatedAt ?? "",
      row.latestUpdatedAt ?? ""
    ])
  ];
  return `${csvRows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}

function scaleEvidenceIntent(status: string | undefined): Intent {
  if (status === "ok" || status === "fresh") return Intent.SUCCESS;
  if (status === "critical") return Intent.DANGER;
  if (status === "attention" || status === "missing" || status === "stale") return Intent.WARNING;
  return Intent.NONE;
}

function freshnessIntent(status: string | undefined): Intent {
  return scaleEvidenceIntent(status);
}

function scaleEvidenceProfileLabel(scaleEvidence: PersistenceScaleEvidenceStatus | undefined, fallback: string): string {
  if (!scaleEvidence?.requiredCompletedRunProfile && !scaleEvidence?.requiredProfile) return fallback;
  if (!scaleEvidence.requiredProfile || scaleEvidence.requiredCompletedRunProfile === scaleEvidence.requiredProfile) {
    return scaleEvidence.requiredCompletedRunProfile ?? scaleEvidence.requiredProfile ?? fallback;
  }
  return `${scaleEvidence.requiredCompletedRunProfile ?? fallback} / ${scaleEvidence.requiredProfile}`;
}

function scaleSnapshotLabel(scaleEvidence: PersistenceScaleEvidenceStatus | undefined, fallback: string): string {
  const snapshot = scaleEvidence?.latestSnapshot;
  if (!snapshot) return fallback;
  const checkedAt = snapshot.checkedAt ? compactDateTimeLabel(snapshot.checkedAt) : fallback;
  return `${snapshot.status ?? fallback} / ${checkedAt} / ${snapshot.productionReviewCheckedQueries ?? 0} / ${snapshot.partitionDeferredParentRebuildFamilies ?? 0}`;
}

function windowEvidenceLabel(ok: number | undefined, attention: number | undefined, critical: number | undefined, fallback: string): string {
  if (ok === undefined && attention === undefined && critical === undefined) return fallback;
  return `${ok ?? 0} / ${attention ?? 0} / ${critical ?? 0}`;
}

function windowEvidenceIntent(attention: number | undefined, critical: number | undefined, ok: number | undefined): Intent {
  if (ok === undefined && attention === undefined && critical === undefined) return Intent.WARNING;
  if ((critical ?? 0) > 0) return Intent.DANGER;
  if ((attention ?? 0) > 0) return Intent.WARNING;
  return Intent.SUCCESS;
}

function archiveProofLabel(scaleEvidence: PersistenceScaleEvidenceStatus | undefined, fallback: string): string {
  const latest = scaleEvidence?.latest;
  if (!latest) return fallback;
  return `${latest.archiveProbeFamilies ?? 0} / ${latest.archiveProbeExportedRows ?? 0} / ${latest.archiveProbeResidualRows ?? 0}`;
}

function archiveProofIntent(scaleEvidence: PersistenceScaleEvidenceStatus | undefined): Intent {
  const residualRows = scaleEvidence?.latest?.archiveProbeResidualRows;
  if (residualRows === undefined) return Intent.WARNING;
  return residualRows > 0 ? Intent.DANGER : Intent.SUCCESS;
}

function PersistenceHealthCard({
  intent = Intent.NONE,
  label,
  value
}: {
  intent?: Intent;
  label: string;
  value: string;
}) {
  return (
    <Card className="aip-control-persistence-health-card">
      <span>{label}</span>
      <strong>{value}</strong>
      {intent !== Intent.NONE ? <Tag minimal intent={intent}>{value}</Tag> : null}
    </Card>
  );
}
