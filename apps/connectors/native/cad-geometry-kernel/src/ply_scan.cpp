#include "cad_geometry/ply_scan.hpp"

#include "cad_geometry/protocol.hpp"

#include <algorithm>
#include <array>
#include <bit>
#include <charconv>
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
#include <vector>

namespace foundry::cad_geometry {
namespace {

namespace protocol = foundry::cad_geometry::protocol;

constexpr std::array<char, 8> index_magic{'C', 'A', 'D', 'P', 'L', 'Y', '0', '1'};
constexpr std::uint64_t maximum_vertices = 10'000'000;
constexpr std::uint64_t maximum_faces = 50'000'000;
constexpr std::uint64_t maximum_element_records = 100'000'000;
constexpr std::uint64_t maximum_properties = 1024;
constexpr std::uint64_t maximum_list_items = 1'000'000;
constexpr std::uint64_t maximum_header_bytes = 1024U * 1024U;
constexpr std::uint64_t maximum_ascii_line_bytes = 16U * 1024U * 1024U;

enum class ScalarType {
  int8,
  uint8,
  int16,
  uint16,
  int32,
  uint32,
  float32,
  float64,
};

struct Property {
  std::string name;
  ScalarType scalar_type{ScalarType::float32};
  ScalarType count_type{ScalarType::uint8};
  ScalarType item_type{ScalarType::int32};
  bool list{};
};

struct Element {
  std::string name;
  std::uint64_t count{};
  std::vector<Property> properties;
};

struct ScalarValue {
  double number{};
  std::int64_t integer{};
  bool is_integer{};
};

std::string trim(std::string_view value) {
  std::size_t start = 0;
  while (start < value.size() && std::isspace(static_cast<unsigned char>(value[start]))) ++start;
  std::size_t end = value.size();
  while (end > start && std::isspace(static_cast<unsigned char>(value[end - 1]))) --end;
  return std::string(value.substr(start, end - start));
}

std::vector<std::string> words(std::string_view value) {
  std::istringstream stream{std::string(value)};
  std::vector<std::string> result;
  std::string word;
  while (stream >> word) result.push_back(word);
  return result;
}

void add_error(PlyScanResult& result, std::string message) {
  ++result.invalid_record_count;
  if (result.errors.size() < 32) result.errors.push_back(std::move(message));
}

bool parse_u64(std::string_view token, std::uint64_t& value) {
  if (token.empty()) return false;
  const auto parsed = std::from_chars(token.data(), token.data() + token.size(), value);
  return parsed.ec == std::errc{} && parsed.ptr == token.data() + token.size();
}

bool scalar_type(std::string_view name, ScalarType& type) {
  if (name == "char" || name == "int8") type = ScalarType::int8;
  else if (name == "uchar" || name == "uint8") type = ScalarType::uint8;
  else if (name == "short" || name == "int16") type = ScalarType::int16;
  else if (name == "ushort" || name == "uint16") type = ScalarType::uint16;
  else if (name == "int" || name == "int32") type = ScalarType::int32;
  else if (name == "uint" || name == "uint32") type = ScalarType::uint32;
  else if (name == "float" || name == "float32") type = ScalarType::float32;
  else if (name == "double" || name == "float64") type = ScalarType::float64;
  else return false;
  return true;
}

bool integer_type(ScalarType type) {
  return type != ScalarType::float32 && type != ScalarType::float64;
}

std::size_t scalar_bytes(ScalarType type) {
  switch (type) {
    case ScalarType::int8:
    case ScalarType::uint8: return 1;
    case ScalarType::int16:
    case ScalarType::uint16: return 2;
    case ScalarType::int32:
    case ScalarType::uint32:
    case ScalarType::float32: return 4;
    case ScalarType::float64: return 8;
  }
  return 0;
}

bool integer_in_range(std::int64_t value, ScalarType type) {
  switch (type) {
    case ScalarType::int8: return value >= -128 && value <= 127;
    case ScalarType::uint8: return value >= 0 && value <= 255;
    case ScalarType::int16: return value >= -32768 && value <= 32767;
    case ScalarType::uint16: return value >= 0 && value <= 65535;
    case ScalarType::int32:
      return value >= std::numeric_limits<std::int32_t>::min() &&
          value <= std::numeric_limits<std::int32_t>::max();
    case ScalarType::uint32:
      return value >= 0 && static_cast<std::uint64_t>(value) <= std::numeric_limits<std::uint32_t>::max();
    case ScalarType::float32:
    case ScalarType::float64: return false;
  }
  return false;
}

bool parse_ascii_scalar(std::string_view token, ScalarType type, ScalarValue& value) {
  if (integer_type(type)) {
    std::int64_t parsed_value = 0;
    const auto parsed = std::from_chars(token.data(), token.data() + token.size(), parsed_value);
    if (parsed.ec != std::errc{} || parsed.ptr != token.data() + token.size() ||
        !integer_in_range(parsed_value, type)) return false;
    value = {static_cast<double>(parsed_value), parsed_value, true};
    return true;
  }
  double parsed_value = 0.0;
  const auto parsed = std::from_chars(token.data(), token.data() + token.size(), parsed_value);
  if (parsed.ec != std::errc{} || parsed.ptr != token.data() + token.size() ||
      !std::isfinite(parsed_value)) return false;
  if (type == ScalarType::float32 &&
      std::abs(parsed_value) > std::numeric_limits<float>::max()) return false;
  value = {parsed_value, 0, false};
  return true;
}

std::uint64_t read_binary_bits(std::istream& input, std::size_t bytes, bool little_endian) {
  std::array<unsigned char, 8> buffer{};
  input.read(reinterpret_cast<char*>(buffer.data()), static_cast<std::streamsize>(bytes));
  if (!input) throw std::runtime_error("truncated PLY binary scalar");
  std::uint64_t value = 0;
  if (little_endian) {
    for (std::size_t index = 0; index < bytes; ++index) {
      value |= static_cast<std::uint64_t>(buffer[index]) << (index * 8U);
    }
  } else {
    for (std::size_t index = 0; index < bytes; ++index) value = (value << 8U) | buffer[index];
  }
  return value;
}

ScalarValue read_binary_scalar(std::istream& input, ScalarType type, bool little_endian) {
  const auto bits = read_binary_bits(input, scalar_bytes(type), little_endian);
  switch (type) {
    case ScalarType::int8: {
      const auto value = static_cast<std::int8_t>(bits);
      return {static_cast<double>(value), value, true};
    }
    case ScalarType::uint8: return {static_cast<double>(bits), static_cast<std::int64_t>(bits), true};
    case ScalarType::int16: {
      const auto value = static_cast<std::int16_t>(bits);
      return {static_cast<double>(value), value, true};
    }
    case ScalarType::uint16: return {static_cast<double>(bits), static_cast<std::int64_t>(bits), true};
    case ScalarType::int32: {
      const auto value = static_cast<std::int32_t>(bits);
      return {static_cast<double>(value), value, true};
    }
    case ScalarType::uint32: return {static_cast<double>(bits), static_cast<std::int64_t>(bits), true};
    case ScalarType::float32: {
      const auto raw = static_cast<std::uint32_t>(bits);
      const auto value = std::bit_cast<float>(raw);
      if (!std::isfinite(value)) throw std::runtime_error("non-finite PLY binary float");
      return {static_cast<double>(value), 0, false};
    }
    case ScalarType::float64: {
      const auto value = std::bit_cast<double>(bits);
      if (!std::isfinite(value)) throw std::runtime_error("non-finite PLY binary double");
      return {value, 0, false};
    }
  }
  throw std::runtime_error("unsupported PLY scalar type");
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

void update_bounds(PlyScanResult& result, const StlPoint3& point) {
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

std::uint16_t color_component(const ScalarValue& value, ScalarType type) {
  if (value.is_integer) {
    if (value.integer < 0 || value.integer > 65535) {
      throw std::runtime_error("PLY vertex color is outside the supported unsigned range");
    }
    if (type == ScalarType::uint8) return static_cast<std::uint16_t>(value.integer * 257);
    return static_cast<std::uint16_t>(value.integer);
  }
  if (value.number < 0.0 || value.number > 1.0) {
    throw std::runtime_error("PLY floating vertex color must be normalized to [0,1]");
  }
  return static_cast<std::uint16_t>(std::llround(value.number * 65535.0));
}

std::uint64_t position_or_size(std::istream& input, std::uint64_t input_bytes) {
  const auto position = input.tellg();
  return position < 0 ? input_bytes : static_cast<std::uint64_t>(position);
}

const char* format_name(PlyFormat format) {
  switch (format) {
    case PlyFormat::ascii: return "ascii";
    case PlyFormat::binary_little_endian: return "binary_little_endian";
    case PlyFormat::binary_big_endian: return "binary_big_endian";
  }
  return "unknown";
}

void write_json_string(std::ostream& output, std::string_view value) {
  output << '"';
  for (const unsigned char character : value) {
    if (character == '"' || character == '\\') output << '\\' << static_cast<char>(character);
    else if (character == '\n') output << "\\n";
    else if (character == '\r') output << "\\r";
    else if (character == '\t') output << "\\t";
    else output << static_cast<char>(character);
  }
  output << '"';
}

void write_point_json(std::ostream& output, const StlPoint3& point) {
  output << '[' << point.x << ',' << point.y << ',' << point.z << ']';
}

}  // namespace

PlyScanResult scan_ply(
    std::istream& input,
    const PlyVertexCallback& vertex_callback,
    const PlyTriangleCallback& triangle_callback) {
  PlyScanResult result;
  input.clear();
  input.seekg(0, std::ios::end);
  const auto input_end = input.tellg();
  if (input_end < 0) throw std::runtime_error("failed to determine PLY input size");
  result.input_bytes = static_cast<std::uint64_t>(input_end);
  input.seekg(0, std::ios::beg);

  std::vector<Element> elements;
  Element* current_element = nullptr;
  bool magic_seen = false;
  bool format_seen = false;
  bool end_header_seen = false;
  std::string line;
  while (std::getline(input, line)) {
    result.maximum_line_bytes = std::max<std::uint64_t>(result.maximum_line_bytes, line.size());
    if (line.size() > maximum_header_bytes || position_or_size(input, result.input_bytes) > maximum_header_bytes) {
      add_error(result, "PLY header exceeds 1 MiB safety limit");
      break;
    }
    const auto value = trim(line);
    const auto tokens = words(value);
    if (!magic_seen) {
      magic_seen = true;
      if (tokens.size() != 1 || tokens[0] != "ply") add_error(result, "PLY magic line is invalid");
      if (result.invalid_record_count) break;
      continue;
    }
    if (tokens.empty() || tokens[0] == "comment" || tokens[0] == "obj_info") continue;
    if (tokens[0] == "format") {
      if (format_seen || tokens.size() != 3 || tokens[2] != "1.0") {
        add_error(result, "PLY format declaration is invalid or duplicated");
        break;
      }
      if (tokens[1] == "ascii") result.format = PlyFormat::ascii;
      else if (tokens[1] == "binary_little_endian") result.format = PlyFormat::binary_little_endian;
      else if (tokens[1] == "binary_big_endian") result.format = PlyFormat::binary_big_endian;
      else {
        add_error(result, "PLY format is unsupported");
        break;
      }
      format_seen = true;
    } else if (tokens[0] == "element") {
      if (!format_seen || tokens.size() != 3) {
        add_error(result, "PLY element declaration is invalid");
        break;
      }
      std::uint64_t count = 0;
      if (!parse_u64(tokens[2], count) || count > maximum_element_records) {
        add_error(result, "PLY element count is invalid or exceeds safety limits");
        break;
      }
      if (std::any_of(elements.begin(), elements.end(), [&](const Element& element) {
            return element.name == tokens[1];
          })) {
        add_error(result, "PLY element names must be unique");
        break;
      }
      elements.push_back({tokens[1], count, {}});
      current_element = &elements.back();
    } else if (tokens[0] == "property") {
      if (current_element == nullptr || current_element->properties.size() >= maximum_properties) {
        add_error(result, "PLY property has no element or exceeds the property limit");
        break;
      }
      Property property;
      if (tokens.size() == 3) {
        if (!scalar_type(tokens[1], property.scalar_type)) {
          add_error(result, "PLY scalar property type is unsupported");
          break;
        }
        property.name = tokens[2];
      } else if (tokens.size() == 5 && tokens[1] == "list") {
        if (!scalar_type(tokens[2], property.count_type) || !integer_type(property.count_type) ||
            !scalar_type(tokens[3], property.item_type)) {
          add_error(result, "PLY list property types are unsupported");
          break;
        }
        property.list = true;
        property.name = tokens[4];
      } else {
        add_error(result, "PLY property declaration is invalid");
        break;
      }
      if (std::any_of(current_element->properties.begin(), current_element->properties.end(),
                      [&](const Property& item) { return item.name == property.name; })) {
        add_error(result, "PLY property names must be unique within an element");
        break;
      }
      current_element->properties.push_back(std::move(property));
      ++result.property_count;
    } else if (tokens[0] == "end_header") {
      if (tokens.size() != 1 || !format_seen) add_error(result, "PLY end_header declaration is invalid");
      end_header_seen = result.invalid_record_count == 0;
      result.header_bytes = position_or_size(input, result.input_bytes);
      break;
    } else {
      add_error(result, "PLY header contains an unsupported declaration");
      break;
    }
  }
  result.element_count = elements.size();
  if (!magic_seen || !format_seen || !end_header_seen) {
    if (!result.invalid_record_count) add_error(result, "PLY header is incomplete");
    result.scan_complete = true;
    return result;
  }

  auto vertex_iterator = std::find_if(elements.begin(), elements.end(), [](const Element& element) {
    return element.name == "vertex";
  });
  auto face_iterator = std::find_if(elements.begin(), elements.end(), [](const Element& element) {
    return element.name == "face";
  });
  if (vertex_iterator == elements.end() || vertex_iterator->count == 0 ||
      vertex_iterator->count > maximum_vertices) {
    add_error(result, "PLY must contain between one and ten million vertices");
  }
  if (face_iterator != elements.end() && face_iterator->count > maximum_faces) {
    add_error(result, "PLY face count exceeds the 50 million safety limit");
  }
  if (face_iterator != elements.end() && face_iterator < vertex_iterator) {
    add_error(result, "PLY face element must follow the vertex element for bounded indexing");
  }
  if (result.invalid_record_count) {
    result.scan_complete = true;
    return result;
  }

  const auto has_scalar = [](const Element& element, std::string_view name) {
    return std::any_of(element.properties.begin(), element.properties.end(), [&](const Property& property) {
      return property.name == name && !property.list;
    });
  };
  if (!has_scalar(*vertex_iterator, "x") || !has_scalar(*vertex_iterator, "y") ||
      !has_scalar(*vertex_iterator, "z")) {
    add_error(result, "PLY vertex element must define scalar x, y, and z properties");
  }
  const bool nx = has_scalar(*vertex_iterator, "nx");
  const bool ny = has_scalar(*vertex_iterator, "ny");
  const bool nz = has_scalar(*vertex_iterator, "nz");
  if ((nx || ny || nz) && !(nx && ny && nz)) add_error(result, "PLY vertex normals must define nx, ny, and nz together");
  result.vertex_normals_present = nx && ny && nz;
  const bool red = has_scalar(*vertex_iterator, "red");
  const bool green = has_scalar(*vertex_iterator, "green");
  const bool blue = has_scalar(*vertex_iterator, "blue");
  if ((red || green || blue) && !(red && green && blue)) add_error(result, "PLY vertex colors must define red, green, and blue together");
  result.vertex_colors_present = red && green && blue;
  if (face_iterator != elements.end() && face_iterator->count != 0) {
    const auto face_indices = std::find_if(face_iterator->properties.begin(), face_iterator->properties.end(),
        [](const Property& property) {
          return (property.name == "vertex_indices" || property.name == "vertex_index") && property.list;
        });
    if (face_indices == face_iterator->properties.end() || !integer_type(face_indices->item_type)) {
      add_error(result, "PLY face element must define an integer vertex_indices list");
    }
  }
  if (result.invalid_record_count) {
    result.scan_complete = true;
    return result;
  }

  std::vector<PlyVertexRecord> vertices;
  vertices.reserve(static_cast<std::size_t>(vertex_iterator->count));
  const bool ascii = result.format == PlyFormat::ascii;
  const bool little_endian = result.format == PlyFormat::binary_little_endian;
  for (const auto& element : elements) {
    for (std::uint64_t row = 0; row < element.count; ++row) {
      const auto record_start = position_or_size(input, result.input_bytes);
      std::istringstream ascii_record;
      if (ascii) {
        if (!std::getline(input, line)) {
          add_error(result, "PLY ASCII body is truncated");
          break;
        }
        result.maximum_line_bytes = std::max<std::uint64_t>(result.maximum_line_bytes, line.size());
        if (line.size() > maximum_ascii_line_bytes) {
          add_error(result, "PLY ASCII record exceeds the 16 MiB safety limit");
          break;
        }
        ascii_record.str(line);
      }
      auto read_value = [&](ScalarType type) -> ScalarValue {
        if (!ascii) return read_binary_scalar(input, type, little_endian);
        std::string token;
        ScalarValue value;
        if (!(ascii_record >> token) || !parse_ascii_scalar(token, type, value)) {
          throw std::runtime_error("invalid PLY ASCII scalar");
        }
        return value;
      };

      PlyVertexRecord vertex;
      vertex.ordinal = row;
      vertex.start_offset = record_start;
      std::vector<std::uint64_t> face_indices;
      try {
        for (const auto& property : element.properties) {
          if (property.list) {
            const auto count_value = read_value(property.count_type);
            if (!count_value.is_integer || count_value.integer < 0 ||
                static_cast<std::uint64_t>(count_value.integer) > maximum_list_items) {
              throw std::runtime_error("PLY list count is invalid or exceeds one million items");
            }
            const auto count = static_cast<std::uint64_t>(count_value.integer);
            result.maximum_list_items = std::max(result.maximum_list_items, count);
            const bool capture_face = element.name == "face" &&
                (property.name == "vertex_indices" || property.name == "vertex_index");
            if (capture_face) face_indices.reserve(static_cast<std::size_t>(count));
            for (std::uint64_t item = 0; item < count; ++item) {
              const auto item_value = read_value(property.item_type);
              if (capture_face) {
                if (!item_value.is_integer || item_value.integer < 0 ||
                    static_cast<std::uint64_t>(item_value.integer) >= vertices.size()) {
                  throw std::runtime_error("PLY face contains an out-of-range vertex index");
                }
                face_indices.push_back(static_cast<std::uint64_t>(item_value.integer));
              }
            }
            continue;
          }
          const auto property_value = read_value(property.scalar_type);
          if (element.name != "vertex") continue;
          if (property.name == "x") vertex.point.x = property_value.number;
          else if (property.name == "y") vertex.point.y = property_value.number;
          else if (property.name == "z") vertex.point.z = property_value.number;
          else if (property.name == "nx") vertex.normal.x = property_value.number;
          else if (property.name == "ny") vertex.normal.y = property_value.number;
          else if (property.name == "nz") vertex.normal.z = property_value.number;
          else if (property.name == "red") vertex.color[0] = color_component(property_value, property.scalar_type);
          else if (property.name == "green") vertex.color[1] = color_component(property_value, property.scalar_type);
          else if (property.name == "blue") vertex.color[2] = color_component(property_value, property.scalar_type);
          else if (property.name == "alpha") vertex.color[3] = color_component(property_value, property.scalar_type);
        }
        if (ascii) {
          std::string trailing;
          if (ascii_record >> trailing) throw std::runtime_error("PLY ASCII record has trailing values");
        }
      } catch (const std::exception& error) {
        add_error(result, error.what());
        break;
      }
      const auto record_end = position_or_size(input, result.input_bytes);
      if (element.name == "vertex") {
        vertex.end_offset = record_end;
        vertex.normal_present = result.vertex_normals_present;
        vertex.color_present = result.vertex_colors_present;
        if (!finite(vertex.point) || (vertex.normal_present && !finite(vertex.normal))) {
          add_error(result, "PLY vertex contains non-finite coordinates or normals");
          break;
        }
        vertices.push_back(vertex);
        update_bounds(result, vertex.point);
        ++result.vertex_count;
        if (vertex_callback) vertex_callback(vertex);
      } else if (element.name == "face") {
        if (face_indices.size() < 3) {
          add_error(result, "PLY face must reference at least three vertices");
          break;
        }
        const auto face_ordinal = result.face_count++;
        for (std::size_t triangle = 0; triangle + 2 < face_indices.size(); ++triangle) {
          PlyTriangleRecord record;
          record.ordinal = result.triangle_count;
          record.start_offset = record_start;
          record.end_offset = record_end;
          record.face_ordinal = face_ordinal;
          record.triangle_in_face = static_cast<std::uint32_t>(triangle);
          record.source_vertex_count = static_cast<std::uint32_t>(face_indices.size());
          record.vertex_indices = {face_indices[0], face_indices[triangle + 1], face_indices[triangle + 2]};
          for (std::size_t index = 0; index < 3; ++index) {
            record.vertices[index] = vertices[static_cast<std::size_t>(record.vertex_indices[index])].point;
          }
          const auto raw_normal = cross(
              subtract(record.vertices[1], record.vertices[0]),
              subtract(record.vertices[2], record.vertices[0]));
          const auto twice_area = norm(raw_normal);
          record.area = twice_area * 0.5;
          record.degenerate = !std::isfinite(record.area) || twice_area <= 1e-15;
          if (!record.degenerate) {
            record.normal = {raw_normal.x / twice_area, raw_normal.y / twice_area, raw_normal.z / twice_area};
          }
          if (record.degenerate) ++result.degenerate_triangle_count;
          result.surface_area += record.area;
          ++result.triangle_count;
          if (triangle_callback) triangle_callback(record);
        }
      } else {
        ++result.ignored_element_record_count;
      }
    }
    if (result.invalid_record_count) break;
  }
  if (!result.invalid_record_count) {
    if (ascii) {
      char character = 0;
      while (input.get(character)) {
        if (!std::isspace(static_cast<unsigned char>(character))) {
          add_error(result, "PLY ASCII body contains trailing non-whitespace data");
          break;
        }
      }
    } else if (position_or_size(input, result.input_bytes) != result.input_bytes) {
      add_error(result, "PLY binary body size does not match declared elements");
    }
  }
  result.scan_complete = true;
  result.structure_ok = result.invalid_record_count == 0 && result.vertex_count == vertex_iterator->count &&
      (face_iterator == elements.end() || result.face_count == face_iterator->count);
  if (!result.structure_ok && !result.invalid_record_count) add_error(result, "PLY body record counts are incomplete");
  return result;
}

PlyMeshIndexWriter::PlyMeshIndexWriter(std::iostream& output) : output_(output) {
  std::array<char, ply_mesh_index_header_bytes> placeholder{};
  output_.write(placeholder.data(), static_cast<std::streamsize>(placeholder.size()));
  if (!output_) throw std::runtime_error("failed to reserve native PLY mesh index header");
}

void PlyMeshIndexWriter::write_vertex(const PlyVertexRecord& record) {
  if (finished_ || triangle_section_started_ || record.ordinal != vertex_count_ ||
      record.start_offset >= record.end_offset || !finite(record.point) ||
      (record.normal_present && !finite(record.normal))) {
    throw std::runtime_error("native PLY vertex index record is invalid");
  }
  protocol::write_little_endian(output_, record.ordinal);
  protocol::write_little_endian(output_, record.start_offset);
  protocol::write_little_endian(output_, record.end_offset);
  for (const auto point : std::array<StlPoint3, 2>{record.point, record.normal}) {
    protocol::write_little_endian(output_, point.x);
    protocol::write_little_endian(output_, point.y);
    protocol::write_little_endian(output_, point.z);
  }
  for (const auto component : record.color) protocol::write_little_endian(output_, component);
  std::uint32_t flags = 0;
  if (record.normal_present) flags |= 1U;
  if (record.color_present) flags |= 2U;
  protocol::write_little_endian(output_, flags);
  protocol::write_little_endian<std::uint32_t>(output_, 0);
  ++vertex_count_;
}

void PlyMeshIndexWriter::write_triangle(const PlyTriangleRecord& record) {
  triangle_section_started_ = true;
  if (finished_ || record.ordinal != triangle_count_ || record.start_offset >= record.end_offset ||
      record.source_vertex_count < 3 || !finite(record.normal) || !std::isfinite(record.area) ||
      !finite(record.vertices[0]) || !finite(record.vertices[1]) || !finite(record.vertices[2])) {
    throw std::runtime_error("native PLY triangle index record is invalid");
  }
  protocol::write_little_endian(output_, record.ordinal);
  protocol::write_little_endian(output_, record.start_offset);
  protocol::write_little_endian(output_, record.end_offset);
  protocol::write_little_endian(output_, record.face_ordinal);
  protocol::write_little_endian(output_, record.triangle_in_face);
  protocol::write_little_endian(output_, record.source_vertex_count);
  for (const auto index : record.vertex_indices) protocol::write_little_endian(output_, index);
  for (const auto point : std::array<StlPoint3, 4>{
           record.normal, record.vertices[0], record.vertices[1], record.vertices[2]}) {
    protocol::write_little_endian(output_, point.x);
    protocol::write_little_endian(output_, point.y);
    protocol::write_little_endian(output_, point.z);
  }
  protocol::write_little_endian(output_, record.area);
  protocol::write_little_endian<std::uint32_t>(output_, record.degenerate ? 1U : 0U);
  protocol::write_little_endian<std::uint32_t>(output_, 0);
  ++triangle_count_;
}

PlyMeshIndexSummary PlyMeshIndexWriter::finish(const PlyScanResult& result) {
  if (finished_ || !result.structure_ok || vertex_count_ != result.vertex_count ||
      triangle_count_ != result.triangle_count) {
    throw std::runtime_error("native PLY mesh index cannot finalize invalid structure");
  }
  finished_ = true;
  const auto triangle_offset = static_cast<std::uint64_t>(ply_mesh_index_header_bytes) +
      vertex_count_ * ply_vertex_index_record_bytes;
  const auto index_bytes = triangle_offset + triangle_count_ * ply_triangle_index_record_bytes;
  output_.seekp(0, std::ios::beg);
  output_.write(index_magic.data(), static_cast<std::streamsize>(index_magic.size()));
  protocol::write_little_endian(output_, ply_mesh_index_version);
  protocol::write_little_endian(output_, ply_mesh_index_header_bytes);
  protocol::write_little_endian(output_, result.input_bytes);
  protocol::write_little_endian(output_, vertex_count_);
  protocol::write_little_endian(output_, result.face_count);
  protocol::write_little_endian(output_, triangle_count_);
  protocol::write_little_endian<std::uint64_t>(output_, ply_mesh_index_header_bytes);
  protocol::write_little_endian(output_, triangle_offset);
  protocol::write_little_endian(output_, ply_vertex_index_record_bytes);
  protocol::write_little_endian(output_, ply_triangle_index_record_bytes);
  protocol::write_little_endian(output_, static_cast<std::uint32_t>(result.format));
  protocol::write_little_endian<std::uint32_t>(output_, 1);
  protocol::write_little_endian(output_, result.surface_area);
  for (const auto point : std::array<StlPoint3, 2>{result.bounds_min, result.bounds_max}) {
    protocol::write_little_endian(output_, point.x);
    protocol::write_little_endian(output_, point.y);
    protocol::write_little_endian(output_, point.z);
  }
  protocol::write_little_endian(output_, result.degenerate_triangle_count);
  protocol::write_little_endian<std::uint64_t>(output_, 0);
  protocol::write_little_endian<std::uint64_t>(output_, 0);
  output_.seekp(0, std::ios::end);
  if (static_cast<std::uint64_t>(output_.tellp()) != index_bytes) {
    throw std::runtime_error("native PLY mesh index size is inconsistent");
  }
  output_.flush();
  if (!output_) throw std::runtime_error("failed to finalize native PLY mesh index");
  return {vertex_count_, result.face_count, triangle_count_, result.input_bytes, index_bytes};
}

void write_ply_scan_json(std::ostream& output, const PlyScanResult& result) {
  output << std::setprecision(17)
         << "{\"methodVersion\":\"native-ply-structural-scan.v1\""
         << ",\"indexMethodVersion\":\"native-ply-mesh-index.v1\""
         << ",\"format\":\"" << format_name(result.format) << '"'
         << ",\"inputBytes\":" << result.input_bytes
         << ",\"headerBytes\":" << result.header_bytes
         << ",\"elementCount\":" << result.element_count
         << ",\"propertyCount\":" << result.property_count
         << ",\"vertexCount\":" << result.vertex_count
         << ",\"faceCount\":" << result.face_count
         << ",\"triangleCount\":" << result.triangle_count
         << ",\"degenerateTriangleCount\":" << result.degenerate_triangle_count
         << ",\"ignoredElementRecordCount\":" << result.ignored_element_record_count
         << ",\"maximumListItems\":" << result.maximum_list_items
         << ",\"maximumLineBytes\":" << result.maximum_line_bytes
         << ",\"invalidRecordCount\":" << result.invalid_record_count
         << ",\"surfaceArea\":" << result.surface_area
         << ",\"boundsPresent\":" << (result.bounds_present ? "true" : "false")
         << ",\"boundsMin\":";
  write_point_json(output, result.bounds_min);
  output << ",\"boundsMax\":";
  write_point_json(output, result.bounds_max);
  output << ",\"vertexNormalsPresent\":" << (result.vertex_normals_present ? "true" : "false")
         << ",\"vertexColorsPresent\":" << (result.vertex_colors_present ? "true" : "false")
         << ",\"scanComplete\":" << (result.scan_complete ? "true" : "false")
         << ",\"structureOk\":" << (result.structure_ok ? "true" : "false")
         << ",\"vertexIndexRecordCount\":" << result.vertex_index_record_count
         << ",\"triangleIndexRecordCount\":" << result.triangle_index_record_count
         << ",\"meshIndexBytes\":" << result.mesh_index_bytes
         << ",\"meshIndexComplete\":" << (result.mesh_index_complete ? "true" : "false")
         << ",\"errors\":[";
  for (std::size_t index = 0; index < result.errors.size(); ++index) {
    if (index != 0) output << ',';
    write_json_string(output, result.errors[index]);
  }
  output << "]}\n";
}

}  // namespace foundry::cad_geometry
