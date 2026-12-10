import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformObjectService, PlatformOntologyService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectAccessOptions, PlatformProjectResourceRecord, PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { PlatformGeneratedJoinEdgeMutation } from "../storage/platform_ontology_generated_join_edge_persistence.js";
import { PlatformGeneratedJoinTableError } from "./platform_ontology_generated_join_table_errors.js";
import {
  validateGeneratedJoinTableReferences,
  type PlatformGeneratedJoinTableReferenceIssue,
  type PlatformGeneratedJoinTableReferenceValidation,
  type PlatformGeneratedJoinTableRelationshipContract
} from "./platform_ontology_generated_join_table_references.js";

const DEFAULT_PAGE_SIZE = 200;
const MAX_PAGE_SIZE = 1_000;
export const MAX_GENERATED_JOIN_EDGE_MUTATIONS_PER_BATCH = 1_000;

export interface PlatformGeneratedJoinTableContract {
  version: 1;
  linkId: string;
  dataSourceId: string;
  columns: [string, string];
}

export interface PlatformGeneratedJoinTableQualityIssue {
  code: "blank_value" | "duplicate_pair" | "schema_mismatch" | "unexpected_row_field" | "invalid_operation";
  severity: "error";
  message: string;
  row?: number;
}

export interface PlatformGeneratedJoinTableMaintenanceResponse {
  ok: true;
  kind: "platform_generated_join_table_maintenance";
  generatedAt: string;
  resource: Pick<PlatformProjectResourceRecord, "projectId" | "resourceId" | "name" | "updatedAt" | "updatedBy">;
  contract: PlatformGeneratedJoinTableContract;
  rows: Array<Record<string, string>>;
  quality: {
    status: "empty" | "passed" | "failed";
    rowCount: number;
    pageRowCount: number;
    issues: Array<PlatformGeneratedJoinTableQualityIssue | PlatformGeneratedJoinTableReferenceIssue>;
  };
  relationship: PlatformGeneratedJoinTableRelationshipContract;
  referenceValidation: PlatformGeneratedJoinTableReferenceValidation;
  page: { limit: number; truncated: boolean; nextCursor?: string };
  revision: number;
}

interface GovernanceContext {
  ontology?: Pick<PlatformOntologyService, "registry" | "readRegistry">;
  objects?: Pick<PlatformObjectService, "query">;
  objectAccess?: PlatformObjectSetAccessRequest;
}

export async function loadPlatformGeneratedJoinTableMaintenance(input: GovernanceContext & {
  projects: PlatformProjectService;
  persistence?: PlatformPersistenceService;
  objectIndexNamespace?: string;
  projectId: string;
  resourceId: string;
  access: PlatformProjectAccessOptions;
  cursor?: string;
  limit?: number;
}): Promise<PlatformGeneratedJoinTableMaintenanceResponse> {
  const store = input.persistence?.ontologyGeneratedJoinEdges;
  if (!input.projects.getResource || !store || !input.objectIndexNamespace) {
    throw new PlatformGeneratedJoinTableError("generated join edge persistence is unavailable", 503);
  }
  const resource = (await input.projects.getResource(input.projectId, input.resourceId, input.access)).resource;
  const contract = platformGeneratedJoinTableContract(resource);
  const limit = boundedPageSize(input.limit);
  const page = await store.listEdges(edgeScope(input), {
    limit,
    ...(input.cursor ? { after: decodeGeneratedJoinEdgeCursor(input.cursor) } : {})
  });
  const rows = page.edges.map((edge) => ({
    [contract.columns[0]]: edge.fromValue,
    [contract.columns[1]]: edge.toValue
  }));
  const references = await validateGeneratedJoinTableReferences({
    ontology: input.ontology,
    objects: input.objects,
    objectAccess: input.objectAccess,
    projectId: input.projectId,
    resourceId: input.resourceId,
    linkId: contract.linkId,
    dataSourceId: contract.dataSourceId,
    columns: contract.columns,
    rows
  });
  const issues = references.validation.issues;
  return {
    ok: true,
    kind: "platform_generated_join_table_maintenance",
    generatedAt: new Date().toISOString(),
    resource: {
      projectId: resource.projectId,
      resourceId: resource.resourceId,
      name: resource.name,
      updatedAt: resource.updatedAt,
      updatedBy: resource.updatedBy
    },
    contract,
    rows,
    quality: {
      status: issues.length ? "failed" : page.head.rowCount ? "passed" : "empty",
      rowCount: page.head.rowCount,
      pageRowCount: rows.length,
      issues
    },
    relationship: references.relationship,
    referenceValidation: references.validation,
    page: {
      limit,
      truncated: Boolean(page.nextCursor),
      ...(page.nextCursor ? { nextCursor: encodeGeneratedJoinEdgeCursor(page.nextCursor) } : {})
    },
    revision: page.head.revision
  };
}

