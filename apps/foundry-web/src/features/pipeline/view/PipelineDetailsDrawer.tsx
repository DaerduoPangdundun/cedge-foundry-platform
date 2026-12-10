import {
  Button,
  Callout,
  Classes,
  Drawer,
  FormGroup,
  Icon,
  InputGroup,
  NonIdealState,
  Spinner,
  Tag,
  TextArea
} from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type { I18nApi } from "../../../i18n";
import { projectCanWriteResources, projectEffectiveRole } from "../../../shared/project-records";
import type { PipelineWorkspaceResourceVersion } from "../controllers/usePipelineWorkspaceRemote";
import {
  loadPipelineDetails,
  pipelineGovernedOutputMarkings,
  pipelineResourceDescription,
  savePipelineDescription,
  type PipelineDetailsRecord
} from "../clients/pipelineDetailsClient";
import "./PipelineDetailsDrawer.css";

export function PipelineDetailsDrawer({
  i18n,
  isOpen,
  location,
  pipelineId,
  projectId,
  onClose,
  onResourceMetadataSaved
}: {
  i18n: I18nApi;
  isOpen: boolean;
  location: string;
  pipelineId: string;
  projectId: string;
  onClose: () => void;
  onResourceMetadataSaved?: (version: PipelineWorkspaceResourceVersion, previousUpdatedAt: string) => void;
}) {
  const [record, setRecord] = useState<PipelineDetailsRecord | null>(null);
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [manualCopyUrl, setManualCopyUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!copied) return undefined;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    if (!isOpen || !projectId || !pipelineId) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void loadPipelineDetails(projectId, pipelineId, controller.signal)
      .then((next) => {
        setRecord(next);
        setDescription(pipelineResourceDescription(next.resource.metadata));
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        setError(reason instanceof Error ? reason.message : i18n.t("pipeline.details.loadFailed"));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [i18n, isOpen, pipelineId, projectId]);

  const canEdit = record ? projectCanWriteResources(record.project) : false;
  const effectiveProjectRole = record ? projectEffectiveRole(record.project) : "viewer";
  const descriptionDirty = Boolean(
    record && description.trim() !== pipelineResourceDescription(record.resource.metadata).trim()
  );
  const members = useMemo(
    () => [...(record?.project.members ?? [])].sort((left, right) =>
      left.role.localeCompare(right.role) || (left.displayName ?? left.principalId)
        .localeCompare(right.displayName ?? right.principalId)),
    [record]
  );
  const governedOutputMarkings = useMemo(
    () => pipelineGovernedOutputMarkings(record?.resource.metadata),
    [record?.resource.metadata]
  );
  const formatter = useMemo(() => new Intl.DateTimeFormat(i18n.locale, {
    dateStyle: "medium",
    timeStyle: "short"
  }), [i18n.locale]);
  const modifiedAt = useMemo(() => {
    if (!record?.resource.updatedAt) return "";
    return formatter.format(new Date(record.resource.updatedAt));
  }, [formatter, record?.resource.updatedAt]);

  async function handleSaveDescription() {
    if (!record || !canEdit || !descriptionDirty) return;
    setSaving(true);
    setError(null);
    try {
      const next = await savePipelineDescription(record, description);
      const { projectId, resourceId, updatedAt } = next.resource;
      onResourceMetadataSaved?.({ projectId, resourceId, updatedAt }, record.resource.updatedAt);
      setRecord(next);
      setDescription(pipelineResourceDescription(next.resource.metadata));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : i18n.t("pipeline.details.saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  async function handleCopyLink() {
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      setManualCopyUrl(null);
      setCopied(true);
    } catch {
      setCopied(false);
      setManualCopyUrl(url);
    }
  }

  return (
    <Drawer
      className="pipeline-details-drawer"
      hasBackdrop
      icon="info-sign"
      isOpen={isOpen}
      onClose={onClose}
      position="right"
      portalClassName="pipeline-details-drawer-portal"
      size="min(420px, 100vw)"
      title={i18n.t("pipeline.details.title")}
    >
      <div className={`${Classes.DRAWER_BODY} pipeline-details-drawer__body`}>
        {loading ? (
          <div className="pipeline-details-drawer__loading">
            <Spinner size={28} />
            <span>{i18n.t("pipeline.details.loading")}</span>
          </div>
        ) : error && !record ? (
          <NonIdealState
            description={error}
            icon="error"
            title={i18n.t("pipeline.details.loadFailed")}
          />
        ) : record ? (
          <>
            <header className="pipeline-details-drawer__header">
              <div>
                <span className="pipeline-details-drawer__eyebrow">{i18n.t("pipeline.title")}</span>
                <h2>{record.resource.name}</h2>
              </div>
              <Tag minimal>{record.resource.status}</Tag>
            </header>

            {error ? <Callout intent="danger">{error}</Callout> : null}

            <section>
              <FormGroup
                helperText={canEdit
                  ? i18n.t("pipeline.details.descriptionHelp")
                  : i18n.t("pipeline.details.readOnly")}
                label={i18n.t("pipeline.details.description")}
              >
                <TextArea
                  aria-label={i18n.t("pipeline.details.description")}
                  disabled={!canEdit}
                  fill
                  maxLength={10_000}
                  onChange={(event) => setDescription(event.currentTarget.value)}
                  placeholder={i18n.t("pipeline.details.descriptionPlaceholder")}
                  value={description}
                />
              </FormGroup>
              <Button
                disabled={!canEdit || !descriptionDirty}
                intent="primary"
                loading={saving}
                onClick={() => void handleSaveDescription()}
              >
                {i18n.t("pipeline.details.saveDescription")}
              </Button>
            </section>

            <section>
              <div className="pipeline-details-drawer__section-title">
                <h3>{i18n.t("pipeline.details.access")}</h3>
                <Tag intent={effectiveProjectRole === "viewer" ? "none" : "primary"} minimal>
                  {i18n.t(`pipeline.details.role.${effectiveProjectRole}`)}
                </Tag>
              </div>
              <Callout icon="shield">
                {i18n.t("pipeline.details.inheritedAccess", { project: record.project.name })}
              </Callout>
              <div className="pipeline-details-drawer__access-requirements">
                <strong>{i18n.t("pipeline.details.accessRequirements")}</strong>
                <span>{i18n.t("pipeline.details.noSeparateFileRequirements")}</span>
                <div>
                  <small>{i18n.t("pipeline.details.governedOutputMarkings")}</small>
                  <div className="pipeline-details-drawer__markings">
                    {governedOutputMarkings.length
                      ? governedOutputMarkings.map((marking) => (
                        <Tag icon="tag" key={marking} minimal>{marking}</Tag>
                      ))
                      : <Tag minimal>{i18n.t("pipeline.details.noOutputMarkings")}</Tag>}
                  </div>
                </div>
              </div>
              <strong>{i18n.t("pipeline.details.collaborators")}</strong>
              <div className="pipeline-details-drawer__members">
                {members.map((member) => (
                  <div className="pipeline-details-drawer__member" key={member.principalId}>
                    <Icon icon="user" />
                    <span>
                      <strong>{member.displayName ?? member.principalId}</strong>
                      <small>{member.principalId}</small>
                      <small>
                        {i18n.t("pipeline.details.collaboratorAdded", {
                          actor: member.addedBy,
                          time: formatter.format(new Date(member.addedAt))
                        })}
                      </small>
                    </span>
                    <Tag minimal>{i18n.t(`pipeline.details.role.${member.role}`)}</Tag>
                  </div>
                ))}
              </div>
            </section>

            <section>
              <h3>{i18n.t("pipeline.details.metadata")}</h3>
              <dl className="pipeline-details-drawer__metadata">
                <div>
                  <dt>{i18n.t("pipeline.details.location")}</dt>
                  <dd>{location}</dd>
                </div>
                <div>
                  <dt>{i18n.t("pipeline.details.modified")}</dt>
                  <dd>{modifiedAt}</dd>
                </div>
                <div>
                  <dt>{i18n.t("pipeline.details.modifiedBy")}</dt>
                  <dd>{record.resource.updatedBy}</dd>
                </div>
                <div>
                  <dt>{i18n.t("pipeline.details.resourceId")}</dt>
                  <dd className="pipeline-details-drawer__resource-id">{record.resource.resourceId}</dd>
                </div>
              </dl>
            </section>

            <section>
              <h3>{i18n.t("pipeline.details.share")}</h3>
              <p>{i18n.t("pipeline.details.shareHelp")}</p>
              <Button icon={copied ? "tick" : "link"} onClick={() => void handleCopyLink()}>
                {copied ? i18n.t("pipeline.details.linkCopied") : i18n.t("pipeline.details.copyLink")}
              </Button>
              {manualCopyUrl ? (
                <FormGroup label={i18n.t("pipeline.details.copyManually")}>
                  <InputGroup
                    aria-label={i18n.t("pipeline.details.copyManually")}
                    onFocus={(event) => event.currentTarget.select()}
                    readOnly
                    value={manualCopyUrl}
                  />
                </FormGroup>
              ) : null}
            </section>
          </>
        ) : null}
      </div>
    </Drawer>
  );
}
