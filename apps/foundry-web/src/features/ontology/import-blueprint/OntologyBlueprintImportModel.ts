import type { OntologyBlueprintDraft } from "../../../shared/ontology-blueprint-model";
import { pluralizeObjectName } from "../../../shared/ontology-model";
import type { LocalizedText } from "../../../shared/types";
import type { PlatformObjectSpatialProjection } from "#shared/objects";
import {
  ontologyPropertyRenderHints,
  ontologyPropertyTypeIsNumeric,
  ontologyWritablePropertyTypes,
  type OntologyCoordinateTransformDefinition,
  type OntologyLinkDefinition,
  type OntologyPropertyRenderHint
} from "#shared/ontology";

export const ONTOLOGY_BLUEPRINT_IMPORT_MAX_BYTES = 2 * 1024 * 1024;

const OBJECT_ID_PATTERN = /^[A-Z][A-Za-z0-9]*$/;
const PROPERTY_ID_PATTERN = /^[a-z][A-Za-z0-9]*$/;
const LINK_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_.-]*$/;
const PROPERTY_TYPES = new Set<string>(ontologyWritablePropertyTypes);
const CARDINALITIES = new Set(["one-to-one", "one-to-many", "many-to-one", "many-to-many"]);

type BlueprintProperty = {
  id: string;
  label?: string;
  type: string;
  required: boolean;
  sourceField?: string;
  description?: string;
  renderHints?: OntologyPropertyRenderHint[];
};

type BlueprintSource = {
  kind: string;
  outputName: string;
  resourceId?: string;
  file?: string;
  sourceId?: string;
  syncId?: string;
  deploymentStatus: string;
  dataClass: string;
  datasetId?: string;
  recordCount?: number;
};

type BlueprintObject = {
  apiName: string;
  displayName: string;
  pluralDisplayName?: string;
  description?: string;
  primaryKey: string;
  titleProperty: string;
  generatedActionKinds: string[];
  source: BlueprintSource;
  sources: BlueprintSource[];
  properties: BlueprintProperty[];
  spatial?: PlatformObjectSpatialProjection;
  coordinateTransforms?: OntologyCoordinateTransformDefinition[];
};

type BlueprintLink = {
  apiName: string;
  displayName: string;
  description?: string;
  joinMethod?: "foreign_key" | "property";
  sourceObject: string;
  sourceProperty: string;
  targetObject: string;
  targetProperty: string;
  cardinality: string;
  unresolvedTargetPolicy?: "omit";
};

export type ExistingOntologyObjectType = {
  [key: string]: unknown;
  id: string;
  name?: string;
  label?: LocalizedText;
  pluralName?: LocalizedText;
  description?: LocalizedText;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  resourceName?: string;
  projectBinding?: {
    projectId: string;
    resourceId?: string;
    resourceType?: string;
    resourceName?: string;
  };
  primaryKey?: string;
  displayField?: string;
  dataSources?: string[];
  lifecycleStates?: string[];
  generatedActionKinds?: string[];
  properties?: Array<{
    [key: string]: unknown;
    id: string;
    label?: LocalizedText;
    description?: LocalizedText;
    type?: string;
    required?: boolean;
    sourceField?: string;
    renderHints?: string[];
  }>;
  spatial?: PlatformObjectSpatialProjection;
  coordinateTransforms?: OntologyCoordinateTransformDefinition[];
};

export type ExistingOntologyLinkType = {
  id: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  resourceName?: string;
  projectBinding?: ExistingOntologyObjectType["projectBinding"];
  from?: string;
  to?: string;
  sourceProperty?: string;
  targetProperty?: string;
  cardinality?: string;
} & Partial<Pick<OntologyLinkDefinition,
  "apiName" | "label" | "description" | "fromSide" | "toSide" | "joinMethod" | "dataSources" | "resolverTools" | "implemented"
>>;

export type ExistingOntologySourceMapping = {
  id: string;
  targetObjectTypeId?: string;
  dataSourceId?: string;
  entityId?: string;
};

export type OntologyBlueprintResourceChange = {
  id: string;
  operation: "create" | "update" | "unchanged";
  addedProperties?: string[];
  removedProperties?: string[];
  changedProperties?: string[];
  primaryKeyChanged?: boolean;
  displayFieldChanged?: boolean;
  dataSourcesChanged?: boolean;
  spatialChanged?: boolean;
  coordinateTransformsChanged?: boolean;
};

export type OntologyBlueprintImportPreview = {
  draft: OntologyBlueprintDraft;
  summary: {
    objects: number;
    createdObjects: number;
    updatedObjects: number;
    unchangedObjects: number;
    properties: number;
    links: number;
    createdLinks: number;
    updatedLinks: number;
    unchangedLinks: number;
    sources: number;
    deployedSources: number;
    preparedSources: number;
    sourceRows?: number;
  };
  changes: {
    objectTypes: OntologyBlueprintResourceChange[];
    linkTypes: OntologyBlueprintResourceChange[];
  };
  requiresGovernedUpdateConfirmation: boolean;
  warnings: string[];
};

