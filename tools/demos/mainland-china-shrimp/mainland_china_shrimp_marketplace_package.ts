import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import type { ActionParameterDefinition, ActionTypeDefinition } from "#shared/actions";
import type { LogicFunctionDefinition, LogicParameterDefinition } from "#shared/logic";
import type {
  MarketplaceActionTypePackage,
  MarketplaceFunctionPackage,
  MarketplacePipelinePackage,
  MarketplaceProductAuthoringRequest,
} from "#shared/marketplace";
import type {
  PipelineOntologyLinkOutputDefinition,
  PipelinePreviewColumn,
} from "#shared/pipeline";

type BlueprintProperty = {
  id: string;
  label: string;
  type: string;
  required: boolean;
  sourceField?: string;
};

type BlueprintObject = {
  apiName: string;
  displayName: string;
  pluralDisplayName?: string;
  primaryKey: string;
  source: { outputName: string };
  properties: BlueprintProperty[];
};

type BlueprintLink = {
  apiName: string;
  displayName: string;
  sourceObject: string;
  sourceProperty: string;
  targetObject: string;
  targetProperty: string;
  cardinality: "one-to-one" | "many-to-one";
};

export type MainlandChinaShrimpBlueprint = {
  version: string;
  objects: BlueprintObject[];
  links: BlueprintLink[];
};

export type MainlandChinaShrimpSeedPack = {
  generatedAt: string;
  classification: "synthetic_demo";
  datasets: Record<string, Array<Record<string, unknown>>>;
};

const PIPELINE_ID = "mainland-china-shrimp-synthetic-bootstrap";
const ACTION_VERSION = "1.0.2";

interface ShrimpCreateActionSpec {
  id: string;
  title: string;
  description: string;
  objectTypeId: string;
  primaryKey: string;
  parameters: Array<{
    id: string;
    label: string;
    type: "string" | "number";
    required: boolean;
    enumValues?: string[];
    defaultValue?: string;
  }>;
  source: string;
}

const SHRIMP_CREATE_ACTIONS: ShrimpCreateActionSpec[] = [
  createActionSpec("mcsp.record-feeding", "记录投喂", "记录批次与养殖单元的实际投喂事件。", "FeedingEvent", "feedingEventId", [
    stringParameter("feedingEventId", "投喂事件 ID", true),
    stringParameter("batchId", "批次 ID", true),
    stringParameter("unitId", "养殖单元 ID", true),
    stringParameter("feedProductName", "饲料产品", true),
    numberParameter("plannedAmountKg", "计划投喂量 kg", false),
    numberParameter("actualAmountKg", "实际投喂量 kg", true),
    stringParameter("occurredAt", "发生时间", true),
    stringParameter("feedingMethod", "投喂方式", false),
    numberParameter("appetiteScore", "摄食评分", false),
    stringParameter("dataClassification", "数据分类", true, undefined, "operational"),
  ]),
  createActionSpec("mcsp.record-water-quality", "记录水质", "一次提交记录溶氧、pH、温度和可选盐度。", "WaterQualityReading", "readingBatchId", [
    stringParameter("readingBatchId", "读数批次 ID", true),
    stringParameter("sensorId", "传感器 ID", true),
    stringParameter("unitId", "养殖单元 ID", true),
    numberParameter("dissolvedOxygen", "溶解氧 mg/L", true),
    numberParameter("ph", "pH", true),
    numberParameter("temperature", "水温 °C", true),
    numberParameter("salinity", "盐度 ppt", false),
    stringParameter("observedAt", "观测时间", true),
    stringParameter("qualityFlag", "质量标记", true, ["manual", "verified"], "manual"),
    stringParameter("thresholdStatus", "阈值状态", false),
    stringParameter("dataClassification", "数据分类", true, undefined, "operational"),
  ], waterQualityFunctionSource()),
  createActionSpec("mcsp.record-health-event", "记录健康事件", "记录虾群健康异常、采样或疾病风险。", "HealthEvent", "healthEventId", [
    stringParameter("healthEventId", "健康事件 ID", true),
    stringParameter("batchId", "批次 ID", true),
    stringParameter("unitId", "养殖单元 ID", true),
    stringParameter("eventType", "事件类型", true),
    stringParameter("severity", "严重程度", true, ["info", "warning", "critical"]),
    stringParameter("status", "状态", true, ["open", "monitoring", "closed"], "open"),
    stringParameter("observedAt", "发现时间", true),
    stringParameter("findingSummary", "发现摘要", false),
    stringParameter("evidenceStatus", "证据状态", true, ["recorded", "verified"], "recorded"),
    stringParameter("dataClassification", "数据分类", true, undefined, "operational"),
  ]),
  createActionSpec("mcsp.create-equipment-work-order", "创建设备工单", "为养殖单元创建检查或维修工单。", "EquipmentWorkOrder", "workOrderId", [
    stringParameter("workOrderId", "工单 ID", true),
    stringParameter("unitId", "养殖单元 ID", true),
    stringParameter("sensorId", "传感器 ID", false),
    stringParameter("title", "标题", true),
    stringParameter("workType", "工单类型", true, ["inspection", "repair", "maintenance"]),
    stringParameter("priority", "优先级", true, ["normal", "high", "urgent"]),
    stringParameter("status", "状态", true, ["open", "assigned", "in_progress", "completed"], "open"),
    stringParameter("assignedTo", "负责人", false),
    stringParameter("createdAt", "创建时间", true),
    stringParameter("dataClassification", "数据分类", true, undefined, "operational"),
  ]),
];

