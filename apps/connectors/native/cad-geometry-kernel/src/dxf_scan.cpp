#include "cad_geometry/dxf_scan.hpp"

#include <algorithm>
#include <array>
#include <charconv>
#include <cmath>
#include <cstdint>
#include <iomanip>
#include <istream>
#include <limits>
#include <ostream>
#include <optional>
#include <stdexcept>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

namespace foundry::cad_geometry {
namespace {

constexpr std::size_t io_buffer_bytes = 1U << 20U;
constexpr std::size_t maximum_dxf_line_bytes = 16U << 20U;
constexpr std::size_t maximum_distribution_keys = 4096U;
constexpr std::size_t maximum_distribution_key_bytes = 1024U;
constexpr std::size_t maximum_json_distribution_keys = 256U;
constexpr std::array<unsigned char, 22> binary_dxf_signature{
    'A', 'u', 't', 'o', 'C', 'A', 'D', ' ', 'B', 'i', 'n', 'a', 'r', 'y', ' ',
    'D', 'X', 'F', '\r', '\n', 0x1AU, 0x00U};

struct HeaderVector {
  std::optional<double> x;
  std::optional<double> y;
  std::optional<double> z;

  [[nodiscard]] bool any() const noexcept {
    return x.has_value() || y.has_value() || z.has_value();
  }
};

enum class ProxyDataPhase { none, graphics, entity_data };

struct ProxyEvidence {
  std::optional<std::uint64_t> base_class_id;
  std::optional<std::uint64_t> application_class_id;
  std::optional<std::uint64_t> graphics_declared_bytes;
  std::optional<std::uint64_t> entity_data_declared_bytes;
  std::optional<std::int64_t> original_dwg_format;
  std::optional<std::int64_t> original_data_format;
  std::uint64_t graphics_chunk_bytes{};
  std::uint64_t entity_data_chunk_bytes{};
  std::uint64_t object_id_count{};
  ProxyDataPhase phase{ProxyDataPhase::none};
  bool in_proxy_subclass{};
  bool binary_chunks_valid{true};
};

std::optional<std::int64_t> parse_integer(std::string_view value) {
  std::int64_t parsed{};
  const auto result = std::from_chars(value.data(), value.data() + value.size(), parsed);
  if (value.empty() || result.ec != std::errc{} || result.ptr != value.data() + value.size()) {
    return std::nullopt;
  }
  return parsed;
}

std::optional<double> parse_double(std::string_view value) {
  double parsed{};
  const auto result = std::from_chars(
      value.data(), value.data() + value.size(), parsed, std::chars_format::general);
  if (value.empty() || result.ec != std::errc{} ||
      result.ptr != value.data() + value.size() || !std::isfinite(parsed)) {
    return std::nullopt;
  }
  return parsed;
}

std::optional<std::uint64_t> parse_unsigned(std::string_view value) {
  std::uint64_t parsed{};
  const auto result = std::from_chars(value.data(), value.data() + value.size(), parsed);
  if (value.empty() || result.ec != std::errc{} || result.ptr != value.data() + value.size()) {
    return std::nullopt;
  }
  return parsed;
}

std::optional<std::uint64_t> hexadecimal_byte_count(std::string_view value) {
  if (value.size() % 2U != 0U) {
    return std::nullopt;
  }
  for (const char character : value) {
    const auto hexadecimal = (character >= '0' && character <= '9') ||
                             (character >= 'a' && character <= 'f') ||
                             (character >= 'A' && character <= 'F');
    if (!hexadecimal) {
      return std::nullopt;
    }
  }
  return static_cast<std::uint64_t>(value.size() / 2U);
}

class Utf8Validator {
 public:
  void consume(unsigned char value) {
    if (!valid_) {
      return;
    }
    if (remaining_ != 0) {
      if (value < continuation_minimum_ || value > continuation_maximum_) {
        valid_ = false;
        return;
      }
      --remaining_;
      continuation_minimum_ = 0x80U;
      continuation_maximum_ = 0xBFU;
      return;
    }
    if (value <= 0x7FU) {
      return;
    }
    has_non_ascii_ = true;
    if (value >= 0xC2U && value <= 0xDFU) {
      start_sequence(1, 0x80U, 0xBFU);
    } else if (value == 0xE0U) {
      start_sequence(2, 0xA0U, 0xBFU);
    } else if ((value >= 0xE1U && value <= 0xECU) ||
               (value >= 0xEEU && value <= 0xEFU)) {
      start_sequence(2, 0x80U, 0xBFU);
    } else if (value == 0xEDU) {
      start_sequence(2, 0x80U, 0x9FU);
    } else if (value == 0xF0U) {
      start_sequence(3, 0x90U, 0xBFU);
    } else if (value >= 0xF1U && value <= 0xF3U) {
      start_sequence(3, 0x80U, 0xBFU);
    } else if (value == 0xF4U) {
      start_sequence(3, 0x80U, 0x8FU);
    } else {
      valid_ = false;
    }
  }

