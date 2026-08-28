import assert from "node:assert/strict";
import test from "node:test";
import type { PlatformObjectRecord, PlatformSavedObjectSetResponse } from "#shared/objects";
import type { PlatformObjectService } from "../../core/runtime/platform_runtime_services.js";
import {
  focusedCurrentSituationRelationshipTargets,
  includeCurrentSituationFocus
} from "./platform_operational_application_situation.js";

const target: PlatformObjectRecord = {
  objectTypeId: "PortCall",
  objectId: "port-call:target",
  displayName: "Target call",
  properties: { readinessStatus: "unknown" }
};

function page(options: {
  objectIds: string[];
  records?: PlatformObjectRecord[];
  cursor?: string;
  membershipVersion?: string;
}): PlatformSavedObjectSetResponse {
  return {
    ok: true,
    kind: "saved_object_set",
    generatedAt: "2026-07-22T00:00:00.000Z",
    objectSet: {
      objectSetId: "saved-object-set:readiness",
      sourceObjectSetId: "saved-object-set:readiness",
      name: "Readiness",
      projectId: "project-one",
      query: { objectTypeId: "PortCall", projectId: "project-one" },
      objectTypeId: "PortCall",
      total: 54,
      objectIds: options.objectIds,
      ...(options.cursor ? { nextObjectIdsCursor: options.cursor } : {}),
      membershipVersion: options.membershipVersion ?? "membership-v1",
      savedAt: "2026-07-22T00:00:00.000Z",
      updatedAt: "2026-07-22T00:00:00.000Z"
    },
    records: options.records ?? []
  };
}

test("focused situation appends the current object only after stable ObjectSet membership proof", async () => {
  const initial = page({ objectIds: ["port-call:one"], cursor: "page-two" });
  const reads: string[] = [];
  const objects = {
    getSavedObjectSet: async (_id: string, _access: unknown, options: { objectIdsCursor?: string }) => {
      reads.push(options.objectIdsCursor ?? "first");
      return page({ objectIds: [target.objectId] });
    },
    get: async (objectTypeId: string, objectId: string) => {
      reads.push(`${objectTypeId}:${objectId}`);
      return target;
    }
  } as unknown as PlatformObjectService;

  const response = await includeCurrentSituationFocus(initial, "saved-object-set:readiness", {
    objectSetId: "saved-object-set:readiness",
    objectTypeId: "PortCall",
    objectId: target.objectId
  }, objects);

  assert.deepEqual(response.records, [target]);
  assert.deepEqual(reads, ["page-two", "PortCall:port-call:target"]);
});

test("focused situation fails closed when membership changes during pagination", async () => {
  const initial = page({ objectIds: ["port-call:one"], cursor: "page-two" });
  let objectReads = 0;
  const objects = {
    getSavedObjectSet: async () => page({ objectIds: [target.objectId], membershipVersion: "membership-v2" }),
    get: async () => {
      objectReads += 1;
      return target;
    }
  } as unknown as PlatformObjectService;

  const response = await includeCurrentSituationFocus(initial, "saved-object-set:readiness", {
    objectSetId: "saved-object-set:readiness",
    objectTypeId: "PortCall",
    objectId: target.objectId
  }, objects);

  assert.equal(response, initial);
  assert.equal(objectReads, 0);
});

test("focused situation does not read an unrelated ObjectSet", async () => {
  const initial = page({ objectIds: ["port-call:one"], cursor: "page-two" });
  let reads = 0;
  const objects = {
    getSavedObjectSet: async () => {
      reads += 1;
      return null;
    },
    get: async () => {
      reads += 1;
      return null;
    }
  } as unknown as PlatformObjectService;

  const response = await includeCurrentSituationFocus(initial, "saved-object-set:readiness", {
    objectSetId: "saved-object-set:another",
    objectTypeId: "PortCall",
    objectId: target.objectId
  }, objects);

  assert.equal(response, initial);
  assert.equal(reads, 0);
});

test("focused situation derives bounded relationship targets from Ontology links and matching sources", () => {
  const targets = focusedCurrentSituationRelationshipTargets([{
    objectSetId: "saved-object-set:port-calls",
    label: "Port calls",
    operationalRole: "event",
    objectTypeId: "PortCall",
    required: true,
    status: "available",
    total: 1,
    returned: 1,
    membershipVersion: "membership-v1",
    items: [{
      objectSetId: "saved-object-set:port-calls",
      operationalRole: "event",
      title: "Port call",
      record: {
        objectTypeId: "PortCall",
        objectId: "port-call:one",
        properties: {},
        links: {
          "portcall-destination": ["location:B07"],
          "unpublished-link": ["ignored"]
        }
      }
    }]
  }, {
    objectSetId: "saved-object-set:locations",
    label: "Locations",
    operationalRole: "context",
    objectTypeId: "MaritimeLocation",
    required: true,
    status: "available",
    total: 35,
    returned: 25,
    membershipVersion: "membership-v1",
    items: []
  }], {
    objectSetId: "saved-object-set:port-calls",
    objectTypeId: "PortCall",
    objectId: "port-call:one"
  }, [{ id: "portcall-destination", from: "PortCall", to: "MaritimeLocation" }]);

  assert.deepEqual(targets, [{
    sourceIndex: 1,
    objectSetId: "saved-object-set:locations",
    objectTypeId: "MaritimeLocation",
    objectId: "location:B07"
  }]);
});
