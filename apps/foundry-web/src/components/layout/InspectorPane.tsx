import { useEffect, useRef, useState } from "react";
import { Button, Divider, Icon, Tag } from "@blueprintjs/core";
import type { BusinessCapabilityValidationResult } from "#shared/business-capability";
import type {
  PlatformApplicationAssetReference,
  PlatformApplicationDependency,
  PlatformApplicationDependencyKind,
  PlatformApplicationDetail,
  PlatformApplicationSummary,
  PlatformApplicationVersionRef
} from "#shared/applications";
import { BusinessCapabilityList } from "../BusinessCapabilityList";
import type { I18nApi } from "../../i18n";
import { useI18n } from "../../i18n/context";
import { localizedText } from "../../shared/localized-text";
import type { RuntimeBusinessCapability, Selection } from "../../shared/types";
import { apiFetch, apiGet, platformApiPath } from "../../shared/api";
import {
  projectIdFromWorkspaceUrl,
  workspaceHistoryStateWithProjectId,
  workspacePathWithoutProjectId
} from "../../shared/workspace-route-state";
import {
  INSPECTOR_AGENT_STREAM_MAX_RETRY_COUNT,
  inspectorAgentStreamIntent,
  inspectorAgentStreamRetryPlan
} from "./inspectorAgentStream";
import {
  agentDiagnosticProgressActionExecutionRouteAnchor,
  agentDiagnosticProgressActionRunnerAuditPacket,
  agentDiagnosticProgressActionRunnerResultFollowUp,
  agentDiagnosticProgressActionRunnerResultPacket,
  agentDiagnosticProgressActionRunnerResultRouteAnchor,
  agentDiagnosticProgressActionRunnerResultSummary,
  agentDiagnosticProgressActionRunnerPlan,
  parseAgentDiagnosticProgressActionExecutionPacket,
  parseAgentDiagnosticProgressActionRunnerFollowUpPacket,
  parseAgentDiagnosticProgressActionRunnerResultPacket,
  serializeAgentDiagnosticProgressActionExecutionPacket,
  serializeAgentDiagnosticProgressActionRunnerAuditPacket,
  serializeAgentDiagnosticProgressActionRunnerResultPacket,
  type AgentStudioDiagnosticProgressActionExecutionPacket,
  type AgentStudioDiagnosticProgressActionRunnerFollowUpPacket,
  type AgentStudioDiagnosticProgressActionRunnerResultPacket
} from "../../shared/agent-studio-diagnostic-focus";

type InspectorRow = {
  label: string;
  value: string;
};

type InspectorPaneProps = {
  businessCapabilities: RuntimeBusinessCapability[];
  businessCapabilityValidation?: BusinessCapabilityValidationResult;
  onClose: () => void;
  onSelect: (selection: Selection) => void;
  selectedRows: InspectorRow[];
  selection: Selection;
};

type InspectablePlatformApplication = PlatformApplicationSummary & Partial<Pick<PlatformApplicationDetail, "dependencies" | "versionHistory" | "producerDetailRoute">>;

