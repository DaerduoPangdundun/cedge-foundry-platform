import type {
  MarketplaceDataSourceBinding,
  MarketplaceDataSourceColumnRequirement,
  MarketplaceDataSourceObjectMappingRequirement,
  MarketplaceDataSourceResolution,
  MarketplaceFunctionResolution,
  MarketplaceInstallationPreflightIssue,
  MarketplaceInstallationPreflightResponse,
  MarketplaceResolvedInstallationTarget,
  MarketplaceInstallRequest,
  MarketplaceActionTypePackage,
  MarketplaceOntologyObjectTypePackage,
  MarketplaceOntologyLinkPackage,
  MarketplaceProduct,
  MarketplaceProductInput
} from "#shared/marketplace";
import {
  ontologyPropertyTypeAcceptsSourceType,
  type LocalizedText,
  type OntologyRegistryResponse,
  type OntologySourceMappingDefinition
} from "#shared/ontology";
import {
  marketplaceProductResourceManifest,
  marketplaceProductResourceManifestIssues
} from "../packages/marketplace_resource_manifest.js";

const INSTALLABLE_MAPPING_STATUSES = new Set(["mapped", "ready", "active"]);

export interface MarketplaceInstallationPreflightResult {
  response: MarketplaceInstallationPreflightResponse;
  ontologyObjects: MarketplaceOntologyObjectTypePackage[];
  ontologyLinks: MarketplaceOntologyLinkPackage[];
  actionTypes: MarketplaceActionTypePackage[];
}

export function deriveMarketplaceDataSourceInputs(
  ontologyObjects: MarketplaceOntologyObjectTypePackage[],
  ontology: OntologyRegistryResponse,
  issues: string[]
): MarketplaceProductInput[] {
  const requirements = new Map<string, MarketplaceDataSourceObjectMappingRequirement[]>();
  for (const packaged of ontologyObjects) {
    const objectType = packaged.definition;
    for (const dataSourceId of objectType.dataSources) {
      const candidates = (ontology.sourceMappings ?? []).filter((mapping) =>
        mapping.dataSourceId === dataSourceId
        && mapping.targetObjectTypeId === objectType.id
      );
      if (candidates.length !== 1) {
        issues.push(
          candidates.length
            ? `Ontology object type '${objectType.id}' has multiple source mappings for datasource '${dataSourceId}'.`
            : `Ontology object type '${objectType.id}' has no source mapping for datasource '${dataSourceId}'.`
        );
        continue;
      }
      const mapping = candidates[0]!;
      if (!INSTALLABLE_MAPPING_STATUSES.has(mapping.status)) {
        issues.push(
          `Ontology source mapping '${mapping.id}' is '${mapping.status}', not mapped, ready, or active.`
        );
      }
      const columns = objectType.properties.flatMap((property) => {
        const field = mapping.fields.find((candidate) =>
          candidate.targetPropertyId === property.id
          || (
            Boolean(property.sourceField)
            && candidate.sourceField === property.sourceField
          )
        );
        if (property.sourceField && !field) {
          issues.push(
            `Ontology property '${objectType.id}.${property.id}' source field '${property.sourceField}' is not evidenced by source mapping '${mapping.id}'.`
          );
          return [];
        }
        if (!field) return [];
        return [{
          propertyId: property.id,
          propertyType: property.type,
          sourceField: field.sourceField,
          ...(field.sourceType ? { sourceType: field.sourceType } : {}),
          ...(field.nullable !== undefined ? { nullable: field.nullable } : {})
        } satisfies MarketplaceDataSourceColumnRequirement];
      });
      const objectRequirement = {
        objectTypeId: objectType.id,
        sourceMappingId: mapping.id,
        columns
      };
      requirements.set(dataSourceId, [
        ...(requirements.get(dataSourceId) ?? []),
        objectRequirement
      ]);
    }
  }
  return [...requirements.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([sourceDataSourceId, objectMappings]) => ({
      id: marketplaceDataSourceInputId(sourceDataSourceId),
      label: `Datasource for ${sourceDataSourceId}`,
      type: "data_source" as const,
      required: true,
      description: `Select a ready datasource in the target project and review its column mappings.`,
      dataSourceDependency: {
        sourceDataSourceId,
        objectMappings
      }
    }));
}

