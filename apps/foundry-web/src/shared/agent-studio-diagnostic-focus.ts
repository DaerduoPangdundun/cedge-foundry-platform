import type {
  PlatformAgentRunnerHandoffAuditPacket,
  PlatformAgentRunnerHandoffAuditPlan,
  PlatformAgentContextCompactionReadiness,
  PlatformAgentContextCompactionReadinessReason,
  PlatformAgentRunnerHandoffFollowUp,
  PlatformAgentRunnerHandoffFollowUpPacket,
  PlatformAgentResumeRecoveryAction,
  PlatformAgentResumeRecoveryPolicy,
  PlatformAgentResumeRecoveryReason,
  PlatformAgentResumeSafety,
  PlatformAgentRunnerHandoffResultOutcome,
  PlatformAgentRunnerHandoffResultPacket
} from "#shared/agents";
import {
  platformAgentResumeRecoveryAction,
  platformAgentResumeRecoveryPolicy,
  platformAgentRunnerHandoffFollowUpPacket,
  platformAgentRunnerHandoffResultPacket
} from "#shared/agents";
import {
  booleanPayloadValue, numberPayloadValue, parseJsonRecord, recordPayload, strictStringPayloadValue, stringArrayPayload, textPayloadValue,
  isDiagnosticFocusMode, isDiagnosticFocusSource, isProgressActionId, isProgressActionPlanReason, isProgressActionPreflightReason,
  isProgressActionTransport, isProgressActionTransportForId, isResumeRecoveryAction, isResumeRecoveryReason, isResumeSafetyStatus,
  isRunnerAuditPlanKind, isRunnerFollowUpAction, isRunnerFollowUpTransport, isRunnerResultStatus
} from "./agent-studio-diagnostic-payload";

export type AgentStudioDiagnosticFocus = {
  id: string;
  title: string;
  status?: string;
  mode: "job" | "progress" | "detail";
  source: "route" | "operator";
  meta?: string;
  resumeSafety?: AgentStudioDiagnosticFocusResumeSafety;
  recommendedAction?: AgentStudioDiagnosticFocusRecommendedAction;
  recommendedActionPath?: string;
  recoveryCommand?: AgentStudioDiagnosticRecoveryCommand;
  recoveryPacket?: AgentStudioDiagnosticRecoveryPacket;
  progressView?: AgentStudioDiagnosticProgressView;
  progressActionsPacket?: AgentStudioDiagnosticProgressActionsPacket;
  progressExecutionPacket?: AgentStudioDiagnosticProgressActionExecutionPacket;
  progressRunnerResultPacket?: AgentStudioDiagnosticProgressActionRunnerResultPacket;
  progressRunnerFollowUpPacket?: AgentStudioDiagnosticProgressActionRunnerFollowUpPacket;
  streamHandoffPacket?: AgentStudioDiagnosticStreamHandoffPacket;
  timeline?: Array<{ label: string; value: string }>;
  events?: Array<{ id: string; stage: string; message: string; createdAt?: string }>;
};

export type AgentStudioDiagnosticFocusResumeSafety = PlatformAgentResumeSafety;

export type AgentStudioDiagnosticFocusRecommendedAction = PlatformAgentResumeRecoveryAction;

export type AgentStudioDiagnosticRecoveryCommand = {
  action: AgentStudioDiagnosticFocusRecommendedAction;
  transport: "http_get" | "sse_subscribe" | "manual_inspection";
  targetPath?: string;
  routeAnchor?: string;
  cursor?: string;
  safetyStatus: AgentStudioDiagnosticFocusResumeSafety["status"];
  reasons: string[];
};

export type AgentStudioDiagnosticRecoveryPacket = {
  schema: "agent-studio.diagnostic-recovery.v1";
  focus: {
    id: string;
    title: string;
    mode: AgentStudioDiagnosticFocus["mode"];
    source: AgentStudioDiagnosticFocus["source"];
    status?: string;
    meta?: string;
  };
  command: AgentStudioDiagnosticRecoveryCommand;
};

export type AgentStudioDiagnosticProgressView = {
  jobId?: string;
  stage?: string;
  updatedAt?: string;
  status?: string;
  eventWindow: {
    count?: string;
    firstEventId?: string;
    latestEventId?: string;
    capped?: boolean;
    replayGap?: boolean;
    snapshotRequired?: boolean;
  };
  controls: {
    refreshPath?: string;
    streamPath?: string;
    routeAnchor?: string;
    continueCursorPath?: string;
  };
  actions: AgentStudioDiagnosticProgressViewAction[];
  events: Array<{ id: string; stage: string; message: string; createdAt?: string }>;
};

export type AgentStudioDiagnosticProgressViewAction = {
  id: "refresh_snapshot" | "continue_stream" | "open_route";
  transport: "http_get" | "sse_subscribe" | "route";
  targetPath: string;
  cursor?: string;
};

export type AgentStudioDiagnosticProgressActionsPacket = {
  schema: "agent-studio.progress-actions.v1";
  focus: {
    id: string;
    title: string;
    mode: AgentStudioDiagnosticFocus["mode"];
    source: AgentStudioDiagnosticFocus["source"];
  };
  jobId?: string;
  eventWindow: AgentStudioDiagnosticProgressView["eventWindow"];
  actions: AgentStudioDiagnosticProgressViewAction[];
};

export type AgentStudioDiagnosticProgressActionsValidation = {
  ok: boolean;
  packet?: AgentStudioDiagnosticProgressActionsPacket;
  reasons: string[];
};

export type AgentStudioDiagnosticProgressActionPlan = {
  recommendedAction?: AgentStudioDiagnosticProgressViewAction;
  reasons: Array<"snapshot_required" | "replay_gap" | "refresh_available" | "stream_available" | "route_available" | "missing_actions">;
  runnable: boolean;
};

export type AgentStudioDiagnosticProgressActionExecutionIntent = {
  actionId: AgentStudioDiagnosticProgressViewAction["id"];
  cursor?: string;
  focusId: string;
  jobId?: string;
  reasons: AgentStudioDiagnosticProgressActionPlan["reasons"];
  runnable: boolean;
  targetPath: string;
  transport: AgentStudioDiagnosticProgressViewAction["transport"];
};

export type AgentStudioDiagnosticProgressActionExecutionPreflight = {
  intent?: AgentStudioDiagnosticProgressActionExecutionIntent;
  ok: boolean;
  reasons: Array<
    | "missing_intent"
    | "not_runnable"
    | "missing_focus"
    | "missing_target"
    | "invalid_http_target"
    | "invalid_sse_target"
    | "invalid_route_target"
  >;
};

export type AgentStudioDiagnosticProgressActionExecutionPacket = {
  schema: "agent-studio.progress-action-execution.v1";
  focus: AgentStudioDiagnosticProgressActionsPacket["focus"];
  jobId?: string;
  eventWindow: AgentStudioDiagnosticProgressView["eventWindow"];
  intent: AgentStudioDiagnosticProgressActionExecutionIntent;
  preflight: Omit<AgentStudioDiagnosticProgressActionExecutionPreflight, "intent">;
  routeAnchor?: string;
};

export type AgentStudioDiagnosticProgressActionExecutionValidation = {
  ok: boolean;
  packet?: AgentStudioDiagnosticProgressActionExecutionPacket;
  reasons: string[];
};

export type AgentStudioDiagnosticProgressActionRunnerPlan =
  | {
      kind: "blocked";
      packet: AgentStudioDiagnosticProgressActionExecutionPacket;
      reasons: AgentStudioDiagnosticProgressActionExecutionPreflight["reasons"];
    }
  | {
      kind: "http_request";
      method: "GET";
      packet: AgentStudioDiagnosticProgressActionExecutionPacket;
      targetPath: string;
    }
  | {
      kind: "sse_subscribe";
      cursor?: string;
      packet: AgentStudioDiagnosticProgressActionExecutionPacket;
      targetPath: string;
    }
  | {
      kind: "route_navigation";
      packet: AgentStudioDiagnosticProgressActionExecutionPacket;
      routeAnchor: string;
    };

