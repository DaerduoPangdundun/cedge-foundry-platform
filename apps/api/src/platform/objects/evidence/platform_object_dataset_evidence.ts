import { createHash } from "node:crypto";
import type { OntologyObjectTypeDefinition } from "#shared/ontology";
import type { PlatformObjectRecord } from "#shared/objects";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../../projects/platform_project_contract.js";
import { readProjectEvidenceCsv } from "../../projects/model/platform_project_evidence_csv.js";
import { parseOntologyProjectDatasetDataSourceId } from "../../../ontology/registry/platform_ontology_dataset_sources.js";
import { ontologyObjectRow } from "../sources/platform_project_dataset_objects.js";

type Projects = Pick<PlatformProjectService, "getResource" | "listResourceFiles" | "readResourceFileAtTransaction">;
function fail(message: string, status = 422): never { throw Object.assign(new Error(message), { status }); }

/** Reads the actual pinned Dataset head for policy evidence, independently of
 * the asynchronously refreshed Object Index. No preview rows or stale snapshots. */
export async function readCurrentObjectDatasetEvidence(input: {
  projects: Projects; object: OntologyObjectTypeDefinition; access: PlatformProjectAccessOptions;
  projectId: string; requiredPropertyIds: readonly string[];
}) {
  const { projects, object, access, projectId } = input;
  if (!access.actor || !access.organizationId || !access.spaceId) fail("Current Object evidence requires a verified tenant and principal", 403);
  const binding = object.dataSources.length === 1 ? parseOntologyProjectDatasetDataSourceId(object.dataSources[0]!) : null;
  if (!binding || binding.projectId !== projectId) fail("Current Object evidence requires one native Dataset in the requested project", 403);
  if (!projects.getResource || !projects.readResourceFileAtTransaction) fail("Pinned Object Dataset reads are unavailable", 503);
  const resource = (await projects.getResource(projectId, binding.resourceId, access)).resource;
  const resourceUpdatedAt = resource.updatedAt;
  if (resource.projectId !== projectId || resource.resourceId !== binding.resourceId || resource.resourceType !== "dataset" || resource.status !== "active")
    fail("Current Object evidence requires an active native Dataset");
  const head = await projects.listResourceFiles(projectId, binding.resourceId, { ...access, limit: 2 });
  const transactionId = head.kernel?.activeView?.transactionId;
  if (!transactionId || head.page.nextCursor || head.items.length !== 1 || !head.items[0]!.fileName.toLowerCase().endsWith(".csv"))
    fail("Current Object evidence requires one CSV file and a confirmed Dataset transaction");
  const file = { ...head.items[0]! };
  if (file.projectId !== projectId || file.resourceId !== binding.resourceId) fail("Current Object file manifest scope mismatch", 403);
  if (!Number.isSafeInteger(file.sizeBytes) || file.sizeBytes < 0 || file.sizeBytes > 32 * 1024 * 1024)
    fail("Current Object evidence exceeds the bounded file budget");
  const stored = await projects.readResourceFileAtTransaction(projectId, binding.resourceId, transactionId, file.fileId, access);
  if (stored.file.projectId !== projectId || stored.file.resourceId !== binding.resourceId) fail("Current Object file content scope mismatch", 403);
  if (stored.file.fileId !== file.fileId || stored.file.sha256 !== file.sha256 || stored.content.length !== file.sizeBytes
    || createHash("sha256").update(stored.content).digest("hex") !== file.sha256) fail("Current Object file integrity differs from its pinned manifest", 409);
  const required = [object.primaryKey, ...input.requiredPropertyIds].map(id => {
    const property = object.properties.find(item => item.id === id);
    if (!property) fail(`Current Object evidence references unknown property ${id}`);
    return property.sourceField ?? property.id;
  });
  const rows = readProjectEvidenceCsv(stored.content, required);
  if (rows.length > 100_000) fail("Current Object evidence exceeds the bounded row budget");
  const records = new Map<string, PlatformObjectRecord>();
  for (const row of rows) {
    const properties = ontologyObjectRow(row, object);
    const id = String(properties[object.primaryKey] ?? "");
    if (!id.trim() || records.has(id)) fail("Duplicate or missing current Object identity; authorization is ambiguous");
    records.set(id, { objectTypeId: object.id, objectId: id, properties, source: { dataSourceId: binding.dataSourceId } });
  }
  return { records, transactionId, resourceUpdatedAt, dataSourceId: binding.dataSourceId,
    assertUnchanged: async () => {
      const latest = (await projects.getResource!(projectId, binding.resourceId, access)).resource;
      const current = await projects.listResourceFiles(projectId, binding.resourceId, { ...access, limit: 2 });
      if (latest.projectId !== projectId || latest.resourceId !== binding.resourceId || latest.resourceType !== "dataset"
        || latest.status !== "active" || latest.updatedAt !== resourceUpdatedAt || current.kernel?.activeView?.transactionId !== transactionId
        || current.page.nextCursor || current.items.length !== 1 || current.items[0]?.fileId !== file.fileId
        || current.items[0]?.projectId !== projectId || current.items[0]?.resourceId !== binding.resourceId
        || current.items[0]?.fileName !== file.fileName || current.items[0]?.sizeBytes !== file.sizeBytes
        || current.items[0]?.sha256 !== file.sha256) fail("Current Object Dataset changed during history inspection; retry the read", 409);
    },
  };
}
