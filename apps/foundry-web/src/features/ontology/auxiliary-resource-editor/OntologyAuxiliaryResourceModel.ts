import type {
  LinkType,
  OntologyCodeRepository,
  OntologyGroup,
  OntologyInterface,
  OntologyRegistryResponse,
  ProjectResourceBinding,
  SharedProperty,
  ValueType
} from "../../../shared/types";
import type {
  OntologyAuxiliaryResourceDraft,
  OntologyAuxiliaryResourceEditorKind
} from "../../../shared/ontology-auxiliary-resource-model";
import {
  normalizedOntologyPhysicalType,
  ontologyStructFieldTypes,
  type OntologyStructFieldDefinition
} from "#shared/ontology";
import {
  ontologyLinkEditorLabel,
  ontologyLinkEndpointCandidateMatchesProject
} from "./OntologyLinkEditorModel";
import { valueTypeConstraintFingerprint, versionGreaterThan } from "./ValueTypePolicySemantics";
import { pluralizeObjectName } from "../../../shared/ontology-model";

export {
  ontologyLinkBackingPropertyOptions,
  ontologyLinkForeignKeyPropertyOptions,
  ontologyLinkObjectTypeOptions,
  ontologyLinkPropertyOptions,
  type OntologyLinkEditorOption
} from "./OntologyLinkEditorModel";

type OntologyAuxiliaryResource = LinkType | SharedProperty | OntologyGroup | OntologyInterface | ValueType | OntologyCodeRepository;

export function ontologyAuxiliaryResourceProjectBinding(
  fallback: ProjectResourceBinding | undefined,
  resource: OntologyAuxiliaryResource | null | undefined
): ProjectResourceBinding | undefined {
  if (!fallback) return undefined;
  const resourceBinding = resource?.projectBinding;
  const resourceProjectId = resource?.projectId ?? resourceBinding?.projectId;
  if (resourceProjectId && resourceProjectId !== fallback.projectId) return fallback;
  return {
    ...fallback,
    ...(resourceBinding ?? {}),
    projectId: fallback.projectId,
    ...(resource?.resourceId ? { resourceId: resource.resourceId } : {}),
    ...(resource?.resourceType ? { resourceType: resource.resourceType } : {}),
    ...(resource?.resourceName ? { resourceName: resource.resourceName } : {})
  };
}

export type OntologyAuxiliaryResourceForm = {
  kind: OntologyAuxiliaryResourceEditorKind;
  id: string;
  apiName: string;
  rid: string;
  developmentStatus: "active" | "experimental" | "deprecated" | "example";
  label: string;
  description: string;
  aliases: string;
  propertyType: string;
  displayVisibility: "prominent" | "normal" | "hidden";
  required: boolean;
  renderHints: string;
  objectTypeIds: string;
  propertyIds: string;
  valueTypeId: string;
  structFields?: OntologyStructFieldDefinition[];
  requiredCount: string;
  metadataFields: string;
  fromObjectTypeId: string;
  toObjectTypeId: string;
  fromSideDisplayName: string;
  fromSidePluralDisplayName: string;
  fromSideApiName: string;
  fromSideVisibility: "prominent" | "normal" | "hidden";
  toSideDisplayName: string;
  toSidePluralDisplayName: string;
  toSideApiName: string;
  toSideVisibility: "prominent" | "normal" | "hidden";
  typeClasses: string;
  joinMethod: "registry_native" | "foreign_key" | "property" | "dataset" | "object_type";
  preservedLink: LinkType | null;
  sourceProperty: string;
  targetProperty: string;
  datasetJoinMode: "existing" | "generated";
  datasetJoinFromColumn: string;
  datasetJoinToColumn: string;
  datasetJoinFromProperty: string;
  datasetJoinToProperty: string;
  backingObjectTypeId: string;
  backingObjectFromProperty: string;
  backingObjectToProperty: string;
  cardinality: "one_to_one" | "one_to_many" | "many_to_one" | "many_to_many";
  dataSourceIds: string;
  resolverToolIds: string;
  implemented: boolean;
  repositoryId: string;
  branch: string;
  source: "foundry_config" | "code_repository" | "generated";
  filePaths: string;
  linkTypeIds: string;
  interfaceIds: string;
  searchable: boolean;
  filterable: boolean;
  implementedBy: string;
  extendsInterfaceIds: string;
  actionTypeIds: string;
  requiredPropertyIds: string;
  linkTypeConstraints: string;
  visibility: "public" | "project" | "private";
  status: "ready" | "partial" | "blocked" | "planned";
  spaceId: string;
  version: string;
  constraints: string;
  enumValues: string;
  rangeMin: string;
  rangeMax: string;
  regexPattern: string;
  ridConstraintEnabled?: boolean;
  uuidConstraintEnabled?: boolean;
  arrayUniqueConstraintEnabled?: boolean;
  nestedValueTypeId?: string;
  /** One governed struct field per line in `fieldId=valueTypeId` form. */
  structFieldValueTypes?: string;
  /** Serialized constraints for kinds that are not yet first-class wizard fields. */
  preservedConstraintDefinitions?: string;
  previewValue: string;
  usedByProperties: string;
};

export type ValueTypeVersionPolicyStatus =
  | "new"
  | "metadata_only"
  | "new_version_ready"
  | "version_required"
  | "base_type_blocked";

export type ValueTypeVersionPolicy = {
  baseTypeChanged: boolean;
  constraintChanged: boolean;
  consumerCount: number;
  nextVersion: string;
  previousVersion: string;
  status: ValueTypeVersionPolicyStatus;
  versionIncreased: boolean;
};

export type ValueTypePreviewIssue =
  | "enum"
  | "range"
  | "regex"
  | "number"
  | "boolean"
  | "date"
  | "array"
  | "arrayUnique"
  | "struct";

export type ValueTypePreviewValidation = {
  valid: boolean;
  issues: ValueTypePreviewIssue[];
};

export function valueTypePreviewValidation(form: OntologyAuxiliaryResourceForm): ValueTypePreviewValidation {
  const raw = textValue(form.previewValue);
  if (!raw) return { valid: true, issues: [] };
  const issues: ValueTypePreviewIssue[] = [];
  const enumValues = csv(form.enumValues);
  if (enumValues.length && !enumValues.includes(raw)) issues.push("enum");

  const numericType = ["byte", "decimal", "double", "float", "integer", "long", "number", "short"].includes(form.propertyType);
  if (numericType) {
    const numeric = Number(raw);
    if (!Number.isFinite(numeric) || (["byte", "integer", "long", "short"].includes(form.propertyType) && !Number.isInteger(numeric))) {
      issues.push("number");
    } else {
      const minimum = form.rangeMin.trim() ? Number(form.rangeMin) : undefined;
      const maximum = form.rangeMax.trim() ? Number(form.rangeMax) : undefined;
      if ((minimum !== undefined && Number.isFinite(minimum) && numeric < minimum)
        || (maximum !== undefined && Number.isFinite(maximum) && numeric > maximum)) {
        issues.push("range");
      }
    }
  }
  if (form.propertyType === "boolean" && raw !== "true" && raw !== "false") issues.push("boolean");
  if (["date", "datetime", "timestamp"].includes(form.propertyType) && !Number.isFinite(Date.parse(raw))) issues.push("date");
  const pattern = textValue(form.regexPattern);
  if (pattern) {
    try {
      if (!new RegExp(pattern).test(raw)) issues.push("regex");
    } catch {
      // Invalid patterns are reported by publish validation; don't make preview parsing throw.
    }
  }

  if (form.propertyType === "array") {
    const values = previewArrayValues(raw);
    if (!values) {
      issues.push("array");
    } else if (form.arrayUniqueConstraintEnabled && new Set(values.map((value) => JSON.stringify(value))).size !== values.length) {
      issues.push("arrayUnique");
    }
  }
  if (form.propertyType === "struct") {
    const fields = structFieldValueTypesFromText(form.structFieldValueTypes);
    try {
      const value: unknown = JSON.parse(raw);
      if (!value || typeof value !== "object" || Array.isArray(value)
        || Object.keys(fields).some((fieldId) => !(fieldId in (value as Record<string, unknown>)))) {
        issues.push("struct");
      }
    } catch {
      issues.push("struct");
    }
  }
  return { valid: issues.length === 0, issues: [...new Set(issues)] };
}

