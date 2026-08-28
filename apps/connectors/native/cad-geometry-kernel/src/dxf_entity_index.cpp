#include "cad_geometry/dxf_entity_index.hpp"

#include "cad_geometry/protocol.hpp"

#include <array>
#include <cstdint>
#include <ios>
#include <iostream>
#include <limits>
#include <stdexcept>
#include <string>
#include <string_view>

namespace foundry::cad_geometry {
namespace {

namespace protocol = foundry::cad_geometry::protocol;

constexpr std::array<char, 8> entity_index_magic{
    'C', 'A', 'D', 'D', 'X', 'I', '0', '2'};
constexpr std::uint16_t maximum_index_string_bytes = 4096;
constexpr std::uint64_t maximum_index_records = 5'000'000;

std::uint16_t checked_string_size(std::string_view value) {
  if (value.size() > maximum_index_string_bytes) {
    throw std::runtime_error("native DXF entity index string exceeds 4096 byte limit");
  }
  return static_cast<std::uint16_t>(value.size());
}

void write_string(std::ostream& output, std::string_view value) {
  output.write(value.data(), static_cast<std::streamsize>(value.size()));
  if (!output) {
    throw std::runtime_error("failed to write native DXF entity index string");
  }
}

}  // namespace

DxfEntityIndexWriter::DxfEntityIndexWriter(std::iostream& output) : output_(output) {
  std::array<char, dxf_entity_index_header_bytes> placeholder{};
  output_.write(placeholder.data(), static_cast<std::streamsize>(placeholder.size()));
  if (!output_) {
    throw std::runtime_error("failed to reserve native DXF entity index header");
  }
}

void DxfEntityIndexWriter::write(const DxfEntityRecord& record) {
  if (finished_) {
    throw std::runtime_error("native DXF entity index is already finalized");
  }
  if (record_count_ >= maximum_index_records) {
    throw std::runtime_error("native DXF entity index exceeds 5 million record limit");
  }
  if (record.ordinal != record_count_ || record.tag_count == 0) {
    throw std::runtime_error("native DXF entity index record sequence is invalid");
  }
  const auto type_bytes = checked_string_size(record.type);
  const auto handle_bytes = checked_string_size(record.handle);
  const auto owner_bytes = checked_string_size(record.owner_handle);
  const auto layer_bytes = checked_string_size(record.layer);
  const auto container_bytes = checked_string_size(record.container_name);
  if (record.type.empty() || record.layer.empty()) {
    throw std::runtime_error("native DXF entity index requires type and layer");
  }
  if (record.start_offset >= record.end_offset ||
      (record_count_ != 0 && record.start_offset < last_source_end_offset_)) {
    throw std::runtime_error("native DXF entity index requires ordered non-overlapping source byte ranges");
  }

  record_offsets_.push_back(dxf_entity_index_header_bytes + payload_bytes_);
  protocol::write_little_endian(output_, record.ordinal);
  protocol::write_little_endian(output_, record.start_offset);
  protocol::write_little_endian(output_, record.end_offset);
  protocol::write_little_endian(
      output_, static_cast<std::uint8_t>(record.section));
  protocol::write_little_endian<std::uint8_t>(output_, 0);
  protocol::write_little_endian<std::uint16_t>(output_, 0);
  protocol::write_little_endian(output_, record.tag_count);
  protocol::write_little_endian(output_, type_bytes);
  protocol::write_little_endian(output_, handle_bytes);
  protocol::write_little_endian(output_, owner_bytes);
  protocol::write_little_endian(output_, layer_bytes);
  protocol::write_little_endian(output_, container_bytes);
  protocol::write_little_endian<std::uint16_t>(output_, 0);
  write_string(output_, record.type);
  write_string(output_, record.handle);
  write_string(output_, record.owner_handle);
  write_string(output_, record.layer);
  write_string(output_, record.container_name);

  constexpr std::uint64_t record_prefix_bytes = 44;
  payload_bytes_ += record_prefix_bytes + type_bytes + handle_bytes + owner_bytes +
                    layer_bytes + container_bytes;
  last_source_end_offset_ = record.end_offset;
  ++record_count_;
}

DxfEntityIndexSummary DxfEntityIndexWriter::finish(
    std::uint64_t input_bytes,
    bool structure_ok) {
  if (finished_) {
    throw std::runtime_error("native DXF entity index is already finalized");
  }
  if (!structure_ok) {
    throw std::runtime_error("native DXF entity index cannot finalize invalid DXF structure");
  }
  if (last_source_end_offset_ > input_bytes) {
    throw std::runtime_error("native DXF entity index source byte range exceeds the input");
  }
  finished_ = true;
  const auto directory_offset = dxf_entity_index_header_bytes + payload_bytes_;
  for (const auto offset : record_offsets_) {
    protocol::write_little_endian(output_, offset);
  }
  const auto directory_bytes = static_cast<std::uint64_t>(record_offsets_.size()) * 8U;
  output_.seekp(0, std::ios::beg);
  if (!output_) {
    throw std::runtime_error("failed to seek native DXF entity index header");
  }
  output_.write(entity_index_magic.data(), static_cast<std::streamsize>(entity_index_magic.size()));
  protocol::write_little_endian(output_, dxf_entity_index_version);
  protocol::write_little_endian(output_, dxf_entity_index_header_bytes);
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
    throw std::runtime_error("failed to finalize native DXF entity index");
  }
  return {
      record_count_,
      input_bytes,
      payload_bytes_,
      directory_bytes,
      directory_offset + directory_bytes,
  };
}

}  // namespace foundry::cad_geometry
