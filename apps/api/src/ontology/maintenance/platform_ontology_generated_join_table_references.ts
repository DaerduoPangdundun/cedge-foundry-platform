import type { OntologyLinkDefinition, OntologyRegistryResponse } from "#shared/ontology";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type {
  PlatformObjectService,
  PlatformOntologyService
} from "../../core/runtime/platform_runtime_services.js";
import { PlatformGeneratedJoinTableError } from "./platform_ontology_generated_join_table_errors.js";

const OBJECT_ID_QUERY_CHUNK_SIZE = 1_000;
const MAX_REFERENCE_ISSUES = 100;

export interface PlatformGeneratedJoinTableRelationshipContract {
  fromObjectTypeId: string;
  fromPropertyId: string;
  toObjectTypeId: string;
  toPropertyId: string;
}

export interface PlatformGeneratedJoinTableReferenceIssue {
  code: "missing_object_reference" | "reference_issue_limit";
  severity: "error";
  message: string;
  row?: number;
  side?: "from" | "to";
  objectTypeId?: string;
  objectId?: string;
}

export interface PlatformGeneratedJoinTableReferenceValidation {
  status: "empty" | "passed" | "failed";
  checkedValues: number;
  source: "object_index_projection";
  issues: PlatformGeneratedJoinTableReferenceIssue[];
}

interface GeneratedJoinTableReferenceContext {
  ontology?: Pick<PlatformOntologyService, "registry" | "readRegistry">;
  objects?: Pick<PlatformObjectService, "query">;
  objectAccess?: PlatformObjectSetAccessRequest;
}

export async function validateGeneratedJoinTableReferences(input: GeneratedJoinTableReferenceContext & {
  projectId: string;
  resourceId: string;
  linkId: string;
  dataSourceId: string;
  columns: [string, string];
  rows: Array<Record<string, string>>;
}): Promise<{
  relationship: PlatformGeneratedJoinTableRelationshipContract;
  validation: PlatformGeneratedJoinTableReferenceValidation;
}> {
  if (!input.ontology || !input.objects || !input.objectAccess) {
    throw new PlatformGeneratedJoinTableError(
      "Ontology and Object Index capabilities are required for generated join table maintenance",
      503
    );
  }
  const scope = {
    organizationId: input.objectAccess.organizationId,
    spaceId: input.objectAccess.spaceId,
    projectId: input.projectId,
    scope: "project" as const
  };
  const registry = await (input.ontology.readRegistry?.(scope) ?? input.ontology.registry(scope));
  const relationship = publishedRelationshipContract(registry, input);
  if (!input.rows.length) {
    return {
      relationship,
      validation: {
        status: "empty",
        checkedValues: 0,
        source: "object_index_projection",
        issues: []
      }
    };
  }

  const fromValues = uniqueColumnValues(input.rows, input.columns[0]);
  const toValues = uniqueColumnValues(input.rows, input.columns[1]);
  const [existingFrom, existingTo] = await Promise.all([
    indexedObjectIds(input.objects, relationship.fromObjectTypeId, fromValues, input),
    indexedObjectIds(input.objects, relationship.toObjectTypeId, toValues, input)
  ]);
  const issues: PlatformGeneratedJoinTableReferenceIssue[] = [];
  for (const [index, row] of input.rows.entries()) {
    appendMissingReferenceIssue(
      issues,
      index + 1,
      "from",
      relationship.fromObjectTypeId,
      row[input.columns[0]]!,
      existingFrom
    );
    appendMissingReferenceIssue(
      issues,
      index + 1,
      "to",
      relationship.toObjectTypeId,
      row[input.columns[1]]!,
      existingTo
    );
    if (issues.length >= MAX_REFERENCE_ISSUES) break;
  }
  if (issues.length >= MAX_REFERENCE_ISSUES) {
    issues.push({
      code: "reference_issue_limit",
      severity: "error",
      message: `Reference validation stopped after ${MAX_REFERENCE_ISSUES} missing object references.`
    });
  }
  return {
    relationship,
    validation: {
      status: issues.length ? "failed" : "passed",
      checkedValues: fromValues.length + toValues.length,
      source: "object_index_projection",
      issues
    }
  };
}

