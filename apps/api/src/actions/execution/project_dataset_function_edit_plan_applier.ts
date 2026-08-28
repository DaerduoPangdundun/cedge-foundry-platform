import type {
  ActionCreatedObjectReference,
  ActionFunctionOntologyEdit
} from "#shared/actions";
import type { PipelineDeploymentArtifact, PipelinePreviewColumn } from "#shared/pipeline";
import type { OntologyObjectTypeDefinition, OntologyRegistryResponse } from "#shared/ontology";
import type {
  PlatformObjectRecord,
  PlatformObjectService,
  PlatformOntologyService,
  PlatformWriteExecutionOptions
} from "../../core/runtime/platform_runtime_services.js";
import { parseOntologyProjectDatasetDataSourceId } from "../../ontology/registry/platform_ontology_dataset_sources.js";
import { authorizePlatformObjectRecord } from "../../platform/objects/platform_object_security.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import {
  pipelineOutputArtifactFile,
  pipelineOutputFileRows
} from "../../pipeline/outputs/output_file_format.js";
import type {
  LogicFunctionOntologyEditExecutionContext,
  LogicFunctionOntologyEditPlanApplication,
  LogicFunctionOntologyEditPlanApplier
} from "./logic_function_action_executor.js";

type DatasetObjectEdit = Extract<ActionFunctionOntologyEdit, {
  kind: "create_object" | "update_object" | "delete_object";
}>;

interface DatasetResolution {
  objectType?: OntologyObjectTypeDefinition;
  projectId?: string;
  resourceId?: string;
  edits: DatasetObjectEdit[];
  blockers: string[];
  warnings: string[];
}

interface DatasetSnapshot {
  resource: PlatformProjectResourceRecord;
  columns: PipelinePreviewColumn[];
  rows: string[][];
  fileName: string;
  format: "csv" | "parquet";
  output: Record<string, unknown>;
}

export function createProjectDatasetFunctionEditPlanApplier(options: {
  ontology: Pick<PlatformOntologyService, "registry">;
  projects: Pick<PlatformProjectService,
    "getResource" | "listResourceFiles" | "readResourceFile" | "replaceResourceFiles" | "updateResource">;
  objects?: Partial<Pick<PlatformObjectService, "get">>;
}): LogicFunctionOntologyEditPlanApplier {
  return {
    name: "project_dataset_function_edit_plan",
    validate: async (context) => {
      const resolution = resolveDatasetPlan(context, options.ontology.registry({
        scope: "project",
        projectId: context.projectId,
        resourceId: context.resourceId,
        resourceType: context.resourceType
      }));
      if (!resolution.blockers.length) {
        try {
          await readDatasetSnapshot(resolution, options.projects, projectAccess(context));
        } catch (error) {
          resolution.blockers.push(errorMessage(error));
        }
      }
      return {
        ok: resolution.blockers.length === 0,
        blockers: resolution.blockers,
        warnings: resolution.warnings
      };
    },
    apply: async (context, executionOptions) => applyDatasetPlan(context, options, executionOptions)
  };
}

