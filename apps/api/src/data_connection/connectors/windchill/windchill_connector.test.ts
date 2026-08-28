import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataConnectionConnectorArtifactRow, DataConnectionConnectorArtifactStore } from "../connector_artifact_store.js";
import {
  createWindchillConnectorAdapter,
  WINDCHILL_ENTITY_PAGE_MAX_RESPONSE_BYTES,
  WINDCHILL_METADATA_MAX_RESPONSE_BYTES
} from "./adapter.js";
import { windchillSourceConfig } from "./windchill_connector_config.js";

const WINDCHILL_ENV_KEYS = [
  "WINDCHILL_CONNECTOR_SERVICE_URL",
  "PLATFORM_WINDCHILL_CONNECTOR_SERVICE_URL",
  "PLATFORM_WINDCHILL_SOURCE_BASE_URL",
  "PLATFORM_WINDCHILL_SOURCE_BASE_URL",
  "WINDCHILL_BASE_URL",
  "WINDCHILL_URL",
  "PLATFORM_WINDCHILL_WRS_API_ROOT",
  "PLATFORM_WINDCHILL_WRS_API_ROOT",
  "WINDCHILL_WRS_API_ROOT",
  "PLATFORM_WINDCHILL_WRS_HEALTH_PATH",
  "PLATFORM_WINDCHILL_WRS_HEALTH_PATH",
  "WINDCHILL_WRS_HEALTH_PATH",
  "PLATFORM_WINDCHILL_SOURCE_USERNAME",
  "PLATFORM_WINDCHILL_SOURCE_USERNAME",
  "WINDCHILL_USERNAME",
  "PLATFORM_WINDCHILL_SOURCE_PASSWORD",
  "PLATFORM_WINDCHILL_SOURCE_PASSWORD",
  "WINDCHILL_PASSWORD",
  "PLATFORM_WINDCHILL_SOURCE_TIMEOUT_MS",
  "PLATFORM_WINDCHILL_SOURCE_TIMEOUT_MS",
  "PLATFORM_WINDCHILL_SOURCE_PREVIEW_LIMIT",
  "PLATFORM_WINDCHILL_SOURCE_PREVIEW_LIMIT",
  "PLATFORM_WINDCHILL_SOURCE_SYNC_PAGE_SIZE",
  "WINDCHILL_SYNC_PAGE_SIZE",
  "PLATFORM_WINDCHILL_SOURCE_SYNC_MAX_ROWS",
  "WINDCHILL_SYNC_MAX_ROWS",
  "PLATFORM_WINDCHILL_WRS_DOMAINS",
  "PLATFORM_WINDCHILL_WRS_DOMAINS",
  "WINDCHILL_WRS_DOMAINS",
  "PLATFORM_WINDCHILL_PROJECT_IDS",
  "WINDCHILL_PROJECT_IDS",
  "PLATFORM_WINDCHILL_SOURCE_EGRESS_POLICY_ID",
  "DATA_CONNECTION_NETWORK_EGRESS_POLICIES_JSON"
];

