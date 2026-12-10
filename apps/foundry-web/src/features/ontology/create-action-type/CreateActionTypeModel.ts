import type {
  LogicDraftRecord,
  LogicFunctionDefinition,
  LinkType,
  OntologyInterface,
  OntologyActionTypeCreateRequest,
  ObjectType,
  Selection
} from "../../../shared/types";
import { actionTypeCreateRequestFromSelection, interfaceActionPropertyParameterType } from "../../../shared/ontology-action-type-model";

export const actionTypeWizardTabs = ["object", "link", "function", "interface"] as const;

export type ActionTypeWizardTab = typeof actionTypeWizardTabs[number];
export type ActionTypeFunctionInput = {
  id: string;
  label: string;
  type: string;
  required: boolean;
  structFields?: Array<{
    id: string;
    name: string;
    type: string;
    required?: boolean;
  }>;
};
export type ActionTypeFunctionOption = {
  functionId: string;
  title: string;
  version: string;
  publishedAt?: string;
  objectTypeIds: string[];
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  resourceName?: string;
  draftId?: string;
  inputs: ActionTypeFunctionInput[];
};

export type ActionTypeSubmissionScope = "organization" | "group" | "user";
export type ActionTypeSubmitterMode = "everyone_in_scope" | "specific_submitters" | "object_collaborators";
export type ObjectActionRuleKind = "create" | "update" | "delete";
export type ObjectActionRuleInput = {
  kind: ObjectActionRuleKind;
  objectType: ObjectType | null;
  propertyIds: string[];
};
export type LinkActionRuleKind = "create_link" | "delete_link";
export type LinkActionRuleInput = {
  kind: LinkActionRuleKind;
  linkType: LinkType | null;
};
export type InterfaceActionRuleKind =
  | "create_interface"
  | "update_interface"
  | "delete_interface"
  | "create_interface_link"
  | "delete_interface_link";
export type InterfaceActionRuleInput = {
  kind: InterfaceActionRuleKind;
  ontologyInterface: OntologyInterface | null;
  propertyIds: string[];
  propertyTypes?: Record<string, string>;
  requiredPropertyIds?: string[];
  linkConstraintId?: string;
  linkTargetKind?: "objectType" | "interface";
  linkTargetId?: string;
  linkTargetObjectTypeIds?: string[];
};

export type ActionTypeDraftPayloadInput = {
  actionName: string;
  activeTab: ActionTypeWizardTab;
  autoUpgrade: boolean;
  batchExecution?: boolean;
  description: string;
  request: OntologyActionTypeCreateRequest;
  selectedFunction: ActionTypeFunctionOption | null;
  objectRule?: ObjectActionRuleInput;
  linkRule?: LinkActionRuleInput;
  interfaceRule?: InterfaceActionRuleInput;
  submissionScope?: ActionTypeSubmissionScope;
  submitterMode?: ActionTypeSubmitterMode;
};

export function actionTypeCreateBackdropSelection(
  selection: Selection,
  objectTypes: readonly ObjectType[]
): Selection {
  const objectTypeId = actionTypeCreateRequestFromSelection(selection)?.initialObjectTypeId?.trim();
  if (!objectTypeId) return null;
  const objectType = objectTypes.find((candidate) => candidate.id === objectTypeId);
  return objectType
    ? { type: "objectType", id: objectType.id, payload: objectType }
    : null;
}

export function actionTypeInitialTab(request: OntologyActionTypeCreateRequest | null): ActionTypeWizardTab {
  return request?.publishedFunction ? "function" : "object";
}

export function actionTypeDraftNameFromRequest(
  request: OntologyActionTypeCreateRequest | null,
  fallback: string
): string {
  if (!request) return fallback;
  if (request.source === "aipLogicPublishedFunction") {
    return textValue(request.title) ?? textValue(request.publishedFunction?.title) ?? fallback;
  }
  return textValue(request.title) ?? fallback;
}

export function actionTypeWizardStepClassName(index: number, activeStep: number): string {
  return [
    "object-wizard-step",
    index === activeStep ? "active" : "",
    index < activeStep ? "complete" : ""
  ].filter(Boolean).join(" ");
}