export function parseOntologyBlueprintImport(
  text: string,
  options: {
    projectId: string;
    existingObjectTypes?: ExistingOntologyObjectType[];
    existingLinkTypes?: ExistingOntologyLinkType[];
    existingSourceMappings?: ExistingOntologySourceMapping[];
    pendingObjectTypeIds?: string[];
    pendingLinkTypeIds?: string[];
  }
): OntologyBlueprintImportPreview {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Ontology blueprint is not valid JSON.");
  }
  if (!isRecord(parsed)) throw new Error("Ontology blueprint must be a JSON object.");

  const projectId = stringValue(parsed.projectId);
  if (!projectId) throw new Error("Ontology blueprint projectId is required.");
  if (projectId !== options.projectId) {
    throw new Error(`Ontology blueprint belongs to project ${projectId}, not ${options.projectId}.`);
  }
  const policy = isRecord(parsed.policy) ? parsed.policy : {};
  if (stringValue(policy.publishMode) !== "draft_then_approval") {
    throw new Error("Ontology blueprint must use draft_then_approval publishing.");
  }
  if (policy.productionWriteback === true) {
    throw new Error("Ontology blueprint cannot enable production writeback during import.");
  }

  const objects = recordArray(parsed.objects).map(parseObject);
  const declaredLinks = recordArray(parsed.links).map(parseLink);
  if (!objects.length) throw new Error("Ontology blueprint must contain at least one object type.");
  assertUnique(objects.map((object) => object.apiName), "object type");
  assertUnique(declaredLinks.map((link) => link.apiName), "link type");
  assertUnique(objects.flatMap((object) => object.sources.map((source) => source.outputName)), "source output");

  const objectById = new Map(objects.map((object) => [object.apiName, object]));
  const links = declaredLinks.filter((link) => {
    if (!objectById.has(link.targetObject) && link.unresolvedTargetPolicy === "omit") return false;
    return true;
  });
  for (const link of links) validateLinkReferences(link, objectById);
  const omittedLinkCount = declaredLinks.length - links.length;

  const pendingObjectConflicts = collisions(objects.map((object) => object.apiName), options.pendingObjectTypeIds ?? []);
  const pendingLinkConflicts = collisions(links.map((link) => link.apiName), options.pendingLinkTypeIds ?? []);
  if (pendingObjectConflicts.length || pendingLinkConflicts.length) {
    const conflicts = [
      ...(pendingObjectConflicts.length ? [`object types: ${pendingObjectConflicts.join(", ")}`] : []),
      ...(pendingLinkConflicts.length ? [`link types: ${pendingLinkConflicts.join(", ")}`] : [])
    ];
    throw new Error(`Import conflicts with pending ontology drafts (${conflicts.join("; ")}). Resolve or reject those drafts before importing.`);
  }

  const scopedBinding = { projectId };
  const existingObjectTypes = new Map((options.existingObjectTypes ?? []).map((objectType) => [objectType.id, objectType]));
  const existingLinkTypes = new Map((options.existingLinkTypes ?? []).map((linkType) => [linkType.id, linkType]));
  const objectTypes = objects.map((object) => {
    const existing = existingObjectTypes.get(object.apiName);
    const resourceScope = ontologyImportResourceScope(existing, projectId);
    return {
      ...(existing ?? {}),
      id: object.apiName,
      name: object.displayName,
      ...(object.pluralDisplayName
        ? { pluralName: withDefaultText(existing?.pluralName, object.pluralDisplayName) }
        : existing ? {} : { pluralName: pluralizeObjectName(object.displayName) }),
      label: withDefaultText(existing?.label, object.displayName),
      ...(object.description ? { description: withDefaultText(existing?.description, object.description) } : {}),
      primaryKey: object.primaryKey,
      displayField: object.titleProperty,
      keyProperties: [object.primaryKey],
      // A blueprint declares the complete governed source binding for an object.
      // Keeping an existing source here would silently mix legacy/demo rows into
      // a governed migration whose review UI describes the source as replaced.
      dataSources: uniqueStrings(object.sources.map((source) => ontologyBlueprintDataSourceId(source, projectId))),
      lifecycleStates: existing?.lifecycleStates ?? [],
      properties: mergeOntologyProperties(existing?.properties ?? [], object.properties),
      ...(object.spatial ? { spatial: object.spatial } : {}),
      ...(object.coordinateTransforms?.length ? { coordinateTransforms: object.coordinateTransforms } : {}),
      generatedActionKinds: existing?.generatedActionKinds ?? [],
      sourceBlueprint: object.source,
      ...resourceScope
    };
  });
  const objectChanges = objectTypes.map((objectType) => objectTypeChange(objectType, existingObjectTypes.get(objectType.id)));
  const objectChangeById = new Map(objectChanges.map((change) => [change.id, change]));
  const dataSources = Array.from(new Map(objects.flatMap((object) => object.sources.map((source) => {
    const id = ontologyBlueprintDataSourceId(source, projectId);
    return [id, {
      id,
      label: source.kind === "data_connection_output"
        ? `Data Connection output ${source.resourceId}`
        : source.resourceId ? `Project pipeline ${source.resourceId}` : `${object.displayName} Pipeline output`,
      kind: source.kind,
      status: source.deploymentStatus === "deployed" ? "ready" : "partial",
      description: `${source.dataClass} source declared by ontology blueprint ${stringValue(parsed.version) || "unversioned"}`,
      evidence: [
        ...(source.file ? [source.file] : []),
        ...(source.datasetId ? [`data.gov.sg dataset ${source.datasetId}`] : []),
        ...(source.resourceId
          ? [source.kind === "data_connection_output"
            ? `data connection resource ${source.resourceId}`
            : `project pipeline ${source.resourceId}`]
          : []),
        ...(source.sourceId ? [`data connection source ${source.sourceId}`] : []),
        ...(source.syncId ? [`data connection sync ${source.syncId}`] : []),
        `deployment:${source.deploymentStatus}`
      ],
      ...ontologyImportResourceScope(existingObjectTypes.get(object.apiName), projectId)
    }];
  }))).values());
  const existingSourceMappingKeys = new Set((options.existingSourceMappings ?? []).flatMap((mapping) => [
    `id:${mapping.id}`,
    ...(mapping.targetObjectTypeId && mapping.dataSourceId && mapping.entityId
      ? [`binding:${mapping.targetObjectTypeId}:${mapping.dataSourceId}:${mapping.entityId}`]
      : [])
  ]));
  const sourceMappings = objects
    // Existing object types whose governed schema still changes must be
    // published first. On the next import they become unchanged and their
    // physical bindings can be reviewed without creating a duplicate type.
    .filter((object) => objectChangeById.get(object.apiName)?.operation !== "update")
    .flatMap((object) => object.sources.flatMap((source) => {
      const id = `${source.outputName}:${object.apiName}`;
      const dataSourceId = ontologyBlueprintDataSourceId(source, projectId);
      const bindingKey = `binding:${object.apiName}:${dataSourceId}:${source.outputName}`;
      if (existingSourceMappingKeys.has(`id:${id}`) || existingSourceMappingKeys.has(bindingKey)) return [];
      return [{
    id,
    label: `${object.displayName} source mapping`,
    description: `Blueprint-reviewed mapping from ${source.outputName} to ${object.apiName}`,
    sourceId: source.sourceId ?? source.datasetId ?? source.outputName,
    artifactId: source.syncId ?? source.file ?? source.outputName,
    entityId: source.outputName,
    dataSourceId,
    fieldFingerprint: `blueprint:${stringValue(parsed.version) || "unversioned"}:${object.apiName}:${object.properties.map((property) => property.id).join(",")}`,
    status: "review_required",
    targetObjectTypeId: object.apiName,
    primaryKeyField: object.properties.find((property) => property.id === object.primaryKey)?.sourceField ?? object.primaryKey,
    displayField: object.properties.find((property) => property.id === object.titleProperty)?.sourceField ?? object.titleProperty,
    fields: object.properties.filter((property) => property.sourceField).map((property) => ({
      sourceField: property.sourceField!,
      targetPropertyId: property.id,
      nullable: !property.required
    })),
    ...(source.recordCount !== undefined ? { rowCount: source.recordCount } : {}),
    evidence: [
      ...(source.file ? [source.file] : []),
      ...(source.sourceId ? [`data connection source ${source.sourceId}`] : []),
      ...(source.syncId ? [`data connection sync ${source.syncId}`] : []),
      `blueprint:${stringValue(parsed.version) || "unversioned"}`
    ],
    projectId,
    projectBinding: scopedBinding
  }];
    }));
  const linkTypes = links.map((link) => {
    const sourceObject = objectById.get(link.sourceObject)!;
    const targetObject = objectById.get(link.targetObject)!;
    const existing = existingLinkTypes.get(link.apiName);
    const retainedEndpoints = existing?.from === link.sourceObject && existing?.to === link.targetObject;
    const cardinality = existing?.cardinality && normalizeCardinality(existing.cardinality) === link.cardinality
      ? existing.cardinality
      : link.cardinality.replaceAll("-", "_");
    return {
      ...existing,
      id: link.apiName,
      apiName: existing?.apiName ?? link.apiName,
      label: withDefaultText(existing?.label, link.displayName),
      ...(link.description ? { description: withDefaultText(existing?.description, link.description) } : {}),
      from: link.sourceObject,
      to: link.targetObject,
      fromSide: (retainedEndpoints ? existing?.fromSide : undefined) ?? {
        objectTypeId: link.sourceObject,
        displayName: targetObject.displayName,
        pluralDisplayName: targetObject.pluralDisplayName ?? pluralizeObjectName(targetObject.displayName),
        apiName: lowerCamelApiName(link.apiName),
        visibility: "normal" as const
      },
      toSide: (retainedEndpoints ? existing?.toSide : undefined) ?? {
        objectTypeId: link.targetObject,
        displayName: sourceObject.displayName,
        pluralDisplayName: sourceObject.pluralDisplayName ?? pluralizeObjectName(sourceObject.displayName),
        apiName: `inverse${link.apiName}`,
        visibility: "normal" as const
      },
      sourceProperty: link.sourceProperty,
      targetProperty: link.targetProperty,
      cardinality,
      ...(link.joinMethod && link.joinMethod !== existing?.joinMethod
        ? { joinMethod: link.joinMethod, datasetJoin: undefined, backingObject: undefined }
        : {}),
      dataSources: existing?.dataSources ?? [],
      resolverTools: existing?.resolverTools ?? [],
      implemented: existing?.implemented ?? true,
      status: "draft",
      ...ontologyImportResourceScope(existing, projectId)
    };
  });
  const linkChanges = linkTypes.map((linkType) => linkTypeChange(linkType, existingLinkTypes.get(linkType.id)));
  const changedObjectTypes = objectTypes.filter((objectType) =>
    objectChanges.find((change) => change.id === objectType.id)?.operation !== "unchanged"
  );
  const changedLinkTypes = linkTypes.filter((linkType) =>
    linkChanges.find((change) => change.id === linkType.id)?.operation !== "unchanged"
  );
  const updatedObjectIds = objectChanges.filter((change) => change.operation === "update").map((change) => change.id);
  const updatedLinkIds = linkChanges.filter((change) => change.operation === "update").map((change) => change.id);
  const version = stringValue(parsed.version) || "unversioned";
  const storyId = stringValue(parsed.storyId);
  const projectName = stringValue(parsed.projectName);
  const title = `${projectName || "Ontology"} blueprint ${version}`;
  const sources = objects.flatMap((object) => object.sources);
  const sourceRows = sources.every((source) => source.recordCount !== undefined)
    ? sources.reduce((sum, source) => sum + (source.recordCount ?? 0), 0)
    : undefined;
  const warnings: string[] = [];
  if (omittedLinkCount) {
    warnings.push(`${omittedLinkCount} optional link type(s) were omitted because their target object types are not present in this blueprint.`);
  }
  const preparedSources = sources.filter((source) => source.deploymentStatus !== "deployed");
  if (preparedSources.length) {
    const label = preparedSources.every((source) => source.kind === "pipeline_output")
      ? "Pipeline source(s)"
      : preparedSources.every((source) => source.kind === "data_connection_output")
        ? "Data Connection source(s)"
        : "Source(s)";
    warnings.push(`${preparedSources.length} ${label} are prepared but not deployed.`);
  }
  if (updatedObjectIds.length || updatedLinkIds.length) {
    warnings.push(
      `${updatedObjectIds.length} existing object type(s) and ${updatedLinkIds.length} existing link type(s) will become project-scoped governed overlay updates.`
    );
    warnings.push("Breaking schema differences remain blocked until an explicit migration plan and resource approvals pass review.");
    if (updatedObjectIds.length) {
      const deferredSourceMappings = objects
        .filter((object) => objectChangeById.get(object.apiName)?.operation === "update")
        .reduce((count, object) => count + object.sources.length, 0);
      warnings.push(`${deferredSourceMappings} source mapping(s) for governed object upgrades are deferred until the object overlays are published.`);
    }
  }
  warnings.push("Imported resources remain read-only until action types are explicitly designed and approved.");

  return {
    draft: {
      id: storyId || `ontology-blueprint-${version}`,
      title,
      payload: {
        projectId,
        projectBinding: scopedBinding,
        blueprintVersion: version,
        ...(storyId ? { storyId } : {}),
        importPolicy: policy,
        dataSources,
        sourceMappings,
        importOperations: {
          createdObjectTypeIds: objectChanges.filter((change) => change.operation === "create").map((change) => change.id),
          updatedObjectTypeIds: updatedObjectIds,
          unchangedObjectTypeIds: objectChanges.filter((change) => change.operation === "unchanged").map((change) => change.id),
          createdLinkTypeIds: linkChanges.filter((change) => change.operation === "create").map((change) => change.id),
          updatedLinkTypeIds: updatedLinkIds,
          unchangedLinkTypeIds: linkChanges.filter((change) => change.operation === "unchanged").map((change) => change.id)
        },
        objectTypes: changedObjectTypes,
        links: changedLinkTypes
      }
    },
    summary: {
      objects: objects.length,
      createdObjects: objectChanges.filter((change) => change.operation === "create").length,
      updatedObjects: updatedObjectIds.length,
      unchangedObjects: objectChanges.filter((change) => change.operation === "unchanged").length,
      properties: objects.reduce((sum, object) => sum + object.properties.length, 0),
      links: links.length,
      createdLinks: linkChanges.filter((change) => change.operation === "create").length,
      updatedLinks: updatedLinkIds.length,
      unchangedLinks: linkChanges.filter((change) => change.operation === "unchanged").length,
      sources: sources.length,
      deployedSources: sources.length - preparedSources.length,
      preparedSources: preparedSources.length,
      ...(sourceRows !== undefined ? { sourceRows } : {})
    },
    changes: {
      objectTypes: objectChanges,
      linkTypes: linkChanges
    },
    requiresGovernedUpdateConfirmation: Boolean(updatedObjectIds.length || updatedLinkIds.length),
    warnings
  };
}

