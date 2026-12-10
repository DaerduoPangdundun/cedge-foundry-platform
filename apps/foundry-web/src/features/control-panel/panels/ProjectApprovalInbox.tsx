import {ProjectReminders} from "./ProjectReminders";
import {
  Button,
  Callout,
  Card,
  FormGroup,
  HTMLSelect,
  Intent,
  InputGroup,
  Menu,
  MenuItem,
  NonIdealState,
  Spinner,
  Tag,
  TextArea,
} from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../../i18n/context";
import { ontologyReviewRoutePath, ontologyWorkspacePath } from "../../../shared/ontology-route";
import { projectApprovalTarget } from "../shared/projectApprovalRoute";
import { ProjectProposalExecution } from "./ProjectProposalExecution";
import { ProjectApprovalPayload } from "./ProjectApprovalPayload";
import "./ProjectApprovalInbox.css";
import type { PlatformAuthSessionResponse } from "../../../shared/types";
import {
  PLATFORM_ADMIN_PERMISSION,
  sessionHasPlatformPermission,
} from "../shared/access";
import {
  decideProjectApproval,
  loadProjectApprovalInbox,
  publishProjectModel,
  type ProjectApprovalItem,
} from "../shared/projectApprovalInbox";

export function ProjectApprovalInbox({
  projectId,
  authSession,
  onGlobal,
}: {
  projectId: string;
  authSession: PlatformAuthSessionResponse | null;
  onGlobal: () => void;
}) {
  const i18n = useI18n();
  type InboxKey = Extract<
    Parameters<typeof i18n.t>[0],
    `controlPanel.approvals.inbox.${string}`
  >;
  const t = (key: string) =>
    i18n.t(`controlPanel.approvals.inbox.${key}` as InboxKey);
  const [items, setItems] = useState<ProjectApprovalItem[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const routeTarget = projectApprovalTarget(window.location.search, projectId);
  const [selectedId, setSelectedId] = useState<string | null>(routeTarget);
  const [filter, setFilter] = useState(routeTarget ? "all" : "open");
  const [query, setQuery] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const isAdmin = sessionHasPlatformPermission(
    authSession,
    PLATFORM_ADMIN_PERMISSION,
  );
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void loadProjectApprovalInbox(projectId, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setItems(result.items);
        setErrors(result.errors);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setErrors([error instanceof Error ? error.message : String(error)]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [projectId, revision]);
  const visible = items.filter((item) => (filter === "all" || item.pending
    || (filter === "open" && item.source === "ontology" && item.status === "approved"))
    && `${item.title} ${item.id} ${t(item.source)}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const key = (item: ProjectApprovalItem) => `${item.source}:${item.id}`;
  const statusLabel = (item: ProjectApprovalItem) => item.source === "ontology" && item.record.canPublish
    ? i18n.t("reviewChanges.mergeReady")
    : t(`status.${item.status}`);
  const selected =
    visible.find((item) => key(item) === selectedId) ?? (routeTarget && selectedId === routeTarget ? undefined : visible[0]);
  useEffect(() => setReason(""), [selected?.id]);
  const requester =
    selected?.source === "ontology"
      ? selected.record.createdBy
      : selected?.source === "platform"
        ? (selected.record.requestedByPrincipalId ??
          selected.record.requestedBy)
        : selected?.record.requestedBy;
  const selfReview = Boolean(
    requester &&
      [
        authSession?.user?.userId,
        authSession?.user?.username,
        authSession?.principal?.id,
      ].includes(requester),
  );
  async function decide(decision: "approved" | "rejected") {
    if (!selected || saving) return;
    setSelectedId(key(selected));
    setSaving(true);
    setDecisionError(null);
    try {
      await decideProjectApproval(
        selected,
        projectId,
        decision,
        reason.trim() || (isAdmin
          ? `Platform administrator ${selfReview ? "self " : ""}${decision === "approved" ? "approval" : "rejection"}`
          : ""),
        selfReview && isAdmin,
      );
      if (selected.source === "ontology" && decision === "approved" && filter === "pending") setFilter("open");
      setReason("");
    } catch (error) {
      setDecisionError(error instanceof Error ? error.message : String(error));
    } finally {
      setRevision((value) => value + 1);
      setSaving(false);
    }
  }
  async function publish() {
    if (!selected || saving) return;
    setSelectedId(key(selected));
    setSaving(true);
    setDecisionError(null);
    try {
      await publishProjectModel(selected, projectId);
      setFilter("all");
    } catch (error) {
      setDecisionError(error instanceof Error ? error.message : String(error));
    } finally {
      setRevision((value) => value + 1);
      setSaving(false);
    }
  }
  return (
    <section className="project-approval-inbox" aria-busy={loading}>
      <header className="control-panel-home-header">
        <div className="project-approval-inbox__heading">
          <h1>{t("title")}</h1>
          <p>{t("description")}</p>
        </div>
        <div className="project-approval-inbox__header-actions">
          <Button
            icon="refresh"
            onClick={() => setRevision((value) => value + 1)}
            disabled={loading || saving}
          >
            {t("refresh")}
          </Button>
          {isAdmin ? (
            <Button minimal onClick={onGlobal}>
              {t("global")}
            </Button>
          ) : null}
        </div>
      </header>
      {errors.map((error) => (
        <Callout key={error} intent={Intent.WARNING}>
          {error}
        </Callout>
      ))}
      {decisionError ? (
        <Callout intent={Intent.DANGER}>{decisionError}</Callout>
      ) : null}
      <ProjectReminders key={projectId} projectId={projectId}/>
      <div className="project-approval-inbox__toolbar">
      <InputGroup leftIcon="search" aria-label={t("requests")} placeholder={t("requests")} value={query} onChange={event => setQuery(event.target.value)} />
      <FormGroup inline label={t("filter")}>
        <HTMLSelect
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          options={[
            { value: "open", label: i18n.t("controlPanel.approvals.inbox") },
            { value: "pending", label: t("pending") },
            { value: "all", label: t("all") },
          ]}
        />
      </FormGroup>
      <Tag minimal intent="warning">{t("pending")} · {items.filter(item => item.pending).length}</Tag>
      </div>
      <div className="project-approval-inbox__split">
        <Card className="project-approval-inbox__requests">
          <div className="project-approval-inbox__list-heading"><h2>{t("requests")}</h2><Tag minimal>{visible.length}</Tag></div>
          {loading ? <div className="project-approval-inbox__empty"><Spinner size={24} /></div> : null}
          {!loading && !visible.length ? <div className="project-approval-inbox__empty"><NonIdealState icon="inbox" title={t("empty")} /></div> : null}
          <Menu aria-label={t("requests")}>
          {visible.map((item) => (
            <MenuItem
              key={key(item)}
              icon={item.source === "ontology" ? "cube" : item.source === "platform" ? "application" : "form"}
              active={selected && key(selected) === key(item)}
              onClick={() => setSelectedId(key(item))}
              title={item.title}
              text={<span className="project-approval-inbox__request-text"><strong>{item.title}</strong><small>{t(item.source)}</small></span>}
              labelElement={<Tag minimal intent={item.pending ? "warning" : ["rejected", "failed"].includes(item.status) ? "danger" : "success"}>{statusLabel(item)}</Tag>}
            />
          ))}
          </Menu>
        </Card>
        <Card className="project-approval-inbox__detail">
          <h2>{selected?.title ?? t("details")}</h2>
          {selected ? (
            <>
              <Tag>{t(selected.source)}</Tag>{" "}
              <Tag intent={selected.pending ? Intent.WARNING : Intent.NONE}>
                {statusLabel(selected)}
              </Tag>
              <p>
                {t("requester")}: {requester ?? "—"}
              </p>
              <p>
                {t("reference")}: {selected.id}
              </p>
              {selected.source === "ontology" ? (
                <>
                  <p>
                    {t("resources")}:{" "}
                    {selected.record.affectedResources
                      .map((resource) => resource.label ?? resource.id)
                      .join(", ")}
                  </p>
                  {selected.record.policyIssues.map((issue, index) => (
                    <p key={`${issue.code}:${index}`}>{issue.detail}</p>
                  ))}
                  {selected.record.publicationErrors?.length ? (
                    <Callout intent={Intent.WARNING}>
                      {selected.record.publicationErrors.map((error) => <p key={error}>{error}</p>)}
                    </Callout>
                  ) : null}
                  <a
                    href={ontologyReviewRoutePath(ontologyWorkspacePath(projectId), selected.id)}
                  >
                    {t("openModel")}
                  </a>
                </>
              ) : (
                <ProjectApprovalPayload value={selected.source === "platform" ? selected.record.payload : selected.record.parameters} detailsLabel={t("details")} />
              )}
              {selected.pending ? (
                <>
                  {selfReview && isAdmin ? (
                    <Callout intent={Intent.PRIMARY} icon="shield">
                      {i18n.t(
                        "controlPanel.approvals.adminSelfApprovalDescription",
                      )}
                    </Callout>
                  ) : null}
                  <FormGroup label={t("reason")}>
                    <TextArea
                      fill
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                    />
                  </FormGroup>
                  <Button
                    icon="cross"
                    outlined
                    intent={Intent.DANGER}
                    disabled={
                      saving ||
                      loading ||
                      (!reason.trim() && !isAdmin) ||
                      (selfReview && !isAdmin)
                    }
                    onClick={() => void decide("rejected")}
                  >
                    {t("reject")}
                  </Button>{" "}
                  <Button
                    icon="tick"
                    intent={Intent.SUCCESS}
                    disabled={
                      saving ||
                      loading ||
                      (!reason.trim() && !isAdmin) ||
                      (selfReview && !isAdmin)
                    }
                    onClick={() => void decide("approved")}
                  >
                    {t("approve")}
                  </Button>
                </>
              ) : (
                <p>{t("reviewed")}</p>
              )}
              {selected.source === "action" && selected.record.status === "approved" ? (
                <ProjectProposalExecution key={selected.id} projectId={projectId} proposal={selected.record} onChanged={() => setRevision(value => value + 1)} />
              ) : null}
              {selected.source === "ontology" && selected.record.canPublish ? (
                <Button
                  intent={Intent.PRIMARY}
                  disabled={saving || loading}
                  onClick={() => void publish()}
                >
                  {i18n.t("reviewChanges.publishApprovedWorkingState")}
                </Button>
              ) : null}
            </>
          ) : null}
        </Card>
      </div>
    </section>
  );
}
