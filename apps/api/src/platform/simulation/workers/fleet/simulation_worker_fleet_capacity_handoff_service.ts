import type { GovernedExternalTaskEnqueueRequest } from "#shared";
import {
  SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_ID,
  SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_VERSION,
  SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_GOVERNED_TASK_ID,
  SIMULATION_WORKER_FLEET_CAPACITY_HANDOFF_SCHEMA_VERSION,
  SIMULATION_WORKER_FLEET_SCALING_ALGORITHM_VERSION,
  type SimulationWorkerFleetCapacityHandoffResponse
} from "#shared/simulation";
import type { PlatformWriteProposalService } from "../../../../core/runtime/platform_runtime_services.js";
import { HttpRouteError } from "../../../../http/route_helpers.js";
import type { PlatformProjectContextFilters } from "../../../projects/access/project_context_filtering.js";
import type { PlatformProjectAccessOptions } from "../../../projects/platform_project_contract.js";
import type { PlatformTenantScope } from "../../../tenancy/platform_tenant_scope.js";
import type { GovernedExternalTaskService } from "../../../governed-tasks/governed_external_task_service.js";
import { simulationWorkerFleetCapacityIntentId } from "./simulation_worker_fleet_scaling_service.js";

type HandoffScope = PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope & {
  actor?: string;
};

export interface SimulationWorkerFleetCapacityHandoffService {
  handoff(input: { proposalId: string; scope: HandoffScope }): Promise<SimulationWorkerFleetCapacityHandoffResponse>;
  reconcileApproved(input: {
    proposalId: string;
    scope: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope;
  }): Promise<SimulationWorkerFleetCapacityHandoffResponse>;
}

export function createSimulationWorkerFleetCapacityHandoffService(options: {
  proposals: PlatformWriteProposalService;
  governedTasks: GovernedExternalTaskService;
  now?: () => string;
}): SimulationWorkerFleetCapacityHandoffService {
  const now = options.now ?? (() => new Date().toISOString());
  const enqueue = async (
    proposal: Awaited<ReturnType<PlatformWriteProposalService["get"]>>,
    projectId: string,
    actor: string
  ): Promise<SimulationWorkerFleetCapacityHandoffResponse> => {
    const request = capacityTaskRequest(proposal, projectId, now());
    if (!options.governedTasks.enqueueFromWriteProposal) {
      throw new HttpRouteError("approved Write Proposal handoff is not available", 501);
    }
    const enqueued = await options.governedTasks.enqueueFromWriteProposal(request, { actor, proposal });
    return {
      ok: true,
      kind: "simulation_worker_fleet_capacity_handoff",
      schemaVersion: SIMULATION_WORKER_FLEET_CAPACITY_HANDOFF_SCHEMA_VERSION,
      generatedAt: now(),
      created: enqueued.created,
      projectId,
      proposalId: proposal.proposalId,
      intentId: request.idempotencyKey,
      run: {
        runId: enqueued.run.runId,
        taskId: SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_GOVERNED_TASK_ID,
        status: enqueued.run.status,
        attempt: enqueued.run.attempt,
        maxAttempts: enqueued.run.maxAttempts,
        createdAt: enqueued.run.createdAt,
        updatedAt: enqueued.run.updatedAt
      },
      boundary: {
        providerMutationPerformed: false,
        providerWorkerRequired: true,
        approvalRevalidated: true,
        immutableIntent: true
      }
    };
  };
  return {
    async handoff({ proposalId, scope }) {
      const id = requiredText(proposalId, "proposalId");
      const actor = requiredText(scope.actor, "verified Proposal requester identity", 403);
      const projectId = requiredText(scope.projectId, "projectId");
      const proposal = await options.proposals.get(id, scope);
      return enqueue(proposal, projectId, actor);
    },
    async reconcileApproved({ proposalId, scope }) {
      const id = requiredText(proposalId, "proposalId");
      const projectId = requiredText(scope.projectId, "projectId");
      const proposal = await options.proposals.get(id, scope);
      const requester = requiredText(proposal.requestedBy, "approved Proposal requester identity", 409);
      return enqueue(proposal, projectId, requester);
    }
  };
}

