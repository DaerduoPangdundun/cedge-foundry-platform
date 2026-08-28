// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import { Button, Icon, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type {
  PlatformApplicationAccessMode,
  PlatformApplicationAccessPolicy,
  PlatformApplicationAuditEvent,
  PlatformApplicationAuditSummary,
  PlatformApplicationSummary,
  PlatformApplicationVersionRef
} from "#shared/applications";
import type {
  WorkshopPublishedAppDetail,
  WorkshopPublishedAppRollbackRequest,
  WorkshopSharePolicy,
  WorkshopSharePolicyUpdateRequest
} from "#shared/workshop";
import { useI18n } from "../../../i18n/context";

export interface WorkshopShareTarget {
  app: PlatformApplicationSummary | null;
  appTitle: string;
  projectLabel: string;
  publishedAt?: string;
  publishedBy?: string;
  shareUrl: string;
  sourceRoute?: string;
  status: PlatformApplicationSummary["status"] | "published";
  version: number;
  access?: PlatformApplicationAccessPolicy;
  audit?: PlatformApplicationAuditSummary;
  auditTrail?: PlatformApplicationAuditEvent[];
  versionHistory?: PlatformApplicationVersionRef[];
}

export function WorkshopShareDialog({
  target,
  onClose,
  onRollbackVersion,
  onSharePolicyUpdate
}: {
  target: WorkshopShareTarget;
  onClose: () => void;
  onRollbackVersion?: (request: WorkshopPublishedAppRollbackRequest) => Promise<WorkshopPublishedAppDetail | null | undefined>;
  onSharePolicyUpdate?: (request: WorkshopSharePolicyUpdateRequest) => Promise<WorkshopSharePolicy | undefined>;
}) {
  const i18n = useI18n();
  const [copied, setCopied] = useState(false);
  const initialAccess = useMemo(() => accessPolicyForTarget(target), [target]);
  const [accessMode, setAccessMode] = useState<PlatformApplicationAccessMode>(initialAccess.mode);
  const [memberText, setMemberText] = useState(memberTextFromPolicy(initialAccess));
  const [accessSaving, setAccessSaving] = useState(false);
  const [accessNotice, setAccessNotice] = useState<string | null>(null);
  const [rollbackSavingVersion, setRollbackSavingVersion] = useState<number | null>(null);
  const [rollbackNotice, setRollbackNotice] = useState<string | null>(null);
  const publishedDate = formatPublishedDate(target.publishedAt, i18n.locale);
  const statusLabel = target.status === "published" ? i18n.status("published") : i18n.status(target.status);
  const memberCount = accessMode === "explicit_members" ? parseMemberText(memberText).length : initialAccess.members.length;
  const versionHistory = normalizedVersionHistory(target);
  const auditTrail = (target.auditTrail ?? []).slice().sort((left, right) => right.at.localeCompare(left.at)).slice(0, 6);

  useEffect(() => {
    setAccessMode(initialAccess.mode);
    setMemberText(memberTextFromPolicy(initialAccess));
    setAccessNotice(null);
  }, [initialAccess]);

  async function copyShareUrl() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(target.shareUrl);
      } else {
        copyTextFallback(target.shareUrl);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      copyTextFallback(target.shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  }

  function openSharedView() {
    const opened = window.open(target.shareUrl, "_blank", "noopener,noreferrer");
    if (opened) {
      opened.opener = null;
      return;
    }
    window.location.assign(target.shareUrl);
  }

  async function saveAccessPolicy() {
    if (!onSharePolicyUpdate) return;
    setAccessSaving(true);
    setAccessNotice(null);
    try {
      const updated = await onSharePolicyUpdate({
        mode: accessMode,
        members: accessMode === "explicit_members" ? parseMemberText(memberText) : []
      });
      if (updated) {
        setAccessMode(updated.mode);
        setMemberText(memberTextFromPolicy(updated));
      }
      setAccessNotice(i18n.t("workshop.share.accessSaved"));
    } catch (error) {
      setAccessNotice(error instanceof Error ? error.message : i18n.t("workshop.share.accessSaveFailed"));
    } finally {
      setAccessSaving(false);
    }
  }

  async function rollbackToVersion(version: number) {
    if (!onRollbackVersion || version === target.version) return;
    setRollbackSavingVersion(version);
    setRollbackNotice(null);
    try {
      await onRollbackVersion({ version });
      setRollbackNotice(i18n.t("workshop.share.rollbackSaved", { version: i18n.number(version) }));
    } catch (error) {
      setRollbackNotice(error instanceof Error ? error.message : i18n.t("workshop.share.rollbackFailed"));
    } finally {
      setRollbackSavingVersion(null);
    }
  }

  function auditEventLabel(eventType: string): string {
    if (eventType === "rolled_back") return i18n.t("workshop.share.auditRolledBack");
    if (eventType === "share_policy_updated") return i18n.t("workshop.share.auditSharePolicyUpdated");
    if (eventType === "published") return i18n.t("workshop.share.auditPublished");
    return eventType;
  }

  return (
    <div className="workshop-share-backdrop" onMouseDown={onClose}>
      <section
        aria-labelledby="workshop-share-title"
        aria-modal="true"
        className="workshop-share-dialog"
        onMouseDown={(event) => event.stopPropagation()}
        role="dialog"
      >
        <header className="workshop-share-dialog__header">
          <div>
            <span className="workshop-share-kicker">{i18n.t("workshop.share.publishedApp")}</span>
            <strong id="workshop-share-title">{i18n.t("workshop.share.title")}</strong>
          </div>
          <Button minimal small icon="cross" aria-label={i18n.t("common.close")} onClick={onClose} />
        </header>

        <div className="workshop-share-summary">
          <span className="workshop-share-app-icon"><Icon icon="application" /></span>
          <div>
            <strong>{target.appTitle}</strong>
            <small>{target.projectLabel}</small>
          </div>
          <Tag minimal intent={target.status === "published" ? "success" : "warning"}>{statusLabel}</Tag>
        </div>

        <div className="workshop-share-meta">
          <div>
            <span>{i18n.t("workshop.share.version")}</span>
            <strong>{i18n.t("common.version", { value: i18n.number(target.version) })}</strong>
          </div>
          <div>
            <span>{i18n.t("workshop.share.publishedBy")}</span>
            <strong>{target.publishedBy || i18n.t("workshop.home.localBuilder")}</strong>
          </div>
          <div>
            <span>{i18n.t("workshop.share.publishedAt")}</span>
            <strong>{publishedDate || i18n.t("common.notAvailable")}</strong>
          </div>
        </div>

        <section className="workshop-share-access">
          <Icon icon="lock" />
          <div>
            <strong>{i18n.t("workshop.share.accessProject")}</strong>
            <p>{i18n.t("workshop.share.accessDescription")}</p>
            <div className="workshop-share-access-controls">
              <label>
                <input
                  checked={accessMode === "project_members"}
                  name="workshop-share-access-mode"
                  type="radio"
                  value="project_members"
                  onChange={() => setAccessMode("project_members")}
                />
                <span>{i18n.t("workshop.share.accessModeProject")}</span>
              </label>
              <label>
                <input
                  checked={accessMode === "explicit_members"}
                  name="workshop-share-access-mode"
                  type="radio"
                  value="explicit_members"
                  onChange={() => setAccessMode("explicit_members")}
                />
                <span>{i18n.t("workshop.share.accessModeExplicit", { count: i18n.number(memberCount) })}</span>
              </label>
              {accessMode === "explicit_members" ? (
                <label className="workshop-share-member-field">
                  <span>{i18n.t("workshop.share.explicitMembersLabel")}</span>
                  <textarea
                    rows={4}
                    value={memberText}
                    placeholder={i18n.t("workshop.share.explicitMembersPlaceholder")}
                    onChange={(event) => setMemberText(event.currentTarget.value)}
                  />
                </label>
              ) : null}
              <div className="workshop-share-access-actions">
                <Button disabled={!onSharePolicyUpdate || accessSaving} icon="people" loading={accessSaving} onClick={() => { void saveAccessPolicy(); }} small>
                  {i18n.t("workshop.share.saveAccess")}
                </Button>
                {accessNotice ? <span>{accessNotice}</span> : null}
              </div>
              {target.audit?.lastEventAt ? (
                <small>{i18n.t("workshop.share.lastAccessUpdate", {
                  actor: target.audit.lastActor ?? i18n.t("common.notAvailable"),
                  time: formatPublishedDate(target.audit.lastEventAt, i18n.locale)
                })}</small>
              ) : null}
            </div>
          </div>
        </section>

        <section className="workshop-share-history">
          <header>
            <strong>{i18n.t("workshop.share.versionHistory")}</strong>
            <span>{i18n.t("workshop.share.versionHistoryCount", { count: i18n.number(versionHistory.length) })}</span>
          </header>
          <div className="workshop-share-history-list">
            {versionHistory.map((entry) => (
              <div className="workshop-share-history-row" key={entry.version}>
                <div>
                  <strong>{i18n.t("common.version", { value: i18n.number(entry.version) })}</strong>
                  <span>
                    {formatPublishedDate(entry.publishedAt, i18n.locale)} / {entry.publishedBy}
                    {entry.restoredFromVersion ? ` / ${i18n.t("workshop.share.restoredFrom", { version: i18n.number(entry.restoredFromVersion) })}` : ""}
                  </span>
                </div>
                {entry.version === target.version ? (
                  <Tag minimal intent="success">{i18n.t("workshop.share.currentVersion")}</Tag>
                ) : (
                  <Button
                    disabled={!onRollbackVersion || rollbackSavingVersion !== null}
                    icon="history"
                    loading={rollbackSavingVersion === entry.version}
                    onClick={() => { void rollbackToVersion(entry.version); }}
                    small
                  >
                    {i18n.t("workshop.share.rollbackToVersion")}
                  </Button>
                )}
              </div>
            ))}
          </div>
          {rollbackNotice ? <small>{rollbackNotice}</small> : null}
        </section>

        <section className="workshop-share-audit">
          <header>
            <strong>{i18n.t("workshop.share.auditLog")}</strong>
            <span>{i18n.t("workshop.share.auditCount", { count: i18n.number(target.audit?.events ?? auditTrail.length) })}</span>
          </header>
          {auditTrail.length ? (
            <div className="workshop-share-audit-list">
              {auditTrail.map((event) => (
                <div className="workshop-share-audit-row" key={event.eventId}>
                  <Icon icon={auditIcon(event.eventType)} />
                  <div>
                    <strong>{auditEventLabel(event.eventType)}</strong>
                    <span>{formatPublishedDate(event.at, i18n.locale)} / {event.actor}</span>
                    {event.message ? <small>{event.message}</small> : null}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p>{i18n.t("workshop.share.auditEmpty")}</p>
          )}
        </section>

        <label className="workshop-share-link-field">
          <span>{i18n.t("workshop.share.linkLabel")}</span>
          <span className="workshop-share-link-row">
            <input readOnly value={target.shareUrl} />
            <Button icon={copied ? "tick" : "clipboard"} intent={copied ? "success" : undefined} onClick={() => { void copyShareUrl(); }} small>
              {copied ? i18n.t("workshop.share.copied") : i18n.t("workshop.share.copyLink")}
            </Button>
          </span>
        </label>

        {target.sourceRoute ? (
          <div className="workshop-share-route">
            <Icon icon="data-lineage" />
            <span>{target.sourceRoute}</span>
          </div>
        ) : null}

        <footer className="workshop-share-dialog__footer">
          <Button onClick={onClose}>{i18n.t("common.close")}</Button>
          <Button intent="primary" icon="play" onClick={openSharedView}>
            {i18n.t("workshop.share.openView")}
          </Button>
        </footer>
      </section>
    </div>
  );
}

function normalizedVersionHistory(target: WorkshopShareTarget): PlatformApplicationVersionRef[] {
  const versions = target.versionHistory?.length
    ? target.versionHistory
    : [{
        version: target.version,
        publishedAt: target.publishedAt ?? new Date().toISOString(),
        publishedBy: target.publishedBy ?? "local-builder",
        producerVersion: target.version
      }];
  return versions.slice().sort((left, right) => right.version - left.version);
}

function auditIcon(eventType: string) {
  if (eventType === "rolled_back") return "history";
  if (eventType === "share_policy_updated") return "people";
  return "cloud-upload";
}

function accessPolicyForTarget(target: WorkshopShareTarget): PlatformApplicationAccessPolicy {
  return target.access ?? {
    mode: "project_members",
    inheritedProjectAccess: true,
    members: [],
    updatedAt: target.publishedAt ?? new Date().toISOString(),
    updatedBy: target.publishedBy ?? "local-builder"
  };
}

function memberTextFromPolicy(policy: PlatformApplicationAccessPolicy): string {
  return policy.members
    .map((member) => member.displayName ? `${member.principalId} | ${member.displayName}` : member.principalId)
    .join("\n");
}

function parseMemberText(value: string): Array<{ principalId: string; displayName?: string; role: "viewer" }> {
  const members = new Map<string, { principalId: string; displayName?: string; role: "viewer" }>();
  for (const rawLine of value.split(/\r?\n|,/)) {
    const [principalPart, displayNamePart] = rawLine.split("|");
    const principalId = principalPart?.trim();
    if (!principalId) continue;
    members.set(principalId.toLowerCase(), {
      principalId,
      ...(displayNamePart?.trim() ? { displayName: displayNamePart.trim() } : {}),
      role: "viewer"
    });
  }
  return [...members.values()];
}

function formatPublishedDate(value: string | undefined, locale: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
}

function copyTextFallback(value: string) {
  const textArea = document.createElement("textarea");
  textArea.value = value;
  textArea.setAttribute("readonly", "");
  textArea.style.position = "fixed";
  textArea.style.left = "-9999px";
  document.body.appendChild(textArea);
  textArea.select();
  document.execCommand("copy");
  document.body.removeChild(textArea);
}
