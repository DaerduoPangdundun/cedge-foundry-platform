import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import test from "node:test";
import {
  inspectPlatformMapRuntime,
  parsePlatformMapRuntimePolicy,
  platformMapBasemapCatalog,
  type PlatformMapRuntimePolicy
} from "./platform_map_runtime.js";

test("rejects duplicate or unbounded map runtime policy identities", () => {
  assert.throws(
    () => parsePlatformMapRuntimePolicy({
      schemaVersion: "platform.map-runtime-policy/v4",
      upstream: {
        baseUrlEnvironmentVariable: "TEST_MAP_BASE_URL",
        defaultBaseUrl: "http://127.0.0.1:3001",
        timeoutMs: 1000,
        healthPath: "/health",
        catalogPath: "/catalog"
      },
      tileSources: ["source_one", "source_one"],
      baseMaps: { defaultId: "light", entries: [{ id: "light", label: "Light", kind: "platform-vector", theme: "light" }] },
      objectTileSource: "private_source",
      objectTileCache: { browserMaxAgeSeconds: 30, staleWhileRevalidateSeconds: 120 },
      fontStacks: ["Noto Sans SC Regular"],
      tileProbes: [{ source: "source_one", z: 0, x: 0, y: 0, minimumBytes: 1 }]
    }),
    /must not contain duplicates/
  );
  assert.throws(
    () => parsePlatformMapRuntimePolicy({
      schemaVersion: "platform.map-runtime-policy/v4",
      upstream: {
        baseUrlEnvironmentVariable: "TEST_MAP_BASE_URL",
        defaultBaseUrl: "file:///tmp/map",
        timeoutMs: 1000,
        healthPath: "/health",
        catalogPath: "/catalog"
      },
      tileSources: ["source_one"],
      baseMaps: { defaultId: "light", entries: [{ id: "light", label: "Light", kind: "platform-vector", theme: "light" }] },
      objectTileSource: "private_source",
      objectTileCache: { browserMaxAgeSeconds: 30, staleWhileRevalidateSeconds: 120 },
      fontStacks: ["Noto Sans SC Regular"],
      tileProbes: [{ source: "source_one", z: 0, x: 0, y: 0, minimumBytes: 1 }]
    }),
    /must be an HTTP\(S\) URL/
  );
  assert.throws(
    () => parsePlatformMapRuntimePolicy({
      schemaVersion: "platform.map-runtime-policy/v4",
      upstream: {
        baseUrlEnvironmentVariable: "TEST_MAP_BASE_URL",
        defaultBaseUrl: "http://127.0.0.1:3001",
        timeoutMs: 1000,
        healthPath: "/health",
        catalogPath: "/catalog"
      },
      tileSources: ["source_one"],
      baseMaps: { defaultId: "light", entries: [{ id: "light", label: "Light", kind: "platform-vector", theme: "light" }] },
      objectTileSource: "private_source",
      objectTileCache: { browserMaxAgeSeconds: 30, staleWhileRevalidateSeconds: 120 },
      fontStacks: ["Noto Sans SC Regular"],
      tileProbes: Array.from({ length: 33 }, (_, x) => ({ source: "source_one", z: 6, x, y: 0, minimumBytes: 1 }))
    }),
    /must contain between 1 and 32 entries/
  );
});

test("parses geocoding as an optional provider policy without activating a default", () => {
  const base = {
    schemaVersion: "platform.map-runtime-policy/v4",
    upstream: {
      baseUrlEnvironmentVariable: "TEST_MAP_BASE_URL",
      defaultBaseUrl: "http://127.0.0.1:3001",
      timeoutMs: 1000,
      healthPath: "/health",
      catalogPath: "/catalog"
    },
    tileSources: ["source_one"],
    baseMaps: { defaultId: "light", entries: [{ id: "light", label: "Light", kind: "platform-vector", theme: "light" }] },
    objectTileSource: "private_source",
    objectTileCache: { browserMaxAgeSeconds: 30, staleWhileRevalidateSeconds: 120 },
    fontStacks: ["Noto Sans SC Regular"],
    tileProbes: [{ source: "source_one", z: 0, x: 0, y: 0, minimumBytes: 1 }]
  };
  assert.equal(parsePlatformMapRuntimePolicy(base).geocoding, undefined);
  assert.deepEqual(parsePlatformMapRuntimePolicy({
    ...base,
    geocoding: {
      provider: "nominatim-v1",
      baseUrlEnvironmentVariable: "PLATFORM_NOMINATIM_BASE_URL",
      defaultBaseUrl: "https://nominatim.openstreetmap.org",
      userAgentEnvironmentVariable: "PLATFORM_NOMINATIM_USER_AGENT",
      timeoutMs: 5000,
      limit: 5,
      countryCodes: ["sg"],
      language: "en"
    }
  }).geocoding, {
    provider: "nominatim-v1",
    baseUrlEnvironmentVariable: "PLATFORM_NOMINATIM_BASE_URL",
    defaultBaseUrl: "https://nominatim.openstreetmap.org/",
    userAgentEnvironmentVariable: "PLATFORM_NOMINATIM_USER_AGENT",
    timeoutMs: 5000,
    limit: 5,
    countryCodes: ["sg"],
    language: "en"
  });
});

