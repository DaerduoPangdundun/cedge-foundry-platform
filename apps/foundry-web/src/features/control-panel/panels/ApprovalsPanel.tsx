import { Button, Callout, Card, Collapse, FormGroup, HTMLSelect, Icon, InputGroup, Intent, Tag, TextArea } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { apiGet, apiPost } from "../../../shared/api";
import { mergeKeyedItems } from "../../../shared/mergeKeyedItems";
import { useI18n } from "../../../i18n/context";
import type {
  ControlPanelApprovalCreateRequest,
  ControlPanelApprovalDecisionRequest,
  ControlPanelApprovalRecord,
  ControlPanelApprovalResponse,
  ControlPanelApprovalsResponse,
  ControlPanelDataConnectionRetentionRequest,
  ControlPanelDataConnectionRetentionRequestsResponse,
  ControlPanelModuleDescriptor,
  ControlPanelModulesResponse,
  PlatformAuthSessionResponse
} from "../../../shared/types";
import { PLATFORM_ADMIN_PERMISSION, sessionHasPlatformPermission } from "../shared/access";
import {
  controlPanelApprovalDirectoryPath,
  loadCompleteControlPanelApprovalDirectory
} from "../shared/approvals";
import { compactDateTimeLabel, serviceAccountErrorMessage } from "../shared/utils";
import { ProjectApprovalInbox } from "./ProjectApprovalInbox";
import {
  buildActionTrainingLabelDecisionUrl,
  buildApprovalProductSummary,
  isActionTrainingLabelApproval
} from "./ApprovalsPanelModel";

type ApprovalFilter = "all" | ControlPanelApprovalRecord["status"];

const initialCreateApprovalForm = {
  moduleId: "aip-settings",
  title: "",
  summary: "",
  notes: "",
  payload: ""
};

const DATA_CONNECTION_RETENTION_MODULE_ID = "data-connection-retention";

export function ControlPanelApprovals({ authSession, projectId = null }: { authSession: PlatformAuthSessionResponse | null; projectId?: string | null }) {
  const [global, setGlobal] = useState(false);
  const i18n = useI18n();
  if (projectId && !global) return <ProjectApprovalInbox projectId={projectId} authSession={authSession} onGlobal={() => setGlobal(true)} />;
  return <>
    {projectId ? <Button icon="arrow-left" onClick={() => setGlobal(false)}>{i18n.t("controlPanel.approvals.inbox.backToProject")}</Button> : null}
    <GlobalControlPanelApprovals authSession={authSession} projectId={null} />
  </>;
}

