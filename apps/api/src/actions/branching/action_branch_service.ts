import type {
  ActionBranchExecutionContext,
  ActionTypeDefinition,
  WriteProposalRequest
} from "#shared/actions";
import type { OntologyBranchObjectIndexEntry } from "#shared/ontology";

export interface PlatformActionBranchCatalogRecord {
  source: "global_branching";
  branchName: string;
  projectId: string;
  organizationId: string;
  spaceId: string;
  branchOwnerId: string;
  authorizedActorId: string;
  status: "active" | "closed";
  indexedObjectTypeIds: string[];
  /** Index status for the exact object type binding in this catalog revision. */
  objectTypeIndexStates?: OntologyBranchObjectIndexEntry[];
  catalogRevision: string;
}

export interface PlatformActionBranchService {
  readonly providerKind: "global_branching";
  get(input: {
    branchName: string;
    projectId: string;
    organizationId: string;
    spaceId: string;
    actor: string;
  }): Promise<PlatformActionBranchCatalogRecord | null>;
}

export async function actionRequestWithAuthoritativeBranch(
  request: WriteProposalRequest,
  actionType: ActionTypeDefinition,
  service: PlatformActionBranchService | undefined
): Promise<
  | { ok: true; request: WriteProposalRequest }
  | { ok: false; status: 422 | 501; error: string }
> {
  const branchName = request.branchName?.trim();
  if (!branchName || branchName === "main" || branchName === "master") {
    return {
      ok: true,
      request: {
        ...request,
        branchName: undefined,
        branchContext: undefined
      }
    };
  }
  const projectId = request.projectId?.trim();
  const organizationId = request.organizationId?.trim();
  const spaceId = request.spaceId?.trim();
  const actor = request.requestedBy?.trim();
  if (!projectId || !organizationId || !spaceId || !actor) {
    return {
      ok: false,
      status: 422,
      error: "Branch Action execution requires explicit project, tenant, and actor scope."
    };
  }
  if (!service || service.providerKind !== "global_branching") {
    return {
      ok: false,
      status: 501,
      error: "Authoritative Global Branching catalog is unavailable."
    };
  }
  const branch = await service.get({
    branchName,
    projectId,
    organizationId,
    spaceId,
    actor
  });
  if (
    !branch
    || branch.source !== "global_branching"
    || branch.status !== "active"
    || branch.projectId !== projectId
    || branch.organizationId !== organizationId
    || branch.spaceId !== spaceId
    || branch.authorizedActorId !== actor
    || branch.branchName !== branchName
    || !branch.catalogRevision.trim()
  ) {
    return {
      ok: false,
      status: 422,
      error: `Active branch '${branchName}' was not found in the authorized project scope.`
    };
  }
  const editedObjectTypeIds = actionEditedObjectTypeIds(actionType);
  const indexed = new Set(branch.indexedObjectTypeIds);
  const missingIndexes = editedObjectTypeIds.filter((objectTypeId) => !indexed.has(objectTypeId));
  if (missingIndexes.length) {
    return {
      ok: false,
      status: 422,
      error: `Branch '${branchName}' must index every edited object type: ${missingIndexes.join(", ")}.`
    };
  }
  if (
    actionType.effects.some((effect) =>
      effect.kind === "function" && effect.function?.externalCalls !== false
    )
    && actionType.branching?.functionsWithExternalCalls !== "enabled"
  ) {
    return {
      ok: false,
      status: 422,
      error: "Function-backed Actions with external or undeclared calls are blocked on branches by default."
    };
  }
  if (actionType.effects.some((effect) => effect.kind === "schedule")) {
    return {
      ok: false,
      status: 422,
      error: "Schedule effects are unavailable on branches until the schedule provider declares branch isolation."
    };
  }
  const branchContext: ActionBranchExecutionContext = {
    branchName: branch.branchName,
    branchOwnerId: branch.branchOwnerId,
    projectId: branch.projectId,
    indexedObjectTypeIds: [...new Set(branch.indexedObjectTypeIds)].sort(),
    resolvedAt: new Date().toISOString()
  };
  return {
    ok: true,
    request: {
      ...request,
      branchName: undefined,
      branchContext
    }
  };
}

function actionEditedObjectTypeIds(actionType: ActionTypeDefinition): string[] {
  return [...new Set([
    ...actionType.ontology.effectObjectTypes,
    ...actionType.effects.flatMap((effect) => {
      if (
        effect.kind === "webhook"
        || effect.kind === "notify"
        || effect.kind === "schedule"
        || effect.kind === "validate"
        || effect.kind === "audit"
      ) return [];
      return [
        effect.targetObjectTypeId?.trim(),
        effect.target?.trim(),
        ...(effect.interface?.implementingObjectTypeIds ?? [])
      ].filter((value): value is string => Boolean(value));
    })
  ])].sort();
}
