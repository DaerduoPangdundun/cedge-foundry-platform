#include "cad_geometry/block_footprint.hpp"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <limits>
#include <map>
#include <set>
#include <stdexcept>
#include <unordered_map>
#include <utility>
#include <vector>

namespace foundry::cad_geometry {
namespace {

constexpr double minimum_segment_length = 1e-12;
constexpr std::int64_t maximum_grid_samples = 2048;

using GridCell = std::pair<std::int64_t, std::int64_t>;

struct TargetCandidate {
  std::int64_t entity{};
  std::int64_t component{};
  std::uint32_t layer{};
  std::uint32_t rank{};
  double distance{};
};

double orientation(const Point2d& start, const Point2d& end, const Point2d& point) {
  return (end.x - start.x) * (point.y - start.y) -
         (end.y - start.y) * (point.x - start.x);
}

bool point_on_segment(
    const Point2d& start,
    const Point2d& end,
    const Point2d& point,
    double tolerance) {
  const double segment_length = std::hypot(end.x - start.x, end.y - start.y);
  if (segment_length <= minimum_segment_length) {
    return std::hypot(point.x - start.x, point.y - start.y) <= tolerance;
  }
  if (std::abs(orientation(start, end, point)) > tolerance * std::max(segment_length, 1.0)) {
    return false;
  }
  return point.x >= std::min(start.x, end.x) - tolerance &&
         point.x <= std::max(start.x, end.x) + tolerance &&
         point.y >= std::min(start.y, end.y) - tolerance &&
         point.y <= std::max(start.y, end.y) + tolerance;
}

bool segments_intersect_inclusive(
    const Point2d& left_start,
    const Point2d& left_end,
    const Point2d& right_start,
    const Point2d& right_end,
    double tolerance) {
  const double left_a = orientation(left_start, left_end, right_start);
  const double left_b = orientation(left_start, left_end, right_end);
  const double right_a = orientation(right_start, right_end, left_start);
  const double right_b = orientation(right_start, right_end, left_end);
  if (((left_a > 0.0 && left_b < 0.0) || (left_b > 0.0 && left_a < 0.0)) &&
      ((right_a > 0.0 && right_b < 0.0) || (right_b > 0.0 && right_a < 0.0))) {
    return true;
  }
  return point_on_segment(left_start, left_end, right_start, tolerance) ||
         point_on_segment(left_start, left_end, right_end, tolerance) ||
         point_on_segment(right_start, right_end, left_start, tolerance) ||
         point_on_segment(right_start, right_end, left_end, tolerance);
}

bool point_in_convex_footprint(
    const Point2d& point,
    const std::array<Point2d, 4>& corners,
    double tolerance) {
  int sign = 0;
  for (std::size_t index = 0; index < corners.size(); ++index) {
    const auto& start = corners[index];
    const auto& end = corners[(index + 1U) % corners.size()];
    const double cross = orientation(start, end, point);
    const double threshold = tolerance * std::max(std::hypot(end.x - start.x, end.y - start.y), 1.0);
    const int current_sign = cross > threshold ? 1 : (cross < -threshold ? -1 : 0);
    if (current_sign == 0) {
      continue;
    }
    if (sign != 0 && sign != current_sign) {
      return false;
    }
    sign = current_sign;
  }
  return true;
}

bool segment_contacts_footprint(
    const Segment& segment,
    const FootprintInstance& footprint,
    double tolerance) {
  if (point_in_convex_footprint(segment.start, footprint.corners, tolerance) ||
      point_in_convex_footprint(segment.end, footprint.corners, tolerance)) {
    return true;
  }
  for (std::size_t index = 0; index < footprint.corners.size(); ++index) {
    if (segments_intersect_inclusive(
            segment.start,
            segment.end,
            footprint.corners[index],
            footprint.corners[(index + 1U) % footprint.corners.size()],
            tolerance)) {
      return true;
    }
  }
  return false;
}

double point_to_segment_distance(const Point2d& point, const Segment& segment) {
  const double delta_x = segment.end.x - segment.start.x;
  const double delta_y = segment.end.y - segment.start.y;
  const double length_squared = delta_x * delta_x + delta_y * delta_y;
  if (length_squared <= minimum_segment_length * minimum_segment_length) {
    return std::hypot(point.x - segment.start.x, point.y - segment.start.y);
  }
  const double parameter = std::clamp(
      ((point.x - segment.start.x) * delta_x + (point.y - segment.start.y) * delta_y) /
          length_squared,
      0.0,
      1.0);
  return std::hypot(
      point.x - (segment.start.x + parameter * delta_x),
      point.y - (segment.start.y + parameter * delta_y));
}

std::int64_t grid_coordinate(double value, double cell_size) {
  const double coordinate = std::floor(value / cell_size);
  if (!std::isfinite(coordinate) ||
      coordinate <= static_cast<double>(std::numeric_limits<std::int64_t>::min()) + 1.0 ||
      coordinate >= static_cast<double>(std::numeric_limits<std::int64_t>::max()) - 1.0) {
    throw std::runtime_error("native block footprint grid coordinate is out of range");
  }
  return static_cast<std::int64_t>(coordinate);
}

std::map<GridCell, std::vector<std::uint32_t>> build_segment_grid(
    const std::vector<RankedSegment>& segments,
    double cell_size) {
  std::map<GridCell, std::vector<std::uint32_t>> grid;
  for (std::uint32_t index = 0; index < segments.size(); ++index) {
    const auto& segment = segments[index].segment;
    const double length = std::hypot(segment.end.x - segment.start.x, segment.end.y - segment.start.y);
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
          segment.start.x + (segment.end.x - segment.start.x) * parameter, cell_size);
      const auto cell_y = grid_coordinate(
          segment.start.y + (segment.end.y - segment.start.y) * parameter, cell_size);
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

bool bounding_boxes_overlap(
    const Segment& segment,
    double minimum_x,
    double minimum_y,
    double maximum_x,
    double maximum_y,
    double tolerance) {
  return !(std::max(segment.start.x, segment.end.x) < minimum_x - tolerance ||
           std::min(segment.start.x, segment.end.x) > maximum_x + tolerance ||
           std::max(segment.start.y, segment.end.y) < minimum_y - tolerance ||
           std::min(segment.start.y, segment.end.y) > maximum_y + tolerance);
}

}  // namespace

FootprintResult analyze_block_footprint_contacts(
    const std::vector<RankedSegment>& segments,
    const std::vector<FootprintInstance>& footprints,
    double tolerance,
    double cell_size,
    std::uint64_t pair_budget,
    std::uint32_t maximum_contacts_per_instance,
    std::uint32_t maximum_index_cells_per_instance) {
  FootprintResult result;
  const auto grid = build_segment_grid(segments, cell_size);
  for (const auto& footprint : footprints) {
    double minimum_x = footprint.corners.front().x;
    double maximum_x = minimum_x;
    double minimum_y = footprint.corners.front().y;
    double maximum_y = minimum_y;
    for (const auto& corner : footprint.corners) {
      minimum_x = std::min(minimum_x, corner.x);
      maximum_x = std::max(maximum_x, corner.x);
      minimum_y = std::min(minimum_y, corner.y);
      maximum_y = std::max(maximum_y, corner.y);
    }
    const auto minimum_cell_x = grid_coordinate(minimum_x - tolerance, cell_size);
    const auto maximum_cell_x = grid_coordinate(maximum_x + tolerance, cell_size);
    const auto minimum_cell_y = grid_coordinate(minimum_y - tolerance, cell_size);
    const auto maximum_cell_y = grid_coordinate(maximum_y + tolerance, cell_size);
    const long double cell_span_x =
        static_cast<long double>(maximum_cell_x) -
        static_cast<long double>(minimum_cell_x) + 1.0L;
    const long double cell_span_y =
        static_cast<long double>(maximum_cell_y) -
        static_cast<long double>(minimum_cell_y) + 1.0L;
    const long double index_cell_count = cell_span_x * cell_span_y;
    std::set<std::uint32_t> candidate_indexes;
    if (index_cell_count <= static_cast<long double>(maximum_index_cells_per_instance)) {
      for (auto cell_x = minimum_cell_x; cell_x <= maximum_cell_x; ++cell_x) {
        for (auto cell_y = minimum_cell_y; cell_y <= maximum_cell_y; ++cell_y) {
          const auto found = grid.find({cell_x, cell_y});
          if (found != grid.end()) {
            candidate_indexes.insert(found->second.begin(), found->second.end());
          }
          if (cell_y == std::numeric_limits<std::int64_t>::max()) {
            break;
          }
        }
        if (cell_x == std::numeric_limits<std::int64_t>::max()) {
          break;
        }
      }
    } else {
      ++result.metrics.full_scan_instances;
      for (std::uint32_t index = 0; index < segments.size(); ++index) {
        candidate_indexes.insert(index);
      }
    }

    std::unordered_map<std::int64_t, TargetCandidate> targets;
    for (const auto segment_index : candidate_indexes) {
      const auto& ranked = segments[segment_index];
      if (!bounding_boxes_overlap(
              ranked.segment, minimum_x, minimum_y, maximum_x, maximum_y, tolerance)) {
        continue;
      }
      if (result.metrics.segment_pairs_evaluated >= pair_budget) {
        result.metrics.pair_budget_exhausted = true;
        break;
      }
      ++result.metrics.segment_pairs_evaluated;
      if (!segment_contacts_footprint(ranked.segment, footprint, tolerance)) {
        continue;
      }
      const double distance = point_to_segment_distance(footprint.anchor, ranked.segment);
      const auto found = targets.find(ranked.segment.entity);
      if (found == targets.end() || distance < found->second.distance) {
        targets[ranked.segment.entity] = {
            ranked.segment.entity,
            ranked.segment.component,
            ranked.segment.layer,
            ranked.entity_rank,
            distance,
        };
      }
    }

    std::vector<TargetCandidate> ranked_targets;
    ranked_targets.reserve(targets.size());
    for (const auto& [entity, target] : targets) {
      static_cast<void>(entity);
      ranked_targets.push_back(target);
    }
    std::sort(ranked_targets.begin(), ranked_targets.end(), [](const auto& left, const auto& right) {
      return left.distance != right.distance ? left.distance < right.distance : left.rank < right.rank;
    });
    if (ranked_targets.size() > maximum_contacts_per_instance) {
      ++result.metrics.instances_truncated;
      ranked_targets.resize(maximum_contacts_per_instance);
    }
    for (const auto& target : ranked_targets) {
      const bool same_layer = footprint.layer == target.layer;
      result.contacts.push_back({
          footprint.index,
          target.entity,
          target.component,
          target.distance,
          same_layer,
      });
      ++result.metrics.contact_count;
      result.metrics.same_layer_contact_count += same_layer;
      result.metrics.cross_layer_contact_count += !same_layer;
    }
    if (result.metrics.pair_budget_exhausted) {
      break;
    }
  }
  return result;
}

}  // namespace foundry::cad_geometry
