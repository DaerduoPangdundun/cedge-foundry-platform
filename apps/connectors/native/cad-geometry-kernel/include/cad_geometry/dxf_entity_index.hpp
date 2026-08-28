#pragma once

#include "cad_geometry/dxf_scan.hpp"

#include <cstdint>
#include <iosfwd>
#include <vector>

namespace foundry::cad_geometry {

inline constexpr std::uint32_t dxf_entity_index_version = 2;
inline constexpr std::uint32_t dxf_entity_index_header_bytes = 64;

struct DxfEntityIndexSummary {
  std::uint64_t record_count{};
  std::uint64_t input_bytes{};
  std::uint64_t payload_bytes{};
  std::uint64_t directory_bytes{};
  std::uint64_t index_bytes{};
};

class DxfEntityIndexWriter {
 public:
  explicit DxfEntityIndexWriter(std::iostream& output);
  void write(const DxfEntityRecord& record);
  DxfEntityIndexSummary finish(std::uint64_t input_bytes, bool structure_ok);

 private:
  std::iostream& output_;
  std::uint64_t record_count_{};
  std::uint64_t payload_bytes_{};
  std::uint64_t last_source_end_offset_{};
  std::vector<std::uint64_t> record_offsets_;
  bool finished_{false};
};

}  // namespace foundry::cad_geometry