function mergeOntologyProperties(
  existing: NonNullable<ExistingOntologyObjectType["properties"]>,
  imported: BlueprintProperty[]
): NonNullable<ExistingOntologyObjectType["properties"]> {
  const importedById = new Map(imported.map((property) => [property.id, property]));
  return [
    ...existing.map((property) => {
      const next = importedById.get(property.id);
      if (!next) return property;
      importedById.delete(property.id);
      return {
        ...property,
        ...next,
        ...(next.label ? { label: withDefaultText(property.label, next.label) } : {}),
        ...(next.description ? { description: withDefaultText(property.description, next.description) } : {}),
        type: property.type ?? next.type,
        required: property.required ?? next.required
      };
    }),
    ...[...importedById.values()].map((property) => ({ ...property, label: property.label ?? property.id }))
  ];
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values)];
}

function lowerCamelApiName(value: string): string {
  return value ? `${value[0]!.toLowerCase()}${value.slice(1)}` : "linkedObject";
}

function ontologyImportResourceScope(
  existing: Pick<ExistingOntologyObjectType, "projectId" | "resourceId" | "resourceType" | "resourceName" | "projectBinding"> | undefined,
  projectId: string
) {
  const binding = {
    projectId: existing?.projectBinding?.projectId ?? existing?.projectId ?? projectId,
    ...(existing?.projectBinding?.resourceId ?? existing?.resourceId
      ? { resourceId: existing?.projectBinding?.resourceId ?? existing?.resourceId }
      : {}),
    ...(existing?.projectBinding?.resourceType ?? existing?.resourceType
      ? { resourceType: existing?.projectBinding?.resourceType ?? existing?.resourceType }
      : {}),
    ...(existing?.projectBinding?.resourceName ?? existing?.resourceName
      ? { resourceName: existing?.projectBinding?.resourceName ?? existing?.resourceName }
      : {})
  };
  return {
    ...binding,
    projectBinding: binding
  };
}

