import {
  DEFAULT_OPERATIONAL_APPLICATION_SCENE_READ_POLICY,
  type PlatformApplicationSummary,
  type PlatformOperationalApplicationSceneReadPolicy
} from "#shared/applications";
import type {
  PlatformObjectEventReplayApprovalReadResponse,
  PlatformObjectEventReplayMaterializationReconciliation,
  PlatformObjectIndexRebuildMaterializationReconciliation,
  PlatformObjectSetEventReplayPreflightResponse,
  PlatformObjectSetHistoryFrameReadOptions,
  PlatformObjectSetHistoryFrameResponse,
  PlatformObjectSetIndexRebuildPreflightResponse
} from "#shared/objects";
import { apiGet, apiPost } from "../../../shared/api";
import { collectCursorPages } from "../../../shared/cursorPagination";
import { withProjectResourceQuery } from "../../../shared/project-query";
import {
  operationalWorkshopBinding,
  type OperationalObjectFocus
} from "../../operational-app/model/operationalApplication";

const HISTORY_FRAME_PAGE_LIMIT = 100;

export function gothamObjectSetHistoryFramePath(
  application: PlatformApplicationSummary,
  focus: OperationalObjectFocus,
  at: string,
  query: Omit<PlatformObjectSetHistoryFrameReadOptions, "at"> = {}
): string | null {
  if (!focus.objectSetId) return null;
  const binding = operationalWorkshopBinding(application);
  if (!binding) return null;
  const path = withProjectResourceQuery(
    `/api/object-sets/saved/${encodeURIComponent(focus.objectSetId)}/history-frame`,
    binding.projectId,
    binding.resourceId,
    binding.resourceType
  );
  const url = new URL(path, "http://localhost");
  url.searchParams.set("at", at);
  url.searchParams.set("objectTypeId", query.objectTypeId ?? focus.objectTypeId);
  const limit = query.limit ?? HISTORY_FRAME_PAGE_LIMIT;
  url.searchParams.set("limit", String(Math.max(1, Math.min(Math.floor(limit), HISTORY_FRAME_PAGE_LIMIT))));
  if (query.cursor) url.searchParams.set("cursor", query.cursor);
  if (query.spatialWindow) {
    const { bounds, longitudePropertyId, latitudePropertyId } = query.spatialWindow;
    url.searchParams.set("west", String(bounds.west));
    url.searchParams.set("south", String(bounds.south));
    url.searchParams.set("east", String(bounds.east));
    url.searchParams.set("north", String(bounds.north));
    url.searchParams.set("longitudePropertyId", longitudePropertyId);
    url.searchParams.set("latitudePropertyId", latitudePropertyId);
    if (query.spatialWindow.targetFeatures) {
      url.searchParams.set("targetFeatures", String(query.spatialWindow.targetFeatures));
    }
  }
  return `${url.pathname}${url.search}`;
}

export async function requestGothamObjectSetEventReplayApproval(
  application: PlatformApplicationSummary,
  focus: OperationalObjectFocus,
  at: string,
  spatialWindow: NonNullable<PlatformObjectSetHistoryFrameReadOptions["spatialWindow"]>
): Promise<PlatformObjectEventReplayApprovalReadResponse> {
  const preflightPath = gothamObjectSetEventReplayPreflightPath(application, focus, at, spatialWindow);
  if (!preflightPath) throw new Error("The selected application does not have a supported event replay approval binding.");
  return apiPost<PlatformObjectEventReplayApprovalReadResponse>(
    preflightPath.replace("/event-replay-preflight?", "/event-replay-approvals?"),
    {}
  );
}

export async function loadGothamObjectEventReplayApproval(
  application: PlatformApplicationSummary,
  approvalId: string,
  signal?: AbortSignal
): Promise<PlatformObjectEventReplayApprovalReadResponse> {
  const binding = operationalWorkshopBinding(application);
  const normalizedApprovalId = approvalId.trim();
  if (!binding || !normalizedApprovalId) throw new Error("The selected application does not have a supported event replay approval binding.");
  return apiGet<PlatformObjectEventReplayApprovalReadResponse>(withProjectResourceQuery(
    `/api/object-event-replay-approvals/${encodeURIComponent(normalizedApprovalId)}`,
    binding.projectId,
    binding.resourceId,
    binding.resourceType
  ), { signal });
}

