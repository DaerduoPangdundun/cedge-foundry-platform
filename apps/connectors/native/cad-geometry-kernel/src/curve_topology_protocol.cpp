#include "cad_geometry/curve_topology_protocol.hpp"

#include "cad_geometry/curve_topology.hpp"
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

constexpr std::array<char, 8> request_magic{'C', 'A', 'D', 'C', 'V', 'P', '0', '1'};
constexpr std::array<char, 8> response_magic{'C', 'A', 'D', 'C', 'V', 'R', '0', '1'};
constexpr std::uint32_t protocol_version = 1;
constexpr std::uint32_t maximum_curves = 5'000'000;
constexpr std::uint64_t maximum_segment_pair_budget = 1'000'000;
constexpr std::uint64_t maximum_curve_pair_budget = 500'000;
constexpr std::uint32_t maximum_curve_samples = 1'000'000;
constexpr std::uint64_t maximum_response_candidates =
    2 * (maximum_segment_pair_budget + maximum_curve_pair_budget);

Point2d read_point(std::istream& input) {
  Point2d point{
      wire::read_little_endian<double>(input),
      wire::read_little_endian<double>(input),
  };
  if (!std::isfinite(point.x) || !std::isfinite(point.y)) {
    throw std::runtime_error("native curve topology request contains a non-finite point");
  }
  return point;
}

void read_zero_padding(std::istream& input, int count) {
  for (int index = 0; index < count; ++index) {
    if (wire::read_little_endian<std::uint8_t>(input) != 0) {
      throw std::runtime_error("native curve topology request padding is invalid");
    }
  }
}

void write_padding(std::ostream& output, int count) {
  for (int index = 0; index < count; ++index) {
    wire::write_little_endian<std::uint8_t>(output, 0);
  }
}

}  // namespace

