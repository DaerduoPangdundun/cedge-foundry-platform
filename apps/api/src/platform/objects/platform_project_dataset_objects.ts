import type {
  OntologyLinkDefinition,
  OntologyObjectTypeDefinition,
  OntologyPropertyDefinition,
  OntologyRegistryResponse
} from "#shared/ontology";
import { ontologyPropertyTypeIsNumeric } from "#shared/ontology";
import type { PlatformObjectRecord } from "#shared/objects";
import type {
  PlatformProjectResourceFileRecord,
  PlatformProjectAccessOptions,
  PlatformProjectService
} from "../projects/platform_project_contract.js";
import {
  DATA_PIPELINE_RESOURCE_TYPE,
  type PipelineDeploymentArtifact,
  type PipelineWorkspaceState
} from "#shared";
import type { PlatformObjectSetAccessRequest } from "../../core/runtime/platform_runtime_services.js";
import {
  projectPermissionAccessElevation,
  projectServiceAccessElevation
} from "../projects/platform_project_access_elevation.js";
import {
  accessCanUseFullObjectScope,
  fullObjectScopeServiceAuditEvidence,
  principalCanUseFullObjectScope
} from "./platform_object_scope_access.js";
import {
  parseOntologyProjectDatasetDataSourceId,
  type PlatformOntologyDatasetDataSourceBinding
} from "../../ontology/registry/platform_ontology_dataset_sources.js";
import {
  materializePlatformObjectRecords,
  platformObjectProviderRegistry,
  type PlatformObjectProviderDefinition,
  type PlatformObjectProviderInput,
  type PlatformObjectProviderLinkContext
} from "./platform_object_provider.js";

type DatasetRow = Record<string, unknown>;

const DEFAULT_MAX_DATASET_ROWS = 10_000;
const DATASET_FILE_PAGE_LIMIT = 500;
const DATASET_MAX_FILE_PAGES = 100;

export function ontologyDatasetObjectProviderRegistry(ontology: OntologyRegistryResponse) {
  const providers = ontologyDatasetProviderDefinitions(ontology);
  return providers.length ? platformObjectProviderRegistry(providers) : undefined;
}

export async function materializeOntologyProjectDatasetObjects(
  ontology: OntologyRegistryResponse,
  projects: PlatformProjectService | undefined,
  access?: PlatformObjectSetAccessRequest
): Promise<PlatformObjectRecord[]> {
  if (!projects) return [];
  const projectAccess = projectAccessOptionsFromObjectAccess(access);
  if (!projectAccess) return [];
  const generatedAt = new Date().toISOString();
  const datasetJoinRowsByLink = await readDatasetJoinRows(
    ontology.links,
    projects,
    projectAccess,
    access
  );
  const inputs: Array<PlatformObjectProviderInput<DatasetRow>> = [];
  for (const objectType of ontology.objectTypes) {
    for (const binding of datasetBindingsForObjectType(objectType).filter((binding) => bindingVisibleForAccess(binding, access))) {
      const rows = await readDatasetRows(projects, objectType, binding, projectAccess);
      if (!rows.length) continue;
      inputs.push({
        provider: ontologyDatasetProviderDefinition(
          objectType,
          binding,
          ontology.links,
          ontology.objectTypes,
          datasetJoinRowsByLink
        ),
        rows
      });
    }
  }
  return inputs.length
    ? materializePlatformObjectRecords({
      generatedAt,
      sourceSystem: "foundry-project-files",
      providers: inputs
    })
    : [];
}

function ontologyDatasetProviderDefinitions(
  ontology: OntologyRegistryResponse
): Array<PlatformObjectProviderDefinition<DatasetRow>> {
  return ontology.objectTypes.flatMap((objectType) =>
    datasetBindingsForObjectType(objectType).map((binding) =>
      ontologyDatasetProviderDefinition(objectType, binding, ontology.links, ontology.objectTypes)
    )
  );
}