export function buildMainlandChinaShrimpPipelinePackage(
  blueprint: MainlandChinaShrimpBlueprint,
  seeds: MainlandChinaShrimpSeedPack,
): MarketplacePipelinePackage {
  if (seeds.classification !== "synthetic_demo") {
    throw new Error("The shrimp bootstrap Pipeline only accepts a synthetic_demo seed pack.");
  }
  const objectById = new Map(blueprint.objects.map((object) => [object.apiName, object]));
  const outputIdByObject = new Map<string, string>();
  const localUploads: MarketplacePipelinePackage["workspace"]["localUploads"] = [];
  const localOutputs: MarketplacePipelinePackage["workspace"]["localOutputs"] = [];

  for (const object of blueprint.objects) {
    const records = seeds.datasets[object.apiName];
    if (!records?.length) {
      throw new Error(`Synthetic seed rows are required for ${object.apiName}.`);
    }
    const columns = object.properties.map(pipelineColumn);
    const rows = records.map((record, rowIndex) => columns.map((column) => {
      if (!(column.key in record)) {
        const property = object.properties.find((candidate) => candidate.id === column.key)!;
        if (property.required) {
          throw new Error(`${object.apiName} row ${rowIndex + 1} is missing required property ${column.key}.`);
        }
      }
      return pipelineCell(record[column.key]);
    }));
    const primaryKeyIndex = columns.findIndex((column) => column.key === object.primaryKey);
    if (primaryKeyIndex < 0) {
      throw new Error(`${object.apiName} primary key ${object.primaryKey} is not in the declared schema.`);
    }
    const keys = new Set<string>();
    for (const [rowIndex, row] of rows.entries()) {
      const key = row[primaryKeyIndex]?.trim() ?? "";
      if (!key) throw new Error(`${object.apiName} row ${rowIndex + 1} has a blank primary key.`);
      if (keys.has(key)) throw new Error(`${object.apiName} has duplicate primary key ${key}.`);
      keys.add(key);
    }

    const slug = kebabCase(object.apiName);
    const uploadId = `mcsp-seed-${slug}`;
    const outputId = `mcsp-output-${slug}`;
    const fileName = `${slug}.csv`;
    const contentText = csvText(columns, rows);
    const preview = {
      kind: "tabular" as const,
      fileName,
      mimeType: "text/csv",
      sizeBytes: Buffer.byteLength(contentText, "utf8"),
      columns,
      rows,
      rowCount: rows.length,
      datasetName: object.source.outputName,
      contentText,
    };
    localUploads.push({
      resourceId: uploadId,
      resourceName: `${object.displayName} synthetic bootstrap data`,
      uploadedAt: seeds.generatedAt,
      files: [preview],
    });
    localOutputs.push({
      id: outputId,
      sourceNodeId: `local-upload:${uploadId}:0`,
      targetName: object.source.outputName,
      createdAt: seeds.generatedAt,
      preview: { ...preview },
      ontologyOutput: {
        objectTypeName: object.displayName,
        ...(object.pluralDisplayName ? { objectTypePluralName: object.pluralDisplayName } : {}),
        objectTypeId: object.apiName,
        primaryKeyColumnKey: object.primaryKey,
        manualEditsAllowed: true,
        writeMode: "mutable",
        fields: object.properties.map((property) => ({
          columnKey: property.id,
          propertyId: property.id,
          displayName: property.label,
          type: pipelineColumnType(property.type),
          ...(property.id === object.primaryKey ? { primaryKey: true } : {}),
          ...(property.required ? { required: true } : {}),
        })),
      },
    });
    outputIdByObject.set(object.apiName, outputId);
  }

  const ontologyLinkOutputs = blueprint.links.map((link) =>
    pipelineLink(link, objectById, outputIdByObject),
  );

  return {
    pipelineId: PIPELINE_ID,
    name: "Mainland China Shrimp synthetic bootstrap",
    description:
      `Portable synthetic bootstrap Pipeline for ontology blueprint ${blueprint.version}; creates target-project Datasets and Ontology bindings during installation.`,
    workspace: {
      version: 1,
      layout: { pipelineStarted: true, localDeploymentStatus: "idle" },
      localUploads,
      localTransforms: [],
      localJoins: [],
      localOutputs,
      ontologyLinkOutputs,
    },
  };
}

