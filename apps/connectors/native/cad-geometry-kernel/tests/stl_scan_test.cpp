#include "cad_geometry/protocol.hpp"
#include "cad_geometry/stl_scan.hpp"

#include <array>
#include <bit>
#include <cstdlib>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

namespace cad = foundry::cad_geometry;
namespace protocol = foundry::cad_geometry::protocol;

namespace {
void require(bool condition, const char* message) {
  if (!condition) {
    std::cerr << "FAILED: " << message << '\n';
    std::exit(1);
  }
}

void append_u32(std::string& value, std::uint32_t item) {
  for (int shift = 0; shift < 32; shift += 8) value.push_back(static_cast<char>((item >> shift) & 0xffU));
}

void append_float(std::string& value, float item) {
  append_u32(value, std::bit_cast<std::uint32_t>(item));
}
}

int main() {
  const std::string ascii =
      "solid triangle\n"
      " facet normal 0 0 1\n outer loop\n"
      "  vertex 0 0 0\n  vertex 1 0 0\n  vertex 0 1 0\n"
      " endloop\n endfacet\nendsolid triangle\n";
  std::stringstream ascii_input(ascii);
  std::vector<cad::StlFacetRecord> ascii_records;
  const auto ascii_result = cad::scan_stl(ascii_input, [&](const auto& record) {
    ascii_records.push_back(record);
  });
  require(ascii_result.structure_ok && !ascii_result.binary, "ASCII STL accepted");
  require(ascii_result.facet_count == 1 && ascii_result.surface_area == 0.5,
          "ASCII STL geometry metrics");
  require(ascii_records[0].normal_consistent && !ascii_records[0].degenerate,
          "ASCII STL normal evidence");

  std::string binary(80, '\0');
  append_u32(binary, 1);
  for (const float item : std::array<float, 12>{
           0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 2, 0}) append_float(binary, item);
  binary.push_back('\x07');
  binary.push_back('\0');
  std::stringstream binary_input(binary, std::ios::in | std::ios::binary);
  std::stringstream index(std::ios::in | std::ios::out | std::ios::binary);
  cad::StlFacetIndexWriter writer(index);
  std::vector<cad::StlFacetRecord> binary_records;
  const auto binary_result = cad::scan_stl(binary_input, [&](const auto& record) {
    binary_records.push_back(record);
    writer.write(record);
  });
  require(binary_result.structure_ok && binary_result.binary, "binary STL accepted");
  require(binary_result.facet_count == 1 && binary_result.surface_area == 2.0,
          "binary STL geometry metrics");
  require(binary_records[0].attribute == 7 && binary_records[0].start_offset == 84,
          "binary STL attribute and source offset");
  const auto summary = writer.finish(binary_result.input_bytes, true);
  require(summary.record_count == 1 && summary.payload_bytes == 136 &&
          summary.index_bytes == index.str().size(), "STL facet index finalized");
  index.seekg(0);
  std::array<char, 8> magic{};
  index.read(magic.data(), static_cast<std::streamsize>(magic.size()));
  require(magic == std::array<char, 8>{'C','A','D','S','T','L','0','1'}, "STL index magic");
  require(protocol::read_little_endian<std::uint32_t>(index) == 1, "STL index version");

  std::stringstream malformed(
      "solid broken\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nendsolid broken\n");
  require(!cad::scan_stl(malformed).structure_ok, "malformed ASCII STL rejected");

  std::string empty_binary(80, '\0');
  append_u32(empty_binary, 0);
  std::stringstream empty_input(empty_binary, std::ios::in | std::ios::binary);
  require(!cad::scan_stl(empty_input).structure_ok, "empty binary STL rejected");

  std::cout << "cad native STL scan and facet index tests passed\n";
  return 0;
}
