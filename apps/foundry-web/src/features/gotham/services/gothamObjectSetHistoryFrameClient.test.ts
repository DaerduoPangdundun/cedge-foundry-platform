import type { PlatformApplicationSummary } from "#shared/applications";
import type { PlatformObjectSetEventReplayPreflightResponse, PlatformObjectSetHistoryFrameResponse, PlatformObjectSetIndexRebuildPreflightResponse } from "#shared/objects";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  cancelGothamObjectIndexRebuildMaterialization,
  enqueueGothamObjectSetIndexRebuildMaterialization,
  continueGothamObjectSetHistoryFrame,
  gothamObjectSetIndexRebuildPreflightMatches,
  gothamObjectSetIndexRebuildPreflightPath,
  gothamObjectSetEventReplayPreflightMatches,
  gothamObjectSetEventReplayPreflightPath,
  gothamObjectSetHistoryFrameMatchesFocus,
  gothamObjectSetHistoryFramePath,
  loadGothamObjectSetHistoryFrame,
  loadGothamObjectSetIndexRebuildPreflight,
  loadGothamObjectSetEventReplayPreflight,
  loadGothamObjectEventReplayApproval,
  loadGothamObjectIndexRebuildMaterializationReconciliation,
  loadGothamObjectIndexRebuildApproval,
  requestGothamObjectSetIndexRebuildApproval,
  requestGothamObjectSetEventReplayApproval,
  mergeGothamObjectSetHistoryFramePages
} from "./gothamObjectSetHistoryFrameClient";

const apiGetMock = vi.fn();
const apiPostMock = vi.fn();
vi.mock("../../../shared/api", () => ({
  apiGet: (...args: unknown[]) => apiGetMock(...args),
  apiPost: (...args: unknown[]) => apiPostMock(...args)
}));

const application = {
  applicationId: "workshop:operations-app",
  producer: "workshop",
  producerAppId: "operations-app",
  selectionType: "platformApplication",
  title: "Operations",
  description: "Operational workspace",
  projectId: "project-one",
  resourceId: "resource-one",
  resourceType: "runtime-workshop",
  projectBinding: { projectId: "project-one", resourceId: "resource-one", resourceType: "runtime-workshop" },
  status: "published",
  publishedAt: "2026-07-20T00:00:00.000Z",
  publishedBy: "publisher",
  version: 2,
  references: { ontologyObjectTypes: [], savedObjectSets: [], actionTypes: [], tools: [] },
  assetReferences: [],
  counts: { objectTypes: 0, savedObjectSets: 0, actionTypes: 0, tools: 0, variables: 0, widgets: 0 },
  source: { kind: "workshop_published_app", route: "/api/workshop/apps/operations-app", capabilityId: "core.workshop" }
} as PlatformApplicationSummary;

const focus = {
  objectTypeId: "Port Call",
  objectId: "SG/001",
  objectSetId: "saved/object-set"
};