export type AgentStudioDiagnosticProgressActionRunnerAuditPlan = PlatformAgentRunnerHandoffAuditPlan;

export type AgentStudioDiagnosticProgressActionRunnerAuditPacket = PlatformAgentRunnerHandoffAuditPacket & {
  executionPacket: AgentStudioDiagnosticProgressActionExecutionPacket;
  plan: AgentStudioDiagnosticProgressActionRunnerAuditPlan;
};

export type AgentStudioDiagnosticProgressActionRunnerAuditValidation = {
  ok: boolean;
  packet?: AgentStudioDiagnosticProgressActionRunnerAuditPacket;
  reasons: string[];
};

export type AgentStudioDiagnosticProgressActionRunnerResultOutcome = PlatformAgentRunnerHandoffResultOutcome;

export type AgentStudioDiagnosticProgressActionRunnerResultPacket = PlatformAgentRunnerHandoffResultPacket & {
  auditPacket: AgentStudioDiagnosticProgressActionRunnerAuditPacket;
  outcome: AgentStudioDiagnosticProgressActionRunnerResultOutcome;
};

export type AgentStudioDiagnosticProgressActionRunnerResultValidation = {
  ok: boolean;
  packet?: AgentStudioDiagnosticProgressActionRunnerResultPacket;
  reasons: string[];
};

export type AgentStudioDiagnosticProgressActionRunnerResultFollowUp = PlatformAgentRunnerHandoffFollowUp;

export type AgentStudioDiagnosticProgressActionRunnerFollowUpPacket = PlatformAgentRunnerHandoffFollowUpPacket & {
  resultPacket: AgentStudioDiagnosticProgressActionRunnerResultPacket;
  followUp: AgentStudioDiagnosticProgressActionRunnerResultFollowUp;
};

export type AgentStudioDiagnosticProgressActionRunnerFollowUpValidation = {
  ok: boolean;
  packet?: AgentStudioDiagnosticProgressActionRunnerFollowUpPacket;
  reasons: string[];
};

export type AgentStudioDiagnosticStreamHandoffPacket = {
  schema: "agent-studio.progress-stream-handoff.v1";
  focus: {
    id: string;
    title: string;
    mode: AgentStudioDiagnosticFocus["mode"];
    source: AgentStudioDiagnosticFocus["source"];
  };
  jobId?: string;
  streamPath: string;
  continueCursorPath: string;
  routeAnchor?: string;
  cursor?: string;
  eventWindow: AgentStudioDiagnosticProgressView["eventWindow"];
};

export type AgentStudioDiagnosticStreamHandoffValidation = {
  ok: boolean;
  packet?: AgentStudioDiagnosticStreamHandoffPacket;
  reasons: string[];
};

export type AgentStudioDiagnosticFocusTimelineLabels = {
  stage: string;
  updated: string;
  latestEvent: string;
  eventCount: string;
  replayGap: string;
  historyCapped: string;
  snapshotRequired: string;
  runnableNodes: string;
  runningNodes: string;
  blockedNodes: string;
  resumeHint: string;
  resumeRetryable: string;
  resumeNode: string;
  continuation: string;
  dynamicQueue: string;
  compactionPresent: string;
  compactionUsable: string;
  compactionRenderable: string;
  compactionStoreBacked: string;
  compactionReferenceOnly: string;
  compactionReason: string;
};

export function buildAgentStudioDiagnosticFocus({
  formatNumber = String,
  id,
  labels,
  meta,
  mode,
  payload,
  source,
  title
}: {
  formatNumber?: (value: number) => string;
  id: string;
  labels: AgentStudioDiagnosticFocusTimelineLabels;
  meta?: string;
  mode: AgentStudioDiagnosticFocus["mode"];
  payload: unknown;
  source: AgentStudioDiagnosticFocus["source"];
  title: string;
}): AgentStudioDiagnosticFocus {
  const resumeSafety = agentDiagnosticFocusResumeSafety(payload);
  const recommendedAction = agentDiagnosticFocusRecommendedActionForPayload(payload, resumeSafety);
  const recoveryCommand = agentDiagnosticFocusRecoveryCommand(payload, resumeSafety);
  const progressView = agentDiagnosticFocusProgressView(payload);
  const focus = {
    id,
    meta,
    mode,
    recommendedAction,
    recommendedActionPath: recoveryCommand.targetPath,
    recoveryCommand,
    resumeSafety,
    source,
    status: textPayloadValue(recordPayload(payload), "status"),
    title,
    progressView,
    timeline: agentDiagnosticFocusTimeline(payload, labels, formatNumber),
    events: agentDiagnosticFocusEvents(payload)
  };
  return {
    ...focus,
    progressActionsPacket: agentDiagnosticProgressActionsPacket(focus),
    progressExecutionPacket: agentDiagnosticFocusProgressExecutionPacket(payload),
    progressRunnerResultPacket: agentDiagnosticFocusProgressRunnerResultPacket(payload),
    progressRunnerFollowUpPacket: agentDiagnosticFocusProgressRunnerFollowUpPacket(payload),
    recoveryPacket: agentDiagnosticFocusRecoveryPacket(focus),
    streamHandoffPacket: agentDiagnosticFocusStreamHandoffPacket(focus)
  };
}

export function agentDiagnosticFocusRecoveryCommand(
  payload: unknown,
  safety: AgentStudioDiagnosticFocusResumeSafety = agentDiagnosticFocusResumeSafety(payload)
): AgentStudioDiagnosticRecoveryCommand {
  const action = agentDiagnosticFocusRecommendedActionForPayload(payload, safety);
  const record = recordPayload(payload);
  const cursor = recordPayload(record?.diagnosticProgressCursor);
  const latestEventId = textPayloadValue(cursor, "latestEventId", "lastEventId");
  return {
    action,
    cursor: action === "continue_from_cursor" ? latestEventId : undefined,
    reasons: safety.reasons,
    routeAnchor: action === "inspect_payload" ? textPayloadValue(record, "diagnosticJobRouteAnchor") : textPayloadValue(record, "diagnosticProgressRouteAnchor"),
    safetyStatus: safety.status,
    targetPath: agentDiagnosticFocusRecommendedActionPath(payload, action),
    transport: recoveryCommandTransport(action)
  };
}

export function agentDiagnosticFocusRecoveryPacket(
  focus: Pick<AgentStudioDiagnosticFocus, "id" | "meta" | "mode" | "recoveryCommand" | "source" | "status" | "title">
): AgentStudioDiagnosticRecoveryPacket | undefined {
  if (!focus.recoveryCommand) return undefined;
  return {
    schema: "agent-studio.diagnostic-recovery.v1",
    focus: {
      id: focus.id,
      meta: focus.meta,
      mode: focus.mode,
      source: focus.source,
      status: focus.status,
      title: focus.title
    },
    command: focus.recoveryCommand
  };
}

export function serializeAgentDiagnosticRecoveryPacket(packet: AgentStudioDiagnosticRecoveryPacket): string {
  return JSON.stringify(packet, null, 2);
}

export function agentDiagnosticProgressActionsPacket(
  focus: Pick<AgentStudioDiagnosticFocus, "id" | "mode" | "progressView" | "source" | "title">
): AgentStudioDiagnosticProgressActionsPacket | undefined {
  const progressView = focus.progressView;
  if (!progressView?.actions.length) return undefined;
  return {
    schema: "agent-studio.progress-actions.v1",
    focus: {
      id: focus.id,
      mode: focus.mode,
      source: focus.source,
      title: focus.title
    },
    jobId: progressView.jobId,
    eventWindow: progressView.eventWindow,
    actions: progressView.actions
  };
}