export function ontologyAuxiliaryResourceDeleteDraftFromResource({
  kind,
  projectBinding,
  resource
}: {
  kind: OntologyAuxiliaryResourceEditorKind;
  projectBinding?: ProjectResourceBinding;
  resource: OntologyAuxiliaryResource;
}): OntologyAuxiliaryResourceDraft {
  const id = normalizeId(resource.id) || defaultDeleteResourceId(kind);
  const label = textValue(resource.label) || id;
  const payloadScope = projectBinding
    ? { projectBinding, projectId: projectBinding.projectId }
    : {};
  const tombstone = {
    id,
    label,
    description: textValue(resource.description) || label,
    operation: "delete",
    deleted: true,
    ...(kind === "valueType"
      ? (textValue(isValueType(resource) ? resource.spaceId : "")
          ? { spaceId: textValue(isValueType(resource) ? resource.spaceId : "") }
          : {})
      : payloadScope)
  };
  return {
    kind,
    id,
    title: `Delete ${label}`,
    payload: {
      ...payloadScope,
      [ontologyAuxiliaryResourcePayloadKey(kind)]: [tombstone]
    }
  };
}

export function createOntologyAuxiliaryResourceForm({
  initialObjectTypeId,
  kind,
  registry,
  resource,
  spaceId
}: {
  initialObjectTypeId?: string;
  kind: OntologyAuxiliaryResourceEditorKind;
  registry: OntologyRegistryResponse;
  resource?: OntologyAuxiliaryResource | null;
  spaceId?: string;
}): OntologyAuxiliaryResourceForm {
  if (kind === "sharedProperty") {
    const sharedProperty = resource && isSharedProperty(resource) ? resource : null;
    const label = textValue(sharedProperty?.label) || "";
    const apiName = sharedProperty?.apiName || ontologyApiNameFromLabel(label);
    return {
      ...baseForm(kind, sharedProperty),
      id: sharedProperty?.id || "",
      apiName,
      label,
      propertyType: String(sharedProperty?.type ?? "string"),
      objectTypeIds: listText(sharedProperty?.objectTypeIds ?? []),
      propertyIds: listText(sharedProperty?.propertyIds ?? []),
      valueTypeId: sharedProperty?.valueTypeId ?? "",
      structFields: sharedProperty?.structFields?.map((field) => ({ ...field })) ?? [],
      requiredCount: String(sharedProperty?.requiredCount ?? 0),
      metadataFields: listText(sharedProperty?.metadataFields ?? []),
      aliases: listText(sharedProperty?.aliases ?? []),
      displayVisibility: sharedProperty?.displayVisibility ?? "normal",
      required: sharedProperty?.required ?? false,
      renderHints: listText(sharedProperty?.renderHints ?? []),
      ...emptyLinkFields(),
      typeClasses: listText(sharedProperty?.typeClasses ?? []),
      ...emptyCodeRepositoryFields(),
      ...emptyGroupAndInterfaceFields(),
      version: "",
      constraints: "",
      enumValues: "",
      rangeMin: "",
      rangeMax: "",
      regexPattern: "",
      previewValue: "",
      usedByProperties: ""
    };
  }

  if (kind === "linkType") {
    const linkType = resource && isLinkType(resource) ? resource : null;
    const objectTypes = registry.objectTypes ?? [];
    const contextualObject = initialObjectTypeId
      ? objectTypes.find((objectType) => objectType.id === initialObjectTypeId)
      : undefined;
    const fromObjectTypeId = linkType?.from ?? contextualObject?.id ?? "";
    const toObjectTypeId = linkType?.to ?? "";
    const label = textValue(linkType?.label) || "";
    const apiName = linkType
      ? ontologyApiNameFromLabel(label) || apiNameFromId(linkType.id)
      : "";
    const fromObject = objectTypes.find((objectType) => objectType.id === fromObjectTypeId);
    const toObject = objectTypes.find((objectType) => objectType.id === toObjectTypeId);
    const fromDisplayName = textValue(linkType?.fromSide?.displayName)
      || ontologyLinkEditorLabel(fromObject?.label, fromObject?.name, fromObjectTypeId);
    const toDisplayName = textValue(linkType?.toSide?.displayName)
      || ontologyLinkEditorLabel(toObject?.label, toObject?.name, toObjectTypeId);
    return {
      ...baseForm(kind, linkType ? {
        description: linkType.description,
        developmentStatus: linkType.developmentStatus,
        rid: linkType.rid,
        status: linkResourceStatus(linkType)
      } : null),
      id: linkType?.id || "",
      apiName,
      label,
      propertyType: "",
      objectTypeIds: "",
      propertyIds: "",
      valueTypeId: "",
      requiredCount: "0",
      metadataFields: "",
      fromObjectTypeId,
      toObjectTypeId,
      fromSideDisplayName: fromDisplayName,
      fromSidePluralDisplayName: linkType
        ? textValue(linkType.fromSide?.pluralDisplayName)
        : textValue(fromObject?.pluralName) || pluralizeObjectName(fromDisplayName),
      fromSideApiName: linkType?.fromSide?.apiName || ontologyApiNameFromLabel(fromDisplayName),
      fromSideVisibility: linkType?.fromSide?.visibility ?? "normal",
      toSideDisplayName: toDisplayName,
      toSidePluralDisplayName: linkType
        ? textValue(linkType.toSide?.pluralDisplayName)
        : textValue(toObject?.pluralName) || pluralizeObjectName(toDisplayName),
      toSideApiName: linkType?.toSide?.apiName || ontologyApiNameFromLabel(toDisplayName),
      toSideVisibility: linkType?.toSide?.visibility ?? "normal",
      typeClasses: listText(linkType?.typeClasses ?? []),
      joinMethod: ontologyLinkEditorJoinMethod(linkType),
      preservedLink: linkType,
      sourceProperty: linkType?.sourceProperty ?? "",
      targetProperty: linkType?.targetProperty ?? "",
      datasetJoinMode: linkType?.datasetJoin?.generatedResource ? "generated" : "existing",
      datasetJoinFromColumn: linkType?.datasetJoin?.fromColumn ?? "",
      datasetJoinToColumn: linkType?.datasetJoin?.toColumn ?? "",
      datasetJoinFromProperty: linkType?.datasetJoin?.fromProperty ?? fromObject?.primaryKey ?? "",
      datasetJoinToProperty: linkType?.datasetJoin?.toProperty ?? toObject?.primaryKey ?? "",
      backingObjectTypeId: linkType?.backingObject?.objectTypeId ?? "",
      backingObjectFromProperty: linkType?.backingObject?.fromProperty ?? "",
      backingObjectToProperty: linkType?.backingObject?.toProperty ?? "",
      cardinality: linkType?.cardinality ?? "many_to_one",
      dataSourceIds: listText(linkType?.dataSources ?? []),
      resolverToolIds: listText(linkType?.resolverTools ?? []),
      implemented: linkType?.implemented ?? false,
      ...emptyCodeRepositoryFields(),
      ...emptyGroupAndInterfaceFields(),
      version: "",
      constraints: "",
      enumValues: "",
      rangeMin: "",
      rangeMax: "",
      regexPattern: "",
      previewValue: "",
      usedByProperties: ""
    };
  }

  if (kind === "group") {
    const group = resource && isGroup(resource) ? resource : null;
    const label = textValue(group?.label) || "";
    const apiName = group?.apiName || ontologyApiNameFromLabel(label);
    return {
      ...baseForm(kind, group),
      id: group?.id || "",
      apiName,
      label,
      propertyType: "",
      objectTypeIds: listText(group?.objectTypeIds ?? []),
      propertyIds: "",
      valueTypeId: "",
      requiredCount: "0",
      metadataFields: "",
      ...emptyLinkFields(),
      ...emptyCodeRepositoryFields(),
      searchable: group?.searchable ?? true,
      filterable: group?.filterable ?? true,
      ...emptyInterfaceFields(),
      version: "",
      constraints: "",
      enumValues: "",
      rangeMin: "",
      rangeMax: "",
      regexPattern: "",
      previewValue: "",
      usedByProperties: ""
    };
  }

  if (kind === "interface") {
    const item = resource && isInterface(resource) ? resource : null;
    const label = textValue(item?.label) || "";
    const apiName = item?.apiName || ontologyApiNameFromLabel(label);
    return {
      ...baseForm(kind, item),
      id: item?.id || "",
      apiName,
      label,
      propertyType: "",
      objectTypeIds: "",
      propertyIds: listText(item?.propertyIds ?? []),
      valueTypeId: "",
      requiredCount: "0",
      metadataFields: "",
      ...emptyLinkFields(),
      ...emptyCodeRepositoryFields(),
      searchable: false,
      filterable: false,
      implementedBy: listText(item?.implementedBy ?? []),
      extendsInterfaceIds: listText(item?.extendsInterfaceIds ?? []),
      actionTypeIds: listText(item?.actionTypeIds ?? []),
      requiredPropertyIds: listText((item?.propertyRequirements ?? [])
        .filter((requirement) => requirement.required)
        .map((requirement) => requirement.propertyId)),
      linkTypeConstraints: listText((item?.linkTypeConstraints ?? []).map(formatInterfaceLinkConstraint)),
      version: "",
      constraints: "",
      enumValues: "",
      rangeMin: "",
      rangeMax: "",
      regexPattern: "",
      previewValue: "",
      usedByProperties: ""
    };
  }

  if (kind === "ontologyCode") {
    const repository = resource && isOntologyCodeRepository(resource) ? resource : null;
    const label = textValue(repository?.label) || "";
    const apiName = repository?.apiName || ontologyApiNameFromLabel(label);
    return {
      ...baseForm(kind, repository),
      id: repository?.id || "",
      apiName,
      label,
      propertyType: "",
      objectTypeIds: listText(repository?.ontologyImports?.objectTypeIds ?? []),
      propertyIds: "",
      valueTypeId: "",
      requiredCount: "0",
      metadataFields: "",
      ...emptyLinkFields(),
      repositoryId: repository?.repositoryId ?? "",
      branch: repository?.branch ?? "main",
      source: repository?.source ?? "code_repository",
      filePaths: listText(repository?.filePaths ?? []),
      linkTypeIds: listText(repository?.ontologyImports?.linkTypeIds ?? []),
      interfaceIds: listText(repository?.ontologyImports?.interfaceIds ?? []),
      ...emptyGroupAndInterfaceFields(),
      version: "",
      constraints: "",
      enumValues: "",
      rangeMin: "",
      rangeMax: "",
      regexPattern: "",
      previewValue: "",
      usedByProperties: ""
    };
  }

  const valueType = resource && isValueType(resource) ? resource : null;
  const label = textValue(valueType?.label) || "";
  const apiName = valueType?.apiName || ontologyApiNameFromLabel(label);
  return {
    ...baseForm(kind, valueType, spaceId),
    id: valueType?.id || "",
    apiName,
    label,
    propertyType: String(valueType?.baseType ?? "string"),
    objectTypeIds: "",
    propertyIds: "",
    valueTypeId: "",
    requiredCount: "0",
    metadataFields: "",
    ...emptyLinkFields(),
    ...emptyCodeRepositoryFields(),
    ...emptyGroupAndInterfaceFields(),
    version: valueType?.version ?? "1.0.0",
    constraints: listText(valueType?.constraints ?? []),
    enumValues: enumValuesFromValueType(valueType),
    rangeMin: rangeBoundaryFromValueType(valueType, "min"),
    rangeMax: rangeBoundaryFromValueType(valueType, "max"),
    regexPattern: regexPatternFromValueType(valueType),
    ridConstraintEnabled: hasValueTypeConstraint(valueType, "rid"),
    uuidConstraintEnabled: hasValueTypeConstraint(valueType, "uuid"),
    arrayUniqueConstraintEnabled: hasValueTypeConstraint(valueType, "array_unique"),
    nestedValueTypeId: nestedValueTypeIdFromValueType(valueType),
    structFieldValueTypes: structFieldValueTypesFromValueType(valueType),
    preservedConstraintDefinitions: JSON.stringify(
      (valueType?.constraintDefinitions ?? []).filter((constraint) => ![
        "enum",
        "range",
        "regex",
        "rid",
        "uuid",
        "array_unique",
        "array_nested",
        "struct_fields"
      ].includes(constraint.kind))
    ),
    previewValue: valueType?.previewValue === undefined ? "" : String(valueType.previewValue),
    usedByProperties: listText(valueType?.usedByProperties ?? [])
  };
}

