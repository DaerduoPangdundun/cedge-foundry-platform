#pragma once

#include <array>
#include <cstdint>
#include <functional>
#include <iosfwd>
#include <string>
#include <vector>

namespace foundry::cad_geometry {

inline constexpr std::uint32_t stl_facet_index_version = 1;
inline constexpr std::uint32_t stl_facet_index_header_bytes = 64;

struct StlPoint3 {
  double x{};
  double y{};
  double z{};
};

struct StlFacetRecord {
  std::uint64_t ordinal{};
  std::uint64_t start_offset{};
  std::uint64_t end_offset{};
  StlPoint3 normal;
  std::array<StlPoint3, 3> vertices{};
  double area{};
  std::uint16_t attribute{};
  bool degenerate{};
  bool normal_consistent{};
};

using StlFacetCallback = std::function<void(const StlFacetRecord&)>;

struct StlScanResult {
  std::uint64_t input_bytes{};
  std::uint64_t facet_count{};
  std::uint64_t degenerate_facet_count{};
  std::uint64_t inconsistent_normal_count{};
  std::uint64_t invalid_record_count{};
  std::uint64_t maximum_line_bytes{};
  std::uint64_t facet_index_record_count{};
  std::uint64_t facet_index_bytes{};
  std::uint64_t facet_index_payload_bytes{};
  std::uint64_t facet_index_directory_bytes{};
  double surface_area{};
  StlPoint3 bounds_min{};
  StlPoint3 bounds_max{};
  bool binary{};
  bool bounds_present{};
  bool scan_complete{};
  bool structure_ok{};
  bool facet_index_complete{};
  std::string solid_name;
  std::vector<std::string> errors;
};

struct StlFacetIndexSummary {
  std::uint64_t record_count{};
  std::uint64_t input_bytes{};
  std::uint64_t payload_bytes{};
  std::uint64_t directory_bytes{};
  std::uint64_t index_bytes{};
};

class StlFacetIndexWriter {
 public:
  explicit StlFacetIndexWriter(std::iostream& output);
  void write(const StlFacetRecord& record);
  StlFacetIndexSummary finish(std::uint64_t input_bytes, bool structure_ok);

 private:
  std::iostream& output_;
  std::uint64_t record_count_{};
  std::uint64_t payload_bytes_{};
  std::uint64_t last_source_end_offset_{};
  std::vector<std::uint64_t> record_offsets_;
  bool finished_{false};
};

StlScanResult scan_stl(std::istream& input, const StlFacetCallback& callback = {});
void write_stl_scan_json(std::ostream& output, const StlScanResult& result);

}  // namespace foundry::cad_geometry