export function mergeMarketplaceProductInputs(
  requested: MarketplaceProductInput[],
  derived: MarketplaceProductInput[],
  issues: string[]
): MarketplaceProductInput[] {
  const derivedById = new Map(derived.map((input) => [input.id, input]));
  const requestedById = new Map(requested.map((input) => [input.id, input]));
  for (const input of requested) {
    const inferred = derivedById.get(input.id);
    if (inferred && !sameMarketplaceInferredInputContract(input, inferred)) {
      issues.push(
        `Marketplace input '${input.id}' cannot override its inferred typed dependency contract.`
      );
    }
    if (input.type === "data_source" && !input.dataSourceDependency) {
      issues.push(`Marketplace datasource input '${input.id}' is missing its typed dependency.`);
    }
    if (input.type === "ontology_object" && !input.ontologyObjectDependency) {
      issues.push(`Marketplace Ontology object input '${input.id}' is missing its typed dependency.`);
    }
    if (
      input.type === "marketplace_resource"
      && !input.resourceDependency?.sourceResourceKey?.trim()
    ) {
      issues.push(`Marketplace resource input '${input.id}' is missing its typed dependency.`);
    }
  }
  return [
    ...requested.filter((input) => !derivedById.has(input.id)),
    ...derived.map((input) => {
      const authored = requestedById.get(input.id);
      if (!authored) return input;
      return {
        ...input,
        ...(Object.prototype.hasOwnProperty.call(authored, "defaultValue")
          ? { defaultValue: authored.defaultValue }
          : {}),
        ...(Object.prototype.hasOwnProperty.call(authored, "presetPolicy")
          ? { presetPolicy: authored.presetPolicy }
          : {})
      };
    })
  ];
}

function sameMarketplaceInferredInputContract(
  authored: MarketplaceProductInput,
  inferred: MarketplaceProductInput
): boolean {
  const authoredContract = {
    ...authored,
    defaultValue: undefined,
    presetPolicy: undefined
  };
  const inferredContract = {
    ...inferred,
    defaultValue: undefined,
    presetPolicy: undefined
  };
  return JSON.stringify(authoredContract) === JSON.stringify(inferredContract);
}

