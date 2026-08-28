#pragma once

#include <string>

#include "creo_bridge/protocol.hpp"
#include "creo_bridge/runtime_provider.hpp"

namespace creo_bridge {

std::string dispatch_connector_request(const ConnectorRequest& request, const CreoRuntimeProvider& provider);
std::string dispatch_connector_request(const ConnectorRequest& request);

}  // namespace creo_bridge
