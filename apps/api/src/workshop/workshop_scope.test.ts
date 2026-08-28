import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  WorkshopDraftRecord,
  WorkshopPublishedAppRecord
} from "#shared/workshop";
import {
  OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_DRAFT_ID,
  OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_RESOURCE_ID
} from "#shared";
import {
  WORKSHOP_RESOURCE_TYPE,
  normalizeWorkshopDraftPayload
} from "#shared/workshop";
import type { PlatformPersistenceStatus } from "../core/persistence/platform_persistence_primitives.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../core/persistence/platform_persistence_service.js";
import {
  getPublishedWorkshopApp,
  getWorkshopDraft,
  listPublishedWorkshopApps,
  listWorkshopDrafts
} from "./workshop.js";

const PROJECT_ID = "project-one";
const RESOURCE_ID = "resource-one";
const DRAFT_ID = "workshop-one";
const NAMESPACE = "workshop-scope-test";

describe("workshop scoped detail reads", () => {
  it("preserves tenant scope for draft and published-app reads", async () => {
    const service = fakeWorkshopPersistence([], {});
    const captured: Array<{ organizationId?: string; spaceId?: string }> = [];
    service.experience!.getWorkshopDraft = async (_namespace, _draftId, filters = {}) => {
      captured.push(filters);
      return null;
    };
    service.experience!.listWorkshopDrafts = async (_namespace, _limit, filters = {}) => {
      captured.push(filters);
      return [];
    };
    service.experience!.getWorkshopPublishedApp = async (_namespace, _draftId, filters = {}) => {
      captured.push(filters);
      return null;
    };
    service.experience!.listWorkshopPublishedApps = async (_namespace, _limit, filters = {}) => {
      captured.push(filters);
      return [];
    };
    const scope = { ...fullScope(), organizationId: "org-one", spaceId: "space-one" };

    await getWorkshopDraft("unused", DRAFT_ID, { namespace: NAMESPACE }, service, scope);
    await listWorkshopDrafts("unused", { namespace: NAMESPACE }, service, scope);
    await getPublishedWorkshopApp("unused", DRAFT_ID, { namespace: NAMESPACE }, service, scope);
    await listPublishedWorkshopApps("unused", { namespace: NAMESPACE }, service, scope);

    assert.deepEqual(captured.map(({ organizationId, spaceId }) => ({ organizationId, spaceId })), [
      { organizationId: "org-one", spaceId: "space-one" },
      { organizationId: "org-one", spaceId: "space-one" },
      { organizationId: "org-one", spaceId: "space-one" },
      { organizationId: "org-one", spaceId: "space-one" }
    ]);
  });

  it("requires PostgreSQL persistence for Workshop storage", async () => {
    await assert.rejects(
      () => getWorkshopDraft("unused", DRAFT_ID, { namespace: NAMESPACE }),
      /PostgreSQL persistence is required for Workshop storage/
    );
    await assert.rejects(
      () => getPublishedWorkshopApp("unused", DRAFT_ID, { namespace: NAMESPACE }),
      /PostgreSQL persistence is required for Workshop storage/
    );
  });

  it("does not fall back to an unscoped draft record when resource scope is complete", async () => {
    const reads: string[] = [];
    const service = fakeWorkshopPersistence(reads, {
      "draft:workshop-one": draftRecord()
    });

    const draft = await getWorkshopDraft("unused", DRAFT_ID, { namespace: NAMESPACE }, service, fullScope());

    assert.equal(draft, null);
    assert.deepEqual(reads, [`draft:${DRAFT_ID}`]);
  });

  it("does not fall back to an unscoped published app record when resource scope is complete", async () => {
    const reads: string[] = [];
    const service = fakeWorkshopPersistence(reads, {
      "published:workshop-one": publishedRecord()
    });

    const published = await getPublishedWorkshopApp("unused", DRAFT_ID, { namespace: NAMESPACE }, service, fullScope());

    assert.equal(published, null);
    assert.deepEqual(reads, [`published:${DRAFT_ID}`]);
  });

  it("exposes the built-in official demo Workshop draft and published app through existing services", async () => {
    const service = fakeWorkshopPersistence([], {});
    const scope = {
      projectId: "official-demo-project",
      resourceId: OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_RESOURCE_ID,
      resourceType: WORKSHOP_RESOURCE_TYPE
    } as const;

    const drafts = await listWorkshopDrafts("unused", { namespace: NAMESPACE }, service, scope);
    const draft = await getWorkshopDraft("unused", OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_DRAFT_ID, { namespace: NAMESPACE }, service, scope);
    const publishedApps = await listPublishedWorkshopApps("unused", { namespace: NAMESPACE }, service, scope);
    const published = await getPublishedWorkshopApp("unused", OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_DRAFT_ID, { namespace: NAMESPACE }, service, scope);

    assert.equal(drafts.some((item) => item.draftId === OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_DRAFT_ID), true);
    assert.equal(draft?.draftId, OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_DRAFT_ID);
    assert.equal(publishedApps.some((item) => item.draftId === OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_DRAFT_ID), true);
    assert.equal(published?.draftId, OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_DRAFT_ID);
  });
});

