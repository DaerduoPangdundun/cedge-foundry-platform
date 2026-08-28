import type {
  ActionFunctionBatchCall,
  ActionTypeDefinition,
  WriteProposalRequest
} from "#shared/actions";
import { REQUIRE_SAVED_OBJECT_SET_TARGETS_ENV_FLAG } from "../../core/runtime/runtime_env.js";
import type { SavedObjectSetTargetPolicy } from "../../core/runtime/runtime_env.js";
import {
  prepareGovernedWriteProposalRequest,
  type GovernedWriteProposalPreparationContext,
  type GovernedWriteProposalPreparationResult
} from "../proposals/write_proposal_request_service.js";

export const ACTION_FUNCTION_BATCH_CALL_MAX = 10_000;

export async function prepareActionFunctionBatch(
  request: WriteProposalRequest,
  actionType: ActionTypeDefinition,
  context: GovernedWriteProposalPreparationContext
): Promise<GovernedWriteProposalPreparationResult> {
  const targetPolicy: SavedObjectSetTargetPolicy = {
    requireSavedObjectSet: false,
    source: "explicit_env",
    realWritesEnabled: false,
    configuredValue: false,
    envFlag: REQUIRE_SAVED_OBJECT_SET_TARGETS_ENV_FLAG
  };
  const fail = (error: string): GovernedWriteProposalPreparationResult => ({
    ok: false,
    status: 422,
    body: { error, targetPolicy }
  });
  const batch = request.functionBatch;
  if (!batch || batch.mode !== "function_batch") {
    return fail("functionBatch.mode must be 'function_batch'");
  }
  if (request.inlineEditBatch) {
    return fail("Function batch and inline edit batch cannot be submitted together.");
  }
  if (request.parameters && Object.keys(request.parameters).length) {
    return fail("Function batch parameters must be supplied on individual batch items.");
  }
  const functionEffects = actionType.effects.filter((effect) =>
    effect.kind === "function" && effect.function
  );
  const configuration = functionEffects[0]?.function?.batchExecution;
  if (
    functionEffects.length !== 1
    || !configuration
    || configuration.enabled !== true
  ) {
    return fail("Action type is not configured for batched Function execution.");
  }
  if (!batch.items.length) return fail("Function batch requires at least one Action call.");
  if (batch.items.length > ACTION_FUNCTION_BATCH_CALL_MAX) {
    return fail(
      `Function batch exceeds the ${ACTION_FUNCTION_BATCH_CALL_MAX.toLocaleString("en-US")} Action call limit.`
    );
  }

  const itemIds = new Set<string>();
  const preparedItems: ActionFunctionBatchCall["items"] = [];
  const attachmentIds: string[] = [];
  const mediaUploadIds: string[] = [];
  for (const item of batch.items) {
    const itemId = item.itemId?.trim();
    if (!itemId) return fail("Every Function batch item requires a stable itemId.");
    if (itemIds.has(itemId)) {
      return fail(`Function batch itemId '${itemId}' is duplicated.`);
    }
    itemIds.add(itemId);
    const prepared = await prepareGovernedWriteProposalRequest({
      ...request,
      functionBatch: undefined,
      parameters: item.parameters,
      savedObjectSetId: undefined,
      executionTarget: undefined,
      targetValidation: undefined,
      target: `${actionType.id}/function-batch/${itemId}`
    }, {
      ...context,
      actionType,
      targetPolicy
    });
    if (!prepared.ok) {
      return fail(`Function batch item '${itemId}' failed validation: ${prepared.body.error}`);
    }
    preparedItems.push({
      itemId,
      parameters: structuredClone(prepared.request.parameters ?? {})
    });
    attachmentIds.push(...prepared.attachmentIds ?? []);
    mediaUploadIds.push(...prepared.mediaUploadIds ?? []);
  }

  return {
    ok: true,
    request: {
      ...request,
      parameters: undefined,
      savedObjectSetId: undefined,
      executionTarget: undefined,
      targetValidation: undefined,
      target: `${actionType.id}/function-batch`,
      functionBatch: {
        mode: "function_batch",
        items: preparedItems
      }
    },
    ...(attachmentIds.length ? { attachmentIds: unique(attachmentIds) } : {}),
    ...(mediaUploadIds.length ? { mediaUploadIds: unique(mediaUploadIds) } : {})
  };
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}