export function preflightMarketplaceInstallation(
  product: MarketplaceProduct,
  projectId: string,
  request: MarketplaceInstallRequest,
  ontology: OntologyRegistryResponse | undefined,
  plannedOntologyObjects: MarketplaceOntologyObjectTypePackage[] = [],
  target?: MarketplaceResolvedInstallationTarget
): MarketplaceInstallationPreflightResult {
  const effectiveOntology = ontology
    ? ontologyRegistryWithPlannedObjects(ontology, plannedOntologyObjects, projectId)
    : undefined;
  const issues: MarketplaceInstallationPreflightIssue[] = [];
  const resolutions: MarketplaceDataSourceResolution[] = [];
  const resourceManifest = marketplaceProductResourceManifest(product);
  const resourceIssues = marketplaceProductResourceManifestIssues(resourceManifest);
  for (const resourceIssue of resourceIssues.filter((issue) => issue.severity === "error")) {
    issues.push({
      code: resourceIssue.code === "unsupported_resource"
        ? "unsupported_resource_output"
        : "invalid_resource_manifest",
      message: resourceIssue.message
    });
  }
  const typedInputs = product.inputs.filter((input) => input.dataSourceDependency);
  const typedObjectInputs = product.inputs.filter((input) =>
    input.ontologyObjectDependency
  );
  const dependencySourceIds = new Set(
    typedInputs.map((input) => input.dataSourceDependency!.sourceDataSourceId)
  );
  for (const sourceDataSourceId of packagedDataSourceIds(product)) {
    if (!dependencySourceIds.has(sourceDataSourceId)) {
      issues.push({
        code: "missing_data_source_dependency",
        message: `Packaged datasource '${sourceDataSourceId}' has no typed Marketplace input.`
      });
    }
  }
  if (!effectiveOntology && (packagedDataSourceIds(product).length || typedObjectInputs.length)) {
    issues.push({
      code: "target_registry_unavailable",
      message: `The target Ontology registry for project '${projectId}' is unavailable.`
    });
  }

  const objectTypeBindings = new Map<string, string>();
  for (const input of typedObjectInputs) {
    const dependency = input.ontologyObjectDependency!;
    const targetObjectTypeId = resolveMarketplaceOntologyPresetTarget(
      input,
      request,
      effectiveOntology
    );
    if (!targetObjectTypeId) {
      issues.push({
        code: "missing_ontology_object_binding",
        inputId: input.id,
        objectTypeId: dependency.sourceObjectTypeId,
        message: `Ontology object input '${input.id}' requires an explicit target binding.`
      });
      continue;
    }
    if (!effectiveOntology) continue;
    const target = effectiveOntology.objectTypes.find((objectType) =>
      objectType.id === targetObjectTypeId
    );
    if (!target) {
      issues.push({
        code: "target_ontology_object_not_found",
        inputId: input.id,
        objectTypeId: targetObjectTypeId,
        message: `Target Ontology object type '${targetObjectTypeId}' was not found in the target project.`
      });
      continue;
    }
    const targetProperties = new Map(
      target.properties.map((property) => [property.id, property.type])
    );
    const incompatible = dependency.requiredProperties.filter((property) =>
      targetProperties.get(property.id) !== property.type
    );
    if (incompatible.length) {
      issues.push({
        code: "target_ontology_object_incompatible",
        inputId: input.id,
        objectTypeId: targetObjectTypeId,
        message: `Target Ontology object type '${targetObjectTypeId}' is missing compatible properties: ${
          incompatible.map((property) => `${property.id}:${property.type}`).join(", ")
        }.`
      });
      continue;
    }
    objectTypeBindings.set(dependency.sourceObjectTypeId, targetObjectTypeId);
  }

  for (const input of typedInputs) {
    const dependency = input.dataSourceDependency!;
    const binding = request.dataSourceBindings?.[input.id];
    if (!binding?.dataSourceId.trim()) {
      issues.push({
        code: "missing_data_source_binding",
        inputId: input.id,
        message: `Datasource input '${input.id}' requires an explicit target binding.`
      });
      continue;
    }
    if (!effectiveOntology) continue;
    const resolution = resolveDataSourceBinding(
      input.id,
      dependency.sourceDataSourceId,
      dependency.objectMappings,
      binding,
      effectiveOntology,
      issues
    );
    if (resolution) resolutions.push(resolution);
  }

  const ontologyInstall = marketplaceOntologyInstallPrefixPlan(product, target, effectiveOntology, issues);
  const installedResolutions = rewriteMarketplaceDataSourceResolutionObjectTypes(
    resolutions,
    ontologyInstall.objectTypeIds
  );

  const response: MarketplaceInstallationPreflightResponse = {
    ok: issues.length === 0,
    status: issues.length === 0 ? "ready" : "blocked",
    productId: product.productId,
    projectId,
    transition: {
      operation: request.operation ?? "install",
      ...(request.sourceInstallationId
        ? { sourceInstallationId: request.sourceInstallationId }
        : {}),
      toVersion: product.version
    },
    issues,
    dataSourceOptions: targetDataSourceOptions(typedInputs, effectiveOntology),
    ontologyObjectOptions: targetOntologyObjectOptions(typedObjectInputs, effectiveOntology),
    dataSourceResolutions: installedResolutions,
    resourceManifest,
    resourceIssues
  };
  return {
    response,
    ontologyObjects: issues.length
      ? []
      : rewriteMarketplaceOntologyObjects(product.content.ontologyObjects, installedResolutions, ontologyInstall),
    ontologyLinks: issues.length
      ? []
      : rewriteMarketplaceOntologyLinks(product.content.ontologyLinks ?? [], objectTypeBindings, ontologyInstall),
    actionTypes: issues.length
      ? []
      : rewriteMarketplaceActionTypes(product.content.actionTypes, objectTypeBindings, ontologyInstall)
  };
}

