import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import {
  appendOntologyCleanupAction,
  DEFAULT_ONTOLOGY_CLEANUP_SETTINGS,
  ONTOLOGY_CLEANUP_ACTION_MAX_OBJECT_TYPES,
  ontologyCleanupResponse,
  ontologyObjectUsage,
  readOntologyDiscoverPreferences,
  recordOntologyUsage,
  rememberOntologyDiscoverObject,
  saveOntologyCleanupSettings,
  saveOntologyDiscoverPreferences,
  snoozeOntologyCleanupCandidates
} from "./ontology_manager_experience.js";

const tenant = { organizationId: "org-one", spaceId: "space-one" };
const base = { namespace: "foundry", tenant, projectId: "project-one" };

describe("ontology manager experience", () => {
  it("persists actor-scoped cleanup settings and evaluates unused from audited usage", async () => {
    const persistence = experiencePersistence([
      "2026-06-01T08:00:00.000Z",
      "2026-07-28T08:00:00.000Z"
    ]);
    const now = new Date("2026-07-28T08:00:00.000Z");
    await recordOntologyUsage({
      persistence,
      ...base,
      objectTypeId: "Unused",
      operation: "read",
      userId: "alice"
    });
    await recordOntologyUsage({
      persistence,
      ...base,
      objectTypeId: "Asset",
      operation: "read",
      userId: "alice"
    });
    const response = await ontologyCleanupResponse({
      persistence,
      ...base,
      userId: "alice",
      registry: registry(),
      healthIssues: [],
      now
    });
    const asset = response.candidates.find((candidate) => candidate.objectTypeId === "Asset");
    const unused = response.candidates.find((candidate) => candidate.objectTypeId === "Unused");
    const assetUsage = await ontologyObjectUsage({ persistence, ...base, objectTypeId: "Asset", now });
    assert.equal(response.usageCoverage.complete, true);
    assert.equal(response.usageCoverage.startedAt, "2026-06-01T08:00:00.000Z");
    assert.equal(asset, undefined);
    assert.equal(assetUsage.reads, 1);
    assert.equal(assetUsage.interactions, 1);
    assert.equal(assetUsage.coverage.complete, true);
    assert.deepEqual(assetUsage.daily, [{
      date: "2026-07-28",
      reads: 1,
      writes: 0,
      interactions: 1,
      activeUsers: 1
    }]);
    assert.equal(unused?.flags.some((flag) => flag.id === "unused"), true);

    const custom = {
      ...DEFAULT_ONTOLOGY_CLEANUP_SETTINGS,
      mode: "custom" as const,
      flags: DEFAULT_ONTOLOGY_CLEANUP_SETTINGS.flags.map((flag) =>
        flag.id === "missing_description" ? { ...flag, enabled: true } : flag
      )
    };
    await saveOntologyCleanupSettings({ persistence, ...base, userId: "alice", settings: custom, now });
    const alice = await ontologyCleanupResponse({
      persistence, ...base, userId: "alice", registry: registry(), healthIssues: [], now
    });
    const bob = await ontologyCleanupResponse({
      persistence, ...base, userId: "bob", registry: registry(), healthIssues: [], now
    });
    assert.equal(alice.settings.mode, "custom");
    assert.equal(bob.settings.mode, "optimized");
  });

  it("normalizes invalid cleanup thresholds and patterns at the persistence boundary", async () => {
    const persistence = experiencePersistence();
    const invalid = {
      ...DEFAULT_ONTOLOGY_CLEANUP_SETTINGS,
      mode: "custom" as const,
      flags: DEFAULT_ONTOLOGY_CLEANUP_SETTINGS.flags.map((flag) => {
        if (flag.id === "stale_datasource") return { ...flag, days: Number.NaN };
        if (flag.id === "name_regex") return { ...flag, enabled: true, pattern: "[" };
        return flag;
      })
    };
    const saved = await saveOntologyCleanupSettings({
      persistence,
      ...base,
      userId: "alice",
      settings: invalid
    });

    assert.equal(
      saved.settings.flags.find((flag) => flag.id === "stale_datasource")?.days,
      90
    );
    assert.equal(
      saved.settings.flags.find((flag) => flag.id === "name_regex")?.pattern,
      "\\[test|deprecated\\]"
    );
  });

  it("fails closed when audited usage does not cover the full cleanup window", async () => {
    const persistence = experiencePersistence();
    const now = new Date("2026-07-28T08:00:00.000Z");
    const currentRegistry = registry();
    currentRegistry.objectTypes[1]!.developmentStatus = "deprecated";
    currentRegistry.objectTypes[1]!.deprecation = {
      reason: "Superseded",
      deadline: "2026-07-01T00:00:00.000Z"
    };
    const response = await ontologyCleanupResponse({
      persistence,
      ...base,
      userId: "alice",
      registry: currentRegistry,
      healthIssues: [],
      now
    });
    const candidate = response.candidates.find((item) => item.objectTypeId === "Unused");
    assert.equal(response.usageCoverage.complete, false);
    assert.equal(response.usageCoverage.eventCount, 0);
    assert.equal(candidate?.flags.some((flag) => flag.id === "unused"), false);
    assert.equal(candidate?.flags.some((flag) => flag.id === "past_deprecation"), true);
  });

  it("requires an elapsed deprecation deadline before adding the cleanup flag", async () => {
    const persistence = experiencePersistence();
    const now = new Date("2026-07-28T08:00:00.000Z");
    const currentRegistry = registry();
    currentRegistry.objectTypes[1]!.developmentStatus = "deprecated";

    let response = await ontologyCleanupResponse({
      persistence, ...base, userId: "alice", registry: currentRegistry, healthIssues: [], now
    });
    assert.equal(response.candidates.some((item) => item.objectTypeId === "Unused"), false);

    currentRegistry.objectTypes[1]!.deprecation = {
      reason: "Migration remains in progress",
      deadline: "2026-08-31T00:00:00.000Z"
    };
    response = await ontologyCleanupResponse({
      persistence, ...base, userId: "alice", registry: currentRegistry, healthIssues: [], now
    });
    assert.equal(response.candidates.some((item) => item.objectTypeId === "Unused"), false);
  });

  it("maps stale source-mapping evidence to its target object type", async () => {
    const persistence = experiencePersistence();
    const now = new Date("2026-07-28T08:00:00.000Z");
    const currentRegistry = registry();
    currentRegistry.objectTypes[0]!.dataSources = ["source:asset"];
    currentRegistry.dataSources = [{
      id: "source:asset",
      label: "Asset source",
      kind: "dataset",
      status: "ready",
      description: "Governed asset source",
      evidence: []
    }];
    currentRegistry.sourceMappings = [{
      id: "mapping:asset-source",
      projectId: base.projectId,
      label: "Asset source mapping",
      description: "Maps the governed source to Asset",
      sourceId: "source:asset",
      artifactId: "artifact:asset",
      entityId: "entity:asset",
      dataSourceId: "source:asset",
      fieldFingerprint: "asset-v1",
      status: "active",
      targetObjectTypeId: "Asset",
      fields: [],
      evidence: []
    }];

    const response = await ontologyCleanupResponse({
      persistence,
      ...base,
      userId: "alice",
      registry: currentRegistry,
      healthIssues: [{
        code: "source_stale",
        detail: "Source mapping has not been observed within its freshness window.",
        resourceId: "mapping:asset-source",
        resourceKind: "source_mapping",
        severity: "warning",
        blocksPublication: false,
        evidence: ["last observed before the configured freshness threshold"]
      }],
      now
    });

    const asset = response.candidates.find((candidate) => candidate.objectTypeId === "Asset");
    assert.equal(response.usageCoverage.complete, false);
    assert.equal(asset?.flags.some((flag) => flag.id === "stale_datasource"), true);
    assert.equal(asset?.flags.some((flag) => flag.id === "unused"), false);
  });

  it("fails closed when the governed usage scan reaches its bounded history limit", async () => {
    const basePersistence = experiencePersistence();
    let usagePage = 0;
    const persistence = {
      ...basePersistence,
      listEvents: async (query) => {
        if (!query.eventTypes?.includes("ontology.object.used")) return [];
        usagePage += 1;
        return Array.from({ length: 500 }, (_, index) => ({
          namespace: query.namespace,
          area: query.area,
          organizationId: query.organizationId,
          spaceId: query.spaceId,
          eventType: "ontology.object.used",
          recordId: "Asset",
          eventId: `${usagePage}-${index}`,
          createdAt: "2026-07-28T08:00:00.000Z",
          payload: {
            projectId: base.projectId,
            objectTypeId: "Asset",
            operation: "read",
            userId: "alice"
          }
        }));
      }
    } as PlatformPersistenceService;
    const response = await ontologyCleanupResponse({
      persistence,
      ...base,
      userId: "alice",
      registry: registry(),
      healthIssues: [],
      now: new Date("2026-07-28T08:00:00.000Z")
    });

    assert.equal(response.usageCoverage.truncated, true);
    assert.equal(response.usageCoverage.complete, false);
    assert.equal(response.usageCoverage.eventCount, 10_000);
    assert.equal(response.candidates.some((candidate) =>
      candidate.flags.some((flag) => flag.id === "unused")
    ), false);
  });

  it("snoozes candidates without deleting them and aggregates audited reads and writes as interactions", async () => {
    const persistence = experiencePersistence();
    const now = new Date("2026-07-28T08:00:00.000Z");
    await snoozeOntologyCleanupCandidates({
      persistence,
      ...base,
      userId: "alice",
      objectTypeIds: ["Unused"],
      until: "2026-08-27T08:00:00.000Z",
      now
    });
    const cleanup = await ontologyCleanupResponse({
      persistence, ...base, userId: "alice", registry: registry(), healthIssues: [], now
    });
    assert.equal(cleanup.candidates.some((candidate) => candidate.objectTypeId === "Unused"), false);

    await recordOntologyUsage({
      persistence,
      ...base,
      objectTypeId: "Asset",
      operation: "read",
      userId: "alice",
      applicationId: "workshop-app"
    });
    await recordOntologyUsage({
      persistence,
      ...base,
      objectTypeId: "Asset",
      operation: "write",
      userId: "alice",
      applicationId: "workshop-app"
    });
    const usage = await ontologyObjectUsage({
      persistence,
      ...base,
      objectTypeId: "Asset",
      now
    });
    assert.equal(usage.reads, 1);
    assert.equal(usage.writes, 1);
    assert.equal(usage.interactions, 2);
    assert.equal(usage.activeUsers, 1);
    assert.equal(usage.daily[0]?.interactions, 2);
    assert.equal(usage.daily[0]?.activeUsers, 1);
    assert.equal(usage.applications[0]?.id, "workshop-app");
    assert.equal(usage.applications[0]?.interactions, 2);
  });

  it("commits cleanup action events as one bounded batch", async () => {
    const batches: unknown[][] = [];
    const persistence = {
      writeBatch: async (operations: unknown[]) => {
        batches.push(operations);
      }
    } as unknown as PlatformPersistenceService;

    await appendOntologyCleanupAction({
      persistence,
      ...base,
      userId: "alice",
      objectTypeIds: ["Asset", "Vehicle", "Asset"],
      action: "deprecated",
      now: new Date("2026-07-28T08:00:00.000Z")
    });

    assert.equal(batches.length, 1);
    assert.deepEqual(batches[0]?.map((operation) => (
      operation as { event: { recordId: string } }
    ).event.recordId), ["Asset", "Vehicle"]);
  });

  it("rejects oversized cleanup action batches before persistence", async () => {
    let writes = 0;
    const persistence = {
      writeBatch: async () => {
        writes += 1;
      }
    } as unknown as PlatformPersistenceService;

    await assert.rejects(
      appendOntologyCleanupAction({
        persistence,
        ...base,
        userId: "alice",
        objectTypeIds: Array.from(
          { length: ONTOLOGY_CLEANUP_ACTION_MAX_OBJECT_TYPES + 1 },
          (_, index) => `ObjectType-${index}`
        ),
        action: "deleted"
      }),
      /supports at most 100 object types/
    );
    assert.equal(writes, 0);
  });

  it("persists favorites and keeps a bounded recent-object ordering", async () => {
    const persistence = experiencePersistence();
    await saveOntologyDiscoverPreferences({
      persistence,
      ...base,
      userId: "alice",
      favoriteObjectTypeIds: ["Asset"],
      favoriteGroupIds: ["operations"],
      sections: ["favorites", "recent"]
    });
    await rememberOntologyDiscoverObject({
      persistence,
      ...base,
      userId: "alice",
      objectTypeId: "Unused"
    });
    await rememberOntologyDiscoverObject({
      persistence,
      ...base,
      userId: "alice",
      objectTypeId: "Asset"
    });
    const preferences = await readOntologyDiscoverPreferences({
      persistence,
      ...base,
      userId: "alice"
    });
    assert.deepEqual(preferences.favoriteObjectTypeIds, ["Asset"]);
    assert.deepEqual(preferences.recentObjectTypeIds, ["Asset", "Unused"]);
  });
});

