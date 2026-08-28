#include "creo_bridge/scaffold_provider.hpp"

#include "creo_bridge/process_probe.hpp"

namespace creo_bridge {

CreoProcessProbeResult ScaffoldCreoRuntimeProvider::probe_runtime() const {
  return detect_creo_processes();
}

std::string ScaffoldCreoRuntimeProvider::source_refs_json() const {
  return R"([)"
    R"({"objectRef":"session:active","name":"Active Creo session","type":"creo_session","description":"Detected Creo session boundary from the C++ bridge."},)"
    R"({"objectRef":"model:active","name":"Active model","type":"creo_model","description":"Active part, assembly, or drawing model."},)"
    R"({"objectRef":"parameters:active","name":"Model parameters","type":"creo_parameters","description":"Governed read/write parameter surface."},)"
    R"({"objectRef":"features:active","name":"Feature tree","type":"creo_features","description":"Active model feature outline and suppressed-state metadata."},)"
    R"({"objectRef":"bom:active","name":"Assembly BOM","type":"creo_bom","description":"Active assembly bill of materials."},)"
    R"({"objectRef":"mass-properties:active","name":"Mass properties","type":"creo_mass_properties","description":"Derived mass, volume, and profile values."},)"
    R"({"objectRef":"exports:","name":"Governed exports","type":"creo_exports","description":"STEP, IGES, and STL export requests through the native bridge."},)"
    R"({"objectRef":"results:","name":"Derived results","type":"creo_results","description":"Generated exports and calculation result artifacts."})"
    R"(])";
}

std::string ScaffoldCreoRuntimeProvider::schema_json_for(const std::string& object_ref) const {
  if (object_ref.find("parameters:") == 0) {
    return R"([{"name":"Name","type":"CHAR","origin":"Creo parameters","linked":4,"sourceField":"name"},{"name":"Value","type":"CHAR","origin":"Creo parameters","linked":4,"sourceField":"value"},{"name":"Type","type":"CHAR","origin":"Creo parameters","linked":3,"sourceField":"type"},{"name":"Writable","type":"BOOLEAN","origin":"Creo parameters","linked":1,"sourceField":"writable"}])";
  }
  if (object_ref.find("features:") == 0) {
    return R"([{"name":"Feature ID","type":"CHAR","origin":"Creo feature tree","linked":4,"sourceField":"featureId"},{"name":"Name","type":"CHAR","origin":"Creo feature tree","linked":4,"sourceField":"name"},{"name":"Type","type":"CHAR","origin":"Creo feature tree","linked":3,"sourceField":"type"},{"name":"Suppressed","type":"BOOLEAN","origin":"Creo feature tree","linked":2,"sourceField":"suppressed"},{"name":"Path","type":"CHAR","origin":"Creo feature tree","linked":1,"sourceField":"path"}])";
  }
  if (object_ref.find("bom:") == 0) {
    return R"([{"name":"Item","type":"CHAR","origin":"Creo BOM","linked":4,"sourceField":"item"},{"name":"Component","type":"CHAR","origin":"Creo BOM","linked":4,"sourceField":"component"},{"name":"Quantity","type":"DOUBLE","origin":"Creo BOM","linked":3,"sourceField":"quantity"}])";
  }
  if (object_ref.find("mass-properties:") == 0) {
    return R"([{"name":"Property","type":"CHAR","origin":"Creo mass properties","linked":4,"sourceField":"property"},{"name":"Value","type":"DOUBLE","origin":"Creo mass properties","linked":4,"sourceField":"value"},{"name":"Unit","type":"CHAR","origin":"Creo mass properties","linked":3,"sourceField":"unit"},{"name":"Source","type":"CHAR","origin":"Creo mass properties","linked":2,"sourceField":"source"}])";
  }
  if (object_ref.find("exports:") == 0 || object_ref.find("results:") == 0) {
    return R"([{"name":"Result ID","type":"CHAR","origin":"Creo derived results","linked":4,"sourceField":"resultId"},{"name":"Name","type":"CHAR","origin":"Creo derived results","linked":3,"sourceField":"name"},{"name":"Kind","type":"CHAR","origin":"Creo derived results","linked":2,"sourceField":"kind"},{"name":"Rows","type":"DOUBLE","origin":"Creo derived results","linked":2,"sourceField":"rows"},{"name":"Generated At","type":"DATETIME","origin":"Creo derived results","linked":1,"sourceField":"generatedAt"}])";
  }
  return R"([{"name":"Model Name","type":"CHAR","origin":"Creo active model","linked":4,"sourceField":"modelName"},{"name":"Model Type","type":"CHAR","origin":"Creo active model","linked":3,"sourceField":"modelType"},{"name":"File Path","type":"CHAR","origin":"Creo active model","linked":2,"sourceField":"filePath"}])";
}

std::string ScaffoldCreoRuntimeProvider::rows_json_for(const std::string& object_ref) const {
  if (object_ref.find("parameters:") == 0) {
    return R"([["MATERIAL","AL6061","string","true"],["DESIGN_MASS_KG","12.45","double","false"]])";
  }
  if (object_ref.find("features:") == 0) {
    return R"([["1","RIGHT","datum_plane","false","/ACTIVE_MODEL/RIGHT"],["3","TOP","datum_plane","false","/ACTIVE_MODEL/TOP"],["5","FRONT","datum_plane","false","/ACTIVE_MODEL/FRONT"]])";
  }
  if (object_ref.find("bom:") == 0) {
    return R"([["1","BASE_PLATE.PRT","1"],["2","BRACKET.PRT","4"]])";
  }
  if (object_ref.find("mass-properties:") == 0) {
    return R"([["mass","12.45","kg","creo-native-bridge"],["volume","4611.11","mm^3","creo-native-bridge"],["surface_area","2844.18","mm^2","creo-native-bridge"]])";
  }
  if (object_ref.find("exports:") == 0) {
    return R"([["result:export-step","STEP export","export_format","1","2026-06-25T00:00:00.000Z"],["result:export-iges","IGES export","export_format","1","2026-06-25T00:00:00.000Z"],["result:export-stl","STL export","export_format","1","2026-06-25T00:00:00.000Z"]])";
  }
  if (object_ref.find("results:") == 0) {
    return R"([["result:model-snapshot","Active model snapshot","sample_table","1","2026-06-25T00:00:00.000Z"],["result:export-step","STEP export","export_format","1","2026-06-25T00:00:00.000Z"],["result:export-iges","IGES export","export_format","1","2026-06-25T00:00:00.000Z"],["result:export-stl","STL export","export_format","1","2026-06-25T00:00:00.000Z"]])";
  }
  return R"([["ACTIVE_MODEL","assembly","creo-session://active"]])";
}

std::string ScaffoldCreoRuntimeProvider::sync_plans_json() const {
  return R"([)"
    R"({"syncId":"sync-creo-model-structure","sourceId":"source-ptc-creo-local-session","name":"Creo model structure snapshot","mode":"manual","target":"Creo model tree","objectRefs":["model:active","features:active"],"blockers":[]},)"
    R"({"syncId":"sync-creo-parameters","sourceId":"source-ptc-creo-local-session","name":"Creo parameter snapshot","mode":"manual","target":"Creo model parameters","objectRefs":["parameters:active"],"blockers":[]},)"
    R"({"syncId":"sync-creo-bom","sourceId":"source-ptc-creo-local-session","name":"Creo BOM snapshot","mode":"manual","target":"Creo assembly BOM","objectRefs":["bom:active"],"blockers":[]},)"
    R"({"syncId":"sync-creo-derived-results","sourceId":"source-ptc-creo-local-session","name":"Creo derived result snapshot","mode":"manual","target":"Creo derived artifacts","objectRefs":["mass-properties:active","exports:","results:"],"blockers":[]})"
    R"(])";
}

std::string ScaffoldCreoRuntimeProvider::writeback_result_json(const ConnectorRequest& request, bool completed) const {
  return std::string(R"({"objectRef":"parameters:active/MATERIAL","status":")")
    + (completed ? "completed" : "blocked")
    + "\",\"dryRun\":" + (request.dry_run ? "true" : "false") + ","
    + "\"detail\":\"" + (completed ? "Creo native bridge accepted the governed writeback scaffold." : "Live Creo writeback requires CREO_CONNECTOR_ENABLE_WRITEBACK=true.") + "\","
    + "\"blockers\":" + (completed ? "[]" : "[\"Live Creo writeback requires CREO_CONNECTOR_ENABLE_WRITEBACK=true.\"]") + "}";
}

}  // namespace creo_bridge