export function ontologyAuxiliaryResourceDraftFromForm(
  form: OntologyAuxiliaryResourceForm,
  projectBinding?: ProjectResourceBinding
): OntologyAuxiliaryResourceDraft {
  const id = normalizeId(form.id) || defaultResourceId(form);
  const apiName = normalizeApiName(form.apiName) || apiNameFromId(id);
  const title = textValue(form.label) || id;
  const base = {
    id,
    apiName,
    ...(textValue(form.rid) ? { rid: textValue(form.rid) } : {}),
    label: title,
    description: textValue(form.description) || title,
    visibility: form.visibility,
    status: form.status,
    ...(projectBinding ? { projectBinding, projectId: projectBinding.projectId } : {})
  };
  const payloadScope = projectBinding
    ? { projectBinding, projectId: projectBinding.projectId }
    : {};

  if (form.kind === "sharedProperty") {
    const sharedProperty = {
      ...base,
      ...(csv(form.aliases).length ? { aliases: csv(form.aliases) } : {}),
      type: form.propertyType || "string",
      objectTypeIds: csv(form.objectTypeIds),
      propertyIds: csv(form.propertyIds),
      ...(textValue(form.valueTypeId) ? { valueTypeId: textValue(form.valueTypeId) } : {}),
      ...(form.propertyType === "struct" && form.structFields?.length
        ? { structFields: form.structFields.map((field) => ({ ...field })) }
        : {}),
      required: form.required,
      requiredCount: positiveInteger(form.requiredCount),
      metadataFields: csv(form.metadataFields),
      displayVisibility: form.displayVisibility,
      ...(csv(form.renderHints).length ? { renderHints: csv(form.renderHints) } : {}),
      ...(csv(form.typeClasses).length ? { typeClasses: csv(form.typeClasses) } : {})
    };
    return {
      kind: form.kind,
      id,
      title,
      payload: { ...payloadScope, sharedProperties: [sharedProperty] }
    };
  }

  if (form.kind === "linkType") {
    const preservedLink = form.joinMethod === "registry_native"
      ? form.preservedLink ?? undefined
      : undefined;
    const generatedJoinResource = form.joinMethod === "dataset" && form.datasetJoinMode === "generated"
      ? ontologyLinkGeneratedJoinResource(form, projectBinding, id, title)
      : undefined;
    const linkDataSources = generatedJoinResource
      ? [generatedJoinResource.dataSourceId]
      : csv(form.dataSourceIds);
    return {
      kind: form.kind,
      id,
      title,
      payload: {
        ...payloadScope,
        links: [{
          ...(preservedLink ?? {}),
          ...base,
          developmentStatus: form.developmentStatus,
          from: textValue(form.fromObjectTypeId),
          to: textValue(form.toObjectTypeId),
          fromSide: {
            objectTypeId: textValue(form.fromObjectTypeId),
            displayName: textValue(form.fromSideDisplayName) || textValue(form.fromObjectTypeId),
            ...(textValue(form.fromSidePluralDisplayName)
              ? { pluralDisplayName: textValue(form.fromSidePluralDisplayName) }
              : {}),
            apiName: normalizeApiName(form.fromSideApiName),
            visibility: form.fromSideVisibility
          },
          toSide: {
            objectTypeId: textValue(form.toObjectTypeId),
            displayName: textValue(form.toSideDisplayName) || textValue(form.toObjectTypeId),
            ...(textValue(form.toSidePluralDisplayName)
              ? { pluralDisplayName: textValue(form.toSidePluralDisplayName) }
              : {}),
            apiName: normalizeApiName(form.toSideApiName),
            visibility: form.toSideVisibility
          },
          ...(form.joinMethod === "registry_native" ? {} : { joinMethod: form.joinMethod }),
          cardinality: form.cardinality,
          ...(form.joinMethod === "foreign_key" && textValue(form.sourceProperty) && textValue(form.targetProperty)
            ? {
                sourceProperty: textValue(form.sourceProperty),
                targetProperty: textValue(form.targetProperty),
                ...(form.preservedLink?.unresolvedTargetPolicy
                  ? { unresolvedTargetPolicy: form.preservedLink.unresolvedTargetPolicy }
                  : {})
              }
            : {}),
          ...(form.joinMethod === "dataset"
            ? {
                datasetJoin: {
                  dataSourceId: linkDataSources[0] ?? "",
                  fromColumn: textValue(form.datasetJoinFromColumn),
                  toColumn: textValue(form.datasetJoinToColumn),
                  fromProperty: textValue(form.datasetJoinFromProperty),
                  toProperty: textValue(form.datasetJoinToProperty),
                  ...(generatedJoinResource
                    ? {
                        generatedResource: {
                          projectId: generatedJoinResource.projectId,
                          resourceId: generatedJoinResource.resourceId,
                          resourceName: generatedJoinResource.resourceName
                        }
                      }
                    : {})
                }
              }
            : {}),
          ...(form.joinMethod === "object_type"
            ? {
                backingObject: {
                  objectTypeId: textValue(form.backingObjectTypeId),
                  fromProperty: textValue(form.backingObjectFromProperty),
                  toProperty: textValue(form.backingObjectToProperty)
                }
              }
            : {}),
          dataSources: linkDataSources,
          resolverTools: csv(form.resolverToolIds),
          ...(csv(form.typeClasses).length ? { typeClasses: csv(form.typeClasses) } : {}),
          implemented: form.implemented
        }]
      }
    };
  }

  if (form.kind === "group") {
    return {
      kind: form.kind,
      id,
      title,
      payload: {
        ...payloadScope,
        groups: [{
          ...base,
          objectTypeIds: csv(form.objectTypeIds),
          searchable: form.searchable,
          filterable: form.filterable
        }]
      }
    };
  }

  if (form.kind === "interface") {
    const propertyIds = csv(form.propertyIds);
    return {
      kind: form.kind,
      id,
      title,
      payload: {
        ...payloadScope,
        interfaces: [{
          ...base,
          propertyIds,
          propertyRequirements: interfacePropertyRequirements(propertyIds, form.requiredPropertyIds),
          linkTypeConstraints: interfaceLinkConstraintsFromText(form.linkTypeConstraints, id),
          extendsInterfaceIds: csv(form.extendsInterfaceIds),
          actionTypeIds: csv(form.actionTypeIds),
          implementedBy: csv(form.implementedBy)
        }]
      }
    };
  }

  if (form.kind === "ontologyCode") {
    return {
      kind: form.kind,
      id,
      title,
      payload: {
        ...payloadScope,
        ontologyCodeRepositories: [{
          ...base,
          repositoryId: textValue(form.repositoryId) || id,
          branch: textValue(form.branch) || "main",
          source: form.source,
          filePaths: csv(form.filePaths),
          ontologyImports: {
            objectTypeIds: csv(form.objectTypeIds),
            linkTypeIds: csv(form.linkTypeIds),
            interfaceIds: csv(form.interfaceIds)
          }
        }]
      }
    };
  }

  const constraintDefinitions = valueTypeConstraintDefinitions(form, id);
  const {
    projectBinding: _projectBinding,
    projectId: _projectId,
    visibility: _visibility,
    ...spaceScopedBase
  } = base;
  const valueType = {
    ...spaceScopedBase,
    ...(textValue(form.spaceId) ? { spaceId: textValue(form.spaceId) } : {}),
    version: textValue(form.version) || "1.0.0",
    baseType: form.propertyType || "string",
    constraints: csv(form.constraints),
    ...(constraintDefinitions.length ? { constraintDefinitions } : {}),
    ...(textValue(form.previewValue) ? { previewValue: primitiveTextValue(form.previewValue) } : {}),
    usedByProperties: csv(form.usedByProperties)
  };
  return {
    kind: form.kind,
    id,
    title,
    payload: { ...payloadScope, valueTypes: [valueType] }
  };
}