function fullScope() {
  return {
    projectId: PROJECT_ID,
    resourceId: RESOURCE_ID,
    resourceType: WORKSHOP_RESOURCE_TYPE
  } as const;
}

function draftRecord(): WorkshopDraftRecord {
  return {
    draftId: DRAFT_ID,
    appId: DRAFT_ID,
    projectId: PROJECT_ID,
    resourceId: RESOURCE_ID,
    resourceType: WORKSHOP_RESOURCE_TYPE,
    projectBinding: fullScope(),
    title: "Workshop One",
    purpose: "Scoped fallback test",
    payload: normalizeWorkshopDraftPayload({
      schemaVersion: 1,
      id: DRAFT_ID,
      name: "Workshop One",
      description: "Scoped fallback test",
      variables: [],
      widgets: [],
      layout: {
        pages: [{ id: "main", title: "Main", externalId: "main", root: { id: "main:root", kind: "container", direction: "columns", children: [] } }],
        overlays: []
      },
      events: [],
      settings: {
        defaultPageId: "main",
        routing: { enabled: true, preservePage: true },
        stateSaving: { enabled: false, preservePage: true },
        theme: "system"
      }
    }),
    createdAt: "2026-05-31T00:00:00.000Z",
    updatedAt: "2026-05-31T00:00:00.000Z",
    savedBy: "test",
    version: 1
  };
}

function publishedRecord(): WorkshopPublishedAppRecord {
  const draft = draftRecord();
  return {
    draftId: draft.draftId,
    appId: draft.appId,
    projectId: draft.projectId,
    resourceId: draft.resourceId,
    resourceType: draft.resourceType,
    projectBinding: draft.projectBinding,
    title: draft.title,
    purpose: draft.purpose,
    payload: draft.payload,
    publishedAt: "2026-05-31T00:00:00.000Z",
    publishedBy: "test",
    draftVersion: draft.version,
    version: 1,
    notes: ""
  };
}

function fakeWorkshopPersistence(
  reads: string[],
  records: Record<string, WorkshopDraftRecord | WorkshopPublishedAppRecord>
): PlatformPersistenceService {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    status(): PlatformPersistenceStatus {
      return { enabled: true, backend: "postgres", state: "ready" };
    },
    ready: async () => undefined,
    ping: unused,
    summary: unused,
    experience: {
      getWorkshopDraft: async (namespace: string, draftId: string, filters = {}) => {
        reads.push(`draft:${draftId}`);
        if (namespace !== NAMESPACE) return null;
        if (filters.projectId && filters.resourceId && !records[`draft:${filters.projectId}:${filters.resourceId}:${draftId}`]) {
          return null;
        }
        const payload = records[`draft:${draftId}`];
        const record = payload && "savedBy" in payload ? payload : null;
        if (!record) return null;
        if (filters.projectId && record.projectId !== filters.projectId) return null;
        if (filters.resourceId && record.resourceId !== filters.resourceId) return null;
        if (filters.resourceType && record.resourceType !== filters.resourceType) return null;
        return record;
      },
      listWorkshopDrafts: async () => [],
      getWorkshopPublishedApp: async (namespace: string, draftId: string, filters = {}) => {
        reads.push(`published:${draftId}`);
        if (namespace !== NAMESPACE) return null;
        if (filters.projectId && filters.resourceId && !records[`published:${filters.projectId}:${filters.resourceId}:${draftId}`]) {
          return null;
        }
        const payload = records[`published:${draftId}`];
        const record = payload && "publishedAt" in payload ? payload : null;
        if (!record) return null;
        if (filters.projectId && record.projectId !== filters.projectId) return null;
        if (filters.resourceId && record.resourceId !== filters.resourceId) return null;
        if (filters.resourceType && record.resourceType !== filters.resourceType) return null;
        return record;
      },
      listWorkshopPublishedApps: async () => [],
      getControlPanelApproval: async () => null,
      listControlPanelApprovalPage: async () => ({ approvals: [] }),
      countControlPanelApprovals: async () => ({ pending: 0, approved: 0, rejected: 0, total: 0 }),
      listMarketplaceInstallations: async () => [],
      listMarketplaceInstallationsPage: async () => ({ installations: [] })
    },
    getRecord: unused,
    listRecords: async () => [],
    upsertRecord: unused,
    getValue: unused,
    setValue: unused,
    appendEvent: unused,
    writeBatch: async (_operations: PlatformPersistenceWriteOperation[]) => undefined
  };
}
