import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import test from "node:test";
import { handleMapTileRoutes } from "./map_tiles.js";

test("map geocoding status is explicit and never exposes the secret", async (context) => {
  delete process.env.PLATFORM_MAPBOX_ACCESS_TOKEN;
  delete process.env.PLATFORM_NOMINATIM_USER_AGENT;
  let platform: Server | undefined;
  context.after(async () => {
    await close(platform);
    delete process.env.PLATFORM_MAPBOX_ACCESS_TOKEN;
    delete process.env.PLATFORM_NOMINATIM_USER_AGENT;
  });
  platform = createServer(async (request, response) => {
    await handleMapTileRoutes(request, response, new URL(request.url ?? "/", "http://127.0.0.1"));
  }).listen(0, "127.0.0.1");
  await once(platform, "listening");
  const address = platform.address();
  if (!address || typeof address === "string") throw new Error("platform address unavailable");

  const status = await fetch(`http://127.0.0.1:${address.port}/api/map/geocoding/status`);
  assert.equal(status.status, 200);
  assert.equal(status.headers.get("cache-control"), "no-store");
  assert.deepEqual(await status.json(), {
    configured: false,
    provider: "nominatim-v1"
  });

  const search = await fetch(
    `http://127.0.0.1:${address.port}/api/map/geocoding/search?q=Bedok`
  );
  assert.equal(search.status, 503);
  assert.deepEqual(await search.json(), {
    error: "map_geocoding_not_configured",
    message: "Map geocoding is not configured"
  });

  const reverse = await fetch(
    `http://127.0.0.1:${address.port}/api/map/geocoding/reverse?longitude=103.85&latitude=1.29`
  );
  assert.equal(reverse.status, 503);
  assert.deepEqual(await reverse.json(), {
    error: "map_geocoding_not_configured",
    message: "Map geocoding is not configured"
  });

  const invalidReverse = await fetch(
    `http://127.0.0.1:${address.port}/api/map/geocoding/reverse?longitude=181&latitude=1.29`
  );
  assert.equal(invalidReverse.status, 400);
  assert.deepEqual(await invalidReverse.json(), {
    error: "invalid_map_coordinate",
    message: "Invalid map coordinate"
  });
});

async function close(server: Server | undefined): Promise<void> {
  if (!server?.listening) return;
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
