import { createHash } from "node:crypto";
import type {
  PipelineDeploymentArtifact,
  PipelineOntologyOutputDefinition,
  PipelinePreviewColumn,
  PipelineProjectBinding,
} from "#shared/pipeline";
import type { PlatformFoundryConfigService } from "../../core/runtime/platform_runtime_services.js";
import { parseOntologyGeoPoint } from "#shared";
import type { OntologyPropertyDefinition } from "#shared/ontology";
import { pipelineObjectOutputSecurity } from "./object_type_output_security.js";

type ObjectOutputError = Error & { status?: number };

function objectOutputError(message: string, status = 422): ObjectOutputError {
  const error = new Error(message) as ObjectOutputError;
  error.status = status;
  return error;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function ontologyPropertyType(
  column: Pick<PipelinePreviewColumn, "key" | "type">,
): string {
  const type = typeof column.type === "string" ? column.type.trim().toLowerCase() : "";
  if (["string", "str", "text", "varchar"].includes(type)) return "string";
  if (["integer", "int"].includes(type)) return "integer";
  if (["long", "short", "byte"].includes(type)) return "long";
  if (["double", "float", "decimal", "number"].includes(type)) return "double";
  if (["boolean", "bool"].includes(type)) return "boolean";
  if (type === "date") return "date";
  if (["timestamp", "datetime"].includes(type)) return "timestamp";
  if (["ontologygeopoint", "ontology_geopoint"].includes(type))
    return "geopoint";
  throw objectOutputError(
    `pipeline Object type output does not support column ${column.key} type ${column.type}`,
  );
}

function requireObjectTypeId(
  definition: PipelineOntologyOutputDefinition,
): string {
  const value = definition.objectTypeId?.trim() ?? "";
  if (!/^[A-Za-z][A-Za-z0-9_.-]*$/.test(value)) {
    throw objectOutputError(
      "pipeline Object type output requires an explicit valid objectTypeId",
    );
  }
  return value;
}

export interface PipelineObjectTypeContract {
  contractDigest: string;
  datasourceId: string;
  objectTypeId: string;
  payload: Record<string, unknown>;
}

export function pipelineObjectTypeContract(
  binding: PipelineProjectBinding,
  artifact: PipelineDeploymentArtifact,
): PipelineObjectTypeContract {
  const definition = artifact.ontologyOutput!;
  const objectTypeId = requireObjectTypeId(definition);
  const objectTypeName = definition.objectTypeName.trim();
  if (!objectTypeName)
    throw objectOutputError(
      `pipeline Object type output ${objectTypeId} requires objectTypeName`,
    );
  const primaryKey = definition.primaryKeyColumnKey?.trim() ?? "";
  if (!primaryKey)
    throw objectOutputError(
      `pipeline Object type output ${objectTypeId} requires a primary key column`,
    );
  const columns = new Map(
    artifact.columns.map((column) => [column.key, column]),
  );
  if (!columns.has(primaryKey)) {
    throw objectOutputError(
      `pipeline Object type output ${objectTypeId} primary key ${primaryKey} is not in the output schema`,
    );
  }
  const primaryKeyIndex = artifact.columns.findIndex(
    (column) => column.key === primaryKey,
  );
  const primaryKeys = new Set<string>();
  for (const row of artifact.rows) {
    const value = (row[primaryKeyIndex] ?? "").trim();
    if (!value)
      throw objectOutputError(
        `pipeline Object type output ${objectTypeId} contains a blank primary key`,
      );
    if (primaryKeys.has(value))
      throw objectOutputError(
        `pipeline Object type output ${objectTypeId} contains duplicate primary key ${value}`,
      );
    primaryKeys.add(value);
  }
  artifact.columns.forEach((column, columnIndex) => {
    if (
      !["ontologygeopoint", "ontology_geopoint"].includes(
        typeof column.type === "string" ? column.type.trim().toLowerCase() : "",
      )
    )
      return;
    artifact.rows.forEach((row, rowIndex) => {
      const value = row[columnIndex] ?? "";
      // Pipeline artifacts use an empty string as the canonical representation
      // of a missing cell. GeoPoint properties are optional unless they are the
      // primary key, so missing coordinates must remain absent instead of being
      // rejected (or, worse, coerced into a synthetic 0,0 point).
      if (!value.trim()) return;
      if (!parseOntologyGeoPoint(value)) {
        throw objectOutputError(
          `pipeline Object type output ${objectTypeId} contains invalid OntologyGeoPoint in ${column.key} at row ${rowIndex + 1}`,
        );
      }
    });
  });
  const hasExplicitFields = Boolean(definition.fields?.length);
  const configuredFields = hasExplicitFields
    ? definition.fields!
    : artifact.columns.map((column) => ({
        columnKey: column.key,
        displayName: column.label || column.key,
        type: column.type,
        primaryKey: column.key === primaryKey,
      }));
  const fieldKeys = new Set<string>();
  const propertyId = (
    field: (typeof configuredFields)[number],
    column: PipelinePreviewColumn,
  ): string => {
    if (hasExplicitFields) return field.columnKey;
    const label = column.label?.trim();
    return label && /^[A-Za-z][A-Za-z0-9_]*$/.test(label)
      ? label
      : field.columnKey;
  };
  const properties = configuredFields.map((field) => {
    const column = columns.get(field.columnKey);
    if (!column) {
      throw objectOutputError(
        `pipeline Object type output ${objectTypeId} field ${field.columnKey} is not in the output schema`,
      );
    }
    if (fieldKeys.has(field.columnKey)) {
      throw objectOutputError(
        `pipeline Object type output ${objectTypeId} field ${field.columnKey} is duplicated`,
      );
    }
    fieldKeys.add(field.columnKey);
    const sourceType = ontologyPropertyType(column);
    const configuredType = ontologyPropertyType({
      key: column.key,
      type: field.type || column.type,
    });
    if (sourceType !== configuredType) {
      throw objectOutputError(
        `pipeline Object type output ${objectTypeId} field ${field.columnKey} type ${field.type} does not match output type ${column.type}`,
      );
    }
    const id = ("propertyId" in field ? field.propertyId?.trim() : "") || propertyId(field, column);
    return {
      id,
      label: field.displayName || column.label || field.columnKey,
      type: configuredType,
      required: field.columnKey === primaryKey || ("required" in field && field.required === true),
      sourceField: hasExplicitFields ? field.columnKey : id,
    };
  });
  if (!fieldKeys.has(primaryKey)) {
    throw objectOutputError(
      `pipeline Object type output ${objectTypeId} fields must include primary key ${primaryKey}`,
    );
  }
  if (!artifact.datasetResourceId) {
    throw objectOutputError(
      `pipeline Object type output ${objectTypeId} requires a persisted Dataset`,
      500,
    );
  }
  const primaryKeyProperty = properties[configuredFields.findIndex(field => field.columnKey === primaryKey)]?.id;
  if (!primaryKeyProperty) {
    throw objectOutputError(
      `pipeline Object type output ${objectTypeId} could not resolve its primary key property`,
    );
  }
  const datasourceId = `dataset:${binding.projectId}:${artifact.datasetResourceId}`;
  const security = pipelineObjectOutputSecurity(definition.security, {
    id: objectTypeId, primaryKey: primaryKeyProperty, properties: properties as OntologyPropertyDefinition[]
  });
  const propertyIds = new Set(properties.map((property) => property.id));
  const spatialPair = [
    ["longitude", "latitude"],
    ["longitudeDegrees", "latitudeDegrees"],
  ].find(([longitudePropertyId, latitudePropertyId]) =>
    propertyIds.has(longitudePropertyId) && propertyIds.has(latitudePropertyId),
  );
  const payload = {
    id: objectTypeId,
    name: objectTypeName,
    label: objectTypeName,
    ...(definition.objectTypePluralName?.trim()
      ? { pluralName: definition.objectTypePluralName.trim() }
      : {}),
    ...(definition.icon?.trim() ? { icon: definition.icon.trim() } : {}),
    ...(definition.color?.trim() ? { iconColor: definition.color.trim() } : {}),
    description: `Object type managed by Pipeline Builder output ${artifact.targetId}.`,
    keyProperties: [primaryKeyProperty],
    primaryKey: primaryKeyProperty,
    dataSources: [datasourceId],
    properties,
    ...(security ? { security } : {}),
    ...(spatialPair
      ? {
          spatial: {
            pointBindings: [
              {
                bindingId: "position",
                longitudePropertyId: spatialPair[0],
                latitudePropertyId: spatialPair[1],
              },
            ],
          },
        }
      : {}),
    tools: [],
    sourceBlueprint: {
      kind: "pipeline_output",
      outputName: artifact.datasetName,
      manualEditsAllowed: definition.manualEditsAllowed === true,
      writeMode: definition.writeMode ?? "append_only_governed",
    },
    projectId: binding.projectId,
    resourceId: binding.resourceId,
    resourceType: binding.resourceType,
    projectBinding: {
      projectId: binding.projectId,
      resourceId: binding.resourceId,
      resourceType: binding.resourceType,
      source: "pipeline-output",
    },
    pipelineOutputBinding: {
      pipelineResourceId: binding.resourceId,
      outputId: artifact.targetId,
      datasetResourceId: artifact.datasetResourceId,
    },
  };
  const contractDigest = createHash("sha256")
    .update(canonical(payload))
    .digest("hex");
  return { contractDigest, datasourceId, objectTypeId, payload };
}

export function validatePipelineObjectTypeOutputs(
  binding: PipelineProjectBinding,
  artifacts: PipelineDeploymentArtifact[],
  branchName: string,
  foundryConfig?: PlatformFoundryConfigService,
): void {
  const selected = artifacts.filter((artifact) => artifact.ontologyOutput);
  if (!selected.length) return;
  if (branchName === "main" && !foundryConfig) {
    throw objectOutputError(
      "pipeline Object type outputs require Foundry Config",
      503,
    );
  }
  const objectTypeIds = new Set<string>();
  for (const artifact of selected) {
    const objectTypeId = requireObjectTypeId(artifact.ontologyOutput!);
    if (objectTypeIds.has(objectTypeId)) {
      throw objectOutputError(
        `pipeline deploy contains duplicate Object type output ${objectTypeId}`,
      );
    }
    objectTypeIds.add(objectTypeId);
    if (!artifact.datasetResourceId) {
      pipelineObjectTypeContract(binding, {
        ...artifact,
        datasetResourceId: `pending-${artifact.targetId}`,
      });
    } else {
      pipelineObjectTypeContract(binding, artifact);
    }
  }
}
