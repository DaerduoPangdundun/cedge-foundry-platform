#include "cad_geometry/gltf_scan.hpp"
#include "cad_geometry/protocol.hpp"

#include <algorithm>
#include <array>
#include <bit>
#include <charconv>
#include <cmath>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <limits>
#include <map>
#include <set>
#include <sstream>
#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>

namespace foundry::cad_geometry {
namespace {

namespace protocol = foundry::cad_geometry::protocol;

constexpr std::uint64_t maximum_json_bytes = 128U * 1024U * 1024U;
constexpr std::uint64_t maximum_json_values = 2'000'000;
constexpr std::uint64_t maximum_json_depth = 128;
constexpr std::uint64_t maximum_collection_items = 10'000'000;
constexpr std::uint64_t maximum_total_buffer_bytes = 2ULL * 1024U * 1024U * 1024U;
constexpr std::uint32_t glb_magic = 0x46546c67U;
constexpr std::uint32_t json_chunk_type = 0x4e4f534aU;
constexpr std::uint32_t binary_chunk_type = 0x004e4942U;
constexpr std::array<char, 8> geometry_index_magic{'C', 'A', 'D', 'G', 'L', 'T', '0', '1'};
constexpr std::uint32_t geometry_index_header_bytes = 160;
constexpr std::uint32_t geometry_vertex_record_bytes = 104;
constexpr std::uint32_t geometry_triangle_record_bytes = 160;
constexpr std::uint64_t maximum_geometry_vertices = 20'000'000;
constexpr std::uint64_t maximum_geometry_triangles = 50'000'000;

struct JsonValue {
  enum class Kind { null_value, boolean, number, string, array, object };
  Kind kind{Kind::null_value};
  bool boolean{};
  double number{};
  std::string string;
  std::vector<JsonValue> array;
  std::map<std::string, JsonValue, std::less<>> object;
};

class JsonParser {
 public:
  JsonParser(std::string_view source, GltfScanResult& result) : source_(source), result_(result) {}

  JsonValue parse() {
    skip_space();
    auto value = parse_value(1);
    skip_space();
    if (position_ != source_.size()) fail("trailing JSON data");
    return value;
  }

 private:
  [[noreturn]] void fail(const char* message) const {
    throw std::runtime_error(std::string("glTF JSON ") + message + " at byte " + std::to_string(position_));
  }

  void count_value(std::uint64_t depth) {
    if (++result_.json_value_count > maximum_json_values) fail("exceeds two million values");
    result_.maximum_json_depth = std::max(result_.maximum_json_depth, depth);
    if (depth > maximum_json_depth) fail("exceeds maximum nesting depth");
  }

  void skip_space() {
    while (position_ < source_.size()) {
      const char character = source_[position_];
      if (character != ' ' && character != '\t' && character != '\r' && character != '\n') break;
      ++position_;
    }
  }

  JsonValue parse_value(std::uint64_t depth) {
    skip_space();
    if (position_ >= source_.size()) fail("is truncated");
    count_value(depth);
    const char character = source_[position_];
    if (character == '{') return parse_object(depth);
    if (character == '[') return parse_array(depth);
    if (character == '"') {
      JsonValue value;
      value.kind = JsonValue::Kind::string;
      value.string = parse_string();
      return value;
    }
    if (character == 't') return parse_literal("true", JsonValue::Kind::boolean, true);
    if (character == 'f') return parse_literal("false", JsonValue::Kind::boolean, false);
    if (character == 'n') return parse_literal("null", JsonValue::Kind::null_value, false);
    return parse_number();
  }

  JsonValue parse_literal(std::string_view literal, JsonValue::Kind kind, bool boolean) {
    if (source_.substr(position_, literal.size()) != literal) fail("contains an invalid literal");
    position_ += literal.size();
    JsonValue value;
    value.kind = kind;
    value.boolean = boolean;
    return value;
  }

  JsonValue parse_object(std::uint64_t depth) {
    JsonValue value;
    value.kind = JsonValue::Kind::object;
    ++position_;
    skip_space();
    if (position_ < source_.size() && source_[position_] == '}') {
      ++position_;
      return value;
    }
    while (true) {
      skip_space();
      if (position_ >= source_.size() || source_[position_] != '"') fail("object key is invalid");
      auto key = parse_string();
      skip_space();
      if (position_ >= source_.size() || source_[position_++] != ':') fail("object colon is missing");
      auto [iterator, inserted] = value.object.emplace(std::move(key), parse_value(depth + 1));
      static_cast<void>(iterator);
      if (!inserted) fail("contains a duplicate object key");
      skip_space();
      if (position_ >= source_.size()) fail("object is truncated");
      const char delimiter = source_[position_++];
      if (delimiter == '}') break;
      if (delimiter != ',') fail("object delimiter is invalid");
    }
    return value;
  }

  JsonValue parse_array(std::uint64_t depth) {
    JsonValue value;
    value.kind = JsonValue::Kind::array;
    ++position_;
    skip_space();
    if (position_ < source_.size() && source_[position_] == ']') {
      ++position_;
      return value;
    }
    while (true) {
      if (value.array.size() >= maximum_collection_items) fail("array exceeds item limit");
      value.array.push_back(parse_value(depth + 1));
      skip_space();
      if (position_ >= source_.size()) fail("array is truncated");
      const char delimiter = source_[position_++];
      if (delimiter == ']') break;
      if (delimiter != ',') fail("array delimiter is invalid");
    }
    return value;
  }

  static void append_utf8(std::string& output, std::uint32_t codepoint) {
    if (codepoint <= 0x7fU) output.push_back(static_cast<char>(codepoint));
    else if (codepoint <= 0x7ffU) {
      output.push_back(static_cast<char>(0xc0U | (codepoint >> 6U)));
      output.push_back(static_cast<char>(0x80U | (codepoint & 0x3fU)));
    } else if (codepoint <= 0xffffU) {
      output.push_back(static_cast<char>(0xe0U | (codepoint >> 12U)));
      output.push_back(static_cast<char>(0x80U | ((codepoint >> 6U) & 0x3fU)));
      output.push_back(static_cast<char>(0x80U | (codepoint & 0x3fU)));
    } else {
      output.push_back(static_cast<char>(0xf0U | (codepoint >> 18U)));
      output.push_back(static_cast<char>(0x80U | ((codepoint >> 12U) & 0x3fU)));
      output.push_back(static_cast<char>(0x80U | ((codepoint >> 6U) & 0x3fU)));
      output.push_back(static_cast<char>(0x80U | (codepoint & 0x3fU)));
    }
  }

  std::uint32_t parse_hex4() {
    if (position_ + 4 > source_.size()) fail("unicode escape is truncated");
    std::uint32_t value = 0;
    for (int index = 0; index < 4; ++index) {
      const char character = source_[position_++];
      value <<= 4U;
      if (character >= '0' && character <= '9') value |= static_cast<std::uint32_t>(character - '0');
      else if (character >= 'a' && character <= 'f') value |= static_cast<std::uint32_t>(character - 'a' + 10);
      else if (character >= 'A' && character <= 'F') value |= static_cast<std::uint32_t>(character - 'A' + 10);
      else fail("unicode escape is invalid");
    }
    return value;
  }

  std::string parse_string() {
    ++position_;
    std::string output;
    while (position_ < source_.size()) {
      const unsigned char character = static_cast<unsigned char>(source_[position_++]);
      if (character == '"') return output;
      if (character < 0x20U) fail("string contains a control character");
      if (character != '\\') {
        output.push_back(static_cast<char>(character));
        continue;
      }
      if (position_ >= source_.size()) fail("string escape is truncated");
      const char escape = source_[position_++];
      if (escape == '"' || escape == '\\' || escape == '/') output.push_back(escape);
      else if (escape == 'b') output.push_back('\b');
      else if (escape == 'f') output.push_back('\f');
      else if (escape == 'n') output.push_back('\n');
      else if (escape == 'r') output.push_back('\r');
      else if (escape == 't') output.push_back('\t');
      else if (escape == 'u') {
        auto codepoint = parse_hex4();
        if (codepoint >= 0xd800U && codepoint <= 0xdbffU) {
          if (position_ + 2 > source_.size() || source_[position_] != '\\' || source_[position_ + 1] != 'u') {
            fail("high surrogate is not paired");
          }
          position_ += 2;
          const auto low = parse_hex4();
          if (low < 0xdc00U || low > 0xdfffU) fail("low surrogate is invalid");
          codepoint = 0x10000U + ((codepoint - 0xd800U) << 10U) + (low - 0xdc00U);
        } else if (codepoint >= 0xdc00U && codepoint <= 0xdfffU) fail("low surrogate is unpaired");
        append_utf8(output, codepoint);
      } else fail("string escape is invalid");
    }
    fail("string is truncated");
  }