function objectTypeChange(
  next: ExistingOntologyObjectType & {
    primaryKey: string;
    displayField: string;
    dataSources: string[];
    properties: NonNullable<ExistingOntologyObjectType["properties"]>;
  },
  previous?: ExistingOntologyObjectType
): OntologyBlueprintResourceChange {
  if (!previous) return { id: next.id, operation: "create" };
  const previousProperties = new Map((previous.properties ?? []).map((property) => [property.id, property]));
  const nextProperties = new Map(next.properties.map((property) => [property.id, property]));
  const addedProperties = next.properties.filter((property) => !previousProperties.has(property.id)).map((property) => property.id);
  const removedProperties = (previous.properties ?? []).filter((property) => !nextProperties.has(property.id)).map((property) => property.id);
  const changedProperties = next.properties.filter((property) => {
    const current = previousProperties.get(property.id);
    return current && (
      normalizePropertyType(current.type) !== normalizePropertyType(property.type)
      || Boolean(current.required) !== Boolean(property.required)
      || stringValue(current.sourceField) !== stringValue(property.sourceField)
      || !sameStrings(current.renderHints ?? [], property.renderHints ?? [])
      || defaultText(current.label) !== defaultText(property.label)
      || defaultText(current.description) !== defaultText(property.description)
    );
  }).map((property) => property.id);
  const primaryKeyChanged = stringValue(previous.primaryKey) !== next.primaryKey;
  const displayFieldChanged = stringValue(previous.displayField) !== next.displayField;
  const dataSourcesChanged = !sameStrings(previous.dataSources ?? [], next.dataSources);
  const spatialChanged = JSON.stringify(previous.spatial ?? null) !== JSON.stringify(next.spatial ?? null);
  const coordinateTransformsChanged = JSON.stringify(previous.coordinateTransforms ?? [])
    !== JSON.stringify(next.coordinateTransforms ?? []);
  const metadataChanged = defaultText(previous.label ?? previous.name) !== defaultText(next.label)
    || defaultText(previous.pluralName) !== defaultText(next.pluralName)
    || defaultText(previous.description) !== defaultText(next.description);
  const operation = addedProperties.length
    || removedProperties.length
    || changedProperties.length
    || primaryKeyChanged
    || displayFieldChanged
    || dataSourcesChanged
    || spatialChanged
    || coordinateTransformsChanged
    || metadataChanged
    ? "update"
    : "unchanged";
  return {
    id: next.id,
    operation,
    ...(addedProperties.length ? { addedProperties } : {}),
    ...(removedProperties.length ? { removedProperties } : {}),
    ...(changedProperties.length ? { changedProperties } : {}),
    ...(primaryKeyChanged ? { primaryKeyChanged } : {}),
    ...(displayFieldChanged ? { displayFieldChanged } : {}),
    ...(dataSourcesChanged ? { dataSourcesChanged } : {}),
    ...(spatialChanged ? { spatialChanged } : {}),
    ...(coordinateTransformsChanged ? { coordinateTransformsChanged } : {})
  };
}