export function valueTypeVersionPolicyFromForm(
  form: OntologyAuxiliaryResourceForm,
  resource?: ValueType | null
): ValueTypeVersionPolicy | null {
  if (form.kind !== "valueType") return null;
  const draft = ontologyAuxiliaryResourceDraftFromForm(form);
  const next = recordArray(draft.payload.valueTypes)[0];
  if (!next) return null;
  const previous = resource && isValueType(resource) ? resource : null;
  const previousVersion = previous?.version ?? "";
  const nextVersion = textValue(next.version) || "";
  if (!previous) {
    return {
      baseTypeChanged: false,
      constraintChanged: false,
      consumerCount: csv(form.usedByProperties).length,
      nextVersion,
      previousVersion,
      status: "new",
      versionIncreased: true
    };
  }
  const baseTypeChanged = String(previous.baseType ?? "") !== String(next.baseType ?? "");
  const constraintChanged = valueTypeConstraintFingerprint(previous).join("\n") !== valueTypeConstraintFingerprint(next).join("\n");
  const versionIncreased = versionGreaterThan(nextVersion, previousVersion);
  const consumerCount = uniqueTexts([
    ...(previous.usedByProperties ?? []),
    ...csv(form.usedByProperties)
  ]).length;
  return {
    baseTypeChanged,
    constraintChanged,
    consumerCount,
    nextVersion,
    previousVersion,
    status: baseTypeChanged
      ? "base_type_blocked"
      : constraintChanged && !versionIncreased
        ? "version_required"
        : constraintChanged
          ? "new_version_ready"
          : "metadata_only",
    versionIncreased
  };
}