export function InspectorPane({
  businessCapabilities,
  businessCapabilityValidation,
  onClose,
  onSelect,
  selectedRows,
  selection
}: InspectorPaneProps) {
  const i18n = useI18n();

  if (!selection) return null;
  const selectedCapability = selection.type === "businessCapability" ? asBusinessCapability(selection.payload) : null;
  const selectedCapabilityTitle = selectedCapability ? localizedText(selectedCapability.title, i18n.locale) ?? selectedCapability.id : null;
  const selectedApplication = selection.type === "platformApplication" ? asPlatformApplication(selection.payload) : null;
  const selectedAgentDiagnosticEvidence = agentDiagnosticEvidence(selection, i18n);
  const selectedCapabilityIssues = selectedCapability
    ? businessCapabilityValidation?.issues.filter((issue) => issue.capabilityId === selectedCapability.id) ?? []
    : [];
  const selectedTitle = selectedCapabilityTitle ?? selectedApplication?.title ?? selection.id;

  return (
    <aside className="inspector-pane">
      <div className="inspector-header">
        <div>
          <div className="eyebrow">{i18n.t("inspector.title")}</div>
          <h2>{selectedTitle}</h2>
        </div>
        <div className="inspector-header__actions">
          <Tag minimal>{selection?.type ?? i18n.t("inspector.summary")}</Tag>
          <Button
            aria-label={i18n.t("inspector.title")}
            icon="cross"
            minimal
            onClick={onClose}
            title={i18n.t("inspector.title")}
          />
        </div>
      </div>
      <Divider />
      <div className="inspector-summary">
        <Tag minimal icon="selection">
          {i18n.t("inspector.selected")}
        </Tag>
        <Tag minimal>{selection.type}</Tag>
      </div>
      <section className="inspector-card">
        <div className="inspector-section-heading">
          <Icon icon="properties" />
          <strong>{i18n.t("inspector.keyFacts")}</strong>
        </div>
        <dl className="inspector-facts">
          {selectedRows.map((row) => (
            <div key={row.label}>
              <dt>{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>
      </section>
      {selectedApplication ? (
        <PlatformApplicationDetailCard app={selectedApplication} onSelect={onSelect} />
      ) : null}
      {selectedAgentDiagnosticEvidence ? (
        <AgentDiagnosticEvidenceCard evidence={selectedAgentDiagnosticEvidence} onSelect={onSelect} />
      ) : null}
      {selectedCapability ? (
        <BusinessCapabilityDetail capability={selectedCapability} issues={selectedCapabilityIssues} />
      ) : selectedAgentDiagnosticEvidence ? null : (
        <BusinessCapabilityList
          capabilities={businessCapabilities}
          compact
          title={i18n.t("businessCapabilities.related")}
          validation={businessCapabilityValidation}
          onSelect={onSelect}
        />
      )}
    </aside>
  );
}

type AgentDiagnosticEvidence = {
  autoSubscribe?: boolean;
  bodyPreview?: string;
  title: string;
  icon: string;
  jobRouteAnchor?: string;
  progressPath?: string;
  progressRouteAnchor?: string;
  refreshPath?: string;
  artifactBodyPath?: string;
  providerAlertRefreshPath?: string;
  progressExecutionPacket?: AgentStudioDiagnosticProgressActionExecutionPacket;
  progressRunnerFollowUpPacket?: AgentStudioDiagnosticProgressActionRunnerFollowUpPacket;
  progressRunnerResultPacket?: AgentStudioDiagnosticProgressActionRunnerResultPacket;
  streamLatestEventId?: string;
  subscriptionPath?: string;
  streamPath?: string;
  status?: string;
  rows: InspectorRow[];
  rawId?: string;
  queueItemId?: string;
  sourcePayload?: Record<string, unknown>;
  actions: AgentDiagnosticEvidenceAction[];
};

type AgentDiagnosticEvidenceAction = {
  id: string;
  label: string;
  icon: string;
  copyText?: string;
  routeAnchor?: string;
  artifactBodyPath?: string;
  progressPath?: string;
  providerAlertRefreshPath?: string;
  refreshPath?: string;
  subscriptionPath?: string;
  streamPath?: string;
  selection?: NonNullable<Selection>;
};

function recordValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function textValue(record: Record<string, unknown> | null, ...keys: string[]): string | undefined {
  if (!record) return undefined;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" || typeof value === "boolean") return String(value);
  }
  return undefined;
}

function booleanValue(record: Record<string, unknown> | null, key: string): boolean | undefined {
  if (!record) return undefined;
  const value = record[key];
  return typeof value === "boolean" ? value : undefined;
}

function progressExecutionPacketValue(record: Record<string, unknown> | null): AgentStudioDiagnosticProgressActionExecutionPacket | undefined {
  const runnerHandoff = recordValue(recordValue(record?.progress)?.runnerHandoff);
  const validation = parseAgentDiagnosticProgressActionExecutionPacket(
    record?.diagnosticProgressExecutionPacket ?? runnerHandoff?.executionPacket
  );
  return validation.ok ? validation.packet : undefined;
}

function progressRunnerResultPacketValue(record: Record<string, unknown> | null): AgentStudioDiagnosticProgressActionRunnerResultPacket | undefined {
  const runnerHandoff = recordValue(recordValue(record?.progress)?.runnerHandoff);
  const validation = parseAgentDiagnosticProgressActionRunnerResultPacket(
    record?.diagnosticProgressRunnerResultPacket ?? runnerHandoff?.resultPacket
  );
  return validation.ok ? validation.packet : undefined;
}

function progressRunnerFollowUpPacketValue(record: Record<string, unknown> | null): AgentStudioDiagnosticProgressActionRunnerFollowUpPacket | undefined {
  const runnerHandoff = recordValue(recordValue(record?.progress)?.runnerHandoff);
  const validation = parseAgentDiagnosticProgressActionRunnerFollowUpPacket(
    record?.diagnosticProgressRunnerFollowUpPacket ?? runnerHandoff?.followUpPacket
  );
  return validation.ok ? validation.packet : undefined;
}

function percentValue(value: unknown): string | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return `${Math.round(value * 100)}%`;
}

function jsonPreview(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  try {
    const rendered = JSON.stringify(value, null, 2);
    return rendered.length > 4000 ? `${rendered.slice(0, 4000)}\n…` : rendered;
  } catch {
    return undefined;
  }
}

function row(label: string, value: string | undefined): InspectorRow | null {
  return value ? { label, value } : null;
}

function compactRows(rows: Array<InspectorRow | null>): InspectorRow[] {
  return rows.filter((item): item is InspectorRow => Boolean(item));
}

function copyAction(id: string, label: string, copyText?: string): AgentDiagnosticEvidenceAction | null {
  return copyText ? { id, label, icon: "clipboard", copyText } : null;
}

function routeAction(id: string, label: string, routeAnchor?: string): AgentDiagnosticEvidenceAction | null {
  return routeAnchor ? { id, label, icon: "share", routeAnchor } : null;
}

function absoluteRouteAnchor(routeAnchor: string): string {
  if (typeof window === "undefined") return routeAnchor;
  const url = new URL(window.location.href);
  const anchor = new URL(routeAnchor, url.origin + url.pathname);
  return `${url.origin}${workspacePathWithoutProjectId(`${url.pathname}${anchor.search}${anchor.hash}`)}`;
}

function selectionAction(id: string, label: string, icon: string, selection?: NonNullable<Selection>): AgentDiagnosticEvidenceAction | null {
  return selection ? { id, label, icon, selection } : null;
}

function refreshAction(i18n: I18nApi, refreshPath?: string): AgentDiagnosticEvidenceAction | null {
  return refreshPath
    ? {
        id: "refresh",
        label: i18n.t("inspector.agentDiagnostic.refreshEvidence"),
        icon: "refresh",
        refreshPath
      }
    : null;
}

function providerAlertRefreshAction(i18n: I18nApi, refreshPath?: string): AgentDiagnosticEvidenceAction | null {
  return refreshPath
    ? {
        id: "refresh-provider-alert",
        label: i18n.t("inspector.agentDiagnostic.refreshAlert"),
        icon: "refresh",
        providerAlertRefreshPath: refreshPath
      }
    : null;
}

function progressAction(i18n: I18nApi, progressPath?: string): AgentDiagnosticEvidenceAction | null {
  return progressPath
    ? {
        id: "refresh-progress",
        label: i18n.t("inspector.agentDiagnostic.refreshProgress"),
        icon: "timeline-events",
        progressPath
      }
    : null;
}

function artifactBodyAction(i18n: I18nApi, artifactBodyPath?: string): AgentDiagnosticEvidenceAction | null {
  return artifactBodyPath
    ? {
        id: "refresh-artifact-body",
        label: i18n.t("inspector.agentDiagnostic.refreshArtifactBody"),
        icon: "document-open",
        artifactBodyPath
      }
    : null;
}

function streamAction(i18n: I18nApi, streamPath?: string): AgentDiagnosticEvidenceAction | null {
  return streamPath
    ? {
        id: "poll-progress-stream",
        label: i18n.t("inspector.agentDiagnostic.pollProgressStream"),
        icon: "pulse",
        streamPath
      }
    : null;
}

function subscriptionAction(
  i18n: I18nApi,
  subscriptionPath: string | undefined,
  activeSubscriptionPath: string | null
): AgentDiagnosticEvidenceAction | null {
  return subscriptionPath
    ? {
        id: activeSubscriptionPath === subscriptionPath ? "stop-progress-stream" : "start-progress-stream",
        label: activeSubscriptionPath === subscriptionPath
          ? i18n.t("inspector.agentDiagnostic.stopProgressStream")
          : i18n.t("inspector.agentDiagnostic.startProgressStream"),
        icon: activeSubscriptionPath === subscriptionPath ? "stop" : "play",
        subscriptionPath
      }
    : null;
}

function agentDiagnosticEvidence(selection: NonNullable<Selection>, i18n: I18nApi): AgentDiagnosticEvidence | null {
  const payload = recordValue(selection.payload);
  if (!payload) return null;
  const refreshPath = textValue(payload, "diagnosticRefreshPath");
  const providerAlertRefreshPath = textValue(payload, "diagnosticProviderAlertRefreshPath");
  const artifactBodyPath = textValue(payload, "diagnosticArtifactBodyPath");
  const progressPath = textValue(payload, "diagnosticProgressPath");
  const streamPath = textValue(payload, "diagnosticProgressStreamPath");
  const subscriptionPath = textValue(payload, "diagnosticProgressSubscriptionPath");
  const jobRouteAnchor = textValue(payload, "diagnosticJobRouteAnchor");
  const progressRouteAnchor = textValue(payload, "diagnosticProgressRouteAnchor");
  const progressCursor = recordValue(payload.diagnosticProgressCursor);
  const streamLatestEventId = textValue(progressCursor, "latestEventId") ?? textValue(payload, "diagnosticProgressEventId");
  const autoSubscribe = booleanValue(payload, "diagnosticProgressAutoSubscribe");
  const progressExecutionPacket = progressExecutionPacketValue(payload);
  const progressRunnerResultPacket = progressRunnerResultPacketValue(payload);
  const progressRunnerFollowUpPacket = progressRunnerFollowUpPacketValue(payload);
  const progressExecutionRouteAnchor = progressExecutionPacket ? agentDiagnosticProgressActionExecutionRouteAnchor(progressExecutionPacket) : undefined;
  const progressRunnerResultRouteAnchor = progressRunnerResultPacket ? agentDiagnosticProgressActionRunnerResultRouteAnchor(progressRunnerResultPacket) : undefined;
  const progressExecutionRunnerPlan = progressExecutionPacket ? agentDiagnosticProgressActionRunnerPlan(progressExecutionPacket) : undefined;
  const progressRunnerResultFollowUp = progressRunnerFollowUpPacket?.followUp ?? (progressRunnerResultPacket ? agentDiagnosticProgressActionRunnerResultFollowUp(progressRunnerResultPacket) : undefined);
  const progressRunnerResultFollowUpTarget = progressRunnerResultFollowUp?.targetPath ?? progressRunnerResultFollowUp?.routeAnchor;
  if (selection.type === "agentJob") {
    const progress = recordValue(payload.progress);
    const jobId = textValue(payload, "jobId") ?? selection.id;
    return {
      title: i18n.t("inspector.agentDiagnostic.job"),
      icon: "briefcase",
      jobRouteAnchor,
      autoSubscribe,
      artifactBodyPath,
      progressPath,
      progressRouteAnchor,
      progressExecutionPacket,
      progressRunnerFollowUpPacket,
      progressRunnerResultPacket,
      providerAlertRefreshPath,
      refreshPath,
      streamLatestEventId,
      subscriptionPath,
      streamPath,
      status: textValue(payload, "status"),
      rawId: jobId,
      sourcePayload: payload,
      rows: compactRows([
        row(i18n.t("inspector.identifier"), jobId),
        row(i18n.t("inspector.agentDiagnostic.agent"), textValue(payload, "agentId")),
        row(i18n.t("table.kind"), textValue(payload, "jobType")),
        row(i18n.t("table.status"), textValue(payload, "status")),
        row(i18n.t("inspector.agentDiagnostic.stage"), textValue(progress, "stage")),
        row(i18n.t("inspector.agentDiagnostic.runnerIntent"), progressExecutionPacket ? `${progressExecutionPacket.intent.transport}: ${progressExecutionPacket.intent.targetPath}` : undefined),
        row(i18n.t("inspector.agentDiagnostic.runnerPreflight"), progressExecutionPacket ? progressExecutionPacket.preflight.ok ? "ok" : progressExecutionPacket.preflight.reasons.join(", ") : undefined),
        row(i18n.t("inspector.agentDiagnostic.runnerPlan"), progressExecutionRunnerPlan?.kind),
        row(i18n.t("inspector.agentDiagnostic.runnerResult"), progressRunnerResultPacket ? agentDiagnosticProgressActionRunnerResultSummary(progressRunnerResultPacket) : undefined),
        row(i18n.t("inspector.agentDiagnostic.runnerFollowUp"), progressRunnerResultFollowUp ? `${progressRunnerResultFollowUp.action}: ${progressRunnerResultFollowUpTarget ?? progressRunnerResultFollowUp.reason}` : undefined),
        row(i18n.t("inspector.agentDiagnostic.worker"), textValue(payload, "workerId")),
        row(i18n.t("inspector.agentDiagnostic.leaseUntil"), textValue(payload, "leaseUntil")),
        row(i18n.t("inspector.agentDiagnostic.updated"), textValue(payload, "updatedAt")),
        row(i18n.t("inspector.agentDiagnostic.error"), textValue(payload, "error"))
      ]),
      actions: compactActions([
        routeAction("open-job-route", i18n.t("inspector.agentDiagnostic.openJobRoute"), jobRouteAnchor),
        copyAction("copy-job-route", i18n.t("inspector.agentDiagnostic.copyJobRoute"), jobRouteAnchor ? absoluteRouteAnchor(jobRouteAnchor) : undefined),
        routeAction("open-progress-route", i18n.t("inspector.agentDiagnostic.openProgressRoute"), progressRouteAnchor),
        copyAction("copy-progress-route", i18n.t("inspector.agentDiagnostic.copyProgressRoute"), progressRouteAnchor ? absoluteRouteAnchor(progressRouteAnchor) : undefined),
        copyAction("copy-runner-execution", i18n.t("inspector.agentDiagnostic.copyRunnerExecution"), progressExecutionPacket ? serializeAgentDiagnosticProgressActionExecutionPacket(progressExecutionPacket) : undefined),
        copyAction("copy-runner-audit", i18n.t("inspector.agentDiagnostic.copyRunnerAudit"), progressExecutionPacket ? serializeAgentDiagnosticProgressActionRunnerAuditPacket(agentDiagnosticProgressActionRunnerAuditPacket(progressExecutionPacket)) : undefined),
        copyAction("copy-runner-result", i18n.t("inspector.agentDiagnostic.copyRunnerResult"), progressExecutionPacket ? serializeAgentDiagnosticProgressActionRunnerResultPacket(progressRunnerResultPacket ?? agentDiagnosticProgressActionRunnerResultPacket(agentDiagnosticProgressActionRunnerAuditPacket(progressExecutionPacket))) : undefined),
        copyAction("copy-runner-result-route", i18n.t("inspector.agentDiagnostic.copyRunnerResultRoute"), progressRunnerResultRouteAnchor ? absoluteRouteAnchor(progressRunnerResultRouteAnchor) : undefined),
        copyAction("copy-runner-follow-up", i18n.t("inspector.agentDiagnostic.copyRunnerFollowUp"), progressRunnerResultFollowUpTarget ? (progressRunnerResultFollowUp?.transport === "route" ? absoluteRouteAnchor(progressRunnerResultFollowUpTarget) : progressRunnerResultFollowUpTarget) : undefined),
        copyAction("copy-runner-execution-route", i18n.t("inspector.agentDiagnostic.copyRunnerExecutionRoute"), progressExecutionRouteAnchor ? absoluteRouteAnchor(progressExecutionRouteAnchor) : undefined),
        refreshAction(i18n, refreshPath),
        progressAction(i18n, progressPath),
        streamAction(i18n, streamPath),
        copyAction("copy-job-id", i18n.t("inspector.agentDiagnostic.copyEvidenceId"), jobId)
      ])
    };
  }
  if (selection.type === "agentProviderUsageAlert") {
    const alertId = textValue(payload, "alertId") ?? selection.id;
    return {
      title: i18n.t("inspector.agentDiagnostic.providerAlert"),
      icon: "warning-sign",
      jobRouteAnchor,
      artifactBodyPath,
      progressPath,
      progressRouteAnchor,
      providerAlertRefreshPath,
      refreshPath,
      streamLatestEventId,
      subscriptionPath,
      streamPath,
      status: percentValue(payload.usageRatio),
      rawId: alertId,
      sourcePayload: payload,
      rows: compactRows([
        row(i18n.t("inspector.identifier"), alertId),
        row(i18n.t("inspector.agentDiagnostic.agent"), textValue(payload, "agentId")),
        row(i18n.t("inspector.agentDiagnostic.reason"), textValue(payload, "reason")),
        row(i18n.t("inspector.agentDiagnostic.usage"), percentValue(payload.usageRatio)),
        row(i18n.t("inspector.agentDiagnostic.used"), textValue(payload, "used")),
        row(i18n.t("inspector.agentDiagnostic.limit"), textValue(payload, "limit")),
        row(i18n.t("inspector.agentDiagnostic.provider"), textValue(payload, "provider")),
        row(i18n.t("inspector.agentDiagnostic.model"), textValue(payload, "model")),
        row(i18n.t("inspector.agentDiagnostic.resetAt"), textValue(payload, "resetAt"))
      ]),
      actions: compactActions([
        refreshAction(i18n, refreshPath),
        providerAlertRefreshAction(i18n, providerAlertRefreshPath),
        copyAction("copy-alert-id", i18n.t("inspector.agentDiagnostic.copyEvidenceId"), alertId)
      ])
    };
  }
  if (selection.type === "agentRuntimeDynamicNodeQueueItem" || selection.type === "agentRuntimeDynamicNodeTerminalEvidence") {
    const claim = recordValue(payload.claim);
    const standaloneExecution = recordValue(payload.standaloneExecution);
    const terminal = selection.type === "agentRuntimeDynamicNodeTerminalEvidence";
    const queueItemId = textValue(payload, "queueItemId") ?? selection.id;
    const ownerJobId = textValue(payload, "jobId", "ownerJobId");
    const storage = textValue(payload, "storage");
    return {
      title: terminal ? i18n.t("inspector.agentDiagnostic.terminalEvidence") : i18n.t("inspector.agentDiagnostic.dynamicQueueItem"),
      icon: terminal ? "history" : "flow-branch",
      jobRouteAnchor,
      artifactBodyPath,
      progressPath,
      progressRouteAnchor,
      providerAlertRefreshPath,
      refreshPath,
      streamLatestEventId,
      subscriptionPath,
      streamPath,
      status: textValue(payload, "status") ?? (textValue(payload, "claimed") === "true" ? "claimed" : textValue(payload, "executable") === "true" ? "executable" : "queued"),
      rawId: queueItemId,
      queueItemId,
      sourcePayload: payload,
      rows: compactRows([
        row(i18n.t("inspector.identifier"), queueItemId),
        row(i18n.t("inspector.agentDiagnostic.job"), ownerJobId),
        row(i18n.t("inspector.agentDiagnostic.node"), textValue(payload, "nodeId")),
        row(i18n.t("table.kind"), textValue(payload, "kind")),
        row(i18n.t("table.status"), textValue(payload, "status")),
        row(i18n.t("inspector.agentDiagnostic.reason"), textValue(payload, "reason")),
        row(i18n.t("inspector.agentDiagnostic.executable"), textValue(payload, "executable")),
        row(i18n.t("inspector.agentDiagnostic.claimed"), textValue(payload, "claimed")),
        row(i18n.t("inspector.agentDiagnostic.worker"), textValue(claim, "workerId")),
        row(i18n.t("inspector.agentDiagnostic.leaseUntil"), textValue(claim, "leaseUntil")),
        row(i18n.t("inspector.agentDiagnostic.standalone"), textValue(standaloneExecution, "reason")),
        row(i18n.t("inspector.agentDiagnostic.storage"), textValue(payload, "storage")),
        row(i18n.t("inspector.agentDiagnostic.updated"), textValue(payload, "updatedAt"))
      ]),
      actions: compactActions([
        routeAction("open-job-route", i18n.t("inspector.agentDiagnostic.openJobRoute"), jobRouteAnchor),
        copyAction("copy-job-route", i18n.t("inspector.agentDiagnostic.copyJobRoute"), jobRouteAnchor ? absoluteRouteAnchor(jobRouteAnchor) : undefined),
        routeAction("open-progress-route", i18n.t("inspector.agentDiagnostic.openProgressRoute"), progressRouteAnchor),
        copyAction("copy-progress-route", i18n.t("inspector.agentDiagnostic.copyProgressRoute"), progressRouteAnchor ? absoluteRouteAnchor(progressRouteAnchor) : undefined),
        refreshAction(i18n, refreshPath),
        progressAction(i18n, progressPath),
        streamAction(i18n, streamPath),
        copyAction("copy-queue-id", i18n.t("inspector.agentDiagnostic.copyEvidenceId"), queueItemId),
        selectionAction(
          "select-owner-job",
          i18n.t("inspector.agentDiagnostic.selectOwningJob"),
          "briefcase",
          ownerJobId
            ? {
                type: "agentJob",
                id: ownerJobId,
                displayId: ownerJobId,
                payload: {
                  jobId: ownerJobId,
                  sourceQueueItemId: queueItemId,
                  sourceSelectionType: selection.type
                }
              }
            : undefined
        ),
        selectionAction(
          "select-artifact",
          i18n.t("inspector.agentDiagnostic.selectArtifact"),
          "document-open",
          storage
            ? {
                type: "agentRuntimeDynamicNodeArtifact",
                id: storage,
                displayId: storage,
                payload: {
                  artifactUri: storage,
                  artifactBody: payload,
                  artifactBodyKind: "runtime_dynamic_node_terminal_evidence",
                  diagnosticArtifactBodyPath: artifactBodyPath,
                  ownerJobId,
                  queueItemId,
                  nodeId: textValue(payload, "nodeId"),
                  diagnosticRefreshPath: refreshPath,
                  diagnosticJobRouteAnchor: jobRouteAnchor,
                  diagnosticProgressPath: progressPath,
                  diagnosticProgressRouteAnchor: progressRouteAnchor,
                  diagnosticProgressStreamPath: streamPath,
                  diagnosticProgressSubscriptionPath: subscriptionPath,
                  sourceSelectionType: selection.type
                }
              }
            : undefined
        ),
        copyAction("copy-artifact-uri", i18n.t("inspector.agentDiagnostic.copyArtifactUri"), storage)
      ])
    };
  }
  if (selection.type === "agentRuntimeDynamicNodeArtifact") {
    const artifactUri = textValue(payload, "artifactUri") ?? selection.id;
    const artifactBody = payload.artifactBody ?? payload;
    const ownerJobId = textValue(payload, "ownerJobId");
    return {
      bodyPreview: jsonPreview(artifactBody),
      title: i18n.t("inspector.agentDiagnostic.artifact"),
      icon: "document-open",
      jobRouteAnchor,
      artifactBodyPath,
      progressPath,
      progressRouteAnchor,
      providerAlertRefreshPath,
      refreshPath,
      streamLatestEventId,
      subscriptionPath,
      streamPath,
      rawId: artifactUri,
      queueItemId: textValue(payload, "queueItemId"),
      sourcePayload: payload,
      rows: compactRows([
        row(i18n.t("inspector.agentDiagnostic.artifactUri"), artifactUri),
        row(i18n.t("inspector.agentDiagnostic.artifactBody"), textValue(payload, "artifactBodyKind") ?? "selection_payload"),
        row(i18n.t("inspector.agentDiagnostic.job"), ownerJobId),
        row(i18n.t("inspector.identifier"), textValue(payload, "queueItemId")),
        row(i18n.t("inspector.agentDiagnostic.node"), textValue(payload, "nodeId"))
      ]),
      actions: compactActions([
        routeAction("open-job-route", i18n.t("inspector.agentDiagnostic.openJobRoute"), jobRouteAnchor),
        copyAction("copy-job-route", i18n.t("inspector.agentDiagnostic.copyJobRoute"), jobRouteAnchor ? absoluteRouteAnchor(jobRouteAnchor) : undefined),
        routeAction("open-progress-route", i18n.t("inspector.agentDiagnostic.openProgressRoute"), progressRouteAnchor),
        copyAction("copy-progress-route", i18n.t("inspector.agentDiagnostic.copyProgressRoute"), progressRouteAnchor ? absoluteRouteAnchor(progressRouteAnchor) : undefined),
        refreshAction(i18n, refreshPath),
        artifactBodyAction(i18n, artifactBodyPath),
        progressAction(i18n, progressPath),
        streamAction(i18n, streamPath),
        copyAction("copy-artifact-uri", i18n.t("inspector.agentDiagnostic.copyArtifactUri"), artifactUri),
        selectionAction(
          "select-owner-job",
          i18n.t("inspector.agentDiagnostic.selectOwningJob"),
          "briefcase",
          ownerJobId
            ? {
                type: "agentJob",
                id: ownerJobId,
                displayId: ownerJobId,
                payload: { jobId: ownerJobId, sourceArtifactUri: artifactUri }
              }
            : undefined
        )
      ])
    };
  }
  return null;
}

function compactActions(actions: Array<AgentDiagnosticEvidenceAction | null>): AgentDiagnosticEvidenceAction[] {
  return actions.filter((item): item is AgentDiagnosticEvidenceAction => Boolean(item));
}

function dynamicNodeArtifactBodyFromResponse(response: unknown, queueItemId?: string): Record<string, unknown> | null {
  if (!queueItemId) return null;
  const body = recordValue(response);
  const directBody = recordValue(body?.artifactBody);
  if (directBody && textValue(directBody, "queueItemId") === queueItemId) return directBody;
  const artifactRef = recordValue(body?.artifactRef);
  if (artifactRef && textValue(artifactRef, "queueItemId") === queueItemId) return artifactRef;
  const terminalEvidence = Array.isArray(body?.terminalEvidence) ? body.terminalEvidence : [];
  const activeItems = Array.isArray(body?.items) ? body.items : [];
  return [...terminalEvidence, ...activeItems]
    .map(recordValue)
    .find((item) => textValue(item, "queueItemId") === queueItemId) ?? null;
}

type ParsedServerSentEvent = {
  id?: string;
  event: string;
  data: unknown;
};

type StreamStatus = {
  path: string | null;
  retryCount: number;
  state: "idle" | "connected" | "retrying" | "disconnected";
};

function parseServerSentEvents(text: string): ParsedServerSentEvent[] {
  return text.split(/\r?\n\r?\n/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      const lines = block.split(/\r?\n/);
      const dataLines: string[] = [];
      let id: string | undefined;
      let event = "message";
      for (const line of lines) {
        if (line.startsWith("id:")) id = line.slice(3).trim();
        if (line.startsWith("event:")) event = line.slice(6).trim();
        if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
      }
      const dataText = dataLines.join("\n");
      let data: unknown = dataText;
      if (dataText) {
        try {
          data = JSON.parse(dataText);
        } catch {
          data = dataText;
        }
      }
      return { id, event, data };
    });
}

function AgentDiagnosticEvidenceCard({
  evidence,
  onSelect
}: {
  evidence: AgentDiagnosticEvidence;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  const [copiedActionId, setCopiedActionId] = useState<string | null>(null);
  const [refreshingActionId, setRefreshingActionId] = useState<string | null>(null);
  const [activeSubscriptionPath, setActiveSubscriptionPath] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [streamStatus, setStreamStatus] = useState<StreamStatus>({ path: null, retryCount: 0, state: "idle" });
  const eventSourceRef = useRef<EventSource | null>(null);
  const latestStreamEventIdRef = useRef<string | undefined>(evidence.streamLatestEventId);
  const autoStartedSubscriptionPathRef = useRef<string | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    eventSourceRef.current?.close();
    eventSourceRef.current = null;
  }, []);
  function closeSubscription() {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    eventSourceRef.current?.close();
    eventSourceRef.current = null;
    setActiveSubscriptionPath(null);
    setStreamStatus({ path: null, retryCount: 0, state: "idle" });
  }
  function applyProgressStreamPayload(body: Record<string, unknown>, streamEvent?: { id?: string; event?: string }, streamPath?: string) {
    const jobId = textValue(body, "jobId") ?? evidence.rawId ?? streamPath ?? "agent-job";
    if (streamEvent?.id) latestStreamEventIdRef.current = streamEvent.id;
    onSelect({
      type: "agentJob",
      id: jobId,
      displayId: jobId,
      payload: {
        jobId,
        agentId: textValue(body, "agentId"),
        status: textValue(body, "status"),
        progress: body.progress,
        contextCompactionReadiness: body.contextCompactionReadiness,
        runtimeContinuation: body.runtimeContinuation,
        runtimeContinuationExecution: body.runtimeContinuationExecution,
        runtimeDynamicSubplan: body.runtimeDynamicSubplan,
        runtimeDynamicNodeQueueItems: body.runtimeDynamicNodeQueueItems,
        diagnosticProgressCursor: body.cursor,
        diagnosticProgressEvent: body.event,
        diagnosticProgressEventId: streamEvent?.id,
        diagnosticProgressStreamEventType: streamEvent?.event,
        ...(evidence.jobRouteAnchor ? { diagnosticJobRouteAnchor: evidence.jobRouteAnchor } : {}),
        ...(evidence.progressRouteAnchor ? { diagnosticProgressRouteAnchor: evidence.progressRouteAnchor } : {}),
        ...(evidence.refreshPath ? { diagnosticRefreshPath: evidence.refreshPath } : {}),
        ...(evidence.progressPath ? { diagnosticProgressPath: evidence.progressPath } : {}),
        ...(evidence.streamPath ? { diagnosticProgressStreamPath: evidence.streamPath } : {}),
        ...(evidence.subscriptionPath ? { diagnosticProgressSubscriptionPath: evidence.subscriptionPath } : {}),
        ...(evidence.progressExecutionPacket ? { diagnosticProgressExecutionPacket: evidence.progressExecutionPacket } : {}),
        ...(evidence.progressRunnerResultPacket ? { diagnosticProgressRunnerResultPacket: evidence.progressRunnerResultPacket } : {}),
        ...(evidence.progressRunnerFollowUpPacket ? { diagnosticProgressRunnerFollowUpPacket: evidence.progressRunnerFollowUpPacket } : {}),
        ...(streamPath ? { diagnosticProgressStreamActivePath: streamPath } : {}),
        diagnosticProgressStreamPolledAt: new Date().toISOString()
      }
    });
  }
  function startSubscription(subscriptionPath: string, retryCount = 0) {
    if (typeof EventSource === "undefined") {
      setActionError(i18n.t("inspector.agentDiagnostic.streamUnavailable"));
      return;
    }
    eventSourceRef.current?.close();
    const intent = inspectorAgentStreamIntent({
      activeSubscriptionPath: null,
      latestEventId: latestStreamEventIdRef.current,
      subscriptionPath
    });
    const path = intent.connectionPath ?? subscriptionPath;
    const source = new EventSource(platformApiPath(path));
    eventSourceRef.current = source;
    setActiveSubscriptionPath(subscriptionPath);
    setStreamStatus({ path: subscriptionPath, retryCount, state: "connected" });
    const handleMessage = (event: MessageEvent) => {
      try {
        const body = recordValue(JSON.parse(event.data) as unknown);
        if (body) applyProgressStreamPayload(body, { id: event.lastEventId || undefined, event: event.type }, path);
        setActionError(null);
        setStreamStatus({ path: subscriptionPath, retryCount: 0, state: "connected" });
      } catch (error) {
        setActionError(error instanceof Error ? error.message : i18n.t("inspector.agentDiagnostic.refreshFailed"));
      }
    };
    const handleError = () => {
      source.close();
      const retryPlan = inspectorAgentStreamRetryPlan(retryCount, INSPECTOR_AGENT_STREAM_MAX_RETRY_COUNT);
      if (!retryPlan.canRetry) {
        setActionError(i18n.t("inspector.agentDiagnostic.streamDisconnected"));
        eventSourceRef.current = null;
        setActiveSubscriptionPath(null);
        setStreamStatus({ path: subscriptionPath, retryCount, state: "disconnected" });
        return;
      }
      setActionError(i18n.t("inspector.agentDiagnostic.streamRetrying", { count: retryPlan.nextRetryCount }));
      setStreamStatus({ path: subscriptionPath, retryCount: retryPlan.nextRetryCount, state: "retrying" });
      retryTimerRef.current = setTimeout(() => {
        retryTimerRef.current = null;
        startSubscription(subscriptionPath, retryPlan.nextRetryCount);
      }, retryPlan.delayMs);
    };
    source.addEventListener("progress", handleMessage);
    source.addEventListener("heartbeat", handleMessage);
    source.addEventListener("error", handleError);
  }
  useEffect(() => {
    latestStreamEventIdRef.current = evidence.streamLatestEventId;
  }, [evidence.streamLatestEventId]);
  useEffect(() => {
    if (activeSubscriptionPath && activeSubscriptionPath !== evidence.subscriptionPath) {
      closeSubscription();
    }
    if (autoStartedSubscriptionPathRef.current && autoStartedSubscriptionPathRef.current !== evidence.subscriptionPath) {
      autoStartedSubscriptionPathRef.current = null;
    }
  }, [activeSubscriptionPath, evidence.subscriptionPath]);
  useEffect(() => {
    if (!evidence.autoSubscribe || !evidence.subscriptionPath) return;
    if (autoStartedSubscriptionPathRef.current === evidence.subscriptionPath) return;
    autoStartedSubscriptionPathRef.current = evidence.subscriptionPath;
    closeSubscription();
    startSubscription(evidence.subscriptionPath);
  }, [evidence.autoSubscribe, evidence.subscriptionPath]);
  async function runAction(action: AgentDiagnosticEvidenceAction) {
    setActionError(null);
    if (action.selection) {
      onSelect(action.selection);
      return;
    }
    if (action.routeAnchor) {
      if (typeof window !== "undefined") {
        const base = `${window.location.origin}${window.location.pathname}`;
        const routeProjectId = projectIdFromWorkspaceUrl(action.routeAnchor, base);
        const nextState = routeProjectId
          ? workspaceHistoryStateWithProjectId(window.history.state, routeProjectId)
          : window.history.state;
        window.history.pushState(nextState, "", workspacePathWithoutProjectId(action.routeAnchor, base));
        window.dispatchEvent(typeof PopStateEvent === "undefined" ? new Event("popstate") : new PopStateEvent("popstate"));
      }
      return;
    }
    if (action.artifactBodyPath) {
      setRefreshingActionId(action.id);
      try {
        const queueItemId = evidence.queueItemId;
        const artifactUri = textValue(evidence.sourcePayload ?? null, "artifactUri") ?? evidence.rawId ?? action.artifactBodyPath;
        const response = await apiGet<unknown>(action.artifactBodyPath);
        const responseBody = recordValue(response);
        const artifactBody = dynamicNodeArtifactBodyFromResponse(response, queueItemId);
        if (!artifactBody) throw new Error(i18n.t("inspector.agentDiagnostic.artifactBodyNotFound"));
        onSelect({
          type: "agentRuntimeDynamicNodeArtifact",
          id: artifactUri,
          displayId: artifactUri,
          payload: {
            ...(evidence.sourcePayload ?? {}),
            artifactUri,
            artifactBody,
            artifactBodyKind: textValue(responseBody, "bodyKind") ?? textValue(evidence.sourcePayload ?? null, "artifactBodyKind") ?? "runtime_dynamic_node_terminal_evidence",
            diagnosticArtifactBodyPath: action.artifactBodyPath,
            diagnosticArtifactBodyRefreshedAt: new Date().toISOString()
          }
        });
      } catch (error) {
        setActionError(error instanceof Error ? error.message : i18n.t("inspector.agentDiagnostic.refreshFailed"));
      } finally {
        setRefreshingActionId(null);
      }
      return;
    }
    if (action.providerAlertRefreshPath) {
      setRefreshingActionId(action.id);
      try {
        const response = await apiGet<unknown>(action.providerAlertRefreshPath);
        const body = recordValue(response);
        const alerts = Array.isArray(body?.alerts) ? body.alerts.map(recordValue).filter((alert): alert is Record<string, unknown> => Boolean(alert)) : [];
        const refreshedAlert = alerts.find((alert) => textValue(alert, "alertId") === evidence.rawId);
        if (!refreshedAlert) throw new Error(i18n.t("inspector.agentDiagnostic.alertNotFound"));
        const alertId = textValue(refreshedAlert, "alertId") ?? evidence.rawId ?? action.providerAlertRefreshPath;
        onSelect({
          type: "agentProviderUsageAlert",
          id: alertId,
          displayId: alertId,
          payload: {
            ...refreshedAlert,
            diagnosticProviderAlertId: alertId,
            diagnosticProviderAlertRefreshPath: action.providerAlertRefreshPath,
            diagnosticProviderAlertRefreshedAt: textValue(body, "generatedAt")
          }
        });
      } catch (error) {
        setActionError(error instanceof Error ? error.message : i18n.t("inspector.agentDiagnostic.refreshFailed"));
      } finally {
        setRefreshingActionId(null);
      }
      return;
    }
    if (action.refreshPath) {
      setRefreshingActionId(action.id);
      try {
        const response = await apiGet<unknown>(action.refreshPath);
        const body = recordValue(response);
        const job = recordValue(body?.job);
        if (job) {
          const jobId = textValue(job, "jobId") ?? evidence.rawId ?? action.refreshPath;
          onSelect({
            type: "agentJob",
            id: jobId,
            displayId: jobId,
            payload: {
              ...job,
              ...(evidence.jobRouteAnchor ? { diagnosticJobRouteAnchor: evidence.jobRouteAnchor } : {}),
              ...(evidence.progressRouteAnchor ? { diagnosticProgressRouteAnchor: evidence.progressRouteAnchor } : {}),
              diagnosticRefreshPath: action.refreshPath,
              ...(evidence.progressPath ? { diagnosticProgressPath: evidence.progressPath } : {}),
              ...(evidence.streamPath ? { diagnosticProgressStreamPath: evidence.streamPath } : {}),
              ...(evidence.subscriptionPath ? { diagnosticProgressSubscriptionPath: evidence.subscriptionPath } : {}),
              ...(evidence.progressExecutionPacket ? { diagnosticProgressExecutionPacket: evidence.progressExecutionPacket } : {}),
              ...(evidence.progressRunnerResultPacket ? { diagnosticProgressRunnerResultPacket: evidence.progressRunnerResultPacket } : {}),
              ...(evidence.progressRunnerFollowUpPacket ? { diagnosticProgressRunnerFollowUpPacket: evidence.progressRunnerFollowUpPacket } : {}),
              diagnosticRefreshKind: "agentJob",
              diagnosticRefreshedAt: textValue(body, "generatedAt")
            }
          });
        }
      } catch (error) {
        setActionError(error instanceof Error ? error.message : i18n.t("inspector.agentDiagnostic.refreshFailed"));
      } finally {
        setRefreshingActionId(null);
      }
      return;
    }
    if (action.progressPath) {
      setRefreshingActionId(action.id);
      try {
        const response = await apiGet<unknown>(action.progressPath);
        const body = recordValue(response);
        const jobId = textValue(body, "jobId") ?? evidence.rawId ?? action.progressPath;
        onSelect({
          type: "agentJob",
          id: jobId,
          displayId: jobId,
          payload: {
            jobId,
            agentId: textValue(body, "agentId"),
            status: textValue(body, "status"),
            progress: body?.progress,
            contextCompactionReadiness: body?.contextCompactionReadiness,
            runtimeContinuation: body?.runtimeContinuation,
            runtimeContinuationExecution: body?.runtimeContinuationExecution,
            runtimeDynamicSubplan: body?.runtimeDynamicSubplan,
            runtimeDynamicNodeQueueItems: body?.runtimeDynamicNodeQueueItems,
            diagnosticProgressCursor: body?.cursor,
            diagnosticProgressSnapshotRequired: body?.snapshotRequired,
            ...(evidence.jobRouteAnchor ? { diagnosticJobRouteAnchor: evidence.jobRouteAnchor } : {}),
            ...(evidence.progressRouteAnchor ? { diagnosticProgressRouteAnchor: evidence.progressRouteAnchor } : {}),
            diagnosticProgressPath: action.progressPath,
            ...(evidence.streamPath ? { diagnosticProgressStreamPath: evidence.streamPath } : {}),
            ...(evidence.subscriptionPath ? { diagnosticProgressSubscriptionPath: evidence.subscriptionPath } : {}),
            ...(evidence.progressExecutionPacket ? { diagnosticProgressExecutionPacket: evidence.progressExecutionPacket } : {}),
            ...(evidence.progressRunnerResultPacket ? { diagnosticProgressRunnerResultPacket: evidence.progressRunnerResultPacket } : {}),
            ...(evidence.progressRunnerFollowUpPacket ? { diagnosticProgressRunnerFollowUpPacket: evidence.progressRunnerFollowUpPacket } : {}),
            diagnosticProgressRefreshedAt: textValue(body, "generatedAt")
          }
        });
      } catch (error) {
        setActionError(error instanceof Error ? error.message : i18n.t("inspector.agentDiagnostic.refreshFailed"));
      } finally {
        setRefreshingActionId(null);
      }
      return;
    }
    if (action.streamPath) {
      setRefreshingActionId(action.id);
      try {
        const response = await apiFetch(action.streamPath);
        if (!response.ok) throw new Error(`${action.streamPath} returned ${response.status}`);
        const events = parseServerSentEvents(await response.text());
        const streamEvent = events.find((event) => event.event === "progress") ?? events.find((event) => event.event === "heartbeat");
        const body = recordValue(streamEvent?.data);
        if (body) {
          applyProgressStreamPayload(body, streamEvent, action.streamPath);
        }
      } catch (error) {
        setActionError(error instanceof Error ? error.message : i18n.t("inspector.agentDiagnostic.refreshFailed"));
      } finally {
        setRefreshingActionId(null);
      }
      return;
    }
    if (action.subscriptionPath) {
      const intent = inspectorAgentStreamIntent({
        activeSubscriptionPath,
        latestEventId: latestStreamEventIdRef.current,
        subscriptionPath: action.subscriptionPath
      });
      if (intent.kind === "stop") {
        closeSubscription();
        return;
      }
      closeSubscription();
      startSubscription(intent.subscriptionPath);
      return;
    }
    if (action.copyText) {
      void navigator.clipboard?.writeText(action.copyText);
      setCopiedActionId(action.id);
    }
  }
  return (
    <section className="inspector-card agent-diagnostic-evidence-card">
      <div className="inspector-section-heading">
        <Icon icon={evidence.icon as never} />
        <strong>{evidence.title}</strong>
        {evidence.status ? <Tag minimal>{evidence.status}</Tag> : null}
      </div>
      <dl className="inspector-facts">
        {evidence.rows.map((item) => (
          <div key={`${item.label}-${item.value}`}>
            <dt>{item.label}</dt>
            <dd>{item.value}</dd>
          </div>
        ))}
      </dl>
      {evidence.bodyPreview ? (
        <div className="agent-diagnostic-evidence-card__body">
          <strong>{i18n.t("inspector.agentDiagnostic.artifactBody")}</strong>
          <pre>{evidence.bodyPreview}</pre>
        </div>
      ) : null}
      {evidence.rawId ? (
        <p className="agent-diagnostic-evidence-card__hint">
          {i18n.t("inspector.agentDiagnostic.selectionAnchored", { id: evidence.rawId })}
        </p>
      ) : null}
      {compactActions([
        ...evidence.actions,
        subscriptionAction(i18n, evidence.subscriptionPath, activeSubscriptionPath)
      ]).length ? (
        <div className="agent-diagnostic-evidence-card__actions" aria-label={i18n.t("inspector.agentDiagnostic.actions")}>
          {compactActions([
            ...evidence.actions,
            subscriptionAction(i18n, evidence.subscriptionPath, activeSubscriptionPath)
          ]).map((action) => (
            <Button
              icon={action.icon as never}
              key={action.id}
              loading={refreshingActionId === action.id}
              minimal
              onClick={() => { void runAction(action); }}
              title={action.label}
            >
              {copiedActionId === action.id ? i18n.t("inspector.agentDiagnostic.copied") : action.label}
            </Button>
          ))}
        </div>
      ) : null}
      {actionError ? (
        <p className="agent-diagnostic-evidence-card__error">{actionError}</p>
      ) : null}
      {streamStatus.state !== "idle" ? (
        <p className="agent-diagnostic-evidence-card__stream-status">
          {i18n.t("inspector.agentDiagnostic.streamStatus", {
            retry: streamStatus.retryCount,
            status: streamStatus.state
          })}
        </p>
      ) : null}
    </section>
  );
}

