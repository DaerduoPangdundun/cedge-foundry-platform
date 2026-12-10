import { type CadTask, type CadTaskDraft, type CadTaskScope, type CadTaskTemplate } from "./types";
import { record, text } from "./value";

export function cadDraftSupported(draft:Pick<CadTaskDraft,"task"|"scope">){return draft.scope==="document_page"?draft.task==="evidence":taskScopes(draft.task).includes(draft.scope);}

export function readTaskTemplates(value:unknown):CadTaskTemplate[]{const state=record(value);if(!Object.keys(state).length)return[];
  if(state.kind!=="cad-task-templates.v1"||!Array.isArray(state.items)||state.items.length>24)throw new Error("Invalid saved task templates.");
  const items=state.items.map(value=>{const item=record(value),draft=record(item.draft);if(!text(item.id)||text(item.id).length>80||!text(item.name).trim()||text(item.name).length>120||typeof item.favorite!=="boolean"||!Number.isFinite(Date.parse(text(item.updatedAt)))||!["candidates","measurements","evidence"].includes(text(draft.task))||!cadDraftSupported(draft as CadTaskDraft)
    ||[["layer",256],["textFilter",512],["reviewNote",4000],["outputName",120]].some(([field,limit])=>typeof draft[String(field)]!=="string"||text(draft[String(field)]).length>Number(limit)))throw new Error("Invalid saved task template.");return item as CadTaskTemplate;});
  if(new Set(items.map(item=>item.id)).size!==items.length)throw new Error("Duplicate saved task templates.");return items;
}

export function taskTemplatesValue(items:CadTaskTemplate[]){return {kind:"cad-task-templates.v1",items:readTaskTemplates({kind:"cad-task-templates.v1",items})};}

export function taskScopes(task: CadTask): Array<Exclude<CadTaskScope,"document_page">> {
  return task === "candidates" ? ["all", "length", "area", "symbols", "components", "electrical_schematic", "electrical_parts_list"]
    : task === "measurements" ? ["measure_length", "measure_area", "measure_count"] : ["segments", "annotations", "dimensions", "text", "layerRecords", "polygons"];
}

export function cadTaskInput(draft: CadTaskDraft): Record<string, unknown> {
  if(draft.scope==="document_page")throw new Error("Document pages use the published drawing document capability.");
  if (!taskScopes(draft.task).includes(draft.scope)) throw new Error("Choose a supported task scope.");
  if (draft.task === "candidates") return {operation: "boq_candidates",
    candidateSource: draft.scope === "electrical_schematic" ? "electrical_schematic" : draft.scope === "electrical_parts_list" ? "electrical_parts_list" : draft.scope === "symbols" ? "takeoff_summary" : draft.scope === "components" ? "radial_geometry_candidates" : "all_supported",
    ...(draft.scope === "length" ? {quantityUnit: "m"} : draft.scope === "area" ? {quantityUnit: "m²"} : {})};
  // Free text is a human review note, never an unsupported CAD classification instruction.
  return {...(draft.task === "measurements" ? {operation: "measure", metricKind: draft.scope.replace("measure_", "")}
    : {operation: "query_evidence", table: draft.scope === "polygons" ? "entities" : draft.scope === "segments" ? "spec_segments" : draft.scope === "annotations" ? "annotation_specs" : draft.scope === "dimensions" ? "dimensions" : draft.scope === "text" ? "texts" : "layers",
      ...(draft.scope === "polygons" ? {entityType: "MPOLYGON"} : {}),
      ...((draft.scope === "annotations" || draft.scope === "text") && draft.textFilter.trim() ? {textContains: draft.textFilter.trim()} : {})}),
    ...(draft.layer.trim() ? {layer: draft.layer.trim()} : {})};
}
