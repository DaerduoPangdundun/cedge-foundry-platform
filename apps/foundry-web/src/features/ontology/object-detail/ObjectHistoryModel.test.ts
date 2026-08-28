import { describe, expect, it } from "vitest";
import type { OntologyVersionsResponse } from "#shared/ontology";
import {
  objectTypeHistoryVersions,
  objectTypeVersionCanRestore,
  objectTypeVersionResource
} from "./ObjectHistoryModel";

describe("ObjectHistoryModel", () => {
  it("keeps only immutable versions that changed the selected object type", () => {
    const response: OntologyVersionsResponse = {
      ok: true,
      kind: "ontology_versions",
      generatedAt: "2026-08-23T00:00:00.000Z",
      versions: [
        version("ontology-v1", "superseded", [{ kind: "object_type", id: "Asset", label: "Asset" }], "2026-08-21T00:00:00.000Z"),
        version("ontology-v2", "superseded", [{ kind: "link_type", id: "asset-owner", label: "Asset owner" }], "2026-08-22T00:00:00.000Z"),
        version("ontology-v3", "active", [{ kind: "object_type", id: "Asset", label: "Asset" }], "2026-08-23T00:00:00.000Z")
      ]
    };

    expect(objectTypeHistoryVersions(response, "Asset").map((version) => version.versionId)).toEqual([
      "ontology-v3",
      "ontology-v1"
    ]);
    expect(objectTypeVersionResource(response.versions[2]!, "Asset")?.label).toBe("Asset");
    expect(objectTypeVersionResource(response.versions[1]!, "Asset")).toBeNull();
    expect(objectTypeVersionCanRestore(response.versions[2]!)).toBe(false);
    expect(objectTypeVersionCanRestore(response.versions[0]!)).toBe(true);
  });
});

function version(
  versionId: string,
  state: "active" | "superseded",
  affectedResources: OntologyVersionsResponse["versions"][number]["affectedResources"],
  publishedAt: string
): OntologyVersionsResponse["versions"][number] {
  return {
    versionId,
    state,
    registryBaseVersion: "registry-v1",
    contentHash: `${versionId}-hash`,
    workingStateId: `${versionId}-working-state`,
    workingStateRevision: 1,
    publishedAt,
    publishedBy: "platform-admin",
    affectedResources,
    definitionCount: 1,
    sourceMappingIds: [],
    changeSet: {}
  };
}
