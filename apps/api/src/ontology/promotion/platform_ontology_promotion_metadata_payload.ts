import type { OntologyObjectTypeDefinition, OntologyPropertyDefinition } from "#shared/ontology";
import { ontologyPropertyTypeIsNumeric } from "#shared/ontology";
import { ontologyCoordinateTransformValidationIssues } from "../../platform/objects/spatial/platform_ontology_coordinate_transform.js";
import { isRecord, numberValue, stringArray, stringValue, uniqueStrings } from "./platform_ontology_payload_primitives.js";
import type { PlatformOntologyPromotionValidationIssue } from "./platform_ontology_promotion_contract.js";
import { issue } from "./platform_ontology_promotion_issues.js";

export function coordinateTransformsFromPayload(
  value: unknown,
  properties: OntologyPropertyDefinition[],
  spatial: OntologyObjectTypeDefinition["spatial"] | undefined,
  issues: PlatformOntologyPromotionValidationIssue[],
  objectTypeId: string
): NonNullable<OntologyObjectTypeDefinition["coordinateTransforms"]> {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} coordinateTransforms must be an array.`));
    return [];
  }
  const propertyById = new Map(properties.map((property) => [property.id, property]));
  const pointPairs = new Set((spatial?.pointBindings ?? []).map((binding) =>
    `${binding.longitudePropertyId}\u0000${binding.latitudePropertyId}`
  ));
  const transforms: NonNullable<OntologyObjectTypeDefinition["coordinateTransforms"]> = [];
  for (const rawTransform of value) {
    const transform = isRecord(rawTransform) ? rawTransform : undefined;
    const source = transform && isRecord(transform.source) ? transform.source : undefined;
    const target = transform && isRecord(transform.target) ? transform.target : undefined;
    const candidate: NonNullable<OntologyObjectTypeDefinition["coordinateTransforms"]>[number] = {
      id: stringValue(transform?.id) ?? "",
      kind: "projected_point",
      source: {
        srid: numberValue(source?.srid) ?? 0,
        proj4Definition: stringValue(source?.proj4Definition) ?? "",
        eastingPropertyId: stringValue(source?.eastingPropertyId) ?? "",
        northingPropertyId: stringValue(source?.northingPropertyId) ?? "",
        axisOrder: stringValue(source?.axisOrder) as "easting_northing"
      },
      target: {
        srid: numberValue(target?.srid) as 4326,
        longitudePropertyId: stringValue(target?.longitudePropertyId) ?? "",
        latitudePropertyId: stringValue(target?.latitudePropertyId) ?? "",
        axisOrder: stringValue(target?.axisOrder) as "longitude_latitude"
      }
    };
    const validation = ontologyCoordinateTransformValidationIssues([candidate]);
    for (const message of validation) issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId}: ${message}`));
    const coordinatePropertyIds = [
      candidate.source.eastingPropertyId,
      candidate.source.northingPropertyId,
      candidate.target.longitudePropertyId,
      candidate.target.latitudePropertyId
    ];
    for (const propertyId of coordinatePropertyIds) {
      const property = propertyById.get(propertyId);
      if (!property || !ontologyPropertyTypeIsNumeric(property.type)) {
        issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} coordinate transform ${candidate.id || "(missing)"} requires numeric property ${propertyId || "(missing)"}.`));
      }
    }
    const targetPair = `${candidate.target.longitudePropertyId}\u0000${candidate.target.latitudePropertyId}`;
    if (!pointPairs.has(targetPair)) {
      issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} coordinate transform ${candidate.id || "(missing)"} target must be published by a spatial point binding.`));
    }
    if (!validation.length && coordinatePropertyIds.every((propertyId) =>
      propertyById.has(propertyId) && ontologyPropertyTypeIsNumeric(propertyById.get(propertyId)!.type)
    ) && pointPairs.has(targetPair)) transforms.push(candidate);
  }
  return transforms;
}

