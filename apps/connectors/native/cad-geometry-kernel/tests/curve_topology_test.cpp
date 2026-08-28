#include "cad_geometry/curve_geometry.hpp"
#include "cad_geometry/curve_topology.hpp"

#include <cstdlib>
#include <iostream>
#include <string>
#include <vector>

namespace cad = foundry::cad_geometry;

namespace {

void require(bool condition, const std::string& message) {
  if (!condition) {
    std::cerr << message << '\n';
    std::exit(1);
  }
}

cad::Segment segment(
    std::int64_t entity,
    std::int64_t component,
    std::uint32_t layer,
    cad::Point2d start,
    cad::Point2d end) {
  return {entity, component, layer, start, end};
}

cad::Curve circle(
    std::int64_t entity,
    std::int64_t component,
    std::uint32_t layer,
    std::uint32_t curve_index,
    cad::Point2d center,
    double radius) {
  return {entity, component, layer, curve_index, cad::CurveKind::circle, false,
          center, radius, 0.0, 0.0};
}

cad::Curve arc(
    std::int64_t entity,
    std::int64_t component,
    std::uint32_t layer,
    std::uint32_t curve_index,
    cad::Point2d center,
    double radius,
    double start_angle,
    double end_angle,
    bool source_bulge = false) {
  return {entity, component, layer, curve_index, cad::CurveKind::arc, source_bulge,
          center, radius, start_angle, end_angle};
}

void test_straight_circle_and_arc_intersections() {
  const auto horizontal = segment(0, 0, 7, {-10.0, 0.0}, {10.0, 0.0});
  const auto full_circle = circle(1, 1, 7, 0, {0.0, 0.0}, 5.0);
  const auto circle_result = cad::analyze_curve_topology(
      {horizontal}, {full_circle}, 0.001, 5.0, 100, 100, 2048);
  require(circle_result.metrics.candidate_count == 2, "circle must produce two straight crossings");
  require(circle_result.metrics.straight_curve_candidate_count == 2,
          "straight/curve metric mismatch");
  require(circle_result.metrics.same_layer_candidate_count == 2,
          "same-layer curve metric mismatch");
  require(circle_result.metrics.cross_component_candidate_count == 2,
          "cross-component curve metric mismatch");
  require(circle_result.metrics.segment_pairs_evaluated == 1,
          "straight/curve pair count mismatch");

  const auto vertical = segment(2, 2, 8, {0.0, -10.0}, {0.0, 10.0});
  const auto upper_arc = arc(3, 3, 9, 0, {0.0, 0.0}, 5.0, 0.0, 180.0);
  const auto arc_result = cad::analyze_curve_topology(
      {vertical}, {upper_arc}, 0.001, 5.0, 100, 100, 2048);
  require(arc_result.metrics.candidate_count == 1, "arc must filter the lower crossing");
  require(arc_result.metrics.cross_layer_candidate_count == 1,
          "cross-layer arc metric mismatch");
}

void test_curve_curve_crossings_and_tangency() {
  const auto left = circle(0, 0, 1, 0, {0.0, 0.0}, 5.0);
  const auto right = circle(1, 1, 2, 0, {6.0, 0.0}, 5.0);
  const auto crossing_result = cad::analyze_curve_topology(
      {}, {left, right}, 0.001, 5.0, 100, 100, 2048);
  require(crossing_result.metrics.candidate_count == 2, "circles must produce two crossings");
  require(crossing_result.metrics.curve_curve_candidate_count == 2,
          "curve/curve metric mismatch");
  require(crossing_result.metrics.curve_pairs_evaluated == 1,
          "curve pair count mismatch");

  const auto tangent = circle(2, 2, 1, 0, {10.0, 0.0}, 5.0);
  const auto tangent_result = cad::analyze_curve_topology(
      {}, {left, tangent}, 0.001, 5.0, 100, 100, 2048);
  require(tangent_result.metrics.candidate_count == 1, "tangent circles must produce one point");
}

void test_entity_point_deduplication() {
  const auto horizontal = segment(0, 0, 1, {-10.0, 0.0}, {10.0, 0.0});
  const auto first = circle(1, 1, 1, 0, {0.0, 0.0}, 5.0);
  const auto duplicate = circle(1, 1, 1, 1, {0.0, 0.0}, 5.0);
  const auto result = cad::analyze_curve_topology(
      {horizontal}, {first, duplicate}, 0.001, 5.0, 100, 100, 2048);
  require(result.metrics.candidate_count == 2, "duplicate entity points must be collapsed");
  require(result.metrics.segment_pairs_evaluated == 2, "both curve definitions must be evaluated");
  require(result.metrics.curve_pairs_evaluated == 0, "same-entity curves must not be paired");
}

void test_budgets_and_sampling_metrics() {
  const std::vector<cad::Segment> segments{
      segment(0, 0, 1, {-2000.0, 0.0}, {2000.0, 0.0}),
      segment(1, 1, 1, {0.0, -2000.0}, {0.0, 2000.0}),
  };
  const auto bulge = arc(2, 2, 1, 0, {0.0, 0.0}, 1000.0, 0.0, 180.0, true);
  const auto segment_budget_result = cad::analyze_curve_topology(
      segments, {bulge}, 0.001, 0.01, 1, 100, 16);
  require(segment_budget_result.metrics.segment_pair_budget_exhausted,
          "segment/curve pair budget must fail closed");
  require(segment_budget_result.metrics.segment_pairs_evaluated == 1,
          "segment/curve pair budget count mismatch");
  require(segment_budget_result.metrics.sample_truncated_count == 1,
          "curve sample truncation must be reported");
  require(segment_budget_result.metrics.bulge_arc_count == 1 &&
              segment_budget_result.metrics.bulge_path_entity_count == 1,
          "bulge metrics must be reported");

  const std::vector<cad::Curve> curves{
      circle(0, 0, 1, 0, {0.0, 0.0}, 5.0),
      circle(1, 1, 1, 0, {3.0, 0.0}, 5.0),
      circle(2, 2, 1, 0, {6.0, 0.0}, 5.0),
  };
  const auto curve_budget_result = cad::analyze_curve_topology(
      {}, curves, 0.001, 5.0, 100, 1, 2048);
  require(curve_budget_result.metrics.curve_pair_budget_exhausted,
          "curve pair budget must fail closed");
  require(curve_budget_result.metrics.curve_pairs_evaluated == 1,
          "curve pair budget count mismatch");
}

}  // namespace

int main() {
  test_straight_circle_and_arc_intersections();
  test_curve_curve_crossings_and_tangency();
  test_entity_point_deduplication();
  test_budgets_and_sampling_metrics();
  return 0;
}