function ontologyDatasetProviderDefinition(
  objectType: OntologyObjectTypeDefinition,
  binding: PlatformOntologyDatasetDataSourceBinding,
  links: OntologyLinkDefinition[] = [],
  objectTypes: OntologyObjectTypeDefinition[] = [],
  datasetJoinRowsByLink: ReadonlyMap<string, DatasetRow[]> = new Map()
): PlatformObjectProviderDefinition<DatasetRow> {
  const relationshipScope = `project:${binding.projectId}`;
  return {
    id: `ontology.dataset.${safeProviderId(objectType.id)}.${safeProviderId(binding.projectId)}.${safeProviderId(binding.resourceId)}`,
    objectTypeId: objectType.id,
    dataSourceId: binding.dataSourceId,
    mode: "dataset",
    primaryKey: objectType.primaryKey,
    displayField: objectType.displayField,
    fallbackIdPrefix: objectType.id,
    ...(objectType.spatial
      && (
        objectType.spatial.pointBindings.length
        || objectType.spatial.trackBindings?.length
        || objectType.spatial.shapeBindings?.length
        || objectType.spatial.h3Bindings?.length
      )
      ? { spatial: objectType.spatial }
      : {}),
    relationshipScope,
    links: ontologyDatasetLinkResolvers(objectType, links, objectTypes, relationshipScope, datasetJoinRowsByLink),
    lineage: {
      sourceInstanceId: binding.resourceId,
      providerVersion: "ontology-project-dataset-v2"
    }
  };
}

function ontologyDatasetLinkResolvers(
  objectType: OntologyObjectTypeDefinition,
  links: OntologyLinkDefinition[],
  objectTypes: OntologyObjectTypeDefinition[],
  relationshipScope: string,
  datasetJoinRowsByLink: ReadonlyMap<string, DatasetRow[]> = new Map()
): NonNullable<PlatformObjectProviderDefinition<DatasetRow>["links"]> {
  return links
    .filter((link) =>
      link.implemented &&
      link.from === objectType.id
    )
    .map((link) => ({
      linkTypeId: link.id,
      resolve: (row, context) => {
        if (link.joinMethod === "dataset" && link.datasetJoin) {
          const sourceValue = row[link.datasetJoin.fromProperty];
          if (emptyJoinValue(sourceValue)) return [];
          if (!datasetJoinRowsByLink.has(link.id)) {
            throw new Error(`Ontology link ${link.id} backing dataset is unavailable inside ${relationshipScope}.`);
          }
          const joinRows = datasetJoinRowsByLink.get(link.id) ?? [];
          const targetValues = joinRows
            .filter((joinRow) => joinValuesEqual(valueAtField(joinRow, link.datasetJoin!.fromColumn), sourceValue))
            .map((joinRow) => valueAtField(joinRow, link.datasetJoin!.toColumn))
            .filter((value) => !emptyJoinValue(value));
          return resolveAdvancedLinkTargets(
            link,
            targetValues,
            link.datasetJoin.toProperty,
            context,
            relationshipScope
          );
        }
        if (link.joinMethod === "object_type" && link.backingObject) {
          const sourceValue = row[objectType.primaryKey];
          if (emptyJoinValue(sourceValue)) return [];
          const backingRecords = context.recordsByObjectType.get(link.backingObject.objectTypeId) ?? [];
          const targetValues = backingRecords
            .filter((record) => joinValuesEqual(record.properties[link.backingObject!.fromProperty], sourceValue))
            .map((record) => record.properties[link.backingObject!.toProperty])
            .filter((value) => !emptyJoinValue(value));
          const targetPrimaryKey = objectTypes.find((candidate) => candidate.id === link.to)?.primaryKey;
          if (!targetPrimaryKey) {
            throw new Error(`Ontology link ${link.id} could not resolve the target primary key for ${link.to}.`);
          }
          return resolveAdvancedLinkTargets(link, targetValues, targetPrimaryKey, context, relationshipScope);
        }
        if (!link.sourceProperty?.trim() || !link.targetProperty?.trim()) return [];
        const sourceProperty = link.sourceProperty!;
        const targetProperty = link.targetProperty!;
        const joinValue = row[sourceProperty];
        if (joinValue === undefined || joinValue === null || String(joinValue).trim() === "") return [];
        const targetIds = Array.from(new Set(
          context.recordIdsByField(link.to, targetProperty, joinValue, relationshipScope)
        ));
        if (!targetIds.length) {
          if (link.unresolvedTargetPolicy === "omit") return [];
          throw new Error(
            `Ontology link ${link.id} could not resolve ${objectType.id}.${sourceProperty}=${String(joinValue)} ` +
            `to ${link.to}.${targetProperty} inside ${relationshipScope}`
          );
        }
        if ((link.cardinality === "many_to_one" || link.cardinality === "one_to_one") && targetIds.length !== 1) {
          throw new Error(
            `Ontology link ${link.id} requires exactly one ${link.to} target for ` +
            `${objectType.id}.${sourceProperty}=${String(joinValue)} inside ${relationshipScope}; found ${targetIds.length}`
          );
        }
        return targetIds;
      }
    }));
}

