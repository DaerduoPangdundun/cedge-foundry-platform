#include "creo_bridge/toolkit_export.hpp"

#include <algorithm>
#include <cctype>
#include <string>

#include <ProArray.h>
#include <ProToolkit.h>
#include <ProUtil.h>

namespace creo_bridge {
namespace {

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

std::string lower_copy(std::string value) {
  std::transform(value.begin(), value.end(), value.begin(), [](unsigned char ch) {
    return static_cast<char>(std::tolower(ch));
  });
  return value;
}

std::string export_format_from_request(const ConnectorRequest& request) {
  if (!request.format.empty()) return lower_copy(request.format);
  const std::string prefix = "exports:";
  if (request.object_ref.find(prefix) == 0 && request.object_ref.size() > prefix.size()) {
    return lower_copy(request.object_ref.substr(prefix.size()));
  }
  return "";
}

std::string export_target_from_request(const ConnectorRequest& request) {
  const std::string format = export_format_from_request(request);
  return format.empty() ? "exports:" : "exports:" + format;
}

std::string blocked_json(const ConnectorRequest& request, const std::string& target, const std::string& detail) {
  return "{\"objectRef\":\"" + json_escape(target) + "\",\"status\":\"blocked\",\"dryRun\":"
    + (request.dry_run ? "true" : "false")
    + ",\"detail\":\"" + json_escape(detail) + "\",\"blockers\":[\"" + json_escape(detail) + "\"]}";
}

enum class ToolkitExportApi {
  output_file,
  slice_file
};

struct ToolkitExportFormat {
  ProImportExportFile file_type{PRO_UNDEFINED_FILE};
  ToolkitExportApi api{ToolkitExportApi::output_file};
  std::string extension;
};

bool export_type_for_format(const std::string& format, ToolkitExportFormat* output) {
  const std::string normalized = lower_copy(format);
  if (normalized == "step" || normalized == "stp") {
    *output = { PRO_STEP_FILE, ToolkitExportApi::output_file, "stp" };
    return true;
  }
  if (normalized == "iges" || normalized == "igs") {
    *output = { PRO_IGES_3D_FILE, ToolkitExportApi::output_file, "igs" };
    return true;
  }
  if (normalized == "stl" || normalized == "stl-binary" || normalized == "stlb") {
    *output = { PRO_SLA_BINARY_FILE, ToolkitExportApi::slice_file, "stl" };
    return true;
  }
  if (normalized == "stl-ascii" || normalized == "stla") {
    *output = { PRO_SLA_ASCII_FILE, ToolkitExportApi::slice_file, "stl" };
    return true;
  }
  return false;
}

std::string filename_from_path(const std::string& path) {
  const auto slash = path.find_last_of("/\\");
  if (slash == std::string::npos) return path;
  return path.substr(slash + 1);
}

std::string directory_from_path(const std::string& path) {
  const auto slash = path.find_last_of("/\\");
  if (slash == std::string::npos) return "";
  return path.substr(0, slash);
}

std::string default_export_filename(const std::string& model_name, const std::string& extension) {
  return model_name + "." + extension;
}

bool to_pro_model_file_name(const std::string& value, ProMdlFileName output) {
  if (value.empty() || value.size() >= PRO_FILE_MDLNAME_SIZE) return false;
  ProStringToWstring(output, const_cast<char*>(value.c_str()));
  return true;
}

bool to_pro_path(const std::string& value, ProPath output) {
  if (value.empty() || value.size() >= PRO_PATH_SIZE) return false;
  ProStringToWstring(output, const_cast<char*>(value.c_str()));
  return true;
}

struct FacetQualityArray {
  double* values{nullptr};

  FacetQualityArray() = default;

  ~FacetQualityArray() {
    if (values != nullptr) {
      (void)ProArrayFree(reinterpret_cast<ProArray*>(&values));
    }
  }