export function serializeAgentDiagnosticProgressActionsPacket(packet: AgentStudioDiagnosticProgressActionsPacket): string {
  return JSON.stringify(packet, null, 2);
}

export function parseAgentDiagnosticProgressActionsPacket(
  value: unknown
): AgentStudioDiagnosticProgressActionsValidation {
  const packet = typeof value === "string" ? parseJsonRecord(value) : recordPayload(value);
  if (!packet) return { ok: false, reasons: ["missing_packet"] };
  const reasons: string[] = [];
  if (packet.schema !== "agent-studio.progress-actions.v1") reasons.push("invalid_schema");

  const focus = recordPayload(packet.focus);
  const focusMode = focus && isDiagnosticFocusMode(focus.mode) ? focus.mode : undefined;
  const focusSource = focus && isDiagnosticFocusSource(focus.source) ? focus.source : undefined;
  if (!focus) {
    reasons.push("missing_focus");
  } else if (
    !strictStringPayloadValue(focus, "id") ||
    !strictStringPayloadValue(focus, "title") ||
    !focusMode ||
    !focusSource
  ) {
    reasons.push("invalid_focus");
  }

  const eventWindow = recordPayload(packet.eventWindow);
  if (!eventWindow) reasons.push("missing_event_window");
  const actions = Array.isArray(packet.actions)
    ? packet.actions.map(progressActionPayload).filter((action): action is AgentStudioDiagnosticProgressViewAction => Boolean(action))
    : [];
  if (!Array.isArray(packet.actions) || !packet.actions.length) {
    reasons.push("missing_actions");
  } else if (actions.length !== packet.actions.length) {
    reasons.push("invalid_actions");
  }

  if (reasons.length || !focus || !focusMode || !focusSource || !eventWindow || !actions.length) {
    return { ok: false, reasons };
  }

  return {
    ok: true,
    packet: {
      schema: "agent-studio.progress-actions.v1",
      focus: {
        id: strictStringPayloadValue(focus, "id")!,
        mode: focusMode,
        source: focusSource,
        title: strictStringPayloadValue(focus, "title")!
      },
      jobId: strictStringPayloadValue(packet, "jobId"),
      eventWindow: {
        count: strictStringPayloadValue(eventWindow, "count"),
        firstEventId: strictStringPayloadValue(eventWindow, "firstEventId"),
        latestEventId: strictStringPayloadValue(eventWindow, "latestEventId"),
        capped: booleanPayloadValue(eventWindow, "capped"),
        replayGap: booleanPayloadValue(eventWindow, "replayGap"),
        snapshotRequired: booleanPayloadValue(eventWindow, "snapshotRequired")
      },
      actions
    },
    reasons: []
  };
}

export function agentDiagnosticProgressActionPlan(
  packet: AgentStudioDiagnosticProgressActionsPacket
): AgentStudioDiagnosticProgressActionPlan {
  const reasons: AgentStudioDiagnosticProgressActionPlan["reasons"] = [];
  if (!packet.actions.length) return { runnable: false, reasons: ["missing_actions"] };
  const refreshAction = packet.actions.find((action) => action.id === "refresh_snapshot");
  const streamAction = packet.actions.find((action) => action.id === "continue_stream");
  const routeAction = packet.actions.find((action) => action.id === "open_route");
  if (packet.eventWindow.snapshotRequired) reasons.push("snapshot_required");
  if (packet.eventWindow.replayGap) reasons.push("replay_gap");
  if (refreshAction) reasons.push("refresh_available");
  if (streamAction) reasons.push("stream_available");
  if (routeAction) reasons.push("route_available");
  const recommendedAction = (packet.eventWindow.snapshotRequired || packet.eventWindow.replayGap)
    ? refreshAction ?? routeAction
    : streamAction ?? refreshAction ?? routeAction;
  return {
    recommendedAction,
    reasons,
    runnable: Boolean(recommendedAction)
  };
}

export function agentDiagnosticProgressActionExecutionIntent(
  packet: AgentStudioDiagnosticProgressActionsPacket
): AgentStudioDiagnosticProgressActionExecutionIntent | undefined {
  const plan = agentDiagnosticProgressActionPlan(packet);
  const action = plan.recommendedAction;
  if (!action) return undefined;
  return {
    actionId: action.id,
    cursor: action.cursor,
    focusId: packet.focus.id,
    jobId: packet.jobId,
    reasons: plan.reasons,
    runnable: plan.runnable,
    targetPath: action.targetPath,
    transport: action.transport
  };
}

export function agentDiagnosticProgressActionExecutionPreflight(
  packet: AgentStudioDiagnosticProgressActionsPacket
): AgentStudioDiagnosticProgressActionExecutionPreflight {
  const intent = agentDiagnosticProgressActionExecutionIntent(packet);
  if (!intent) return { ok: false, reasons: ["missing_intent"] };
  const reasons: AgentStudioDiagnosticProgressActionExecutionPreflight["reasons"] = [];
  if (!intent.runnable) reasons.push("not_runnable");
  if (!intent.focusId.trim()) reasons.push("missing_focus");
  if (!intent.targetPath.trim()) reasons.push("missing_target");
  if (intent.transport === "http_get" && !isAgentProgressHttpTarget(intent.targetPath)) {
    reasons.push("invalid_http_target");
  }
  if (intent.transport === "sse_subscribe" && !isAgentProgressSseTarget(intent.targetPath)) {
    reasons.push("invalid_sse_target");
  }
  if (intent.transport === "route" && !isAgentStudioRouteTarget(intent.targetPath)) {
    reasons.push("invalid_route_target");
  }
  return {
    intent,
    ok: !reasons.length,
    reasons
  };
}

export function agentDiagnosticProgressActionExecutionPacket(
  packet: AgentStudioDiagnosticProgressActionsPacket
): AgentStudioDiagnosticProgressActionExecutionPacket | undefined {
  const preflight = agentDiagnosticProgressActionExecutionPreflight(packet);
  if (!preflight.intent) return undefined;
  const routeAnchor = packet.actions.find((action) => action.id === "open_route")?.targetPath;
  return {
    schema: "agent-studio.progress-action-execution.v1",
    focus: packet.focus,
    jobId: packet.jobId,
    eventWindow: packet.eventWindow,
    intent: preflight.intent,
    preflight: {
      ok: preflight.ok,
      reasons: preflight.reasons
    },
    ...(routeAnchor ? { routeAnchor } : {})
  };
}

export function serializeAgentDiagnosticProgressActionExecutionPacket(
  packet: AgentStudioDiagnosticProgressActionExecutionPacket
): string {
  return JSON.stringify(packet, null, 2);
}

export function parseAgentDiagnosticProgressActionExecutionPacket(
  value: unknown
): AgentStudioDiagnosticProgressActionExecutionValidation {
  const packet = typeof value === "string" ? parseJsonRecord(value) : recordPayload(value);
  if (!packet) return { ok: false, reasons: ["missing_packet"] };
  const reasons: string[] = [];
  if (packet.schema !== "agent-studio.progress-action-execution.v1") reasons.push("invalid_schema");

  const focus = recordPayload(packet.focus);
  const focusMode = focus && isDiagnosticFocusMode(focus.mode) ? focus.mode : undefined;
  const focusSource = focus && isDiagnosticFocusSource(focus.source) ? focus.source : undefined;
  if (!focus) {
    reasons.push("missing_focus");
  } else if (
    !strictStringPayloadValue(focus, "id") ||
    !strictStringPayloadValue(focus, "title") ||
    !focusMode ||
    !focusSource
  ) {
    reasons.push("invalid_focus");
  }

  const eventWindow = recordPayload(packet.eventWindow);
  if (!eventWindow) reasons.push("missing_event_window");
  const intent = progressActionExecutionIntentPayload(packet.intent);
  if (!intent) reasons.push("invalid_intent");
  const preflight = progressActionExecutionPreflightPayload(packet.preflight);
  if (!preflight) reasons.push("invalid_preflight");
  const routeAnchor = strictStringPayloadValue(packet, "routeAnchor");
  if (routeAnchor && !isAgentStudioRouteTarget(routeAnchor)) reasons.push("invalid_route_anchor");

  if (reasons.length || !focus || !focusMode || !focusSource || !eventWindow || !intent || !preflight) {
    return { ok: false, reasons };
  }

  return {
    ok: true,
    packet: {
      schema: "agent-studio.progress-action-execution.v1",
      focus: {
        id: strictStringPayloadValue(focus, "id")!,
        mode: focusMode,
        source: focusSource,
        title: strictStringPayloadValue(focus, "title")!
      },
      jobId: strictStringPayloadValue(packet, "jobId"),
      eventWindow: {
        count: strictStringPayloadValue(eventWindow, "count"),
        firstEventId: strictStringPayloadValue(eventWindow, "firstEventId"),
        latestEventId: strictStringPayloadValue(eventWindow, "latestEventId"),
        capped: booleanPayloadValue(eventWindow, "capped"),
        replayGap: booleanPayloadValue(eventWindow, "replayGap"),
        snapshotRequired: booleanPayloadValue(eventWindow, "snapshotRequired")
      },
      intent,
      preflight,
      ...(routeAnchor ? { routeAnchor } : {})
    },
    reasons: []
  };
}

