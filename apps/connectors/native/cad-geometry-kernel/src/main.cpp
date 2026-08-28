#include "cad_geometry/block_footprint_protocol.hpp"
#include "cad_geometry/curve_topology_protocol.hpp"
#include "cad_geometry/dxf_entity_index.hpp"
#include "cad_geometry/dxf_scan.hpp"
#include "cad_geometry/gltf_scan.hpp"
#include "cad_geometry/protocol.hpp"
#include "cad_geometry/segment_topology.hpp"
#include "cad_geometry/stream_normalize.hpp"
#include "cad_geometry/step_scan.hpp"
#include "cad_geometry/stl_scan.hpp"
#include "cad_geometry/obj_scan.hpp"
#include "cad_geometry/ply_scan.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <exception>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <limits>
#include <string>
#include <vector>

#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

namespace cad = foundry::cad_geometry;
namespace protocol = foundry::cad_geometry::protocol;

namespace {

void configure_binary_standard_streams() {
#ifdef _WIN32
  if (_setmode(_fileno(stdin), _O_BINARY) == -1 ||
      _setmode(_fileno(stdout), _O_BINARY) == -1) {
    throw std::runtime_error("failed to configure native CAD binary protocol streams");
  }
#endif
}

std::vector<cad::Segment> read_request(double& tolerance, double& cell_size, std::uint64_t& pair_budget) {
  std::array<char, 8> magic{};
  std::cin.read(magic.data(), static_cast<std::streamsize>(magic.size()));
  if (magic != protocol::request_magic) {
    throw std::runtime_error("invalid native CAD geometry request magic");
  }
  const auto version = protocol::read_little_endian<std::uint32_t>(std::cin);
  if (version != protocol::protocol_version) {
    throw std::runtime_error("unsupported native CAD geometry protocol version");
  }
  const auto segment_count = protocol::read_little_endian<std::uint32_t>(std::cin);
  pair_budget = protocol::read_little_endian<std::uint64_t>(std::cin);
  tolerance = protocol::read_little_endian<double>(std::cin);
  cell_size = protocol::read_little_endian<double>(std::cin);
  if (segment_count > protocol::max_segments) {
    throw std::runtime_error("native CAD geometry segment count exceeds safety limit");
  }
  if (!std::isfinite(tolerance) || tolerance <= 0.0 ||
      !std::isfinite(cell_size) || cell_size <= 0.0 || pair_budget == 0) {
    throw std::runtime_error("invalid native CAD geometry request bounds");
  }
  std::vector<cad::Segment> segments;
  segments.reserve(segment_count);
  for (std::uint32_t index = 0; index < segment_count; ++index) {
    cad::Segment segment;
    segment.entity = protocol::read_little_endian<std::int64_t>(std::cin);
    segment.component = protocol::read_little_endian<std::int64_t>(std::cin);
    segment.layer = protocol::read_little_endian<std::uint32_t>(std::cin);
    segment.start.x = protocol::read_little_endian<double>(std::cin);
    segment.start.y = protocol::read_little_endian<double>(std::cin);
    segment.end.x = protocol::read_little_endian<double>(std::cin);
    segment.end.y = protocol::read_little_endian<double>(std::cin);
    if (!std::isfinite(segment.start.x) || !std::isfinite(segment.start.y) ||
        !std::isfinite(segment.end.x) || !std::isfinite(segment.end.y)) {
      throw std::runtime_error("native CAD geometry request contains non-finite coordinate");
    }
    segments.push_back(segment);
  }
  return segments;
}

void write_result(const cad::Result& result) {
  std::cout.write(protocol::response_magic.data(),
                  static_cast<std::streamsize>(protocol::response_magic.size()));
  protocol::write_little_endian(std::cout, protocol::protocol_version);
  protocol::write_little_endian<std::uint8_t>(
      std::cout, result.metrics.pair_budget_exhausted ? 1 : 0);
  for (int index = 0; index < 7; ++index) {
    protocol::write_little_endian<std::uint8_t>(std::cout, 0);
  }
  protocol::write_little_endian(std::cout, result.metrics.segment_pairs_evaluated);
  protocol::write_little_endian(std::cout, result.metrics.intersection_count);
  protocol::write_little_endian(std::cout, result.metrics.same_layer_intersection_count);
  protocol::write_little_endian(std::cout, result.metrics.cross_layer_intersection_count);
  protocol::write_little_endian(std::cout, result.metrics.cross_component_intersection_count);
  protocol::write_little_endian(std::cout, result.metrics.overlap_count);
  protocol::write_little_endian(std::cout, result.metrics.same_layer_overlap_count);
  protocol::write_little_endian(std::cout, result.metrics.cross_layer_overlap_count);
  protocol::write_little_endian(std::cout, result.metrics.cross_component_overlap_count);
  protocol::write_little_endian<std::uint64_t>(std::cout, result.candidates.size());
  for (const auto& candidate : result.candidates) {
    protocol::write_little_endian<std::uint8_t>(
        std::cout, static_cast<std::uint8_t>(candidate.kind));
    protocol::write_little_endian<std::uint8_t>(std::cout, candidate.same_layer ? 1 : 0);
    protocol::write_little_endian<std::uint8_t>(std::cout, candidate.cross_component ? 1 : 0);
    for (int index = 0; index < 5; ++index) {
      protocol::write_little_endian<std::uint8_t>(std::cout, 0);
    }
    protocol::write_little_endian(std::cout, candidate.first_component);
    protocol::write_little_endian(std::cout, candidate.second_component);
  }
  if (!std::cout) {
    throw std::runtime_error("failed to write native CAD geometry response");
  }
}

int normalize_libredwg_stream(const char* input_path, const char* output_path) {
  if (std::string(input_path) == std::string(output_path)) {
    throw std::runtime_error("native CAD stream normalization requires distinct input and output paths");
  }
  std::ifstream input(input_path, std::ios::binary);
  if (!input) {
    throw std::runtime_error("failed to open native CAD stream normalization input");
  }
  std::ofstream output(output_path, std::ios::binary | std::ios::trunc);
  if (!output) {
    throw std::runtime_error("failed to open native CAD stream normalization output");
  }
  const auto result = cad::normalize_libredwg_crcrlf(input, output);
  output.close();
  if (!output) {
    throw std::runtime_error("failed to close native CAD stream normalization output");
  }
  std::cout << "{\"inputBytes\":" << result.input_bytes
            << ",\"outputBytes\":" << result.output_bytes
            << ",\"replacements\":" << result.crcrlf_replacements
            << ",\"changed\":" << (result.crcrlf_replacements > 0 ? "true" : "false")
            << "}\n";
  return 0;
}

int scan_dxf_file(const char* input_path) {
  std::ifstream input(input_path, std::ios::binary);
  if (!input) {
    throw std::runtime_error("failed to open native DXF scan input");
  }
  const auto result = cad::scan_ascii_dxf(input);
  cad::write_dxf_scan_json(std::cout, result);
  if (result.binary_dxf) {
    std::cerr << "binary DXF is not supported by native ASCII DXF scanner v1\n";
    return 3;
  }
  if (!result.structure_ok) {
    std::cerr << "ASCII DXF failed native structural validation\n";
    return 4;
  }
  return 0;
}

int index_dxf_file(const char* input_path, const char* output_path) {
  if (std::string(input_path) == std::string(output_path)) {
    throw std::runtime_error("native DXF entity index requires distinct input and output paths");
  }
  std::ifstream input(input_path, std::ios::binary);
  if (!input) {
    throw std::runtime_error("failed to open native DXF entity index input");
  }
  std::fstream output(
      output_path,
      std::ios::binary | std::ios::in | std::ios::out | std::ios::trunc);
  if (!output) {
    throw std::runtime_error("failed to open native DXF entity index output");
  }
  try {
    cad::DxfEntityIndexWriter writer(output);
    auto result = cad::scan_ascii_dxf(
        input,
        [&writer](const cad::DxfEntityRecord& record) { writer.write(record); });
    if (!result.binary_dxf && result.structure_ok) {
      const auto summary = writer.finish(result.input_bytes, result.structure_ok);
      result.entity_index_record_count = summary.record_count;
      result.entity_index_bytes = summary.index_bytes;
      result.entity_index_payload_bytes = summary.payload_bytes;
      result.entity_index_directory_bytes = summary.directory_bytes;
      result.entity_index_complete = true;
    }
    output.close();
    if (!output) {
      throw std::runtime_error("failed to close native DXF entity index output");
    }
    if (!result.entity_index_complete) {
      std::filesystem::remove(output_path);
    }
    cad::write_dxf_scan_json(std::cout, result);
    if (result.binary_dxf) {
      std::cerr << "binary DXF is not supported by native entity index v1\n";
      return 3;
    }
    if (!result.structure_ok) {
      std::cerr << "ASCII DXF failed native entity index structural validation\n";
      return 4;
    }
    return 0;
  } catch (...) {
    output.close();
    std::filesystem::remove(output_path);
    throw;
  }
}

int scan_step_file(const char* input_path) {
  std::ifstream input(input_path, std::ios::binary);
  if (!input) throw std::runtime_error("failed to open native STEP scan input");
  const auto result = cad::scan_step_spf(input);
  cad::write_step_scan_json(std::cout, result);
  if (!result.structure_ok) {
    std::cerr << "STEP-SPF failed native structural validation\n";
    return 4;
  }
  return 0;
}

int index_step_file(const char* input_path, const char* output_path) {
  if (std::string(input_path) == std::string(output_path)) {
    throw std::runtime_error("native STEP entity index requires distinct input and output paths");
  }
  std::ifstream input(input_path, std::ios::binary);
  if (!input) throw std::runtime_error("failed to open native STEP entity index input");
  std::fstream output(output_path, std::ios::binary | std::ios::in | std::ios::out | std::ios::trunc);
  if (!output) throw std::runtime_error("failed to open native STEP entity index output");
  try {
    cad::StepEntityIndexWriter writer(output);
    auto result = cad::scan_step_spf(input, [&](const cad::StepEntityRecord& record) {
      writer.write(record);
    });
    if (result.structure_ok) {
      const auto summary = writer.finish(result.input_bytes, true);
      result.entity_index_record_count = summary.record_count;
      result.entity_index_bytes = summary.index_bytes;
      result.entity_index_payload_bytes = summary.payload_bytes;
      result.entity_index_directory_bytes = summary.directory_bytes;
      result.entity_index_complete = true;
    }
    output.close();
    if (!output) throw std::runtime_error("failed to close native STEP entity index output");
    if (!result.entity_index_complete) std::filesystem::remove(output_path);
    cad::write_step_scan_json(std::cout, result);
    if (!result.structure_ok) {
      std::cerr << "STEP-SPF failed native entity index structural validation\n";
      return 4;
    }
    return 0;
  } catch (...) {
    output.close();
    std::filesystem::remove(output_path);
    throw;
  }
}

int scan_stl_file(const char* input_path) {
  std::ifstream input(input_path, std::ios::binary);
  if (!input) throw std::runtime_error("failed to open native STL scan input");
  const auto result = cad::scan_stl(input);
  cad::write_stl_scan_json(std::cout, result);
  if (!result.structure_ok) {
    std::cerr << "STL failed native structural validation\n";
    return 4;
  }
  return 0;
}

int index_stl_file(const char* input_path, const char* output_path) {
  if (std::string(input_path) == std::string(output_path)) {
    throw std::runtime_error("native STL facet index requires distinct input and output paths");
  }
  std::ifstream input(input_path, std::ios::binary);
  if (!input) throw std::runtime_error("failed to open native STL facet index input");
  std::fstream output(output_path, std::ios::binary | std::ios::in | std::ios::out | std::ios::trunc);
  if (!output) throw std::runtime_error("failed to open native STL facet index output");
  try {
    cad::StlFacetIndexWriter writer(output);
    auto result = cad::scan_stl(input, [&](const cad::StlFacetRecord& record) { writer.write(record); });
    if (result.structure_ok) {
      const auto summary = writer.finish(result.input_bytes, true);
      result.facet_index_record_count = summary.record_count;
      result.facet_index_bytes = summary.index_bytes;
      result.facet_index_payload_bytes = summary.payload_bytes;
      result.facet_index_directory_bytes = summary.directory_bytes;
      result.facet_index_complete = true;
    }
    output.close();
    if (!output) throw std::runtime_error("failed to close native STL facet index output");
    if (!result.facet_index_complete) std::filesystem::remove(output_path);
    cad::write_stl_scan_json(std::cout, result);
    if (!result.structure_ok) {
      std::cerr << "STL failed native facet index structural validation\n";
      return 4;
    }
    return 0;
  } catch (...) {
    output.close();
    std::filesystem::remove(output_path);
    throw;
  }
}

int scan_obj_file(const char* input_path) {
  std::ifstream input(input_path, std::ios::binary);
  if (!input) throw std::runtime_error("failed to open native OBJ scan input");
  const auto result = cad::scan_obj(input);
  cad::write_obj_scan_json(std::cout, result);
  if (!result.structure_ok) {
    std::cerr << "OBJ failed native structural validation\n";
    return 4;
  }
  return 0;
}

int index_obj_file(const char* input_path, const char* output_path) {
  if (std::string(input_path) == std::string(output_path)) {
    throw std::runtime_error("native OBJ triangle index requires distinct input and output paths");
  }
  std::ifstream input(input_path, std::ios::binary);
  if (!input) throw std::runtime_error("failed to open native OBJ triangle index input");
  std::fstream output(output_path, std::ios::binary | std::ios::in | std::ios::out | std::ios::trunc);
  if (!output) throw std::runtime_error("failed to open native OBJ triangle index output");
  try {
    cad::ObjTriangleIndexWriter writer(output);
    auto result = cad::scan_obj(input, [&](const cad::ObjTriangleRecord& record) { writer.write(record); });
    if (result.structure_ok) {
      const auto summary = writer.finish(result.input_bytes, true);
      result.triangle_index_record_count = summary.record_count;
      result.triangle_index_bytes = summary.index_bytes;
      result.triangle_index_payload_bytes = summary.payload_bytes;
      result.triangle_index_directory_bytes = summary.directory_bytes;
      result.triangle_index_complete = true;
    }
    output.close();
    if (!output) throw std::runtime_error("failed to close native OBJ triangle index output");
    if (!result.triangle_index_complete) std::filesystem::remove(output_path);
    cad::write_obj_scan_json(std::cout, result);
    if (!result.structure_ok) {
      std::cerr << "OBJ failed native triangle index structural validation\n";
      return 4;
    }
    return 0;
  } catch (...) {
    output.close();
    std::filesystem::remove(output_path);
    throw;
  }
}

int scan_ply_file(const char* input_path) {
  std::ifstream input(input_path, std::ios::binary);
  if (!input) throw std::runtime_error("failed to open native PLY scan input");
  const auto result = cad::scan_ply(input);
  cad::write_ply_scan_json(std::cout, result);
  if (!result.structure_ok) {
    std::cerr << "PLY failed native structural validation\n";
    return 4;
  }
  return 0;
}

int index_ply_file(const char* input_path, const char* output_path) {
  if (std::string(input_path) == std::string(output_path)) {
    throw std::runtime_error("native PLY mesh index requires distinct input and output paths");
  }
  std::ifstream input(input_path, std::ios::binary);
  if (!input) throw std::runtime_error("failed to open native PLY mesh index input");
  std::fstream output(output_path, std::ios::binary | std::ios::in | std::ios::out | std::ios::trunc);
  if (!output) throw std::runtime_error("failed to open native PLY mesh index output");
  try {
    cad::PlyMeshIndexWriter writer(output);
    auto result = cad::scan_ply(
        input,
        [&](const cad::PlyVertexRecord& record) { writer.write_vertex(record); },
        [&](const cad::PlyTriangleRecord& record) { writer.write_triangle(record); });
    if (result.structure_ok) {
      const auto summary = writer.finish(result);
      result.vertex_index_record_count = summary.vertex_count;
      result.triangle_index_record_count = summary.triangle_count;
      result.mesh_index_bytes = summary.index_bytes;
      result.mesh_index_complete = true;
    }
    output.close();
    if (!output) throw std::runtime_error("failed to close native PLY mesh index output");
    if (!result.mesh_index_complete) std::filesystem::remove(output_path);
    cad::write_ply_scan_json(std::cout, result);
    if (!result.structure_ok) {
      std::cerr << "PLY failed native mesh index structural validation\n";
      return 4;
    }
    return 0;
  } catch (...) {
    output.close();
    std::filesystem::remove(output_path);
    throw;
  }
}

int scan_gltf_file(const char* input_path) {
  const auto result = cad::scan_gltf(std::filesystem::path(input_path));
  cad::write_gltf_scan_json(std::cout, result);
  if (!result.structure_ok) {
    std::cerr << "glTF failed native structural validation\n";
    return 4;
  }
  return 0;
}

int index_gltf_file(const char* input_path, const char* output_path) {
  if (std::string(input_path) == std::string(output_path)) {
    throw std::runtime_error("native glTF geometry index requires distinct input and output paths");
  }
  std::fstream output(output_path, std::ios::binary | std::ios::in | std::ios::out | std::ios::trunc);
  if (!output) throw std::runtime_error("failed to open native glTF geometry index output");
  try {
    cad::GltfGeometryIndexWriter writer(output);
    auto result = cad::scan_gltf(
        std::filesystem::path(input_path),
        [&](const cad::GltfVertexRecord& record) { writer.write_vertex(record); },
        [&](const cad::GltfTriangleRecord& record) { writer.write_triangle(record); });
    if (result.structure_ok) {
      const auto summary = writer.finish(result);
      result.vertex_index_record_count = summary.vertex_count;
      result.triangle_index_record_count = summary.triangle_count;
      result.geometry_index_bytes = summary.index_bytes;
      result.geometry_index_complete = true;
    }
    output.close();
    if (!output) throw std::runtime_error("failed to close native glTF geometry index output");
    if (!result.geometry_index_complete) std::filesystem::remove(output_path);
    cad::write_gltf_scan_json(std::cout, result);
    if (!result.structure_ok) {
      std::cerr << "glTF failed native geometry index validation\n";
      return 4;
    }
    return 0;
  } catch (...) {
    output.close();
    std::filesystem::remove(output_path);
    throw;
  }
}

}  // namespace

