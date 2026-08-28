import { describe, expect, it } from "vitest";
import {
  MACHINERY_CONFORMANCE_LOG_OBJECT_LIMIT,
  MACHINERY_DEFINITION_FILE_NAME,
  type MachineryDefinitionEnvelope,
} from "#shared/machinery";
import { createSingaporePortCallMachineryDefinition } from "#shared/machinery-maritime";
import type { PlatformObjectAggregationRequest } from "#shared/objects";
import type {
  PlatformObjectSavedSetMembershipAggregationRequest,
  PlatformObjectSavedSetMembershipQueryRequest,
  PlatformObjectService,
} from "../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import {
  analyzeMachineryRuntime,
  exploreMachineryRuntime,
  mineMachineryRuntime,
  MachineryRuntimePreflightError,
  preflightMachineryRuntime,
  queryMachineryRuntimeProcessOutput,
} from "./machinery_runtime_preflight.js";

describe("Machinery runtime preflight", () => {
  it("mines saved Process and Process Log Objects through server aggregations without root inputs", async () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const requests: PlatformObjectAggregationRequest[] = [];
    const objects = objectService(definition, 10);
    objects.aggregate = async (request) => {
      requests.push(request);
      if (request.objectTypeId === "PortCall") {
        return aggregationResponse(request, 3, [
          { key: "planned", objectCount: 1, metricValue: 1 },
          { key: "berthed", objectCount: 2, metricValue: 2 },
        ]);
      }
      if (request.groupBy?.propertyId === "newState") {
        return aggregationResponse(request, 4, [
          { key: "planned", objectCount: 2, metricValue: 2 },
          { key: "berthed", objectCount: 2, metricValue: 2 },
        ]);
      }
      if (request.groupBy?.propertyId === "oldState") {
        return aggregationResponse(request, 3, [{
          key: "planned",
          objectCount: 2,
          metricValue: 2,
          segments: [{ key: "approaching", objectCount: 2, metricValue: 2 }],
        }]);
      }
      return aggregationResponse(request, 0, []);
    };

    const result = await mineMachineryRuntime({
      projects: projectService(definition),
      objects,
    }, runtimeContext(), { mining: definition.mining });

    expect(requests.every((request) => request.scope === "project")).toBe(true);
    expect(result.kind).toBe("machinery_runtime_mining");
    expect(result.states).toEqual(expect.arrayContaining([
      expect.objectContaining({ processObjectId: "port-call-object", value: "planned", count: 2 }),
      expect.objectContaining({ processObjectId: "port-call-object", value: "berthed", count: 2 }),
    ]));
    expect(result.transitions).toEqual(expect.arrayContaining([
      expect.objectContaining({
        processObjectId: "port-call-object",
        fromState: "planned",
        toState: "approaching",
        count: 2,
        status: "defined",
      }),
    ]));
  });

  it("validates the governed root ObjectSet and keeps conformance at the exact official limit", async () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const rootProcessObjectId = definition.containers.find(
      (container) => !container.parentContainerId,
    )!.processObjectId;
    const result = await preflightMachineryRuntime({
      projects: projectService(definition),
      objects: objectService(definition, MACHINERY_CONFORMANCE_LOG_OBJECT_LIMIT),
    }, runtimeContext(), {
      rootInputs: [{ processObjectId: rootProcessObjectId, objectSetId: "port-calls" }],
    });

    expect(result.conformance).toMatchObject({
      enabled: true,
      reason: "available",
      logObjectLimit: MACHINERY_CONFORMANCE_LOG_OBJECT_LIMIT,
      logObjectCount: MACHINERY_CONFORMANCE_LOG_OBJECT_LIMIT,
    });
    expect(result.rootInputs).toEqual([expect.objectContaining({
      processObjectId: rootProcessObjectId,
      objectSetId: "port-calls",
      objectCount: 72,
      membershipVersion: "membership-17",
    })]);
  });

  it("automatically disables conformance when a log Object type exceeds one million", async () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const rootProcessObjectId = definition.containers.find(
      (container) => !container.parentContainerId,
    )!.processObjectId;
    const result = await preflightMachineryRuntime({
      projects: projectService(definition),
      objects: objectService(definition, MACHINERY_CONFORMANCE_LOG_OBJECT_LIMIT + 1),
    }, runtimeContext(), {
      rootInputs: [{ processObjectId: rootProcessObjectId, objectSetId: "port-calls" }],
    });

    expect(result.conformance).toEqual({
      enabled: false,
      reason: "log_object_limit_exceeded",
      logObjectLimit: MACHINERY_CONFORMANCE_LOG_OBJECT_LIMIT,
      logObjectCount: MACHINERY_CONFORMANCE_LOG_OBJECT_LIMIT + 1,
      bindingCounts: [{
        bindingId: definition.logBindings[0]!.id,
        logObjectTypeId: definition.logBindings[0]!.logObjectTypeId,
        objectCount: MACHINERY_CONFORMANCE_LOG_OBJECT_LIMIT + 1,
      }],
    });
  });

  it("counts the combined scoped log input and derives child process membership through links", async () => {
    const definition = createSingaporePortCallMachineryDefinition();
    definition.logBindings.push({
      id: "readiness-process-log",
      processObjectId: "readiness-decision-object",
      logObjectTypeId: "DecisionProcessLog",
      fields: {
        logId: "logId",
        processId: "decisionId",
        oldState: "oldState",
        newState: "newState",
        timestamp: "occurredAt",
      },
    });
    const rootProcessObjectId = definition.containers.find(
      (container) => !container.parentContainerId,
    )!.processObjectId;
    const requests: PlatformObjectSavedSetMembershipAggregationRequest[] = [];
    const result = await preflightMachineryRuntime({
      projects: projectService(definition),
      objects: objectService(
        definition,
        Math.floor(MACHINERY_CONFORMANCE_LOG_OBJECT_LIMIT / 2) + 1,
        requests,
      ),
    }, runtimeContext(), {
      rootInputs: [{ processObjectId: rootProcessObjectId, objectSetId: "port-calls" }],
    });

    expect(result.conformance.enabled).toBe(false);
    expect(result.conformance.logObjectCount).toBe(1_000_002);
    expect(requests).toHaveLength(2);
    expect(requests[0]).toMatchObject({
      targetIdentity: { kind: "property", propertyId: "portCallId" },
      membership: {
        kind: "scope",
        scope: {
          sourceObjectSetId: "port-calls",
          sourceObjectTypeId: "PortCall",
          traversal: [],
        },
      },
    });
    expect(requests[1]).toMatchObject({
      targetIdentity: { kind: "property", propertyId: "decisionId" },
      membership: {
        kind: "scope",
        scope: {
          sourceObjectSetId: "port-calls",
          sourceObjectTypeId: "PortCall",
          traversal: [{
            sourceObjectTypeId: "PortCall",
            targetObjectTypeId: "DecisionCase",
            linkTypeId: "decision-portcall",
            direction: "incoming",
          }],
        },
      },
    });
  });

  it("fails closed when a root ObjectSet has the wrong Object type", async () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const rootProcessObjectId = definition.containers.find(
      (container) => !container.parentContainerId,
    )!.processObjectId;
    const objects = objectService(definition, 10);
    objects.getSavedObjectSet = async () => ({
      ok: true,
      kind: "saved_object_set",
      generatedAt: "2026-08-13T00:00:00.000Z",
      objectSet: {
        objectSetId: "wrong",
        sourceObjectSetId: "wrong",
        name: "Wrong",
        projectId: "project-singapore",
        query: { objectTypeId: "Vessel" },
        objectTypeId: "Vessel",
        total: 1,
        objectIds: ["vessel-1"],
        membershipVersion: "membership-wrong",
        savedAt: "2026-08-13T00:00:00.000Z",
        updatedAt: "2026-08-13T00:00:00.000Z",
      },
      records: [],
    });

    await expect(preflightMachineryRuntime({
      projects: projectService(definition),
      objects,
    }, runtimeContext(), {
      rootInputs: [{ processObjectId: rootProcessObjectId, objectSetId: "wrong" }],
    })).rejects.toMatchObject({
      status: 409,
    });
  });

  it("returns compact server-side node and edge metrics with official duration semantics", async () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const rootProcessObjectId = definition.containers.find(
      (container) => !container.parentContainerId,
    )!.processObjectId;
    const objects = objectService(definition, 100);
    const aggregateRequests: PlatformObjectSavedSetMembershipAggregationRequest[] = [];
    objects.aggregateBySavedObjectSetMembership = async (request) => {
      aggregateRequests.push(request);
      const aggregation = request.aggregation;
      const groupProperty = aggregation.groupBy?.propertyId;
      const segmentProperty = aggregation.segmentBy?.propertyId;
      if (!aggregation.groupBy) {
        return aggregationResponse(aggregation, 100, []);
      }
      if (request.targetIdentity.kind === "object_id") {
        return aggregationResponse(aggregation, 3, [{
          key: "berthed",
          objectCount: 3,
          metricValue: 3,
        }]);
      }
      if (groupProperty === "newState" && aggregation.metric.operation === "cardinality") {
        return aggregationResponse(aggregation, 5, [{
          key: "berthed",
          objectCount: 5,
          metricValue: 4,
        }]);
      }
      if (groupProperty === "newState" && aggregation.metric.valueType === "timestamp") {
        return aggregationResponse(aggregation, 3, [{
          key: "berthed",
          objectCount: 3,
          metricValue: "2026-08-12T22:00:00.000Z",
        }]);
      }
      if (groupProperty === "actionTypeRid") {
        return aggregationResponse(aggregation, 5, [{
          key: "sg.maritime.port_call.assign-berth",
          objectCount: 5,
          metricValue: aggregation.metric.operation === "median" ? 6_600_000 : 5,
        }]);
      }
      if (groupProperty === "oldState" && !segmentProperty) {
        return aggregationResponse(aggregation, 5, [{
          key: "at_anchor",
          objectCount: 5,
          metricValue: 7_200_000,
        }]);
      }
      return aggregationResponse(aggregation, 5, [{
        key: "at_anchor",
        objectCount: 5,
        metricValue: null,
        segments: [{
          key: "berthed",
          objectCount: 5,
          metricValue: aggregation.metric.operation === "median" ? 6_600_000 : 5,
        }],
      }]);
    };

    const result = await analyzeMachineryRuntime({
      projects: projectService(definition),
      objects,
    }, runtimeContext(), {
      rootInputs: [{ processObjectId: rootProcessObjectId, objectSetId: "port-calls" }],
    });

    expect(result.stateMetrics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        processObjectId: "port-call-object",
        state: "berthed",
        currentCount: 3,
        historicalCount: 4,
        currentDurationMillis: 7_200_000,
      }),
      expect.objectContaining({
        processObjectId: "port-call-object",
        state: "at_anchor",
        historicalDurationMillis: 7_200_000,
      }),
    ]));
    expect(result.transitionMetrics).toContainEqual({
      processObjectId: "port-call-object",
      oldState: "at_anchor",
      newState: "berthed",
      count: 5,
      medianDurationMillis: 6_600_000,
    });
    expect(result.actionMetrics).toContainEqual({
      processObjectId: "port-call-object",
      actionTypeRid: "sg.maritime.port_call.assign-berth",
      count: 5,
      medianDurationMillis: 6_600_000,
    });
    expect(aggregateRequests.some((request) =>
      Boolean(request.aggregation.groupBy)
      && request.membership.kind === "difference"
      && request.membership.subtract.kind === "union"
    )).toBe(true);
  });

  it("returns a governed median cycle duration for completed root processes", async () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const rootProcessObjectId = definition.containers.find(
      (container) => !container.parentContainerId,
    )!.processObjectId;
    const requests: PlatformObjectSavedSetMembershipAggregationRequest[] = [];
    const objects = objectService(definition, 10, requests);
    objects.aggregateBySavedObjectSetMembership = async (request) => {
      requests.push(request);
      const aggregation = request.aggregation;
      if (
        aggregation.groupBy?.propertyId === "portCallId"
        && aggregation.metric.operation === "min"
        && aggregation.metric.valueType === "timestamp"
      ) {
        return aggregationResponse(aggregation, 2, [
          { key: "SG-PC-001", objectCount: 2, metricValue: "2026-08-12T00:00:00.000Z" },
          { key: "SG-PC-002", objectCount: 2, metricValue: "2026-08-12T01:00:00.000Z" },
        ]);
      }
      if (
        aggregation.groupBy?.propertyId === "portCallId"
        && aggregation.metric.operation === "max"
        && aggregation.metric.valueType === "timestamp"
      ) {
        return aggregationResponse(aggregation, 2, [
          { key: "SG-PC-001", objectCount: 2, metricValue: "2026-08-12T00:00:15.000Z" },
          { key: "SG-PC-002", objectCount: 2, metricValue: "2026-08-12T01:00:30.000Z" },
        ]);
      }
      if (
        aggregation.groupBy?.propertyId === "portCallId"
        && aggregation.metric.operation === "count"
        && aggregation.filterExpression
      ) {
        return aggregationResponse(aggregation, 2, [
          { key: "SG-PC-001", objectCount: 1, metricValue: 1 },
          { key: "SG-PC-002", objectCount: 1, metricValue: 1 },
        ]);
      }
      return aggregationResponse(aggregation, 10, []);
    };

    const result = await analyzeMachineryRuntime({
      projects: projectService(definition),
      objects,
    }, runtimeContext(), {
      rootInputs: [{ processObjectId: rootProcessObjectId, objectSetId: "port-calls" }],
    });

    expect(result.medianCycleMillis).toBe(22_500);
    expect(requests.some((request) =>
      !request.aggregation.groupBy
      && request.aggregation.metric.operation === "cardinality"
      && request.aggregation.metric.propertyId === "portCallId",
    )).toBe(true);
    const completedFilter = requests.find((request) =>
      request.aggregation.groupBy?.propertyId === "portCallId"
      && request.aggregation.metric.operation === "count"
      && request.aggregation.filterExpression,
    )?.aggregation.filterExpression;
    expect(completedFilter).toMatchObject({
      kind: "group",
      operator: "and",
    });
  });

  it("fails closed when cycle-duration process grouping exceeds the bounded bucket limit", async () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const rootProcessObjectId = definition.containers.find(
      (container) => !container.parentContainerId,
    )!.processObjectId;
    const objects = objectService(definition, 10);
    objects.aggregateBySavedObjectSetMembership = async (request) => {
      const aggregation = request.aggregation;
      if (!aggregation.groupBy && aggregation.metric.operation === "cardinality") {
        return aggregationResponse(aggregation, 10_001, []);
      }
      return aggregationResponse(aggregation, 10, []);
    };

    const result = await analyzeMachineryRuntime({
      projects: projectService(definition),
      objects,
    }, runtimeContext(), {
      rootInputs: [{ processObjectId: rootProcessObjectId, objectSetId: "port-calls" }],
    });

    expect(result.medianCycleMillis).toBeNull();
  });

  it("returns focused latest paths and state-duration distribution from server aggregations", async () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const rootProcessObjectId = definition.containers.find(
      (container) => !container.parentContainerId,
    )!.processObjectId;
    const selectedState = definition.states.find((state) => state.value === "at_anchor")!;
    const objects = objectService(definition, 100);
    const requests: PlatformObjectSavedSetMembershipAggregationRequest[] = [];
    objects.aggregateBySavedObjectSetMembership = async (request) => {
      requests.push(request);
      const aggregation = request.aggregation;
      if (
        !aggregation.groupBy
        && request.membership.kind === "scope"
        && request.membership.scope.retention
      ) {
        return aggregationResponse(aggregation, 2, []);
      }
      if (aggregation.groupBy?.kind === "values" && aggregation.groupBy.propertyId === "path") {
        return aggregationResponse(aggregation, 4, [{
          key: JSON.stringify(["planned", "at_anchor"]),
          objectCount: 4,
          metricValue: 4,
        }]);
      }
      if (!aggregation.groupBy && aggregation.metric.operation === "max") {
        return {
          ...aggregationResponse(aggregation, 4, []),
          value: 7_200_000,
        };
      }
      if (aggregation.groupBy?.kind === "ranges") {
        const range = aggregation.groupBy.ranges[0]!;
        return aggregationResponse(aggregation, 4, [{
          // PostgreSQL JSONB returns range keys as objects and may reorder
          // their properties relative to the request.
          key: { max: range.max, min: range.min, label: range.label },
          objectCount: 2,
          metricValue: 2,
        }]);
      }
      return aggregationResponse(aggregation, 100, []);
    };

    const result = await exploreMachineryRuntime({
      projects: projectService(definition),
      objects,
    }, runtimeContext(), {
      rootInputs: [{ processObjectId: rootProcessObjectId, objectSetId: "port-calls" }],
      focusedProcessObjectId: rootProcessObjectId,
      graphSelection: { kind: "state", id: selectedState.id },
      conformanceFiltering: false,
      durationBucketCount: 6,
    });

    expect(result.paths).toEqual([{
      id: "planned\u0000at_anchor",
      states: ["planned", "at_anchor"],
      count: 4,
      percentage: 1,
    }]);
    expect(result.capabilities).toEqual({
      paths: { available: true },
      duration: { available: true },
    });
    expect(result.graphSelectionCount).toBe(2);
    expect(result.duration).toHaveLength(6);
    expect(result.duration[0]).toMatchObject({ minMillis: 0, count: 2 });
    const pathRequest = requests.find((request) =>
      request.aggregation.groupBy?.kind === "values"
      && request.aggregation.groupBy.propertyId === "path"
    );
    expect(pathRequest?.aggregation.filterExpression).toEqual({
      kind: "property",
      propertyId: "isLatest",
      operator: "equals",
      value: true,
    });
    const maximumRequest = requests.find((request) => request.aggregation.metric.operation === "max");
    expect(maximumRequest?.aggregation.filterExpression).toEqual({
      kind: "property",
      propertyId: "oldState",
      operator: "equals",
      value: "at_anchor",
    });
    expect(maximumRequest?.membership).toMatchObject({ kind: "scope" });
  });

  it("returns an empty exploration for an unpopulated subprocess without a log binding", async () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const rootProcessObjectId = definition.containers.find(
      (container) => !container.parentContainerId,
    )!.processObjectId;
    const objects = objectService(definition, 100);
    const requests: PlatformObjectSavedSetMembershipAggregationRequest[] = [];
    objects.aggregateBySavedObjectSetMembership = async (request) => {
      requests.push(request);
      const total = request.aggregation.objectTypeId === "DecisionCase" ? 0 : 100;
      return aggregationResponse(request.aggregation, total, []);
    };

    const result = await exploreMachineryRuntime({
      projects: projectService(definition),
      objects,
    }, runtimeContext(), {
      rootInputs: [{ processObjectId: rootProcessObjectId, objectSetId: "port-calls" }],
      focusedProcessObjectId: "readiness-decision-object",
    });

    expect(result).toMatchObject({
      focusedProcessObjectId: "readiness-decision-object",
      processCount: 0,
      conformingCount: 0,
      deviatingCount: 0,
      capabilities: {
        paths: { available: false, reason: "no_log_binding" },
        duration: { available: false, reason: "no_log_binding" },
      },
      paths: [],
      duration: [],
    });
    expect(requests.some((request) => request.aggregation.groupBy?.kind === "values")).toBe(false);
    expect(requests.some((request) => request.aggregation.groupBy?.kind === "ranges")).toBe(false);
  });

  it("keeps graph exploration available when a populated subprocess has no optional log fields", async () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const rootProcessObjectId = definition.containers.find(
      (container) => !container.parentContainerId,
    )!.processObjectId;
    const objects = objectService(definition, 100);
    objects.aggregateBySavedObjectSetMembership = async (request) => {
      const total = request.aggregation.objectTypeId === "DecisionCase" ? 1 : 100;
      return aggregationResponse(request.aggregation, total, []);
    };

    const result = await exploreMachineryRuntime({
      projects: projectService(definition),
      objects,
    }, runtimeContext(), {
      rootInputs: [{ processObjectId: rootProcessObjectId, objectSetId: "port-calls" }],
      focusedProcessObjectId: "readiness-decision-object",
    });

    expect(result).toMatchObject({
      focusedProcessObjectId: "readiness-decision-object",
      processCount: 1,
      conformingCount: 1,
      deviatingCount: 0,
      capabilities: {
        paths: { available: false, reason: "no_log_binding" },
        duration: { available: false, reason: "no_log_binding" },
      },
      paths: [],
      duration: [],
    });
  });

  it("degrades only the affected panels when optional root log fields are absent", async () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const rootBinding = definition.logBindings[0]!;
    const { path: _path, latest: _latest, durationMillis: _duration, ...requiredFields } = rootBinding.fields;
    definition.logBindings[0] = { ...rootBinding, fields: requiredFields };
    const rootProcessObjectId = definition.containers.find(
      (container) => !container.parentContainerId,
    )!.processObjectId;
    const result = await exploreMachineryRuntime({
      projects: projectService(definition),
      objects: objectService(definition, 100),
    }, runtimeContext(), {
      rootInputs: [{ processObjectId: rootProcessObjectId, objectSetId: "port-calls" }],
      focusedProcessObjectId: rootProcessObjectId,
    });

    expect(result.processCount).toBe(100);
    expect(result.capabilities).toEqual({
      paths: { available: false, reason: "missing_path" },
      duration: { available: false, reason: "missing_duration" },
    });
    expect(result.paths).toEqual([]);
    expect(result.duration).toEqual([]);
  });

  it("returns the one exact paged ObjectSet output for a child process", async () => {
    const definition = createSingaporePortCallMachineryDefinition();
    definition.analysis.includeDeviationsInOutput = true;
    const rootProcessObjectId = definition.containers.find(
      (container) => !container.parentContainerId,
    )!.processObjectId;
    const requests: PlatformObjectSavedSetMembershipQueryRequest[] = [];
    const objects = objectService(definition, 10);
    objects.queryBySavedObjectSetMembership = async (request) => {
      requests.push(request);
      return {
        ok: true,
        kind: "object_query",
        generatedAt: "2026-08-13T00:00:00.000Z",
        objectTypeId: request.query.objectTypeId,
        queryMode: "search",
        total: 41,
        totalMode: "exact",
        page: { limit: Math.max(1, [{
          objectTypeId: "DecisionCase",
          objectId: "decision-1",
          properties: {},
        }].length), nextCursor: "next-page" },

        items: [{
          objectTypeId: "DecisionCase",
          objectId: "decision-1",
          properties: {},
        }],
      };
    };

    const result = await queryMachineryRuntimeProcessOutput({
      projects: projectService(definition),
      objects,
    }, runtimeContext(), {
      rootInputs: [{ processObjectId: rootProcessObjectId, objectSetId: "port-calls" }],
      processObjectId: "readiness-decision-object",
      limit: 1,
    });

    expect(result).toMatchObject({
      kind: "machinery_runtime_process_output",
      processObjectId: "readiness-decision-object",
      outputPortId: "process:readiness-decision-object",
      objectTypeId: "DecisionCase",
      total: 41,
      totalMode: "exact",
      page: { limit: 1, nextCursor: "next-page" },
    });
    expect(result.query).toMatchObject({
      nodeSelection: "current",
      edgeSelection: "ever",
    });
    expect(requests).toEqual([expect.objectContaining({
      targetIdentity: { kind: "object_id" },
      membership: {
        kind: "scope",
        scope: {
          sourceObjectSetId: "port-calls",
          sourceObjectTypeId: "PortCall",
          traversal: [{
            sourceObjectTypeId: "PortCall",
            targetObjectTypeId: "DecisionCase",
            linkTypeId: "decision-portcall",
            direction: "incoming",
          }],
        },
      },
      query: expect.objectContaining({
        objectTypeId: "DecisionCase",
        projectId: "project-singapore",
        limit: 1,
      }),
    })]);

    const selectedState = definition.states.find((state) => state.value === "at_anchor")!;
    await queryMachineryRuntimeProcessOutput({
      projects: projectService(definition),
      objects,
    }, runtimeContext(), {
      rootInputs: [{ processObjectId: rootProcessObjectId, objectSetId: "port-calls" }],
      processObjectId: "readiness-decision-object",
      nodeSelection: "ever",
      graphSelection: { kind: "state", id: selectedState.id },
    });
    expect(requests[1]?.membership).toEqual({
      kind: "scope",
      scope: {
        sourceObjectSetId: "port-calls",
        sourceObjectTypeId: "PortCall",
        retention: {
          kind: "process_log",
          afterTraversal: 0,
          processObjectTypeId: "PortCall",
          logObjectTypeId: "PortCallProcessLog",
          fields: {
            processId: "portCallId",
            oldState: "oldState",
            newState: "newState",
            timestamp: "occurredAt",
            actionTypeRid: "actionTypeRid",
          },
          occurrence: "ever",
          states: ["at_anchor"],
        },
        traversal: [{
          sourceObjectTypeId: "PortCall",
          targetObjectTypeId: "DecisionCase",
          linkTypeId: "decision-portcall",
          direction: "incoming",
        }],
      },
    });

    await queryMachineryRuntimeProcessOutput({
      projects: projectService(definition),
      objects,
    }, runtimeContext(), {
      rootInputs: [{ processObjectId: rootProcessObjectId, objectSetId: "port-calls" }],
      processObjectId: "readiness-decision-object",
      focusedProcessObjectId: "port-call-object",
      graphSelection: { kind: "state", id: selectedState.id },
      selectedPaths: [["planned", "at_anchor"]],
      selectedDurationRanges: [{ minInclusive: 3_600_000, maxExclusive: 7_200_000 }],
    });
    expect(requests[2]?.membership).toMatchObject({
      kind: "scope",
      scope: {
        retention: {
          kind: "process_path",
          paths: [["planned", "at_anchor"]],
        },
      },
    });

    await queryMachineryRuntimeProcessOutput({
      projects: projectService(definition),
      objects,
    }, runtimeContext(), {
      rootInputs: [{ processObjectId: rootProcessObjectId, objectSetId: "port-calls" }],
      processObjectId: "readiness-decision-object",
      focusedProcessObjectId: "port-call-object",
      graphSelection: { kind: "state", id: selectedState.id },
      selectedDurationRanges: [{ minInclusive: 3_600_000, maxExclusive: 7_200_000 }],
    });
    expect(requests[3]?.membership).toMatchObject({
      kind: "intersection",
      operands: [
        { kind: "scope", scope: { retention: { kind: "current_property" } } },
        {
          kind: "scope",
          scope: {
            retention: {
              kind: "process_duration",
              oldStates: ["at_anchor"],
              ranges: [{ minInclusive: 3_600_000, maxExclusive: 7_200_000 }],
            },
          },
        },
      ],
    });

    const selectedTransition = definition.transitions.find(
      (transition) => transition.id === "record-anchor",
    )!;
    await queryMachineryRuntimeProcessOutput({
      projects: projectService(definition),
      objects,
    }, runtimeContext(), {
      rootInputs: [{ processObjectId: rootProcessObjectId, objectSetId: "port-calls" }],
      processObjectId: rootProcessObjectId,
      edgeSelection: "last",
      graphSelection: { kind: "transition", id: selectedTransition.id },
      conformanceFiltering: false,
      includeDeviationsInOutput: true,
    });
    expect(requests[4]?.membership).toMatchObject({
      kind: "scope",
      scope: {
        retention: {
          kind: "process_log",
          occurrence: "last",
          transitions: [{ oldState: "approaching", newState: "at_anchor" }],
        },
      },
    });
  });

  it("does not emit Action RID filters for an Automation transition", async () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const automation = definition.transitions.find(
      (transition) => transition.kind === "automation",
    )!;
    definition.transitions = definition.transitions.map((transition) =>
      transition.id === automation.id
        ? { ...transition, actionTypeRid: "stale.automation-rid" }
        : transition,
    );
    const rootProcessObjectId = definition.containers.find(
      (container) => !container.parentContainerId,
    )!.processObjectId;
    const requests: PlatformObjectSavedSetMembershipQueryRequest[] = [];
    const objects = objectService(definition, 10);
    objects.queryBySavedObjectSetMembership = async (request) => {
      requests.push(request);
      return {
        ok: true,
        kind: "object_query",
        generatedAt: "2026-08-13T00:00:00.000Z",
        objectTypeId: request.query.objectTypeId,
        queryMode: "search",
        total: 0,
        totalMode: "exact",
        page: { limit: Math.max(1, [].length), nextCursor: null },
        items: [],
      };
    };

    await expect(queryMachineryRuntimeProcessOutput({
      projects: projectService(definition),
      objects,
    }, runtimeContext(), {
      rootInputs: [{ processObjectId: rootProcessObjectId, objectSetId: "port-calls" }],
      processObjectId: rootProcessObjectId,
      graphSelection: { kind: "transition", id: automation.id },
      conformanceFiltering: false,
      includeDeviationsInOutput: true,
    })).rejects.toMatchObject({
      name: "MachineryRuntimePreflightError",
      status: 409,
    } satisfies Partial<MachineryRuntimePreflightError>);

    expect(requests).toHaveLength(0);
  });

  it("subtracts deviations across process levels and disables that filter above the official log limit", async () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const rootProcessObjectId = definition.containers.find(
      (container) => !container.parentContainerId,
    )!.processObjectId;
    const requests: PlatformObjectSavedSetMembershipQueryRequest[] = [];
    const objects = objectService(definition, 10);
    objects.queryBySavedObjectSetMembership = async (request) => {
      requests.push(request);
      return {
        ok: true,
        kind: "object_query",
        generatedAt: "2026-08-13T00:00:00.000Z",
        objectTypeId: request.query.objectTypeId,
        queryMode: "search",
        total: 1,
        totalMode: "exact",
        page: { limit: Math.max(1, [].length), nextCursor: null },
        items: [],
      };
    };
    const result = await queryMachineryRuntimeProcessOutput({
      projects: projectService(definition),
      objects,
    }, runtimeContext(), {
      rootInputs: [{ processObjectId: rootProcessObjectId, objectSetId: "port-calls" }],
      processObjectId: "readiness-decision-object",
    });

    expect(result.query).toMatchObject({
      conformanceFiltering: true,
      includeDeviationsInOutput: false,
    });
    expect(requests[0]?.membership).toMatchObject({
      kind: "difference",
      base: { kind: "scope" },
      subtract: {
        kind: "union",
        operands: expect.arrayContaining([
          expect.objectContaining({
            kind: "scope",
            scope: expect.objectContaining({
              retention: expect.objectContaining({ kind: "current_property_not_in" }),
            }),
          }),
          expect.objectContaining({
            kind: "scope",
            scope: expect.objectContaining({
              retention: expect.objectContaining({ kind: "process_conformance" }),
            }),
          }),
        ]),
      },
    });

    const overLimitRequests: PlatformObjectSavedSetMembershipQueryRequest[] = [];
    const overLimitObjects = objectService(
      definition,
      MACHINERY_CONFORMANCE_LOG_OBJECT_LIMIT + 1,
    );
    overLimitObjects.queryBySavedObjectSetMembership = async (request) => {
      overLimitRequests.push(request);
      return {
        ok: true,
        kind: "object_query",
        generatedAt: "2026-08-13T00:00:00.000Z",
        objectTypeId: request.query.objectTypeId,
        queryMode: "search",
        total: 1,
        totalMode: "exact",
        page: { limit: Math.max(1, [].length), nextCursor: null },
        items: [],
      };
    };
    await queryMachineryRuntimeProcessOutput({
      projects: projectService(definition),
      objects: overLimitObjects,
    }, runtimeContext(), {
      rootInputs: [{ processObjectId: rootProcessObjectId, objectSetId: "port-calls" }],
      processObjectId: "readiness-decision-object",
    });
    expect(overLimitRequests[0]?.membership).toMatchObject({ kind: "scope" });
  });
});