export function buildMainlandChinaShrimpMarketplaceRequest(
  request: MarketplaceProductAuthoringRequest,
  blueprint: MainlandChinaShrimpBlueprint,
  seeds: MainlandChinaShrimpSeedPack,
): MarketplaceProductAuthoringRequest {
  const actionPackages = SHRIMP_CREATE_ACTIONS.map(actionTypePackage);
  const functionPackages = SHRIMP_CREATE_ACTIONS.map(functionPackage);
  return {
    ...request,
    // The Pipeline owns target-project Dataset and Ontology publication. Keeping
    // source-project Ontology bindings here would make a portable install ask
    // every target user to resolve authoring-project Dataset IDs.
    ontologyObjectTypeIds: [],
    sourceFolderTracking: { mode: "manual" },
    pipelinePackages: [buildMainlandChinaShrimpPipelinePackage(blueprint, seeds)],
    actionTypePackages: actionPackages,
    functionPackages,
    productSettings: {
      preserveFolderStructure: false,
      buildDatasets: true,
      buildModels: false,
    },
    changelog: [
      ...(request.changelog ?? []),
      "Portable synthetic bootstrap Pipeline creates target-project Datasets and Ontology bindings during installation.",
      "Four governed Function-backed Actions support feeding, water-quality, health-event, and equipment-work-order submissions.",
    ],
  };
}

function actionTypePackage(spec: ShrimpCreateActionSpec): MarketplaceActionTypePackage {
  const functionId = shrimpFunctionRid(spec.id);
  const parameters: ActionParameterDefinition[] = spec.parameters.map((parameter) => ({
    id: parameter.id,
    label: parameter.label,
    type: parameter.type,
    required: parameter.required,
    ...(parameter.enumValues ? { enumValues: parameter.enumValues, inputMode: "multiple_choice" as const } : {}),
    ...(parameter.defaultValue !== undefined ? {
      defaultValue: { kind: "static" as const, value: parameter.defaultValue }
    } : {})
  }));
  const definition: ActionTypeDefinition = {
    id: spec.id,
    version: ACTION_VERSION,
    title: spec.title,
    description: spec.description,
    icon: "edit",
    operation: "create",
    objectTypes: [spec.objectTypeId],
    ontology: {
      primaryObjectType: spec.objectTypeId,
      affectedObjectTypes: [spec.objectTypeId],
      effectObjectTypes: [spec.objectTypeId]
    },
    riskLevel: "medium",
    executionMode: "executor_v0",
    approvalRequired: true,
    realWriteEnvironmentFlag: "PLATFORM_REAL_WRITE_ENABLED",
    parameters,
    form: { layout: "form", contentOrder: parameters.map((parameter) => parameter.id) },
    validationRules: [],
    effects: [{
      id: `${spec.id}.function-effect`,
      kind: "function",
      target: functionId,
      targetObjectTypeId: spec.objectTypeId,
      description: spec.description,
      function: {
        functionId,
        version: ACTION_VERSION,
        autoUpgrade: false,
        externalCalls: false,
        inputMappings: spec.parameters.map((parameter) => ({
          functionInputId: parameter.id,
          parameterId: parameter.id
        })),
        provenanceObjectTypeIds: [spec.objectTypeId]
      }
    }],
    requiredToolboxes: [],
    executor: { name: "logic_function", supported: true, notes: [] },
    guardrails: [
      "Current principal and project membership are re-evaluated before mutation.",
      "Every create is idempotent by the target Ontology primary key."
    ]
  };
  return {
    definition,
    dependencies: {
      ontologyObjectTypeIds: [spec.objectTypeId],
      interfaceIds: [],
      structTypeIds: [],
      functionIds: [functionId],
      scheduleRids: [],
      workshopModuleIds: []
    }
  };
}

