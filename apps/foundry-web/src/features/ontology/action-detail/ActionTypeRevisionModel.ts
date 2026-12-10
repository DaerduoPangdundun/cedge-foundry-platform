import type { ActionAuthorizationDefinition, ActionBranchingPolicy } from "#shared/actions";
import type { ActionType } from "../../../shared/types";

export function actionTypeRevisionPayload(actionType: ActionType): Record<string, unknown> {
  return {
    id: actionType.id,
    version: actionType.version,
    title: actionType.title,
    name: actionType.name,
    description: actionType.description,
    icon: actionType.icon,
    iconColor: actionType.iconColor,
    operation: actionType.operation,
    objectTypes: actionType.objectTypes,
    ontology: actionType.ontology,
    riskLevel: actionType.riskLevel,
    executionMode: actionType.executionMode,
    approvalRequired: actionType.approvalRequired,
    ...(actionType.automaticIntakePolicy ? {automaticIntakePolicy: structuredClone(actionType.automaticIntakePolicy)} : {}),
    ...(actionType.principalAssignment ? {principalAssignment: structuredClone(actionType.principalAssignment)} : {}),
    ...(actionType.automation ? {automation: structuredClone(actionType.automation)} : {}),
    ...(actionType.agentInput ? {agentInput: structuredClone(actionType.agentInput)} : {}),
    ...(actionType.agentLifecycle ? {agentLifecycle: structuredClone(actionType.agentLifecycle)} : {}),
    ...(actionType.logicEvidence ? {logicEvidence: structuredClone(actionType.logicEvidence)} : {}),
    realWriteEnvironmentFlag: actionType.realWriteEnvironmentFlag,
    parameters: actionType.parameters ?? [],
    ...(actionType.form ? { form: actionType.form } : {}),
    ...(actionType.formContentOrder ? { formContentOrder: actionType.formContentOrder } : {}),
    ...(actionType.submissionCriteria ? { submissionCriteria: actionType.submissionCriteria } : {}),
    ...(actionType.branching ? { branching: actionType.branching } : {}),
    ...(typeof actionType.revertButtonAfterSubmission === "boolean"
      ? { revertButtonAfterSubmission: actionType.revertButtonAfterSubmission }
      : {}),
    ...(actionType.monitoring ? { monitoring: actionType.monitoring } : {}),
    validationRules: actionType.validationRules ?? [],
    effects: actionType.effects ?? [],
    requiredToolboxes: actionType.requiredToolboxes ?? [],
    ...(actionType.modelBinding ? { modelBinding: actionType.modelBinding } : {}),
    ...(actionType.preflight ? { preflight: actionType.preflight } : {}),
    ...(actionType.authorization ? { authorization: actionType.authorization } : {}),
    ...(actionType.executor ? { executor: actionType.executor } : {}),
    guardrails: actionType.guardrails ?? [],
    ...(actionType.projectBinding ? {
      projectId: actionType.projectBinding.projectId,
      projectBinding: actionType.projectBinding
    } : actionType.projectId ? { projectId: actionType.projectId } : {}),
    ...(actionType.resourceId ? { resourceId: actionType.resourceId } : {}),
    ...(actionType.resourceType ? { resourceType: actionType.resourceType } : {}),
    ...(actionType.resourceName ? { resourceName: actionType.resourceName } : {})
  };
}

export function actionTypeOverviewRevisionPayload(
  actionType: ActionType,
  displayName: string,
  description: string
): Record<string, unknown> {
  const normalizedDisplayName = displayName.trim();
  return {
    ...actionTypeRevisionPayload(actionType),
    title: normalizedDisplayName,
    name: normalizedDisplayName,
    description: description.trim()
  };
}

export function actionTypeRulesRevisionPayload(
  actionType: ActionType,
  effects: NonNullable<ActionType["effects"]>,
  parameters: NonNullable<ActionType["parameters"]>
): Record<string, unknown> {
  const ontologyEffects = effects.filter((effect) => effect.kind !== "webhook" && effect.kind !== "notify");
  const effectObjectTypes = [...new Set(ontologyEffects.flatMap((effect) => {
    if (effect.link) return [effect.link.sourceObjectTypeId, effect.link.targetObjectTypeId];
    if (effect.interface) return effect.interface.implementingObjectTypeIds;
    if (effect.function) return effect.function.provenanceObjectTypeIds;
    return [effect.target];
  }).filter(Boolean))];
  const objectTypes = [...new Set([
    ...(actionType.objectTypes ?? []),
    ...effectObjectTypes,
    ...parameters.map((parameter) => parameter.objectType).filter((value): value is string => Boolean(value))
  ])];
  return {
    ...actionTypeRevisionPayload(actionType),
    objectTypes,
    ontology: {
      ...actionType.ontology,
      primaryObjectType: actionType.ontology.primaryObjectType || objectTypes[0] || "",
      affectedObjectTypes: [...new Set([
        ...(actionType.ontology.affectedObjectTypes ?? []),
        ...effectObjectTypes
      ])],
      effectObjectTypes
    },
    effects,
    parameters,
    form: {
      ...actionType.form,
      layout: actionType.form?.layout ?? "form",
      contentOrder: orderedParameterIds(actionType, parameters)
    },
    formContentOrder: orderedParameterIds(actionType, parameters)
  };
}

