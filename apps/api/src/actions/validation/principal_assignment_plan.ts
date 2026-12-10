import type {OntologyEditPlanExecutionContext} from "../execution/ontology_edit_plan_context.js";

/** Field names belong to the published business configuration, not the executor. */
export interface PrincipalAssignmentPlanBinding {
  actionTypeId: string;
  organizationId: string;
  spaceId: string;
  projectId: string;
  objectTypeId: string;
  principalPropertyId: string;
  revisionPropertyId: string;
}

export function createPrincipalAssignmentPlanValidator<B extends PrincipalAssignmentPlanBinding>(options: {
  bindings: readonly B[];
  authorizeAssignment: (input: {
    actorId: string;
    principalId: string;
    objectId: string;
    binding: B;
  }) => Promise<void>;
}) {
  const bindings = structuredClone(options.bindings);
  const identities = new Set<string>();
  for (const binding of bindings) {
    for (const key of ["actionTypeId", "organizationId", "spaceId", "projectId", "objectTypeId", "principalPropertyId", "revisionPropertyId"] as const) {
      if (typeof binding[key] !== "string" || !binding[key].trim()) {
        throw new Error(`Assignment binding requires ${key}`);
      }
    }
    if (binding.principalPropertyId === binding.revisionPropertyId) {
      throw new Error("Assignment principal and revision properties must differ");
    }
    const identity = JSON.stringify([binding.organizationId, binding.spaceId, binding.projectId, binding.actionTypeId]);
    if (identities.has(identity)) throw new Error("Duplicate principal assignment binding");
    identities.add(identity);
  }

  return async (context: OntologyEditPlanExecutionContext): Promise<void> => {
    const candidates = bindings.filter(binding => binding.actionTypeId === context.actionTypeId);
    if (!candidates.length) return;
    const binding = candidates.find(binding => binding.organizationId === context.organizationId
      && binding.spaceId === context.spaceId && binding.projectId === context.projectId);
    if (!binding) throw new Error("Assignment tenant or project does not match its configured Action");

    const edit = context.editPlan.edits[0];
    const expected = context.expectedObjectProperties;
    if (context.branchContext || context.editPlan.edits.length !== 1 || edit?.kind !== "update_object"
      || edit.objectTypeId !== binding.objectTypeId || !edit.objectId?.trim() || !context.actor?.trim()
      || expected?.objectId !== edit.objectId || expected.objectTypeId !== edit.objectTypeId
      || !Object.hasOwn(expected.properties, binding.revisionPropertyId)
      || expected.properties[binding.revisionPropertyId] == null
      || expected.properties[binding.revisionPropertyId] === ""
      || !Object.hasOwn(edit.properties, binding.principalPropertyId)
      || !Object.hasOwn(edit.properties, binding.revisionPropertyId)
      || edit.properties[binding.revisionPropertyId] == null
      || edit.properties[binding.revisionPropertyId] === ""
      || Object.keys(edit.properties).some(key => key !== binding.principalPropertyId && key !== binding.revisionPropertyId)) {
      throw new Error("Assignment requires one versioned owner-only update");
    }
    const principalId = edit.properties[binding.principalPropertyId];
    if (typeof principalId !== "string" || !principalId.trim()) throw new Error("A target principal is required");
    // Always reauthorize the actual immutable plan, including after a successful dry run.
    await options.authorizeAssignment({actorId: context.actor, principalId, objectId: edit.objectId, binding: structuredClone(binding)});
  };
}
