#include "cad_geometry/block_footprint.hpp"

#include <cstdlib>
#include <iostream>
#include <vector>

namespace cad = foundry::cad_geometry;

namespace {

void require(bool condition, const char* message) {
  if (!condition) {
    std::cerr << "FAILED: " << message << '\n';
    std::exit(1);
  }
}

cad::RankedSegment segment(
    std::int64_t entity,
    std::int64_t component,
    std::uint32_t layer,
    std::uint32_t rank,
    cad::Point2d start,
    cad::Point2d end) {
  return {{entity, component, layer, start, end}, rank};
}

cad::FootprintInstance footprint() {
  return {
      7,
      1,
      {5.0, 2.5},
      {{{0.0, 0.0}, {10.0, 0.0}, {10.0, 5.0}, {0.0, 5.0}}},
  };
}

}  // namespace

int main() {
  const std::vector<cad::RankedSegment> segments{
      segment(10, 2, 1, 1, {-5.0, 2.5}, {15.0, 2.5}),
      segment(11, 3, 2, 0, {2.0, 1.0}, {3.0, 1.0}),
      segment(12, 4, 1, 2, {-5.0, 8.0}, {15.0, 8.0}),
  };
  const std::vector<cad::FootprintInstance> footprints{footprint()};
  const auto result = cad::analyze_block_footprint_contacts(
      segments, footprints, 1e-6, 10.0, 100, 32, 4096);
  require(!result.metrics.pair_budget_exhausted, "contact budget remains available");
  require(result.metrics.segment_pairs_evaluated == 2, "bbox-filtered segment pairs");
  require(result.contacts.size() == 2, "crossing and contained segments contact");
  require(result.contacts[0].target_entity == 10, "nearest target ranks first");
  require(result.metrics.same_layer_contact_count == 1, "same-layer contact count");
  require(result.metrics.cross_layer_contact_count == 1, "cross-layer contact count");

  const auto truncated = cad::analyze_block_footprint_contacts(
      segments, footprints, 1e-6, 10.0, 100, 1, 4096);
  require(truncated.contacts.size() == 1, "maximum contacts enforced");
  require(truncated.metrics.instances_truncated == 1, "instance truncation reported");

  const auto exhausted = cad::analyze_block_footprint_contacts(
      segments, footprints, 1e-6, 10.0, 1, 32, 4096);
  require(exhausted.metrics.pair_budget_exhausted, "pair budget exhaustion reported");
  require(exhausted.metrics.segment_pairs_evaluated == 1, "pair budget is exact");
  require(exhausted.contacts.size() == 1, "partial current-instance evidence retained");

  const auto full_scan = cad::analyze_block_footprint_contacts(
      segments, footprints, 1e-6, 0.01, 100, 32, 1);
  require(full_scan.metrics.full_scan_instances == 1, "oversized footprint uses full scan");
  require(full_scan.contacts.size() == 2, "full scan preserves contacts");

  std::cout << "cad native block footprint tests passed\n";
  return 0;
}
