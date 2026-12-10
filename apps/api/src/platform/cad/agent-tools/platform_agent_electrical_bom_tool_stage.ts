import type {LlmToolDefinition} from "#agent";

const bomFields=new Set(["operation","candidateSource","deliveryScope","sourceScope","drawingId","drawingQuery","fileId","sourceResourceId",
  "expectedSourceSha256","offset","limit","blockedOffset","blockedLimit","expectedSnapshotId","previewFirst","previewMode",
  "quantityUnit","minQuantity","maxQuantity","minQuantityInclusive","maxQuantityInclusive"]);
const hasPointFields=(input:string)=>/sourceTerminalProperties|(?:端子|插针|接点|端子台|接點|插針)(?:编号|編號|代号|代號|标注|標註|属性|屬性|层号|層號)|\b(?:terminal|pin|connection\s+point)\s+(?:labels?|designations?|properties|numbers?)\b/iu.test(input);

export function isFocusedElectricalBomRequest(input: string): boolean {
  // Explicitly excluded work is not a mixed task: "no pricing or planning"
  // must not re-enable the tools the caller said to omit. Stop at "but" etc.
  const excludedAction="(?:预览|預覽|测量|測量|报价|報價|价格|價格|规划|規劃|计划|計劃|地图定位|地圖定位|定位|地图|地圖|扫描|掃描|OCR|previews?|pricing|prices?|quotes?|planning|plans?|measurements?|maps?|georeferencing|OCR)";
  const scopedInput=input.replace(new RegExp("(?:不要|无需|無需|不需要|不用|不做|不必|不计算|不計算|do\\s+not\\s+|don't\\s+|without\\s+|no\\s+)\\s*"+excludedAction+
    "(?:\\s*(?:、|或|及|和|与|與|and|or)\\s*"+excludedAction+")*","giu"),"");
  return /\.(?:dwg|dxf)\b/iu.test(input)
    && (/\bbom\b|bill\s+of\s+materials|parts\s+list|物料|材料清[单單]/iu.test(input)||hasPointFields(input))
    && /electrical|switchgear|\bplc\b|电气|電氣|开关柜|開關櫃|配电|配電/iu.test(input)
    && !/\b(?:pdf|ocr|scan(?:ned)?|images?|compare|diff|georef(?:erence)?|maps?|gis|quote|pricing|prices?|data\s+connections?|plans?|planning)\b|扫描|掃描|图片|圖片|对比|對比|比較|地理|地图|地圖|定位|报价|報價|价格|價格|數據連接|数据连接|计划|計劃|规划|規劃/iu.test(scopedInput);
}

/** A narrower model surface only; execution still uses the bound tool and its full validation. */
export function electricalBomToolDefinition(definition: LlmToolDefinition, input=""): LlmToolDefinition | undefined {
  const pointFields=hasPointFields(input);
  const withoutBom=/(?:没有|沒有|无|無|缺少|不含)\s*(?:原文\s*)?BOM|\b(?:no|without)\s+(?:an?\s+)?BOM\b/iu.test(input);
  const conditionalNoBom=/(?:如果|若|假如|\bif\b)[^。.!?\n]{0,48}(?:没有|沒有|无|無|\bno\b)\s*BOM/iu.test(input);
  const bomRequested=/\bbom\b|bill\s+of\s+materials|parts\s+list|物料|材料清[单單]/iu.test(input);
  const candidateSources=pointFields?(bomRequested&&(!withoutBom||conditionalNoBom)?["electrical_parts_list","electrical_connection_points"]:["electrical_connection_points"])
    :withoutBom?["electrical_review"]:["electrical_parts_list"];
  if(pointFields&&/回路|接线|接線|跨页|跨頁|\bcircuit\b|\bwiring\b|\bcross.references?\b/iu.test(input))candidateSources.push("electrical_schematic");
  const schema=definition.function.parameters??{},properties=schema.properties as Record<string, Record<string,unknown>>|undefined;
  // Unknown schema dialects and required fields must not lose their constraints.
  if(!properties || Object.keys(schema).some(key=>!["type","properties","additionalProperties","required","description"].includes(key))
    || (Array.isArray(schema.required)&&schema.required.some(key=>!bomFields.has(String(key)))))return undefined;
  for(const [name,value] of [["operation","boq_candidates"],...candidateSources.map(source=>["candidateSource",source])]){
    const property=properties[name!];
    if(!property || (Array.isArray(property.enum)&&!property.enum.includes(value))
      || (property.const!==undefined&&property.const!==value))return undefined;
  }
  const retained=Object.fromEntries(Object.entries(properties).filter(([key])=>bomFields.has(key)));
  const description=candidateSources.length>1
    ?"Read the named electrical DWG/DXF in the allowed source-evidence modes. Preserve requested source BOM rows; terminal fields and schematic references do not establish physical quantities or electrical connectivity."
    :candidateSources[0]==="electrical_connection_points"
    ?"Read terminal fields in the named electrical DWG/DXF: one source-symbol record per row. Each label and displayed tag stays bound to that same entity; no list-position joins or physical quantity inference."
    :candidateSources[0]==="electrical_review"
      ?"Read the named electrical DWG/DXF source BOM when present, otherwise qualified source-symbol review. Missing identities, models and procurement quantities stay unknown."
      :"Read the named electrical DWG/DXF source BOM. Preserve authored rows, raw quantities and unresolved models; never infer equipment or approved quantities.";
  return {...definition,function:{...definition.function,
    description:description+" A literal complete source BOM/terminal list can use deliveryScope=all_rows for one server read and server-rendered table. Analysis/samples use pages; follow both nextOffset cursors with expectedSnapshotId=page.snapshotId.",
    parameters:{...schema,additionalProperties:false,
      required:[...new Set([...(Array.isArray(schema.required)?schema.required:[]),"operation","candidateSource"])],
      properties:{...retained,
        operation:{...properties.operation,enum:["boq_candidates"],description:"Read bounded source electrical evidence."},
        candidateSource:{...properties.candidateSource,enum:candidateSources,description:"Use the allowed source mode. Preserve raw values, unresolved identity and unknown quantities."}}}}};
}