function resolveAdvancedLinkTargets(
  link: OntologyLinkDefinition,
  targetValues: unknown[],
  targetProperty: string,
  context: PlatformObjectProviderLinkContext,
  relationshipScope: string
): string[] {
  const targetIds = Array.from(new Set(targetValues.flatMap((targetValue) => {
    const ids = context.recordIdsByField(link.to, targetProperty, targetValue, relationshipScope);
    if (!ids.length) {
      throw new Error(
        `Ontology link ${link.id} could not resolve ${link.to}.${targetProperty}=${String(targetValue)} inside ${relationshipScope}`
      );
    }
    return ids;
  })));
  if (link.cardinality === "one_to_one" && targetIds.length > 1) {
    throw new Error(`Ontology link ${link.id} requires at most one target; found ${targetIds.length}.`);
  }
  return targetIds;
}

function emptyJoinValue(value: unknown): boolean {
  return value === undefined || value === null || String(value).trim() === "";
}

function joinValuesEqual(left: unknown, right: unknown): boolean {
  if (emptyJoinValue(left) || emptyJoinValue(right)) return false;
  return String(left) === String(right);
}

async function readDatasetJoinRows(
  links: OntologyLinkDefinition[],
  projects: PlatformProjectService,
  access: PlatformProjectAccessOptions,
  objectAccess?: PlatformObjectSetAccessRequest
): Promise<Map<string, DatasetRow[]>> {
  const rowsByLink = new Map<string, DatasetRow[]>();
  for (const link of links) {
    if (!link.implemented || link.joinMethod !== "dataset" || !link.datasetJoin) continue;
    const binding = parseOntologyProjectDatasetDataSourceId(link.datasetJoin.dataSourceId);
    if (!binding || !bindingVisibleForAccess(binding, objectAccess)) continue;
    try {
      const resource = projects.getResource
        ? await projects.getResource(binding.projectId, binding.resourceId, access)
        : undefined;
      if (resource?.resource.resourceType === DATA_PIPELINE_RESOURCE_TYPE) {
        rowsByLink.set(link.id, deployedPipelineJoinRows(resource.resource.metadata, link));
        continue;
      }
      const files = await projects.listResourceFiles(binding.projectId, binding.resourceId, access);
      const file = preferredDelimitedFile(files.items);
      if (file) {
        const content = await projects.readResourceFile(binding.projectId, binding.resourceId, file.fileId, access);
        rowsByLink.set(
          link.id,
          parseDelimitedRows(content.content.toString("utf8"), file.fileName).slice(0, maxDatasetRows())
        );
        continue;
      }
      if (resource && generatedJoinTableResourceMatches(resource.resource.metadata, link)) {
        rowsByLink.set(link.id, []);
      }
    } catch {
      continue;
    }
  }
  return rowsByLink;
}