function capacityTaskRequest(
  proposal: Awaited<ReturnType<PlatformWriteProposalService["get"]>>,
  projectId: string,
  now: string
): GovernedExternalTaskEnqueueRequest {
  if (proposal.projectId !== projectId) throw new HttpRouteError("capacity Proposal project does not match the requested project", 409);
  if (proposal.actionTypeId !== SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_ID
    || proposal.actionTypeVersion !== SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_VERSION) {
    throw new HttpRouteError("Proposal is not an approved Simulation Worker Fleet capacity intent", 409);
  }
  if (proposal.resourceType !== "simulation_worker_fleet") {
    throw new HttpRouteError("capacity Proposal target type is invalid", 409);
  }
  const resourceId = requiredText(proposal.resourceId, "capacity Proposal resourceId", 409);
  if (resourceId !== projectId) {
    throw new HttpRouteError("capacity Proposal resource identity does not match its project Fleet", 409);
  }
  if (proposal.status !== "approved" || !proposal.approvedAt || !proposal.approvedBy) {
    throw new HttpRouteError("capacity Proposal must complete independent approval before handoff", 409);
  }
  const parameters = proposal.parameters ?? {};
  const algorithmVersion = exactText(parameters.algorithmVersion, "algorithmVersion");
  if (algorithmVersion !== SIMULATION_WORKER_FLEET_SCALING_ALGORITHM_VERSION) {
    throw new HttpRouteError("capacity Proposal algorithm version is not supported", 409);
  }
  const currentSlots = capacity(parameters.currentSlots, "currentSlots");
  const desiredSlots = capacity(parameters.desiredSlots, "desiredSlots");
  const direction = parameters.direction;
  if (direction !== "scale_out" && direction !== "scale_in") throw new HttpRouteError("capacity Proposal direction is invalid", 409);
  if ((direction === "scale_out" && desiredSlots <= currentSlots)
    || (direction === "scale_in" && desiredSlots >= currentSlots)) {
    throw new HttpRouteError("capacity Proposal direction does not match its immutable slot delta", 409);
  }
  const evaluationId = exactText(parameters.evaluationId, "evaluationId");
  const evidenceDigest = digest(parameters.evidenceDigest, "evidenceDigest");
  const policyDigest = digest(parameters.policyDigest, "policyDigest");
  const validUntil = isoDate(parameters.validUntil, "validUntil");
  const nowMs = Date.parse(now);
  if (!Number.isFinite(nowMs)) throw new HttpRouteError("capacity handoff clock is invalid", 500);
  if (Date.parse(validUntil) <= nowMs) throw new HttpRouteError("capacity Proposal evidence expired before execution handoff", 409);
  if (Date.parse(proposal.approvedAt) > nowMs + 30_000) throw new HttpRouteError("capacity Proposal approval timestamp is in the future", 409);
  const expectedIntentId = simulationWorkerFleetCapacityIntentId({
    actionTypeId: SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_ID,
    actionTypeVersion: SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_VERSION,
    algorithmVersion,
    currentSlots,
    desiredSlots,
    direction,
    evaluationId,
    evidenceDigest,
    policyDigest,
    projectId,
    validUntil
  });
  if (parameters.intentId !== expectedIntentId) {
    throw new HttpRouteError("capacity Proposal intent identity no longer matches its immutable approved parameters", 409);
  }
  return {
    taskId: SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_GOVERNED_TASK_ID,
    idempotencyKey: expectedIntentId,
    approvalId: proposal.proposalId,
    maxAttempts: 3,
    routing: {
      projectId,
      resourceType: "simulation_worker_fleet",
      resourceId
    },
    parameters: {
      kind: "simulation_worker_fleet_capacity_intent",
      schemaVersion: SIMULATION_WORKER_FLEET_CAPACITY_HANDOFF_SCHEMA_VERSION,
      proposalId: proposal.proposalId,
      projectId,
      actionTypeId: SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_ID,
      actionTypeVersion: SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_VERSION,
      algorithmVersion,
      currentSlots,
      desiredSlots,
      direction,
      evaluationId,
      evidenceDigest,
      intentId: expectedIntentId,
      policyDigest,
      validUntil
    }
  };
}

function requiredText(value: unknown, label: string, status = 400): string {
  if (typeof value !== "string" || !value.trim()) throw new HttpRouteError(`${label} is required`, status);
  return value.trim();
}

function exactText(value: unknown, label: string): string {
  return requiredText(value, `capacity Proposal ${label}`, 409);
}

function capacity(value: unknown, label: string): number {
  if (!Number.isInteger(value) || Number(value) < 0 || Number(value) > 10_000) {
    throw new HttpRouteError(`capacity Proposal ${label} must be an integer between 0 and 10000`, 409);
  }
  return Number(value);
}

function digest(value: unknown, label: string): string {
  const text = exactText(value, label);
  if (!/^sha256:[0-9a-f]{64}$/.test(text)) throw new HttpRouteError(`capacity Proposal ${label} is invalid`, 409);
  return text;
}

function isoDate(value: unknown, label: string): string {
  const text = exactText(value, label);
  if (!Number.isFinite(Date.parse(text))) throw new HttpRouteError(`capacity Proposal ${label} is invalid`, 409);
  return new Date(Date.parse(text)).toISOString();
}
