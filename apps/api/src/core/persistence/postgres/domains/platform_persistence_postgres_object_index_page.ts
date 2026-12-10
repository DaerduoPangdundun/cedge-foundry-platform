import type pg from "pg";
import { assertObjectIndexPageSnapshot } from "../../../../platform/objects/index/platform_object_index_pagination.js";

export async function queryPostgresObjectIndexPage(
  query: (sql: string, params: unknown[]) => Promise<pg.QueryResult>,
  pageSql: string,
  params: unknown[],
  expectedSnapshotId?: string,
  order: "keyset" | "requested" | "links" | "types" = "keyset",
): Promise<{ rows: pg.QueryResultRow[]; snapshotId: string | undefined }> {
  const values = expectedSnapshotId === undefined ? params : [...params, expectedSnapshotId];
  const expected = expectedSnapshotId === undefined ? "" : `and frame.snapshot_id = $${values.length}::text`;
  const ordering = {
    keyset: "page.updated_at desc nulls last, page.object_id desc nulls last, page.object_type_id desc nulls last",
    requested: "page.key_ordinal asc nulls last",
    links: "page.updated_at desc nulls last, page.target_object_id desc nulls last, page.source_object_id desc nulls last, page.link_key desc nulls last",
    types: "page.object_type_id asc nulls last"
  }[order];
  // The header survives an empty page. Its snapshot and the active locators share the statement's view.
  const result = await query(
    `with object_index_page_frame as materialized (
       select (select snapshot_id from platform_object_index_snapshots
               where organization_id = $1 and space_id = $2 and namespace = $3 and is_latest) as snapshot_id
     )
     select frame.snapshot_id as page_snapshot_id, page.*
     from object_index_page_frame frame
     left join lateral (
       select indexed_page.* from (${pageSql}) indexed_page
       where frame.snapshot_id is not null ${expected}
     ) page on true
     order by ${ordering}`,
    values,
  );
  const snapshotId = result.rows[0]?.page_snapshot_id ?? undefined;
  assertObjectIndexPageSnapshot(expectedSnapshotId, snapshotId);
  return { rows: result.rows, snapshotId };
}