function aggregationResponse(
  request: PlatformObjectAggregationRequest,
  totalObjects: number,
  buckets: Array<{
    key: unknown;
    objectCount: number;
    metricValue: number | string | null;
    segments?: Array<{ key: unknown; objectCount: number; metricValue: number | string | null }>;
  }>,
) {
  return {
    ok: true as const,
    kind: "object_aggregation" as const,
    generatedAt: "2026-08-13T00:00:00.000Z",
    objectTypeId: request.objectTypeId,
    ...(request.groupBy ? { groupBy: request.groupBy } : {}),
    ...(request.segmentBy ? { segmentBy: request.segmentBy } : {}),
    metric: request.metric,
    totalObjects,
    ...(!request.groupBy ? { value: totalObjects } : {}),
    buckets,
  };
}

function runtimeContext() {
  return {
    projectId: "project-singapore",
    machineryResourceId: "machinery-singapore",
    projectAccess: { actor: "user-admin" },
    objectAccess: {
      mode: "read" as const,
      principal: { id: "user-admin", roles: [], groups: [], permissions: [] },
      projectId: "project-singapore",
      scope: "project" as const,
    },
  };
}

function projectService(
  definition: ReturnType<typeof createSingaporePortCallMachineryDefinition>,
): PlatformProjectService {
  const envelope: MachineryDefinitionEnvelope = {
    kind: "machinery_process_definition",
    savedAt: "2026-08-13T00:00:00.000Z",
    definition,
  };
  return {
    listResourceFiles: async () => ({
    ok: true,
    kind: "platform_project_resource_files",
    generatedAt: "2026-08-13T00:00:00.000Z",
    total: 1,
    items: [{
            projectId: "project-singapore",
            resourceId: "machinery-singapore",
            fileId: "definition-file",
            fileName: MACHINERY_DEFINITION_FILE_NAME,
            mimeType: "application/json",
            sizeBytes: 1,
            sha256: "sha256",
            createdAt: "2026-08-13T00:00:00.000Z",
            createdBy: "user-admin",
        }],
    page: { limit: 500, nextCursor: null }
}),
    readResourceFile: async () => ({
      file: {
        projectId: "project-singapore",
        resourceId: "machinery-singapore",
        fileId: "definition-file",
        fileName: MACHINERY_DEFINITION_FILE_NAME,
        sizeBytes: 1,
        sha256: "sha256",
        createdAt: "2026-08-13T00:00:00.000Z",
        createdBy: "user-admin",
      },
      content: Buffer.from(JSON.stringify(envelope)),
    }),
  } as unknown as PlatformProjectService;
}

