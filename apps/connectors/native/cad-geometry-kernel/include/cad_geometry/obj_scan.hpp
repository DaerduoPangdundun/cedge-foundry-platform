#pragma once

#include "cad_geometry/stl_scan.hpp"

#include <array>
#include <cstdint>
#include <functional>
#include <iosfwd>
#include <string>
#include <vector>

namespace foundry::cad_geometry {

inline constexpr std::uint32_t obj_triangle_index_version = 1;
inline constexpr std::uint32_t obj_triangle_index_header_bytes = 64;

struct ObjTriangleRecord {
  std::uint64_t ordinal{};
  std::uint64_t start_offset{};
  std::uint64_t end_offset{};
  std::uint64_t face_ordinal{};
  std::uint32_t triangle_in_face{};
  std::uint32_t source_vertex_count{};
  StlPoint3 normal;
  std::array<StlPoint3, 3> vertices{};
  double area{};
  bool degenerate{};
  bool supplied_normal_present{};
  bool normal_consistent{};
  std::string object_name;
  std::string group_name;
  std::string material_name;
  std::string smoothing_group;
};

using ObjTriangleCallback = std::function<void(const ObjTriangleRecord&)>;

struct ObjScanResult {
  std::uint64_t input_bytes{};
  std::uint64_t line_count{};
  std::uint64_t vertex_count{};
  std::uint64_t texture_coordinate_count{};
  std::uint64_t normal_count{};
  std::uint64_t face_count{};
  std::uint64_t triangle_count{};
  std::uint64_t degenerate_triangle_count{};
  std::uint64_t supplied_normal_triangle_count{};
  std::uint64_t inconsistent_normal_count{};
  std::uint64_t ignored_statement_count{};
  std::uint64_t invalid_statement_count{};
  std::uint64_t maximum_line_bytes{};
  std::uint64_t maximum_face_vertices{};
  std::uint64_t triangle_index_record_count{};
  std::uint64_t triangle_index_bytes{};
  std::uint64_t triangle_index_payload_bytes{};
  std::uint64_t triangle_index_directory_bytes{};
  double surface_area{};
  StlPoint3 bounds_min{};
  StlPoint3 bounds_max{};
  bool bounds_present{};
  bool scan_complete{};
  bool structure_ok{};
  bool triangle_index_complete{};
  std::vector<std::string> errors;
};

struct ObjTriangleIndexSummary {
  std::uint64_t record_count{};
  std::uint64_t input_bytes{};
  std::uint64_t payload_bytes{};
  std::uint64_t directory_bytes{};
  std::uint64_t index_bytes{};
};

class ObjTriangleIndexWriter {
 public:
  explicit ObjTriangleIndexWriter(std::iostream& output);
  void write(const ObjTriangleRecord& record);
  ObjTriangleIndexSummary finish(std::uint64_t input_bytes, bool structure_ok);

 private:
  std::iostream& output_;
  std::uint64_t record_count_{};
  std::uint64_t payload_bytes_{};
  std::uint64_t last_source_start_offset_{};
  std::vector<std::uint64_t> record_offsets_;
  bool finished_{false};
};

ObjScanResult scan_obj(std::istream& input, const ObjTriangleCallback& callback = {});
void write_obj_scan_json(std::ostream& output, const ObjScanResult& result);

}  // namespace foundry::cad_geometry
