#include <iostream>
#include <sstream>
#include <string>

#include "creo_bridge/protocol.hpp"
#include "creo_bridge/runtime.hpp"

#if defined(CREO_BRIDGE_WITH_TOOLKIT)
#include <cstdlib>

#include "creo_bridge/toolkit_provider.hpp"
#endif

namespace {

std::string read_stdin() {
  std::ostringstream buffer;
  buffer << std::cin.rdbuf();
  return buffer.str();
}

}  // namespace

int main(int argc, char** argv) {
  const std::string raw_request = read_stdin();
  if (raw_request.empty()) {
    std::cerr << "Expected connector request JSON on stdin.\n";
    return 2;
  }

  const auto request = creo_bridge::parse_connector_request(raw_request);
#if defined(CREO_BRIDGE_WITH_TOOLKIT)
  const char* provider = std::getenv("CREO_BRIDGE_PROVIDER");
  if (provider != nullptr && std::string(provider) == "toolkit") {
    const creo_bridge::ToolkitCreoRuntimeProvider toolkit_provider;
    std::cout << creo_bridge::dispatch_connector_request(request, toolkit_provider);
    return 0;
  }
#endif
  std::cout << creo_bridge::dispatch_connector_request(request);

  (void)argc;
  (void)argv;
  return 0;
}