function resolveMarketplaceOntologyPresetTarget(
  input: MarketplaceProductInput,
  request: MarketplaceInstallRequest,
  ontology: OntologyRegistryResponse | undefined
): string {
  const rawValue = request.inputValues?.[input.id]?.trim() ?? "";
  const policy = input.presetPolicy;
  if (!policy) return rawValue;
  const selectedPresetId = request.inputPresetSelections?.[input.id]?.presetId;
  const preset = selectedPresetId
    ? policy.presets.find((candidate) => candidate.id === selectedPresetId)
    : policy.presets.find((candidate) => candidate.value === rawValue);
  const locator = preset?.locator;
  if (!locator) return rawValue;
  if (locator.kind === "resource_id") return locator.value.trim();
  const apiName = locator.value.trim();
  return ontology?.objectTypes.find((objectType) => objectType.apiName === apiName)?.id
    ?? apiName;
}

function rewriteMarketplaceOntologyLinks(
  links: MarketplaceOntologyLinkPackage[],
  objectTypeBindings: Map<string, string>,
  install: MarketplaceOntologyInstallPrefixPlan
): MarketplaceOntologyLinkPackage[] {
  const objectTypeIds = new Map([...objectTypeBindings, ...install.objectTypeIds]);
  return links.map((packaged) => {
    const definition = replaceBoundObjectTypeIds(packaged.definition, objectTypeIds);
    return {
      definition: {
        ...definition,
        id: install.apiNames ? prefixedApiName(install.prefix, definition.id) : definition.id,
        label: prefixedLocalizedText(install.prefix, definition.label),
        ...(definition.fromSide ? { fromSide: prefixedLinkSide(definition.fromSide, install) } : {}),
        ...(definition.toSide ? { toSide: prefixedLinkSide(definition.toSide, install) } : {})
      }
    };
  });
}

function ontologyRegistryWithPlannedObjects(
  ontology: OntologyRegistryResponse,
  plannedOntologyObjects: MarketplaceOntologyObjectTypePackage[],
  projectId: string
): OntologyRegistryResponse {
  if (!plannedOntologyObjects.length) return ontology;
  const existingIds = new Set(ontology.objectTypes.map((objectType) => objectType.id));
  const planned = plannedOntologyObjects
    .map((packaged) => packaged.definition)
    .filter((objectType) => !existingIds.has(objectType.id))
    .map((objectType) => ({
      ...structuredClone(objectType),
      projectId
    }));
  return planned.length
    ? {
        ...ontology,
        objectTypes: [...ontology.objectTypes, ...planned]
      }
    : ontology;
}

function targetOntologyObjectOptions(
  inputs: MarketplaceProductInput[],
  ontology: OntologyRegistryResponse | undefined
): MarketplaceInstallationPreflightResponse["ontologyObjectOptions"] {
  return inputs.map((input) => {
    const dependency = input.ontologyObjectDependency!;
    return {
      inputId: input.id,
      candidates: (ontology?.objectTypes ?? []).map((objectType) => ({
        objectTypeId: objectType.id,
        label: localizedLabel(objectType.label),
        status: ontologyObjectTypeIsCompatible(
          dependency.requiredProperties,
          objectType.properties
        )
          ? "ready" as const
          : "incompatible" as const
      })).sort((left, right) =>
        Number(left.status !== "ready") - Number(right.status !== "ready")
        || left.label.localeCompare(right.label)
        || left.objectTypeId.localeCompare(right.objectTypeId)
      )
    };
  });
}

function ontologyObjectTypeIsCompatible(
  required: Array<{ id: string; type: string }>,
  target: Array<{ id: string; type: string }>
): boolean {
  const targetProperties = new Map(
    target.map((property) => [property.id, property.type])
  );
  return required.every((property) =>
    targetProperties.get(property.id) === property.type
  );
}

function rewriteMarketplaceActionTypes(
  actionTypes: MarketplaceActionTypePackage[],
  objectTypeBindings: Map<string, string>,
  install: MarketplaceOntologyInstallPrefixPlan
): MarketplaceActionTypePackage[] {
  const objectTypeIds = new Map([...objectTypeBindings, ...install.objectTypeIds]);
  return actionTypes.map((packaged) => ({
    definition: {
      ...replaceBoundObjectTypeIds(packaged.definition, objectTypeIds),
      id: install.apiNames ? prefixedApiName(install.prefix, packaged.definition.id) : packaged.definition.id,
      title: prefixedDisplayName(install.prefix, packaged.definition.title)
    },
    dependencies: {
      ...structuredClone(packaged.dependencies),
      ontologyObjectTypeIds: packaged.dependencies.ontologyObjectTypeIds.map((id) =>
        objectTypeIds.get(id) ?? id
      )
    }
  }));
}

