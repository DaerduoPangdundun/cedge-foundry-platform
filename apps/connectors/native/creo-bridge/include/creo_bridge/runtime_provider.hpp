#pragma once

#include <string>

#include "creo_bridge/process_probe.hpp"
#include "creo_bridge/protocol.hpp"

namespace creo_bridge {

class CreoRuntimeProvider {
 public:
  virtual ~CreoRuntimeProvider() = default;

  virtual CreoProcessProbeResult probe_runtime() const = 0;
  virtual std::string source_refs_json() const = 0;
  virtual std::string schema_json_for(const std::string& object_ref) const = 0;
  virtual std::string rows_json_for(const std::string& object_ref) const = 0;
  virtual std::string preview_diagnostics_json_for(const std::string& object_ref) const {
    (void)object_ref;
    return "[]";
  }
  virtual std::string sync_plans_json() const = 0;
  virtual std::string writeback_result_json(const ConnectorRequest& request, bool completed) const = 0;
};

}  // namespace creo_bridge