async function withWindchillEnv<T>(overrides: Record<string, string>, run: () => Promise<T>): Promise<T> {
  const original = new Map(WINDCHILL_ENV_KEYS.map((key) => [key, process.env[key]]));
  try {
    for (const key of WINDCHILL_ENV_KEYS) delete process.env[key];
    for (const [key, value] of Object.entries(overrides)) process.env[key] = value;
    const baseUrl = process.env.PLATFORM_WINDCHILL_SOURCE_BASE_URL
      ?? process.env.WINDCHILL_BASE_URL
      ?? process.env.WINDCHILL_URL;
    if (baseUrl && !process.env.DATA_CONNECTION_NETWORK_EGRESS_POLICIES_JSON) {
      const url = new URL(baseUrl);
      const protocol = url.protocol === "http:" ? "http" : "https";
      const port = Number(url.port || (protocol === "http" ? 80 : 443));
      process.env.PLATFORM_WINDCHILL_SOURCE_EGRESS_POLICY_ID = "policy-windchill-test";
      process.env.DATA_CONNECTION_NETWORK_EGRESS_POLICIES_JSON = JSON.stringify([{
        kind: "data_connection_network_egress_policy",
        policyId: "policy-windchill-test",
        name: "Windchill test direct egress",
        mode: "direct_egress",
        status: "active",
        address: { type: "dns", value: url.hostname },
        ports: { from: port, to: port },
        protocols: [protocol],
        agentIds: [],
        tcpLevelAllowlisting: true,
        markings: [],
        importers: { actors: [], groups: ["test"] },
        createdAt: "2026-07-14T00:00:00.000Z"
      }]);
    }
    return await run();
  } finally {
    for (const key of WINDCHILL_ENV_KEYS) {
      const value = original.get(key);
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

describe("windchill data connection connector", () => {
  it("keeps catalog and schema snapshots available without Windchill credentials", async () => {
    await withWindchillEnv({}, async () => {
      const connector = createWindchillConnectorAdapter();
      const catalog = await connector.catalog("2026-06-04T00:00:00.000Z");

      assert.equal(connector.manifest.sourceTypeId, "windchill-wrs");
      assert.deepEqual(
        connector.capabilityContracts?.find((contract) => contract.kind === "batch_sync")?.transactionTypes,
        ["snapshot"]
      );
      assert.equal(catalog.sources[0]?.id, "source-windchill-wrs-core");
      assert.equal(catalog.sources[0]?.status, "blocked");
      assert.equal(catalog.sources[0]?.authMode, "planned");
      assert.match(catalog.sources[0]?.health.summary ?? "", /base URL is not configured/);
      assert.equal(catalog.syncs.find((sync) => sync.id === "sync-windchill-wrs-coverage")?.mode, "batch");
      assert.equal(catalog.syncs.find((sync) => sync.id === "sync-windchill-wrs-coverage")?.transactionType, "snapshot");
      assert.deepEqual(
        catalog.syncs
          .filter((sync) => sync.id !== "sync-windchill-wrs-coverage")
          .map((sync) => [sync.id, sync.mode, sync.transactionType]),
        [
          ["sync-windchill-data-admin-metadata", "batch", "snapshot"],
          ["sync-windchill-parts-bom", "batch", "snapshot"],
          ["sync-windchill-documents-content", "batch", "snapshot"],
          ["sync-windchill-cad-relationships", "batch", "snapshot"],
          ["sync-windchill-change-traceability", "batch", "snapshot"],
          ["sync-windchill-principal-directory", "batch", "snapshot"]
        ]
      );
      assert.deepEqual(catalog.syncs[0]?.blockers, [
        "Set WINDCHILL_BASE_URL plus WINDCHILL_USERNAME and WINDCHILL_PASSWORD to enable the WRS connector."
      ]);

      const schema = await connector.sourceSchema?.("source-windchill-wrs-core");
      assert.equal(schema?.sourceName, "Windchill WRS/OData");
      assert.deepEqual(schema?.fields.map((field) => field.name), [
        "Domain",
        "Entity Sets",
        "Object Coverage",
        "Operations",
        "Status",
        "Endpoint",
        "Credential Scope",
        "Sync Target",
        "Notes"
      ]);
    });
  });

  it("keeps registry catalog materialization independent from a hanging endpoint", async () => {
    await withWindchillEnv({
      WINDCHILL_BASE_URL: "https://windchill.example.com",
      WINDCHILL_USERNAME: "svc",
      WINDCHILL_PASSWORD: "secret",
      PLATFORM_WINDCHILL_SOURCE_TIMEOUT_MS: "10"
    }, async () => {
      const originalFetch = globalThis.fetch;
      let fetchCount = 0;
      globalThis.fetch = ((_input, init) => new Promise<Response>((_resolve, reject) => {
        fetchCount += 1;
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      })) as typeof fetch;
      try {
        const connector = createWindchillConnectorAdapter();
        const catalog = await connector.catalog("2026-06-04T00:00:00.000Z");
        const source = catalog.sources.find((item) => item.id === "source-windchill-wrs-core");

        assert.equal(source?.id, "source-windchill-wrs-core");
        assert.equal(source?.status, "partial");
        assert.equal(source?.health.configured, true);
        assert.match(source?.health.summary ?? "", /connectivity is checked when the source is opened or tested/);
        assert.equal(fetchCount, 0);
        assert.equal(
          catalog.syncs.some((sync) => sync.sourceId === "source-windchill-wrs-core"),
          true
        );
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  });

  it("materializes configured registry topology without spending the adapter network budget", async () => {
    await withWindchillEnv({
      WINDCHILL_BASE_URL: "https://windchill-offline.example.com",
      WINDCHILL_USERNAME: "svc",
      WINDCHILL_PASSWORD: "secret",
      PLATFORM_WINDCHILL_SOURCE_TIMEOUT_MS: "10000"
    }, async () => {
      const originalFetch = globalThis.fetch;
      let fetchCount = 0;
      globalThis.fetch = ((_input, init) => new Promise<Response>((_resolve, reject) => {
        fetchCount += 1;
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      })) as typeof fetch;
      try {
        const startedAt = Date.now();
        const catalog = await createWindchillConnectorAdapter().catalog("2026-07-12T00:00:00.000Z");
        const elapsedMs = Date.now() - startedAt;

        assert.equal(catalog.sources[0]?.status, "partial");
        assert.equal(fetchCount, 0);
        assert.ok(elapsedMs < 100, `registry catalog performed external work: ${elapsedMs}ms`);
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  });

  it("does not replace a failed canonical health probe with another entity-set probe", async () => {
    await withWindchillEnv({
      WINDCHILL_BASE_URL: "https://windchill-health.example.com",
      WINDCHILL_USERNAME: "svc",
      WINDCHILL_PASSWORD: "secret",
      WINDCHILL_WRS_HEALTH_PATH: "Windchill/servlet/odata/DataAdmin/Containers?$top=1",
      WINDCHILL_WRS_DOMAINS: "DataAdmin,ProdMgmt"
    }, async () => {
      const originalFetch = globalThis.fetch;
      const requestedUrls: string[] = [];
      globalThis.fetch = (async (input) => {
        requestedUrls.push(String(input));
        return new Response("missing canonical health surface", { status: 404 });
      }) as typeof fetch;
      try {
        const connector = createWindchillConnectorAdapter();
        const response = await connector.testConnection?.({
          operation: "testConnection",
          connectorId: connector.manifest.id,
          sourceTypeId: connector.manifest.sourceTypeId
        });

        assert.equal(response?.status, "blocked");
        assert.equal(requestedUrls.length, 1);
        assert.match(requestedUrls[0] ?? "", /DataAdmin\/Containers/);
        assert.match(response?.diagnostics[0]?.message ?? "", /canonical health path/);
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  });

  it("keeps registry catalog reads free of external connectivity checks", async () => {
    await withWindchillEnv({
      WINDCHILL_BASE_URL: "https://windchill-cache.example.com",
      WINDCHILL_USERNAME: "svc",
      WINDCHILL_PASSWORD: "secret",
      WINDCHILL_WRS_DOMAINS: "ProdMgmt"
    }, async () => {
      const originalFetch = globalThis.fetch;
      let fetchCount = 0;
      let shouldTimeout = false;
      globalThis.fetch = (async (_input, init) => {
        fetchCount += 1;
        if (shouldTimeout) {
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
          });
        }
        return new Response([
          "<?xml version=\"1.0\"?>",
          "<Schema><EntityType><NavigationProperty Name=\"Uses\" /></EntityType><EntityContainer>",
          "<EntitySet Name=\"Parts\" EntityType=\"PTC.ProdMgmt.Part\" />",
          "</EntityContainer></Schema>"
        ].join(""), { status: 200 });
      }) as typeof fetch;
      try {
        const connector = createWindchillConnectorAdapter();
        const first = await connector.catalog("2026-06-04T00:00:00.000Z");
        const second = await connector.catalog("2026-06-04T00:00:01.000Z");
        const readyConnectionTest = await connector.testConnection?.({
          operation: "testConnection",
          connectorId: connector.manifest.id,
          sourceTypeId: connector.manifest.sourceTypeId
        });
        const catalogAfterReadyTest = await connector.catalog("2026-06-04T00:00:02.000Z");
        process.env.PLATFORM_WINDCHILL_SOURCE_TIMEOUT_MS = "10";
        shouldTimeout = true;
        const blockedConnectionTest = await connector.testConnection?.({
          operation: "testConnection",
          connectorId: connector.manifest.id,
          sourceTypeId: connector.manifest.sourceTypeId
        });
        const catalogAfterBlockedTest = await connector.catalog("2026-06-04T00:00:03.000Z");

        assert.equal(first.sources[0]?.status, "partial");
        assert.equal(second.sources[0]?.status, "partial");
        assert.equal(readyConnectionTest?.status, "ready");
        assert.equal(catalogAfterReadyTest.sources[0]?.status, "ready");
        assert.equal(catalogAfterReadyTest.agents[0]?.status, "ready");
        assert.equal(blockedConnectionTest?.status, "blocked");
        assert.equal(catalogAfterBlockedTest.sources[0]?.status, "blocked");
        assert.equal(catalogAfterBlockedTest.agents[0]?.status, "blocked");
        assert.equal(fetchCount, 3);
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  });

  it("treats the documented DataAdmin container and folder surfaces as ready", async () => {
    await withWindchillEnv({
      WINDCHILL_BASE_URL: "https://windchill-data-admin.example.com",
      WINDCHILL_USERNAME: "svc",
      WINDCHILL_PASSWORD: "secret",
      WINDCHILL_WRS_DOMAINS: "DataAdmin"
    }, async () => {
      const originalFetch = globalThis.fetch;
      globalThis.fetch = (async () => new Response([
        "<?xml version=\"1.0\"?>",
        "<Schema><EntityContainer>",
        "<EntitySet Name=\"Containers\" EntityType=\"PTC.DataAdmin.Container\" />",
        "<EntitySet Name=\"Folders\" EntityType=\"PTC.DataAdmin.Folder\" />",
        "</EntityContainer></Schema>"
      ].join(""), { status: 200 })) as typeof fetch;
      try {
        const connector = createWindchillConnectorAdapter();
        const plan = await connector.sync?.plan?.({
          operation: "planSync",
          connectorId: connector.manifest.id,
          sourceTypeId: connector.manifest.sourceTypeId,
          sourceId: "source-windchill-wrs-core",
          objectRefs: ["entityset:DataAdmin/Containers", "entityset:DataAdmin/Folders"],
          transactionType: "snapshot"
        });

        assert.equal(plan?.ok, true, JSON.stringify(plan));
        assert.deepEqual(plan?.plans[0]?.objectRefs, [
          "entityset:DataAdmin/Containers",
          "entityset:DataAdmin/Folders"
        ]);
        assert.deepEqual(plan?.plans[0]?.blockers, []);
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  });

  it("normalizes WRS endpoint paths, domains, and blocked credential state", async () => {
    await withWindchillEnv({
      WINDCHILL_BASE_URL: "https://windchill.example.com/",
      WINDCHILL_WRS_API_ROOT: "Windchill/servlet/odata",
      WINDCHILL_WRS_HEALTH_PATH: "Windchill/servlet/odata/DataAdmin/$metadata",
      WINDCHILL_WRS_DOMAINS: "DocMgmt, CustomDomain",
      WINDCHILL_PROJECT_IDS: "demo-manufacturing-ops, project-quality",
      PLATFORM_WINDCHILL_SOURCE_PREVIEW_LIMIT: "2"
    }, async () => {
      const config = windchillSourceConfig();
      const connector = createWindchillConnectorAdapter();
      const catalog = await connector.catalog("2026-06-04T00:00:00.000Z");
      const preview = await connector.sourcePreview?.("source-windchill-wrs-core", { limit: 5, fieldNames: ["Domain", "Endpoint"] });

      assert.equal(config.baseUrl, "https://windchill.example.com");
      assert.equal(config.publicEndpoint, "https://windchill.example.com/Windchill/servlet/odata");
      assert.equal(config.healthPath, "/Windchill/servlet/odata/DataAdmin/$metadata");
      assert.deepEqual(config.domains, ["DocMgmt", "CustomDomain"]);
      assert.deepEqual(config.projectIds, ["demo-manufacturing-ops", "project-quality"]);
        assert.equal(catalog.sources[0]?.status, "blocked");
      assert.equal(catalog.sources[0]?.projectBindings, undefined);
      assert.deepEqual(catalog.syncs.map((sync) => sync.id), [
        "sync-windchill-wrs-coverage",
        "sync-windchill-data-admin-metadata",
        "sync-windchill-parts-bom",
        "sync-windchill-documents-content",
        "sync-windchill-cad-relationships",
        "sync-windchill-change-traceability",
        "sync-windchill-principal-directory"
      ]);
      assert.deepEqual(
        catalog.syncs.find((sync) => sync.id === "sync-windchill-documents-content")?.objectRefs,
        []
      );
      assert.equal(
        catalog.syncs.find((sync) => sync.id === "sync-windchill-documents-content")?.transactionType,
        "snapshot"
      );
      assert.match(
        catalog.syncs.find((sync) => sync.id === "sync-windchill-documents-content")?.blockers[0] ?? "",
        /WINDCHILL_USERNAME and WINDCHILL_PASSWORD/
      );
      assert.equal(catalog.syncs[0]?.lastRunAt, undefined);
      assert.deepEqual(preview?.fields.map((field) => field.name), ["Domain", "Endpoint"]);
      assert.deepEqual(preview?.rows.map((row) => row[0]), ["DocMgmt", "CustomDomain"]);
      assert.equal(preview?.rows[0]?.[1], "https://windchill.example.com/Windchill/servlet/odata/DocMgmt");
    });
  });

  it("rejects duplicate, invalid, or oversized WRS domain configuration", async () => {
    await withWindchillEnv({ WINDCHILL_WRS_DOMAINS: "DocMgmt,DocMgmt" }, async () => {
      assert.throws(() => windchillSourceConfig(), /must not contain duplicates/);
    });
    await withWindchillEnv({ WINDCHILL_WRS_DOMAINS: "DocMgmt,invalid/domain" }, async () => {
      assert.throws(() => windchillSourceConfig(), /valid WRS domain identifiers/);
    });
    await withWindchillEnv({
      WINDCHILL_WRS_DOMAINS: Array.from({ length: 33 }, (_, index) => `Domain${index}`).join(",")
    }, async () => {
      assert.throws(() => windchillSourceConfig(), /between 1 and 32 entries/);
    });
  });

  it("passes abort signals into live WRS health probes", async () => {
    const originalFetch = globalThis.fetch;
    const controller = new AbortController();
    const signals: Array<AbortSignal | null | undefined> = [];
    globalThis.fetch = async (_url, init) => {
      signals.push(init?.signal);
      return new Response("<Schema><EntityContainer><EntitySet Name=\"Containers\" EntityType=\"PTC.DataAdmin.Container\" /></EntityContainer></Schema>", {
        status: 200,
        headers: { "content-type": "application/xml" }
      });
    };
    try {
      await withWindchillEnv({
        WINDCHILL_BASE_URL: "https://windchill.example.com",
        WINDCHILL_USERNAME: "source-user",
        WINDCHILL_PASSWORD: "source-password",
        WINDCHILL_WRS_DOMAINS: "DataAdmin"
      }, async () => {
        const connector = createWindchillConnectorAdapter();
        const response = await connector.testConnection?.({
          operation: "testConnection",
          connectorId: "platform.windchill",
          sourceTypeId: "windchill-wrs"
        }, {
          signal: controller.signal
        });

        assert.equal(response?.status, "ready");
        assert.deepEqual(signals, [controller.signal, controller.signal]);
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("blocks the source when canonical metadata health fails without probing another entity set", async () => {
    const originalFetch = globalThis.fetch;
    const urls: string[] = [];
    globalThis.fetch = async (url) => {
      urls.push(String(url));
      if (String(url).endsWith("/DataAdmin/$metadata")) {
        return new Response("Bad request", { status: 400 });
      }
      if (String(url).endsWith("/DataAdmin/Containers?$top=1")) {
        return new Response(JSON.stringify({
          value: [{
            ID: "OR:wt.inf.container.ExchangeContainer:5",
            Name: "Site"
          }]
        }), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
      return new Response("Not found", { status: 404 });
    };
    try {
      await withWindchillEnv({
        WINDCHILL_BASE_URL: "https://windchill.example.com",
        WINDCHILL_USERNAME: "source-user",
        WINDCHILL_PASSWORD: "source-password",
        WINDCHILL_WRS_HEALTH_PATH: "Windchill/servlet/odata/DataAdmin/$metadata",
        WINDCHILL_WRS_DOMAINS: "DataAdmin"
      }, async () => {
        const connector = createWindchillConnectorAdapter();
        const response = await connector.testConnection?.({
          operation: "testConnection",
          connectorId: "platform.windchill",
          sourceTypeId: "windchill-wrs"
        });

        assert.equal(response?.status, "blocked");
        assert.match(response?.summary ?? "", /not reachable/);
        assert.match(response?.diagnostics[0]?.message ?? "", /canonical health path/);
        assert.deepEqual(urls, [
          "https://windchill.example.com/Windchill/servlet/odata/DataAdmin/$metadata"
        ]);
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("discovers live Windchill domains and entity sets for source selection", async () => {
    const originalFetch = globalThis.fetch;
    const urls: string[] = [];
    globalThis.fetch = async (url) => {
      urls.push(String(url));
      return new Response(`
        <edmx:Edmx>
          <edmx:DataServices>
            <Schema>
              <EntityContainer>
                <EntitySet Name="Parts" />
                <EntitySet Name="PartUses" />
              </EntityContainer>
            </Schema>
          </edmx:DataServices>
        </edmx:Edmx>
      `, {
        status: 200,
        headers: { "content-type": "application/xml" }
      });
    };
    try {
      await withWindchillEnv({
        WINDCHILL_BASE_URL: "https://windchill.example.com",
        WINDCHILL_USERNAME: "source-user",
        WINDCHILL_PASSWORD: "source-password",
        WINDCHILL_WRS_DOMAINS: "ProdMgmt"
      }, async () => {
        const connector = createWindchillConnectorAdapter();
        const response = await connector.discoverSources?.({
          operation: "discoverSources",
          connectorId: "platform.windchill",
          sourceTypeId: "windchill-wrs"
        });

        assert.equal(response?.ok, true, JSON.stringify(response));
        assert.deepEqual(response?.sources.map((source) => source.objectRef), [
          "source-windchill-wrs-core",
          "domain:ProdMgmt",
          "entityset:ProdMgmt/Parts",
          "entityset:ProdMgmt/PartUses"
        ]);
        assert.deepEqual(response?.sources.map((source) => source.syncId), [
          "sync-windchill-wrs-coverage",
          "sync-windchill-parts-bom",
          "sync-windchill-parts-bom",
          "sync-windchill-parts-bom"
        ]);
        assert.equal(response?.sources[1]?.childCount, 2);
        assert.equal(response?.sources[2]?.metadata?.discovery, "metadata");
        assert.deepEqual(urls, [
          "https://windchill.example.com/Windchill/servlet/odata/ProdMgmt/$metadata"
        ]);
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("rejects source discovery instead of exposing profiled entity sets when metadata is unavailable", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response("metadata unavailable", { status: 503 });
    try {
      await withWindchillEnv({
        WINDCHILL_BASE_URL: "https://windchill.example.com",
        WINDCHILL_USERNAME: "source-user",
        WINDCHILL_PASSWORD: "source-password",
        WINDCHILL_WRS_DOMAINS: "ProdMgmt"
      }, async () => {
        const connector = createWindchillConnectorAdapter();
        await assert.rejects(
          async () => await connector.discoverSources!({
            operation: "discoverSources",
            connectorId: "platform.windchill",
            sourceTypeId: "windchill-wrs"
          }),
          /HTTP 503 for ProdMgmt\/\$metadata/
        );
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("rejects oversized metadata before buffering the upstream document", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response("<Schema />", {
      status: 200,
      headers: {
        "content-length": String(WINDCHILL_METADATA_MAX_RESPONSE_BYTES + 1),
        "content-type": "application/xml"
      }
    });
    try {
      await withWindchillEnv({
        WINDCHILL_BASE_URL: "https://windchill.example.com",
        WINDCHILL_USERNAME: "source-user",
        WINDCHILL_PASSWORD: "source-password",
        WINDCHILL_WRS_DOMAINS: "ProdMgmt"
      }, async () => {
        const connector = createWindchillConnectorAdapter();
        await assert.rejects(
          async () => await connector.discoverSources!({
            operation: "discoverSources",
            connectorId: "platform.windchill",
            sourceTypeId: "windchill-wrs"
          }),
          new RegExp(`metadata response exceeded ${WINDCHILL_METADATA_MAX_RESPONSE_BYTES} bytes`)
        );
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("previews domain entity sets from live metadata instead of a configured profile", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response([
      "<Schema><EntityContainer>",
      "<EntitySet Name=\"ManufacturerParts\" />",
      "<EntitySet Name=\"Parts\" />",
      "</EntityContainer></Schema>"
    ].join(""), { status: 200, headers: { "content-type": "application/xml" } });
    try {
      await withWindchillEnv({
        WINDCHILL_BASE_URL: "https://windchill.example.com",
        WINDCHILL_USERNAME: "source-user",
        WINDCHILL_PASSWORD: "source-password",
        WINDCHILL_WRS_DOMAINS: "ProdMgmt"
      }, async () => {
        const connector = createWindchillConnectorAdapter();
        const response = await connector.previewRecords?.({
          operation: "previewRecords",
          connectorId: "platform.windchill",
          sourceTypeId: "windchill-wrs",
          objectRef: "domain:ProdMgmt",
          limit: 10
        });

        assert.equal(response?.ok, true);
        assert.deepEqual(response?.rows.map((row) => row[1]), ["ManufacturerParts", "Parts"]);
        assert.deepEqual(response?.rows.map((row) => row[2]), [
          "entityset:ProdMgmt/ManufacturerParts",
          "entityset:ProdMgmt/Parts"
        ]);
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("rejects entity previews instead of converting upstream failures into empty successful data", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response("entity read unavailable", { status: 502 });
    try {
      await withWindchillEnv({
        WINDCHILL_BASE_URL: "https://windchill.example.com",
        WINDCHILL_USERNAME: "source-user",
        WINDCHILL_PASSWORD: "source-password"
      }, async () => {
        const connector = createWindchillConnectorAdapter();
        await assert.rejects(
          async () => await connector.previewRecords!({
            operation: "previewRecords",
            connectorId: "platform.windchill",
            sourceTypeId: "windchill-wrs",
            objectRef: "entityset:ProdMgmt/Parts",
            limit: 10
          }),
          (error: unknown) => {
            assert.equal((error as { status?: number }).status, 502);
            assert.equal(
              (error as { details?: { code?: string; upstreamStatus?: number } }).details?.code,
              "WINDCHILL_OBJECT_SURFACE_UNAVAILABLE"
            );
            assert.equal(
              (error as { details?: { upstreamStatus?: number } }).details?.upstreamStatus,
              502
            );
            assert.match((error as Error).message, /HTTP 502 for ProdMgmt\/Parts/);
            return true;
          }
        );
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("rejects oversized entity pages before buffering the upstream response", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response("{}", {
      status: 200,
      headers: {
        "content-length": String(WINDCHILL_ENTITY_PAGE_MAX_RESPONSE_BYTES + 1),
        "content-type": "application/json"
      }
    });
    try {
      await withWindchillEnv({
        WINDCHILL_BASE_URL: "https://windchill.example.com",
        WINDCHILL_USERNAME: "source-user",
        WINDCHILL_PASSWORD: "source-password"
      }, async () => {
        const connector = createWindchillConnectorAdapter();
        await assert.rejects(
          async () => await connector.previewRecords!({
            operation: "previewRecords",
            connectorId: "platform.windchill",
            sourceTypeId: "windchill-wrs",
            objectRef: "entityset:ProdMgmt/Parts",
            limit: 10
          }),
          new RegExp(`exceeded ${WINDCHILL_ENTITY_PAGE_MAX_RESPONSE_BYTES} bytes`)
        );
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("stops chunked entity pages when their accumulated size exceeds the limit", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(WINDCHILL_ENTITY_PAGE_MAX_RESPONSE_BYTES));
        controller.enqueue(new Uint8Array(1));
        controller.close();
      }
    }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
    try {
      await withWindchillEnv({
        WINDCHILL_BASE_URL: "https://windchill.example.com",
        WINDCHILL_USERNAME: "source-user",
        WINDCHILL_PASSWORD: "source-password"
      }, async () => {
        const connector = createWindchillConnectorAdapter();
        await assert.rejects(
          async () => await connector.previewRecords!({
            operation: "previewRecords",
            connectorId: "platform.windchill",
            sourceTypeId: "windchill-wrs",
            objectRef: "entityset:ProdMgmt/Parts",
            limit: 10
          }),
          new RegExp(`exceeded ${WINDCHILL_ENTITY_PAGE_MAX_RESPONSE_BYTES} bytes`)
        );
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("derives per-sync readiness from live WRS metadata coverage", async () => {
    const originalFetch = globalThis.fetch;
    let completePartsCoverage = false;
    globalThis.fetch = async (url) => {
      const entitySets = String(url).includes("/ProdMgmt/$metadata")
        ? completePartsCoverage
          ? ["Parts", "PartUses", "PartAlternates", "PartRepresentations"]
          : ["Parts"]
        : ["Containers"];
      return new Response(`
        <edmx:Edmx>
          <edmx:DataServices>
            <Schema>
              <EntityType>
              </EntityType>
              <EntityContainer>
                ${entitySets.map((name) => `<EntitySet Name="${name}" />`).join("")}
              </EntityContainer>
            </Schema>
          </edmx:DataServices>
        </edmx:Edmx>
      `, {
        status: 200,
        headers: { "content-type": "application/xml" }
      });
    };
    try {
      await withWindchillEnv({
        WINDCHILL_BASE_URL: "https://windchill.example.com",
        WINDCHILL_USERNAME: "source-user",
        WINDCHILL_PASSWORD: "source-password",
        WINDCHILL_WRS_DOMAINS: "ProdMgmt"
      }, async () => {
        const connector = createWindchillConnectorAdapter();
        const catalog = await connector.catalog("2026-06-04T00:00:00.000Z");
        assert.equal(catalog.sources[0]?.status, "partial");

        const scopedPartsPlan = await connector.sync?.plan?.({
          operation: "planSync",
          connectorId: "platform.windchill",
          sourceTypeId: "windchill-wrs",
          sourceId: "source-windchill-wrs-core",
          objectRefs: ["entityset:ProdMgmt/Parts"],
          transactionType: "snapshot"
        });
        assert.equal(scopedPartsPlan?.ok, true, JSON.stringify(scopedPartsPlan));
        assert.deepEqual(scopedPartsPlan?.plans[0]?.objectRefs, ["entityset:ProdMgmt/Parts"]);
        assert.deepEqual(scopedPartsPlan?.plans[0]?.blockers, []);
        const partiallyReadyCatalog = await connector.catalog("2026-06-04T00:00:01.000Z");
        const partiallyReadyParts = partiallyReadyCatalog.syncs.find((sync) => sync.id === "sync-windchill-parts-bom");
        assert.equal(partiallyReadyParts?.status, "partial");
        assert.deepEqual(partiallyReadyParts?.objectRefs, ["entityset:ProdMgmt/Parts"]);
        assert.deepEqual(partiallyReadyParts?.blockers, []);

        const unavailablePartUsesPlan = await connector.sync?.plan?.({
          operation: "planSync",
          connectorId: "platform.windchill",
          sourceTypeId: "windchill-wrs",
          sourceId: "source-windchill-wrs-core",
          objectRefs: ["entityset:ProdMgmt/PartUses"],
          transactionType: "snapshot"
        });
        assert.equal(unavailablePartUsesPlan?.ok, false);
        assert.deepEqual(unavailablePartUsesPlan?.plans[0]?.objectRefs, []);
        assert.match(unavailablePartUsesPlan?.plans[0]?.blockers[0] ?? "", /PartUses/);

        const preview = await connector.sourcePreview?.("source-windchill-wrs-core");
        const previewFields = preview?.fields.map((field) => field.name) ?? [];
        const previewRow = Object.fromEntries(previewFields.map((field, index) => [field, preview?.rows[0]?.[index]]));
        assert.equal(previewRow.Domain, "ProdMgmt");
        assert.equal(previewRow["Entity Sets"], "Parts");
        assert.equal(previewRow.Status, "partial");
        assert.match(String(previewRow.Notes), /Required WRS surfaces not exposed: PartUses, PartAlternates, PartRepresentations/);

        completePartsCoverage = true;
        const readyPlan = await connector.sync?.plan?.({
          operation: "planSync",
          connectorId: "platform.windchill",
          sourceTypeId: "windchill-wrs",
          sourceId: "source-windchill-wrs-core",
          objectRefs: [
            "entityset:ProdMgmt/Parts",
            "entityset:ProdMgmt/PartUses",
            "entityset:ProdMgmt/PartAlternates",
            "entityset:ProdMgmt/PartRepresentations"
          ],
          transactionType: "snapshot"
        });
        assert.equal(readyPlan?.ok, true, JSON.stringify(readyPlan));
        assert.deepEqual(readyPlan?.plans[0]?.blockers, []);
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("plans profile syncs from selected Windchill WRS object refs", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url) => String(url).toLowerCase().includes("metadata") ? new Response(`
      <edmx:Edmx xmlns:edmx="http://docs.oasis-open.org/odata/ns/edmx">
        <edmx:DataServices>
          <Schema xmlns="http://docs.oasis-open.org/odata/ns/edm" Namespace="PrincipalMgmt">
            <EntityContainer Name="PrincipalMgmt">
              <EntitySet Name="Users" EntityType="PrincipalMgmt.User" />
              <EntitySet Name="Groups" EntityType="PrincipalMgmt.Group" />
              <EntitySet Name="LicenseGroups" EntityType="PrincipalMgmt.LicenseGroup" />
              <EntitySet Name="Principals" EntityType="PrincipalMgmt.Principal" />
            </EntityContainer>
          </Schema>
        </edmx:DataServices>
      </edmx:Edmx>
    `, {
      status: 200,
      headers: { "content-type": "application/xml" }
    }) : new Response(JSON.stringify({ value: [{ Name: "principal" }] }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
    try {
      await withWindchillEnv({
        WINDCHILL_BASE_URL: "https://windchill.example.com",
        WINDCHILL_USERNAME: "source-user",
        WINDCHILL_PASSWORD: "source-password",
        WINDCHILL_WRS_DOMAINS: "PrincipalMgmt"
      }, async () => {
        const connector = createWindchillConnectorAdapter();
        const response = await connector.sync?.plan?.({
          operation: "planSync",
          connectorId: "platform.windchill",
          sourceTypeId: "windchill-wrs",
          sourceId: "source-windchill-wrs-core",
          objectRefs: ["entityset:PrincipalMgmt/Users"],
          transactionType: "snapshot"
        });

        assert.equal(response?.ok, true, JSON.stringify(response));
        assert.deepEqual(response?.diagnostics, []);
        assert.deepEqual(response?.plans.map((plan) => plan.syncId), ["sync-windchill-principal-directory"]);
        assert.equal(response?.plans[0]?.sourceId, "source-windchill-wrs-core");
        assert.equal(response?.plans[0]?.target, "Users, groups, license groups, and principals");
        assert.deepEqual(response?.plans[0]?.objectRefs, ["entityset:PrincipalMgmt/Users"]);
        assert.deepEqual(response?.plans[0]?.blockers, []);
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("rejects APPEND planning and execution before any source or artifact I/O", async () => {
    const originalFetch = globalThis.fetch;
    let sourceCalls = 0;
    let artifactWrites = 0;
    globalThis.fetch = async () => {
      sourceCalls += 1;
      throw new Error("incremental source I/O must not be reached");
    };
    try {
      await withWindchillEnv({
        WINDCHILL_BASE_URL: "https://windchill.example.com",
        WINDCHILL_USERNAME: "source-user",
        WINDCHILL_PASSWORD: "source-password",
        WINDCHILL_WRS_DOMAINS: "ProdMgmt"
      }, async () => {
        const connector = createWindchillConnectorAdapter();
        const plan = await connector.sync?.plan?.({
          operation: "planSync",
          connectorId: "platform.windchill",
          sourceTypeId: "windchill-wrs",
          sourceId: "source-windchill-wrs-core",
          objectRefs: ["entityset:ProdMgmt/Parts"],
          transactionType: "append"
        });
        const run = await connector.sync?.run?.({
          operation: "runSync",
          connectorId: "platform.windchill",
          sourceTypeId: "windchill-wrs",
          sourceId: "source-windchill-wrs-core",
          syncIds: ["sync-windchill-parts-bom"],
          objectRefs: ["entityset:ProdMgmt/Parts"],
          transactionType: "append",
          checkpointBefore: "checkpoint-before",
          dryRun: false
        }, {
          artifactStore: {
            writeRows: async () => {
              artifactWrites += 1;
              throw new Error("incremental artifact I/O must not be reached");
            },
            readRows: async function* () {
              throw new Error("incremental artifact I/O must not be reached");
            }
          }
        });

        assert.equal(plan?.ok, false);
        assert.equal(plan?.plans[0]?.transactionType, "append");
        assert.match(plan?.plans[0]?.blockers.join(" ") ?? "", /dedicated immutable append log/u);
        assert.equal(run?.ok, false);
        assert.equal(run?.diagnostics[0]?.code, "windchill.wrs.incremental_unavailable");
        assert.equal(run?.runs[0]?.status, "blocked");
        assert.equal(run?.runs[0]?.transactionType, "append");
        assert.equal(run?.runs[0]?.checkpointBefore, "checkpoint-before");
        assert.deepEqual(run?.runs[0]?.artifacts, []);
        assert.equal(sourceCalls, 0);
        assert.equal(artifactWrites, 0);
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
  it("reports zero-row Windchill SNAPSHOT syncs as completed empty snapshots", async () => {
    const originalFetch = globalThis.fetch;
    const urls: string[] = [];
    globalThis.fetch = async (url) => {
      urls.push(String(url));
      return new Response(JSON.stringify({ value: [] }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    };
    try {
      await withWindchillEnv({
        WINDCHILL_BASE_URL: "https://windchill.example.com",
        WINDCHILL_USERNAME: "source-user",
        WINDCHILL_PASSWORD: "source-password",
        PLATFORM_WINDCHILL_SOURCE_PREVIEW_LIMIT: "2",
        PLATFORM_WINDCHILL_SOURCE_SYNC_PAGE_SIZE: "2"
      }, async () => {
        const connector = createWindchillConnectorAdapter();
        const response = await connector.sync?.run?.({
          operation: "runSync",
          connectorId: "platform.windchill",
          sourceTypeId: "windchill-wrs",
          sourceId: "source-windchill-wrs-core",
          syncIds: ["sync-windchill-parts-bom"],
          objectRefs: ["entityset:ProdMgmt/Parts"],
          transactionType: "snapshot",
          dryRun: false
        }, { artifactStore: capturingArtifactStore([]) });

        assert.deepEqual(urls, [
          "https://windchill.example.com/Windchill/servlet/odata/ProdMgmt/Parts?$top=2"
        ]);
        assert.equal(response?.runs[0]?.mode, "batch");
        assert.equal(response?.runs[0]?.transactionType, "snapshot");
        assert.equal(response?.runs[0]?.rows, 0);
        assert.equal(response?.runs[0]?.artifacts?.[0]?.rowCount, 0);
        assert.equal(
          response?.runs[0]?.detail,
          "Windchill WRS sync completed; no rows were returned for the selected object references."
        );
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("paginates complete Windchill SNAPSHOT collections into snapshot artifacts", async () => {
    const originalFetch = globalThis.fetch;
    const urls: string[] = [];
    globalThis.fetch = async (url) => {
      urls.push(String(url));
      const secondPage = String(url).includes("$skip=2");
      const payload = secondPage
        ? { value: [{ ID: "part-3", Number: "P-003" }] }
        : {
            value: [{ ID: "part-1", Number: "P-001" }, { ID: "part-2", Number: "P-002" }],
            "@odata.nextLink": "https://windchill.example.com/Windchill/servlet/odata/ProdMgmt/Parts?$top=2&$skip=2"
          };
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    };
    try {
      await withWindchillEnv({
        WINDCHILL_BASE_URL: "https://windchill.example.com",
        WINDCHILL_USERNAME: "source-user",
        WINDCHILL_PASSWORD: "source-password",
        PLATFORM_WINDCHILL_SOURCE_PREVIEW_LIMIT: "2",
        PLATFORM_WINDCHILL_SOURCE_SYNC_PAGE_SIZE: "2"
      }, async () => {
        const connector = createWindchillConnectorAdapter();
        const writtenArtifacts: DataConnectionConnectorArtifactRow[][] = [];
        const response = await connector.sync?.run?.({
          operation: "runSync",
          connectorId: "platform.windchill",
          sourceTypeId: "windchill-wrs",
          sourceId: "source-windchill-wrs-core",
          syncIds: ["sync-windchill-parts-bom"],
          objectRefs: ["entityset:ProdMgmt/Parts"],
          transactionType: "snapshot",
          dryRun: false
        }, { artifactStore: capturingArtifactStore(writtenArtifacts) });

        assert.deepEqual(urls, [
          "https://windchill.example.com/Windchill/servlet/odata/ProdMgmt/Parts?$top=2",
          "https://windchill.example.com/Windchill/servlet/odata/ProdMgmt/Parts?$top=2&$skip=2"
        ]);
        assert.equal(response?.runs[0]?.rows, 3);
        assert.equal(response?.runs[0]?.artifacts?.[0]?.kind, "snapshot_table");
        assert.equal(response?.runs[0]?.artifacts?.[0]?.rowCount, 3);
        assert.equal(response?.runs[0]?.artifacts?.[0]?.truncated, false);
        assert.match(response?.runs[0]?.artifacts?.[0]?.artifactId ?? "", /:snapshot$/);
        assert.equal(response?.runs[0]?.artifacts?.[0]?.rows, undefined);
        assert.equal(response?.runs[0]?.artifacts?.[0]?.rowDataReference?.rowCount, 3);
        assert.equal(writtenArtifacts[0]?.length, 3);
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("materializes coverage sync rows only from live WRS metadata", async () => {
    const originalFetch = globalThis.fetch;
    const urls: string[] = [];
    globalThis.fetch = async (url) => {
      urls.push(String(url));
      return new Response([
        "<?xml version=\"1.0\"?>",
        "<Schema><EntityType><NavigationProperty Name=\"Uses\" /></EntityType><EntityContainer>",
        "<EntitySet Name=\"Parts\" EntityType=\"PTC.ProdMgmt.Part\" />",
        "</EntityContainer></Schema>"
      ].join(""), { status: 200, headers: { "content-type": "application/xml" } });
    };
    try {
      await withWindchillEnv({
        WINDCHILL_BASE_URL: "https://windchill.example.com",
        WINDCHILL_USERNAME: "source-user",
        WINDCHILL_PASSWORD: "source-password",
        WINDCHILL_WRS_DOMAINS: "ProdMgmt"
      }, async () => {
        const connector = createWindchillConnectorAdapter();
        const response = await connector.sync?.run?.({
          operation: "runSync",
          connectorId: "platform.windchill",
          sourceTypeId: "windchill-wrs",
          sourceId: "source-windchill-wrs-core",
          syncIds: ["sync-windchill-wrs-coverage"],
          objectRefs: ["source-windchill-wrs-core"],
          transactionType: "snapshot",
          dryRun: false
        });

        const artifact = response?.runs[0]?.artifacts?.[0];
        const entitySetsIndex = artifact?.fields?.findIndex((field) => field.name === "Entity Sets") ?? -1;
        const notesIndex = artifact?.fields?.findIndex((field) => field.name === "Notes") ?? -1;
        assert.equal(response?.ok, true);
        assert.equal(response?.runs[0]?.status, "completed");
        assert.equal(artifact?.rowCount, 1);
        assert.equal(artifact?.rows?.[0]?.[entitySetsIndex], "Parts");
        assert.match(artifact?.rows?.[0]?.[notesIndex] ?? "", /Live WRS metadata exposed: Parts/);
        assert.doesNotMatch(artifact?.rows?.[0]?.[notesIndex] ?? "", /configured connector profile/i);
        assert.equal(urls.some((url) => url.endsWith("/ProdMgmt/$metadata")), true);
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("blocks coverage syncs instead of publishing configured-profile rows when live metadata is unavailable", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url) => String(url).endsWith("/ProdMgmt/$metadata")
      ? new Response("metadata unavailable", { status: 503 })
      : new Response("<Schema />", { status: 200, headers: { "content-type": "application/xml" } });
    try {
      await withWindchillEnv({
        WINDCHILL_BASE_URL: "https://windchill.example.com",
        WINDCHILL_USERNAME: "source-user",
        WINDCHILL_PASSWORD: "source-password",
        WINDCHILL_WRS_DOMAINS: "ProdMgmt"
      }, async () => {
        const connector = createWindchillConnectorAdapter();
        const response = await connector.sync?.run?.({
          operation: "runSync",
          connectorId: "platform.windchill",
          sourceTypeId: "windchill-wrs",
          sourceId: "source-windchill-wrs-core",
          syncIds: ["sync-windchill-wrs-coverage"],
          objectRefs: ["source-windchill-wrs-core"],
          transactionType: "snapshot",
          dryRun: false
        });

        assert.equal(response?.ok, false);
        assert.equal(response?.runs[0]?.status, "blocked");
        assert.equal(response?.runs[0]?.rows, 0);
        assert.deepEqual(response?.runs[0]?.artifacts, []);
        assert.match(response?.runs[0]?.blockers.join(" ") ?? "", /Live WRS metadata is unavailable for ProdMgmt/);
        assert.equal(response?.diagnostics.every((diagnostic) => diagnostic.code === "windchill.wrs.coverage_unavailable"), true);
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("does not restore the retired inline connector-service sync path", async () => {
    await withWindchillEnv({
      WINDCHILL_CONNECTOR_SERVICE_URL: "http://127.0.0.1:1"
    }, async () => {
      assert.throws(
        () => createWindchillConnectorAdapter(),
        /inline artifact protocol is not bounded/u
      );
    });
  });
});

function capturingArtifactStore(
  writes: DataConnectionConnectorArtifactRow[][]
): DataConnectionConnectorArtifactStore {
  return {
    writeRows: async ({ rows }) => {
      const captured: DataConnectionConnectorArtifactRow[] = [];
      for await (const row of rows) captured.push(row);
      writes.push(captured);
      return {
        kind: "platform_blob_ndjson_rows",
        version: 1,
        blobRef: `test-windchill-artifact-${writes.length}`,
        sha256: String(writes.length).padStart(64, "0"),
        sizeBytes: captured.length,
        rowCount: captured.length,
        mediaType: "application/x-ndjson",
        encoding: "utf-8"
      };
    },
    readRows: async function* () {
      throw new Error("capturing Windchill artifact store is write-only");
    }
  };
}
