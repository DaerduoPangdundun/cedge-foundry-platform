#include "creo_bridge/toolkit_provider.hpp"

#include <algorithm>
#include <sstream>
#include <string>
#include <vector>

#include "creo_bridge/process_probe.hpp"
#include "creo_bridge/toolkit_export.hpp"

#include <ProCore.h>
#include <ProAsmcomp.h>
#include <ProMdl.h>
#include <ProModelitem.h>
#include <ProParameter.h>
#include <ProFeatType.h>
#include <ProSolid.h>
#include <ProToolkit.h>
#include <ProUtil.h>

namespace creo_bridge {
namespace {

struct ToolkitSession {
  ProProcessHandle handle{};
  ProBoolean random_choice{PRO_B_FALSE};
  ProError connect_status{PRO_TK_GENERAL_ERROR};

  ToolkitSession() {
    char session_id[] = "";
    char text_path[] = "";
    connect_status = ProEngineerConnect(
      session_id,
      nullptr,
      nullptr,
      text_path,
      PRO_B_TRUE,
      10,
      &random_choice,
      &handle
    );
  }

  ~ToolkitSession() {
    if (connect_status == PRO_TK_NO_ERROR) {
      (void)ProEngineerDisconnect(&handle, 5);
    }
  }

  ToolkitSession(const ToolkitSession&) = delete;
  ToolkitSession& operator=(const ToolkitSession&) = delete;

