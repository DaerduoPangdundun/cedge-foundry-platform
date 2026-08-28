#pragma once

#include "cad_geometry/segment_topology.hpp"

#include <array>
#include <cstdint>
#include <vector>

namespace foundry::cad_geometry {

struct RankedSegment {
  Segment segment{};
  std::uint32_t entity_rank{};
};

struct FootprintInstance {
  std::uint32_t index{};
  std::uint32_t layer{};
  Point2d anchor{};
  std::array<Point2d, 4> corners{};
};

struct FootprintContact {
  std::uint32_t footprint_index{};
  std::int64_t target_entity{};
  std::int64_t component{};
  double distance{};
  bool same_layer{};
};

struct FootprintMetrics {
  std::uint64_t segment_pairs_evaluated{};
  std::uint64_t full_scan_instances{};
  std::uint64_t instances_truncated{};
  std::uint64_t contact_count{};
  std::uint64_t same_layer_contact_count{};
  std::uint64_t cross_layer_contact_count{};
  bool pair_budget_exhausted{};
};

struct FootprintResult {
  FootprintMetrics metrics{};
  std::vector<FootprintContact> contacts{};
};

FootprintResult analyze_block_footprint_contacts(
    const std::vector<RankedSegment>& segments,
    const std::vector<FootprintInstance>& footprints,
    double tolerance,
    double cell_size,
    std::uint64_t pair_budget,
    std::uint32_t maximum_contacts_per_instance,
    std::uint32_t maximum_index_cells_per_instance);

}  // namespace foundry::cad_geometry
