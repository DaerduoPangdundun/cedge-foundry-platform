import type { ActionTypeDefinition } from "#shared/actions";
import {
  SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_ID,
  SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_VERSION,
  SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_GOVERNED_TASK_ID
} from "#shared/simulation";

const CAPACITY_TARGET = "SimulationWorkerFleetCapacity";

/**
 * Governance declaration only. The external-worker isolation mode is
 * deliberately blocked from every in-process real-write executor.
 */
export function simulationWorkerFleetCapacityChangeActionType(): ActionTypeDefinition {
  return {
    id: SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_ID,
    version: SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_VERSION,
    title: "Change Simulation Worker Fleet Capacity",
    description: "Approve an immutable, evidence-bound desired-capacity intent for an independently deployed provider worker.",
    operation: "simulation_worker_fleet_capacity_change",
    objectTypes: [CAPACITY_TARGET],
    ontology: {
      primaryObjectType: CAPACITY_TARGET,
      affectedObjectTypes: [CAPACITY_TARGET],
      effectObjectTypes: [CAPACITY_TARGET]
    },
    riskLevel: "high",
    executionMode: "blocked",
    approvalRequired: true,
    realWriteEnvironmentFlag: "FOUNDRY_SIMULATION_CAPACITY_WRITE_ENABLED",
    parameters: [
      parameter("evaluationId", "Evaluation ID", "string", "Deterministic Fleet scaling evaluation identity."),
      parameter("algorithmVersion", "Algorithm Version", "string", "Version of the recommendation algorithm."),
      parameter("policyDigest", "Policy Digest", "string", "Canonical SHA-256 policy digest."),
      parameter("evidenceDigest", "Evidence Digest", "string", "Canonical SHA-256 evidence digest."),
      parameter("currentSlots", "Expected Current Slots", "number", "Compare-and-set precondition observed by Foundry."),
      parameter("desiredSlots", "Desired Slots", "number", "Provider-neutral desired capacity."),
      parameter("direction", "Direction", "string", "Scale direction bound to the desired-capacity delta.", ["scale_out", "scale_in"]),
      parameter("validUntil", "Valid Until", "string", "Evidence freshness deadline in RFC 3339 format."),
      parameter("intentId", "Intent ID", "string", "Deterministic client token used for idempotent provider execution.")
    ],
    validationRules: [
      rule("capacity-direction-monotonic", "Direction must agree with the current-to-desired capacity delta."),
      rule("capacity-evidence-current", "The evidence deadline must remain valid when approval and execution occur."),
      rule("capacity-digests-bound", "Evaluation, policy, and evidence identities must match the approved immutable intent.")
    ],
    effects: [{
      id: "delegate-simulation-worker-fleet-capacity-change",
      kind: "blocked",
      target: CAPACITY_TARGET,
      description: "No in-process mutation; an approved external provider worker must reconcile desired and observed capacity."
    }],
    requiredToolboxes: ["platform.core"],
    executor: {
      name: "simulation_worker_fleet_capacity_provider",
      supported: false,
      governedTaskId: SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_GOVERNED_TASK_ID,
      isolation: "external_worker",
      notes: [
        "Provider credentials are never loaded into Gotham or the recommendation service.",
        "Execution requires a separately deployed least-privilege worker and an idempotent client token.",
        "Observed capacity must be reconciled back before the intent can be considered complete."
      ]
    },
    guardrails: [
      "immutable_evaluation_required",
      "human_approval_required",
      "separation_of_duties_required",
      "evidence_freshness_required",
      "compare_and_set_current_capacity_required",
      "idempotent_provider_client_token_required",
      "external_worker_only",
      "observed_state_reconciliation_required"
    ]
  };
}

function parameter(
  id: string,
  label: string,
  type: "string" | "number",
  description: string,
  enumValues?: string[]
): ActionTypeDefinition["parameters"][number] {
  return { id, label, type, required: true, description, ...(enumValues ? { enumValues } : {}) };
}

function rule(id: string, message: string): ActionTypeDefinition["validationRules"][number] {
  return {
    id,
    phase: "approval",
    severity: "high",
    expression: id,
    message
  };
}