export function eventMetadataFromPayload(
  value: unknown,
  properties: OntologyPropertyDefinition[],
  issues: PlatformOntologyPromotionValidationIssue[],
  objectTypeId: string
): OntologyObjectTypeDefinition["event"] | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) {
    issues.push(issue(
      "error",
      "objectTypes",
      objectTypeId,
      `Object type ${objectTypeId} event capability must be an object.`
    ));
    return undefined;
  }
  const startTimePropertyId = stringValue(value.startTimePropertyId);
  const endTimePropertyId = stringValue(value.endTimePropertyId);
  const intentPropertyId = stringValue(value.intentPropertyId);
  if (!startTimePropertyId) {
    issues.push(issue(
      "error",
      "objectTypes",
      objectTypeId,
      `Object type ${objectTypeId} event capability requires a start time property.`
    ));
    return undefined;
  }
  const propertiesById = new Map(properties.map((property) => [property.id, property]));
  for (const [role, propertyId] of [
    ["start time", startTimePropertyId],
    ...(endTimePropertyId ? [["end time", endTimePropertyId] as const] : [])
  ] as const) {
    const property = propertiesById.get(propertyId);
    if (!property || (property.type !== "timestamp" && property.type !== "datetime")) {
      issues.push(issue(
        "error",
        "objectTypes",
        objectTypeId,
        `Object type ${objectTypeId} event ${role} must reference a timestamp property.`
      ));
    }
  }
  if (intentPropertyId && !propertiesById.has(intentPropertyId)) {
    issues.push(issue(
      "error",
      "objectTypes",
      objectTypeId,
      `Object type ${objectTypeId} event intent references unknown property ${intentPropertyId}.`
    ));
  }
  return {
    startTimePropertyId,
    ...(endTimePropertyId ? { endTimePropertyId } : {}),
    ...(intentPropertyId ? { intentPropertyId } : {})
  };
}

export function sourceBlueprintFromPayload(
  value: unknown,
  dataSourceIds: string[],
  properties: OntologyPropertyDefinition[],
  issues: PlatformOntologyPromotionValidationIssue[],
  objectTypeId: string
): OntologyObjectTypeDefinition["sourceBlueprint"] | undefined {
  if (!isRecord(value)) return undefined;
  const policy = isRecord(value.userEditPolicy) ? value.userEditPolicy : undefined;
  if (!policy) return { ...value };
  const knownDataSources = new Set(dataSourceIds);
  const knownProperties = new Set(properties.map((property) => property.id));
  const seenDataSources = new Set<string>();
  const conflictResolution = (Array.isArray(policy.conflictResolution) ? policy.conflictResolution : [])
    .flatMap((candidate) => {
      if (!isRecord(candidate)) return [];
      const dataSourceId = stringValue(candidate.dataSourceId);
      const strategy = candidate.strategy;
      const propertyIds = stringArray(candidate.propertyIds);
      if (!dataSourceId || (strategy !== "apply_user_edits" && strategy !== "apply_most_recent")) {
        issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} has an invalid user edit conflict resolution.`));
        return [];
      }
      const normalizedStrategy: "apply_user_edits" | "apply_most_recent" = strategy;
      if (seenDataSources.has(dataSourceId)) {
        issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} configures user edit conflict resolution more than once for ${dataSourceId}.`));
      }
      if (!knownDataSources.has(dataSourceId)) {
        issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} user edit policy references unknown datasource ${dataSourceId}.`));
      }
      for (const propertyId of propertyIds) {
        if (!knownProperties.has(propertyId)) {
          issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} user edit policy references unknown property ${propertyId}.`));
        }
      }
      seenDataSources.add(dataSourceId);
      return [{ dataSourceId, propertyIds: uniqueStrings(propertyIds), strategy: normalizedStrategy }];
    });
  return {
    ...value,
    userEditPolicy: {
      historyEnabled: policy.historyEnabled === true,
      storeAllProperties: policy.storeAllProperties === true,
      requireActionLogs: policy.requireActionLogs === true,
      conflictResolution
    }
  };
}