export interface GothamObjectEventReplayMaterializationResponse {
  ok: true;
  kind: "object_event_replay_materialization";
  generatedAt: string;
  created: boolean;
  job: {
    jobId: string;
    status: "queued" | "running" | "succeeded" | "failed" | "canceled";
    updatedAt: string;
  };
}

export async function enqueueGothamObjectSetEventReplayMaterialization(
  application: PlatformApplicationSummary,
  focus: OperationalObjectFocus,
  at: string,
  spatialWindow: NonNullable<PlatformObjectSetHistoryFrameReadOptions["spatialWindow"]>,
  approvalId: string
): Promise<GothamObjectEventReplayMaterializationResponse> {
  const preflightPath = gothamObjectSetEventReplayPreflightPath(application, focus, at, spatialWindow);
  if (!preflightPath) throw new Error("The selected application does not have a supported event replay materialization binding.");
  return apiPost<GothamObjectEventReplayMaterializationResponse>(
    preflightPath.replace("/event-replay-preflight?", "/event-replay-materializations?"),
    { approvalId: approvalId.trim() }
  );
}

export async function loadGothamObjectEventReplayMaterializationReconciliation(
  application: PlatformApplicationSummary,
  jobId: string,
  signal?: AbortSignal
): Promise<PlatformObjectEventReplayMaterializationReconciliation> {
  const binding = operationalWorkshopBinding(application);
  const normalizedJobId = jobId.trim();
  if (!binding || !normalizedJobId) throw new Error("The selected application does not have a supported event replay reconciliation binding.");
  return apiGet<PlatformObjectEventReplayMaterializationReconciliation>(withProjectResourceQuery(
    `/api/object-event-replay-materializations/${encodeURIComponent(normalizedJobId)}/reconciliation`,
    binding.projectId,
    binding.resourceId,
    binding.resourceType
  ), { signal });
}

export function gothamObjectSetHistoryFrameMatchesFocus(
  frame: PlatformObjectSetHistoryFrameResponse,
  focus: OperationalObjectFocus,
  at: string
): boolean {
  return Boolean(
    focus.objectSetId &&
    frame.objectSetId === focus.objectSetId &&
    frame.query.at === at &&
    (!frame.objectTypeId || frame.objectTypeId === focus.objectTypeId)
  );
}

export function mergeGothamObjectSetHistoryFramePages(
  pages: PlatformObjectSetHistoryFrameResponse[]
): PlatformObjectSetHistoryFrameResponse {
  const first = pages[0];
  if (!first) throw new Error("ObjectSet history frame returned no pages.");
  for (const page of pages.slice(1)) assertCompatibleHistoryFramePage(first, page);
  const members = Array.from(new Map(
    pages.flatMap((page) => page.items).map((member) => [
      `${member.objectTypeId ?? ""}:${member.objectId}:${member.ordinal}`,
      member
    ])
  ).values()).sort((left, right) => left.ordinal - right.ordinal);
  const last = pages.at(-1) ?? first;
  const hasMore = last.page.nextCursor !== null;
  const pageTotal = first.query.spatialWindow
    ? members.length + (hasMore ? 1 : 0)
    : first.membership.total;
  const pageTotalMode = first.query.spatialWindow
    ? "lower_bound"
    : first.membership.totalMode;
  return {
    ...first,
    generatedAt: last.generatedAt,
    query: {
      at: first.query.at,
      ...(first.query.objectTypeId ? { objectTypeId: first.query.objectTypeId } : {}),
      ...(first.query.spatialWindow ? { spatialWindow: first.query.spatialWindow } : {})
    },
    page: {
      limit: members.length,
      total: pageTotal,
      ...(pageTotalMode ? { totalMode: pageTotalMode } : {}),
      nextCursor: last.page.nextCursor
    },
    items: members,
    diagnostics: Array.from(new Set([
      ...pages.flatMap((page) => page.diagnostics),
      ...(hasMore ? ["Scene read stopped at the platform runtime budget; continue from nextCursor for more members."] : [])
    ]))
  };
}

