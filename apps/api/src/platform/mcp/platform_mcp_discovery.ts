import type { McpCallToolResult, McpToolDefinition } from "#shared/mcp-protocol";
import type { PlatformMcpProtocolContext } from "./platform_mcp_protocol.js";
import { readPlatformMcpCatalog } from "./platform_mcp_catalog.js";
import { CAD_IMPORTED_STEP_BODY_SPLIT_TOOL,CAD_IMPORTED_STEP_DIRECTIONAL_EXTRUSION_TOOL,
  CAD_IMPORTED_STEP_EDGE_FINISH_RESIZE_TOOL,CAD_IMPORTED_STEP_FACE_DISTANCE_TOOL,CAD_IMPORTED_STEP_FACE_ALIGNMENT_TOOL,
  CAD_IMPORTED_STEP_FIND_EDGES_TOOL,CAD_IMPORTED_STEP_FIND_FACES_TOOL,CAD_IMPORTED_STEP_TOOL } from "./platform_mcp_cad_imported_step.js";
import { PLATFORM_MCP_SEARCH_TOOLS, PLATFORM_MCP_DESCRIBE_TOOL, PLATFORM_MCP_EXECUTE_TOOL, platformMcpDiscoveryToolDefinitions } from "./platform_mcp_discovery_contract.js";
import { isCoreMcpTool } from "./platform_mcp_catalog_priority.js";
import { validateMcpSchema } from "./platform_mcp_schema_validation.js";

const edgeFinishResizeAliases=["修改圆角半径","调整圆角半径","改圆角半径","调整倒角尺寸","修改倒角尺寸","修改已有圆角","修改已有倒角",
  "不等距倒角","两侧倒角尺寸","双侧倒角尺寸","倒角退距"];