test("publishes only governed basemap metadata and validates raster sources", () => {
  const base = {
    schemaVersion: "platform.map-runtime-policy/v4",
    upstream: {
      baseUrlEnvironmentVariable: "TEST_MAP_BASE_URL",
      defaultBaseUrl: "http://127.0.0.1:3001",
      timeoutMs: 1000,
      healthPath: "/health",
      catalogPath: "/catalog"
    },
    tileSources: ["satellite_tiles"],
    objectTileSource: "private_source",
    objectTileCache: { browserMaxAgeSeconds: 30, staleWhileRevalidateSeconds: 120 },
    fontStacks: ["Noto Sans SC Regular"],
    tileProbes: [{ source: "satellite_tiles", z: 0, x: 0, y: 0, minimumBytes: 1 }]
  };
  const policy = parsePlatformMapRuntimePolicy({
    ...base,
    baseMaps: {
      defaultId: "satellite",
      entries: [{
        id: "satellite", label: "Satellite", kind: "raster", source: "satellite_tiles",
        tileSize: 256, minZoom: 0, maxZoom: 19, attribution: "Imagery provider"
      }]
    }
  });
  assert.deepEqual(platformMapBasemapCatalog(policy), {
    schemaVersion: "platform.map-basemap-catalog/v1",
    defaultId: "satellite",
    basemaps: [{
      id: "satellite", label: "Satellite", kind: "raster", source: "satellite_tiles",
      tileSize: 256, minZoom: 0, maxZoom: 19, attribution: "Imagery provider"
    }]
  });
  assert.throws(() => parsePlatformMapRuntimePolicy({
    ...base,
    baseMaps: {
      defaultId: "satellite",
      entries: [{
        id: "satellite", label: "Satellite", kind: "raster", source: "unapproved_tiles",
        tileSize: 256, minZoom: 0, maxZoom: 19
      }]
    }
  }), /must reference a configured tileSource/);
});

test("derives ready and degraded map capability health from the live Martin catalog", async (context) => {
  let upstream: Server | undefined;
  context.after(async () => {
    await close(upstream);
    delete process.env.TEST_MAP_BASE_URL;
  });
  let includeRoads = true;
  let returnEmptyRoadTile = false;
  upstream = createServer((request, response) => {
    if (request.url === "/health") {
      response.writeHead(200, { "content-type": "text/plain" }).end("OK");
      return;
    }
    if (request.url === "/catalog") {
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({
        tiles: {
          land: {},
          object_points: {},
          ...(includeRoads ? { roads: {} } : {})
        },
        fonts: {
          "Noto Sans SC Regular": {}
        }
      }));
      return;
    }
    if (request.url === "/land/10/807/508" || request.url === "/roads/10/807/508") {
      const empty = returnEmptyRoadTile && request.url.startsWith("/roads/");
      response.writeHead(empty ? 204 : 200, { "content-type": "application/x-protobuf" })
        .end(empty ? undefined : Buffer.from([1, 2, 3]));
      return;
    }
    response.writeHead(404).end();
  }).listen(0, "127.0.0.1");
  await once(upstream, "listening");
  const address = upstream.address();
  if (!address || typeof address === "string") throw new Error("upstream address unavailable");
  process.env.TEST_MAP_BASE_URL = `http://127.0.0.1:${address.port}`;
  const policy: PlatformMapRuntimePolicy = {
    schemaVersion: "platform.map-runtime-policy/v4",
    policyPath: "<test>",
    upstream: {
      baseUrlEnvironmentVariable: "TEST_MAP_BASE_URL",
      defaultBaseUrl: "http://127.0.0.1:3001/",
      timeoutMs: 1000,
      healthPath: "/health",
      catalogPath: "/catalog"
    },
    tileSources: ["land", "roads"],
    baseMaps: { defaultId: "light", entries: [{ id: "light", label: "Light", kind: "platform-vector", theme: "light" }] },
    objectTileSource: "object_points",
    objectTileCache: { browserMaxAgeSeconds: 30, staleWhileRevalidateSeconds: 120 },
    fontStacks: ["Noto Sans SC Regular"],
    tileProbes: [
      { source: "land", z: 10, x: 807, y: 508, minimumBytes: 1 },
      { source: "roads", z: 10, x: 807, y: 508, minimumBytes: 1 }
    ]
  };

  const ready = await inspectPlatformMapRuntime(policy);
  assert.equal(ready.status, "ready");
  assert.deepEqual(ready.missingTileSources, []);
  assert.deepEqual(ready.failedTileProbes, []);
  returnEmptyRoadTile = true;
  const emptyTile = await inspectPlatformMapRuntime(policy);
  assert.equal(emptyTile.status, "degraded");
  assert.equal(emptyTile.reason, "tile_content_contract_incomplete");
  assert.deepEqual(emptyTile.failedTileProbes, ["roads/10/807/508"]);
  returnEmptyRoadTile = false;
  includeRoads = false;
  const degraded = await inspectPlatformMapRuntime(policy);
  assert.equal(degraded.status, "degraded");
  assert.equal(degraded.reason, "catalog_contract_incomplete");
  assert.deepEqual(degraded.missingTileSources, ["roads"]);
});

