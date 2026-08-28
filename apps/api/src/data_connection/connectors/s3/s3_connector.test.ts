import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createS3ConnectorAdapter } from "../built_in.js";
import { s3DataConnectionConnectorCatalog } from "./s3_connector_catalog.js";
import { listObjects, objectPreviewSample, S3_OBJECT_PREVIEW_MAX_BYTES, s3Health } from "./s3_connector_client.js";
import { s3SourceConfig, s3SourceConfigState } from "./s3_connector_config.js";

const S3_ENV_KEYS = [
  "PLATFORM_S3_SOURCE_ENDPOINT",
  "S3_SOURCE_ENDPOINT",
  "PLATFORM_S3_SOURCE_REGION",
  "S3_SOURCE_REGION",
  "PLATFORM_S3_SOURCE_BUCKET",
  "S3_SOURCE_BUCKET",
  "PLATFORM_S3_SOURCE_PREFIX",
  "S3_SOURCE_PREFIX",
  "PLATFORM_S3_SOURCE_ACCESS_KEY_ID",
  "S3_SOURCE_ACCESS_KEY_ID",
  "PLATFORM_S3_SOURCE_SECRET_ACCESS_KEY",
  "S3_SOURCE_SECRET_ACCESS_KEY",
  "PLATFORM_S3_SOURCE_FORCE_PATH_STYLE",
  "S3_SOURCE_FORCE_PATH_STYLE",
  "PLATFORM_S3_SOURCE_PREVIEW_LIMIT",
  "S3_SOURCE_PREVIEW_LIMIT"
];