export function actionTypeFunctionOptionsFromProjectDrafts(drafts: readonly LogicDraftRecord[]): ActionTypeFunctionOption[] {
  return drafts
    .map(actionTypeFunctionOptionFromDraft)
    .filter((option): option is ActionTypeFunctionOption => Boolean(option));
}

export function actionTypeFunctionOptionsFromRequest(request: OntologyActionTypeCreateRequest): ActionTypeFunctionOption[] {
  const publishedFunction = request.publishedFunction;
  if (!publishedFunction?.functionId) return [];
  return [{
    functionId: publishedFunction.functionId,
    title: publishedFunction.title || publishedFunction.functionId,
    version: publishedFunction.version || "1.0.0",
    publishedAt: publishedFunction.publishedAt,
    objectTypeIds: uniqueStrings(publishedFunction.objectTypeIds ?? []),
    projectId: publishedFunction.projectId,
    resourceId: publishedFunction.resourceId,
    resourceType: publishedFunction.resourceType,
    resourceName: publishedFunction.resourceName,
    draftId: publishedFunction.draftId,
    inputs: publishedFunction.inputs ?? []
  }];
}

export function mergeActionTypeFunctionOptions(
  ...groups: Array<readonly ActionTypeFunctionOption[]>
): ActionTypeFunctionOption[] {
  const byId = new Map<string, ActionTypeFunctionOption>();
  for (const group of groups) {
    for (const option of group) {
      const existing = byId.get(option.functionId);
      if (existing) {
        const preferred = option.inputs.length >= existing.inputs.length ? option : existing;
        byId.set(option.functionId, {
          ...preferred,
          objectTypeIds: uniqueStrings([...existing.objectTypeIds, ...option.objectTypeIds])
        });
      } else {
        byId.set(option.functionId, option);
      }
    }
  }
  return [...byId.values()].sort((left, right) =>
    (right.publishedAt ?? "").localeCompare(left.publishedAt ?? "") || left.title.localeCompare(right.title)
  );
}

