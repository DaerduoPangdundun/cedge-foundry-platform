import {parseActionPrincipalAssignment, type ActionTypeDefinition, type ActionPrincipalAssignmentDefinition, type WriteProposalRequest} from "#shared/actions";
import type {PlatformObjectService, PlatformObjectSetPrincipal} from "../../core/runtime/platform_runtime_services.js";
import type {OntologyEditPlanExecutionContext} from "../execution/ontology_edit_plan_context.js";
import {createPrincipalAssignmentPlanValidator} from "./principal_assignment_plan.js";

export class ActionPrincipalIneligibleError extends Error { readonly status = 422; }
type Scope = {organizationId: string; spaceId: string; projectId: string};
type Authorizer = (actorId: string, recipientId: string, scope: Scope, config: ActionPrincipalAssignmentDefinition) => Promise<PlatformObjectSetPrincipal>;

/** One service for parameter candidates, proposal validation and immutable execution plans. */
export class ActionPrincipalAssignmentService {
  private authorizer?: Authorizer;
  constructor(private readonly actions: (scope: Scope) => Promise<ActionTypeDefinition[]>, private readonly objects: Pick<PlatformObjectService, "get">) {}
  attachAuthorizer(authorizer: Authorizer) { this.authorizer = authorizer; }
  private async readObject(...args: Parameters<PlatformObjectService["get"]>) {
    try {return await this.objects.get(...args);} catch (error) {
      if (error && typeof error === "object" && "status" in error && (error.status === 403 || error.status === 404)) throw new ActionPrincipalIneligibleError("Recipient object access denied");
      throw error;
    }
  }
  async definition(actionTypeId: string, scope: Scope) {
    const matches = (await this.actions(scope)).filter(action => action.id === actionTypeId && action.projectId === scope.projectId);
    if (matches.length !== 1) throw new ActionPrincipalIneligibleError("Assignment Action is unavailable");
    return matches[0];
  }
  async validateRecipient(action: ActionTypeDefinition, scope: Scope, actorId: string, recipientId: string, objectId: string) {
    if (action.projectId !== scope.projectId || !scope.organizationId || !scope.spaceId) throw new ActionPrincipalIneligibleError("Assignment scope mismatch");
    const config = parseActionPrincipalAssignment(action.principalAssignment, action.parameters.map(parameter => parameter.id));
    if (!this.authorizer) throw new Error("Current assignment authorization is unavailable");
    const principal = await this.authorizer(actorId, recipientId, scope, config);
    if (principal.id !== recipientId) throw new ActionPrincipalIneligibleError("Assignment recipient identity mismatch");
    const access = {...scope, principal, mode: "read" as const, scope: "project" as const};
    const record = await this.readObject(config.objectTypeId, objectId, access, {scope: "project"});
    if (!record || record.objectId !== objectId || record.objectTypeId !== config.objectTypeId) throw new ActionPrincipalIneligibleError("Recipient cannot access the assigned object");
    if (config.relatedObject) {
      const relatedId = record.properties[config.relatedObject.identityPropertyId];
      if (typeof relatedId !== "string" || !relatedId.trim()) throw new ActionPrincipalIneligibleError("Related object identity is unavailable");
      const related = await this.readObject(config.relatedObject.objectTypeId, relatedId, {...access, projectId: config.relatedObject.projectId}, {scope: "project"});
      if (!related || related.objectId !== relatedId) throw new ActionPrincipalIneligibleError("Recipient cannot access the related object");
    }
  }
  async validateRequest(action: ActionTypeDefinition, request: WriteProposalRequest, scope: Scope, actorId: string) {
    if (!action.principalAssignment) return;
    const config = parseActionPrincipalAssignment(action.principalAssignment, action.parameters.map(parameter => parameter.id));
    const recipientId = request.parameters?.[config.principalParameterId];
    const objectValue = request.parameters?.[config.objectParameterId];
    const objectId = typeof objectValue === "string" ? objectValue
      : objectValue && typeof objectValue === "object" && !Array.isArray(objectValue)
        && (objectValue as Record<string, unknown>).objectTypeId === config.objectTypeId
        ? (objectValue as Record<string, unknown>).objectId : undefined;
    if (request.branchContext || request.inlineEditBatch || request.functionBatch || typeof recipientId !== "string" || !recipientId.trim()
      || typeof objectId !== "string" || !objectId.trim()) throw new ActionPrincipalIneligibleError("Assignment requires one object and a current human recipient");
    await this.validateRecipient(action, scope, actorId, recipientId, objectId);
  }
  async validatePlan(context: OntologyEditPlanExecutionContext) {
    const action = await this.definition(context.actionTypeId, context);
    if (!action.principalAssignment) return;
    if (action.version !== context.actionTypeVersion) throw new ActionPrincipalIneligibleError("Assignment Action version changed");
    const config = parseActionPrincipalAssignment(action.principalAssignment, action.parameters.map(parameter => parameter.id));
    await createPrincipalAssignmentPlanValidator({bindings: [{organizationId: context.organizationId, spaceId: context.spaceId, projectId: context.projectId, objectTypeId: config.objectTypeId, principalPropertyId: config.principalPropertyId, revisionPropertyId: config.revisionPropertyId, actionTypeId: action.id}],
      authorizeAssignment: input => this.validateRecipient(action, context, input.actorId, input.principalId, input.objectId)})(context);
  }
}
