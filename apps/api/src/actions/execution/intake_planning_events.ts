import { createHash } from "node:crypto";
import type { PlatformAgentJobRecord } from "#shared/agents";
import {parseActionAgentLifecycle, type ActionAgentLifecycleDefinition, type WriteProposalRecord} from "#shared/actions";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";

export function intakePlanningEvents(proposal: WriteProposalRecord, job: PlatformAgentJobRecord, lifecycle: ActionAgentLifecycleDefinition) {
  const config = parseActionAgentLifecycle(lifecycle, Object.keys(proposal.parameters ?? {}));
  if (!job.organizationId || !job.spaceId || !job.projectId || proposal.status !== "executed" || proposal.projectId !== job.projectId
    || proposal.organizationId !== job.organizationId || proposal.spaceId !== job.spaceId)
    throw new Error("Planning event scope mismatch");
  const processId = proposal.parameters?.[config.processIdentityParameterId];
  if (typeof processId !== "string" || !processId.trim()) throw new Error("Planning event requires process identity");
  let revision: { baseRunId?: string } | undefined;
  try {
    const link = JSON.parse(job.request?.input?.split("\n\n").at(-1) ?? "null");
    if (link?.baseRunId !== undefined || config.revision && link?.workflowId === config.revision.workflowId) {
      if (!config.revision || link.workflowId !== config.revision.workflowId || link.proposalId !== proposal.proposalId
        || typeof link.baseRunId !== "string" || !link.baseRunId.trim()) throw new Error("Invalid revision link");
      revision = link;
    }
  } catch (error) { if (error instanceof Error && error.message === "Invalid revision link") throw error; }
  // Terminal recovery advances queuedAt while preserving failed attempt history.
  // Ordinary retries keep queuedAt, so they remain in the same planning cycle.
  const recovered = job.attemptHistory?.some(attempt => attempt.status === "failed"
    && !!attempt.completedAt && Date.parse(attempt.completedAt) < Date.parse(job.queuedAt)) ?? false;
  const common = { projectId: job.projectId, processId, proposalId: proposal.proposalId,
    jobId: job.jobId, actor: job.createdBy, processKind: revision ? config.revision!.processKind : config.initialProcessKind,
    ...(revision ? { baseRunId: revision.baseRunId } : {}) };
  const events = [{ ...common, oldState: recovered ? config.states.attention : revision ? config.states.completed : config.states.initial, newState: config.states.running, timestamp: job.queuedAt }];
  if (["completed", "failed", "canceled"].includes(job.status)) {
    if (job.status === "completed" && !job.result?.runId) throw new Error("Completed planning job lacks result evidence");
    events.push({ ...common, oldState: config.states.running, newState: job.status === "completed" ? config.states.completed : config.states.attention,
      timestamp: job.completedAt ?? job.updatedAt });
  }
  return events.map(event => {
    if (!event.timestamp || !Number.isFinite(Date.parse(event.timestamp))) throw new Error("Invalid planning event timestamp");
    // Preserve existing first-cycle IDs; each recovery gets its own durable transitions.
    const identity = recovered ? [job.jobId, event.newState, job.queuedAt] : [job.jobId, event.newState];
    return { ...event, logId: createHash("sha256").update(JSON.stringify(identity)).digest("hex"),
      ...(event.newState === config.states.completed ? { runId: job.result!.runId } : {}) };
  });
}

export function createIntakePlanningEventWriter(persistence: PlatformPersistenceService, namespace: string) {
  if (!persistence.withAdvisoryLock || !persistence.listEvents) throw new Error("Planning events require durable locking and event reads");
  return async (proposal: WriteProposalRecord, job: PlatformAgentJobRecord, lifecycle: ActionAgentLifecycleDefinition) => {
    const scope = { namespace: persistenceNamespace(namespace), area: "intake-planning", organizationId: job.organizationId, spaceId: job.spaceId };
    for (const event of intakePlanningEvents(proposal, job, lifecycle)) {
      await persistence.withAdvisoryLock!(`intake-planning:${scope.namespace}:${scope.organizationId}:${scope.spaceId}:${event.logId}`, async () => {
        const prior = await persistence.listEvents!({ ...scope, recordId: event.logId, limit: 1 });
        if (prior.length) return;
        await persistence.appendEvent({ ...scope, recordId: event.logId, eventType: "intake.planning.transition", payload: event });
      });
    }
  };
}