export function agentDiagnosticProgressActionExecutionRouteAnchor(
  packet: AgentStudioDiagnosticProgressActionExecutionPacket
): string | undefined {
  return packet.routeAnchor && isAgentStudioRouteTarget(packet.routeAnchor)
    ? setQueryParam(packet.routeAnchor, "diagnosticProgressExecution", JSON.stringify(packet))
    : undefined;
}

export function agentDiagnosticProgressActionRunnerPlan(
  packet: AgentStudioDiagnosticProgressActionExecutionPacket
): AgentStudioDiagnosticProgressActionRunnerPlan {
  if (!packet.preflight.ok) {
    return {
      kind: "blocked",
      packet,
      reasons: packet.preflight.reasons
    };
  }
  if (packet.intent.transport === "http_get") {
    return {
      kind: "http_request",
      method: "GET",
      packet,
      targetPath: packet.intent.targetPath
    };
  }
  if (packet.intent.transport === "sse_subscribe") {
    return {
      kind: "sse_subscribe",
      cursor: packet.intent.cursor,
      packet,
      targetPath: packet.intent.targetPath
    };
  }
  return {
    kind: "route_navigation",
    packet,
    routeAnchor: agentDiagnosticProgressActionExecutionRouteAnchor(packet) ?? packet.intent.targetPath
  };
}

export function agentDiagnosticProgressActionRunnerAuditPacket(
  packet: AgentStudioDiagnosticProgressActionExecutionPacket
): AgentStudioDiagnosticProgressActionRunnerAuditPacket {
  const plan = serializableRunnerPlan(agentDiagnosticProgressActionRunnerPlan(packet));
  return {
    schema: "agent-studio.progress-action-runner-audit.v1",
    executionPacket: packet,
    plan,
    runnable: plan.kind !== "blocked"
  };
}

export function serializeAgentDiagnosticProgressActionRunnerAuditPacket(
  packet: AgentStudioDiagnosticProgressActionRunnerAuditPacket
): string {
  return JSON.stringify(packet, null, 2);
}

export function parseAgentDiagnosticProgressActionRunnerAuditPacket(
  value: unknown
): AgentStudioDiagnosticProgressActionRunnerAuditValidation {
  const payload = typeof value === "string" ? parseJsonRecord(value) : recordPayload(value);
  if (!payload) return { ok: false, reasons: ["missing_packet"] };
  const reasons: string[] = [];
  if (payload.schema !== "agent-studio.progress-action-runner-audit.v1") reasons.push("invalid_schema");
  const execution = parseAgentDiagnosticProgressActionExecutionPacket(payload.executionPacket);
  if (!execution.ok || !execution.packet) reasons.push("invalid_execution_packet");
  const plan = runnerAuditPlanPayload(payload.plan);
  if (!plan) reasons.push("invalid_plan");
  if (reasons.length || !execution.packet || !plan) return { ok: false, reasons };
  const packet = agentDiagnosticProgressActionRunnerAuditPacket(execution.packet);
  if (!runnerAuditPlansEqual(plan, packet.plan)) reasons.push("plan_mismatch");
  if (typeof payload.runnable !== "boolean") {
    reasons.push("invalid_runnable");
  } else if (payload.runnable !== packet.runnable) {
    reasons.push("runnable_mismatch");
  }
  if (reasons.length) return { ok: false, reasons };
  return {
    ok: true,
    packet,
    reasons: []
  };
}

export function agentDiagnosticProgressActionRunnerResultPacket(
  auditPacket: AgentStudioDiagnosticProgressActionRunnerAuditPacket,
  outcome: AgentStudioDiagnosticProgressActionRunnerResultOutcome = defaultRunnerResultOutcome(auditPacket)
): AgentStudioDiagnosticProgressActionRunnerResultPacket {
  return platformAgentRunnerHandoffResultPacket(auditPacket, outcome) as AgentStudioDiagnosticProgressActionRunnerResultPacket;
}

export function serializeAgentDiagnosticProgressActionRunnerResultPacket(
  packet: AgentStudioDiagnosticProgressActionRunnerResultPacket
): string {
  return JSON.stringify(packet, null, 2);
}

export function parseAgentDiagnosticProgressActionRunnerResultPacket(
  value: unknown
): AgentStudioDiagnosticProgressActionRunnerResultValidation {
  const payload = typeof value === "string" ? parseJsonRecord(value) : recordPayload(value);
  if (!payload) return { ok: false, reasons: ["missing_packet"] };
  const reasons: string[] = [];
  if (payload.schema !== "agent-studio.progress-action-runner-result.v1") reasons.push("invalid_schema");
  const audit = parseAgentDiagnosticProgressActionRunnerAuditPacket(payload.auditPacket);
  if (!audit.ok || !audit.packet) reasons.push("invalid_audit_packet");
  const outcome = audit.packet ? runnerResultOutcomePayload(payload.outcome, audit.packet.plan.kind) : null;
  if (audit.packet && !outcome) reasons.push("invalid_outcome");
  if (reasons.length || !audit.packet || !outcome) return { ok: false, reasons };
  return {
    ok: true,
    packet: agentDiagnosticProgressActionRunnerResultPacket(audit.packet, outcome),
    reasons: []
  };
}

export function agentDiagnosticProgressActionRunnerResultRouteAnchor(
  packet: AgentStudioDiagnosticProgressActionRunnerResultPacket
): string | undefined {
  const routeAnchor = packet.auditPacket.executionPacket.routeAnchor;
  return routeAnchor && isAgentStudioRouteTarget(routeAnchor)
    ? setQueryParam(routeAnchor, "diagnosticProgressRunnerResult", JSON.stringify(packet))
    : undefined;
}

export function agentDiagnosticProgressActionRunnerResultSummary(
  packet: AgentStudioDiagnosticProgressActionRunnerResultPacket
): string {
  const outcome = packet.outcome;
  const details = [`${outcome.status}: ${outcome.planKind}`];
  if (outcome.status === "blocked" && outcome.reasons.length) {
    details.push(`reasons=${outcome.reasons.join(",")}`);
  }
  if (outcome.status === "completed") {
    if (outcome.eventId) details.push(`eventId=${outcome.eventId}`);
    if (outcome.routeAnchor) details.push(`routeAnchor=${outcome.routeAnchor}`);
    if (typeof outcome.statusCode === "number") details.push(`statusCode=${outcome.statusCode}`);
  }
  if (outcome.status === "failed") {
    details.push(`error=${outcome.error}`);
    if (typeof outcome.statusCode === "number") details.push(`statusCode=${outcome.statusCode}`);
  }
  return details.join("; ");
}

