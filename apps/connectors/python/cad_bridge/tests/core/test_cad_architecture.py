from __future__ import annotations

import ast
import unittest
from pathlib import Path


BRIDGE_ROOT = Path(__file__).resolve().parents[2]
SOURCE_ROOT = BRIDGE_ROOT / "cad"
EXPECTED_DOMAIN_PACKAGES = {
    "application",
    "backend",
    "core",
    "document",
    "extraction",
    "geometry",
    "native",
    "quantity",
    "raster",
    "scene",
    "schema",
    "semantics",
    "topology",
}
OWNED_SOURCE_LINE_LIMITS = {
    "bridge.py": 300,
    "cad_artifact_retention.py": 200,
    "cad_dimension_audit.py": 125,
    "cad_document.py": 150,
    "cad_document_audit.py": 75,
    "cad_document_contract.py": 100,
    "cad_document_context.py": 100,
    "cad_document_native_index.py": 50,
    "cad_document_paths.py": 75,
    "cad_xref.py": 50,
    "cad_dwg_conversion.py": 125,
    "cad_dwg_line_endings.py": 100,
    "cad_process.py": 75,
    "cad_dimension_scale_evidence.py": 100,
    "cad_dxf_validation.py": 75,
    "cad_ezdxf_document.py": 100,
    "cad_ezdxf_geometry.py": 275,
    "cad_ezdxf_catalog_rows.py": 150,
    "cad_ezdxf_engineering_rows.py": 200,
    "cad_ezdxf_entity_rows.py": 200,
    "cad_ezdxf_leader_sources.py": 125,
    "cad_ezdxf_mleader.py": 75,
    "cad_ezdxf_rows.py": 100,
    "cad_ezdxf_raster_rows.py": 75,
    "cad_nested_quantity_rollups.py": 175,
    "cad_native_segment_topology.py": 250,
    "cad_native_block_footprints.py": 275,
    "cad_native_curve_topology.py": 200,
    "cad_native_curve_topology_contract.py": 225,
    "cad_native_dxf_entity_index.py": 225,
    "cad_native_dxf_scan.py": 100,
    "cad_native_dxf_scan_contract.py": 125,
    "cad_native_dxf_entity_index.py": 200,
    "cad_layer_roles.py": 100,
    "cad_layer_specs.py": 100,
    "cad_material_regions.py": 125,
    "cad_openings.py": 275,
    "cad_extraction_artifacts.py": 200,
    "cad_extraction_promotion.py": 100,
    "cad_extraction_reuse.py": 150,
    "cad_cached_views.py": 150,
    "cad_artifact_retention.py": 150,
    "cad_artifact_retention_fs.py": 75,
    "cad_preview_bundle_cache.py": 125,
    "cad_preview_operations.py": 100,
    "cad_geometry.py": 100,
    "cad_hatch_geometry.py": 200,
    "cad_grid_axes.py": 225,
    "cad_inline_scene.py": 50,
    "cad_inline_scene_protocol.py": 100,
    "cad_insert_quantities.py": 125,
    "cad_insert_quantity_contract.py": 100,
    "cad_insert_quantity_count_rows.py": 100,
    "cad_insert_quantity_context.py": 100,
    "cad_insert_quantity_evidence.py": 75,
    "cad_insert_quantity_metrics.py": 100,
    "cad_insert_quantity_rows.py": 175,
    "cad_insert_quantity_traversal.py": 200,
    "cad_leader_contract.py": 25,
    "cad_leader_evidence.py": 150,
    "cad_leader_geometry.py": 100,
    "cad_ezdxf_inline_scene.py": 300,
    "cad_placed_quantities.py": 150,
    "cad_quantities.py": 100,
    "cad_quantity_coverage.py": 100,
    "cad_quantity_completeness.py": 75,
    "cad_operation_request.py": 75,
    "cad_probe.py": 125,
    "cad_operations.py": 125,
    "cad_quantity_contract.py": 100,
    "cad_quantity_affine.py": 100,
    "cad_quantity_curve_transforms.py": 75,
    "cad_quantity_transforms.py": 250,
    "cad_raster_geometry.py": 75,
    "cad_raster_ocr.py": 225,
    "cad_raster_paths.py": 50,
    "cad_raster_references.py": 125,
    "cad_row_analysis.py": 150,
    "cad_scale_inference.py": 100,
    "cad_row_router.py": 275,
    "cad_schema.py": 150,
    "cad_schema_analysis.py": 250,
    "cad_schema_core.py": 200,
    "cad_schema_engineering.py": 150,
    "cad_schema_field.py": 50,
    "cad_schema_grid.py": 50,
    "cad_schema_quantity.py": 150,
    "cad_schema_scene.py": 100,
    "cad_schema_semantics.py": 100,
    "cad_semantic_profile.py": 75,
    "cad_semantic_inventory.py": 250,
    "cad_semantic_observations.py": 100,
    "cad_semantic_projection.py": 200,
    "cad_scene.py": 100,
    "cad_scene_backend_geometry.py": 200,
    "cad_scene_backend_records.py": 225,
    "cad_scene_collection.py": 175,
    "cad_scene_compiler.py": 75,
    "cad_scene_document.py": 100,
    "cad_scene_ellipse.py": 125,
    "cad_scene_contract.py": 100,
    "cad_scene_bounds.py": 100,
    "cad_scene_chunks.py": 125,
    "cad_scene_integrity.py": 125,
    "cad_scene_manifest.py": 175,
    "cad_scene_normalization.py": 125,
    "cad_scene_projection.py": 200,
    "cad_spec_quantities.py": 200,
    "cad_spec_quantity_index.py": 75,
    "cad_annotation_index.py": 75,
    "cad_annotation_matching.py": 100,
    "cad_annotation_scoring.py": 150,
    "cad_spatial_evidence.py": 75,
    "cad_spatial_evidence_contract.py": 25,
    "cad_spatial_evidence_rows.py": 100,
    "cad_spatial_evidence_summary.py": 150,
    "cad_spatial_distance.py": 100,
    "cad_spatial_geometry_core.py": 125,
    "cad_spatial_search_points.py": 125,
    "cad_spline_sampling.py": 200,
    "cad_takeoff_summary.py": 150,
    "cad_text_tables.py": 225,
    "cad_block_anchor_topology.py": 175,
    "cad_curve_geometry.py": 225,
    "cad_endpoint_topology.py": 200,
    "cad_segment_geometry.py": 100,
    "cad_topology.py": 200,
    "cad_topology_metrics.py": 275,
    "cad_topology_components.py": 200,
    "cad_topology_contract.py": 50,
    "cad_topology_context.py": 75,
    "cad_topology_coverage.py": 250,
    "cad_topology_evidence_rows.py": 125,
    "cad_topology_profile.py": 75,
    "cad_topology_summary.py": 150,
}