  [[nodiscard]] bool valid() const noexcept { return valid_ && remaining_ == 0; }
  [[nodiscard]] bool has_non_ascii() const noexcept { return has_non_ascii_; }

 private:
  void start_sequence(int remaining, unsigned char minimum, unsigned char maximum) {
    remaining_ = remaining;
    continuation_minimum_ = minimum;
    continuation_maximum_ = maximum;
  }

  bool valid_{true};
  bool has_non_ascii_{false};
  int remaining_{};
  unsigned char continuation_minimum_{0x80U};
  unsigned char continuation_maximum_{0xBFU};
};

std::string_view trim_ascii(std::string_view value) {
  while (!value.empty() && (value.front() == ' ' || value.front() == '\t' || value.front() == '\r')) {
    value.remove_prefix(1);
  }
  while (!value.empty() && (value.back() == ' ' || value.back() == '\t' || value.back() == '\r')) {
    value.remove_suffix(1);
  }
  return value;
}

bool is_entity_section(std::string_view section) {
  return section == "ENTITIES" || section == "BLOCKS";
}

bool is_non_entity_record(std::string_view value) {
  return value == "SECTION" || value == "ENDSEC" || value == "EOF" ||
         value == "BLOCK" || value == "ENDBLK";
}

void increment_distribution(
    std::map<std::string, std::uint64_t>& distribution,
    std::string_view key,
    bool& truncated) {
  if (key.empty()) {
    return;
  }
  if (key.size() > maximum_distribution_key_bytes) {
    truncated = true;
    return;
  }
  const auto existing = distribution.find(std::string(key));
  if (existing != distribution.end()) {
    ++existing->second;
  } else if (distribution.size() < maximum_distribution_keys) {
    distribution.emplace(key, 1U);
  } else {
    truncated = true;
  }
}

class DxfTagScanner {
 public:
  explicit DxfTagScanner(const DxfEntityConsumer& entity_consumer)
      : entity_consumer_(entity_consumer) {}

  void consume_line(
      std::string_view raw_line,
      std::uint64_t line_start_offset) {
    ++result_.line_count;
    result_.maximum_line_bytes = std::max<std::uint64_t>(
        result_.maximum_line_bytes, static_cast<std::uint64_t>(raw_line.size()));
    const auto line = trim_ascii(raw_line);
    if (expecting_group_code_) {
      parse_group_code(line, line_start_offset);
    } else {
      parse_value(line);
    }
  }

  DxfScanResult finish(const Utf8Validator& utf8, std::uint64_t input_bytes) {
    finish_entity(input_bytes);
    finish_proxy_evidence();
    finish_header_vector(ext_min_, result_.ext_min);
    finish_header_vector(ext_max_, result_.ext_max);
    result_.even_line_count = expecting_group_code_;
    result_.group_codes_valid = result_.invalid_group_code_line == 0;
    result_.section_nesting_valid = section_depth_ == 0 && !section_underflow_ &&
                                    !section_nested_ && !awaiting_section_name_ &&
                                    result_.invalid_section_name_count == 0 &&
                                    result_.section_count == result_.end_section_count &&
                                    result_.entities_section_count == 1;
    result_.header_values_valid = result_.invalid_header_value_count == 0;
    result_.utf8_valid = utf8.valid();
    result_.has_non_ascii = utf8.has_non_ascii();
    result_.distribution_truncated = result_.distribution_truncated ||
                                     result_.entity_type_counts.size() > maximum_json_distribution_keys ||
                                     result_.layer_counts.size() > maximum_json_distribution_keys ||
                                     result_.proxy_class_id_counts.size() > maximum_json_distribution_keys;
    result_.structure_ok = result_.even_line_count && result_.group_codes_valid &&
                           result_.section_nesting_valid && result_.header_values_valid &&
                           result_.invalid_proxy_evidence_count == 0 &&
                           result_.section_count > 0 &&
                           result_.eof_count == 1 && result_.tags_after_eof == 0;
    return result_;
  }