export function agentDiagnosticProgressActionRunnerResultFollowUp(
  packet: AgentStudioDiagnosticProgressActionRunnerResultPacket
): AgentStudioDiagnosticProgressActionRunnerResultFollowUp {
  return platformAgentRunnerHandoffFollowUpPacket(packet).followUp;
}

export function agentDiagnosticProgressActionRunnerFollowUpPacket(
  resultPacket: AgentStudioDiagnosticProgressActionRunnerResultPacket
): AgentStudioDiagnosticProgressActionRunnerFollowUpPacket {
  return platformAgentRunnerHandoffFollowUpPacket(resultPacket) as AgentStudioDiagnosticProgressActionRunnerFollowUpPacket;
}

export function serializeAgentDiagnosticProgressActionRunnerFollowUpPacket(
  packet: AgentStudioDiagnosticProgressActionRunnerFollowUpPacket
): string {
  return JSON.stringify(packet, null, 2);
}

export function parseAgentDiagnosticProgressActionRunnerFollowUpPacket(
  value: unknown
): AgentStudioDiagnosticProgressActionRunnerFollowUpValidation {
  const payload = typeof value === "string" ? parseJsonRecord(value) : recordPayload(value);
  if (!payload) return { ok: false, reasons: ["missing_packet"] };
  const reasons: string[] = [];
  if (payload.schema !== "agent-studio.progress-action-runner-follow-up.v1") reasons.push("invalid_schema");
  const result = parseAgentDiagnosticProgressActionRunnerResultPacket(payload.resultPacket);
  if (!result.ok || !result.packet) reasons.push("invalid_result_packet");
  const followUp = runnerFollowUpPayload(payload.followUp);
  if (!followUp) reasons.push("invalid_follow_up");
  if (reasons.length || !result.packet || !followUp) return { ok: false, reasons };
  const packet = agentDiagnosticProgressActionRunnerFollowUpPacket(result.packet);
  if (!runnerFollowUpsEqual(followUp, packet.followUp)) reasons.push("follow_up_mismatch");
  if (reasons.length) return { ok: false, reasons };
  return {
    ok: true,
    packet,
    reasons: []
  };
}

export function agentDiagnosticProgressActionRunnerFollowUpRouteAnchor(
  packet: AgentStudioDiagnosticProgressActionRunnerFollowUpPacket
): string | undefined {
  const routeAnchor = agentDiagnosticProgressActionRunnerResultRouteAnchor(packet.resultPacket);
  return routeAnchor && isAgentStudioRouteTarget(routeAnchor)
    ? setQueryParam(routeAnchor, "diagnosticProgressRunnerFollowUp", JSON.stringify(packet))
    : undefined;
}

export function agentDiagnosticFocusProgressExecutionPacket(payload: unknown): AgentStudioDiagnosticProgressActionExecutionPacket | undefined {
  const record = recordPayload(payload);
  const runnerHandoff = recordPayload(recordPayload(record?.progress)?.runnerHandoff);
  const validation = parseAgentDiagnosticProgressActionExecutionPacket(
    record?.diagnosticProgressExecutionPacket ?? runnerHandoff?.executionPacket
  );
  return validation.ok ? validation.packet : undefined;
}

export function agentDiagnosticFocusProgressRunnerResultPacket(payload: unknown): AgentStudioDiagnosticProgressActionRunnerResultPacket | undefined {
  const record = recordPayload(payload);
  const runnerHandoff = recordPayload(recordPayload(record?.progress)?.runnerHandoff);
  const validation = parseAgentDiagnosticProgressActionRunnerResultPacket(
    record?.diagnosticProgressRunnerResultPacket ?? runnerHandoff?.resultPacket
  );
  return validation.ok ? validation.packet : undefined;
}

export function agentDiagnosticFocusProgressRunnerFollowUpPacket(payload: unknown): AgentStudioDiagnosticProgressActionRunnerFollowUpPacket | undefined {
  const record = recordPayload(payload);
  const runnerHandoff = recordPayload(recordPayload(record?.progress)?.runnerHandoff);
  const validation = parseAgentDiagnosticProgressActionRunnerFollowUpPacket(
    record?.diagnosticProgressRunnerFollowUpPacket ?? runnerHandoff?.followUpPacket
  );
  if (validation.ok) return validation.packet;
  const resultPacket = agentDiagnosticFocusProgressRunnerResultPacket(payload);
  return resultPacket ? agentDiagnosticProgressActionRunnerFollowUpPacket(resultPacket) : undefined;
}

export function agentDiagnosticFocusStreamHandoffPacket(
  focus: Pick<AgentStudioDiagnosticFocus, "id" | "mode" | "progressView" | "source" | "title">
): AgentStudioDiagnosticStreamHandoffPacket | undefined {
  const progressView = focus.progressView;
  const streamPath = progressView?.controls.streamPath;
  const continueCursorPath = progressView?.controls.continueCursorPath;
  if (!streamPath || !continueCursorPath) return undefined;
  return {
    schema: "agent-studio.progress-stream-handoff.v1",
    focus: {
      id: focus.id,
      mode: focus.mode,
      source: focus.source,
      title: focus.title
    },
    jobId: progressView.jobId,
    streamPath,
    continueCursorPath,
    routeAnchor: progressView.controls.routeAnchor,
    cursor: progressView.eventWindow.latestEventId,
    eventWindow: progressView.eventWindow
  };
}

export function serializeAgentDiagnosticStreamHandoffPacket(packet: AgentStudioDiagnosticStreamHandoffPacket): string {
  return JSON.stringify(packet, null, 2);
}

export function agentDiagnosticStreamHandoffRouteAnchor(
  packet: AgentStudioDiagnosticStreamHandoffPacket
): string | undefined {
  return packet.routeAnchor
    ? setQueryParam(packet.routeAnchor, "diagnosticStreamHandoff", JSON.stringify(packet))
    : undefined;
}

export function parseAgentDiagnosticStreamHandoffPacket(
  value: unknown
): AgentStudioDiagnosticStreamHandoffValidation {
  const packet = typeof value === "string" ? parseJsonRecord(value) : recordPayload(value);
  if (!packet) return { ok: false, reasons: ["missing_packet"] };
  const reasons: string[] = [];
  if (packet.schema !== "agent-studio.progress-stream-handoff.v1") reasons.push("invalid_schema");

  const focus = recordPayload(packet.focus);
  const focusMode = focus && isDiagnosticFocusMode(focus.mode) ? focus.mode : undefined;
  const focusSource = focus && isDiagnosticFocusSource(focus.source) ? focus.source : undefined;
  if (!focus) {
    reasons.push("missing_focus");
  } else if (
    !strictStringPayloadValue(focus, "id") ||
    !strictStringPayloadValue(focus, "title") ||
    !focusMode ||
    !focusSource
  ) {
    reasons.push("invalid_focus");
  }

  const streamPath = strictStringPayloadValue(packet, "streamPath");
  const continueCursorPath = strictStringPayloadValue(packet, "continueCursorPath");
  if (!streamPath) reasons.push("missing_stream_path");
  if (!continueCursorPath) reasons.push("missing_continue_cursor_path");

  const cursor = strictStringPayloadValue(packet, "cursor");
  if (cursor && continueCursorPath && queryParamValue(continueCursorPath, "afterEventId") !== cursor) {
    reasons.push("cursor_mismatch");
  }

  const eventWindow = recordPayload(packet.eventWindow);
  if (!eventWindow) reasons.push("missing_event_window");

  if (reasons.length || !focus || !focusMode || !focusSource || !streamPath || !continueCursorPath || !eventWindow) {
    return { ok: false, reasons };
  }

  return {
    ok: true,
    packet: {
      schema: "agent-studio.progress-stream-handoff.v1",
      focus: {
        id: strictStringPayloadValue(focus, "id")!,
        mode: focusMode,
        source: focusSource,
        title: strictStringPayloadValue(focus, "title")!
      },
      jobId: strictStringPayloadValue(packet, "jobId"),
      streamPath,
      continueCursorPath,
      routeAnchor: strictStringPayloadValue(packet, "routeAnchor"),
      cursor,
      eventWindow: {
        count: strictStringPayloadValue(eventWindow, "count"),
        firstEventId: strictStringPayloadValue(eventWindow, "firstEventId"),
        latestEventId: strictStringPayloadValue(eventWindow, "latestEventId"),
        capped: booleanPayloadValue(eventWindow, "capped"),
        replayGap: booleanPayloadValue(eventWindow, "replayGap"),
        snapshotRequired: booleanPayloadValue(eventWindow, "snapshotRequired")
      }
    },
    reasons: []
  };
}