  JsonValue parse_number() {
    const auto start = position_;
    if (source_[position_] == '-') ++position_;
    if (position_ >= source_.size()) fail("number is truncated");
    if (source_[position_] == '0') ++position_;
    else {
      if (source_[position_] < '1' || source_[position_] > '9') fail("number integer part is invalid");
      while (position_ < source_.size() && source_[position_] >= '0' && source_[position_] <= '9') ++position_;
    }
    if (position_ < source_.size() && source_[position_] == '.') {
      ++position_;
      const auto fraction_start = position_;
      while (position_ < source_.size() && source_[position_] >= '0' && source_[position_] <= '9') ++position_;
      if (fraction_start == position_) fail("number fraction is invalid");
    }
    if (position_ < source_.size() && (source_[position_] == 'e' || source_[position_] == 'E')) {
      ++position_;
      if (position_ < source_.size() && (source_[position_] == '+' || source_[position_] == '-')) ++position_;
      const auto exponent_start = position_;
      while (position_ < source_.size() && source_[position_] >= '0' && source_[position_] <= '9') ++position_;
      if (exponent_start == position_) fail("number exponent is invalid");
    }
    double number = 0.0;
    const auto token = source_.substr(start, position_ - start);
    const auto parsed = std::from_chars(token.data(), token.data() + token.size(), number);
    if (parsed.ec != std::errc{} || parsed.ptr != token.data() + token.size() || !std::isfinite(number)) {
      fail("number is not finite");
    }
    JsonValue value;
    value.kind = JsonValue::Kind::number;
    value.number = number;
    return value;
  }

