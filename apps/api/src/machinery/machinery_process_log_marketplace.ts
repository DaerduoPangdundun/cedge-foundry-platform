import { createHash } from "node:crypto";
import type {
  MachineryProcessLogBinding,
  MachineryProcessLogSetupInstallRequest,
  MachineryProcessLogSetupInstallResponse,
  MachineryProcessLogSetupInitializationResponse
} from "#shared/machinery";
import type { MarketplaceProduct } from "#shared/marketplace";
import type { OntologyObjectTypeDefinition, OntologyPropertyDefinition } from "#shared/ontology";
import type { PipelinePreviewColumn } from "#shared/pipeline";
import type {
  PlatformMarketplaceService,
  PlatformOntologyService,
  PlatformPipelineService,
  PlatformPipelineOntologyAuthorization
} from "../core/runtime/platform_runtime_services.js";
import { marketplaceProductResourceManifest } from "../marketplace/packages/marketplace_resource_manifest.js";
import {
  machineryOntology,
  preflightMachineryProcessLogSetup,
  type MachineryProcessLogSetupContext,
  type MachineryProcessLogSetupDependencies
} from "./machinery_process_log_setup.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";

const PROCESS_OBJECT_INPUT_ID = "ontology-object:ProcessObject";
const PROCESS_LOG_OBJECT_INPUT_ID = "ontology-object:ProcessLogObject";
const CHANGELOG_DATASET_INPUT_ID = "machinery-changelog-dataset";
const CHANGELOG_DATASET_NODE_ID = "marketplace-dataset-input:changelog";

export interface MachineryProcessLogMarketplaceDependencies {
  ontology: Pick<PlatformOntologyService, "registry">;
  projects: PlatformProjectService;
  marketplace: Pick<PlatformMarketplaceService, "installProductPackage">;
  pipeline?: PlatformPipelineService;
  objectIndex?: MachineryProcessLogSetupDependencies["objectIndex"];
}

export async function installManagedMachineryProcessLog(
  dependencies: MachineryProcessLogMarketplaceDependencies,
  context: MachineryProcessLogSetupContext,
  request: MachineryProcessLogSetupInstallRequest,
  actor: string,
  ontologyAuthorization?: PlatformPipelineOntologyAuthorization
): Promise<MachineryProcessLogSetupInstallResponse> {
  if (!dependencies.marketplace.installProductPackage) {
    throw new Error("Managed Machinery setup requires the governed Marketplace package installer.");
  }
  if (request.mode !== "managed") throw new Error("Only the standard managed Process Log uses Marketplace installation.");
  if (request.source !== "external_changelog") {
    throw new Error("Native Object edit-history setup is connected from its published Pipeline, Log Object and Ontology Link; Marketplace installation only provisions external changelog sources.");
  }
  const preflight = await preflightMachineryProcessLogSetup({
    ontology: dependencies.ontology,
    projects: dependencies.projects,
    objectIndex: dependencies.objectIndex
  }, context, request);
  if (preflight.status === "blocked") throw new Error(preflight.issues.join(" "));
  if (preflight.status === "ready") {
    throw new Error("The standard Process Log is already installed; verify and connect the existing governed artifacts.");
  }
  const sourceDatasetResourceId = request.sourceDatasetResourceId?.trim();
  const fields = request.changelogFields;
  if (!sourceDatasetResourceId || !fields) {
    throw new Error("Standard Process Log installation requires a validated changelog dataset and column mapping.");
  }
  const registry = await machineryOntology({
    ontology: dependencies.ontology,
    projects: dependencies.projects,
    objectIndex: dependencies.objectIndex
  }, context);
  const processObject = registry.objectTypes.find((candidate) => candidate.id === request.processObjectTypeId.trim());
  if (!processObject) throw new Error(`Process Object type '${request.processObjectTypeId}' was not found.`);
  const requestedLogObjectTypeId = request.logObjectTypeId?.trim();
  const existingLogObject = requestedLogObjectTypeId
    ? registry.objectTypes.find((candidate) => candidate.id === requestedLogObjectTypeId)
    : undefined;
  const product = standardMachineryProcessLogProduct(
    processObject,
    request,
    existingLogObject,
    preflight.binding?.fields
  );
  const installation = await dependencies.marketplace.installProductPackage(product, {
    idempotencyKey: machineryProcessLogInstallationKey(context.projectId, product.productId),
    projectId: context.projectId,
    projectName: context.projectId,
    installedBy: actor,
    activationMode: "immediate",
    inputValues: {
      [PROCESS_OBJECT_INPUT_ID]: processObject.id,
      ...(existingLogObject ? { [PROCESS_LOG_OBJECT_INPUT_ID]: existingLogObject.id } : {}),
      [CHANGELOG_DATASET_INPUT_ID]: sourceDatasetResourceId
    }
  }, { projectId: context.projectId }, context.projectAccess);
  const status = installation.installation.status === "installed"
    ? "installed" as const
    : "awaiting_review" as const;
  const resolvedLogObjectTypeId = existingLogObject?.id ?? processLogObjectTypeId(processObject.id, request.logObjectTypeId);
  const bindingFields = preflight.binding?.fields ?? canonicalProcessLogFields();
  const initialization = status === "installed" && dependencies.pipeline
    ? await initializeManagedMachineryProcessLog(
      { ...dependencies, pipeline: dependencies.pipeline! },
      context,
      request,
      actor,
      ontologyAuthorization,
      bindingFields
    )
    : undefined;
  return {
    ok: status === "installed",
    kind: "machinery_process_log_setup_installation",
    generatedAt: new Date().toISOString(),
    projectId: context.projectId,
    status,
    logObjectTypeId: resolvedLogObjectTypeId,
    binding: {
      logObjectTypeId: resolvedLogObjectTypeId,
      fields: bindingFields
    },
    installation: installation.installation,
    ...(initialization ? { initialization } : {})
  };
}