function deployedPipelineJoinRows(
  metadata: Record<string, unknown> | undefined,
  link: OntologyLinkDefinition
): DatasetRow[] {
  const mapping = link.datasetJoin;
  if (!mapping) throw new Error(`Ontology link ${link.id} has no dataset mapping.`);
  const workspace = pipelineWorkspaceFromResourceMetadata(metadata);
  if (workspace?.deployment?.status !== "succeeded") {
    throw new Error(`Ontology link ${link.id} pipeline join table has no successful deployment.`);
  }
  const candidates = (workspace.deployment.artifacts ?? []).filter((artifact) => {
    const columns = artifact.columns.map((column) => normalizedFieldName(column.key));
    return columns.includes(normalizedFieldName(mapping.fromColumn))
      && columns.includes(normalizedFieldName(mapping.toColumn));
  });
  if (candidates.length !== 1) {
    throw new Error(
      `Ontology link ${link.id} pipeline join table requires exactly one deployed output with columns ` +
      `${mapping.fromColumn} and ${mapping.toColumn}; found ${candidates.length}.`
    );
  }
  return deploymentArtifactRows(candidates[0]!).slice(0, maxDatasetRows());
}

function generatedJoinTableResourceMatches(
  metadata: Record<string, unknown> | undefined,
  link: OntologyLinkDefinition
): boolean {
  const generated = metadata?.generatedJoinTable;
  if (!generated || typeof generated !== "object" || Array.isArray(generated) || !link.datasetJoin) return false;
  const contract = generated as Record<string, unknown>;
  const columns = Array.isArray(contract.columns) ? contract.columns.map(String) : [];
  return contract.linkId === link.id
    && contract.dataSourceId === link.datasetJoin.dataSourceId
    && columns.length === 2
    && columns[0] === link.datasetJoin.fromColumn
    && columns[1] === link.datasetJoin.toColumn;
}

function datasetBindingsForObjectType(objectType: OntologyObjectTypeDefinition): PlatformOntologyDatasetDataSourceBinding[] {
  return objectType.dataSources
    .map(parseOntologyProjectDatasetDataSourceId)
    .filter((binding): binding is PlatformOntologyDatasetDataSourceBinding => Boolean(binding));
}

async function readDatasetRows(
  projects: PlatformProjectService,
  objectType: OntologyObjectTypeDefinition,
  binding: PlatformOntologyDatasetDataSourceBinding,
  access: PlatformProjectAccessOptions
): Promise<DatasetRow[]> {
  try {
    const pipelineRows = await readPipelineOutputRows(projects, objectType, binding, access);
    if (pipelineRows.length) return pipelineRows;
    const files = await listAllDelimitedDatasetFiles(projects, binding, access);
    const rows: DatasetRow[] = [];
    const limit = maxDatasetRows();
    for (const file of files) {
      if (rows.length >= limit) break;
      const content = await projects.readResourceFile(binding.projectId, binding.resourceId, file.fileId, access);
      const remaining = limit - rows.length;
      rows.push(...parseDelimitedRows(content.content.toString("utf8"), file.fileName).slice(0, remaining));
    }
    return rows.map((row) => ontologyObjectRow(row, objectType));
  } catch {
    return [];
  }
}

async function listAllDelimitedDatasetFiles(
  projects: PlatformProjectService,
  binding: PlatformOntologyDatasetDataSourceBinding,
  access: PlatformProjectAccessOptions
): Promise<PlatformProjectResourceFileRecord[]> {
  const files: PlatformProjectResourceFileRecord[] = [];
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < DATASET_MAX_FILE_PAGES; page += 1) {
    const response = await projects.listResourceFiles(binding.projectId, binding.resourceId, {
      ...access,
      limit: DATASET_FILE_PAGE_LIMIT,
      ...(cursor ? { cursor } : {})
    });
    files.push(...response.items.filter(isDelimitedFile));
    const next = response.page.nextCursor;
    if (!next) return files;
    if (seenCursors.has(next)) throw new Error("Project Dataset file cursor did not advance.");
    seenCursors.add(next);
    cursor = next;
  }
  throw new Error("Project Dataset file inventory exceeded the object materialization budget.");
}