 private:
  void parse_group_code(std::string_view line, std::uint64_t line_start_offset) {
    current_group_code_line_start_ = line_start_offset;
    int parsed = 0;
    const auto parsed_result = std::from_chars(line.data(), line.data() + line.size(), parsed);
    if (line.empty() || parsed_result.ec != std::errc{} ||
        parsed_result.ptr != line.data() + line.size() || parsed < -5 || parsed > 1071) {
      ++result_.invalid_group_code_line;
      current_group_code_ = 0;
    } else {
      current_group_code_ = parsed;
    }
    expecting_group_code_ = false;
  }

  void parse_value(std::string_view value) {
    ++result_.tag_count;
    result_.maximum_value_bytes = std::max<std::uint64_t>(
        result_.maximum_value_bytes, static_cast<std::uint64_t>(value.size()));
    if (saw_eof_) {
      ++result_.tags_after_eof;
    }

    if (current_group_code_ == 0) {
      finish_entity(current_group_code_line_start_);
      finish_proxy_evidence();
    }

    if (awaiting_section_name_) {
      if (current_group_code_ == 2 && !value.empty()) {
        current_section_.assign(value);
        if (value == "HEADER") {
          ++result_.header_section_count;
        } else if (value == "ENTITIES") {
          ++result_.entities_section_count;
        }
        awaiting_section_name_ = false;
      } else {
        ++result_.invalid_section_name_count;
        awaiting_section_name_ = false;
      }
    }
    consume_header_value(value);

    if (current_group_code_ == 0) {
      consume_zero_code(value);
    } else if (active_entity_) {
      if (current_entity_.has_value()) {
        ++current_entity_->tag_count;
      }
      if (current_group_code_ == 5) {
        ++result_.handle_count;
        if (current_entity_.has_value() && current_entity_->handle.empty()) {
          current_entity_->handle.assign(value);
        }
      } else if (current_group_code_ == 330) {
        if (current_entity_.has_value() && current_entity_->owner_handle.empty()) {
          current_entity_->owner_handle.assign(value);
        }
      } else if (current_group_code_ == 8) {
        ++result_.layer_reference_count;
        increment_distribution(result_.layer_counts, value, result_.distribution_truncated);
        if (current_entity_.has_value()) {
          current_entity_->layer.assign(value.empty() ? "0" : value);
        }
      }
      consume_proxy_value(value);
    } else if (reading_block_header_ && current_group_code_ == 2 &&
               current_block_name_.empty()) {
      current_block_name_.assign(value);
    }
    expecting_group_code_ = true;
  }

  void consume_zero_code(std::string_view value) {
    ++result_.zero_code_tag_count;
    active_entity_ = false;
    if (value == "SECTION") {
      ++result_.section_count;
      if (section_depth_ != 0) {
        section_nested_ = true;
      }
      ++section_depth_;
      current_section_.clear();
      active_header_variable_.clear();
      current_block_name_.clear();
      reading_block_header_ = false;
      awaiting_section_name_ = true;
      return;
    }
    if (value == "ENDSEC") {
      ++result_.end_section_count;
      if (section_depth_ == 0) {
        section_underflow_ = true;
      } else {
        --section_depth_;
      }
      current_section_.clear();
      active_header_variable_.clear();
      current_block_name_.clear();
      reading_block_header_ = false;
      awaiting_section_name_ = false;
      return;
    }
    if (value == "EOF") {
      ++result_.eof_count;
      saw_eof_ = true;
      return;
    }
    if (value == "BLOCK" && current_section_ == "BLOCKS") {
      current_block_name_.clear();
      reading_block_header_ = true;
      return;
    }
    if (value == "ENDBLK" && current_section_ == "BLOCKS") {
      current_block_name_.clear();
      reading_block_header_ = false;
      return;
    }
    if (!is_entity_section(current_section_) || is_non_entity_record(value)) {
      return;
    }
    active_entity_ = true;
    ++result_.entity_record_count;
    if (current_section_ == "ENTITIES") {
      ++result_.entities_section_record_count;
    } else {
      ++result_.blocks_section_record_count;
    }
    increment_distribution(result_.entity_type_counts, value, result_.distribution_truncated);
    if (value == "ACAD_PROXY_ENTITY") {
      proxy_evidence_.emplace();
    }
    if (entity_consumer_) {
      DxfEntityRecord record;
      record.ordinal = next_entity_ordinal_;
      record.start_offset = current_group_code_line_start_;
      record.section = current_section_ == "ENTITIES"
                           ? DxfEntitySection::entities
                           : DxfEntitySection::blocks;
      record.tag_count = 1;
      record.type.assign(value);
      record.container_name = current_block_name_;
      current_entity_ = std::move(record);
    }
  }