export function ontologyAuxiliaryResourceFormCanSubmit(
  form: OntologyAuxiliaryResourceForm,
  registry?: OntologyRegistryResponse,
  projectBinding?: ProjectResourceBinding
): boolean {
  const id = normalizeId(form.id);
  if (!id || !normalizeApiName(form.apiName) || !textValue(form.label)) return false;
  if (form.kind === "valueType") {
    return Boolean(textValue(form.spaceId)) && !ontologyValueTypeFormHasRecursiveConstraint(form);
  }
  if (form.kind === "sharedProperty" && form.propertyType === "struct") {
    const fields = form.structFields ?? [];
    const apiNames = fields.map((field) => field.apiName.trim()).filter(Boolean);
    return fields.length > 0
      && apiNames.length === fields.length
      && new Set(apiNames).size === apiNames.length
      && fields.every((field) => ontologyStructFieldTypes.includes(field.type));
  }
  if (form.kind === "group") return csv(form.objectTypeIds).length > 0;
  if (form.kind === "ontologyCode") {
    return Boolean(textValue(form.repositoryId) && csv(form.filePaths).length > 0);
  }
  if (form.kind !== "linkType") return true;
  return ontologyLinkNamesAreValid(form)
    && ontologyLinkResourcesAreValid(form, registry, projectBinding);
}

/**
 * A Value Type may reference other Value Types for array elements and struct
 * fields, but it cannot reference itself. Keep this check in the editor so a
 * draft is blocked before the server's full graph validation runs.
 */
export function ontologyValueTypeFormHasRecursiveConstraint(form: OntologyAuxiliaryResourceForm): boolean {
  if (form.kind !== "valueType") return false;
  const id = normalizeId(form.id);
  if (!id) return false;
  return valueTypeConstraintDefinitions(form, id).some((constraint) => {
    if (constraint.kind === "array_nested") {
      return String(constraint.nestedValueTypeId ?? "").trim() === id;
    }
    if (constraint.kind === "struct_fields") {
      const fields = constraint.fieldValueTypeIds;
      return isRecord(fields) && Object.values(fields).some((value) => String(value).trim() === id);
    }
    return false;
  });
}

function ontologyLinkResourcesAreValid(
  form: OntologyAuxiliaryResourceForm,
  registry?: OntologyRegistryResponse,
  projectBinding?: ProjectResourceBinding
): boolean {
  if (!textValue(form.fromObjectTypeId) || !textValue(form.toObjectTypeId)) return false;
  if (form.joinMethod === "registry_native") {
    const preservedLink = form.preservedLink;
    if (!preservedLink) return false;
    return form.fromObjectTypeId === preservedLink.from
      && form.toObjectTypeId === preservedLink.to
      && form.cardinality === preservedLink.cardinality
      && (!registry || (
        registry.objectTypes.some((candidate) => candidate.id === preservedLink.from)
        && registry.objectTypes.some((candidate) => candidate.id === preservedLink.to)
      ));
  }
  if (form.joinMethod === "foreign_key") {
    if (!textValue(form.sourceProperty) || !textValue(form.targetProperty)) return false;
    if (form.cardinality !== "one_to_one" && form.cardinality !== "many_to_one") return false;
    if (!registry) return true;
    const fromObjectType = registry.objectTypes.find((candidate) =>
      candidate.id === form.fromObjectTypeId
      && ontologyLinkEndpointCandidateMatchesProject(candidate, projectBinding)
    );
    const toObjectType = registry.objectTypes.find((candidate) =>
      candidate.id === form.toObjectTypeId
      && ontologyLinkEndpointCandidateMatchesProject(candidate, projectBinding)
    );
    const sourceProperty = fromObjectType?.properties.find((property) => property.id === form.sourceProperty);
    const targetProperty = toObjectType?.properties.find((property) => property.id === form.targetProperty);
    return Boolean(
      sourceProperty
      && targetProperty
      && toObjectType?.primaryKey === targetProperty.id
      && normalizedOntologyPhysicalType(sourceProperty.type) === normalizedOntologyPhysicalType(targetProperty.type)
    );
  }
  if (form.joinMethod === "dataset") {
    const fromObjectType = registry?.objectTypes.find((candidate) => candidate.id === form.fromObjectTypeId);
    const toObjectType = registry?.objectTypes.find((candidate) => candidate.id === form.toObjectTypeId);
    return form.cardinality === "many_to_many"
      && (
        form.datasetJoinMode === "generated"
          ? Boolean(projectBinding?.projectId)
          : csv(form.dataSourceIds).length === 1
      )
      && Boolean(textValue(form.datasetJoinFromColumn))
      && Boolean(textValue(form.datasetJoinToColumn))
      && form.datasetJoinFromColumn !== form.datasetJoinToColumn
      && Boolean(textValue(form.datasetJoinFromProperty))
      && Boolean(textValue(form.datasetJoinToProperty))
      && (!registry || (
        form.datasetJoinFromProperty === fromObjectType?.primaryKey
        && form.datasetJoinToProperty === toObjectType?.primaryKey
      ));
  }
  if (form.joinMethod === "object_type") {
    if (form.cardinality !== "many_to_many" || !registry) return false;
    const fromObjectType = registry.objectTypes.find((candidate) => candidate.id === form.fromObjectTypeId);
    const toObjectType = registry.objectTypes.find((candidate) => candidate.id === form.toObjectTypeId);
    const backingObject = registry.objectTypes.find((candidate) => candidate.id === form.backingObjectTypeId);
    const fromPrimaryKey = fromObjectType?.properties.find((property) => property.id === fromObjectType.primaryKey);
    const toPrimaryKey = toObjectType?.properties.find((property) => property.id === toObjectType.primaryKey);
    const backingFromProperty = backingObject?.properties.find((property) => property.id === form.backingObjectFromProperty);
    const backingToProperty = backingObject?.properties.find((property) => property.id === form.backingObjectToProperty);
    return Boolean(
      backingObject
      && backingObject.id !== fromObjectType?.id
      && backingObject.id !== toObjectType?.id
      && backingFromProperty
      && backingToProperty
      && backingFromProperty.id !== backingToProperty.id
      && fromPrimaryKey
      && toPrimaryKey
      && normalizedOntologyPhysicalType(backingFromProperty.type) === normalizedOntologyPhysicalType(fromPrimaryKey.type)
      && normalizedOntologyPhysicalType(backingToProperty.type) === normalizedOntologyPhysicalType(toPrimaryKey.type)
    );
  }
  return false;
}