export function actionTypeDraftPayload({
  actionName,
  activeTab,
  autoUpgrade,
  batchExecution = false,
  description,
  request,
  selectedFunction,
  objectRule,
  linkRule,
  interfaceRule,
  submissionScope = "organization",
  submitterMode = "everyone_in_scope"
}: ActionTypeDraftPayloadInput): Record<string, unknown> {
  const name = textValue(actionName) ?? textValue(request.title) ?? "New action";
  const id = actionTypeDraftId(name, selectedFunction?.functionId ?? request.publishedFunction?.functionId);
  const linkEndpointObjectTypeIds = linkRule?.linkType
    ? [linkRule.linkType.from, linkRule.linkType.to]
    : [];
  const interfaceObjectTypeIds = [
    ...(interfaceRule?.ontologyInterface?.implementedBy ?? []),
    ...(interfaceRule?.linkTargetObjectTypeIds ?? [])
  ];
  const objectTypeIds = uniqueStrings(objectRule?.objectType
    ? [objectRule.objectType.id]
    : [
        ...linkEndpointObjectTypeIds,
        ...interfaceObjectTypeIds,
        ...(activeTab === "function" ? selectedFunction?.objectTypeIds ?? [] : []),
        ...(activeTab === "function" ? request.publishedFunction?.objectTypeIds ?? [] : [])
      ]);
  const primaryObjectType = objectTypeIds[0] ?? "";
  const objectRuleConfiguration = activeTab === "object" && objectRule?.objectType
    ? objectActionRuleConfiguration(objectRule)
    : null;
  const linkRuleConfiguration = activeTab === "link" && linkRule?.linkType
    ? linkActionRuleConfiguration(linkRule)
    : null;
  const interfaceRuleConfiguration = activeTab === "interface" && interfaceRule?.ontologyInterface
    ? interfaceActionRuleConfiguration(interfaceRule)
    : null;
  const batchInput = batchExecution ? actionTypeBatchInput(selectedFunction) : null;
  if (batchExecution && !batchInput) {
    throw new Error("Batched execution requires exactly one Function input containing a list of structs.");
  }
  const functionParameters = batchInput
    ? batchInput.structFields!.map((field) => ({
        id: field.id,
        label: field.name || field.id,
        type: actionParameterType(field.type),
        required: field.required === true
      }))
    : selectedFunction?.inputs.map((input) => ({
        id: input.id,
        label: input.label,
        type: actionParameterType(input.type),
        required: input.required
      }));
  const parameters = objectRuleConfiguration?.parameters
    ?? linkRuleConfiguration?.parameters
    ?? interfaceRuleConfiguration?.parameters
    ?? functionParameters
    ?? [];
  const functionBinding = activeTab === "function" && selectedFunction
    ? {
        functionId: selectedFunction.functionId,
        title: selectedFunction.title,
        version: selectedFunction.version,
        objectTypeIds: selectedFunction.objectTypeIds,
        projectId: selectedFunction.projectId,
        resourceId: selectedFunction.resourceId,
        draftId: selectedFunction.draftId,
        inputs: selectedFunction.inputs,
        autoUpgrade
      }
    : null;
  const functionRule = functionBinding
    ? {
        id: "function_rule",
        kind: "function",
        target: functionBinding.functionId,
        description: `Run ${functionBinding.title}`,
        function: {
          functionId: functionBinding.functionId,
          version: functionBinding.version,
          ...(functionBinding.autoUpgrade ? { versionRange: `^${functionBinding.version}` } : {}),
          autoUpgrade: functionBinding.autoUpgrade,
          inputMappings: batchInput ? [] : functionBinding.inputs.map((input) => ({
              functionInputId: input.id,
              parameterId: input.id
            })),
          ...(batchInput ? {
            batchExecution: {
              enabled: true,
              listInputId: batchInput.id,
              itemMappings: batchInput.structFields!.map((field) => ({
                fieldId: field.id,
                parameterId: field.id
              }))
            }
          } : {}),
          provenanceObjectTypeIds: functionBinding.objectTypeIds
        }
      }
    : null;
  const projectId = selectedFunction?.projectId ?? request.publishedFunction?.projectId ?? request.returnTo?.projectId;
  const resourceId = selectedFunction?.resourceId ?? request.publishedFunction?.resourceId;
  const resourceType = selectedFunction?.resourceType ?? request.publishedFunction?.resourceType;
  const resourceName = selectedFunction?.resourceName ?? request.publishedFunction?.resourceName;
  const projectBinding = projectId
    ? {
        projectId,
        ...(resourceId ? { resourceId } : {}),
        ...(resourceType ? { resourceType } : {}),
        ...(resourceName ? { resourceName } : {}),
        source: request.source ?? "createMenu"
      }
    : null;

  const submissionCriteria = {
    logic: "all",
    conditions: [],
    failureMessage: "",
    scope: submissionScope,
    submitterMode,
    submittingActions: "visible_to_submitters"
  };

  return {
    id,
    name,
    title: name,
    description: description.trim(),
    actionKind: activeTab,
    source: request.source ?? "createMenu",
    ...(projectId ? { projectId } : {}),
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {}),
    ...(resourceName ? { resourceName } : {}),
    ...(projectBinding ? { projectBinding } : {}),
    version: selectedFunction?.version ?? request.publishedFunction?.version ?? "1.0.0",
    status: "experimental",
    riskLevel: "medium",
    executionMode: activeTab === "function" && selectedFunction
      ? "executor_v0"
      : (activeTab === "function" && selectedFunction)
      || objectRuleConfiguration
      || linkRuleConfiguration
      || interfaceRuleConfiguration
      ? "proposal_only"
      : "blocked",
    approvalRequired: true,
    revertButtonAfterSubmission: false,
    form: {
      layout: "form",
      contentOrder: parameters.map((parameter) => parameter.id)
    },
    formContentOrder: parameters.map((parameter) => parameter.id),
    objectTypes: objectTypeIds,
    parameters,
    validationRules: [],
    effects: functionRule
      ? [functionRule]
      : objectRuleConfiguration?.effects ?? linkRuleConfiguration?.effects ?? interfaceRuleConfiguration?.effects ?? [],
    requiredToolboxes: [],
    guardrails: [
      "submission_criteria_required",
      `submitter_scope:${submissionScope}`,
      `submitter_mode:${submitterMode}`
    ],
    submissionCriteria,
    ontology: {
      primaryObjectType,
      affectedObjectTypes: objectTypeIds,
      effectObjectTypes: objectTypeIds
    },
    executor: functionBinding
      ? {
          name: "logic_function",
          supported: true,
          notes: [
            `Bound to ${functionBinding.functionId}@${functionBinding.version}.`,
            ...(batchInput
              ? ["Batched execution remains proposal-only until the single-call production path is proven."]
              : ["Execution resolves a single active governed_writeback source mapping and remains fail-closed when the Ontology edit plan is unsupported or ambiguous."])
          ]
        }
      : objectRuleConfiguration || linkRuleConfiguration || interfaceRuleConfiguration
        ? {
            name: "ontology_rules",
            supported: false,
            notes: ["Governed ontology proposals and mapped previews are available. Bind an explicit data-source write executor before enabling production mutation."]
          }
        : {
          name: activeTab,
          supported: false,
          notes: ["Configure an executor before publishing this action type."]
        },
    returnTo: request.returnTo
  };
}

