import { beforeEach, describe, expect, it, vi } from "vitest";
const apiMocks = vi.hoisted(() => ({ apiGet: vi.fn(), apiPost: vi.fn() }));
vi.mock("../../../../shared/api", () => ({
  apiFetch: vi.fn(),
  apiGet: apiMocks.apiGet,
  apiPatch: vi.fn(),
  apiPost: apiMocks.apiPost
}));
import {
  aggregateMapObjectLinks,
  loadMapCategoricalPropertyCounts,
  loadMapLinkedObjects,
  loadMapNumericPropertyDomain,
  loadMapTemporalPropertyDomain,
  resolveMapObjectRids
} from "./mapService";
import {
  loadAllMapFilteredObjectRecords,
  loadAllMapObjectRecords,
  loadMapLatestObjectRecords,
  loadMapObjectRecordsByIds,
  loadMapObjectRecord,
  mapProjectScope
} from "./mapObjectRecordService";
import {
  loadMapOverlayResources,
  loadMapResourceFiles,
  loadMapResources,
  loadMapSavedObjectSetPage,
  loadMapSavedObjectSets,
  mapResourceRetryDelayMs
} from "./mapResourceService";
import {
  loadMapLogicFunction,
  loadMapLogicRegistry,
  runMapFunctionStyle,
  runMapLogicFunction
} from "./mapFunctionService";
import { MAP_RUNTIME_QUERY_CONCURRENCY } from "./mapRuntimeQueryScheduler";
import {
  loadMapControlPanelSettings,
  loadMapGeocodingStatus,
  reverseMapLocation,
  searchMapLocations
} from "./mapPlatformService";
import { mapObjectRid } from "../../model/templates/mapSearchAroundFunction";
import { mapFunctionStyleCandidate } from "../../model/functions/mapFunctionStyle";
import type { LogicFunctionDefinition } from "#shared/logic";

