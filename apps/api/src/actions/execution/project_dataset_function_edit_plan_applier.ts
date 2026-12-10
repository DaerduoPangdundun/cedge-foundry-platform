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
import { authorizePlatformObjectRecord } from "../../platform/objects/access/platform_object_security.js";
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
  LogicFunctionOntologyEditPlanApplication,
} from "./logic_function_action_executor.js";
import type { OntologyEditPlanExecutionContext, OntologyEditPlanApplier } from "./ontology_edit_plan_context.js";
import {prepareProjectObjectEditWrite, projectObjectEditDigest, type ProjectObjectEditCommit,
  type ProjectObjectEditChange} from "../../platform/projects/model/platform_project_object_edit_journal.js";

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
  afterWrite?: (context: OntologyEditPlanExecutionContext, transactionId: string) => Promise<void>;
  ontology: Pick<PlatformOntologyService, "registry">;
  projects: Pick<PlatformProjectService,
    "getResource" | "listResourceFiles" | "readResourceFile" | "replaceResourceFiles" | "getResourceObjectEditCommit">;
  objects?: Partial<Pick<PlatformObjectService, "get">>;
}): OntologyEditPlanApplier {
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
          const prior = await options.projects.getResourceObjectEditCommit?.(resolution.projectId!, resolution.resourceId!,
            context.idempotencyKey, projectAccess(context));
          if (prior) {
            requireMatchingCommit(prior, context, resolution.objectType!);
            return {ok:true, blockers:[], warnings:resolution.warnings};
          }
          const snapshot = await readDatasetSnapshot(resolution, options.projects, projectAccess(context));
          if (resolution.objectType) {
            const conflict = expectedObjectConflict(snapshot, resolution.objectType, resolution.edits, context.expectedObjectProperties);
            if (conflict) resolution.blockers.push(conflict);
          }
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
  context: OntologyEditPlanExecutionContext,
  options: {
    afterWrite?: (context: OntologyEditPlanExecutionContext, transactionId: string) => Promise<void>;
    ontology: Pick<PlatformOntologyService, "registry">;
    projects: Pick<PlatformProjectService,
      "getResource" | "listResourceFiles" | "readResourceFile" | "replaceResourceFiles" | "getResourceObjectEditCommit">;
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
  let mutationSubmitted = false;
  try {
    if (!options.projects.getResourceObjectEditCommit)
      return blocked("Project Dataset mutation requires the native Object edit commit journal.");
    const prior = await options.projects.getResourceObjectEditCommit(resolution.projectId!, resolution.resourceId!, context.idempotencyKey, access);
    if (prior) {
      requireMatchingCommit(prior, context, resolution.objectType);
      mutationSubmitted = true;
      if (options.afterWrite) await options.afterWrite(context, prior.transactionId);
      return acknowledgedCommit(prior, resolution.warnings);
    }
    // Receipt recovery above only acknowledges an already committed write under
    // current principal/project access. A deleted Object need not reappear to
    // finish indexing. Every new mutation still requires current Object access.
    const authorizationBlockers = await authorizeEdits(resolution.edits, resolution.objectType, options.objects, principal, context);
    if (authorizationBlockers.length) return blocked(authorizationBlockers, false, resolution.warnings);
    const snapshot = await readDatasetSnapshot(resolution, options.projects, access);
    const conflict = expectedObjectConflict(snapshot, resolution.objectType, resolution.edits, context.expectedObjectProperties);
    if (conflict) return blocked(conflict, false, resolution.warnings);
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
    const createdObjects: ActionCreatedObjectReference[] = resolution.edits.flatMap((edit) =>
      edit.kind === "create_object" ? [{editId:edit.id, objectTypeId:edit.objectTypeId, objectId:edit.objectId}] : []);
    const historyEnabled = resolution.objectType.sourceBlueprint?.userEditPolicy?.historyEnabled === true;
    const objectEdit = prepareProjectObjectEditWrite({idempotencyKey:context.idempotencyKey,
      requestDigest:commitRequestDigest(context, resolution.objectType), objectTypeId:resolution.objectType.id,
      actionTypeId:context.actionTypeId, actionTypeVersion:context.actionTypeVersion, historyEnabled,
      storedProperties:resolution.objectType.sourceBlueprint?.userEditPolicy?.storeAllProperties ? "all" : "changed",
      changes:historyEnabled ? objectChanges(snapshot, applied.rows, resolution.objectType, resolution.edits) : [],
      createdObjects, rowCount:applied.rows.length,
      metadataPatch:{rowCount:applied.rows.length,
        actionMutation:{version:1, actionTypeId:context.actionTypeId, actionTypeVersion:context.actionTypeVersion,
          editPlanDigest:context.editPlanDigest,idempotencyKey:context.idempotencyKey,mutatedAt:artifact.materializedAt,rowCount:applied.rows.length},
        pipelineOutput:{...snapshot.output,materializedAt:artifact.materializedAt,rowCount:applied.rows.length}}
    });
    const write = await options.projects.replaceResourceFiles(
      resolution.projectId!,
      resolution.resourceId!,
      {
        ...access,
        expectedUpdatedAt: snapshot.resource.updatedAt,
        files: [file],
        objectEdit
      }
    );
    mutationSubmitted = true;

    if (options.afterWrite) {
      if (!write.activeView.transactionId) throw new Error("Dataset write did not return a durable source transaction identity.");
      await options.afterWrite(context, write.activeView.transactionId);
    }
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
    // The database can commit before projection confirmation loses its response.
    // Recover evidence using the same durable receipt; never infer rollback from a thrown transport error.
    if (!mutationSubmitted && options.projects.getResourceObjectEditCommit) {
      try {
        const committed = await options.projects.getResourceObjectEditCommit(resolution.projectId!, resolution.resourceId!, context.idempotencyKey, access);
        if (committed) {
          requireMatchingCommit(committed, context, resolution.objectType);
          mutationSubmitted = true;
        }
      } catch { /* Preserve the original failure; an unavailable receipt does not prove rollback. */ }
    }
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

function commitRequestDigest(context:OntologyEditPlanExecutionContext, objectType:OntologyObjectTypeDefinition):string {
  return projectObjectEditDigest({actionTypeId:context.actionTypeId,actionTypeVersion:context.actionTypeVersion,
    objectTypeId:objectType.id,editPlanDigest:context.editPlanDigest,editPlan:context.editPlan,
    expectedObjectProperties:context.expectedObjectProperties});
}
function requireMatchingCommit(commit:ProjectObjectEditCommit, context:OntologyEditPlanExecutionContext,
  objectType:OntologyObjectTypeDefinition):void {
  if (commit.projectId !== context.projectId || commit.actor !== context.actor || commit.objectTypeId !== objectType.id
    || commit.requestDigest !== commitRequestDigest(context, objectType))
    throw new Error("Execution idempotency key conflicts with the original Object edit commit.");
}
function acknowledgedCommit(commit:ProjectObjectEditCommit, warnings:string[]):LogicFunctionOntologyEditPlanApplication {
  return {ok:true,mutationSubmitted:true,retryable:false,blockers:[],warnings,
    ...(commit.createdObjects.length ? {createdObjects:commit.createdObjects} : {}),
    responsePreview:{projectId:commit.projectId,datasetResourceId:commit.datasetResourceId,transactionId:commit.transactionId,
      rowCount:commit.rowCount,createdObjects:commit.createdObjects}};
}
function objectChanges(snapshot:DatasetSnapshot, nextRows:string[][], objectType:OntologyObjectTypeDefinition,
  edits:DatasetObjectEdit[]):ProjectObjectEditChange[] {
  const columns = new Map(objectType.properties.map(property => [property.id,
    snapshot.columns.findIndex(column => column.key === (property.sourceField ?? property.id))]));
  const primary = columns.get(objectType.primaryKey)!;
  const project = (row:string[] | undefined) => row ? Object.fromEntries(objectType.properties.flatMap(property => {
    const index = columns.get(property.id)!;
    if (index < 0) return [];
    const cell = row[index] ?? "";
    const type = property.type.toLowerCase();
    if (cell && type === "boolean" && !["true","false"].includes(cell)) throw new Error("Object history encountered a noncanonical boolean source value.");
    const numeric = ["integer","long","double","float","number","decimal"].includes(type);
    if (cell && numeric && !Number.isFinite(Number(cell))) throw new Error("Object history encountered an invalid numeric source value.");
    const value = !cell ? null : type === "boolean" ? cell === "true" : numeric ? Number(cell) : cell;
    return [[property.id,value]];
  })) : null;
  return [...new Set(edits.map(edit => edit.objectId))].flatMap(objectId => {
    const beforeRows = snapshot.rows.filter(row => row[primary] === objectId), afterRows = nextRows.filter(row => row[primary] === objectId);
    if (beforeRows.length > 1 || afterRows.length > 1) throw new Error("Object history requires unique source identities.");
    const before = project(beforeRows[0]), after = project(afterRows[0]);
    if (projectObjectEditDigest(before) === projectObjectEditDigest(after)) return [];
    if (!objectType.sourceBlueprint?.userEditPolicy?.storeAllProperties && before && after) {
      const changed = [...new Set([...Object.keys(before),...Object.keys(after)])]
        .filter(key => projectObjectEditDigest(before[key] ?? null) !== projectObjectEditDigest(after[key] ?? null));
      return [{objectId,before:Object.fromEntries(changed.map(key => [key,before[key] ?? null])),
        after:Object.fromEntries(changed.map(key => [key,after[key] ?? null]))}];
    }
    return [{objectId,before,after}];
  });
}

function resolveDatasetPlan(
  context: OntologyEditPlanExecutionContext,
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
    "getResource" | "listResourceFiles" | "readResourceFile" | "replaceResourceFiles" | "getResourceObjectEditCommit">,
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

function expectedObjectConflict(
  snapshot: DatasetSnapshot,
  objectType: OntologyObjectTypeDefinition,
  edits: DatasetObjectEdit[],
  expected: OntologyEditPlanExecutionContext["expectedObjectProperties"]
): string | undefined {
  if (!expected) return undefined;
  const edit = edits[0];
  if (edits.length !== 1 || !edit || edit.kind !== "update_object"
    || expected.objectTypeId !== objectType.id || expected.objectId !== edit.objectId
    || !Object.keys(expected.properties).length) return "Invalid Dataset update concurrency condition.";
  const column = (propertyId: string) => {
    const property = objectType.properties.find(item => item.id === propertyId);
    return property ? snapshot.columns.findIndex(item => item.key === (property.sourceField ?? property.id)) : -1;
  };
  const primary = column(objectType.primaryKey);
  const matches = snapshot.rows.filter(row => primary >= 0 && row[primary] === edit.objectId);
  if (matches.length !== 1) return "Dataset update requires exactly one existing source row.";
  const row = matches[0]!;
  const equals = (properties: Record<string, unknown>) => Object.entries(properties).every(([key, value]) => {
    const index = column(key);
    return index >= 0 && (value === null || ["string", "number", "boolean"].includes(typeof value))
      && row[index] === (value === null ? "" : String(value));
  });
  // A replay may see the already-applied values after an index-queue failure.
  // It may not restore stale values after a later edit changed the row.
  if (equals(expected.properties) || equals(edit.properties)) return undefined;
  return "The application changed after this update was prepared. Refresh it and submit a new update.";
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
  context: OntologyEditPlanExecutionContext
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

function projectAccess(context: OntologyEditPlanExecutionContext): PlatformProjectAccessOptions {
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