  void finish_entity(std::uint64_t end_offset) {
    if (!current_entity_.has_value()) {
      return;
    }
    current_entity_->end_offset = end_offset;
    if (current_entity_->start_offset >= current_entity_->end_offset) {
      throw std::runtime_error("native DXF entity byte range is invalid");
    }
    entity_consumer_(*current_entity_);
    ++next_entity_ordinal_;
    current_entity_.reset();
  }

  void consume_proxy_value(std::string_view value) {
    if (!proxy_evidence_.has_value()) {
      return;
    }
    auto& proxy = *proxy_evidence_;
    if (current_group_code_ == 100) {
      proxy.in_proxy_subclass = value == "AcDbProxyEntity";
      return;
    }
    if (!proxy.in_proxy_subclass) {
      return;
    }
    if (current_group_code_ == 90) {
      proxy.base_class_id = parse_unsigned(value);
    } else if (current_group_code_ == 91) {
      proxy.application_class_id = parse_unsigned(value);
    } else if (current_group_code_ == 92 || current_group_code_ == 160) {
      proxy.graphics_declared_bytes = parse_unsigned(value);
      proxy.phase = ProxyDataPhase::graphics;
    } else if (current_group_code_ == 93 || current_group_code_ == 96 ||
               current_group_code_ == 161 || current_group_code_ == 162) {
      proxy.entity_data_declared_bytes = parse_unsigned(value);
      proxy.phase = ProxyDataPhase::entity_data;
    } else if (current_group_code_ == 310 || current_group_code_ == 311) {
      const auto bytes = hexadecimal_byte_count(value);
      if (!bytes.has_value()) {
        proxy.binary_chunks_valid = false;
      } else if (current_group_code_ == 311 || proxy.phase == ProxyDataPhase::entity_data) {
        proxy.entity_data_chunk_bytes += *bytes;
      } else {
        proxy.graphics_chunk_bytes += *bytes;
      }
    } else if (current_group_code_ == 330 || current_group_code_ == 340 ||
               current_group_code_ == 350 || current_group_code_ == 360) {
      ++proxy.object_id_count;
    } else if (current_group_code_ == 94) {
      proxy.phase = ProxyDataPhase::none;
    } else if (current_group_code_ == 95) {
      proxy.original_dwg_format = parse_integer(value);
    } else if (current_group_code_ == 70) {
      proxy.original_data_format = parse_integer(value);
    }
  }

  void finish_proxy_evidence() {
    if (!proxy_evidence_.has_value()) {
      return;
    }
    const auto& proxy = *proxy_evidence_;
    ++result_.proxy_entity_count;
    result_.proxy_graphics_declared_bytes += proxy.graphics_declared_bytes.value_or(0U);
    result_.proxy_graphics_chunk_bytes += proxy.graphics_chunk_bytes;
    result_.proxy_entity_data_declared_bytes +=
        proxy.entity_data_declared_bytes.value_or(0U);
    result_.proxy_entity_data_chunk_bytes += proxy.entity_data_chunk_bytes;
    result_.proxy_object_id_count += proxy.object_id_count;
    if (proxy.application_class_id.has_value()) {
      increment_distribution(
          result_.proxy_class_id_counts,
          std::to_string(*proxy.application_class_id),
          result_.distribution_truncated);
    }
    const auto graphics_valid = !proxy.graphics_declared_bytes.has_value() ||
                                *proxy.graphics_declared_bytes == proxy.graphics_chunk_bytes;
    const auto entity_data_valid = !proxy.entity_data_declared_bytes.has_value() ||
                                   *proxy.entity_data_declared_bytes ==
                                       proxy.entity_data_chunk_bytes;
    const auto format_valid = !proxy.original_data_format.has_value() ||
                              *proxy.original_data_format == 0 ||
                              *proxy.original_data_format == 1;
    if (proxy.base_class_id != 498U || !proxy.application_class_id.has_value() ||
        *proxy.application_class_id < 500U || !proxy.binary_chunks_valid ||
        !graphics_valid || !entity_data_valid || !format_valid) {
      ++result_.invalid_proxy_evidence_count;
    }
    proxy_evidence_.reset();
  }