describe("Gotham ObjectSet history frame client", () => {
  beforeEach(() => {
    apiGetMock.mockReset();
    apiPostMock.mockReset();
  });

  it("builds a project-resource-scoped temporal frame path", () => {
    expect(gothamObjectSetHistoryFramePath(application, focus, "2026-07-20T12:00:00.000Z", {
      limit: 500,
      cursor: "opaque"
    })).toBe(
      "/api/object-sets/saved/saved%2Fobject-set/history-frame?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop&at=2026-07-20T12%3A00%3A00.000Z&objectTypeId=Port+Call&limit=100&cursor=opaque"
    );
  });

  it("adds a governed spatial window without encoding property ids as SQL identifiers", () => {
    const path = gothamObjectSetHistoryFramePath(application, focus, "2026-07-20T12:00:00.000Z", {
      spatialWindow: {
        bounds: { west: 103, south: 1, east: 104, north: 2 },
        longitudePropertyId: "position.longitude",
        latitudePropertyId: "position.latitude",
        targetFeatures: 250
      }
    });
    const url = new URL(path!, "http://localhost");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      west: "103",
      south: "1",
      east: "104",
      north: "2",
      longitudePropertyId: "position.longitude",
      latitudePropertyId: "position.latitude"
    });
    expect(url.searchParams.get("targetFeatures")).toBe("250");
  });

  it("merges only pages from one snapshot and membership version", () => {
    const first = framePage("cursor-two", [{ objectId: "one", ordinal: 0 }]);
    const second = framePage(undefined, [{ objectId: "two", ordinal: 1 }]);
    const merged = mergeGothamObjectSetHistoryFramePages([first, second]);
    expect(merged.items.map((member) => member.objectId)).toEqual(["one", "two"]);
    expect(merged.page).toEqual({ limit: 2, total: 2, totalMode: "exact", nextCursor: null });
    expect(gothamObjectSetHistoryFrameMatchesFocus(merged, focus, "2026-07-20T12:00:00.000Z")).toBe(true);
    expect(() => mergeGothamObjectSetHistoryFramePages([
      first,
      { ...second, snapshot: { snapshotId: "snapshot-other", indexedAt: second.snapshot!.indexedAt } }
    ])).toThrow(/changed while its pages were being read/);
  });

  it("keeps a spatial page total scoped to the viewport", () => {
    const first = framePage(undefined, [{ objectId: "one", ordinal: 0 }]);
    const merged = mergeGothamObjectSetHistoryFramePages([{
      ...first,
      query: {
        ...first.query,
        spatialWindow: {
          bounds: { west: 103, south: 1, east: 104, north: 2 },
          longitudePropertyId: "longitude",
          latitudePropertyId: "latitude"
        }
      },
      membership: { ...first.membership, total: 200 }
    }]);
    expect(merged.page).toMatchObject({ limit: 1, total: 1, totalMode: "lower_bound", nextCursor: null });
    expect(merged.membership.total).toBe(200);
  });

  it("stops at the runtime scene budget and preserves a continuation cursor", async () => {
    apiGetMock.mockResolvedValue(framePage("cursor-two", [{ objectId: "one", ordinal: 0 }]));
    const frame = await loadGothamObjectSetHistoryFrame(application, focus, "2026-07-20T12:00:00.000Z", {
      mode: "bounded_cursor_pages",
      pageSize: 100,
      maxObjects: 100,
      maxPages: 1
    });
    expect(apiGetMock).toHaveBeenCalledTimes(1);
    expect(frame.page).toMatchObject({ limit: 1, total: 2, totalMode: "exact", nextCursor: "cursor-two" });
    expect(frame.diagnostics.join(" ")).toMatch(/platform runtime budget/);
  });

  it("rejects a history page that exceeds the requested object budget", async () => {
    apiGetMock.mockResolvedValue(framePage(undefined, [
      { objectId: "one", ordinal: 0 },
      { objectId: "two", ordinal: 1 }
    ]));

    await expect(loadGothamObjectSetHistoryFrame(
      application,
      focus,
      "2026-07-20T12:00:00.000Z",
      { mode: "bounded_cursor_pages", pageSize: 1, maxObjects: 1, maxPages: 1 }
    )).rejects.toThrow("exceeded the platform runtime object budget");
  });

  it("forwards cancellation through the shared history traversal", async () => {
    const controller = new AbortController();
    apiGetMock.mockResolvedValue(framePage(undefined, []));

    await loadGothamObjectSetHistoryFrame(
      application,
      focus,
      "2026-07-20T12:00:00.000Z",
      undefined,
      undefined,
      controller.signal
    );

    expect(apiGetMock.mock.calls[0]?.[1]).toEqual({ signal: controller.signal });
  });

  it("continues explicitly from the governed cursor in the same spatial window", async () => {
    const current = {
      ...framePage("cursor-two", [{ objectId: "one", ordinal: 0 }]),
      query: {
        ...framePage(undefined, []).query,
        spatialWindow: {
          bounds: { west: 103, south: 1, east: 104, north: 2 },
          longitudePropertyId: "longitude",
          latitudePropertyId: "latitude"
        }
      }
    };
    apiGetMock.mockResolvedValue({
      ...framePage(undefined, [{ objectId: "two", ordinal: 1 }]),
      query: current.query
    });
    const frame = await continueGothamObjectSetHistoryFrame(
      application,
      focus,
      "2026-07-20T12:00:00.000Z",
      current
    );
    const path = new URL(apiGetMock.mock.calls[0][0], "http://localhost");
    expect(path.searchParams.get("cursor")).toBe("cursor-two");
    expect(path.searchParams.get("west")).toBe("103");
    expect(frame.items.map((member) => member.objectId)).toEqual(["one", "two"]);
    expect(frame.page).toMatchObject({ nextCursor: null, total: 2, totalMode: "lower_bound" });
  });

  it("loads a read-only rebuild preflight in the same project and coordinate scope", async () => {
    const spatialWindow = {
      bounds: { west: 103, south: 1, east: 104, north: 2 },
      longitudePropertyId: "longitude",
      latitudePropertyId: "latitude"
    };
    const response = rebuildPreflight();
    apiGetMock.mockResolvedValue(response);
    const loaded = await loadGothamObjectSetIndexRebuildPreflight(
      application,
      focus,
      "2026-07-20T12:00:00.000Z",
      spatialWindow
    );
    const path = new URL(apiGetMock.mock.calls[0][0], "http://localhost");
    expect(path.pathname).toBe("/api/object-sets/saved/saved%2Fobject-set/index-rebuild-preflight");
    expect(Object.fromEntries(path.searchParams)).toMatchObject({
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-workshop",
      at: "2026-07-20T12:00:00.000Z",
      objectTypeId: "Port Call",
      longitudePropertyId: "longitude",
      latitudePropertyId: "latitude"
    });
    expect(loaded.readOnly).toBe(true);
    expect(gothamObjectSetIndexRebuildPreflightMatches(loaded, focus, "membership-one")).toBe(true);
    expect(gothamObjectSetIndexRebuildPreflightMatches(loaded, focus, "membership-other")).toBe(false);
    expect(gothamObjectSetIndexRebuildPreflightPath(application, { ...focus, objectSetId: undefined }, "2026-07-20T12:00:00.000Z", spatialWindow)).toBeNull();
  });

  it("loads and binds a read-only event replay source preflight to the same clock and membership", async () => {
    const spatialWindow = {
      bounds: { west: 103, south: 1, east: 104, north: 2 },
      longitudePropertyId: "longitude",
      latitudePropertyId: "latitude"
    };
    const response = eventReplayPreflight();
    apiGetMock.mockResolvedValue(response);
    const loaded = await loadGothamObjectSetEventReplayPreflight(application, focus, response.requestedAt, spatialWindow);
    const path = new URL(apiGetMock.mock.calls[0][0], "http://localhost");
    expect(path.pathname).toBe("/api/object-sets/saved/saved%2Fobject-set/event-replay-preflight");
    expect(loaded.qualification.executable).toBe(false);
    expect(gothamObjectSetEventReplayPreflightMatches(loaded, focus, response.requestedAt, "membership-one")).toBe(true);
    expect(gothamObjectSetEventReplayPreflightMatches(loaded, focus, "2026-07-20T13:00:00.000Z", "membership-one")).toBe(false);
    expect(gothamObjectSetEventReplayPreflightPath(application, { ...focus, objectSetId: undefined }, response.requestedAt, spatialWindow)).toBeNull();
  });

  it("submits a rebuild approval request through the same project scope", async () => {
    apiPostMock.mockResolvedValue({
      ok: true,
      kind: "object_index_rebuild_approval",
      generatedAt: "2026-07-21T00:00:00.000Z",
      approval: { approvalId: "approval-one", status: "pending", requestedAt: "2026-07-21T00:00:00.000Z" }
    });
    const result = await requestGothamObjectSetIndexRebuildApproval(application, focus, "2026-07-20T12:00:00.000Z", {
      bounds: { west: 103, south: 1, east: 104, north: 2 },
      longitudePropertyId: "longitude",
      latitudePropertyId: "latitude"
    });
    expect(result.approval.approvalId).toBe("approval-one");
    expect(apiPostMock).toHaveBeenCalledWith(expect.stringContaining("/index-rebuild-approvals?"), {});
  });

  it("submits and reloads an immutable event replay approval without exposing publication", async () => {
    const approval = {
      ok: true,
      kind: "object_event_replay_approval",
      generatedAt: "2026-07-21T00:00:00.000Z",
      projectId: "project-one",
      objectSetId: "saved/object-set",
      approval: { approvalId: "approval/replay", status: "pending", requestedBy: "requester", requestedAt: "2026-07-21T00:00:00.000Z", immutable: true },
      integrity: { planDigest: "plan", evidenceDigest: "evidence", stagingIdentityDigest: "identity", membershipVersion: "membership-one", requestedAt: "2026-07-20T12:00:00.000Z", expectedObjectIndexSnapshotId: "snapshot-current", rollbackAnchorDigest: null },
      publication: { executionExposed: false, officialHistoryWriteAllowed: false, requiredNextGate: "complete_historical_base_snapshot" }
    } as const;
    apiPostMock.mockResolvedValue(approval);
    const requested = await requestGothamObjectSetEventReplayApproval(application, focus, approval.integrity.requestedAt, {
      bounds: { west: 103, south: 1, east: 104, north: 2 },
      longitudePropertyId: "longitude",
      latitudePropertyId: "latitude"
    });
    expect(requested.publication.officialHistoryWriteAllowed).toBe(false);
    expect(apiPostMock).toHaveBeenCalledWith(expect.stringContaining("/event-replay-approvals?"), {});

    apiGetMock.mockResolvedValue(approval);
    await loadGothamObjectEventReplayApproval(application, "approval/replay");
    expect(apiGetMock).toHaveBeenCalledWith(
      expect.stringMatching(/object-event-replay-approvals\/approval%2Freplay\?.*projectId=project-one/),
      { signal: undefined }
    );
  });

  it("cancels and reconciles a governed rebuild job through the application project scope", async () => {
    apiPostMock.mockResolvedValue({
      ok: true,
      kind: "object_index_rebuild_materialization_cancellation",
      generatedAt: "2026-07-21T00:00:00.000Z",
      changed: true,
      job: { jobId: "job/one", status: "canceled", updatedAt: "2026-07-21T00:00:00.000Z" }
    });
    await cancelGothamObjectIndexRebuildMaterialization(application, "job/one", " Superseded. ");
    expect(apiPostMock).toHaveBeenCalledWith(
      expect.stringMatching(/object-index-rebuild-materializations\/job%2Fone\/cancel\?.*projectId=project-one/),
      { reason: "Superseded." }
    );

    apiGetMock.mockResolvedValue({
      ok: true,
      kind: "object_index_rebuild_materialization_reconciliation",
      reconciliation: { state: "canceled", requiresOperatorAction: false }
    });
    const result = await loadGothamObjectIndexRebuildMaterializationReconciliation(application, "job/one");
    expect(result.reconciliation.state).toBe("canceled");
    expect(apiGetMock).toHaveBeenCalledWith(
      expect.stringMatching(/object-index-rebuild-materializations\/job%2Fone\/reconciliation\?.*projectId=project-one/),
      { signal: undefined }
    );
    await expect(cancelGothamObjectIndexRebuildMaterialization(application, "job-one", "   ")).rejects.toThrow(/reason is required/);
  });

  it("refreshes an approval and enqueues the exact approved preflight path", async () => {
    apiGetMock.mockResolvedValue({
      ok: true,
      kind: "object_index_rebuild_approval",
      generatedAt: "2026-07-21T00:00:00.000Z",
      approval: { approvalId: "approval/one", status: "approved", requestedAt: "2026-07-21T00:00:00.000Z", reviewedBy: "reviewer" }
    });
    const approval = await loadGothamObjectIndexRebuildApproval(application, "approval/one");
    expect(approval.approval.status).toBe("approved");
    expect(apiGetMock).toHaveBeenCalledWith(
      expect.stringMatching(/object-index-rebuild-approvals\/approval%2Fone\?.*projectId=project-one/),
      { signal: undefined }
    );

    apiPostMock.mockResolvedValue({
      ok: true,
      kind: "object_index_rebuild_materialization",
      generatedAt: "2026-07-21T00:01:00.000Z",
      created: true,
      job: { jobId: "job-one", status: "queued", updatedAt: "2026-07-21T00:01:00.000Z" }
    });
    const materialization = await enqueueGothamObjectSetIndexRebuildMaterialization(
      application,
      focus,
      "2026-07-20T12:00:00.000Z",
      {
        bounds: { west: 103, south: 1, east: 104, north: 2 },
        longitudePropertyId: "longitude",
        latitudePropertyId: "latitude"
      },
      "approval/one"
    );
    expect(materialization.job.status).toBe("queued");
    expect(apiPostMock).toHaveBeenCalledWith(
      expect.stringContaining("/index-rebuild-materializations?"),
      { approvalId: "approval/one" }
    );
  });
});

