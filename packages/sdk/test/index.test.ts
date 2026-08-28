import assert from "node:assert/strict";
import test from "node:test";
import { PlatformClient, platformApiPath } from "../src/index.js";

test("exposes only operational probes outside the versioned API", () => {
  assert.equal(platformApiPath("/api/health"), "/api/health");
  assert.equal(platformApiPath("/api/ready"), "/api/ready");
  assert.equal(platformApiPath("/api/projects?limit=25"), "/api/v1/projects?limit=25");
  assert.equal(platformApiPath("/api/v1/projects"), "/api/v1/projects");
  assert.throws(() => platformApiPath("/projects"), /must start with \/api\//);
});

test("loads the governed OpenAPI inventory through the versioned surface", async () => {
  let requestedUrl = "";
  const client = new PlatformClient({
    baseUrl: "https://foundry.example",
    accessToken: "platform-token",
    fetchImpl: (async (input) => {
      requestedUrl = String(input);
      return new Response(JSON.stringify({
        openapi: "3.1.0",
        info: { title: "Foundry Platform API", version: "v1" },
        paths: {},
        "x-foundry-contract-level": "route-inventory",
        "x-foundry-generated-operation-count": 687,
        "x-foundry-unresolved-dynamic-prefix-count": 51
      }), { status: 200 });
    }) as typeof fetch
  });

  assert.equal((await client.openApi()).openapi, "3.1.0");
  assert.equal(new URL(requestedUrl).pathname, "/api/v1/openapi.json");
});

test("requires an explicitly configured platform base URL", () => {
  assert.throws(
    () => new (PlatformClient as unknown as { new(options?: unknown): PlatformClient })(),
    /baseUrl must be an absolute HTTP\(S\) URL/
  );
  assert.throws(
    () => new PlatformClient({ baseUrl: "not-a-url" }),
    /baseUrl must be an absolute HTTP\(S\) URL/
  );
});

test("propagates project scope plus independent identity and application credentials", async () => {
  const requests: Array<{ url: string; method: string; headers: Headers; body?: unknown }> = [];
  const fetchImpl = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const headers = new Headers(init.headers);
    requests.push({
      url: String(input),
      method: init.method ?? "GET",
      headers,
      ...(typeof init.body === "string" ? { body: JSON.parse(init.body) as unknown } : {})
    });
    return new Response(JSON.stringify({ ok: true, records: [], run: {}, proposal: {} }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  };
  const client = new PlatformClient({
    baseUrl: "https://foundry.example",
    fetchImpl: fetchImpl as typeof fetch,
    accessToken: "platform-service-account-key",
    applicationTokenProvider: async () => "fat1.context.signature"
  });

  await client.queryObjects({ objectTypeId: "delivery-log", projectId: "project-coffee", scope: "project" });
  await client.validateActionType("confirm-delivery", {}, { projectId: "project-coffee" });
  await client.createWriteProposal({
    question: "Confirm delivery",
    actionTypeId: "confirm-delivery",
    projectId: "project-coffee",
    parameters: { deliveryId: "delivery-1" }
  });
  await client.runLogicFunction(
    { functionId: "recalculate-supplier-health", input: { deliveryId: "delivery-1" } },
    { projectId: "project-coffee" }
  );
  await client.executeOntologyQuery(
    "supply-chain/ontology",
    "recalculateSupplierHealth",
    { deliveryId: "delivery-1" },
    { projectId: "project-coffee" }
  );

  assert.deepEqual(requests.map((request) => new URL(request.url).pathname), [
    "/api/v1/objects/query",
    "/api/v1/action-types/confirm-delivery/validate",
    "/api/v1/proposals",
    "/api/v1/logic/runs",
    "/api/v1/v2/ontologies/supply-chain%2Fontology/queries/recalculateSupplierHealth/execute"
  ]);
  for (const request of requests) {
    assert.equal(new URL(request.url).searchParams.get("projectId"), "project-coffee");
    assert.equal(request.headers.get("authorization"), "Bearer platform-service-account-key");
    assert.equal(request.headers.get("x-foundry-application-token"), "fat1.context.signature");
  }
  assert.deepEqual(requests.at(-1)?.body, {
    parameters: { deliveryId: "delivery-1" }
  });
});

test("streams Ontology query chunks and returns immutable completion evidence", async () => {
  let requestUrl = "";
  let requestHeaders = new Headers();
  const client = new PlatformClient({
    baseUrl: "https://foundry.example",
    accessToken: "platform-token",
    fetchImpl: (async (input, init = {}) => {
      requestUrl = String(input);
      requestHeaders = new Headers(init.headers);
      return new Response([
        'event: chunk\ndata: {"index":0,"value":"first"}\n\n',
        'event: chunk\ndata: {"index":1,"value":"second"}\n\n',
        'event: complete\ndata: {"query":{"apiName":"streamEvents","ontologySpaceId":"operations","functionId":"stream.events","functionVersion":"1.2.0","runId":"run-one"}}\n\n'
      ].join(""), {
        status: 200,
        headers: { "content-type": "text/event-stream; charset=utf-8" }
      });
    }) as typeof fetch
  });

  const stream = client.executeStreamingOntologyQuery<string>(
    "operations",
    "streamEvents",
    { limit: 2 },
    { projectId: "project-one" }
  );
  assert.deepEqual(await stream.next(), { done: false, value: "first" });
  assert.deepEqual(await stream.next(), { done: false, value: "second" });
  assert.deepEqual(await stream.next(), {
    done: true,
    value: {
      apiName: "streamEvents",
      ontologySpaceId: "operations",
      functionId: "stream.events",
      functionVersion: "1.2.0",
      runId: "run-one"
    }
  });
  assert.equal(
    new URL(requestUrl).pathname,
    "/api/v1/v2/ontologies/operations/queries/streamEvents/executeStreaming"
  );
  assert.equal(new URL(requestUrl).searchParams.get("projectId"), "project-one");
  assert.equal(requestHeaders.get("accept"), "text/event-stream");
  assert.equal(requestHeaders.get("authorization"), "Bearer platform-token");
});