export type OntologyLinkCreationStep = "relationship" | "resources" | "names" | "save";

export function ontologyLinkCreationStepCanContinue(
  form: OntologyAuxiliaryResourceForm,
  step: OntologyLinkCreationStep,
  registry: OntologyRegistryResponse,
  projectBinding?: ProjectResourceBinding
): boolean {
  if (step === "relationship") {
    if (form.joinMethod === "registry_native") {
      return Boolean(form.preservedLink && form.cardinality === form.preservedLink.cardinality);
    }
    if (form.joinMethod === "foreign_key") {
      return form.cardinality === "one_to_one" || form.cardinality === "many_to_one";
    }
    if (form.joinMethod === "dataset" || form.joinMethod === "object_type") return form.cardinality === "many_to_many";
    return false;
  }
  if (step === "resources") {
    return ontologyLinkResourcesAreValid(form, registry, projectBinding);
  }
  if (step === "names") return ontologyLinkNamesAreValid(form);
  return Boolean((normalizeId(form.id) || defaultResourceId(form)) && textValue(form.label) && projectBinding?.projectId);
}

export function ontologyLinkSideApiNameIsValid(value: string): boolean {
  const normalized = value.normalize("NFKC");
  if (normalized !== value || !/^[a-z][A-Za-z0-9]{0,99}$/.test(value)) return false;
  return !linkSideApiNameReservedWords.has(value);
}

function ontologyLinkNamesAreValid(form: OntologyAuxiliaryResourceForm): boolean {
  if (!textValue(form.fromSideDisplayName) || !ontologyLinkSideApiNameIsValid(form.fromSideApiName)) return false;
  if (!textValue(form.toSideDisplayName) || !ontologyLinkSideApiNameIsValid(form.toSideApiName)) return false;
  const requiresCompleteSideNames = form.joinMethod !== "registry_native" || !form.preservedLink;
  if (
    requiresCompleteSideNames &&
    (form.cardinality === "many_to_one" || form.cardinality === "many_to_many")
    && !textValue(form.fromSidePluralDisplayName)
  ) return false;
  if (
    requiresCompleteSideNames &&
    (form.cardinality === "one_to_many" || form.cardinality === "many_to_many")
    && !textValue(form.toSidePluralDisplayName)
  ) return false;
  return !(
    form.fromObjectTypeId === form.toObjectTypeId
    && form.fromSideApiName === form.toSideApiName
  );
}

const linkSideApiNameReservedWords = new Set([
  "break", "case", "catch", "class", "const", "continue", "debugger", "default",
  "delete", "do", "else", "enum", "export", "extends", "false", "finally",
  "for", "function", "if", "implements", "import", "in", "instanceof", "interface",
  "let", "new", "null", "package", "private", "protected", "public", "return",
  "static", "super", "switch", "this", "throw", "true", "try", "typeof", "var",
  "void", "while", "with", "yield"
]);

export function ontologyAuxiliaryResourceCreateKindFromSelection(selection: unknown): OntologyAuxiliaryResourceEditorKind | null {
  if (!isRecord(selection)) return null;
  if (selection.type !== "ontologyCreateRequest" || !isRecord(selection.payload)) return null;
  const kind = selection.payload.kind;
  return kind === "linkType" || kind === "sharedProperty" || kind === "group" || kind === "interface" || kind === "valueType" || kind === "ontologyCode" ? kind : null;
}

export function ontologyAuxiliaryResourceKindFromCategory(category: string): OntologyAuxiliaryResourceEditorKind | null {
  if (category === "linkTypes") return "linkType";
  if (category === "sharedProperties") return "sharedProperty";
  if (category === "groups") return "group";
  if (category === "interfaces") return "interface";
  if (category === "valueTypes") return "valueType";
  if (category === "ontologyCode") return "ontologyCode";
  return null;
}

function baseForm(
  kind: OntologyAuxiliaryResourceEditorKind,
  resource?: {
    description?: unknown;
    developmentStatus?: unknown;
    rid?: unknown;
    spaceId?: unknown;
    status?: unknown;
    visibility?: unknown;
  } | null,
  spaceId?: string
): Pick<OntologyAuxiliaryResourceForm, "kind" | "description" | "developmentStatus" | "rid" | "spaceId" | "visibility" | "status" | "aliases" | "displayVisibility" | "required" | "renderHints"> {
  return {
    kind,
    description: textValue(resource?.description) || "",
    aliases: "",
    developmentStatus: developmentStatusValue(resource?.developmentStatus),
    displayVisibility: "normal",
    required: false,
    renderHints: "",
    rid: textValue(resource?.rid),
    spaceId: textValue(resource?.spaceId) || textValue(spaceId),
    visibility: visibilityValue(resource?.visibility),
    status: statusValue(resource?.status)
  };
}

function isLinkType(resource: OntologyAuxiliaryResource): resource is LinkType {
  return "from" in resource && "to" in resource && "cardinality" in resource;
}

function linkResourceStatus(linkType: LinkType): OntologyAuxiliaryResourceForm["status"] {
  return statusValue(linkType.status, linkType.implemented ? "ready" : "planned");
}

function ontologyLinkEditorJoinMethod(
  linkType: LinkType | null
): OntologyAuxiliaryResourceForm["joinMethod"] {
  if (!linkType) return "foreign_key";
  if (linkType.joinMethod === "property") return "registry_native";
  if (linkType.joinMethod) return linkType.joinMethod;
  if (linkType.sourceProperty && linkType.targetProperty) {
    return linkType.cardinality === "one_to_many" ? "registry_native" : "foreign_key";
  }
  if (linkType.datasetJoin) return "dataset";
  if (linkType.backingObject) return "object_type";
  return "registry_native";
}

function isSharedProperty(resource: OntologyAuxiliaryResource): resource is SharedProperty {
  return "type" in resource && "objectTypeIds" in resource;
}

function isGroup(resource: OntologyAuxiliaryResource): resource is OntologyGroup {
  return "objectTypeIds" in resource && !("type" in resource) && !("propertyIds" in resource);
}

function isInterface(resource: OntologyAuxiliaryResource): resource is OntologyInterface {
  return "implementedBy" in resource && "propertyIds" in resource;
}

function isValueType(resource: OntologyAuxiliaryResource): resource is ValueType {
  return "baseType" in resource && "usedByProperties" in resource;
}

function isOntologyCodeRepository(resource: OntologyAuxiliaryResource): resource is OntologyCodeRepository {
  return "filePaths" in resource && "source" in resource;
}

