type Row = Record<string, unknown>;

export interface CadBoqPage {
  rows: Row[];
  page?: { offset: number; returnedRows: number; totalRows: number; nextOffset: number | null; snapshotId: string; sourceSha256?: string };
}

/** Verify every page, continuation and row against the same source before any domain aggregation. */
export async function readCadBoqSourceRows(
  fetch: (offset: number, snapshot?: string) => Promise<CadBoqPage>,
  options: { rowSourceBinding?: "evidenceJson" | "drawingSourceSha256" | "drawingId" } = {}
) {
  const rows: Row[] = [];
  let snapshot: string | undefined, sourceSha256: string | undefined, total: number | undefined, offset = 0;
  for (;;) {
    const result = await fetch(offset, snapshot), page = result.page;
    if (!page || !page.snapshotId || page.offset !== offset || page.returnedRows !== result.rows.length
      || !Number.isSafeInteger(page.totalRows) || page.totalRows < 0
      || (snapshot !== undefined && snapshot !== page.snapshotId)
      || (total !== undefined && total !== page.totalRows)
      || offset + result.rows.length > page.totalRows
      || (!result.rows.length && offset < page.totalRows)) throw new Error("Incomplete or inconsistent CAD BoQ source pages");
    if (typeof page.sourceSha256 !== "string" || !/^[a-f0-9]{64}$/.test(page.sourceSha256))
      throw new Error("CAD BoQ source page is missing a valid source SHA256; the connector must publish source-bound pages");
    if (sourceSha256 !== undefined && sourceSha256 !== page.sourceSha256)
      throw new Error("CAD BoQ source SHA256 changed between pages");
    for (const row of result.rows) {
      // Native INSERT ownership rows carry a drawing ID; the governed page
      // supplies the full source SHA and is pinned across all continuations.
      if (options.rowSourceBinding === "drawingId") {
        if (row.drawingId !== `cad-drawing:${page.sourceSha256.slice(0,32)}`)
          throw new Error("CAD BoQ row drawing identity does not match its source page");
        continue;
      }
      const rowSha256 = options.rowSourceBinding === "drawingSourceSha256"
        ? row.drawingSourceSha256
        : (JSON.parse(cadBoqSourceText(row, "evidenceJson")) as Row).sourceDrawingSha256;
      if (rowSha256 !== page.sourceSha256)
        throw new Error("CAD BoQ row source SHA256 does not match its source page");
    }
    snapshot = page.snapshotId; sourceSha256 = page.sourceSha256; total = page.totalRows;
    rows.push(...result.rows);
    offset += result.rows.length;
    const next = offset < total ? offset : null;
    if (page.nextOffset !== next) throw new Error("Inconsistent CAD BoQ continuation");
    if (next === null) break;
  }
  return {rows,snapshotId:snapshot!,sourceSha256:sourceSha256!};
}

export function cadBoqSourceText(row: Row, key: string): string {
  const value = row[key];
  if (typeof value !== "string" || !value.trim()) throw new Error(`Missing CAD BoQ ${key}`);
  return value;
}
