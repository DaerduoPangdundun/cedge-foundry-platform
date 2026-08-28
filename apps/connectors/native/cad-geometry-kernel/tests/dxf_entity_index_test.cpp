#include "cad_geometry/dxf_entity_index.hpp"
#include "cad_geometry/protocol.hpp"

#include <array>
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

std::string read_string(std::istream& input, std::uint16_t size) {
  std::string value(size, '\0');
  input.read(value.data(), static_cast<std::streamsize>(value.size()));
  require(static_cast<bool>(input), "entity index string is readable");
  return value;
}

}  // namespace

int main() {
  const std::string source =
      "0\nSECTION\n2\nBLOCKS\n"
      "0\nBLOCK\n2\nVALVE\n5\n10\n"
      "0\nLINE\n5\n11\n330\n10\n8\nPIPE\n10\n0.0\n20\n0.0\n11\n5.0\n21\n0.0\n"
      "0\nENDBLK\n0\nENDSEC\n"
      "0\nSECTION\n2\nENTITIES\n"
      "0\nINSERT\n5\n20\n330\n1F\n8\nDEVICE\n2\nVALVE\n10\n2.0\n20\n3.0\n"
      "0\nENDSEC\n0\nEOF\n";

  std::stringstream input(source);
  std::stringstream index(std::ios::in | std::ios::out | std::ios::binary);
  cad::DxfEntityIndexWriter writer(index);
  std::vector<cad::DxfEntityRecord> records;
  const auto scan = cad::scan_ascii_dxf(input, [&](const auto& record) {
    records.push_back(record);
    writer.write(record);
  });
  require(scan.structure_ok, "fixture structure is valid");
  require(records.size() == 2, "two entity records indexed");
  require(records[0].type == "LINE" && records[0].container_name == "VALVE",
          "block entity container indexed");
  require(records[0].handle == "11" && records[0].owner_handle == "10" &&
              records[0].layer == "PIPE" && records[0].tag_count == 8,
          "block entity metadata indexed");
  require(records[0].start_offset == source.find("0\nLINE") &&
              records[0].end_offset == source.find("0\nENDBLK"),
          "block entity source byte range indexed");
  require(records[1].section == cad::DxfEntitySection::entities &&
              records[1].type == "INSERT" && records[1].container_name.empty(),
          "ENTITIES record indexed");
  require(records[1].start_offset == source.find("0\nINSERT") &&
              records[1].end_offset == source.rfind("0\nENDSEC"),
          "model entity source byte range indexed");

  const auto summary = writer.finish(scan.input_bytes, scan.structure_ok);
  require(summary.record_count == 2, "index summary record count");
  require(summary.index_bytes == static_cast<std::uint64_t>(index.str().size()),
          "index summary byte size");
  require(summary.directory_bytes == 16, "index summary directory byte size");

  index.seekg(0, std::ios::beg);
  std::array<char, 8> magic{};
  index.read(magic.data(), static_cast<std::streamsize>(magic.size()));
  require(magic == std::array<char, 8>{'C', 'A', 'D', 'D', 'X', 'I', '0', '2'},
          "index header magic");
  require(protocol::read_little_endian<std::uint32_t>(index) == 2,
          "index header version");
  require(protocol::read_little_endian<std::uint32_t>(index) == 64,
          "index header size");
  require(protocol::read_little_endian<std::uint64_t>(index) == 2,
          "index header record count");
  require(protocol::read_little_endian<std::uint64_t>(index) == scan.input_bytes,
          "index header source bytes");
  require(protocol::read_little_endian<std::uint64_t>(index) == summary.payload_bytes,
          "index header payload bytes");
  const auto directory_offset = protocol::read_little_endian<std::uint64_t>(index);
  require(directory_offset == 64 + summary.payload_bytes, "index directory offset");
  require(protocol::read_little_endian<std::uint64_t>(index) == summary.directory_bytes,
          "index directory bytes");
  require(protocol::read_little_endian<std::uint32_t>(index) == 3,
          "index complete and random-access flags");
  require(protocol::read_little_endian<std::uint32_t>(index) == 0,
          "index reserved header");

  require(protocol::read_little_endian<std::uint64_t>(index) == 0,
          "first record ordinal");
  require(protocol::read_little_endian<std::uint64_t>(index) == records[0].start_offset,
          "first record source start");
  require(protocol::read_little_endian<std::uint64_t>(index) == records[0].end_offset,
          "first record source end");
  require(protocol::read_little_endian<std::uint8_t>(index) == 2,
          "first record BLOCKS section");
  static_cast<void>(protocol::read_little_endian<std::uint8_t>(index));
  static_cast<void>(protocol::read_little_endian<std::uint16_t>(index));
  require(protocol::read_little_endian<std::uint32_t>(index) == 8,
          "first record tag count");
  const auto type_bytes = protocol::read_little_endian<std::uint16_t>(index);
  const auto handle_bytes = protocol::read_little_endian<std::uint16_t>(index);
  const auto owner_bytes = protocol::read_little_endian<std::uint16_t>(index);
  const auto layer_bytes = protocol::read_little_endian<std::uint16_t>(index);
  const auto container_bytes = protocol::read_little_endian<std::uint16_t>(index);
  static_cast<void>(protocol::read_little_endian<std::uint16_t>(index));
  require(read_string(index, type_bytes) == "LINE", "indexed type payload");
  require(read_string(index, handle_bytes) == "11", "indexed handle payload");
  require(read_string(index, owner_bytes) == "10", "indexed owner payload");
  require(read_string(index, layer_bytes) == "PIPE", "indexed layer payload");
  require(read_string(index, container_bytes) == "VALVE", "indexed container payload");

  index.seekg(static_cast<std::streamoff>(directory_offset), std::ios::beg);
  require(protocol::read_little_endian<std::uint64_t>(index) == 64,
          "first random-access record offset");
  const auto second_record_offset = protocol::read_little_endian<std::uint64_t>(index);
  require(second_record_offset > 64 && second_record_offset < directory_offset,
          "second random-access record offset");

  std::cout << "cad native DXF entity index tests passed\n";
  return 0;
}