async function applyDatasetPlan(
  context: LogicFunctionOntologyEditExecutionContext,
  options: {
    ontology: Pick<PlatformOntologyService, "registry">;
    projects: Pick<PlatformProjectService,
      "getResource" | "listResourceFiles" | "readResourceFile" | "replaceResourceFiles" | "updateResource">;
    objects?: Partial<Pick<PlatformObjectService, "get">>;
  },
  executionOptions?: PlatformWriteExecutionOptions
): Promise<LogicFunctionOntologyEditPlanApplication> {
  if (!executionOptions?.resolvePrincipal) {
    return blocked("Project Dataset mutation requires a current principal resolver at execution time.");
  }
  const principal = executionOptions.currentPrincipal ?? await executionOptions.resolvePrincipal(context.actor ?? "", {
    organizationId: context.organizationId,
    spaceId: context.spaceId
  });
  if (!principal) {
    return blocked(`Function Action actor '${context.actor ?? ""}' is disabled, deleted, or unavailable in the current tenant.`);
  }
  if (!context.actor || !principal.id || principal.id.trim().toLowerCase() !== context.actor.trim().toLowerCase()) {
    return blocked(`Function Action execution principal does not match actor '${context.actor ?? ""}'.`);
  }
  if (executionOptions.signal?.aborted) {
    return blocked("Function Ontology edit plan was cancelled before Project Dataset mutation.", true);
  }

  const ontology = options.ontology.registry({
    scope: "project",
    projectId: context.projectId,
    resourceId: context.resourceId,
    resourceType: context.resourceType
  });
  const resolution = resolveDatasetPlan(context, ontology);
  if (resolution.blockers.length || !resolution.objectType) {
    return blocked(resolution.blockers, false, resolution.warnings);
  }
  const access: PlatformProjectAccessOptions = {
    actor: principal.id,
    ...(principal.groups?.length ? { actorGroups: principal.groups } : {}),
    ...(principal.permissions?.length ? { actorPermissions: principal.permissions } : {}),
    organizationId: context.organizationId,
    spaceId: context.spaceId
  };
  const authorizationBlockers = await authorizeEdits(
    resolution.edits,
    resolution.objectType,
    options.objects,
    principal,
    context
  );
  if (authorizationBlockers.length) return blocked(authorizationBlockers, false, resolution.warnings);

  let mutationSubmitted = false;
  try {
    const snapshot = await readDatasetSnapshot(resolution, options.projects, access);
    const applied = applyEdits(snapshot, resolution.objectType, resolution.edits);
    if (applied.blockers.length) return blocked(applied.blockers, false, resolution.warnings);
    if (!options.projects.replaceResourceFiles || !options.projects.getResource) {
      return blocked("Project Dataset replacement service is unavailable.", false, resolution.warnings);
    }
    const artifact: PipelineDeploymentArtifact = {
      targetId: stringValue(snapshot.output.outputId) || `action-${resolution.objectType.id}`,
      nodeKind: "localOutput",
      datasetResourceId: resolution.resourceId,
      datasetName: snapshot.resource.name,
      materializedAt: new Date().toISOString(),
      rowCount: applied.rows.length,
      columns: snapshot.columns,
      rows: applied.rows,
      ...(recordValue(snapshot.output.outputContract)
        ? { outputContract: snapshot.output.outputContract as PipelineDeploymentArtifact["outputContract"] }
        : {}),
      provenance: {
        provider: "governed-action",
        sourceIds: [],
        syncIds: [],
        security: { markings: [] },
        diagnostics: [`Action ${context.actionTypeId}@${context.actionTypeVersion}`]
      }
    };
    const file = await pipelineOutputArtifactFile(artifact, "action-output", "", snapshot.format);
    const write = await options.projects.replaceResourceFiles(
      resolution.projectId!,
      resolution.resourceId!,
      {
        ...access,
        expectedUpdatedAt: snapshot.resource.updatedAt,
        files: [file]
      }
    );
    mutationSubmitted = true;

    const refreshed = await options.projects.getResource(resolution.projectId!, resolution.resourceId!, access);
    await options.projects.updateResource(resolution.projectId!, resolution.resourceId!, {
      ...access,
      expectedUpdatedAt: refreshed.resource.updatedAt,
      metadataPatch: {
        rowCount: applied.rows.length,
        actionMutation: {
          version: 1,
          actionTypeId: context.actionTypeId,
          actionTypeVersion: context.actionTypeVersion,
          editPlanDigest: context.editPlanDigest,
          idempotencyKey: context.idempotencyKey,
          mutatedAt: artifact.materializedAt,
          rowCount: applied.rows.length
        },
        pipelineOutput: {
          ...snapshot.output,
          materializedAt: artifact.materializedAt,
          rowCount: applied.rows.length
        }
      }
    });
    const createdObjects: ActionCreatedObjectReference[] = resolution.edits.flatMap((edit) =>
      edit.kind === "create_object"
        ? [{ editId: edit.id, objectTypeId: edit.objectTypeId, objectId: edit.objectId }]
        : []
    );
    return {
      ok: true,
      mutationSubmitted: true,
      retryable: false,
      blockers: [],
      warnings: resolution.warnings,
      ...(createdObjects.length ? { createdObjects } : {}),
      responsePreview: {
        projectId: resolution.projectId,
        datasetResourceId: resolution.resourceId,
        transactionId: write.activeView.transactionId,
        rowCount: applied.rows.length,
        createdObjects
      }
    };
  } catch (error) {
    return {
      ok: false,
      mutationSubmitted,
      retryable: retryableError(error),
      blockers: [errorMessage(error)],
      warnings: mutationSubmitted
        ? [...resolution.warnings, "Retry must reuse the Function Action outbox idempotency identity."]
        : resolution.warnings
    };
  }
}

