import {cadHvacTakeoffSchema,HVAC_MODEL,type CadHvacTakeoff,type HvacSourceSelection} from "./cad_hvac_takeoff.js";
import {nativePrimitiveVisibility,nativeSummaryVisibility} from "./native_quantity_visibility.js";
import {quantityAdd,quantityDecimal,quantityFormat} from "./quantity_decimal.js";
import {cadHvacHydronicRoles} from "./cad_hvac_english_pipes.js";

type LayerKind = "refrigerant" | "condensate" | "duct" | "equipment" | "outlet";
type Candidate = {name:string;kind:LayerKind};
type Line = CadHvacTakeoff["rows"][number];
const classification = {
  refrigerant:{family:"pipe",name:"冷媒管图线候选"},
  condensate:{family:"pipe",name:"冷凝水管图线候选"},
  duct:{family:"duct",name:"风管图形候选"},
  equipment:{family:"accessory",name:"设备图块候选"},
  outlet:{family:"outlet",name:"风口图块候选"},
} as const;

function layerKind(row:Record<string,string>):LayerKind|undefined {
  if(row.isOff==="true"||row.isFrozen==="true")return;
  const name = row.name?.normalize("NFKC").trim().toUpperCase();
  if (!name || name.includes("|")) return;
  const tokens = name.split(/[\s_.-]+/u);
  if (tokens.some(token=>["ANNO","ANNOTATION","TEXT","DIM","TAG","LABEL","SN","NOTE","LEGEND","DEMO","DEMOLITION","REMOVED"].includes(token)) ||
      /标注|标记|说明|图例/u.test(name)) return;
  const mechanical = ["M","HVAC","MECH","MECHANICAL"].includes(tokens[0]!) || row.role==="hvac";
  const pipeAccessory=tokens.some(token=>["INSULATION","OUTLINE","DOUBLE","FITTING","FITTINGS","SLEEVE","RISER","RISERS","DETAIL","SECTION","SCHEMATIC"].includes(token));
  const legacyPipe=!pipeAccessory&&!cadHvacHydronicRoles(tokens).length;
  if (legacyPipe&&(/冷凝/u.test(name) || tokens.includes("CONDENSATE") || mechanical && tokens.includes("PIPE") && tokens.includes("CD")))
    return "condensate";
  if (legacyPipe&&(/冷媒/u.test(name) || tokens.some(token=>["VRF","VRV","REFRIGERANT"].includes(token)))) return "refrigerant";
  if (/风管/u.test(name) || tokens.some(token=>token==="DUCT"||token==="DUCTS")) return "duct";
  if (/风口/u.test(name) || mechanical && tokens.some(token=>["DIFF","DIFFUSER","GRILLE"].includes(token))) return "outlet";
  if (mechanical && tokens.some(token=>["EQUIP","EQUIPMENT","AHU","FCU"].includes(token))) return "equipment";
}

/** Layer names suggest roles. Native quantities or typed inserts establish the drawing evidence. */
export function discoverHvacLayerCandidates(layers:HvacSourceSelection,claimedPipes?:ReadonlyMap<string,unknown>) {
  const candidates = new Map<string,Candidate>();
  for (const layer of layers.rows) {
    const kind = layerKind(layer);
    if (kind && layer.name!.length<=160) candidates.set(layer.name!,{name:layer.name!,kind});
  }
  const matches = [...candidates.values()];
  const hasNetwork = matches.some(({kind})=>kind==="duct"||kind==="refrigerant"||kind==="condensate");
  const eligible = hasNetwork ? matches.filter(candidate=>!claimedPipes?.has(candidate.name)) : [];
  return {layers:eligible.slice(0,20),omitted:eligible.length>20};
}

const geometryOnly = (c:Candidate) => c.kind!=="equipment" && c.kind!=="outlet";
export const hvacCandidateLengthLayers = (candidates:readonly Candidate[]) => candidates.filter(geometryOnly).map(c=>c.name);
export const hvacCandidateInsertLayers = (candidates:readonly Candidate[]) => candidates.filter(c=>!geometryOnly(c)).map(c=>c.name);

