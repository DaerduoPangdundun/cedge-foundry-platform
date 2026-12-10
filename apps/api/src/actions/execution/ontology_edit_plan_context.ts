import type {
  ActionFunctionOntologyEditPlan,
  WriteProposalRecord,
} from "#shared/actions";
import type { PlatformWriteExecutionOptions } from "../../core/runtime/platform_runtime_services.js";
import type {
  LogicFunctionOntologyEditPlanValidation,
  LogicFunctionOntologyEditPlanApplication,
} from "./logic_function_action_executor.js";

export interface OntologyEditPlanApplier {
  name: string;
  supportsBranchWrites?: true;
  validate(
    context: OntologyEditPlanExecutionContext,
  ): Promise<LogicFunctionOntologyEditPlanValidation>;
  apply(
    context: OntologyEditPlanExecutionContext,
    options?: PlatformWriteExecutionOptions,
  ): Promise<LogicFunctionOntologyEditPlanApplication>;
}

/** Shared governed write context; declarative edits do not invent Function runs. */
export interface OntologyEditPlanExecutionContext {
  actionTypeId: string;
  actionTypeVersion: string;
  editPlan: ActionFunctionOntologyEditPlan;
  editPlanDigest: string;
  idempotencyKey: string;
  actor?: string;
  projectId: string;
  resourceId?: string;
  resourceType?: string;
  organizationId: string;
  spaceId: string;
  branchContext?: WriteProposalRecord["branchContext"];
  /** Approved optimistic concurrency condition checked against the source row. */
  expectedObjectProperties?: { objectTypeId: string; objectId: string; properties: Record<string, unknown> };
}