function rebuildPreflight(): PlatformObjectSetIndexRebuildPreflightResponse {
  const unavailable = {
    membershipMembers: 2,
    snapshotObjects: 0,
    spatiallyEligibleObjects: 0,
    absentObjects: 2,
    snapshotCoverageRatio: 0,
    spatialCoverageRatio: 0,
    state: "unavailable" as const
  };
  return {
    ok: true,
    kind: "object_set_index_rebuild_preflight",
    generatedAt: "2026-07-21T00:00:00.000Z",
    objectSetId: focus.objectSetId,
    objectTypeId: focus.objectTypeId,
    readOnly: true,
    scope: { projectId: "project-one", resourceId: "resource-one", resourceType: "runtime-workshop", projectionTarget: "project" },
    membership: { version: "membership-one", total: 2, scanned: 2, scanLimit: 5000, truncated: false },
    trigger: { requestedAt: "2026-07-20T12:00:00.000Z", coverage: unavailable },
    current: { coverage: unavailable },
    historicalRecovery: { requestedAtState: "unavailable", rebuildBoundary: "current_projection_only", currentIndexRebuildCanBackfillRequestedAt: false, requiredMechanism: "governed_event_replay", authoritativeEventSourceValidated: false, executable: false },
    authoritativeSource: { matchedObjects: 2, spatiallyEligibleObjects: 2, missingObjects: 0 },
    forecast: {
      recoveredObjects: 2,
      coverageAfterRebuild: { ...unavailable, snapshotObjects: 2, spatiallyEligibleObjects: 2, absentObjects: 0, snapshotCoverageRatio: 1, spatialCoverageRatio: 1, state: "available" }
    },
    recommendation: { state: "ready_for_review", action: "enqueue_object_index_rebuild", reason: "review" },
    governance: {
      executionExposed: false,
      materializationKind: "object_index_rebuild",
      requiresDedicatedProjectProjection: false,
      requiredGates: ["materialization approval"]
    },
    projectionPlan: {
      targetKind: "project_object_index",
      projectId: "project-one",
      expectedSnapshotId: "snapshot-one",
      membershipVersion: "membership-one",
      idempotencyKey: "plan-one",
      approvalRequired: true,
      executable: false
    },
    diagnostics: ["read-only"]
  };
}

