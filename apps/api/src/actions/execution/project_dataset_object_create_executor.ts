import { createHash } from "node:crypto";
import type {
  ActionTypeDefinition,
  WriteProposalRecord,
  WriteExecutionOutboxRecord,
  WriteExecutorExecutionResult,
} from "#shared/actions";
import type { PlatformOntologyService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformGovernedWriteExecutor } from "../proposals/write_proposal_service.js";
import type {
  OntologyEditPlanApplier,
  OntologyEditPlanExecutionContext,
} from "./ontology_edit_plan_context.js";

export const PROJECT_DATASET_OBJECT_CREATE_EXECUTOR =
  "project_dataset_object_create";
export const PROJECT_DATASET_OBJECT_UPDATE_EXECUTOR = "project_dataset_object_update";
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, item]) => [key, canonical(item)]));
  return value;
}
const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
const record = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const datasetPlanKinds = {
  create: "project_dataset_object_create_plan_v2",
  update: "project_dataset_object_update_plan_v1"
} as const;

// A manual retry reuses the sealed preview. Reject stale plans before clearing
// the failure alert and use the same checks immediately before dispatch.
function approvedDatasetPlan(
  outbox: WriteExecutionOutboxRecord,
  operation: keyof typeof datasetPlanKinds
): { context: OntologyEditPlanExecutionContext } | { error: string } {
  const preview = outbox.executorDryRun?.payloadPreview;
  if (!outbox.executorDryRun?.ok || !record(preview) ||
      preview.kind !== datasetPlanKinds[operation] || !record(preview.context) ||
      digest(preview.context) !== preview.digest || !record(preview.context.editPlan)) {
    return { error: "The approved immutable Dataset edit plan is missing or changed." };
  }
  const context = preview.context as unknown as OntologyEditPlanExecutionContext;
  if (context.actionTypeId !== outbox.actionTypeId ||
      context.actionTypeVersion !== outbox.actionTypeVersion ||
      context.projectId !== outbox.projectId ||
      context.organizationId !== outbox.organizationId ||
      context.spaceId !== outbox.spaceId ||
      context.actor !== outbox.requestedBy ||
      context.resourceId !== outbox.resourceId ||
      context.resourceType !== outbox.resourceType ||
      context.idempotencyKey !== `action-proposal:${outbox.proposalId}` ||
      outbox.branchContext || context.branchContext ||
      digest(context.editPlan) !== context.editPlanDigest) {
    return { error: "Dataset edit plan does not match the governed execution identity." };
  }
  return { context };
}

export function datasetWriteRetryBlocker(outbox: WriteExecutionOutboxRecord): string | undefined {
  const name = outbox.executorBinding?.name ?? outbox.executorExecution?.executorName;
  if (name !== PROJECT_DATASET_OBJECT_CREATE_EXECUTOR && name !== PROJECT_DATASET_OBJECT_UPDATE_EXECUTOR) return;
  const result = approvedDatasetPlan(outbox, name === PROJECT_DATASET_OBJECT_CREATE_EXECUTOR ? "create" : "update");
  if ("error" in result) return result.error;
}