export function platformGeneratedJoinTableContract(resource: PlatformProjectResourceRecord): PlatformGeneratedJoinTableContract {
  const generated = record(resource.metadata?.generatedJoinTable);
  const columns = Array.isArray(generated?.columns)
    ? generated.columns.map(text).filter((value): value is string => Boolean(value))
    : [];
  const linkId = text(generated?.linkId);
  const dataSourceId = text(generated?.dataSourceId);
  if (
    resource.resourceType !== "upload-files"
    || generated?.version !== 1
    || !linkId
    || !dataSourceId
    || columns.length !== 2
    || columns[0] === columns[1]
  ) {
    throw new PlatformGeneratedJoinTableError("resource is not a valid generated join table", 409);
  }
  return { version: 1, linkId, dataSourceId, columns: [columns[0]!, columns[1]!] };
}

export function normalizeGeneratedJoinEdgeMutations(value: unknown): {
  mutations: PlatformGeneratedJoinEdgeMutation[];
  issues: PlatformGeneratedJoinTableQualityIssue[];
} {
  if (!Array.isArray(value)) throw new PlatformGeneratedJoinTableError("mutations must be an array", 400);
  if (!value.length || value.length > MAX_GENERATED_JOIN_EDGE_MUTATIONS_PER_BATCH) {
    throw new PlatformGeneratedJoinTableError(
      `mutation batch must contain 1-${MAX_GENERATED_JOIN_EDGE_MUTATIONS_PER_BATCH} rows`,
      413
    );
  }
  const issues: PlatformGeneratedJoinTableQualityIssue[] = [];
  const mutations: PlatformGeneratedJoinEdgeMutation[] = [];
  const seen = new Set<string>();
  value.forEach((candidate, index) => {
    const row = record(candidate);
    const operation = row?.operation;
    const fromValue = scalarText(row?.fromValue);
    const toValue = scalarText(row?.toValue);
    if (operation !== "upsert" && operation !== "delete") {
      issues.push({ code: "invalid_operation", severity: "error", message: `Mutation ${index + 1} has an invalid operation.`, row: index + 1 });
    }
    if (!fromValue || !toValue) {
      issues.push({ code: "blank_value", severity: "error", message: `Mutation ${index + 1} requires both relationship keys.`, row: index + 1 });
    }
    const key = `${fromValue}\u0000${toValue}`;
    if (seen.has(key)) {
      issues.push({ code: "duplicate_pair", severity: "error", message: `Mutation ${index + 1} duplicates a pair in this batch.`, row: index + 1 });
    }
    seen.add(key);
    if ((operation === "upsert" || operation === "delete") && fromValue && toValue) {
      mutations.push({ operation, fromValue, toValue });
    }
  });
  return { mutations, issues };
}

export function encodeGeneratedJoinEdgeCursor(cursor: { fromValue: string; toValue: string }): string {
  return Buffer.from(JSON.stringify([cursor.fromValue, cursor.toValue]), "utf8").toString("base64url");
}

export function decodeGeneratedJoinEdgeCursor(value: string): { fromValue: string; toValue: string } {
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!Array.isArray(parsed) || parsed.length !== 2 || parsed.some((entry) => typeof entry !== "string")) throw new Error();
    return { fromValue: parsed[0], toValue: parsed[1] };
  } catch {
    throw new PlatformGeneratedJoinTableError("invalid generated join edge cursor", 400);
  }
}

export function generatedJoinEdgeScope(input: {
  objectIndexNamespace?: string;
  projectId: string;
  resourceId: string;
  access: PlatformProjectAccessOptions;
}) {
  if (!input.objectIndexNamespace) throw new PlatformGeneratedJoinTableError("object index namespace is unavailable", 503);
  return {
    namespace: input.objectIndexNamespace,
    projectId: input.projectId,
    resourceId: input.resourceId,
    ...(input.access.organizationId ? { organizationId: input.access.organizationId } : {}),
    ...(input.access.spaceId ? { spaceId: input.access.spaceId } : {})
  };
}

function edgeScope(input: Parameters<typeof generatedJoinEdgeScope>[0]) {
  return generatedJoinEdgeScope(input);
}

function boundedPageSize(value: number | undefined): number {
  return Number.isFinite(value) ? Math.max(1, Math.min(MAX_PAGE_SIZE, Math.floor(value!))) : DEFAULT_PAGE_SIZE;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function scalarText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}