function linkTypeChange(
  next: ExistingOntologyLinkType,
  previous?: ExistingOntologyLinkType
): OntologyBlueprintResourceChange {
  if (!previous) return { id: next.id, operation: "create" };
  const unchanged = stringValue(previous.from) === next.from
    && stringValue(previous.to) === next.to
    && stringValue(previous.sourceProperty) === next.sourceProperty
    && stringValue(previous.targetProperty) === next.targetProperty
    && normalizeCardinality(previous.cardinality) === normalizeCardinality(next.cardinality)
    && (previous.joinMethod ?? "foreign_key") === (next.joinMethod ?? "foreign_key")
    && defaultText(previous.label) === defaultText(next.label)
    && defaultText(previous.description) === defaultText(next.description);
  return { id: next.id, operation: unchanged ? "unchanged" : "update" };
}

function defaultText(value: LocalizedText | undefined): string {
  return stringValue(typeof value === "string" ? value : value?.default);
}

function withDefaultText(previous: LocalizedText | undefined, value: string): LocalizedText {
  return typeof previous === "object" && previous ? { ...previous, default: value } : value;
}

function sameStrings(left: string[], right: string[]): boolean {
  return JSON.stringify([...left].sort()) === JSON.stringify([...right].sort());
}

function normalizePropertyType(value: unknown): string {
  return stringValue(value).toLowerCase();
}

function normalizeCardinality(value: unknown): string {
  return stringValue(value).toLowerCase().replaceAll("_", "-");
}