function asBusinessCapability(payload: unknown): RuntimeBusinessCapability | null {
  if (!payload || typeof payload !== "object") return null;
  const candidate = payload as RuntimeBusinessCapability;
  return typeof candidate.id === "string" && Array.isArray(candidate.objectTypes) && Array.isArray(candidate.frontendSections)
    ? candidate
    : null;
}

function asPlatformApplication(payload: unknown): InspectablePlatformApplication | null {
  if (!payload || typeof payload !== "object") return null;
  const candidate = payload as Partial<InspectablePlatformApplication>;
  const source = candidate.source;
  return typeof candidate.applicationId === "string"
    && typeof candidate.producer === "string"
    && typeof candidate.title === "string"
    && typeof candidate.status === "string"
    && typeof candidate.version === "number"
    && Boolean(candidate.references)
    && Array.isArray(candidate.assetReferences)
    && Boolean(source)
    && typeof source === "object"
    && typeof source.route === "string"
    ? candidate as InspectablePlatformApplication
    : null;
}

function dependencyFromAssetReference(reference: PlatformApplicationAssetReference): PlatformApplicationDependency {
  const dependency: PlatformApplicationDependency = {
    kind: reference.kind,
    id: reference.id,
    required: true,
    source: reference.source
  };
  return reference.label ? { ...dependency, label: reference.label } : dependency;
}

