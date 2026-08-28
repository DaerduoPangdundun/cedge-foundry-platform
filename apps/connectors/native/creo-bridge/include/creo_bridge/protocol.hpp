#pragma once

#include <string>

namespace creo_bridge {

struct ConnectorRequest {
  std::string raw_json;
  std::string connector_id;
  std::string source_type_id;
  std::string operation;
  std::string object_ref;
  std::string action;
  std::string parameter_name;
  std::string format;
  std::string output_path;
  std::string value;
  bool dry_run;
};

std::string json_escape(const std::string& value);
std::string json_string_field_or(const std::string& json, const std::string& field, const std::string& fallback);
bool json_bool_field_or(const std::string& json, const std::string& field, bool fallback);
ConnectorRequest parse_connector_request(const std::string& raw_json);
std::string connector_response_prefix(const ConnectorRequest& request, const std::string& operation, bool ok);
std::string unsupported_operation_response(const ConnectorRequest& request);

}  // namespace creo_bridge
