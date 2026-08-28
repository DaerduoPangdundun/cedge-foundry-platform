import { describe, expect, it } from "vitest";
import type { PlatformObjectRecord } from "#shared/objects";
import { createStaticObjectService } from "./platform_object_service.js";

const ACCESS = {
  organizationId: "org-membership-test",
  spaceId: "space-membership-test",
  principal: { id: "membership-test-user", groups: [], roles: [], source: "verified_session" as const }
};

describe("Saved ObjectSet membership aggregation", () => {
  it("uses exact authorized membership and follows incoming process links", async () => {
    const service = createStaticObjectService(records());
    await service.saveObjectSet!({
      objectSetId: "port-calls",
      name: "Port calls",
      securityPolicyId: "public",
      query: { objectTypeId: "PortCall" },
    }, ACCESS);

    const result = await service.aggregateBySavedObjectSetMembership!({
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
      targetIdentity: { kind: "property", propertyId: "decisionId" },
      aggregation: {
        objectTypeId: "DecisionProcessLog",
        metric: { operation: "count" },
      },
    }, ACCESS);

    expect(result.totalObjects).toBe(1);
    expect(result.value).toBe(1);
  });

  it("queries an exact paged process ObjectSet through the same governed membership", async () => {
    const service = createStaticObjectService(records());
    await service.saveObjectSet!({
      objectSetId: "port-calls",
      name: "Port calls",
      securityPolicyId: "public",
      query: { objectTypeId: "PortCall" },
    }, ACCESS);

    const first = await service.queryBySavedObjectSetMembership!({
      membership: {
        kind: "scope",
        scope: {
          sourceObjectSetId: "port-calls",
          sourceObjectTypeId: "PortCall",
          traversal: [],
        },
      },
      targetIdentity: { kind: "object_id" },
      query: { objectTypeId: "PortCall", limit: 1 },
    }, ACCESS);

    expect(first.total).toBe(2);
    expect(first.items).toHaveLength(1);
    expect(first.page.nextCursor !== null).toBe(true);
    expect(first.page.nextCursor).toBeTruthy();

    const second = await service.queryBySavedObjectSetMembership!({
      membership: {
        kind: "scope",
        scope: {
          sourceObjectSetId: "port-calls",
          sourceObjectTypeId: "PortCall",
          traversal: [],
        },
      },
      targetIdentity: { kind: "object_id" },
      query: { objectTypeId: "PortCall", limit: 1, cursor: first.page.nextCursor ?? undefined },
    }, ACCESS);
    expect(second.total).toBe(2);
    expect(second.items).toHaveLength(1);
    expect(second.page.nextCursor !== null).toBe(false);
    expect(second.items[0]?.objectId).not.toBe(first.items[0]?.objectId);
  });

  it("evaluates current and historical membership as server set intersection", async () => {
    const service = createStaticObjectService(records());
    await service.saveObjectSet!({
      objectSetId: "port-calls",
      name: "Port calls",
      securityPolicyId: "public",
      query: { objectTypeId: "PortCall" },
    }, ACCESS);
    const scope = {
      sourceObjectSetId: "port-calls",
      sourceObjectTypeId: "PortCall",
      traversal: [],
    } as const;
    const result = await service.queryBySavedObjectSetMembership!({
      membership: {
        kind: "intersection",
        operands: [
          {
            kind: "scope",
            scope: {
              ...scope,
              retention: {
                kind: "current_property",
                afterTraversal: 0,
                objectTypeId: "PortCall",
                propertyId: "status",
                values: ["at_anchor"],
              },
            },
          },
          {
            kind: "scope",
            scope: {
              ...scope,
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
                },
                occurrence: "ever",
                transitions: [{ oldState: "planned", newState: "at_anchor" }],
              },
            },
          },
        ],
      },
      targetIdentity: { kind: "object_id" },
      query: { objectTypeId: "PortCall" },
    }, ACCESS);

    expect(result.total).toBe(1);
    expect(result.items.map((record) => record.objectId)).toEqual(["port-call-2"]);
  });

  it("subtracts any process deviation from the exact Saved ObjectSet membership", async () => {
    const service = createStaticObjectService(records());
    await service.saveObjectSet!({
      objectSetId: "port-calls",
      name: "Port calls",
      securityPolicyId: "public",
      query: { objectTypeId: "PortCall" },
    }, ACCESS);
    const scope = {
      sourceObjectSetId: "port-calls",
      sourceObjectTypeId: "PortCall",
      traversal: [],
    } as const;
    const result = await service.queryBySavedObjectSetMembership!({
      membership: {
        kind: "difference",
        base: { kind: "scope", scope },
        subtract: {
          kind: "union",
          operands: [
            {
              kind: "scope",
              scope: {
                ...scope,
                retention: {
                  kind: "current_property_not_in",
                  afterTraversal: 0,
                  objectTypeId: "PortCall",
                  propertyId: "status",
                  values: ["berthed", "at_anchor"],
                },
              },
            },
            {
              kind: "scope",
              scope: {
                ...scope,
                retention: {
                  kind: "process_conformance",
                  afterTraversal: 0,
                  processObjectTypeId: "PortCall",
                  logObjectTypeId: "PortCallProcessLog",
                  fields: {
                    processId: "portCallId",
                    oldState: "oldState",
                    newState: "newState",
                  },
                  result: "deviating",
                  allowedStates: ["at_anchor", "berthed"],
                  allowedTransitions: [{ oldState: "planned", newState: "at_anchor" }],
                },
              },
            },
          ],
        },
      },
      targetIdentity: { kind: "object_id" },
      query: { objectTypeId: "PortCall" },
    }, ACCESS);

    expect(result.items.map((record) => record.objectId)).toEqual(["port-call-2"]);
  });
});

function records(): PlatformObjectRecord[] {
  return [
    object("PortCall", "port-call-1", { status: "berthed" }),
    object("PortCall", "port-call-2", { status: "at_anchor" }),
    object("DecisionCase", "decision-1", {}, {
      "decision-portcall": ["port-call-1"],
    }),
    object("DecisionCase", "decision-outside", {}, {
      "decision-portcall": ["port-call-outside"],
    }),
    object("DecisionProcessLog", "log-1", { decisionId: "decision-1" }),
    object("DecisionProcessLog", "log-outside", { decisionId: "decision-outside" }),
    object("DecisionProcessLog", "log-unrelated", { decisionId: "decision-missing" }),
    object("PortCallProcessLog", "port-log-1", {
      portCallId: "port-call-2",
      oldState: "planned",
      newState: "at_anchor",
      occurredAt: "2026-08-13T01:00:00.000Z",
    }),
    object("PortCallProcessLog", "port-log-deviation", {
      portCallId: "port-call-1",
      oldState: "berthed",
      newState: "at_anchor",
      occurredAt: "2026-08-13T02:00:00.000Z",
    }),
  ];
}

function object(
  objectTypeId: string,
  objectId: string,
  properties: Record<string, unknown> = {},
  links?: Record<string, string[]>,
): PlatformObjectRecord {
  return {
    objectTypeId,
    objectId,
    properties,
    ...(links ? { links } : {}),
  };
}
