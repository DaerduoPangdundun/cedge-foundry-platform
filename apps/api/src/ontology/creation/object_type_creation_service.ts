import type {
  OntologyArrayItemType,
  OntologyGeneratedActionKind,
  OntologyObjectTypeCreationPreviewRequest,
  OntologyObjectTypeCreationPreviewResponse,
  OntologyObjectTypeCreationProperty,
  OntologyStructFieldDefinition
} from "#shared/ontology";
import {
  ontologyPropertyPrimaryKeyEligibility,
  ontologyPropertyTitleKeyEligibility,
  ontologyStructFieldTypes,
  ontologyWritablePropertyTypes
} from "#shared/ontology";
import {
  buildOntologyObjectTypeCreationPreview,
  type ObjectTypeCreationPreviewBuildOptions
} from "./object_type_creation_model.js";

export class OntologyObjectTypeCreationRequestError extends Error {
  readonly status = 400;
}

export interface OntologyObjectTypeCreationService {
  previewObjectTypeCreation(input: OntologyObjectTypeCreationPreviewRequest | Record<string, unknown>): OntologyObjectTypeCreationPreviewResponse;
}

type ObjectRecord = Record<string, unknown>;

const propertyTypes = new Set<string>(ontologyWritablePropertyTypes);
const arrayItemTypes = new Set<string>(
  ontologyWritablePropertyTypes.filter((type) => type !== "array" && type !== "vector" && type !== "time_series")
);
const generatedActionKinds = new Set<OntologyGeneratedActionKind>(["create", "modify", "delete"]);
const actionSubmitterScopes = new Set(["organization", "group", "user"]);
const objectTypeDevelopmentStatuses = ["promoted", "active", "experimental", "deprecated", "example"] as const;
const typeDevelopmentStatuses = ["active", "experimental", "deprecated", "example"] as const;
const typeDisplayVisibilities = ["prominent", "normal", "hidden"] as const;

export function createOntologyObjectTypeCreationService(
  options: ObjectTypeCreationPreviewBuildOptions = {}
): OntologyObjectTypeCreationService {
  return {
    previewObjectTypeCreation(input) {
      const request = readCreationPreviewRequest(input);
      validateRequestedKeyProperties(request);
      return buildOntologyObjectTypeCreationPreview(request, options);
    }
  };
}

export const ontologyObjectTypeCreationService = createOntologyObjectTypeCreationService();

export function readCreationPreviewRequest(input: unknown): OntologyObjectTypeCreationPreviewRequest {
  const record = objectRecord(input, "request body");
  return {
    backingMode: optionalBackingMode(record.backingMode),
    datasourceId: optionalString(record.datasourceId, "datasourceId"),
    backingDatasetName: optionalString(record.backingDatasetName, "backingDatasetName"),
    backingDatasetLocation: optionalString(record.backingDatasetLocation, "backingDatasetLocation"),
    permissionDatasetLocation: optionalString(record.permissionDatasetLocation, "permissionDatasetLocation"),
    name: optionalString(record.name, "name"),
    pluralName: optionalString(record.pluralName, "pluralName"),
    icon: optionalString(record.icon, "icon"),
    iconColor: optionalString(record.iconColor, "iconColor"),
    developmentStatus: optionalEnum(record.developmentStatus, objectTypeDevelopmentStatuses, "developmentStatus"),
    displayVisibility: optionalEnum(record.displayVisibility, typeDisplayVisibilities, "displayVisibility"),
    groupIds: optionalStringArray(record.groupIds, "groupIds"),
    id: optionalString(record.id, "id"),
    description: optionalString(record.description, "description"),
    properties: optionalProperties(record.properties),
    primaryKey: optionalString(record.primaryKey, "primaryKey"),
    titleProperty: optionalString(record.titleProperty, "titleProperty"),
    interfaceIds: optionalStringArray(record.interfaceIds, "interfaceIds"),
    generatedActionKinds: optionalGeneratedActionKinds(record.generatedActionKinds),
    actionSubmission: optionalActionSubmission(record.actionSubmission)
  };
}