function functionPackage(spec: ShrimpCreateActionSpec): MarketplaceFunctionPackage {
  const functionId = shrimpFunctionRid(spec.id);
  const repositoryId = `${functionId}.repository`;
  const entrypoint = "main.js";
  const sourceContent = spec.source || simpleCreateFunctionSource(spec.objectTypeId, spec.primaryKey, spec.parameters);
  const sourceSha256 = createHash("sha256").update(sourceContent).digest("hex");
  const sourceDigest = createHash("sha256")
    .update(`${entrypoint}\0${sourceSha256}`)
    .digest("hex");
  const bundle = {
    formatVersion: 1 as const,
    repoId: repositoryId,
    branch: "main",
    sourceDigest,
    files: [{ path: entrypoint, language: "javascript" as const, content: sourceContent, sourceSha256 }],
    entrypoints: [entrypoint]
  };
  const bytes = gzipSync(JSON.stringify(bundle));
  const artifactSha256 = createHash("sha256").update(bytes).digest("hex");
  const logicParameters: LogicParameterDefinition[] = spec.parameters.map((parameter) => ({
    id: parameter.id,
    label: { default: parameter.label },
    type: parameter.type === "number" ? "double" : "string",
    required: parameter.required
  }));
  const definition: LogicFunctionDefinition = {
    id: functionId,
    familyId: functionId,
    apiName: functionId.replace(/[^A-Za-z0-9]+(.)/gu, (_match, next: string) => next.toUpperCase()),
    visibility: "hidden",
    title: { default: `${spec.title} edit plan` },
    description: { default: `Builds the immutable Ontology edit plan for ${spec.id}.` },
    version: ACTION_VERSION,
    status: "stable",
    source: {
      kind: "code_repository",
      repositoryId,
      language: "typescript",
      artifact: {
        buildId: `${functionId}.build.${ACTION_VERSION}`,
        artifactSha256,
        entrypoint,
        functionName: "default"
      }
    },
    inputs: logicParameters,
    outputs: [{
      id: "ontologyEditPlan",
      label: { default: "Ontology edit plan" },
      type: "action_proposal",
      required: true
    }],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: [spec.objectTypeId], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "full"
    },
    runtime: {
      kind: "typescript_v2",
      deployment: "serverless",
      language: "typescript",
      supportsConfiguration: true,
      configurableResources: ["timeout"],
      isolated: true
    },
    evalSuiteIds: [],
    tags: ["marketplace", "aquaculture", "shrimp", "governed-action"],
    updatedAt: "2026-08-25T00:00:00.000Z"
  };
  return {
    definition,
    versionMode: "stable",
    includeSourceCode: true,
    artifact: {
      metadata: {
        formatVersion: 1,
        artifactRef: `package://${functionId}`,
        sha256: artifactSha256,
        sourceDigest,
        sizeBytes: bytes.length,
        mediaType: "application/vnd.foundry.code-build.v1+json+gzip",
        files: 1,
        compiledFiles: 1,
        entrypoints: [entrypoint],
        languages: ["javascript"],
        publishedAt: "2026-08-25T00:00:00.000Z"
      },
      contentBase64: bytes.toString("base64")
    }
  };
}

function shrimpFunctionRid(actionTypeId: string): string {
  return `ri.cedgeco.main.logic-function.${actionTypeId}.plan`;
}

function simpleCreateFunctionSource(
  objectTypeId: string,
  primaryKey: string,
  parameters: ShrimpCreateActionSpec["parameters"]
): string {
  const names = parameters.map((parameter) => parameter.id);
  const properties = names.filter((name) => name !== primaryKey)
    .map((name) => `    ${JSON.stringify(name)}: ${name},`)
    .join("\n");
  return `"use strict";\nmodule.exports = function(${names.join(", ")}) {\n  const properties = compact({\n${properties}\n  });\n  return [{ id: "create-${objectTypeId}", kind: "create_object", objectTypeId: ${JSON.stringify(objectTypeId)}, objectId: String(${primaryKey}), properties }];\n};\nfunction compact(value) { return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined && entry !== null && entry !== "")); }\n`;
}