export function spatialProjectionFromPayload(
  value: unknown,
  properties: OntologyPropertyDefinition[],
  timeSeriesProperties: NonNullable<OntologyObjectTypeDefinition["timeSeriesProperties"]>,
  issues: PlatformOntologyPromotionValidationIssue[],
  objectTypeId: string
): OntologyObjectTypeDefinition["spatial"] | undefined {
  if (value === undefined) return undefined;
  const record = isRecord(value) ? value : undefined;
  const rawBindings = record && Array.isArray(record.pointBindings) ? record.pointBindings : [];
  const rawTrackBindings = record && Array.isArray(record.trackBindings) ? record.trackBindings : [];
  const rawShapeBindings = record && Array.isArray(record.shapeBindings) ? record.shapeBindings : [];
  const rawH3Bindings = record && Array.isArray(record.h3Bindings) ? record.h3Bindings : [];
  const radiusPropertyId = stringValue(record?.radiusPropertyId);
  if (!rawBindings.length && !rawTrackBindings.length && !rawShapeBindings.length && !rawH3Bindings.length && !radiusPropertyId) {
    issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} spatial projection requires pointBindings, trackBindings, shapeBindings, h3Bindings, or a radius property.`));
    return undefined;
  }
  const propertyById = new Map(properties.map((property) => [property.id, property]));
  const propertyIds = new Set(propertyById.keys());
  const bindingIds = new Set<string>();
  const propertyPairs = new Set<string>();
  const pointBindings: NonNullable<OntologyObjectTypeDefinition["spatial"]>["pointBindings"] = [];
  for (const rawBinding of rawBindings) {
    const binding = isRecord(rawBinding) ? rawBinding : undefined;
    const bindingId = stringValue(binding?.bindingId);
    const longitudePropertyId = stringValue(binding?.longitudePropertyId);
    const latitudePropertyId = stringValue(binding?.latitudePropertyId);
    if (!bindingId || !longitudePropertyId || !latitudePropertyId) {
      issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} has an incomplete spatial point binding.`));
      continue;
    }
    const propertyPair = `${longitudePropertyId}\u0000${latitudePropertyId}`;
    if (bindingIds.has(bindingId) || propertyPairs.has(propertyPair)) {
      issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} has a duplicate spatial point binding.`));
      continue;
    }
    bindingIds.add(bindingId);
    propertyPairs.add(propertyPair);
    if (!propertyIds.has(longitudePropertyId) || !propertyIds.has(latitudePropertyId)) {
      issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} spatial binding ${bindingId} references unknown coordinate properties.`));
      continue;
    }
    const reference = binding && isRecord(binding.spatialReference) ? binding.spatialReference : undefined;
    const srid = reference?.srid === undefined ? 4326 : numberValue(reference.srid);
    const axisOrder = reference?.axisOrder === undefined ? "longitude_latitude" : stringValue(reference.axisOrder);
    if (srid !== 4326 || axisOrder !== "longitude_latitude") {
      issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} spatial binding ${bindingId} must use WGS84 longitude/latitude.`));
      continue;
    }
    pointBindings.push({
      bindingId,
      longitudePropertyId,
      latitudePropertyId,
      ...((
        propertyById.get(longitudePropertyId)?.renderHints?.includes("searchable") === true
        && propertyById.get(latitudePropertyId)?.renderHints?.includes("searchable") === true
      ) ? { searchable: true } : {}),
      spatialReference: { srid: 4326, axisOrder: "longitude_latitude" }
    });
  }
  const timeSeriesPropertyIds = new Set(timeSeriesProperties.map((property) => property.propertyId));
  const trackBindings: NonNullable<
    NonNullable<OntologyObjectTypeDefinition["spatial"]>["trackBindings"]
  > = [];
  for (const rawBinding of rawTrackBindings) {
    const binding = isRecord(rawBinding) ? rawBinding : undefined;
    const bindingId = stringValue(binding?.bindingId);
    const latitudeTimeSeriesPropertyId = stringValue(binding?.latitudeTimeSeriesPropertyId);
    const longitudeTimeSeriesPropertyId = stringValue(binding?.longitudeTimeSeriesPropertyId);
    if (!bindingId || !latitudeTimeSeriesPropertyId || !longitudeTimeSeriesPropertyId) {
      issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} has an incomplete spatial track binding.`));
      continue;
    }
    if (bindingIds.has(bindingId)) {
      issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} has a duplicate spatial binding id.`));
      continue;
    }
    bindingIds.add(bindingId);
    if (
      !timeSeriesPropertyIds.has(latitudeTimeSeriesPropertyId)
      || !timeSeriesPropertyIds.has(longitudeTimeSeriesPropertyId)
    ) {
      issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} track binding ${bindingId} references unpublished time-series properties.`));
      continue;
    }
    trackBindings.push({
      bindingId,
      latitudeTimeSeriesPropertyId,
      longitudeTimeSeriesPropertyId,
      spatialReference: { srid: 4326, axisOrder: "longitude_latitude" }
    });
  }
  const shapeBindings: NonNullable<
    NonNullable<OntologyObjectTypeDefinition["spatial"]>["shapeBindings"]
  > = [];
  for (const rawBinding of rawShapeBindings) {
    const binding = isRecord(rawBinding) ? rawBinding : undefined;
    const bindingId = stringValue(binding?.bindingId);
    const propertyId = stringValue(binding?.propertyId);
    if (!bindingId || !propertyId) {
      issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} has an incomplete spatial shape binding.`));
      continue;
    }
    if (bindingIds.has(bindingId)) {
      issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} has a duplicate spatial binding id.`));
      continue;
    }
    bindingIds.add(bindingId);
    if (!propertyIds.has(propertyId)) {
      issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} shape binding ${bindingId} references an unknown property.`));
      continue;
    }
    const reference = binding && isRecord(binding.spatialReference) ? binding.spatialReference : undefined;
    const srid = reference?.srid === undefined ? 4326 : numberValue(reference.srid);
    const axisOrder = reference?.axisOrder === undefined ? "longitude_latitude" : stringValue(reference.axisOrder);
    if (srid !== 4326 || axisOrder !== "longitude_latitude") {
      issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} shape binding ${bindingId} must use WGS84 longitude/latitude.`));
      continue;
    }
    shapeBindings.push({
      bindingId,
      propertyId,
      ...(propertyById.get(propertyId)?.renderHints?.includes("searchable") === true
        ? { searchable: true }
        : {}),
      spatialReference: { srid: 4326, axisOrder: "longitude_latitude" }
    });
  }
  const h3Bindings: NonNullable<
    NonNullable<OntologyObjectTypeDefinition["spatial"]>["h3Bindings"]
  > = [];
  for (const rawBinding of rawH3Bindings) {
    const binding = isRecord(rawBinding) ? rawBinding : undefined;
    const bindingId = stringValue(binding?.bindingId);
    const propertyId = stringValue(binding?.propertyId);
    if (!bindingId || !propertyId) {
      issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} has an incomplete H3 binding.`));
      continue;
    }
    if (bindingIds.has(bindingId)) {
      issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} has a duplicate spatial binding id.`));
      continue;
    }
    bindingIds.add(bindingId);
    const property = propertyById.get(propertyId);
    if (!property || property.type.trim().toLowerCase() !== "string") {
      issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} H3 binding ${bindingId} must reference a string property.`));
      continue;
    }
    h3Bindings.push({ bindingId, propertyId });
  }
  let publishedRadiusPropertyId: string | undefined;
  if (radiusPropertyId) {
    const radiusProperty = propertyById.get(radiusPropertyId);
    if (!radiusProperty || !ontologyPropertyTypeIsNumeric(radiusProperty.type)) {
      issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} radius property must reference a numeric property.`));
    } else if (
      !pointBindings.length
      && !trackBindings.length
      && !properties.some((property) => property.type.trim().toLowerCase() === "geopoint")
    ) {
      issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} radius property requires a point or track geometry source.`));
    } else {
      publishedRadiusPropertyId = radiusPropertyId;
    }
  }
  return pointBindings.length || trackBindings.length || shapeBindings.length || h3Bindings.length || publishedRadiusPropertyId
    ? {
        pointBindings,
        ...(trackBindings.length ? { trackBindings } : {}),
        ...(shapeBindings.length ? { shapeBindings } : {}),
        ...(h3Bindings.length ? { h3Bindings } : {}),
        ...(publishedRadiusPropertyId ? { radiusPropertyId: publishedRadiusPropertyId } : {})
      }
    : undefined;
}

export function timeSeriesPropertiesFromPayload(
  value: unknown,
  properties: OntologyPropertyDefinition[],
  issues: PlatformOntologyPromotionValidationIssue[],
  objectTypeId: string
): NonNullable<OntologyObjectTypeDefinition["timeSeriesProperties"]> {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} timeSeriesProperties must be an array.`));
    return [];
  }
  const propertyIds = new Set(properties.map((property) => property.id));
  const seen = new Set<string>();
  return value.flatMap((candidate) => {
    const record = isRecord(candidate) ? candidate : undefined;
    const propertyId = stringValue(record?.propertyId);
    if (!propertyId || !propertyIds.has(propertyId) || seen.has(propertyId)) {
      issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} has an invalid time-series property declaration.`));
      return [];
    }
    seen.add(propertyId);
    return [{ propertyId, valueType: "number" as const }];
  });
}
