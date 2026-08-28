import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertPlatformObjectTileBindingsSearchable,
  assertPlatformObjectSetTileScope,
  PlatformObjectTileError,
  platformMapObjectTileProviderResponse,
  validatePlatformObjectTileCoordinate
} from "./platform_object_tiles.js";
import type { PlatformObjectSetIndexRecord } from "./platform_object_index_persistence.js";
import type { PlatformObjectProviderRegistryResponse } from "#shared/objects";

describe("platform Object Tiles", () => {
  const objectSet: PlatformObjectSetIndexRecord = {
    objectSetId: "set-vessels",
    generatedAt: "2026-07-27T00:00:00.000Z",
    objectTypeId: "Vessel",
    total: 2,
    objectIds: ["V-1"],
    request: {
      objectTypeId: "Vessel",
      projectId: "maritime",
      scope: "project"
    }
  };

  it("publishes a project-scoped provider from materialized ObjectSet metadata", () => {
    const response = platformMapObjectTileProviderResponse(
      objectSet,
      ["position"],
      {
        objectSetMembers: 2,
        indexedObjects: 2,
        spatialObjects: 2,
        spatialFeatures: 2,
        state: "available"
      },
      { projectId: "maritime" }
    );
    assert.equal(response.provider.objectSetId, "set-vessels");
    assert.equal(response.provider.objectSetGeneratedAt, objectSet.generatedAt);
    assert.equal(response.provider.objectTypeId, "Vessel");
    assert.equal(response.provider.refreshAfterSeconds, 30);
    assert.equal(response.provider.sourceLayer, "objects");
    assert.match(response.provider.sourceId, /^object-tiles-[a-f0-9]{24}$/);
    assert.equal(
      response.provider.urlTemplate,
      "/api/object-tiles/set-vessels/WyJwb3NpdGlvbiJd/{z}/{x}/{y}.mvt?projectId=maritime&objectSetVersion=2026-07-27T00%3A00%3A00.000Z"
    );
  });

  it("fails closed when a provider is read through another project scope", () => {
    assert.throws(
      () => assertPlatformObjectSetTileScope(objectSet, { projectId: "other-project" }),
      (error: unknown) => error instanceof PlatformObjectTileError
        && error.status === 404
        && /access scope/.test(error.message)
    );
  });

  it("requires Searchable geometry from the governed provider registry", () => {
    const registry: PlatformObjectProviderRegistryResponse = {
      ok: true,
      kind: "object_provider_registry",
      generatedAt: "2026-07-27T00:00:00.000Z",
      summary: {
        providers: 1,
        objectTypes: 1,
        dataSources: 1,
        links: 0,
        modes: { dataset: 1 }
      },
      providers: [{
        id: "vessel-provider",
        objectTypeId: "Vessel",
        dataSourceId: "dataset:maritime:vessels",
        mode: "dataset",
        primaryKey: "id",
        displayField: "name",
        spatial: {
          pointBindings: [{
            bindingId: "position",
            longitudePropertyId: "longitude",
            latitudePropertyId: "latitude",
            searchable: true
          }]
        },
        links: []
      }]
    };
    assert.doesNotThrow(() => assertPlatformObjectTileBindingsSearchable(
      "Vessel",
      ["position"],
      registry
    ));
    assert.throws(
      () => assertPlatformObjectTileBindingsSearchable("Vessel", ["unpublished"], registry),
      (error: unknown) => error instanceof PlatformObjectTileError
        && error.status === 409
        && /Searchable geometry/.test(error.message)
    );
    assert.throws(
      () => assertPlatformObjectTileBindingsSearchable("Vessel", ["position"], undefined),
      (error: unknown) => error instanceof PlatformObjectTileError && error.status === 409
    );
  });

  it("rejects an unavailable binding instead of publishing an empty provider", () => {
    assert.throws(
      () => platformMapObjectTileProviderResponse(
        objectSet,
        ["unknown-position"],
        {
          objectSetMembers: 2,
          indexedObjects: 2,
          spatialObjects: 0,
          spatialFeatures: 0,
          state: "unavailable"
        },
        { projectId: "maritime" }
      ),
      (error: unknown) => error instanceof PlatformObjectTileError
        && error.status === 409
    );
  });

  it("bounds Web Mercator tile coordinates", () => {
    assert.doesNotThrow(() => validatePlatformObjectTileCoordinate(10, 511, 512));
    assert.throws(() => validatePlatformObjectTileCoordinate(23, 0, 0));
    assert.throws(() => validatePlatformObjectTileCoordinate(10, 1024, 0));
    assert.throws(() => validatePlatformObjectTileCoordinate(10, 0, -1));
  });
});
