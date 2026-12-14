import type {
  OntologyLinkDefinition,
  OntologyObjectTypeDefinition,
  OntologyPropertyDefinition,
  OntologyRegistryResponse
} from "#shared/ontology";
import { ontologyPropertyTypeIsNumeric } from "#shared/ontology";
import type { PlatformObjectRecord } from "#shared/objects";
import { OFFICIAL_DEMO_HAUNTED_HOUSE_PIPELINE_RESOURCE_ID, OFFICIAL_DEMO_PROJECT_ID } from "#shared/projects";
import type {
  PlatformProjectResourceFileRecord,
  PlatformProjectAccessOptions,
  PlatformProjectService
} from "../../projects/platform_project_contract.js";
import {
  DATA_PIPELINE_RESOURCE_TYPE,
  type PipelineDeploymentArtifact,
  type PipelineWorkspaceState
} from "#shared";
import type { PlatformObjectSetAccessRequest } from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformObjectSourceReadMode } from "../../../core/runtime/services/platform_runtime_object_services.js";
import {
  projectPermissionAccessElevation,
  projectServiceAccessElevation
} from "../../projects/access/platform_project_access_elevation.js";
import {
  accessCanUseFullObjectScope,
  fullObjectScopeServiceAuditEvidence,
  principalCanUseFullObjectScope
} from "../access/platform_object_scope_access.js";
import {
  parseOntologyProjectDatasetDataSourceId,
  type PlatformOntologyDatasetDataSourceBinding
} from "../../../ontology/registry/platform_ontology_dataset_sources.js";
import { PlatformGeneratedJoinTableError } from "../../../ontology/maintenance/platform_ontology_generated_join_table_errors.js";
import { canonicalOntologyLinks, visibleOntologyEndpointResolver } from "../../../ontology/registry/platform_ontology_endpoints.js";
import { ontologyDefinitionVisibleInProject } from "../../../ontology/registry/registry_route_model.js";
import { platformGeneratedJoinTableContract } from "../../../ontology/maintenance/platform_ontology_generated_join_table_maintenance.js";
import {
  materializePlatformObjectRecords,
  objectRelationshipKey,
  platformObjectProviderRegistry,
  type PlatformObjectProviderDefinition,
  type PlatformObjectProviderInput,
  type PlatformObjectProviderLinkContext
} from "../platform_object_provider.js";

type DatasetRow = Record<string, unknown>;
type DatasetJoinTargets = ReadonlyMap<string, readonly unknown[]>;
type DatasetJoinPair = readonly [source: unknown, target: unknown];

const DEFAULT_MAX_DATASET_ROWS = 10_000;
const DATASET_FILE_PAGE_LIMIT = 500;
const DATASET_MAX_FILE_PAGES = 100;

export class DatasetMaterializationBudgetError extends Error {}

function completeDatasetRows(rows: DatasetRow[], label: string): DatasetRow[] {
  const limit = maxDatasetRows();
  if (rows.length > limit) {
    throw new DatasetMaterializationBudgetError(
      `Ontology Dataset ${label} has ${rows.length} rows, exceeding PLATFORM_OBJECT_DATASET_MAX_ROWS=${limit}; refusing a truncated Object Index.`
    );
  }
  return rows;
}

export function ontologyDatasetObjectProviderRegistry(ontology: OntologyRegistryResponse) {
  const providers = ontologyDatasetProviderDefinitions(ontology);
  return providers.length ? platformObjectProviderRegistry(providers) : undefined;
}

function datasetLinksByProject(ontology: OntologyRegistryResponse) {
  const cache = new Map<string, OntologyLinkDefinition[]>();
  return (projectId: string) => {
    const cached = cache.get(projectId);
    if (cached) return cached;
    const visible = (item: OntologyObjectTypeDefinition | OntologyLinkDefinition) =>
      ontologyDefinitionVisibleInProject(item, item.dataSources, { projectId });
    const resolveEndpoint = visibleOntologyEndpointResolver(ontology.objectTypes, ontology.objectTypes.filter(visible));
    const links = canonicalOntologyLinks(ontology.links.filter(visible), resolveEndpoint);
    cache.set(projectId, links);
    return links;
  };
}

