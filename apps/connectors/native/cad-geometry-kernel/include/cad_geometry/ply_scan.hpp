#pragma once

#include "cad_geometry/stl_scan.hpp"

#include <array>
#include <cstdint>
#include <functional>
#include <iosfwd>
#include <string>
#include <vector>

namespace foundry::cad_geometry {

inline constexpr std::uint32_t ply_mesh_index_version = 1;
inline constexpr std::uint32_t ply_mesh_index_header_bytes = 160;
inline constexpr std::uint32_t ply_vertex_index_record_bytes = 88;
inline constexpr std::uint32_t ply_triangle_index_record_bytes = 176;

enum class PlyFormat : std::uint32_t {
  ascii = 1,
  binary_little_endian = 2,
  binary_big_endian = 3,
};

struct PlyVertexRecord {
  std::uint64_t ordinal{};
  std::uint64_t start_offset{};
  std::uint64_t end_offset{};
  StlPoint3 point;
  StlPoint3 normal;
  std::array<std::uint16_t, 4> color{0, 0, 0, 65535};
  bool normal_present{};
  bool color_present{};
};

struct PlyTriangleRecord {
  std::uint64_t ordinal{};
  std::uint64_t start_offset{};
  std::uint64_t end_offset{};
  std::uint64_t face_ordinal{};
  std::uint32_t triangle_in_face{};
  std::uint32_t source_vertex_count{};
  std::array<std::uint64_t, 3> vertex_indices{};
  StlPoint3 normal;
  std::array<StlPoint3, 3> vertices{};
  double area{};
  bool degenerate{};
};

using PlyVertexCallback = std::function<void(const PlyVertexRecord&)>;
using PlyTriangleCallback = std::function<void(const PlyTriangleRecord&)>;

struct PlyScanResult {
  std::uint64_t input_bytes{};
  std::uint64_t header_bytes{};
  std::uint64_t element_count{};
  std::uint64_t property_count{};
  std::uint64_t vertex_count{};
  std::uint64_t face_count{};
  std::uint64_t triangle_count{};
  std::uint64_t degenerate_triangle_count{};
  std::uint64_t ignored_element_record_count{};
  std::uint64_t maximum_list_items{};
  std::uint64_t maximum_line_bytes{};
  std::uint64_t invalid_record_count{};
  std::uint64_t vertex_index_record_count{};
  std::uint64_t triangle_index_record_count{};
  std::uint64_t mesh_index_bytes{};
  double surface_area{};
  StlPoint3 bounds_min{};
  StlPoint3 bounds_max{};
  PlyFormat format{PlyFormat::ascii};
  bool bounds_present{};
  bool vertex_normals_present{};
  bool vertex_colors_present{};
  bool scan_complete{};
  bool structure_ok{};
  bool mesh_index_complete{};
  std::vector<std::string> errors;
};

struct PlyMeshIndexSummary {
  std::uint64_t vertex_count{};
  std::uint64_t face_count{};
  std::uint64_t triangle_count{};
  std::uint64_t input_bytes{};
  std::uint64_t index_bytes{};
};

class PlyMeshIndexWriter {
 public:
  explicit PlyMeshIndexWriter(std::iostream& output);
  void write_vertex(const PlyVertexRecord& record);
  void write_triangle(const PlyTriangleRecord& record);
  PlyMeshIndexSummary finish(const PlyScanResult& result);

 private:
  std::iostream& output_;
  std::uint64_t vertex_count_{};
  std::uint64_t triangle_count_{};
  bool triangle_section_started_{false};
  bool finished_{false};
};

PlyScanResult scan_ply(
    std::istream& input,
    const PlyVertexCallback& vertex_callback = {},
    const PlyTriangleCallback& triangle_callback = {});
void write_ply_scan_json(std::ostream& output, const PlyScanResult& result);

}  // namespace foundry::cad_geometry