function emptyLinkFields(): Pick<
  OntologyAuxiliaryResourceForm,
  "fromObjectTypeId" | "toObjectTypeId"
  | "fromSideDisplayName" | "fromSidePluralDisplayName" | "fromSideApiName" | "fromSideVisibility"
  | "toSideDisplayName" | "toSidePluralDisplayName" | "toSideApiName" | "toSideVisibility"
  | "typeClasses" | "joinMethod" | "preservedLink" | "sourceProperty" | "targetProperty" | "cardinality"
  | "datasetJoinMode" | "datasetJoinFromColumn" | "datasetJoinToColumn" | "datasetJoinFromProperty" | "datasetJoinToProperty"
  | "backingObjectTypeId" | "backingObjectFromProperty" | "backingObjectToProperty"
  | "dataSourceIds" | "resolverToolIds" | "implemented"
> {
  return {
    fromObjectTypeId: "",
    toObjectTypeId: "",
    fromSideDisplayName: "",
    fromSidePluralDisplayName: "",
    fromSideApiName: "",
    fromSideVisibility: "normal",
    toSideDisplayName: "",
    toSidePluralDisplayName: "",
    toSideApiName: "",
    toSideVisibility: "normal",
    typeClasses: "",
    joinMethod: "object_type",
    preservedLink: null,
    sourceProperty: "",
    targetProperty: "",
    datasetJoinMode: "existing",
    datasetJoinFromColumn: "",
    datasetJoinToColumn: "",
    datasetJoinFromProperty: "",
    datasetJoinToProperty: "",
    backingObjectTypeId: "",
    backingObjectFromProperty: "",
    backingObjectToProperty: "",
    cardinality: "one_to_many",
    dataSourceIds: "",
    resolverToolIds: "",
    implemented: false
  };
}

export function ontologyLinkGeneratedJoinColumn(objectTypeId: string, propertyId: string): string {
  const objectPart = safeGeneratedJoinSegment(objectTypeId) || "object";
  const propertyPart = safeGeneratedJoinSegment(propertyId) || "id";
  return `${objectPart}_${propertyPart}`;
}

function ontologyLinkGeneratedJoinResource(
  form: OntologyAuxiliaryResourceForm,
  projectBinding: ProjectResourceBinding | undefined,
  linkId: string,
  title: string
): {
  projectId: string;
  resourceId: string;
  resourceName: string;
  dataSourceId: string;
} | undefined {
  const projectId = projectBinding?.projectId?.trim();
  const linkSegment = safeGeneratedJoinSegment(linkId);
  if (!projectId || !linkSegment) return undefined;
  const resourceId = `ontology-link-${linkSegment}-join`;
  return {
    projectId,
    resourceId,
    resourceName: `${title} Join Table`,
    dataSourceId: `dataset:${encodeURIComponent(projectId)}:${encodeURIComponent(resourceId)}`
  };
}

function safeGeneratedJoinSegment(value: string): string {
  return value
    .normalize("NFKC")
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, 72);
}

function emptyCodeRepositoryFields(): Pick<
  OntologyAuxiliaryResourceForm,
  "repositoryId" | "branch" | "source" | "filePaths" | "linkTypeIds" | "interfaceIds"
> {
  return {
    repositoryId: "",
    branch: "",
    source: "code_repository",
    filePaths: "",
    linkTypeIds: "",
    interfaceIds: ""
  };
}

function emptyGroupAndInterfaceFields(): Pick<
  OntologyAuxiliaryResourceForm,
  "searchable" | "filterable" | "implementedBy" | "extendsInterfaceIds" | "actionTypeIds" | "requiredPropertyIds" | "linkTypeConstraints"
> {
  return {
    searchable: false,
    filterable: false,
    ...emptyInterfaceFields()
  };
}

function emptyInterfaceFields(): Pick<
  OntologyAuxiliaryResourceForm,
  "implementedBy" | "extendsInterfaceIds" | "actionTypeIds" | "requiredPropertyIds" | "linkTypeConstraints"
> {
  return {
    implementedBy: "",
    extendsInterfaceIds: "",
    actionTypeIds: "",
    requiredPropertyIds: "",
    linkTypeConstraints: ""
  };
}

function valueTypeConstraintDefinitions(form: OntologyAuxiliaryResourceForm, id: string): Array<Record<string, unknown>> {
  const definitions: Array<Record<string, unknown>> = [];
  const preserved = parsePreservedConstraintDefinitions(form.preservedConstraintDefinitions)
    .filter((constraint) => ![
      "enum",
      "range",
      "regex",
      "rid",
      "uuid",
      "array_unique",
      "array_nested",
      "struct_fields"
    ].includes(String(constraint.kind)));
  definitions.push(...preserved);
  const enumValues = csv(form.enumValues);
  if (enumValues.length) {
    definitions.push({ id: `${id}:enum`, kind: "enum", values: enumValues });
  }
  const min = textValue(form.rangeMin);
  const max = textValue(form.rangeMax);
  if (min || max) {
    definitions.push({
      id: `${id}:range`,
      kind: "range",
      ...(min ? { min: primitiveTextValue(min) } : {}),
      ...(max ? { max: primitiveTextValue(max) } : {})
    });
  }
  const pattern = textValue(form.regexPattern);
  if (pattern) {
    definitions.push({ id: `${id}:regex`, kind: "regex", pattern, fullMatch: false });
  }
  if (form.ridConstraintEnabled) {
    definitions.push({ id: `${id}:rid`, kind: "rid" });
  }
  if (form.uuidConstraintEnabled) {
    definitions.push({ id: `${id}:uuid`, kind: "uuid" });
  }
  if (form.arrayUniqueConstraintEnabled) {
    definitions.push({ id: `${id}:array-unique`, kind: "array_unique" });
  }
  const nestedValueTypeId = textValue(form.nestedValueTypeId);
  if (nestedValueTypeId) {
    definitions.push({ id: `${id}:array-nested`, kind: "array_nested", nestedValueTypeId });
  }
  const fieldValueTypeIds = structFieldValueTypesFromText(form.structFieldValueTypes);
  if (Object.keys(fieldValueTypeIds).length) {
    definitions.push({ id: `${id}:struct-fields`, kind: "struct_fields", fieldValueTypeIds });
  }
  return definitions;
}

function parsePreservedConstraintDefinitions(value: string | undefined): Array<Record<string, unknown>> {
  if (!value?.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is Record<string, unknown> => Boolean(
      item
      && typeof item === "object"
      && !Array.isArray(item)
      && typeof (item as { id?: unknown }).id === "string"
      && typeof (item as { kind?: unknown }).kind === "string"
    ));
  } catch {
    return [];
  }
}

function interfacePropertyRequirements(propertyIds: string[], requiredPropertyIds: string): Array<Record<string, unknown>> {
  const required = new Set(csv(requiredPropertyIds));
  return propertyIds.map((propertyId) => ({
    propertyId,
    required: required.has(propertyId)
  }));
}