  FacetQualityArray(const FacetQualityArray&) = delete;
  FacetQualityArray& operator=(const FacetQualityArray&) = delete;
};

bool default_facet_quality(FacetQualityArray* quality, std::string* error) {
  const ProError status = ProArrayAlloc(3, sizeof(double), 1, reinterpret_cast<ProArray*>(&quality->values));
  if (status != PRO_TK_NO_ERROR) {
    if (error) *error = "ProArrayAlloc failed with " + toolkit_status_code(status);
    return false;
  }

  quality->values[0] = 0.0;
  quality->values[1] = 0.0;
  quality->values[2] = 0.0;
  return true;
}

ProError export_model(
  ProMdl model,
  ProMdlFileName pro_file,
  const ToolkitExportFormat& format,
  int* export_number,
  std::string* diagnostic
) {
  if (format.api == ToolkitExportApi::slice_file) {
    FacetQualityArray quality;
    if (!default_facet_quality(&quality, diagnostic)) return PRO_TK_GENERAL_ERROR;
    const int flags = PRO_FACET_STEP_SIZE_DEFAULT
      | PRO_FACET_CHORD_HEIGHT_DEFAULT
      | PRO_FACET_ANGLE_CONTROL_DEFAULT;
    return ProIntfSliceFileWithOptionsMdlnameExport(
      model,
      pro_file,
      format.file_type,
      quality.values,
      flags,
      nullptr,
      nullptr
    );
  }

  return ProOutputFileMdlnameWrite(
    model,
    pro_file,
    format.file_type,
    nullptr,
    export_number,
    nullptr,
    nullptr
  );
}

}  // namespace

bool toolkit_export_request_supported(const ConnectorRequest& request, std::string* blocked_json_output) {
  ToolkitExportFormat export_format;
  if (export_type_for_format(export_format_from_request(request), &export_format)) {
    return true;
  }

  if (blocked_json_output) {
    const std::string detail = "Creo Toolkit export currently supports STEP, IGES, and STL.";
    *blocked_json_output = blocked_json(request, export_target_from_request(request), detail);
  }
  return false;
}

std::string toolkit_export_unavailable_json(const ConnectorRequest& request, const std::string& diagnostic) {
  return blocked_json(request, export_target_from_request(request), diagnostic);
}

std::string toolkit_export_result_json(
  const ConnectorRequest& request,
  bool completed,
  ProMdl model,
  ProMdlType type,
  const std::string& model_name
) {
  const std::string format = export_format_from_request(request);
  const std::string target = export_target_from_request(request);
  ToolkitExportFormat export_format;
  if (!export_type_for_format(format, &export_format)) {
    const std::string detail = "Creo Toolkit export currently supports STEP, IGES, and STL.";
    return blocked_json(request, target, detail);
  }
  if (type != PRO_MDL_PART && type != PRO_MDL_ASSEMBLY) {
    const std::string detail = "Creo Toolkit export requires an active part or assembly model.";
    return blocked_json(request, target, detail);
  }

  const std::string requested_file = filename_from_path(request.output_path);
  const std::string export_file = requested_file.empty() ? default_export_filename(model_name, export_format.extension) : requested_file;
  if (request.dry_run) {
    return "{\"objectRef\":\"" + json_escape(target) + "\",\"status\":\"completed\",\"dryRun\":true,\"detail\":\"Creo Toolkit dry-run validated " + json_escape(format) + " export for active " + json_escape(model_type_name(type)) + " " + json_escape(model_name) + " to " + json_escape(export_file) + ".\",\"blockers\":[]}";
  }
  if (!completed) {
    return "{\"objectRef\":\"" + json_escape(target) + "\",\"status\":\"blocked\",\"dryRun\":false,\"detail\":\"Live Creo Toolkit export requires CREO_CONNECTOR_ENABLE_WRITEBACK=true.\",\"blockers\":[\"Live Creo writeback is disabled.\"]}";
  }

  ProMdlFileName pro_file{};
  if (!to_pro_model_file_name(export_file, pro_file)) {
    const std::string detail = "Invalid Creo export file name.";
    return blocked_json(request, target, detail);
  }

  ProPath previous_dir{};
  bool restore_dir = false;
  const std::string requested_dir = directory_from_path(request.output_path);
  if (!requested_dir.empty()) {
    ProPath next_dir{};
    if (!to_pro_path(requested_dir, next_dir)) {
      const std::string detail = "Invalid Creo export directory path.";
      return blocked_json(request, target, detail);
    }
    if (ProDirectoryCurrentGet(previous_dir) == PRO_TK_NO_ERROR) {
      restore_dir = true;
    }
    const ProError dir_status = ProDirectoryChange(next_dir);
    if (dir_status != PRO_TK_NO_ERROR) {
      const std::string detail = "ProDirectoryChange failed with " + toolkit_status_code(dir_status);
      return blocked_json(request, target, detail);
    }
  }

  int export_number = 0;
  std::string export_diagnostic;
  const ProError export_status = export_model(model, pro_file, export_format, &export_number, &export_diagnostic);
  if (restore_dir) {
    (void)ProDirectoryChange(previous_dir);
  }
  if (export_status != PRO_TK_NO_ERROR) {
    const std::string detail = export_diagnostic.empty()
      ? "Creo Toolkit export failed with " + toolkit_status_code(export_status)
      : export_diagnostic;
    return blocked_json(request, target, detail);
  }

  return "{\"objectRef\":\"" + json_escape(target) + "\",\"status\":\"completed\",\"dryRun\":false,\"detail\":\"Creo Toolkit exported active " + json_escape(model_type_name(type)) + " " + json_escape(model_name) + " to " + json_escape(export_file) + ".\",\"blockers\":[]}";
}

}  // namespace creo_bridge