function objectRecord(value: unknown, field: string): ObjectRecord {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new OntologyObjectTypeCreationRequestError(`${field} must be an object.`);
  }
  return value as ObjectRecord;
}

function optionalBackingMode(value: unknown): OntologyObjectTypeCreationPreviewRequest["backingMode"] | undefined {
  if (value === undefined) return undefined;
  return value === "generated" || value === "existing" ? value : undefined;
}

function optionalString(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new OntologyObjectTypeCreationRequestError(`${field} must be a string.`);
  return value;
}

function optionalEnum<T extends string>(value: unknown, values: readonly T[], field: string): T | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !values.includes(value as T)) {
    throw new OntologyObjectTypeCreationRequestError(`${field} has an unsupported value.`);
  }
  return value as T;
}

function optionalStringArray(value: unknown, field: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new OntologyObjectTypeCreationRequestError(`${field} must be an array of strings.`);
  }
  return value;
}

function optionalProperties(value: unknown): OntologyObjectTypeCreationProperty[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    throw new OntologyObjectTypeCreationRequestError("properties must be an array.");
  }
  return value.map((item, index) => {
    const property = objectRecord(item, `properties[${index}]`);
    const id = optionalString(property.id, `properties[${index}].id`);
    const type = optionalString(property.type, `properties[${index}].type`);
    if (id === undefined || type === undefined) {
      throw new OntologyObjectTypeCreationRequestError(`properties[${index}] must include id and type.`);
    }
    if (!propertyTypes.has(type)) {
      throw new OntologyObjectTypeCreationRequestError(`properties[${index}].type has an unsupported value.`);
    }
    const arrayItemType = optionalString(property.arrayItemType, `properties[${index}].arrayItemType`);
    if (type === "array" && (!arrayItemType || !arrayItemTypes.has(arrayItemType))) {
      throw new OntologyObjectTypeCreationRequestError(`properties[${index}].arrayItemType is required and must be a supported non-nested array item type.`);
    }
    const structFields = optionalStructFields(property.structFields, `properties[${index}].structFields`);
    const isStruct = type === "struct" || (type === "array" && arrayItemType === "struct");
    if (isStruct && !structFields?.length) {
      throw new OntologyObjectTypeCreationRequestError(`properties[${index}].structFields must contain at least one field for struct properties.`);
    }
    if (property.structTypeId !== undefined) {
      throw new OntologyObjectTypeCreationRequestError(`properties[${index}].structTypeId is retired; define structFields on the property.`);
    }
    const mediaSourceRid = optionalString(property.mediaSourceRid, `properties[${index}].mediaSourceRid`);
    if (type === "media_reference" && !mediaSourceRid) {
      throw new OntologyObjectTypeCreationRequestError(`properties[${index}].mediaSourceRid is required for media reference properties.`);
    }
    const apiName = optionalString(property.apiName, `properties[${index}].apiName`);
    const developmentStatus = optionalEnum(
      property.developmentStatus,
      typeDevelopmentStatuses,
      `properties[${index}].developmentStatus`
    );
    const displayVisibility = optionalEnum(
      property.displayVisibility,
      typeDisplayVisibilities,
      `properties[${index}].displayVisibility`
    );
    return {
      id,
      ...(apiName ? { apiName } : {}),
      label: optionalString(property.label, `properties[${index}].label`),
      type,
      ...(arrayItemType ? { arrayItemType: arrayItemType as OntologyArrayItemType } : {}),
      ...(structFields?.length ? { structFields } : {}),
      ...(mediaSourceRid ? { mediaSourceRid } : {}),
      required: optionalBoolean(property.required, `properties[${index}].required`) ?? false,
      sourceField: optionalString(property.sourceField, `properties[${index}].sourceField`),
      ...(developmentStatus ? { developmentStatus } : {}),
      ...(displayVisibility ? { displayVisibility } : {})
    };
  });
}