async function readPipelineOutputRows(
  projects: PlatformProjectService,
  objectType: OntologyObjectTypeDefinition,
  binding: PlatformOntologyDatasetDataSourceBinding,
  access: PlatformProjectAccessOptions
): Promise<DatasetRow[]> {
  if (!projects.getResource) return [];
  const response = await projects.getResource(binding.projectId, binding.resourceId, access);
  if (response.resource.resourceType !== DATA_PIPELINE_RESOURCE_TYPE) return [];
  const workspace = pipelineWorkspaceFromResourceMetadata(response.resource.metadata);
  if (workspace?.deployment?.status !== "succeeded") return [];
  const artifactsByTargetId = new Map(
    (workspace.deployment.artifacts ?? []).map((artifact) => [artifact.targetId, artifact])
  );
  return workspace.localOutputs
    .filter((candidate) => pipelineOutputBindsObjectType(candidate, objectType))
    .flatMap((output) => {
      const artifact = artifactsByTargetId.get(output.id);
      return artifact ? deploymentArtifactRows(artifact) : [];
    })
    .map((row) => ontologyObjectRow(row, objectType));
}

function pipelineOutputBindsObjectType(
  output: PipelineWorkspaceState["localOutputs"][number],
  objectType: OntologyObjectTypeDefinition
): boolean {
  if (output.ontologyOutput?.objectTypeId === objectType.id) return true;
  const sourceBlueprint = (objectType as OntologyObjectTypeDefinition & {
    sourceBlueprint?: { kind?: unknown; outputName?: unknown };
  }).sourceBlueprint;
  return sourceBlueprint?.kind === "pipeline_output" &&
    typeof sourceBlueprint.outputName === "string" &&
    sourceBlueprint.outputName.trim() === output.targetName.trim();
}

function pipelineWorkspaceFromResourceMetadata(metadata: Record<string, unknown> | undefined): PipelineWorkspaceState | null {
  const workspace = metadata?.pipelineWorkspace;
  if (!workspace || typeof workspace !== "object" || Array.isArray(workspace)) return null;
  const localOutputs = (workspace as Partial<PipelineWorkspaceState>).localOutputs;
  return Array.isArray(localOutputs) ? workspace as PipelineWorkspaceState : null;
}

function deploymentArtifactRows(artifact: PipelineDeploymentArtifact): DatasetRow[] {
  const columnKeys = artifact.columns.map((column, index) => column.key || `column_${index + 1}`);
  return artifact.rows.map((row) =>
    Object.fromEntries(columnKeys.map((column, index) => [column, row[index] ?? ""]))
  );
}

function bindingVisibleForAccess(
  binding: PlatformOntologyDatasetDataSourceBinding,
  access?: PlatformObjectSetAccessRequest
): boolean {
  if (accessCanUseFullObjectScope(access)) return true;
  if (!access?.projectId) return false;
  return binding.projectId === access.projectId &&
    (!access.resourceId || binding.resourceId === access.resourceId);
}

function projectAccessOptionsFromObjectAccess(
  access?: PlatformObjectSetAccessRequest
): PlatformProjectAccessOptions | null {
  const tenant = {
    ...(access?.organizationId ? { organizationId: access.organizationId } : {}),
    ...(access?.spaceId ? { spaceId: access.spaceId } : {})
  };
  if (accessCanUseFullObjectScope(access)) {
    const adminActor = access?.principal?.id?.trim();
    if (adminActor && principalCanUseFullObjectScope(access?.principal)) {
      return {
        ...tenant,
        actor: adminActor,
        ...projectPermissionAccessElevation(adminActor, "platform.admin")
      };
    }
    const serviceEvidence = fullObjectScopeServiceAuditEvidence(access);
    if (!serviceEvidence) return null;
    if (serviceEvidence.serviceId !== "object-index-materialization"
      || serviceEvidence.reason !== "rebuild the tenant Object Index projection") {
      return null;
    }
    return {
      ...tenant,
      ...projectServiceAccessElevation(
        "object-index-materialization",
        "rebuild the tenant Object Index projection"
      )
    };
  }
  const actor = access?.principal?.id?.trim();
  if (!actor || !access?.projectId) return null;
  return {
    ...tenant,
    actor,
    ...(access.principal?.groups?.length ? { actorGroups: access.principal.groups } : {})
  };
}

function preferredDelimitedFile(files: PlatformProjectResourceFileRecord[]): PlatformProjectResourceFileRecord | null {
  return files.find((file) => isDelimitedFile(file)) ?? null;
}