export function agentDiagnosticFocusTimeline(
  payload: unknown,
  labels: AgentStudioDiagnosticFocusTimelineLabels,
  formatNumber: (value: number) => string = String
): Array<{ label: string; value: string }> {
  const record = recordPayload(payload);
  if (!record) return [];
  const progress = recordPayload(record.progress);
  const cursor = recordPayload(record.diagnosticProgressCursor);
  const plan = recordPayload(progress?.plan);
  const planReadiness = recordPayload(plan?.readiness);
  const planScheduling = recordPayload(plan?.scheduling);
  const resumeHint = recordPayload(plan?.resumeHint);
  const runtimeContinuation = recordPayload(record.runtimeContinuation);
  const runtimeContinuationExecution = recordPayload(record.runtimeContinuationExecution);
  const compactionReadiness = recordPayload(record.contextCompactionReadiness);
  const queueItems = Array.isArray(record.runtimeDynamicNodeQueueItems) ? record.runtimeDynamicNodeQueueItems : [];
  return compactTimelineRows([
    timelineRow(labels.stage, textPayloadValue(progress, "stage")),
    timelineRow(labels.updated, textPayloadValue(progress, "updatedAt") ?? textPayloadValue(record, "updatedAt")),
    timelineRow(labels.latestEvent, textPayloadValue(cursor, "latestEventId", "lastEventId")),
    timelineRow(labels.eventCount, textPayloadValue(cursor, "eventCount")),
    timelineRow(labels.replayGap, textPayloadValue(cursor, "replayGap")),
    timelineRow(labels.historyCapped, textPayloadValue(cursor, "eventHistoryCapped")),
    timelineRow(labels.snapshotRequired, textPayloadValue(record, "diagnosticProgressSnapshotRequired")),
    timelineRow(labels.runnableNodes, arrayCountValue(planScheduling?.runnableNodeIds, formatNumber)),
    timelineRow(labels.runningNodes, arrayCountValue(planReadiness?.runningNodeIds, formatNumber)),
    timelineRow(labels.blockedNodes, arrayCountValue(planReadiness?.blockedNodeIds, formatNumber)),
    timelineRow(labels.resumeHint, textPayloadValue(resumeHint, "nodeId")),
    timelineRow(labels.resumeRetryable, textPayloadValue(resumeHint, "retryable")),
    timelineRow(labels.resumeNode, textPayloadValue(runtimeContinuation, "resumeNodeId")),
    timelineRow(labels.continuation, textPayloadValue(runtimeContinuationExecution, "status", "nodeStatus")),
    timelineRow(labels.compactionPresent, textPayloadValue(compactionReadiness, "present")),
    timelineRow(labels.compactionUsable, textPayloadValue(compactionReadiness, "usable")),
    timelineRow(labels.compactionRenderable, textPayloadValue(compactionReadiness, "modelRenderable")),
    timelineRow(labels.compactionStoreBacked, textPayloadValue(compactionReadiness, "storeBacked")),
    timelineRow(labels.compactionReferenceOnly, textPayloadValue(compactionReadiness, "referenceOnly")),
    timelineRow(labels.compactionReason, textPayloadValue(compactionReadiness, "reason")),
    queueItems.length ? timelineRow(labels.dynamicQueue, formatNumber(queueItems.length)) : null
  ]);
}

export function agentDiagnosticFocusEvents(payload: unknown): Array<{ id: string; stage: string; message: string; createdAt?: string }> {
  const record = recordPayload(payload);
  const progress = recordPayload(record?.progress);
  const events = Array.isArray(progress?.events)
    ? progress.events
    : Array.isArray(record?.events)
      ? record.events
      : [];
  return events
    .map(recordPayload)
    .filter((event): event is Record<string, unknown> => Boolean(event))
    .slice(-4)
    .map((event) => ({
      id: textPayloadValue(event, "eventId") ?? textPayloadValue(event, "id") ?? textPayloadValue(event, "createdAt") ?? "event",
      stage: textPayloadValue(event, "stage") ?? "event",
      message: textPayloadValue(event, "message") ?? textPayloadValue(event, "type") ?? "progress",
      createdAt: textPayloadValue(event, "createdAt")
    }));
}

export function agentDiagnosticFocusProgressView(payload: unknown): AgentStudioDiagnosticProgressView | undefined {
  const record = recordPayload(payload);
  if (!record) return undefined;
  const progress = recordPayload(record.progress);
  const cursor = recordPayload(record.diagnosticProgressCursor);
  const events = agentDiagnosticFocusEvents(payload);
  const refreshPath = textPayloadValue(record, "diagnosticProgressPath");
  const streamPath = textPayloadValue(record, "diagnosticProgressSubscriptionPath");
  const latestEventId = textPayloadValue(cursor, "latestEventId", "lastEventId");
  const continueCursorPath = streamPath && latestEventId
    ? appendQueryParamIfMissing(streamPath, "afterEventId", latestEventId)
    : streamPath;
  if (!progress && !cursor && !events.length && !refreshPath && !streamPath) return undefined;
  return {
    jobId: textPayloadValue(record, "jobId"),
    stage: textPayloadValue(progress, "stage"),
    updatedAt: textPayloadValue(progress, "updatedAt") ?? textPayloadValue(record, "updatedAt"),
    status: textPayloadValue(record, "status"),
    eventWindow: {
      count: textPayloadValue(cursor, "eventCount"),
      firstEventId: textPayloadValue(cursor, "firstEventId"),
      latestEventId,
      capped: booleanPayloadValue(cursor, "eventHistoryCapped"),
      replayGap: booleanPayloadValue(cursor, "replayGap"),
      snapshotRequired: booleanPayloadValue(record, "diagnosticProgressSnapshotRequired")
    },
    controls: {
      refreshPath,
      routeAnchor: textPayloadValue(record, "diagnosticProgressRouteAnchor"),
      streamPath,
      continueCursorPath
    },
    actions: agentDiagnosticProgressViewActions({
      continueCursorPath,
      cursor: latestEventId,
      refreshPath,
      routeAnchor: textPayloadValue(record, "diagnosticProgressRouteAnchor")
    }),
    events
  };
}

export function agentDiagnosticProgressViewActions({
  continueCursorPath,
  cursor,
  refreshPath,
  routeAnchor
}: {
  continueCursorPath?: string;
  cursor?: string;
  refreshPath?: string;
  routeAnchor?: string;
}): AgentStudioDiagnosticProgressViewAction[] {
  return compactProgressViewActions([
    refreshPath
      ? {
          id: "refresh_snapshot",
          targetPath: refreshPath,
          transport: "http_get"
        }
      : null,
    continueCursorPath
      ? {
          id: "continue_stream",
          targetPath: continueCursorPath,
          transport: "sse_subscribe",
          cursor
        }
      : null,
    routeAnchor
      ? {
          id: "open_route",
          targetPath: routeAnchor,
          transport: "route"
        }
      : null
  ]);
}