function waterQualityFunctionSource(): string {
  return `"use strict";\nmodule.exports = function(readingBatchId, sensorId, unitId, dissolvedOxygen, ph, temperature, salinity, observedAt, qualityFlag, thresholdStatus, dataClassification) {\n  const readings = [\n    ["dissolvedOxygen", dissolvedOxygen, "mg/L"],\n    ["ph", ph, "pH"],\n    ["temperature", temperature, "°C"],\n    ["salinity", salinity, "ppt"],\n  ].filter(([, value]) => value !== undefined && value !== null && value !== "");\n  return readings.map(([metricName, value, unit]) => ({\n    id: "create-WaterQualityReading-" + metricName,\n    kind: "create_object",\n    objectTypeId: "WaterQualityReading",\n    objectId: String(readingBatchId) + "-" + metricName,\n    properties: compact({ sensorId, unitId, metricName, value, unit, observedAt, qualityFlag, thresholdStatus, dataClassification }),\n  }));\n};\nfunction compact(value) { return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined && entry !== null && entry !== "")); }\n`;
}

function createActionSpec(
  id: string,
  title: string,
  description: string,
  objectTypeId: string,
  primaryKey: string,
  parameters: ShrimpCreateActionSpec["parameters"],
  source = ""
): ShrimpCreateActionSpec {
  return { id, title, description, objectTypeId, primaryKey, parameters, source };
}

function stringParameter(
  id: string,
  label: string,
  required: boolean,
  enumValues?: string[],
  defaultValue?: string
): ShrimpCreateActionSpec["parameters"][number] {
  return { id, label, type: "string", required, ...(enumValues ? { enumValues } : {}), ...(defaultValue ? { defaultValue } : {}) };
}

function numberParameter(
  id: string,
  label: string,
  required: boolean
): ShrimpCreateActionSpec["parameters"][number] {
  return { id, label, type: "number", required };
}

function pipelineColumn(property: BlueprintProperty): PipelinePreviewColumn {
  return {
    key: property.id,
    label: property.label,
    type: pipelineColumnType(property.type),
    ...(property.sourceField ? { sourceField: property.sourceField } : {}),
  };
}

function pipelineColumnType(type: string): string {
  switch (type.trim().toLowerCase()) {
    case "string": return "String";
    case "integer": return "Integer";
    case "long": return "Long";
    case "double": return "Double";
    case "boolean": return "Boolean";
    case "date": return "Date";
    case "timestamp": return "Timestamp";
    default: throw new Error(`Unsupported shrimp blueprint property type '${type}'.`);
  }
}

function pipelineCell(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  throw new Error(`Unsupported synthetic seed value ${JSON.stringify(value)}.`);
}

function csvText(columns: PipelinePreviewColumn[], rows: string[][]): string {
  return [
    columns.map((column) => csvCell(column.key)).join(","),
    ...rows.map((row) => row.map(csvCell).join(",")),
  ].join("\n");
}

function csvCell(value: string): string {
  return /[",\r\n]/u.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

function pipelineLink(
  link: BlueprintLink,
  objectById: ReadonlyMap<string, BlueprintObject>,
  outputIdByObject: ReadonlyMap<string, string>,
): PipelineOntologyLinkOutputDefinition {
  const source = objectById.get(link.sourceObject);
  const target = objectById.get(link.targetObject);
  const fromOutputId = outputIdByObject.get(link.sourceObject);
  const toOutputId = outputIdByObject.get(link.targetObject);
  if (!source || !target || !fromOutputId || !toOutputId) {
    throw new Error(`Link ${link.apiName} references an unknown shrimp object type.`);
  }
  return {
    id: link.apiName,
    label: link.displayName,
    fromOutputId,
    toOutputId,
    fromSide: {
      displayName: target.displayName,
      ...(target.pluralDisplayName ? { pluralDisplayName: target.pluralDisplayName } : {}),
      apiName: lowerCamel(link.apiName),
    },
    toSide: {
      displayName: source.displayName,
      ...(source.pluralDisplayName ? { pluralDisplayName: source.pluralDisplayName } : {}),
      apiName: `inverse${upperCamel(link.apiName)}`,
    },
    joinMethod: "foreign_key",
    cardinality: link.cardinality === "one-to-one" ? "one_to_one" : "many_to_one",
    sourcePropertyColumnKey: link.sourceProperty,
    targetPropertyColumnKey: link.targetProperty,
    unresolvedTargetPolicy: "reject",
  };
}

function kebabCase(value: string): string {
  return value.replace(/([a-z0-9])([A-Z])/gu, "$1-$2").replace(/[^A-Za-z0-9]+/gu, "-").toLowerCase();
}

function upperCamel(value: string): string {
  return value.split(/[^A-Za-z0-9]+/u).filter(Boolean)
    .map((part) => `${part[0]!.toUpperCase()}${part.slice(1)}`).join("");
}

function lowerCamel(value: string): string {
  const upper = upperCamel(value);
  return upper ? `${upper[0]!.toLowerCase()}${upper.slice(1)}` : "relationship";
}
