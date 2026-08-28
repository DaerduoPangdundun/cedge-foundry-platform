import assert from "node:assert/strict";
import test from "node:test";
import {
  PlatformMapGeocodingError,
  platformMapGeocodingStatus,
  reversePlatformMapLocation,
  searchPlatformMapLocations
} from "./platform_map_geocoding.js";
import type { PlatformMapRuntimePolicy } from "./platform_map_runtime.js";

const policy: PlatformMapRuntimePolicy = {
  schemaVersion: "platform.map-runtime-policy/v4",
  policyPath: "<test>",
  upstream: {
    baseUrlEnvironmentVariable: "PLATFORM_MARTIN_BASE_URL",
    defaultBaseUrl: "http://127.0.0.1:3000",
    healthPath: "/health",
    catalogPath: "/catalog",
    timeoutMs: 1000
  },
  tileSources: ["land"],
  baseMaps: { defaultId: "light", entries: [{ id: "light", label: "Light", kind: "platform-vector", theme: "light" }] },
  objectTileSource: "object_points",
  objectTileCache: { browserMaxAgeSeconds: 30, staleWhileRevalidateSeconds: 120 },
  fontStacks: ["Noto Sans Regular"],
  tileProbes: [],
  geocoding: {
    provider: "mapbox-v6",
    baseUrlEnvironmentVariable: "PLATFORM_MAPBOX_TEST_BASE_URL",
    defaultBaseUrl: "https://api.mapbox.com",
    accessTokenEnvironmentVariable: "PLATFORM_MAPBOX_TEST_TOKEN",
    timeoutMs: 1000,
    limit: 5,
    countryCodes: ["sg"],
    language: "en"
  }
};

test("map geocoding fails closed when its configured secret is absent", async () => {
  delete process.env.PLATFORM_MAPBOX_TEST_TOKEN;
  assert.deepEqual(platformMapGeocodingStatus(policy), {
    configured: false,
    provider: "mapbox-v6"
  });
  await assert.rejects(
    searchPlatformMapLocations("Bedok", { policy }),
    (error: unknown) => (
      error instanceof PlatformMapGeocodingError
      && error.status === 503
      && error.code === "map_geocoding_not_configured"
    )
  );
});

test("Nominatim provider uses an identified request and normalizes OSM results", async (context) => {
  const nominatimPolicy: PlatformMapRuntimePolicy = {
    ...policy,
    geocoding: {
      provider: "nominatim-v1",
      baseUrlEnvironmentVariable: "PLATFORM_NOMINATIM_TEST_BASE_URL",
      defaultBaseUrl: "https://nominatim.openstreetmap.org",
      userAgentEnvironmentVariable: "PLATFORM_NOMINATIM_TEST_USER_AGENT",
      timeoutMs: 1000,
      limit: 4,
      countryCodes: ["sg"],
      language: "en"
    }
  };
  process.env.PLATFORM_NOMINATIM_TEST_USER_AGENT = "FoundryPlatformMap/1.0 (ops@example.test)";
  context.after(() => delete process.env.PLATFORM_NOMINATIM_TEST_USER_AGENT);
  const result = await searchPlatformMapLocations("Bedok", {
    policy: nominatimPolicy,
    request: async (input, init) => {
      const url = new URL(String(input));
      assert.equal(url.pathname, "/search");
      assert.equal(url.searchParams.get("format"), "jsonv2");
      assert.equal(url.searchParams.get("countrycodes"), "sg");
      assert.equal(
        new Headers(init?.headers).get("user-agent"),
        "FoundryPlatformMap/1.0 (ops@example.test)"
      );
      return new Response(JSON.stringify([{
        place_id: 123,
        osm_type: "node",
        osm_id: 456,
        lat: "1.3236",
        lon: "103.9273",
        name: "Bedok",
        display_name: "Bedok, Southeast, Singapore",
        type: "suburb"
      }]), { status: 200 });
    }
  });
  assert.deepEqual(result.results, [{
    id: "node:456",
    name: "Bedok",
    address: "Bedok, Southeast, Singapore",
    longitude: 103.9273,
    latitude: 1.3236,
    featureType: "suburb"
  }]);
});

