import type {
  PlatformOperationalApplicationDecisionAction,
  PlatformOperationalApplicationDecisionsResponse
} from "#shared/applications";
import {
  writeProposalTargetsObjectFocus,
  type WriteProposalObjectFocus,
  type WriteProposalRecord
} from "#shared/actions";

export interface MapObjectDecisionFocus {
  objectTypeId: string;
  objectId: string;
}

export interface MapObjectDecisionProjection {
  availableActions: PlatformOperationalApplicationDecisionAction[];
  unavailableActions: PlatformOperationalApplicationDecisionAction[];
  proposals: WriteProposalRecord[];
}

export function mapObjectDecisionProjection(
  decisions: PlatformOperationalApplicationDecisionsResponse,
  focus: MapObjectDecisionFocus
): MapObjectDecisionProjection {
  const actions = decisions.actions.filter((action) => actionSupportsFocus(action, focus));
  const proposalFocus = decisionProposalFocus(decisions.actions, focus);
  return {
    availableActions: actions.filter((action) => action.status === "available"),
    unavailableActions: actions.filter((action) => action.status === "unavailable"),
    proposals: decisions.proposals.filter((proposal) => (
      writeProposalTargetsObjectFocus(proposal, proposalFocus)
    ))
  };
}

function actionSupportsFocus(
  action: PlatformOperationalApplicationDecisionAction,
  focus: MapObjectDecisionFocus
): boolean {
  const ontology = action.definition?.ontology;
  return Boolean(
    ontology
    && (
      ontology.primaryObjectType === focus.objectTypeId
      || ontology.affectedObjectTypes.includes(focus.objectTypeId)
    )
  );
}

function decisionProposalFocus(
  actions: readonly PlatformOperationalApplicationDecisionAction[],
  focus: MapObjectDecisionFocus
): WriteProposalObjectFocus {
  return {
    objectTypeId: focus.objectTypeId,
    objectId: focus.objectId,
    objectReferenceParameterIdsByActionType: Object.fromEntries(
      actions
        .filter((action) => actionSupportsFocus(action, focus) && action.definition)
        .map((action) => [
          action.actionTypeId,
          action.definition!.parameters
            .filter((parameter) => (
              parameter.type === "object_ref"
              && parameter.objectType === focus.objectTypeId
            ))
            .map((parameter) => parameter.id)
        ])
        .filter(([, parameterIds]) => parameterIds.length)
    )
  };
}
