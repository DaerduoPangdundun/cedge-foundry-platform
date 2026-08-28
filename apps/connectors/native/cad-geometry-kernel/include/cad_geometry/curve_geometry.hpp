#pragma once

#include "cad_geometry/segment_topology.hpp"

#include <cstdint>
#include <vector>

namespace foundry::cad_geometry {

enum class CurveKind : std::uint8_t {
  circle = 1,
  arc = 2,
};

struct Curve {
  std::int64_t entity{};
  std::int64_t component{};
  std::uint32_t layer{};
  std::uint32_t curve_index{};
  CurveKind kind{CurveKind::circle};
  bool source_bulge{};
  Point2d center{};
  double radius{};
  double start_angle{};
  double end_angle{};
};

struct CurveSamples {
  std::vector<Point2d> points{};
  bool truncated{};
};

CurveSamples sample_curve(const Curve& curve, double cell_size, std::uint32_t maximum_samples);

std::vector<Point2d> segment_curve_intersections(
    const Segment& segment,
    const Curve& curve,
    double tolerance);

std::vector<Point2d> curve_curve_intersections(
    const Curve& left,
    const Curve& right,
    double tolerance);

}  // namespace foundry::cad_geometry