describe("mapProjectScope", () => {
  beforeEach(() => {
    apiMocks.apiGet.mockReset();
    apiMocks.apiPost.mockReset();
  });

  it("uses the explicit route project before the shell project context", () => {
    expect(mapProjectScope("?section=map&projectId=route-project", "shell-project")).toEqual({
      projectId: "route-project"
    });
  });

  it("opts validated draft relationship traversal into the project preview endpoint", async () => {
    apiMocks.apiGet.mockResolvedValue({ items: [], total: 0, page: { limit: 100, nextCursor: null } });

    await loadMapLinkedObjects({
      objectTypeId: "HongKongInternationalSchoolPrimary",
      objectId: "school-one",
      linkTypeId: "hong-kong-international-primary-school-master",
      direction: "outgoing",
      includeDrafts: true,
      limit: 100
    }, { projectId: "project-hk" });

    expect(apiMocks.apiGet).toHaveBeenCalledWith(
      "/api/objects/HongKongInternationalSchoolPrimary/school-one/links/hong-kong-international-primary-school-master?direction=outgoing&limit=100&includeDrafts=true&projectId=project-hk",
      { signal: undefined }
    );
  });

  it("inherits the active shell project for a new unsaved map", () => {
    expect(mapProjectScope("?section=map", "shell-project")).toEqual({
      projectId: "shell-project"
    });
  });

  it("loads the authenticated tenant's effective Map policy", async () => {
    apiMocks.apiGet.mockResolvedValue({ settings: {} });
    await loadMapControlPanelSettings();
    expect(apiMocks.apiGet).toHaveBeenCalledWith(
      "/api/control-panel/modules/map/effective",
      { signal: undefined }
    );
  });

  it("routes forward and reverse geocoding through the shared Map API service", async () => {
    apiMocks.apiGet
      .mockResolvedValueOnce({ configured: true, provider: "nominatim-v1" })
      .mockResolvedValueOnce({
        configured: true,
        provider: "nominatim-v1",
        results: []
      })
      .mockResolvedValueOnce({
        configured: true,
        provider: "nominatim-v1",
        result: null
      });

    await loadMapGeocodingStatus();
    await searchMapLocations("Marina Bay", [103.85, 1.29]);
    await reverseMapLocation([103.85, 1.29]);

    expect(apiMocks.apiGet.mock.calls).toEqual([
      ["/api/map/geocoding/status", { signal: undefined }],
      [
        "/api/map/geocoding/search?q=Marina+Bay&proximity=103.85%2C1.29",
        { signal: undefined }
      ],
      [
        "/api/map/geocoding/reverse?longitude=103.85&latitude=1.29",
        { signal: undefined }
      ]
    ]);
  });

  it("stays unscoped when neither source supplies a project", () => {
    expect(mapProjectScope("?section=map")).toEqual({
      projectId: undefined
    });
  });

  it("loads a numeric display domain through system ObjectSet reducers", async () => {
    apiMocks.apiPost
      .mockResolvedValueOnce({
        objectTypeId: "Vessel",
        metric: { operation: "min", propertyId: "speed" },
        value: 4
      })
      .mockResolvedValueOnce({
        objectTypeId: "Vessel",
        metric: { operation: "max", propertyId: "speed" },
        value: 18
      });

    await expect(loadMapNumericPropertyDomain(
      "Vessel",
      "speed",
      { projectId: "project-one" }
    )).resolves.toEqual([4, 18]);
    expect(apiMocks.apiPost).toHaveBeenCalledTimes(2);
    expect(apiMocks.apiPost.mock.calls[0]?.[0]).toBe(
      "/api/objects/aggregate?projectId=project-one"
    );
  });

  it("loads categorical legend counts through exact ObjectSet value buckets", async () => {
    apiMocks.apiPost.mockResolvedValue({
      objectTypeId: "Vessel",
      buckets: [
        { key: "Cargo", objectCount: 12, metricValue: 12 },
        { key: "Tanker", objectCount: 4, metricValue: 4 }
      ]
    });

    await expect(loadMapCategoricalPropertyCounts(
      "Vessel",
      "vesselType",
      { projectId: "project-one" }
    )).resolves.toEqual({ Cargo: 12, Tanker: 4 });
    expect(apiMocks.apiPost).toHaveBeenCalledWith(
      "/api/objects/aggregate?projectId=project-one",
      {
        objectTypeId: "Vessel",
        projectId: "project-one",
        groupBy: {
          kind: "values",
          propertyId: "vesselType",
          selection: "exact"
        },
        metric: { operation: "count" },
        limit: 10_000
      },
      { signal: undefined }
    );
  });

  it("aggregates every linked object count through fixed governed request batches", async () => {
    const objectIds = Array.from({ length: 10_001 }, (_, index) => `vessel-${index}`);
    apiMocks.apiPost
      .mockResolvedValueOnce({
        ok: true,
        kind: "object_link_aggregation",
        generatedAt: "2026-07-28T03:00:00.000Z",
        objectTypeId: "Vessel",
        linkedObjectTypeId: "PortCall",
        linkTypeId: "vessel-port-calls",
        direction: "outgoing",
        sourceObjectCount: 10_000,
        totalLinkedObjects: 3,
        groups: [{ sourceObjectId: "vessel-0", objectCount: 3 }]
      })
      .mockResolvedValueOnce({
        ok: true,
        kind: "object_link_aggregation",
        generatedAt: "2026-07-28T03:00:01.000Z",
        objectTypeId: "Vessel",
        linkedObjectTypeId: "PortCall",
        linkTypeId: "vessel-port-calls",
        direction: "outgoing",
        sourceObjectCount: 1,
        totalLinkedObjects: 2,
        groups: [{ sourceObjectId: "vessel-10000", objectCount: 2 }]
      });

    await expect(aggregateMapObjectLinks({
      objectTypeId: "Vessel",
      objectIds,
      linkedObjectTypeId: "PortCall",
      linkTypeId: "vessel-port-calls",
      direction: "outgoing"
    }, {
      projectId: "project-one"
    })).resolves.toMatchObject({
      generatedAt: "2026-07-28T03:00:01.000Z",
      sourceObjectCount: 10_001,
      totalLinkedObjects: 5,
      groups: [
        { sourceObjectId: "vessel-0", objectCount: 3 },
        { sourceObjectId: "vessel-10000", objectCount: 2 }
      ]
    });
    expect(apiMocks.apiPost).toHaveBeenCalledTimes(2);
    expect(apiMocks.apiPost.mock.calls.map((call) => call[1].objectIds.length))
      .toEqual([10_000, 1]);
  });

  it("bounds link aggregation waves when object selections span many batches", async () => {
    let active = 0;
    let peak = 0;
    apiMocks.apiPost.mockImplementation(async (_path, request: { objectIds: string[] }) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 1));
      active -= 1;
      return {
        ok: true,
        kind: "object_link_aggregation",
        generatedAt: "2026-07-28T03:00:00.000Z",
        objectTypeId: "Vessel",
        linkedObjectTypeId: "PortCall",
        linkTypeId: "vessel-port-calls",
        direction: "outgoing",
        sourceObjectCount: request.objectIds.length,
        totalLinkedObjects: request.objectIds.length,
        groups: []
      };
    });
    const objectIds = Array.from(
      { length: 10_000 * (MAP_RUNTIME_QUERY_CONCURRENCY + 1) + 1 },
      (_, index) => `vessel-${index}`
    );

    const response = await aggregateMapObjectLinks({
      objectTypeId: "Vessel",
      objectIds,
      linkedObjectTypeId: "PortCall",
      linkTypeId: "vessel-port-calls",
      direction: "outgoing"
    }, { projectId: "project-one" });

    expect(peak).toBe(MAP_RUNTIME_QUERY_CONCURRENCY);
    expect(apiMocks.apiPost).toHaveBeenCalledTimes(MAP_RUNTIME_QUERY_CONCURRENCY + 2);
    expect(response.sourceObjectCount).toBe(objectIds.length);
    expect(response.totalLinkedObjects).toBe(objectIds.length);
  });

  it("loads a typed temporal domain through system ObjectSet reducers", async () => {
    apiMocks.apiPost
      .mockResolvedValueOnce({
        objectTypeId: "Observation",
        metric: {
          operation: "min",
          propertyId: "observedAt",
          valueType: "timestamp"
        },
        value: "2026-07-01T00:00:00.000Z"
      })
      .mockResolvedValueOnce({
        objectTypeId: "Observation",
        metric: {
          operation: "max",
          propertyId: "observedAt",
          valueType: "timestamp"
        },
        value: "2026-07-27T00:00:00.000Z"
      });

    await expect(loadMapTemporalPropertyDomain(
      "Observation",
      "observedAt",
      "timestamp",
      { projectId: "project-one" }
    )).resolves.toEqual([
      "2026-07-01T00:00:00.000Z",
      "2026-07-27T00:00:00.000Z"
    ]);
    expect(apiMocks.apiPost.mock.calls[0]?.[1]).toMatchObject({
      metric: {
        operation: "min",
        propertyId: "observedAt",
        valueType: "timestamp"
      }
    });
  });

  it("loads an exact parameter object without relying on the first query page", async () => {
    apiMocks.apiGet.mockResolvedValue({ record: { objectId: "vessel/one" } });
    await loadMapObjectRecord(
      "Vessel Type",
      "vessel/one",
      { projectId: "project one" }
    );
    expect(apiMocks.apiGet).toHaveBeenCalledWith(
      "/api/objects/Vessel%20Type/vessel%2Fone?projectId=project+one",
      { signal: undefined }
    );
  });

  it("loads a complete object type by draining the read-only record cursor", async () => {
    const onProgress = vi.fn();
    apiMocks.apiPost
      .mockResolvedValueOnce({
        items: [{
          objectTypeId: "VesselPositionObservation",
          objectId: "one",
          properties: {}
        }],
        page: { limit: 2000, nextCursor: "cursor-two" }
      })
      .mockResolvedValueOnce({
        items: [{
          objectTypeId: "VesselPositionObservation",
          objectId: "two",
          properties: {}
        }],
        page: { limit: 2000, nextCursor: null }
      });

    await expect(loadAllMapObjectRecords(
      "VesselPositionObservation",
      { projectId: "project one" },
      undefined,
      onProgress
    )).resolves.toEqual([
      expect.objectContaining({ objectId: "one" }),
      expect.objectContaining({ objectId: "two" })
    ]);
    expect(onProgress).toHaveBeenCalledTimes(1);
    expect(onProgress).toHaveBeenCalledWith([
      expect.objectContaining({ objectId: "one" })
    ]);
    expect(apiMocks.apiPost.mock.calls.map(([url, body]) => ({ url, body }))).toEqual([
      {
        url: "/api/objects/query-page?projectId=project+one",
        body: {
          objectTypeId: "VesselPositionObservation",
          limit: 2000,
          projectId: "project one"
        }
      },
      {
        url: "/api/objects/query-page?projectId=project+one",
        body: {
          objectTypeId: "VesselPositionObservation",
          limit: 2000,
          cursor: "cursor-two",
          projectId: "project one"
        }
      }
    ]);
  });

  it("enforces the complete layer budget even when the oversized page is final", async () => {
    apiMocks.apiPost.mockResolvedValueOnce({
      objectTypeId: "VesselPositionObservation",
      items: Array.from({ length: 10_001 }, (_, index) => ({
        objectTypeId: "VesselPositionObservation",
        objectId: `record-${index}`,
        properties: {}
      })),
      page: { limit: 10_001, nextCursor: null }
    });

    await expect(loadAllMapObjectRecords(
      "VesselPositionObservation",
      { projectId: "project one" }
    )).rejects.toThrow("Map object query exceeded the 10000-item safety limit");
  });

  it("rejects oversized identity hydration before sending a request", async () => {
    await expect(loadMapObjectRecordsByIds(
      "VesselPositionObservation",
      Array.from({ length: 10_001 }, (_, index) => `record-${index}`),
      { projectId: "project one" }
    )).rejects.toThrow("Map object hydration is limited to 10,000 objects");

    expect(apiMocks.apiPost).not.toHaveBeenCalled();
  });

  it("opts only explicit draft previews into the project draft object page", async () => {
    apiMocks.apiPost.mockResolvedValue({
      objectTypeId: "HongKongSchool",
      items: [{
        objectTypeId: "HongKongSchool",
        objectId: "school-one",
        properties: {}
      }],
      page: { limit: 2000, nextCursor: null }
    });

    await expect(loadAllMapObjectRecords(
      "HongKongSchool",
      { projectId: "project-hk" },
      undefined,
      undefined,
      true
    )).resolves.toHaveLength(1);
    expect(apiMocks.apiPost).toHaveBeenCalledWith(
      "/api/objects/query-page?projectId=project-hk&includeDrafts=true",
      {
        objectTypeId: "HongKongSchool",
        limit: 2000,
        projectId: "project-hk"
      },
      { signal: undefined }
    );
  });

  it("drains a filtered read-only record query without evaluating records in the browser", async () => {
    apiMocks.apiPost.mockResolvedValueOnce({
      items: [{
        objectTypeId: "VesselPositionObservation",
        objectId: "inside",
        properties: {}
      }],
      page: { limit: 2000, nextCursor: null }
    });
    const filterExpression = {
      kind: "spatial_point",
      longitudePropertyId: "longitude",
      latitudePropertyId: "latitude",
      operator: "within_distance",
      center: [103.8, 1.3],
      distanceMeters: 2_000
    } as const;

    await expect(loadAllMapFilteredObjectRecords(
      "VesselPositionObservation",
      { projectId: "project one" },
      filterExpression
    )).resolves.toEqual([
      expect.objectContaining({ objectId: "inside" })
    ]);
    expect(apiMocks.apiPost).toHaveBeenCalledWith(
      "/api/objects/query-page?projectId=project+one",
      {
        objectTypeId: "VesselPositionObservation",
        limit: 2000,
        projectId: "project one",
        filterExpression
      },
      { signal: undefined }
    );
  });

  it("hydrates rendered tile identities through a governed batched object query", async () => {
    apiMocks.apiPost.mockResolvedValueOnce({
      items: [
        { objectTypeId: "Vessel", objectId: "one", properties: {} },
        { objectTypeId: "Vessel", objectId: "two", properties: {} }
      ],
      page: { limit: 2000, nextCursor: null }
    });
    await expect(loadMapObjectRecordsByIds(
      "Vessel",
      ["one", "two", "one"],
      { projectId: "project one" }
    )).resolves.toEqual([
      expect.objectContaining({ objectId: "one" }),
      expect.objectContaining({ objectId: "two" })
    ]);
    expect(apiMocks.apiPost).toHaveBeenCalledWith(
      "/api/objects/query-page?projectId=project+one",
      {
        objectTypeId: "Vessel",
        limit: 2000,
        projectId: "project one",
        filterExpression: { kind: "object_ids", objectIds: ["one", "two"] }
      },
      { signal: undefined }
    );
  });

  it("refreshes only current Map objects and drains the governed time-series cursor", async () => {
    apiMocks.apiPost
      .mockResolvedValueOnce({
        ok: true,
        kind: "object_query",
        generatedAt: "2026-07-29T00:00:00.000Z",
        objectTypeId: "Vessel",
        total: 2,
        items: [{
          objectTypeId: "Vessel",
          objectId: "vessel-one",
          properties: {}
        }],
        page: { limit: 2000, nextCursor: "cursor-two" },
        timeSeriesProjection: { buckets: 200, truncated: false }
      })
      .mockResolvedValueOnce({
        ok: true,
        kind: "object_query",
        generatedAt: "2026-07-29T00:00:00.000Z",
        objectTypeId: "Vessel",
        total: 2,
        items: [{
          objectTypeId: "Vessel",
          objectId: "vessel-two",
          properties: {}
        }],
        page: { limit: 2000, nextCursor: null },
        timeSeriesProjection: { buckets: 200, truncated: false }
      });

    await expect(loadMapLatestObjectRecords(
      "Vessel",
      ["vessel-one", "vessel-two", "vessel-one"],
      { projectId: "project one" },
      200
    )).resolves.toEqual([
      expect.objectContaining({ objectId: "vessel-one" }),
      expect.objectContaining({ objectId: "vessel-two" })
    ]);
    expect(apiMocks.apiPost.mock.calls.map(([, body]) => body)).toEqual([
      {
        objectTypeId: "Vessel",
        limit: 2000,
        projectId: "project one",
        filterExpression: {
          kind: "object_ids",
          objectIds: ["vessel-one", "vessel-two"]
        },
        timeSeriesBuckets: 200
      },
      {
        objectTypeId: "Vessel",
        limit: 2000,
        cursor: "cursor-two",
        projectId: "project one",
        filterExpression: {
          kind: "object_ids",
          objectIds: ["vessel-one", "vessel-two"]
        },
        timeSeriesBuckets: 200
      }
    ]);
  });

  it("fails closed when a latest-object page omits the requested projection", async () => {
    apiMocks.apiPost.mockResolvedValueOnce({
      ok: true,
      kind: "object_query",
      generatedAt: "2026-07-29T00:00:00.000Z",
      total: 0,
      items: [],
      page: { limit: 2000, nextCursor: null }
    });
    await expect(loadMapLatestObjectRecords(
      "Vessel",
      ["vessel-one"],
      { projectId: "project one" },
      200
    )).rejects.toThrow("Map time-series projection contract is unavailable");
  });

  it("loads and executes the latest published Logic function in project scope", async () => {
    apiMocks.apiGet.mockResolvedValue({ function: { id: "nearby/vessels" } });
    apiMocks.apiPost.mockResolvedValue({ ok: true, run: { status: "completed" } });
    await loadMapLogicRegistry({ projectId: "project one" });
    await loadMapLogicFunction("nearby/vessels", { projectId: "project one" });
    await runMapLogicFunction({
      functionId: "nearby/vessels",
      input: {},
      mode: "read_only"
    }, { projectId: "project one" });
    expect(apiMocks.apiGet.mock.calls.map(([url]) => url)).toEqual([
      "/api/v1/logic/functions?projectId=project+one",
      "/api/v1/logic/functions/nearby%2Fvessels?projectId=project+one"
    ]);
    expect(apiMocks.apiPost).toHaveBeenCalledWith(
      "/api/v1/logic/runs?projectId=project+one",
      { functionId: "nearby/vessels", input: {}, mode: "read_only" },
      { signal: undefined }
    );
  });

  it("runs an eligible Map style Function in exact versioned batches", async () => {
    const candidate = mapFunctionStyleCandidate(mapStyleFunction(), "project one")!;
    const records = Array.from({ length: 2_001 }, (_, index) => ({
      objectTypeId: "Vessel",
      objectId: `vessel-${index}`,
      properties: { speed: index }
    }));
    apiMocks.apiPost.mockImplementation(async (_url: string, request: MapFunctionBindingRequest) => {
      const boundRecords = resolveBoundMapFunctionRecords(request, records);
      return {
      ok: true,
      run: {
        status: "completed",
        outputs: {
          speedByVessel: Object.fromEntries(
            boundRecords.map((record) => [record.objectId, record.properties.speed])
          )
        }
      }
      };
    });

    const result = await runMapFunctionStyle(
      candidate,
      records,
      { projectId: "project one" }
    );

    expect(result["vessel-0"]).toBe(0);
    expect(result["vessel-2000"]).toBe(2_000);
    expect(apiMocks.apiPost).toHaveBeenCalledTimes(2);
    expect(apiMocks.apiPost.mock.calls.map(([, body]) => ({
      functionId: body.functionId,
      version: body.version,
      mode: body.mode,
       size: body.inputBindings.vessels.filterExpression.objectIds.length
    }))).toEqual([
      {
        functionId: "recommended-speed",
        version: "1.0.0",
        mode: "read_only",
        size: 2_000
      },
      {
        functionId: "recommended-speed",
        version: "1.0.0",
        mode: "read_only",
        size: 1
      }
    ]);
  });

  it("coalesces concurrent Map Function executions with identical governed inputs", async () => {
    const candidate = mapFunctionStyleCandidate(mapStyleFunction(), "project one")!;
    const records = [
      {
        objectTypeId: "Vessel",
        objectId: "vessel-one",
        properties: { speed: 12 }
      },
      {
        objectTypeId: "Vessel",
        objectId: "vessel-two",
        properties: { speed: 14 }
      }
    ];
    let release: (() => void) | undefined;
    apiMocks.apiPost.mockImplementation(async (_url: string, request: MapFunctionBindingRequest) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      const boundRecords = resolveBoundMapFunctionRecords(request, records);
      return {
        ok: true,
        run: {
          status: "completed",
          outputs: {
            speedByVessel: Object.fromEntries(
              boundRecords.map((record) => [record.objectId, record.properties.speed])
            )
          }
        }
      };
    });

    const first = runMapFunctionStyle(candidate, records, { projectId: "project one" });
    const second = runMapFunctionStyle(candidate, records, { projectId: "project one" });
    await vi.waitFor(() => expect(apiMocks.apiPost).toHaveBeenCalledOnce());
    release?.();

    await expect(Promise.all([first, second])).resolves.toEqual([
      { "vessel-one": 12, "vessel-two": 14 },
      { "vessel-one": 12, "vessel-two": 14 }
    ]);
    expect(apiMocks.apiPost).toHaveBeenCalledOnce();
  });

  it("keeps a shared Map Function execution alive when only one consumer aborts", async () => {
    const candidate = mapFunctionStyleCandidate(mapStyleFunction(), "project one")!;
    const records = [{
      objectTypeId: "Vessel",
      objectId: "vessel-one",
      properties: { speed: 12 }
    }];
    let release: (() => void) | undefined;
    let sharedSignal: AbortSignal | undefined;
    apiMocks.apiPost.mockImplementation(async (
      _url: string,
      request: MapFunctionBindingRequest,
      options: { signal?: AbortSignal }
    ) => {
      sharedSignal = options.signal;
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      const [boundRecord] = resolveBoundMapFunctionRecords(request, records);
      if (!boundRecord) {
        throw new Error("Expected the governed Object input binding to resolve one record.");
      }
      return {
        ok: true,
        run: {
          status: "completed",
          outputs: {
            speedByVessel: {
              [boundRecord.objectId]: boundRecord.properties.speed
            }
          }
        }
      };
    });
    const firstController = new AbortController();
    const secondController = new AbortController();
    const first = runMapFunctionStyle(
      candidate,
      records,
      { projectId: "project one" },
      firstController.signal
    );
    const second = runMapFunctionStyle(
      candidate,
      records,
      { projectId: "project one" },
      secondController.signal
    );
    await vi.waitFor(() => expect(apiMocks.apiPost).toHaveBeenCalledOnce());

    const firstRejected = expect(first).rejects.toMatchObject({ name: "AbortError" });
    firstController.abort();
    await firstRejected;
    expect(sharedSignal?.aborted).toBe(false);
    release?.();

    await expect(second).resolves.toEqual({ "vessel-one": 12 });
    expect(apiMocks.apiPost).toHaveBeenCalledOnce();
  });

  it("runs at most three Map Function style batches concurrently", async () => {
    const candidate = mapFunctionStyleCandidate(mapStyleFunction(), "project one")!;
    const records = Array.from({ length: 6_001 }, (_, index) => ({
      objectTypeId: "Vessel",
      objectId: `vessel-${index}`,
      properties: { speed: index }
    }));
    const releases: Array<() => void> = [];
    let active = 0;
    let maxActive = 0;
    apiMocks.apiPost.mockImplementation(async (_url: string, request: MapFunctionBindingRequest) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise<void>((resolve) => releases.push(resolve));
      active -= 1;
      const boundRecords = resolveBoundMapFunctionRecords(request, records);
      return {
        ok: true,
        run: {
          status: "completed",
          outputs: {
            speedByVessel: Object.fromEntries(
              boundRecords.map((record) => [record.objectId, record.properties.speed])
            )
          }
        }
      };
    });

    const resultPromise = runMapFunctionStyle(
      candidate,
      records,
      { projectId: "project one" }
    );
    await vi.waitFor(() => expect(active).toBe(3));
    releases.splice(0).forEach((release) => release());
    await vi.waitFor(() => expect(apiMocks.apiPost).toHaveBeenCalledTimes(4));
    releases.splice(0).forEach((release) => release());
    const result = await resultPromise;

    expect(maxActive).toBe(3);
    expect(result["vessel-6000"]).toBe(6_000);
  });

  it("fails closed when a Map Function omits or invents an object identity", async () => {
    const candidate = mapFunctionStyleCandidate(mapStyleFunction(), "project one")!;
    apiMocks.apiPost.mockResolvedValue({
      ok: true,
      run: {
        status: "completed",
        outputs: { speedByVessel: { invented: 12 } }
      }
    });
    await expect(runMapFunctionStyle(candidate, [{
      objectTypeId: "Vessel",
      objectId: "vessel-one",
      properties: { speed: 12 }
    }], { projectId: "project one" })).rejects.toThrow(
      "output identities do not exactly match"
    );
  });

  it("resolves canonical and opaque object RIDs through exact scoped reads", async () => {
    const vesselRid = mapObjectRid("Vessel", "vessel/one");
    apiMocks.apiGet.mockImplementation(async (url: string) => {
      if (url.includes("/api/objects/Vessel/vessel%2Fone")) {
        return { record: { objectTypeId: "Vessel", objectId: "vessel/one" } };
      }
      if (url.includes("/api/objects/Port/opaque-port-rid")) {
        return { record: { objectTypeId: "Port", objectId: "opaque-port-rid" } };
      }
      throw new Error("not found");
    });
    await expect(resolveMapObjectRids(
      [vesselRid, "opaque-port-rid"],
      ["Vessel", "Port"],
      { projectId: "project-one" }
    )).resolves.toEqual(expect.arrayContaining([
      { rid: vesselRid, objectTypeId: "Vessel", objectId: "vessel/one" },
      { rid: "opaque-port-rid", objectTypeId: "Port", objectId: "opaque-port-rid" }
    ]));
  });

  it("drains the governed Map Layer resource cursor without widening resource type", async () => {
    apiMocks.apiGet
      .mockResolvedValueOnce({
        items: [{
          resourceId: "one",
          projectId: "project one",
          resourceType: "runtime-map-layer",
          status: "active"
        }, {
          resourceId: "wrong-project",
          projectId: "project two",
          resourceType: "runtime-map-layer",
          status: "active"
        }],
        page: { limit: 100, nextCursor: "cursor-two" }
      })
      .mockResolvedValueOnce({
        items: [{
          resourceId: "two",
          projectId: "project one",
          resourceType: "runtime-map-layer",
          status: "active"
        }, {
          resourceId: "draft",
          projectId: "project one",
          resourceType: "runtime-map-layer",
          status: "draft"
        }],
        page: { limit: 100, nextCursor: null }
      });
    const resources = await loadMapOverlayResources("project one");
    expect(resources.map((resource) => resource.resourceId)).toEqual(["one", "two"]);
    expect(apiMocks.apiGet.mock.calls.map(([url]) => String(url))).toEqual([
      "/api/projects/project%20one/resources?limit=100&resourceType=runtime-map-layer",
      "/api/projects/project%20one/resources?limit=100&resourceType=runtime-map-layer&cursor=cursor-two"
    ]);
  });

  it("loads active saved Maps with the most recently updated first", async () => {
    apiMocks.apiGet.mockResolvedValue({
      items: [
        {
          resourceId: "older",
          resourceType: "runtime-map",
          status: "active",
          name: "Older map",
          updatedAt: "2026-07-24T00:00:00.000Z"
        },
        {
          resourceId: "deleted",
          resourceType: "runtime-map",
          status: "deleted",
          name: "Deleted map",
          updatedAt: "2026-07-26T00:00:00.000Z"
        },
        {
          resourceId: "newer",
          resourceType: "runtime-map",
          status: "active",
          name: "Newer map",
          updatedAt: "2026-07-25T00:00:00.000Z"
        }
      ],
      page: { limit: 100, nextCursor: null }
    });

    const resources = await loadMapResources("project one");

    expect(resources.map((resource) => resource.resourceId)).toEqual(["newer", "older"]);
    expect(apiMocks.apiGet).toHaveBeenCalledWith(
      "/api/projects/project%20one/resources?limit=100&resourceType=runtime-map"
    );
  });

  it("drains project resource file pages with an advancing cursor", async () => {
    apiMocks.apiGet
      .mockResolvedValueOnce({
    ok: true,
    kind: "platform_project_resource_files",
    generatedAt: "",
    total: 2,
    items: [{ fileId: "one" }],
    page: { limit: 500, nextCursor: "next" }
})
      .mockResolvedValueOnce({
    ok: true,
    kind: "platform_project_resource_files",
    generatedAt: "",
    total: 2,
    items: [{ fileId: "two" }],
    page: { limit: 500, nextCursor: null }
});
    const response = await loadMapResourceFiles("project one", "dataset one");
    expect(response.items.map((file) => file.fileId)).toEqual(["one", "two"]);
    expect(apiMocks.apiGet.mock.calls.map(([url]) => String(url))).toEqual([
      "/api/projects/project%20one/resources/dataset%20one/files?limit=200",
      "/api/projects/project%20one/resources/dataset%20one/files?limit=200&cursor=next"
    ]);
  });

  it("uses explicit project scope for Saved ObjectSet catalog and pages", async () => {
    apiMocks.apiGet.mockResolvedValue({ objectSets: [] });
    await loadMapSavedObjectSets("project one");
    await loadMapSavedObjectSetPage("project one", "set/one", "cursor one");
    expect(apiMocks.apiGet.mock.calls.map(([url]) => String(url))).toEqual([
      "/api/object-sets/saved?projectId=project+one&scope=project&limit=100",
      "/api/object-sets/saved/set%2Fone?projectId=project+one&scope=project&objectIdsLimit=100&objectIdsCursor=cursor+one"
    ]);
  });
});

