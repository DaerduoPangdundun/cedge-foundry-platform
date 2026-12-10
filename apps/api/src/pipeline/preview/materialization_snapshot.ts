import type {
  DataConnectionSchemaField,
  DataConnectionSecurityMarkings,
  DataConnectionSourcePreviewRequest,
  DataConnectionSourcePreviewResponse
} from "#shared/data-connection";
import { mergePipelineSecurityValues } from "./preview_security.js";

const MATERIALIZATION_PAGE_SIZE = 50;

export class IncompletePipelineSnapshotError extends Error {}

function fieldIdentity(fields: DataConnectionSchemaField[]): string {
  return JSON.stringify(fields.map(({ name, type, sourceField, ontologyDataSourceId, nullable }) =>
    [name, type, sourceField, ontologyDataSourceId, nullable]));
}

export async function readPipelineMaterializationSnapshot(
  load: (request: DataConnectionSourcePreviewRequest) => Promise<DataConnectionSourcePreviewResponse | null> | undefined,
  request: DataConnectionSourcePreviewRequest,
  input: string
): Promise<DataConnectionSourcePreviewResponse | null> {
  const query = { ...request, limit: MATERIALIZATION_PAGE_SIZE, offset: 0 };
  const first = await load(query);
  if (!first) return null;

  const firstPage = first.page;
  if (!first.ok || !first.provenance.actionable
    || typeof firstPage?.snapshotId !== "string" || !firstPage.snapshotId.trim()) {
    throw new IncompletePipelineSnapshotError([
      `Pipeline ${input} cannot prove a complete materialization snapshot.`,
      ...(first.provenance.diagnostics ?? [])
    ].join(" "));
  }

  const fields = fieldIdentity(first.fields);
  const names = new Set(first.fields.map((field) => field.name));
  if (!names.size || request.fieldNames?.some((name) => name.trim() && !names.has(name.trim()))) {
    throw new IncompletePipelineSnapshotError(`Pipeline ${input} materialization snapshot is missing requested columns.`);
  }
  const { snapshotId, totalRows, sourceSha256 } = firstPage;
  const rows: string[][] = [];
  const security: (DataConnectionSecurityMarkings | undefined)[] = [];
  const syncIds = JSON.stringify(first.provenance.syncIds);
  let current = first;
  while (true) {
    const page = current.page;
    const offset = rows.length;
    const end = offset + current.rows.length;
    if (!page || !current.ok || !current.provenance.actionable
      || page.snapshotId !== snapshotId || page.sourceSha256 !== sourceSha256
      || current.sourceId !== first.sourceId || current.masked !== first.masked
      || current.provenance.security?.policyId !== first.provenance.security?.policyId
      || JSON.stringify(current.provenance.syncIds) !== syncIds
      || fieldIdentity(current.fields) !== fields
      || !Number.isSafeInteger(totalRows) || page.totalRows !== totalRows || current.rowCount !== totalRows
      || page.offset !== offset || page.returnedRows !== current.rows.length || end > totalRows
      || page.nextOffset !== (end === totalRows ? null : end)
      || (end < totalRows && end === offset)
      || current.rows.some((row) => row.length !== first.fields.length)) {
      throw new IncompletePipelineSnapshotError(`Pipeline ${input} materialization snapshot changed or returned an incomplete page at offset ${offset}.`);
    }

    for (const row of current.rows) rows.push(row);
    security.push(current.provenance.security);
    if (page.nextOffset === null) break;
    const next = await load({ ...query, offset: page.nextOffset, expectedSnapshotId: snapshotId });
    if (!next) {
      throw new IncompletePipelineSnapshotError(`Pipeline ${input} materialization snapshot is unavailable at offset ${page.nextOffset}.`);
    }
    current = next;
  }

  return {
    ...first,
    rows,
    page: { ...firstPage, returnedRows: rows.length, nextOffset: null },
    provenance: {
      ...first.provenance,
      security: mergePipelineSecurityValues(security),
      diagnostics: [
        ...(first.provenance.diagnostics ?? []),
        `Materialized ${rows.length} rows from pinned snapshot ${snapshotId}.`
      ]
    }
  };
}