function parseObject(value: Record<string, unknown>): BlueprintObject {
  const apiName = stringValue(value.apiName);
  if (!OBJECT_ID_PATTERN.test(apiName)) throw new Error(`Invalid stable object API name: ${apiName || "(missing)"}.`);
  const displayName = stringValue(value.displayName);
  if (!displayName) throw new Error(`${apiName} displayName is required.`);
  const derivedPropertyIds = new Set(recordArray(value.coordinateTransforms).flatMap((transform) => {
    const target = isRecord(transform.target) ? transform.target : {};
    return [stringValue(target.longitudePropertyId), stringValue(target.latitudePropertyId)].filter(Boolean);
  }));
  const properties = recordArray(value.properties).map((property) => parseProperty(apiName, property, derivedPropertyIds));
  if (!properties.length) throw new Error(`${apiName} must define at least one property.`);
  assertUnique(properties.map((property) => property.id), `${apiName} property`);
  const propertyIds = new Set(properties.map((property) => property.id));
  const primaryKey = stringValue(value.primaryKey);
  const titleProperty = stringValue(value.titleProperty);
  if (!propertyIds.has(primaryKey)) throw new Error(`${apiName} primary key ${primaryKey || "(missing)"} is not defined.`);
  if (!propertyIds.has(titleProperty)) throw new Error(`${apiName} title property ${titleProperty || "(missing)"} is not defined.`);
  const generatedActionKinds = stringArray(value.generatedActionKinds);
  if (generatedActionKinds.length) throw new Error(`${apiName} must remain read-only in the initial import.`);
  const sourceDeclarations = recordArray(value.sources).length
    ? recordArray(value.sources)
    : [value.source];
  const sources = sourceDeclarations.flatMap((source) => parseSources(apiName, source));
  const source = sources[0];
  const spatial = parseSpatial(apiName, value.spatial, properties);
  const coordinateTransforms = parseCoordinateTransforms(apiName, value.coordinateTransforms, properties, spatial);
  return {
    apiName,
    displayName,
    ...(stringValue(value.pluralDisplayName) ? { pluralDisplayName: stringValue(value.pluralDisplayName) } : {}),
    ...(stringValue(value.description) ? { description: stringValue(value.description) } : {}),
    primaryKey,
    titleProperty,
    generatedActionKinds,
    source,
    sources,
    properties,
    ...(spatial ? { spatial } : {}),
    ...(coordinateTransforms.length ? { coordinateTransforms } : {})
  };
}

function parseProperty(objectId: string, value: Record<string, unknown>, derivedPropertyIds: ReadonlySet<string>): BlueprintProperty {
  const id = stringValue(value.id);
  if (!PROPERTY_ID_PATTERN.test(id)) throw new Error(`${objectId} has invalid property ID ${id || "(missing)"}.`);
  const type = stringValue(value.type);
  if (!PROPERTY_TYPES.has(type)) throw new Error(`${objectId}.${id} has unsupported type ${type || "(missing)"}.`);
  const sourceField = stringValue(value.sourceField);
  if (!sourceField && !derivedPropertyIds.has(id) && !stringValue(value.expression) && !Object.hasOwn(value, "constant")) {
    throw new Error(`${objectId}.${id} has no source field, expression, or constant.`);
  }
  const renderHints = stringArray(value.renderHints);
  const invalidRenderHints = renderHints.filter((hint) => !ontologyPropertyRenderHints.includes(hint as OntologyPropertyRenderHint));
  if (invalidRenderHints.length) {
    throw new Error(`${objectId}.${id} has unsupported render hints: ${invalidRenderHints.join(", ")}.`);
  }
  return {
    id,
    ...(stringValue(value.label) ? { label: stringValue(value.label) } : {}),
    type,
    required: value.required === true,
    ...(sourceField ? { sourceField } : {}),
    ...(stringValue(value.description) ? { description: stringValue(value.description) } : {}),
    ...(renderHints.length ? { renderHints: uniqueStrings(renderHints) as OntologyPropertyRenderHint[] } : {})
  };
}

