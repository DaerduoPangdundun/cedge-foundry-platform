#pragma once

#include <string>

#include "creo_bridge/runtime_provider.hpp"

namespace creo_bridge {

class ToolkitCreoRuntimeProvider final : public CreoRuntimeProvider {
 public:
  CreoProcessProbeResult probe_runtime() const override;
  std::string source_refs_json() const override;
  std::string schema_json_for(const std::string& object_ref) const override;
  std::string rows_json_for(const std::string& object_ref) const override;
  std::string preview_diagnostics_json_for(const std::string& object_ref) const override;
  std::string sync_plans_json() const override;
  std::string writeback_result_json(const ConnectorRequest& request, bool completed) const override;
};

}  // namespace creo_bridge