int main(int argc, char** argv) {
  if (argc == 2 && std::string(argv[1]) == "--probe") {
    std::cout << "foundry-cad-geometry-kernel/1 protocol/1 segment-topology "
                 "stream-normalize-crcrlf dxf-scan-ascii-v3 dxf-entity-index-v2 "
                 "dxf-proxy-evidence-v1 "
                 "step-spf-index-v1 "
                 "stl-facet-index-v1 "
                 "obj-triangle-index-v1 "
                 "ply-mesh-index-v1 "
                 "gltf2-structural-scan-v1 "
                 "gltf2-geometry-index-v2 "
                 "block-footprint-contacts-v1 curve-topology-v1\n";
    return 0;
  }
  const bool normalizing = argc == 4 && std::string(argv[1]) == "--normalize-crcrlf";
  const bool scanning = argc == 3 && std::string(argv[1]) == "--scan-dxf";
  const bool indexing = argc == 4 && std::string(argv[1]) == "--index-dxf";
  const bool scanning_step = argc == 3 && std::string(argv[1]) == "--scan-step";
  const bool indexing_step = argc == 4 && std::string(argv[1]) == "--index-step";
  const bool scanning_stl = argc == 3 && std::string(argv[1]) == "--scan-stl";
  const bool indexing_stl = argc == 4 && std::string(argv[1]) == "--index-stl";
  const bool scanning_obj = argc == 3 && std::string(argv[1]) == "--scan-obj";
  const bool indexing_obj = argc == 4 && std::string(argv[1]) == "--index-obj";
  const bool scanning_ply = argc == 3 && std::string(argv[1]) == "--scan-ply";
  const bool indexing_ply = argc == 4 && std::string(argv[1]) == "--index-ply";
  const bool scanning_gltf = argc == 3 && std::string(argv[1]) == "--scan-gltf";
  const bool indexing_gltf = argc == 4 && std::string(argv[1]) == "--index-gltf";
  const bool footprint_contacts = argc == 2 && std::string(argv[1]) == "--block-footprint-contacts";
  const bool curve_topology = argc == 2 && std::string(argv[1]) == "--curve-topology";
  if (argc != 1 && !normalizing && !scanning && !indexing && !scanning_step && !indexing_step && !scanning_stl && !indexing_stl && !scanning_obj && !indexing_obj && !scanning_ply && !indexing_ply && !scanning_gltf && !indexing_gltf && !footprint_contacts &&
      !curve_topology) {
    std::cerr << "usage: foundry-cad-geometry-kernel "
                 "[--probe | --normalize-crcrlf INPUT OUTPUT | --scan-dxf INPUT | "
                 "--index-dxf INPUT OUTPUT | "
                 "--scan-step INPUT | --index-step INPUT OUTPUT | "
                 "--scan-stl INPUT | --index-stl INPUT OUTPUT | "
                 "--scan-obj INPUT | --index-obj INPUT OUTPUT | "
                 "--scan-ply INPUT | --index-ply INPUT OUTPUT | "
                 "--scan-gltf INPUT | --index-gltf INPUT OUTPUT | "
                 "--block-footprint-contacts | --curve-topology]\n";
    return 64;
  }
  try {
    if (normalizing) {
      return normalize_libredwg_stream(argv[2], argv[3]);
    }
    if (scanning) {
      return scan_dxf_file(argv[2]);
    }
    if (indexing) {
      return index_dxf_file(argv[2], argv[3]);
    }
    if (scanning_step) {
      return scan_step_file(argv[2]);
    }
    if (indexing_step) {
      return index_step_file(argv[2], argv[3]);
    }
    if (scanning_stl) {
      return scan_stl_file(argv[2]);
    }
    if (indexing_stl) {
      return index_stl_file(argv[2], argv[3]);
    }
    if (scanning_obj) {
      return scan_obj_file(argv[2]);
    }
    if (indexing_obj) {
      return index_obj_file(argv[2], argv[3]);
    }
    if (scanning_ply) {
      return scan_ply_file(argv[2]);
    }
    if (indexing_ply) {
      return index_ply_file(argv[2], argv[3]);
    }
    if (scanning_gltf) {
      return scan_gltf_file(argv[2]);
    }
    if (indexing_gltf) {
      return index_gltf_file(argv[2], argv[3]);
    }
    configure_binary_standard_streams();
    if (footprint_contacts) {
      cad::run_block_footprint_protocol(std::cin, std::cout);
      return 0;
    }
    if (curve_topology) {
      cad::run_curve_topology_protocol(std::cin, std::cout);
      return 0;
    }
    std::ios::sync_with_stdio(false);
    double tolerance = 0.0;
    double cell_size = 0.0;
    std::uint64_t pair_budget = 0;
    const auto segments = read_request(tolerance, cell_size, pair_budget);
    write_result(cad::analyze_segment_topology(segments, tolerance, cell_size, pair_budget));
    return 0;
  } catch (const std::exception& error) {
    std::cerr << error.what() << '\n';
    return 2;
  }
}
