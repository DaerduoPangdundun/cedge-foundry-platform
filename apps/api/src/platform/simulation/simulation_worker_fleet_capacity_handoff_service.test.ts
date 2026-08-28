import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WriteProposalRecord } from "#shared/actions";
import type { GovernedExternalTaskEnqueueRequest } from "#shared";
import {
  SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_ID,
  SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_VERSION,
  SIMULATION_WORKER_FLEET_SCALING_ALGORITHM_VERSION
} from "#shared/simulation";
import type { PlatformWriteProposalService } from "../../core/runtime/platform_runtime_services.js";
import type { GovernedExternalTaskService } from "../governed-tasks/governed_external_task_service.js";
import { createSimulationWorkerFleetCapacityHandoffService } from "./simulation_worker_fleet_capacity_handoff_service.js";
import { simulationWorkerFleetCapacityIntentId } from "./simulation_worker_fleet_scaling_service.js";

const NOW = "2026-07-23T03:00:00.000Z";
const PROJECT = "project-maritime";

describe("Simulation Worker Fleet capacity handoff", () => {
  it("queues an approved immutable Proposal exactly once without mutating provider capacity", async () => {
    const proposal = approvedProposal();
    const calls: GovernedExternalTaskEnqueueRequest[] = [];
    const service = handoffService(proposal, calls);
    const first = await service.handoff({ proposalId: proposal.proposalId, scope: { projectId: PROJECT, actor: "requester" } });
    const replay = await service.handoff({ proposalId: proposal.proposalId, scope: { projectId: PROJECT, actor: "requester" } });
    assert.equal(first.created, true);
    assert.equal(replay.created, false);
    assert.equal(first.intentId, proposal.parameters?.intentId);
    assert.equal(first.boundary.providerMutationPerformed, false);
    assert.equal(calls.length, 2);
    assert.equal(calls[0]?.approvalId, proposal.proposalId);
    assert.equal(calls[0]?.parameters?.proposalId, proposal.proposalId);
    assert.deepEqual(calls[0]?.routing, {
      projectId: PROJECT,
      resourceType: "simulation_worker_fleet",
      resourceId: PROJECT
    });
  });

  it("fails closed when approval arrives after evidence expiry", async () => {
    const proposal = approvedProposal({ validUntil: "2026-07-23T02:59:59.000Z" });
    await assert.rejects(
      handoffService(proposal, []).handoff({ proposalId: proposal.proposalId, scope: { projectId: PROJECT, actor: "requester" } }),
      /evidence expired/i
    );
  });

  it("rejects parameter tampering after approval", async () => {
    const proposal = approvedProposal();
    proposal.parameters = { ...proposal.parameters, desiredSlots: 9 };
    await assert.rejects(
      handoffService(proposal, []).handoff({ proposalId: proposal.proposalId, scope: { projectId: PROJECT, actor: "requester" } }),
      /intent identity no longer matches/i
    );
  });

  it("reconciles approval-triggered delivery under the immutable Proposal requester identity", async () => {
    const proposal = approvedProposal();
    const actors: string[] = [];
    const service = handoffService(proposal, [], actors);
    const response = await service.reconcileApproved({
      proposalId: proposal.proposalId,
      scope: { projectId: PROJECT }
    });
    assert.equal(response.created, true);
    assert.deepEqual(actors, ["requester"]);
  });
});

function approvedProposal(overrides: { validUntil?: string } = {}): WriteProposalRecord {
  const validUntil = overrides.validUntil ?? "2026-07-23T03:03:00.000Z";
  const parameters = {
    algorithmVersion: SIMULATION_WORKER_FLEET_SCALING_ALGORITHM_VERSION,
    currentSlots: 2,
    desiredSlots: 4,
    direction: "scale_out" as const,
    evaluationId: "simulation-worker-fleet-scaling-evaluation:evaluation-one",
    evidenceDigest: `sha256:${"a".repeat(64)}`,
    policyDigest: `sha256:${"b".repeat(64)}`,
    validUntil
  };
  const intentId = simulationWorkerFleetCapacityIntentId({
    actionTypeId: SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_ID,
    actionTypeVersion: SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_VERSION,
    projectId: PROJECT,
    ...parameters
  });
  return {
    proposalId: "proposal-capacity-one",
    projectId: PROJECT,
    resourceId: PROJECT,
    resourceType: "simulation_worker_fleet",
    requestedBy: "requester",
    createdAt: "2026-07-23T02:58:00.000Z",
    status: "approved",
    mode: "write_proposed",
    riskLevel: "high",
    title: "Capacity change",
    question: "Approve capacity change?",
    operation: "unknown",
    actionTypeId: SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_ID,
    actionTypeVersion: SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_VERSION,
    target: `SimulationWorkerFleet:${PROJECT}`,
    rationale: "Evidence-bound capacity intent",
    parameters: { ...parameters, intentId },
    evidencePreview: [],
    actions: [],
    approvalRequired: true,
    separationOfDuties: true,
    blockedReason: "external worker required",
    approvedAt: "2026-07-23T02:59:00.000Z",
    approvedBy: "approver"
  };
}

function handoffService(
  proposal: WriteProposalRecord,
  calls: GovernedExternalTaskEnqueueRequest[],
  actors: string[] = []
) {
  let created = true;
  return createSimulationWorkerFleetCapacityHandoffService({
    now: () => NOW,
    proposals: { get: async () => proposal } as unknown as PlatformWriteProposalService,
    governedTasks: {
      enqueueFromWriteProposal: async (
        request: GovernedExternalTaskEnqueueRequest,
        context: { actor: string; proposal: WriteProposalRecord }
      ) => {
        calls.push(request);
        actors.push(context.actor);
        const response = {
          ok: true as const,
          kind: "governed_external_task_enqueue" as const,
          generatedAt: NOW,
          created,
          run: {
            kind: "governed_external_task_run" as const,
            runId: "task-run-one",
            taskId: request.taskId,
            idempotencyKey: request.idempotencyKey,
            approvalId: request.approvalId,
            approvalSource: "write_proposal" as const,
            status: "queued" as const,
            requestedBy: "requester",
            approvedBy: "approver",
            parameters: request.parameters ?? {},
            attempt: 0,
            maxAttempts: 3,
            createdAt: NOW,
            updatedAt: NOW,
            queuedAt: NOW
          }
        };
        created = false;
        return response;
      }
    } as unknown as GovernedExternalTaskService
  });
}