  void consume_header_value(std::string_view value) {
    if (current_section_ != "HEADER") {
      active_header_variable_.clear();
      return;
    }
    if (current_group_code_ == 9) {
      active_header_variable_.assign(value);
      return;
    }
    if (active_header_variable_ == "$ACADVER" && current_group_code_ == 1) {
      result_.acad_version.assign(value);
      active_header_variable_.clear();
      return;
    }
    if (active_header_variable_ == "$INSUNITS" && current_group_code_ == 70) {
      const auto parsed = parse_integer(value);
      if (!parsed.has_value() || *parsed < 0 || *parsed > 24) {
        ++result_.invalid_header_value_count;
      } else {
        result_.ins_units = *parsed;
      }
      active_header_variable_.clear();
      return;
    }
    if (active_header_variable_ == "$MEASUREMENT" && current_group_code_ == 70) {
      const auto parsed = parse_integer(value);
      if (!parsed.has_value() || (*parsed != 0 && *parsed != 1)) {
        ++result_.invalid_header_value_count;
      } else {
        result_.measurement = *parsed;
      }
      active_header_variable_.clear();
      return;
    }
    HeaderVector* target = nullptr;
    if (active_header_variable_ == "$EXTMIN") {
      target = &ext_min_;
    } else if (active_header_variable_ == "$EXTMAX") {
      target = &ext_max_;
    }
    if (target == nullptr || (current_group_code_ != 10 && current_group_code_ != 20 &&
                              current_group_code_ != 30)) {
      return;
    }
    const auto parsed = parse_double(value);
    if (!parsed.has_value()) {
      ++result_.invalid_header_value_count;
      return;
    }
    if (current_group_code_ == 10) {
      target->x = *parsed;
    } else if (current_group_code_ == 20) {
      target->y = *parsed;
    } else {
      target->z = *parsed;
    }
  }

  void finish_header_vector(
      const HeaderVector& source,
      std::optional<std::array<double, 3>>& destination) {
    if (!source.any()) {
      return;
    }
    if (!source.x.has_value() || !source.y.has_value()) {
      ++result_.invalid_header_value_count;
      return;
    }
    destination = std::array<double, 3>{*source.x, *source.y, source.z.value_or(0.0)};
  }

