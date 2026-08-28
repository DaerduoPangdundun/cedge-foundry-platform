#include "cad_geometry/obj_scan.hpp"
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
}

int main() {
  const std::string source =
      "# governed quad\n"
      "o Pump Housing\ng shell\nusemtl steel\ns 1\n"
      "v 0 0 0\nv 2 0 0\nv 2 2 0\nv 0 2 0\n"
      "vn 0 0 1\nvt 0 0\nvt 1 0\nvt 1 1\nvt 0 1\n"
      "f -4/1/1 -3/2/1 -2/3/1 -1/4/1\n";
  std::stringstream input(source);
  std::stringstream index(std::ios::in | std::ios::out | std::ios::binary);
  cad::ObjTriangleIndexWriter writer(index);
  std::vector<cad::ObjTriangleRecord> records;
  const auto result = cad::scan_obj(input, [&](const auto& record) {
    records.push_back(record);
    writer.write(record);
  });
  require(result.structure_ok && result.vertex_count == 4 && result.face_count == 1,
          "OBJ quad structure accepted");
  require(result.triangle_count == 2 && result.surface_area == 4.0,
          "OBJ quad triangulated with exact area");
  require(records[0].object_name == "Pump Housing" && records[0].group_name == "shell" &&
              records[0].material_name == "steel" && records[0].smoothing_group == "1",
          "OBJ semantic ownership indexed");
  require(records[0].supplied_normal_present && records[0].normal_consistent,
          "OBJ supplied normals validated");
  require(records[1].start_offset == records[0].start_offset &&
              records[1].triangle_in_face == 1,
          "triangles retain shared source face range");
  const auto summary = writer.finish(result.input_bytes, true);
  require(summary.record_count == 2 && summary.directory_bytes == 16 &&
              summary.index_bytes == index.str().size(),
          "OBJ triangle index finalized");
  index.seekg(0);
  std::array<char, 8> magic{};
  index.read(magic.data(), static_cast<std::streamsize>(magic.size()));
  require(magic == std::array<char, 8>{'C','A','D','O','B','J','0','1'}, "OBJ index magic");
  require(protocol::read_little_endian<std::uint32_t>(index) == 1, "OBJ index version");

  std::stringstream invalid("v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 99\n");
  require(!cad::scan_obj(invalid).structure_ok, "OBJ unresolved vertex reference rejected");

  std::cout << "cad native OBJ scan and triangle index tests passed\n";
  return 0;
}