  std::string_view source_;
  GltfScanResult& result_;
  std::size_t position_{};
};

void add_error(GltfScanResult& result, std::string message) {
  ++result.invalid_record_count;
  if (result.errors.size() < 32) result.errors.push_back(std::move(message));
}

const JsonValue* member(const JsonValue& value, std::string_view name) {
  if (value.kind != JsonValue::Kind::object) return nullptr;
  const auto iterator = value.object.find(name);
  return iterator == value.object.end() ? nullptr : &iterator->second;
}

const JsonValue& required_member(const JsonValue& value, std::string_view name, JsonValue::Kind kind) {
  const auto* item = member(value, name);
  if (item == nullptr || item->kind != kind) throw std::runtime_error("glTF requires " + std::string(name));
  return *item;
}

std::uint64_t unsigned_integer(const JsonValue& value, const char* label) {
  if (value.kind != JsonValue::Kind::number || value.number < 0 ||
      value.number > static_cast<double>(std::numeric_limits<std::uint64_t>::max()) ||
      std::floor(value.number) != value.number) {
    throw std::runtime_error(std::string("glTF ") + label + " must be an unsigned integer");
  }
  return static_cast<std::uint64_t>(value.number);
}

std::uint64_t optional_u64(const JsonValue& object, std::string_view name, std::uint64_t fallback) {
  const auto* value = member(object, name);
  return value == nullptr ? fallback : unsigned_integer(*value, std::string(name).c_str());
}

const std::vector<JsonValue>& optional_array(const JsonValue& root, std::string_view name) {
  static const std::vector<JsonValue> empty;
  const auto* value = member(root, name);
  if (value == nullptr) return empty;
  if (value->kind != JsonValue::Kind::array) throw std::runtime_error("glTF " + std::string(name) + " must be an array");
  return value->array;
}

std::uint32_t read_u32(const std::vector<unsigned char>& bytes, std::size_t offset) {
  if (offset + 4 > bytes.size()) throw std::runtime_error("GLB header is truncated");
  return static_cast<std::uint32_t>(bytes[offset]) |
      (static_cast<std::uint32_t>(bytes[offset + 1]) << 8U) |
      (static_cast<std::uint32_t>(bytes[offset + 2]) << 16U) |
      (static_cast<std::uint32_t>(bytes[offset + 3]) << 24U);
}

std::vector<unsigned char> read_file(const std::filesystem::path& path, std::uint64_t limit) {
  const auto size = std::filesystem::file_size(path);
  if (size > limit) throw std::runtime_error("glTF JSON or GLB exceeds its safety limit");
  std::vector<unsigned char> bytes(static_cast<std::size_t>(size));
  std::ifstream input(path, std::ios::binary);
  if (!input || (!bytes.empty() && !input.read(reinterpret_cast<char*>(bytes.data()), static_cast<std::streamsize>(bytes.size())))) {
    throw std::runtime_error("failed to read glTF source");
  }
  return bytes;
}

std::uint64_t base64_payload_bytes(std::string_view uri) {
  const auto comma = uri.find(',');
  if (comma == std::string_view::npos || uri.substr(0, 5) != "data:" || uri.substr(0, comma).find(";base64") == std::string_view::npos) {
    throw std::runtime_error("glTF data URI must use base64 encoding");
  }
  const auto payload = uri.substr(comma + 1);
  if (payload.empty() || payload.size() % 4 != 0) throw std::runtime_error("glTF base64 payload length is invalid");
  std::uint64_t padding = 0;
  if (!payload.empty() && payload.back() == '=') ++padding;
  if (payload.size() > 1 && payload[payload.size() - 2] == '=') ++padding;
  for (std::size_t index = 0; index < payload.size(); ++index) {
    const char character = payload[index];
    const bool alphabet = (character >= 'A' && character <= 'Z') || (character >= 'a' && character <= 'z') ||
        (character >= '0' && character <= '9') || character == '+' || character == '/';
    if (!alphabet && !(character == '=' && index >= payload.size() - padding)) {
      throw std::runtime_error("glTF base64 payload contains invalid characters");
    }
  }
  return payload.size() / 4U * 3U - padding;
}

std::vector<unsigned char> decode_base64(std::string_view uri) {
  const auto comma = uri.find(',');
  const auto expected = base64_payload_bytes(uri);
  const auto payload = uri.substr(comma + 1);
  std::vector<unsigned char> output;
  output.reserve(static_cast<std::size_t>(expected));
  auto value = [](char character) -> int {
    if (character >= 'A' && character <= 'Z') return character - 'A';
    if (character >= 'a' && character <= 'z') return character - 'a' + 26;
    if (character >= '0' && character <= '9') return character - '0' + 52;
    if (character == '+') return 62;
    if (character == '/') return 63;
    return 0;
  };
  for (std::size_t index = 0; index < payload.size(); index += 4) {
    const std::uint32_t block = (static_cast<std::uint32_t>(value(payload[index])) << 18U) |
        (static_cast<std::uint32_t>(value(payload[index + 1])) << 12U) |
        (static_cast<std::uint32_t>(value(payload[index + 2])) << 6U) |
        static_cast<std::uint32_t>(value(payload[index + 3]));
    output.push_back(static_cast<unsigned char>((block >> 16U) & 0xffU));
    if (payload[index + 2] != '=') output.push_back(static_cast<unsigned char>((block >> 8U) & 0xffU));
    if (payload[index + 3] != '=') output.push_back(static_cast<unsigned char>(block & 0xffU));
  }
  if (output.size() != expected) throw std::runtime_error("glTF base64 decoded size is inconsistent");
  return output;
}

std::string percent_decode(std::string_view value) {
  std::string output;
  for (std::size_t index = 0; index < value.size(); ++index) {
    if (value[index] != '%') {
      output.push_back(value[index]);
      continue;
    }
    if (index + 2 >= value.size()) throw std::runtime_error("glTF URI percent escape is truncated");
    unsigned int byte = 0;
    const auto token = value.substr(index + 1, 2);
    const auto parsed = std::from_chars(token.data(), token.data() + token.size(), byte, 16);
    if (parsed.ec != std::errc{} || parsed.ptr != token.data() + token.size() || byte == 0) {
      throw std::runtime_error("glTF URI percent escape is invalid");
    }
    output.push_back(static_cast<char>(byte));
    index += 2;
  }
  return output;
}

bool path_inside(const std::filesystem::path& root, const std::filesystem::path& candidate) {
  auto root_iterator = root.begin();
  auto candidate_iterator = candidate.begin();
  for (; root_iterator != root.end(); ++root_iterator, ++candidate_iterator) {
    if (candidate_iterator == candidate.end() || *root_iterator != *candidate_iterator) return false;
  }
  return true;
}

std::uint64_t component_bytes(std::uint64_t component_type) {
  if (component_type == 5120 || component_type == 5121) return 1;
  if (component_type == 5122 || component_type == 5123) return 2;
  if (component_type == 5125 || component_type == 5126) return 4;
  throw std::runtime_error("glTF accessor componentType is unsupported");
}

std::uint64_t type_components(std::string_view type) {
  if (type == "SCALAR") return 1;
  if (type == "VEC2") return 2;
  if (type == "VEC3") return 3;
  if (type == "VEC4" || type == "MAT2") return 4;
  if (type == "MAT3") return 9;
  if (type == "MAT4") return 16;
  throw std::runtime_error("glTF accessor type is unsupported");
}

struct GeometryBufferView {
  std::size_t buffer{};
  std::uint64_t offset{};
  std::uint64_t length{};
  std::uint64_t stride{};
};

struct GeometryAccessor {
  std::size_t view{std::numeric_limits<std::size_t>::max()};
  std::uint64_t offset{};
  std::uint64_t component_type{};
  std::uint64_t count{};
  std::uint64_t components{};
  bool normalized{};
  bool sparse{};
  std::uint64_t sparse_count{};
  std::size_t sparse_indices_view{std::numeric_limits<std::size_t>::max()};
  std::uint64_t sparse_indices_offset{};
  std::uint64_t sparse_indices_component_type{};
  std::size_t sparse_values_view{std::numeric_limits<std::size_t>::max()};
  std::uint64_t sparse_values_offset{};
  std::vector<std::uint64_t> sparse_indices;
};

using Matrix4 = std::array<double, 16>;

Matrix4 identity_matrix() {
  return {1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1};
}

Matrix4 multiply(const Matrix4& first, const Matrix4& second) {
  Matrix4 output{};
  for (std::size_t column = 0; column < 4; ++column) {
    for (std::size_t row = 0; row < 4; ++row) {
      for (std::size_t inner = 0; inner < 4; ++inner) {
        output[column * 4 + row] += first[inner * 4 + row] * second[column * 4 + inner];
      }
    }
  }
  return output;
}

GltfPoint3 transform_point(const Matrix4& matrix, const GltfPoint3& point) {
  const double w = matrix[3] * point.x + matrix[7] * point.y + matrix[11] * point.z + matrix[15];
  if (!std::isfinite(w) || std::abs(w) <= 1e-15) throw std::runtime_error("glTF node transform produces an invalid homogeneous coordinate");
  return {
      (matrix[0] * point.x + matrix[4] * point.y + matrix[8] * point.z + matrix[12]) / w,
      (matrix[1] * point.x + matrix[5] * point.y + matrix[9] * point.z + matrix[13]) / w,
      (matrix[2] * point.x + matrix[6] * point.y + matrix[10] * point.z + matrix[14]) / w,
  };
}

GltfPoint3 transform_normal(const Matrix4& matrix, const GltfPoint3& normal) {
  const double a00 = matrix[0], a01 = matrix[4], a02 = matrix[8];
  const double a10 = matrix[1], a11 = matrix[5], a12 = matrix[9];
  const double a20 = matrix[2], a21 = matrix[6], a22 = matrix[10];
  const double c00 = a11 * a22 - a12 * a21;
  const double c01 = a12 * a20 - a10 * a22;
  const double c02 = a10 * a21 - a11 * a20;
  const double c10 = a02 * a21 - a01 * a22;
  const double c11 = a00 * a22 - a02 * a20;
  const double c12 = a01 * a20 - a00 * a21;
  const double c20 = a01 * a12 - a02 * a11;
  const double c21 = a02 * a10 - a00 * a12;
  const double c22 = a00 * a11 - a01 * a10;
  const double determinant = a00 * c00 + a01 * c01 + a02 * c02;
  if (!std::isfinite(determinant) || std::abs(determinant) <= 1e-15) throw std::runtime_error("glTF node normal transform is singular");
  GltfPoint3 output{
      (c00 * normal.x + c01 * normal.y + c02 * normal.z) / determinant,
      (c10 * normal.x + c11 * normal.y + c12 * normal.z) / determinant,
      (c20 * normal.x + c21 * normal.y + c22 * normal.z) / determinant,
  };
  const double length = std::sqrt(output.x * output.x + output.y * output.y + output.z * output.z);
  if (!std::isfinite(length) || length <= 1e-15) throw std::runtime_error("glTF vertex normal is invalid");
  output.x /= length;
  output.y /= length;
  output.z /= length;
  return output;
}

std::vector<double> numeric_array(const JsonValue& object, std::string_view name, std::size_t expected) {
  const auto* value = member(object, name);
  if (value == nullptr) return {};
  if (value->kind != JsonValue::Kind::array || value->array.size() != expected) {
    throw std::runtime_error("glTF node transform array has an invalid size");
  }
  std::vector<double> result;
  result.reserve(expected);
  for (const auto& item : value->array) {
    if (item.kind != JsonValue::Kind::number || !std::isfinite(item.number)) throw std::runtime_error("glTF node transform value is invalid");
    result.push_back(item.number);
  }
  return result;
}

Matrix4 local_matrix(const JsonValue& node) {
  const auto matrix = numeric_array(node, "matrix", 16);
  const bool has_trs = member(node, "translation") != nullptr || member(node, "rotation") != nullptr || member(node, "scale") != nullptr;
  if (!matrix.empty()) {
    if (has_trs) throw std::runtime_error("glTF node cannot define matrix and TRS together");
    Matrix4 result{};
    std::copy(matrix.begin(), matrix.end(), result.begin());
    return result;
  }
  const auto translation = numeric_array(node, "translation", 3);
  const auto rotation = numeric_array(node, "rotation", 4);
  const auto scale = numeric_array(node, "scale", 3);
  const double tx = translation.empty() ? 0 : translation[0];
  const double ty = translation.empty() ? 0 : translation[1];
  const double tz = translation.empty() ? 0 : translation[2];
  double x = rotation.empty() ? 0 : rotation[0];
  double y = rotation.empty() ? 0 : rotation[1];
  double z = rotation.empty() ? 0 : rotation[2];
  double w = rotation.empty() ? 1 : rotation[3];
  const double quaternion_length = std::sqrt(x * x + y * y + z * z + w * w);
  if (!std::isfinite(quaternion_length) || quaternion_length <= 1e-15) throw std::runtime_error("glTF node rotation quaternion is invalid");
  x /= quaternion_length; y /= quaternion_length; z /= quaternion_length; w /= quaternion_length;
  const double sx = scale.empty() ? 1 : scale[0];
  const double sy = scale.empty() ? 1 : scale[1];
  const double sz = scale.empty() ? 1 : scale[2];
  Matrix4 result = identity_matrix();
  result[0] = (1 - 2 * (y * y + z * z)) * sx;
  result[1] = (2 * (x * y + z * w)) * sx;
  result[2] = (2 * (x * z - y * w)) * sx;
  result[4] = (2 * (x * y - z * w)) * sy;
  result[5] = (1 - 2 * (x * x + z * z)) * sy;
  result[6] = (2 * (y * z + x * w)) * sy;
  result[8] = (2 * (x * z + y * w)) * sz;
  result[9] = (2 * (y * z - x * w)) * sz;
  result[10] = (1 - 2 * (x * x + y * y)) * sz;
  result[12] = tx; result[13] = ty; result[14] = tz;
  return result;
}

std::uint64_t little_bits(const std::vector<unsigned char>& bytes, std::uint64_t offset, std::size_t size) {
  if (offset > bytes.size() || size > bytes.size() - static_cast<std::size_t>(offset)) throw std::runtime_error("glTF accessor read exceeds its buffer");
  std::uint64_t value = 0;
  for (std::size_t index = 0; index < size; ++index) value |= static_cast<std::uint64_t>(bytes[static_cast<std::size_t>(offset) + index]) << (index * 8U);
  return value;
}

double accessor_component(
    const std::vector<unsigned char>& bytes, std::uint64_t offset,
    std::uint64_t component_type, bool normalized) {
  if (component_type == 5126) {
    const auto value = std::bit_cast<float>(static_cast<std::uint32_t>(little_bits(bytes, offset, 4)));
    if (!std::isfinite(value)) throw std::runtime_error("glTF accessor contains a non-finite float");
    return value;
  }
  std::int64_t signed_value = 0;
  std::uint64_t unsigned_value = 0;
  if (component_type == 5120) signed_value = static_cast<std::int8_t>(little_bits(bytes, offset, 1));
  else if (component_type == 5121) unsigned_value = little_bits(bytes, offset, 1);
  else if (component_type == 5122) signed_value = static_cast<std::int16_t>(little_bits(bytes, offset, 2));
  else if (component_type == 5123) unsigned_value = little_bits(bytes, offset, 2);
  else if (component_type == 5125) unsigned_value = little_bits(bytes, offset, 4);
  else throw std::runtime_error("glTF accessor component type is unsupported");
  if (!normalized) return component_type == 5120 || component_type == 5122 ? static_cast<double>(signed_value) : static_cast<double>(unsigned_value);
  if (component_type == 5120) return std::max(-1.0, static_cast<double>(signed_value) / 127.0);
  if (component_type == 5121) return static_cast<double>(unsigned_value) / 255.0;
  if (component_type == 5122) return std::max(-1.0, static_cast<double>(signed_value) / 32767.0);
  if (component_type == 5123) return static_cast<double>(unsigned_value) / 65535.0;
  throw std::runtime_error("glTF normalized component type is unsupported");
}

void validate_document(
    const JsonValue& root,
    const std::filesystem::path& source_path,
    std::uint64_t binary_chunk_bytes,
    GltfScanResult& result) {
  if (root.kind != JsonValue::Kind::object) throw std::runtime_error("glTF root must be an object");
  const auto& asset = required_member(root, "asset", JsonValue::Kind::object);
  const auto& version = required_member(asset, "version", JsonValue::Kind::string);
  if (version.string != "2.0") throw std::runtime_error("glTF asset.version must be 2.0");
  const auto extension_list = [&](std::string_view name) {
    std::vector<std::string> extensions;
    for (const auto& value : optional_array(root, name)) {
      if (value.kind != JsonValue::Kind::string || value.string.empty()) {
        throw std::runtime_error("glTF extension declarations must be non-empty strings");
      }
      extensions.push_back(value.string);
    }
    return extensions;
  };
  const auto used_extensions = extension_list("extensionsUsed");
  const auto required_extensions = extension_list("extensionsRequired");
  result.mesh_quantization_used = std::find(
      used_extensions.begin(), used_extensions.end(), "KHR_mesh_quantization") != used_extensions.end();
  for (const auto& extension : required_extensions) {
    if (extension != "KHR_mesh_quantization") {
      throw std::runtime_error("glTF required extension is not supported by the native core profile");
    }
    if (!result.mesh_quantization_used) {
      throw std::runtime_error("glTF required extension must also appear in extensionsUsed");
    }
  }

  const auto& buffers = optional_array(root, "buffers");
  const auto& views = optional_array(root, "bufferViews");
  const auto& accessors = optional_array(root, "accessors");
  const auto& materials = optional_array(root, "materials");
  const auto& meshes = optional_array(root, "meshes");
  const auto& nodes = optional_array(root, "nodes");
  const auto& scenes = optional_array(root, "scenes");
  result.buffer_count = buffers.size();
  result.buffer_view_count = views.size();
  result.accessor_count = accessors.size();
  result.material_count = materials.size();
  result.mesh_count = meshes.size();
  result.node_count = nodes.size();
  result.scene_count = scenes.size();
  result.image_count = optional_array(root, "images").size();
  result.animation_count = optional_array(root, "animations").size();

  std::vector<std::uint64_t> buffer_lengths;
  const auto source_root = std::filesystem::weakly_canonical(source_path.parent_path());
  for (std::size_t index = 0; index < buffers.size(); ++index) {
    const auto& buffer = buffers[index];
    if (buffer.kind != JsonValue::Kind::object) throw std::runtime_error("glTF buffer must be an object");
    const auto declared = unsigned_integer(required_member(buffer, "byteLength", JsonValue::Kind::number), "buffer.byteLength");
    if (declared > maximum_total_buffer_bytes - result.declared_buffer_bytes) throw std::runtime_error("glTF buffers exceed two GiB safety limit");
    result.declared_buffer_bytes += declared;
    std::uint64_t resolved = 0;
    const auto* uri = member(buffer, "uri");
    if (uri == nullptr) {
      if (!result.binary_glb || index != 0) throw std::runtime_error("glTF buffer without URI requires GLB buffer zero");
      resolved = binary_chunk_bytes;
      ++result.embedded_resource_count;
    } else {
      if (uri->kind != JsonValue::Kind::string || uri->string.empty()) throw std::runtime_error("glTF buffer URI is invalid");
      if (uri->string.rfind("data:", 0) == 0) {
        resolved = base64_payload_bytes(uri->string);
        ++result.embedded_resource_count;
      } else {
        if (uri->string.find(':') != std::string::npos || uri->string.find('?') != std::string::npos ||
            uri->string.find('#') != std::string::npos) throw std::runtime_error("glTF external buffer URI must be a relative local path");
        const auto decoded_uri = percent_decode(uri->string);
        const std::u8string decoded_path(decoded_uri.begin(), decoded_uri.end());
        const std::filesystem::path relative(decoded_path);
        if (relative.is_absolute()) throw std::runtime_error("glTF external buffer path must be relative");
        const auto candidate = std::filesystem::weakly_canonical(source_root / relative);
        if (!path_inside(source_root, candidate) || !std::filesystem::is_regular_file(candidate)) {
          throw std::runtime_error("glTF external buffer escapes the source directory or is missing");
        }
        resolved = std::filesystem::file_size(candidate);
        ++result.external_resource_count;
      }
    }
    if (resolved < declared || resolved > maximum_total_buffer_bytes) throw std::runtime_error("glTF resolved buffer is shorter than byteLength");
    if (resolved > maximum_total_buffer_bytes - result.resolved_buffer_bytes) throw std::runtime_error("glTF resolved buffers exceed two GiB safety limit");
    result.resolved_buffer_bytes += resolved;
    buffer_lengths.push_back(declared);
  }

  struct View { std::uint64_t length{}; std::uint64_t stride{}; };
  std::vector<View> validated_views;
  for (const auto& view : views) {
    if (view.kind != JsonValue::Kind::object) throw std::runtime_error("glTF bufferView must be an object");
    const auto buffer = unsigned_integer(required_member(view, "buffer", JsonValue::Kind::number), "bufferView.buffer");
    const auto offset = optional_u64(view, "byteOffset", 0);
    const auto length = unsigned_integer(required_member(view, "byteLength", JsonValue::Kind::number), "bufferView.byteLength");
    const auto stride = optional_u64(view, "byteStride", 0);
    if (buffer >= buffer_lengths.size() || length == 0 || offset > buffer_lengths[buffer] || length > buffer_lengths[buffer] - offset) {
      throw std::runtime_error("glTF bufferView range is invalid");
    }
    if (stride != 0 && (stride < 4 || stride > 252 || stride % 4 != 0)) throw std::runtime_error("glTF bufferView byteStride is invalid");
    validated_views.push_back({length, stride});
  }

  for (const auto& accessor : accessors) {
    if (accessor.kind != JsonValue::Kind::object) throw std::runtime_error("glTF accessor must be an object");
    const auto component = unsigned_integer(required_member(accessor, "componentType", JsonValue::Kind::number), "accessor.componentType");
    const auto count = unsigned_integer(required_member(accessor, "count", JsonValue::Kind::number), "accessor.count");
    const auto& type = required_member(accessor, "type", JsonValue::Kind::string).string;
    if (count == 0 || count > maximum_collection_items) throw std::runtime_error("glTF accessor count is invalid");
    const auto element_bytes = component_bytes(component) * type_components(type);
    const auto offset = optional_u64(accessor, "byteOffset", 0);
    if (const auto* normalized = member(accessor, "normalized"); normalized != nullptr) {
      if (normalized->kind != JsonValue::Kind::boolean ||
          (normalized->boolean && component != 5120 && component != 5121 && component != 5122 && component != 5123)) {
        throw std::runtime_error("glTF accessor normalized declaration is invalid");
      }
    }
    const auto* view_value = member(accessor, "bufferView");
    if (view_value != nullptr) {
      const auto view_index = unsigned_integer(*view_value, "accessor.bufferView");
      if (view_index >= validated_views.size()) throw std::runtime_error("glTF accessor bufferView reference is invalid");
      const auto stride = validated_views[view_index].stride == 0 ? element_bytes : validated_views[view_index].stride;
      if (stride < element_bytes || offset > validated_views[view_index].length ||
          element_bytes > validated_views[view_index].length - offset ||
          (count - 1) > (validated_views[view_index].length - offset - element_bytes) / stride) {
        throw std::runtime_error("glTF accessor range exceeds its bufferView");
      }
    } else if (member(accessor, "sparse") == nullptr) throw std::runtime_error("glTF accessor requires bufferView or sparse storage");
    else if (offset != 0) throw std::runtime_error("glTF accessor without bufferView cannot define byteOffset");
    if (const auto* sparse = member(accessor, "sparse"); sparse != nullptr) {
      if (sparse->kind != JsonValue::Kind::object) throw std::runtime_error("glTF accessor sparse descriptor must be an object");
      const auto sparse_count = unsigned_integer(required_member(*sparse, "count", JsonValue::Kind::number), "accessor.sparse.count");
      if (sparse_count == 0 || sparse_count > count) throw std::runtime_error("glTF sparse accessor count is invalid");
      const auto& indices = required_member(*sparse, "indices", JsonValue::Kind::object);
      const auto indices_view = unsigned_integer(required_member(indices, "bufferView", JsonValue::Kind::number), "accessor.sparse.indices.bufferView");
      const auto indices_component = unsigned_integer(required_member(indices, "componentType", JsonValue::Kind::number), "accessor.sparse.indices.componentType");
      const auto indices_offset = optional_u64(indices, "byteOffset", 0);
      if (indices_view >= validated_views.size() ||
          (indices_component != 5121 && indices_component != 5123 && indices_component != 5125)) {
        throw std::runtime_error("glTF sparse accessor indices descriptor is invalid");
      }
      const auto indices_bytes = component_bytes(indices_component);
      if (validated_views[indices_view].stride != 0 || indices_offset > validated_views[indices_view].length ||
          sparse_count > (validated_views[indices_view].length - indices_offset) / indices_bytes) {
        throw std::runtime_error("glTF sparse accessor indices range is invalid");
      }
      const auto& values = required_member(*sparse, "values", JsonValue::Kind::object);
      const auto values_view = unsigned_integer(required_member(values, "bufferView", JsonValue::Kind::number), "accessor.sparse.values.bufferView");
      const auto values_offset = optional_u64(values, "byteOffset", 0);
      if (values_view >= validated_views.size() || validated_views[values_view].stride != 0 ||
          values_offset > validated_views[values_view].length ||
          sparse_count > (validated_views[values_view].length - values_offset) / element_bytes) {
        throw std::runtime_error("glTF sparse accessor values range is invalid");
      }
      ++result.sparse_accessor_count;
    }
  }

  for (const auto& image : optional_array(root, "images")) {
    if (image.kind != JsonValue::Kind::object) throw std::runtime_error("glTF image must be an object");
    const auto* uri = member(image, "uri");
    const auto* view = member(image, "bufferView");
    if ((uri == nullptr) == (view == nullptr)) throw std::runtime_error("glTF image requires exactly one URI or bufferView");
    if (view != nullptr) {
      const auto index = unsigned_integer(*view, "image.bufferView");
      if (index >= validated_views.size() || member(image, "mimeType") == nullptr) throw std::runtime_error("glTF bufferView image is invalid");
      ++result.embedded_resource_count;
      continue;
    }
    if (uri->kind != JsonValue::Kind::string || uri->string.empty()) throw std::runtime_error("glTF image URI is invalid");
    if (uri->string.rfind("data:", 0) == 0) {
      base64_payload_bytes(uri->string);
      ++result.embedded_resource_count;
      continue;
    }
    if (uri->string.find(':') != std::string::npos || uri->string.find('?') != std::string::npos ||
        uri->string.find('#') != std::string::npos) throw std::runtime_error("glTF external image URI must be a relative local path");
    const auto decoded_uri = percent_decode(uri->string);
    const std::u8string decoded_path(decoded_uri.begin(), decoded_uri.end());
    const auto candidate = std::filesystem::weakly_canonical(source_root / std::filesystem::path(decoded_path));
    if (!path_inside(source_root, candidate) || !std::filesystem::is_regular_file(candidate)) {
      throw std::runtime_error("glTF external image escapes the source directory or is missing");
    }
    ++result.external_resource_count;
  }

  for (const auto& mesh : meshes) {
    const auto& primitives = required_member(mesh, "primitives", JsonValue::Kind::array).array;
    if (primitives.empty()) throw std::runtime_error("glTF mesh primitives must not be empty");
    result.primitive_count += primitives.size();
    for (const auto& primitive : primitives) {
      const auto& attributes = required_member(primitive, "attributes", JsonValue::Kind::object).object;
      if (attributes.empty()) throw std::runtime_error("glTF primitive attributes must not be empty");
      for (const auto& [semantic, accessor] : attributes) {
        static_cast<void>(semantic);
        if (unsigned_integer(accessor, "primitive attribute accessor") >= accessors.size()) {
          throw std::runtime_error("glTF primitive attribute accessor reference is invalid");
        }
      }
      if (const auto* indices = member(primitive, "indices"); indices != nullptr &&
          unsigned_integer(*indices, "primitive.indices") >= accessors.size()) {
        throw std::runtime_error("glTF primitive indices accessor reference is invalid");
      }
      if (const auto* material = member(primitive, "material"); material != nullptr &&
          unsigned_integer(*material, "primitive.material") >= materials.size()) {
        throw std::runtime_error("glTF primitive material reference is invalid");
      }
      const auto mode = optional_u64(primitive, "mode", 4);
      if (mode > 6) throw std::runtime_error("glTF primitive mode is invalid");
    }
  }

  std::vector<std::vector<std::size_t>> children(nodes.size());
  for (std::size_t index = 0; index < nodes.size(); ++index) {
    const auto& node = nodes[index];
    if (node.kind != JsonValue::Kind::object) throw std::runtime_error("glTF node must be an object");
    if (const auto* mesh = member(node, "mesh"); mesh != nullptr && unsigned_integer(*mesh, "node.mesh") >= meshes.size()) {
      throw std::runtime_error("glTF node mesh reference is invalid");
    }
    if (const auto* child_values = member(node, "children"); child_values != nullptr) {
      if (child_values->kind != JsonValue::Kind::array) throw std::runtime_error("glTF node children must be an array");
      std::set<std::size_t> unique;
      for (const auto& child : child_values->array) {
        const auto child_index = unsigned_integer(child, "node child");
        if (child_index >= nodes.size() || child_index == index || !unique.insert(static_cast<std::size_t>(child_index)).second) {
          throw std::runtime_error("glTF node child reference is invalid or duplicated");
        }
        children[index].push_back(static_cast<std::size_t>(child_index));
      }
    }
  }
  std::vector<int> state(nodes.size(), 0);
  const auto visit = [&](auto&& self, std::size_t node) -> void {
    if (state[node] == 1) throw std::runtime_error("glTF node graph contains a cycle");
    if (state[node] == 2) return;
    state[node] = 1;
    for (const auto child : children[node]) self(self, child);
    state[node] = 2;
  };
  for (std::size_t index = 0; index < nodes.size(); ++index) visit(visit, index);

  for (const auto& scene : scenes) {
    if (scene.kind != JsonValue::Kind::object) throw std::runtime_error("glTF scene must be an object");
    if (const auto* roots = member(scene, "nodes"); roots != nullptr) {
      if (roots->kind != JsonValue::Kind::array) throw std::runtime_error("glTF scene nodes must be an array");
      for (const auto& node : roots->array) {
        if (unsigned_integer(node, "scene node") >= nodes.size()) throw std::runtime_error("glTF scene node reference is invalid");
      }
    }
  }
  if (const auto* default_scene = member(root, "scene"); default_scene != nullptr) {
    if (unsigned_integer(*default_scene, "scene") >= scenes.size()) throw std::runtime_error("glTF default scene reference is invalid");
    result.default_scene_present = true;
  }
}

struct PrimitiveInstance {
  std::uint32_t node_index{};
  std::uint32_t mesh_index{};
  std::uint32_t primitive_index{};
  std::uint32_t position_accessor{};
  std::uint32_t normal_accessor{std::numeric_limits<std::uint32_t>::max()};
  std::uint32_t color_accessor{std::numeric_limits<std::uint32_t>::max()};
  std::uint32_t indices_accessor{std::numeric_limits<std::uint32_t>::max()};
  std::uint32_t mode{4};
  Matrix4 world{};
  std::uint64_t vertex_base{};
};

std::vector<std::vector<unsigned char>> load_geometry_buffers(
    const JsonValue& root,
    const std::filesystem::path& source_path,
    const std::vector<unsigned char>& glb_binary) {
  const auto& buffers = optional_array(root, "buffers");
  std::vector<std::vector<unsigned char>> result;
  result.reserve(buffers.size());
  const auto source_root = std::filesystem::weakly_canonical(source_path.parent_path());
  std::uint64_t total = 0;
  for (std::size_t index = 0; index < buffers.size(); ++index) {
    const auto declared = unsigned_integer(required_member(buffers[index], "byteLength", JsonValue::Kind::number), "buffer.byteLength");
    std::vector<unsigned char> bytes;
    const auto* uri = member(buffers[index], "uri");
    if (uri == nullptr) {
      if (index != 0 || glb_binary.empty()) throw std::runtime_error("glTF geometry buffer is unavailable");
      bytes = glb_binary;
    } else if (uri->string.rfind("data:", 0) == 0) {
      bytes = decode_base64(uri->string);
    } else {
      const auto decoded_uri = percent_decode(uri->string);
      const std::u8string decoded_path(decoded_uri.begin(), decoded_uri.end());
      const auto candidate = std::filesystem::weakly_canonical(source_root / std::filesystem::path(decoded_path));
      if (!path_inside(source_root, candidate)) throw std::runtime_error("glTF geometry buffer path escapes its source directory");
      bytes = read_file(candidate, maximum_total_buffer_bytes);
    }
    if (bytes.size() < declared) throw std::runtime_error("glTF geometry buffer is shorter than declared");
    bytes.resize(static_cast<std::size_t>(declared));
    if (declared > maximum_total_buffer_bytes - total) throw std::runtime_error("glTF geometry buffers exceed two GiB");
    total += declared;
    result.push_back(std::move(bytes));
  }
  return result;
}

void extract_geometry(
    const JsonValue& root,
    const std::filesystem::path& source_path,
    const std::vector<unsigned char>& glb_binary,
    GltfScanResult& result,
    const GltfVertexCallback& vertex_callback,
    const GltfTriangleCallback& triangle_callback) {
  const auto buffers = load_geometry_buffers(root, source_path, glb_binary);
  const auto& view_values = optional_array(root, "bufferViews");
  const auto& accessor_values = optional_array(root, "accessors");
  std::vector<GeometryBufferView> views;
  views.reserve(view_values.size());
  for (const auto& value : view_values) {
    views.push_back({
        static_cast<std::size_t>(unsigned_integer(required_member(value, "buffer", JsonValue::Kind::number), "bufferView.buffer")),
        optional_u64(value, "byteOffset", 0),
        unsigned_integer(required_member(value, "byteLength", JsonValue::Kind::number), "bufferView.byteLength"),
        optional_u64(value, "byteStride", 0),
    });
  }
  std::vector<GeometryAccessor> accessors;
  accessors.reserve(accessor_values.size());
  for (const auto& value : accessor_values) {
    const auto* view = member(value, "bufferView");
    GeometryAccessor accessor;
    accessor.view = view == nullptr ? std::numeric_limits<std::size_t>::max() :
        static_cast<std::size_t>(unsigned_integer(*view, "accessor.bufferView"));
    accessor.offset = optional_u64(value, "byteOffset", 0);
    accessor.component_type = unsigned_integer(required_member(value, "componentType", JsonValue::Kind::number), "accessor.componentType");
    accessor.count = unsigned_integer(required_member(value, "count", JsonValue::Kind::number), "accessor.count");
    accessor.components = type_components(required_member(value, "type", JsonValue::Kind::string).string);
    if (const auto* normalized = member(value, "normalized"); normalized != nullptr) {
      if (normalized->kind != JsonValue::Kind::boolean) throw std::runtime_error("glTF accessor normalized must be boolean");
      accessor.normalized = normalized->boolean;
    }
    if (const auto* sparse = member(value, "sparse"); sparse != nullptr) {
      accessor.sparse = true;
      accessor.sparse_count = unsigned_integer(required_member(*sparse, "count", JsonValue::Kind::number), "accessor.sparse.count");
      const auto& indices = required_member(*sparse, "indices", JsonValue::Kind::object);
      accessor.sparse_indices_view = static_cast<std::size_t>(unsigned_integer(
          required_member(indices, "bufferView", JsonValue::Kind::number), "accessor.sparse.indices.bufferView"));
      accessor.sparse_indices_offset = optional_u64(indices, "byteOffset", 0);
      accessor.sparse_indices_component_type = unsigned_integer(
          required_member(indices, "componentType", JsonValue::Kind::number), "accessor.sparse.indices.componentType");
      const auto& sparse_values = required_member(*sparse, "values", JsonValue::Kind::object);
      accessor.sparse_values_view = static_cast<std::size_t>(unsigned_integer(
          required_member(sparse_values, "bufferView", JsonValue::Kind::number), "accessor.sparse.values.bufferView"));
      accessor.sparse_values_offset = optional_u64(sparse_values, "byteOffset", 0);
      const auto& indices_view = views[accessor.sparse_indices_view];
      if (indices_view.buffer >= buffers.size()) throw std::runtime_error("glTF sparse indices buffer is invalid");
      const auto index_bytes = component_bytes(accessor.sparse_indices_component_type);
      accessor.sparse_indices.reserve(static_cast<std::size_t>(accessor.sparse_count));
      for (std::uint64_t sparse_item = 0; sparse_item < accessor.sparse_count; ++sparse_item) {
        const auto offset = indices_view.offset + accessor.sparse_indices_offset + sparse_item * index_bytes;
        const auto decoded = accessor_component(
            buffers[indices_view.buffer], offset, accessor.sparse_indices_component_type, false);
        const auto index = static_cast<std::uint64_t>(decoded);
        if (index >= accessor.count || (!accessor.sparse_indices.empty() && index <= accessor.sparse_indices.back())) {
          throw std::runtime_error("glTF sparse accessor indices must be strictly increasing and in range");
        }
        accessor.sparse_indices.push_back(index);
      }
    }
    accessors.push_back(accessor);
  }
  auto read_components = [&](std::size_t accessor_index, std::uint64_t item) {
    if (accessor_index >= accessors.size()) throw std::runtime_error("glTF geometry accessor reference is invalid");
    const auto& accessor = accessors[accessor_index];
    if (item >= accessor.count) throw std::runtime_error("glTF geometry accessor item is out of range");
    auto view_index = accessor.view;
    auto offset_in_view = accessor.offset;
    auto element_item = item;
    bool sparse_override = false;
    if (accessor.sparse) {
      const auto found = std::lower_bound(accessor.sparse_indices.begin(), accessor.sparse_indices.end(), item);
      if (found != accessor.sparse_indices.end() && *found == item) {
        sparse_override = true;
        view_index = accessor.sparse_values_view;
        offset_in_view = accessor.sparse_values_offset;
        element_item = static_cast<std::uint64_t>(found - accessor.sparse_indices.begin());
      }
    }
    if (view_index >= views.size()) return std::vector<double>(static_cast<std::size_t>(accessor.components), 0.0);
    const auto& view = views[view_index];
    if (view.buffer >= buffers.size()) throw std::runtime_error("glTF geometry buffer reference is invalid");
    const auto component_size = component_bytes(accessor.component_type);
    const auto element_size = component_size * accessor.components;
    const auto stride = sparse_override ? element_size :
        (view.stride == 0 ? element_size : view.stride);
    const auto offset = view.offset + offset_in_view + element_item * stride;
    std::vector<double> values;
    values.reserve(static_cast<std::size_t>(accessor.components));
    for (std::uint64_t component = 0; component < accessor.components; ++component) {
      values.push_back(accessor_component(buffers[view.buffer], offset + component * component_size,
                                          accessor.component_type, accessor.normalized));
    }
    return values;
  };
  auto source_evidence = [&](std::size_t accessor_index, std::uint64_t item) {
    const auto& accessor = accessors[accessor_index];
    auto view_index = accessor.view;
    auto offset_in_view = accessor.offset;
    auto element_item = item;
    bool sparse_override = false;
    if (accessor.sparse) {
      const auto found = std::lower_bound(accessor.sparse_indices.begin(), accessor.sparse_indices.end(), item);
      if (found != accessor.sparse_indices.end() && *found == item) {
        sparse_override = true;
        view_index = accessor.sparse_values_view;
        offset_in_view = accessor.sparse_values_offset;
        element_item = static_cast<std::uint64_t>(found - accessor.sparse_indices.begin());
      }
    }
    if (view_index >= views.size()) {
      return std::array<std::uint64_t, 3>{std::numeric_limits<std::uint32_t>::max(), 0, 0};
    }
    const auto& view = views[view_index];
    const auto element_size = component_bytes(accessor.component_type) * accessor.components;
    const auto stride = sparse_override ? element_size :
        (view.stride == 0 ? element_size : view.stride);
    return std::array<std::uint64_t, 3>{view.buffer, view.offset + offset_in_view + element_item * stride, element_size};
  };

  const auto& meshes = optional_array(root, "meshes");
  const auto& nodes = optional_array(root, "nodes");
  std::vector<std::vector<std::size_t>> children(nodes.size());
  std::vector<std::size_t> parent_count(nodes.size(), 0);
  for (std::size_t node_index = 0; node_index < nodes.size(); ++node_index) {
    if (const auto* values = member(nodes[node_index], "children"); values != nullptr) {
      for (const auto& child : values->array) {
        const auto child_index = static_cast<std::size_t>(unsigned_integer(child, "node child"));
        children[node_index].push_back(child_index);
        if (++parent_count[child_index] > 1) throw std::runtime_error("glTF node has multiple parents");
      }
    }
  }
  std::vector<PrimitiveInstance> instances;
  auto append_mesh = [&](std::uint32_t node_index, std::uint32_t mesh_index, const Matrix4& world) {
    const auto& primitives = required_member(meshes[mesh_index], "primitives", JsonValue::Kind::array).array;
    for (std::size_t primitive_index = 0; primitive_index < primitives.size(); ++primitive_index) {
      const auto& primitive = primitives[primitive_index];
      const auto& attributes = required_member(primitive, "attributes", JsonValue::Kind::object).object;
      const auto position = attributes.find("POSITION");
      if (position == attributes.end()) throw std::runtime_error("glTF geometry primitive requires POSITION");
      PrimitiveInstance instance;
      instance.node_index = node_index;
      instance.mesh_index = mesh_index;
      instance.primitive_index = static_cast<std::uint32_t>(primitive_index);
      instance.position_accessor = static_cast<std::uint32_t>(unsigned_integer(position->second, "POSITION accessor"));
      if (const auto normal = attributes.find("NORMAL"); normal != attributes.end()) {
        instance.normal_accessor = static_cast<std::uint32_t>(unsigned_integer(normal->second, "NORMAL accessor"));
      }
      if (const auto color = attributes.find("COLOR_0"); color != attributes.end()) {
        instance.color_accessor = static_cast<std::uint32_t>(unsigned_integer(color->second, "COLOR_0 accessor"));
      }
      if (const auto* indices = member(primitive, "indices"); indices != nullptr) {
        instance.indices_accessor = static_cast<std::uint32_t>(unsigned_integer(*indices, "indices accessor"));
      }
      instance.mode = static_cast<std::uint32_t>(optional_u64(primitive, "mode", 4));
      instance.world = world;
      instances.push_back(instance);
    }
  };
  const auto walk = [&](auto&& self, std::size_t node_index, const Matrix4& parent) -> void {
    const auto world = multiply(parent, local_matrix(nodes[node_index]));
    if (const auto* mesh = member(nodes[node_index], "mesh"); mesh != nullptr) {
      append_mesh(static_cast<std::uint32_t>(node_index), static_cast<std::uint32_t>(unsigned_integer(*mesh, "node.mesh")), world);
    }
    for (const auto child : children[node_index]) self(self, child, world);
  };
  const auto& scenes = optional_array(root, "scenes");
  if (!nodes.empty()) {
    if (!scenes.empty()) {
      const auto scene_index = static_cast<std::size_t>(optional_u64(root, "scene", 0));
      const auto* roots = member(scenes[scene_index], "nodes");
      if (roots != nullptr) for (const auto& node : roots->array) walk(walk, static_cast<std::size_t>(unsigned_integer(node, "scene node")), identity_matrix());
    } else {
      for (std::size_t node = 0; node < nodes.size(); ++node) if (parent_count[node] == 0) walk(walk, node, identity_matrix());
    }
  } else {
    for (std::size_t mesh = 0; mesh < meshes.size(); ++mesh) {
      append_mesh(std::numeric_limits<std::uint32_t>::max(), static_cast<std::uint32_t>(mesh), identity_matrix());
    }
  }

  for (auto& instance : instances) {
    const auto& position = accessors[instance.position_accessor];
    const bool core_position = position.component_type == 5126 && !position.normalized;
    const bool quantized_position = result.mesh_quantization_used &&
        (position.component_type == 5120 || position.component_type == 5121 ||
         position.component_type == 5122 || position.component_type == 5123);
    if ((!core_position && !quantized_position) || position.components != 3) {
      throw std::runtime_error("glTF POSITION accessor must be core FLOAT VEC3 or KHR_mesh_quantization integer VEC3");
    }
    if (instance.normal_accessor != std::numeric_limits<std::uint32_t>::max()) {
      const auto& normal = accessors[instance.normal_accessor];
      const bool core_normal = normal.component_type == 5126 && !normal.normalized;
      const bool quantized_normal = result.mesh_quantization_used && normal.normalized &&
          (normal.component_type == 5120 || normal.component_type == 5122);
      if ((!core_normal && !quantized_normal) || normal.components != 3 || normal.count != position.count) {
        throw std::runtime_error("glTF NORMAL accessor must be FLOAT or normalized quantized VEC3 matching POSITION count");
      }
    }
    if (instance.color_accessor != std::numeric_limits<std::uint32_t>::max()) {
      const auto& color = accessors[instance.color_accessor];
      const bool color_encoding = (color.component_type == 5126 && !color.normalized) ||
          ((color.component_type == 5121 || color.component_type == 5123) && color.normalized);
      if (!color_encoding || (color.components != 3 && color.components != 4) || color.count != position.count) {
        throw std::runtime_error("glTF COLOR_0 accessor encoding or count is invalid");
      }
    }
    if (position.count > maximum_geometry_vertices - result.geometry_vertex_count) throw std::runtime_error("glTF geometry exceeds 20 million emitted vertices");
    instance.vertex_base = result.geometry_vertex_count;
    if (instance.mode == 0) ++result.point_primitive_count;
    else if (instance.mode >= 1 && instance.mode <= 3) ++result.line_primitive_count;
    for (std::uint64_t item = 0; item < position.count; ++item) {
      const auto coordinates = read_components(instance.position_accessor, item);
      GltfVertexRecord record;
      record.ordinal = result.geometry_vertex_count++;
      record.node_index = instance.node_index;
      record.mesh_index = instance.mesh_index;
      record.primitive_index = instance.primitive_index;
      record.accessor_index = instance.position_accessor;
      const auto evidence = source_evidence(instance.position_accessor, item);
      record.source_buffer_index = static_cast<std::uint32_t>(evidence[0]);
      record.source_offset = evidence[1];
      record.source_bytes = static_cast<std::uint32_t>(evidence[2]);
      record.point = transform_point(instance.world, {coordinates[0], coordinates[1], coordinates[2]});
      if (instance.normal_accessor != std::numeric_limits<std::uint32_t>::max()) {
        const auto normal = read_components(instance.normal_accessor, item);
        record.normal = transform_normal(instance.world, {normal[0], normal[1], normal[2]});
        record.normal_present = true;
      }
      if (instance.color_accessor != std::numeric_limits<std::uint32_t>::max()) {
        const auto color = read_components(instance.color_accessor, item);
        for (std::size_t component = 0; component < color.size(); ++component) {
          if (!std::isfinite(color[component]) || color[component] < 0 || color[component] > 1) throw std::runtime_error("glTF COLOR_0 value is outside [0,1]");
          record.color[component] = static_cast<std::uint16_t>(std::llround(color[component] * 65535.0));
        }
        record.color_present = true;
      }
      if (!result.bounds_present) {
        result.bounds_min = record.point; result.bounds_max = record.point; result.bounds_present = true;
      } else {
        result.bounds_min.x = std::min(result.bounds_min.x, record.point.x);
        result.bounds_min.y = std::min(result.bounds_min.y, record.point.y);
        result.bounds_min.z = std::min(result.bounds_min.z, record.point.z);
        result.bounds_max.x = std::max(result.bounds_max.x, record.point.x);
        result.bounds_max.y = std::max(result.bounds_max.y, record.point.y);
        result.bounds_max.z = std::max(result.bounds_max.z, record.point.z);
      }
      if (vertex_callback) vertex_callback(record);
    }
  }

  for (const auto& instance : instances) {
    const auto position_count = accessors[instance.position_accessor].count;
    std::vector<std::uint64_t> indices;
    if (instance.indices_accessor == std::numeric_limits<std::uint32_t>::max()) {
      indices.resize(static_cast<std::size_t>(position_count));
      for (std::uint64_t index = 0; index < position_count; ++index) indices[static_cast<std::size_t>(index)] = index;
    } else {
      const auto& accessor = accessors[instance.indices_accessor];
      if (accessor.components != 1 || (accessor.component_type != 5121 && accessor.component_type != 5123 && accessor.component_type != 5125) || accessor.normalized) {
        throw std::runtime_error("glTF indices accessor must be an unsigned non-normalized SCALAR");
      }
      indices.reserve(static_cast<std::size_t>(accessor.count));
      for (std::uint64_t item = 0; item < accessor.count; ++item) {
        const auto value = read_components(instance.indices_accessor, item)[0];
        if (value < 0 || value >= static_cast<double>(position_count) || std::floor(value) != value) throw std::runtime_error("glTF index is outside POSITION accessor");
        indices.push_back(static_cast<std::uint64_t>(value));
      }
    }
    std::vector<std::array<std::uint64_t, 3>> triangles;
    if (instance.mode == 4) {
      if (indices.size() % 3 != 0) throw std::runtime_error("glTF TRIANGLES index count must be divisible by three");
      for (std::size_t index = 0; index < indices.size(); index += 3) triangles.push_back({indices[index], indices[index + 1], indices[index + 2]});
    } else if (instance.mode == 5) {
      for (std::size_t index = 0; index + 2 < indices.size(); ++index) {
        triangles.push_back(index % 2 == 0 ? std::array<std::uint64_t, 3>{indices[index], indices[index + 1], indices[index + 2]} :
                                                  std::array<std::uint64_t, 3>{indices[index + 1], indices[index], indices[index + 2]});
      }
    } else if (instance.mode == 6) {
      for (std::size_t index = 1; index + 1 < indices.size(); ++index) triangles.push_back({indices[0], indices[index], indices[index + 1]});
    }
    if (triangles.size() > maximum_geometry_triangles - result.geometry_triangle_count) throw std::runtime_error("glTF geometry exceeds 50 million triangles");
    for (std::size_t triangle_index = 0; triangle_index < triangles.size(); ++triangle_index) {
      GltfTriangleRecord record;
      record.ordinal = result.geometry_triangle_count++;
      record.node_index = instance.node_index;
      record.mesh_index = instance.mesh_index;
      record.primitive_index = instance.primitive_index;
      record.triangle_in_primitive = static_cast<std::uint32_t>(triangle_index);
      for (std::size_t corner = 0; corner < 3; ++corner) {
        record.vertex_ordinals[corner] = instance.vertex_base + triangles[triangle_index][corner];
        const auto coordinates = read_components(instance.position_accessor, triangles[triangle_index][corner]);
        record.vertices[corner] = transform_point(instance.world, {coordinates[0], coordinates[1], coordinates[2]});
      }
      const GltfPoint3 first{record.vertices[1].x - record.vertices[0].x, record.vertices[1].y - record.vertices[0].y, record.vertices[1].z - record.vertices[0].z};
      const GltfPoint3 second{record.vertices[2].x - record.vertices[0].x, record.vertices[2].y - record.vertices[0].y, record.vertices[2].z - record.vertices[0].z};
      const GltfPoint3 raw{first.y * second.z - first.z * second.y, first.z * second.x - first.x * second.z, first.x * second.y - first.y * second.x};
      const double twice_area = std::sqrt(raw.x * raw.x + raw.y * raw.y + raw.z * raw.z);
      record.area = twice_area * 0.5;
      record.degenerate = !std::isfinite(record.area) || twice_area <= 1e-15;
      if (!record.degenerate) record.normal = {raw.x / twice_area, raw.y / twice_area, raw.z / twice_area};
      else ++result.degenerate_triangle_count;
      result.surface_area += record.area;
      if (triangle_callback) triangle_callback(record);
    }
  }
}

void write_json_string(std::ostream& output, std::string_view value) {
  output << '"';
  for (const char character : value) {
    if (character == '"' || character == '\\') output << '\\' << character;
    else if (character == '\n') output << "\\n";
    else output << character;
  }
  output << '"';
}

}  // namespace

GltfGeometryIndexWriter::GltfGeometryIndexWriter(std::iostream& output) : output_(output) {
  std::array<char, geometry_index_header_bytes> placeholder{};
  output_.write(placeholder.data(), static_cast<std::streamsize>(placeholder.size()));
  if (!output_) throw std::runtime_error("failed to reserve native glTF geometry index header");
}

void GltfGeometryIndexWriter::write_vertex(const GltfVertexRecord& record) {
  const auto finite_point = [](const GltfPoint3& point) {
    return std::isfinite(point.x) && std::isfinite(point.y) && std::isfinite(point.z);
  };
  if (finished_ || triangle_section_started_ || record.ordinal != vertex_count_ ||
      !finite_point(record.point) || (record.normal_present && !finite_point(record.normal)) ||
      ((record.source_bytes == 0) != (record.source_buffer_index == std::numeric_limits<std::uint32_t>::max())) ||
      (record.source_bytes == 0 && record.source_offset != 0)) {
    throw std::runtime_error("native glTF vertex index record is invalid");
  }
  protocol::write_little_endian(output_, record.ordinal);
  protocol::write_little_endian(output_, record.node_index);
  protocol::write_little_endian(output_, record.mesh_index);
  protocol::write_little_endian(output_, record.primitive_index);
  protocol::write_little_endian(output_, record.accessor_index);
  protocol::write_little_endian(output_, record.source_buffer_index);
  protocol::write_little_endian(output_, record.source_offset);
  protocol::write_little_endian(output_, record.source_bytes);
  for (const auto point : std::array<GltfPoint3, 2>{record.point, record.normal}) {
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

void GltfGeometryIndexWriter::write_triangle(const GltfTriangleRecord& record) {
  const auto finite_point = [](const GltfPoint3& point) {
    return std::isfinite(point.x) && std::isfinite(point.y) && std::isfinite(point.z);
  };
  triangle_section_started_ = true;
  if (finished_ || record.ordinal != triangle_count_ || !finite_point(record.normal) ||
      !finite_point(record.vertices[0]) || !finite_point(record.vertices[1]) ||
      !finite_point(record.vertices[2]) || !std::isfinite(record.area) || record.area < 0 ||
      std::any_of(record.vertex_ordinals.begin(), record.vertex_ordinals.end(),
                  [&](std::uint64_t ordinal) { return ordinal >= vertex_count_; })) {
    throw std::runtime_error("native glTF triangle index record is invalid");
  }
  protocol::write_little_endian(output_, record.ordinal);
  protocol::write_little_endian(output_, record.node_index);
  protocol::write_little_endian(output_, record.mesh_index);
  protocol::write_little_endian(output_, record.primitive_index);
  protocol::write_little_endian(output_, record.triangle_in_primitive);
  for (const auto ordinal : record.vertex_ordinals) protocol::write_little_endian(output_, ordinal);
  for (const auto point : std::array<GltfPoint3, 4>{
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

GltfGeometryIndexSummary GltfGeometryIndexWriter::finish(const GltfScanResult& result) {
  if (finished_ || !result.structure_ok || vertex_count_ != result.geometry_vertex_count ||
      triangle_count_ != result.geometry_triangle_count) {
    throw std::runtime_error("native glTF geometry index cannot finalize invalid structure");
  }
  finished_ = true;
  const auto triangle_offset = static_cast<std::uint64_t>(geometry_index_header_bytes) +
      vertex_count_ * geometry_vertex_record_bytes;
  const auto index_bytes = triangle_offset + triangle_count_ * geometry_triangle_record_bytes;
  output_.seekp(0, std::ios::beg);
  output_.write(geometry_index_magic.data(), static_cast<std::streamsize>(geometry_index_magic.size()));
  protocol::write_little_endian<std::uint32_t>(output_, 1);
  protocol::write_little_endian(output_, geometry_index_header_bytes);
  protocol::write_little_endian(output_, result.input_bytes);
  protocol::write_little_endian(output_, vertex_count_);
  protocol::write_little_endian(output_, triangle_count_);
  protocol::write_little_endian<std::uint64_t>(output_, geometry_index_header_bytes);
  protocol::write_little_endian(output_, triangle_offset);
  protocol::write_little_endian(output_, geometry_vertex_record_bytes);
  protocol::write_little_endian(output_, geometry_triangle_record_bytes);
  protocol::write_little_endian<std::uint32_t>(output_, 1);
  protocol::write_little_endian<std::uint32_t>(output_, 0);
  protocol::write_little_endian(output_, result.surface_area);
  for (const auto point : std::array<GltfPoint3, 2>{result.bounds_min, result.bounds_max}) {
    protocol::write_little_endian(output_, point.x);
    protocol::write_little_endian(output_, point.y);
    protocol::write_little_endian(output_, point.z);
  }
  protocol::write_little_endian(output_, result.degenerate_triangle_count);
  protocol::write_little_endian(output_, result.buffer_count);
  protocol::write_little_endian<std::uint64_t>(output_, 0);
  protocol::write_little_endian<std::uint64_t>(output_, 0);
  output_.seekp(0, std::ios::end);
  if (output_.tellp() < 0 || static_cast<std::uint64_t>(output_.tellp()) != index_bytes) {
    throw std::runtime_error("native glTF geometry index size is inconsistent");
  }
  output_.flush();
  if (!output_) throw std::runtime_error("failed to finalize native glTF geometry index");
  return {vertex_count_, triangle_count_, result.input_bytes, index_bytes};
}

GltfScanResult scan_gltf(
    const std::filesystem::path& path,
    const GltfVertexCallback& vertex_callback,
    const GltfTriangleCallback& triangle_callback) {
  GltfScanResult result;
  try {
    if (!std::filesystem::is_regular_file(path)) throw std::runtime_error("glTF source is not a regular file");
    result.input_bytes = std::filesystem::file_size(path);
    const auto extension = path.extension().string();
    std::string json;
    std::vector<unsigned char> glb_binary;
    if (extension == ".glb" || extension == ".GLB") {
      result.binary_glb = true;
      const auto bytes = read_file(path, maximum_total_buffer_bytes);
      if (bytes.size() < 20 || read_u32(bytes, 0) != glb_magic || read_u32(bytes, 4) != 2 || read_u32(bytes, 8) != bytes.size()) {
        throw std::runtime_error("GLB header is invalid");
      }
      std::size_t offset = 12;
      bool json_seen = false;
      bool binary_seen = false;
      while (offset < bytes.size()) {
        if (offset + 8 > bytes.size()) throw std::runtime_error("GLB chunk header is truncated");
        const auto length = read_u32(bytes, offset);
        const auto type = read_u32(bytes, offset + 4);
        offset += 8;
        if (length % 4 != 0 || offset + length > bytes.size()) throw std::runtime_error("GLB chunk range or alignment is invalid");
        if (type == json_chunk_type) {
          if (json_seen || binary_seen) throw std::runtime_error("GLB JSON chunk must be first and unique");
          json.assign(reinterpret_cast<const char*>(bytes.data() + offset), length);
          while (!json.empty() && json.back() == ' ') json.pop_back();
          json_seen = true;
        } else if (type == binary_chunk_type) {
          if (!json_seen || binary_seen) throw std::runtime_error("GLB BIN chunk order or multiplicity is invalid");
          result.binary_chunk_bytes = length;
          glb_binary.assign(bytes.begin() + static_cast<std::ptrdiff_t>(offset),
                            bytes.begin() + static_cast<std::ptrdiff_t>(offset + length));
          binary_seen = true;
        } else {
          if (!json_seen) throw std::runtime_error("GLB JSON chunk must be first");
          ++result.unknown_chunk_count;
        }
        offset += length;
      }
      if (!json_seen || offset != bytes.size()) throw std::runtime_error("GLB chunk structure is incomplete");
    } else {
      const auto bytes = read_file(path, maximum_json_bytes);
      json.assign(reinterpret_cast<const char*>(bytes.data()), bytes.size());
    }
    if (json.empty() || json.size() > maximum_json_bytes) throw std::runtime_error("glTF JSON size is invalid");
    result.json_bytes = json.size();
    JsonParser parser(json, result);
    const auto root = parser.parse();
    validate_document(root, path, result.binary_chunk_bytes, result);
    extract_geometry(root, path, glb_binary, result, vertex_callback, triangle_callback);
    result.scan_complete = true;
    result.structure_ok = true;
  } catch (const std::exception& error) {
    add_error(result, error.what());
    result.scan_complete = true;
    result.structure_ok = false;
  }
  return result;
}

void write_gltf_scan_json(std::ostream& output, const GltfScanResult& result) {
  output << std::setprecision(17)
         << "{\"methodVersion\":\"native-gltf2-structural-scan.v1\""
         << ",\"indexMethodVersion\":\"native-gltf2-geometry-index.v2\""
         << ",\"format\":\"" << (result.binary_glb ? "glb" : "gltf") << '"'
         << ",\"inputBytes\":" << result.input_bytes
         << ",\"jsonBytes\":" << result.json_bytes
         << ",\"binaryChunkBytes\":" << result.binary_chunk_bytes
         << ",\"unknownChunkCount\":" << result.unknown_chunk_count
         << ",\"jsonValueCount\":" << result.json_value_count
         << ",\"maximumJsonDepth\":" << result.maximum_json_depth
         << ",\"bufferCount\":" << result.buffer_count
         << ",\"bufferViewCount\":" << result.buffer_view_count
         << ",\"accessorCount\":" << result.accessor_count
         << ",\"meshCount\":" << result.mesh_count
         << ",\"primitiveCount\":" << result.primitive_count
         << ",\"materialCount\":" << result.material_count
         << ",\"nodeCount\":" << result.node_count
         << ",\"sceneCount\":" << result.scene_count
         << ",\"imageCount\":" << result.image_count
         << ",\"animationCount\":" << result.animation_count
         << ",\"externalResourceCount\":" << result.external_resource_count
         << ",\"embeddedResourceCount\":" << result.embedded_resource_count
         << ",\"declaredBufferBytes\":" << result.declared_buffer_bytes
         << ",\"resolvedBufferBytes\":" << result.resolved_buffer_bytes
         << ",\"sparseAccessorCount\":" << result.sparse_accessor_count
         << ",\"geometryVertexCount\":" << result.geometry_vertex_count
         << ",\"geometryTriangleCount\":" << result.geometry_triangle_count
         << ",\"pointPrimitiveCount\":" << result.point_primitive_count
         << ",\"linePrimitiveCount\":" << result.line_primitive_count
         << ",\"degenerateTriangleCount\":" << result.degenerate_triangle_count
         << ",\"surfaceArea\":" << result.surface_area
         << ",\"boundsPresent\":" << (result.bounds_present ? "true" : "false")
         << ",\"boundsMin\":[" << result.bounds_min.x << ',' << result.bounds_min.y << ',' << result.bounds_min.z << ']'
         << ",\"boundsMax\":[" << result.bounds_max.x << ',' << result.bounds_max.y << ',' << result.bounds_max.z << ']'
         << ",\"vertexIndexRecordCount\":" << result.vertex_index_record_count
         << ",\"triangleIndexRecordCount\":" << result.triangle_index_record_count
         << ",\"geometryIndexBytes\":" << result.geometry_index_bytes
         << ",\"geometryIndexComplete\":" << (result.geometry_index_complete ? "true" : "false")
         << ",\"invalidRecordCount\":" << result.invalid_record_count
         << ",\"meshQuantizationUsed\":" << (result.mesh_quantization_used ? "true" : "false")
         << ",\"defaultScenePresent\":" << (result.default_scene_present ? "true" : "false")
         << ",\"scanComplete\":" << (result.scan_complete ? "true" : "false")
         << ",\"structureOk\":" << (result.structure_ok ? "true" : "false")
         << ",\"errors\":[";
  for (std::size_t index = 0; index < result.errors.size(); ++index) {
    if (index != 0) output << ',';
    write_json_string(output, result.errors[index]);
  }
  output << "]}\n";
}

}  // namespace foundry::cad_geometry
