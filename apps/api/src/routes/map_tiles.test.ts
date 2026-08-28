import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import test from "node:test";
import { once } from "node:events";
import { handleMapTileRoutes, mapUpstreamPath } from "./map_tiles.js";
import { platformMapRuntimePolicy } from "../platform/maps/platform_map_runtime.js";

test("maps only bounded allow-listed tile and font paths", () => {
  assert.equal(mapUpstreamPath("/api/map/gotham_osm_land/10/808/508"), "/gotham_osm_land/10/808/508");
  assert.equal(mapUpstreamPath("/api/map/font/Noto%20Sans%20SC%20Regular/0-255"), "/font/Noto%20Sans%20SC%20Regular/0-255");
  assert.equal(
    mapUpstreamPath("/api/map/font/Open%20Sans%20Regular%2CArial%20Unicode%20MS%20Regular/0-255"),
    "/font/Noto%20Sans%20SC%20Regular/0-255"
  );
  assert.equal(mapUpstreamPath("/api/map/font/Unconfigured%20Font/0-255"), undefined);
  assert.equal(mapUpstreamPath("/api/map/private_table/10/808/508"), undefined);
  assert.equal(mapUpstreamPath("/api/map/platform_object_set_points/10/808/508"), undefined);
  assert.equal(mapUpstreamPath("/api/map/gotham_osm_land/10/1024/508"), undefined);
  assert.equal(mapUpstreamPath("/api/map/gotham_osm_land/20/1/1"), undefined);
});

test("proxies map bytes through the platform origin without forwarding credentials", async (context) => {
  let upstream: Server | undefined;
  let platform: Server | undefined;
  context.after(async () => {
    await close(platform);
    await close(upstream);
    delete process.env.PLATFORM_MARTIN_BASE_URL;
  });
  upstream = createServer((request, response) => {
    assert.equal(request.url, "/gotham_osm_land/1/1/1?v=test");
    assert.equal(request.headers.cookie, undefined);
    response.writeHead(200, { "content-type": "application/x-protobuf", etag: "tile-one" }).end(Buffer.from([1, 2, 3]));
  }).listen(0, "127.0.0.1");
  await once(upstream, "listening");
  const address = upstream.address();
  if (!address || typeof address === "string") throw new Error("upstream address unavailable");
  process.env.PLATFORM_MARTIN_BASE_URL = `http://127.0.0.1:${address.port}`;
  platform = createServer(async (request, response) => {
    await handleMapTileRoutes(request, response, new URL(request.url ?? "/", "http://127.0.0.1"));
  }).listen(0, "127.0.0.1");
  await once(platform, "listening");
  const platformAddress = platform.address();
  if (!platformAddress || typeof platformAddress === "string") throw new Error("platform address unavailable");
  const result = await fetch(`http://127.0.0.1:${platformAddress.port}/api/map/gotham_osm_land/1/1/1?v=test`, {
    headers: { cookie: "platform_session=secret" }
  });
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("content-type"), "application/x-protobuf");
  assert.equal(result.headers.get("etag"), "tile-one");
  assert.deepEqual([...new Uint8Array(await result.arrayBuffer())], [1, 2, 3]);
});

test("normalizes an upstream empty vector tile without persisting an empty cache entry", async (context) => {
  let upstream: Server | undefined;
  let platform: Server | undefined;
  context.after(async () => {
    await close(platform);
    await close(upstream);
    delete process.env.PLATFORM_MARTIN_BASE_URL;
  });
  upstream = createServer((_request, response) => {
    response.writeHead(204).end();
  }).listen(0, "127.0.0.1");
  await once(upstream, "listening");
  const address = upstream.address();
  if (!address || typeof address === "string") throw new Error("upstream address unavailable");
  process.env.PLATFORM_MARTIN_BASE_URL = `http://127.0.0.1:${address.port}`;
  platform = createServer(async (request, response) => {
    await handleMapTileRoutes(request, response, new URL(request.url ?? "/", "http://127.0.0.1"));
  }).listen(0, "127.0.0.1");
  await once(platform, "listening");
  const platformAddress = platform.address();
  if (!platformAddress || typeof platformAddress === "string") throw new Error("platform address unavailable");

  const result = await fetch(
    `http://127.0.0.1:${platformAddress.port}/api/map/gotham_osm_places/10/808/509`
  );
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("content-type"), "application/x-protobuf");
  assert.equal(result.headers.get("x-map-tile-empty"), "true");
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.equal((await result.arrayBuffer()).byteLength, 0);
});

test("reports catalog-backed map runtime health through the platform origin", async (context) => {
  let upstream: Server | undefined;
  let platform: Server | undefined;
  context.after(async () => {
    await close(platform);
    await close(upstream);
    delete process.env.PLATFORM_MARTIN_BASE_URL;
  });
  const policy = platformMapRuntimePolicy();
  upstream = createServer((request, response) => {
    if (request.url === policy.upstream.healthPath) {
      response.writeHead(200, { "content-type": "text/plain" }).end("OK");
      return;
    }
    if (request.url === policy.upstream.catalogPath) {
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({
        tiles: Object.fromEntries(
          [...policy.tileSources, policy.objectTileSource].map((source) => [source, {}])
        ),
        fonts: Object.fromEntries(policy.fontStacks.map((font) => [font, {}]))
      }));
      return;
    }
    if (policy.tileProbes.some((probe) =>
      request.url === `/${probe.source}/${probe.z}/${probe.x}/${probe.y}`
    )) {
      response.writeHead(200, { "content-type": "application/x-protobuf" }).end(Buffer.from([1]));
      return;
    }
    response.writeHead(404).end();
  }).listen(0, "127.0.0.1");
  await once(upstream, "listening");
  const address = upstream.address();
  if (!address || typeof address === "string") throw new Error("upstream address unavailable");
  process.env.PLATFORM_MARTIN_BASE_URL = `http://127.0.0.1:${address.port}`;
  platform = createServer(async (request, response) => {
    await handleMapTileRoutes(request, response, new URL(request.url ?? "/", "http://127.0.0.1"));
  }).listen(0, "127.0.0.1");
  await once(platform, "listening");
  const platformAddress = platform.address();
  if (!platformAddress || typeof platformAddress === "string") throw new Error("platform address unavailable");

  const result = await fetch(`http://127.0.0.1:${platformAddress.port}/api/map/health`);
  assert.equal(result.status, 200);
  const body = await result.json() as { schemaVersion?: string; status?: string; missingTileSources?: string[] };
  assert.equal(body.schemaVersion, "platform.map-runtime-health/v1");
  assert.equal(body.status, "ready");
  assert.deepEqual(body.missingTileSources, []);
});

test("serves the governed basemap catalog without upstream locations", async (context) => {
  const platform = createServer(async (request, response) => {
    await handleMapTileRoutes(request, response, new URL(request.url ?? "/", "http://127.0.0.1"));
  }).listen(0, "127.0.0.1");
  context.after(async () => close(platform));
  await once(platform, "listening");
  const address = platform.address();
  if (!address || typeof address === "string") throw new Error("platform address unavailable");
  const result = await fetch(`http://127.0.0.1:${address.port}/api/map/basemaps`);
  assert.equal(result.status, 200);
  const body = await result.json() as Record<string, unknown>;
  assert.equal(body.schemaVersion, "platform.map-basemap-catalog/v1");
  assert.equal(JSON.stringify(body).includes("127.0.0.1:3001"), false);
  assert.equal(Array.isArray(body.basemaps), true);
});

async function close(server: Server | undefined): Promise<void> {
  if (!server?.listening) return;
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