export async function loadGothamObjectSetHistoryFrame(
  application: PlatformApplicationSummary,
  focus: OperationalObjectFocus,
  at: string,
  readPolicy: PlatformOperationalApplicationSceneReadPolicy | undefined = DEFAULT_OPERATIONAL_APPLICATION_SCENE_READ_POLICY,
  readWindow?: PlatformObjectSetHistoryFrameReadOptions["spatialWindow"],
  signal?: AbortSignal
): Promise<PlatformObjectSetHistoryFrameResponse> {
  const policy = normalizedSceneReadPolicy(readPolicy ?? DEFAULT_OPERATIONAL_APPLICATION_SCENE_READ_POLICY);
  let loadedMembers = 0;
  const { items: pages } = await collectCursorPages({
    context: "ObjectSet history frame pagination",
    cursorKey: (cursor: string) => cursor,
    items: (page: PlatformObjectSetHistoryFrameResponse) => {
      loadedMembers += page.items.length;
      return [page];
    },
    loadPage: async (cursor, requestSignal) => {
      const remaining = policy.maxObjects - loadedMembers;
      const limit = Math.min(policy.pageSize, remaining);
      const path = gothamObjectSetHistoryFramePath(application, focus, at, {
        limit,
        ...(readWindow ? { spatialWindow: readWindow } : {}),
        ...(cursor ? { cursor } : {})
      });
      if (!path) throw new Error("The selected application does not have a supported ObjectSet history-frame binding.");
      const page = await apiGet<PlatformObjectSetHistoryFrameResponse>(path, { signal: requestSignal });
      if (page.items.length > limit) {
        throw new Error("ObjectSet history frame exceeded the platform runtime object budget.");
      }
      return page;
    },
    maxPages: policy.maxPages,
    nextCursor: (page) => {
      if (page.page.nextCursor === null) return undefined;
      const cursor = page.page.nextCursor?.trim();
      if (!cursor) throw new Error("ObjectSet history frame pagination did not advance.");
      return cursor;
    },
    shouldStop: ({ pagesLoaded }) => loadedMembers >= policy.maxObjects || pagesLoaded >= policy.maxPages,
    signal
  });
  return mergeGothamObjectSetHistoryFramePages(pages);
}

export async function continueGothamObjectSetHistoryFrame(
  application: PlatformApplicationSummary,
  focus: OperationalObjectFocus,
  at: string,
  current: PlatformObjectSetHistoryFrameResponse,
  readPolicy: PlatformOperationalApplicationSceneReadPolicy | undefined = DEFAULT_OPERATIONAL_APPLICATION_SCENE_READ_POLICY,
  signal?: AbortSignal
): Promise<PlatformObjectSetHistoryFrameResponse> {
  const cursor = current.page.nextCursor;
  if (current.page.nextCursor === null || !cursor) return current;
  const policy = normalizedSceneReadPolicy(readPolicy ?? DEFAULT_OPERATIONAL_APPLICATION_SCENE_READ_POLICY);
  const path = gothamObjectSetHistoryFramePath(application, focus, at, {
    limit: policy.pageSize,
    cursor,
    ...(current.query.spatialWindow ? { spatialWindow: current.query.spatialWindow } : {})
  });
  if (!path) throw new Error("The selected application does not have a supported ObjectSet history-frame binding.");
  const next = await apiGet<PlatformObjectSetHistoryFrameResponse>(path, { signal });
  return mergeGothamObjectSetHistoryFramePages([current, next]);
}

export function gothamObjectSetIndexRebuildPreflightPath(
  application: PlatformApplicationSummary,
  focus: OperationalObjectFocus,
  at: string,
  spatialWindow: NonNullable<PlatformObjectSetHistoryFrameReadOptions["spatialWindow"]>
): string | null {
  if (!focus.objectSetId) return null;
  const binding = operationalWorkshopBinding(application);
  if (!binding) return null;
  const path = withProjectResourceQuery(
    `/api/object-sets/saved/${encodeURIComponent(focus.objectSetId)}/index-rebuild-preflight`,
    binding.projectId,
    binding.resourceId,
    binding.resourceType
  );
  const url = new URL(path, "http://localhost");
  url.searchParams.set("at", at);
  url.searchParams.set("objectTypeId", focus.objectTypeId);
  url.searchParams.set("longitudePropertyId", spatialWindow.longitudePropertyId);
  url.searchParams.set("latitudePropertyId", spatialWindow.latitudePropertyId);
  return `${url.pathname}${url.search}`;
}

export async function loadGothamObjectSetIndexRebuildPreflight(
  application: PlatformApplicationSummary,
  focus: OperationalObjectFocus,
  at: string,
  spatialWindow: NonNullable<PlatformObjectSetHistoryFrameReadOptions["spatialWindow"]>,
  signal?: AbortSignal
): Promise<PlatformObjectSetIndexRebuildPreflightResponse> {
  const path = gothamObjectSetIndexRebuildPreflightPath(application, focus, at, spatialWindow);
  if (!path) throw new Error("The selected application does not have a supported Object Index rebuild preflight binding.");
  return apiGet<PlatformObjectSetIndexRebuildPreflightResponse>(path, { signal });
}

