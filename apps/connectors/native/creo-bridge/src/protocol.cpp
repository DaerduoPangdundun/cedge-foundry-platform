#include "creo_bridge/protocol.hpp"

#include <regex>
#include <sstream>

namespace creo_bridge {

std::string json_escape(const std::string& value) {
  std::ostringstream escaped;
  for (const char ch : value) {
    switch (ch) {
      case '"': escaped << "\\\""; break;
      case '\\': escaped << "\\\\"; break;
      case '\b': escaped << "\\b"; break;
      case '\f': escaped << "\\f"; break;
      case '\n': escaped << "\\n"; break;
      case '\r': escaped << "\\r"; break;
      case '\t': escaped << "\\t"; break;
      default:
        if (static_cast<unsigned char>(ch) < 0x20) {
          escaped << "\\u00";
          const char* hex = "0123456789abcdef";
          escaped << hex[(ch >> 4) & 0x0f] << hex[ch & 0x0f];
        } else {
          escaped << ch;
        }
    }
  }
  return escaped.str();
}

std::string json_string_field_or(const std::string& json, const std::string& field, const std::string& fallback) {
  const std::regex pattern("\"" + field + "\"\\s*:\\s*\"([^\"]*)\"");
  std::smatch match;
  if (std::regex_search(json, match, pattern) && match.size() > 1) {
    return match[1].str();
  }
  return fallback;
}

bool json_bool_field_or(const std::string& json, const std::string& field, bool fallback) {
  const std::regex pattern("\"" + field + "\"\\s*:\\s*(true|false)");
  std::smatch match;
  if (std::regex_search(json, match, pattern) && match.size() > 1) {
    return match[1].str() == "true";
  }
  return fallback;
}

ConnectorRequest parse_connector_request(const std::string& raw_json) {
  return ConnectorRequest{
    raw_json,
    json_string_field_or(raw_json, "connectorId", "platform.creo"),
    json_string_field_or(raw_json, "sourceTypeId", "ptc-creo"),
    json_string_field_or(raw_json, "operation", "testConnection"),
    json_string_field_or(raw_json, "objectRef", "model:active"),
    json_string_field_or(raw_json, "action", "update"),
    json_string_field_or(raw_json, "parameterName", json_string_field_or(raw_json, "name", "")),
    json_string_field_or(raw_json, "format", ""),
    json_string_field_or(raw_json, "outputPath", json_string_field_or(raw_json, "path", "")),
    json_string_field_or(raw_json, "value", ""),
    json_bool_field_or(raw_json, "dryRun", true)
  };
}

std::string connector_response_prefix(const ConnectorRequest& request, const std::string& operation, bool ok) {
  return std::string("{")
    + "\"ok\":" + (ok ? "true" : "false") + ","
    + "\"kind\":\"data_connection_connector_response\","
    + "\"generatedAt\":\"2026-06-25T00:00:00.000Z\","
    + "\"connectorId\":\"" + json_escape(request.connector_id) + "\","
    + "\"sourceTypeId\":\"" + json_escape(request.source_type_id) + "\","
    + "\"operation\":\"" + json_escape(operation) + "\",";
}

std::string unsupported_operation_response(const ConnectorRequest& request) {
  return connector_response_prefix(request, request.operation, false)
    + "\"diagnostics\":[{\"severity\":\"error\",\"code\":\"creo.operation.unsupported\",\"message\":\"Unsupported Creo bridge operation.\"}]}";
}

}  // namespace creo_bridge