function interfaceActionRuleConfiguration(input: InterfaceActionRuleInput) {
  const ontologyInterface = input.ontologyInterface;
  if (!ontologyInterface) return null;
  const implementingObjectTypeIds = uniqueStrings(ontologyInterface.implementedBy ?? []);
  const interfaceId = ontologyInterface.id;
  const operation = input.kind === "create_interface_link"
    ? "create_link"
    : input.kind === "delete_interface_link"
      ? "delete_link"
      : input.kind.replace("_interface", "") as "create" | "update" | "delete";
  if (operation === "create_link" || operation === "delete_link") {
    const linkConstraintId = input.linkConstraintId?.trim();
    const targetId = input.linkTargetId?.trim();
    const targetObjectTypeIds = uniqueStrings(input.linkTargetObjectTypeIds ?? []);
    if (!linkConstraintId || !targetId || !input.linkTargetKind || !targetObjectTypeIds.length) {
      throw new Error("Interface link actions require a governed link constraint and resolvable target implementations.");
    }
    const sourceParameterId = `${actionTypeDraftId(interfaceId)}_source`;
    const targetParameterId = `${actionTypeDraftId(targetId)}_target`;
    return {
      parameters: [{
        id: sourceParameterId,
        label: `${localizedText(ontologyInterface.label)} source`,
        type: "interface_ref",
        required: true,
        interfaceId,
        allowedObjectTypeIds: implementingObjectTypeIds,
        inputMode: "user_input",
        visibility: "visible"
      }, {
        id: targetParameterId,
        label: `${targetId} target`,
        type: input.linkTargetKind === "interface" ? "interface_ref" : "object_ref",
        required: true,
        ...(input.linkTargetKind === "interface" ? { interfaceId: targetId } : {}),
        allowedObjectTypeIds: targetObjectTypeIds,
        inputMode: "user_input",
        visibility: "visible"
      }],
      effects: [{
        id: `${input.kind}_${actionTypeDraftId(linkConstraintId)}`,
        kind: input.kind,
        target: interfaceId,
        description: `${operation} ${linkConstraintId}`,
        interface: {
          interfaceId,
          operation,
          implementingObjectTypeIds: uniqueStrings([
            ...implementingObjectTypeIds,
            ...targetObjectTypeIds
          ]),
          linkConstraintId,
          sourceParameterId,
          targetParameterId
        }
      }]
    };
  }
  const interfaceReferenceParameterId = `${actionTypeDraftId(interfaceId)}_object`;
  const objectTypeParameterId = `${actionTypeDraftId(interfaceId)}_object_type`;
  const referenceParameters = operation === "create"
    ? [{
        id: objectTypeParameterId,
        label: `${localizedText(ontologyInterface.label)} object type`,
        type: "object_type",
        required: true,
        interfaceId,
        allowedObjectTypeIds: implementingObjectTypeIds,
        enumValues: implementingObjectTypeIds,
        inputMode: "multiple_choice",
        visibility: "visible"
      }]
    : [{
        id: interfaceReferenceParameterId,
        label: `${localizedText(ontologyInterface.label)} object`,
        type: "interface_ref",
        required: true,
        interfaceId,
        allowedObjectTypeIds: implementingObjectTypeIds,
        inputMode: "user_input",
        visibility: "visible"
      }];
  const propertyIds = operation === "delete" ? [] : uniqueStrings(input.propertyIds);
  const requiredPropertyIds = new Set(input.requiredPropertyIds ?? []);
  const propertyParameters = propertyIds.map((propertyId) => ({
    id: actionTypeDraftId(propertyId),
    label: propertyId,
    type: interfaceActionPropertyParameterType(input.propertyTypes?.[propertyId]),
    required: operation === "create" && requiredPropertyIds.has(propertyId),
    inputMode: "user_input",
    visibility: "visible"
  }));
  return {
    parameters: [...referenceParameters, ...propertyParameters],
    effects: [{
      id: `${input.kind}_${actionTypeDraftId(interfaceId)}`,
      kind: input.kind,
      target: interfaceId,
      description: `${operation} ${localizedText(ontologyInterface.label) || interfaceId}`,
      interface: {
        interfaceId,
        operation,
        implementingObjectTypeIds,
        ...(operation === "create" ? { objectTypeParameterId } : { interfaceReferenceParameterId })
      },
      ...(propertyParameters.length ? {
        propertyMappings: propertyIds.map((propertyId) => ({
          propertyId,
          value: { source: "parameter", parameterId: actionTypeDraftId(propertyId) }
        }))
      } : {})
    }]
  };
}