export function actionTypeParametersRevisionPayload(
  actionType: ActionType,
  parameters: NonNullable<ActionType["parameters"]>,
  layout: "form" | "table" = actionType.form?.layout ?? "form"
): Record<string, unknown> {
  const contentOrder = orderedParameterIds(actionType, parameters);
  return {
    ...actionTypeRevisionPayload(actionType),
    parameters,
    form: { ...actionType.form, layout, contentOrder },
    formContentOrder: contentOrder
  };
}

export function actionTypeFormSectionsRevisionPayload(
  actionType: ActionType,
  sections: NonNullable<NonNullable<ActionType["form"]>["sections"]>
): Record<string, unknown> {
  const contentOrder = orderedParameterIds(actionType, actionType.parameters ?? []);
  return {
    ...actionTypeRevisionPayload(actionType),
    form: {
      ...actionType.form,
      layout: actionType.form?.layout ?? "form",
      contentOrder,
      sections
    },
    formContentOrder: contentOrder
  };
}

export function actionTypeRevertConfigurationRevisionPayload(
  actionType: ActionType,
  enabled: boolean
): Record<string, unknown> {
  return {
    ...actionTypeRevisionPayload(actionType),
    revertButtonAfterSubmission: enabled
  };
}

export function actionTypeSubmissionCriteriaRevisionPayload(
  actionType: ActionType,
  submissionCriteria: NonNullable<ActionType["submissionCriteria"]>
): Record<string, unknown> {
  return {
    ...actionTypeRevisionPayload(actionType),
    submissionCriteria
  };
}

export function actionTypeAuthorizationRevisionPayload(
  actionType: ActionType,
  authorization: ActionAuthorizationDefinition
): Record<string, unknown> {
  return {
    ...actionTypeRevisionPayload(actionType),
    authorization: {
      allowedGroups: authorization.allowedGroups ?? [],
      approvalGroups: authorization.approvalGroups ?? [],
      ...(authorization.accessConstraints ? {
        accessConstraints: authorization.accessConstraints
      } : {})
    }
  };
}

export function actionTypeBranchingRevisionPayload(
  actionType: ActionType,
  branching: Required<ActionBranchingPolicy>
): Record<string, unknown> {
  return {
    ...actionTypeRevisionPayload(actionType),
    branching
  };
}

export function actionTypeMonitoringRevisionPayload(
  actionType: ActionType,
  monitoring: NonNullable<ActionType["monitoring"]>
): Record<string, unknown> {
  return {
    ...actionTypeRevisionPayload(actionType),
    monitoring
  };
}

export function governedExternalTaskRevisionPayload(
  actionType: ActionType,
  governedTaskId: string
): Record<string, unknown> {
  const taskId = governedTaskId.trim();
  return {
    ...actionTypeRevisionPayload(actionType),
    executionMode: "blocked",
    approvalRequired: true,
    executor: {
      name: actionType.executor?.name ?? "governed-external-task",
      supported: false,
      notes: actionType.executor?.notes ?? [],
      governedTaskId: taskId,
      isolation: "external_worker"
    }
  };
}

export function actionTypeVisualRevisionPayload(
  actionType: ActionType,
  icon: string,
  iconColor: string
): Record<string, unknown> {
  return {
    ...actionTypeRevisionPayload(actionType),
    icon: icon.trim() || "flash",
    iconColor: iconColor.trim() || "#6f5fba"
  };
}

function orderedParameterIds(
  actionType: ActionType,
  parameters: NonNullable<ActionType["parameters"]>
): string[] {
  const available = new Set(parameters.map((parameter) => parameter.id));
  const configured = actionType.form?.contentOrder ?? actionType.formContentOrder ?? [];
  return [
    ...configured.filter((id) => available.has(id)),
    ...parameters.map((parameter) => parameter.id).filter((id) => !configured.includes(id))
  ];
}
