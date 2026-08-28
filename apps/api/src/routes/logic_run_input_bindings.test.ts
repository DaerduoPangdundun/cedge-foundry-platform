import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  LogicFunctionDefinition,
  LogicFunctionRunRequest
} from "#shared/logic";
import type {
  PlatformObjectQueryRequest,
  PlatformObjectQueryResponse,
  PlatformObjectSetAccessRequest
} from "#shared/objects";
import type { PlatformObjectService } from "../core/runtime/platform_runtime_services.js";
import { resolveLogicRunInputBindings } from "./logic_run_input_bindings.js";

describe("Logic run input bindings", () => {
  it("hydrates a declared ObjectSet input through complete governed pages", async () => {
    const requests: PlatformObjectQueryRequest[] = [];
    const readOptions: Array<{ maximumResponseRecords?: number }> = [];
    const pages = [
      objectPage(["vessel-one", "vessel-two"], "cursor-two"),
      objectPage(["vessel-three"])
    ];
    const objects = {
      query: async (
        request: PlatformObjectQueryRequest,
        _access?: PlatformObjectSetAccessRequest,
        options?: { maximumResponseRecords?: number }
      ) => {
        requests.push(request);
        readOptions.push(options ?? {});
        return pages.shift()!;
      }
    } as PlatformObjectService;

    const resolved = await resolveLogicRunInputBindings(
      runRequest(3),
      definition("Vessel"),
      objects,
      access()
    );

    assert.deepEqual(
      (resolved.input.vessels as Array<{ objectId: string }>).map(
        (record) => record.objectId
      ),
      ["vessel-one", "vessel-two", "vessel-three"]
    );
    assert.deepEqual(requests.map((request) => ({
      cursor: request.cursor,
      limit: request.limit,
      projectId: request.projectId,
      scope: request.scope
    })), [
      { cursor: undefined, limit: 3, projectId: "project-one", scope: "project" },
      { cursor: "cursor-two", limit: 1, projectId: "project-one", scope: "project" }
    ]);
    assert.deepEqual(
      readOptions.map((options) => options.maximumResponseRecords),
      [3, 1]
    );
  });

  it("fails instead of truncating an ObjectSet that exceeds its binding limit", async () => {
    const objects = {
      query: async () => objectPage(["vessel-one"], "cursor-two")
    } as unknown as PlatformObjectService;

    await assert.rejects(
      () => resolveLogicRunInputBindings(
        runRequest(1),
        definition("Vessel"),
        objects,
        access()
      ),
      (error: unknown) => {
        assert.equal((error as { status?: unknown }).status, 422);
        assert.match(
          (error as Error).message,
          /complete-result limit of 1/
        );
        return true;
      }
    );
  });

  it("hydrates the official object-array Function input variant", async () => {
    const candidate = definition("Vessel");
    candidate.inputs[0] = {
      ...candidate.inputs[0]!,
      type: "array",
      elementType: "object"
    };
    const objects = {
      query: async () => objectPage(["vessel-one"])
    } as unknown as PlatformObjectService;

    const resolved = await resolveLogicRunInputBindings(
      runRequest(1),
      candidate,
      objects,
      access()
    );

    assert.equal((resolved.input.vessels as Array<{ objectId: string }>)[0]?.objectId, "vessel-one");
  });

  it("rejects Object Types outside the Function input contract", async () => {
    let queried = false;
    const objects = {
      query: async () => {
        queried = true;
        return objectPage([]);
      }
    } as unknown as PlatformObjectService;
    const request = runRequest(1);
    request.inputBindings!.vessels!.objectTypeId = "Aircraft";

    await assert.rejects(
      () => resolveLogicRunInputBindings(
        request,
        definition("Vessel"),
        objects,
        access()
      ),
      (error: unknown) => {
        assert.equal((error as { status?: unknown }).status, 409);
        return true;
      }
    );
    assert.equal(queried, false);
  });
});

function definition(objectTypeId: string): LogicFunctionDefinition {
  return {
    inputs: [{
      id: "vessels",
      label: "Vessels",
      type: "object_set",
      objectTypeId,
      required: true
    }]
  } as LogicFunctionDefinition;
}

function runRequest(limit: number): LogicFunctionRunRequest {
  return {
    functionId: "recommended-speed",
    input: {},
    inputBindings: {
      vessels: {
        kind: "object_query",
        objectTypeId: "Vessel",
        filterExpression: {
          kind: "object_ids",
          objectIds: ["vessel-one", "vessel-two", "vessel-three"]
        },
        limit
      }
    },
    mode: "read_only"
  };
}

function access(): PlatformObjectSetAccessRequest {
  return {
    organizationId: "organization-one",
    spaceId: "space-one",
    projectId: "project-one",
    scope: "project",
    mode: "read",
    principal: {
      id: "user-one",
      source: "verified_session"
    }
  };
}

function objectPage(
  objectIds: string[],
  nextCursor?: string
): PlatformObjectQueryResponse {
  return {
    ok: true,
    kind: "object_query",
    generatedAt: "2026-07-29T00:00:00.000Z",
    objectTypeId: "Vessel",
    total: objectIds.length,
    page: { limit: Math.max(1, objectIds.map((objectId) => ({
      objectTypeId: "Vessel",
      objectId,
      properties: { speed: 10 }
    })).length), nextCursor: nextCursor ?? null },
    items: objectIds.map((objectId) => ({
      objectTypeId: "Vessel",
      objectId,
      properties: { speed: 10 }
    }))
  };
}