test("reports private object tiles as missing when the upstream is unavailable", async () => {
  const policy: PlatformMapRuntimePolicy = {
    schemaVersion: "platform.map-runtime-policy/v4",
    policyPath: "<test>",
    upstream: {
      baseUrlEnvironmentVariable: "TEST_MAP_UNAVAILABLE_BASE_URL",
      defaultBaseUrl: "http://127.0.0.1:1/",
      timeoutMs: 100,
      healthPath: "/health",
      catalogPath: "/catalog"
    },
    tileSources: ["land"],
    baseMaps: { defaultId: "light", entries: [{ id: "light", label: "Light", kind: "platform-vector", theme: "light" }] },
    objectTileSource: "object_points",
    objectTileCache: { browserMaxAgeSeconds: 30, staleWhileRevalidateSeconds: 120 },
    fontStacks: ["Noto Sans SC Regular"],
    tileProbes: [{ source: "land", z: 0, x: 0, y: 0, minimumBytes: 1 }]
  };
  const health = await inspectPlatformMapRuntime(policy);
  assert.equal(health.status, "unavailable");
  assert.deepEqual(health.missingTileSources, ["land", "object_points"]);
});

test("bounds tile probe requests while preserving complete readiness evidence", async (context) => {
  let upstream: Server | undefined;
  context.after(async () => {
    await close(upstream);
    delete process.env.TEST_MAP_BOUNDED_BASE_URL;
  });
  let activeTileRequests = 0;
  let maximumTileRequests = 0;
  upstream = createServer((request, response) => {
    if (request.url === "/health") {
      response.writeHead(200, { "content-type": "text/plain" }).end("OK");
      return;
    }
    if (request.url === "/catalog") {
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({
        tiles: { land: {}, object_points: {} },
        fonts: { "Noto Sans SC Regular": {} }
      }));
      return;
    }
    if (/^\/land\/4\/\d+\/0$/.test(request.url ?? "")) {
      activeTileRequests += 1;
      maximumTileRequests = Math.max(maximumTileRequests, activeTileRequests);
      setTimeout(() => {
        activeTileRequests -= 1;
        response.writeHead(200, { "content-type": "application/x-protobuf" }).end(Buffer.from([1]));
      }, 10);
      return;
    }
    response.writeHead(404).end();
  }).listen(0, "127.0.0.1");
  await once(upstream, "listening");
  const address = upstream.address();
  if (!address || typeof address === "string") throw new Error("upstream address unavailable");
  process.env.TEST_MAP_BOUNDED_BASE_URL = `http://127.0.0.1:${address.port}`;
  const policy: PlatformMapRuntimePolicy = {
    schemaVersion: "platform.map-runtime-policy/v4",
    policyPath: "<test>",
    upstream: {
      baseUrlEnvironmentVariable: "TEST_MAP_BOUNDED_BASE_URL",
      defaultBaseUrl: "http://127.0.0.1:3001/",
      timeoutMs: 1000,
      healthPath: "/health",
      catalogPath: "/catalog"
    },
    tileSources: ["land"],
    baseMaps: { defaultId: "light", entries: [{ id: "light", label: "Light", kind: "platform-vector", theme: "light" }] },
    objectTileSource: "object_points",
    objectTileCache: { browserMaxAgeSeconds: 30, staleWhileRevalidateSeconds: 120 },
    fontStacks: ["Noto Sans SC Regular"],
    tileProbes: Array.from({ length: 12 }, (_, x) => ({ source: "land", z: 4, x, y: 0, minimumBytes: 1 }))
  };

  const health = await inspectPlatformMapRuntime(policy);
  assert.equal(health.status, "ready");
  assert.equal(health.configuredTileProbes, 12);
  assert.deepEqual(health.failedTileProbes, []);
  assert.ok(maximumTileRequests > 1);
  assert.ok(maximumTileRequests <= 4);
});

async function close(server: Server | undefined): Promise<void> {
  if (!server?.listening) return;
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
