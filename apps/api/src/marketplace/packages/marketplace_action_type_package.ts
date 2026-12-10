import type {
  ActionSubmissionConditionDefinition,
  ActionTypeDefinition
} from "#shared/actions";
import { actionSubmissionCriteriaConditions } from "#shared/actions";
import type {
  MarketplaceActionTypeDependencies,
  MarketplaceActionTypePackage,
  MarketplaceOntologyObjectTypePackage,
  MarketplaceProductContent,
  MarketplaceProductInput
} from "#shared/marketplace";

export function marketplaceActionTypePackageIssues(
  packaged: MarketplaceActionTypePackage,
  content: MarketplaceProductContent,
  inputs: MarketplaceProductInput[] = []
): string[] {
  const actionType = packaged.definition;
  const issues: string[] = [];
  if (
    actionType.projectId
    || actionType.resourceId
    || actionType.resourceType
    || actionType.projectBinding
  ) {
    issues.push(
      `Action type '${actionType.id}' contains an environment-specific project or resource binding.`
    );
  }
  issues.push(...specificUserReferenceIssues(actionType));

  const required = requiredActionDependencies(actionType);
  for (const [kind, ids] of Object.entries(required) as Array<
    [keyof MarketplaceActionTypeDependencies, string[]]
  >) {
    const declared = new Set(packaged.dependencies[kind]);
    const missing = ids.filter((id) => !declared.has(id));
    if (missing.length) {
      issues.push(
        `Action type '${actionType.id}' is missing ${kind} dependencies: ${missing.join(", ")}.`
      );
    }
  }

  const packagedObjectTypes = new Set(
    [
      ...content.ontologyObjects.map((item) => item.definition.id),
      ...(content.pipelinePackages ?? []).flatMap((pipeline) =>
        pipeline.workspace.localOutputs.flatMap((output) =>
          output.ontologyOutput?.objectTypeId ? [output.ontologyOutput.objectTypeId] : []
        )
      )
    ]
  );
  const inputObjectTypes = new Set(
    inputs.flatMap((input) =>
      input.ontologyObjectDependency
        ? [input.ontologyObjectDependency.sourceObjectTypeId]
        : []
    )
  );
  const absentObjectTypes = packaged.dependencies.ontologyObjectTypeIds.filter(
    (id) => !packagedObjectTypes.has(id) && !inputObjectTypes.has(id)
  );
  if (absentObjectTypes.length) {
    issues.push(
      `Action type '${actionType.id}' references Ontology object types that are neither product outputs nor typed inputs: ${
        unique(absentObjectTypes).join(", ")
      }.`
    );
  }
  const packagedWorkshopModules = new Set(content.workshopModules ?? []);
  const absentWorkshopModules = packaged.dependencies.workshopModuleIds.filter(
    (id) => !packagedWorkshopModules.has(id)
  );
  if (absentWorkshopModules.length) {
    issues.push(
      `Action type '${actionType.id}' references Workshop modules that are not product content: ${
        unique(absentWorkshopModules).join(", ")
      }.`
    );
  }
  return unique(issues);
}

export function marketplaceOntologyObjectTypePackageIssues(
  packaged: MarketplaceOntologyObjectTypePackage
): string[] {
  const objectType = packaged.definition;
  const issues: string[] = [];
  if (
    objectType.projectId
    || objectType.resourceId
    || objectType.resourceType
    || objectType.projectBinding
  ) {
    issues.push(
      `Ontology object type '${objectType.id}' contains an environment-specific project or resource binding.`
    );
  }
  if (packaged.datasourceMode === "streaming") {
    issues.push(
      `Ontology object type '${objectType.id}' uses a streaming datasource, which Marketplace does not support.`
    );
  }
  if (packaged.datasourceMode === "none" || (!objectType.dataSources.length && !packaged.datasetInputId?.trim())) {
    issues.push(
      `Ontology object type '${objectType.id}' has no datasource, which Marketplace does not support.`
    );
  }
  if (packaged.datasetInputId && (packaged.datasourceMode !== "batch" || objectType.dataSources.length)) {
    issues.push(`Ontology object type '${objectType.id}' must use an unbound batch datasource for a project Dataset input.`);
  }
  const unsupportedPropertyTypes = unique(objectType.properties.flatMap((property) =>
    property.type === "cipher"
    || property.type === "vector"
    || property.type === "geotemporal_series"
      ? [property.type]
      : []
  ));
  if (unsupportedPropertyTypes.length) {
    issues.push(
      `Ontology object type '${objectType.id}' uses unsupported Marketplace property types: ${
        unsupportedPropertyTypes.join(", ")
      }.`
    );
  }
  return unique(issues);
}

export function requiredActionDependencies(
  actionType: ActionTypeDefinition
): MarketplaceActionTypeDependencies {
  return {
    ontologyObjectTypeIds: unique([
      ...actionType.objectTypes,
      actionType.ontology.primaryObjectType,
      ...actionType.ontology.affectedObjectTypes,
      ...actionType.ontology.effectObjectTypes,
      ...actionType.parameters.flatMap((parameter) => [
        parameter.objectType,
        ...(parameter.allowedObjectTypeIds ?? [])
      ]),
      ...actionType.effects.flatMap((effect) => [
        effect.targetObjectTypeId,
        ...(effect.interface?.implementingObjectTypeIds ?? []),
        ...(effect.function?.provenanceObjectTypeIds ?? [])
      ])
    ]),
    interfaceIds: unique([
      ...actionType.parameters.map((parameter) => parameter.interfaceId),
      ...actionType.effects.map((effect) => effect.interface?.interfaceId)
    ]),
    structTypeIds: unique(
      actionType.parameters.map((parameter) => parameter.structTypeId)
    ),
    functionIds: unique(actionType.effects.flatMap((effect) => [
      effect.function?.functionId,
      effect.webhook?.inputFunctionId,
      effect.notification?.contentFunctionId,
      ...(effect.notification?.recipients.map((recipient) => recipient.functionId) ?? [])
    ])),
    scheduleRids: unique(
      actionType.effects.map((effect) => effect.schedule?.scheduleRid)
    ),
    workshopModuleIds: []
  };
}

function specificUserReferenceIssues(actionType: ActionTypeDefinition): string[] {
  const issues: string[] = [];
  for (const effect of actionType.effects) {
    for (const recipient of effect.notification?.recipients ?? []) {
      if (recipient.source === "static" && recipient.userIds?.length) {
        issues.push(
          `Action type '${actionType.id}' notification '${effect.id}' references specific users; Marketplace packages must use groups.`
        );
      }
    }
  }
  for (const condition of actionSubmissionCriteriaConditions(actionType.submissionCriteria)) {
    if (conditionReferencesSpecificCurrentUser(condition)) {
      issues.push(
        `Action type '${actionType.id}' submission criteria '${condition.id}' references a specific user; Marketplace packages must use groups.`
      );
    }
  }
  return issues;
}

function conditionReferencesSpecificCurrentUser(
  condition: ActionSubmissionConditionDefinition
): boolean {
  const sides = [condition.left, condition.right];
  const currentUserSide = sides.some((side) =>
    side.source === "current_user" && (side.userAttribute ?? "id") === "id"
  );
  const staticSide = sides.some((side) =>
    side.source === "static"
    && side.value !== undefined
    && side.value !== null
    && String(side.value).trim() !== ""
  );
  return currentUserSide && staticSide;
}

function unique(values: Array<string | undefined>): string[] {
  return [...new Set(values.flatMap((value) => {
    const normalized = value?.trim();
    return normalized ? [normalized] : [];
  }))].sort();
}
