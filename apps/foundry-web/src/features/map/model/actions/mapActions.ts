import type { ActionTypePreflightResponse, WriteProposalRecord } from "#shared/actions";
import type { ActionParameter, ActionType } from "../../../../shared/types";
import type { MapSelection } from "../shared/mapTypes";

export type MapActionDrafts = Record<string, string>;
export type MapActionParameterDefaults = Readonly<
  Record<string, Readonly<Record<string, string>>>
>;

export type MapActionSubmission = {
  parameters: Record<string, unknown>;
  rationale: string;
};

export function mapAvailableActions<T extends { id: string }>(
  actions: T[],
  availableActionIds?: readonly string[]
): T[] {
  if (availableActionIds === undefined) return actions;
  const allowed = new Set(availableActionIds);
  return actions.filter((action) => allowed.has(action.id));
}

export function mapActionInitialDrafts(
  actionId: string | undefined,
  defaults?: MapActionParameterDefaults
): MapActionDrafts {
  return actionId ? { ...(defaults?.[actionId] ?? {}) } : {};
}

export function mapActionApplicationTerminal(
  proposal: WriteProposalRecord
): "applied" | "failed" | null {
  if (proposal.status === "executed") return "applied";
  if (["rejected", "withdrawn", "failed", "reverted"].includes(proposal.status)) return "failed";
  return null;
}

export function mapApplicableActions(
  actionTypes: ActionType[],
  selection: MapSelection | null,
  projectId?: string
): ActionType[] {
  if (!selection || !projectId) return [];
  return actionTypes
    .filter((action) => (
      actionProjectId(action) === projectId
      && action.ontology?.primaryObjectType === selection.objectTypeId
      && action.executionMode === "proposal_only"
    ))
    .sort((left, right) => actionTitle(left).localeCompare(actionTitle(right)));
}

export function mapActionOperatorParameters(
  action: ActionType,
  preflight: ActionTypePreflightResponse | null
): ActionParameter[] {
  const objectParameterId = preflight?.requestContract.objectParameterId;
  return (action.parameters ?? []).filter((parameter) => (
    parameter.id !== objectParameterId
    && parameter.type !== "object_ref"
    && parameter.visibility !== "hidden"
    && parameter.inputMode !== "read_only"
  ));
}

export function mapActionParametersFromDrafts(
  parameters: ActionParameter[],
  drafts: MapActionDrafts,
  prefilledParameters: Record<string, unknown> = {}
): { parameters?: Record<string, unknown>; missingParameterId?: string } {
  const values: Record<string, unknown> = { ...prefilledParameters };
  for (const parameter of parameters) {
    const raw = drafts[parameter.id]?.trim() ?? "";
    if (!raw) {
      if (parameter.required) return { missingParameterId: parameter.id };
      continue;
    }
    values[parameter.id] = parseMapActionParameter(parameter, raw);
  }
  return { parameters: values };
}

export function mapActionSubmission(
  action: ActionType,
  preflight: ActionTypePreflightResponse,
  drafts: MapActionDrafts
): { submission?: MapActionSubmission; missingParameterId?: string } {
  const prepared = mapActionParametersFromDrafts(
    mapActionOperatorParameters(action, preflight),
    drafts,
    preflight.requestContract.prefilledParameters
  );
  if (!prepared.parameters) return { missingParameterId: prepared.missingParameterId };
  const parameters = prepared.parameters;
  const rationaleParameter = (action.parameters ?? []).find((parameter) => (
    parameter.id.toLowerCase() === "rationale"
  ));
  const rationale = rationaleParameter
    ? String(parameters[rationaleParameter.id] ?? "").trim()
    : "";
  return {
    submission: {
      parameters,
      rationale
    }
  };
}

export function actionProjectId(action: ActionType): string | undefined {
  return action.projectId ?? action.projectBinding?.projectId;
}

export function actionResourceId(action: ActionType): string | undefined {
  return action.resourceId ?? action.projectBinding?.resourceId;
}

export function actionResourceType(action: ActionType): string | undefined {
  return action.resourceType ?? action.projectBinding?.resourceType;
}

export function actionTitle(action: ActionType): string {
  return action.title?.trim() || action.name?.trim() || action.id;
}

export function parseMapActionParameter(parameter: ActionParameter, raw: string): unknown {
  if (parameter.type === "number") {
    const numeric = Number(raw);
    return Number.isFinite(numeric) ? numeric : raw;
  }
  if (parameter.type === "boolean") return raw === "true";
  if (parameter.type === "array") {
    try {
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed) ? parsed : raw;
    } catch {
      return raw;
    }
  }
  if (parameter.type === "object_ref" || parameter.type === "interface_ref") {
    try {
      const parsed = JSON.parse(raw) as unknown;
      return parsed && typeof parsed === "object" ? parsed : raw;
    } catch {
      return raw;
    }
  }
  return raw;
}