function agentDiagnosticFocusResumeSignals(payload: unknown): Parameters<typeof platformAgentResumeRecoveryPolicy>[0] {
  const record = recordPayload(payload);
  if (!record) return { diagnosticPayloadPresent: false };
  const cursor = recordPayload(record.diagnosticProgressCursor);
  const progress = recordPayload(record.progress);
  const plan = recordPayload(progress?.plan);
  const readiness = recordPayload(plan?.readiness);
  const resumeHint = recordPayload(plan?.resumeHint);
  return {
    diagnosticPayloadPresent: true,
    snapshotRequired: booleanPayloadValue(record, "diagnosticProgressSnapshotRequired"),
    replayGap: booleanPayloadValue(cursor, "replayGap"),
    eventHistoryCapped: booleanPayloadValue(cursor, "eventHistoryCapped"),
    afterEventIdFound: booleanPayloadValue(cursor, "afterEventIdFound"),
    progressPresent: Boolean(progress),
    cursorPresent: Boolean(cursor),
    resumeRetryable: booleanPayloadValue(resumeHint, "retryable"),
    failedPlanNodeCount: arrayLengthValue(readiness?.failedNodeIds),
    blockedPlanNodeCount: arrayLengthValue(readiness?.blockedNodeIds),
    contextCompactionReadiness: compactionReadinessPayload(record.contextCompactionReadiness)
  };
}

function agentDiagnosticFocusBackendResumeRecovery(payload: unknown): PlatformAgentResumeRecoveryPolicy | undefined {
  const record = recordPayload(payload);
  const recovery = recordPayload(record?.resumeRecovery);
  const safety = recordPayload(recovery?.safety);
  const status = safety?.status;
  const reasons = stringArrayPayload(safety?.reasons).filter(isResumeRecoveryReason);
  const recommendedAction = recovery?.recommendedAction;
  if (
    !recovery ||
    !isResumeSafetyStatus(status) ||
    reasons.length !== stringArrayPayload(safety?.reasons).length ||
    !isResumeRecoveryAction(recommendedAction)
  ) {
    return undefined;
  }
  return {
    safety: {
      status,
      reasons
    },
    recommendedAction
  };
}

function compactionReadinessPayload(value: unknown): PlatformAgentContextCompactionReadiness | undefined {
  const record = recordPayload(value);
  const reason = compactionReadinessReasonPayload(record?.reason);
  if (!record || !reason) return undefined;
  return {
    present: record.present === true,
    usable: record.usable === true,
    modelRenderable: record.modelRenderable === true,
    storeBacked: record.storeBacked === true,
    referenceOnly: record.referenceOnly === true,
    reason
  };
}

function compactionReadinessReasonPayload(value: unknown): PlatformAgentContextCompactionReadinessReason | undefined {
  return value === "ready" ||
    value === "missing" ||
    value === "not_compacted" ||
    value === "unsupported_version" ||
    value === "missing_summary" ||
    value === "reference_only_store"
    ? value
    : undefined;
}

export function agentDiagnosticFocusResumeSafety(payload: unknown): AgentStudioDiagnosticFocusResumeSafety {
  const backendPolicy = agentDiagnosticFocusBackendResumeRecovery(payload);
  if (backendPolicy) return backendPolicy.safety;
  return platformAgentResumeRecoveryPolicy(agentDiagnosticFocusResumeSignals(payload)).safety;
}

export function agentDiagnosticFocusRecommendedAction(
  safety: AgentStudioDiagnosticFocusResumeSafety
): AgentStudioDiagnosticFocusRecommendedAction {
  return platformAgentResumeRecoveryAction(safety);
}

function agentDiagnosticFocusRecommendedActionForPayload(
  payload: unknown,
  safety: AgentStudioDiagnosticFocusResumeSafety
): AgentStudioDiagnosticFocusRecommendedAction {
  return agentDiagnosticFocusBackendResumeRecovery(payload)?.recommendedAction ?? agentDiagnosticFocusRecommendedAction(safety);
}

export function agentDiagnosticFocusRecommendedActionPath(
  payload: unknown,
  action: AgentStudioDiagnosticFocusRecommendedAction
): string | undefined {
  const record = recordPayload(payload);
  if (!record) return undefined;
  if (action === "refresh_snapshot" || action === "refresh_progress") {
    return textPayloadValue(record, "diagnosticProgressPath");
  }
  if (action === "continue_from_cursor") {
    const subscriptionPath = textPayloadValue(record, "diagnosticProgressSubscriptionPath");
    const cursor = recordPayload(record.diagnosticProgressCursor);
    const latestEventId = textPayloadValue(cursor, "latestEventId", "lastEventId");
    return subscriptionPath && latestEventId
      ? appendQueryParamIfMissing(subscriptionPath, "afterEventId", latestEventId)
      : subscriptionPath;
  }
  return undefined;
}

function recoveryCommandTransport(
  action: AgentStudioDiagnosticFocusRecommendedAction
): AgentStudioDiagnosticRecoveryCommand["transport"] {
  if (action === "continue_from_cursor") return "sse_subscribe";
  if (action === "inspect_payload") return "manual_inspection";
  return "http_get";
}

function appendQueryParamIfMissing(path: string, key: string, value: string): string {
  const [baseWithQuery, hash = ""] = path.split("#", 2);
  const [base, query = ""] = baseWithQuery.split("?", 2);
  const params = new URLSearchParams(query);
  if (!params.has(key)) params.set(key, value);
  const nextPath = `${base}?${params}`;
  return hash ? `${nextPath}#${hash}` : nextPath;
}

function setQueryParam(path: string, key: string, value: string): string {
  const [baseWithQuery, hash = ""] = path.split("#", 2);
  const [base, query = ""] = baseWithQuery.split("?", 2);
  const params = new URLSearchParams(query);
  params.set(key, value);
  const nextPath = `${base}?${params}`;
  return hash ? `${nextPath}#${hash}` : nextPath;
}

function queryParamValue(path: string, key: string): string | undefined {
  const [baseWithQuery] = path.split("#", 2);
  const [, query = ""] = baseWithQuery.split("?", 2);
  return new URLSearchParams(query).get(key) ?? undefined;
}

function isAgentProgressHttpTarget(targetPath: string): boolean {
  return targetPath.startsWith("/api/agents/") && targetPath.includes("/progress");
}

function isAgentProgressSseTarget(targetPath: string): boolean {
  return targetPath.startsWith("/api/agents/") && targetPath.includes("/progress/stream");
}

function isAgentStudioRouteTarget(targetPath: string): boolean {
  if (!targetPath.startsWith("?")) return false;
  return new URLSearchParams(targetPath.slice(1)).get("section") === "agentStudio";
}

function timelineRow(label: string, value: string | undefined): { label: string; value: string } | null {
  return value ? { label, value } : null;
}

function arrayCountValue(value: unknown, formatNumber: (value: number) => string): string | undefined {
  return Array.isArray(value) ? formatNumber(value.length) : undefined;
}

function arrayLengthValue(value: unknown): number | undefined {
  return Array.isArray(value) ? value.length : undefined;
}

function compactTimelineRows(rows: Array<{ label: string; value: string } | null>): Array<{ label: string; value: string }> {
  return rows.filter((row): row is { label: string; value: string } => Boolean(row));
}

function compactProgressViewActions(
  actions: Array<AgentStudioDiagnosticProgressViewAction | null>
): AgentStudioDiagnosticProgressViewAction[] {
  return actions.filter((action): action is AgentStudioDiagnosticProgressViewAction => Boolean(action));
}

function progressActionPayload(value: unknown): AgentStudioDiagnosticProgressViewAction | null {
  const record = recordPayload(value);
  const id = record?.id;
  const transport = record?.transport;
  const targetPath = strictStringPayloadValue(record, "targetPath");
  if (!isProgressActionId(id) || !isProgressActionTransport(transport) || !targetPath) return null;
  if (
    (id === "refresh_snapshot" && transport !== "http_get") ||
    (id === "continue_stream" && transport !== "sse_subscribe") ||
    (id === "open_route" && transport !== "route")
  ) {
    return null;
  }
  return {
    id,
    targetPath,
    transport,
    cursor: strictStringPayloadValue(record, "cursor")
  };
}