def imported_modules(path: Path) -> set[str]:
    tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    modules: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            modules.update(alias.name.rsplit(".", 1)[-1] for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module:
            modules.add(node.module.rsplit(".", 1)[-1])
    return modules


def module_path(name: str) -> Path:
    if name == "bridge.py":
        return BRIDGE_ROOT / name
    matches = list(SOURCE_ROOT.rglob(name))
    if len(matches) != 1:
        raise AssertionError(f"Expected one source module named {name}, found {matches}")
    return matches[0]


def source_modules(pattern: str = "*.py") -> list[Path]:
    return list(SOURCE_ROOT.rglob(pattern))


class CadArchitectureTest(unittest.TestCase):
    def test_runtime_is_partitioned_into_owned_domain_packages(self) -> None:
        actual = {
            path.name
            for path in SOURCE_ROOT.iterdir()
            if path.is_dir() and not path.name.startswith("__")
        }
        self.assertEqual(actual, EXPECTED_DOMAIN_PACKAGES)
        self.assertEqual(list(BRIDGE_ROOT.glob("cad_*.py")), [])

    def test_owned_orchestrators_stay_below_their_source_size_budget(self) -> None:
        failures = []
        for name, limit in OWNED_SOURCE_LINE_LIMITS.items():
            line_count = len(module_path(name).read_text(encoding="utf-8").splitlines())
            if line_count > limit:
                failures.append(f"{name}: {line_count} lines exceeds {limit}")
        self.assertEqual(failures, [], "\n".join(failures))

    def test_domain_modules_do_not_depend_on_the_process_entrypoint(self) -> None:
        offenders = [
            path.name
            for path in source_modules("cad_*.py")
            if "bridge" in imported_modules(path)
        ]
        self.assertEqual(offenders, [])

    def test_degraded_libredwg_document_backend_is_absent(self) -> None:
        self.assertEqual(
            sorted(path.name for path in source_modules("cad_libredwg*.py")),
            [],
        )
        offenders = [
            path.name
            for path in source_modules()
            if not path.name.startswith("test_")
            and "libredwg_json" in path.read_text(encoding="utf-8")
        ]
        self.assertEqual(offenders, [])

    def test_document_dependencies_remain_directional(self) -> None:
        contract_imports = imported_modules(module_path("cad_document_contract.py"))
        self.assertFalse(any(name.startswith("cad_document") for name in contract_imports))

        path_imports = imported_modules(module_path("cad_document_paths.py"))
        self.assertFalse(any(name.startswith("cad_document") for name in path_imports))

        ezdxf_imports = imported_modules(module_path("cad_ezdxf_document.py"))
        self.assertFalse(any(name.startswith("cad_document") for name in ezdxf_imports))
        self.assertNotIn("cad_dwg_conversion", ezdxf_imports)

        conversion_imports = imported_modules(module_path("cad_dwg_conversion.py"))
        self.assertFalse(any(name.startswith("cad_document") for name in conversion_imports))
        self.assertNotIn("cad_ezdxf_document", conversion_imports)
        self.assertIn("cad_dxf_validation", conversion_imports)

        validation_imports = imported_modules(module_path("cad_dxf_validation.py"))
        self.assertFalse(any(name.startswith("cad_") for name in validation_imports))

        context_imports = imported_modules(module_path("cad_document_context.py"))
        self.assertIn("cad_document_contract", context_imports)
        self.assertIn("cad_document_audit", context_imports)
        self.assertIn("cad_dimension_scale_evidence", context_imports)
        self.assertIn("cad_scale_inference", context_imports)
        self.assertNotIn("cad_document", context_imports)

        audit_imports = imported_modules(module_path("cad_document_audit.py"))
        self.assertIn("cad_ezdxf_document", audit_imports)
        self.assertNotIn("cad_document_context", audit_imports)

        orchestrator_imports = imported_modules(module_path("cad_document.py"))
        self.assertIn("cad_document_contract", orchestrator_imports)
        self.assertIn("cad_document_context", orchestrator_imports)
        self.assertIn("cad_document_paths", orchestrator_imports)
        self.assertIn("cad_ezdxf_document", orchestrator_imports)
        self.assertIn("cad_dwg_conversion", orchestrator_imports)
        self.assertNotIn("cad_dimension_scale_evidence", orchestrator_imports)
        self.assertNotIn("cad_scale_inference", orchestrator_imports)

        inference_imports = imported_modules(module_path("cad_scale_inference.py"))
        self.assertFalse(any(name.startswith("cad_ezdxf") for name in inference_imports))
        self.assertFalse(any(name.startswith("cad_libredwg") for name in inference_imports))

    def test_only_process_entrypoint_uses_document_open_orchestrator(self) -> None:
        offenders = [
            path.name
            for path in source_modules()
            if not path.name.startswith("test_")
            and path.name not in {"bridge.py", "cad_document.py"}
            and "cad_document" in imported_modules(path)
        ]
        self.assertEqual(offenders, [])

    def test_operation_dependencies_separate_protocol_from_artifact_writes(self) -> None:
        request_imports = imported_modules(module_path("cad_operation_request.py"))
        self.assertIn("cad_schema", request_imports)
        self.assertNotIn("cad_operations", request_imports)
        self.assertNotIn("cad_extraction_artifacts", request_imports)
        self.assertNotIn("cad_document_contract", request_imports)

        artifact_imports = imported_modules(module_path("cad_extraction_artifacts.py"))
        self.assertIn("cad_document_contract", artifact_imports)
        self.assertIn("cad_extraction_promotion", artifact_imports)
        self.assertIn("cad_schema", artifact_imports)
        self.assertNotIn("cad_operations", artifact_imports)
        self.assertNotIn("cad_operation_request", artifact_imports)

        promotion_imports = imported_modules(module_path("cad_extraction_promotion.py"))
        self.assertIn("cad_document_contract", promotion_imports)
        self.assertNotIn("cad_extraction_artifacts", promotion_imports)
        self.assertNotIn("cad_operations", promotion_imports)

        operation_imports = imported_modules(module_path("cad_operations.py"))
        self.assertIn("cad_operation_request", operation_imports)
        self.assertIn("cad_extraction_artifacts", operation_imports)
        self.assertNotIn("os", operation_imports)
        self.assertNotIn("shutil", operation_imports)
        self.assertNotIn("pathlib", operation_imports)

    def test_ezdxf_row_dependencies_remain_directional(self) -> None:
        entity_imports = imported_modules(module_path("cad_ezdxf_entity_rows.py"))
        self.assertIn("cad_document_contract", entity_imports)
        self.assertIn("cad_ezdxf_geometry", entity_imports)
        self.assertNotIn("cad_ezdxf_catalog_rows", entity_imports)
        self.assertNotIn("cad_ezdxf_rows", entity_imports)

        catalog_imports = imported_modules(module_path("cad_ezdxf_catalog_rows.py"))
        self.assertIn("cad_document_contract", catalog_imports)
        self.assertIn("cad_ezdxf_document", catalog_imports)
        self.assertNotIn("cad_ezdxf_entity_rows", catalog_imports)
        self.assertNotIn("cad_ezdxf_rows", catalog_imports)

        router_imports = imported_modules(module_path("cad_ezdxf_rows.py"))
        self.assertIn("cad_ezdxf_catalog_rows", router_imports)
        self.assertIn("cad_ezdxf_entity_rows", router_imports)
        self.assertNotIn("bridge", router_imports)

        bridge_imports = imported_modules(module_path("bridge.py"))
        self.assertIn("cad_ezdxf_entity_rows", bridge_imports)

    def test_row_router_is_only_composed_by_the_process_entrypoint(self) -> None:
        production_modules = [
            path
            for path in source_modules()
            if not path.name.startswith("test_") and path.name != "bridge.py"
        ]
        offenders = [
            path.name
            for path in production_modules
            if "cad_row_router" in imported_modules(path)
        ]
        self.assertEqual(offenders, [])

    def test_ezdxf_engineering_rows_are_isolated_from_the_generic_router(self) -> None:
        engineering_imports = imported_modules(module_path("cad_ezdxf_engineering_rows.py"))
        self.assertIn("cad_ezdxf_document", engineering_imports)
        self.assertIn("cad_ezdxf_geometry", engineering_imports)
        self.assertNotIn("cad_row_router", engineering_imports)
        self.assertFalse(any(name.startswith("cad_libredwg") for name in engineering_imports))

        router_imports = imported_modules(module_path("cad_row_router.py"))
        self.assertIn("cad_ezdxf_engineering_rows", router_imports)
        self.assertNotIn("cad_ezdxf_document", router_imports)
        self.assertNotIn("cad_ezdxf_geometry", router_imports)
        self.assertNotIn("cad_ezdxf_leader_sources", router_imports)
        self.assertNotIn("cad_leader_evidence", router_imports)
        self.assertNotIn("cad_spaces", router_imports)
        self.assertNotIn("cad_title_block", router_imports)
        self.assertNotIn("cad_walls", router_imports)

        mleader_imports = imported_modules(module_path("cad_ezdxf_mleader.py"))
        self.assertFalse(any(name.startswith("cad_ezdxf") for name in mleader_imports))
        self.assertIn("cad_ezdxf_mleader", imported_modules(module_path("cad_ezdxf_leader_sources.py")))
        self.assertIn("cad_ezdxf_mleader", imported_modules(module_path("cad_ezdxf_entity_rows.py")))

        raster_imports = imported_modules(module_path("cad_raster_references.py"))
        self.assertIn("cad_raster_geometry", raster_imports)
        self.assertNotIn("cad_ezdxf_document", raster_imports)

        raster_ocr_imports = imported_modules(module_path("cad_raster_ocr.py"))
        self.assertIn("cad_raster_geometry", raster_ocr_imports)
        self.assertNotIn("cad_ezdxf_document", raster_ocr_imports)
        raster_path_imports = imported_modules(module_path("cad_raster_paths.py"))
        self.assertFalse(any(name.startswith("cad_") for name in raster_path_imports))
        raster_adapter_imports = imported_modules(module_path("cad_ezdxf_raster_rows.py"))
        self.assertIn("cad_ezdxf_document", raster_adapter_imports)
        self.assertIn("cad_raster_ocr", raster_adapter_imports)
        self.assertIn("cad_raster_paths", raster_adapter_imports)
        self.assertIn("cad_ezdxf_raster_rows", router_imports)
        self.assertNotIn("cad_raster_ocr", router_imports)

    def test_row_analysis_is_separate_from_backend_routing(self) -> None:
        analysis_imports = imported_modules(module_path("cad_row_analysis.py"))
        self.assertFalse(any(name.startswith("cad_ezdxf") for name in analysis_imports))
        self.assertFalse(any(name.startswith("cad_libredwg") for name in analysis_imports))

        router_imports = imported_modules(module_path("cad_row_router.py"))
        self.assertIn("cad_row_analysis", router_imports)
        self.assertNotIn("cad_scene_compiler", router_imports)
        self.assertNotIn("cad_quantities", router_imports)

    def test_leader_evidence_dependencies_remain_directional(self) -> None:
        contract_imports = imported_modules(module_path("cad_leader_contract.py"))
        self.assertFalse(any(name.startswith("cad_") for name in contract_imports))

        source_imports = imported_modules(module_path("cad_ezdxf_leader_sources.py"))
        self.assertNotIn("cad_leader_evidence", source_imports)
        self.assertNotIn("cad_leader_geometry", source_imports)

        geometry_imports = imported_modules(module_path("cad_leader_geometry.py"))
        self.assertIn("cad_topology_paths", geometry_imports)
        self.assertNotIn("cad_ezdxf_leader_sources", geometry_imports)
        self.assertNotIn("cad_leader_evidence", geometry_imports)

        evidence_imports = imported_modules(module_path("cad_leader_evidence.py"))
        self.assertIn("cad_leader_contract", evidence_imports)
        self.assertIn("cad_leader_geometry", evidence_imports)
        self.assertNotIn("cad_ezdxf_leader_sources", evidence_imports)

        engineering_imports = imported_modules(module_path("cad_ezdxf_engineering_rows.py"))
        self.assertIn("cad_ezdxf_leader_sources", engineering_imports)
        self.assertIn("cad_leader_contract", engineering_imports)
        self.assertIn("cad_leader_evidence", engineering_imports)

        router_imports = imported_modules(module_path("cad_row_router.py"))
        self.assertNotIn("cad_ezdxf_leader_sources", router_imports)
        self.assertNotIn("cad_leader_contract", router_imports)
        self.assertNotIn("cad_leader_evidence", router_imports)

    def test_topology_search_modules_do_not_import_the_orchestrator(self) -> None:
        for name in (
            "cad_block_anchor_topology.py",
            "cad_block_footprint_topology.py",
            "cad_curve_topology.py",
            "cad_endpoint_topology.py",
            "cad_segment_topology.py",
            "cad_topology_components.py",
            "cad_topology_contract.py",
            "cad_topology_coverage.py",
            "cad_topology_metrics.py",
            "cad_topology_paths.py",
        ):
            with self.subTest(module=name):
                self.assertNotIn("cad_topology", imported_modules(module_path(name)))

    def test_topology_contract_and_projection_dependencies_remain_directional(self) -> None:
        contract_imports = imported_modules(module_path("cad_topology_contract.py"))
        self.assertFalse(any(name.startswith("cad_topology") for name in contract_imports))

        component_imports = imported_modules(module_path("cad_topology_components.py"))
        self.assertNotIn("cad_topology", component_imports)
        self.assertNotIn("cad_topology_coverage", component_imports)

        endpoint_imports = imported_modules(module_path("cad_endpoint_topology.py"))
        self.assertIn("cad_topology_paths", endpoint_imports)
        self.assertNotIn("cad_topology", endpoint_imports)
        self.assertNotIn("cad_topology_components", endpoint_imports)

        anchor_imports = imported_modules(module_path("cad_block_anchor_topology.py"))
        self.assertIn("cad_endpoint_topology", anchor_imports)
        self.assertIn("cad_topology_contract", anchor_imports)
        self.assertIn("cad_topology_paths", anchor_imports)
        self.assertNotIn("cad_topology", anchor_imports)
        self.assertNotIn("cad_block_footprint_topology", anchor_imports)

        coverage_imports = imported_modules(module_path("cad_topology_coverage.py"))
        self.assertIn("cad_topology_contract", coverage_imports)
        self.assertNotIn("cad_topology", coverage_imports)
        self.assertNotIn("cad_topology_components", coverage_imports)

        metric_imports = imported_modules(module_path("cad_topology_metrics.py"))
        self.assertIn("cad_endpoint_topology", metric_imports)
        self.assertIn("cad_topology_coverage", metric_imports)
        self.assertNotIn("cad_topology", metric_imports)
        self.assertNotIn("cad_topology_components", metric_imports)

        orchestrator_imports = imported_modules(module_path("cad_topology.py"))
        self.assertIn("cad_block_anchor_topology", orchestrator_imports)
        self.assertIn("cad_topology_components", orchestrator_imports)
        self.assertIn("cad_topology_contract", orchestrator_imports)
        self.assertIn("cad_topology_coverage", orchestrator_imports)
        self.assertIn("cad_topology_metrics", orchestrator_imports)

    def test_topology_profile_dependencies_remain_directional(self) -> None:
        context_imports = imported_modules(module_path("cad_topology_context.py"))
        self.assertIn("cad_topology", context_imports)
        self.assertNotIn("cad_topology_profile", context_imports)
        self.assertNotIn("cad_topology_evidence_rows", context_imports)
        self.assertNotIn("cad_topology_summary", context_imports)

        evidence_imports = imported_modules(module_path("cad_topology_evidence_rows.py"))
        self.assertIn("cad_topology_contract", evidence_imports)
        self.assertNotIn("cad_topology", evidence_imports)
        self.assertNotIn("cad_topology_context", evidence_imports)
        self.assertNotIn("cad_topology_profile", evidence_imports)
        self.assertNotIn("cad_topology_summary", evidence_imports)

        summary_imports = imported_modules(module_path("cad_topology_summary.py"))
        self.assertFalse(any(name.startswith("cad_topology") for name in summary_imports))

        profile_imports = imported_modules(module_path("cad_topology_profile.py"))
        self.assertIn("cad_topology_context", profile_imports)
        self.assertIn("cad_topology_evidence_rows", profile_imports)
        self.assertIn("cad_topology_summary", profile_imports)
        self.assertNotIn("cad_topology", profile_imports)

    def test_topology_geometry_dependencies_remain_directional(self) -> None:
        curve_geometry_imports = imported_modules(module_path("cad_curve_geometry.py"))
        segment_geometry_imports = imported_modules(module_path("cad_segment_geometry.py"))
        self.assertFalse(any(name.startswith("cad_") for name in curve_geometry_imports))
        self.assertFalse(any(name.startswith("cad_") for name in segment_geometry_imports))

        curve_topology_imports = imported_modules(module_path("cad_curve_topology.py"))
        self.assertIn("cad_curve_geometry", curve_topology_imports)
        self.assertNotIn("cad_segment_geometry", curve_topology_imports)

        segment_topology_imports = imported_modules(module_path("cad_segment_topology.py"))
        self.assertIn("cad_segment_geometry", segment_topology_imports)
        self.assertNotIn("cad_curve_geometry", segment_topology_imports)

        self.assertFalse(bool(source_modules("cad_topology_geometry.py")))

    def test_production_modules_bypass_the_geometry_compatibility_facade(self) -> None:
        production_modules = [
            path
            for path in source_modules()
            if not path.name.startswith("test_") and path.name != "cad_geometry.py"
        ]
        offenders = [
            path.name
            for path in production_modules
            if "cad_geometry" in imported_modules(path)
        ]
        self.assertEqual(offenders, [])

    def test_geometry_backend_dependencies_remain_directional(self) -> None:
        planar_imports = imported_modules(module_path("cad_planar_geometry.py"))
        self.assertFalse(any(name.startswith("cad_ezdxf") for name in planar_imports))
        self.assertFalse(any(name.startswith("cad_libredwg") for name in planar_imports))
        self.assertNotIn("cad_hatch_geometry", planar_imports)

        ezdxf_imports = imported_modules(module_path("cad_ezdxf_geometry.py"))
        self.assertFalse(any(name.startswith("cad_libredwg") for name in ezdxf_imports))

        self.assertFalse(bool(source_modules("cad_libredwg_geometry.py")))

    def test_spatial_evidence_dependencies_remain_directional(self) -> None:
        geometry_imports = imported_modules(module_path("cad_spatial_geometry_core.py"))
        self.assertNotIn("cad_annotation_matching", geometry_imports)
        self.assertNotIn("cad_spatial_search_points", geometry_imports)
        self.assertNotIn("cad_spatial_distance", geometry_imports)
        self.assertNotIn("cad_spatial_evidence", geometry_imports)

        search_imports = imported_modules(module_path("cad_spatial_search_points.py"))
        self.assertIn("cad_spatial_geometry_core", search_imports)
        self.assertNotIn("cad_spatial_distance", search_imports)
        self.assertNotIn("cad_annotation_matching", search_imports)

        distance_imports = imported_modules(module_path("cad_spatial_distance.py"))
        self.assertIn("cad_spatial_geometry_core", distance_imports)
        self.assertNotIn("cad_spatial_search_points", distance_imports)
        self.assertNotIn("cad_annotation_matching", distance_imports)

        index_imports = imported_modules(module_path("cad_annotation_index.py"))
        self.assertNotIn("cad_annotation_matching", index_imports)
        self.assertNotIn("cad_annotation_scoring", index_imports)
        self.assertNotIn("cad_spatial_geometry_core", index_imports)
        self.assertNotIn("cad_spatial_search_points", index_imports)
        self.assertNotIn("cad_spatial_distance", index_imports)

        scoring_imports = imported_modules(module_path("cad_annotation_scoring.py"))
        self.assertIn("cad_annotation_index", scoring_imports)
        self.assertIn("cad_spatial_geometry_core", scoring_imports)
        self.assertIn("cad_spatial_search_points", scoring_imports)
        self.assertIn("cad_spatial_distance", scoring_imports)
        self.assertNotIn("cad_annotation_matching", scoring_imports)
        self.assertNotIn("cad_spatial_evidence", scoring_imports)

        matching_imports = imported_modules(module_path("cad_annotation_matching.py"))
        self.assertIn("cad_annotation_index", matching_imports)
        self.assertIn("cad_annotation_scoring", matching_imports)
        self.assertIn("cad_spatial_evidence_contract", matching_imports)
        self.assertNotIn("cad_spatial_geometry_core", matching_imports)
        self.assertNotIn("cad_spatial_search_points", matching_imports)
        self.assertNotIn("cad_spatial_distance", matching_imports)
        self.assertNotIn("cad_spatial_evidence", matching_imports)

        contract_imports = imported_modules(module_path("cad_spatial_evidence_contract.py"))
        self.assertFalse(any(name.startswith("cad_") for name in contract_imports))

        row_imports = imported_modules(module_path("cad_spatial_evidence_rows.py"))
        self.assertIn("cad_spatial_evidence_contract", row_imports)
        self.assertNotIn("cad_annotation_matching", row_imports)
        self.assertNotIn("cad_spatial_evidence", row_imports)
        self.assertNotIn("cad_spatial_evidence_summary", row_imports)

        summary_imports = imported_modules(module_path("cad_spatial_evidence_summary.py"))
        self.assertIn("cad_annotation_index", summary_imports)
        self.assertIn("cad_spatial_evidence_contract", summary_imports)
        self.assertNotIn("cad_annotation_matching", summary_imports)
        self.assertNotIn("cad_spatial_evidence", summary_imports)
        self.assertNotIn("cad_spatial_evidence_rows", summary_imports)

        evidence_imports = imported_modules(module_path("cad_spatial_evidence.py"))
        self.assertIn("cad_annotation_matching", evidence_imports)
        self.assertIn("cad_spatial_evidence_rows", evidence_imports)
        self.assertIn("cad_spatial_evidence_summary", evidence_imports)
        self.assertNotIn("cad_spatial_geometry_core", evidence_imports)
        self.assertNotIn("cad_spatial_search_points", evidence_imports)
        self.assertNotIn("cad_spatial_distance", evidence_imports)
        self.assertFalse(bool(source_modules("cad_spatial_geometry.py")))

    def test_semantic_profile_dependencies_remain_directional(self) -> None:
        observation_imports = imported_modules(module_path("cad_semantic_observations.py"))
        self.assertNotIn("cad_semantic_profile", observation_imports)
        self.assertNotIn("cad_semantic_inventory", observation_imports)
        self.assertNotIn("cad_semantic_projection", observation_imports)

        inventory_imports = imported_modules(module_path("cad_semantic_inventory.py"))
        self.assertNotIn("cad_semantic_profile", inventory_imports)
        self.assertNotIn("cad_semantic_observations", inventory_imports)
        self.assertNotIn("cad_semantic_projection", inventory_imports)

        projection_imports = imported_modules(module_path("cad_semantic_projection.py"))
        self.assertIn("cad_semantic_inventory", projection_imports)
        self.assertNotIn("cad_semantic_profile", projection_imports)
        self.assertNotIn("cad_semantic_observations", projection_imports)

        profile_imports = imported_modules(module_path("cad_semantic_profile.py"))
        self.assertIn("cad_semantic_inventory", profile_imports)
        self.assertIn("cad_semantic_observations", profile_imports)
        self.assertIn("cad_semantic_projection", profile_imports)

    def test_production_sources_do_not_contain_unicode_replacement_characters(self) -> None:
        offenders = [
            path.name
            for path in source_modules()
            if not path.name.startswith("test_")
            and "\ufffd" in path.read_text(encoding="utf-8")
        ]
        self.assertEqual(offenders, [])

    def test_schema_domain_dependencies_remain_directional(self) -> None:
        domain_modules = (
            "cad_schema_analysis.py",
            "cad_schema_core.py",
            "cad_schema_engineering.py",
            "cad_schema_quantity.py",
            "cad_schema_scene.py",
            "cad_schema_semantics.py",
        )
        for name in domain_modules:
            with self.subTest(module=name):
                imports = imported_modules(module_path(name))
                self.assertEqual(
                    {module for module in imports if module.startswith("cad_schema")},
                    {"cad_schema_field"},
                )

        field_imports = imported_modules(module_path("cad_schema_field.py"))
        self.assertFalse(any(module.startswith("cad_schema") for module in field_imports))

        registry_imports = imported_modules(module_path("cad_schema.py"))
        self.assertTrue(all(
            name.removesuffix(".py") in registry_imports
            for name in (*domain_modules, "cad_schema_field.py")
        ))

    def test_only_schema_registry_imports_schema_domain_modules(self) -> None:
        domain_names = {
            "cad_schema_analysis",
            "cad_schema_core",
            "cad_schema_engineering",
            "cad_schema_field",
            "cad_schema_quantity",
            "cad_schema_scene",
            "cad_schema_semantics",
        }
        offenders = [
            path.name
            for path in source_modules()
            if not path.name.startswith("test_")
            and path.name != "cad_schema.py"
            and imported_modules(path).intersection(domain_names)
            and path.name != "cad_schema_field.py"
            and not path.name.startswith("cad_schema_")
        ]
        self.assertEqual(offenders, [])

    def test_quantity_dependencies_remain_directional(self) -> None:
        contract_imports = imported_modules(module_path("cad_quantity_contract.py"))
        self.assertNotIn("cad_quantities", contract_imports)
        self.assertNotIn("cad_insert_quantities", contract_imports)
        self.assertNotIn("cad_placed_quantities", contract_imports)
        self.assertNotIn("cad_quantity_coverage", contract_imports)
        self.assertNotIn("cad_takeoff_summary", contract_imports)

        insert_contract_imports = imported_modules(module_path("cad_insert_quantity_contract.py"))
        self.assertFalse(any(name.startswith("cad_") for name in insert_contract_imports))

        transform_imports = imported_modules(module_path("cad_quantity_transforms.py"))
        self.assertNotIn("cad_quantities", transform_imports)
        self.assertNotIn("cad_insert_quantities", transform_imports)
        self.assertNotIn("cad_placed_quantities", transform_imports)
        self.assertNotIn("cad_quantity_coverage", transform_imports)
        self.assertNotIn("cad_takeoff_summary", transform_imports)

        insert_row_imports = imported_modules(module_path("cad_insert_quantity_rows.py"))
        self.assertIn("cad_insert_quantity_contract", insert_row_imports)
        self.assertIn("cad_quantity_contract", insert_row_imports)
        self.assertIn("cad_quantity_transforms", insert_row_imports)
        self.assertNotIn("cad_insert_quantities", insert_row_imports)
        self.assertNotIn("cad_insert_quantity_metrics", insert_row_imports)

        insert_metric_imports = imported_modules(module_path("cad_insert_quantity_metrics.py"))
        self.assertIn("cad_insert_quantity_contract", insert_metric_imports)
        self.assertNotIn("cad_insert_quantities", insert_metric_imports)
        self.assertNotIn("cad_insert_quantity_rows", insert_metric_imports)

        insert_imports = imported_modules(module_path("cad_insert_quantities.py"))
        self.assertIn("cad_insert_quantity_contract", insert_imports)
        self.assertIn("cad_insert_quantity_traversal", insert_imports)
        self.assertNotIn("cad_insert_quantity_metrics", insert_imports)
        self.assertNotIn("cad_insert_quantity_rows", insert_imports)
        self.assertNotIn("cad_quantities", insert_imports)
        self.assertNotIn("cad_quantity_coverage", insert_imports)

        traversal_imports = imported_modules(module_path("cad_insert_quantity_traversal.py"))
        self.assertIn("cad_insert_quantity_metrics", traversal_imports)
        self.assertIn("cad_insert_quantity_rows", traversal_imports)
        self.assertIn("cad_insert_quantity_count_rows", traversal_imports)
        self.assertNotIn("cad_insert_quantities", traversal_imports)

        rollup_imports = imported_modules(module_path("cad_nested_quantity_rollups.py"))
        self.assertIn("cad_quantity_contract", rollup_imports)
        self.assertNotIn("cad_insert_quantity_traversal", rollup_imports)
        self.assertNotIn("cad_insert_quantities", rollup_imports)

        affine_imports = imported_modules(module_path("cad_quantity_affine.py"))
        self.assertFalse(any(name.startswith("cad_") for name in affine_imports))

        placed_imports = imported_modules(module_path("cad_placed_quantities.py"))
        self.assertIn("cad_quantity_contract", placed_imports)
        self.assertIn("cad_quantity_transforms", placed_imports)
        self.assertNotIn("cad_quantities", placed_imports)
        self.assertNotIn("cad_insert_quantities", placed_imports)
        self.assertNotIn("cad_quantity_coverage", placed_imports)

        coverage_imports = imported_modules(module_path("cad_quantity_coverage.py"))
        self.assertIn("cad_quantity_contract", coverage_imports)
        self.assertIn("cad_insert_quantity_contract", coverage_imports)
        self.assertIn("cad_quantity_completeness", coverage_imports)
        self.assertNotIn("cad_insert_quantities", coverage_imports)
        self.assertNotIn("cad_quantities", coverage_imports)
        self.assertNotIn("cad_placed_quantities", coverage_imports)

        completeness_imports = imported_modules(module_path("cad_quantity_completeness.py"))
        self.assertIn("cad_insert_quantity_contract", completeness_imports)
        self.assertNotIn("cad_quantity_coverage", completeness_imports)
        self.assertNotIn("cad_quantities", completeness_imports)

        summary_imports = imported_modules(module_path("cad_takeoff_summary.py"))
        self.assertIn("cad_quantity_contract", summary_imports)
        self.assertNotIn("cad_quantities", summary_imports)
        self.assertNotIn("cad_insert_quantities", summary_imports)

        orchestrator_imports = imported_modules(module_path("cad_quantities.py"))
        self.assertIn("cad_insert_quantities", orchestrator_imports)
        self.assertIn("cad_placed_quantities", orchestrator_imports)
        self.assertIn("cad_quantity_coverage", orchestrator_imports)
        self.assertNotIn("cad_takeoff_summary", orchestrator_imports)

        spec_index_imports = imported_modules(module_path("cad_spec_quantity_index.py"))
        self.assertFalse(any(name.startswith("cad_spec") for name in spec_index_imports))
        spec_imports = imported_modules(module_path("cad_spec_quantities.py"))
        self.assertIn("cad_spec_quantity_index", spec_imports)

    def test_inline_scene_backend_dependencies_remain_directional(self) -> None:
        protocol_imports = imported_modules(module_path("cad_inline_scene_protocol.py"))
        self.assertFalse(any(name.startswith("cad_ezdxf") for name in protocol_imports))
        self.assertFalse(any(name.startswith("cad_libredwg") for name in protocol_imports))

        ezdxf_imports = imported_modules(module_path("cad_ezdxf_inline_scene.py"))
        self.assertIn("cad_inline_scene_protocol", ezdxf_imports)
        self.assertFalse(any(name.startswith("cad_libredwg") for name in ezdxf_imports))

    def test_production_modules_bypass_the_inline_scene_compatibility_facade(self) -> None:
        offenders = [
            path.name
            for path in source_modules()
            if not path.name.startswith("test_")
            and path.name != "cad_inline_scene.py"
            and "cad_inline_scene" in imported_modules(path)
        ]
        self.assertEqual(offenders, [])

    def test_scene_dependencies_remain_directional(self) -> None:
        spline_imports = imported_modules(module_path("cad_spline_sampling.py"))
        self.assertFalse(any(name.startswith("cad_") for name in spline_imports))

        contract_imports = imported_modules(module_path("cad_scene_contract.py"))
        self.assertNotIn("cad_scene_normalization", contract_imports)
        self.assertNotIn("cad_scene_projection", contract_imports)
        self.assertNotIn("cad_scene_bounds", contract_imports)
        self.assertNotIn("cad_scene_chunks", contract_imports)
        self.assertNotIn("cad_scene_integrity", contract_imports)
        self.assertNotIn("cad_scene_manifest", contract_imports)
        self.assertNotIn("cad_scene_compiler", contract_imports)

        normalization_imports = imported_modules(module_path("cad_scene_normalization.py"))
        self.assertIn("cad_scene_contract", normalization_imports)
        self.assertNotIn("cad_scene_projection", normalization_imports)
        self.assertNotIn("cad_scene_bounds", normalization_imports)

        projection_imports = imported_modules(module_path("cad_scene_projection.py"))
        self.assertIn("cad_scene_contract", projection_imports)
        self.assertIn("cad_scene_normalization", projection_imports)
        self.assertNotIn("cad_scene_bounds", projection_imports)

        bounds_imports = imported_modules(module_path("cad_scene_bounds.py"))
        self.assertIn("cad_scene_normalization", bounds_imports)
        self.assertNotIn("cad_scene_projection", bounds_imports)

        chunk_imports = imported_modules(module_path("cad_scene_chunks.py"))
        self.assertIn("cad_scene_contract", chunk_imports)
        self.assertNotIn("cad_scene_integrity", chunk_imports)
        self.assertNotIn("cad_scene_manifest", chunk_imports)
        self.assertNotIn("cad_scene_compiler", chunk_imports)

        integrity_imports = imported_modules(module_path("cad_scene_integrity.py"))
        self.assertIn("cad_scene_contract", integrity_imports)
        self.assertNotIn("cad_scene_chunks", integrity_imports)
        self.assertNotIn("cad_scene_manifest", integrity_imports)
        self.assertNotIn("cad_scene_compiler", integrity_imports)

        manifest_imports = imported_modules(module_path("cad_scene_manifest.py"))
        self.assertIn("cad_scene_contract", manifest_imports)
        self.assertIn("cad_scene_chunks", manifest_imports)
        self.assertIn("cad_scene_integrity", manifest_imports)
        self.assertNotIn("cad_scene_projection", manifest_imports)
        self.assertNotIn("cad_scene_bounds", manifest_imports)
        self.assertNotIn("cad_scene_compiler", manifest_imports)

        backend_record_imports = imported_modules(module_path("cad_scene_backend_records.py"))
        self.assertIn("cad_scene_contract", backend_record_imports)
        self.assertIn("cad_scene_normalization", backend_record_imports)
        self.assertIn("cad_scene_projection", backend_record_imports)
        self.assertIn("cad_scene_bounds", backend_record_imports)
        self.assertNotIn("cad_scene_manifest", backend_record_imports)
        self.assertNotIn("cad_scene_compiler", backend_record_imports)

        document_imports = imported_modules(module_path("cad_scene_document.py"))
        self.assertIn("cad_document_contract", document_imports)
        self.assertNotIn("cad_scene_collection", document_imports)
        self.assertNotIn("cad_scene_manifest", document_imports)
        self.assertNotIn("cad_scene_compiler", document_imports)

        collection_imports = imported_modules(module_path("cad_scene_collection.py"))
        self.assertIn("cad_scene_backend_records", collection_imports)
        self.assertNotIn("cad_scene_document", collection_imports)
        self.assertNotIn("cad_scene_manifest", collection_imports)
        self.assertNotIn("cad_scene_compiler", collection_imports)

        compiler_imports = imported_modules(module_path("cad_scene_compiler.py"))
        self.assertIn("cad_scene_collection", compiler_imports)
        self.assertIn("cad_scene_document", compiler_imports)
        self.assertIn("cad_scene_manifest", compiler_imports)
        self.assertNotIn("cad_scene_backend_records", compiler_imports)
        self.assertFalse(any(name.startswith("cad_ezdxf") for name in compiler_imports))
        self.assertFalse(any(name.startswith("cad_libredwg") for name in compiler_imports))
        self.assertNotIn("cad_scene", compiler_imports)

        self.assertFalse(bool(source_modules("cad_scene_records.py")))

    def test_production_modules_bypass_the_scene_compatibility_facade(self) -> None:
        offenders = [
            path.name
            for path in source_modules()
            if not path.name.startswith("test_")
            and path.name != "cad_scene.py"
            and "cad_scene" in imported_modules(path)
        ]
        self.assertEqual(offenders, [])


if __name__ == "__main__":
    unittest.main()