/**
 * Rebind Action function effects to the concrete Function identity/version
 * selected for this installation. Function deduplication and stable-version
 * conflict handling may intentionally produce a different installed ID or
 * version than the portable package declared.
 */
export function rewriteMarketplaceActionTypesForFunctions(
  actionTypes: MarketplaceActionTypePackage[],
  functionResolutions: readonly MarketplaceFunctionResolution[]
): MarketplaceActionTypePackage[] {
  const resolutions = new Map(
    functionResolutions.map((resolution) => [resolution.packagedFunctionId, resolution])
  );
  return actionTypes.map((packaged) => {
    const definition = structuredClone(packaged.definition);
    definition.effects = definition.effects.map((effect) => {
      const functionEffect = effect.function
        ? functionConfigurationForResolution(effect.function, resolutions)
        : undefined;
      const webhook = effect.webhook?.inputFunctionId
        ? {
            ...effect.webhook,
            inputFunctionId: resolvedFunctionId(effect.webhook.inputFunctionId, resolutions)
          }
        : effect.webhook;
      const notification = effect.notification
        ? {
            ...effect.notification,
            ...(effect.notification.contentFunctionId
              ? {
                  contentFunctionId: resolvedFunctionId(
                    effect.notification.contentFunctionId,
                    resolutions
                  )
                }
              : {}),
            recipients: effect.notification.recipients.map((recipient) =>
              recipient.functionId
                ? {
                    ...recipient,
                    functionId: resolvedFunctionId(recipient.functionId, resolutions)
                  }
                : recipient
            )
          }
        : effect.notification;
      return {
        ...effect,
        ...(functionEffect ? { function: functionEffect } : {}),
        ...(webhook ? { webhook } : {}),
        ...(notification ? { notification } : {})
      };
    });
    return {
      ...packaged,
      definition,
      dependencies: {
        ...structuredClone(packaged.dependencies),
        functionIds: packaged.dependencies.functionIds.map((functionId) =>
          resolvedFunctionId(functionId, resolutions)
        )
      }
    };
  });
}

function functionConfigurationForResolution(
  configuration: NonNullable<MarketplaceActionTypePackage["definition"]["effects"][number]["function"]>,
  resolutions: Map<string, MarketplaceFunctionResolution>
): NonNullable<MarketplaceActionTypePackage["definition"]["effects"][number]["function"]> {
  const resolution = resolutions.get(configuration.functionId);
  return {
    ...configuration,
    functionId: resolution?.installedFunctionId ?? configuration.functionId,
    version: resolution?.version ?? configuration.version
  };
}

function resolvedFunctionId(
  functionId: string,
  resolutions: Map<string, MarketplaceFunctionResolution>
): string {
  return resolutions.get(functionId)?.installedFunctionId ?? functionId;
}

function replaceBoundObjectTypeIds<T>(
  value: T,
  bindings: Map<string, string>
): T {
  if (typeof value === "string") {
    return (bindings.get(value) ?? value) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => replaceBoundObjectTypeIds(item, bindings)) as T;
  }
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      replaceBoundObjectTypeIds(item, bindings)
    ])
  ) as T;
}