export async function materializeOntologyProjectDatasetObjects(
  ontology: OntologyRegistryResponse,
  projects: PlatformProjectService | undefined,
  access?: PlatformObjectSetAccessRequest,
  mode: PlatformObjectSourceReadMode = "best_effort"
): Promise<PlatformObjectRecord[]> {
  if (!projects) return [];
  const projectAccess = projectAccessOptionsFromObjectAccess(access);
  if (!projectAccess) return [];
  const generatedAt = new Date().toISOString();
  const datasetJoinTargetsByLink = await readDatasetJoinTargets(
    ontology.links,
    projects,
    projectAccess,
    access,
    mode
  );
  const inputs: Array<PlatformObjectProviderInput<DatasetRow>> = [];
  const linksForProject = datasetLinksByProject(ontology);
  const startedAt = Date.now();
  const traceProgress = process.env.PLATFORM_OBJECT_MATERIALIZATION_TRACE === "true";
  for (const objectType of ontology.objectTypes) {
    for (const binding of datasetBindingsForObjectType(objectType).filter((binding) => bindingVisibleForAccess(binding, access))) {
      const rows = await readDatasetRows(projects, objectType, binding, projectAccess, mode);
      if (traceProgress) console.info(JSON.stringify({ event: "object_dataset_rows_read", objectTypeId: objectType.id, rows: rows.length, elapsedMs: Date.now() - startedAt }));
      if (!rows.length) continue;
      inputs.push({
        provider: ontologyDatasetProviderDefinition(
          objectType,
          binding,
          linksForProject(binding.projectId),
          ontology.objectTypes,
          datasetJoinTargetsByLink
        ),
        rows
      });
    }
  }
  if (traceProgress) console.info(JSON.stringify({ event: "object_dataset_linking", providers: inputs.length, rows: inputs.reduce((n, i) => n + i.rows.length, 0), elapsedMs: Date.now() - startedAt }));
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
  const linksForProject = datasetLinksByProject(ontology);
  return ontology.objectTypes.flatMap((objectType) =>
    datasetBindingsForObjectType(objectType).map((binding) =>
      ontologyDatasetProviderDefinition(objectType, binding, linksForProject(binding.projectId), ontology.objectTypes)
    )
  );
}

