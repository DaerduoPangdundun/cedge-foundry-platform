#pragma once

#include "cad_geometry/curve_geometry.hpp"

#include <cstdint>
#include <vector>

namespace foundry::cad_geometry {

enum class CurveCandidateKind : std::uint8_t {
  straight_curve = 1,
  curve_curve = 2,
};

struct CurveCandidate {
  CurveCandidateKind kind{};
  bool same_layer{};
  bool cross_component{};
  std::int64_t left_entity{};
  std::int64_t right_entity{};
  std::int64_t first_component{};
  std::int64_t second_component{};
  std::int64_t quantized_x{};
  std::int64_t quantized_y{};
};

struct CurveTopologyMetrics {
  std::uint64_t candidate_count{};
  std::uint64_t straight_curve_candidate_count{};
  std::uint64_t curve_curve_candidate_count{};
  std::uint64_t same_layer_candidate_count{};
  std::uint64_t cross_layer_candidate_count{};
  std::uint64_t cross_component_candidate_count{};
  std::uint64_t curve_count{};
  std::uint64_t bulge_arc_count{};
  std::uint64_t bulge_path_entity_count{};
  std::uint64_t sample_truncated_count{};
  std::uint64_t segment_pairs_evaluated{};
  std::uint64_t curve_pairs_evaluated{};
  bool segment_pair_budget_exhausted{};
  bool curve_pair_budget_exhausted{};
};

struct CurveTopologyResult {
  CurveTopologyMetrics metrics{};
  std::vector<CurveCandidate> candidates{};
};

CurveTopologyResult analyze_curve_topology(
    const std::vector<Segment>& segments,
    const std::vector<Curve>& curves,
    double tolerance,
    double cell_size,
    std::uint64_t segment_pair_budget,
    std::uint64_t curve_pair_budget,
    std::uint32_t maximum_samples);

}  // namespace foundry::cad_geometry