export function gothamObjectSetEventReplayPreflightPath(
  application: PlatformApplicationSummary,
  focus: OperationalObjectFocus,
  at: string,
  spatialWindow: NonNullable<PlatformObjectSetHistoryFrameReadOptions["spatialWindow"]>
): string | null {
  const rebuildPath = gothamObjectSetIndexRebuildPreflightPath(application, focus, at, spatialWindow);
  return rebuildPath?.replace("/index-rebuild-preflight?", "/event-replay-preflight?") ?? null;
}

export async function loadGothamObjectSetEventReplayPreflight(
  application: PlatformApplicationSummary,
  focus: OperationalObjectFocus,
  at: string,
  spatialWindow: NonNullable<PlatformObjectSetHistoryFrameReadOptions["spatialWindow"]>,
  signal?: AbortSignal
): Promise<PlatformObjectSetEventReplayPreflightResponse> {
  const path = gothamObjectSetEventReplayPreflightPath(application, focus, at, spatialWindow);
  if (!path) throw new Error("The selected application does not have a supported event replay source preflight binding.");
  return apiGet<PlatformObjectSetEventReplayPreflightResponse>(path, { signal });
}

export function gothamObjectSetEventReplayPreflightMatches(
  preflight: PlatformObjectSetEventReplayPreflightResponse,
  focus: OperationalObjectFocus,
  at: string,
  membershipVersion: string
): boolean {
  return Boolean(
    focus.objectSetId &&
    preflight.objectSetId === focus.objectSetId &&
    preflight.requestedAt === at &&
    (!preflight.objectTypeId || preflight.objectTypeId === focus.objectTypeId) &&
    preflight.membership.version === membershipVersion &&
    preflight.readOnly &&
    preflight.governance.executionExposed === false &&
    preflight.qualification.executable === false &&
    preflight.publicationGate.officialHistoryWriteAllowed === false
  );
}

export interface GothamObjectIndexRebuildApprovalResponse {
  ok: true;
  kind: "object_index_rebuild_approval";
  generatedAt: string;
  approval: {
    approvalId: string;
    status: "pending" | "approved" | "rejected";
    requestedAt: string;
    requestedBy?: string;
    reviewedAt?: string;
    reviewedBy?: string;
  };
}

export async function requestGothamObjectSetIndexRebuildApproval(
  application: PlatformApplicationSummary,
  focus: OperationalObjectFocus,
  at: string,
  spatialWindow: NonNullable<PlatformObjectSetHistoryFrameReadOptions["spatialWindow"]>
): Promise<GothamObjectIndexRebuildApprovalResponse> {
  const preflightPath = gothamObjectSetIndexRebuildPreflightPath(application, focus, at, spatialWindow);
  if (!preflightPath) throw new Error("The selected application does not have a supported Object Index rebuild approval binding.");
  const path = preflightPath.replace("/index-rebuild-preflight?", "/index-rebuild-approvals?");
  return apiPost<GothamObjectIndexRebuildApprovalResponse>(path, {});
}

export async function loadGothamObjectIndexRebuildApproval(
  application: PlatformApplicationSummary,
  approvalId: string,
  signal?: AbortSignal
): Promise<GothamObjectIndexRebuildApprovalResponse> {
  const binding = operationalWorkshopBinding(application);
  const normalizedApprovalId = approvalId.trim();
  if (!binding || !normalizedApprovalId) throw new Error("The selected application does not have a supported Object Index rebuild approval binding.");
  const path = withProjectResourceQuery(
    `/api/object-index-rebuild-approvals/${encodeURIComponent(normalizedApprovalId)}`,
    binding.projectId,
    binding.resourceId,
    binding.resourceType
  );
  return apiGet<GothamObjectIndexRebuildApprovalResponse>(path, { signal });
}

export interface GothamObjectIndexRebuildMaterializationResponse {
  ok: true;
  kind: "object_index_rebuild_materialization";
  generatedAt: string;
  created: boolean;
  job: {
    jobId: string;
    status: "queued" | "running" | "succeeded" | "failed" | "canceled";
    updatedAt: string;
  };
}