function resolveDatasetPlan(
  context: LogicFunctionOntologyEditExecutionContext,
  ontology: OntologyRegistryResponse
): DatasetResolution {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const unsupported = context.editPlan.edits.filter((edit) =>
    edit.kind !== "create_object" && edit.kind !== "update_object" && edit.kind !== "delete_object"
  );
  if (unsupported.length) {
    blockers.push(`Project Dataset Function edits do not support: ${[...new Set(unsupported.map((edit) => edit.kind))].join(", ")}.`);
  }
  const edits = context.editPlan.edits.filter((edit): edit is DatasetObjectEdit =>
    edit.kind === "create_object" || edit.kind === "update_object" || edit.kind === "delete_object"
  );
  if (!edits.length) blockers.push("Project Dataset Function edit plan contains no object edits.");
  const objectTypeIds = new Set(edits.map((edit) => edit.objectTypeId));
  if (objectTypeIds.size !== 1) {
    blockers.push("A Project Dataset Function edit plan must target exactly one object type for atomic replacement.");
  }
  const objectType = ontology.objectTypes.find((candidate) => candidate.id === [...objectTypeIds][0]);
  if (!objectType) {
    blockers.push(`Ontology object type '${[...objectTypeIds][0] ?? ""}' is unavailable in project scope.`);
    return { edits, blockers, warnings };
  }
  if (objectType.sourceBlueprint?.manualEditsAllowed !== true) {
    blockers.push(`Ontology object type '${objectType.id}' does not allow governed manual edits.`);
  }
  if (objectType.sourceBlueprint?.writeMode === "append_only_governed"
    && edits.some((edit) => edit.kind !== "create_object")) {
    blockers.push(`Ontology object type '${objectType.id}' is append-only and cannot be updated or deleted.`);
  }
  for (const edit of edits) validateEditSchema(edit, objectType, blockers);
  const bindings = objectType.dataSources
    .map(parseOntologyProjectDatasetDataSourceId)
    .filter((binding): binding is NonNullable<typeof binding> => Boolean(binding));
  if (bindings.length !== 1) {
    blockers.push(`Ontology object type '${objectType.id}' must resolve to exactly one Project Dataset; found ${bindings.length}.`);
    return { objectType, edits, blockers, warnings };
  }
  const binding = bindings[0]!;
  if (binding.projectId !== context.projectId) {
    blockers.push(`Project Dataset '${binding.resourceId}' is outside Action project '${context.projectId}'.`);
  }
  if (objectType.security?.inheritance === "override") {
    warnings.push("Current principal object and property authorization will be re-evaluated immediately before Dataset mutation.");
  }
  return {
    objectType,
    projectId: binding.projectId,
    resourceId: binding.resourceId,
    edits,
    blockers,
    warnings
  };
}

function validateEditSchema(
  edit: DatasetObjectEdit,
  objectType: OntologyObjectTypeDefinition,
  blockers: string[]
): void {
  if (edit.kind === "update_object" && Object.hasOwn(edit.properties, objectType.primaryKey)) {
    blockers.push(`Function edit '${edit.id}' cannot modify primary key '${objectType.primaryKey}'.`);
  }
  if (edit.kind === "delete_object") return;
  for (const propertyId of Object.keys(edit.properties)) {
    if (!objectType.properties.some((property) => property.id === propertyId)) {
      blockers.push(`Function edit '${edit.id}' references unknown property '${propertyId}'.`);
    }
  }
}

