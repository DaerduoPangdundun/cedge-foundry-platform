import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  readWorkflowLineageRelationshipDeleteRequest,
  relationshipHistoryIdFromPath,
  relationshipMutationFromRequest,
  relationshipQueryFromUrl,
  workflowLineageRunHistoryQueryFromUrl,
  workflowLineageLocale,
  workflowLineageRouteErrorStatus
} from "./route_model.js";
import { WorkflowLineageRelationshipsError } from "../relationships/relationships.js";

describe("workflow lineage route model", () => {
  it("unwraps nested relationship save requests into mutations", () => {
    const mutation = relationshipMutationFromRequest({
      expectedUpdatedAt: "2026-05-25T00:00:00.000Z",
      relationship: {
        edgeId: "edge-1",
        from: "source:1",
        to: "sync:1",
        relationType: "feeds"
      }
    });

    assert.deepEqual(mutation, {
      id: "edge-1",
      edgeId: "edge-1",
      from: "source:1",
      to: "sync:1",
      label: undefined,
      relationType: "feeds",
      branchState: undefined,
      expectedUpdatedAt: "2026-05-25T00:00:00.000Z"
    });
  });

  it("parses relationship query filters and locale defaults", () => {
    const url = new URL(
      "http://localhost/api/workflow-lineage/relationships?from=source%3A1&state=deleted&includeDeleted=true&limit=12"
    );

    assert.equal(workflowLineageLocale(url), "en-US");
    assert.deepEqual(relationshipQueryFromUrl(url), {
      from: "source:1",
      to: undefined,
      relationType: undefined,
      state: "deleted",
      includeDeleted: true,
      limit: 12
    });
  });

  it("extracts relationship history ids from path routes", () => {
    const url = new URL("http://localhost/api/workflow-lineage/relationships/edge%3A1/history");

    assert.equal(relationshipHistoryIdFromPath(url), "edge:1");
  });

  it("rejects invalid relationship query state", () => {
    assert.throws(
      () => relationshipQueryFromUrl(new URL("http://localhost/api/workflow-lineage/relationships?state=archived")),
      WorkflowLineageRelationshipsError
    );
  });

  it("rejects non-integer relationship query limits", () => {
    assert.throws(
      () => relationshipQueryFromUrl(new URL("http://localhost/api/workflow-lineage/relationships?limit=1.5")),
      /limit must be a positive integer/
    );
  });

  it("rejects oversized relationship query limits", () => {
    assert.throws(
      () => relationshipQueryFromUrl(new URL("http://localhost/api/workflow-lineage/relationships?limit=5001")),
      /limit must be at most 5000/
    );
  });

  it("requires object bodies for relationship deletes", () => {
    assert.throws(
      () => readWorkflowLineageRelationshipDeleteRequest(null),
      WorkflowLineageRelationshipsError
    );
  });

  it("maps domain errors to HTTP status codes", () => {
    assert.equal(workflowLineageRouteErrorStatus(new WorkflowLineageRelationshipsError("missing", 404)), 404);
    assert.equal(workflowLineageRouteErrorStatus(new Error("boom")), 500);
  });

  it("parses governed run history filters with AND semantics", () => {
    const query = workflowLineageRunHistoryQueryFromUrl(new URL(
      "http://localhost/api/workflow-lineage/run-history?functionId=logic-1&sourceExecutor=logic&caller=runtime-workshop:workshop-one&status=failure&from=2026-07-01T00:00:00.000Z&to=2026-07-02T00:00:00.000Z&user=operator&minRuntimeMs=50&maxRuntimeMs=500&version=2.0.0&failureType=rate_limit&limit=25"
    ));
    assert.deepEqual(query, {
      functionId: "logic-1",
      sourceExecutor: "logic",
      caller: "runtime-workshop:workshop-one",
      status: "failure",
      from: "2026-07-01T00:00:00.000Z",
      to: "2026-07-02T00:00:00.000Z",
      user: "operator",
      minRuntimeMs: 50,
      maxRuntimeMs: 500,
      version: "2.0.0",
      failureType: "rate_limit",
      limit: 25
    });
  });

  it("rejects invalid run history filter ranges", () => {
    assert.throws(
      () => workflowLineageRunHistoryQueryFromUrl(new URL("http://localhost/api/workflow-lineage/run-history?from=2026-07-02&to=2026-07-01")),
      /from must be before or equal to to/
    );
    assert.throws(
      () => workflowLineageRunHistoryQueryFromUrl(new URL("http://localhost/api/workflow-lineage/run-history?sourceExecutor=action")),
      /sourceExecutor must be logic/
    );
    assert.throws(
      () => workflowLineageRunHistoryQueryFromUrl(new URL("http://localhost/api/workflow-lineage/run-history?status=unknown")),
      /status must be success, failure, running, or blocked/
    );
  });
});
