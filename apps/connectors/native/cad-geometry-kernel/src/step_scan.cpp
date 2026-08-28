#include "cad_geometry/step_scan.hpp"

#include "cad_geometry/protocol.hpp"

#include <algorithm>
#include <array>
#include <cctype>
#include <charconv>
#include <cstdint>
#include <ios>
#include <iostream>
#include <limits>
#include <set>
#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>

namespace foundry::cad_geometry {
namespace {

namespace protocol = foundry::cad_geometry::protocol;

constexpr std::array<char, 8> step_index_magic{'C', 'A', 'D', 'S', 'T', 'I', '0', '1'};
constexpr std::size_t stream_buffer_bytes = 1024U * 1024U;
constexpr std::size_t maximum_statement_bytes = 16U * 1024U * 1024U;
constexpr std::uint64_t maximum_index_records = 10'000'000;
constexpr std::uint16_t maximum_type_bytes = 4096;

std::string upper(std::string_view value) {
  std::string result(value);
  std::transform(result.begin(), result.end(), result.begin(), [](unsigned char c) {
    return static_cast<char>(std::toupper(c));
  });
  return result;
}

std::string trim(std::string_view value) {
  std::size_t start = 0;
  while (start < value.size() && std::isspace(static_cast<unsigned char>(value[start]))) {
    ++start;
  }
  std::size_t end = value.size();
  while (end > start && std::isspace(static_cast<unsigned char>(value[end - 1]))) {
    --end;
  }
  return std::string(value.substr(start, end - start));
}

std::string strip_comments(std::string_view value) {
  std::string result;
  result.reserve(value.size());
  bool in_string = false;
  bool in_comment = false;
  for (std::size_t index = 0; index < value.size(); ++index) {
    const char current = value[index];
    const char next = index + 1 < value.size() ? value[index + 1] : '\0';
    if (in_comment) {
      if (current == '*' && next == '/') {
        in_comment = false;
        ++index;
      }
      continue;
    }
    if (!in_string && current == '/' && next == '*') {
      in_comment = true;
      ++index;
      continue;
    }
    result.push_back(current);
    if (current == '\'' && in_string && next == '\'') {
      result.push_back(next);
      ++index;
    } else if (current == '\'') {
      in_string = !in_string;
    }
  }
  return trim(result);
}

void add_error(StepScanResult& result, std::string message) {
  ++result.invalid_statement_count;
  if (result.errors.size() < 32) {
    result.errors.push_back(std::move(message));
  }
}

std::vector<std::string> parse_schema_names(std::string_view statement) {
  std::vector<std::string> names;
  bool in_string = false;
  std::string current;
  for (std::size_t index = 0; index < statement.size(); ++index) {
    const char c = statement[index];
    if (!in_string) {
      if (c == '\'') {
        in_string = true;
        current.clear();
      }
      continue;
    }
    if (c == '\'' && index + 1 < statement.size() && statement[index + 1] == '\'') {
      current.push_back('\'');
      ++index;
    } else if (c == '\'') {
      in_string = false;
      if (!current.empty()) {
        names.push_back(upper(current));
      }
    } else {
      current.push_back(c);
    }
  }
  return names;
}

bool valid_entity_type(std::string_view value) {
  if (value.empty() || !std::isalpha(static_cast<unsigned char>(value.front()))) {
    return false;
  }
  return std::all_of(value.begin(), value.end(), [](unsigned char c) {
    return std::isalnum(c) || c == '_';
  });
}

bool parse_entity(
    std::string_view statement,
    std::uint64_t start_offset,
    std::uint64_t end_offset,
    std::uint64_t ordinal,
    StepEntityRecord& record,
    std::string& error) {
  std::size_t cursor = 0;
  if (statement.empty() || statement[cursor] != '#') {
    error = "STEP DATA statement must begin with an instance identifier";
    return false;
  }
  ++cursor;
  const auto id_start = cursor;
  while (cursor < statement.size() && std::isdigit(static_cast<unsigned char>(statement[cursor]))) {
    ++cursor;
  }
  if (cursor == id_start) {
    error = "STEP entity instance identifier is invalid";
    return false;
  }
  std::uint64_t instance_id = 0;
  const auto parsed = std::from_chars(
      statement.data() + id_start, statement.data() + cursor, instance_id);
  if (parsed.ec != std::errc{} || instance_id == 0) {
    error = "STEP entity instance identifier is out of range";
    return false;
  }
  while (cursor < statement.size() && std::isspace(static_cast<unsigned char>(statement[cursor]))) {
    ++cursor;
  }
  if (cursor >= statement.size() || statement[cursor++] != '=') {
    error = "STEP entity is missing assignment operator";
    return false;
  }
  while (cursor < statement.size() && std::isspace(static_cast<unsigned char>(statement[cursor]))) {
    ++cursor;
  }
  const auto type_start = cursor;
  while (cursor < statement.size() &&
         (std::isalnum(static_cast<unsigned char>(statement[cursor])) || statement[cursor] == '_')) {
    ++cursor;
  }
  const auto type = upper(statement.substr(type_start, cursor - type_start));
  if (!valid_entity_type(type)) {
    error = "STEP entity type is invalid or complex instances are unsupported";
    return false;
  }
  while (cursor < statement.size() && std::isspace(static_cast<unsigned char>(statement[cursor]))) {
    ++cursor;
  }
  if (cursor >= statement.size() || statement[cursor] != '(' || statement.back() != ')') {
    error = "STEP entity argument list is invalid";
    return false;
  }
  const auto argument_start = cursor + 1;
  std::uint64_t references = 0;
  std::vector<std::uint64_t> reference_ids;
  std::uint32_t depth = 0;
  std::uint32_t maximum_depth = 0;
  bool in_string = false;
  for (; cursor < statement.size(); ++cursor) {
    const char c = statement[cursor];
    if (in_string) {
      if (c == '\'' && cursor + 1 < statement.size() && statement[cursor + 1] == '\'') {
        ++cursor;
      } else if (c == '\'') {
        in_string = false;
      }
      continue;
    }
    if (c == '\'') {
      in_string = true;
    } else if (c == '(') {
      ++depth;
      maximum_depth = std::max(maximum_depth, depth);
    } else if (c == ')') {
      if (depth == 0) {
        error = "STEP entity argument nesting underflow";
        return false;
      }
      --depth;
      if (depth == 0 && cursor + 1 != statement.size()) {
        error = "STEP entity contains trailing data";
        return false;
      }
    } else if (c == '#') {
      const auto reference_start = cursor + 1;
      auto reference_end = reference_start;
      while (reference_end < statement.size() &&
             std::isdigit(static_cast<unsigned char>(statement[reference_end]))) {
        ++reference_end;
      }
      if (reference_end == reference_start) {
        error = "STEP entity contains an invalid reference";
        return false;
      }
      std::uint64_t reference_id = 0;
      const auto reference_parsed = std::from_chars(
          statement.data() + reference_start, statement.data() + reference_end, reference_id);
      if (reference_parsed.ec != std::errc{} || reference_id == 0) {
        error = "STEP entity contains an out-of-range reference";
        return false;
      }
      ++references;
      reference_ids.push_back(reference_id);
      cursor = reference_end - 1;
    }
  }
  if (in_string || depth != 0 || maximum_depth > std::numeric_limits<std::uint16_t>::max()) {
    error = "STEP entity has an unterminated string or argument list";
    return false;
  }
  const auto argument_bytes = statement.size() - argument_start - 1;
  if (argument_bytes > std::numeric_limits<std::uint32_t>::max() ||
      references > std::numeric_limits<std::uint32_t>::max()) {
    error = "STEP entity metrics exceed index bounds";
    return false;
  }
  record = {
      ordinal,
      start_offset,
      end_offset,
      instance_id,
      static_cast<std::uint32_t>(argument_bytes),
      static_cast<std::uint32_t>(references),
      static_cast<std::uint16_t>(maximum_depth),
      type,
      std::move(reference_ids),
  };
  return true;
}

void write_json_string(std::ostream& output, std::string_view value) {
  output << '"';
  for (const unsigned char c : value) {
    switch (c) {
      case '"': output << "\\\""; break;
      case '\\': output << "\\\\"; break;
      case '\n': output << "\\n"; break;
      case '\r': output << "\\r"; break;
      case '\t': output << "\\t"; break;
      default:
        if (c < 0x20) {
          constexpr char digits[] = "0123456789abcdef";
          output << "\\u00" << digits[c >> 4U] << digits[c & 0x0FU];
        } else {
          output << static_cast<char>(c);
        }
    }
  }
  output << '"';
}

}  // namespace

StepScanResult scan_step_spf(std::istream& input, const StepEntityCallback& callback) {
  StepScanResult result;
  enum class Phase { signature, header, header_body, data, data_body, finished };
  Phase phase = Phase::signature;
  std::set<std::uint64_t> instance_ids;
  std::vector<std::uint64_t> referenced_instance_ids;
  std::string statement;
  statement.reserve(4096);
  std::uint64_t statement_offset = 0;
  bool in_string = false;
  bool quote_pending = false;
  bool in_comment = false;
  bool comment_star = false;

  auto consume_statement = [&](std::uint64_t semicolon_offset) {
    ++result.statement_count;
    const std::string_view statement_body(statement.data(), statement.size() - 1);
    const auto without_comments = strip_comments(statement_body);
    auto canonical = upper(without_comments);
    canonical.erase(std::remove_if(canonical.begin(), canonical.end(), [](unsigned char c) {
      return std::isspace(c);
    }), canonical.end());
    const auto meaningful = statement.find_first_not_of(" \t\r\n");
    const auto source_start = statement_offset +
        (meaningful == std::string::npos ? statement.size() : meaningful);
    const auto source_end = semicolon_offset + 1;

    if (phase == Phase::signature) {
      if (canonical != "ISO-10303-21") {
        add_error(result, "STEP file must begin with ISO-10303-21 signature");
      } else {
        result.signature_present = true;
      }
      phase = Phase::header;
    } else if (phase == Phase::header) {
      if (canonical != "HEADER") {
        add_error(result, "STEP HEADER section is missing or out of order");
      } else {
        ++result.header_section_count;
      }
      phase = Phase::header_body;
    } else if (phase == Phase::header_body) {
      if (canonical == "ENDSEC") {
        ++result.endsec_count;
        phase = Phase::data;
      } else if (canonical.starts_with("FILE_SCHEMA(")) {
        auto names = parse_schema_names(without_comments);
        result.schema_names.insert(result.schema_names.end(), names.begin(), names.end());
      } else if (canonical == "HEADER" || canonical == "DATA" || canonical == "END-ISO-10303-21") {
        add_error(result, "invalid control statement inside STEP HEADER section");
      }
    } else if (phase == Phase::data) {
      if (!(canonical == "DATA" || canonical.starts_with("DATA("))) {
        add_error(result, "STEP DATA section is missing or out of order");
      } else {
        ++result.data_section_count;
      }
      phase = Phase::data_body;
    } else if (phase == Phase::data_body) {
      if (canonical == "ENDSEC") {
        ++result.endsec_count;
        phase = Phase::finished;
      } else {
        StepEntityRecord record;
        std::string error;
        if (!parse_entity(without_comments, source_start, source_end, result.entity_count, record, error)) {
          add_error(result, std::move(error));
        } else if (!instance_ids.insert(record.instance_id).second) {
          add_error(result, "STEP entity instance identifier is duplicated");
        } else {
          ++result.entity_count;
          result.reference_count += record.reference_count;
          result.maximum_nesting_depth = std::max<std::uint64_t>(
              result.maximum_nesting_depth, record.max_nesting_depth);
          ++result.entity_type_counts[record.entity_type];
          referenced_instance_ids.insert(
              referenced_instance_ids.end(), record.reference_ids.begin(), record.reference_ids.end());
          if (callback) {
            callback(record);
          }
        }
      }
    } else if (phase == Phase::finished) {
      if (canonical == "END-ISO-10303-21") {
        if (result.end_signature_present) {
          add_error(result, "STEP end signature is duplicated");
        }
        result.end_signature_present = true;
      } else {
        add_error(result, "unexpected statement after STEP DATA section");
      }
    }
    statement.clear();
    statement_offset = semicolon_offset + 1;
  };

  std::vector<char> buffer(stream_buffer_bytes);
  while (input) {
    input.read(buffer.data(), static_cast<std::streamsize>(buffer.size()));
    const auto read = input.gcount();
    for (std::streamsize index = 0; index < read; ++index) {
      const char c = buffer[static_cast<std::size_t>(index)];
      const auto offset = result.input_bytes++;
      statement.push_back(c);
      if (statement.size() > maximum_statement_bytes) {
        throw std::runtime_error("STEP statement exceeds 16 MiB safety limit");
      }
      if (in_comment) {
        if (comment_star && c == '/') {
          in_comment = false;
          comment_star = false;
        } else {
          comment_star = c == '*';
        }
        continue;
      }
      if (quote_pending) {
        if (c == '\'') {
          quote_pending = false;
          continue;
        }
        in_string = false;
        quote_pending = false;
      }
      if (in_string) {
        if (c == '\'') {
          quote_pending = true;
        }
        continue;
      }
      if (statement.size() >= 2 && statement[statement.size() - 2] == '/' && c == '*') {
        in_comment = true;
        comment_star = false;
      } else if (c == '\'') {
        in_string = true;
      } else if (c == ';') {
        consume_statement(offset);
      }
    }
  }
  if (!input.eof()) {
    throw std::runtime_error("failed while reading STEP input stream");
  }
  if (quote_pending) {
    in_string = false;
    quote_pending = false;
  }
  if (in_string) {
    add_error(result, "STEP file contains an unterminated string");
  }
  if (in_comment) {
    add_error(result, "STEP file contains an unterminated block comment");
  }
  if (!trim(strip_comments(statement)).empty()) {
    add_error(result, "STEP file contains an unterminated statement");
  }
  if (result.header_section_count != 1 || result.data_section_count != 1 ||
      result.endsec_count != 2 || !result.signature_present || !result.end_signature_present ||
      phase != Phase::finished) {
    add_error(result, "STEP physical file section cardinality is invalid");
  }
  if (result.schema_names.empty()) {
    add_error(result, "STEP FILE_SCHEMA declaration is missing");
  }
  for (const auto reference_id : referenced_instance_ids) {
    if (!instance_ids.contains(reference_id)) {
      ++result.unresolved_reference_count;
    }
  }
  if (result.unresolved_reference_count != 0) {
    add_error(result, "STEP DATA section contains unresolved entity references");
  }
  result.scan_complete = true;
  result.structure_ok = result.invalid_statement_count == 0;
  return result;
}

StepEntityIndexWriter::StepEntityIndexWriter(std::iostream& output) : output_(output) {
  std::array<char, step_entity_index_header_bytes> placeholder{};
  output_.write(placeholder.data(), static_cast<std::streamsize>(placeholder.size()));
  if (!output_) {
    throw std::runtime_error("failed to reserve native STEP entity index header");
  }
}

void StepEntityIndexWriter::write(const StepEntityRecord& record) {
  if (finished_ || record_count_ >= maximum_index_records ||
      record.entity_type.empty() || record.entity_type.size() > maximum_type_bytes ||
      record.reference_ids.size() != record.reference_count ||
      record.ordinal != record_count_ || record.instance_id == 0 ||
      record.start_offset >= record.end_offset ||
      (record_count_ != 0 && record.start_offset < last_source_end_offset_)) {
    throw std::runtime_error("native STEP entity index record is invalid");
  }
  const auto type_bytes = static_cast<std::uint16_t>(record.entity_type.size());
  record_offsets_.push_back(step_entity_index_header_bytes + payload_bytes_);
  protocol::write_little_endian(output_, record.ordinal);
  protocol::write_little_endian(output_, record.start_offset);
  protocol::write_little_endian(output_, record.end_offset);
  protocol::write_little_endian(output_, record.instance_id);
  protocol::write_little_endian(output_, record.argument_bytes);
  protocol::write_little_endian(output_, record.reference_count);
  protocol::write_little_endian(output_, record.max_nesting_depth);
  protocol::write_little_endian<std::uint16_t>(output_, 1);
  protocol::write_little_endian(output_, type_bytes);
  protocol::write_little_endian<std::uint16_t>(output_, 0);
  output_.write(record.entity_type.data(), static_cast<std::streamsize>(record.entity_type.size()));
  for (const auto reference_id : record.reference_ids) {
    protocol::write_little_endian(output_, reference_id);
  }
  if (!output_) {
    throw std::runtime_error("failed to write native STEP entity index record");
  }
  payload_bytes_ += 48U + type_bytes + static_cast<std::uint64_t>(record.reference_count) * 8U;
  last_source_end_offset_ = record.end_offset;
  ++record_count_;
}

StepEntityIndexSummary StepEntityIndexWriter::finish(
    std::uint64_t input_bytes,
    bool structure_ok) {
  if (finished_ || !structure_ok || last_source_end_offset_ > input_bytes) {
    throw std::runtime_error("native STEP entity index cannot finalize invalid structure");
  }
  finished_ = true;
  const auto directory_offset = step_entity_index_header_bytes + payload_bytes_;
  for (const auto offset : record_offsets_) {
    protocol::write_little_endian(output_, offset);
  }
  const auto directory_bytes = static_cast<std::uint64_t>(record_offsets_.size()) * 8U;
  output_.seekp(0, std::ios::beg);
  output_.write(step_index_magic.data(), static_cast<std::streamsize>(step_index_magic.size()));
  protocol::write_little_endian(output_, step_entity_index_version);
  protocol::write_little_endian(output_, step_entity_index_header_bytes);
  protocol::write_little_endian(output_, record_count_);
  protocol::write_little_endian(output_, input_bytes);
  protocol::write_little_endian(output_, payload_bytes_);
  protocol::write_little_endian(output_, directory_offset);
  protocol::write_little_endian(output_, directory_bytes);
  protocol::write_little_endian<std::uint32_t>(output_, 3);
  protocol::write_little_endian<std::uint32_t>(output_, 0);
  output_.seekp(0, std::ios::end);
  output_.flush();
  if (!output_) {
    throw std::runtime_error("failed to finalize native STEP entity index");
  }
  return {record_count_, input_bytes, payload_bytes_, directory_bytes,
          directory_offset + directory_bytes};
}

void write_step_scan_json(std::ostream& output, const StepScanResult& result) {
  output << "{\"methodVersion\":\"native-step-spf-structural-scan.v1\""
         << ",\"indexMethodVersion\":\"native-step-spf-entity-index.v1\""
         << ",\"inputBytes\":" << result.input_bytes
         << ",\"statementCount\":" << result.statement_count
         << ",\"headerSectionCount\":" << result.header_section_count
         << ",\"dataSectionCount\":" << result.data_section_count
         << ",\"endsecCount\":" << result.endsec_count
         << ",\"entityCount\":" << result.entity_count
         << ",\"referenceCount\":" << result.reference_count
         << ",\"maximumNestingDepth\":" << result.maximum_nesting_depth
         << ",\"invalidStatementCount\":" << result.invalid_statement_count
         << ",\"unresolvedReferenceCount\":" << result.unresolved_reference_count
         << ",\"signaturePresent\":" << (result.signature_present ? "true" : "false")
         << ",\"endSignaturePresent\":" << (result.end_signature_present ? "true" : "false")
         << ",\"scanComplete\":" << (result.scan_complete ? "true" : "false")
         << ",\"structureOk\":" << (result.structure_ok ? "true" : "false")
         << ",\"entityIndexRecordCount\":" << result.entity_index_record_count
         << ",\"entityIndexBytes\":" << result.entity_index_bytes
         << ",\"entityIndexPayloadBytes\":" << result.entity_index_payload_bytes
         << ",\"entityIndexDirectoryBytes\":" << result.entity_index_directory_bytes
         << ",\"entityIndexComplete\":" << (result.entity_index_complete ? "true" : "false")
         << ",\"schemaNames\":[";
  for (std::size_t index = 0; index < result.schema_names.size(); ++index) {
    if (index != 0) output << ',';
    write_json_string(output, result.schema_names[index]);
  }
  output << "],\"entityTypeCounts\":{";
  bool first = true;
  for (const auto& [type, count] : result.entity_type_counts) {
    if (!first) output << ',';
    first = false;
    write_json_string(output, type);
    output << ':' << count;
  }
  output << "},\"errors\":[";
  for (std::size_t index = 0; index < result.errors.size(); ++index) {
    if (index != 0) output << ',';
    write_json_string(output, result.errors[index]);
  }
  output << "]}\n";
}

}  // namespace foundry::cad_geometry