  DxfScanResult result_{};
  DxfEntityConsumer entity_consumer_;
  std::optional<DxfEntityRecord> current_entity_;
  std::optional<ProxyEvidence> proxy_evidence_;
  std::string current_section_;
  std::string current_block_name_;
  std::string active_header_variable_;
  HeaderVector ext_min_;
  HeaderVector ext_max_;
  int current_group_code_{};
  std::uint64_t current_group_code_line_start_{};
  std::uint64_t section_depth_{};
  std::uint64_t next_entity_ordinal_{};
  bool expecting_group_code_{true};
  bool section_underflow_{false};
  bool section_nested_{false};
  bool awaiting_section_name_{false};
  bool active_entity_{false};
  bool reading_block_header_{false};
  bool saw_eof_{false};
};

void write_json_bool(std::ostream& output, bool value) {
  output << (value ? "true" : "false");
}

void write_optional_integer(
    std::ostream& output,
    const std::optional<std::int64_t>& value) {
  if (value.has_value()) {
    output << *value;
  } else {
    output << "null";
  }
}

void write_optional_vector(
    std::ostream& output,
    const std::optional<std::array<double, 3>>& value) {
  if (!value.has_value()) {
    output << "null";
    return;
  }
  output << std::setprecision(std::numeric_limits<double>::max_digits10);
  output << '[' << (*value)[0] << ',' << (*value)[1] << ',' << (*value)[2] << ']';
}

void write_json_string(std::ostream& output, std::string_view value, bool allow_utf8 = false) {
  output << '"';
  for (const auto character : value) {
    const auto byte = static_cast<unsigned char>(character);
    switch (character) {
      case '"': output << "\\\""; break;
      case '\\': output << "\\\\"; break;
      case '\b': output << "\\b"; break;
      case '\f': output << "\\f"; break;
      case '\n': output << "\\n"; break;
      case '\r': output << "\\r"; break;
      case '\t': output << "\\t"; break;
      default:
        if (byte < 0x20U || (byte >= 0x80U && !allow_utf8)) {
          constexpr char hexadecimal[] = "0123456789abcdef";
          output << "\\u00" << hexadecimal[(byte >> 4U) & 0x0FU]
                 << hexadecimal[byte & 0x0FU];
        } else {
          output.put(character);
        }
    }
  }
  output << '"';
}

void write_distribution(
    std::ostream& output,
    const std::map<std::string, std::uint64_t>& distribution,
    bool allow_utf8) {
  std::vector<std::pair<std::string_view, std::uint64_t>> ordered;
  ordered.reserve(distribution.size());
  for (const auto& [key, count] : distribution) {
    ordered.emplace_back(key, count);
  }
  std::sort(ordered.begin(), ordered.end(), [](const auto& left, const auto& right) {
    return left.second != right.second ? left.second > right.second : left.first < right.first;
  });
  if (ordered.size() > maximum_json_distribution_keys) {
    ordered.resize(maximum_json_distribution_keys);
  }
  output << '{';
  bool first = true;
  for (const auto& [key, count] : ordered) {
    if (!first) {
      output << ',';
    }
    first = false;
    write_json_string(output, key, allow_utf8);
    output << ':' << count;
  }
  output << '}';
}

}  // namespace

DxfScanResult scan_ascii_dxf(
    std::istream& input,
    const DxfEntityConsumer& entity_consumer) {
  // Keep the 1 MiB transfer buffer off the Windows worker-thread stack.
  std::vector<char> buffer(io_buffer_bytes);
  std::string line;
  line.reserve(256);
  Utf8Validator utf8;
  DxfTagScanner scanner(entity_consumer);
  std::uint64_t input_bytes = 0;
  std::uint64_t line_start_offset = 0;
  bool first_chunk = true;
  bool binary_dxf = false;
  while (input) {
    input.read(buffer.data(), static_cast<std::streamsize>(buffer.size()));
    const auto bytes_read = input.gcount();
    if (bytes_read < 0) {
      throw std::runtime_error("failed to read native DXF scan input");
    }
    input_bytes += static_cast<std::uint64_t>(bytes_read);
    if (first_chunk) {
      first_chunk = false;
      if (static_cast<std::size_t>(bytes_read) >= binary_dxf_signature.size()) {
        binary_dxf = std::equal(
            binary_dxf_signature.begin(), binary_dxf_signature.end(), buffer.begin(),
            [](unsigned char expected, char actual) {
              return expected == static_cast<unsigned char>(actual);
            });
      }
    }
    if (binary_dxf) {
      continue;
    }
    for (std::streamsize index = 0; index < bytes_read; ++index) {
      const auto absolute_offset = input_bytes - static_cast<std::uint64_t>(bytes_read) +
                                   static_cast<std::uint64_t>(index);
      const auto value = static_cast<unsigned char>(buffer[static_cast<std::size_t>(index)]);
      utf8.consume(value);
      if (value == static_cast<unsigned char>('\n')) {
        scanner.consume_line(line, line_start_offset);
        line.clear();
        line_start_offset = absolute_offset + 1U;
      } else {
        if (line.size() >= maximum_dxf_line_bytes) {
          throw std::runtime_error("native DXF scan line exceeds 16 MiB safety limit");
        }
        line.push_back(static_cast<char>(value));
      }
    }
  }
  if (!input.eof()) {
    throw std::runtime_error("failed to read native DXF scan input");
  }
  if (binary_dxf) {
    DxfScanResult result;
    result.format = "binary_dxf";
    result.binary_dxf = true;
    result.input_bytes = input_bytes;
    return result;
  }
  if (!line.empty()) {
    scanner.consume_line(line, line_start_offset);
  }
  auto result = scanner.finish(utf8, input_bytes);
  result.input_bytes = input_bytes;
  return result;
}

void write_dxf_scan_json(std::ostream& output, const DxfScanResult& result) {
  output << "{\"methodVersion\":\"native-ascii-dxf-structural-scan.v3\",\"format\":";
  write_json_string(output, result.format);
  output << ",\"acadVersion\":";
  write_json_string(output, result.acad_version);
  output << ",\"insUnits\":";
  write_optional_integer(output, result.ins_units);
  output << ",\"measurement\":";
  write_optional_integer(output, result.measurement);
  output << ",\"extMin\":";
  write_optional_vector(output, result.ext_min);
  output << ",\"extMax\":";
  write_optional_vector(output, result.ext_max);
  output << ",\"inputBytes\":" << result.input_bytes
         << ",\"lineCount\":" << result.line_count
         << ",\"tagCount\":" << result.tag_count
         << ",\"zeroCodeTagCount\":" << result.zero_code_tag_count
         << ",\"entityRecordCount\":" << result.entity_record_count
         << ",\"entitiesSectionRecordCount\":" << result.entities_section_record_count
         << ",\"blocksSectionRecordCount\":" << result.blocks_section_record_count
         << ",\"handleCount\":" << result.handle_count
         << ",\"layerReferenceCount\":" << result.layer_reference_count
         << ",\"sectionCount\":" << result.section_count
         << ",\"headerSectionCount\":" << result.header_section_count
         << ",\"entitiesSectionCount\":" << result.entities_section_count
         << ",\"endSectionCount\":" << result.end_section_count
         << ",\"eofCount\":" << result.eof_count
         << ",\"tagsAfterEof\":" << result.tags_after_eof
         << ",\"invalidGroupCodeLine\":" << result.invalid_group_code_line
         << ",\"invalidSectionNameCount\":" << result.invalid_section_name_count
         << ",\"invalidHeaderValueCount\":" << result.invalid_header_value_count
         << ",\"maximumLineBytes\":" << result.maximum_line_bytes
         << ",\"maximumValueBytes\":" << result.maximum_value_bytes
         << ",\"proxyEntityCount\":" << result.proxy_entity_count
         << ",\"proxyGraphicsDeclaredBytes\":" << result.proxy_graphics_declared_bytes
         << ",\"proxyGraphicsChunkBytes\":" << result.proxy_graphics_chunk_bytes
         << ",\"proxyEntityDataDeclaredBytes\":"
         << result.proxy_entity_data_declared_bytes
         << ",\"proxyEntityDataChunkBytes\":" << result.proxy_entity_data_chunk_bytes
         << ",\"proxyObjectIdCount\":" << result.proxy_object_id_count
         << ",\"invalidProxyEvidenceCount\":" << result.invalid_proxy_evidence_count
         << ",\"entityIndexMethodVersion\":";
  write_json_string(
      output,
      result.entity_index_complete ? "native-dxf-entity-index.v2" : "");
  output << ",\"entityIndexRecordCount\":" << result.entity_index_record_count
         << ",\"entityIndexBytes\":" << result.entity_index_bytes
         << ",\"entityIndexPayloadBytes\":" << result.entity_index_payload_bytes
         << ",\"entityIndexDirectoryBytes\":" << result.entity_index_directory_bytes
         << ",\"uniqueEntityTypeCount\":" << result.entity_type_counts.size()
         << ",\"uniqueLayerCount\":" << result.layer_counts.size()
         << ",\"entityTypeCounts\":";
  write_distribution(output, result.entity_type_counts, result.utf8_valid);
  output << ",\"layerCounts\":";
  write_distribution(output, result.layer_counts, result.utf8_valid);
  output << ",\"proxyClassIdCounts\":";
  write_distribution(output, result.proxy_class_id_counts, false);
  output << ",\"evenLineCount\":";
  write_json_bool(output, result.even_line_count);
  output << ",\"groupCodesValid\":";
  write_json_bool(output, result.group_codes_valid);
  output << ",\"sectionNestingValid\":";
  write_json_bool(output, result.section_nesting_valid);
  output << ",\"headerValuesValid\":";
  write_json_bool(output, result.header_values_valid);
  output << ",\"utf8Valid\":";
  write_json_bool(output, result.utf8_valid);
  output << ",\"hasNonAscii\":";
  write_json_bool(output, result.has_non_ascii);
  output << ",\"distributionTruncated\":";
  write_json_bool(output, result.distribution_truncated);
  output << ",\"binaryDxf\":";
  write_json_bool(output, result.binary_dxf);
  output << ",\"entityIndexComplete\":";
  write_json_bool(output, result.entity_index_complete);
  output << ",\"structureOk\":";
  write_json_bool(output, result.structure_ok);
  output << "}\n";
  if (!output) {
    throw std::runtime_error("failed to write native DXF scan response");
  }
}

}  // namespace foundry::cad_geometry
