#include "cad_geometry/stl_scan.hpp"

#include "cad_geometry/protocol.hpp"

#include <algorithm>
#include <array>
#include <bit>
#include <cctype>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <iomanip>
#include <ios>
#include <iostream>
#include <limits>
#include <sstream>
#include <stdexcept>
#include <string>
#include <string_view>

namespace foundry::cad_geometry {
namespace {

namespace protocol = foundry::cad_geometry::protocol;

constexpr std::array<char, 8> index_magic{'C', 'A', 'D', 'S', 'T', 'L', '0', '1'};
constexpr std::uint64_t binary_header_bytes = 84;
constexpr std::uint64_t binary_facet_bytes = 50;
constexpr std::uint64_t index_record_bytes = 136;
constexpr std::uint64_t maximum_facets = 50'000'000;
constexpr std::size_t maximum_ascii_line_bytes = 1024U * 1024U;

std::string trim(std::string_view value) {
  std::size_t start = 0;
  while (start < value.size() && std::isspace(static_cast<unsigned char>(value[start]))) ++start;
  std::size_t end = value.size();
  while (end > start && std::isspace(static_cast<unsigned char>(value[end - 1]))) --end;
  return std::string(value.substr(start, end - start));
}

std::string lower(std::string_view value) {
  std::string result(value);
  std::transform(result.begin(), result.end(), result.begin(), [](unsigned char c) {
    return static_cast<char>(std::tolower(c));
  });
  return result;
}

bool finite(const StlPoint3& point) {
  return std::isfinite(point.x) && std::isfinite(point.y) && std::isfinite(point.z);
}

StlPoint3 subtract(const StlPoint3& first, const StlPoint3& second) {
  return {first.x - second.x, first.y - second.y, first.z - second.z};
}

StlPoint3 cross(const StlPoint3& first, const StlPoint3& second) {
  return {
      first.y * second.z - first.z * second.y,
      first.z * second.x - first.x * second.z,
      first.x * second.y - first.y * second.x,
  };
}

double norm(const StlPoint3& value) {
  return std::sqrt(value.x * value.x + value.y * value.y + value.z * value.z);
}

double dot(const StlPoint3& first, const StlPoint3& second) {
  return first.x * second.x + first.y * second.y + first.z * second.z;
}

void add_error(StlScanResult& result, std::string message) {
  ++result.invalid_record_count;
  if (result.errors.size() < 32) result.errors.push_back(std::move(message));
}

void update_metrics(StlScanResult& result, StlFacetRecord& record) {
  if (!finite(record.normal) || !finite(record.vertices[0]) ||
      !finite(record.vertices[1]) || !finite(record.vertices[2])) {
    throw std::runtime_error("STL facet contains a non-finite coordinate");
  }
  const auto geometric_normal = cross(
      subtract(record.vertices[1], record.vertices[0]),
      subtract(record.vertices[2], record.vertices[0]));
  const auto twice_area = norm(geometric_normal);
  record.area = twice_area * 0.5;
  record.degenerate = !std::isfinite(record.area) || twice_area <= 1e-15;
  const auto supplied_norm = norm(record.normal);
  record.normal_consistent = record.degenerate || supplied_norm <= 1e-15 ||
      dot(geometric_normal, record.normal) / (twice_area * supplied_norm) >= 0.999;
  if (record.degenerate) ++result.degenerate_facet_count;
  if (!record.normal_consistent) ++result.inconsistent_normal_count;
  result.surface_area += record.area;
  for (const auto& vertex : record.vertices) {
    if (!result.bounds_present) {
      result.bounds_min = vertex;
      result.bounds_max = vertex;
      result.bounds_present = true;
    } else {
      result.bounds_min.x = std::min(result.bounds_min.x, vertex.x);
      result.bounds_min.y = std::min(result.bounds_min.y, vertex.y);
      result.bounds_min.z = std::min(result.bounds_min.z, vertex.z);
      result.bounds_max.x = std::max(result.bounds_max.x, vertex.x);
      result.bounds_max.y = std::max(result.bounds_max.y, vertex.y);
      result.bounds_max.z = std::max(result.bounds_max.z, vertex.z);
    }
  }
}

std::uint32_t little_u32(const char* bytes) {
  return static_cast<std::uint32_t>(static_cast<unsigned char>(bytes[0])) |
      (static_cast<std::uint32_t>(static_cast<unsigned char>(bytes[1])) << 8U) |
      (static_cast<std::uint32_t>(static_cast<unsigned char>(bytes[2])) << 16U) |
      (static_cast<std::uint32_t>(static_cast<unsigned char>(bytes[3])) << 24U);
}

std::uint16_t little_u16(const char* bytes) {
  return static_cast<std::uint16_t>(static_cast<unsigned char>(bytes[0])) |
      static_cast<std::uint16_t>(static_cast<unsigned char>(bytes[1]) << 8U);
}

double little_float(const char* bytes) {
  const auto bits = little_u32(bytes);
  return static_cast<double>(std::bit_cast<float>(bits));
}

StlPoint3 binary_point(const char* bytes) {
  return {little_float(bytes), little_float(bytes + 4), little_float(bytes + 8)};
}

bool parse_vector_line(std::string_view line, std::string_view first, std::string_view second,
                       StlPoint3& point) {
  std::istringstream stream{std::string(line)};
  std::string one;
  std::string two;
  std::string trailing;
  if (second.empty()) {
    if (!(stream >> one >> point.x >> point.y >> point.z) || lower(one) != first || stream >> trailing) {
      return false;
    }
  } else if (!(stream >> one >> two >> point.x >> point.y >> point.z) ||
             lower(one) != first || lower(two) != second || stream >> trailing) {
    return false;
  }
  return finite(point);
}

StlScanResult scan_binary(
    std::istream& input,
    std::uint64_t input_bytes,
    std::uint32_t declared_facets,
    const StlFacetCallback& callback) {
  StlScanResult result;
  result.input_bytes = input_bytes;
  result.binary = true;
  input.clear();
  input.seekg(static_cast<std::streamoff>(binary_header_bytes), std::ios::beg);
  for (std::uint64_t ordinal = 0; ordinal < declared_facets; ++ordinal) {
    std::array<char, binary_facet_bytes> bytes{};
    input.read(bytes.data(), static_cast<std::streamsize>(bytes.size()));
    if (input.gcount() != static_cast<std::streamsize>(bytes.size())) {
      add_error(result, "binary STL facet payload is truncated");
      break;
    }
    StlFacetRecord record;
    record.ordinal = ordinal;
    record.start_offset = binary_header_bytes + ordinal * binary_facet_bytes;
    record.end_offset = record.start_offset + binary_facet_bytes;
    record.normal = binary_point(bytes.data());
    for (std::size_t vertex = 0; vertex < 3; ++vertex) {
      record.vertices[vertex] = binary_point(bytes.data() + 12 + vertex * 12);
    }
    record.attribute = little_u16(bytes.data() + 48);
    try {
      update_metrics(result, record);
    } catch (const std::runtime_error& error) {
      add_error(result, error.what());
      continue;
    }
    ++result.facet_count;
    if (callback) callback(record);
  }
  if (result.facet_count != declared_facets) {
    add_error(result, "binary STL declared facet count does not match parsed facets");
  }
  if (result.facet_count == 0) add_error(result, "binary STL contains no facets");
  result.scan_complete = true;
  result.structure_ok = result.invalid_record_count == 0;
  return result;
}

StlScanResult scan_ascii(
    std::istream& input,
    std::uint64_t input_bytes,
    const StlFacetCallback& callback) {
  StlScanResult result;
  result.input_bytes = input_bytes;
  enum class Phase { solid, facet, outer_loop, vertex_one, vertex_two, vertex_three,
                     endloop, endfacet, finished };
  Phase phase = Phase::solid;
  std::string line;
  std::uint64_t offset = 0;
  StlFacetRecord record;
  while (std::getline(input, line)) {
    const auto line_start = offset;
    offset += line.size() + (input.eof() ? 0U : 1U);
    result.maximum_line_bytes = std::max<std::uint64_t>(result.maximum_line_bytes, line.size());
    if (line.size() > maximum_ascii_line_bytes) {
      add_error(result, "ASCII STL line exceeds 1 MiB safety limit");
      break;
    }
    const auto value = trim(line);
    if (value.empty()) continue;
    const auto lowered = lower(value);
    if (phase == Phase::solid) {
      if (!(lowered == "solid" || lowered.starts_with("solid "))) {
        add_error(result, "ASCII STL must begin with solid");
        break;
      }
      result.solid_name = trim(value.substr(5));
      phase = Phase::facet;
    } else if (phase == Phase::facet) {
      if (lowered == "endsolid" || lowered.starts_with("endsolid ")) {
        phase = Phase::finished;
      } else {
        record = {};
        record.ordinal = result.facet_count;
        record.start_offset = line_start;
        if (!parse_vector_line(value, "facet", "normal", record.normal)) {
          add_error(result, "ASCII STL facet normal is invalid");
          break;
        }
        phase = Phase::outer_loop;
      }
    } else if (phase == Phase::outer_loop) {
      if (lowered != "outer loop") {
        add_error(result, "ASCII STL facet is missing outer loop");
        break;
      }
      phase = Phase::vertex_one;
    } else if (phase == Phase::vertex_one || phase == Phase::vertex_two || phase == Phase::vertex_three) {
      const auto vertex = phase == Phase::vertex_one ? 0U : (phase == Phase::vertex_two ? 1U : 2U);
      if (!parse_vector_line(value, "vertex", "", record.vertices[vertex])) {
        add_error(result, "ASCII STL vertex is invalid");
        break;
      }
      phase = vertex == 0 ? Phase::vertex_two : (vertex == 1 ? Phase::vertex_three : Phase::endloop);
    } else if (phase == Phase::endloop) {
      if (lowered != "endloop") {
        add_error(result, "ASCII STL facet is missing endloop");
        break;
      }
      phase = Phase::endfacet;
    } else if (phase == Phase::endfacet) {
      if (lowered != "endfacet") {
        add_error(result, "ASCII STL facet is missing endfacet");
        break;
      }
      record.end_offset = offset;
      try {
        update_metrics(result, record);
      } catch (const std::runtime_error& error) {
        add_error(result, error.what());
        break;
      }
      ++result.facet_count;
      if (callback) callback(record);
      phase = Phase::facet;
    } else {
      add_error(result, "ASCII STL contains data after endsolid");
      break;
    }
  }
  if (phase != Phase::finished) add_error(result, "ASCII STL is incomplete or missing endsolid");
  if (result.facet_count == 0) add_error(result, "ASCII STL contains no facets");
  result.scan_complete = true;
  result.structure_ok = result.invalid_record_count == 0;
  return result;
}

void write_point_json(std::ostream& output, const StlPoint3& point) {
  output << '[' << point.x << ',' << point.y << ',' << point.z << ']';
}

void write_json_string(std::ostream& output, std::string_view value) {
  output << '"';
  for (const char c : value) {
    if (c == '"' || c == '\\') output << '\\' << c;
    else if (c == '\n') output << "\\n";
    else if (c == '\r') output << "\\r";
    else if (c == '\t') output << "\\t";
    else if (static_cast<unsigned char>(c) < 0x20U) {
      constexpr char digits[] = "0123456789abcdef";
      const auto code = static_cast<unsigned char>(c);
      output << "\\u00" << digits[code >> 4U] << digits[code & 0x0FU];
    } else output << c;
  }
  output << '"';
}

}  // namespace

StlScanResult scan_stl(std::istream& input, const StlFacetCallback& callback) {
  input.clear();
  input.seekg(0, std::ios::end);
  const auto end = input.tellg();
  if (end < 0) throw std::runtime_error("failed to determine STL input size");
  const auto input_bytes = static_cast<std::uint64_t>(end);
  input.seekg(0, std::ios::beg);
  if (input_bytes < 5) {
    StlScanResult result;
    result.input_bytes = input_bytes;
    result.scan_complete = true;
    add_error(result, "STL input is too small");
    return result;
  }
  std::array<char, binary_header_bytes> prefix{};
  input.read(prefix.data(), static_cast<std::streamsize>(std::min<std::uint64_t>(input_bytes, prefix.size())));
  bool binary = false;
  std::uint32_t declared_facets = 0;
  if (input_bytes >= binary_header_bytes) {
    declared_facets = little_u32(prefix.data() + 80);
    if (declared_facets <= maximum_facets) {
      const auto expected = binary_header_bytes + static_cast<std::uint64_t>(declared_facets) * binary_facet_bytes;
      binary = expected == input_bytes;
    }
  }
  input.clear();
  input.seekg(0, std::ios::beg);
  if (binary) return scan_binary(input, input_bytes, declared_facets, callback);
  return scan_ascii(input, input_bytes, callback);
}

StlFacetIndexWriter::StlFacetIndexWriter(std::iostream& output) : output_(output) {
  std::array<char, stl_facet_index_header_bytes> placeholder{};
  output_.write(placeholder.data(), static_cast<std::streamsize>(placeholder.size()));
  if (!output_) throw std::runtime_error("failed to reserve native STL facet index header");
}

void StlFacetIndexWriter::write(const StlFacetRecord& record) {
  if (finished_ || record_count_ >= maximum_facets || record.ordinal != record_count_ ||
      record.start_offset >= record.end_offset ||
      (record_count_ != 0 && record.start_offset < last_source_end_offset_) ||
      !finite(record.normal) || !finite(record.vertices[0]) ||
      !finite(record.vertices[1]) || !finite(record.vertices[2]) || !std::isfinite(record.area)) {
    throw std::runtime_error("native STL facet index record is invalid");
  }
  record_offsets_.push_back(stl_facet_index_header_bytes + payload_bytes_);
  protocol::write_little_endian(output_, record.ordinal);
  protocol::write_little_endian(output_, record.start_offset);
  protocol::write_little_endian(output_, record.end_offset);
  for (const auto point : std::array<StlPoint3, 4>{
           record.normal, record.vertices[0], record.vertices[1], record.vertices[2]}) {
    protocol::write_little_endian(output_, point.x);
    protocol::write_little_endian(output_, point.y);
    protocol::write_little_endian(output_, point.z);
  }
  protocol::write_little_endian(output_, record.area);
  protocol::write_little_endian(output_, record.attribute);
  std::uint16_t flags = 0;
  if (record.degenerate) flags |= 1U;
  if (record.normal_consistent) flags |= 2U;
  protocol::write_little_endian(output_, flags);
  protocol::write_little_endian<std::uint32_t>(output_, 0);
  payload_bytes_ += index_record_bytes;
  last_source_end_offset_ = record.end_offset;
  ++record_count_;
}

StlFacetIndexSummary StlFacetIndexWriter::finish(std::uint64_t input_bytes, bool structure_ok) {
  if (finished_ || !structure_ok || last_source_end_offset_ > input_bytes) {
    throw std::runtime_error("native STL facet index cannot finalize invalid structure");
  }
  finished_ = true;
  const auto directory_offset = stl_facet_index_header_bytes + payload_bytes_;
  for (const auto offset : record_offsets_) protocol::write_little_endian(output_, offset);
  const auto directory_bytes = static_cast<std::uint64_t>(record_offsets_.size()) * 8U;
  output_.seekp(0, std::ios::beg);
  output_.write(index_magic.data(), static_cast<std::streamsize>(index_magic.size()));
  protocol::write_little_endian(output_, stl_facet_index_version);
  protocol::write_little_endian(output_, stl_facet_index_header_bytes);
  protocol::write_little_endian(output_, record_count_);
  protocol::write_little_endian(output_, input_bytes);
  protocol::write_little_endian(output_, payload_bytes_);
  protocol::write_little_endian(output_, directory_offset);
  protocol::write_little_endian(output_, directory_bytes);
  protocol::write_little_endian<std::uint32_t>(output_, 3);
  protocol::write_little_endian<std::uint32_t>(output_, 0);
  output_.seekp(0, std::ios::end);
  output_.flush();
  if (!output_) throw std::runtime_error("failed to finalize native STL facet index");
  return {record_count_, input_bytes, payload_bytes_, directory_bytes,
          directory_offset + directory_bytes};
}

void write_stl_scan_json(std::ostream& output, const StlScanResult& result) {
  output << std::setprecision(17)
         << "{\"methodVersion\":\"native-stl-structural-scan.v1\""
         << ",\"indexMethodVersion\":\"native-stl-facet-index.v1\""
         << ",\"format\":\"" << (result.binary ? "binary" : "ascii") << "\""
         << ",\"inputBytes\":" << result.input_bytes
         << ",\"facetCount\":" << result.facet_count
         << ",\"degenerateFacetCount\":" << result.degenerate_facet_count
         << ",\"inconsistentNormalCount\":" << result.inconsistent_normal_count
         << ",\"invalidRecordCount\":" << result.invalid_record_count
         << ",\"maximumLineBytes\":" << result.maximum_line_bytes
         << ",\"surfaceArea\":" << result.surface_area
         << ",\"boundsPresent\":" << (result.bounds_present ? "true" : "false")
         << ",\"boundsMin\":";
  write_point_json(output, result.bounds_min);
  output << ",\"boundsMax\":";
  write_point_json(output, result.bounds_max);
  output << ",\"solidName\":";
  write_json_string(output, result.solid_name);
  output << ",\"scanComplete\":" << (result.scan_complete ? "true" : "false")
         << ",\"structureOk\":" << (result.structure_ok ? "true" : "false")
         << ",\"facetIndexRecordCount\":" << result.facet_index_record_count
         << ",\"facetIndexBytes\":" << result.facet_index_bytes
         << ",\"facetIndexPayloadBytes\":" << result.facet_index_payload_bytes
         << ",\"facetIndexDirectoryBytes\":" << result.facet_index_directory_bytes
         << ",\"facetIndexComplete\":" << (result.facet_index_complete ? "true" : "false")
         << ",\"errors\":[";
  for (std::size_t index = 0; index < result.errors.size(); ++index) {
    if (index != 0) output << ',';
    write_json_string(output, result.errors[index]);
  }
  output << "]}\n";
}

}  // namespace foundry::cad_geometry
