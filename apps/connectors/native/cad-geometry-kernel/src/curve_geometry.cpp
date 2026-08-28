#include "cad_geometry/curve_geometry.hpp"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <numbers>
#include <vector>

namespace foundry::cad_geometry {
namespace {

constexpr double minimum_length = 1e-12;

double positive_degrees(double value) {
  double result = std::fmod(value, 360.0);
  if (result < 0.0) {
    result += 360.0;
  }
  return result;
}

double arc_sweep(const Curve& curve) {
  return positive_degrees(curve.end_angle - curve.start_angle);
}

bool point_on_arc_interior(const Point2d& point, const Curve& curve, double tolerance) {
  const double sweep = arc_sweep(curve);
  if (sweep <= minimum_length) {
    return false;
  }
  const double point_angle = positive_degrees(
      std::atan2(point.y - curve.center.y, point.x - curve.center.x) *
      180.0 / std::numbers::pi);
  const double delta = positive_degrees(point_angle - curve.start_angle);
  const double arc_length = sweep * std::numbers::pi / 180.0 * curve.radius;
  const double margin = std::min(0.25, tolerance / std::max(arc_length, minimum_length));
  const double normalized = delta / sweep;
  return margin < normalized && normalized < 1.0 - margin;
}

void append_unique(std::vector<Point2d>& points, Point2d candidate, double tolerance) {
  const double threshold = std::max(tolerance, 1e-9);
  if (std::none_of(points.begin(), points.end(), [&](const Point2d& existing) {
        return std::hypot(candidate.x - existing.x, candidate.y - existing.y) <= threshold;
      })) {
    points.push_back(candidate);
  }
}

}  // namespace

CurveSamples sample_curve(const Curve& curve, double cell_size, std::uint32_t maximum_samples) {
  CurveSamples result;
  double start_angle = 0.0;
  double sweep = 360.0;
  if (curve.kind == CurveKind::arc) {
    start_angle = curve.start_angle;
    sweep = arc_sweep(curve);
    if (sweep <= minimum_length) {
      return result;
    }
  }
  const double arc_length = sweep * std::numbers::pi / 180.0 * curve.radius;
  const double desired_steps_value = std::max(
      8.0,
      std::ceil(arc_length / std::max(cell_size * 0.5, 1e-9)));
  const auto steps = desired_steps_value >= static_cast<double>(maximum_samples)
                         ? maximum_samples
                         : static_cast<std::uint32_t>(desired_steps_value);
  result.truncated = desired_steps_value > static_cast<double>(maximum_samples);
  result.points.reserve(static_cast<std::size_t>(steps) + 1U);
  for (std::uint32_t index = 0; index <= steps; ++index) {
    const double angle = (start_angle + sweep * static_cast<double>(index) /
        static_cast<double>(steps)) * std::numbers::pi / 180.0;
    result.points.push_back({
        curve.center.x + curve.radius * std::cos(angle),
        curve.center.y + curve.radius * std::sin(angle),
    });
  }
  return result;
}

std::vector<Point2d> segment_curve_intersections(
    const Segment& segment,
    const Curve& curve,
    double tolerance) {
  std::vector<Point2d> result;
  const double delta_x = segment.end.x - segment.start.x;
  const double delta_y = segment.end.y - segment.start.y;
  const double segment_length = std::hypot(delta_x, delta_y);
  if (segment_length <= minimum_length) {
    return result;
  }
  const double relative_x = segment.start.x - curve.center.x;
  const double relative_y = segment.start.y - curve.center.y;
  const double coefficient_a = delta_x * delta_x + delta_y * delta_y;
  const double coefficient_b = 2.0 * (relative_x * delta_x + relative_y * delta_y);
  const double coefficient_c = relative_x * relative_x + relative_y * relative_y -
      curve.radius * curve.radius;
  const double discriminant = coefficient_b * coefficient_b -
      4.0 * coefficient_a * coefficient_c;
  const double numeric_epsilon = std::max(coefficient_a * curve.radius * curve.radius, 1.0) * 1e-12;
  if (discriminant < -numeric_epsilon) {
    return result;
  }
  const double root = std::sqrt(std::max(0.0, discriminant));
  std::vector<double> parameters{(-coefficient_b - root) / (2.0 * coefficient_a)};
  if (root > minimum_length) {
    parameters.push_back((-coefficient_b + root) / (2.0 * coefficient_a));
  }
  const double margin = std::min(0.25, tolerance / segment_length);
  for (const double parameter : parameters) {
    if (!(margin < parameter && parameter < 1.0 - margin)) {
      continue;
    }
    const Point2d point{
        segment.start.x + parameter * delta_x,
        segment.start.y + parameter * delta_y,
    };
    if (curve.kind == CurveKind::arc && !point_on_arc_interior(point, curve, tolerance)) {
      continue;
    }
    append_unique(result, point, tolerance);
  }
  return result;
}

std::vector<Point2d> curve_curve_intersections(
    const Curve& left,
    const Curve& right,
    double tolerance) {
  std::vector<Point2d> result;
  const double delta_x = right.center.x - left.center.x;
  const double delta_y = right.center.y - left.center.y;
  const double center_distance = std::hypot(delta_x, delta_y);
  if (center_distance <= tolerance ||
      center_distance > left.radius + right.radius + tolerance ||
      center_distance < std::abs(left.radius - right.radius) - tolerance) {
    return result;
  }
  const double along = (left.radius * left.radius - right.radius * right.radius +
      center_distance * center_distance) / (2.0 * center_distance);
  const double height_squared = left.radius * left.radius - along * along;
  const double numeric_epsilon = std::max({
      left.radius * left.radius,
      right.radius * right.radius,
      1.0,
  }) * 1e-12;
  if (height_squared < -numeric_epsilon) {
    return result;
  }
  const double height = std::sqrt(std::max(0.0, height_squared));
  const Point2d base{
      left.center.x + along * delta_x / center_distance,
      left.center.y + along * delta_y / center_distance,
  };
  const Point2d perpendicular{-delta_y / center_distance, delta_x / center_distance};
  std::vector<Point2d> points{{
      base.x + height * perpendicular.x,
      base.y + height * perpendicular.y,
  }};
  if (height > minimum_length) {
    points.push_back({
        base.x - height * perpendicular.x,
        base.y - height * perpendicular.y,
    });
  }
  for (const auto& point : points) {
    if (left.kind == CurveKind::arc && !point_on_arc_interior(point, left, tolerance)) {
      continue;
    }
    if (right.kind == CurveKind::arc && !point_on_arc_interior(point, right, tolerance)) {
      continue;
    }
    append_unique(result, point, tolerance);
  }
  return result;
}

}  // namespace foundry::cad_geometry
