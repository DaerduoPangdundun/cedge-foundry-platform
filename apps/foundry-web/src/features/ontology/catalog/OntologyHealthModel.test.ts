import { describe, expect, it } from "vitest";
import type {
  OntologyCatalogHealthIssue,
  OntologyHealthResponse,
  OntologySourceMapping
} from "../../../shared/types";
import { activeOntologyHealthIssueCount, activeOntologyHealthIssues } from "../../../shared/ontology-health-model";
import {
  ontologyDataConnectionSchemaReviewPath,
  ontologyHealthIssueResourceSelection,
  orderedOntologySourceMappings,
  sourceMappingForHealthIssue
} from "./OntologyHealthModel";

const fallbackIssue: OntologyCatalogHealthIssue = {
  blocksPublication: true,
  code: "missing_primary_key",
  detail: "Missing primary key",
  evidence: [],
  resourceId: "object-type-1",
  resourceKind: "object_type",
  severity: "error"
};

function healthResponse(
  observations: OntologyHealthResponse["observations"]
): OntologyHealthResponse {
  return {
    ok: true,
    kind: "ontology_health",
    generatedAt: "2026-07-30T00:00:00.000Z",
    summary: {
      total: observations.length,
      open: observations.filter((issue) => issue.status === "open").length,
      acknowledged: observations.filter((issue) => issue.status === "acknowledged").length,
      resolved: observations.filter((issue) => issue.status === "resolved").length,
      waived: observations.filter((issue) => issue.status === "waived").length,
      blocking: 0,
      errors: observations.filter((issue) => issue.severity === "error").length,
      warnings: observations.filter((issue) => issue.severity === "warning").length
    },
    observations
  };
}

describe("OntologyHealthModel", () => {
  it("counts only open and acknowledged durable observations", () => {
    const response = healthResponse([
      {
        ...fallbackIssue,
        firstObservedAt: "2026-07-30T00:00:00.000Z",
        issueId: "open-1",
        lastObservedAt: "2026-07-30T00:00:00.000Z",
        occurrenceCount: 1,
        resourceId: "open-resource",
        status: "open"
      },
      {
        ...fallbackIssue,
        firstObservedAt: "2026-07-30T00:00:00.000Z",
        issueId: "ack-1",
        lastObservedAt: "2026-07-30T00:00:00.000Z",
        occurrenceCount: 1,
        resourceId: "acknowledged-resource",
        status: "acknowledged"
      },
      {
        ...fallbackIssue,
        firstObservedAt: "2026-07-30T00:00:00.000Z",
        issueId: "resolved-1",
        lastObservedAt: "2026-07-30T00:00:00.000Z",
        occurrenceCount: 1,
        resourceId: "resolved-resource",
        status: "resolved"
      },
      {
        ...fallbackIssue,
        firstObservedAt: "2026-07-30T00:00:00.000Z",
        issueId: "waived-1",
        lastObservedAt: "2026-07-30T00:00:00.000Z",
        occurrenceCount: 1,
        resourceId: "waived-resource",
        status: "waived"
      }
    ]);

    expect(activeOntologyHealthIssueCount(response)).toBe(2);
    expect(activeOntologyHealthIssues(response).map((issue) => issue.resourceId)).toEqual([
      "open-resource",
      "acknowledged-resource"
    ]);
  });

  it("uses catalog fallback only while the durable response is unavailable", () => {
    expect(activeOntologyHealthIssueCount(null, [fallbackIssue])).toBe(1);
    expect(activeOntologyHealthIssueCount(healthResponse([]), [fallbackIssue])).toBe(0);
  });

  it("resolves a health issue only to its exact source mapping", () => {
    const sourceMappings = [
      { id: "mapping-one" },
      { id: "mapping-two" }
    ] as OntologySourceMapping[];

    expect(sourceMappingForHealthIssue({
      ...fallbackIssue,
      resourceId: "mapping-two",
      resourceKind: "source_mapping"
    }, sourceMappings)?.id).toBe("mapping-two");
    expect(sourceMappingForHealthIssue(fallbackIssue, sourceMappings)).toBeUndefined();
  });

  it("builds a project-scoped Data Connection schema-review route", () => {
    const route = ontologyDataConnectionSchemaReviewPath(
      "http://localhost/foundry/?section=ontology&ontologyCategory=health&syncId=sync-1",
      "source-vessel-position",
      "project-one"
    );
    expect(route).not.toBeNull();
    const routeUrl = new URL(route!, "http://localhost");
    expect(routeUrl.searchParams.get("section")).toBe("dataConnection");
    expect(routeUrl.searchParams.get("projectId")).toBe("project-one");
    expect(routeUrl.searchParams.get("sourceId")).toBe("source-vessel-position");
    expect(routeUrl.searchParams.get("sourceTab")).toBe("virtualTables");
    expect(routeUrl.searchParams.has("syncId")).toBe(false);
    expect(ontologyDataConnectionSchemaReviewPath(
      "http://localhost/foundry/?section=ontology",
      "   "
    )).toBeNull();
  });

  it("moves the focused source mapping first without mutating catalog order", () => {
    const sourceMappings = [
      { id: "mapping-one" },
      { id: "mapping-two" },
      { id: "mapping-three" }
    ] as OntologySourceMapping[];

    expect(orderedOntologySourceMappings(sourceMappings, "mapping-three").map((mapping) => mapping.id))
      .toEqual(["mapping-three", "mapping-one", "mapping-two"]);
    expect(sourceMappings.map((mapping) => mapping.id))
      .toEqual(["mapping-one", "mapping-two", "mapping-three"]);
  });

  it("opens only health resources that resolve exactly in the current registry", () => {
    const part = {
      id: "Part",
      properties: []
    } as never;
    const partIssue = {
      ...fallbackIssue,
      resourceId: "Part"
    };

    expect(ontologyHealthIssueResourceSelection({
      actionTypes: [],
      functions: [],
      interfaces: [],
      issue: partIssue,
      links: [],
      objectTypes: [part]
    })).toEqual({ type: "objectType", id: "Part", payload: part });

    expect(ontologyHealthIssueResourceSelection({
      actionTypes: [],
      functions: [],
      interfaces: [],
      issue: {
        ...partIssue,
        code: "duplicate_api_name",
        resourceId: "duplicatedApiName",
        evidence: ["Part", "OtherPart"]
      },
      links: [],
      objectTypes: [part]
    })).toBeNull();

    expect(ontologyHealthIssueResourceSelection({
      actionTypes: [],
      functions: [],
      interfaces: [],
      issue: { ...partIssue, resourceKind: "runtime" },
      links: [],
      objectTypes: [part]
    })).toBeNull();
  });
});