function parseCoordinateTransforms(
  objectId: string,
  value: unknown,
  properties: BlueprintProperty[],
  spatial: PlatformObjectSpatialProjection | undefined
): OntologyCoordinateTransformDefinition[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error(`${objectId} coordinateTransforms must be an array.`);
  const propertyById = new Map(properties.map((property) => [property.id, property]));
  const pointPairs = new Set((spatial?.pointBindings ?? []).map((binding) =>
    `${binding.longitudePropertyId}\u0000${binding.latitudePropertyId}`
  ));
  const transforms = recordArray(value).map((transform): OntologyCoordinateTransformDefinition => {
    const id = stringValue(transform.id);
    const source = isRecord(transform.source) ? transform.source : {};
    const target = isRecord(transform.target) ? transform.target : {};
    const sourceSrid = numberValue(source.srid);
    const proj4Definition = stringValue(source.proj4Definition);
    const eastingPropertyId = stringValue(source.eastingPropertyId);
    const northingPropertyId = stringValue(source.northingPropertyId);
    const longitudePropertyId = stringValue(target.longitudePropertyId);
    const latitudePropertyId = stringValue(target.latitudePropertyId);
    if (!id || !LINK_ID_PATTERN.test(id)) throw new Error(`${objectId} has invalid coordinate transform ID ${id || "(missing)"}.`);
    if (stringValue(transform.kind) !== "projected_point") throw new Error(`${objectId} coordinate transform ${id} must use projected_point.`);
    if (!Number.isInteger(sourceSrid) || (sourceSrid ?? 0) <= 0) throw new Error(`${objectId} coordinate transform ${id} requires a positive source SRID.`);
    if (stringValue(source.axisOrder) !== "easting_northing") throw new Error(`${objectId} coordinate transform ${id} requires easting_northing source axes.`);
    if (!proj4Definition.startsWith("+proj=") || proj4Definition.length > 2_048 || /\+init\s*=|[\r\n]/iu.test(proj4Definition)) {
      throw new Error(`${objectId} coordinate transform ${id} has an invalid proj4 definition.`);
    }
    if (numberValue(target.srid) !== 4326 || stringValue(target.axisOrder) !== "longitude_latitude") {
      throw new Error(`${objectId} coordinate transform ${id} target must use WGS84 longitude/latitude.`);
    }
    for (const propertyId of [eastingPropertyId, northingPropertyId, longitudePropertyId, latitudePropertyId]) {
      const property = propertyById.get(propertyId);
      if (!property || !ontologyPropertyTypeIsNumeric(property.type)) {
        throw new Error(`${objectId} coordinate transform ${id} requires numeric property ${propertyId || "(missing)"}.`);
      }
    }
    if (!pointPairs.has(`${longitudePropertyId}\u0000${latitudePropertyId}`)) {
      throw new Error(`${objectId} coordinate transform ${id} target must be published by a spatial point binding.`);
    }
    return {
      id,
      kind: "projected_point",
      source: {
        srid: sourceSrid!,
        proj4Definition,
        eastingPropertyId,
        northingPropertyId,
        axisOrder: "easting_northing"
      },
      target: {
        srid: 4326,
        longitudePropertyId,
        latitudePropertyId,
        axisOrder: "longitude_latitude"
      }
    };
  });
  assertUnique(transforms.map((transform) => transform.id), `${objectId} coordinate transform`);
  assertUnique(transforms.map((transform) =>
    `${transform.target.longitudePropertyId}\u0000${transform.target.latitudePropertyId}`
  ), `${objectId} coordinate transform target`);
  return transforms;
}

function parseSpatial(
  objectId: string,
  value: unknown,
  properties: BlueprintProperty[]
): PlatformObjectSpatialProjection | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isRecord(value)) throw new Error(`${objectId} spatial configuration must be an object.`);
  const propertyById = new Map(properties.map((property) => [property.id, property]));
  const pointBindings = recordArray(value.pointBindings).map((binding) => {
    const bindingId = stringValue(binding.bindingId);
    const longitudePropertyId = stringValue(binding.longitudePropertyId);
    const latitudePropertyId = stringValue(binding.latitudePropertyId);
    if (!bindingId || !LINK_ID_PATTERN.test(bindingId)) {
      throw new Error(`${objectId} has invalid spatial point binding ID ${bindingId || "(missing)"}.`);
    }
    const longitudeProperty = propertyById.get(longitudePropertyId);
    const latitudeProperty = propertyById.get(latitudePropertyId);
    if (!longitudeProperty || !latitudeProperty) {
      throw new Error(`${objectId} spatial point binding ${bindingId} references unknown coordinate properties.`);
    }
    if (!ontologyPropertyTypeIsNumeric(longitudeProperty.type) || !ontologyPropertyTypeIsNumeric(latitudeProperty.type)) {
      throw new Error(`${objectId} spatial point binding ${bindingId} requires numeric longitude and latitude properties.`);
    }
    const spatialReference = parseSpatialReference(objectId, bindingId, binding.spatialReference);
    return {
      bindingId,
      longitudePropertyId,
      latitudePropertyId,
      ...(spatialReference ? { spatialReference } : {})
    };
  });
  assertUnique(pointBindings.map((binding) => binding.bindingId), `${objectId} spatial binding`);
  const propertyPairs = pointBindings.map((binding) => `${binding.longitudePropertyId}\u0000${binding.latitudePropertyId}`);
  assertUnique(propertyPairs, `${objectId} spatial coordinate pair`);
  return { pointBindings };
}

function parseSpatialReference(objectId: string, bindingId: string, value: unknown) {
  if (value === undefined || value === null) return undefined;
  if (!isRecord(value)) {
    throw new Error(`${objectId} spatial point binding ${bindingId} has an invalid spatialReference.`);
  }
  const srid = numberValue(value.srid);
  const axisOrder = stringValue(value.axisOrder);
  if (srid !== 4326 || axisOrder !== "longitude_latitude") {
    throw new Error(`${objectId} spatial point binding ${bindingId} must use WGS84 longitude/latitude.`);
  }
  return { srid, axisOrder: "longitude_latitude" as const };
}