function uniqueDependencies(dependencies: PlatformApplicationDependency[]): PlatformApplicationDependency[] {
  const seen = new Set<string>();
  return dependencies.filter((dependency) => {
    const key = `${dependency.source}:${dependency.kind}:${dependency.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function dependenciesFor(app: InspectablePlatformApplication): PlatformApplicationDependency[] {
  if (Array.isArray(app.dependencies) && app.dependencies.length) return app.dependencies;
  return uniqueDependencies([
    {
      kind: "producer",
      id: app.producer,
      label: app.producer,
      required: true,
      source: "platform.application-registry"
    },
    {
      kind: "capability",
      id: app.source.capabilityId,
      label: app.source.capabilityId,
      required: true,
      source: "platform.application-registry"
    },
    {
      kind: "route",
      id: app.source.route,
      label: app.source.route,
      required: true,
      source: "platform.application-registry"
    },
    ...app.assetReferences.map(dependencyFromAssetReference)
  ]);
}

function dependencyGroupsFor(dependencies: PlatformApplicationDependency[]): Array<{ kind: PlatformApplicationDependencyKind; dependencies: PlatformApplicationDependency[] }> {
  const groups = new Map<PlatformApplicationDependencyKind, PlatformApplicationDependency[]>();
  for (const dependency of dependencies) {
    groups.set(dependency.kind, [...(groups.get(dependency.kind) ?? []), dependency]);
  }
  return Array.from(groups.entries())
    .map(([kind, groupDependencies]) => ({ kind, dependencies: groupDependencies }))
    .sort((left, right) => dependencyKindPriority[left.kind] - dependencyKindPriority[right.kind]);
}

const dependencyKindPriority: Record<PlatformApplicationDependencyKind, number> = {
  producer: 0,
  capability: 1,
  route: 2,
  ontology_object_type: 3,
  saved_object_set: 4,
  action_type: 5,
  tool: 6
};

function dependencyKindLabel(kind: PlatformApplicationDependencyKind, i18n: I18nApi): string {
  switch (kind) {
    case "producer":
      return i18n.t("inspector.dependencyProducer");
    case "capability":
      return i18n.t("inspector.dependencyCapability");
    case "route":
      return i18n.t("inspector.dependencyRoute");
    case "ontology_object_type":
      return i18n.t("businessCapabilities.objects");
    case "saved_object_set":
      return i18n.t("analysis.objectSet");
    case "action_type":
      return i18n.t("businessCapabilities.actions");
    case "tool":
      return i18n.t("businessCapabilities.tools");
  }
}

function dependencyKindIcon(kind: PlatformApplicationDependencyKind): string {
  switch (kind) {
    case "producer":
      return "application";
    case "capability":
      return "data-lineage";
    case "route":
      return "link";
    case "ontology_object_type":
      return "cube";
    case "saved_object_set":
      return "database";
    case "action_type":
      return "endorsed";
    case "tool":
      return "box";
  }
}

function selectionForDependency(dependency: PlatformApplicationDependency): NonNullable<Selection> {
  switch (dependency.kind) {
    case "ontology_object_type":
      return { type: "objectType", id: dependency.id, payload: dependency };
    case "saved_object_set":
      return { type: "savedObjectSet", id: dependency.id, payload: dependency };
    case "action_type":
      return { type: "actionType", id: dependency.id, payload: dependency };
    case "tool":
      return { type: "tool", id: dependency.id, payload: dependency };
    case "capability":
      return { type: "businessCapability", id: dependency.id, payload: dependency };
    case "producer":
      return { type: "applicationProducer", id: dependency.id, payload: dependency };
    case "route":
      return { type: "applicationRoute", id: dependency.id, payload: dependency };
  }
}

function versionLabel(version: PlatformApplicationVersionRef, i18n: I18nApi): string {
  const date = new Date(version.publishedAt);
  const dateLabel = Number.isNaN(date.getTime())
    ? version.publishedAt
    : date.toLocaleDateString(i18n.locale, { dateStyle: "short" });
  return `${i18n.t("common.version", { value: i18n.number(version.version) })} / ${dateLabel}`;
}

function applicationStatusIntent(status: PlatformApplicationSummary["status"]): "success" | "danger" | "warning" {
  return status === "published" ? "success" : status === "invalid" ? "danger" : "warning";
}

function PlatformApplicationDetailCard({
  app,
  onSelect
}: {
  app: InspectablePlatformApplication;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  const dependencies = dependenciesFor(app);
  const groups = dependencyGroupsFor(dependencies);
  const versionHistory = Array.isArray(app.versionHistory) ? app.versionHistory : [];
  const route = app.producerDetailRoute ?? app.source.route;

  return (
    <section className="inspector-card platform-application-detail-card">
      <div className="inspector-section-heading">
        <Icon icon="application" />
        <strong>{i18n.t("inspector.applicationAsset")}</strong>
      </div>
      <p className="platform-application-summary">{app.description}</p>
      <div className="platform-application-meta">
        <Tag minimal>{app.producer}</Tag>
        <Tag minimal intent={applicationStatusIntent(app.status)}>
          {i18n.status(app.status)}
        </Tag>
        <Tag minimal>{i18n.t("common.version", { value: i18n.number(app.version) })}</Tag>
      </div>
      <div className="platform-application-route">
        <Icon icon="link" />
        <span>{route}</span>
      </div>
      <div className="platform-application-dependency-groups">
        {groups.map((group) => (
          <div className="platform-application-dependency-group" key={group.kind}>
            <div>
              <Icon icon={dependencyKindIcon(group.kind) as never} />
              <strong>{dependencyKindLabel(group.kind, i18n)}</strong>
              <Tag minimal>{i18n.number(group.dependencies.length)}</Tag>
            </div>
            <div className="platform-application-dependency-chips">
              {group.dependencies.slice(0, 10).map((dependency) => (
                <button
                  className="platform-application-dependency-chip"
                  key={`${dependency.source}-${dependency.kind}-${dependency.id}`}
                  onClick={() => onSelect(selectionForDependency(dependency))}
                  title={dependency.id}
                  type="button"
                >
                  <span>{dependency.label ?? dependency.id}</span>
                  <small>{dependency.id}</small>
                </button>
              ))}
              {group.dependencies.length > 10 ? <Tag minimal>+{i18n.number(group.dependencies.length - 10)}</Tag> : null}
            </div>
          </div>
        ))}
      </div>
      {versionHistory.length ? (
        <div className="platform-application-versions">
          <strong>{i18n.t("inspector.versionHistory")}</strong>
          <div>
            {versionHistory.map((version) => (
              <Tag key={`${version.version}-${version.publishedAt}`} minimal>{versionLabel(version, i18n)}</Tag>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function BusinessCapabilityDetail({
  capability,
  issues
}: {
  capability: RuntimeBusinessCapability;
  issues: NonNullable<BusinessCapabilityValidationResult["issues"]>;
}) {
  const i18n = useI18n();
  const summary = localizedText(capability.summary, i18n.locale) ?? capability.id;
  const hasErrors = issues.some((issue) => issue.severity === "error");
  const groups: Array<{ label: string; values: string[]; icon: string }> = [
    { label: i18n.t("businessCapabilities.objects"), values: capability.objectTypes, icon: "cube" },
    { label: i18n.t("businessCapabilities.links"), values: capability.links, icon: "git-merge" },
    { label: i18n.t("businessCapabilities.actions"), values: capability.actionTypes, icon: "endorsed" },
    { label: i18n.t("businessCapabilities.sources"), values: capability.dataSources, icon: "database" },
    { label: i18n.t("businessCapabilities.scenarios"), values: capability.scenarios, icon: "flows" },
    { label: i18n.t("businessCapabilities.marketplace"), values: capability.marketplaceProducts, icon: "shopping-cart" },
    { label: i18n.t("businessCapabilities.frontend"), values: capability.frontendSections, icon: "application" },
    { label: i18n.t("businessCapabilities.tools"), values: [...capability.toolboxes, ...capability.tools], icon: "box" }
  ];

  return (
    <section className="inspector-card capability-detail-card">
      <div className="inspector-section-heading">
        <Icon icon="data-lineage" />
        <strong>{i18n.t("businessCapabilities.contract")}</strong>
      </div>
      <p className="capability-detail-summary">{summary}</p>
      <div className="capability-detail-meta">
        <Tag minimal>{capability.domain}</Tag>
        <Tag minimal intent={capability.status === "ready" ? "success" : capability.status === "blocked" ? "danger" : "warning"}>
          {i18n.status(capability.status)}
        </Tag>
        <Tag minimal intent={issues.length ? hasErrors ? "danger" : "warning" : "success"}>
          {issues.length ? i18n.t("businessCapabilities.issueCount", { count: issues.length }) : i18n.t("businessCapabilities.aligned")}
        </Tag>
      </div>
      <div className="capability-detail-groups">
        {groups.map((group) => (
          <div className="capability-detail-group" key={group.label}>
            <div>
              <Icon icon={group.icon as never} />
              <strong>{group.label}</strong>
              <Tag minimal>{i18n.number(group.values.length)}</Tag>
            </div>
            {group.values.length ? (
              <div className="capability-detail-chips">
                {group.values.slice(0, 8).map((value) => (
                  <Tag key={value} minimal>{value}</Tag>
                ))}
                {group.values.length > 8 ? <Tag minimal>+{i18n.number(group.values.length - 8)}</Tag> : null}
              </div>
            ) : (
              <small>{i18n.t("common.notAvailable")}</small>
            )}
          </div>
        ))}
      </div>
      <CapabilityBulletList title={i18n.t("businessCapabilities.gaps")} values={capability.gaps} />
      <CapabilityBulletList title={i18n.t("businessCapabilities.nextActions")} values={capability.nextActions} />
      {issues.length ? (
        <div className="capability-detail-issues">
          <strong>{i18n.t("businessCapabilities.validationIssues", { count: issues.length })}</strong>
          {issues.map((issue) => (
            <span key={`${issue.field}-${issue.value}-${issue.message}`}>
              <Tag minimal intent={issue.severity === "error" ? "danger" : "warning"}>{issue.severity}</Tag>
              {issue.field}: {issue.value || issue.message}
            </span>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function CapabilityBulletList({ title, values }: { title: string; values: string[] }) {
  if (!values.length) return null;
  return (
    <div className="capability-detail-bullets">
      <strong>{title}</strong>
      <ul>
        {values.map((value) => (
          <li key={value}>{value}</li>
        ))}
      </ul>
    </div>
  );
}