function GlobalControlPanelApprovals({ authSession, projectId }: { authSession: PlatformAuthSessionResponse | null; projectId: string | null }) {
  const i18n = useI18n();
  const canRead = sessionHasPlatformPermission(authSession, PLATFORM_ADMIN_PERMISSION);
  const [approvals, setApprovals] = useState<ControlPanelApprovalRecord[]>([]);
  const [approvalSummary, setApprovalSummary] = useState<ControlPanelApprovalsResponse["summary"]>({
    total: 0,
    byStatus: { pending: 0, approved: 0, rejected: 0 }
  });
  const [approvalPage, setApprovalPage] = useState<ControlPanelApprovalsResponse["page"] | null>(null);
  const [modules, setModules] = useState<ControlPanelModuleDescriptor[]>([]);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [selectedApprovalId, setSelectedApprovalId] = useState<string | null>(null);
  const [filter, setFilter] = useState<ApprovalFilter>("pending");
  const [moduleFilter, setModuleFilter] = useState("all");
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [savingApproval, setSavingApproval] = useState(false);
  const [decisionLoading, setDecisionLoading] = useState<"approved" | "rejected" | null>(null);
  const [decisionNotes, setDecisionNotes] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState(initialCreateApprovalForm);
  const [retentionRequests, setRetentionRequests] = useState<ControlPanelDataConnectionRetentionRequest[]>([]);
  const [retentionGeneratedAt, setRetentionGeneratedAt] = useState<string | null>(null);
  const [retentionLoading, setRetentionLoading] = useState(false);
  const [retentionCreating, setRetentionCreating] = useState(false);
  const [selectedRetentionRequestId, setSelectedRetentionRequestId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const pendingCount = approvalSummary.byStatus.pending;
  const approvedCount = approvalSummary.byStatus.approved;
  const rejectedCount = approvalSummary.byStatus.rejected;
  const visibleApprovals = approvals;
  const selectedApproval = visibleApprovals.find((approval) => approval.approvalId === selectedApprovalId)
    ?? visibleApprovals[0]
    ?? (filter === "all" ? approvals[0] : null)
    ?? null;
  const selectedApprovalProductSummary = useMemo(
    () => selectedApproval ? buildApprovalProductSummary(selectedApproval) : null,
    [selectedApproval]
  );
  const currentApprovalActors = [authSession?.user?.userId, authSession?.user?.username,
    authSession?.user?.displayName, authSession?.principal?.id];
  const selfApproval = [selectedApproval?.requestedByPrincipalId, selectedApproval?.requestedBy]
    .some((requester) => currentApprovalActors.some((actor) => sameApprovalActor(requester, actor)));
  const adminSelfApproval = selfApproval && canRead && Boolean(selectedApproval)
    && !isActionTrainingLabelApproval(selectedApproval!);
  const selfApprovalBlocked = selfApproval && !adminSelfApproval;
  const trainingLabelScopeMissing = Boolean(
    selectedApproval
    && isActionTrainingLabelApproval(selectedApproval)
    && !buildActionTrainingLabelDecisionUrl(selectedApproval, "approve")
  );
  const approvalModules = useMemo(
    () => modules.filter((module) => module.status === "ready"),
    [modules]
  );
  const retentionModuleSelected = createForm.moduleId === DATA_CONNECTION_RETENTION_MODULE_ID;
  const selectedRetentionRequest = retentionRequests.find((request) => request.requestId === selectedRetentionRequestId)
    ?? retentionRequests[0]
    ?? null;

  async function loadApprovals(
    append = false,
    requestedFilter: ApprovalFilter = filter,
    requestedModule: string = moduleFilter,
    signal?: AbortSignal
  ) {
    if (!canRead) return;
    append ? setLoadingMore(true) : setLoading(true);
    setError(null);
    try {
      const cursor = append ? approvalPage?.nextCursor : undefined;
      const directoryOptions = {
        ...(projectId ? { projectId } : {}),
        ...(requestedFilter !== "all" ? { status: requestedFilter } : {}),
        ...(requestedModule !== "all" ? { moduleId: requestedModule } : {}),
        limit: 50
      };
      const [approvalsResponse, modulesResponse] = await Promise.all([
        apiGet<ControlPanelApprovalsResponse>(
          controlPanelApprovalDirectoryPath(directoryOptions, cursor),
          signal ? { signal } : undefined
        ),
        apiGet<ControlPanelModulesResponse>(
          "/api/control-panel/modules",
          signal ? { signal } : undefined
        )
      ]);
      if (signal?.aborted) return;
      setApprovals((current) => append
        ? mergeKeyedItems(current, approvalsResponse.items, (approval) => approval.approvalId)
        : approvalsResponse.items
      );
      setApprovalSummary(approvalsResponse.summary);
      setApprovalPage(approvalsResponse.page);
      setModules(modulesResponse.modules);
      setGeneratedAt(approvalsResponse.generatedAt);
      setCreateForm((current) => ({
        ...current,
        moduleId: modulesResponse.modules.some((module) => module.moduleId === current.moduleId)
          ? current.moduleId
          : modulesResponse.modules[0]?.moduleId ?? initialCreateApprovalForm.moduleId
      }));
      setSelectedApprovalId((current) =>
        append && current
          ? current
          : current && approvalsResponse.items.some((approval) => approval.approvalId === current)
          ? current
          : approvalsResponse.items[0]?.approvalId ?? null
      );
    } catch (loadError) {
      if (signal?.aborted) return;
      setError(serviceAccountErrorMessage(loadError, i18n.t("controlPanel.approvals.loadFailed")));
    } finally {
      if (signal?.aborted) return;
      append ? setLoadingMore(false) : setLoading(false);
    }
  }

  async function loadRetentionRequests(signal?: AbortSignal) {
    if (!canRead || !retentionModuleSelected) return;
    setRetentionLoading(true);
    try {
      const response = await apiGet<ControlPanelDataConnectionRetentionRequestsResponse>(
        `/api/control-panel/data-connection-retention/requests?limit=250${projectId ? `&projectId=${encodeURIComponent(projectId)}` : ""}`,
        signal ? { signal } : undefined
      );
      if (signal?.aborted) return;
      setRetentionRequests(response.requests);
      setRetentionGeneratedAt(response.generatedAt);
      setSelectedRetentionRequestId((current) => (
        current && response.requests.some((request) => request.requestId === current)
          ? current
          : response.requests[0]?.requestId ?? null
      ));
    } catch (loadError) {
      if (signal?.aborted) return;
      setError(serviceAccountErrorMessage(loadError, i18n.t("controlPanel.approvals.retention.loadFailed")));
    } finally {
      if (signal?.aborted) return;
      setRetentionLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void loadApprovals(false, filter, moduleFilter, controller.signal);
    return () => controller.abort();
  }, [canRead, filter, moduleFilter, projectId]);

  useEffect(() => {
    const controller = new AbortController();
    if (retentionModuleSelected && createOpen) void loadRetentionRequests(controller.signal);
    return () => controller.abort();
  }, [canRead, createOpen, retentionModuleSelected, projectId]);

  useEffect(() => {
    setDecisionNotes("");
  }, [selectedApproval?.approvalId]);

  function updateCreateForm(patch: Partial<typeof createForm>) {
    setCreateForm((current) => ({ ...current, ...patch }));
  }

  function approvalStatusLabel(status: ControlPanelApprovalRecord["status"]): string {
    if (status === "approved") return i18n.t("controlPanel.approvals.status.approved");
    if (status === "rejected") return i18n.t("controlPanel.approvals.status.rejected");
    return i18n.t("controlPanel.approvals.status.pending");
  }

  function approvalStatusIntent(status: ControlPanelApprovalRecord["status"]): Intent {
    if (status === "approved") return Intent.SUCCESS;
    if (status === "rejected") return Intent.DANGER;
    return Intent.WARNING;
  }

  const filterOptions: Array<{ id: ApprovalFilter; label: string; count: number }> = [
    { id: "pending", label: i18n.t("controlPanel.approvals.openRequests"), count: pendingCount },
    { id: "approved", label: i18n.t("controlPanel.approvals.approvedRequests"), count: approvedCount },
    { id: "rejected", label: i18n.t("controlPanel.approvals.rejectedRequests"), count: rejectedCount },
    { id: "all", label: i18n.t("controlPanel.approvals.allRequests"), count: approvals.length }
  ];

  function approvalPayload(): Record<string, unknown> | undefined {
    const payload = createForm.payload.trim();
    if (!payload) return undefined;
    const parsed = JSON.parse(payload) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(i18n.t("controlPanel.approvals.invalidPayload"));
    }
    return parsed as Record<string, unknown>;
  }

  async function createRetentionApproval() {
    const request = selectedRetentionRequest;
    if (!canRead || !request) {
      setError(i18n.t("controlPanel.approvals.retention.selectRequired"));
      return;
    }
    if (request.existingApprovalStatus === "pending" || request.existingApprovalStatus === "approved") {
      setMessage(i18n.t("controlPanel.approvals.retention.alreadyRequested"));
      if (request.existingApprovalId) setSelectedApprovalId(request.existingApprovalId);
      return;
    }
    setRetentionCreating(true);
    setError(null);
    setMessage(null);
    try {
      const response = await apiPost<ControlPanelApprovalResponse>(
        `/api/control-panel/data-connection-retention/requests/${encodeURIComponent(request.requestId)}`,
        { expectedPolicyDigest: request.policyDigest }
      );
      setSelectedApprovalId(response.approval.approvalId);
      await loadApprovals(false, "pending", DATA_CONNECTION_RETENTION_MODULE_ID);
      await loadRetentionRequests();
      setMessage(i18n.t("controlPanel.approvals.retention.createdMessage"));
    } catch (createError) {
      setError(serviceAccountErrorMessage(createError, i18n.t("controlPanel.approvals.retention.createFailed")));
    } finally {
      setRetentionCreating(false);
    }
  }

  async function createApproval() {
    if (!canRead) return;
    const title = createForm.title.trim();
    if (!title) {
      setError(i18n.t("controlPanel.approvals.titleRequired"));
      return;
    }
    setSavingApproval(true);
    setError(null);
    setMessage(null);
    try {
      const body: ControlPanelApprovalCreateRequest = {
        moduleId: createForm.moduleId,
        title,
        summary: createForm.summary.trim() || undefined,
        notes: createForm.notes
          .split(/\r?\n/)
          .map((note) => note.trim())
          .filter(Boolean),
        payload: approvalPayload()
      };
      const response = await apiPost<ControlPanelApprovalResponse>("/api/control-panel/approvals", body);
      setSelectedApprovalId(response.approval.approvalId);
      setFilter("pending");
      await loadApprovals(false, "pending");
      setCreateForm({ ...initialCreateApprovalForm, moduleId: createForm.moduleId });
      setCreateOpen(false);
      setMessage(i18n.t("controlPanel.approvals.createdMessage"));
    } catch (createError) {
      setError(serviceAccountErrorMessage(createError, i18n.t("controlPanel.approvals.createFailed")));
    } finally {
      setSavingApproval(false);
    }
  }

  async function decideSelectedApproval(decision: "approved" | "rejected") {
    if (!selectedApproval || !canRead || selectedApproval.status !== "pending") return;
    const routeDecision = decision === "approved" ? "approve" : "reject";
    const body: ControlPanelApprovalDecisionRequest = {
      expectedStatus: selectedApproval.status,
      expectedUpdatedAt: selectedApproval.updatedAt,
      ...(decision === "approved" && adminSelfApproval ? {
        allowSelfApproval: true,
        selfApprovalReason: decisionNotes.trim() || "Platform administrator self approval"
      } : {}),
      notes: decisionNotes.trim() ? [decisionNotes.trim()] : []
    };
    setDecisionLoading(decision);
    setError(null);
    setMessage(null);
    try {
      const decisionUrl = isActionTrainingLabelApproval(selectedApproval)
        ? buildActionTrainingLabelDecisionUrl(selectedApproval, routeDecision)
        : `/api/control-panel/approvals/${encodeURIComponent(selectedApproval.approvalId)}/${routeDecision}`;
      if (!decisionUrl) throw new Error(i18n.t("controlPanel.approvals.trainingLabel.scopeMissing"));
      const response = await apiPost<ControlPanelApprovalResponse>(
        decisionUrl,
        body
      );
      setSelectedApprovalId(response.approval.approvalId);
      await loadApprovals(false, filter);
      setDecisionNotes("");
      setMessage(decision === "approved"
        ? i18n.t("controlPanel.approvals.approvedMessage")
        : i18n.t("controlPanel.approvals.rejectedMessage"));
    } catch (decisionError) {
      setError(serviceAccountErrorMessage(decisionError, i18n.t("controlPanel.approvals.decisionFailed")));
    } finally {
      setDecisionLoading(null);
    }
  }

  async function exportApprovalsCsv() {
    setExporting(true);
    setError(null);
    try {
      const response = await loadCompleteControlPanelApprovalDirectory({
        ...(projectId ? { projectId } : {}),
        ...(filter !== "all" ? { status: filter } : {}),
        ...(moduleFilter !== "all" ? { moduleId: moduleFilter } : {}),
        limit: 500
      });
      const allApprovals = response.items;
      const blob = new Blob([buildApprovalsCsv(allApprovals)], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `control-panel-approvals-${filter}-${dateSlug(new Date())}.csv`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (exportError) {
      setError(serviceAccountErrorMessage(exportError, i18n.t("controlPanel.approvals.loadFailed")));
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("controlPanel.approvals.title")}</h1>
            <p>{i18n.t("controlPanel.approvals.subtitle")}</p>
          </div>
        </div>
      </header>
      <div className="control-panel-home-body">
        {!canRead ? (
          <Callout intent={Intent.WARNING} title={i18n.t("controlPanel.approvals.permissionTitle")}>
            {i18n.t("controlPanel.approvals.permissionDescription")}
          </Callout>
        ) : null}
        {error ? <Callout intent={Intent.DANGER} title={i18n.t("controlPanel.approvals.errorTitle")}>{error}</Callout> : null}
        {message ? <Callout intent={Intent.SUCCESS}>{message}</Callout> : null}

        <section className="control-panel-service-metrics" aria-label={i18n.t("controlPanel.approvals.metrics")}>
          <div><strong>{pendingCount}</strong><span>{i18n.t("controlPanel.approvals.pending")}</span></div>
          <div><strong>{approvedCount}</strong><span>{i18n.t("controlPanel.approvals.approved")}</span></div>
          <div><strong>{rejectedCount}</strong><span>{i18n.t("controlPanel.approvals.rejected")}</span></div>
          <div><strong>{approvalSummary.total}</strong><span>{i18n.t("controlPanel.approvals.total")}</span></div>
        </section>

        <section className="control-panel-home-panel">
          <header className="control-panel-service-create-header">
            <div>
              <h2>{i18n.t("controlPanel.approvals.createTitle")}</h2>
              <span>{i18n.t("controlPanel.approvals.createHint")}</span>
            </div>
            <Button
              className="control-panel-service-create-toggle"
              icon={createOpen ? "chevron-up" : "plus"}
              intent={Intent.PRIMARY}
              onClick={() => setCreateOpen((current) => !current)}
              disabled={!canRead}
            >
              {createOpen ? i18n.t("common.close") : i18n.t("controlPanel.approvals.create")}
            </Button>
          </header>
          <Collapse isOpen={createOpen} keepChildrenMounted={false}>
            <div className="control-panel-service-form control-panel-approval-create-form">
              <FormGroup label={i18n.t("controlPanel.approvals.module")}>
                <HTMLSelect fill value={createForm.moduleId} onChange={(event) => updateCreateForm({ moduleId: event.currentTarget.value })}>
                  {(approvalModules.length ? approvalModules : modules).map((module) => (
                    <option key={module.moduleId} value={module.moduleId}>{module.title || module.moduleId}</option>
                  ))}
                </HTMLSelect>
              </FormGroup>
              {retentionModuleSelected ? (
                <>
                  <Callout className="control-panel-service-form-wide" icon="lock" intent={Intent.PRIMARY}>
                    {i18n.t("controlPanel.approvals.retention.serverGeneratedHint")}
                  </Callout>
                  <FormGroup className="control-panel-service-form-wide" label={i18n.t("controlPanel.approvals.retention.dataset")}>
                    <HTMLSelect
                      fill
                      value={selectedRetentionRequest?.requestId ?? ""}
                      onChange={(event) => setSelectedRetentionRequestId(event.currentTarget.value || null)}
                      disabled={retentionLoading || !retentionRequests.length}
                    >
                      {!retentionRequests.length ? (
                        <option value="">{retentionLoading ? i18n.t("common.loading") : i18n.t("controlPanel.approvals.retention.noCandidates")}</option>
                      ) : retentionRequests.map((request) => (
                        <option key={request.requestId} value={request.requestId}>
                          {request.scope.targetDatasetId} · {request.scope.syncName ?? request.scope.sourceName ?? request.scope.scheduleId ?? request.requestId}
                          {request.existingApprovalStatus ? ` · ${request.existingApprovalStatus}` : ""}
                        </option>
                      ))}
                    </HTMLSelect>
                  </FormGroup>
                  {selectedRetentionRequest ? (
                    <div className="control-panel-service-form-wide control-panel-approval-retention-summary">
                      <div><strong>{i18n.t("controlPanel.approvals.retention.scope")}</strong><code>{selectedRetentionRequest.scope.targetDatasetId}</code></div>
                      <div><strong>{i18n.t("controlPanel.approvals.retention.windows")}</strong><span>{String(selectedRetentionRequest.policy.generationRetentionDays)}d generations · {String(selectedRetentionRequest.policy.governanceRetentionDays)}d governance</span></div>
                      <div><strong>{i18n.t("controlPanel.approvals.retention.latestView")}</strong><span>{selectedRetentionRequest.selectors.latestView}</span></div>
                      <div><strong>{i18n.t("controlPanel.approvals.retention.digest")}</strong><code>{selectedRetentionRequest.policyDigest}</code></div>
                      {retentionGeneratedAt ? <small>{i18n.t("controlPanel.approvals.retention.generatedAt", { time: compactDateTimeLabel(retentionGeneratedAt) })}</small> : null}
                    </div>
                  ) : null}
                  <div className="control-panel-service-form-actions">
                    <Button
                      intent={Intent.PRIMARY}
                      loading={retentionCreating}
                      disabled={!selectedRetentionRequest || selectedRetentionRequest.existingApprovalStatus === "pending" || selectedRetentionRequest.existingApprovalStatus === "approved"}
                      onClick={() => void createRetentionApproval()}
                    >
                      {selectedRetentionRequest?.existingApprovalStatus === "rejected"
                        ? i18n.t("controlPanel.approvals.retention.resubmit")
                        : i18n.t("controlPanel.approvals.retention.create")}
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <FormGroup label={i18n.t("controlPanel.approvals.requestTitle")}>
                    <InputGroup value={createForm.title} onChange={(event) => updateCreateForm({ title: event.currentTarget.value })} placeholder={i18n.t("controlPanel.approvals.titlePlaceholder")} />
                  </FormGroup>
                  <FormGroup className="control-panel-service-form-wide" label={i18n.t("controlPanel.approvals.summary")}>
                    <TextArea fill rows={2} value={createForm.summary} onChange={(event) => updateCreateForm({ summary: event.currentTarget.value })} placeholder={i18n.t("controlPanel.approvals.summaryPlaceholder")} />
                  </FormGroup>
                  <FormGroup className="control-panel-service-form-wide" label={i18n.t("controlPanel.approvals.notes")}>
                    <TextArea fill rows={2} value={createForm.notes} onChange={(event) => updateCreateForm({ notes: event.currentTarget.value })} placeholder={i18n.t("controlPanel.approvals.createNotesPlaceholder")} />
                  </FormGroup>
                  <FormGroup className="control-panel-service-form-wide" helperText={i18n.t("controlPanel.approvals.payloadHelp")} label={i18n.t("controlPanel.approvals.payload")}>
                    <TextArea fill rows={4} value={createForm.payload} onChange={(event) => updateCreateForm({ payload: event.currentTarget.value })} placeholder='{"setting":"value"}' />
                  </FormGroup>
                  <div className="control-panel-service-form-actions">
                    <Button intent={Intent.PRIMARY} loading={savingApproval} onClick={() => void createApproval()}>
                      {i18n.t("controlPanel.approvals.create")}
                    </Button>
                  </div>
                </>
              )}
            </div>
          </Collapse>
        </section>

        <section className="control-panel-home-panel">
          <header>
            <h2>{i18n.t("controlPanel.approvals.inbox")}</h2>
            <div className="control-panel-approval-header-actions">
              <span>
                {!canRead
                  ? i18n.t("common.notAvailable")
                  : generatedAt
                    ? i18n.t("controlPanel.approvals.generatedAt", { time: compactDateTimeLabel(generatedAt) })
                    : loading
                      ? i18n.t("common.loading")
                      : i18n.t("common.notLoaded")}
              </span>
              <Button icon="download" disabled={!approvalFilterCount(approvalSummary, filter)} loading={exporting} onClick={() => void exportApprovalsCsv()}>
                {i18n.t("controlPanel.approvals.download")}
              </Button>
            </div>
          </header>
          <div className="control-panel-approvals-workspace">
            <aside className="control-panel-approvals-filters" aria-label={i18n.t("controlPanel.approvals.filters")}>
              <FormGroup label={i18n.t("controlPanel.approvals.moduleFilter")}>
                <HTMLSelect fill value={moduleFilter} onChange={(event) => setModuleFilter(event.currentTarget.value)}>
                  <option value="all">{i18n.t("controlPanel.approvals.allModules")}</option>
                  {approvalModules.map((module) => (
                    <option key={module.moduleId} value={module.moduleId}>{module.title || module.moduleId}</option>
                  ))}
                </HTMLSelect>
              </FormGroup>
              {filterOptions.map((option) => (
                <Button
                  alignText="left"
                  className={filter === option.id ? "is-active" : ""}
                  key={option.id}
                  minimal
                  onClick={() => setFilter(option.id)}
                >
                  <span>{option.label}</span>
                  <Tag minimal>{option.count}</Tag>
                </Button>
              ))}
            </aside>
            <div className="control-panel-approvals-list">
              {visibleApprovals.length ? visibleApprovals.map((approval) => (
                <Card
                  className={`control-panel-approval-row${selectedApproval?.approvalId === approval.approvalId ? " is-selected" : ""}`}
                  interactive
                  key={approval.approvalId}
                  onClick={() => setSelectedApprovalId(approval.approvalId)}
                >
                  <span className="control-panel-task-card-icon"><Icon icon="endorsed" /></span>
                  <span>
                    <strong>{approval.title}</strong>
                    <em>{approval.moduleId}</em>
                    <small>{compactDateTimeLabel(approval.requestedAt)}</small>
                  </span>
                  <Tag minimal intent={approvalStatusIntent(approval.status)}>{approvalStatusLabel(approval.status)}</Tag>
                </Card>
              )) : <p className="control-panel-home-empty">{loading ? i18n.t("common.loading") : i18n.t("controlPanel.approvals.noRequests")}</p>}
            {approvalPage?.nextCursor ? (
                <Button
                  className="control-panel-service-load-more"
                  icon="more"
                  loading={loadingMore}
                  onClick={() => void loadApprovals(true, filter, moduleFilter)}
                >
                  {i18n.t("controlPanel.approvals.loadMore")}
                </Button>
              ) : null}
            </div>
          </div>
        </section>

        <section className="control-panel-home-panel">
          <header>
            <h2>{i18n.t("controlPanel.approvals.details")}</h2>
            {selectedApproval ? <Tag minimal intent={approvalStatusIntent(selectedApproval.status)}>{approvalStatusLabel(selectedApproval.status)}</Tag> : null}
          </header>
          {selectedApproval ? (
            <div className="control-panel-service-detail">
              <div className="control-panel-service-summary">
                <span><strong>{i18n.t("controlPanel.approvals.approvalId")}</strong><code>{selectedApproval.approvalId}</code></span>
                <span><strong>{i18n.t("controlPanel.approvals.module")}</strong><em>{selectedApproval.moduleId}</em></span>
                <span><strong>{i18n.t("controlPanel.approvals.requestedAt")}</strong><em>{compactDateTimeLabel(selectedApproval.requestedAt)}</em></span>
              </div>
              <div className="control-panel-approval-detail-copy">
                <strong>{selectedApproval.title}</strong>
                <p>{i18n.t("controlPanel.approvals.requestedBy")}: {selectedApproval.requestedBy || i18n.t("common.notAvailable")}</p>
                {selectedApproval.summary ? (
                  <p>{i18n.t("controlPanel.approvals.summary")}: {selectedApproval.summary}</p>
                ) : null}
                {selectedApprovalProductSummary ? (
                  <div className="control-panel-approval-product-summary">
                    <header>
                      <span><Icon icon="application" /> <strong>{i18n.t(selectedApprovalProductSummary.titleKey)}</strong></span>
                      <div>
                        {selectedApprovalProductSummary.tags.map((tag) => (
                          <Tag key={`${selectedApproval.approvalId}-${tag.labelKey}`} minimal>
                            {i18n.t(tag.labelKey)}
                            {tag.value ? ` ${tag.value}` : ""}
                          </Tag>
                        ))}
                      </div>
                    </header>
                    <p>{i18n.t(selectedApprovalProductSummary.descriptionKey)}</p>
                    {selectedApprovalProductSummary.rows.length ? (
                      <dl>
                        {selectedApprovalProductSummary.rows.map((row) => (
                          <span key={`${selectedApproval.approvalId}-${row.labelKey}`}>
                            <dt>{i18n.t(row.labelKey)}</dt>
                            <dd>{row.value}</dd>
                          </span>
                        ))}
                      </dl>
                    ) : null}
                    {selectedApprovalProductSummary.href ? (
                      <a className="bp6-button bp6-small bp6-outlined" href={selectedApprovalProductSummary.href}>
                        <Icon icon="application" />
                        <span className="bp6-button-text">{i18n.t(selectedApprovalProductSummary.linkLabelKey ?? "controlPanel.approvals.workshop.openDraft")}</span>
                      </a>
                    ) : null}
                  </div>
                ) : null}
                {selectedApproval.reviewedAt || selectedApproval.reviewedBy ? (
                  <p>
                    {i18n.t("controlPanel.approvals.reviewedBy")}: {selectedApproval.reviewedBy || i18n.t("common.notAvailable")}
                    {" - "}
                    {i18n.t("controlPanel.approvals.reviewedAt")}: {selectedApproval.reviewedAt ? compactDateTimeLabel(selectedApproval.reviewedAt) : i18n.t("common.notAvailable")}
                  </p>
                ) : null}
                {selectedApproval.notes?.length ? (
                  <div className="control-panel-approval-notes">
                    <strong>{i18n.t("controlPanel.approvals.notes")}</strong>
                    <ul>
                      {selectedApproval.notes.map((note, noteIndex) => <li key={`${selectedApproval.approvalId}-note-${noteIndex}`}>{note}</li>)}
                    </ul>
                  </div>
                ) : null}
                {selectedApproval.payload ? (
                  <pre className="control-panel-approval-payload">{JSON.stringify(selectedApproval.payload, null, 2)}</pre>
                ) : null}
                <p>
                  {selectedApproval.status === "pending"
                    ? i18n.t("controlPanel.approvals.pendingActionHint")
                    : i18n.t("controlPanel.approvals.closedActionHint")}
                </p>
              </div>
              {selectedApproval.status === "pending" ? (
                <div className="control-panel-service-form control-panel-approval-decision-form">
                  {selfApproval ? (
                    <Callout
                      className="control-panel-service-form-wide"
                      icon="lock"
                      intent={Intent.WARNING}
                      title={i18n.t(adminSelfApproval ? "controlPanel.approvals.adminSelfApprovalTitle" : "controlPanel.approvals.selfApprovalBlockedTitle")}
                    >
                      {i18n.t(adminSelfApproval ? "controlPanel.approvals.adminSelfApprovalDescription" : "controlPanel.approvals.selfApprovalBlockedDescription")}
                    </Callout>
                  ) : null}
                  {trainingLabelScopeMissing ? (
                    <Callout
                      className="control-panel-service-form-wide"
                      icon="error"
                      intent={Intent.DANGER}
                      title={i18n.t("controlPanel.approvals.trainingLabel.scopeMissingTitle")}
                    >
                      {i18n.t("controlPanel.approvals.trainingLabel.scopeMissing")}
                    </Callout>
                  ) : null}
                  <FormGroup className="control-panel-service-form-wide" label={i18n.t("controlPanel.approvals.notes")}>
                    <TextArea
                      fill
                      value={decisionNotes}
                      onChange={(event) => setDecisionNotes(event.target.value)}
                      placeholder={i18n.t("controlPanel.approvals.notesPlaceholder")}
                    />
                  </FormGroup>
                  <div className="control-panel-service-form-actions">
                    <Button
                      icon="cross"
                      intent={Intent.DANGER}
                      loading={decisionLoading === "rejected"}
                      disabled={decisionLoading !== null || trainingLabelScopeMissing}
                      onClick={() => void decideSelectedApproval("rejected")}
                    >
                      {i18n.t("controlPanel.approvals.reject")}
                    </Button>
                    <Button
                      icon="tick"
                      intent={Intent.SUCCESS}
                      loading={decisionLoading === "approved"}
                      disabled={decisionLoading !== null || selfApprovalBlocked || trainingLabelScopeMissing}
                      onClick={() => void decideSelectedApproval("approved")}
                    >
                      {i18n.t("controlPanel.approvals.approve")}
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : <p className="control-panel-home-empty">{i18n.t("controlPanel.approvals.noSelection")}</p>}
        </section>
      </div>
    </>
  );
}

function sameApprovalActor(requestedBy: string | undefined, reviewer: string | undefined): boolean {
  const requesterKey = requestedBy?.trim().toLocaleLowerCase();
  const reviewerKey = reviewer?.trim().toLocaleLowerCase();
  return Boolean(requesterKey && reviewerKey && requesterKey === reviewerKey);
}

function dateSlug(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return `"${text.replace(/"/g, '""')}"`;
}

export function buildApprovalsCsv(approvals: ControlPanelApprovalRecord[]): string {
  const rows = [
    ["approval_id", "module_id", "title", "summary", "status", "requested_by", "requested_at", "reviewed_by", "reviewed_at", "updated_at", "notes", "payload"],
    ...approvals.map((approval) => [
      approval.approvalId,
      approval.moduleId,
      approval.title,
      approval.summary ?? "",
      approval.status,
      approval.requestedBy ?? "",
      approval.requestedAt,
      approval.reviewedBy ?? "",
      approval.reviewedAt ?? "",
      approval.updatedAt,
      (approval.notes ?? []).join("; "),
      approval.payload ?? {}
    ])
  ];
  return `${rows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}

export function approvalFilterCount(
  summary: ControlPanelApprovalsResponse["summary"],
  filter: ApprovalFilter
): number {
  return filter === "all" ? summary.total : summary.byStatus[filter];
}
