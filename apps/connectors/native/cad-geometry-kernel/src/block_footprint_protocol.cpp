#include "cad_geometry/block_footprint_protocol.hpp"

#include "cad_geometry/block_footprint.hpp"
#include "cad_geometry/protocol.hpp"

#include <array>
#include <cmath>
#include <cstdint>
#include <istream>
#include <ostream>
#include <stdexcept>
#include <vector>

namespace foundry::cad_geometry {
namespace {

namespace wire = foundry::cad_geometry::protocol;

constexpr std::array<char, 8> request_magic{'C', 'A', 'D', 'B', 'F', 'P', '0', '1'};
constexpr std::array<char, 8> response_magic{'C', 'A', 'D', 'B', 'F', 'R', '0', '1'};
constexpr std::uint32_t protocol_version = 1;
constexpr std::uint32_t maximum_footprints = 1'000'000;
constexpr std::uint32_t maximum_contacts = 4096;
constexpr std::uint32_t maximum_index_cells = 1'000'000;

Point2d read_point(std::istream& input) {
  Point2d point{
      wire::read_little_endian<double>(input),
      wire::read_little_endian<double>(input),
  };
  if (!std::isfinite(point.x) || !std::isfinite(point.y)) {
    throw std::runtime_error("native block footprint request contains non-finite point");
  }
  return point;
}

void write_padding(std::ostream& output, int count) {
  for (int index = 0; index < count; ++index) {
    wire::write_little_endian<std::uint8_t>(output, 0);
  }
}

}  // namespace

void run_block_footprint_protocol(std::istream& input, std::ostream& output) {
  std::array<char, 8> magic{};
  input.read(magic.data(), static_cast<std::streamsize>(magic.size()));
  if (magic != request_magic) {
    throw std::runtime_error("invalid native block footprint request magic");
  }
  const auto version = wire::read_little_endian<std::uint32_t>(input);
  const auto segment_count = wire::read_little_endian<std::uint32_t>(input);
  const auto footprint_count = wire::read_little_endian<std::uint32_t>(input);
  const auto pair_budget = wire::read_little_endian<std::uint64_t>(input);
  const auto tolerance = wire::read_little_endian<double>(input);
  const auto cell_size = wire::read_little_endian<double>(input);
  const auto maximum_contacts_per_instance = wire::read_little_endian<std::uint32_t>(input);
  const auto maximum_index_cells_per_instance = wire::read_little_endian<std::uint32_t>(input);
  if (version != protocol_version || segment_count > wire::max_segments ||
      footprint_count > maximum_footprints || pair_budget == 0 ||
      !std::isfinite(tolerance) || tolerance <= 0.0 ||
      !std::isfinite(cell_size) || cell_size <= 0.0 ||
      maximum_contacts_per_instance == 0 || maximum_contacts_per_instance > maximum_contacts ||
      maximum_index_cells_per_instance == 0 ||
      maximum_index_cells_per_instance > maximum_index_cells) {
    throw std::runtime_error("invalid native block footprint request bounds");
  }

  std::vector<RankedSegment> segments;
  segments.reserve(segment_count);
  for (std::uint32_t index = 0; index < segment_count; ++index) {
    RankedSegment ranked;
    ranked.segment.entity = wire::read_little_endian<std::int64_t>(input);
    ranked.segment.component = wire::read_little_endian<std::int64_t>(input);
    ranked.segment.layer = wire::read_little_endian<std::uint32_t>(input);
    ranked.entity_rank = wire::read_little_endian<std::uint32_t>(input);
    ranked.segment.start = read_point(input);
    ranked.segment.end = read_point(input);
    segments.push_back(ranked);
  }

  std::vector<FootprintInstance> footprints;
  footprints.reserve(footprint_count);
  for (std::uint32_t index = 0; index < footprint_count; ++index) {
    FootprintInstance footprint;
    footprint.index = wire::read_little_endian<std::uint32_t>(input);
    footprint.layer = wire::read_little_endian<std::uint32_t>(input);
    footprint.anchor = read_point(input);
    for (auto& corner : footprint.corners) {
      corner = read_point(input);
    }
    footprints.push_back(footprint);
  }
  if (input.peek() != std::char_traits<char>::eof()) {
    throw std::runtime_error("native block footprint request contains trailing bytes");
  }

  const auto result = analyze_block_footprint_contacts(
      segments,
      footprints,
      tolerance,
      cell_size,
      pair_budget,
      maximum_contacts_per_instance,
      maximum_index_cells_per_instance);
  output.write(response_magic.data(), static_cast<std::streamsize>(response_magic.size()));
  wire::write_little_endian(output, protocol_version);
  wire::write_little_endian<std::uint8_t>(output, result.metrics.pair_budget_exhausted ? 1 : 0);
  write_padding(output, 7);
  wire::write_little_endian(output, result.metrics.segment_pairs_evaluated);
  wire::write_little_endian(output, result.metrics.full_scan_instances);
  wire::write_little_endian(output, result.metrics.instances_truncated);
  wire::write_little_endian(output, result.metrics.contact_count);
  wire::write_little_endian(output, result.metrics.same_layer_contact_count);
  wire::write_little_endian(output, result.metrics.cross_layer_contact_count);
  wire::write_little_endian<std::uint64_t>(output, result.contacts.size());
  for (const auto& contact : result.contacts) {
    wire::write_little_endian(output, contact.footprint_index);
    wire::write_little_endian(output, contact.target_entity);
    wire::write_little_endian(output, contact.component);
    wire::write_little_endian(output, contact.distance);
    wire::write_little_endian<std::uint8_t>(output, contact.same_layer ? 1 : 0);
    write_padding(output, 7);
  }
  if (!output) {
    throw std::runtime_error("failed to write native block footprint response");
  }
}

}  // namespace foundry::cad_geometry