function objectService(
  definition: ReturnType<typeof createSingaporePortCallMachineryDefinition>,
  logObjectCount: number,
  requests: PlatformObjectSavedSetMembershipAggregationRequest[] = [],
): PlatformObjectService {
  const rootProcessObjectId = definition.containers.find(
    (container) => !container.parentContainerId,
  )!.processObjectId;
  const objectTypeId = definition.processObjects.find(
    (processObject) => processObject.id === rootProcessObjectId,
  )!.objectTypeId;
  return {
    getSavedObjectSet: async () => ({
      ok: true,
      kind: "saved_object_set",
      generatedAt: "2026-08-13T00:00:00.000Z",
      objectSet: {
        objectSetId: "port-calls",
        sourceObjectSetId: "port-calls",
        name: "Port calls",
        projectId: "project-singapore",
        query: { objectTypeId },
        objectTypeId,
        total: 72,
        objectIds: ["port-call-1"],
        membershipVersion: "membership-17",
        savedAt: "2026-08-13T00:00:00.000Z",
        updatedAt: "2026-08-13T00:00:00.000Z",
      },
      records: [],
    }),
    aggregateBySavedObjectSetMembership: async (
      membershipRequest: PlatformObjectSavedSetMembershipAggregationRequest,
    ) => {
      requests.push(membershipRequest);
      const request: PlatformObjectAggregationRequest = membershipRequest.aggregation;
      return {
      ok: true,
      kind: "object_aggregation",
      generatedAt: "2026-08-13T00:00:00.000Z",
      objectTypeId: request.objectTypeId,
      metric: request.metric,
      totalObjects: logObjectCount,
      value: logObjectCount,
      buckets: [],
      };
    },
  } as unknown as PlatformObjectService;
}