function progressActionExecutionIntentPayload(value: unknown): AgentStudioDiagnosticProgressActionExecutionIntent | null {
  const record = recordPayload(value);
  const actionId = record?.actionId;
  const transport = record?.transport;
  const focusId = strictStringPayloadValue(record, "focusId");
  const targetPath = strictStringPayloadValue(record, "targetPath");
  const reasons = stringArrayPayload(record?.reasons).filter(isProgressActionPlanReason);
  if (
    !isProgressActionId(actionId) ||
    !isProgressActionTransport(transport) ||
    !isProgressActionTransportForId(actionId, transport) ||
    !focusId ||
    !targetPath ||
    reasons.length !== stringArrayPayload(record?.reasons).length ||
    typeof record?.runnable !== "boolean"
  ) {
    return null;
  }
  return {
    actionId,
    cursor: strictStringPayloadValue(record, "cursor"),
    focusId,
    jobId: strictStringPayloadValue(record, "jobId"),
    reasons,
    runnable: record.runnable,
    targetPath,
    transport
  };
}

function progressActionExecutionPreflightPayload(
  value: unknown
): Omit<AgentStudioDiagnosticProgressActionExecutionPreflight, "intent"> | null {
  const record = recordPayload(value);
  const reasons = stringArrayPayload(record?.reasons).filter(isProgressActionPreflightReason);
  if (!record || typeof record.ok !== "boolean" || reasons.length !== stringArrayPayload(record.reasons).length) {
    return null;
  }
  return {
    ok: record.ok,
    reasons
  };
}

function serializableRunnerPlan(
  plan: AgentStudioDiagnosticProgressActionRunnerPlan
): AgentStudioDiagnosticProgressActionRunnerAuditPlan {
  if (plan.kind === "blocked") {
    return {
      kind: "blocked",
      reasons: plan.reasons
    };
  }
  if (plan.kind === "http_request") {
    return {
      kind: "http_request",
      method: plan.method,
      targetPath: plan.targetPath
    };
  }
  if (plan.kind === "sse_subscribe") {
    return {
      kind: "sse_subscribe",
      cursor: plan.cursor,
      targetPath: plan.targetPath
    };
  }
  return {
    kind: "route_navigation",
    routeAnchor: plan.routeAnchor
  };
}

function defaultRunnerResultOutcome(
  auditPacket: AgentStudioDiagnosticProgressActionRunnerAuditPacket
): AgentStudioDiagnosticProgressActionRunnerResultOutcome {
  return auditPacket.plan.kind === "blocked"
    ? { status: "blocked", planKind: "blocked", reasons: auditPacket.plan.reasons }
    : { status: "pending", planKind: auditPacket.plan.kind };
}

function runnerPlanTargetPath(plan: AgentStudioDiagnosticProgressActionRunnerAuditPlan): string | undefined {
  if (plan.kind === "http_request" || plan.kind === "sse_subscribe") return plan.targetPath;
  if (plan.kind === "route_navigation") return plan.routeAnchor;
  return undefined;
}

function runnerPlanTransport(
  plan: AgentStudioDiagnosticProgressActionRunnerAuditPlan
): AgentStudioDiagnosticProgressActionRunnerResultFollowUp["transport"] {
  if (plan.kind === "http_request") return "http_get";
  if (plan.kind === "sse_subscribe") return "sse_subscribe";
  if (plan.kind === "route_navigation") return "route";
  return "manual_inspection";
}

function runnerFollowUpPayload(value: unknown): AgentStudioDiagnosticProgressActionRunnerResultFollowUp | null {
  const record = recordPayload(value);
  const action = record?.action;
  const transport = record?.transport;
  const reason = strictStringPayloadValue(record, "reason");
  if (!record || !isRunnerFollowUpAction(action) || !isRunnerFollowUpTransport(transport) || !reason) return null;
  return {
    action,
    cursor: strictStringPayloadValue(record, "cursor"),
    reason,
    routeAnchor: strictStringPayloadValue(record, "routeAnchor"),
    targetPath: strictStringPayloadValue(record, "targetPath"),
    transport
  };
}

function runnerFollowUpsEqual(
  left: AgentStudioDiagnosticProgressActionRunnerResultFollowUp,
  right: AgentStudioDiagnosticProgressActionRunnerResultFollowUp
): boolean {
  return (
    left.action === right.action &&
    left.cursor === right.cursor &&
    left.reason === right.reason &&
    left.routeAnchor === right.routeAnchor &&
    left.targetPath === right.targetPath &&
    left.transport === right.transport
  );
}

function runnerAuditPlanPayload(value: unknown): AgentStudioDiagnosticProgressActionRunnerAuditPlan | null {
  const record = recordPayload(value);
  const kind = record?.kind;
  if (!record || !isRunnerAuditPlanKind(kind)) return null;
  if (kind === "blocked") {
    const reasons = stringArrayPayload(record.reasons).filter(isProgressActionPreflightReason);
    return reasons.length === stringArrayPayload(record.reasons).length ? { kind, reasons } : null;
  }
  if (kind === "http_request") {
    const targetPath = strictStringPayloadValue(record, "targetPath");
    return record.method === "GET" && targetPath ? { kind, method: "GET", targetPath } : null;
  }
  if (kind === "sse_subscribe") {
    const targetPath = strictStringPayloadValue(record, "targetPath");
    return targetPath
      ? {
          kind,
          cursor: strictStringPayloadValue(record, "cursor"),
          targetPath
        }
      : null;
  }
  const routeAnchor = strictStringPayloadValue(record, "routeAnchor");
  return routeAnchor ? { kind, routeAnchor } : null;
}

function runnerAuditPlansEqual(
  left: AgentStudioDiagnosticProgressActionRunnerAuditPlan,
  right: AgentStudioDiagnosticProgressActionRunnerAuditPlan
): boolean {
  if (left.kind !== right.kind) return false;
  if (left.kind === "blocked" && right.kind === "blocked") {
    return left.reasons.length === right.reasons.length && left.reasons.every((reason, index) => reason === right.reasons[index]);
  }
  if (left.kind === "http_request" && right.kind === "http_request") {
    return left.method === right.method && left.targetPath === right.targetPath;
  }
  if (left.kind === "sse_subscribe" && right.kind === "sse_subscribe") {
    return left.cursor === right.cursor && left.targetPath === right.targetPath;
  }
  return left.kind === "route_navigation" && right.kind === "route_navigation" && left.routeAnchor === right.routeAnchor;
}

function runnerResultOutcomePayload(
  value: unknown,
  expectedPlanKind?: AgentStudioDiagnosticProgressActionRunnerAuditPlan["kind"]
): AgentStudioDiagnosticProgressActionRunnerResultOutcome | null {
  const record = recordPayload(value);
  if (!record) return null;
  const status = record?.status;
  const planKind = record?.planKind;
  if (!isRunnerResultStatus(status) || !isRunnerAuditPlanKind(planKind) || planKind !== expectedPlanKind) return null;
  if (status === "pending") return { status, planKind };
  if (status === "blocked") {
    if (planKind !== "blocked") return null;
    const reasons = stringArrayPayload(record.reasons).filter(isProgressActionPreflightReason);
    return reasons.length === stringArrayPayload(record.reasons).length
      ? { status, planKind, reasons }
      : null;
  }
  if (status === "completed") {
    if (planKind === "blocked") return null;
    return {
      status,
      planKind,
      eventId: strictStringPayloadValue(record, "eventId"),
      routeAnchor: strictStringPayloadValue(record, "routeAnchor"),
      statusCode: numberPayloadValue(record, "statusCode")
    };
  }
  const error = strictStringPayloadValue(record, "error");
  return error
    ? {
        status,
        planKind,
        error,
        statusCode: numberPayloadValue(record, "statusCode")
      }
    : null;
}