function targetDataSourceOptions(
  inputs: MarketplaceProductInput[],
  ontology: OntologyRegistryResponse | undefined
): MarketplaceInstallationPreflightResponse["dataSourceOptions"] {
  return inputs.map((input) => {
    const requirements = input.dataSourceDependency?.objectMappings ?? [];
    const sourceDataSourceId = input.dataSourceDependency?.sourceDataSourceId;
    const candidates = (ontology?.dataSources ?? []).flatMap((dataSource) => {
      if (!requirements.length && dataSource.id !== sourceDataSourceId) return [];
      const mappings = (ontology?.sourceMappings ?? []).filter((mapping) =>
        mapping.dataSourceId === dataSource.id
        && requirements.some((requirement) =>
          requirement.objectTypeId === mapping.targetObjectTypeId
        )
      );
      const coveredObjectTypes = new Set(
        mappings.map((mapping) => mapping.targetObjectTypeId)
      );
      if (!requirements.every((requirement) =>
        coveredObjectTypes.has(requirement.objectTypeId)
      )) {
        return [];
      }
      return [{
        dataSourceId: dataSource.id,
        label: localizedLabel(dataSource.label),
        status: dataSource.status,
        sourceMappingIds: mappings.map((mapping) => mapping.id).sort()
      }];
    });
    return {
      inputId: input.id,
      candidates: candidates.sort((left, right) =>
        left.label.localeCompare(right.label)
        || left.dataSourceId.localeCompare(right.dataSourceId)
      )
    };
  });
}

function resolveDataSourceBinding(
  inputId: string,
  sourceDataSourceId: string,
  requirements: MarketplaceDataSourceObjectMappingRequirement[],
  binding: MarketplaceDataSourceBinding,
  ontology: OntologyRegistryResponse,
  issues: MarketplaceInstallationPreflightIssue[]
): MarketplaceDataSourceResolution | undefined {
  const targetDataSourceId = binding.dataSourceId.trim();
  const targetDataSource = ontology.dataSources.find((source) => source.id === targetDataSourceId);
  if (!targetDataSource) {
    issues.push({
      code: "target_data_source_not_found",
      inputId,
      message: `Target datasource '${targetDataSourceId}' was not found in the target project.`
    });
    return undefined;
  }
  if (targetDataSource.status !== "ready") {
    issues.push({
      code: "target_data_source_not_ready",
      inputId,
      message: `Target datasource '${targetDataSourceId}' is '${targetDataSource.status}', not ready.`
    });
    return undefined;
  }
  if (!requirements.length && targetDataSourceId !== sourceDataSourceId) {
    issues.push({
      code: "target_data_source_incompatible",
      inputId,
      message: `Datasource input '${inputId}' has no portable object mapping and must retain datasource identity '${sourceDataSourceId}'.`
    });
    return undefined;
  }

  const objectMappings = requirements.flatMap((requirement) => {
    const mapping = selectTargetMapping(
      inputId,
      requirement,
      binding,
      targetDataSourceId,
      ontology,
      issues
    );
    if (!mapping) return [];
    const columns = requirement.columns.flatMap((column) => {
      const targetSourceField = (
        binding.columnMappings?.[column.sourceField]
        ?? column.sourceField
      ).trim();
      const targetField = mapping.fields.find((field) => field.sourceField === targetSourceField);
      if (!targetField) {
        issues.push({
          code: "target_column_not_found",
          inputId,
          objectTypeId: requirement.objectTypeId,
          propertyId: column.propertyId,
          sourceField: targetSourceField,
          message: `Target mapping '${mapping.id}' has no column '${targetSourceField}' for '${requirement.objectTypeId}.${column.propertyId}'.`
        });
        return [];
      }
      if (!targetField.sourceType?.trim()) {
        issues.push({
          code: "target_column_type_unknown",
          inputId,
          objectTypeId: requirement.objectTypeId,
          propertyId: column.propertyId,
          sourceField: targetSourceField,
          message: `Target column '${targetSourceField}' has no physical type evidence.`
        });
        return [];
      }
      if (!ontologyPropertyTypeAcceptsSourceType(column.propertyType, targetField.sourceType)) {
        issues.push({
          code: "target_column_type_conflict",
          inputId,
          objectTypeId: requirement.objectTypeId,
          propertyId: column.propertyId,
          sourceField: targetSourceField,
          message: `Target column '${targetSourceField}' type '${targetField.sourceType}' is incompatible with Ontology property type '${column.propertyType}'.`
        });
        return [];
      }
      return [{
        propertyId: column.propertyId,
        propertyType: column.propertyType,
        packagedSourceField: column.sourceField,
        targetSourceField,
        targetSourceType: targetField.sourceType
      }];
    });
    if (columns.length !== requirement.columns.length) return [];
    return [{
      objectTypeId: requirement.objectTypeId,
      sourceMappingId: mapping.id,
      columns
    }];
  });
  if (objectMappings.length !== requirements.length) return undefined;
  return {
    inputId,
    sourceDataSourceId,
    targetDataSourceId,
    objectMappings
  };
}