const synonyms = [
  [...edgeFinishResizeAliases, "transition", "setback"],
  ["去圆角", "去倒角", "去除圆角", "去除倒角", "移除圆角", "移除倒角", "恢复尖角", "unfillet", "unchamfer", "finish"],
  ["合并相邻面", "合并圆柱面", "合并曲面", "去除分界线", "merge", "coalesce"],
  ["平面分面", "直线分面", "分面", "平面分割", "分割平面", "分割面", "切分平面", "面分割",
    "封闭轮廓分面", "圆形分面", "多边形分面", "圆柱分段", "圆孔分段", "圆柱环切分面", "圆柱面分段", "split", "partition", "imprint"],
  ["平面换面", "替换面", "替换平面", "更换平面", "replace", "replacement"],
  ["封孔", "填孔", "删孔补面", "去孔补面", "heal", "fill"],
  ["算量", "工程量", "quantity", "quantities", "takeoff", "boq"],
  ["建模", "三维", "3d", "modeling", "modelling", "solid"],
  ["圆角", "倒圆", "fillet", "fillets"], ["倒角", "chamfer", "chamfers", "bevel"],
  ["添加圆角", "新增圆角", "加圆角", "添加倒角", "新增倒角", "加倒角", "rounding", "beveling"],
  ["拉伸", "挤出", "extrude", "extrusion"], ["平面裁切", "切面", "trim"],
  ["旋转成型", "旋转成形", "回转体", "绕轴成型", "revolve", "revolution"],
  ["扫掠", "路径成型", "sweep", "swept", "sweeping"],
  ["放样", "多截面成型", "截面过渡", "loft", "lofted", "lofting"],
  ["轮廓拉伸", "轮廓切削", "开槽", "挖槽", "盲槽", "圆头槽", "盲孔", "通孔", "凸台", "贯穿孔", "pocket", "pockets", "slot", "slots", "boss", "bosses"],
  ["工程孔", "沉孔", "沉头孔", "柱形沉孔", "锥形沉孔", "孔组", "钻孔", "counterbore", "counterbores", "countersink", "countersinks", "drill"],
  ["拔模", "拔模斜度", "面斜度", "侧壁斜度", "退模斜度", "taper", "tapered", "tapering"],
  ["移面", "平面移面", "平面推拉", "推拉平面", "拖动平面", "端面平移", "推拉端面", "面偏移", "端面加长", "多面推拉", "多面联动", "多平面移动", "相邻面推拉", "成组推拉", "一起推拉", "逐面推拉", "offset", "rejoin"],
  ["抽壳", "挖空", "中空", "hollow", "shell"],
  ["改径", "孔径", "外径", "直径", "diameter", "bore"],
  ["局部改径", "轴段改径", "轴向段改径", "局部变径", "圆柱轴段", "cylinder", "axial"],
  ["图纸", "二维", "2d", "drawing", "drawings", "dwg", "dxf", "cad"],
  ["标注", "注释", "annotation", "annotations", "dimension", "dimensions"],
  ["面积", "area"], ["长度", "length"], ["体积", "volume"],
  ["上传", "upload"], ["导入", "import"], ["导出", "export"], ["下载", "download"],
  ["项目", "project", "projects"], ["文件", "file", "files"],
  ["墙", "wall", "walls"], ["房间", "room", "rooms"],
  ["读取", "查看", "inspect", "read"], ["修改", "编辑", "revise", "edit"],
  ["任务", "task", "tasks", "job", "jobs"], ["能力", "capabilities", "capability"]
];
const normalize = (value: string) => value.normalize("NFKC").replace(/([a-z])([A-Z])/gu, "$1 $2").toLowerCase();
const words = (value: string) => new Set(value.match(/[\p{L}\p{N}]+/gu) ?? []);
function contains(value: string, term: string, tokens?: Set<string>) {
  return /\p{Script=Han}/u.test(term) ? value.includes(term) : (tokens ?? words(value)).has(term);
}
function isCylinderDimensionQuery(query:string):boolean {
  const tokens=words(query);
  return ["改径","孔径","外径","直径","圆柱","diameter","bore","cylinder","cylindrical"].some(term=>contains(query,term,tokens))
    && !["圆角","倒角","fillet","fillets","chamfer","chamfers","bevel","bevels","finish","transition","rounded","beveled","bevelled"]
      .some(term=>contains(query,term,tokens));
}
function stepBodyCutQuery(query:string):"split"|"trim"|undefined{
  if(query.includes(CAD_IMPORTED_STEP_BODY_SPLIT_TOOL))return "split";
  const tokens=words(query),has=(term:string)=>contains(query,term,tokens);
  if(!has("step")&&["参数化","建模历史","parametric","authored","二维","2d","dxf","dwg"].some(has))return;
  const bothSides=has("both")||has("保留两侧");
  const oneSide=["保留一侧","保留正侧","保留负侧"].some(has)
    ||has("keep")&&["side","half"].some(has)&&["one","only","positive","negative"].some(has);
  const stepGeometry=["实体","平面","body","solid","plane","step"].some(has);
  if(stepGeometry&&!bothSides&&(oneSide||has("trim")||has("平面裁切")))return "trim";
  if(["切开实体","平面分割实体","分割实体","实体分割","切分实体","保留两侧实体"].some(has))return "split";
  const targetsSolid=/\b(?:split|divide|partition|bisect)(?:\s+(?:an?|the|this|selected|existing|current|step|3d)){0,4}\s+(?:body|solid|bodies|solids)\b/u.test(query);
  const faceIntent=["分面","face","faces","surface","surfaces","patch","patches"].some(has);
  if((targetsSolid||(!faceIntent||bothSides)&&["split","divide","partition","bisect"].some(has)
    &&["body","solid","bodies","solids"].some(has))&&["plane","step","both"].some(has))return "split";
}
function stepExtrusionQuery(query:string):"directional"|"planar"|undefined{
  if(query.includes(CAD_IMPORTED_STEP_DIRECTIONAL_EXTRUSION_TOOL))return "directional";
  const tokens=words(query),has=(term:string)=>contains(query,term,tokens);
  const step=has("step");
  if(!step&&["参数化","建模历史","parametric","authored","二维","2d","dxf","dwg"].some(has))return;
  const extrude=["extrude","extrusion","extruding"].some(has);
  const toFace=/\b(?:to|until)\s+(?:(?:an?|the|another|selected|target|parallel|inclined|tilted|sloped|reference|step)\s+){0,5}(?:face|plane)\b/u.test(query)
    &&!/\b(?:normal|perpendicular|parallel|orthogonal)\s+to\b/u.test(query);
  if(["定向拉伸","斜向拉伸","定向挤出","斜向挤出","沿向量拉伸","沿向量挤出","拉伸到指定面","到面拉伸","拉伸至目标面","拉伸到斜面","到斜面拉伸"].some(has)
    ||extrude&&(toFace||["directional","oblique","slanted","angled"].some(has)||has("along")&&!has("normal")&&["direction","vector"].some(has)))
    return "directional";
  if(step&&(["平面拉伸","轮廓拉伸","法向拉伸"].some(has)||extrude&&["face","profile","normal"].some(has)))return "planar";
}
function isExistingEdgeFinishResizeQuery(query:string):boolean {
  const tokens=words(query),has=(term:string)=>contains(query,term,tokens);
  if(["添加","新增","去圆角","去倒角","去除","移除","恢复尖角","add","create","apply","remove","restore","delete","unfillet","unchamfer"].some(has))
    return false;
  if(!has("step")&&["参数化","建模历史","parametric","authored"].some(has))return false;
  if(edgeFinishResizeAliases.some(has)
    ||["chamfer","chamfers"].some(has)&&["unequal","asymmetric","independent","setbacks"].some(has))return true;
  const changesFinish=["调整","修改","更改","改变","改成","改到","改大","改小","调大","调小","resize","resizing","adjust","modify","change","increase","decrease","set"].some(has)
    &&["圆角","倒角","fillet","fillets","chamfer","chamfers","bevel","bevels"].some(has);
  return changesFinish&&["半径","尺寸","已有","现有","原有","改大","改小","调大","调小","radius","size","dimension","setback","existing","resize"].some(has);
}
function stepTopologyPointQuery(query:string):"faces"|"edges"|undefined {
  if(query.includes(CAD_IMPORTED_STEP_FIND_EDGES_TOOL))return "edges";
  if(query.includes(CAD_IMPORTED_STEP_FIND_FACES_TOOL))return "faces";
  const tokens=words(query),has=(term:string)=>contains(query,term,tokens);
  if(!has("step")&&["2d","dwg","dxf","二维"].some(has))return;
  if(["按坐标查边","按坐标选边","坐标找边","坐标定位边","坐标附近的边","点选边"].some(has))return "edges";
  if(["按坐标查面","按坐标选面","坐标找面","坐标定位面","坐标附近的面","点选面"].some(has))return "faces";
  const hasFace=["面","face","faces","surface","surfaces"].some(has);
  const hasEdge=["边","edge","edges","rim"].some(has);
  const hasLocation=["坐标","位置点","xyz","coordinate","coordinates"].some(has)||/\b(?:world|near|a|target|from)\s+point\b/u.test(query);
  const hasSelection=["查找","定位","选","附近","对应","距离","find","locate","pick","select","nearest","near","closest"].some(has);
  if(!hasLocation||!hasSelection)return;
  if(hasEdge&&hasFace){
    const firstEdge=query.search(/边|\b(?:edges?|rim)\b/u);
    const firstFace=query.search(/面|\b(?:faces?|surfaces?)\b/u);
    return firstEdge<firstFace?"edges":"faces";
  }
  if(hasEdge)return "edges";
  if(hasFace)return "faces";
}
function isStepFaceMeasurementQuery(query:string):boolean {
  if(query.includes(CAD_IMPORTED_STEP_FACE_DISTANCE_TOOL))return true;
  const tokens=words(query),has=(term:string)=>contains(query,term,tokens);
  if(!has("step")&&["2d","dwg","dxf","二维"].some(has))return false;
  if(["面间距","两个面之间的距离","两面间隙","两面距离","面到面的距离","面之间的最短距离",
    "平面夹角","面之间的夹角","测面角度"].some(has))return true;
  const measures=["距离","间隙","间距","夹角","角度","distance","gap","clearance","angle"].some(has);
  const facePair=["两面","两个面","两张面","两曲面","两平面"].some(has)||["两个","两张","两块"].some(has)&&has("面")
    ||["between","two"].some(has)&&["faces","surfaces","planes"].some(has);
  return measures&&facePair;
}
function isStepFaceAlignmentQuery(query:string):boolean {
  if(query.includes(CAD_IMPORTED_STEP_FACE_ALIGNMENT_TOOL))return true;
  const tokens=words(query),has=(term:string)=>contains(query,term,tokens);
  if(!has("step")&&["2d","dwg","dxf","二维"].some(has))return false;
  if(["按基准面对齐","端面对齐","对齐两个平面","装配面对齐","按面装配","面对面装配","面内转角","按基准面旋转","in-plane clocking"].some(term=>query.includes(term)))return true;
  const aligns=["对齐","贴合","align","aligning","mate","mating"].some(has);
  const planar=["基准面","平面","端面","face","faces","plane","planes","datum"].some(has);
  const body=["装配","零件","实体","step","assembly","part","parts","body","bodies"].some(has);
  return aligns&&planar&&body;
}
function queryTerms(query: string) {
  const terms = new Map<string, number>();
  for (const word of words(query)) {
    terms.set(word, 2);
    // Natural Chinese task sentences rarely occur verbatim in an English catalog.
    if (/^\p{Script=Han}{4,}$/u.test(word)) {
      for (let i = 0; i < Math.min(word.length - 1, 64); i++) terms.set(word.slice(i, i + 2), 0.25);
    }
  }
  for (const group of synonyms) if (group.some(term => contains(query, term))) {
    for (const term of group) terms.set(term, Math.max(terms.get(term) ?? 0, 1));
  }
  return terms;
}
function rank(definition: McpToolDefinition, tags: string[], query: string, terms: Map<string, number>) {
  const fields: Array<[string, number]> = [[definition.name, 12], [definition.title ?? "", 8], [tags.join(" "), 6], [definition.description ?? "", 2]];
  let score = 0;
  for (const [raw, weight] of fields) {
    const value = normalize(raw), tokens = words(value);
    if (value.includes(query)) score += 20 * weight;
    for (const [term, boost] of terms) if (contains(value, term, tokens)) score += weight * boost;
  }
  return score;
}
const failure = (text: string): McpCallToolResult => ({ isError: true, content: [{ type: "text", text }] });
function result(data: Record<string, unknown>): McpCallToolResult {
  return { structuredContent: data, content: [{ type: "text", text: JSON.stringify(data) }] };
}