function interfaceLinkConstraintsFromText(value: string, interfaceId: string): Array<Record<string, unknown>> {
  return value
    .split(/[;\n]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item, index) => {
      const [targetKindText, targetIdText, cardinalityText, linkIdsText] = item.split(":").map((part) => part.trim());
      const targetKind = targetKindText === "interface" ? "interface" : "objectType";
      const targetId = targetKindText === "interface" || targetKindText === "objectType"
        ? targetIdText
        : targetKindText;
      const cardinality = cardinalityValue(targetKindText === "interface" || targetKindText === "objectType"
        ? cardinalityText
        : targetIdText);
      const linkIds = targetKindText === "interface" || targetKindText === "objectType"
        ? linkIdsText
        : cardinalityText;
      return {
        id: `${interfaceId}:link:${index + 1}`,
        targetKind,
        targetId: targetId || "object",
        cardinality,
        required: false,
        fulfilledByLinkTypeIds: linkIds ? linkIds.split(/[|,]/).map((linkId) => linkId.trim()).filter(Boolean) : []
      };
    });
}

function formatInterfaceLinkConstraint(constraint: NonNullable<OntologyInterface["linkTypeConstraints"]>[number]): string {
  return [
    constraint.targetKind,
    constraint.targetId,
    constraint.cardinality,
    constraint.fulfilledByLinkTypeIds.join("|")
  ].join(":");
}

function cardinalityValue(value: string | undefined): "one_to_one" | "one_to_many" | "many_to_one" | "many_to_many" {
  return value === "one_to_one" || value === "many_to_one" || value === "many_to_many"
    ? value
    : "one_to_many";
}

function enumValuesFromValueType(valueType: ValueType | null): string {
  const enumDefinition = valueType?.constraintDefinitions?.find((constraint) => constraint.kind === "enum");
  return listText(enumDefinition?.values ?? []);
}

function rangeBoundaryFromValueType(valueType: ValueType | null, key: "min" | "max"): string {
  const rangeDefinition = valueType?.constraintDefinitions?.find((constraint) => constraint.kind === "range");
  const value = rangeDefinition?.[key];
  return value === undefined ? "" : String(value);
}

function regexPatternFromValueType(valueType: ValueType | null): string {
  const regexDefinition = valueType?.constraintDefinitions?.find((constraint) => constraint.kind === "regex");
  return regexDefinition?.pattern ?? "";
}

function hasValueTypeConstraint(
  valueType: ValueType | null,
  kind: "rid" | "uuid" | "array_unique"
): boolean {
  return Boolean(valueType?.constraintDefinitions?.some((constraint) => constraint.kind === kind));
}

function nestedValueTypeIdFromValueType(valueType: ValueType | null): string {
  return valueType?.constraintDefinitions?.find((constraint) => constraint.kind === "array_nested")?.nestedValueTypeId ?? "";
}

function structFieldValueTypesFromValueType(valueType: ValueType | null): string {
  const definition = valueType?.constraintDefinitions?.find((constraint) => constraint.kind === "struct_fields");
  return Object.entries(definition?.fieldValueTypeIds ?? {})
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([fieldId, valueTypeId]) => `${fieldId}=${valueTypeId}`)
    .join("\n");
}

function structFieldValueTypesFromText(value: string | undefined): Record<string, string> {
  return (value ?? "")
    .split(/[\n;,]+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .reduce<Record<string, string>>((result, line) => {
      const separator = line.indexOf("=");
      if (separator <= 0) return result;
      const fieldId = line.slice(0, separator).trim();
      const valueTypeId = line.slice(separator + 1).trim();
      if (fieldId && valueTypeId) result[fieldId] = valueTypeId;
      return result;
    }, {});
}

function previewArrayValues(value: string): unknown[] | null {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    const values = csv(value);
    return values.length ? values : null;
  }
}

function defaultResourceId(form: OntologyAuxiliaryResourceForm): string {
  const apiName = normalizeApiName(form.apiName) || ontologyApiNameFromLabel(form.label) || "resource";
  if (form.kind === "linkType") return `${normalizeId(form.fromObjectTypeId) || "source"}-${normalizeId(form.toObjectTypeId) || "target"}`;
  if (form.kind === "sharedProperty") return `shared-property:${apiName}`;
  if (form.kind === "valueType") return `value-type:${apiName}`;
  if (form.kind === "ontologyCode") return `ontology-as-code:${apiName}`;
  return apiName;
}

function defaultDeleteResourceId(kind: OntologyAuxiliaryResourceEditorKind): string {
  if (kind === "sharedProperty") return "shared-property";
  if (kind === "linkType") return "link-type";
  if (kind === "group") return "group";
  if (kind === "interface") return "interface";
  if (kind === "valueType") return "value-type";
  return "ontology-as-code";
}

function ontologyAuxiliaryResourcePayloadKey(kind: OntologyAuxiliaryResourceEditorKind): string {
  if (kind === "sharedProperty") return "sharedProperties";
  if (kind === "linkType") return "links";
  if (kind === "group") return "groups";
  if (kind === "interface") return "interfaces";
  if (kind === "valueType") return "valueTypes";
  return "ontologyCodeRepositories";
}

function apiNameFromId(id: string): string {
  return normalizeApiName(id.split(":").at(-1) ?? id) || "resource";
}

export function ontologyApiNameFromLabel(label: string): string {
  const words = label.trim().split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (!words.length) return "";
  return words
    .map((word, index) => {
      const normalizedWord = word === word.toUpperCase() ? word.toLowerCase() : word;
      return index === 0
        ? normalizedWord.charAt(0).toLowerCase() + normalizedWord.slice(1)
        : normalizedWord.charAt(0).toUpperCase() + normalizedWord.slice(1);
    })
    .join("");
}

function normalizeApiName(value: string): string {
  return value.trim().replace(/[^A-Za-z0-9_]/g, "");
}

function normalizeId(value: string): string {
  return value.trim().replace(/\s+/g, "-");
}

function csv(value: string): string[] {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

function listText(values: string[]): string {
  return values.join(", ");
}

function positiveInteger(value: string): number {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function visibilityValue(value: unknown): OntologyAuxiliaryResourceForm["visibility"] {
  return value === "public" || value === "private" || value === "project" ? value : "project";
}

function developmentStatusValue(value: unknown): OntologyAuxiliaryResourceForm["developmentStatus"] {
  return value === "active" || value === "deprecated" || value === "example" ? value : "experimental";
}

function statusValue(value: unknown, fallback: OntologyAuxiliaryResourceForm["status"] = "ready"): OntologyAuxiliaryResourceForm["status"] {
  return value === "ready" || value === "partial" || value === "blocked" || value === "planned" ? value : fallback;
}

function primitiveTextValue(value: string): string | number | boolean {
  const trimmed = value.trim();
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  const parsed = Number(trimmed);
  return trimmed && Number.isFinite(parsed) ? parsed : trimmed;
}

function textValue(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  const record = value as Record<string, unknown>;
  return textValue(record.default)
    || textValue(record["en-US"])
    || textValue(record["zh-CN"]);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function recordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter((item): item is Record<string, unknown> => isRecord(item))
    : [];
}

function stringArrayValue(value: unknown): string[] {
  return Array.isArray(value) ? value.map(textValue).filter(Boolean) : [];
}

function canonicalList(values: string[]): string[] {
  return uniqueTexts(values.map((value) => value.trim()).filter(Boolean)).sort();
}

function uniqueTexts(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}
