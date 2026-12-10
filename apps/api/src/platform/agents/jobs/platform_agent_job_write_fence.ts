import type {PlatformAgentJobRecord} from "#shared/agents";

/** A stale progress/result write must not turn a cooperative stop back into running/completed. */
export function preserveAgentJobCancellation(previous: PlatformAgentJobRecord | undefined, incoming: PlatformAgentJobRecord): PlatformAgentJobRecord {
  if (!previous || previous.jobType !== "agent_run") return incoming;
  if(previous.modelExecutionState?.phase==="entered"&&(incoming.modelExecutionState?.phase!=="entered"||incoming.modelExecutionState.attempt<previous.modelExecutionState.attempt))incoming={...incoming,modelExecutionState:previous.modelExecutionState};
  const requestsCancellation = incoming.status === "canceled" || incoming.status === "cancel_requested";
  if ((previous.status === "completed" || previous.status === "failed") && requestsCancellation) return previous;
  if (previous.status === "canceled") return previous;
  const leaseChanged = incoming.leaseToken !== previous.leaseToken || incoming.workerId !== previous.workerId;
  if (previous.status === "running" && requestsCancellation && leaseChanged) {
    return {
      ...previous,
      status: "cancel_requested",
      canceledAt: incoming.canceledAt,
      cancelReason: incoming.cancelReason,
      updatedBy: incoming.updatedBy,
      updatedAt: incoming.updatedAt > previous.updatedAt ? incoming.updatedAt : previous.updatedAt,
      completedAt: undefined,
      cancellationCompletedAt: undefined
    };
  }
  if (previous.status !== "cancel_requested") return incoming;
  if (incoming.status === "canceled") {
    if (leaseChanged) return previous;
    return {...incoming, workerId: undefined, leaseToken: undefined, leaseUntil: undefined};
  }
  return {...incoming, status: "cancel_requested", canceledAt: previous.canceledAt, cancelReason: previous.cancelReason,
    updatedAt: incoming.updatedAt > previous.updatedAt ? incoming.updatedAt : previous.updatedAt,
    workerId: previous.workerId, leaseToken: previous.leaseToken, leaseUntil: previous.leaseUntil,
    completedAt: undefined, cancellationCompletedAt: undefined};
}
