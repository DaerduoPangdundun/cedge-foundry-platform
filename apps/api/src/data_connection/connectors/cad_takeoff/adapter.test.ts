import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createCadTakeoffConnectorAdapter, cadTakeoffConnectorManifest } from "./adapter.js";
import { cadTakeoffConnectorCatalog } from "./catalog.js";
import { cadTakeoffConnectorConfig } from "./config.js";

describe("open-source CAD API connector adapter", () => {
  it("registers an isolated read-only heavy connector", async () => {
    const original = process.env.CAD_CONNECTOR_SERVICE_URL;
    process.env.CAD_CONNECTOR_SERVICE_URL = "http://127.0.0.1:8795";
    try {
      const adapter = createCadTakeoffConnectorAdapter();
      const catalog = await adapter.catalog("2026-08-12T00:00:00.000Z");
      assert.equal(adapter.manifest.id, "platform.cad-takeoff-open-source");
      assert.equal(adapter.manifest.runtime.placement, "connector_service");
      assert.equal(adapter.manifest.operations.includes("writeBackRecords"), false);
      assert.equal(catalog.sources[0]?.kind, "cad-drawing-open-source");
      assert.equal(catalog.syncs[0]?.materializationTarget?.kind, "dataset");
      assert.equal(catalog.syncs.some((sync) => sync.id === "sync-cad-takeoff-summary"), true);
      assert.equal(catalog.sources[0]?.syncIds.includes("sync-cad-takeoff-summary"), true);
      assert.equal(adapter.manifest.capabilities.includes("quantity_primitive_extraction"), true);
      assert.equal(adapter.manifest.capabilities.includes("endpoint_connectivity_topology"), true);
      assert.equal(adapter.manifest.capabilities.includes("endpoint_to_segment_topology"), true);
      assert.equal(adapter.manifest.capabilities.includes("block_anchor_topology"), true);
      assert.equal(adapter.manifest.capabilities.includes("block_footprint_contact_candidates"), true);
      assert.equal(adapter.manifest.capabilities.includes("interior_segment_intersection_candidates"), true);
      assert.equal(adapter.manifest.capabilities.includes("curve_intersection_candidates"), true);
      assert.equal(adapter.manifest.capabilities.includes("curve_curve_intersection_candidates"), true);
      assert.equal(adapter.manifest.capabilities.includes("polyline_bulge_arc_topology"), true);
      assert.equal(adapter.manifest.capabilities.includes("collinear_overlap_candidates"), true);
      assert.equal(adapter.manifest.capabilities.includes("rotation_and_container_aware_symbol_grouping"), true);
      assert.equal(adapter.manifest.capabilities.includes("bilingual_layer_role_classification"), true);
      assert.equal(adapter.manifest.capabilities.includes("closed_outline_space_detection"), true);
      assert.equal(adapter.manifest.capabilities.includes("title_block_metadata_extraction"), true);
      assert.equal(adapter.manifest.capabilities.includes("structured_annotation_spec_extraction"), true);
      assert.equal(adapter.manifest.capabilities.includes("leader_arrow_annotation_associations"), true);
      assert.equal(adapter.manifest.capabilities.includes("canonical_cad_scene_protocol"), true);
      assert.equal(adapter.manifest.capabilities.includes("scene_integrity_gate"), true);
      assert.equal(adapter.manifest.capabilities.includes("placed_entity_quantity_scope"), true);
      assert.equal(adapter.manifest.capabilities.includes("block_definition_quantity_exclusion"), true);
      assert.equal(adapter.manifest.capabilities.includes("container_scoped_takeoff"), true);
      assert.equal(adapter.manifest.capabilities.includes("insert_definition_quantity_expansion"), true);
      assert.equal(adapter.manifest.capabilities.includes("anisotropic_insert_length_evaluation"), true);
      assert.equal(adapter.manifest.capabilities.includes("quantity_coverage_evidence"), true);
      assert.equal(catalog.sourceTypes[0]?.capabilityContracts?.some((contract) => contract.targetKinds.includes("media_set")), true);
    } finally {
      if (original === undefined) delete process.env.CAD_CONNECTOR_SERVICE_URL;
      else process.env.CAD_CONNECTOR_SERVICE_URL = original;
    }
  });

  it("keeps configuration-only state explicit before the service is configured", () => {
    const config = cadTakeoffConnectorConfig({});
    const catalog = cadTakeoffConnectorCatalog("2026-08-12T00:00:00.000Z", config);
    const manifest = cadTakeoffConnectorManifest();
    assert.equal(config.serviceEndpoint, undefined);
    assert.equal(config.serviceToken, undefined);
    assert.equal(catalog.sources[0]?.status, "planned");
    assert.match(catalog.sources[0]?.health.summary ?? "", /not configured/i);
    assert.ok(manifest.capabilities.includes("reference_backed_artifacts"));
    assert.ok(manifest.capabilities.includes("native_dxf_header_evidence_v2"));
    assert.ok(manifest.capabilities.includes("native_dxf_entity_index"));
    assert.ok(manifest.capabilities.includes("native_modular_geometry_kernel"));
    assert.ok(manifest.capabilities.includes("parser_contract_bound_cache"));
  });

  it("reads the optional connector service bearer token from either env namespace", () => {
    assert.equal(cadTakeoffConnectorConfig({ CAD_CONNECTOR_SERVICE_TOKEN: "token-a" }).serviceToken, "token-a");
    assert.equal(
      cadTakeoffConnectorConfig({ PLATFORM_CAD_CONNECTOR_SERVICE_TOKEN: "token-b" }).serviceToken,
      "token-b"
    );
    assert.equal(
      cadTakeoffConnectorConfig({
        CAD_CONNECTOR_SERVICE_TOKEN: "token-a",
        PLATFORM_CAD_CONNECTOR_SERVICE_TOKEN: "token-b"
      }).serviceToken,
      "token-a"
    );
  });
});
