import { AgentAttentionPanel } from "./AgentAttentionPanel";
import { Button, Icon, Intent, Tag } from "@blueprintjs/core";
import { useState } from "react";
import type { PlatformAgentApplicationVariable } from "#shared/agents";
import { useI18n } from "../../../i18n/context";
import { RobotAvatar } from "../components/RobotAvatar";
import { studioCopy } from "../model/copy";
import type {
  AgentStudioOperatorDiagnosticStatus,
  AgentStudioOperatorDiagnostics
} from "../model/agentRuntimeDiagnostics";
import type {
  AgentStudioDiagnosticFocus,
  AgentStudioDiagnosticFocusRecommendedAction,
  AgentStudioDiagnosticRecoveryCommand
} from "../../../shared/agent-studio-diagnostic-focus";
import {
  agentDiagnosticProgressActionExecutionPacket,
  agentDiagnosticProgressActionExecutionPreflight,
  agentDiagnosticProgressActionExecutionRouteAnchor,
  agentDiagnosticProgressActionExecutionIntent,
  agentDiagnosticProgressActionRunnerAuditPacket,
  agentDiagnosticProgressActionRunnerResultFollowUp,
  agentDiagnosticProgressActionRunnerResultSummary,
  agentDiagnosticProgressActionRunnerResultPacket,
  agentDiagnosticProgressActionRunnerResultRouteAnchor,
  agentDiagnosticProgressActionRunnerPlan,
  agentDiagnosticProgressActionPlan,
  agentDiagnosticStreamHandoffRouteAnchor,
  serializeAgentDiagnosticProgressActionExecutionPacket,
  serializeAgentDiagnosticProgressActionRunnerAuditPacket,
  serializeAgentDiagnosticProgressActionRunnerResultPacket,
  serializeAgentDiagnosticProgressActionsPacket,
  serializeAgentDiagnosticRecoveryPacket,
  serializeAgentDiagnosticStreamHandoffPacket
} from "../../../shared/agent-studio-diagnostic-focus";
import { AGENT_DETAILS_TOOL_PRESENTATION } from "./agentEditorPresentation";

function diagnosticIntent(status: AgentStudioOperatorDiagnosticStatus): Intent {
  if (status === "critical") return Intent.DANGER;
  if (status === "warning") return Intent.WARNING;
  if (status === "active" || status === "info") return Intent.PRIMARY;
  if (status === "ok") return Intent.SUCCESS;
  return Intent.NONE;
}

function operatorDiagnosticsIssueCount(diagnostics: AgentStudioOperatorDiagnostics): number {
  const issueCards = diagnostics.cards.filter((card) => card.status === "warning" || card.status === "critical").length;
  if (issueCards) return issueCards;
  return diagnostics.status === "warning" || diagnostics.status === "critical" ? 1 : 0;
}

function recommendedActionLabel(i18n: ReturnType<typeof useI18n>, action: AgentStudioDiagnosticFocusRecommendedAction): string {
  switch (action) {
    case "continue_from_cursor":
      return i18n.t("agentStudio.diagnosticFocusAction.continueFromCursor");
    case "refresh_snapshot":
      return i18n.t("agentStudio.diagnosticFocusAction.refreshSnapshot");
    case "refresh_progress":
      return i18n.t("agentStudio.diagnosticFocusAction.refreshProgress");
    case "inspect_payload":
      return i18n.t("agentStudio.diagnosticFocusAction.inspectPayload");
  }
}

function recoveryCommandTransportLabel(i18n: ReturnType<typeof useI18n>, transport: AgentStudioDiagnosticRecoveryCommand["transport"]): string {
  switch (transport) {
    case "http_get":
      return i18n.t("agentStudio.diagnosticFocusRecoveryTransport.httpGet");
    case "sse_subscribe":
      return i18n.t("agentStudio.diagnosticFocusRecoveryTransport.sseSubscribe");
    case "manual_inspection":
      return i18n.t("agentStudio.diagnosticFocusRecoveryTransport.manualInspection");
  }
}

