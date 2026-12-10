import type { PlatformSavedObjectSetResponse } from "#shared/objects";
import { apiGet, apiPost } from "../../../shared/api";
import { withProjectIdQuery } from "../../../shared/project-query";

/** Persist the complete selected identity snapshot, independently of table pagination. */
export async function saveContourObjectSetSnapshot(input: {
  projectId: string;
  objectTypeId: string;
  name: string;
  objectIds: readonly string[];
}) {
  const { projectId, objectTypeId } = input;
  const objectIds = [...new Set(input.objectIds)];
  if (!projectId.trim() || !objectTypeId.trim() || !input.name.trim() || !objectIds.length
    || objectIds.some(id => typeof id !== "string" || !id.trim() || id.length > 2048)) {
    throw new Error("A named project object set with valid object identities is required.");
  }
  const created = await apiPost<PlatformSavedObjectSetResponse>(
    withProjectIdQuery("/api/object-sets/save", projectId),
    {
      projectId, name: input.name.trim(), requireNonEmpty: true,
      query: { projectId, objectTypeId, filterExpression: { kind: "object_ids", objectIds }, limit: 100, objectIdsLimit: 100 }
    }
  );
  const saved = created.objectSet;
  const expected = new Set(objectIds);
  const observed = new Set<string>();
  const cursors = new Set<string>();
  let page = saved;
  for (;;) {
    if (!saved.objectSetId || !saved.membershipVersion || page.objectSetId !== saved.objectSetId
      || page.projectId !== projectId || page.objectTypeId !== objectTypeId
      || page.membershipVersion !== saved.membershipVersion || page.total !== expected.size) {
      throw new Error("Saved object membership does not match the selected snapshot. Refresh and try again.");
    }
    for (const id of page.objectIds) {
      if (!expected.has(id) || observed.has(id)) {
        throw new Error("Saved object membership contains unexpected or repeated identities.");
      }
      observed.add(id);
    }
    if (!page.objectIdsHasMore) break;
    const cursor = page.nextObjectIdsCursor;
    if (!cursor || cursors.has(cursor) || observed.size >= expected.size || !page.objectIds.length) {
      throw new Error("Saved object membership pagination is incomplete.");
    }
    cursors.add(cursor);
    const params = new URLSearchParams({ projectId, objectIdsLimit: "100", objectIdsCursor: cursor });
    page = (await apiGet<PlatformSavedObjectSetResponse>(
      `/api/object-sets/saved/${encodeURIComponent(saved.objectSetId)}?${params}`
    )).objectSet;
  }
  if (observed.size !== expected.size) throw new Error("Saved object membership is incomplete.");
  return { objectSetId: saved.objectSetId, membershipVersion: saved.membershipVersion, total: observed.size };
}