  bool connected() const {
    return connect_status == PRO_TK_NO_ERROR;
  }
};

std::string toolkit_status_code(ProError error) {
  switch (error) {
    case PRO_TK_NO_ERROR:
      return "PRO_TK_NO_ERROR";
    case PRO_TK_E_NOT_FOUND:
      return "PRO_TK_E_NOT_FOUND";
    case PRO_TK_BAD_INPUTS:
      return "PRO_TK_BAD_INPUTS";
    case PRO_TK_BAD_CONTEXT:
      return "PRO_TK_BAD_CONTEXT";
    case PRO_TK_GENERAL_ERROR:
      return "PRO_TK_GENERAL_ERROR";
    case PRO_TK_APP_CREO_BARRED:
      return "PRO_TK_APP_CREO_BARRED";
    default:
      return "PRO_TK_" + std::to_string(static_cast<int>(error));
  }
}

std::string narrow_wstring(wchar_t* value) {
  char buffer[PRO_LINE_SIZE] = {};
  ProWstringToString(buffer, value);
  return buffer;
}

std::string model_type_name(ProMdlType type) {
  switch (type) {
    case PRO_MDL_PART:
      return "part";
    case PRO_MDL_ASSEMBLY:
      return "assembly";
    case PRO_MDL_DRAWING:
      return "drawing";
    default:
      return "model";
  }
}

std::string value_type_name(ProParamvalueType type) {
  switch (type) {
    case PRO_PARAM_DOUBLE:
      return "double";
    case PRO_PARAM_STRING:
      return "string";
    case PRO_PARAM_INTEGER:
      return "integer";
    case PRO_PARAM_BOOLEAN:
      return "boolean";
    case PRO_PARAM_NOTE_ID:
      return "note";
    case PRO_PARAM_VOID:
      return "void";
    case PRO_PARAM_NOT_SET:
      return "not_set";
    default:
      return "unknown";
  }
}

std::string parameter_name_from_request(const ConnectorRequest& request) {
  if (!request.parameter_name.empty()) return request.parameter_name;
  const std::string prefix = "parameters:active/";
  if (request.object_ref.find(prefix) == 0 && request.object_ref.size() > prefix.size()) {
    return request.object_ref.substr(prefix.size());
  }
  const auto slash = request.object_ref.find_last_of('/');
  if (request.object_ref.find("parameters:") == 0 && slash != std::string::npos && slash + 1 < request.object_ref.size()) {
    return request.object_ref.substr(slash + 1);
  }
  return "";
}

bool to_pro_name(const std::string& value, ProName output) {
  if (value.empty() || value.size() >= PRO_NAME_SIZE) return false;
  ProStringToWstring(output, const_cast<char*>(value.c_str()));
  return true;
}

std::string param_value_to_string(ProParamvalue* value) {
  ProParamvalueType type = PRO_PARAM_NOT_SET;
  if (ProParamvalueTypeGet(value, &type) != PRO_TK_NO_ERROR) {
    return "";
  }

  std::ostringstream out;
  switch (type) {
    case PRO_PARAM_DOUBLE: {
      double typed_value = 0;
      if (ProParamvalueValueGet(value, type, &typed_value) == PRO_TK_NO_ERROR) out << typed_value;
      break;
    }
    case PRO_PARAM_INTEGER:
    case PRO_PARAM_NOTE_ID: {
      int typed_value = 0;
      if (ProParamvalueValueGet(value, type, &typed_value) == PRO_TK_NO_ERROR) out << typed_value;
      break;
    }
    case PRO_PARAM_BOOLEAN: {
      short typed_value = 0;
      if (ProParamvalueValueGet(value, type, &typed_value) == PRO_TK_NO_ERROR) out << (typed_value ? "true" : "false");
      break;
    }
    case PRO_PARAM_STRING: {
      ProLine typed_value{};
      if (ProParamvalueValueGet(value, type, typed_value) == PRO_TK_NO_ERROR) out << narrow_wstring(typed_value);
      break;
    }
    default:
      break;
  }
  return out.str();
}

std::string double_to_string(double value) {
  std::ostringstream out;
  out << value;
  return out.str();
}

std::string mass_property_rows_json(ProMdl model) {
  ProMassProperty mass_property{};
  const ProError status = ProSolidMassPropertyGet(reinterpret_cast<ProSolid>(model), nullptr, &mass_property);
  if (status != PRO_TK_NO_ERROR) {
    const std::string detail = "ProSolidMassPropertyGet failed with " + toolkit_status_code(status);
    return "[[\"" + json_escape(detail) + "\",\"0\",\"error\",\"creo-toolkit\"]]";
  }

  return "["
    "[\"mass\",\"" + json_escape(double_to_string(mass_property.mass)) + "\",\"model\",\"creo-toolkit\"],"
    "[\"volume\",\"" + json_escape(double_to_string(mass_property.volume)) + "\",\"model\",\"creo-toolkit\"],"
    "[\"surface_area\",\"" + json_escape(double_to_string(mass_property.surface_area)) + "\",\"model\",\"creo-toolkit\"],"
    "[\"density\",\"" + json_escape(double_to_string(mass_property.density)) + "\",\"model\",\"creo-toolkit\"],"
    "[\"center_of_gravity_x\",\"" + json_escape(double_to_string(mass_property.center_of_gravity[0])) + "\",\"model\",\"creo-toolkit\"],"
    "[\"center_of_gravity_y\",\"" + json_escape(double_to_string(mass_property.center_of_gravity[1])) + "\",\"model\",\"creo-toolkit\"],"
    "[\"center_of_gravity_z\",\"" + json_escape(double_to_string(mass_property.center_of_gravity[2])) + "\",\"model\",\"creo-toolkit\"]"
    "]";
}

bool param_value_from_string(const std::string& raw, ProParamvalueType type, ProParamvalue* output, std::string* error) {
  try {
    switch (type) {
      case PRO_PARAM_DOUBLE: {
        const double value = std::stod(raw);
        return ProParamvalueSet(output, &value, type) == PRO_TK_NO_ERROR;
      }
      case PRO_PARAM_INTEGER:
      case PRO_PARAM_NOTE_ID: {
        const int value = std::stoi(raw);
        return ProParamvalueSet(output, &value, type) == PRO_TK_NO_ERROR;
      }
      case PRO_PARAM_BOOLEAN: {
        short value = 0;
        if (raw == "1" || raw == "true" || raw == "TRUE" || raw == "yes" || raw == "on") {
          value = 1;
        } else if (!(raw == "0" || raw == "false" || raw == "FALSE" || raw == "no" || raw == "off")) {
          if (error) *error = "Boolean parameter value must be true/false or 1/0.";
          return false;
        }
        return ProParamvalueSet(output, &value, type) == PRO_TK_NO_ERROR;
      }
      case PRO_PARAM_STRING: {
        ProLine value{};
        ProStringToWstring(value, const_cast<char*>(raw.c_str()));
        return ProParamvalueSet(output, value, type) == PRO_TK_NO_ERROR;
      }
      default:
        if (error) *error = "Unsupported Creo parameter value type: " + value_type_name(type);
        return false;
    }
  } catch (const std::exception& exception) {
    if (error) *error = exception.what();
    return false;
  }
}

struct ParameterRows {
  std::vector<std::string> rows;
};

struct FeatureRows {
  std::vector<std::string> rows;
};

struct BomRows {
  struct Entry {
    std::string component;
    std::string material;
    std::string path;
    int quantity{0};
  };