function linkActionRuleConfiguration(input: LinkActionRuleInput) {
  const linkType = input.linkType;
  if (!linkType) return null;
  const sourceObjectParameterId = `${actionTypeDraftId(linkType.from)}_source`;
  const targetObjectParameterId = `${actionTypeDraftId(linkType.to)}_target`;
  const label = localizedText(linkType.label) || linkType.name || linkType.id;
  return {
    parameters: [
      {
        id: sourceObjectParameterId,
        label: `${linkType.from} source`,
        type: "object_ref",
        required: true,
        objectType: linkType.from,
        inputMode: "user_input",
        visibility: "visible"
      },
      {
        id: targetObjectParameterId,
        label: `${linkType.to} target`,
        type: "object_ref",
        required: true,
        objectType: linkType.to,
        inputMode: "user_input",
        visibility: "visible"
      }
    ],
    effects: [{
      id: `${input.kind}_${actionTypeDraftId(linkType.id)}`,
      kind: input.kind,
      target: linkType.id,
      description: `${input.kind === "create_link" ? "Create" : "Delete"} ${label}`,
      link: {
        linkTypeId: linkType.id,
        sourceObjectTypeId: linkType.from,
        targetObjectTypeId: linkType.to,
        sourceObjectParameterId,
        targetObjectParameterId
      }
    }]
  };
}