/** No catalog cache or selection state: every call reauthorizes before disclosing any metadata. */
export async function callPlatformMcpDiscoveryTool(context: PlatformMcpProtocolContext, name: string, input: unknown): Promise<McpCallToolResult> {
  const definition = platformMcpDiscoveryToolDefinitions.find(tool => tool.name === name);
  if (!context.capabilityDiscovery || !definition) return failure("Capability discovery is unavailable.");
  const validation = validateMcpSchema(definition.inputSchema, input ?? {});
  if (!validation.valid) return failure(`Invalid discovery arguments. ${validation.message}`);
  const argumentsValue = input as { query?: string; limit?: number; name?: string };
  const query = normalize(argumentsValue.query?.trim() ?? "");
  if (name === PLATFORM_MCP_SEARCH_TOOLS && !/[\p{L}\p{N}]/u.test(query)) return failure("Use task words or a tool name in query.");
  const catalog = await readPlatformMcpCatalog(context);
  context.signal?.throwIfAborted();
  const onDemand = new Set(context.focusedToolCatalog
    ? [...catalog.onDemandBuiltins, ...catalog.records.filter(tool => !isCoreMcpTool(tool)).map(tool => tool.name)] : []);
  if (name === PLATFORM_MCP_DESCRIBE_TOOL) {
    const tool = catalog.definitions.find(candidate => candidate.name === argumentsValue.name);
    if (!tool) return failure("This tool is unavailable under the current authorization. Search again or refresh tools/list.");
    if (onDemand.has(tool.name)) return result({ tool, onDemand: true,
      nextStep: "Use cedge_execute with this exact native name and arguments. Preserve the required scope envelope and source/version pins. Describing the tool has not executed it." });
    return result({ tool, nextStep: "Use this exact inputSchema to call the tool by its native name. Discovery has not run the tool. Resolve IDs and source/version pins from authorized tool results; do not invent them." });
  }
  const tags = new Map(catalog.records.map(tool => [tool.name, tool.tags]));
  const terms = queryTerms(query);
  const cylinderDimension=isCylinderDimensionQuery(query);
  const preferEdgeFinishResize=isExistingEdgeFinishResizeQuery(query);
  const extrusion=stepExtrusionQuery(query);
  const bodyCut=stepBodyCutQuery(query);
  const topologyPoint=stepTopologyPointQuery(query);
  const faceDistance=isStepFaceMeasurementQuery(query);
  const faceAlignment=isStepFaceAlignmentQuery(query);
  const ranked = catalog.definitions.filter(tool => tool.name !== PLATFORM_MCP_EXECUTE_TOOL &&
    (tool.name!==CAD_IMPORTED_STEP_BODY_SPLIT_TOOL||bodyCut==="split") &&
    (tool.name!==CAD_IMPORTED_STEP_DIRECTIONAL_EXTRUSION_TOOL||extrusion==="directional") &&
    (tool.name!==CAD_IMPORTED_STEP_FIND_FACES_TOOL||topologyPoint==="faces") &&
    (tool.name!==CAD_IMPORTED_STEP_FIND_EDGES_TOOL||topologyPoint==="edges") &&
    (tool.name!==CAD_IMPORTED_STEP_FACE_DISTANCE_TOOL||faceDistance) &&
    (tool.name!==CAD_IMPORTED_STEP_FACE_ALIGNMENT_TOOL||faceAlignment) &&
    (!cylinderDimension||tool.name!==CAD_IMPORTED_STEP_EDGE_FINISH_RESIZE_TOOL) &&
    !platformMcpDiscoveryToolDefinitions.some(builtin => builtin.name === tool.name))
    .map(tool => ({ tool, score: rank(tool, tags.get(tool.name) ?? [], query, terms),
      preferred:preferEdgeFinishResize&&tool.name===CAD_IMPORTED_STEP_EDGE_FINISH_RESIZE_TOOL
        ||topologyPoint==="faces"&&tool.name===CAD_IMPORTED_STEP_FIND_FACES_TOOL
        ||topologyPoint==="edges"&&tool.name===CAD_IMPORTED_STEP_FIND_EDGES_TOOL
        ||faceDistance&&tool.name===CAD_IMPORTED_STEP_FACE_DISTANCE_TOOL
        ||faceAlignment&&tool.name===CAD_IMPORTED_STEP_FACE_ALIGNMENT_TOOL
        ||extrusion==="directional"&&tool.name===CAD_IMPORTED_STEP_DIRECTIONAL_EXTRUSION_TOOL
        ||extrusion==="planar"&&tool.name===CAD_IMPORTED_STEP_TOOL
        ||bodyCut==="split"&&tool.name===CAD_IMPORTED_STEP_BODY_SPLIT_TOOL||bodyCut==="trim"&&tool.name===CAD_IMPORTED_STEP_TOOL }))
    .filter(item => item.score > 0||item.preferred)
    .sort((a, b) => Number(b.preferred)-Number(a.preferred)||b.score - a.score || (a.tool.name < b.tool.name ? -1 : a.tool.name > b.tool.name ? 1 : 0));
  const matches = ranked.slice(0, argumentsValue.limit ?? 8).map(({ tool }) => ({
    name: tool.name, title: tool.title ?? tool.name, description: (tool.description ?? "").slice(0, 280),
    readOnly: tool.annotations?.readOnlyHint === true, destructive: tool.annotations?.destructiveHint === true,
    ...(onDemand.has(tool.name) ? { onDemand: true } : {}),
    requiredInputs: Array.isArray(tool.inputSchema.required) ? tool.inputSchema.required : []
  }));
  return result({ query: argumentsValue.query!.trim(), matches, matchedCount: ranked.length,
    nextStep: matches.length ? (context.focusedToolCatalog
      ? "Describe the selected tool to read its exact parameters. For onDemand tools, call cedge_execute with the native name and arguments. Search has not executed any business operation."
      : "Call cedge_describe_tool with a selected name to read its exact parameters, then call the native tool. Narrow the query if needed. Search has not executed any business operation.")
      : "No matching tool is available in the current authorized catalog. Try more specific keywords or inspect tools/list; do not guess tool names or assume access." });
}