export function standardMachineryProcessLogProduct(
  processObject: OntologyObjectTypeDefinition,
  request: MachineryProcessLogSetupInstallRequest,
  existingLogObject?: OntologyObjectTypeDefinition,
  existingBindingFields?: MachineryProcessLogBinding["fields"]
): MarketplaceProduct {
  const fields = request.changelogFields;
  if (!fields) throw new Error("Changelog column mappings are required.");
  const generatedLogObjectTypeId = processLogObjectTypeId(processObject.id, request.logObjectTypeId);
  const portableLogObjectTypeId = existingLogObject ? "ProcessLogObject" : generatedLogObjectTypeId;
  const logFields = existingBindingFields ?? canonicalProcessLogFields();
  const identity = stableIdentity([
    processObject.id,
    processObject.primaryKey,
    request.statePropertyId,
    fields.processId,
    fields.state,
    fields.timestamp,
    fields.isDeleted ?? ""
  ]);
  const pipelineId = `machinery-process-log-pipeline-${identity}`;
  const outputId = `machinery-process-log-output-${identity}`;
  const dataSourceId = `${pipelineId}:${outputId}`;
  const outputColumns = processLogColumns(logFields);
  const logProperties = existingLogObject
    ? existingLogObject.properties.filter((property) => [
      logFields.logId,
      logFields.processId,
      logFields.oldState,
      logFields.newState,
      logFields.timestamp
    ].includes(property.id))
    : processLogProperties();
  const logObjectTypeId = existingLogObject ? portableLogObjectTypeId : generatedLogObjectTypeId;
  const product: MarketplaceProduct = {
    productId: `machinery-process-log-${identity}`,
    storeId: "foundry-machinery",
    name: `${localized(processObject.label, processObject.id)} standard Process Log`,
    summary: "Official Machinery managed Process Log package",
    description: existingLogObject
      ? "Installs the governed changelog Pipeline and process-to-log Ontology link for an existing Process Log Object."
      : "Installs the governed changelog Pipeline, Process Log Object type, and process-to-log Ontology link.",
    category: "Machinery",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "data-lineage",
    tags: ["machinery", "process-log", "governed"],
    updatedAt: "2026-08-13T00:00:00.000Z",
    builder: "Foundry Machinery",
    content: {
      ontologyObjects: existingLogObject ? [] : [{
        definition: {
          id: generatedLogObjectTypeId,
          label: `${localized(processObject.label, processObject.id)} Process Log`,
          pluralName: `${localized(processObject.label, processObject.id)} Process Logs`,
          description: "Ordered state-change evidence managed by Machinery.",
          category: processObject.category,
          primaryKey: "logId",
          displayField: "logId",
          dataSources: [dataSourceId],
          properties: logProperties,
          tools: [],
          sourceBlueprint: {
            kind: "machinery_process_log",
            outputName: outputId,
            manualEditsAllowed: false,
            writeMode: "append_only_governed"
          }
        },
        datasourceMode: "batch"
      }],
      ontologyLinks: [{
        definition: {
          id: `${safeId(logObjectTypeId)}-process`,
          label: `${localized(processObject.label, processObject.id)} Process Log`,
          from: portableLogObjectTypeId,
          to: "ProcessObject",
          joinMethod: "property",
          cardinality: "many_to_one",
          sourceProperty: logFields.processId,
          targetProperty: processObject.primaryKey,
          unresolvedTargetPolicy: "omit",
          description: "Each Process Log observation belongs to one process Object.",
          dataSources: [],
          resolverTools: [],
          implemented: true
        }
      }],
      actionTypes: [],
      pipelinePackages: [{
        pipelineId,
        name: `${localized(processObject.label, processObject.id)} Process Log Pipeline`,
        description: "Builds ordered Process Log observations from the current governed changelog dataset.",
        datasetInputs: [{
          inputId: CHANGELOG_DATASET_INPUT_ID,
          nodeId: CHANGELOG_DATASET_NODE_ID,
          label: "External changelog dataset",
          columns: [
            { key: fields.processId, label: fields.processId, type: "string" },
            { key: fields.state, label: fields.state, type: "string" },
            { key: fields.timestamp, label: fields.timestamp, type: "timestamp" },
            ...(fields.isDeleted
              ? [{ key: fields.isDeleted, label: fields.isDeleted, type: "boolean" }]
              : [])
          ]
        }],
        workspace: {
          version: 1,
          layout: { pipelineStarted: true, localDeploymentStatus: "idle" },
          localUploads: [],
          localTransforms: [],
          localJoins: [],
          localOutputs: [{
            id: outputId,
            sourceNodeId: CHANGELOG_DATASET_NODE_ID,
            targetName: `${localized(processObject.label, processObject.id)} Process Log`,
            createdAt: "2026-08-13T00:00:00.000Z",
            preview: {
              kind: "tabular",
              fileName: `${safeId(logObjectTypeId)}.csv`,
              sizeBytes: 0,
              columns: outputColumns,
              rows: [],
              rowCount: 0,
              datasetName: logObjectTypeId
            },
            ontologyOutput: {
              objectTypeName: `${localized(processObject.label, processObject.id)} Process Log`,
              objectTypePluralName: `${localized(processObject.label, processObject.id)} Process Logs`,
              objectTypeId: portableLogObjectTypeId,
              primaryKeyColumnKey: "logId",
              fields: outputColumns.map((column) => ({
                columnKey: column.key,
                propertyId: existingLogObject ? logPropertyIdForField(column.key, logFields) : column.key,
                displayName: column.label,
                type: column.type,
                ...(column.key === logFields.logId ? { primaryKey: true } : {})
              }))
            },
            processLogOutput: {
              processIdColumnKey: fields.processId,
              stateColumnKey: fields.state,
              timestampColumnKey: fields.timestamp,
              ...(fields.isDeleted ? { isDeletedColumnKey: fields.isDeleted } : {})
            },
            governance: {
              dataClass: "governed",
              requiredForDeploy: true
            }
          }]
        }
      }],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: []
    },
    inputs: [{
      id: PROCESS_OBJECT_INPUT_ID,
      label: "Process Object",
      type: "ontology_object",
      required: true,
      description: "The target Object type whose enumerable property represents process state.",
      ontologyObjectDependency: {
        sourceObjectTypeId: "ProcessObject",
        requiredProperties: [{
          id: processObject.primaryKey,
          type: processObject.properties.find((property) => property.id === processObject.primaryKey)?.type ?? "string"
        }]
      }
    }, ...(existingLogObject ? [{
      id: PROCESS_LOG_OBJECT_INPUT_ID,
      label: "Process Log Object",
      type: "ontology_object" as const,
      required: true,
      description: "An existing published Process Log Object type satisfying the Machinery Process Log contract.",
      ontologyObjectDependency: {
        sourceObjectTypeId: "ProcessLogObject",
        requiredProperties: logProperties
          .filter((property) => [logFields.logId, logFields.processId, logFields.oldState, logFields.newState, logFields.timestamp]
            .includes(property.id))
          .map((property) => ({ id: property.id, type: property.type }))
      }
    }] : []), {
      id: CHANGELOG_DATASET_INPUT_ID,
      label: "Changelog dataset",
      type: "project_dataset",
      required: true,
      description: "Target-project dataset containing processId, state, timestamp, and optional isDeleted columns."
    }],
    changelog: ["1.0.0: canonical managed Machinery Process Log installation"]
  };
  product.resourceManifest = marketplaceProductResourceManifest(product);
  return product;
}