function ontologyDatasetProviderDefinition(
  objectType: OntologyObjectTypeDefinition,
  binding: PlatformOntologyDatasetDataSourceBinding,
  links: OntologyLinkDefinition[] = [],
  objectTypes: OntologyObjectTypeDefinition[] = [],
  datasetJoinTargetsByLink: ReadonlyMap<string, DatasetJoinTargets> = new Map()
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
    links: ontologyDatasetLinkResolvers(objectType, links, objectTypes, relationshipScope, datasetJoinTargetsByLink),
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
  datasetJoinTargetsByLink: ReadonlyMap<string, DatasetJoinTargets> = new Map()
): NonNullable<PlatformObjectProviderDefinition<DatasetRow>["links"]> {
  return links
    .filter((link) =>
      link.implemented &&
      link.from === objectType.id
    )
    .map((link) => ({
      linkTypeId: link.id,
      targetObjectTypeId: link.to,
      resolve: (row, context) => {
        if (link.joinMethod === "dataset" && link.datasetJoin) {
          const sourceKey = objectRelationshipKey(row[link.datasetJoin.fromProperty]);
          if (!sourceKey) return [];
          const targets = datasetJoinTargetsByLink.get(link.id);
          if (!targets) {
            throw new Error(`Ontology link ${link.id} backing dataset is unavailable inside ${relationshipScope}.`);
          }
          return resolveAdvancedLinkTargets(
            link,
            targets.get(sourceKey) ?? [],
            link.datasetJoin.toProperty,
            context,
            relationshipScope
          );
        }
        if (link.joinMethod === "object_type" && link.backingObject) {
          const sourceKey = objectRelationshipKey(row[objectType.primaryKey]);
          if (!sourceKey) return [];
          const { objectTypeId, fromProperty, toProperty } = link.backingObject;
          const backingRecords = context.recordsByObjectType.get(objectTypeId) ?? [];
          const targetValues = backingRecords
            .filter((record) => objectRelationshipKey(record.properties[fromProperty]) === sourceKey)
            .map((record) => objectRelationshipKey(record.properties[toProperty]))
            .filter(Boolean);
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
        if (!objectRelationshipKey(joinValue)) return [];
        const matching = link.joinMethod === "foreign_key" ? "exact" : "case_insensitive";
        const targetIds = Array.from(new Set(
          context.recordIdsByField(link.to, targetProperty, joinValue, relationshipScope, matching)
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
  targetValues: readonly unknown[],
  targetProperty: string,
  context: PlatformObjectProviderLinkContext,
  relationshipScope: string
): string[] {
  const targetIds = Array.from(new Set(targetValues.flatMap((targetValue) => {
    const ids = context.recordIdsByField(link.to, targetProperty, targetValue, relationshipScope, "exact");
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

export async function readOntologyProjectDatasetJoinPairs(
  link: OntologyLinkDefinition,
  projects?: PlatformProjectService,
  objectAccess?: PlatformObjectSetAccessRequest
): Promise<DatasetJoinPair[] | undefined> {
  const access = projectAccessOptionsFromObjectAccess(objectAccess);
  return projects && access ? readDatasetJoinPairs(link, projects, access, objectAccess) : undefined;
}

async function readDatasetJoinTargets(
  links: OntologyLinkDefinition[],
  projects: PlatformProjectService,
  access: PlatformProjectAccessOptions,
  objectAccess: PlatformObjectSetAccessRequest | undefined,
  mode: PlatformObjectSourceReadMode
): Promise<Map<string, DatasetJoinTargets>> {
  const targetsByLink = new Map<string, DatasetJoinTargets>();
  for (const link of links) {
    if (!link.implemented) continue;
    const pairs = await readDatasetJoinPairs(link, projects, access, objectAccess, mode);
    if (pairs) targetsByLink.set(link.id, indexJoinTargets(pairs));
  }
  return targetsByLink;
}

async function readDatasetJoinPairs(
  link: OntologyLinkDefinition,
  projects: PlatformProjectService,
  access: PlatformProjectAccessOptions,
  objectAccess: PlatformObjectSetAccessRequest | undefined,
  mode: PlatformObjectSourceReadMode = "best_effort"
): Promise<DatasetJoinPair[] | undefined> {
  const mapping = link.datasetJoin;
  if (link.joinMethod !== "dataset" || !mapping) return undefined;
  const binding = parseOntologyProjectDatasetDataSourceId(mapping.dataSourceId);
  if (!binding || !bindingVisibleForAccess(binding, objectAccess)) return undefined;
  try {
    const resource = (await projects.getResource?.(binding.projectId, binding.resourceId, access))?.resource;
    if (mapping.generatedResource || resource?.metadata?.generatedJoinTable !== undefined) {
      if (!resource || resource.projectId !== binding.projectId || resource.resourceId !== binding.resourceId) {
        throw new PlatformGeneratedJoinTableError(`Generated Join Table for ${link.id} is unavailable.`, 503);
      }
      const contract = platformGeneratedJoinTableContract(resource);
      if (contract.linkId !== link.id || contract.dataSourceId !== mapping.dataSourceId
        || contract.columns[0] !== mapping.fromColumn || contract.columns[1] !== mapping.toColumn) {
        throw new PlatformGeneratedJoinTableError(`Generated Join Table for ${link.id} differs from its published mapping.`, 409);
      }
      if (!projects.readGeneratedJoinEdgeSnapshot) {
        throw new PlatformGeneratedJoinTableError(`Generated Join Table edge storage for ${link.id} is unavailable.`, 503);
      }
      const { edges } = await projects.readGeneratedJoinEdgeSnapshot(binding.projectId, binding.resourceId, maxDatasetRows(), access);
      return edges.map(edge => [edge.fromValue, edge.toValue]);
    }
    const rows = resource?.resourceType === DATA_PIPELINE_RESOURCE_TYPE
      ? deployedPipelineJoinRows(resource.metadata, link)
      : await readDelimitedDatasetFiles(projects, binding, access, link.id);
    return rows?.map(row => [valueAtField(row, mapping.fromColumn), valueAtField(row, mapping.toColumn)]);
  } catch (error) {
    if (mode === "complete" || mapping.generatedResource
      || error instanceof PlatformGeneratedJoinTableError || error instanceof DatasetMaterializationBudgetError) {
      throw error;
    }
    return undefined;
  }
}

function indexJoinTargets(pairs: DatasetJoinPair[]): DatasetJoinTargets {
  const targetsBySource = new Map<string, unknown[]>();
  for (const [source, target] of pairs) {
    const sourceKey = objectRelationshipKey(source);
    if (!sourceKey || !objectRelationshipKey(target)) continue;
    const targets = targetsBySource.get(sourceKey);
    if (targets) targets.push(target);
    else targetsBySource.set(sourceKey, [target]);
  }
  return targetsBySource;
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
  return completeDatasetRows(deploymentArtifactRows(candidates[0]!), link.id);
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
  access: PlatformProjectAccessOptions,
  mode: PlatformObjectSourceReadMode
): Promise<DatasetRow[]> {
  try {
    const pipelineRows = await readPipelineOutputRows(projects, objectType, binding, access);
    if (pipelineRows !== undefined) return completeDatasetRows(pipelineRows, objectType.id);
    const rows = await readDelimitedDatasetFiles(projects, binding, access, objectType.id);
    return (rows ?? []).map(createOntologyObjectRowMapper(objectType));
  } catch (error) {
    if (mode === "complete" || error instanceof DatasetMaterializationBudgetError) throw error;
    return [];
  }
}

async function readDelimitedDatasetFiles(
  projects: PlatformProjectService,
  binding: PlatformOntologyDatasetDataSourceBinding,
  access: PlatformProjectAccessOptions,
  label: string
): Promise<DatasetRow[] | undefined> {
  const files = await listAllDelimitedDatasetFiles(projects, binding, access);
  if (!files.length) return undefined;
  const rows: DatasetRow[] = [];
  for (const file of files) {
    const content = await projects.readResourceFile(binding.projectId, binding.resourceId, file.fileId, access);
    for (const row of parseDelimitedRows(content.content.toString("utf8"), file.fileName)) rows.push(row);
    completeDatasetRows(rows, label);
  }
  return rows;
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
): Promise<DatasetRow[] | undefined> {
  if (!projects.getResource) return undefined;
  const { resource } = await projects.getResource(binding.projectId, binding.resourceId, access);
  if (resource.resourceType !== DATA_PIPELINE_RESOURCE_TYPE) return undefined;
  const workspace = pipelineWorkspaceFromResourceMetadata(resource.metadata);
  // Existing ontology overlays can still point at the packaged, undeployed demo workspace.
  if (binding.projectId === OFFICIAL_DEMO_PROJECT_ID && binding.resourceId === OFFICIAL_DEMO_HAUNTED_HOUSE_PIPELINE_RESOURCE_ID
    && resource.projectId === binding.projectId && resource.resourceId === binding.resourceId && resource.status === "draft"
    && workspace && !workspace.deployment && workspace.localOutputs.some(output => pipelineOutputBindsObjectType(output, objectType))) {
    return [];
  }
  if (workspace?.deployment?.status !== "succeeded") {
    throw new Error(`Pipeline source for ${objectType.id} has no successful deployment.`);
  }
  const outputs = workspace.localOutputs.filter((output) => pipelineOutputBindsObjectType(output, objectType));
  if (!outputs.length) throw new Error(`Pipeline source for ${objectType.id} has no bound output.`);
  const artifactsByTargetId = new Map(
    (workspace.deployment.artifacts ?? []).map((artifact) => [artifact.targetId, artifact])
  );
  return outputs
    .flatMap((output) => {
      const artifact = artifactsByTargetId.get(output.id);
      if (!artifact) throw new Error(`Pipeline output ${output.id} has no deployed artifact.`);
      return deploymentArtifactRows(artifact);
    })
    .map(createOntologyObjectRowMapper(objectType));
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
  // Workspace version control can retain only a preview. Durable outputs normally bind the Dataset itself.
  if (artifact.rows.length !== artifact.rowCount) {
    throw new Error(`Pipeline output ${artifact.targetId} contains ${artifact.rows.length} of ${artifact.rowCount} deployed rows.`);
  }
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
  if (!access?.projectId || !access.principal) return null;
  const actor = access.principal.id?.trim();
  if (!actor) return null;
  return {
    ...tenant,
    actor,
    actorGroups: access.principal.groups,
    actorPermissions: access.principal.permissions,
    actorMarkingIds: access.principal.markingIds
  };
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

export function ontologyObjectRow(row: DatasetRow, objectType: OntologyObjectTypeDefinition): DatasetRow {
  if (!objectType.properties.length) return row;
  const mapped: DatasetRow = {};
  for (const property of objectType.properties) {
    const candidates = [property.sourceField, property.id, localizedDefault(property.label)]
      .filter((value): value is string => Boolean(value));
    let raw: unknown;
    for (const candidate of candidates) {
      raw = valueAtField(row, candidate);
      if (raw !== undefined) break;
    }
    const value = coercePropertyValue(raw, property);
    if (value !== undefined) mapped[property.id] = value;
  }
  return mapped;
}

// Compile field matching once for a consecutive row shape, not once per cell.
// Keep this cache local to a Dataset read: no cross-tenant values or unbounded
// process-wide header cache. Heterogeneous pipeline rows recompile safely.
export function createOntologyObjectRowMapper(objectType: OntologyObjectTypeDefinition): (row: DatasetRow) => DatasetRow {
  if (!objectType.properties.length) return (row) => row;
  let previousKeys: string[] | undefined;
  let fields: Array<{ property: OntologyPropertyDefinition; keys: string[] }> = [];
  return (row) => {
    const keys = Object.keys(row);
    if (!previousKeys || keys.length !== previousKeys.length || keys.some((key, index) => key !== previousKeys![index])) {
      previousKeys = keys;
      const exact = new Set(keys);
      const normalized = new Map<string, string>();
      for (const key of keys) {
        const name = normalizedFieldName(key);
        if (!normalized.has(name)) normalized.set(name, key); // Preserve first-column alias precedence.
      }
      fields = objectType.properties.map((property) => ({
        property,
        keys: [property.sourceField, property.id, localizedDefault(property.label)]
          .filter((candidate): candidate is string => Boolean(candidate))
          .map((candidate) => exact.has(candidate) ? candidate : normalized.get(normalizedFieldName(candidate)))
          .filter((key): key is string => key !== undefined)
      }));
    }
    const mapped: DatasetRow = {};
    for (const { property, keys: candidates } of fields) {
      let raw: unknown;
      for (const key of candidates) {
        raw = row[key];
        if (raw !== undefined) break;
      }
      const value = coercePropertyValue(raw, property);
      if (value !== undefined) mapped[property.id] = value;
    }
    return mapped;
  };
}

function valueAtField(row: DatasetRow, field: string): unknown {
  if (Object.prototype.hasOwnProperty.call(row, field)) return row[field];
  const normalizedField = normalizedFieldName(field);
  const key = Object.keys(row).find((candidate) => normalizedFieldName(candidate) === normalizedField);
  return key ? row[key] : undefined;
}

function coercePropertyValue(value: unknown, property: OntologyPropertyDefinition): unknown {
  if (value === undefined || value === null || (typeof value === "string" && !value.trim())) return undefined;
  // Delimited Dataset cells encode array properties as JSON, not comma-separated values.
  if (property.type === "array" && typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed;
    } catch { /* Keep invalid source values visible to downstream schema validation. */ }
    return value;
  }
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
  return value
    .normalize("NFKC")
    .trim()
    .toLocaleLowerCase("en-US")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

function safeProviderId(value: string): string {
  return value.trim().replace(/[^a-zA-Z0-9_.-]/g, "-") || "unknown";
}

function maxDatasetRows(): number {
  const parsed = Number(process.env.PLATFORM_OBJECT_DATASET_MAX_ROWS);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : DEFAULT_MAX_DATASET_ROWS;
}