export async function enqueueGothamObjectSetIndexRebuildMaterialization(
  application: PlatformApplicationSummary,
  focus: OperationalObjectFocus,
  at: string,
  spatialWindow: NonNullable<PlatformObjectSetHistoryFrameReadOptions["spatialWindow"]>,
  approvalId: string
): Promise<GothamObjectIndexRebuildMaterializationResponse> {
  const preflightPath = gothamObjectSetIndexRebuildPreflightPath(application, focus, at, spatialWindow);
  if (!preflightPath) throw new Error("The selected application does not have a supported Object Index rebuild materialization binding.");
  const path = preflightPath.replace("/index-rebuild-preflight?", "/index-rebuild-materializations?");
  return apiPost<GothamObjectIndexRebuildMaterializationResponse>(path, { approvalId: approvalId.trim() });
}

export interface GothamObjectIndexRebuildCancellationResponse {
  ok: true;
  kind: "object_index_rebuild_materialization_cancellation";
  generatedAt: string;
  changed: boolean;
  job: {
    jobId: string;
    status: "canceled";
    updatedAt: string;
  };
}

export function gothamObjectIndexRebuildMaterializationPath(
  application: PlatformApplicationSummary,
  jobId: string,
  operation: "cancel" | "reconciliation"
): string | null {
  const binding = operationalWorkshopBinding(application);
  const normalizedJobId = jobId.trim();
  if (!binding || !normalizedJobId) return null;
  return withProjectResourceQuery(
    `/api/object-index-rebuild-materializations/${encodeURIComponent(normalizedJobId)}/${operation}`,
    binding.projectId,
    binding.resourceId,
    binding.resourceType
  );
}

export async function cancelGothamObjectIndexRebuildMaterialization(
  application: PlatformApplicationSummary,
  jobId: string,
  reason: string
): Promise<GothamObjectIndexRebuildCancellationResponse> {
  const path = gothamObjectIndexRebuildMaterializationPath(application, jobId, "cancel");
  if (!path) throw new Error("The selected application does not have a supported Object Index rebuild materialization binding.");
  const normalizedReason = reason.trim();
  if (!normalizedReason) throw new Error("A cancellation reason is required.");
  return apiPost<GothamObjectIndexRebuildCancellationResponse>(path, { reason: normalizedReason });
}

export async function loadGothamObjectIndexRebuildMaterializationReconciliation(
  application: PlatformApplicationSummary,
  jobId: string,
  signal?: AbortSignal
): Promise<PlatformObjectIndexRebuildMaterializationReconciliation> {
  const path = gothamObjectIndexRebuildMaterializationPath(application, jobId, "reconciliation");
  if (!path) throw new Error("The selected application does not have a supported Object Index rebuild materialization binding.");
  return apiGet<PlatformObjectIndexRebuildMaterializationReconciliation>(path, { signal });
}

export function gothamObjectSetIndexRebuildPreflightMatches(
  preflight: PlatformObjectSetIndexRebuildPreflightResponse,
  focus: OperationalObjectFocus,
  membershipVersion: string
): boolean {
  return Boolean(
    focus.objectSetId &&
    preflight.objectSetId === focus.objectSetId &&
    (!preflight.objectTypeId || preflight.objectTypeId === focus.objectTypeId) &&
    preflight.membership.version === membershipVersion &&
    preflight.readOnly &&
    preflight.governance.executionExposed === false
  );
}

function normalizedSceneReadPolicy(
  policy: PlatformOperationalApplicationSceneReadPolicy
): PlatformOperationalApplicationSceneReadPolicy {
  const pageSize = Math.max(1, Math.min(Math.floor(policy.pageSize), HISTORY_FRAME_PAGE_LIMIT));
  return {
    mode: "bounded_cursor_pages",
    pageSize,
    maxObjects: Math.max(pageSize, Math.floor(policy.maxObjects)),
    maxPages: Math.max(1, Math.floor(policy.maxPages))
  };
}

function assertCompatibleHistoryFramePage(
  first: PlatformObjectSetHistoryFrameResponse,
  page: PlatformObjectSetHistoryFrameResponse
): void {
  if (
    page.objectSetId !== first.objectSetId ||
    page.objectTypeId !== first.objectTypeId ||
    page.query.at !== first.query.at ||
    JSON.stringify(page.query.spatialWindow) !== JSON.stringify(first.query.spatialWindow) ||
    page.membership.version !== first.membership.version ||
    page.snapshot?.snapshotId !== first.snapshot?.snapshotId
  ) {
    throw new Error("ObjectSet history frame changed while its pages were being read.");
  }
}