test("Nominatim reverse geocoding is policy-driven and normalizes one OSM location", async (context) => {
  const nominatimPolicy: PlatformMapRuntimePolicy = {
    ...policy,
    geocoding: {
      provider: "nominatim-v1",
      baseUrlEnvironmentVariable: "PLATFORM_NOMINATIM_TEST_BASE_URL",
      defaultBaseUrl: "https://nominatim.openstreetmap.org",
      userAgentEnvironmentVariable: "PLATFORM_NOMINATIM_TEST_USER_AGENT",
      timeoutMs: 1000,
      limit: 4,
      countryCodes: ["sg"],
      language: "zh-CN"
    }
  };
  process.env.PLATFORM_NOMINATIM_TEST_USER_AGENT = "FoundryPlatformMap/1.0 (ops@example.test)";
  context.after(() => delete process.env.PLATFORM_NOMINATIM_TEST_USER_AGENT);

  const result = await reversePlatformMapLocation(103.8545, 1.2868, {
    policy: nominatimPolicy,
    request: async (input, init) => {
      const url = new URL(String(input));
      assert.equal(url.pathname, "/reverse");
      assert.equal(url.searchParams.get("lon"), "103.8545");
      assert.equal(url.searchParams.get("lat"), "1.2868");
      assert.equal(url.searchParams.get("format"), "jsonv2");
      assert.equal(url.searchParams.get("addressdetails"), "1");
      assert.equal(url.searchParams.get("accept-language"), "zh-CN");
      assert.equal(
        new Headers(init?.headers).get("user-agent"),
        "FoundryPlatformMap/1.0 (ops@example.test)"
      );
      return new Response(JSON.stringify({
        place_id: 123,
        osm_type: "way",
        osm_id: 456,
        lat: "1.28675",
        lon: "103.85447",
        name: "滨海湾",
        display_name: "滨海湾，新加坡",
        type: "water"
      }), { status: 200 });
    }
  });
  assert.deepEqual(result, {
    configured: true,
    provider: "nominatim-v1",
    result: {
      id: "way:456",
      name: "滨海湾",
      address: "滨海湾，新加坡",
      longitude: 103.85447,
      latitude: 1.28675,
      featureType: "water"
    }
  });
});

test("Mapbox reverse geocoding uses its provider contract without a secret leak", async (context) => {
  process.env.PLATFORM_MAPBOX_TEST_TOKEN = "server-side-secret";
  context.after(() => delete process.env.PLATFORM_MAPBOX_TEST_TOKEN);
  const result = await reversePlatformMapLocation(103.85, 1.29, {
    policy,
    request: async (input) => {
      const url = new URL(String(input));
      assert.equal(url.pathname, "/search/geocode/v6/reverse");
      assert.equal(url.searchParams.get("longitude"), "103.85");
      assert.equal(url.searchParams.get("latitude"), "1.29");
      assert.equal(url.searchParams.get("access_token"), "server-side-secret");
      assert.equal(url.searchParams.has("limit"), false);
      return new Response(JSON.stringify({
        features: [{
          id: "address.1",
          geometry: { coordinates: [103.85, 1.29] },
          properties: {
            name: "1 Marina Boulevard",
            full_address: "1 Marina Boulevard, Singapore",
            feature_type: "address"
          }
        }]
      }), { status: 200 });
    }
  });
  assert.equal(JSON.stringify(result).includes("server-side-secret"), false);
  assert.equal(result.result?.address, "1 Marina Boulevard, Singapore");
});

test("map geocoding proxies bounded input and exposes normalized results only", async (context) => {
  process.env.PLATFORM_MAPBOX_TEST_TOKEN = "server-side-secret";
  context.after(() => delete process.env.PLATFORM_MAPBOX_TEST_TOKEN);
  const result = await searchPlatformMapLocations("Bedok Light", {
    policy,
    proximity: [103.85, 1.3],
    request: async (input) => {
      const url = new URL(String(input));
      assert.equal(url.pathname, "/search/geocode/v6/forward");
      assert.equal(url.searchParams.get("q"), "Bedok Light");
      assert.equal(url.searchParams.get("access_token"), "server-side-secret");
      assert.equal(url.searchParams.get("country"), "sg");
      assert.equal(url.searchParams.get("proximity"), "103.85,1.3");
      return new Response(JSON.stringify({
        features: [{
          id: "place.1",
          geometry: { coordinates: [103.93, 1.31] },
          properties: {
            name: "Bedok",
            place_formatted: "Singapore",
            feature_type: "place"
          }
        }]
      }), { status: 200 });
    }
  });
  assert.deepEqual(result, {
    configured: true,
    provider: "mapbox-v6",
    results: [{
      id: "place.1",
      name: "Bedok",
      address: "Bedok, Singapore",
      longitude: 103.93,
      latitude: 1.31,
      featureType: "place"
    }]
  });
  assert.equal(JSON.stringify(result).includes("server-side-secret"), false);
});

test("map geocoding rejects unbounded provider queries before network access", async () => {
  process.env.PLATFORM_MAPBOX_TEST_TOKEN = "server-side-secret";
  try {
    await assert.rejects(
      searchPlatformMapLocations("Bedok;Singapore", {
        policy,
        request: async () => {
          throw new Error("must not execute");
        }
      }),
      (error: unknown) => (
        error instanceof PlatformMapGeocodingError
        && error.status === 400
        && error.code === "invalid_map_location_query"
      )
    );
  } finally {
    delete process.env.PLATFORM_MAPBOX_TEST_TOKEN;
  }
});

test("map reverse geocoding rejects invalid coordinates before network access", async () => {
  process.env.PLATFORM_MAPBOX_TEST_TOKEN = "server-side-secret";
  try {
    await assert.rejects(
      reversePlatformMapLocation(181, 1.3, {
        policy,
        request: async () => {
          throw new Error("must not execute");
        }
      }),
      (error: unknown) => (
        error instanceof PlatformMapGeocodingError
        && error.status === 400
        && error.code === "invalid_map_coordinate"
      )
    );
  } finally {
    delete process.env.PLATFORM_MAPBOX_TEST_TOKEN;
  }
});