function selectTargetMapping(
  inputId: string,
  requirement: MarketplaceDataSourceObjectMappingRequirement,
  binding: MarketplaceDataSourceBinding,
  targetDataSourceId: string,
  ontology: OntologyRegistryResponse,
  issues: MarketplaceInstallationPreflightIssue[]
): OntologySourceMappingDefinition | undefined {
  const candidates = (ontology.sourceMappings ?? []).filter((mapping) =>
    mapping.dataSourceId === targetDataSourceId
    && mapping.targetObjectTypeId === requirement.objectTypeId
    && (!binding.sourceMappingId || mapping.id === binding.sourceMappingId)
  );
  if (!candidates.length) {
    issues.push({
      code: "target_source_mapping_not_found",
      inputId,
      objectTypeId: requirement.objectTypeId,
      message: `No target source mapping for datasource '${targetDataSourceId}' and object type '${requirement.objectTypeId}' was found.`
    });
    return undefined;
  }
  if (candidates.length > 1) {
    issues.push({
      code: "target_source_mapping_ambiguous",
      inputId,
      objectTypeId: requirement.objectTypeId,
      message: `Multiple target source mappings match '${requirement.objectTypeId}'; select sourceMappingId explicitly.`
    });
    return undefined;
  }
  const mapping = candidates[0]!;
  if (!INSTALLABLE_MAPPING_STATUSES.has(mapping.status)) {
    issues.push({
      code: "target_source_mapping_not_ready",
      inputId,
      objectTypeId: requirement.objectTypeId,
      message: `Target source mapping '${mapping.id}' is '${mapping.status}', not mapped, ready, or active.`
    });
    return undefined;
  }
  return mapping;
}

function rewriteMarketplaceOntologyObjects(
  packages: MarketplaceOntologyObjectTypePackage[],
  resolutions: MarketplaceDataSourceResolution[],
  install: MarketplaceOntologyInstallPrefixPlan
): MarketplaceOntologyObjectTypePackage[] {
  const dataSourceIds = new Map(
    resolutions.map((resolution) => [
      resolution.sourceDataSourceId,
      resolution.targetDataSourceId
    ])
  );
  const propertyFields = new Map<string, string>();
  for (const resolution of resolutions) {
    for (const objectMapping of resolution.objectMappings) {
      for (const column of objectMapping.columns) {
        propertyFields.set(
          `${objectMapping.objectTypeId}\u0000${column.propertyId}`,
          column.targetSourceField
        );
      }
    }
  }
  return packages.map((packaged) => {
    const definition = structuredClone(packaged.definition);
    const sourceObjectTypeId = definition.id;
    definition.dataSources = definition.dataSources.map((id) => dataSourceIds.get(id) ?? id);
    definition.properties = definition.properties.map((property) => {
      const sourceField = propertyFields.get(`${install.objectTypeIds.get(sourceObjectTypeId) ?? sourceObjectTypeId}\u0000${property.id}`);
      return sourceField ? { ...property, sourceField } : property;
    });
    definition.id = install.objectTypeIds.get(sourceObjectTypeId) ?? sourceObjectTypeId;
    definition.apiName = install.apiNames
      ? prefixedApiName(install.prefix, packaged.definition.apiName ?? sourceObjectTypeId)
      : packaged.definition.apiName;
    definition.label = prefixedLocalizedText(install.prefix, definition.label);
    if (definition.pluralName) {
      definition.pluralName = prefixedLocalizedText(install.prefix, definition.pluralName);
    }
    if (definition.sourceBlueprint) {
      definition.sourceBlueprint = portableSourceBlueprint(definition.sourceBlueprint);
    }
    return { ...packaged, definition };
  });
}

interface MarketplaceOntologyInstallPrefixPlan {
  prefix: string;
  apiNames: boolean;
  objectTypeIds: Map<string, string>;
}