function isDelimitedFile(file: Pick<PlatformProjectResourceFileRecord, "fileName" | "mimeType">): boolean {
  const fileName = file.fileName.toLowerCase();
  const mimeType = (file.mimeType ?? "").toLowerCase();
  return fileName.endsWith(".csv") || fileName.endsWith(".tsv") || mimeType.includes("csv") || mimeType.includes("tab-separated-values");
}

function parseDelimitedRows(text: string, fileName: string): DatasetRow[] {
  const delimiter = fileName.toLowerCase().endsWith(".tsv") ? "\t" : detectDelimiter(text);
  const records = parseDelimitedRecords(text, delimiter);
  if (!records.length) return [];
  const header = records[0].map((value, index) => cleanColumnId(value) || `column_${index + 1}`);
  return records
    .slice(1)
    .filter((row) => row.some((value) => value.trim()))
    .map((row) => Object.fromEntries(header.map((column, index) => [column, row[index] ?? ""])));
}

function ontologyObjectRow(row: DatasetRow, objectType: OntologyObjectTypeDefinition): DatasetRow {
  if (!objectType.properties.length) return row;
  const mapped: DatasetRow = {};
  for (const property of objectType.properties) {
    const value = coercePropertyValue(valueForProperty(row, property), property);
    if (value !== undefined) mapped[property.id] = value;
  }
  return mapped;
}

function valueForProperty(row: DatasetRow, property: OntologyPropertyDefinition): unknown {
  const candidates = [property.sourceField, property.id, localizedDefault(property.label)]
    .filter((value): value is string => Boolean(value));
  for (const candidate of candidates) {
    const value = valueAtField(row, candidate);
    if (value !== undefined) return value;
  }
  return undefined;
}

function valueAtField(row: DatasetRow, field: string): unknown {
  if (Object.prototype.hasOwnProperty.call(row, field)) return row[field];
  const normalizedField = normalizedFieldName(field);
  const key = Object.keys(row).find((candidate) => normalizedFieldName(candidate) === normalizedField);
  return key ? row[key] : undefined;
}

function coercePropertyValue(value: unknown, property: OntologyPropertyDefinition): unknown {
  if (value === undefined || value === null || (typeof value === "string" && !value.trim())) return undefined;
  if (ontologyPropertyTypeIsNumeric(property.type)) {
    const parsed = Number(String(value).replace(/,/g, ""));
    return Number.isFinite(parsed) ? parsed : value;
  }
  if (property.type === "boolean") {
    const normalized = String(value).trim().toLowerCase();
    if (["true", "yes", "1"].includes(normalized)) return true;
    if (["false", "no", "0"].includes(normalized)) return false;
  }
  return value;
}

function detectDelimiter(text: string): "," | "\t" {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  return (firstLine.match(/\t/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? "\t" : ",";
}

function parseDelimitedRecords(text: string, delimiter: "," | "\t"): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];
    if (char === "\"") {
      if (quoted && next === "\"") {
        field += "\"";
        index += 1;
      } else {
        quoted = !quoted;
      }
      continue;
    }
    if (char === delimiter && !quoted) {
      row.push(field.trim());
      field = "";
      continue;
    }
    if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && next === "\n") index += 1;
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = "";
      continue;
    }
    field += char;
  }
  row.push(field.trim());
  rows.push(row);
  return rows.filter((record) => record.some((value) => value.length));
}

function localizedDefault(value: OntologyPropertyDefinition["label"]): string | undefined {
  return typeof value === "string" ? value : value.default;
}

function cleanColumnId(value: string): string {
  return value.trim().replace(/^\uFEFF/, "").replace(/\s+/g, "_");
}

function normalizedFieldName(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function safeProviderId(value: string): string {
  return value.trim().replace(/[^a-zA-Z0-9_.-]/g, "-") || "unknown";
}

function maxDatasetRows(): number {
  const parsed = Number(process.env.PLATFORM_OBJECT_DATASET_MAX_ROWS);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : DEFAULT_MAX_DATASET_ROWS;
}
