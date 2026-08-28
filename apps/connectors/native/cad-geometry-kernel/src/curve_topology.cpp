#include "cad_geometry/curve_topology.hpp"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <limits>
#include <map>
#include <set>
#include <stdexcept>
#include <tuple>
#include <utility>
#include <vector>

namespace foundry::cad_geometry {
namespace {

constexpr double minimum_segment_length = 1e-12;
constexpr std::int64_t maximum_grid_samples = 2048;

using GridCell = std::pair<std::int64_t, std::int64_t>;
using CandidateKey = std::tuple<std::int64_t, std::int64_t, std::int64_t, std::int64_t>;
using SegmentCurvePair = std::tuple<std::uint32_t, std::int64_t, std::uint32_t>;
using CurvePair = std::pair<std::uint32_t, std::uint32_t>;

std::int64_t grid_coordinate(double value, double cell_size) {
  const double coordinate = std::floor(value / cell_size);
  if (!std::isfinite(coordinate) ||
      coordinate <= static_cast<double>(std::numeric_limits<std::int64_t>::min()) + 1.0 ||
      coordinate >= static_cast<double>(std::numeric_limits<std::int64_t>::max()) - 1.0) {
    throw std::runtime_error("native curve topology grid coordinate is out of range");
  }
  return static_cast<std::int64_t>(coordinate);
}

std::int64_t quantize(double value, double quantum) {
  const double rounded = std::nearbyint(value / quantum);
  if (rounded <= static_cast<double>(std::numeric_limits<std::int64_t>::min())) {
    return std::numeric_limits<std::int64_t>::min();
  }
  if (rounded >= static_cast<double>(std::numeric_limits<std::int64_t>::max())) {
    return std::numeric_limits<std::int64_t>::max();
  }
  return static_cast<std::int64_t>(rounded);
}

std::map<GridCell, std::vector<std::uint32_t>> build_segment_grid(
    const std::vector<Segment>& segments,
    double cell_size) {
  std::map<GridCell, std::vector<std::uint32_t>> grid;
  for (std::uint32_t index = 0; index < segments.size(); ++index) {
    const auto& segment = segments[index];
    const double length = std::hypot(
        segment.end.x - segment.start.x,
        segment.end.y - segment.start.y);
    if (length <= minimum_segment_length) {
      continue;
    }
    const double desired_steps = std::ceil(length / std::max(cell_size * 0.5, 1e-9));
    const auto steps = desired_steps >= static_cast<double>(maximum_grid_samples)
                           ? maximum_grid_samples
                           : std::max<std::int64_t>(1, static_cast<std::int64_t>(desired_steps));
    std::set<GridCell> occupied;
    for (std::int64_t step = 0; step <= steps; ++step) {
      const double parameter = static_cast<double>(step) / static_cast<double>(steps);
      const auto cell_x = grid_coordinate(
          segment.start.x + (segment.end.x - segment.start.x) * parameter,
          cell_size);
      const auto cell_y = grid_coordinate(
          segment.start.y + (segment.end.y - segment.start.y) * parameter,
          cell_size);
      for (std::int64_t delta_x = -1; delta_x <= 1; ++delta_x) {
        for (std::int64_t delta_y = -1; delta_y <= 1; ++delta_y) {
          occupied.emplace(cell_x + delta_x, cell_y + delta_y);
        }
      }
    }
    for (const auto& cell : occupied) {
      grid[cell].push_back(index);
    }
  }
  return grid;
}

struct EntityMetadata {
  std::int64_t entity{};
  std::int64_t component{};
  std::uint32_t layer{};
};

void record_candidate(
    CurveTopologyResult& result,
    std::set<CandidateKey>& keys,
    CurveCandidateKind kind,
    const EntityMetadata& left,
    const EntityMetadata& right,
    const Point2d& point,
    double point_quantization) {
  const auto entity_left = std::min(left.entity, right.entity);
  const auto entity_right = std::max(left.entity, right.entity);
  const auto quantized_x = quantize(point.x, point_quantization);
  const auto quantized_y = quantize(point.y, point_quantization);
  if (!keys.emplace(entity_left, entity_right, quantized_x, quantized_y).second) {
    return;
  }
  const bool same_layer = left.layer == right.layer;
  const auto first_component = std::min(left.component, right.component);
  const auto second_component = std::max(left.component, right.component);
  const bool cross_component = first_component != second_component;
  result.candidates.push_back({
      kind,
      same_layer,
      cross_component,
      entity_left,
      entity_right,
      first_component,
      second_component,
      quantized_x,
      quantized_y,
  });
  ++result.metrics.candidate_count;
  result.metrics.straight_curve_candidate_count += kind == CurveCandidateKind::straight_curve;
  result.metrics.curve_curve_candidate_count += kind == CurveCandidateKind::curve_curve;
  result.metrics.same_layer_candidate_count += same_layer;
  result.metrics.cross_layer_candidate_count += !same_layer;
  result.metrics.cross_component_candidate_count += cross_component;
}

}  // namespace

CurveTopologyResult analyze_curve_topology(
    const std::vector<Segment>& segments,
    const std::vector<Curve>& curves,
    double tolerance,
    double cell_size,
    std::uint64_t segment_pair_budget,
    std::uint64_t curve_pair_budget,
    std::uint32_t maximum_samples) {
  CurveTopologyResult result;
  result.metrics.curve_count = curves.size();
  std::set<std::int64_t> bulge_entities;
  const auto segment_grid = build_segment_grid(segments, cell_size);
  std::map<GridCell, std::vector<std::uint32_t>> curve_grid;
  std::vector<std::vector<Point2d>> sampled_curves;
  sampled_curves.reserve(curves.size());
  for (std::uint32_t curve_index = 0; curve_index < curves.size(); ++curve_index) {
    const auto& curve = curves[curve_index];
    const auto samples = sample_curve(curve, cell_size, maximum_samples);
    result.metrics.sample_truncated_count += samples.truncated;
    if (curve.source_bulge) {
      ++result.metrics.bulge_arc_count;
      bulge_entities.insert(curve.entity);
    }
    std::set<GridCell> occupied;
    for (const auto& point : samples.points) {
      const auto cell_x = grid_coordinate(point.x, cell_size);
      const auto cell_y = grid_coordinate(point.y, cell_size);
      for (std::int64_t delta_x = -1; delta_x <= 1; ++delta_x) {
        for (std::int64_t delta_y = -1; delta_y <= 1; ++delta_y) {
          occupied.emplace(cell_x + delta_x, cell_y + delta_y);
        }
      }
    }
    for (const auto& cell : occupied) {
      curve_grid[cell].push_back(curve_index);
    }
    sampled_curves.push_back(samples.points);
  }
  result.metrics.bulge_path_entity_count = bulge_entities.size();

  std::set<CandidateKey> candidate_keys;
  std::set<SegmentCurvePair> segment_pairs_processed;
  const double point_quantization = std::max(tolerance, 1e-9);
  for (std::uint32_t flat_curve_index = 0;
       flat_curve_index < curves.size();
       ++flat_curve_index) {
    const auto& curve = curves[flat_curve_index];
    std::set<std::uint32_t> candidate_segment_indexes;
    for (const auto& point : sampled_curves[flat_curve_index]) {
      const GridCell cell{
          grid_coordinate(point.x, cell_size),
          grid_coordinate(point.y, cell_size),
      };
      const auto found = segment_grid.find(cell);
      if (found != segment_grid.end()) {
        candidate_segment_indexes.insert(found->second.begin(), found->second.end());
      }
    }
    for (const auto segment_index : candidate_segment_indexes) {
      const auto& segment = segments[segment_index];
      if (segment.entity == curve.entity) {
        continue;
      }
      const SegmentCurvePair pair{segment_index, curve.entity, curve.curve_index};
      if (segment_pairs_processed.contains(pair)) {
        continue;
      }
      if (segment_pairs_processed.size() >= segment_pair_budget) {
        result.metrics.segment_pair_budget_exhausted = true;
        break;
      }
      segment_pairs_processed.insert(pair);
      for (const auto& point : segment_curve_intersections(segment, curve, tolerance)) {
        record_candidate(
            result,
            candidate_keys,
            CurveCandidateKind::straight_curve,
            {segment.entity, segment.component, segment.layer},
            {curve.entity, curve.component, curve.layer},
            point,
            point_quantization);
      }
    }
    if (result.metrics.segment_pair_budget_exhausted) {
      break;
    }
  }
  result.metrics.segment_pairs_evaluated = segment_pairs_processed.size();

  std::set<CurvePair> curve_pairs_processed;
  for (const auto& [cell, curve_indexes_for_cell] : curve_grid) {
    static_cast<void>(cell);
    auto unique_indexes = curve_indexes_for_cell;
    std::sort(unique_indexes.begin(), unique_indexes.end());
    unique_indexes.erase(std::unique(unique_indexes.begin(), unique_indexes.end()), unique_indexes.end());
    for (std::size_t left_offset = 0; left_offset < unique_indexes.size(); ++left_offset) {
      const auto left_index = unique_indexes[left_offset];
      const auto& left = curves[left_index];
      for (std::size_t right_offset = left_offset + 1;
           right_offset < unique_indexes.size();
           ++right_offset) {
        const auto right_index = unique_indexes[right_offset];
        const auto& right = curves[right_index];
        if (left.entity == right.entity) {
          continue;
        }
        const CurvePair pair{left_index, right_index};
        if (curve_pairs_processed.contains(pair)) {
          continue;
        }
        if (curve_pairs_processed.size() >= curve_pair_budget) {
          result.metrics.curve_pair_budget_exhausted = true;
          break;
        }
        curve_pairs_processed.insert(pair);
        for (const auto& point : curve_curve_intersections(left, right, tolerance)) {
          record_candidate(
              result,
              candidate_keys,
              CurveCandidateKind::curve_curve,
              {left.entity, left.component, left.layer},
              {right.entity, right.component, right.layer},
              point,
              point_quantization);
        }
      }
      if (result.metrics.curve_pair_budget_exhausted) {
        break;
      }
    }
    if (result.metrics.curve_pair_budget_exhausted) {
      break;
    }
  }
  result.metrics.curve_pairs_evaluated = curve_pairs_processed.size();
  return result;
}

}  // namespace foundry::cad_geometry