function parseSources(objectId: string, value: unknown): BlueprintSource[] {
  if (!isRecord(value)) throw new Error(`${objectId} source is required.`);
  const kind = stringValue(value.kind);
  const outputName = stringValue(value.outputName);
  const outputNames = stringArray(value.outputNames);
  const deploymentStatus = stringValue(value.deploymentStatus);
  const dataClass = stringValue(value.dataClass);
  if (!new Set(["pipeline_output", "data_connection_output"]).has(kind)) {
    throw new Error(`${objectId} source must be a pipeline_output or data_connection_output.`);
  }
  if (outputName && outputNames.length) {
    throw new Error(`${objectId} source must use outputName or outputNames, not both.`);
  }
  const declaredOutputNames = outputName ? [outputName] : outputNames;
  if (!declaredOutputNames.length) throw new Error(`${objectId} source outputName or outputNames is required.`);
  assertUnique(declaredOutputNames, `${objectId} source output`);
  if (!["deployed", "prepared_not_deployed"].includes(deploymentStatus)) {
    throw new Error(`${objectId} has invalid source deploymentStatus ${deploymentStatus || "(missing)"}.`);
  }
  if (!["synthetic", "public", "governed", "licensed", "production"].includes(dataClass)) {
    throw new Error(`${objectId} has invalid source dataClass ${dataClass || "(missing)"}.`);
  }
  const recordCount = numberValue(value.recordCount);
  if (declaredOutputNames.length > 1 && recordCount !== undefined) {
    throw new Error(`${objectId} source with outputNames must declare per-output record counts using separate sources.`);
  }
  const resourceId = stringValue(value.resourceId);
  const sourceId = stringValue(value.sourceId);
  const syncId = stringValue(value.syncId);
  if (kind === "data_connection_output" && !resourceId) {
    throw new Error(`${objectId} data_connection_output requires the materialized resourceId.`);
  }
  if (kind === "data_connection_output" && resourceId?.startsWith("source-mirror:")) {
    throw new Error(
      `${objectId} data_connection_output resourceId must identify the materialized project dataset resource, not a source mirror run.`
    );
  }
  if (kind === "data_connection_output" && !sourceId) {
    throw new Error(`${objectId} data_connection_output requires the configured sourceId.`);
  }
  if (kind === "data_connection_output" && !syncId) {
    throw new Error(`${objectId} data_connection_output requires the completed syncId.`);
  }
  const sharedSource = {
    kind,
    ...(resourceId ? { resourceId } : {}),
    ...(stringValue(value.file) ? { file: stringValue(value.file) } : {}),
    ...(sourceId ? { sourceId } : {}),
    ...(syncId ? { syncId } : {}),
    deploymentStatus,
    dataClass,
    ...(stringValue(value.datasetId) ? { datasetId: stringValue(value.datasetId) } : {}),
    ...(recordCount !== undefined ? { recordCount } : {})
  };
  return declaredOutputNames.map((declaredOutputName) => ({
    ...sharedSource,
    outputName: declaredOutputName
  }));
}

function ontologyBlueprintDataSourceId(source: BlueprintSource, projectId: string): string {
  return source.resourceId
    ? `dataset:${encodeURIComponent(projectId)}:${encodeURIComponent(source.resourceId)}`
    : source.outputName;
}

function parseLink(value: Record<string, unknown>): BlueprintLink {
  const apiName = stringValue(value.apiName);
  if (!LINK_ID_PATTERN.test(apiName)) throw new Error(`Invalid link API name: ${apiName || "(missing)"}.`);
  const cardinality = stringValue(value.cardinality);
  if (!CARDINALITIES.has(cardinality)) throw new Error(`${apiName} has invalid cardinality ${cardinality || "(missing)"}.`);
  const joinMethod = stringValue(value.joinMethod);
  if (joinMethod && joinMethod !== "foreign_key" && joinMethod !== "property") {
    throw new Error(`${apiName} has invalid joinMethod ${joinMethod}.`);
  }
  const unresolvedTargetPolicy = stringValue(value.unresolvedTargetPolicy);
  if (unresolvedTargetPolicy && unresolvedTargetPolicy !== "omit") {
    throw new Error(`${apiName} has invalid unresolvedTargetPolicy ${unresolvedTargetPolicy}.`);
  }
  return {
    apiName,
    displayName: stringValue(value.displayName) || apiName,
    ...(stringValue(value.description) ? { description: stringValue(value.description) } : {}),
    ...(joinMethod ? { joinMethod: joinMethod as BlueprintLink["joinMethod"] } : {}),
    sourceObject: stringValue(value.sourceObject),
    sourceProperty: stringValue(value.sourceProperty),
    targetObject: stringValue(value.targetObject),
    targetProperty: stringValue(value.targetProperty),
    cardinality,
    ...(unresolvedTargetPolicy === "omit" ? { unresolvedTargetPolicy } : {})
  };
}

function validateLinkReferences(link: BlueprintLink, objectById: Map<string, BlueprintObject>): void {
  const source = objectById.get(link.sourceObject);
  const target = objectById.get(link.targetObject);
  if (!source) throw new Error(`${link.apiName} references unknown source object ${link.sourceObject || "(missing)"}.`);
  if (!target) throw new Error(`${link.apiName} references unknown target object ${link.targetObject || "(missing)"}.`);
  if (!source.properties.some((property) => property.id === link.sourceProperty)) {
    throw new Error(`${link.apiName} references unknown source property ${link.sourceObject}.${link.sourceProperty || "(missing)"}.`);
  }
  if (!target.properties.some((property) => property.id === link.targetProperty)) {
    throw new Error(`${link.apiName} references unknown target property ${link.targetObject}.${link.targetProperty || "(missing)"}.`);
  }
}

function assertUnique(values: string[], label: string): void {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) throw new Error(`Ontology blueprint contains duplicate ${label} id ${value}.`);
    seen.add(value);
  }
}

function collisions(imported: string[], existing: string[]): string[] {
  const current = new Set(existing.map((value) => value.trim()).filter(Boolean));
  return imported.filter((value) => current.has(value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function recordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean) : [];
}

function numberValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined;
}