export function addHvacLayerCandidates(takeoff:CadHvacTakeoff,input:{
  candidates:ReturnType<typeof discoverHvacLayerCandidates>;
  lengths?:HvacSourceSelection;
  inserts?:HvacSourceSelection;
  unitsKnown:boolean;
}) {
  const {sourceSha256} = takeoff;
  const added:Line[] = [];
  const open = new Set(takeoff.openItems);
  const placed = (row:Record<string,string>) =>
    row.containerName===HVAC_MODEL && row.containerType==="layout" && row.quantityScope==="placed_entity";
  const insertIds = new Set<string>();
  for (const row of input.inserts?.rows??[]) {
    if (!placed(row)||row.entityType!=="INSERT"||row.quantityKind!=="count"||!row.entityId||insertIds.has(row.entityId))
      throw Error("Invalid native HVAC candidate insert selection");
    insertIds.add(row.entityId);
  }
  for (const row of input.lengths?.rows??[])
    if (!placed(row)||row.metricKind!=="length") throw Error("Invalid native HVAC candidate length selection");

  for (const candidate of input.candidates.layers) {
    const title = classification[candidate.kind];
    const id = "layer:candidate:" + (added.length+1);
    if (geometryOnly(candidate)) {
      const selection = input.lengths;
      const native = selection?.rows.filter(row=>row.layer===candidate.name)??[];
      if (!selection || !native.length) continue;
      const visible = native.map(row=>nativeSummaryVisibility(row,sourceSha256));
      const visibleRows = visible.reduce((count,entry)=>count+(entry?.visibleContributingLedgerRowCount??0),0);
      if (!visibleRows) continue;
      const mixedDuctGeometry = candidate.kind==="duct";
      const values = native.map((row,i)=>row.normalizedUnit==="m"?visible[i]?.sourceVisible?.normalizedValue:null);
      const lengthKnown = !mixedDuctGeometry && input.unitsKnown && values.every(value=>typeof value==="string");
      const quantity = lengthKnown ? quantityFormat(
        (values as string[]).reduce((total,value)=>quantityAdd(total,quantityDecimal(value)),quantityDecimal("0")),9) : null;
      if (mixedDuctGeometry) open.add("duct_centerlines_unassigned");
      if (!mixedDuctGeometry && !lengthKnown) open.add("length_normalization_incomplete");
      const detail = mixedDuctGeometry
        ? visibleRows + " 条可见几何量测记录，中心线及其他几何用途待区分"
        : visibleRows + " 条可见图线记录，系统归属与管径待核" + (lengthKnown?"":"，原图单位或测量值待核");
      added.push({id,...title,specification:candidate.name,
        unit:lengthKnown?"m":"待核",quantity,basis:"source_layer_candidate",detail,
        sources:[{table:"takeoff_summary",snapshotId:selection.snapshotId,handles:[]}]});
      continue;
    }
    const selection = input.inserts;
    if (!selection) continue;
    const visible = selection.rows.filter(row=>row.layer===candidate.name &&
      nativePrimitiveVisibility(row,sourceSha256)?.status==="source_visible");
    if (!visible.length) continue;
    const handles = [...new Set(visible.map(row=>row.handle!).filter(handle=>/^[0-9a-f]{1,24}$/iu.test(handle)))].slice(0,4);
    const detail = "只计模型空间直接引用的可见图块，型号及安装数量待核" + (handles.length?"。原图句柄 "+handles.join(" / "):"");
    added.push({id,...title,specification:candidate.name,unit:"图块",quantity:String(visible.length),basis:"source_layer_candidate",detail,
      sources:[{table:"quantity_primitives",snapshotId:selection.snapshotId,handles}]});
  }
  if (added.length) {
    open.delete("supported_hvac_source_conventions_not_found");
    open.add("source_layer_roles_unconfirmed");
  }
  if (input.candidates.omitted) open.add("source_layer_candidate_limit");
  if (!added.length&&!input.candidates.omitted) return takeoff;
  return cadHvacTakeoffSchema.parse({...takeoff,rows:[...takeoff.rows,...added],openItems:[...open]});
}