async function readDatasetSnapshot(
  resolution: DatasetResolution,
  projects: Pick<PlatformProjectService,
    "getResource" | "listResourceFiles" | "readResourceFile" | "replaceResourceFiles" | "updateResource">,
  access: PlatformProjectAccessOptions
): Promise<DatasetSnapshot> {
  if (!resolution.projectId || !resolution.resourceId || !resolution.objectType || !projects.getResource) {
    throw new Error("Project Dataset binding is incomplete.");
  }
  const response = await projects.getResource(resolution.projectId, resolution.resourceId, access);
  const resource = response.resource;
  if (resource.resourceType !== "dataset" || resource.status !== "active") {
    throw new Error(`Project Dataset '${resolution.resourceId}' is not an active Dataset resource.`);
  }
  const output = recordValue(resource.metadata?.pipelineOutput);
  if (!output || !resource.metadata?.pipelineOutputKey) {
    throw new Error(`Project Dataset '${resolution.resourceId}' is not a governed Pipeline output.`);
  }
  const columns = pipelineColumns(output.columns);
  if (!columns.length) throw new Error(`Project Dataset '${resolution.resourceId}' has no persisted column contract.`);
  const files = await projects.listResourceFiles(resolution.projectId, resolution.resourceId, {
    ...access,
    limit: 10
  });
  const supported = files.items.filter((file) => {
    const name = file.fileName.toLowerCase();
    return name.endsWith(".csv") || name.endsWith(".parquet");
  });
  if (supported.length !== 1) {
    throw new Error(`Project Dataset '${resolution.resourceId}' requires exactly one active CSV or Parquet snapshot; found ${supported.length}.`);
  }
  const file = supported[0]!;
  const content = await projects.readResourceFile(resolution.projectId, resolution.resourceId, file.fileId, access);
  return {
    resource,
    columns,
    rows: await pipelineOutputFileRows(content.content, file.fileName, columns),
    fileName: file.fileName,
    format: file.fileName.toLowerCase().endsWith(".parquet") ? "parquet" : "csv",
    output
  };
}

function applyEdits(
  snapshot: DatasetSnapshot,
  objectType: OntologyObjectTypeDefinition,
  edits: DatasetObjectEdit[]
): { rows: string[][]; blockers: string[] } {
  const blockers: string[] = [];
  const rows = snapshot.rows.map((row) => [...row]);
  const propertyColumn = new Map(objectType.properties.map((property) => [
    property.id,
    snapshot.columns.findIndex((column) => column.key === (property.sourceField ?? property.id))
  ]));
  const primaryKeyColumn = propertyColumn.get(objectType.primaryKey) ?? -1;
  if (primaryKeyColumn < 0) {
    return { rows, blockers: [`Primary key '${objectType.primaryKey}' has no Dataset column.`] };
  }
  for (const edit of edits) {
    const rowIndex = rows.findIndex((row) => row[primaryKeyColumn] === edit.objectId);
    if (edit.kind === "delete_object") {
      if (rowIndex >= 0) rows.splice(rowIndex, 1);
      continue;
    }
    const values = new Map<string, string>();
    for (const [propertyId, value] of Object.entries(edit.properties)) {
      const columnIndex = propertyColumn.get(propertyId) ?? -1;
      if (columnIndex < 0) {
        blockers.push(`Function edit '${edit.id}' property '${propertyId}' has no Dataset column.`);
        continue;
      }
      values.set(propertyId, datasetCell(value, edit.id, propertyId, blockers));
    }
    if (blockers.length) continue;
    if (edit.kind === "create_object") {
      const created = snapshot.columns.map(() => "");
      created[primaryKeyColumn] = edit.objectId;
      for (const [propertyId, value] of values) created[propertyColumn.get(propertyId)!] = value;
      const missing = objectType.properties.find((property) => {
        const columnIndex = propertyColumn.get(property.id) ?? -1;
        return property.required && (columnIndex < 0 || !created[columnIndex]?.trim());
      });
      if (missing) {
        blockers.push(`Function create edit '${edit.id}' is missing required property '${missing.id}'.`);
        continue;
      }
      if (rowIndex >= 0) {
        if (!rowsEqual(rows[rowIndex]!, created)) {
          blockers.push(`Function create edit '${edit.id}' conflicts with existing object '${edit.objectId}'.`);
        }
      } else {
        rows.push(created);
      }
      continue;
    }
    if (rowIndex < 0) {
      blockers.push(`Function update edit '${edit.id}' targets missing object '${edit.objectId}'.`);
      continue;
    }
    for (const [propertyId, value] of values) rows[rowIndex]![propertyColumn.get(propertyId)!] = value;
    const missing = objectType.properties.find((property) => {
      const columnIndex = propertyColumn.get(property.id) ?? -1;
      return property.required && (columnIndex < 0 || !rows[rowIndex]![columnIndex]?.trim());
    });
    if (missing) blockers.push(`Function update edit '${edit.id}' clears required property '${missing.id}'.`);
  }
  return { rows, blockers };
}