void run_curve_topology_protocol(std::istream& input, std::ostream& output) {
  std::array<char, 8> magic{};
  input.read(magic.data(), static_cast<std::streamsize>(magic.size()));
  if (magic != request_magic) {
    throw std::runtime_error("invalid native curve topology request magic");
  }
  const auto version = wire::read_little_endian<std::uint32_t>(input);
  const auto segment_count = wire::read_little_endian<std::uint32_t>(input);
  const auto curve_count = wire::read_little_endian<std::uint32_t>(input);
  const auto segment_pair_budget = wire::read_little_endian<std::uint64_t>(input);
  const auto curve_pair_budget = wire::read_little_endian<std::uint64_t>(input);
  const auto tolerance = wire::read_little_endian<double>(input);
  const auto cell_size = wire::read_little_endian<double>(input);
  const auto maximum_samples = wire::read_little_endian<std::uint32_t>(input);
  if (version != protocol_version || segment_count > wire::max_segments ||
      curve_count > maximum_curves || segment_pair_budget == 0 ||
      segment_pair_budget > maximum_segment_pair_budget || curve_pair_budget == 0 ||
      curve_pair_budget > maximum_curve_pair_budget || !std::isfinite(tolerance) ||
      tolerance <= 0.0 || !std::isfinite(cell_size) || cell_size <= 0.0 ||
      maximum_samples < 8 || maximum_samples > maximum_curve_samples) {
    throw std::runtime_error("invalid native curve topology request bounds");
  }

  std::vector<Segment> segments;
  segments.reserve(segment_count);
  for (std::uint32_t index = 0; index < segment_count; ++index) {
    Segment segment;
    segment.entity = wire::read_little_endian<std::int64_t>(input);
    segment.component = wire::read_little_endian<std::int64_t>(input);
    segment.layer = wire::read_little_endian<std::uint32_t>(input);
    segment.start = read_point(input);
    segment.end = read_point(input);
    segments.push_back(segment);
  }

  std::vector<Curve> curves;
  curves.reserve(curve_count);
  for (std::uint32_t index = 0; index < curve_count; ++index) {
    Curve curve;
    curve.entity = wire::read_little_endian<std::int64_t>(input);
    curve.component = wire::read_little_endian<std::int64_t>(input);
    curve.layer = wire::read_little_endian<std::uint32_t>(input);
    curve.curve_index = wire::read_little_endian<std::uint32_t>(input);
    const auto kind = wire::read_little_endian<std::uint8_t>(input);
    const auto source_bulge = wire::read_little_endian<std::uint8_t>(input);
    read_zero_padding(input, 6);
    curve.center = read_point(input);
    curve.radius = wire::read_little_endian<double>(input);
    curve.start_angle = wire::read_little_endian<double>(input);
    curve.end_angle = wire::read_little_endian<double>(input);
    if ((kind != static_cast<std::uint8_t>(CurveKind::circle) &&
         kind != static_cast<std::uint8_t>(CurveKind::arc)) ||
        source_bulge > 1 || !std::isfinite(curve.radius) || curve.radius <= 0.0 ||
        !std::isfinite(curve.start_angle) || !std::isfinite(curve.end_angle)) {
      throw std::runtime_error("native curve topology request contains an invalid curve");
    }
    curve.kind = static_cast<CurveKind>(kind);
    curve.source_bulge = source_bulge == 1;
    curves.push_back(curve);
  }
  if (input.peek() != std::char_traits<char>::eof()) {
    throw std::runtime_error("native curve topology request contains trailing bytes");
  }

  const auto result = analyze_curve_topology(
      segments,
      curves,
      tolerance,
      cell_size,
      segment_pair_budget,
      curve_pair_budget,
      maximum_samples);
  if (result.candidates.size() > maximum_response_candidates) {
    throw std::runtime_error("native curve topology response exceeds the candidate safety limit");
  }
  output.write(response_magic.data(), static_cast<std::streamsize>(response_magic.size()));
  wire::write_little_endian(output, protocol_version);
  wire::write_little_endian<std::uint8_t>(
      output, result.metrics.segment_pair_budget_exhausted ? 1 : 0);
  wire::write_little_endian<std::uint8_t>(
      output, result.metrics.curve_pair_budget_exhausted ? 1 : 0);
  write_padding(output, 6);
  wire::write_little_endian(output, result.metrics.candidate_count);
  wire::write_little_endian(output, result.metrics.straight_curve_candidate_count);
  wire::write_little_endian(output, result.metrics.curve_curve_candidate_count);
  wire::write_little_endian(output, result.metrics.same_layer_candidate_count);
  wire::write_little_endian(output, result.metrics.cross_layer_candidate_count);
  wire::write_little_endian(output, result.metrics.cross_component_candidate_count);
  wire::write_little_endian(output, result.metrics.curve_count);
  wire::write_little_endian(output, result.metrics.bulge_arc_count);
  wire::write_little_endian(output, result.metrics.bulge_path_entity_count);
  wire::write_little_endian(output, result.metrics.sample_truncated_count);
  wire::write_little_endian(output, result.metrics.segment_pairs_evaluated);
  wire::write_little_endian(output, result.metrics.curve_pairs_evaluated);
  for (const auto& candidate : result.candidates) {
    wire::write_little_endian<std::uint8_t>(
        output, static_cast<std::uint8_t>(candidate.kind));
    wire::write_little_endian<std::uint8_t>(output, candidate.same_layer ? 1 : 0);
    wire::write_little_endian<std::uint8_t>(output, candidate.cross_component ? 1 : 0);
    write_padding(output, 5);
    wire::write_little_endian(output, candidate.left_entity);
    wire::write_little_endian(output, candidate.right_entity);
    wire::write_little_endian(output, candidate.first_component);
    wire::write_little_endian(output, candidate.second_component);
    wire::write_little_endian(output, candidate.quantized_x);
    wire::write_little_endian(output, candidate.quantized_y);
  }
  if (!output) {
    throw std::runtime_error("failed to write native curve topology response");
  }
}

}  // namespace foundry::cad_geometry