  std::vector<Entry> entries;
};

struct BomVisitContext {
  BomRows* rows{nullptr};
  std::string path;
  int depth{0};
};

ProError collect_parameter(ProParameter* parameter, ProError status, ProAppData data) {
  if (status != PRO_TK_NO_ERROR || parameter == nullptr || data == nullptr) {
    return PRO_TK_NO_ERROR;
  }
  auto* rows = static_cast<ParameterRows*>(data);
  ProParamvalue value{};
  const ProError value_status = ProParameterScaledvalueGet(parameter, &value);
  if (value_status != PRO_TK_NO_ERROR) {
    rows->rows.push_back(
      "[\"" + json_escape(narrow_wstring(parameter->id)) + "\",\"" +
      json_escape(toolkit_status_code(value_status)) + "\",\"error\",\"false\"]"
    );
    return PRO_TK_NO_ERROR;
  }

  ProParamvalueType type = PRO_PARAM_NOT_SET;
  (void)ProParamvalueTypeGet(&value, &type);
  rows->rows.push_back(
    "[\"" + json_escape(narrow_wstring(parameter->id)) + "\",\"" +
    json_escape(param_value_to_string(&value)) + "\",\"" +
    json_escape(value_type_name(type)) + "\",\"true\"]"
  );
  return PRO_TK_NO_ERROR;
}

ProError collect_feature(ProFeature* feature, ProError status, ProAppData data) {
  if (status != PRO_TK_NO_ERROR || feature == nullptr || data == nullptr) {
    return PRO_TK_NO_ERROR;
  }
  auto* rows = static_cast<FeatureRows*>(data);
  ProMdlName display_name{};
  ProFeattype feature_type = 0;
  ProFeatStatus feature_status = PRO_FEAT_ACTIVE;
  const ProError name_status = ProFeatureMdltreeDisplaynameGet(reinterpret_cast<ProModelitem*>(feature), display_name);
  (void)ProFeatureTypeGet(feature, &feature_type);
  (void)ProFeatureStatusGet(feature, &feature_status);
  const std::string name = name_status == PRO_TK_NO_ERROR ? narrow_wstring(display_name) : "FEATURE_" + std::to_string(feature->id);
  const bool suppressed = (feature_status & PRO_FEAT_STAT_SUPPRESSED) != 0
    || (feature_status & PRO_FEAT_STAT_FAMTAB_SUPPRESSED) != 0
    || (feature_status & PRO_FEAT_STAT_SIMP_REP_SUPPRESSED) != 0
    || (feature_status & PRO_FEAT_STAT_PROG_SUPPRESSED) != 0;
  rows->rows.push_back(
    "[\"" + json_escape(std::to_string(feature->id)) + "\",\"" +
    json_escape(name) + "\",\"" +
    json_escape(std::to_string(feature_type)) + "\",\"" +
    (suppressed ? "true" : "false") + "\",\"" +
    json_escape("/ACTIVE_MODEL/" + name) + "\"]"
  );
  return PRO_TK_NO_ERROR;
}

std::string parameter_value_for_model(ProMdl model, const std::string& parameter_name) {
  ProModelitem owner{};
  if (ProMdlToModelitem(model, &owner) != PRO_TK_NO_ERROR) return "";
  ProName pro_name{};
  if (!to_pro_name(parameter_name, pro_name)) return "";
  ProParameter parameter{};
  if (ProParameterInit(&owner, pro_name, &parameter) != PRO_TK_NO_ERROR) return "";
  ProParamvalue value{};
  if (ProParameterScaledvalueGet(&parameter, &value) != PRO_TK_NO_ERROR) return "";
  return param_value_to_string(&value);
}

void add_bom_entry(BomRows* rows, const std::string& component, const std::string& material, const std::string& path) {
  if (rows == nullptr) return;
  for (auto& entry : rows->entries) {
    if (entry.component == component && entry.material == material) {
      entry.quantity += 1;
      return;
    }
  }
  rows->entries.push_back({ component, material, path, 1 });
}

std::string joined_bom_rows(const BomRows& rows) {
  std::ostringstream out;
  out << "[";
  for (std::size_t index = 0; index < rows.entries.size(); ++index) {
    const auto& entry = rows.entries[index];
    if (index) out << ",";
    out << "[\"" << (index + 1) << "\",\""
        << json_escape(entry.component) << "\",\""
        << entry.quantity << "\",\""
        << json_escape(entry.material) << "\",\""
        << json_escape(entry.path) << "\"]";
  }
  out << "]";
  return out.str();
}

ProError component_feature_filter(ProFeature* feature, ProAppData data) {
  (void)data;
  if (feature == nullptr) return PRO_TK_CONTINUE;
  ProFeattype feature_type = 0;
  if (ProFeatureTypeGet(feature, &feature_type) != PRO_TK_NO_ERROR) return PRO_TK_CONTINUE;
  return feature_type == PRO_FEAT_COMPONENT ? PRO_TK_NO_ERROR : PRO_TK_CONTINUE;
}

ProError collect_bom_component(ProFeature* feature, ProError status, ProAppData data) {
  if (status == PRO_TK_CONTINUE || feature == nullptr || data == nullptr) {
    return PRO_TK_NO_ERROR;
  }
  auto* context = static_cast<BomVisitContext*>(data);
  if (context->rows == nullptr) return PRO_TK_NO_ERROR;
  ProFeatStatus feature_status = PRO_FEAT_ACTIVE;
  (void)ProFeatureStatusGet(feature, &feature_status);
  const bool suppressed = (feature_status & PRO_FEAT_STAT_SUPPRESSED) != 0
    || (feature_status & PRO_FEAT_STAT_FAMTAB_SUPPRESSED) != 0
    || (feature_status & PRO_FEAT_STAT_SIMP_REP_SUPPRESSED) != 0
    || (feature_status & PRO_FEAT_STAT_PROG_SUPPRESSED) != 0;
  if (suppressed) return PRO_TK_NO_ERROR;

  ProMdl component_model = nullptr;
  const ProError model_status = ProAsmcompMdlGet(reinterpret_cast<ProAsmcomp*>(feature), &component_model);
  std::string component_name = "COMPONENT_" + std::to_string(feature->id);
  std::string material;
  ProMdlType component_type = PRO_MDL_PART;
  if (model_status == PRO_TK_NO_ERROR && component_model != nullptr) {
    ProName model_name{};
    if (ProMdlNameGet(component_model, model_name) == PRO_TK_NO_ERROR) {
      component_name = narrow_wstring(model_name);
    }
    (void)ProMdlTypeGet(component_model, &component_type);
    material = parameter_value_for_model(component_model, "PTC_MASTER_MATERIAL");
  }

  const std::string path = context->path + "/" + std::to_string(feature->id) + "/" + component_name;
  add_bom_entry(context->rows, component_name, material, path);
  if (model_status == PRO_TK_NO_ERROR && component_type == PRO_MDL_ASSEMBLY && context->depth < 8) {
    BomVisitContext child_context{ context->rows, path, context->depth + 1 };
    (void)ProSolidFeatVisit(
      reinterpret_cast<ProSolid>(component_model),
      collect_bom_component,
      component_feature_filter,
      &child_context
    );
  }
  return PRO_TK_NO_ERROR;
}

std::string joined_rows(const std::vector<std::string>& rows) {
  std::ostringstream out;
  out << "[";
  for (std::size_t index = 0; index < rows.size(); ++index) {
    if (index) out << ",";
    out << rows[index];
  }
  out << "]";
  return out.str();
}

bool current_model(const ToolkitSession& session, ProMdl* model, ProMdlType* type, std::string* name, std::string* diagnostic) {
  if (!session.connected()) {
    if (diagnostic) *diagnostic = "ProEngineerConnect failed with " + toolkit_status_code(session.connect_status);
    return false;
  }

  const ProError current_status = ProMdlCurrentGet(model);
  if (current_status != PRO_TK_NO_ERROR) {
    if (diagnostic) *diagnostic = "ProMdlCurrentGet failed with " + toolkit_status_code(current_status);
    return false;
  }

  ProName model_name{};
  const ProError name_status = ProMdlNameGet(*model, model_name);
  if (name_status == PRO_TK_NO_ERROR && name != nullptr) {
    *name = narrow_wstring(model_name);
  }

  const ProError type_status = ProMdlTypeGet(*model, type);
  if (type_status != PRO_TK_NO_ERROR) {
    if (diagnostic) *diagnostic = "ProMdlTypeGet failed with " + toolkit_status_code(type_status);
    return false;
  }

  return true;
}

bool active_model_item(const ToolkitSession& session, ProModelitem* owner, std::string* diagnostic) {
  ProMdl model = nullptr;
  ProMdlType type = PRO_MDL_PART;
  std::string name;
  if (!current_model(session, &model, &type, &name, diagnostic)) return false;
  const ProError owner_status = ProMdlToModelitem(model, owner);
  if (owner_status != PRO_TK_NO_ERROR) {
    if (diagnostic) *diagnostic = "ProMdlToModelitem failed with " + toolkit_status_code(owner_status);
    return false;
  }
  return true;
}

std::string regenerate_result_json(const ConnectorRequest& request, bool completed) {
  const std::string target = request.object_ref.empty() ? "results:regenerate" : request.object_ref;
  const ToolkitSession session;
  ProMdl model = nullptr;
  ProMdlType type = PRO_MDL_PART;
  std::string name = "ACTIVE_MODEL";
  std::string diagnostic;
  if (!current_model(session, &model, &type, &name, &diagnostic)) {
    return "{\"objectRef\":\"" + json_escape(target) + "\",\"status\":\"blocked\",\"dryRun\":" + (request.dry_run ? "true" : "false") + ",\"detail\":\"" + json_escape(diagnostic) + "\",\"blockers\":[\"" + json_escape(diagnostic) + "\"]}";
  }
  if (type != PRO_MDL_PART && type != PRO_MDL_ASSEMBLY) {
    const std::string detail = "Creo Toolkit regeneration requires an active part or assembly model.";
    return "{\"objectRef\":\"" + json_escape(target) + "\",\"status\":\"blocked\",\"dryRun\":" + (request.dry_run ? "true" : "false") + ",\"detail\":\"" + json_escape(detail) + "\",\"blockers\":[\"" + json_escape(detail) + "\"]}";
  }
  if (request.dry_run) {
    return "{\"objectRef\":\"" + json_escape(target) + "\",\"status\":\"completed\",\"dryRun\":true,\"detail\":\"Creo Toolkit dry-run validated regeneration for active " + json_escape(model_type_name(type)) + " " + json_escape(name) + ".\",\"blockers\":[]}";
  }
  if (!completed) {
    return "{\"objectRef\":\"" + json_escape(target) + "\",\"status\":\"blocked\",\"dryRun\":false,\"detail\":\"Live Creo Toolkit regeneration requires CREO_CONNECTOR_ENABLE_WRITEBACK=true.\",\"blockers\":[\"Live Creo writeback is disabled.\"]}";
  }

  const int flags = PRO_REGEN_NO_RESOLVE_MODE | PRO_REGEN_UNDO_IF_FAIL;
  const ProError regen_status = ProSolidRegenerate(reinterpret_cast<ProSolid>(model), flags);
  if (regen_status != PRO_TK_NO_ERROR && regen_status != PRO_TK_UNATTACHED_FEATS) {
    const std::string detail = "ProSolidRegenerate failed with " + toolkit_status_code(regen_status);
    return "{\"objectRef\":\"" + json_escape(target) + "\",\"status\":\"blocked\",\"dryRun\":false,\"detail\":\"" + json_escape(detail) + "\",\"blockers\":[\"" + json_escape(detail) + "\"]}";
  }
  return "{\"objectRef\":\"" + json_escape(target) + "\",\"status\":\"completed\",\"dryRun\":false,\"detail\":\"Creo Toolkit regenerated active " + json_escape(model_type_name(type)) + " " + json_escape(name) + ".\",\"blockers\":[]}";
}

std::string export_result_json(const ConnectorRequest& request, bool completed) {
  std::string preflight_blocker;
  if (!toolkit_export_request_supported(request, &preflight_blocker)) {
    return preflight_blocker;
  }
  const ToolkitSession session;
  ProMdl model = nullptr;
  ProMdlType type = PRO_MDL_PART;
  std::string name = "ACTIVE_MODEL";
  std::string diagnostic;
  if (!current_model(session, &model, &type, &name, &diagnostic)) {
    return toolkit_export_unavailable_json(request, diagnostic);
  }
  return toolkit_export_result_json(request, completed, model, type, name);
}

}  // namespace

CreoProcessProbeResult ToolkitCreoRuntimeProvider::probe_runtime() const {
  auto probe = detect_creo_processes();
  const ToolkitSession session;
  if (session.connected()) {
    probe.running = true;
    probe.diagnostics.push_back("Pro/TOOLKIT connected to Creo via ProEngineerConnect.");
  } else {
    probe.diagnostics.push_back("Pro/TOOLKIT connection failed: " + toolkit_status_code(session.connect_status));
  }
  return probe;
}

std::string ToolkitCreoRuntimeProvider::source_refs_json() const {
  return R"([)"
    R"({"objectRef":"session:active","name":"Active Creo Toolkit session","type":"creo_session","description":"Live Pro/TOOLKIT connection to the local Creo session."},)"
    R"({"objectRef":"model:active","name":"Active model","type":"creo_model","description":"Current model from ProMdlCurrentGet."},)"
    R"({"objectRef":"parameters:active","name":"Model parameters","type":"creo_parameters","description":"Current model parameters from ProParameterVisit."},)"
    R"({"objectRef":"features:active","name":"Feature tree","type":"creo_features","description":"Current model feature tree from ProSolidFeatVisit."},)"
    R"({"objectRef":"bom:active","name":"Assembly BOM","type":"creo_bom","description":"Assembly bill of materials through the native bridge."},)"
    R"({"objectRef":"mass-properties:active","name":"Mass properties","type":"creo_mass_properties","description":"Live mass, volume, density, and center-of-gravity values."},)"
    R"({"objectRef":"exports:","name":"Governed exports","type":"creo_exports","description":"STEP, IGES, and STL export requests through the Toolkit bridge."},)"
    R"({"objectRef":"results:","name":"Derived results","type":"creo_results","description":"Generated exports and calculation result artifacts."})"
    R"(])";
}

std::string ToolkitCreoRuntimeProvider::schema_json_for(const std::string& object_ref) const {
  if (object_ref.find("parameters:") == 0) {
    return R"([{"name":"Name","type":"CHAR","origin":"Creo parameters","linked":4,"sourceField":"name"},{"name":"Value","type":"CHAR","origin":"Creo parameters","linked":4,"sourceField":"value"},{"name":"Type","type":"CHAR","origin":"Creo parameters","linked":3,"sourceField":"type"},{"name":"Writable","type":"BOOLEAN","origin":"Creo parameters","linked":1,"sourceField":"writable"}])";
  }
  if (object_ref.find("features:") == 0) {
    return R"([{"name":"Feature ID","type":"CHAR","origin":"Creo feature tree","linked":4,"sourceField":"featureId"},{"name":"Name","type":"CHAR","origin":"Creo feature tree","linked":4,"sourceField":"name"},{"name":"Type","type":"CHAR","origin":"Creo feature tree","linked":3,"sourceField":"type"},{"name":"Suppressed","type":"BOOLEAN","origin":"Creo feature tree","linked":2,"sourceField":"suppressed"},{"name":"Path","type":"CHAR","origin":"Creo feature tree","linked":1,"sourceField":"path"}])";
  }
  if (object_ref.find("bom:") == 0) {
    return R"([{"name":"Item","type":"CHAR","origin":"Creo BOM","linked":4,"sourceField":"item"},{"name":"Component","type":"CHAR","origin":"Creo BOM","linked":4,"sourceField":"component"},{"name":"Quantity","type":"DOUBLE","origin":"Creo BOM","linked":3,"sourceField":"quantity"},{"name":"Material","type":"CHAR","origin":"Creo BOM","linked":2,"sourceField":"material"},{"name":"Path","type":"CHAR","origin":"Creo BOM","linked":1,"sourceField":"path"}])";
  }
  if (object_ref.find("mass-properties:") == 0) {
    return R"([{"name":"Property","type":"CHAR","origin":"Creo mass properties","linked":4,"sourceField":"property"},{"name":"Value","type":"DOUBLE","origin":"Creo mass properties","linked":4,"sourceField":"value"},{"name":"Unit","type":"CHAR","origin":"Creo mass properties","linked":3,"sourceField":"unit"},{"name":"Source","type":"CHAR","origin":"Creo mass properties","linked":2,"sourceField":"source"}])";
  }
  if (object_ref.find("exports:") == 0 || object_ref.find("results:") == 0) {
    return R"([{"name":"Result ID","type":"CHAR","origin":"Creo derived results","linked":4,"sourceField":"resultId"},{"name":"Name","type":"CHAR","origin":"Creo derived results","linked":3,"sourceField":"name"},{"name":"Kind","type":"CHAR","origin":"Creo derived results","linked":2,"sourceField":"kind"},{"name":"Rows","type":"DOUBLE","origin":"Creo derived results","linked":2,"sourceField":"rows"},{"name":"Generated At","type":"DATETIME","origin":"Creo derived results","linked":1,"sourceField":"generatedAt"}])";
  }
  return R"([{"name":"Model Name","type":"CHAR","origin":"Creo active model","linked":4,"sourceField":"modelName"},{"name":"Model Type","type":"CHAR","origin":"Creo active model","linked":3,"sourceField":"modelType"},{"name":"File Path","type":"CHAR","origin":"Creo active model","linked":2,"sourceField":"filePath"}])";
}

std::string ToolkitCreoRuntimeProvider::rows_json_for(const std::string& object_ref) const {
  const ToolkitSession session;
  ProMdl model = nullptr;
  ProMdlType type = PRO_MDL_PART;
  std::string name = "ACTIVE_MODEL";
  std::string diagnostic;
  if (!current_model(session, &model, &type, &name, &diagnostic)) {
    return "[[\"" + json_escape(diagnostic) + "\",\"toolkit_error\",\"\"]]";
  }

  if (object_ref.find("parameters:") == 0) {
    ProModelitem owner{};
    const ProError owner_status = ProMdlToModelitem(model, &owner);
    if (owner_status != PRO_TK_NO_ERROR) {
      return "[[\"ProMdlToModelitem failed\",\"" + json_escape(toolkit_status_code(owner_status)) + "\",\"error\",\"false\"]]";
    }

    ParameterRows rows;
    const ProError visit_status = ProParameterVisit(&owner, nullptr, collect_parameter, &rows);
    if (visit_status != PRO_TK_NO_ERROR && visit_status != PRO_TK_E_NOT_FOUND) {
      return "[[\"ProParameterVisit failed\",\"" + json_escape(toolkit_status_code(visit_status)) + "\",\"error\",\"false\"]]";
    }
    if (rows.rows.empty()) {
      return "[]";
    }
    return joined_rows(rows.rows);
  }

  if (object_ref.find("mass-properties:") == 0) {
    return mass_property_rows_json(model);
  }

  if (object_ref.find("exports:") == 0) {
    return R"([)"
      R"(["result:export-step","STEP export","export_format","1","2026-06-25T00:00:00.000Z"],)"
      R"(["result:export-iges","IGES export","export_format","1","2026-06-25T00:00:00.000Z"],)"
      R"(["result:export-stl","STL export","export_format","1","2026-06-25T00:00:00.000Z"])"
      R"(])";
  }

  if (object_ref.find("results:") == 0) {
    return R"([)"
      R"(["result:model-snapshot","Active model snapshot","sample_table","1","2026-06-25T00:00:00.000Z"],)"
      R"(["result:mass-properties","Mass properties","profile_summary","7","2026-06-25T00:00:00.000Z"],)"
      R"(["result:regenerate","Regeneration request","compute_operation","1","2026-06-25T00:00:00.000Z"],)"
      R"(["result:export-step","STEP export","export_format","1","2026-06-25T00:00:00.000Z"],)"
      R"(["result:export-iges","IGES export","export_format","1","2026-06-25T00:00:00.000Z"],)"
      R"(["result:export-stl","STL export","export_format","1","2026-06-25T00:00:00.000Z"])"
      R"(])";
  }

  if (object_ref.find("bom:") == 0) {
    if (type != PRO_MDL_ASSEMBLY) return "[]";
    BomRows rows;
    BomVisitContext context{ &rows, "/ACTIVE_ASSEMBLY/" + name, 0 };
    const ProError visit_status = ProSolidFeatVisit(
      reinterpret_cast<ProSolid>(model),
      collect_bom_component,
      component_feature_filter,
      &context
    );
    if (visit_status != PRO_TK_NO_ERROR && visit_status != PRO_TK_E_NOT_FOUND) {
      return "[[\"ProSolidFeatVisit failed\",\"" + json_escape(toolkit_status_code(visit_status)) + "\",\"0\",\"error\",\"\"]]";
    }
    return joined_bom_rows(rows);
  }

  if (object_ref.find("features:") == 0) {
    FeatureRows rows;
    const ProError visit_status = ProSolidFeatVisit(reinterpret_cast<ProSolid>(model), collect_feature, nullptr, &rows);
    if (visit_status != PRO_TK_NO_ERROR && visit_status != PRO_TK_E_NOT_FOUND) {
      return "[[\"ProSolidFeatVisit failed\",\"" + json_escape(toolkit_status_code(visit_status)) + "\",\"error\",\"false\",\"\"]]";
    }
    return joined_rows(rows.rows);
  }

  return "[[\"" + json_escape(name) + "\",\"" + json_escape(model_type_name(type)) + "\",\"creo-toolkit://active\"]]";
}

std::string ToolkitCreoRuntimeProvider::preview_diagnostics_json_for(const std::string& object_ref) const {
  if (object_ref.find("bom:") != 0) return "[]";

  const ToolkitSession session;
  ProMdl model = nullptr;
  ProMdlType type = PRO_MDL_PART;
  std::string name = "ACTIVE_MODEL";
  std::string diagnostic;
  if (!current_model(session, &model, &type, &name, &diagnostic)) {
    return "[{\"severity\":\"warning\",\"code\":\"creo.toolkit.bom.unavailable\",\"message\":\"" + json_escape(diagnostic) + "\"}]";
  }
  if (type != PRO_MDL_ASSEMBLY) {
    return "[{\"severity\":\"warning\",\"code\":\"creo.toolkit.bom.requires_assembly\",\"message\":\"Active Creo model " + json_escape(name) + " is a " + json_escape(model_type_name(type)) + "; BOM preview requires an active assembly model.\"}]";
  }
  return "[]";
}

std::string ToolkitCreoRuntimeProvider::sync_plans_json() const {
  return R"([)"
    R"({"syncId":"sync-creo-model-structure","sourceId":"source-ptc-creo-local-session","name":"Creo model structure snapshot","mode":"manual","target":"Creo model tree","objectRefs":["model:active","features:active"],"blockers":[]},)"
    R"({"syncId":"sync-creo-parameters","sourceId":"source-ptc-creo-local-session","name":"Creo parameter snapshot","mode":"manual","target":"Creo model parameters","objectRefs":["parameters:active"],"blockers":[]},)"
    R"({"syncId":"sync-creo-bom","sourceId":"source-ptc-creo-local-session","name":"Creo BOM snapshot","mode":"manual","target":"Creo assembly BOM","objectRefs":["bom:active"],"blockers":[]},)"
    R"({"syncId":"sync-creo-derived-results","sourceId":"source-ptc-creo-local-session","name":"Creo derived result snapshot","mode":"manual","target":"Creo derived artifacts","objectRefs":["mass-properties:active","exports:","results:"],"blockers":[]})"
    R"(])";
}

std::string ToolkitCreoRuntimeProvider::writeback_result_json(const ConnectorRequest& request, bool completed) const {
  if (request.action == "export" || request.object_ref.find("exports:") == 0) {
    return export_result_json(request, completed);
  }
  if (request.action == "compute" && (request.object_ref.empty() || request.object_ref.find("results:regenerate") == 0 || request.object_ref.find("model:") == 0)) {
    return regenerate_result_json(request, completed);
  }
  const std::string parameter_name = parameter_name_from_request(request);
  const std::string target = parameter_name.empty() ? "parameters:active" : "parameters:active/" + parameter_name;
  if (request.action != "update") {
    return "{\"objectRef\":\"" + json_escape(target) + "\",\"status\":\"blocked\",\"dryRun\":" + (request.dry_run ? "true" : "false") + ",\"detail\":\"Only update parameter writeback is supported by the Toolkit provider.\",\"blockers\":[\"Unsupported Creo Toolkit writeback action.\"]}";
  }
  if (parameter_name.empty()) {
    return std::string("{\"objectRef\":\"parameters:active\",\"status\":\"blocked\",\"dryRun\":") + (request.dry_run ? "true" : "false") + ",\"detail\":\"Creo Toolkit writeback requires parameterName or parameters:active/<name>.\",\"blockers\":[\"Missing parameter target.\"]}";
  }
  if (!request.dry_run && request.value.empty()) {
    return "{\"objectRef\":\"" + json_escape(target) + "\",\"status\":\"blocked\",\"dryRun\":false,\"detail\":\"Live Creo Toolkit writeback requires a value field.\",\"blockers\":[\"Missing writeback value.\"]}";
  }

  const ToolkitSession session;
  ProModelitem owner{};
  std::string diagnostic;
  if (!active_model_item(session, &owner, &diagnostic)) {
    return "{\"objectRef\":\"" + json_escape(target) + "\",\"status\":\"blocked\",\"dryRun\":" + (request.dry_run ? "true" : "false") + ",\"detail\":\"" + json_escape(diagnostic) + "\",\"blockers\":[\"" + json_escape(diagnostic) + "\"]}";
  }

  ProName pro_name{};
  if (!to_pro_name(parameter_name, pro_name)) {
    return "{\"objectRef\":\"" + json_escape(target) + "\",\"status\":\"blocked\",\"dryRun\":" + (request.dry_run ? "true" : "false") + ",\"detail\":\"Invalid Creo parameter name.\",\"blockers\":[\"Invalid parameter name.\"]}";
  }

  ProParameter parameter{};
  const ProError init_status = ProParameterInit(&owner, pro_name, &parameter);
  if (init_status != PRO_TK_NO_ERROR) {
    const std::string detail = "ProParameterInit failed with " + toolkit_status_code(init_status);
    return "{\"objectRef\":\"" + json_escape(target) + "\",\"status\":\"blocked\",\"dryRun\":" + (request.dry_run ? "true" : "false") + ",\"detail\":\"" + json_escape(detail) + "\",\"blockers\":[\"" + json_escape(detail) + "\"]}";
  }

  ProParamvalue current_value{};
  const ProError current_status = ProParameterScaledvalueGet(&parameter, &current_value);
  if (current_status != PRO_TK_NO_ERROR) {
    const std::string detail = "ProParameterScaledvalueGet failed with " + toolkit_status_code(current_status);
    return "{\"objectRef\":\"" + json_escape(target) + "\",\"status\":\"blocked\",\"dryRun\":" + (request.dry_run ? "true" : "false") + ",\"detail\":\"" + json_escape(detail) + "\",\"blockers\":[\"" + json_escape(detail) + "\"]}";
  }

  ProParamvalueType type = PRO_PARAM_NOT_SET;
  (void)ProParamvalueTypeGet(&current_value, &type);
  const std::string current = param_value_to_string(&current_value);
  if (request.dry_run) {
    return "{\"objectRef\":\"" + json_escape(target) + "\",\"status\":\"completed\",\"dryRun\":true,\"detail\":\"Creo Toolkit dry-run validated parameter " + json_escape(parameter_name) + " (" + json_escape(value_type_name(type)) + ") current value " + json_escape(current) + ".\",\"blockers\":[]}";
  }
  if (!completed) {
    return "{\"objectRef\":\"" + json_escape(target) + "\",\"status\":\"blocked\",\"dryRun\":false,\"detail\":\"Live Creo Toolkit writeback requires CREO_CONNECTOR_ENABLE_WRITEBACK=true.\",\"blockers\":[\"Live Creo writeback is disabled.\"]}";
  }

  ProParamvalue next_value{};
  std::string value_error;
  if (!param_value_from_string(request.value, type, &next_value, &value_error)) {
    const std::string detail = value_error.empty() ? "Failed to coerce writeback value to Creo parameter type." : value_error;
    return "{\"objectRef\":\"" + json_escape(target) + "\",\"status\":\"blocked\",\"dryRun\":false,\"detail\":\"" + json_escape(detail) + "\",\"blockers\":[\"" + json_escape(detail) + "\"]}";
  }

  const ProError set_status = ProParameterScaledvalueSet(&parameter, &next_value, nullptr);
  if (set_status != PRO_TK_NO_ERROR) {
    const std::string detail = "ProParameterScaledvalueSet failed with " + toolkit_status_code(set_status);
    return "{\"objectRef\":\"" + json_escape(target) + "\",\"status\":\"blocked\",\"dryRun\":false,\"detail\":\"" + json_escape(detail) + "\",\"blockers\":[\"" + json_escape(detail) + "\"]}";
  }
  return "{\"objectRef\":\"" + json_escape(target) + "\",\"status\":\"completed\",\"dryRun\":false,\"detail\":\"Creo Toolkit updated parameter " + json_escape(parameter_name) + " from " + json_escape(current) + " to " + json_escape(request.value) + ".\",\"blockers\":[]}";
}

}  // namespace creo_bridge