function eventReplayPreflight(): PlatformObjectSetEventReplayPreflightResponse {
  return {
    ok: true,
    kind: "object_set_event_replay_preflight",
    generatedAt: "2026-07-21T00:00:00.000Z",
    objectSetId: focus.objectSetId,
    objectTypeId: focus.objectTypeId,
    requestedAt: "2026-07-20T12:00:00.000Z",
    spatial: { longitudePropertyId: "longitude", latitudePropertyId: "latitude" },
    readOnly: true,
    scope: { projectId: "project-one", resourceId: "resource-one", resourceType: "runtime-workshop" },
    membership: { version: "membership-one", total: 2 },
    historicalRecovery: rebuildPreflight().historicalRecovery,
    sources: [],
    qualification: { candidates: 0, declared: 0, validated: 0, authoritativeEventSourceValidated: false, requestedAtCovered: false, executable: false, blockers: ["no source"] },
    publicationGate: { state: "blocked", completeHistoricalBaseValidated: false, officialHistoryWriteAllowed: false, blockers: ["complete_historical_base_snapshot_unavailable"] },
    governance: { executionExposed: false, requiredGates: [] },
    diagnostics: ["read-only"]
  };
}

function framePage(
  nextCursor: string | undefined,
  members: Array<{ objectId: string; ordinal: number }>
): PlatformObjectSetHistoryFrameResponse {
  return {
    ok: true,
    kind: "object_set_history_frame",
    generatedAt: "2026-07-20T12:01:00.000Z",
    objectSetId: focus.objectSetId,
    objectTypeId: focus.objectTypeId,
    source: "object_index_snapshots",
    coverage: "available",
    query: { at: "2026-07-20T12:00:00.000Z", objectTypeId: focus.objectTypeId },
    membership: {
      version: "membership-one",
      savedAt: "2026-07-20T10:00:00.000Z",
      total: 2,
      totalMode: "exact"
    },
    snapshot: { snapshotId: "snapshot-one", indexedAt: "2026-07-20T11:59:00.000Z" },
    page: {
      limit: 1,
      total: members.length + (nextCursor ? 1 : 0),
      totalMode: "lower_bound",
      nextCursor: nextCursor ?? null
    },
    items: members.map((member) => ({
      ...member,
      objectTypeId: focus.objectTypeId,
      state: "present"
    })),
    diagnostics: ["retained frame"]
  };
}