export async function initializeManagedMachineryProcessLog(
  dependencies: MachineryProcessLogMarketplaceDependencies & { pipeline: PlatformPipelineService },
  context: MachineryProcessLogSetupContext,
  request: MachineryProcessLogSetupInstallRequest,
  actor: string,
  ontologyAuthorization?: PlatformPipelineOntologyAuthorization,
  bindingFieldsInput?: MachineryProcessLogBinding["fields"]
): Promise<MachineryProcessLogSetupInitializationResponse> {
  if (request.mode !== "managed" || request.source !== "external_changelog") {
    throw new Error("Only the managed external-changelog Process Log supports canonical Pipeline initialization.");
  }
  const processObjectTypeId = request.processObjectTypeId.trim();
  const logObjectTypeId = processLogObjectTypeId(processObjectTypeId, request.logObjectTypeId);
  const preflight = await preflightMachineryProcessLogSetup({
    ontology: dependencies.ontology,
    projects: dependencies.projects,
    objectIndex: dependencies.objectIndex
  }, context, request);
  if (preflight.status === "blocked") throw new Error(preflight.issues.join(" "));
  const bindingFields = bindingFieldsInput ?? preflight.binding?.fields ?? canonicalProcessLogFields();
  const resources = await dependencies.projects.listResources(context.projectId, {
    limit: 500,
    status: "active",
    metadataKeys: ["pipelineWorkspace", "pipelineDeployment", "pipelineBuildSchedules"],
    ...context.projectAccess
  });
  const pipelineResource = resources.items
    .filter((resource) => resource.resourceType === "data-pipeline")
    .filter((resource) => referencesObjectType(resource.metadata, logObjectTypeId))
    .sort((left, right) => left.resourceId.localeCompare(right.resourceId))[0];
  if (!pipelineResource) {
    throw new Error(`Managed Process Log Pipeline for '${logObjectTypeId}' was not found in the project.`);
  }
  const pipelineFilters = {
    projectId: context.projectId,
    resourceId: pipelineResource.resourceId,
    resourceType: "data-pipeline",
    ...context.projectAccess
  };
  const loaded = await dependencies.pipeline.workspace(pipelineFilters);
  let workspace = loaded.workspace;
  const output = workspace.localOutputs.find((candidate) =>
    candidate.ontologyOutput?.objectTypeId === logObjectTypeId
      || referencesObjectType(candidate.ontologyOutput, logObjectTypeId)
  );
  if (!output) throw new Error(`Managed Process Log Pipeline has no output for '${logObjectTypeId}'.`);
  const sourceDatasetResourceId = request.sourceDatasetResourceId?.trim()
    || workspace.localUploads.find((upload) => upload.sourceDataset?.resourceId)?.sourceDataset?.resourceId
    || workspace.localUploads[0]?.resourceId;
  if (!sourceDatasetResourceId) {
    throw new Error("Managed Process Log Pipeline has no bound external changelog dataset.");
  }
  const deployedArtifact = workspace.deployment?.status === "succeeded"
    ? workspace.deployment.artifacts?.find((artifact) => artifact.targetId === output.id)
    : undefined;
  let build: "already_succeeded" | "built" = deployedArtifact ? "already_succeeded" : "built";
  if (!deployedArtifact) {
    const deployment = await dependencies.pipeline.deployWorkspace({
      deployedBy: actor,
      scope: {
        mode: "selectedOutputs",
        outputCount: 1,
        outputIds: [output.id],
        syncCount: 0,
        syncIds: []
      }
    }, pipelineFilters, ontologyAuthorization);
    workspace = deployment.workspace;
  }
  const scheduleResponse = await dependencies.pipeline.schedules(pipelineFilters);
  const existingSchedule = scheduleResponse.schedules.find((schedule) =>
    schedule.enabled
    && schedule.targetOutputId === output.id
    && schedule.trigger.kind === "parent_update"
    && schedule.trigger.parentResourceId === sourceDatasetResourceId
  );
  let schedule: "existing" | "created" = existingSchedule ? "existing" : "created";
  if (!existingSchedule) {
    await dependencies.pipeline.mutateSchedule({
      operation: "create",
      targetOutputId: output.id,
      enabled: true,
      trigger: { kind: "parent_update", parentResourceId: sourceDatasetResourceId }
    }, actor, pipelineFilters);
  }
  const ontology = await machineryOntology({
    ontology: dependencies.ontology,
    projects: dependencies.projects,
    objectIndex: dependencies.objectIndex
  }, context);
  const objectIndex = objectIndexStatus(ontology, logObjectTypeId);
  return {
    ok: objectIndex === "ready",
    kind: "machinery_process_log_setup_initialization",
    generatedAt: new Date().toISOString(),
    projectId: context.projectId,
    status: objectIndex === "ready" ? "ready" : "pending_index",
    logObjectTypeId,
    pipelineResourceId: pipelineResource.resourceId,
    outputId: output.id,
    sourceDatasetResourceId,
    build,
    schedule,
    objectIndex,
    binding: {
      logObjectTypeId,
      fields: bindingFields
    }
  };
}

