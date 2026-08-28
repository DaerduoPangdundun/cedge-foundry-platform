import {
  actionInlineEditEligibility,
  type ActionInlineEditBatch,
  type ActionRulePropertyMappingDefinition,
  type ActionTypeDefinition,
  type WriteProposalRequest
} from "#shared/actions";
import {
  REQUIRE_SAVED_OBJECT_SET_TARGETS_ENV_FLAG,
  type SavedObjectSetTargetPolicy
} from "../../core/runtime/runtime_env.js";
import {
  authoritativeActionSubmissionParameters,
  prepareGovernedWriteProposalRequest,
  type GovernedWriteProposalPreparationContext,
  type GovernedWriteProposalPreparationResult
} from "../proposals/write_proposal_request_service.js";

const INLINE_EDIT_ROW_MAX = 1_000;

export { actionInlineEditEligibility };

export async function prepareActionInlineEditBatch(
  request: WriteProposalRequest,
  actionType: ActionTypeDefinition,
  context: GovernedWriteProposalPreparationContext
): Promise<GovernedWriteProposalPreparationResult> {
  const targetPolicy: SavedObjectSetTargetPolicy = {
    requireSavedObjectSet: false,
    source: "explicit_env" as const,
    realWritesEnabled: false,
    configuredValue: false,
    envFlag: REQUIRE_SAVED_OBJECT_SET_TARGETS_ENV_FLAG
  };
  const fail = (error: string): GovernedWriteProposalPreparationResult => ({
    ok: false,
    status: 422,
    body: { error, targetPolicy }
  });
  const batch = request.inlineEditBatch;
  if (!batch || batch.mode !== "inline_edit") return fail("inlineEditBatch.mode must be 'inline_edit'");

  const eligibility = actionInlineEditEligibility(actionType);
  if (!eligibility.eligible || !eligibility.objectTypeId || !eligibility.objectParameterId || !eligibility.effectId) {
    return fail(`Action type is not eligible for inline edits: ${eligibility.issues.map((issue) => issue.message).join(" ")}`);
  }
  if (!batch.rows.length) return fail("Inline edit batch requires at least one row.");
  if (batch.rows.length > INLINE_EDIT_ROW_MAX) {
    return fail(`Inline edit batch exceeds the ${INLINE_EDIT_ROW_MAX.toLocaleString("en-US")} row limit.`);
  }

  const effect = actionType.effects.find((candidate) => candidate.id === eligibility.effectId)!;
  const editableParameterIds = new Set((effect.propertyMappings ?? [])
    .map((mapping) => mapping.value.parameterId)
    .filter((value): value is string => Boolean(value)));
  const rowIds = new Set<string>();
  const objectIds = new Set<string>();
  const preparedRows: ActionInlineEditBatch["rows"] = [];

  for (const row of batch.rows) {
    const rowId = row.rowId?.trim();
    const objectId = row.objectId?.trim();
    if (!rowId) return fail("Every inline edit row requires a stable rowId.");
    if (!objectId) return fail(`Inline edit row '${rowId}' requires an objectId.`);
    if (rowIds.has(rowId)) return fail(`Inline edit rowId '${rowId}' is duplicated.`);
    if (objectIds.has(objectId)) {
      return fail(`Inline edit batch attempts to edit object '${objectId}' more than once.`);
    }
    rowIds.add(rowId);
    objectIds.add(objectId);

    const submittedParameterIds = Object.keys(row.parameters ?? {});
    const unsupportedParameterId = submittedParameterIds.find((parameterId) => !editableParameterIds.has(parameterId));
    if (unsupportedParameterId) {
      return fail(`Inline edit row '${rowId}' cannot submit non-editable parameter '${unsupportedParameterId}'.`);
    }
    if (!submittedParameterIds.length) return fail(`Inline edit row '${rowId}' does not contain an edited value.`);

    const prepared = await prepareGovernedWriteProposalRequest({
      ...request,
      inlineEditBatch: undefined,
      savedObjectSetId: undefined,
      executionTarget: undefined,
      targetValidation: undefined,
      target: `${eligibility.objectTypeId}/${objectId}`,
      parameters: {
        [eligibility.objectParameterId]: {
          objectTypeId: eligibility.objectTypeId,
          objectId
        },
        ...row.parameters
      }
    }, {
      ...context,
      actionType,
      targetPolicy
    });
    if (!prepared.ok) {
      return fail(`Inline edit row '${rowId}' failed validation: ${prepared.body.error}`);
    }
    const authoritative = await authoritativeActionSubmissionParameters(
      prepared.request.parameters,
      actionType,
      context
    );
    if (!authoritative.ok) {
      return fail(`Inline edit row '${rowId}' could not preserve authoritative validation inputs: ${authoritative.error}`);
    }
    const parameters = authoritative.parameters ?? prepared.request.parameters ?? {};
    const fields = Object.fromEntries((effect.propertyMappings ?? []).map((mapping) => [
      mapping.propertyId,
      inlineMappingValue(mapping, parameters)
    ]));
    preparedRows.push({ rowId, objectId, parameters, fields });
  }

  return {
    ok: true,
    request: {
      ...request,
      savedObjectSetId: undefined,
      executionTarget: undefined,
      targetValidation: undefined,
      target: `${eligibility.objectTypeId}/inline-edit-batch`,
      parameters: undefined,
      inlineEditBatch: {
        mode: "inline_edit",
        objectTypeId: eligibility.objectTypeId,
        objectParameterId: eligibility.objectParameterId,
        effectId: eligibility.effectId,
        rows: preparedRows
      }
    }
  };
}

function inlineMappingValue(
  mapping: ActionRulePropertyMappingDefinition,
  parameters: Record<string, unknown>
): unknown {
  return mapping.value.parameterId ? parameters[mapping.value.parameterId] : undefined;
}
