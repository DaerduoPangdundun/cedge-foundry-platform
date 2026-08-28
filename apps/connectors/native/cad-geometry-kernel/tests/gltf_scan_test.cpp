#include "cad_geometry/gltf_scan.hpp"

#include <chrono>
#include <bit>
#include <cmath>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <sstream>
#include <string>
#include <vector>

namespace cad = foundry::cad_geometry;

namespace {

void require(bool condition, const char* message) {
  if (!condition) throw std::runtime_error(message);
}

class TemporaryDirectory {
 public:
  TemporaryDirectory() {
    const auto nonce = std::chrono::steady_clock::now().time_since_epoch().count();
    path = std::filesystem::temp_directory_path() / ("foundry-gltf-test-" + std::to_string(nonce));
    std::filesystem::create_directories(path);
  }
  ~TemporaryDirectory() { std::filesystem::remove_all(path); }
  std::filesystem::path path;
};

void write_text(const std::filesystem::path& path, const std::string& value) {
  std::ofstream output(path, std::ios::binary);
  output.write(value.data(), static_cast<std::streamsize>(value.size()));
  if (!output) throw std::runtime_error("failed to write glTF test fixture");
}

void append_u32(std::vector<unsigned char>& bytes, std::uint32_t value) {
  bytes.push_back(static_cast<unsigned char>(value & 0xffU));
  bytes.push_back(static_cast<unsigned char>((value >> 8U) & 0xffU));
  bytes.push_back(static_cast<unsigned char>((value >> 16U) & 0xffU));
  bytes.push_back(static_cast<unsigned char>((value >> 24U) & 0xffU));
}

void append_u16(std::vector<unsigned char>& bytes, std::uint16_t value) {
  bytes.push_back(static_cast<unsigned char>(value & 0xffU));
  bytes.push_back(static_cast<unsigned char>((value >> 8U) & 0xffU));
}

void test_embedded_gltf_structure() {
  TemporaryDirectory temporary;
  const auto path = temporary.path / "triangle.gltf";
  write_text(path,
      "{\"asset\":{\"version\":\"2.0\"},"
      "\"buffers\":[{\"byteLength\":12,\"uri\":\"data:application/octet-stream;base64,AAAAAAAAAAAAAAAA\"}],"
      "\"bufferViews\":[{\"buffer\":0,\"byteOffset\":0,\"byteLength\":12}],"
      "\"accessors\":[{\"bufferView\":0,\"componentType\":5126,\"count\":1,\"type\":\"VEC3\"}],"
      "\"meshes\":[{\"primitives\":[{\"attributes\":{\"POSITION\":0},\"mode\":0}]}],"
      "\"nodes\":[{\"mesh\":0}],\"scenes\":[{\"nodes\":[0]}],\"scene\":0}");
  const auto result = cad::scan_gltf(path);
  require(result.structure_ok, "embedded glTF must validate");
  require(!result.binary_glb && result.buffer_count == 1 && result.buffer_view_count == 1,
          "embedded glTF buffer metrics mismatch");
  require(result.accessor_count == 1 && result.mesh_count == 1 && result.primitive_count == 1,
          "embedded glTF structural counts mismatch");
  require(result.embedded_resource_count == 1 && result.default_scene_present,
          "embedded glTF scene/resource evidence mismatch");
  require(result.geometry_vertex_count == 1 && result.point_primitive_count == 1,
          "embedded glTF point geometry mismatch");
}

void test_world_transformed_triangle_and_index() {
  TemporaryDirectory temporary;
  const auto path = temporary.path / "triangle.gltf";
  std::vector<unsigned char> binary;
  for (const float value : {0.0F, 0.0F, 0.0F, 1.0F, 0.0F, 0.0F, 0.0F, 1.0F, 0.0F}) {
    append_u32(binary, std::bit_cast<std::uint32_t>(value));
  }
  std::ofstream buffer_output(temporary.path / "mesh.bin", std::ios::binary);
  buffer_output.write(reinterpret_cast<const char*>(binary.data()), static_cast<std::streamsize>(binary.size()));
  buffer_output.close();
  write_text(path,
      "{\"asset\":{\"version\":\"2.0\"},"
      "\"buffers\":[{\"byteLength\":36,\"uri\":\"mesh.bin\"}],"
      "\"bufferViews\":[{\"buffer\":0,\"byteLength\":36}],"
      "\"accessors\":[{\"bufferView\":0,\"componentType\":5126,\"count\":3,\"type\":\"VEC3\"}],"
      "\"meshes\":[{\"primitives\":[{\"attributes\":{\"POSITION\":0}}]}],"
      "\"nodes\":[{\"mesh\":0,\"translation\":[10,20,30]}],"
      "\"scenes\":[{\"nodes\":[0]}],\"scene\":0}");
  std::vector<cad::GltfVertexRecord> vertices;
  std::vector<cad::GltfTriangleRecord> triangles;
  const auto result = cad::scan_gltf(
      path,
      [&](const cad::GltfVertexRecord& record) { vertices.push_back(record); },
      [&](const cad::GltfTriangleRecord& record) { triangles.push_back(record); });
  require(result.structure_ok && vertices.size() == 3 && triangles.size() == 1,
          "glTF triangle geometry must materialize");
  require(vertices[0].point.x == 10 && vertices[0].point.y == 20 && vertices[0].point.z == 30,
          "glTF node translation was not applied");
  require(std::abs(triangles[0].area - 0.5) < 1e-12, "glTF triangle area mismatch");
  std::stringstream index(std::ios::in | std::ios::out | std::ios::binary);
  cad::GltfGeometryIndexWriter writer(index);
  for (const auto& vertex : vertices) writer.write_vertex(vertex);
  for (const auto& triangle : triangles) writer.write_triangle(triangle);
  const auto summary = writer.finish(result);
  require(summary.vertex_count == 3 && summary.triangle_count == 1,
          "glTF geometry index counts mismatch");
  require(index.str().substr(0, 8) == "CADGLT01", "glTF geometry index magic mismatch");
}

void test_minimal_glb_container() {
  TemporaryDirectory temporary;
  const auto path = temporary.path / "scene.glb";
  std::string json = "{\"asset\":{\"version\":\"2.0\"}}";
  while (json.size() % 4 != 0) json.push_back(' ');
  std::vector<unsigned char> bytes;
  append_u32(bytes, 0x46546c67U);
  append_u32(bytes, 2);
  append_u32(bytes, static_cast<std::uint32_t>(20 + json.size()));
  append_u32(bytes, static_cast<std::uint32_t>(json.size()));
  append_u32(bytes, 0x4e4f534aU);
  bytes.insert(bytes.end(), json.begin(), json.end());
  std::ofstream output(path, std::ios::binary);
  output.write(reinterpret_cast<const char*>(bytes.data()), static_cast<std::streamsize>(bytes.size()));
  output.close();
  const auto result = cad::scan_gltf(path);
  require(result.structure_ok && result.binary_glb, "minimal GLB must validate");
  require(result.json_bytes != 0 && result.binary_chunk_bytes == 0, "minimal GLB metrics mismatch");
}

void test_external_resource_escape_fails_closed() {
  TemporaryDirectory temporary;
  const auto path = temporary.path / "escape.gltf";
  write_text(path,
      "{\"asset\":{\"version\":\"2.0\"},"
      "\"buffers\":[{\"byteLength\":4,\"uri\":\"../escape.bin\"}]}");
  const auto result = cad::scan_gltf(path);
  require(!result.structure_ok && result.invalid_record_count != 0,
          "external glTF traversal must fail closed");
}

void test_accessor_overrun_fails_closed() {
  TemporaryDirectory temporary;
  const auto path = temporary.path / "overrun.gltf";
  write_text(path,
      "{\"asset\":{\"version\":\"2.0\"},"
      "\"buffers\":[{\"byteLength\":4,\"uri\":\"data:application/octet-stream;base64,AAAAAA==\"}],"
      "\"bufferViews\":[{\"buffer\":0,\"byteLength\":4}],"
      "\"accessors\":[{\"bufferView\":0,\"componentType\":5126,\"count\":1,\"type\":\"VEC3\"}]}");
  const auto result = cad::scan_gltf(path);
  require(!result.structure_ok, "glTF accessor overrun must fail closed");
}

void test_node_cycle_fails_closed() {
  TemporaryDirectory temporary;
  const auto path = temporary.path / "cycle.gltf";
  write_text(path,
      "{\"asset\":{\"version\":\"2.0\"},"
      "\"nodes\":[{\"children\":[1]},{\"children\":[0]}],"
      "\"scenes\":[{\"nodes\":[0]}]}");
  const auto result = cad::scan_gltf(path);
  require(!result.structure_ok, "glTF node cycle must fail closed");
}

void test_sparse_accessor_materializes_implicit_and_override_values() {
  TemporaryDirectory temporary;
  const auto path = temporary.path / "sparse.gltf";
  std::vector<unsigned char> binary{1, 2, 0, 0};
  for (const float value : {1.0F, 0.0F, 0.0F, 0.0F, 2.0F, 0.0F}) {
    append_u32(binary, std::bit_cast<std::uint32_t>(value));
  }
  std::ofstream output(temporary.path / "sparse.bin", std::ios::binary);
  output.write(reinterpret_cast<const char*>(binary.data()), static_cast<std::streamsize>(binary.size()));
  output.close();
  write_text(path,
      "{\"asset\":{\"version\":\"2.0\"},"
      "\"buffers\":[{\"byteLength\":28,\"uri\":\"sparse.bin\"}],"
      "\"bufferViews\":[{\"buffer\":0,\"byteLength\":2},{\"buffer\":0,\"byteOffset\":4,\"byteLength\":24}],"
      "\"accessors\":[{\"componentType\":5126,\"count\":3,\"type\":\"VEC3\","
      "\"sparse\":{\"count\":2,\"indices\":{\"bufferView\":0,\"componentType\":5121},"
      "\"values\":{\"bufferView\":1}}}],"
      "\"meshes\":[{\"primitives\":[{\"attributes\":{\"POSITION\":0},\"mode\":0}]}]}" );
  std::vector<cad::GltfVertexRecord> vertices;
  const auto result = cad::scan_gltf(path, [&](const cad::GltfVertexRecord& record) { vertices.push_back(record); });
  require(result.structure_ok && result.sparse_accessor_count == 1 && vertices.size() == 3,
          "glTF sparse accessor must materialize all values");
  require(vertices[0].point.x == 0 && vertices[0].point.y == 0 && vertices[0].source_bytes == 0 &&
          vertices[0].source_buffer_index == UINT32_MAX, "glTF implicit sparse base value mismatch");
  require(vertices[1].point.x == 1 && vertices[2].point.y == 2 && vertices[1].source_offset == 4,
          "glTF sparse override value/evidence mismatch");
}

void test_sparse_accessor_indices_fail_closed() {
  TemporaryDirectory temporary;
  const auto path = temporary.path / "bad-sparse.gltf";
  std::vector<unsigned char> binary{2, 1, 0, 0};
  binary.resize(28);
  std::ofstream output(temporary.path / "sparse.bin", std::ios::binary);
  output.write(reinterpret_cast<const char*>(binary.data()), static_cast<std::streamsize>(binary.size()));
  output.close();
  write_text(path,
      "{\"asset\":{\"version\":\"2.0\"},\"buffers\":[{\"byteLength\":28,\"uri\":\"sparse.bin\"}],"
      "\"bufferViews\":[{\"buffer\":0,\"byteLength\":2},{\"buffer\":0,\"byteOffset\":4,\"byteLength\":24}],"
      "\"accessors\":[{\"componentType\":5126,\"count\":3,\"type\":\"VEC3\",\"sparse\":{\"count\":2,"
      "\"indices\":{\"bufferView\":0,\"componentType\":5121},\"values\":{\"bufferView\":1}}}]}" );
  require(!cad::scan_gltf(path).structure_ok, "unordered glTF sparse indices must fail closed");
}

void test_mesh_quantization_positions() {
  TemporaryDirectory temporary;
  const auto path = temporary.path / "quantized.gltf";
  std::vector<unsigned char> binary;
  for (const auto value : std::array<std::int16_t, 9>{0, 0, 0, 2, 0, 0, 0, 2, 0}) {
    append_u16(binary, static_cast<std::uint16_t>(value));
  }
  std::ofstream output(temporary.path / "mesh.bin", std::ios::binary);
  output.write(reinterpret_cast<const char*>(binary.data()), static_cast<std::streamsize>(binary.size()));
  output.close();
  write_text(path,
      "{\"asset\":{\"version\":\"2.0\"},\"extensionsUsed\":[\"KHR_mesh_quantization\"],"
      "\"extensionsRequired\":[\"KHR_mesh_quantization\"],\"buffers\":[{\"byteLength\":18,\"uri\":\"mesh.bin\"}],"
      "\"bufferViews\":[{\"buffer\":0,\"byteLength\":18}],"
      "\"accessors\":[{\"bufferView\":0,\"componentType\":5122,\"count\":3,\"type\":\"VEC3\"}],"
      "\"meshes\":[{\"primitives\":[{\"attributes\":{\"POSITION\":0}}]}],"
      "\"nodes\":[{\"mesh\":0,\"scale\":[0.5,0.5,0.5],\"translation\":[10,20,30]}]}" );
  std::vector<cad::GltfTriangleRecord> triangles;
  const auto result = cad::scan_gltf(path, {}, [&](const cad::GltfTriangleRecord& record) { triangles.push_back(record); });
  require(result.structure_ok && result.mesh_quantization_used && triangles.size() == 1,
          "KHR_mesh_quantization geometry must materialize");
  require(std::abs(triangles[0].area - 0.5) < 1e-12 && triangles[0].vertices[1].x == 11,
          "quantized glTF transform or area mismatch");
}

}  // namespace

int main() {
  try {
    test_embedded_gltf_structure();
    test_world_transformed_triangle_and_index();
    test_minimal_glb_container();
    test_external_resource_escape_fails_closed();
    test_accessor_overrun_fails_closed();
    test_node_cycle_fails_closed();
    test_sparse_accessor_materializes_implicit_and_override_values();
    test_sparse_accessor_indices_fail_closed();
    test_mesh_quantization_positions();
    std::cout << "glTF structural scan tests passed\n";
    return 0;
  } catch (const std::exception& error) {
    std::cerr << error.what() << '\n';
    return 1;
  }
}
