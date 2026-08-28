#pragma once

#include <string>
#include <vector>

namespace creo_bridge {

struct CreoProcessProbeResult {
  bool running;
  std::vector<std::string> processes;
  std::vector<std::string> diagnostics;
};

CreoProcessProbeResult detect_creo_processes();

}  // namespace creo_bridge