function objectIndexStatus(
  ontology: ReturnType<PlatformOntologyService["registry"]>,
  logObjectTypeId: string
): "ready" | "indexing" | "stale" | "unavailable" {
  const status = ontology.objectIndex?.status ?? "unavailable";
  const objectType = ontology.objectTypes.find((candidate) => candidate.id === logObjectTypeId);
  if (status === "ready" && objectType?.objectCountStatus === "ready") return "ready";
  if (status === "indexing") return "indexing";
  if (status === "stale") return "stale";
  return "unavailable";
}

function referencesObjectType(value: unknown, objectTypeId: string): boolean {
  if (typeof value === "string") return value === objectTypeId;
  if (Array.isArray(value)) return value.some((item) => referencesObjectType(item, objectTypeId));
  if (!value || typeof value !== "object") return false;
  return Object.entries(value as Record<string, unknown>).some(([key, item]) =>
    (key === "objectTypeId" || key === "targetObjectTypeId") && item === objectTypeId
      ? true
      : referencesObjectType(item, objectTypeId)
  );
}

function recordValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function processLogObjectTypeId(processObjectTypeId: string, requested?: string): string {
  return requested?.trim() || `${safeId(processObjectTypeId)}ProcessLog`;
}

function canonicalProcessLogFields(): MachineryProcessLogBinding["fields"] {
  return {
    logId: "logId",
    processId: "processId",
    oldState: "oldState",
    newState: "newState",
    timestamp: "timestamp",
    latest: "isLatest",
    stateDurationMillis: "stateDurationMillis",
    path: "path",
    actionTypeRid: "actionTypeRid",
    owningRid: "owningRid"
  };
}

