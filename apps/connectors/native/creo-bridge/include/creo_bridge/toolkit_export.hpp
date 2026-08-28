#pragma once

#include <string>

#include "creo_bridge/protocol.hpp"

#include <ProMdl.h>

namespace creo_bridge {

bool toolkit_export_request_supported(const ConnectorRequest& request, std::string* blocked_json);
std::string toolkit_export_unavailable_json(const ConnectorRequest& request, const std::string& diagnostic);
std::string toolkit_export_result_json(
  const ConnectorRequest& request,
  bool completed,
  ProMdl model,
  ProMdlType type,
  const std::string& model_name
);

}  // namespace creo_bridge