async function withS3Env<T>(overrides: Record<string, string>, run: () => Promise<T>): Promise<T> {
  const original = new Map(S3_ENV_KEYS.map((key) => [key, process.env[key]]));
  try {
    for (const key of S3_ENV_KEYS) delete process.env[key];
    for (const [key, value] of Object.entries(overrides)) process.env[key] = value;
    return await run();
  } finally {
    for (const key of S3_ENV_KEYS) {
      const value = original.get(key);
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

describe("s3 data connection connector", () => {
  it("stays unconfigured without inventing a local endpoint, bucket, or credentials", async () => {
    await withS3Env({}, async () => {
      const state = s3SourceConfigState();
      assert.equal(state.configured, false);
      assert.equal(state.config.endpoint, "");
      assert.equal(state.config.bucket, "");
      assert.match(state.diagnostic ?? "", /endpoint, region, and bucket require explicit/i);
      assert.throws(() => s3SourceConfig(), /explicit connector configuration/i);

      const catalog = await createS3ConnectorAdapter().catalog("2026-06-04T00:00:00.000Z");
      assert.equal(catalog.sources[0]?.status, "blocked");
      assert.equal(catalog.sources[0]?.endpoint, undefined);
      assert.equal(catalog.sources[0]?.health.configured, false);
    });
  });

  it("rejects incomplete credentials and insecure remote endpoints", async () => {
    await withS3Env({
      PLATFORM_S3_SOURCE_ENDPOINT: "https://storage.example.com",
      PLATFORM_S3_SOURCE_REGION: "us-east-1",
      PLATFORM_S3_SOURCE_BUCKET: "project-bucket",
      PLATFORM_S3_SOURCE_ACCESS_KEY_ID: "access-key"
    }, async () => {
      assert.throws(() => s3SourceConfig(), /explicit connector access key credentials/i);
    });
    await withS3Env({
      PLATFORM_S3_SOURCE_ENDPOINT: "http://localhost.attacker.example:9000",
      PLATFORM_S3_SOURCE_REGION: "us-east-1",
      PLATFORM_S3_SOURCE_BUCKET: "project-bucket",
      PLATFORM_S3_SOURCE_ACCESS_KEY_ID: "access-key",
      PLATFORM_S3_SOURCE_SECRET_ACCESS_KEY: "secret-key"
    }, async () => {
      assert.throws(() => s3SourceConfig(), /requires HTTPS/i);
    });
    await withS3Env({
      PLATFORM_S3_SOURCE_ENDPOINT: "https://user:secret@storage.example.com",
      PLATFORM_S3_SOURCE_REGION: "us-east-1",
      PLATFORM_S3_SOURCE_BUCKET: "project-bucket",
      PLATFORM_S3_SOURCE_ACCESS_KEY_ID: "access-key",
      PLATFORM_S3_SOURCE_SECRET_ACCESS_KEY: "secret-key"
    }, async () => {
      assert.throws(() => s3SourceConfig(), /must not embed credentials/i);
    });
  });

  it("keeps unknown source ids out of live S3 snapshot loading", async () => {
    await withS3Env({}, async () => {
      const connector = createS3ConnectorAdapter();

      assert.equal(connector.manifest.sourceTypeId, "amazon-s3");
      assert.equal(await connector.sourceSchema?.("unknown-source"), null);
      assert.equal(await connector.sourcePreview?.("unknown-source"), null);
    });
  });

  it("applies configured endpoint, bucket, prefix, and preview settings", async () => {
    await withS3Env({
      PLATFORM_S3_SOURCE_ENDPOINT: "https://storage.example.com/",
      PLATFORM_S3_SOURCE_REGION: "cn-north-1",
      PLATFORM_S3_SOURCE_BUCKET: "project-bucket",
      PLATFORM_S3_SOURCE_PREFIX: "snapshots/",
      PLATFORM_S3_SOURCE_FORCE_PATH_STYLE: "false",
      PLATFORM_S3_SOURCE_PREVIEW_LIMIT: "7",
      PLATFORM_S3_SOURCE_ACCESS_KEY_ID: "access-key",
      PLATFORM_S3_SOURCE_SECRET_ACCESS_KEY: "secret-key"
    }, async () => {
      const config = s3SourceConfig();

      assert.equal(config.publicEndpoint, "https://storage.example.com/project-bucket/snapshots/");
      assert.equal(config.region, "cn-north-1");
      assert.equal(config.bucket, "project-bucket");
      assert.equal(config.prefix, "snapshots/");
      assert.equal(config.forcePathStyle, false);
      assert.equal(config.previewLimit, 7);
      assert.equal(config.authMode, "basic");
    });
  });

  it("does not expose local S3-compatible endpoint metadata in the catalog", () => {
    const catalog = s3DataConnectionConnectorCatalog("2026-06-04T00:00:00.000Z", {
      endpoint: "http://127.0.0.1:9000",
      publicEndpoint: "http://127.0.0.1:9000/foundry-platform-demo/foundry/source/",
      region: "us-east-1",
      bucket: "foundry-platform-demo",
      prefix: "foundry/source/",
      forcePathStyle: true,
      previewLimit: 25,
      authMode: "basic"
    }, {
      status: "ready",
      configured: true,
      summary: "S3-compatible object storage endpoint is reachable; configured prefix preview is available.",
      diagnostics: ["Configured bucket scope", "Configured prefix scope"],
      rowCount: 1
    });

    assert.equal(catalog.sources[0]?.endpoint, "Configured at runtime");
    assert.equal(catalog.agents[0]?.host, "Configured at runtime");
    assert.deepEqual(catalog.agents[0]?.diagnostics, ["Configured bucket scope", "Configured prefix scope"]);
  });

  it("marks object listings as truncated when the configured sample limit is reached", async () => {
    const client = {
      send: async (command: { input?: { MaxKeys?: number; ContinuationToken?: string } }) => {
        assert.equal(command.input?.MaxKeys, 1000);
        assert.equal(command.input?.ContinuationToken, undefined);
        return {
          Contents: Array.from({ length: 1000 }, (_, index) => ({
            Key: `sample-${String(index).padStart(4, "0")}.csv`
          })),
          IsTruncated: true,
          NextContinuationToken: "page-two"
        };
      }
    };

    const listing = await listObjects(client as never, {
      endpoint: "https://storage.example.com",
      publicEndpoint: "https://storage.example.com/bucket/prefix/",
      region: "us-east-1",
      bucket: "bucket",
      prefix: "prefix/",
      forcePathStyle: true,
      previewLimit: 25,
      authMode: "basic"
    }, 1000);

    assert.equal(listing.objects.length, 1000);
    assert.equal(listing.truncated, true);
    assert.equal(listing.nextContinuationToken, "page-two");
  });

  it("stops a range-ignoring S3 endpoint before an object preview can accumulate", async () => {
    let chunksRead = 0;
    let iteratorClosed = false;
    const body = async function* () {
      try {
        for (;;) {
          chunksRead += 1;
          yield new Uint8Array(1_024);
        }
      } finally {
        iteratorClosed = true;
      }
    };
    const client = { send: async () => ({ Body: body() }) };
    const sample = await objectPreviewSample(client as never, {
      endpoint: "https://storage.example.com",
      publicEndpoint: "https://storage.example.com/bucket/prefix/",
      region: "us-east-1",
      bucket: "bucket",
      prefix: "prefix/",
      forcePathStyle: true,
      previewLimit: 25,
      authMode: "basic"
    }, { Key: "range-ignored.csv" });

    assert.match(sample.preview, new RegExp(`Preview unavailable: S3 object preview exceeded ${S3_OBJECT_PREVIEW_MAX_BYTES} bytes`));
    assert.equal(chunksRead, 3);
    assert.equal(iteratorClosed, true);
  });
});
