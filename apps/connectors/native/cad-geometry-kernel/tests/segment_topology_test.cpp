#include "cad_geometry/segment_topology.hpp"
#include "cad_geometry/stream_normalize.hpp"

#include <cstdlib>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

namespace cad = foundry::cad_geometry;

void require(bool condition, const char* message) {
  if (!condition) {
    std::cerr << message << '\n';
    std::exit(1);
  }
}

int main() {
  {
    const std::string source = "0\r\r\nSECTION\r\nA\r\r\r\nB\r";
    std::istringstream input(source);
    std::ostringstream output;
    const auto result = cad::normalize_libredwg_crcrlf(input, output);
    require(output.str() == "0\r\nSECTION\r\nA\r\r\nB\r", "stream CRCRLF normalization");
    require(result.input_bytes == source.size(), "stream input byte count");
    require(result.output_bytes == output.str().size(), "stream output byte count");
    require(result.crcrlf_replacements == 2, "stream replacement count");
  }
  {
    // Force CRCRLF across the 1 MiB native read-buffer boundary. This guards
    // both streaming state and the Windows stack-overflow regression.
    std::string source((1U << 20U) - 1U, 'x');
    source += "\r\r\nEOF";
    std::istringstream input(source);
    std::ostringstream output;
    const auto result = cad::normalize_libredwg_crcrlf(input, output);
    require(result.input_bytes == source.size(), "boundary stream input byte count");
    require(result.output_bytes + 1 == result.input_bytes, "boundary stream normalized size");
    require(result.crcrlf_replacements == 1, "boundary stream replacement count");
    require(output.str().find("\r\r\n") == std::string::npos, "boundary CRCRLF removed");
  }
  {
    const std::vector<cad::Segment> segments{
        {0, 0, 1, {0.0, 0.0}, {10.0, 0.0}},
        {1, 1, 2, {5.0, -5.0}, {5.0, 5.0}},
    };
    const auto result = cad::analyze_segment_topology(segments, 0.001, 10.0, 2'000'000);
    require(result.metrics.intersection_count == 1, "crossing intersection count");
    require(result.metrics.cross_layer_intersection_count == 1, "cross-layer intersection count");
    require(result.metrics.cross_component_intersection_count == 1, "cross-component count");
    require(result.metrics.segment_pairs_evaluated == 1, "crossing pair deduplication");
    require(result.candidates.size() == 1, "crossing candidate count");
  }
  {
    const std::vector<cad::Segment> segments{
        {0, 7, 1, {0.0, 0.0}, {10.0, 0.0}},
        {1, 7, 1, {5.0, 0.0}, {15.0, 0.0}},
    };
    const auto result = cad::analyze_segment_topology(segments, 0.001, 10.0, 2'000'000);
    require(result.metrics.overlap_count == 1, "collinear overlap count");
    require(result.metrics.same_layer_overlap_count == 1, "same-layer overlap count");
    require(result.metrics.cross_component_overlap_count == 0, "same-component overlap");
  }
  {
    const std::vector<cad::Segment> segments{
        {0, 0, 1, {0.0, 0.0}, {10.0, 0.0}},
        {0, 0, 1, {5.0, -5.0}, {5.0, 5.0}},
    };
    const auto result = cad::analyze_segment_topology(segments, 0.001, 10.0, 2'000'000);
    require(result.metrics.segment_pairs_evaluated == 0, "same-entity pair exclusion");
    require(result.candidates.empty(), "same-entity candidate exclusion");
  }
  {
    const std::vector<cad::Segment> segments{
        {0, 0, 1, {0.0, 0.0}, {10.0, 0.0}},
        {1, 1, 1, {2.0, -5.0}, {2.0, 5.0}},
        {2, 2, 1, {8.0, -5.0}, {8.0, 5.0}},
    };
    const auto result = cad::analyze_segment_topology(segments, 0.001, 10.0, 1);
    require(result.metrics.pair_budget_exhausted, "pair budget exhaustion");
    require(result.metrics.segment_pairs_evaluated == 1, "pair budget count");
  }
  return 0;
}
