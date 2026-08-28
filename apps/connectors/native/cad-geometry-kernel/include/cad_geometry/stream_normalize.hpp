#pragma once

#include <cstdint>
#include <iosfwd>

namespace foundry::cad_geometry {

struct StreamNormalizeResult {
  std::uint64_t input_bytes{};
  std::uint64_t output_bytes{};
  std::uint64_t crcrlf_replacements{};
};

StreamNormalizeResult normalize_libredwg_crcrlf(std::istream& input, std::ostream& output);

}  // namespace foundry::cad_geometry