function marketplaceOntologyInstallPrefixPlan(
  product: MarketplaceProduct,
  target: MarketplaceResolvedInstallationTarget | undefined,
  ontology: OntologyRegistryResponse | undefined,
  issues: MarketplaceInstallationPreflightIssue[]
): MarketplaceOntologyInstallPrefixPlan {
  const prefix = target?.ontologyInstallPrefix?.trim() ?? "";
  const apiNames = Boolean(prefix && target?.ontologyInstallPrefixMode === "display_and_api_name");
  const objectTypeIds = new Map<string, string>();
  if (apiNames) {
    for (const packaged of product.content.ontologyObjects) {
      objectTypeIds.set(packaged.definition.id, prefixedApiName(prefix, packaged.definition.apiName ?? packaged.definition.id));
    }
  }
  const installedIds = [...objectTypeIds.values()];
  if (new Set(installedIds).size !== installedIds.length) {
    issues.push({
      code: "ontology_install_prefix_conflict",
      message: "Ontology install prefix produces duplicate Object type API names."
    });
  }
  const existingNames = new Set((ontology?.objectTypes ?? []).flatMap((objectType) => [
    objectType.id,
    ...(objectType.apiName ? [objectType.apiName] : [])
  ]));
  const conflicts = (apiNames
    ? installedIds
    : product.content.ontologyObjects.map((packaged) => packaged.definition.id)
  ).filter((id) => existingNames.has(id));
  if (conflicts.length) {
    issues.push({
      code: "ontology_install_prefix_conflict",
      message: `Installed Ontology Object type API names conflict with the target Ontology: ${[...new Set(conflicts)].join(", ")}.`
    });
  }
  return { prefix, apiNames, objectTypeIds };
}

function rewriteMarketplaceDataSourceResolutionObjectTypes(
  resolutions: MarketplaceDataSourceResolution[],
  objectTypeIds: Map<string, string>
): MarketplaceDataSourceResolution[] {
  return resolutions.map((resolution) => ({
    ...resolution,
    objectMappings: resolution.objectMappings.map((mapping) => ({
      ...mapping,
      objectTypeId: objectTypeIds.get(mapping.objectTypeId) ?? mapping.objectTypeId
    }))
  }));
}

function prefixedLinkSide<T extends { displayName: LocalizedText; pluralDisplayName?: LocalizedText; apiName: string }>(
  side: T,
  install: MarketplaceOntologyInstallPrefixPlan
): T {
  return {
    ...side,
    displayName: prefixedLocalizedText(install.prefix, side.displayName),
    ...(side.pluralDisplayName ? {
      pluralDisplayName: prefixedLocalizedText(install.prefix, side.pluralDisplayName)
    } : {}),
    apiName: install.apiNames ? prefixedApiName(install.prefix, side.apiName) : side.apiName
  };
}

function prefixedLocalizedText(prefix: string, value: LocalizedText): LocalizedText {
  if (!prefix) return value;
  if (typeof value === "string") return prefixedDisplayName(prefix, value);
  return {
    default: prefixedDisplayName(prefix, value.default),
    ...(value.translations ? {
      translations: Object.fromEntries(Object.entries(value.translations).map(([locale, text]) => [
        locale,
        prefixedDisplayName(prefix, text)
      ]))
    } : {})
  };
}

function prefixedDisplayName(prefix: string, value: string): string {
  return prefix ? `${prefix} ${value}` : value;
}

function prefixedApiName(prefix: string, value: string): string {
  if (!prefix) return value;
  return `${prefix}${value.charAt(0).toUpperCase()}${value.slice(1)}`;
}

function portableSourceBlueprint(
  sourceBlueprint: Record<string, unknown>
): Record<string, unknown> {
  const portable = structuredClone(sourceBlueprint);
  delete portable.projectId;
  delete portable.resourceId;
  delete portable.resourceType;
  delete portable.projectBinding;
  return portable;
}

function packagedDataSourceIds(product: MarketplaceProduct): string[] {
  return [...new Set(
    product.content.ontologyObjects.flatMap((packaged) => packaged.definition.dataSources)
  )].sort();
}

function marketplaceDataSourceInputId(sourceDataSourceId: string): string {
  return `data-source:${sourceDataSourceId}`;
}

function localizedLabel(value: string | { default: string }): string {
  return typeof value === "string" ? value : value.default;
}
