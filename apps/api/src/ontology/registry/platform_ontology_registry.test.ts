import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type {
  PlatformOntologyOverlayRefreshResult,
  PlatformOntologyOverlayStore
} from "../storage/platform_ontology_overlays.js";
import { createRuntimeOntologyRegistryProvider } from "./platform_ontology_registry.js";

describe("runtime ontology registry provider", () => {
  it("caches derived registries by scope and invalidates them after one shared refresh", async () => {
    let buildCount = 0;
    let applyCount = 0;
    let refreshCount = 0;
    let refreshResult: PlatformOntologyOverlayRefreshResult = {
      ok: true,
      generatedAt: "2026-07-22T00:00:00.000Z",
      overlays: 1,
      errors: [],
      warnings: [],
      latestPublishedVersion: "v1"
    };
    const overlays: PlatformOntologyOverlayStore = {
      async refresh() {
        refreshCount += 1;
        await new Promise((resolve) => setTimeout(resolve, 5));
        refreshResult = {
          ...refreshResult,
          generatedAt: "2026-07-22T00:01:00.000Z",
          latestPublishedVersion: "v2"
        };
        return refreshResult;
      },
      apply(registry) {
        applyCount += 1;
        return {
          ...registry,
          version: `${registry.version}+${refreshResult.latestPublishedVersion}`
        };
      },
      snapshot() {
        return refreshResult;
      }
    };
    const provider = createRuntimeOntologyRegistryProvider((scope) => {
      buildCount += 1;
      return {
        version: `base:${scope?.projectId ?? "global"}`,
        generatedAt: "2026-07-22T00:00:00.000Z",
        objectTypes: [],
        links: []
      } as unknown as OntologyRegistryResponse;
    }, overlays);

    const first = provider.registry({ scope: "project", projectId: "project-one" });
    const repeated = provider.registry({ projectId: "project-one", scope: "project" });
    const otherScope = provider.registry({ scope: "project", projectId: "project-two" });

    assert.equal(repeated, first);
    assert.notEqual(otherScope, first);
    assert.equal(buildCount, 2);
    assert.equal(applyCount, 2);

    await Promise.all([provider.refresh?.(), provider.refresh?.()]);

    assert.equal(refreshCount, 1);
    const refreshed = provider.registry({ scope: "project", projectId: "project-one" });
    assert.notEqual(refreshed, first);
    assert.equal(refreshed.version, "base:project-one+v2");
    assert.equal(buildCount, 3);
    assert.equal(applyCount, 3);
  });

  it("bounds scoped registries with least-recently-used eviction", () => {
    let buildCount = 0;
    const provider = createRuntimeOntologyRegistryProvider((scope) => {
      buildCount += 1;
      return {
        version: `base:${scope?.projectId ?? "global"}:${buildCount}`,
        generatedAt: "2026-07-22T00:00:00.000Z",
        objectTypes: [],
        links: []
      } as unknown as OntologyRegistryResponse;
    }, undefined, { maxCacheEntries: 2 });

    const firstA = provider.registry({ scope: "project", projectId: "project-a" });
    provider.registry({ scope: "project", projectId: "project-b" });
    const hotA = provider.registry({ projectId: "project-a", scope: "project" });
    provider.registry({ scope: "project", projectId: "project-c" });
    const retainedA = provider.registry({ scope: "project", projectId: "project-a" });
    const rebuiltB = provider.registry({ scope: "project", projectId: "project-b" });

    assert.equal(hotA, firstA);
    assert.equal(retainedA, firstA);
    assert.match(rebuiltB.version, /:4$/);
    assert.equal(buildCount, 4);
  });
});