/** Executes a published create rule through Foundry's existing Dataset transaction service. */
interface DatasetRuleExecutorOptions {
  ontology: Pick<PlatformOntologyService, "registry">;
  actionTypes: (scope: WriteProposalRecord) => ActionTypeDefinition[] | Promise<ActionTypeDefinition[]>;
  applier: OntologyEditPlanApplier;
  /** Live recipient or other plan-specific checks; also repeated immediately before mutation. */
  validateCurrentPlan?: (context: OntologyEditPlanExecutionContext) => Promise<void>;
}
export function createProjectDatasetObjectCreateExecutor(options: DatasetRuleExecutorOptions): PlatformGovernedWriteExecutor {
  return createDatasetRuleExecutor(options, "create");
}
export function createProjectDatasetObjectUpdateExecutor(options: DatasetRuleExecutorOptions): PlatformGovernedWriteExecutor {
  return createDatasetRuleExecutor(options, "update");
}
function createDatasetRuleExecutor(options: DatasetRuleExecutorOptions, operation: "create" | "update"): PlatformGovernedWriteExecutor {
  const executorName = operation === "create" ? PROJECT_DATASET_OBJECT_CREATE_EXECUTOR : PROJECT_DATASET_OBJECT_UPDATE_EXECUTOR;
  async function plan(
    proposal: WriteProposalRecord,
  ): Promise<OntologyEditPlanExecutionContext> {
    if (
      !proposal.projectId ||
      !proposal.organizationId ||
      !proposal.spaceId ||
      !proposal.requestedBy
    )
      throw new Error(
        "Dataset write requires a verified actor and explicit tenant/project scope.",
      );
    if (
      proposal.branchContext ||
      proposal.inlineEditBatch ||
      proposal.functionBatch
    )
      throw new Error(
        "Dataset write does not support branch or batch mutation.",
      );
    const action = (await options.actionTypes(proposal))
      .find(
        (candidate) =>
          candidate.id === proposal.actionTypeId &&
          candidate.projectId === proposal.projectId,
      );
    if (
      !action ||
      action.version !== proposal.actionTypeVersion ||
      action.executionMode !== "executor_v0" ||
      action.executor?.name !== executorName ||
      !action.executor.supported ||
      proposal.executorBinding?.name !==
        executorName ||
      !proposal.executorBinding.supported
    )
      throw new Error(
        "The published Dataset Action binding or version is unavailable.",
      );
    const mutations = action.effects.filter(effect => effect.kind !== "notify");
    if (
      mutations.length !== 1 || mutations[0]?.kind !== operation ||
      proposal.actions.length !== action.effects.length ||
      new Set(action.effects.map(effect => effect.id)).size !== action.effects.length ||
      new Set(proposal.actions.map(edit => edit.id)).size !== proposal.actions.length ||
      proposal.actions.some(edit => !action.effects.some(effect => effect.id === edit.id && effect.kind === edit.ruleKind))
    )
      throw new Error(
        `Dataset ${operation} requires exactly one declared ${operation} effect.`,
      );
    const effect = mutations[0]!;
    const edit = proposal.actions.find(edit => edit.id === effect.id)!;
    if (
      edit.id !== effect.id ||
      edit.ruleKind !== operation ||
      !record(edit.payloadPreview)
    )
      throw new Error(
        "Dataset write requires an immutable resolved property payload.",
      );
    const objectType = options.ontology
      .registry({ scope: "project", projectId: proposal.projectId })
      .objectTypes.find((type) => type.id === effect.target);
    if (!objectType)
      throw new Error(
        "The target Object type is not published in this project.",
      );
    const reference = effect.objectParameterId ? proposal.parameters?.[effect.objectParameterId] : undefined;
    const objectId = operation === "create" ? edit.payloadPreview[objectType.primaryKey]
      : record(reference) && reference.objectTypeId === objectType.id ? reference.objectId : undefined;
    if (typeof objectId !== "string" || !objectId.trim())
      throw new Error(
        "Dataset write requires a non-empty string object identity.",
      );
    const properties = structuredClone(edit.payloadPreview);
    if (operation === "update" && (Object.hasOwn(properties, objectType.primaryKey)
      || edit.target !== `${objectType.id}/${objectId}`)) {
      throw new Error("Dataset update requires the exact typed object reference and cannot change its primary key.");
    }
    // Capture the source revision in the approved plan; the Dataset writer checks it
    // against the actual row, not the asynchronously refreshed object index.
    const expectedUpdatedAt = operation === "update" ? proposal.parameters?.expectedUpdatedAt : undefined;
    if (operation === "update" && (typeof expectedUpdatedAt !== "string" || !Number.isFinite(Date.parse(expectedUpdatedAt))
      || typeof properties.updatedAt !== "string" || !Number.isFinite(Date.parse(properties.updatedAt))
      || Date.parse(properties.updatedAt) <= Date.parse(expectedUpdatedAt))) {
      throw new Error("Dataset update requires expectedUpdatedAt and a resolved updatedAt property.");
    }
    if (
      Object.keys(properties).some(
        (id) => !objectType.properties.some((property) => property.id === id),
      )
    )
      throw new Error(
        "Dataset write payload includes an undeclared Object property.",
      );
    const editPlan = {
      version: "1" as const,
      edits: [
        {
          id: edit.id,
          kind: operation === "create" ? "create_object" as const : "update_object" as const,
          objectTypeId: objectType.id,
          objectId,
          properties,
        },
      ],
    };
    return {
      actionTypeId: action.id,
      actionTypeVersion: action.version,
      editPlan,
      editPlanDigest: digest(editPlan),
      idempotencyKey: `action-proposal:${proposal.proposalId}`,
      actor: proposal.requestedBy,
      projectId: proposal.projectId,
      organizationId: proposal.organizationId,
      spaceId: proposal.spaceId,
      ...(operation === "update" ? { expectedObjectProperties: { objectTypeId: objectType.id, objectId, properties: { updatedAt: expectedUpdatedAt } } } : {}),
      ...(proposal.resourceId ? { resourceId: proposal.resourceId } : {}),
      ...(proposal.resourceType ? { resourceType: proposal.resourceType } : {}),
    };
  }
  return {
    name: executorName,
    readiness: async (proposal) => {
      try {
        const context = await plan(proposal);
        await options.validateCurrentPlan?.(context);
        const validation = await options.applier.validate(context);
        return {
          blockers: validation.ok ? validation.blockers : validation.blockers.length ? validation.blockers : ["Dataset edit plan validation failed."],
          warnings: validation.warnings,
          checks: [
            "Published single-object rule and tenant/project identity verified.",
          ],
        };
      } catch (error) {
        return {
          blockers: [error instanceof Error ? error.message : String(error)],
        };
      }
    },
    dryRun: async (proposal) => {
      const base = {
        checkedAt: new Date().toISOString(),
        executorName,
        operation: proposal.operation,
        realWriteEnabled: false,
        mutationSubmitted: false,
        externalCallSubmitted: false,
      };
      try {
        const context = await plan(proposal);
        await options.validateCurrentPlan?.(context);
        const validation = await options.applier.validate(context);
        return {
          ...base,
          ok: validation.ok && !validation.blockers.length,
          blockers: validation.blockers,
          warnings: validation.warnings,
          payloadPreview: {
            kind: datasetPlanKinds[operation],
            context,
            digest: digest(context),
          },
        };
      } catch (error) {
        return {
          ...base,
          ok: false,
          blockers: [error instanceof Error ? error.message : String(error)],
          warnings: [],
        };
      }
    },
    execute: async (outbox, executionOptions) => {
      const base = { ...executionResult(outbox), executorName };
      const approved = approvedDatasetPlan(outbox, operation);
      if ("error" in approved) return { ...base, blockers: [approved.error] };
      const { context } = approved;
      if (executionOptions?.signal?.aborted)
        return {
          ...base,
          blockers: ["Dataset write was cancelled before mutation."],
          retryable: true,
        };
      try {
        await options.validateCurrentPlan?.(context);
        if (executionOptions?.signal?.aborted) return { ...base, blockers: ["Dataset write was cancelled during current plan validation."], retryable: true };
        const result = await options.applier.apply(
          { ...context, idempotencyKey: `action-outbox:${outbox.outboxId}` },
          executionOptions,
        );
        const edit = context.editPlan.edits[0]!;
        const created = result.createdObjects?.find(
          (reference) => reference.editId === edit.id,
        );
        const identityMatches = operation === "update"
          ? edit.kind === "update_object" && record(result.responsePreview) && typeof result.responsePreview.transactionId === "string"
          : edit.kind === "create_object" && created?.objectId === edit.objectId && created?.objectTypeId === edit.objectTypeId;
        const ok = result.ok && !result.blockers.length && identityMatches;
        return {
          ...base,
          ...result,
          ok,
          executed: ok,
          retryable:
            result.retryable || (result.mutationSubmitted && !identityMatches),
          blockers: [
            ...result.blockers,
            ...(result.ok && !identityMatches
              ? ["Dataset write did not return the planned object identity."]
              : []),
          ],
        };
      } catch (error) {
        return {
          ...base,
          mutationSubmitted: true,
          retryable: true,
          blockers: [error instanceof Error ? error.message : String(error)],
        };
      }
    },
  };
}

function executionResult(
  outbox: WriteExecutionOutboxRecord,
): WriteExecutorExecutionResult {
  return {
    ok: false,
    executed: false,
    executedAt: new Date().toISOString(),
    executorName: PROJECT_DATASET_OBJECT_CREATE_EXECUTOR,
    operation: outbox.operation,
    mutationSubmitted: false,
    retryable: false,
    blockers: [],
    warnings: [],
  };
}
