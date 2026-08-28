#pragma once

#include <array>
#include <cstdint>
#include <functional>
#include <iosfwd>
#include <map>
#include <optional>
#include <string>

namespace foundry::cad_geometry {

enum class DxfEntitySection : std::uint8_t {
  entities = 1,
  blocks = 2,
};

struct DxfEntityRecord {
  std::uint64_t ordinal{};
  std::uint64_t start_offset{};
  std::uint64_t end_offset{};
  DxfEntitySection section{DxfEntitySection::entities};
  std::uint32_t tag_count{};
  std::string type;
  std::string handle;
  std::string owner_handle;
  std::string layer{"0"};
  std::string container_name;
};

using DxfEntityConsumer = std::function<void(const DxfEntityRecord&)>;

struct DxfScanResult {
  std::string format{"ascii_dxf"};
  std::string acad_version;
  std::optional<std::int64_t> ins_units;
  std::optional<std::int64_t> measurement;
  std::optional<std::array<double, 3>> ext_min;
  std::optional<std::array<double, 3>> ext_max;
  std::uint64_t input_bytes{};
  std::uint64_t line_count{};
  std::uint64_t tag_count{};
  std::uint64_t zero_code_tag_count{};
  std::uint64_t entity_record_count{};
  std::uint64_t entities_section_record_count{};
  std::uint64_t blocks_section_record_count{};
  std::uint64_t handle_count{};
  std::uint64_t layer_reference_count{};
  std::uint64_t section_count{};
  std::uint64_t header_section_count{};
  std::uint64_t entities_section_count{};
  std::uint64_t end_section_count{};
  std::uint64_t eof_count{};
  std::uint64_t tags_after_eof{};
  std::uint64_t invalid_group_code_line{};
  std::uint64_t invalid_section_name_count{};
  std::uint64_t invalid_header_value_count{};
  std::uint64_t maximum_line_bytes{};
  std::uint64_t maximum_value_bytes{};
  std::uint64_t proxy_entity_count{};
  std::uint64_t proxy_graphics_declared_bytes{};
  std::uint64_t proxy_graphics_chunk_bytes{};
  std::uint64_t proxy_entity_data_declared_bytes{};
  std::uint64_t proxy_entity_data_chunk_bytes{};
  std::uint64_t proxy_object_id_count{};
  std::uint64_t invalid_proxy_evidence_count{};
  std::uint64_t entity_index_record_count{};
  std::uint64_t entity_index_bytes{};
  std::uint64_t entity_index_payload_bytes{};
  std::uint64_t entity_index_directory_bytes{};
  std::map<std::string, std::uint64_t> entity_type_counts;
  std::map<std::string, std::uint64_t> layer_counts;
  std::map<std::string, std::uint64_t> proxy_class_id_counts;
  bool even_line_count{};
  bool group_codes_valid{};
  bool section_nesting_valid{};
  bool header_values_valid{};
  bool utf8_valid{};
  bool has_non_ascii{};
  bool distribution_truncated{};
  bool binary_dxf{};
  bool entity_index_complete{};
  bool structure_ok{};
};

DxfScanResult scan_ascii_dxf(
    std::istream& input,
    const DxfEntityConsumer& entity_consumer = {});
void write_dxf_scan_json(std::ostream& output, const DxfScanResult& result);

}  // namespace foundry::cad_geometry