describe("saved Map resource recovery", () => {
  it("honors bounded Retry-After values for transient failures", () => {
    expect(mapResourceRetryDelayMs({ status: 429, retryAfterMs: 2_500 }, 0)).toBe(2_500);
    expect(mapResourceRetryDelayMs({ status: 503, retryAfterMs: 60_000 }, 1)).toBe(5_000);
  });

  it("does not retry permanent failures or exceed the retry budget", () => {
    expect(mapResourceRetryDelayMs({ status: 404 }, 0)).toBeNull();
    expect(mapResourceRetryDelayMs({ status: 429 }, 3)).toBeNull();
  });
});

type MapFunctionBindingRequest = {
  input: Record<string, unknown>;
  inputBindings: {
    vessels: {
      kind: "object_query";
      objectTypeId: string;
      filterExpression: {
        kind: "object_ids";
        objectIds: string[];
      };
      limit: number;
    };
  };
};

function resolveBoundMapFunctionRecords<T extends { objectId: string }>(
  request: MapFunctionBindingRequest,
  records: readonly T[]
): T[] {
  const recordsById = new Map(records.map((record) => [record.objectId, record]));
  return request.inputBindings.vessels.filterExpression.objectIds.flatMap((objectId) => {
    const record = recordsById.get(objectId);
    return record ? [record] : [];
  });
}

function mapStyleFunction(): LogicFunctionDefinition {
  return {
    id: "recommended-speed",
    title: "Recommended speed",
    description: "Deterministic vessel speed calculation",
    version: "1.0.0",
    status: "stable",
    inputs: [{
      id: "vessels",
      label: "Vessels",
      type: "object_set",
      required: true,
      objectTypeId: "Vessel"
    }],
    outputs: [{
      id: "speedByVessel",
      label: "Speed by vessel",
      type: "object",
      required: true
    }],
    blocks: [{
      id: "calculate",
      kind: "create_variable",
      label: "Calculate",
      outputKey: "speedByVessel",
      batchCalculation: {
        sourceRef: "vessels",
        identityPath: "objectId",
        calculationSource: "clamp(item.properties.speed, 2, 30)"
      }
    }],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: ["Vessel"], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "block"
    },
    evalSuiteIds: [],
    tags: [],
    projectBinding: { projectId: "project one", resourceId: "resource-one" },
    updatedAt: "2026-07-27T00:00:00.000Z"
  };
}