function optionalStructFields(value: unknown, field: string): OntologyStructFieldDefinition[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new OntologyObjectTypeCreationRequestError(`${field} must be an array.`);
  const supported = new Set<string>(ontologyStructFieldTypes);
  return value.map((item, index) => {
    const record = objectRecord(item, `${field}[${index}]`);
    const id = optionalString(record.id, `${field}[${index}].id`);
    const apiName = optionalString(record.apiName, `${field}[${index}].apiName`);
    const type = optionalString(record.type, `${field}[${index}].type`)?.toLowerCase();
    if (!id || !apiName || !type || !supported.has(type)) {
      throw new OntologyObjectTypeCreationRequestError(`${field}[${index}] requires id, apiName, and a supported primitive field type.`);
    }
    return {
      id,
      apiName,
      ...(optionalString(record.rid, `${field}[${index}].rid`) ? { rid: optionalString(record.rid, `${field}[${index}].rid`) } : {}),
      label: optionalString(record.label, `${field}[${index}].label`) ?? id,
      ...(optionalString(record.description, `${field}[${index}].description`) ? { description: optionalString(record.description, `${field}[${index}].description`) } : {}),
      type: type as OntologyStructFieldDefinition["type"],
      ...(optionalString(record.sourceField, `${field}[${index}].sourceField`) ? { sourceField: optionalString(record.sourceField, `${field}[${index}].sourceField`) } : {}),
      ...(optionalString(record.sharedPropertyId, `${field}[${index}].sharedPropertyId`) ? { sharedPropertyId: optionalString(record.sharedPropertyId, `${field}[${index}].sharedPropertyId`) } : {}),
      ...(optionalBoolean(record.mainField, `${field}[${index}].mainField`) === true ? { mainField: true } : {})
    };
  });
}

function optionalBoolean(value: unknown, field: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") throw new OntologyObjectTypeCreationRequestError(`${field} must be a boolean.`);
  return value;
}

function validateRequestedKeyProperties(request: OntologyObjectTypeCreationPreviewRequest): void {
  const properties = request.properties ?? [];
  const primaryProperty = properties.find((property) => property.id === request.primaryKey);
  if (primaryProperty && ontologyPropertyPrimaryKeyEligibility(primaryProperty.type) === "invalid") {
    throw new OntologyObjectTypeCreationRequestError(
      `primaryKey property ${JSON.stringify(primaryProperty.id)} cannot use type ${JSON.stringify(primaryProperty.type)}.`
    );
  }
  const titleProperty = properties.find((property) => property.id === request.titleProperty);
  if (
    titleProperty
    && ontologyPropertyTitleKeyEligibility(titleProperty.type, titleProperty.arrayItemType) === "invalid"
  ) {
    throw new OntologyObjectTypeCreationRequestError(
      `titleProperty ${JSON.stringify(titleProperty.id)} cannot use type ${JSON.stringify(titleProperty.type)}.`
    );
  }
}

function optionalGeneratedActionKinds(value: unknown): OntologyGeneratedActionKind[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new OntologyObjectTypeCreationRequestError("generatedActionKinds must be an array of strings.");
  }
  const supported = value.filter((item): item is OntologyGeneratedActionKind =>
    generatedActionKinds.has(item as OntologyGeneratedActionKind)
  );
  return [...new Set(supported)];
}

function optionalActionSubmission(value: unknown): OntologyObjectTypeCreationPreviewRequest["actionSubmission"] | undefined {
  if (value === undefined) return undefined;
  const actionSubmission = objectRecord(value, "actionSubmission");
  const scope = optionalString(actionSubmission.scope, "actionSubmission.scope");
  if (!scope || !actionSubmitterScopes.has(scope)) {
    throw new OntologyObjectTypeCreationRequestError("actionSubmission.scope has an unsupported value.");
  }
  return {
    scope: scope as NonNullable<OntologyObjectTypeCreationPreviewRequest["actionSubmission"]>["scope"],
    principalId: optionalString(actionSubmission.principalId, "actionSubmission.principalId")
  };
}