async function authorizeEdits(
  edits: DatasetObjectEdit[],
  objectType: OntologyObjectTypeDefinition,
  objects: Partial<Pick<PlatformObjectService, "get">> | undefined,
  principal: NonNullable<PlatformWriteExecutionOptions["currentPrincipal"]>,
  context: LogicFunctionOntologyEditExecutionContext
): Promise<string[]> {
  if (objectType.security?.inheritance !== "override") return [];
  const access = {
    mode: "write" as const,
    principal,
    projectId: context.projectId,
    resourceId: context.resourceId,
    resourceType: context.resourceType,
    organizationId: context.organizationId,
    spaceId: context.spaceId,
    scope: "project" as const
  };
  const blockers: string[] = [];
  for (const edit of edits) {
    if (edit.kind === "create_object") {
      const candidate: PlatformObjectRecord = {
        objectTypeId: edit.objectTypeId,
        objectId: edit.objectId,
        properties: { ...edit.properties, [objectType.primaryKey]: edit.objectId }
      };
      const authorization = authorizePlatformObjectRecord(candidate, objectType, access);
      if (!authorization.record) {
        blockers.push(`Function create edit '${edit.id}' is denied by current object-security policy.`);
        continue;
      }
      const denied = Object.keys(candidate.properties).find((propertyId) =>
        authorization.decision.redactedPropertyIds.includes(propertyId)
      );
      if (denied) blockers.push(`Function create edit '${edit.id}' cannot write protected property '${denied}'.`);
      continue;
    }
    if (!objects?.get) {
      blockers.push(`Function edit '${edit.id}' requires authoritative Object Service lookup at execution time.`);
      continue;
    }
    const record = await objects.get(edit.objectTypeId, edit.objectId, access, { scope: "project" });
    if (!record) {
      blockers.push(`Function edit '${edit.id}' targets an object not visible to the current principal.`);
      continue;
    }
    if (edit.kind === "update_object") {
      const denied = Object.keys(edit.properties).find((propertyId) =>
        record.security?.redactedPropertyIds.includes(propertyId)
      );
      if (denied) blockers.push(`Function update edit '${edit.id}' cannot write protected property '${denied}'.`);
    }
  }
  return blockers;
}

function projectAccess(context: LogicFunctionOntologyEditExecutionContext): PlatformProjectAccessOptions {
  return {
    actor: context.actor,
    organizationId: context.organizationId,
    spaceId: context.spaceId
  };
}

function pipelineColumns(value: unknown): PipelinePreviewColumn[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    const column = recordValue(candidate);
    const key = stringValue(column?.key);
    const type = stringValue(column?.type);
    if (!column || !key || !type) return [];
    return [{ key, type, label: stringValue(column.label) || key }];
  });
}

function datasetCell(value: unknown, editId: string, propertyId: string, blockers: string[]): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  blockers.push(`Function edit '${editId}' property '${propertyId}' is not a scalar Dataset value.`);
  return "";
}

function rowsEqual(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function recordValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function retryableError(error: unknown): boolean {
  const status = typeof error === "object" && error !== null && "status" in error
    ? Number((error as { status?: unknown }).status)
    : 500;
  return status === 409 || status === 429 || status >= 500;
}

function blocked(
  blockers: string | string[],
  retryable = false,
  warnings: string[] = []
): LogicFunctionOntologyEditPlanApplication {
  return {
    ok: false,
    mutationSubmitted: false,
    retryable,
    blockers: Array.isArray(blockers) ? blockers : [blockers],
    warnings
  };
}
