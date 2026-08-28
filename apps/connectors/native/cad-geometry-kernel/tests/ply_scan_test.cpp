#include "cad_geometry/ply_scan.hpp"

#include <bit>
#include <array>
#include <cmath>
#include <cstdint>
#include <iostream>
#include <sstream>
#include <stdexcept>
#include <string>
#include <type_traits>
#include <vector>

namespace cad = foundry::cad_geometry;

namespace {

void require(bool condition, const char* message) {
  if (!condition) throw std::runtime_error(message);
}

template <typename Integer>
void append_integer(std::string& output, Integer value, bool little_endian) {
  using Unsigned = std::make_unsigned_t<Integer>;
  const auto raw = static_cast<Unsigned>(value);
  for (std::size_t index = 0; index < sizeof(Integer); ++index) {
    const auto shift_index = little_endian ? index : sizeof(Integer) - index - 1U;
    output.push_back(static_cast<char>((raw >> (shift_index * 8U)) & 0xffU));
  }
}

void append_float(std::string& output, float value, bool little_endian) {
  append_integer(output, std::bit_cast<std::uint32_t>(value), little_endian);
}

void test_ascii_quad_and_index() {
  const std::string source =
      "ply\n"
      "format ascii 1.0\n"
      "comment governed fixture\n"
      "element vertex 4\n"
      "property float x\nproperty float y\nproperty float z\n"
      "property float nx\nproperty float ny\nproperty float nz\n"
      "property uchar red\nproperty uchar green\nproperty uchar blue\n"
      "element face 1\nproperty list uchar int vertex_indices\n"
      "end_header\n"
      "0 0 0 0 0 1 255 0 0\n"
      "2 0 0 0 0 1 0 255 0\n"
      "2 2 0 0 0 1 0 0 255\n"
      "0 2 0 0 0 1 255 255 255\n"
      "4 0 1 2 3\n";
  std::istringstream input(source, std::ios::binary);
  std::vector<cad::PlyVertexRecord> vertices;
  std::vector<cad::PlyTriangleRecord> triangles;
  const auto result = cad::scan_ply(
      input,
      [&](const cad::PlyVertexRecord& record) { vertices.push_back(record); },
      [&](const cad::PlyTriangleRecord& record) { triangles.push_back(record); });
  require(result.structure_ok, "ASCII PLY must validate");
  require(result.format == cad::PlyFormat::ascii, "ASCII PLY format mismatch");
  require(result.vertex_count == 4 && result.face_count == 1 && result.triangle_count == 2,
          "ASCII PLY counts mismatch");
  require(result.vertex_normals_present && result.vertex_colors_present,
          "ASCII PLY semantic vertex properties missing");
  require(std::abs(result.surface_area - 4.0) < 1e-12, "ASCII PLY surface area mismatch");
  require(vertices[0].color[0] == 65535 && vertices[0].color[1] == 0,
          "ASCII PLY colors were not normalized");
  require(triangles[0].vertex_indices[0] == 0 && triangles[1].vertex_indices[2] == 3,
          "ASCII PLY triangulation indices mismatch");

  std::stringstream index(std::ios::in | std::ios::out | std::ios::binary);
  cad::PlyMeshIndexWriter writer(index);
  for (const auto& vertex : vertices) writer.write_vertex(vertex);
  for (const auto& triangle : triangles) writer.write_triangle(triangle);
  const auto summary = writer.finish(result);
  require(summary.vertex_count == 4 && summary.triangle_count == 2, "PLY index counts mismatch");
  require(summary.index_bytes == cad::ply_mesh_index_header_bytes +
              4U * cad::ply_vertex_index_record_bytes + 2U * cad::ply_triangle_index_record_bytes,
          "PLY fixed index size mismatch");
  require(index.str().substr(0, 8) == "CADPLY01", "PLY index magic mismatch");
}

std::string binary_triangle(bool little_endian) {
  std::string source =
      "ply\nformat " + std::string(little_endian ? "binary_little_endian" : "binary_big_endian") +
      " 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\n"
      "element face 1\nproperty list uchar int vertex_indices\nend_header\n";
  for (const auto point : std::vector<std::array<float, 3>>{{0, 0, 0}, {2, 0, 0}, {0, 2, 0}}) {
    append_float(source, point[0], little_endian);
    append_float(source, point[1], little_endian);
    append_float(source, point[2], little_endian);
  }
  append_integer<std::uint8_t>(source, 3, little_endian);
  append_integer<std::int32_t>(source, 0, little_endian);
  append_integer<std::int32_t>(source, 1, little_endian);
  append_integer<std::int32_t>(source, 2, little_endian);
  return source;
}

void test_binary_endianness() {
  for (const bool little_endian : {true, false}) {
    const auto source = binary_triangle(little_endian);
    std::istringstream input(source, std::ios::binary);
    const auto result = cad::scan_ply(input);
    require(result.structure_ok, "binary PLY must validate");
    require(result.triangle_count == 1 && std::abs(result.surface_area - 2.0) < 1e-12,
            "binary PLY geometry mismatch");
    require(result.format == (little_endian ? cad::PlyFormat::binary_little_endian
                                            : cad::PlyFormat::binary_big_endian),
            "binary PLY endian detection mismatch");
  }
}

void test_point_cloud_without_faces() {
  const std::string source =
      "ply\nformat ascii 1.0\nelement vertex 2\n"
      "property double x\nproperty double y\nproperty double z\nend_header\n"
      "1 2 3\n4 5 6\n";
  std::istringstream input(source, std::ios::binary);
  const auto result = cad::scan_ply(input);
  require(result.structure_ok, "point-only PLY must validate");
  require(result.vertex_count == 2 && result.face_count == 0 && result.triangle_count == 0,
          "point-only PLY counts mismatch");
}

void test_out_of_range_face_fails_closed() {
  const std::string source =
      "ply\nformat ascii 1.0\nelement vertex 3\n"
      "property float x\nproperty float y\nproperty float z\n"
      "element face 1\nproperty list uchar int vertex_indices\nend_header\n"
      "0 0 0\n1 0 0\n0 1 0\n3 0 1 9\n";
  std::istringstream input(source, std::ios::binary);
  const auto result = cad::scan_ply(input);
  require(!result.structure_ok && result.invalid_record_count != 0,
          "out-of-range PLY face must fail closed");
}

}  // namespace

int main() {
  try {
    test_ascii_quad_and_index();
    test_binary_endianness();
    test_point_cloud_without_faces();
    test_out_of_range_face_fails_closed();
    std::cout << "PLY scan/index tests passed\n";
    return 0;
  } catch (const std::exception& error) {
    std::cerr << error.what() << '\n';
    return 1;
  }
}