function objectActionRuleConfiguration(input: ObjectActionRuleInput) {
  const objectType = input.objectType;
  if (!objectType) return null;
  const propertyIds = uniqueStrings(input.propertyIds);
  const selectedProperties = propertyIds
    .map((propertyId) => objectType.properties.find((property) => property.id === propertyId))
    .filter((property): property is ObjectType["properties"][number] => Boolean(property));
  const objectParameterId = `${actionTypeDraftId(objectType.id)}_object`;
  const propertyParameters = input.kind === "delete"
    ? []
    : selectedProperties.map((property) => ({
        id: actionTypeDraftId(property.id),
        label: localizedText(property.label) || property.name || property.id,
        type: actionParameterType(property.type),
        required: input.kind === "create" ? Boolean(property.required) : false,
        ...(property.enumValues?.length ? { enumValues: property.enumValues } : {}),
        inputMode: property.enumValues?.length ? "multiple_choice" : "user_input",
        visibility: "visible"
      }));
  const objectParameter = input.kind === "update" || input.kind === "delete"
    ? [{
        id: objectParameterId,
        label: `${localizedText(objectType.label) || objectType.name || objectType.id} object`,
        type: "object_ref",
        required: true,
        objectType: objectType.id,
        inputMode: "user_input",
        visibility: "visible"
      }]
    : [];
  return {
    parameters: [...objectParameter, ...propertyParameters],
    effects: [{
      id: `${input.kind}_${actionTypeDraftId(objectType.id)}`,
      kind: input.kind,
      target: objectType.id,
      targetObjectTypeId: objectType.id,
      description: `${input.kind} ${localizedText(objectType.label) || objectType.name || objectType.id}`,
      ...(objectParameter.length ? { objectParameterId } : {}),
      ...(propertyParameters.length ? {
        propertyMappings: selectedProperties.map((property) => ({
          propertyId: property.id,
          value: {
            source: "parameter",
            parameterId: actionTypeDraftId(property.id)
          }
        }))
      } : {})
    }]
  };
}

function actionTypeDraftId(name: string, functionId?: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (base) return base;
  const fallback = functionId
    ?.trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return fallback || "new_action";
}

function actionParameterType(type: string): string {
  if (["string", "number", "boolean", "enum", "file", "object_ref", "array"].includes(type)) return type;
  if (type === "object") return "object_ref";
  return "string";
}

function uniqueStrings(values: Array<string | undefined | null>): string[] {
  return [...new Set(values
    .map((value) => value?.trim())
    .filter((value): value is string => Boolean(value))
  )];
}

function logicDefinitionObjectTypeIds(definition: LogicFunctionDefinition): string[] {
  return uniqueStrings([
    ...(definition.publication?.objectTypeIds ?? []),
    ...(definition.ontologyBinding.objectTypeIds ?? []),
    ...definition.inputs.map((input) => input.objectTypeId)
  ]);
}

function actionTypeFunctionOptionFromDraft(draft: LogicDraftRecord): ActionTypeFunctionOption | null {
  if (draft.status !== "publish_ready" || !draft.publishedFunctionId) return null;
  return {
    functionId: draft.publishedFunctionId,
    title: logicText(draft.definition.title) || logicText(draft.title) || draft.publishedFunctionId,
    version: draft.definition.version || "1.0.0",
    publishedAt: draft.publishedAt ?? draft.updatedAt,
    objectTypeIds: logicDefinitionObjectTypeIds(draft.definition),
    projectId: draft.projectId,
    draftId: draft.draftId,
    resourceId: draft.resourceId,
    resourceType: draft.definition.projectBinding?.resourceType ?? (draft.resourceId ? "runtime-logic" : undefined),
    inputs: actionTypeFunctionInputsFromDefinition(draft.definition)
  };
}

function actionTypeFunctionInputsFromDefinition(definition: LogicFunctionDefinition): ActionTypeFunctionInput[] {
  return definition.inputs.map((input) => ({
    id: input.id,
    label: logicText(input.label) || input.id,
    type: input.type,
    required: input.required,
    ...(input.structFields?.length ? {
      structFields: input.structFields.map((field) => ({
        id: field.id,
        name: field.name,
        type: field.type,
        required: field.required
      }))
    } : {})
  }));
}

export function actionTypeBatchInput(
  option: ActionTypeFunctionOption | null
): ActionTypeFunctionInput | null {
  if (option?.inputs.length !== 1) return null;
  const input = option.inputs[0];
  return input?.type === "object_set" && input.structFields?.length ? input : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function logicText(value: LogicFunctionDefinition["title"] | LogicDraftRecord["title"] | undefined): string {
  if (!value) return "";
  return typeof value === "string" ? value : value.default;
}

function localizedText(value: ObjectType["label"] | ObjectType["properties"][number]["label"]): string {
  if (!value) return "";
  return typeof value === "string" ? value : value.default;
}
