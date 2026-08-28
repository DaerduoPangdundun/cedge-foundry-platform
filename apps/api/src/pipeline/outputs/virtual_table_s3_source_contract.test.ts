import { describe, expect, it } from "vitest";
import { PLATFORM_DATA_CONNECTION_SOURCE_TYPE_DEFINITIONS } from "../../data_connection/catalog/source_type_definitions.js";
import { createS3ConnectorAdapter } from "../../data_connection/connectors/built_in.js";
import { sourceTypesWithRuntimeEvidence } from "../../data_connection/connectors/registry_builder.js";
import { s3DataConnectionConnectorCatalog } from "../../data_connection/connectors/s3/s3_connector_catalog.js";

describe("Pipeline S3 Virtual Table source contract", () => {
  it("derives writer readiness from loaded runtime evidence, not catalog wording", () => {
    const sourceType = PLATFORM_DATA_CONNECTION_SOURCE_TYPE_DEFINITIONS.find(({ id }) => id === "amazon-s3")!;
    const projected = sourceTypesWithRuntimeEvidence([sourceType], [createS3ConnectorAdapter()])[0]!;
    expect(projected.effectiveCapabilities).toContain("virtual_table");
    expect(projected.capabilityContracts).toContainEqual(expect.objectContaining({
      kind: "virtual_table",
      workerTypes: ["foundry_worker"],
      targetKinds: ["virtual_table"]
    }));
  });

  it("publishes explicit export and Pipeline-import settings on the configured source", () => {
    const catalog = s3DataConnectionConnectorCatalog("2026-08-01T00:00:00.000Z", {
      endpoint: "https://s3.example.com",
      publicEndpoint: "https://s3.example.com/exports/governed",
      region: "ap-southeast-1",
      bucket: "exports",
      prefix: "governed",
      accessKeyId: "redacted",
      secretAccessKey: "redacted",
      forcePathStyle: false,
      previewLimit: 25,
      authMode: "basic"
    }, { status: "ready", configured: true, summary: "ready", diagnostics: [] });
    expect(catalog.sources[0]?.codeImport).toMatchObject({
      allowPipelineImport: true,
      enableExports: true
    });
  });
});
