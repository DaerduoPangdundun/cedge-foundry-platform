#include "cad_geometry/segment_topology.hpp"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <limits>
#include <map>
#include <set>
#include <tuple>
#include <unordered_set>
#include <utility>
#include <vector>

namespace foundry::cad_geometry {
namespace {

constexpr double minimum_segment_length = 1e-12;
constexpr std::int64_t max_grid_samples = 2048;

struct SegmentPair {
  std::uint32_t left{};
  std::uint32_t right{};
  bool operator==(const SegmentPair&) const = default;
};

struct SegmentPairHash {
  std::size_t operator()(const SegmentPair& value) const noexcept {
    const auto combined = (static_cast<std::uint64_t>(value.left) << 32U) | value.right;
    return std::hash<std::uint64_t>{}(combined);
  }
};

using IntersectionKey = std::tuple<std::int64_t, std::int64_t, std::int64_t, std::int64_t>;
using OverlapKey = std::tuple<
    std::int64_t,
    std::int64_t,
    std::int64_t,
    std::int64_t,
    std::int64_t,
    std::int64_t>;

double length(const Point2d& start, const Point2d& end) {
  return std::hypot(end.x - start.x, end.y - start.y);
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

bool proper_intersection(
    const Segment& left,
    const Segment& right,
    double tolerance,
    Point2d& intersection) {
  const double left_x = left.end.x - left.start.x;
  const double left_y = left.end.y - left.start.y;
  const double right_x = right.end.x - right.start.x;
  const double right_y = right.end.y - right.start.y;
  const double left_length = std::hypot(left_x, left_y);
  const double right_length = std::hypot(right_x, right_y);
  if (left_length <= minimum_segment_length || right_length <= minimum_segment_length) {
    return false;
  }
  const double denominator = left_x * right_y - left_y * right_x;
  if (std::abs(denominator) <= std::max(left_length * right_length, 1.0) * 1e-12) {
    return false;
  }
  const double offset_x = right.start.x - left.start.x;
  const double offset_y = right.start.y - left.start.y;
  const double left_parameter = (offset_x * right_y - offset_y * right_x) / denominator;
  const double right_parameter = (offset_x * left_y - offset_y * left_x) / denominator;
  const double left_margin = std::min(0.25, tolerance / left_length);
  const double right_margin = std::min(0.25, tolerance / right_length);
  if (!(left_margin < left_parameter && left_parameter < 1.0 - left_margin)) {
    return false;
  }
  if (!(right_margin < right_parameter && right_parameter < 1.0 - right_margin)) {
    return false;
  }
  intersection = {
      left.start.x + left_parameter * left_x,
      left.start.y + left_parameter * left_y,
  };
  return true;
}

bool collinear_overlap(
    const Segment& left,
    const Segment& right,
    double tolerance,
    Point2d& overlap_start_point,
    Point2d& overlap_end_point) {
  const double left_x = left.end.x - left.start.x;
  const double left_y = left.end.y - left.start.y;
  const double right_x = right.end.x - right.start.x;
  const double right_y = right.end.y - right.start.y;
  const double left_length = std::hypot(left_x, left_y);
  const double right_length = std::hypot(right_x, right_y);
  if (left_length <= minimum_segment_length || right_length <= minimum_segment_length) {
    return false;
  }
  const double cross = left_x * right_y - left_y * right_x;
  if (std::abs(cross) > std::max(left_length * right_length, 1.0) * 1e-12) {
    return false;
  }
  const double offset_start_x = right.start.x - left.start.x;
  const double offset_start_y = right.start.y - left.start.y;
  const double offset_end_x = right.end.x - left.start.x;
  const double offset_end_y = right.end.y - left.start.y;
  if (std::abs(offset_start_x * left_y - offset_start_y * left_x) / left_length > tolerance ||
      std::abs(offset_end_x * left_y - offset_end_y * left_x) / left_length > tolerance) {
    return false;
  }
  const double length_squared = left_x * left_x + left_y * left_y;
  double first_parameter =
      (offset_start_x * left_x + offset_start_y * left_y) / length_squared;
  double second_parameter =
      (offset_end_x * left_x + offset_end_y * left_y) / length_squared;
  if (first_parameter > second_parameter) {
    std::swap(first_parameter, second_parameter);
  }
  const double overlap_start = std::max(0.0, first_parameter);
  const double overlap_end = std::min(1.0, second_parameter);
  if ((overlap_end - overlap_start) * left_length <= tolerance) {
    return false;
  }
  overlap_start_point = {
      left.start.x + overlap_start * left_x,
      left.start.y + overlap_start * left_y,
  };
  overlap_end_point = {
      left.start.x + overlap_end * left_x,
      left.start.y + overlap_end * left_y,
  };
  return true;
}

Candidate candidate_for(CandidateKind kind, const Segment& left, const Segment& right) {
  const auto first_component = std::min(left.component, right.component);
  const auto second_component = std::max(left.component, right.component);
  return {
      kind,
      left.layer == right.layer,
      first_component != second_component,
      first_component,
      second_component,
  };
}

}  // namespace

Result analyze_segment_topology(
    const std::vector<Segment>& segments,
    double tolerance,
    double cell_size,
    std::uint64_t pair_budget) {
  Result result;
  if (segments.empty()) {
    return result;
  }

  std::map<std::pair<std::int64_t, std::int64_t>, std::vector<std::uint32_t>> grid;
  for (std::uint32_t segment_index = 0; segment_index < segments.size(); ++segment_index) {
    const auto& segment = segments[segment_index];
    const double segment_length = length(segment.start, segment.end);
    if (segment_length <= minimum_segment_length) {
      continue;
    }
    const auto steps = std::max<std::int64_t>(
        1,
        std::min<std::int64_t>(
            max_grid_samples,
            static_cast<std::int64_t>(
                std::ceil(segment_length / std::max(cell_size * 0.5, 1e-9)))));
    std::set<std::pair<std::int64_t, std::int64_t>> occupied_cells;
    for (std::int64_t step = 0; step <= steps; ++step) {
      const double parameter = static_cast<double>(step) / static_cast<double>(steps);
      const double x = segment.start.x + (segment.end.x - segment.start.x) * parameter;
      const double y = segment.start.y + (segment.end.y - segment.start.y) * parameter;
      const auto cell_x = static_cast<std::int64_t>(std::floor(x / cell_size));
      const auto cell_y = static_cast<std::int64_t>(std::floor(y / cell_size));
      for (std::int64_t delta_x = -1; delta_x <= 1; ++delta_x) {
        for (std::int64_t delta_y = -1; delta_y <= 1; ++delta_y) {
          occupied_cells.emplace(cell_x + delta_x, cell_y + delta_y);
        }
      }
    }
    for (const auto& cell : occupied_cells) {
      grid[cell].push_back(segment_index);
    }
  }

  std::unordered_set<SegmentPair, SegmentPairHash> processed_pairs;
  processed_pairs.reserve(std::min<std::uint64_t>(pair_budget, 4'000'000));
  std::set<IntersectionKey> intersection_keys;
  std::set<OverlapKey> overlap_keys;
  const double point_quantization = std::max(tolerance, 1e-9);

  for (auto& [cell, cell_segment_indexes] : grid) {
    static_cast<void>(cell);
    std::sort(cell_segment_indexes.begin(), cell_segment_indexes.end());
    cell_segment_indexes.erase(
        std::unique(cell_segment_indexes.begin(), cell_segment_indexes.end()),
        cell_segment_indexes.end());
    for (std::size_t left_offset = 0; left_offset < cell_segment_indexes.size(); ++left_offset) {
      for (std::size_t right_offset = left_offset + 1;
           right_offset < cell_segment_indexes.size();
           ++right_offset) {
        const auto left_index = cell_segment_indexes[left_offset];
        const auto right_index = cell_segment_indexes[right_offset];
        const auto& left = segments[left_index];
        const auto& right = segments[right_index];
        if (left.entity == right.entity) {
          continue;
        }
        const SegmentPair pair{std::min(left_index, right_index), std::max(left_index, right_index)};
        if (processed_pairs.contains(pair)) {
          continue;
        }
        if (processed_pairs.size() >= pair_budget) {
          result.metrics.pair_budget_exhausted = true;
          return result;
        }
        processed_pairs.insert(pair);
        result.metrics.segment_pairs_evaluated = processed_pairs.size();

        const auto entity_left = std::min(left.entity, right.entity);
        const auto entity_right = std::max(left.entity, right.entity);
        Point2d intersection{};
        if (proper_intersection(left, right, tolerance, intersection)) {
          const IntersectionKey key{
              entity_left,
              entity_right,
              quantize(intersection.x, point_quantization),
              quantize(intersection.y, point_quantization),
          };
          if (!intersection_keys.insert(key).second) {
            continue;
          }
          auto candidate = candidate_for(CandidateKind::intersection, left, right);
          result.metrics.intersection_count += 1;
          result.metrics.same_layer_intersection_count += candidate.same_layer;
          result.metrics.cross_layer_intersection_count += !candidate.same_layer;
          result.metrics.cross_component_intersection_count += candidate.cross_component;
          result.candidates.push_back(candidate);
          continue;
        }

        Point2d overlap_start{};
        Point2d overlap_end{};
        if (!collinear_overlap(left, right, tolerance, overlap_start, overlap_end)) {
          continue;
        }
        const OverlapKey key{
            entity_left,
            entity_right,
            quantize(overlap_start.x, point_quantization),
            quantize(overlap_start.y, point_quantization),
            quantize(overlap_end.x, point_quantization),
            quantize(overlap_end.y, point_quantization),
        };
        if (!overlap_keys.insert(key).second) {
          continue;
        }
        auto candidate = candidate_for(CandidateKind::overlap, left, right);
        result.metrics.overlap_count += 1;
        result.metrics.same_layer_overlap_count += candidate.same_layer;
        result.metrics.cross_layer_overlap_count += !candidate.same_layer;
        result.metrics.cross_component_overlap_count += candidate.cross_component;
        result.candidates.push_back(candidate);
      }
    }
  }
  return result;
}

}  // namespace foundry::cad_geometry
