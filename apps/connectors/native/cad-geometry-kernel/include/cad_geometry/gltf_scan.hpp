#pragma once

#include <cstdint>
#include <array>
#include <functional>
#include <filesystem>
#include <iosfwd>
#include <string>
#include <vector>

namespace foundry::cad_geometry {

struct GltfPoint3 {
  double x{};
  double y{};
  double z{};
};

struct GltfVertexRecord {
  std::uint64_t ordinal{};
  std::uint32_t node_index{};
  std::uint32_t mesh_index{};
  std::uint32_t primitive_index{};
  std::uint32_t accessor_index{};
  std::uint32_t source_buffer_index{};
  std::uint64_t source_offset{};
  std::uint32_t source_bytes{};
  GltfPoint3 point;
  GltfPoint3 normal;
  std::array<std::uint16_t, 4> color{65535, 65535, 65535, 65535};
  bool normal_present{};
  bool color_present{};
};

struct GltfTriangleRecord {
  std::uint64_t ordinal{};
  std::uint32_t node_index{};
  std::uint32_t mesh_index{};
  std::uint32_t primitive_index{};
  std::uint32_t triangle_in_primitive{};
  std::array<std::uint64_t, 3> vertex_ordinals{};
  GltfPoint3 normal;
  std::array<GltfPoint3, 3> vertices{};
  double area{};
  bool degenerate{};
};

using GltfVertexCallback = std::function<void(const GltfVertexRecord&)>;
using GltfTriangleCallback = std::function<void(const GltfTriangleRecord&)>;

struct GltfScanResult {
  std::uint64_t input_bytes{};
  std::uint64_t json_bytes{};
  std::uint64_t binary_chunk_bytes{};
  std::uint64_t unknown_chunk_count{};
  std::uint64_t json_value_count{};
  std::uint64_t maximum_json_depth{};
  std::uint64_t buffer_count{};
  std::uint64_t buffer_view_count{};
  std::uint64_t accessor_count{};
  std::uint64_t mesh_count{};
  std::uint64_t primitive_count{};
  std::uint64_t material_count{};
  std::uint64_t node_count{};
  std::uint64_t scene_count{};
  std::uint64_t image_count{};
  std::uint64_t animation_count{};
  std::uint64_t external_resource_count{};
  std::uint64_t embedded_resource_count{};
  std::uint64_t declared_buffer_bytes{};
  std::uint64_t resolved_buffer_bytes{};
  std::uint64_t sparse_accessor_count{};
  std::uint64_t geometry_vertex_count{};
  std::uint64_t geometry_triangle_count{};
  std::uint64_t point_primitive_count{};
  std::uint64_t line_primitive_count{};
  std::uint64_t degenerate_triangle_count{};
  std::uint64_t vertex_index_record_count{};
  std::uint64_t triangle_index_record_count{};
  std::uint64_t geometry_index_bytes{};
  std::uint64_t invalid_record_count{};
  double surface_area{};
  GltfPoint3 bounds_min{};
  GltfPoint3 bounds_max{};
  bool binary_glb{};
  bool mesh_quantization_used{};
  bool default_scene_present{};
  bool bounds_present{};
  bool geometry_index_complete{};
  bool scan_complete{};
  bool structure_ok{};
  std::vector<std::string> errors;
};

struct GltfGeometryIndexSummary {
  std::uint64_t vertex_count{};
  std::uint64_t triangle_count{};
  std::uint64_t input_bytes{};
  std::uint64_t index_bytes{};
};

class GltfGeometryIndexWriter {
 public:
  explicit GltfGeometryIndexWriter(std::iostream& output);
  void write_vertex(const GltfVertexRecord& record);
  void write_triangle(const GltfTriangleRecord& record);
  GltfGeometryIndexSummary finish(const GltfScanResult& result);

 private:
  std::iostream& output_;
  std::uint64_t vertex_count_{};
  std::uint64_t triangle_count_{};
  bool triangle_section_started_{false};
  bool finished_{false};
};

GltfScanResult scan_gltf(
    const std::filesystem::path& path,
    const GltfVertexCallback& vertex_callback = {},
    const GltfTriangleCallback& triangle_callback = {});
void write_gltf_scan_json(std::ostream& output, const GltfScanResult& result);

}  // namespace foundry::cad_geometry
