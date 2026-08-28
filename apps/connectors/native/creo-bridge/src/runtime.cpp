#include "creo_bridge/runtime.hpp"

#include <cstdlib>
#include <algorithm>
#include <sstream>
#include <vector>

#include "creo_bridge/scaffold_provider.hpp"

namespace creo_bridge {
namespace {

std::string diagnostics_json(const CreoProcessProbeResult& probe) {
  std::vector<std::string> diagnostics;
  if (!probe.running) {
    const std::string extra = probe.diagnostics.empty() ? "" : " " + probe.diagnostics.front();
    diagnostics.push_back("{\"severity\":\"warning\",\"code\":\"creo.runtime.not_detected\",\"message\":\"No local Creo process was detected by the C++ native bridge." + json_escape(extra) + "\"}");
  } else {
    std::ostringstream message;
    message << "Creo native bridge detected local processes: ";
    for (std::size_t index = 0; index < probe.processes.size(); ++index) {
      if (index) message << ", ";
      message << probe.processes[index];
    }
    diagnostics.push_back("{\"severity\":\"info\",\"code\":\"creo.runtime.detected\",\"message\":\"" + json_escape(message.str()) + "\"}");
  }
  for (const auto& item : probe.diagnostics) {
    diagnostics.push_back("{\"severity\":\"info\",\"code\":\"creo.runtime.provider\",\"message\":\"" + json_escape(item) + "\"}");
  }

  std::ostringstream output;
  output << "[";
  for (std::size_t index = 0; index < diagnostics.size(); ++index) {
    if (index) output << ",";
    output << diagnostics[index];
  }
  output << "]";
  return output.str();
}

std::string test_connection_response(const ConnectorRequest& request, const CreoRuntimeProvider& provider) {
  const auto probe = provider.probe_runtime();
  return connector_response_prefix(request, "testConnection", probe.running)
    + "\"diagnostics\":" + diagnostics_json(probe) + ","
    + "\"status\":\"" + (probe.running ? "ready" : "partial") + "\","
    + "\"summary\":\"" + (probe.running
      ? "Creo native bridge is attached to local process evidence."
      : "Creo native bridge is running; no Creo process was detected.") + "\"}";
}

std::string discover_sources_response(const ConnectorRequest& request, const CreoRuntimeProvider& provider) {
  return connector_response_prefix(request, "discoverSources", true)
    + "\"diagnostics\":[],\"sources\":" + provider.source_refs_json() + "}";
}

std::string inspect_schema_response(const ConnectorRequest& request, const CreoRuntimeProvider& provider) {
  return connector_response_prefix(request, "inspectSchema", true)
    + "\"diagnostics\":[],"
    + "\"schema\":" + provider.schema_json_for(request.object_ref) + ","
    + "\"rowCount\":1}";
}

std::string preview_records_response(const ConnectorRequest& request, const CreoRuntimeProvider& provider) {
  const std::string rows = provider.rows_json_for(request.object_ref);
  const auto row_count = static_cast<int>(std::count(rows.begin(), rows.end(), '[')) - 1;
  return connector_response_prefix(request, "previewRecords", true)
    + "\"diagnostics\":" + provider.preview_diagnostics_json_for(request.object_ref) + ","
    + "\"fields\":" + provider.schema_json_for(request.object_ref) + ","
    + "\"rows\":" + rows + ","
    + "\"rowCount\":" + std::to_string(row_count < 0 ? 0 : row_count) + ","
    + "\"masked\":true}";
}

std::string plan_sync_response(const ConnectorRequest& request, const CreoRuntimeProvider& provider) {
  return connector_response_prefix(request, "planSync", true)
    + "\"diagnostics\":[],\"plans\":" + provider.sync_plans_json() + "}";
}

bool live_writeback_enabled() {
  const char* live = std::getenv("CREO_CONNECTOR_ENABLE_WRITEBACK");
  return live != nullptr && (std::string(live) == "1" || std::string(live) == "true");
}

std::string writeback_response(const ConnectorRequest& request, const CreoRuntimeProvider& provider) {
  const bool completed = request.dry_run || live_writeback_enabled();
  const std::string write = provider.writeback_result_json(request, completed);
  const bool write_completed = write.find("\"status\":\"completed\"") != std::string::npos;
  return connector_response_prefix(request, "writeBackRecords", write_completed)
    + "\"diagnostics\":[],"
    + "\"action\":\"" + json_escape(request.action) + "\","
    + "\"dryRun\":" + (request.dry_run ? "true" : "false") + ","
    + "\"writes\":[" + write + "]}";
}

}  // namespace

std::string dispatch_connector_request(const ConnectorRequest& request, const CreoRuntimeProvider& provider) {
  if (request.operation == "testConnection") return test_connection_response(request, provider);
  if (request.operation == "discoverSources") return discover_sources_response(request, provider);
  if (request.operation == "inspectSchema") return inspect_schema_response(request, provider);
  if (request.operation == "previewRecords") return preview_records_response(request, provider);
  if (request.operation == "planSync") return plan_sync_response(request, provider);
  if (request.operation == "writeBackRecords") return writeback_response(request, provider);
  return unsupported_operation_response(request);
}

std::string dispatch_connector_request(const ConnectorRequest& request) {
  const ScaffoldCreoRuntimeProvider provider;
  return dispatch_connector_request(request, provider);
}

}  // namespace creo_bridge
