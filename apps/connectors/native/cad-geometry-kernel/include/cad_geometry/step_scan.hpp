#pragma once

#include <cstdint>
#include <functional>
#include <iosfwd>
#include <map>
#include <string>
#include <vector>

namespace foundry::cad_geometry {

inline constexpr std::uint32_t step_entity_index_version = 1;
inline constexpr std::uint32_t step_entity_index_header_bytes = 64;

struct StepEntityRecord {
  std::uint64_t ordinal{};
  std::uint64_t start_offset{};
  std::uint64_t end_offset{};
  std::uint64_t instance_id{};
  std::uint32_t argument_bytes{};
  std::uint32_t reference_count{};
  std::uint16_t max_nesting_depth{};
  std::string entity_type;
  std::vector<std::uint64_t> reference_ids;
};

using StepEntityCallback = std::function<void(const StepEntityRecord&)>;

struct StepScanResult {
  std::uint64_t input_bytes{};
  std::uint64_t statement_count{};
  std::uint64_t header_section_count{};
  std::uint64_t data_section_count{};
  std::uint64_t endsec_count{};
  std::uint64_t entity_count{};
  std::uint64_t reference_count{};
  std::uint64_t maximum_nesting_depth{};
  std::uint64_t invalid_statement_count{};
  std::uint64_t unresolved_reference_count{};
  std::uint64_t entity_index_record_count{};
  std::uint64_t entity_index_bytes{};
  std::uint64_t entity_index_payload_bytes{};
  std::uint64_t entity_index_directory_bytes{};
  bool signature_present{};
  bool end_signature_present{};
  bool scan_complete{};
  bool structure_ok{};
  bool entity_index_complete{};
  std::vector<std::string> schema_names;
  std::map<std::string, std::uint64_t> entity_type_counts;
  std::vector<std::string> errors;
};

struct StepEntityIndexSummary {
  std::uint64_t record_count{};
  std::uint64_t input_bytes{};
  std::uint64_t payload_bytes{};
  std::uint64_t directory_bytes{};
  std::uint64_t index_bytes{};
};

class StepEntityIndexWriter {
 public:
  explicit StepEntityIndexWriter(std::iostream& output);
  void write(const StepEntityRecord& record);
  StepEntityIndexSummary finish(std::uint64_t input_bytes, bool structure_ok);

 private:
  std::iostream& output_;
  std::uint64_t record_count_{};
  std::uint64_t payload_bytes_{};
  std::uint64_t last_source_end_offset_{};
  std::vector<std::uint64_t> record_offsets_;
  bool finished_{false};
};

StepScanResult scan_step_spf(std::istream& input, const StepEntityCallback& callback = {});
void write_step_scan_json(std::ostream& output, const StepScanResult& result);

}  // namespace foundry::cad_geometry
