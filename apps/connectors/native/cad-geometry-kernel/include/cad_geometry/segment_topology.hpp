#pragma once

#include <cstdint>
#include <vector>

namespace foundry::cad_geometry {

struct Point2d {
  double x{};
  double y{};
};

struct Segment {
  std::int64_t entity{};
  std::int64_t component{};
  std::uint32_t layer{};
  Point2d start{};
  Point2d end{};
};

enum class CandidateKind : std::uint8_t {
  intersection = 1,
  overlap = 2,
};

struct Candidate {
  CandidateKind kind{};
  bool same_layer{};
  bool cross_component{};
  std::int64_t first_component{};
  std::int64_t second_component{};
};

struct Metrics {
  std::uint64_t intersection_count{};
  std::uint64_t same_layer_intersection_count{};
  std::uint64_t cross_layer_intersection_count{};
  std::uint64_t cross_component_intersection_count{};
  std::uint64_t overlap_count{};
  std::uint64_t same_layer_overlap_count{};
  std::uint64_t cross_layer_overlap_count{};
  std::uint64_t cross_component_overlap_count{};
  std::uint64_t segment_pairs_evaluated{};
  bool pair_budget_exhausted{};
};

struct Result {
  Metrics metrics{};
  std::vector<Candidate> candidates{};
};

Result analyze_segment_topology(
    const std::vector<Segment>& segments,
    double tolerance,
    double cell_size,
    std::uint64_t pair_budget);

}  // namespace foundry::cad_geometry
