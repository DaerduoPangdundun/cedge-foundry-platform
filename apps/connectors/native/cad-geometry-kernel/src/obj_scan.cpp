#include "cad_geometry/obj_scan.hpp"

#include "cad_geometry/protocol.hpp"

#include <algorithm>
#include <array>
#include <charconv>
#include <cctype>
#include <cmath>
#include <cstdint>
#include <iomanip>
#include <ios>
#include <iostream>
#include <limits>
#include <sstream>
#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>

namespace foundry::cad_geometry {
namespace {

namespace protocol = foundry::cad_geometry::protocol;

constexpr std::array<char, 8> index_magic{'C', 'A', 'D', 'O', 'B', 'J', '0', '1'};
constexpr std::uint64_t index_record_prefix_bytes = 156;
constexpr std::uint64_t maximum_vertices = 10'000'000;
constexpr std::uint64_t maximum_triangles = 50'000'000;
constexpr std::size_t maximum_face_vertices = 1'000'000;
constexpr std::size_t maximum_line_bytes = 1024U * 1024U;
constexpr std::uint16_t maximum_name_bytes = 4096;

struct FaceReference {
  std::size_t vertex{};
  std::size_t texture{};
  std::size_t normal{};
  bool texture_present{};
  bool normal_present{};
};

std::string trim(std::string_view value) {
  std::size_t start = 0;
  while (start < value.size() && std::isspace(static_cast<unsigned char>(value[start]))) ++start;
  std::size_t end = value.size();
  while (end > start && std::isspace(static_cast<unsigned char>(value[end - 1]))) --end;
  return std::string(value.substr(start, end - start));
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

double dot(const StlPoint3& first, const StlPoint3& second) {
  return first.x * second.x + first.y * second.y + first.z * second.z;
}

double norm(const StlPoint3& value) {
  return std::sqrt(dot(value, value));
}

void add_error(ObjScanResult& result, std::string message) {
  ++result.invalid_statement_count;
  if (result.errors.size() < 32) result.errors.push_back(std::move(message));
}

bool parse_integer(std::string_view token, std::int64_t& result) {
  if (token.empty()) return false;
  const auto parsed = std::from_chars(token.data(), token.data() + token.size(), result);
  return parsed.ec == std::errc{} && parsed.ptr == token.data() + token.size() && result != 0;
}

bool resolve_index(std::int64_t raw, std::size_t count, std::size_t& resolved) {
  if (raw > 0) {
    const auto value = static_cast<std::uint64_t>(raw);
    if (value > count) return false;
    resolved = static_cast<std::size_t>(value - 1U);
    return true;
  }
  if (raw == std::numeric_limits<std::int64_t>::min()) return false;
  const auto distance = static_cast<std::uint64_t>(-raw);
  if (distance == 0 || distance > count) return false;
  resolved = count - static_cast<std::size_t>(distance);
  return true;
}

std::vector<std::string_view> split_slash(std::string_view token) {
  std::vector<std::string_view> parts;
  std::size_t start = 0;
  while (true) {
    const auto slash = token.find('/', start);
    parts.push_back(token.substr(start, slash == std::string_view::npos ? token.size() - start : slash - start));
    if (slash == std::string_view::npos) break;
    start = slash + 1;
  }
  return parts;
}

bool parse_face_reference(
    std::string_view token,
    std::size_t vertex_count,
    std::size_t texture_count,
    std::size_t normal_count,
    FaceReference& reference) {
  const auto parts = split_slash(token);
  if (parts.empty() || parts.size() > 3) return false;
  std::int64_t raw = 0;
  if (!parse_integer(parts[0], raw) || !resolve_index(raw, vertex_count, reference.vertex)) return false;
  if (parts.size() >= 2 && !parts[1].empty()) {
    if (!parse_integer(parts[1], raw) || !resolve_index(raw, texture_count, reference.texture)) return false;
    reference.texture_present = true;
  }
  if (parts.size() == 3 && !parts[2].empty()) {
    if (!parse_integer(parts[2], raw) || !resolve_index(raw, normal_count, reference.normal)) return false;
    reference.normal_present = true;
  }
  return parts.size() != 2 || !parts[1].empty();
}

bool read_point(std::istringstream& stream, StlPoint3& point, bool homogeneous) {
  if (!(stream >> point.x >> point.y >> point.z) || !finite(point)) return false;
  double fourth = 1.0;
  if (stream >> fourth) {
    if (!homogeneous || !std::isfinite(fourth) || fourth == 0.0) return false;
    point.x /= fourth;
    point.y /= fourth;
    point.z /= fourth;
  }
  std::string trailing;
  return !(stream >> trailing) && finite(point);
}

bool read_texture(std::istringstream& stream) {
  double values[3]{};
  std::size_t count = 0;
  while (count < 3 && stream >> values[count]) {
    if (!std::isfinite(values[count])) return false;
    ++count;
  }
  std::string trailing;
  return count >= 1 && !(stream >> trailing);
}

void update_bounds(ObjScanResult& result, const StlPoint3& point) {
  if (!result.bounds_present) {
    result.bounds_min = point;
    result.bounds_max = point;
    result.bounds_present = true;
    return;
  }
  result.bounds_min.x = std::min(result.bounds_min.x, point.x);
  result.bounds_min.y = std::min(result.bounds_min.y, point.y);
  result.bounds_min.z = std::min(result.bounds_min.z, point.z);
  result.bounds_max.x = std::max(result.bounds_max.x, point.x);
  result.bounds_max.y = std::max(result.bounds_max.y, point.y);
  result.bounds_max.z = std::max(result.bounds_max.z, point.z);
}

std::uint16_t checked_name_size(std::string_view value) {
  if (value.size() > maximum_name_bytes) throw std::runtime_error("OBJ index name exceeds 4096 bytes");
  return static_cast<std::uint16_t>(value.size());
}

void write_name(std::ostream& output, std::string_view value) {
  output.write(value.data(), static_cast<std::streamsize>(value.size()));
  if (!output) throw std::runtime_error("failed to write native OBJ triangle index name");
}

void write_json_string(std::ostream& output, std::string_view value) {
  output << '"';
  for (const unsigned char c : value) {
    if (c == '"' || c == '\\') output << '\\' << static_cast<char>(c);
    else if (c == '\n') output << "\\n";
    else if (c == '\r') output << "\\r";
    else if (c == '\t') output << "\\t";
    else if (c < 0x20U) {
      constexpr char digits[] = "0123456789abcdef";
      output << "\\u00" << digits[c >> 4U] << digits[c & 0x0FU];
    } else output << static_cast<char>(c);
  }
  output << '"';
}

void write_point_json(std::ostream& output, const StlPoint3& point) {
  output << '[' << point.x << ',' << point.y << ',' << point.z << ']';
}

}  // namespace

ObjScanResult scan_obj(std::istream& input, const ObjTriangleCallback& callback) {
  ObjScanResult result;
  input.clear();
  input.seekg(0, std::ios::end);
  const auto end = input.tellg();
  if (end < 0) throw std::runtime_error("failed to determine OBJ input size");
  result.input_bytes = static_cast<std::uint64_t>(end);
  input.seekg(0, std::ios::beg);

  std::vector<StlPoint3> vertices;
  std::vector<StlPoint3> normals;
  std::string object_name;
  std::string group_name;
  std::string material_name;
  std::string smoothing_group;
  std::string line;
  std::uint64_t offset = 0;
  while (std::getline(input, line)) {
    ++result.line_count;
    const auto line_start = offset;
    offset += line.size() + (input.eof() ? 0U : 1U);
    result.maximum_line_bytes = std::max<std::uint64_t>(result.maximum_line_bytes, line.size());
    if (line.size() > maximum_line_bytes) {
      add_error(result, "OBJ line exceeds 1 MiB safety limit");
      break;
    }
    const auto comment = line.find('#');
    const auto value = trim(std::string_view(line).substr(0, comment));
    if (value.empty()) continue;
    std::istringstream stream(value);
    std::string keyword;
    stream >> keyword;
    if (keyword == "v") {
      if (vertices.size() >= maximum_vertices) {
        add_error(result, "OBJ exceeds 10 million vertex safety limit");
        break;
      }
      StlPoint3 point;
      if (!read_point(stream, point, true)) {
        add_error(result, "OBJ vertex statement is invalid");
        break;
      }
      vertices.push_back(point);
      update_bounds(result, point);
      ++result.vertex_count;
    } else if (keyword == "vn") {
      StlPoint3 normal;
      if (normals.size() >= maximum_vertices || !read_point(stream, normal, false)) {
        add_error(result, "OBJ normal statement is invalid");
        break;
      }
      normals.push_back(normal);
      ++result.normal_count;
    } else if (keyword == "vt") {
      if (!read_texture(stream)) {
        add_error(result, "OBJ texture coordinate statement is invalid");
        break;
      }
      ++result.texture_coordinate_count;
    } else if (keyword == "f") {
      std::vector<FaceReference> references;
      std::string token;
      while (stream >> token) {
        if (references.size() >= maximum_face_vertices) {
          add_error(result, "OBJ face exceeds one million vertices");
          break;
        }
        FaceReference reference;
        if (!parse_face_reference(
                token, vertices.size(), result.texture_coordinate_count,
                normals.size(), reference)) {
          add_error(result, "OBJ face contains an invalid vertex reference");
          break;
        }
        references.push_back(reference);
      }
      if (result.invalid_statement_count != 0) break;
      if (references.size() < 3) {
        add_error(result, "OBJ face must contain at least three vertices");
        break;
      }
      const auto face_ordinal = result.face_count++;
      result.maximum_face_vertices = std::max<std::uint64_t>(
          result.maximum_face_vertices, references.size());
      for (std::size_t triangle = 0; triangle + 2 < references.size(); ++triangle) {
        if (result.triangle_count >= maximum_triangles) {
          add_error(result, "OBJ exceeds 50 million triangle safety limit");
          break;
        }
        const std::array<FaceReference, 3> selected{
            references[0], references[triangle + 1], references[triangle + 2]};
        ObjTriangleRecord record;
        record.ordinal = result.triangle_count;
        record.start_offset = line_start;
        record.end_offset = offset;
        record.face_ordinal = face_ordinal;
        record.triangle_in_face = static_cast<std::uint32_t>(triangle);
        record.source_vertex_count = static_cast<std::uint32_t>(references.size());
        for (std::size_t vertex = 0; vertex < 3; ++vertex) {
          record.vertices[vertex] = vertices[selected[vertex].vertex];
        }
        const auto raw_normal = cross(
            subtract(record.vertices[1], record.vertices[0]),
            subtract(record.vertices[2], record.vertices[0]));
        const auto twice_area = norm(raw_normal);
        record.area = twice_area * 0.5;
        record.degenerate = !std::isfinite(record.area) || twice_area <= 1e-15;
        if (!record.degenerate) {
          record.normal = {
              raw_normal.x / twice_area, raw_normal.y / twice_area, raw_normal.z / twice_area};
        }
        record.supplied_normal_present = std::all_of(
            selected.begin(), selected.end(), [](const FaceReference& item) {
              return item.normal_present;
            });
        record.normal_consistent = true;
        if (record.supplied_normal_present && !record.degenerate) {
          StlPoint3 average{};
          for (const auto& item : selected) {
            average.x += normals[item.normal].x;
            average.y += normals[item.normal].y;
            average.z += normals[item.normal].z;
          }
          const auto average_norm = norm(average);
          record.normal_consistent = average_norm <= 1e-15 ||
              dot(raw_normal, average) / (twice_area * average_norm) >= 0.999;
        }
        record.object_name = object_name;
        record.group_name = group_name;
        record.material_name = material_name;
        record.smoothing_group = smoothing_group;
        if (record.degenerate) ++result.degenerate_triangle_count;
        if (record.supplied_normal_present) ++result.supplied_normal_triangle_count;
        if (!record.normal_consistent) ++result.inconsistent_normal_count;
        result.surface_area += record.area;
        ++result.triangle_count;
        if (callback) callback(record);
      }
      if (result.invalid_statement_count != 0) break;
    } else if (keyword == "o" || keyword == "g" || keyword == "usemtl" || keyword == "s") {
      std::string name;
      std::getline(stream, name);
      name = trim(name);
      if (name.size() > maximum_name_bytes) {
        add_error(result, "OBJ semantic name exceeds 4096 bytes");
        break;
      }
      if (keyword == "o") object_name = name;
      else if (keyword == "g") group_name = name;
      else if (keyword == "usemtl") material_name = name;
      else smoothing_group = name;
    } else {
      ++result.ignored_statement_count;
    }
  }
  if (!input.eof() && !result.invalid_statement_count) {
    add_error(result, "failed while reading OBJ input stream");
  }
  if (result.vertex_count == 0) add_error(result, "OBJ contains no vertices");
  if (result.face_count == 0 || result.triangle_count == 0) add_error(result, "OBJ contains no faces");
  result.scan_complete = true;
  result.structure_ok = result.invalid_statement_count == 0;
  return result;
}

ObjTriangleIndexWriter::ObjTriangleIndexWriter(std::iostream& output) : output_(output) {
  std::array<char, obj_triangle_index_header_bytes> placeholder{};
  output_.write(placeholder.data(), static_cast<std::streamsize>(placeholder.size()));
  if (!output_) throw std::runtime_error("failed to reserve native OBJ triangle index header");
}

void ObjTriangleIndexWriter::write(const ObjTriangleRecord& record) {
  const auto object_bytes = checked_name_size(record.object_name);
  const auto group_bytes = checked_name_size(record.group_name);
  const auto material_bytes = checked_name_size(record.material_name);
  const auto smoothing_bytes = checked_name_size(record.smoothing_group);
  if (finished_ || record_count_ >= maximum_triangles || record.ordinal != record_count_ ||
      record.start_offset >= record.end_offset ||
      (record_count_ != 0 && record.start_offset < last_source_start_offset_) ||
      record.source_vertex_count < 3 || !finite(record.normal) ||
      !finite(record.vertices[0]) || !finite(record.vertices[1]) ||
      !finite(record.vertices[2]) || !std::isfinite(record.area)) {
    throw std::runtime_error("native OBJ triangle index record is invalid");
  }
  record_offsets_.push_back(obj_triangle_index_header_bytes + payload_bytes_);
  protocol::write_little_endian(output_, record.ordinal);
  protocol::write_little_endian(output_, record.start_offset);
  protocol::write_little_endian(output_, record.end_offset);
  protocol::write_little_endian(output_, record.face_ordinal);
  protocol::write_little_endian(output_, record.triangle_in_face);
  protocol::write_little_endian(output_, record.source_vertex_count);
  for (const auto point : std::array<StlPoint3, 4>{
           record.normal, record.vertices[0], record.vertices[1], record.vertices[2]}) {
    protocol::write_little_endian(output_, point.x);
    protocol::write_little_endian(output_, point.y);
    protocol::write_little_endian(output_, point.z);
  }
  protocol::write_little_endian(output_, record.area);
  std::uint16_t flags = 0;
  if (record.degenerate) flags |= 1U;
  if (record.supplied_normal_present) flags |= 2U;
  if (record.normal_consistent) flags |= 4U;
  protocol::write_little_endian(output_, flags);
  protocol::write_little_endian(output_, object_bytes);
  protocol::write_little_endian(output_, group_bytes);
  protocol::write_little_endian(output_, material_bytes);
  protocol::write_little_endian(output_, smoothing_bytes);
  protocol::write_little_endian<std::uint16_t>(output_, 0);
  write_name(output_, record.object_name);
  write_name(output_, record.group_name);
  write_name(output_, record.material_name);
  write_name(output_, record.smoothing_group);
  payload_bytes_ += index_record_prefix_bytes + object_bytes + group_bytes + material_bytes + smoothing_bytes;
  last_source_start_offset_ = record.start_offset;
  ++record_count_;
}

ObjTriangleIndexSummary ObjTriangleIndexWriter::finish(
    std::uint64_t input_bytes, bool structure_ok) {
  if (finished_ || !structure_ok) {
    throw std::runtime_error("native OBJ triangle index cannot finalize invalid structure");
  }
  finished_ = true;
  const auto directory_offset = obj_triangle_index_header_bytes + payload_bytes_;
  for (const auto offset : record_offsets_) protocol::write_little_endian(output_, offset);
  const auto directory_bytes = static_cast<std::uint64_t>(record_offsets_.size()) * 8U;
  output_.seekp(0, std::ios::beg);
  output_.write(index_magic.data(), static_cast<std::streamsize>(index_magic.size()));
  protocol::write_little_endian(output_, obj_triangle_index_version);
  protocol::write_little_endian(output_, obj_triangle_index_header_bytes);
  protocol::write_little_endian(output_, record_count_);
  protocol::write_little_endian(output_, input_bytes);
  protocol::write_little_endian(output_, payload_bytes_);
  protocol::write_little_endian(output_, directory_offset);
  protocol::write_little_endian(output_, directory_bytes);
  protocol::write_little_endian<std::uint32_t>(output_, 3);
  protocol::write_little_endian<std::uint32_t>(output_, 0);
  output_.seekp(0, std::ios::end);
  output_.flush();
  if (!output_) throw std::runtime_error("failed to finalize native OBJ triangle index");
  return {record_count_, input_bytes, payload_bytes_, directory_bytes,
          directory_offset + directory_bytes};
}

void write_obj_scan_json(std::ostream& output, const ObjScanResult& result) {
  output << std::setprecision(17)
         << "{\"methodVersion\":\"native-obj-structural-scan.v1\""
         << ",\"indexMethodVersion\":\"native-obj-triangle-index.v1\""
         << ",\"format\":\"obj\""
         << ",\"inputBytes\":" << result.input_bytes
         << ",\"lineCount\":" << result.line_count
         << ",\"vertexCount\":" << result.vertex_count
         << ",\"textureCoordinateCount\":" << result.texture_coordinate_count
         << ",\"normalCount\":" << result.normal_count
         << ",\"faceCount\":" << result.face_count
         << ",\"triangleCount\":" << result.triangle_count
         << ",\"degenerateTriangleCount\":" << result.degenerate_triangle_count
         << ",\"suppliedNormalTriangleCount\":" << result.supplied_normal_triangle_count
         << ",\"inconsistentNormalCount\":" << result.inconsistent_normal_count
         << ",\"ignoredStatementCount\":" << result.ignored_statement_count
         << ",\"invalidStatementCount\":" << result.invalid_statement_count
         << ",\"maximumLineBytes\":" << result.maximum_line_bytes
         << ",\"maximumFaceVertices\":" << result.maximum_face_vertices
         << ",\"surfaceArea\":" << result.surface_area
         << ",\"boundsPresent\":" << (result.bounds_present ? "true" : "false")
         << ",\"boundsMin\":";
  write_point_json(output, result.bounds_min);
  output << ",\"boundsMax\":";
  write_point_json(output, result.bounds_max);
  output << ",\"scanComplete\":" << (result.scan_complete ? "true" : "false")
         << ",\"structureOk\":" << (result.structure_ok ? "true" : "false")
         << ",\"triangleIndexRecordCount\":" << result.triangle_index_record_count
         << ",\"triangleIndexBytes\":" << result.triangle_index_bytes
         << ",\"triangleIndexPayloadBytes\":" << result.triangle_index_payload_bytes
         << ",\"triangleIndexDirectoryBytes\":" << result.triangle_index_directory_bytes
         << ",\"triangleIndexComplete\":" << (result.triangle_index_complete ? "true" : "false")
         << ",\"errors\":[";
  for (std::size_t index = 0; index < result.errors.size(); ++index) {
    if (index != 0) output << ',';
    write_json_string(output, result.errors[index]);
  }
  output << "]}\n";
}

}  // namespace foundry::cad_geometry