function processLogProperties(): OntologyPropertyDefinition[] {
  return [
    property("logId", "Log ID", "string", true),
    property("processId", "Process ID", "string", true),
    property("oldState", "Old state", "string", true),
    property("newState", "New state", "string", true),
    property("timestamp", "Timestamp", "timestamp", true),
    property("isLatest", "Is latest", "boolean"),
    property("stateDurationMillis", "State duration (ms)", "long"),
    property("path", "Path (JSON)", "string"),
    property("actionTypeRid", "Action Type RID", "string"),
    property("owningRid", "Owning RID", "string")
  ];
}

function processLogColumns(fields: MachineryProcessLogBinding["fields"] = canonicalProcessLogFields()): PipelinePreviewColumn[] {
  const canonicalFields = canonicalProcessLogFields();
  const required = new Set([
    canonicalFields.logId,
    canonicalFields.processId,
    canonicalFields.oldState,
    canonicalFields.newState,
    canonicalFields.timestamp
  ]);
  const available = new Set(
    (Object.keys(canonicalFields) as Array<keyof MachineryProcessLogBinding["fields"]>)
      .filter((field) => Boolean(fields[field]))
      .map((field) => canonicalFields[field])
  );
  return processLogProperties()
    .filter((item) => required.has(item.id) || available.has(item.id))
    .map((item) => ({ key: item.id, label: localized(item.label, item.id), type: item.type }));
}

function logPropertyIdForField(
  columnKey: string,
  fields: MachineryProcessLogBinding["fields"]
): string {
  const canonicalField = Object.entries(canonicalProcessLogFields())
    .find(([, value]) => value === columnKey)?.[0] as keyof MachineryProcessLogBinding["fields"] | undefined;
  return (canonicalField ? fields[canonicalField] : undefined) ?? columnKey;
}

function property(
  id: string,
  label: string,
  type: OntologyPropertyDefinition["type"],
  required = false
): OntologyPropertyDefinition {
  return { id, label, type, required };
}

function localized(value: unknown, fallback: string): string {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const candidate of [record.en, record.default, ...Object.values(record)]) {
      if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
    }
  }
  return fallback;
}

function safeId(value: string): string {
  const normalized = value.trim().replace(/[^A-Za-z0-9_]/g, "");
  if (!normalized) throw new Error("Machinery Process Log requires a portable Object identifier.");
  return normalized;
}

function stableIdentity(parts: string[]): string {
  return createHash("sha256").update(parts.join("\u0000")).digest("hex").slice(0, 20);
}

function machineryProcessLogInstallationKey(projectId: string, productId: string): string {
  return `machinery-process-log-${stableIdentity([projectId, productId])}`;
}
