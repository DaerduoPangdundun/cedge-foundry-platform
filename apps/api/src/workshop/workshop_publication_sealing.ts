import {runtimeAuthorizedActionType} from "../actions/registry/service.js";
import {cloneRuntimeAuthorizedAction} from "../actions/registry/action_runtime_authority.js";
import type { WorkshopDraftPayload, WorkshopDraftRecord, WorkshopWidgetInstance } from "#shared/workshop";
import type { ActionTypeDefinition } from "#shared/actions";
import type { LogicFunctionDefinition, LogicFunctionId } from "#shared/logic";
import type { WorkshopRunDependencies } from "./workshop_run_service.js";
import { WorkshopRunError } from "./workshop_run_service.js";

export { workshopPublicationSha256 } from "../platform/workshop_publication_identity.js";
import { workshopPublicationSha256 } from "../platform/workshop_publication_identity.js";

export interface WorkshopPublishedActionBinding {
  actionId: string; actionVersion: string; actionSha256: string;
  logic?: { functionId: string; version: string; sha256: string };
}
export interface PreparedWorkshopPublication {
  draftId: string; draftVersion: number; draftPayloadSha256: string; payload: WorkshopDraftPayload;
}

export function workshopPublishedActionBinding(widget: WorkshopWidgetInstance): WorkshopPublishedActionBinding | undefined {
  const value = widget.configuration.publishedActionBinding;
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  return value as unknown as WorkshopPublishedActionBinding;
}

export async function resolvePublishedWorkshopAction(widget: WorkshopWidgetInstance, projectId: string, deps: WorkshopRunDependencies): Promise<ActionTypeDefinition> {
  const pin = workshopPublishedActionBinding(widget);
  if (!pin) throw new WorkshopRunError("Workshop publication requires republishing with server-sealed Action bindings", 409);
  const actionId = widget.configuration.actionTypeId;
  const action = deps.actions ? await runtimeAuthorizedActionType(deps.actions, actionId as string, {projectId, scope: "project"}, deps.objectAccess) : null;
  if (!action || action.id !== pin.actionId || action.version !== pin.actionVersion || workshopPublicationSha256(action) !== pin.actionSha256) {
    throw new WorkshopRunError("Workshop published Action binding is unavailable or has changed; republish required", 409);
  }
  return cloneRuntimeAuthorizedAction(action);
}

export async function resolvePublishedWorkshopLogic(action: ActionTypeDefinition, widget: WorkshopWidgetInstance, projectId: string, deps: WorkshopRunDependencies): Promise<LogicFunctionDefinition> {
  const pin = workshopPublishedActionBinding(widget)?.logic;
  const executor = action.executor as { function?: { functionId?: string; version?: string; autoUpgrade?: boolean; versionRange?: string } };
  if (!pin || executor.function?.functionId !== pin.functionId || executor.function.version !== pin.version || executor.function.autoUpgrade || executor.function.versionRange) {
    throw new WorkshopRunError("Workshop preview requires an exact published Logic version", 409);
  }
  const filters = { projectId, organizationId: deps.organizationId, spaceId: deps.spaceId };
  const versions = await deps.logic?.listFunctionVersions?.(pin.functionId as LogicFunctionId, filters);
  const definition = versions?.find(version => version.version === pin.version)?.definition;
  if (!definition || workshopPublicationSha256(definition) !== pin.sha256 || definition.execution.defaultMode !== "read_only"
    || definition.execution.allowedModes.some(mode => mode !== "read_only")) throw new WorkshopRunError("Workshop preview Logic version must remain available and read-only", 409);
  return definition;
}

export function stripWorkshopPublicationBindings(source: WorkshopDraftPayload): WorkshopDraftPayload {
  const payload = structuredClone(source);
  for (const widget of payload.widgets) delete widget.configuration.publishedActionBinding;
  return payload;
}

/** Only server-resolved dependencies are sealed; client-provided seals are overwritten. */
export async function prepareWorkshopPublication(draft: WorkshopDraftRecord, deps: WorkshopRunDependencies): Promise<PreparedWorkshopPublication> {
  const payload = stripWorkshopPublicationBindings(draft.payload);
  for (const widget of payload.widgets) {
    delete widget.configuration.publishedActionBinding;
    if (!["actionForm", "buttonGroup"].includes(widget.kind)) continue;
    const action = deps.actions ? await runtimeAuthorizedActionType(deps.actions, widget.configuration.actionTypeId as string,
      {projectId: draft.projectId, scope: "project"}, deps.objectAccess) : null;
    if (!action) throw new WorkshopRunError("Workshop Action binding is unavailable at publication", 409);
    const pin: WorkshopPublishedActionBinding = { actionId: action.id, actionVersion: action.version, actionSha256: workshopPublicationSha256(action) };
    const executor = action.executor as { function?: { functionId?: string; version?: string; autoUpgrade?: boolean; versionRange?: string } };
    if (executor.function?.functionId && executor.function.version && !executor.function.autoUpgrade && !executor.function.versionRange) {
      const versions = await deps.logic?.listFunctionVersions?.(executor.function.functionId as LogicFunctionId, { projectId: draft.projectId, organizationId: deps.organizationId, spaceId: deps.spaceId });
      const definition = versions?.find(version => version.version === executor.function!.version)?.definition;
      if (definition) pin.logic = { functionId: executor.function.functionId, version: executor.function.version, sha256: workshopPublicationSha256(definition) };
    }
    widget.configuration.publishedActionBinding = pin;
  }
  return { draftId: draft.draftId, draftVersion: draft.version, draftPayloadSha256: workshopPublicationSha256(draft.payload), payload };
}