function publishedRelationshipContract(
  registry: OntologyRegistryResponse,
  input: {
    projectId: string;
    resourceId: string;
    linkId: string;
    dataSourceId: string;
    columns: [string, string];
  }
): PlatformGeneratedJoinTableRelationshipContract {
  const candidates = registry.links.filter((link) => link.id === input.linkId);
  if (candidates.length !== 1) {
    throw new PlatformGeneratedJoinTableError(
      `Published Link Type ${input.linkId} could not be resolved uniquely`,
      409
    );
  }
  const link = candidates[0]!;
  assertGeneratedRelationshipMatchesResource(link, input);
  const fromType = registry.objectTypes.find((objectType) => objectType.id === link.from);
  const toType = registry.objectTypes.find((objectType) => objectType.id === link.to);
  if (!fromType || !toType || !link.datasetJoin) {
    throw new PlatformGeneratedJoinTableError(
      `Published Link Type ${input.linkId} has unresolved Object Type endpoints`,
      409
    );
  }
  if (
    link.datasetJoin.fromProperty !== fromType.primaryKey
    || link.datasetJoin.toProperty !== toType.primaryKey
  ) {
    throw new PlatformGeneratedJoinTableError(
      `Published Link Type ${input.linkId} must map generated relationship columns to endpoint primary keys`,
      409
    );
  }
  return {
    fromObjectTypeId: fromType.id,
    fromPropertyId: link.datasetJoin.fromProperty,
    toObjectTypeId: toType.id,
    toPropertyId: link.datasetJoin.toProperty
  };
}

function assertGeneratedRelationshipMatchesResource(
  link: OntologyLinkDefinition,
  input: {
    projectId: string;
    resourceId: string;
    dataSourceId: string;
    columns: [string, string];
  }
): void {
  const mapping = link.datasetJoin;
  const generated = mapping?.generatedResource;
  if (
    link.joinMethod !== "dataset"
    || !mapping
    || !generated
    || generated.projectId !== input.projectId
    || generated.resourceId !== input.resourceId
    || mapping.dataSourceId !== input.dataSourceId
    || mapping.fromColumn !== input.columns[0]
    || mapping.toColumn !== input.columns[1]
  ) {
    throw new PlatformGeneratedJoinTableError(
      `Published Link Type ${link.id} does not match this generated join table contract`,
      409
    );
  }
  if (!link.implemented) {
    throw new PlatformGeneratedJoinTableError(
      `Publish Link Type ${link.id} with traversal enabled before maintaining its relationships`,
      409
    );
  }
}

async function indexedObjectIds(
  objects: Pick<PlatformObjectService, "query">,
  objectTypeId: string,
  objectIds: string[],
  input: Pick<GeneratedJoinTableReferenceContext, "objectAccess"> & { projectId: string }
): Promise<Set<string>> {
  const found = new Set<string>();
  for (let index = 0; index < objectIds.length; index += OBJECT_ID_QUERY_CHUNK_SIZE) {
    const chunk = objectIds.slice(index, index + OBJECT_ID_QUERY_CHUNK_SIZE);
    const response = await objects.query({
      objectTypeId,
      filterExpression: { kind: "object_ids", objectIds: chunk },
      limit: chunk.length,
      projectId: input.projectId,
      scope: "project"
    }, {
      ...input.objectAccess,
      mode: "read",
      projectId: input.projectId,
      scope: "project"
    });
    if (response.storage?.readSurface.source !== "object_index_projection") {
      throw new PlatformGeneratedJoinTableError(
        `Object Index projection is unavailable for Object Type ${objectTypeId}`,
        503
      );
    }
    for (const record of response.items) found.add(record.objectId);
  }
  return found;
}

function uniqueColumnValues(rows: Array<Record<string, string>>, column: string): string[] {
  return Array.from(new Set(rows.map((row) => row[column]!).filter(Boolean)));
}

function appendMissingReferenceIssue(
  issues: PlatformGeneratedJoinTableReferenceIssue[],
  row: number,
  side: "from" | "to",
  objectTypeId: string,
  objectId: string,
  existing: Set<string>
): void {
  if (existing.has(objectId) || issues.length >= MAX_REFERENCE_ISSUES) return;
  issues.push({
    code: "missing_object_reference",
    severity: "error",
    message: `Row ${row} ${side} value ${objectId} does not resolve to ${objectTypeId}.`,
    row,
    side,
    objectTypeId,
    objectId
  });
}