function registry(): OntologyRegistryResponse {
  const objectType = (id: string, description: string) => ({
    id,
    label: id,
    description,
    category: "entity" as const,
    primaryKey: "id",
    displayField: "id",
    dataSources: [],
    properties: [],
    tools: []
  });
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-07-28T08:00:00.000Z",
    version: "test",
    summary: {
      nodeTypes: 2,
      linkTypes: 0,
      dataSources: 0,
      queryPatterns: 0,
      implementedLinks: 0,
      sampleNodes: 0
    },
    objectTypes: [objectType("Asset", "Asset"), objectType("Unused", "")],
    links: [],
    dataSources: [],
    queryPatterns: [],
    sourceMappings: [],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      configurable: true,
      graphDatabase: false,
      versionedDefinitions: true,
      approvalRequiredForChanges: true,
      notes: []
    },
    gaps: [],
    nextActions: []
  };
}

function experiencePersistence(createdAtSequence: string[] = []): PlatformPersistenceService {
  const records = new Map<string, { payload: unknown; createdAt: string; updatedAt: string }>();
  const events: Array<{
    eventId: string;
    eventType: string;
    recordId?: string;
    payload: Record<string, unknown>;
    createdAt: string;
    namespace: string;
    area: string;
    organizationId?: string;
    spaceId?: string;
  }> = [];
  const key = (value: { namespace: string; area: string; recordType: string; recordId: string; organizationId?: string; spaceId?: string }) =>
    [value.namespace, value.area, value.organizationId ?? "", value.spaceId ?? "", value.recordType, value.recordId].join("|");
  return {
    ontologyManager: {
      getState: async (input) => records.get(key({
        namespace: input.namespace,
        area: "ontology-manager",
        recordType: input.recordType,
        recordId: input.recordId,
        organizationId: input.organizationId,
        spaceId: input.spaceId
      }))?.payload as never ?? null,
      upsertState: async (input) => {
        records.set(key({
          namespace: input.namespace,
          area: "ontology-manager",
          recordType: input.recordType,
          recordId: input.recordId,
          organizationId: input.organizationId,
          spaceId: input.spaceId
        }), {
          payload: structuredClone(input.payload),
          createdAt: input.updatedAt,
          updatedAt: input.updatedAt
        });
      }
    },
    getRecord: async (input) => {
      const value = records.get(key(input));
      return value ? { ...input, ...value } as never : null;
    },
    upsertRecord: async (input) => {
      records.set(key(input), {
        payload: structuredClone(input.payload),
        createdAt: input.createdAt,
        updatedAt: input.updatedAt
      });
    },
    appendEvent: async (event) => {
      events.push({
        ...event,
        eventId: String(events.length + 1),
        createdAt: createdAtSequence[events.length] ?? "2026-07-28T08:00:00.000Z"
      });
    },
    listEvents: async (query) => events.filter((event) =>
      event.namespace === query.namespace
      && event.area === query.area
      && (!query.eventTypes?.length || query.eventTypes.includes(event.eventType))
      && (!query.recordId || query.recordId === event.recordId)
      && (!query.createdAtFrom || event.createdAt >= query.createdAtFrom)
      && (!query.createdAtTo || event.createdAt <= query.createdAtTo)
      && (query.payloadTextFilters ?? []).every((filter) => {
        let value: unknown = event.payload;
        for (const part of filter.path) value = value && typeof value === "object" ? (value as Record<string, unknown>)[part] : undefined;
        return value === filter.equals;
      })
    ),
    status: () => ({ enabled: true, backend: "memory", state: "ready" }),
    ready: async () => undefined,
    ping: async () => ({ ok: true, status: "ready" }) as never,
    summary: async () => ({}) as never,
    getValue: async () => null,
    setValue: async () => undefined,
    listRecords: async () => [],
    writeBatch: async () => undefined
  } as PlatformPersistenceService;
}