export function AgentDetailsPanel({
  activeAgentModel,
  agentName,
  agentToolNames,
  commandsCount,
  diagnostics,
  diagnosticsError,
  diagnosticFocus,
  loadingDiagnostics,
  selectedVariable,
  onClose,
  onExecuteProgressRunner,
  onRefreshDiagnostics
}: {
  activeAgentModel: string;
  agentName: string;
  agentToolNames: string[];
  commandsCount: number;
  diagnostics: AgentStudioOperatorDiagnostics | null;
  diagnosticsError: string | null;
  diagnosticFocus?: AgentStudioDiagnosticFocus | null;
  loadingDiagnostics: boolean;
  selectedVariable: PlatformAgentApplicationVariable | null;
  onClose: () => void;
  onExecuteProgressRunner?: (auditPacket: ReturnType<typeof agentDiagnosticProgressActionRunnerAuditPacket>) => Promise<void>;
  onRefreshDiagnostics: () => void;
}) {
  const i18n = useI18n();
  const [executingRunner, setExecutingRunner] = useState(false);
  const copy = studioCopy(i18n);
  const toolDetailsLabel = (toolName: string) => {
    const presentation = AGENT_DETAILS_TOOL_PRESENTATION[toolName];
    return presentation ? i18n.t(presentation.titleKey) : toolName;
  };
  const configuredToolDetailsLabel = (toolName: string) =>
    toolName === "agent.commands" && commandsCount
      ? i18n.t("agentStudio.commandsWithCount", { count: i18n.number(commandsCount) })
      : toolDetailsLabel(toolName);
  const toolDetailsIcon = (toolName: string) => AGENT_DETAILS_TOOL_PRESENTATION[toolName]?.icon ?? "build";

  return (
    <aside className="agent-studio-editor__right-panel">
      <section className="agent-studio-editor__details-card">
        <header>
          <span className="agent-studio-home__row-icon">
            <RobotAvatar className="compact" />
          </span>
          <strong>{agentName}</strong>
          <Button
            minimal
            small
            icon="cross"
            aria-label={i18n.t("agentStudio.closeDetailsPanel")}
            onClick={onClose}
          />
        </header>
        <div className="agent-studio-editor__model-row">
          <span>{copy.model}</span>
          <strong><Icon icon="clean" /> {activeAgentModel}</strong>
        </div>
        {selectedVariable ? (
          <div className="agent-studio-editor__model-row">
            <span>{copy.applicationState}</span>
            <strong>
              {selectedVariable.kind === "objectSet" ? <Icon icon="cube" /> : <Icon icon="variable" />}
              {selectedVariable.name}
            </strong>
            {selectedVariable.savedObjectSetId ? <small>{i18n.t("agentStudio.savedObjectSetWithId", { id: selectedVariable.savedObjectSetId.slice(0, 8) })}</small> : null}
          </div>
        ) : null}
        <div className="agent-studio-editor__model-row agent-studio-editor__details-tools-row">
          <div className="agent-studio-editor__details-tools-summary">
            <span>{copy.tools}</span>
            <Tag minimal>{i18n.number(agentToolNames.length)}</Tag>
          </div>
          {agentToolNames.length ? (
            <div className="agent-studio-editor__details-tool-list">
              {agentToolNames.map((toolName) => (
                <small key={toolName}>
                  <Icon icon={toolDetailsIcon(toolName) as never} />
                  {configuredToolDetailsLabel(toolName)}
                </small>
              ))}
            </div>
          ) : null}
        </div>
      </section>
      {diagnosticFocus ? (
        <section className="agent-studio-editor__details-card agent-studio-editor__diagnostic-focus-card">
          <header>
            <span className="agent-studio-editor__run-history-icon">
              <Icon icon="locate" />
            </span>
            <strong>{i18n.t("agentStudio.diagnosticFocus")}</strong>
            <Tag minimal>{diagnosticFocus.mode}</Tag>
          </header>
          <div className="agent-studio-editor__diagnostic-focus-body">
            <strong>{diagnosticFocus.title}</strong>
            <span>{i18n.t("agentStudio.diagnosticFocusSource", { source: diagnosticFocus.source })}</span>
            {diagnosticFocus.status ? <Tag minimal intent={diagnosticIntent(diagnosticFocus.status as AgentStudioOperatorDiagnosticStatus)}>{diagnosticFocus.status}</Tag> : null}
            {diagnosticFocus.resumeSafety ? (
              <div className="agent-studio-editor__diagnostic-focus-safety">
                <span>{i18n.t("agentStudio.diagnosticFocusResumeSafety")}</span>
                <Tag minimal intent={diagnosticIntent(diagnosticFocus.resumeSafety.status as AgentStudioOperatorDiagnosticStatus)}>
                  {diagnosticFocus.resumeSafety.status}
                </Tag>
                {diagnosticFocus.resumeSafety.reasons.length ? (
                  <div>
                    {diagnosticFocus.resumeSafety.reasons.slice(0, 4).map((reason) => <code key={reason}>{reason}</code>)}
                  </div>
                ) : null}
              </div>
            ) : null}
            {diagnosticFocus.recommendedAction ? (
              <div className="agent-studio-editor__diagnostic-focus-action">
                <span>{i18n.t("agentStudio.diagnosticFocusRecommendedAction")}</span>
                <strong>{recommendedActionLabel(i18n, diagnosticFocus.recommendedAction)}</strong>
                {diagnosticFocus.recoveryCommand ? (
                  <small>
                    {i18n.t("agentStudio.diagnosticFocusRecoveryCommand", {
                      status: diagnosticFocus.recoveryCommand.safetyStatus,
                      transport: recoveryCommandTransportLabel(i18n, diagnosticFocus.recoveryCommand.transport)
                    })}
                  </small>
                ) : null}
                {diagnosticFocus.recommendedActionPath ? (
                  <>
                    <code>{diagnosticFocus.recommendedActionPath}</code>
                    <Button
                      icon="clipboard"
                      minimal
                      small
                      onClick={() => { void navigator.clipboard?.writeText(diagnosticFocus.recommendedActionPath ?? ""); }}
                      type="button"
                    >
                      {i18n.t("agentStudio.diagnosticFocusCopyActionPath")}
                    </Button>
                  </>
                ) : null}
                {diagnosticFocus.recoveryCommand?.routeAnchor ? (
                  <code>{diagnosticFocus.recoveryCommand.routeAnchor}</code>
                ) : null}
                {diagnosticFocus.recoveryCommand?.cursor ? (
                  <small>{i18n.t("agentStudio.diagnosticFocusRecoveryCursor", { cursor: diagnosticFocus.recoveryCommand.cursor })}</small>
                ) : null}
                {diagnosticFocus.recoveryPacket ? (
                  <Button
                    icon="clipboard"
                    minimal
                    small
                    onClick={() => { void navigator.clipboard?.writeText(serializeAgentDiagnosticRecoveryPacket(diagnosticFocus.recoveryPacket!)); }}
                    type="button"
                  >
                    {i18n.t("agentStudio.diagnosticFocusCopyRecoveryPacket")}
                  </Button>
                ) : null}
              </div>
            ) : null}
            {diagnosticFocus.meta ? <small>{diagnosticFocus.meta}</small> : null}
            <code>{diagnosticFocus.id}</code>
            {diagnosticFocus.progressView ? (
              <div className="agent-studio-editor__diagnostic-progress-view">
                {diagnosticFocus.streamHandoffPacket
                  ? (() => {
                      const routeAnchor = agentDiagnosticStreamHandoffRouteAnchor(diagnosticFocus.streamHandoffPacket);
                      return routeAnchor ? (
                        <code>{routeAnchor}</code>
                      ) : null;
                    })()
                  : null}
                <span>{i18n.t("agentStudio.diagnosticProgressView")}</span>
                <strong>{diagnosticFocus.progressView.stage ?? diagnosticFocus.progressView.status ?? diagnosticFocus.progressView.jobId}</strong>
                <dl>
                  {[
                    [i18n.t("agentStudio.diagnosticProgressViewEvents"), diagnosticFocus.progressView.eventWindow.count],
                    [i18n.t("agentStudio.diagnosticProgressViewLatestEvent"), diagnosticFocus.progressView.eventWindow.latestEventId],
                    [i18n.t("agentStudio.diagnosticProgressViewReplayGap"), String(diagnosticFocus.progressView.eventWindow.replayGap ?? false)],
                    [i18n.t("agentStudio.diagnosticProgressViewSnapshotRequired"), String(diagnosticFocus.progressView.eventWindow.snapshotRequired ?? false)]
                  ].filter((item): item is [string, string] => Boolean(item[1])).map(([label, value]) => (
                    <span key={`${label}-${value}`}>
                      <dt>{label}</dt>
                      <dd>{value}</dd>
                    </span>
                  ))}
                </dl>
                <div className="agent-studio-editor__diagnostic-progress-controls">
                  {diagnosticFocus.progressView.controls.refreshPath ? <code>{diagnosticFocus.progressView.controls.refreshPath}</code> : null}
                  {diagnosticFocus.progressView.controls.continueCursorPath ? <code>{diagnosticFocus.progressView.controls.continueCursorPath}</code> : null}
                  {diagnosticFocus.progressView.controls.routeAnchor ? <code>{diagnosticFocus.progressView.controls.routeAnchor}</code> : null}
                  {diagnosticFocus.progressView.actions.length ? (
                    <dl>
                      {diagnosticFocus.progressView.actions.map((action) => (
                        <span key={`${action.id}-${action.targetPath}`}>
                          <dt>{i18n.t(`agentStudio.diagnosticProgressAction.${action.id}`)}</dt>
                          <dd>{action.transport}: {action.targetPath}</dd>
                        </span>
                      ))}
                    </dl>
                  ) : null}
                  {diagnosticFocus.progressActionsPacket ? (
                    (() => {
                      const plan = agentDiagnosticProgressActionPlan(diagnosticFocus.progressActionsPacket);
                      const intent = agentDiagnosticProgressActionExecutionIntent(diagnosticFocus.progressActionsPacket);
                      const preflight = agentDiagnosticProgressActionExecutionPreflight(diagnosticFocus.progressActionsPacket);
                      const executionPacket = diagnosticFocus.progressExecutionPacket ?? agentDiagnosticProgressActionExecutionPacket(diagnosticFocus.progressActionsPacket);
                      const runnerPlan = executionPacket ? agentDiagnosticProgressActionRunnerPlan(executionPacket) : undefined;
                      const runnerAuditPacket = executionPacket ? agentDiagnosticProgressActionRunnerAuditPacket(executionPacket) : undefined;
                      const runnerFollowUp = diagnosticFocus.progressRunnerResultPacket ? agentDiagnosticProgressActionRunnerResultFollowUp(diagnosticFocus.progressRunnerResultPacket) : undefined;
                      return (
                        <dl>
                          <span>
                            <dt>{i18n.t("agentStudio.diagnosticProgressActionPlan")}</dt>
                            <dd>{plan.recommendedAction ? `${plan.recommendedAction.id}: ${plan.recommendedAction.targetPath}` : i18n.t("agentStudio.diagnosticProgressActionPlanNone")}</dd>
                          </span>
                          {plan.reasons.length ? (
                            <span>
                              <dt>{i18n.t("agentStudio.diagnosticProgressActionPlanReasons")}</dt>
                              <dd>{plan.reasons.join(", ")}</dd>
                            </span>
                          ) : null}
                          {intent ? (
                            <span>
                              <dt>{i18n.t("agentStudio.diagnosticProgressActionExecutionIntent")}</dt>
                              <dd>{intent.transport}: {intent.targetPath}</dd>
                            </span>
                          ) : null}
                          <span>
                            <dt>{i18n.t("agentStudio.diagnosticProgressActionPreflight")}</dt>
                            <dd>{preflight.ok ? "ok" : preflight.reasons.join(", ")}</dd>
                          </span>
                          {runnerPlan ? (
                            <span>
                              <dt>{i18n.t("agentStudio.diagnosticProgressActionRunnerPlan")}</dt>
                              <dd>{runnerPlan.kind}</dd>
                            </span>
                          ) : null}
                          {runnerAuditPacket && (runnerPlan?.kind === "http_request" || runnerPlan?.kind === "sse_subscribe" || runnerPlan?.kind === "route_navigation") && onExecuteProgressRunner ? (
                            <Button
                              icon="play"
                              loading={executingRunner}
                              minimal
                              small
                              onClick={() => {
                                setExecutingRunner(true);
                                void onExecuteProgressRunner(runnerAuditPacket).finally(() => setExecutingRunner(false));
                              }}
                              type="button"
                            >
                              {i18n.t(runnerPlan.kind === "route_navigation"
                                ? "agentStudio.diagnosticProgressViewRunRouteRunner"
                                : runnerPlan.kind === "sse_subscribe"
                                  ? "agentStudio.diagnosticProgressViewRunSseRunner"
                                  : "agentStudio.diagnosticProgressViewRunHttpRunner")}
                            </Button>
                          ) : null}
                          {diagnosticFocus.progressRunnerResultPacket ? (
                            <span>
                              <dt>{i18n.t("agentStudio.diagnosticProgressActionRunnerResult")}</dt>
                              <dd>{agentDiagnosticProgressActionRunnerResultSummary(diagnosticFocus.progressRunnerResultPacket)}</dd>
                            </span>
                          ) : null}
                          {runnerFollowUp ? (
                            <span>
                              <dt>{i18n.t("agentStudio.diagnosticProgressActionRunnerFollowUp")}</dt>
                              <dd>{runnerFollowUp.action}: {runnerFollowUp.targetPath ?? runnerFollowUp.routeAnchor ?? runnerFollowUp.reason}</dd>
                            </span>
                          ) : null}
                        </dl>
                      );
                    })()
                  ) : null}
                  {diagnosticFocus.progressActionsPacket ? (
                    <Button
                      icon="clipboard"
                      minimal
                      small
                      onClick={() => { void navigator.clipboard?.writeText(serializeAgentDiagnosticProgressActionsPacket(diagnosticFocus.progressActionsPacket!)); }}
                      type="button"
                    >
                      {i18n.t("agentStudio.diagnosticProgressViewCopyActionsPacket")}
                    </Button>
                  ) : null}
                  {diagnosticFocus.progressActionsPacket && (diagnosticFocus.progressExecutionPacket ?? agentDiagnosticProgressActionExecutionPacket(diagnosticFocus.progressActionsPacket)) ? (
                    <Button
                      icon="clipboard"
                      minimal
                      small
                      onClick={() => {
                        const packet = diagnosticFocus.progressExecutionPacket ?? agentDiagnosticProgressActionExecutionPacket(diagnosticFocus.progressActionsPacket!);
                        if (packet) void navigator.clipboard?.writeText(serializeAgentDiagnosticProgressActionExecutionPacket(packet));
                      }}
                      type="button"
                    >
                      {i18n.t("agentStudio.diagnosticProgressViewCopyExecutionPacket")}
                    </Button>
                  ) : null}
                  {diagnosticFocus.progressActionsPacket && (diagnosticFocus.progressExecutionPacket ?? agentDiagnosticProgressActionExecutionPacket(diagnosticFocus.progressActionsPacket)) ? (
                    <Button
                      icon="clipboard"
                      minimal
                      small
                      onClick={() => {
                        const packet = diagnosticFocus.progressExecutionPacket ?? agentDiagnosticProgressActionExecutionPacket(diagnosticFocus.progressActionsPacket!);
                        if (packet) void navigator.clipboard?.writeText(serializeAgentDiagnosticProgressActionRunnerAuditPacket(agentDiagnosticProgressActionRunnerAuditPacket(packet)));
                      }}
                      type="button"
                    >
                      {i18n.t("agentStudio.diagnosticProgressViewCopyRunnerAudit")}
                    </Button>
                  ) : null}
                  {diagnosticFocus.progressActionsPacket && (diagnosticFocus.progressExecutionPacket ?? agentDiagnosticProgressActionExecutionPacket(diagnosticFocus.progressActionsPacket)) ? (
                    <Button
                      icon="clipboard"
                      minimal
                      small
                      onClick={() => {
                        const packet = diagnosticFocus.progressExecutionPacket ?? agentDiagnosticProgressActionExecutionPacket(diagnosticFocus.progressActionsPacket!);
                        if (packet) {
                          const auditPacket = agentDiagnosticProgressActionRunnerAuditPacket(packet);
                          void navigator.clipboard?.writeText(serializeAgentDiagnosticProgressActionRunnerResultPacket(diagnosticFocus.progressRunnerResultPacket ?? agentDiagnosticProgressActionRunnerResultPacket(auditPacket)));
                        }
                      }}
                      type="button"
                    >
                      {i18n.t("agentStudio.diagnosticProgressViewCopyRunnerResult")}
                    </Button>
                  ) : null}
                  {diagnosticFocus.progressRunnerResultPacket && agentDiagnosticProgressActionRunnerResultRouteAnchor(diagnosticFocus.progressRunnerResultPacket) ? (
                    <Button
                      icon="share"
                      minimal
                      small
                      onClick={() => {
                        const routeAnchor = agentDiagnosticProgressActionRunnerResultRouteAnchor(diagnosticFocus.progressRunnerResultPacket!);
                        if (routeAnchor) void navigator.clipboard?.writeText(routeAnchor);
                      }}
                      type="button"
                    >
                      {i18n.t("agentStudio.diagnosticProgressViewCopyRunnerResultRoute")}
                    </Button>
                  ) : null}
                  {diagnosticFocus.progressRunnerResultPacket && (agentDiagnosticProgressActionRunnerResultFollowUp(diagnosticFocus.progressRunnerResultPacket).targetPath ?? agentDiagnosticProgressActionRunnerResultFollowUp(diagnosticFocus.progressRunnerResultPacket).routeAnchor) ? (
                    <Button
                      icon="clipboard"
                      minimal
                      small
                      onClick={() => {
                        const followUp = agentDiagnosticProgressActionRunnerResultFollowUp(diagnosticFocus.progressRunnerResultPacket!);
                        const target = followUp.targetPath ?? followUp.routeAnchor;
                        if (target) void navigator.clipboard?.writeText(target);
                      }}
                      type="button"
                    >
                      {i18n.t("agentStudio.diagnosticProgressViewCopyRunnerFollowUp")}
                    </Button>
                  ) : null}
                  {diagnosticFocus.progressActionsPacket && (diagnosticFocus.progressExecutionPacket ?? agentDiagnosticProgressActionExecutionPacket(diagnosticFocus.progressActionsPacket)) && agentDiagnosticProgressActionExecutionRouteAnchor(diagnosticFocus.progressExecutionPacket ?? agentDiagnosticProgressActionExecutionPacket(diagnosticFocus.progressActionsPacket)!) ? (
                    <Button
                      icon="share"
                      minimal
                      small
                      onClick={() => {
                        const packet = diagnosticFocus.progressExecutionPacket ?? agentDiagnosticProgressActionExecutionPacket(diagnosticFocus.progressActionsPacket!);
                        const routeAnchor = packet ? agentDiagnosticProgressActionExecutionRouteAnchor(packet) : undefined;
                        if (routeAnchor) void navigator.clipboard?.writeText(routeAnchor);
                      }}
                      type="button"
                    >
                      {i18n.t("agentStudio.diagnosticProgressViewCopyExecutionRoute")}
                    </Button>
                  ) : null}
                  {diagnosticFocus.streamHandoffPacket && agentDiagnosticStreamHandoffRouteAnchor(diagnosticFocus.streamHandoffPacket) ? (
                    <Button
                      icon="share"
                      minimal
                      small
                      onClick={() => {
                        const routeAnchor = agentDiagnosticStreamHandoffRouteAnchor(diagnosticFocus.streamHandoffPacket!);
                        if (routeAnchor) void navigator.clipboard?.writeText(routeAnchor);
                      }}
                      type="button"
                    >
                      {i18n.t("agentStudio.diagnosticProgressViewCopyStreamHandoffRoute")}
                    </Button>
                  ) : null}
                  {diagnosticFocus.streamHandoffPacket ? (
                    <Button
                      icon="clipboard"
                      minimal
                      small
                      onClick={() => { void navigator.clipboard?.writeText(serializeAgentDiagnosticStreamHandoffPacket(diagnosticFocus.streamHandoffPacket!)); }}
                      type="button"
                    >
                      {i18n.t("agentStudio.diagnosticProgressViewCopyStreamHandoff")}
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : null}
            {diagnosticFocus.timeline?.length ? (
              <dl>
                {diagnosticFocus.timeline.map((item) => (
                  <span key={`${item.label}-${item.value}`}>
                    <dt>{item.label}</dt>
                    <dd>{item.value}</dd>
                  </span>
                ))}
              </dl>
            ) : null}
            {diagnosticFocus.events?.length ? (
              <ol>
                {diagnosticFocus.events.map((event) => (
                  <li key={event.id}>
                    <strong>{event.stage}</strong>
                    <span>{event.message}</span>
                    {event.createdAt ? <small>{event.createdAt}</small> : null}
                  </li>
                ))}
              </ol>
            ) : null}
          </div>
        </section>
      ) : null}
      <section className="agent-studio-editor__details-card agent-studio-editor__operator-card">
        <header>
          <span className="agent-studio-editor__run-history-icon">
            <Icon icon="pulse" />
          </span>
          <strong>{i18n.t("agentStudio.operatorDiagnostics")}</strong>
          <Button
            minimal
            small
            icon="refresh"
            loading={loadingDiagnostics}
            aria-label={i18n.t("agentStudio.refresh")}
            onClick={onRefreshDiagnostics}
          />
        </header>
        {diagnosticsError ? (
          <p className="agent-studio-editor__operator-error">{diagnosticsError}</p>
        ) : diagnostics ? (
          <div className="agent-studio-editor__operator-compact">
            <span>{i18n.t("agentStudio.operatorStatus")}</span>
            <Tag minimal intent={diagnosticIntent(diagnostics.status)}>{diagnostics.status}</Tag>
            <small>
              {operatorDiagnosticsIssueCount(diagnostics)
                ? i18n.t("agentStudio.operatorDiagnosticsIssueSummary", { count: i18n.number(operatorDiagnosticsIssueCount(diagnostics)) })
                : i18n.t("agentStudio.operatorDiagnosticsOkSummary")}
            </small>
            {diagnostics.cards.filter(card => card.id === "attention-required").map(card => <AgentAttentionPanel key={card.id} card={card} />)}
          </div>
        ) : (
          <p className="agent-studio-editor__operator-empty">{loadingDiagnostics ? i18n.t("agentStudio.loadingDiagnostics") : i18n.t("agentStudio.noOperatorDiagnostics")}</p>
        )}
      </section>
    </aside>
  );
}
