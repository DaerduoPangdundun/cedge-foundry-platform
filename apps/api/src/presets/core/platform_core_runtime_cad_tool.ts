import { rowsAsRecords, semanticProfiles, sceneIntegrity, externalReferenceCoverage, parseJsonEvidence } from './platform_core_runtime_cad_evidence.js';
import {cadBuildingQuantityEvidence} from "./platform_core_runtime_cad_quantity_adapter.js";
import {nativeSummaryVisibility} from "../../platform/cad/quantities/native_quantity_visibility.js";
import { cadConversationCandidateFilter } from "./platform_core_runtime_cad_conversation_filter.js";
import { discoverCadDrawings as discoverDrawings, validDrawingObjectRef, type CadDrawingBinding } from "./platform_core_runtime_cad_discovery.js";
import type { PlatformToolRun } from "../../core/runtime/platform_runtime_services.js";
import { CAD_BOQ_SCOPE_SEMANTICS } from "../../core/runtime/cad/cad_boq_scope_semantics.js";
import { cadDeclaredUnitLabel } from "./platform_core_runtime_cad_unit_labels.js";
import { cadCandidateConstraintsFromMessage, readCadCandidateQuantityFilter, matchesCadCandidateQuantity,
  cadCandidateFilterSnapshot } from "./platform_core_runtime_cad_candidate_filter.js";
import { PLATFORM_AGENT_CAD_TOOL } from "./platform_core_runtime_seed.js";
import { CAD_FAILURE_SEMANTICS, CAD_PARTIAL_INSPECTION_SEMANTICS, isCadPartialInspection } from "../../core/runtime/cad/cad_failure_semantics.js";
import { cadCandidateSnapshotCache, cadCandidateSnapshotCacheKey, type CadNativeSnapshotIdentity } from "./platform_core_runtime_cad_snapshot_cache.js";
import { cadSceneArtifact } from "./platform_core_runtime_cad_scene.js";
import { cadDeviceAnnotationSummary } from "./platform_core_runtime_cad_device_annotations.js";
import { cadCoverageTransport, cadQuantityCoverageFieldMeanings } from "./platform_core_runtime_cad_coverage_transport.js";
import { dataConnectionSourceAccessAllowed } from "../../data_connection/scope/scope.js";
import type {
  PlatformCoreDataConnectionOperations,
  PlatformCoreToolRunOptions,
  PlatformCoreToolServiceDependencies
} from "./platform_core_runtime_tool_types.js";
import { readCadBoqCandidates } from "./platform_core_runtime_cad_boq.js";
import { readCadBoqComponentCandidates } from "./platform_core_runtime_cad_boq_components.js";
import { aggregateCadBoqSymbols, readCadBoqSymbolCandidates } from "./platform_core_runtime_cad_boq_symbols.js";
import { readCadBoqSupportedCandidates, type CadBoqCandidateFamily } from "./platform_core_runtime_cad_boq_supported.js";
import { cadBoqMeasurementContract } from "./platform_core_runtime_cad_boq_measurement_basis.js";
import { cadCableExpressionSummary } from "./platform_core_runtime_cad_cable_expressions.js";
import { cadNumericDistribution } from "./platform_core_runtime_cad_numeric_distribution.js";
import { readCadElectricalBomCandidates } from "./platform_core_runtime_cad_electrical_bom.js";
import {cadCompleteSourceDelivery} from "../../core/runtime/cad/cad_complete_source.js";
import { readCadElectricalSchematicCandidates } from "./platform_core_runtime_cad_electrical_schematic.js";
import { readCadElectricalConnectionPointCandidates } from "./platform_core_runtime_cad_electrical_connection_points.js";
import { readCadElectricalTextBomCandidates } from "./platform_core_runtime_cad_electrical_text_bom.js";
import { cadBomPageEvidence } from "./platform_core_runtime_cad_bom_page_evidence.js";
import {cadInspectionPartsList} from "./platform_core_runtime_cad_inspection_parts.js";
import {cadInspectionElectricalReview} from "./platform_core_runtime_cad_inspection_electrical.js";
import { cadRadialSupportRelationships } from "./platform_core_runtime_cad_radial_relationships.js";
import { resolveCadSessionSource } from "./platform_core_runtime_cad_session_source.js";
import { resolveCadProjectFileSource } from "./platform_core_runtime_cad_project_file_source.js";
import { projectCadUnitPolicyLease } from "../../platform/projects/model/platform_project_cad_units.js";
import {
  firstStringValue,
  numberLimit,
  projectAccessFromAgentInput,
  projectIdFromAgentInput,
  recordValue,
  stringArrayValue,
  stringValue,
  throwIfAborted,
  toolCall
} from "./platform_core_runtime_tool_helpers.js";

const CAD_SOURCE_TYPE_ID = "cad-drawing-open-source";
const CAD_SOURCE_ID = "source-cad-takeoff-open-source";
const CAD_INSPECT_DRAWING_METADATA_FIELDS=["drawingId","fileName","relativePath","format","acadVersion","encoding",
  "unitsCode","unitSource","inferredScaleToMeters","declaredScaleToMeters","unitConflictDetected","unitConflictReason",
  "modelSpaceSpan","medianTextHeight","dimensionTextScaleRatio","scaleInferenceSampleCount","scaleInferenceMethodVersion",
  "scaleInferenceEvidenceJson","fileBytes","sha256","nativeScanStatus","nativeEntityRecordCount","nativeUniqueLayerCount",
  "nativeProxyEntityCount","entityCount","layoutCount","layerCount","blockCount","proxyEntityCount","extMinJson","extMaxJson"];
const CAD_QUERY_DRAWING_METADATA_FIELDS=["drawingId","fileName","format","acadVersion","sha256","unitsCode","unitSource",
  "inferredScaleToMeters","declaredScaleToMeters","unitConflictDetected","unitConflictReason","entityCount","layoutCount",
  "layerCount","blockCount","proxyEntityCount","nativeScanStatus"];
const CAD_TABLES = new Set([
  "source_frames",
  "building_quantity_rules",
  "building_quantity_objects",
  "drawings",
  "layouts",
  "viewports",
  "layers",
  "blocks",
  "entities",
  "native_entity_index",
  "proxy_entities",
  "modeler_geometry",
  "modeler_records",
  "modeler_wireframes",
  "modeler_brep_faces",
  "modeler_brep_meshes",
  "exchange_entities",
  "exchange_entity_references",
  "mesh_vertices",
  "mesh_facets",
  "texts",
  "dimensions",
  "inserts",
  "xrefs",
  "spaces",
  "title_blocks",
  "annotation_specs",
  "leader_associations",
  "walls",
  "spec_takeoff",
  "spec_networks",
  "spec_segment_candidates",
  "spec_segments",
  "raster_references",
  "raster_texts",
  "grid_axes",
  "material_regions",
  "text_grids",
  "dimension_audit",
  "openings",
  "opening_types", "radial_geometry_candidates",
  "scene_manifest",
  "scene_chunks",
  "semantic_profile",
  "spatial_evidence",
  "topology_evidence",
  "symbol_candidates",
  "quantity_coverage",
  "quantity_primitives",
  "takeoff_summary"
]);
export const QUERY_TABLES = new Set([
  "building_quantity_rules",
  "building_quantity_objects",
  "drawings",
  "layers",
  "blocks",
  "layouts",
  "viewports",
  "entities",
  "native_entity_index",
  "proxy_entities",
  "modeler_geometry",
  "modeler_records",
  "modeler_wireframes",
  "modeler_brep_faces",
  "modeler_brep_meshes",
  "exchange_entities",
  "exchange_entity_references",
  "mesh_vertices",
  "mesh_facets",
  "texts",
  "dimensions",
  "inserts",
  "xrefs",
  "spaces",
  "title_blocks",
  "annotation_specs",
  "leader_associations",
  "walls",
  "spec_takeoff",
  "spec_networks",
  "spec_segment_candidates",
  "spec_segments",
  "raster_references",
  "raster_texts",
  "grid_axes",
  "material_regions",
  "text_grids",
  "dimension_audit",
  "openings",
  "opening_types", "radial_geometry_candidates",
  "scene_manifest",
  "scene_chunks",
  "semantic_profile",
  "spatial_evidence",
  "topology_evidence",
  "symbol_candidates",
  "quantity_coverage",
  "quantity_primitives",
  "takeoff_summary"
]);

const CAD_CAPABILITY_DEFINITIONS = [
  { table: "radial_geometry_candidates", domain: "geometry", labelZhHk: "弧與線段覆蓋候選（未分類）", sourceEntityTypes: ["ARC", "ELLIPSE", "LINE", "INSERT"] },
  { table: "layouts", domain: "drawing_metadata", labelZhHk: "\u4f48\u5c40\u53ca\u6a21\u578b\u002f\u5716\u7d19\u7a7a\u9593\u5b8c\u6574\u6027", sourceEntityTypes: ["VIEWPORT", "TEXT", "MTEXT"] },
  { table: "viewports", domain: "drawing_metadata", labelZhHk: "\u8996\u53e3\u3001\u76f8\u6a5f\u3001\u6bd4\u4f8b\u53ca\u88c1\u526a\u8b49\u64da", sourceEntityTypes: ["VIEWPORT"] },
  { table: "texts", domain: "annotation", labelZhHk: "文字及註釋", sourceEntityTypes: ["TEXT", "MTEXT", "ATTRIB", "ATTDEF"] },
  { table: "annotation_specs", domain: "annotation", labelZhHk: "規格、管徑及標註值", sourceEntityTypes: ["TEXT", "MTEXT", "ATTRIB", "ATTDEF"] },
  { table: "leader_associations", domain: "annotation", labelZhHk: "引線、箭嘴與目標實體關聯", sourceEntityTypes: ["LEADER", "MULTILEADER", "TEXT", "MTEXT"] },
  { table: "dimensions", domain: "annotation", labelZhHk: "尺寸標註", sourceEntityTypes: ["DIMENSION"] },
  { table: "dimension_audit", domain: "quality", labelZhHk: "尺寸標註與實測偏差", sourceEntityTypes: ["DIMENSION"] },
  { table: "spaces", domain: "building", labelZhHk: "封閉空間、房間面積及標籤", sourceEntityTypes: ["LWPOLYLINE", "POLYLINE", "HATCH"] },
  { table: "walls", domain: "building", labelZhHk: "平行線牆體候選及厚度", sourceEntityTypes: ["LINE", "LWPOLYLINE", "POLYLINE"] },
  { table: "openings", domain: "building", labelZhHk: "門窗及洞口放置實例", sourceEntityTypes: ["INSERT"] },
  { table: "opening_types", domain: "building", labelZhHk: "門窗及洞口類型統計", sourceEntityTypes: ["INSERT", "ATTRIB", "ATTDEF"] },
  { table: "grid_axes", domain: "building", labelZhHk: "建築軸網及軸號", sourceEntityTypes: ["LINE", "CIRCLE", "TEXT", "MTEXT"] },
  { table: "material_regions", domain: "building", labelZhHk: "填充圖案、材料區域及面積", sourceEntityTypes: ["HATCH"] },
  { table: "title_blocks", domain: "drawing_metadata", labelZhHk: "圖框、圖簽及項目資料", sourceEntityTypes: ["TEXT", "MTEXT", "ATTRIB", "ATTDEF"] },
  { table: "text_grids", domain: "schedule", labelZhHk: "文字表格、設備表及明細表", sourceEntityTypes: ["TEXT", "MTEXT", "ATTRIB"] },
  { table: "symbol_candidates", domain: "symbol", labelZhHk: "圖例、設備及符號候選", sourceEntityTypes: ["INSERT", "CIRCLE", "LWPOLYLINE", "POLYLINE"] },
  { table: "inserts", domain: "block", labelZhHk: "圖塊放置、屬性及變換", sourceEntityTypes: ["INSERT", "ATTRIB"] },
  { table: "xrefs", domain: "reference", labelZhHk: "外部參照及缺失檔案", sourceEntityTypes: ["INSERT"] },
  { table: "raster_references", domain: "reference", labelZhHk: "光柵底圖及影像參照", sourceEntityTypes: ["IMAGE"] },
  { table: "proxy_entities", domain: "advanced", labelZhHk: "天正等代理物件原生證據", sourceEntityTypes: ["ACAD_PROXY_ENTITY"] },
  { table: "modeler_geometry", domain: "advanced", labelZhHk: "BODY、REGION及3DSOLID模型器證據", sourceEntityTypes: ["BODY", "REGION", "3DSOLID"] },
  { table: "modeler_wireframes", domain: "advanced", labelZhHk: "三維邊線、NURBS交線、雙曲面約束及弦誤差上界", sourceEntityTypes: ["BODY", "REGION", "3DSOLID"] },
  { table: "modeler_brep_faces", domain: "advanced", labelZhHk: "三維實體面拓撲、開口邊及解析曲面證據", sourceEntityTypes: ["BODY", "REGION", "3DSOLID"] },
  { table: "modeler_brep_meshes", domain: "advanced", labelZhHk: "平面／圓柱 BREP 受控三角網格、誤差門及已放置實例變換", sourceEntityTypes: ["BODY", "REGION", "3DSOLID"] }
] as const;

const CAD_QUERY_TABLE_ALIASES: ReadonlyArray<{ table: string; pattern: RegExp }> = [
  { table: "viewports", pattern: /\bVIEWPORTS?\b|(?:\u8996\u53e3|\u89c6\u53e3|\u8996\u57e0|\u89c6\u57e0)/iu },
  { table: "layouts", pattern: /\bLAYOUTS?\b|(?:\u4f48\u5c40|\u5e03\u5c40|\u6a21\u578b\u7a7a\u9593|\u6a21\u578b\u7a7a\u95f4|\u5716\u7d19\u7a7a\u9593|\u56fe\u7eb8\u7a7a\u95f4|\u7d19\u7a7a\u9593|\u7eb8\u7a7a\u95f4)/iu },
  { table: "dimension_audit", pattern: /(?:尺寸|標註|标注).{0,8}(?:勘誤|勘误|偏差|差異|差异|衝突|冲突|覆核|复核)/iu },
  { table: "opening_types", pattern: /(?:門窗|门窗|洞口|門洞|门洞|窗洞).{0,8}(?:類型|类型|明細|明细|統計|统计|數量|数量|表)/iu },
  { table: "openings", pattern: /(?:門窗|门窗|洞口|門洞|门洞|窗洞|開口|开口)/iu },
  { table: "walls", pattern: /(?:牆體|墙体|牆身|墙身|隔牆|隔墙|幕牆|幕墙)/iu },
  { table: "spaces", pattern: /(?:房間|房间|空間|空间|房號|房号|房間面積|房间面积|封閉區域|封闭区域)/iu },
  { table: "dimensions", pattern: /(?:尺寸標註|尺寸标注|標註尺寸|标注尺寸|尺寸線|尺寸线)/iu },
  { table: "title_blocks", pattern: /(?:圖框|图框|圖簽|图签|標題欄|标题栏|圖紙名稱|图纸名称|圖號|图号)/iu },
  { table: "leader_associations", pattern: /(?:引線|引线|箭嘴|箭頭標註|箭头标注|多重引線|多重引线)/iu },
  { table: "annotation_specs", pattern: /(?:管徑|管径|規格標註|规格标注|直徑標註|直径标注|\bDN\s*\d+|\bDe\s*\d+)/iu },
  { table: "grid_axes", pattern: /(?:軸網|轴网|軸線|轴线|軸號|轴号|定位軸|定位轴)/iu },
  { table: "material_regions", pattern: /(?:填充圖案|填充图案|材料區域|材料区域|材質區域|材质区域|剖面填充)/iu },
  { table: "text_grids", pattern: /(?:設備表|设备表|明細表|明细表|材料表|工程量表|文字表格|清單表|清单表)/iu },
  { table: "symbol_candidates", pattern: /(?:圖例|图例|符號|符号|設備點位|设备点位|構件點位|构件点位)/iu },
  { table: "inserts", pattern: /(?:圖塊|图块|塊參照|块参照|塊屬性|块属性|插入實體|插入实体)/iu },
  { table: "xrefs", pattern: /(?:外部參照|外部参照|外部引用|\bXREF\b)/iu },
  { table: "raster_references", pattern: /(?:光柵底圖|光栅底图|影像參照|影像参照|圖片底圖|图片底图|\bRASTER\b)/iu },
  { table: "proxy_entities", pattern: /(?:天正|代理物件|代理对象|代理實體|代理实体|\bPROXY\b)/iu },
  { table: "modeler_wireframes", pattern: /(?:交線|交线|雙曲面約束|双曲面约束|弦誤差|弦误差|凸包上界|線框|线框|\bINTCURVE\b|\bNURBS?\b.{0,8}(?:曲線|曲线))/iu },
  { table: "modeler_brep_meshes", pattern: /(?:圓柱面?|圆柱面?|柱面網格|柱面网格|三角網格|三角网格|三角化|網格誤差|网格误差|實例變換|实例变换|鏡像放置|镜像放置|\bTESSELLATION\b)/iu },
  { table: "modeler_brep_faces", pattern: /(?:\bBREP\b|面拓撲|面拓扑|曲面|開口殼|开口壳|封閉殼|封闭壳|邊界面|边界面)/iu },
  { table: "modeler_geometry", pattern: /(?:三維實體|三维实体|模型器|\bACIS\b|\bBODY\b|\bREGION\b|\b3DSOLID\b)/iu }
];



export async function createCadToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const rawRecord = recordValue(input);
  if(rawRecord.analysisMode!==undefined&&rawRecord.analysisMode!=="native"&&rawRecord.analysisMode!=="auto")return failed(input,"CAD analysisMode must be native or auto.");
  const retiredFields = ["preparationResultId", "boqItems", "boqAggregation", "price", "prices", "pricingScope", "unitPrice", "unitPriceMinor", "currency", "priceMode"];
  if (rawRecord.operation === "prepare_boq" || retiredFields.some(key => rawRecord[key] !== undefined))
    return failed(input, "CAD pricing/preparation has been removed. Use boq_candidates, measure or query_evidence for source quantities, then agent.calculate_price for monetary calculations. Read source members using primitiveQuery and normal evidence pagination; old preparationResultId cannot be replayed.");
  const conversationMessage = stringValue(rawRecord.query) ?? stringValue(rawRecord.message);
  let messageInferred: Record<string, unknown>;
  let conversationFilter: ReturnType<typeof cadConversationCandidateFilter>;
  try {
    conversationFilter = cadConversationCandidateFilter(conversationMessage ?? "", rawRecord.cadConversationHistory);
    messageInferred = { ...cadEvidenceArgumentsFromMessage(conversationMessage), ...conversationFilter.constraints };
  }
  catch (error) { return failed(input, error instanceof Error ? error.message : String(error)); }
  // Even with model-selected arguments, a plain drawing overview is a
  // deterministic single-inspect intent. Local models otherwise tend to add a
  // full BoQ scan after inspect although the user did not ask for quantities.
  const inferred = recordValue(rawRecord.toolConfig).argumentSelection === "model"
    ? {
        ...(messageInferred.operation === "inspect" && !/\boperation\s*[:=]/iu.test(conversationMessage ?? "")
          ? { operation: "inspect" }
          : {}),
        // Quantity family and requested result count are deterministic user
        // constraints, not semantic CAD judgments. Keep them authoritative
        // even when a local model selects the remaining tool arguments.
        ...(messageInferred.quantityUnit ? { quantityUnit: messageInferred.quantityUnit } : {}),
        ...Object.fromEntries(["minQuantity", "maxQuantity", "minQuantityInclusive", "maxQuantityInclusive"]
          .filter(key => messageInferred[key] !== undefined).map(key => [key, messageInferred[key]])),
        ...(messageInferred.limit && !/\blimit\s*[:=]/iu.test(conversationMessage ?? "")
          ? { limit: messageInferred.limit }
          : {})
      }
    : messageInferred;
  const explicit = Object.fromEntries(
    Object.entries(rawRecord).filter(([, value]) => value !== undefined && value !== null && value !== "")
  );
  // Resolved user history owns the whole interval, including removed bounds.
  // Model arguments must not resurrect a removed or superseded condition.
  if (conversationFilter.authoritative || messageInferred.minQuantity !== undefined || messageInferred.maxQuantity !== undefined) {
    for (const side of ["minQuantity", "maxQuantity"] as const) {
      delete explicit[side]; delete explicit[`${side}Inclusive`];
    }
  }
  // Exact operation/filter directives in the user's message are authoritative.
  // Model-generated optional arguments may otherwise widen `limit=1` or replace
  // the requested table before the governed connector call is executed.
  const record = { ...explicit, ...inferred };
  const config = recordValue(record.toolConfig);
  const operation = stringValue(record.operation)
    ?? stringValue(inferred.operation)
    ?? stringValue(config.defaultOperation)
    ?? "inspect";
  if(rawRecord.componentReview!==undefined&&(typeof rawRecord.componentReview!=="boolean"||rawRecord.componentReview===true&&(operation!=="inspect"||rawRecord.analysisMode!=="auto")))
    return failed(input,"CAD componentReview requires inspect with analysisMode=auto.");
  if(rawRecord.componentReviewRetryFailed!==undefined&&(typeof rawRecord.componentReviewRetryFailed!=="boolean"||rawRecord.componentReviewRetryFailed===true&&rawRecord.componentReview!==true))
    return failed(input,"CAD componentReviewRetryFailed requires an explicit component review.");
  if(rawRecord.analysisModelId!==undefined&&(typeof rawRecord.analysisModelId!=="string"||!rawRecord.analysisModelId.trim()||rawRecord.analysisModelId.length>200||operation!=="inspect"||rawRecord.analysisMode!=="auto"))
    return failed(input,"CAD analysisModelId requires inspect with analysisMode=auto and an authorized registered vision model.");
  if (operation !== "list_drawings" && operation !== "inspect" && operation !== "query_evidence" && operation !== "measure" && operation !== "boq_candidates") {
    if (typeof operation === "string" && /<\/?(?:parameter|function|tool_call)(?:[=>\s])/iu.test(operation)) {
      return failed(input, "Malformed CAD tool arguments: operation contains tool-call markup or another parameter. "
        + "No CAD operation was executed. Resend one JSON object with separate keys: operation must be exactly one of "
        + "list_drawings, inspect, query_evidence, measure, boq_candidates. Put the drawing selector in drawingQuery, "
        + "candidateSource in its own field. "
        + "Do not include <parameter> or </parameter=...> tags in argument values. Copy sourceSummaryId exactly from the returned sourceSummaryId; "
        + "never construct it by replacing a lineId prefix. CAD returns evidence and quantities only; calculate prices with agent.calculate_price.");
    }
    return failed(input, "CAD operation must be list_drawings, inspect, query_evidence, measure, or boq_candidates.");
  }

  if (record.previewMode !== undefined && (record.previewMode !== "available_geometry"
    || operation !== "inspect" && operation !== "list_drawings" || record.previewFirst === false))
    return failed(input, "CAD available_geometry preview mode requires inspect or list_drawings with previewFirst enabled.");
  if(record.deliveryScope!==undefined&&(operation!=="boq_candidates"||!["page","all_rows"].includes(String(record.deliveryScope))))
    return failed(input,"CAD deliveryScope must be page or all_rows and is only supported by boq_candidates");

  if (Object.hasOwn(rawRecord, "entityIds")) {
    try {
      if (operation !== "query_evidence" || stringValue(record.table) !== "entities")
        throw new Error("CAD entityIds is only supported by query_evidence with table=entities.");
      record.entityIds = cadEntityIds(rawRecord.entityIds);
    } catch (error) { return failed(input, error instanceof Error ? error.message : String(error)); }
  }

  const projectId = projectIdFromAgentInput(input);
  if (!projectId) return failed(input, "A project-bound CAD tool requires projectId.");
  const sourceTypeId = firstStringValue(config.sourceTypeId, CAD_SOURCE_TYPE_ID);
  const sourceId = firstStringValue(config.sourceId, CAD_SOURCE_ID);
  if (sourceTypeId !== CAD_SOURCE_TYPE_ID || !sourceId) {
    return failed(input, "The CAD tool binding must use the governed open-source CAD connector.");
  }

  let directFileSource: Awaited<ReturnType<typeof resolveCadSessionSource>>;
  try {
    const resolvedInput = Object.assign({}, input, record, { operation });
    // A current conversation upload takes precedence over a same-named project
    // copy. Explicit API/UI source scopes retain their existing selection rules.
    directFileSource = resolvedInput.sourceScope === undefined
      ? await resolveCadSessionSource(resolvedInput, runOptions.signal, dependencies.projects?.())
        ?? await resolveCadProjectFileSource(resolvedInput, dependencies.projects?.(), runOptions.signal)
      : await resolveCadProjectFileSource(resolvedInput, dependencies.projects?.(), runOptions.signal)
        ?? await resolveCadSessionSource(resolvedInput, runOptions.signal, dependencies.projects?.());
  } catch (error) {
    return failed(input, error instanceof Error ? error.message : String(error));
  }
  const projectDataConnection = directFileSource ? undefined : dependencies.dataConnection?.();
  const dataConnection = directFileSource
    ? { ...projectDataConnection, connectorObjectPreview: directFileSource.connectorObjectPreview } as PlatformCoreDataConnectionOperations
    : projectDataConnection;
  const access = { ...projectAccessFromAgentInput(input), projectId, cadUnitPolicyIdentity: undefined as string | undefined };
  if (!directFileSource && dependencies.projects?.()) {
    try { access.cadUnitPolicyIdentity = (await projectCadUnitPolicyLease(dependencies.projects!(), projectId, access)).identity; }
    catch (error) { return failed(input, error instanceof Error ? error.message : String(error)); }
  }
  const includePreview = record.previewFirst !== false;
  const allowPartialDisplay = record.previewMode === "available_geometry";
  const loadDrawingPreviewArtifact = async (target: CadDrawingBinding, preserveSourceMetadata=false) => {
    if (directFileSource) {
      const artifact = await directFileSource.loadScene(target, { allowPartialDisplay });
      if (target.sourceSha256 && artifact.drawingSourceSha256 !== target.sourceSha256)
        throw new Error("CAD scene does not match its verified drawing source");
      return {
        ...artifact,
        drawingId: target.id,
        drawingSourceSha256: target.sourceSha256 ?? artifact.drawingSourceSha256,
        fileName: target.name,
        relativePath: target.path ?? target.name
      };
    }
    const connectorPreview = dataConnection?.connectorObjectPreview;
    if (!connectorPreview) return undefined;
    const readTable = async (
      table: string,
      filters?: Record<string, string | string[]>,
      fieldNames?: string[]
    ) => {
      const response = await connectorPreview(
        tableObjectRef(target.objectRef, table),
        sourceTypeId,
        { limit: 1, ...(filters ? { filters } : {}), ...(fieldNames?.length ? { fieldNames } : {}) },
        access,
        sourceId
      );
      if (!response?.ok) {
        const detail=response?.provenance?.diagnostics?.slice(0,3).join("; ");
        throw new Error(`CAD ${table} preview is unavailable${detail?`: ${detail}`:"."}`);
      }
      return response;
    };
    const drawingPreview = await readTable("drawings");
    const artifact = await cadSceneArtifact(rowsAsRecords(drawingPreview)[0], {
      allowPartialDisplay,
      readChunk: async (sourceSha256, chunkIndex, fields) => {
        const response = await readTable(
          "scene_payload_chunks",
          { sourceSha256, chunkIndex: String(chunkIndex) },
          fields
        );
        return rowsAsRecords(response)[0];
      }
    });
    if (target.sourceSha256 && artifact && artifact.drawingSourceSha256 !== target.sourceSha256)
      throw new Error("CAD scene does not match its verified drawing source");
    if(preserveSourceMetadata)return artifact;
    return artifact ? {
      ...artifact,
      drawingId: target.id,
      drawingSourceSha256: target.sourceSha256 ?? artifact.drawingSourceSha256,
      fileName: target.name,
      relativePath: target.path ?? target.name
    } : undefined;
  };
  if (!directFileSource) {
    const registry = await dataConnection?.registry(access);
    const source = registry?.sources.find((item) => item.id === sourceId && item.kind === CAD_SOURCE_TYPE_ID);
    if (!source?.projectBindings?.some((binding) => binding.projectId === projectId)
      || !dataConnectionSourceAccessAllowed(source.security, { ...access, sourceAccessMode: "read" })) {
      return failed(input, "The CAD source must be bound to this project and readable by the verified actor.");
    }
  }
  if (operation === "list_drawings") {
    const discovered = directFileSource ? { ok: true as const, drawings: directFileSource.drawings } : await discoverDrawings(
      dataConnection,
      config,
      sourceTypeId,
      sourceId,
      stringValue(record.drawingQuery),
      numberLimit(record.limit, numberLimit(config.maxDiscoveryRows, 100, 200), 200),
      access,
      runOptions.signal
    );
    if (!discovered.ok) return failed(input, discovered.error);
    const previewResults = includePreview
      ? await Promise.all(discovered.drawings.map(async (discoveredDrawing) => {
        try {
          return { artifact: await loadDrawingPreviewArtifact(discoveredDrawing) };
        } catch (error) {
          return {
            error: error instanceof Error ? error.message : String(error),
            drawingId: discoveredDrawing.id,
            fileName: discoveredDrawing.name
          };
        }
      }))
      : [];
    const artifacts = previewResults.flatMap(result => result.artifact ? [result.artifact] : []);
    const previewErrors = previewResults.flatMap(result => result.error ? [{
      drawingId: result.drawingId,
      fileName: result.fileName,
      error: result.error
    }] : []);
    return completed(input, {
      ok: previewErrors.length === 0,
      kind: "agent_cad",
      operation,
      projectId,
      drawings: discovered.drawings.map(publicDrawing),
      artifacts,
      ...(previewErrors.length ? { previewErrors, error: `CAD preview failed for ${previewErrors.length} drawing(s).` } : {}),
      matched: discovered.drawings.length,
      decisionBoundary: cadDecisionBoundary(),
      interpretationStatus: "governed_cad_discovery",
      requiresHumanReview: true
    }, `Listed ${discovered.drawings.length} governed CAD drawing(s).`);
  }
  if (!dataConnection?.connectorObjectPreview) {
    return failed(input, "The governed CAD connector preview service is unavailable.");
  }
  const drawingQuery = cadDrawingSelector(stringValue(record.drawingQuery))
    ?? cadDrawingSelectorFromMessage(stringValue(record.query) ?? stringValue(record.message));
  const selected = directFileSource?.drawing ? { ok: true as const, drawing: directFileSource.drawing } : await selectDrawing(
    config,
    stringValue(record.drawingId),
    drawingQuery,
    dataConnection,
    sourceTypeId,
    sourceId,
    access,
    runOptions.signal
  );
  if (!selected.ok) return failed(input, selected.error, selected.candidates);
  const drawing = selected.drawing;
  // Every drawing-bound CAD operation publishes the same canonical artifacts
  // array, so Agent Studio never depends on the model choosing `inspect` first.
  const supplementalPreviewArtifacts = operation === "inspect" || !includePreview
    ? undefined
    : loadDrawingPreviewArtifact(drawing).then((artifact) => artifact ? [artifact] : []).catch(() => []);

  try {
    if (operation === "inspect") {
      const inspectLimit = numberLimit(record.limit, numberLimit(config.maxRows, 50, 200), 200);
      const [
        drawingPreview,
        layoutPreview,
        viewportPreview,
        layerPreview,
        sceneManifestPreview,
        xrefPreview,
        semanticProfilePreview,
        quantityCoveragePreview,
        summaryPreview
      ] = await Promise.all([
        preview("drawings", 1,undefined,CAD_INSPECT_DRAWING_METADATA_FIELDS),
        preview("layouts", inspectLimit),
        preview("viewports", inspectLimit),
        preview("layers", inspectLimit),
        preview("scene_manifest", 1),
        preview("xrefs", inspectLimit),
        preview("semantic_profile", 1),
        preview("quantity_coverage", 1),
        preview("takeoff_summary", inspectLimit)
      ]);
      const inspectedTables=["drawings","layouts","viewports","layers","scene_manifest","xrefs","semantic_profile","quantity_coverage","takeoff_summary"];
      const inspectedPreviews=[drawingPreview,layoutPreview,viewportPreview,layerPreview,sceneManifestPreview,xrefPreview,semanticProfilePreview,quantityCoveragePreview,summaryPreview];
      const tableAvailability=inspectedPreviews.map((response,index)=>({table:inspectedTables[index],
        status:response.ok?"available":"unavailable",rowCount:response.ok?response.rowCount:null,
        returnedRows:response.ok?response.rows.length:null,diagnostics:response.provenance.diagnostics??[]}));
      const drawingRows = rowsAsRecords(drawingPreview);
      const drawingProfile = drawingRows.map(cadDrawingProfileWithoutSceneTransport);
      const entityCount = Number(drawingProfile[0]?.entityCount);
      const blockCount = Number(drawingProfile[0]?.blockCount);
      const smallDrawingPreviews = Number.isInteger(entityCount) && entityCount >= 0 && entityCount <= 20
        && Number.isInteger(blockCount) && blockCount >= 0 && blockCount <= 20
        ? await Promise.all([preview("entities", 21), preview("blocks", 21)]) : [];
      smallDrawingPreviews.forEach((response,index)=>tableAvailability.push({table:["entities","blocks"][index],
        status:response.ok?"available":"unavailable",rowCount:response.ok?response.rowCount:null,
        returnedRows:response.ok?response.rows.length:null,diagnostics:response.provenance.diagnostics??[]}));
      const unavailableTables=tableAvailability.filter(table=>table.status==="unavailable");
      const smallDrawingEvidence = smallDrawingPreviews.length ? {
        complete: smallDrawingPreviews.every((item) => item.ok && item.rowCount === item.rows.length)
          && smallDrawingPreviews[0].rowCount === entityCount && smallDrawingPreviews[1].rowCount === blockCount,
        scope: "source_entities_and_block_definitions",
        entities: smallDrawingPreviews[0].ok?rowsAsRecords(smallDrawingPreviews[0]):null,
        blocks: smallDrawingPreviews[1].ok?rowsAsRecords(smallDrawingPreviews[1]):null,
        instruction: "These are source records, including block definitions. Count placed INSERTs separately from definition geometry. Query additional tables if needed."
      } : undefined;
      const sceneIntegrityResult = sceneManifestPreview.ok?sceneIntegrity(sceneManifestPreview):{integrityStatus:"unavailable"};
      const semanticProfile = semanticProfiles(semanticProfilePreview);
      const sourcePartsList=semanticProfilePreview.ok?await cadInspectionPartsList(semanticProfile,
        async(table,offset,snapshot)=>{const response=await preview(table,200,undefined,undefined,{offset,expectedSnapshotId:snapshot});return {rows:rowsAsRecords(response),page:response.page};},
        String(drawingProfile[0]?.sha256??drawingProfile[0]?.drawingSourceSha256??""))
        :{status:"unavailable",tableAbsenceEstablished:false};
      const sourceElectricalRead=semanticProfilePreview.ok&&!(Array.isArray(sourcePartsList.lines)&&sourcePartsList.lines.length)
        ?await cadInspectionElectricalReview(semanticProfile,
          async(table,offset,snapshot)=>{const response=await preview(table,200,undefined,undefined,{offset,expectedSnapshotId:snapshot});return {rows:rowsAsRecords(response),page:response.page};},
          String(drawingProfile[0]?.sha256??drawingProfile[0]?.drawingSourceSha256??"")):undefined;
      const {sourceNativeText,...sourceElectricalFields}=sourceElectricalRead??{};
      const sourceElectricalReview=sourceElectricalRead?sourceElectricalFields:undefined;
      const measurements = rowsAsRecords(summaryPreview);
      const unitEvidence = cadUnitEvidence(drawingProfile[0]);
      const entityScopeReconciliation = drawingPreview.ok&&sceneManifestPreview.ok?cadEntityScopeReconciliation(drawingProfile[0], sceneIntegrityResult):{status:"unavailable"};
      const topologyReconciliation = semanticProfilePreview.ok&&drawingPreview.ok?cadTopologyReconciliation(semanticProfile[0], drawingProfile[0]):{status:"unavailable"};
      const measurementReconciliation = summaryPreview.ok?cadMeasurementReconciliation(measurements):{status:"unavailable"};
      const capabilityInventory = semanticProfilePreview.ok?cadCapabilityInventory(semanticProfile[0], sceneIntegrityResult):{status:"unavailable"};
      const previewAttempt = includePreview?await loadDrawingPreviewArtifact(drawing,true)
            .then(artifact=>({artifact,error:undefined as string|undefined})).catch(error=>{
              if(runOptions.signal?.aborted)throw error;
              return {artifact:undefined,error:error instanceof Error?error.message:String(error)};
            }):{artifact:undefined,error:undefined};
      const previewArtifact=previewAttempt.artifact;
      const visualSourceSha=String(drawingProfile[0]?.sha256??drawing.sourceSha256??"");
      const visualAnalysis=rawRecord.analysisMode==="auto"&&unavailableTables.length===0&&!previewAttempt.error ? await (dependencies.cadVisualAnalyze?.({input,sourceSha256:visualSourceSha,modelId:stringValue(rawRecord.analysisModelId),componentReview:rawRecord.componentReview===true,componentReviewRetryFailed:rawRecord.componentReviewRetryFailed===true,signal:runOptions.signal,
        query:async(table,limit,offset=0,snapshot)=>{const page=await preview(table,limit,{containerName:"Model",...(table==="entities"?{containerType:"layout"}:{})},undefined,{offset,expectedSnapshotId:snapshot});
          return {records:rowsAsRecords(page),truncated:Number.isSafeInteger(page.page?.nextOffset),nextOffset:page.page?.nextOffset??null,
            snapshotId:page.page?.snapshotId,sourceSha256:page.page?.sourceSha256};},
        authorize:async()=>{const current=await preview("drawings",1);if(String(rowsAsRecords(current)[0]?.sha256??"")!==visualSourceSha)throw new Error("CAD visual source changed.");}
      })??Promise.resolve({mode:"native",status:"enhancement_unavailable",sourceSha256:visualSourceSha,quantityEligible:false})) : undefined;
      const result = {
        ok: unavailableTables.length===0 && !previewAttempt.error,
        kind: "agent_cad",
        operation,
        projectId,
        drawing: publicDrawing(drawing),
        drawingProfile:drawingPreview.ok?drawingProfile:null,
        ...(visualAnalysis?{visualAnalysis}:{}),
        tableAvailability,
        inspectionComplete:unavailableTables.length===0&&!previewAttempt.error,
        ...(unavailableTables.length?{error:`CAD inspection has unavailable tables: ${unavailableTables.map(table=>table.table).join(", ")}`}:
          previewAttempt.error?{error:`CAD scene preview failed: ${previewAttempt.error}`} : {}),
        ...(smallDrawingEvidence ? { smallDrawingEvidence } : {}),
        unitEvidence,
        layouts: layoutPreview.ok?rowsAsRecords(layoutPreview):null,
        viewports: viewportPreview.ok?rowsAsRecords(viewportPreview):null,
        layers: layerPreview.ok?rowsAsRecords(layerPreview):null,
        sceneIntegrity: sceneIntegrityResult,
        entityScopeReconciliation,
        externalReferences: xrefPreview.ok?externalReferenceCoverage(xrefPreview):{status:"unavailable",totalReferenceCount:null},
        semanticProfile:semanticProfilePreview.ok?semanticProfile:null,
        sourcePartsList,
        ...(sourceElectricalReview?{sourceElectricalReview}:{}),
        ...(sourceNativeText?{sourceNativeText}:{}),
        capabilityInventory,
        topologyReconciliation,
        quantityCoverage: quantityCoveragePreview.ok?rowsAsRecords(quantityCoveragePreview):null,
        quantityCoverageFieldMeanings: cadQuantityCoverageFieldMeanings,
        measurements:summaryPreview.ok?measurements:null,
        measurementContract: cadBoqMeasurementContract([], "method_definition_only"),
        measurementReconciliation,
        crossReconciliation: cadCrossReconciliation(topologyReconciliation, measurementReconciliation),
        evidence: evidenceMetadata([
          drawingPreview,
          layoutPreview,
          viewportPreview,
          layerPreview,
          sceneManifestPreview,
          xrefPreview,
          semanticProfilePreview,
          quantityCoveragePreview,
          summaryPreview,
          ...smallDrawingPreviews
        ]),
        decisionBoundary: cadDecisionBoundary(),
        interpretationStatus: "observable_cad_evidence",
        requiresHumanReview: true,
        artifacts: previewArtifact ? [previewArtifact] : [],
        scenePreviewStatus:includePreview?(previewArtifact?(previewArtifact.kind==="cad_partial_scene"?"available_partial":"available"):"unavailable"):"not_requested",
        ...(previewAttempt.error?{scenePreviewError:previewAttempt.error}:{})
      };
      return completed(input, result, unavailableTables.length||previewAttempt.error?
        `Partial CAD inspection of ${drawing.id}; unavailable: ${[...unavailableTables.map(table=>table.table),...(previewAttempt.error?["scene preview"]:[])].join(", ")}.`:
        `Inspected governed CAD drawing ${drawing.id}.`);
    }

    if (operation === "boq_candidates") {
      const candidateFilters = selectedFilters(record);
      const requestedSpecKind = candidateFilters.specKind;
      delete candidateFilters.specKind;
      const quantityFilter = readCadCandidateQuantityFilter(record);
      if (Object.keys(candidateFilters).length || stringArrayValue(record.fieldNames).length || record.table !== undefined)
        throw new Error("boq_candidates accepts specKind, quantityUnit and minQuantity/maxQuantity candidate filters; omit other row filters, table and fieldNames.");
      const candidateSource=stringValue(record.candidateSource)??"all_supported";
      const completeSource=record.deliveryScope==="all_rows";
      if(completeSource&&!["electrical_parts_list","electrical_connection_points"].includes(candidateSource))
        throw Error("all_rows delivery requires an explicit source BOM or terminal-property view");
      if(completeSource&&config.deliveryScope!==undefined&&config.deliveryScope!=="all_rows")
        throw Error("Complete source delivery is not enabled by this fixed tool binding");
      if(candidateSource!=="all_supported"&&candidateSource!=="spec_segments"&&candidateSource!=="radial_geometry_candidates"&&candidateSource!=="takeoff_summary"&&candidateSource!=="electrical_parts_list"&&candidateSource!=="electrical_schematic"&&candidateSource!=="electrical_review"&&candidateSource!=="electrical_connection_points")throw new Error("Unsupported BoQ candidateSource");
      if(candidateSource==="electrical_connection_points"&&Object.keys(quantityFilter).length)throw new Error("Terminal source records do not accept physical quantity filters");
      if(candidateSource.startsWith("electrical_")&&requestedSpecKind)throw new Error("Electrical review does not accept geometric specKind filters");
      if(record.candidateLabel!==undefined && ((candidateSource!=="all_supported"&&candidateSource!=="radial_geometry_candidates")||typeof record.candidateLabel!=="string"))throw new Error("candidateLabel is only a proposed component label for radial candidates");
      const offset = record.offset ?? 0;
      if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0)
        throw new Error("CAD BoQ line offset must be a non-negative integer");
      const blockedOffset = record.blockedOffset ?? 0;
      if (typeof blockedOffset !== "number" || !Number.isSafeInteger(blockedOffset) || blockedOffset < 0)
        throw new Error("CAD BoQ blocked offset must be a non-negative integer");
      if(completeSource&&(offset!==0||blockedOffset!==0))throw Error("Complete source delivery starts both offsets at zero");
      const expectedSnapshot = stringValue(record.expectedSnapshotId);
      if ((offset > 0 || blockedOffset > 0) && !expectedSnapshot) throw new Error("CAD BoQ continuation requires expectedSnapshotId");
      const nativeIdentities: CadNativeSnapshotIdentity[] = [];
      const rememberIdentity = (table: string, page: {snapshotId:string;sourceSha256?:string;totalRows:number}|undefined, offset:number,filters?:Record<string,string|string[]>) => {
        if(offset===0 && page?.sourceSha256) nativeIdentities.push({table,snapshotId:page.snapshotId,sourceSha256:page.sourceSha256,totalRows:page.totalRows,...(filters?{filters}:{})});
      };
      const fetchCandidatePage = async (family: CadBoqCandidateFamily, sourceOffset: number, snapshot?: string) => {
        const response = await preview(family, 200, undefined, undefined,
          {offset: sourceOffset, expectedSnapshotId: snapshot});
        rememberIdentity(family,response.page,sourceOffset);
        return {rows: rowsAsRecords(response), page: response.page};
      };
      const fetchQuantityCoverage = async (sourceOffset:number,snapshot?:string) => {
        const response=await preview("quantity_coverage",200,undefined,undefined,{offset:sourceOffset,expectedSnapshotId:snapshot});
        rememberIdentity("quantity_coverage",response.page,sourceOffset);
        return {rows:rowsAsRecords(response),page:response.page};
      };
      const fetchInserts = async (sourceOffset:number,snapshot?:string) => {
        const response=await preview("inserts",200,undefined,undefined,{offset:sourceOffset,expectedSnapshotId:snapshot});
        rememberIdentity("inserts",response.page,sourceOffset);
        return {rows:rowsAsRecords(response),page:response.page};
      };
      const fetchElectricalTexts = async (sourceOffset:number,snapshot?:string) => {
        const response=await preview("texts",200,undefined,undefined,{offset:sourceOffset,expectedSnapshotId:snapshot});
        rememberIdentity("texts",response.page,sourceOffset);
        return {rows:rowsAsRecords(response),page:response.page};
      };
      const fetchElectricalFrameEntities=async(sourceOffset:number,snapshot?:string)=>{
        const filters={containerName:"EPLFRAME",containerType:"block"};
        const response=await preview("entities",200,filters,undefined,{offset:sourceOffset,expectedSnapshotId:snapshot});
        rememberIdentity("entities",response.page,sourceOffset,filters);return {rows:rowsAsRecords(response),page:response.page};
      };
      const fetchElectricalBlocks=async(sourceOffset:number,snapshot?:string)=>{
        const response=await preview("blocks",200,undefined,undefined,{offset:sourceOffset,expectedSnapshotId:snapshot});
        rememberIdentity("blocks",response.page,sourceOffset);return {rows:rowsAsRecords(response),page:response.page};
      };
      const readElectricalSchematic=()=>readCadElectricalSchematicCandidates(fetchInserts,fetchElectricalTexts,{fetchFrameEntities:fetchElectricalFrameEntities,fetchBlocks:fetchElectricalBlocks});
      const readElectricalParts=async()=>{
        const parts=await readCadElectricalBomCandidates(fetchInserts);
        return parts.selectedSourceRowCount>0?parts:readCadElectricalTextBomCandidates(fetchElectricalTexts);
      };
      const cacheScope = cadCandidateSnapshotCacheKey({access:{...access,actorGroups:[...(access.actorGroups??[])].sort()},
        sourceTypeId,sourceId,objectRef:drawing.objectRef,candidateSource,label:record.candidateLabel??null,
        specKind:requestedSpecKind??null,quantityFilter,assetIdentityPolicyVersion:1,electricalBomPolicyVersion:3,electricalSchematicPolicyVersion:11,electricalTextBomPolicyVersion:4});
      // Core tools wrap dependencies per call; the resolver function is stable
      // for the service lifetime, unlike the temporary spread object.
      const cacheOwner = dependencies.dataConnection ?? dependencies.projects ?? dependencies;
      const cachedSnapshot = await cadCandidateSnapshotCache(cacheOwner).read({key:cacheScope,expectedSnapshot,signal:runOptions.signal,
        validate:async identities=>{
          // Execute through the governed preview/ACL path on EVERY continuation.
          if(!identities.length) throw Error("CAD BoQ snapshot identity unavailable; restart at zero");
          for(const identity of identities){
            const current=(await preview(identity.table,1,identity.filters,undefined,{offset:0})).page;
            if(!current || current.snapshotId!==identity.snapshotId || current.sourceSha256!==identity.sourceSha256 || current.totalRows!==identity.totalRows){
              const scope=candidateSource==="takeoff_summary"?"symbol":candidateSource==="all_supported"?"supported-family":"candidate filter";
              throw Error(`CAD BoQ ${scope} snapshot changed; restart both offsets at zero without expectedSnapshotId`);
            }
          }
        },build:async()=>{
      const checklist = candidateSource === "electrical_connection_points"
        ? await readCadElectricalConnectionPointCandidates(fetchInserts,fetchElectricalTexts)
        : candidateSource === "electrical_review"
        ? await (async()=>{
          const parts=await readElectricalParts();
          return parts.selectedSourceRowCount>0?{...parts,resolvedCandidateSource:"electrical_parts_list"}
            :{...await readElectricalSchematic(),resolvedCandidateSource:"electrical_schematic"};
        })()
        : candidateSource === "electrical_schematic"
        ? await readElectricalSchematic()
        : candidateSource === "electrical_parts_list"
        ? await readElectricalParts()
        : candidateSource === "all_supported"
        ? await readCadBoqSupportedCandidates(fetchCandidatePage,{label:stringValue(record.candidateLabel),fetchQuantityCoverage,fetchInserts})
        : candidateSource === "spec_segments"
          ? await readCadBoqCandidates((offset,snapshot)=>fetchCandidatePage(candidateSource,offset,snapshot))
          : candidateSource === "takeoff_summary"
          ? await readCadBoqSymbolCandidates((offset,snapshot)=>fetchCandidatePage(candidateSource,offset,snapshot),fetchQuantityCoverage,fetchInserts)
          : await readCadBoqComponentCandidates((offset,snapshot)=>fetchCandidatePage(candidateSource,offset,snapshot), stringValue(record.candidateLabel));
      const snapshotId = cadCandidateFilterSnapshot(checklist.snapshotId, requestedSpecKind, quantityFilter);
      if (expectedSnapshot !== undefined && expectedSnapshot !== snapshotId) {
        const scope = candidateSource === "takeoff_summary" ? "symbol" : candidateSource === "all_supported" ? "supported-family" : "candidate filter";
        throw new Error(`CAD BoQ ${scope} snapshot changed (source or candidate filters); restart both offsets at zero without expectedSnapshotId`);
      }
      // A BoQ row carries provenance and review boundaries in addition to the
      // visible quantity.  Larger pages can fit in the sealed result but not in
      // the model evidence envelope, which used to turn a requested 100-row
      // page into a confusing partially-visible page.  Keep the native result
      // paged at the same bounded size the model can consume completely.
      const filteredChecklistLines = checklist.lines.filter((line) => {
        const candidate = line as Record<string, unknown>;
        return (!requestedSpecKind || candidate.specKind === requestedSpecKind)
          && matchesCadCandidateQuantity(candidate, quantityFilter);
      });
      return {snapshotId,identities:nativeIdentities,value:{checklist,filteredChecklistLines}};
      }});
      const {snapshotId,value:{checklist,filteredChecklistLines}}=cachedSnapshot;
      const fullDelivery=completeSource?cadCompleteSourceDelivery(checklist,filteredChecklistLines,config):undefined;
      const limit = numberLimit(record.limit, 20, 20);
      const lines = completeSource?filteredChecklistLines:filteredChecklistLines.slice(offset, offset + limit);
      const blockedLimit = numberLimit(record.blockedLimit, limit, 200);
      const blocked = completeSource?checklist.blocked:checklist.blocked.slice(blockedOffset, blockedOffset + blockedLimit);
      const selectedSourceRows = "selectedSourceRowCount" in checklist ? checklist.selectedSourceRowCount : checklist.sourceRowsRead;
      const artifacts = await supplementalPreviewArtifacts;
      const noAuthoredTable=candidateSource==="electrical_parts_list"&&"recognizedTableCount" in checklist
        &&checklist.recognizedTableCount===0&&checklist.sourceTableReadComplete===true;
      const resultSummary=candidateSource==="electrical_connection_points"
        ?`Returned ${lines.length} source terminal-property record(s) and ${blocked.length} unqualified source entry(s). These are not physical quantities.`
        :candidateSource==="electrical_review"
        ?`Returned ${lines.length} source electrical review record(s) and ${blocked.length} unresolved entry(s). Physical quantities remain unconfirmed.`
        :noAuthoredTable?"No supported source-authored BOM table was detected in the native text. This does not establish zero equipment."
        :`Returned ${lines.length} BoQ candidate line(s) and ${blocked.length} unresolved entry(s) from ${candidateSource === "all_supported" ? "all current supported native candidate families" : "the complete native " + candidateSource + " table"}.`;
      return completed(input, {
        ok: true, kind: "agent_cad", operation, projectId, drawing: publicDrawing(drawing),
        ...checklist, ...cadBomPageEvidence(checklist,lines,blocked), snapshotId, lines, blocked,
        ...(fullDelivery?{deliveryScope:"all_rows",completeSourceDelivery:fullDelivery}:{}),
        snapshotReuse:{hit:cachedSnapshot.cacheHit,sourceIdentityRevalidated:cachedSnapshot.cacheHit,
          identityProbeCount:cachedSnapshot.cacheHit?cachedSnapshot.identities.length:0,retainedBytes:cachedSnapshot.cacheBytes},
        artifacts,
        candidateFilter: {
          applied: Boolean(requestedSpecKind || Object.keys(quantityFilter).length),
          ...(requestedSpecKind ? { specKind: requestedSpecKind } : {}),
          ...quantityFilter,
          sourceCandidateLineCount: checklist.lines.length,
          matchedCandidateLineCount: filteredChecklistLines.length
        },
        returnedChecklistComplete: offset === 0 && lines.length === filteredChecklistLines.length
          && blockedOffset === 0 && blocked.length === checklist.blocked.length,
        pagingInstruction: "page describes lines (offset/limit); blockedPage describes unresolved entries (blockedOffset/blockedLimit). Read only the entries needed for the user's requested scope. For a summary or first N entries, use tool-provided family/scope subtotals and state the displayed subset; do not enumerate unrelated blocked entries. For a requested complete checklist, follow each nextOffset independently with expectedSnapshotId. If one list is exhausted, pass its totalRows as its offset while continuing the other. sourceTableReadComplete means all native source rows were read by the tool, not inspected by the model. Unreturned entries are not absent items; empty lines do not establish zero quantity.",
        coverageAssessment: {
          scope: candidateSource === "all_supported" ? "current_supported_candidate_families_only" : "selected_candidate_family_only", candidateFamily: candidateSource,
          sourceTableStatus: checklist.sourceRowsRead === 0 ? "empty" : "nonempty",
          ...(candidateSource==="takeoff_summary"?{candidateFamilyStatus:selectedSourceRows===0?"empty":"nonempty"}:{}),
          ...(selectedSourceRows === 0 ? { emptyResultMeaning: candidateSource === "all_supported" ? "no_candidates_in_current_supported_families" : "no_candidates_in_selected_family" } : {}),
          drawingQuantityEstablished: false, drawingQuantity: null
        },
        page: {offset, returnedRows: lines.length, totalRows: filteredChecklistLines.length,
          nextOffset: offset + lines.length < filteredChecklistLines.length ? offset + lines.length : null,
          snapshotId, sourceSha256: checklist.sourceSha256},
        blockedPage: {offset: blockedOffset, returnedRows: blocked.length, totalRows: checklist.blocked.length,
          nextOffset: blockedOffset + blocked.length < checklist.blocked.length ? blockedOffset + blocked.length : null,
          snapshotId, sourceSha256: checklist.sourceSha256},
        decisionBoundary: cadDecisionBoundary(candidateSource.startsWith("electrical_")?"source_electrical_properties_and_annotations":undefined), requiresHumanReview: true
      }, resultSummary);
    }

    const table = operation === "measure"
      ? "takeoff_summary"
      : firstStringValue(record.table, "takeoff_summary")!;
    if(operation==="query_evidence"&&["building_quantity_rules","building_quantity_objects"].includes(table)){
      const quantity=await cadBuildingQuantityEvidence(record,preview,runOptions.signal);
      return completed(input,{...quantity,ok:true,kind:"agent_cad",operation,projectId,drawing:publicDrawing(drawing),
        artifacts:await supplementalPreviewArtifacts??[]},`Read ${quantity.rows.length} source-bound building quantity record(s).`);
    }
    if (!CAD_TABLES.has(table) || (operation === "query_evidence" && !QUERY_TABLES.has(table))) {
      return failed(input, `CAD evidence table ${table} is not allowed for ${operation}.`);
    }
    const requestedLimit = numberLimit(record.limit, numberLimit(config.maxRows, 50, 200), 200);
    const fetchLimit = Math.max(requestedLimit, operation === "measure" ? 200 : requestedLimit);
    const specificationCandidate = table === "spec_segment_candidates" || table === "spec_segments";
    const filters = connectorFilters(record, table);
    const explicitFields = stringArrayValue(record.fieldNames);
    const defaultDrawingMetadata = operation === "query_evidence" && table === "drawings" && explicitFields.length === 0;
    const requestedFields = defaultDrawingMetadata ? CAD_QUERY_DRAWING_METADATA_FIELDS : explicitFields;
    const paged = record.offset !== undefined || record.expectedSnapshotId !== undefined;
    const offset = record.offset ?? 0;
    if(paged && (typeof offset !== "number" || !Number.isInteger(offset) || offset < 0 || offset > 1000000000))
      throw new Error("CAD offset must be a non-negative integer no greater than 1000000000");
    // Retain filter columns until local validation, then honor the caller's projection.
    // Summary schema is bounded and source-versioned. Read its complete native
    // row for validation, then honor the caller's projection below; this also
    // supports older schemas which do not yet have an evidenceJson column.
    const fetchFields = table === "takeoff_summary" ? [] : requestedFields.length
      ? [...new Set([...requestedFields, ...Object.keys(filters).filter(key => key !== "textContains"),
          ...(record.entityIds ? ["drawingId"] : []),
          ...(table === "spec_segments" ? ["unit", "rowKind"] : []),
          ...(filters.textContains ? ["text", "plainText", "rawText", "annotationText"] : [])])] : requestedFields;
    const response = await preview(
      table,
      fetchLimit,
      filters,
      fetchFields,
      {offset:offset as number,expectedSnapshotId:stringValue(record.expectedSnapshotId)}
    );
    if (filters.fileName && !response.fields.some(field => field.name === "fileName")) {
      throw new Error(`CAD table ${table} has no fileName row filter. Select the drawing with drawingId or drawingQuery and retry without fileName; this response does not establish an empty table.`);
    }
    if(table==="takeoff_summary")for(const field of explicitFields){
      if(!response.fields.some(column=>column.name===field))throw Error(`Unsupported native summary field: ${field}`);
    }
    const allRows = rowsAsRecords(response);
    if(table==="takeoff_summary")for(const row of allRows){
      if(row.methodVersion!=="recursive-insert-affine-aggregation-v5-source-visible")continue;
      const sha=response.page?.sourceSha256;if(!sha)throw Error("Source-visible measurement requires its native source page");
      nativeSummaryVisibility(row,sha);
    }
    if (record.entityIds) {
      const batchIds = cadEntityIds(record.entityIds), batchSet = new Set(batchIds);
      const page = response.page, sourceSha = page?.sourceSha256;
      if (!page?.snapshotId || typeof sourceSha !== "string" || !/^[a-f0-9]{64}$/u.test(sourceSha))
        throw new Error("CAD entity batch requires a snapshot-bound source SHA256 page.");
      if (record.expectedSnapshotId !== undefined && (typeof record.expectedSnapshotId !== "string" || page.snapshotId !== record.expectedSnapshotId))
        throw new Error("CAD entity batch snapshot changed; restart from offset zero.");
      if (page.offset !== offset || page.returnedRows !== allRows.length || !Number.isSafeInteger(page.totalRows)
        || page.totalRows < 0 || page.totalRows > batchIds.length || page.offset + allRows.length > page.totalRows
        || (!allRows.length && page.offset < page.totalRows)
        || page.nextOffset !== (page.offset + allRows.length < page.totalRows ? page.offset + allRows.length : null))
        throw new Error("CAD entity batch returned inconsistent filtered page cardinality.");
      const sourceDrawingId = `cad-drawing:${sourceSha.slice(0, 32)}`;
      if (allRows.some(row => row.drawingId !== sourceDrawingId))
        throw new Error("CAD entity batch rows do not match their source page drawing.");
      if (allRows.some(row => !batchSet.has(row.entityId!)) || new Set(allRows.map(row => row.entityId)).size !== allRows.length)
        throw new Error("CAD entity batch returned an unrequested or duplicate source entity.");
    }
    const matchingPreviewRows = allRows.filter((row) => matchesFilters(row, record, table));
    if(paged && !response.page) throw new Error("CAD connector did not return version-bound paging metadata");
    if(response.page && matchingPreviewRows.length !== allRows.length) throw new Error("CAD page filters disagree across query layers; page completeness is not established");
    const matchedRows = matchingPreviewRows.slice(0, requestedLimit);
    const filteredRows = requestedFields.length
      ? matchedRows.map((row) => Object.fromEntries(requestedFields.filter((field) => field in row).map((field) => [field, row[field]])))
      : matchedRows;
    const querySummary = cadQueryEvidenceSummary(table, filteredRows);
    const summaryMemberEvidence = operation === "query_evidence" && table === "takeoff_summary"
      ? cadSummaryMemberEvidence(matchedRows, response.page) : undefined;
    const artifacts = await supplementalPreviewArtifacts;
    const result = {
      ok: response.ok,
      kind: "agent_cad",
      operation,
      projectId,
      drawing: publicDrawing(drawing),
      table,
      ...(defaultDrawingMetadata?{drawingMetadataProjection:{scope:"source_identity_units_and_counts",
        scenePayloadIncluded:false,sceneCompletenessChecked:false,engineeringCalibrationChecked:false,
        instruction:"Drawing metadata does not establish visual completeness or engineering calibration. Use preview for scene content."}}:{}),
      filters: selectedFilters(record),
      ...(record.annotationText || record.textContains ? { textMatching: {
        annotationText: "exact_case_insensitive",
        textContains: "literal_substring_case_insensitive",
        instruction: "annotationText requires the whole text. Use textContains for title keywords such as 一层. An empty result does not prove a drawing or floor is absent."
      } } : {}),
      ...(table === "quantity_coverage" ? { quantityCoverageFieldMeanings: cadQuantityCoverageFieldMeanings } : {}),
      rows: filteredRows,
      ...(table === "spec_segments" ? {measurementContract: cadBoqMeasurementContract(matchedRows, "returned_native_rows")} : {}),
      ...(summaryMemberEvidence ? {summaryMemberEvidence} : {}),
      matched: filteredRows.length,
      ...(response.page ? {page:{...response.page,returnedRows:filteredRows.length,
        nextOffset:response.page.offset+filteredRows.length<response.page.totalRows?response.page.offset+filteredRows.length:null}} : {}),
      resultWindow: {
        scope: "connector_preview_window",
        requestedLimit,
        connectorReportedRowCount: response.rowCount,
        fetchedPreviewRows: allRows.length,
        matchedRowsInPreview: matchingPreviewRows.length,
        returnedRows: filteredRows.length,
        connectorPreviewTruncated: response.rowCount > allRows.length,
        localLimitTruncated: matchingPreviewRows.length > requestedLimit,
        returnedRowsTruncated: response.rowCount > allRows.length || matchingPreviewRows.length > requestedLimit,
        drawingWideCountEstablished: false,
        drawingWideAbsenceEstablished: false,
        instruction: "Counts describe this connector preview window. Local filtering and result limits may omit rows. Do not report matched as a drawing-wide device count or infer drawing-wide absence from zero returned rows."
      },
      querySummary,
      evidence: evidenceMetadata([response]),
      decisionBoundary: cadDecisionBoundary(),
      interpretationStatus: operation === "measure" ? "measurement_candidate" : "observable_cad_evidence",
      requiresHumanReview: true,
      artifacts,
      ...(specificationCandidate ? {
        approvalStatus: "candidate_only",
        automaticPromotionAllowed: false,
        quantityMutationAllowed: false,
        note: "Specification associations and midpoint segments are review candidates, not approved specifications or takeoff quantities. Blocked targets and unknown-unit values must not be counted as measured quantities."
      } : {}),
      ...(operation === "measure"
        ? { approvalStatus: "candidate_only", note: "Connector-derived measurements are not approved takeoff or BOQ quantities." }
        : {})
    };
    return completed(input, result, operation === "measure"
      ? `Returned ${filteredRows.length} governed CAD measurement candidate(s) for ${drawing.id}.`
      : `Returned ${filteredRows.length} governed CAD evidence row(s) from ${table} for ${drawing.id}.`
        + (summaryMemberEvidence ? " Summary only: actual member records read = 0; member evidence read complete = false. Use summaryMemberEvidence.plans[].primitiveQuery to read source members." : ""));
  } catch (error) {
    if (runOptions.signal?.aborted) throw error;
    return failed(input, error instanceof Error ? error.message : String(error));
  }

  async function preview(
    table: string,
    limit: number,
    filters?: Record<string, string | string[]>,
    fieldNames?: string[],
    paging?: {offset:number;expectedSnapshotId?:string}
  ) {
    throwIfAborted(runOptions.signal);
    const response = await dataConnection!.connectorObjectPreview!(
      tableObjectRef(drawing.objectRef, table),
      sourceTypeId!,
      {
        limit,
        ...paging,
        ...(filters && Object.keys(filters).length ? { filters } : {}),
        ...(fieldNames?.length ? { fieldNames } : {})
      },
      access,
      sourceId
    );
    throwIfAborted(runOptions.signal);
    if (!response) throw new Error(`CAD connector returned no ${table} preview.`);
    if (!response.ok && !(operation==="inspect"&&response.provenance?.diagnosticCodes?.includes("cad.table_projection_failed"))) {
      const diagnostics = response.provenance?.diagnostics?.filter((value) => typeof value === "string" && value.trim()) ?? [];
      const detail = diagnostics.slice(0, 3).map((value) => value.slice(0, 500)).join("; ");
      throw new Error(`CAD ${table} preview failed${detail ? `: ${detail}` : "."}`);
    }
    return response;
  }

}

/** A returned aggregate and its embedded ID sample are not a read of member records. */
export function cadSummaryMemberEvidence(
  rows: Array<Record<string, unknown>>,
  page?: {snapshotId?: string; sourceSha256?: string}
) {
  const references = rows.filter(row => row.entityType === "INSERT" && row.metricKind === "count");
  if (!references.length) return undefined;
  const base = {status: "summary_only" as const, returnedReferenceSummaryRows: references.length,
    actualMemberRecordsRead: 0, memberEvidenceReadComplete: false, installationQuantity: null,
    sourceSha256: page?.sourceSha256 ?? null, sourceSummarySnapshotId: page?.snapshotId ?? null,
    instruction: "This response read summary rows only: zero quantity_primitives member records were read, even if all summary pages or all embedded IDs are present. To verify every source member, call the exact primitiveQuery with offset 0, then follow that quantity_primitives page's nextOffset and expectedSnapshotId until null. Never copy the summary snapshot into a primitive query. An empty inserts query cannot establish completeness of the matching quantity_primitives records. Native reference count, source-record count and actually read member records are separate values. Do not claim complete member review from this summary."};
  if (!page?.snapshotId || typeof page.sourceSha256 !== "string" || !/^[a-f0-9]{64}$/.test(page.sourceSha256))
    return {...base, planStatus: "unavailable" as const, reason: "missing_source_bound_summary_page", plans: []};
  try {
    // Reuse the same strict native schema, identity and quantity validation as
    // the BoQ family. Only its per-summary read plans are exposed here; this
    // query window is never relabelled as a complete source-table read.
    const native = aggregateCadBoqSymbols(references, page.snapshotId, page.sourceSha256);
    const plans = native.lines.map(line => ({sourceSummaryId: line.sourceSummaryId, definitionName: line.definitionName,
      containerType: line.containerType, containerName: line.containerName, sourceLayer: line.sourceLayer,
      quantityScope: line.quantityScope, nativeReferenceCount: line.nativeReferenceCount,
      sourceRecordCount: line.sourceRecordCount, embeddedMemberIdCount: line.returnedEvidenceCount,
      embeddedMemberIdsTruncated: line.evidenceTruncated,
      actualMemberRecordsRead: 0, memberEvidenceReadComplete: false,
      primitiveQuery: {...line.primitiveQuery, offset: 0, limit: 200}}));
    return {...base, planStatus: native.blocked.length ? "partially_available" as const : "available" as const,
      plans, blockedPlans: native.blocked.map(row => ({sourceSummaryId: row.sourceSummaryId, reason: row.reason,
        actualMemberRecordsRead: 0, memberEvidenceReadComplete: false}))};
  } catch (error) {
    return {...base, planStatus: "unavailable" as const, reason: error instanceof Error ? error.message : String(error), plans: []};
  }
}

function cadDrawingProfileWithoutSceneTransport(value: Record<string, unknown>): Record<string, unknown> {
  const {
    previewDataUrl: _discardedLegacyPreview,
    sceneKind: _sceneKind,
    sceneVersion: _sceneVersion,
    sceneEncoding: _sceneEncoding,
    sceneData: _sceneData,
    sceneModelEntityCount: _sceneModelEntityCount,
    sceneReachableEntityCount: _sceneReachableEntityCount,
    sceneLayerCount: _sceneLayerCount,
    sceneBlockCount: _sceneBlockCount,
    sceneCompressedBytes: _sceneCompressedBytes,
    sceneUncompressedBytes: _sceneUncompressedBytes,
    sceneComplete: _sceneComplete,
    sceneError: _sceneError,
    ...profile
  } = value;
  return profile;
}

function cadUnitEvidence(value: Record<string, unknown> | undefined): Record<string, unknown> {
  const row = value ?? {};
  const nativeEvidenceText = stringValue(row.scaleInferenceEvidenceJson);
  const nativeEvidence = nativeEvidenceText ? recordValue(parseJsonEvidence(nativeEvidenceText)) : undefined;
  const drawingSha = stringValue(row.sha256) ?? stringValue(row.sourceSha256);
  const sourceBoundNativeEvidence = nativeEvidence && drawingSha && /^[a-f0-9]{64}$/.test(drawingSha)
    && nativeEvidence.sourceDrawingSha256 === drawingSha ? nativeEvidence : undefined;
  const conflictDetected = evidenceBoolean(row.unitConflictDetected);
  const declaredScaleToMeters = evidenceNumber(row.declaredScaleToMeters);
  const resolvedScaleToMeters = evidenceNumber(row.inferredScaleToMeters);
  const projectPolicy = recordValue(sourceBoundNativeEvidence?.projectUnitPolicy);
  const projectConfirmed = projectPolicy.sourceDrawingSha256 === drawingSha && projectPolicy.applied === true
    && projectPolicy.evidenceAuthority === "supplied_project_unit_confirmation";
  const resolutionStatus = projectConfirmed ? "project_confirmed"
    : conflictDetected
    ? "declared_resolved_conflict"
    : resolvedScaleToMeters === undefined
      ? "unresolved"
      : declaredScaleToMeters === undefined
        ? "inferred"
        : "declared_and_resolved_agree";
  return {
    declaredUnitsCode: stringValue(row.unitsCode),
    declaredUnit: cadDeclaredUnitLabel(row.unitsCode),
    declaredScaleToMeters,
    resolvedScaleToMeters,
    resolvedUnitSource: stringValue(row.unitSource),
    conflictDetected,
    conflictReason: stringValue(row.unitConflictReason),
    resolutionStatus,
    ...(projectConfirmed ? { projectUnitConfirmation: projectPolicy } : {}),
    lengthNormalizationAvailable: resolvedScaleToMeters !== undefined && resolvedScaleToMeters > 0,
    engineeringScaleVerification: {
      status: "not_established_by_this_metadata",
      verifiedScaleToMeters: null,
      instruction: "Declared/resolved agreement and absence of a conflict flag are not independent calibration. Inference sample counts describe parser evidence, not an approved engineering scale. Preserve source-unit measurements and label normalized values as conditional on the resolved scale. Do not infer a symbol, detail or component role merely because an unverified conversion makes it extremely small or large."
    },
    inferenceEvidence: {
      modelSpaceSpan: evidenceNumber(row.modelSpaceSpan),
      medianTextHeight: evidenceNumber(row.medianTextHeight),
      dimensionTextScaleRatio: evidenceNumber(row.dimensionTextScaleRatio),
      sampleCount: evidenceNumber(row.scaleInferenceSampleCount),
      methodVersion: stringValue(row.scaleInferenceMethodVersion),
      ...(nativeEvidenceText ? { nativeEvidence: sourceBoundNativeEvidence
        ?? { status: "invalid_or_missing_source_binding", engineeringScaleVerified: false } } : {})
    },
    instruction: resolvedScaleToMeters === undefined || resolvedScaleToMeters <= 0
      ? "No usable length scale is established. Keep lengths in drawing units; do not label them metres, substitute zero, or infer a scale from drawing discipline. Obtain source-bound unit or calibration evidence before normalized length takeoff."
      : projectConfirmed
      ? "Normalization uses the recorded project confirmation. Preserve source declarations, raw quantities, confirmer, reason and revision. A source override does not independently calibrate this drawing."
      : conflictDetected
      ? "Report both the declared and resolved scales plus the conflict reason. Normalization availability is not verified unit reliability: the conflict remains unresolved for engineering use until source-bound calibration confirms the scale. Do not call the units reliable or the conflict resolved merely because numeric lengths were produced."
      : "Use the resolved scale for normalized measurements and preserve the declared units code as source evidence."
  };
}

function cadEntityScopeReconciliation(
  drawing: Record<string, unknown> | undefined,
  scene: Record<string, unknown>
): Record<string, unknown> {
  const modelSpaceEntityCount = evidenceNumber(scene.modelEntityCount);
  const blockDefinitionEntityCount = evidenceNumber(scene.blockEntityCount);
  const overallEntityCount = evidenceNumber(scene.overallEntityCount);
  const accountedEntityCount = modelSpaceEntityCount !== undefined && blockDefinitionEntityCount !== undefined
    ? modelSpaceEntityCount + blockDefinitionEntityCount
    : undefined;
  return {
    drawingCatalogEntityCount: evidenceNumber(drawing?.entityCount),
    modelSpaceEntityCount,
    blockDefinitionEntityCount,
    overallEntityCount,
    accountedEntityCount,
    arithmeticConsistent: accountedEntityCount !== undefined && overallEntityCount !== undefined
      ? accountedEntityCount === overallEntityCount
      : undefined,
    scopeDefinitions: {
      modelSpaceEntityCount: "entities placed in model/layout scene space",
      blockDefinitionEntityCount: "entities stored inside block definitions",
      overallEntityCount: "model/layout entities plus block-definition entities"
    }
  };
}

function cadTopologyReconciliation(
  profile: Record<string, unknown> | undefined,
  drawing: Record<string, unknown> | undefined
): Record<string, unknown> {
  const modelComponents = evidenceRecords(profile?.modelSpaceTopologyComponents);
  const largest = modelComponents[0];
  const allEntityCount = modelComponents.reduce(
    (total, component) => total + (evidenceNumber(component.entityCount) ?? 0), 0);
  const allLengthRaw = modelComponents.reduce(
    (total, component) => total + (evidenceNumber(component.totalLength) ?? 0), 0);
  const largestEntityCount = evidenceNumber(largest?.entityCount) ?? 0;
  const largestLengthRaw = evidenceNumber(largest?.totalLength) ?? 0;
  const resolvedScaleToMeters = evidenceNumber(drawing?.inferredScaleToMeters);
  return {
    sourceUnitCode: stringValue(drawing?.unitsCode),
    resolvedScaleToMeters,
    modelSpaceComponentCount: modelComponents.length,
    allModelSpaceComponents: {
      entityCount: allEntityCount,
      totalLengthRaw: allLengthRaw,
      totalLengthM: resolvedScaleToMeters === undefined ? undefined : allLengthRaw * resolvedScaleToMeters
    },
    largestModelSpaceComponent: {
      componentRank: evidenceNumber(largest?.componentRank),
      entityCount: largestEntityCount,
      totalLengthRaw: largestLengthRaw,
      totalLengthM: resolvedScaleToMeters === undefined ? undefined : largestLengthRaw * resolvedScaleToMeters,
      openEndpointCount: evidenceNumber(largest?.openEndpointCount)
    },
    residualModelSpaceComponents: {
      componentCount: Math.max(0, modelComponents.length - 1),
      entityCount: allEntityCount - largestEntityCount,
      totalLengthRaw: allLengthRaw - largestLengthRaw,
      totalLengthM: resolvedScaleToMeters === undefined
        ? undefined
        : (allLengthRaw - largestLengthRaw) * resolvedScaleToMeters
    },
    scopeWarning: "The largest topology component is only one connected component and must not be reported as the whole drawing total."
  };
}

function cadMeasurementReconciliation(rows: Array<Record<string, string>>): Record<string, unknown> {
  const lengthRows = rows.filter((row) => row.metricKind === "length" &&
    row.containerName === "Model" && row.quantityScope === "placed_entity");
  const validMetres = (row: Record<string, string>) => row.normalizedUnit === "m" &&
    evidenceNumber(row.normalizedValue) !== undefined && evidenceNumber(row.normalizedValue)! >= 0;
  const scopedRows = lengthRows.filter(validMetres);
  const excludedLengthRows = lengthRows.filter(row => !validMetres(row)).map(row => ({
    summaryId: row.summaryId,
    normalizedValue: row.normalizedValue,
    normalizedUnit: row.normalizedUnit,
    reason: row.normalizedUnit !== "m" ? "normalized_length_unit_not_metres" : "invalid_or_negative_normalized_length"
  }));
  const undeterminedRows = scopedRows.filter((row) => undeterminedLayerName(row.layer));
  const otherRows = scopedRows.filter((row) => !undeterminedLayerName(row.layer));
  const all = cadMeasurementTotal(scopedRows);
  const undetermined = cadMeasurementTotal(undeterminedRows);
  const other = cadMeasurementTotal(otherRows);
  return {
    status: scopedRows.length ? excludedLengthRows.length ? "partial" : "reconciled" : "unavailable",
    scope: { containerName: "Model", quantityScope: "placed_entity", metricKind: "length", normalizedUnit: "m" },
    excludedLengthRows,
    allReturnedLength: all,
    undeterminedLayerLength: undetermined,
    otherReturnedLength: other,
    reconciliationDifference: all.normalizedValue - undetermined.normalizedValue - other.normalizedValue,
    layerTotals: [...new Set(scopedRows.map((row) => row.layer))].map((layer) => ({
      layer,
      classificationStatus: undeterminedLayerName(layer)
        ? "name_marked_undetermined_review_required"
        : "not_marked_undetermined_professional_classification_unapproved",
      ...cadMeasurementTotal(scopedRows.filter((row) => row.layer === layer))
    })),
    undeterminedDetection: {
      methodVersion: "layer-name-undetermined-marker-v1",
      professionalClassificationApplied: false,
      requiresHumanReview: undeterminedRows.length > 0
    },
    instruction: excludedLengthRows.length
      ? "This subtotal includes only finite nonnegative native-normalized metre values. Disclose excluded rows; do not describe the subtotal as all returned lengths or convert rejected units in the Agent."
      : undeterminedRows.length
      ? "Always disclose the undetermined-layer quantity separately and include it in the all-returned total."
      : "No returned layer name contains an undetermined marker; professional classification remains unapproved."
  };
}

function cadCapabilityInventory(
  profile: Record<string, unknown> | undefined,
  scene: Record<string, unknown>
): Record<string, unknown> {
  const entityCounts = new Map(
    evidenceRecords(profile?.entityTypeCounts).map((row) => [
      String(row.entityType ?? "").toLocaleUpperCase(),
      evidenceNumber(row.count) ?? 0
    ])
  );
  const capabilities = CAD_CAPABILITY_DEFINITIONS.map((definition) => {
    const sourceSignalCount = definition.sourceEntityTypes.reduce(
      (total, entityType) => total + (entityCounts.get(entityType) ?? 0), 0);
    return {
      table: definition.table,
      domain: definition.domain,
      labelZhHk: definition.labelZhHk,
      supportStatus: "supported_on_demand",
      sourceSignalCount,
      sourceEntityTypes: definition.sourceEntityTypes,
      sourceSignalStatus: sourceSignalCount > 0 ? "source_signals_present" : "no_source_signal_detected",
      queryHint: `operation=query_evidence; table=${definition.table}`
    };
  });
  return {
    catalogVersion: "cad-agent-capability-catalog-v1",
    supportedQueryTableCount: capabilities.length,
    capabilitySummaryZhHk: capabilities
      .map((capability) => `${capability.labelZhHk}（${capability.table}）`)
      .join("；"),
    capabilities,
    sceneProjectionStatus: scene.integrityStatus,
    sceneProjectionGaps: [
      ...evidenceRecords(scene.unsupportedTypes),
      ...evidenceRecords(scene.unsupportedBlockTypes)
    ],
    instruction: "supportStatus means the native parser can query the governed table. sourceSignalCount is only a cheap applicability signal, not the derived row count. Query the named table before claiming detected walls, rooms, openings, schedules, proxy semantics, or 3D modeler geometry; zero signals in this drawing do not mean the parser lacks the capability."
  };
}

function cadCrossReconciliation(
  topology: Record<string, unknown>,
  measurement: Record<string, unknown>
): Record<string, unknown> {
  const topologyAll = recordValue(topology.allModelSpaceComponents);
  const topologyLargest = recordValue(topology.largestModelSpaceComponent);
  const topologyResidual = recordValue(topology.residualModelSpaceComponents);
  const measuredAll = recordValue(measurement.allReturnedLength);
  const measuredUndetermined = recordValue(measurement.undeterminedLayerLength);
  const measuredOther = recordValue(measurement.otherReturnedLength);
  const metreValue = (value: Record<string, unknown>) => value.normalizedUnit === "m"
    ? evidenceNumber(value.normalizedValue) : undefined;
  const allTopologyLengthM = evidenceNumber(topologyAll.totalLengthM);
  const allMeasuredLengthM = metreValue(measuredAll);
  const largestTopologyLengthM = evidenceNumber(topologyLargest.totalLengthM);
  const otherMeasuredLengthM = metreValue(measuredOther);
  const residualTopologyLengthM = evidenceNumber(topologyResidual.totalLengthM);
  const undeterminedMeasuredLengthM = metreValue(measuredUndetermined);
  return {
    allModelSpace: {
      topologyLengthM: allTopologyLengthM,
      measuredLengthM: allMeasuredLengthM,
      topologyMinusMeasurementM: subtractEvidence(allTopologyLengthM, allMeasuredLengthM),
      topologyEntityCount: evidenceNumber(topologyAll.entityCount),
      measuredItemCount: evidenceNumber(measuredAll.itemCount)
    },
    largestTopologyVsOtherMeasured: {
      topologyLengthM: largestTopologyLengthM,
      measuredLengthM: otherMeasuredLengthM,
      topologyMinusMeasurementM: subtractEvidence(largestTopologyLengthM, otherMeasuredLengthM),
      topologyEntityCount: evidenceNumber(topologyLargest.entityCount),
      measuredItemCount: evidenceNumber(measuredOther.itemCount),
      identitySetsCompared: false
    },
    residualTopologyVsUndeterminedMeasured: {
      topologyLengthM: residualTopologyLengthM,
      measuredLengthM: undeterminedMeasuredLengthM,
      topologyMinusMeasurementM: subtractEvidence(residualTopologyLengthM, undeterminedMeasuredLengthM),
      topologyEntityCount: evidenceNumber(topologyResidual.entityCount),
      measuredItemCount: evidenceNumber(measuredUndetermined.itemCount),
      identitySetsCompared: false
    },
    instruction: "Matching entity counts do not prove matching entity identity or scope. Do not equate a topology component with a measurement class unless entity IDs were reconciled; report the length difference."
  };
}

function subtractEvidence(left: number | undefined, right: number | undefined): number | undefined {
  return left === undefined || right === undefined ? undefined : left - right;
}

function cadMeasurementTotal(rows: Array<Record<string, string>>) {
  return {
    normalizedValue: rows.reduce((total, row) => total + (evidenceNumber(row.normalizedValue) ?? 0), 0),
    normalizedUnit: rows[0]?.normalizedUnit,
    itemCount: rows.reduce((total, row) => total + (evidenceNumber(row.itemCount) ?? 0), 0),
    rowCount: rows.length,
    summaryIds: rows.map((row) => row.summaryId).filter(Boolean)
  };
}

function cadQueryEvidenceSummary(
  table: string,
  rows: Array<Record<string, string>>
): Record<string, unknown> {
  const identityField = [
    "segmentId", "candidateId",
    "specId", "associationId", "dimensionId", "dimensionAuditId", "spaceId", "wallId",
    "openingId", "openingTypeId", "gridAxisId", "materialRegionId", "titleBlockId",
    "textGridId", "symbolCandidateId", "insertId", "xrefId", "rasterReferenceId",
    "proxyEntityId", "modelerEntityId", "entityId", "textId", "evidenceId"
  ].find((field) => rows.some((row) => Boolean(row[field])));
  const identityValues = identityField
    ? rows.map((row) => row[identityField]).filter(Boolean)
    : [];
  const uniqueIdentityCount = new Set(identityValues).size;
  const contentKeys = rows.map((row) => JSON.stringify(row));
  const summary: Record<string, unknown> = {
    table,
    returnedRowCount: rows.length,
    identityField,
    uniqueIdentityCount: identityField ? uniqueIdentityCount : undefined,
    duplicateIdentityCount: identityField ? identityValues.length - uniqueIdentityCount : undefined,
    uniqueContentRowCount: new Set(contentKeys).size,
    duplicateContentRowCount: contentKeys.length - new Set(contentKeys).size,
    instruction: "Use these deterministic counts when reporting returned rows or duplicates; do not recount a truncated model preview."
  };
  if (table === "annotation_specs") {
    summary.annotationSpecDistribution = cadAnnotationSpecDistribution(rows);
    if (rows.some(row => row.specKind === "cable_core_section")) {
      summary.cableExpressions = cadCableExpressionSummary(rows);
      summary.cableComponentMeanings = {
        valuePrimary: "Core count inside the matched component, not installed cable count.",
        valueSecondary: "Cross-sectional area of one conductor in mm2, not rectangular width or route length.",
        boundary: "Read rawText for outer multiplicity and compound expressions. Parallel circuits, installed quantity and cable length are not resolved by these literal rows."
      };
    }
  }
  if (table === "spatial_evidence") {
    summary.deviceAnnotationCandidates = cadDeviceAnnotationSummary(rows);
  }
  if (table === "radial_geometry_candidates") {
    summary.radiusDistribution = cadNumericDistribution(rows, "radiusRaw");
    summary.sharedSupportRelationships = cadRadialSupportRelationships(rows);
    summary.geometryCandidateBoundary = {
      classification: "unresolved", installedQuantity: null,
      scope: "Direct ARC / near-circular ELLIPSE with LINE support, plus definition-internal candidates projected through INSERT paths. Candidate IDs distinguish repeated source handles. Instance clipping visibility, external support and other curve types remain unverified; inspect each row's methodVersion and evidenceJson for actual coverage.",
      instruction: "Use handle and evidenceJson to inspect source geometry and supporting lines. Projected coverage does not establish connectedness or component ownership. Larger nearby arcs provide context, not permission to discard small candidates. Neither all rows nor rows without larger neighbors are a door count. Confirm local drawing semantics and installation scope."
    };
  }
  return summary;
}

function cadAnnotationSpecDistribution(rows: Array<Record<string, string>>): Record<string, unknown> {
  const counts = new Map<string, { valuePrimary: string; valueSecondary?: string; unit: string; specKind: string; count: number }>();
  for (const row of rows) {
    const valuePrimary = row.valuePrimary ?? "";
    const unit = row.unit ?? "";
    const specKind = row.specKind ?? "";
    const valueSecondary = row.valueSecondary ?? "";
    const key = `${specKind}\u0000${valuePrimary}\u0000${valueSecondary}\u0000${unit}`;
    const existing = counts.get(key);
    if (existing) existing.count += 1;
    else counts.set(key, { valuePrimary, ...(valueSecondary ? {valueSecondary} : {}), unit, specKind, count: 1 });
  }
  return {
    rowCount: rows.length,
    groups: [...counts.values()].sort((left, right) => {
      const leftNumber = Number(left.valuePrimary);
      const rightNumber = Number(right.valuePrimary);
      if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber) && leftNumber !== rightNumber) {
        return leftNumber - rightNumber;
      }
      return `${left.specKind}\u0000${left.valuePrimary}\u0000${left.valueSecondary ?? ""}\u0000${left.unit}`
        .localeCompare(`${right.specKind}\u0000${right.valuePrimary}\u0000${right.valueSecondary ?? ""}\u0000${right.unit}`);
    }),
    instruction: "Group counts sum exactly to rowCount and apply only to the returned evidence window."
  };
}

function undeterminedLayerName(value: string | undefined): boolean {
  return /(?:未定(?:径|徑)|未确定|未確定|unknown|undetermined|unassigned|tbd)/iu.test(value ?? "");
}

function evidenceRecords(value: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object");
}

function evidenceNumber(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value !== "string" || !value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function evidenceBoolean(value: unknown): boolean {
  return value === true || value === "true";
}

function cadDrawingSelectorFromMessage(message: string | undefined): string | undefined {
  if (!message) return undefined;
  const quoted = message.match(/["“'‘「『]([^"”'’」』\r\n]+\.(?:dwg|dxf))["”'’」』]/iu)?.[1];
  if (quoted?.trim()) return quoted.trim();
  const unquoted = message.match(/([^\s，。；;！？!?"'“”‘’「」『』<>|：:（）()]+\.(?:dwg|dxf))/iu)?.[1]?.trim();
  if (!unquoted) return undefined;
  return unquoted.replace(
    /^(?:(?:请|請)?(?:针对|針對|关于|關於|解析|分析|查询|查詢|检查|檢查|查看|读取|讀取|打开|打開|选择|選擇|列出|给出|給出|从|從|在|对|對))+/u,
    ""
  );
}

function cadDrawingSelector(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return cadDrawingSelectorFromMessage(value) ?? (value.trim() || undefined);
}

function cadEvidenceArgumentsFromMessage(message: string | undefined): Record<string, unknown> {
  if (!message) return {};
  const inferred: Record<string, unknown> = {};
  const capabilityCatalogRequest = /(?:還|还)(?:有|能).{0,10}(?:解析|識別|识别)|(?:解析|識別|识别|支援|支持).{0,10}(?:能力|範圍|范围|類型|类型)|能力清單|能力清单|能力矩陣|能力矩阵/iu.test(message);
  const drawingInspectionRequest = /(?:看看|看下|查看|打開|打开|預覽|预览|概覽|概览|總覽|总览).{0,16}(?:這張|这张|該|该|CAD|DWG|DXF|圖則|图则|圖紙|图纸)|(?:圖則|图则|圖紙|图纸|CAD).{0,24}(?:身份|身分|圖層結構|图层结构|場景完整性|场景完整性|可視化|可视化)|(?:核對|核对|檢查|检查|解析).{0,24}(?:圖則身份|图则身份|圖紙身份|图纸身份|圖層結構|图层结构|場景完整性|场景完整性|可視化|可视化)/iu.test(message)
    && !/(?:數量|数量|工程量|長度|长度|面積|面积|周長|周长|規格|规格|候選|候选|BoQ|報價|报价|價格|价格|計價|计价|多少|統計|统计)/iu.test(message);
  const explicitOperation = message.match(
    /\boperation\s*[:=]\s*(list_drawings|inspect|query_evidence|measure|boq_candidates|prepare_boq)\b/iu
  )?.[1]?.toLocaleLowerCase();
  const drawingId = message.match(/\bdrawingId\s*[:=]\s*([^\s,，;；、]+)/iu)?.[1];
  const layer = message.match(/\blayer\s*[:=]\s*([^\s,，;；、]+)/iu)?.[1]
    ?? message.match(/([^\s,，;；、]+)\s*图层/u)?.[1];
  const entityType = message.match(/\bentityType\s*[:=]\s*([A-Za-z0-9_]+)/iu)?.[1]
    ?? message.match(/\b(LINE|LWPOLYLINE|POLYLINE|ARC|CIRCLE|ELLIPSE|SPLINE|INSERT|TEXT|MTEXT|HATCH|POINT|SOLID)\s*实体/iu)?.[1];
  const explicitTable = [...QUERY_TABLES].find((candidate) =>
    new RegExp(`(?:^|[^A-Za-z0-9_])${candidate}(?:$|[^A-Za-z0-9_])`, "iu").test(message)
  );
  const table = explicitTable ?? (capabilityCatalogRequest || drawingInspectionRequest
    ? undefined
    : CAD_QUERY_TABLE_ALIASES.find((alias) => alias.pattern.test(message))?.table);
  const metricKind = (message.match(/metricKind\s*[:=]\s*(length|area|count)\b/iu)?.[1]
    ?? message.match(/\b(length|area|count)\s*指标/iu)?.[1])?.toLocaleLowerCase();
  const limitText = message.match(/\blimit\s*[:=]\s*(\d{1,3})\b/iu)?.[1];
  const rejectsLeadingLimit = /(?:不要|不再|不需|无需|無需|別|别).{0,16}(?:只(?:取|返回|列出|顯示|显示)?|限制)?\s*前\s*\d{1,3}\s*(?:行|條|条|項|项)/u.test(message)
    || /\b(?:all|complete)\b.{0,24}\b(?:not|without)\b.{0,16}\b(?:first|limit)\b/iu.test(message);
  const naturalLimitText = rejectsLeadingLimit
    ? undefined
    : message.match(/(?:最多(?:返回|取|選取|选取|列出|顯示|显示)?|前)\s*(\d{1,3})\s*(?:行|條|条|項|项)/u)?.[1]
      ?? message.match(/\b(?:at\s+most|first)\s+(\d{1,3})\s+(?:rows?|items?|lines?)\b/iu)?.[1];
  const limit = limitText || naturalLimitText ? Number(limitText ?? naturalLimitText) : undefined;
  const explicitQuantityUnit = message.match(/\bquantityUnit\s*[:=]\s*(m(?:²|2)?|mm|cm|item|count)\b/iu)?.[1];
  const naturalQuantityUnit = /(?:長度|长度).{0,20}(?:單位|单位).{0,8}(?:為|为|是|=)?\s*[`'"“”]?m(?:\b|米)/iu.test(message)
    ? "m"
    : /(?:面積|面积|展開面積|展开面积).{0,20}(?:單位|单位).{0,8}(?:為|为|是|=)?\s*[`'"“”]?m(?:²|2)\b/iu.test(message)
      ? "m²"
      : undefined;
  const fieldNames = message.match(/\bfieldNames?\s*[:=]\s*([^;；\r\n]+)/iu)?.[1]
    ?.split(/[,，]/u)
    .map((value) => value.trim())
    .filter((value) => /^[A-Za-z][A-Za-z0-9_]{0,127}$/u.test(value))
    .slice(0, 64);
  if (drawingId) inferred.drawingId = drawingId;
  if (layer) inferred.layer = layer;
  if (entityType) inferred.entityType = entityType.toLocaleUpperCase();
  if (table) inferred.table = table;
  if (metricKind) inferred.metricKind = metricKind;
  if (explicitQuantityUnit || naturalQuantityUnit) {
    const normalizedQuantityUnit = (explicitQuantityUnit ?? naturalQuantityUnit)!;
    inferred.quantityUnit = normalizedQuantityUnit.toLocaleLowerCase() === "m2" ? "m²" : normalizedQuantityUnit;
  }
  if (limit && limit >= 1 && limit <= 200) inferred.limit = limit;
  if (!limitText && !naturalLimitText && (rejectsLeadingLimit || /(?:全部|所有|完整结果|完整結果|\ball\s+(?:matching\s+)?(?:results|rows|items)\b)/iu.test(message)))
    inferred.limit = 200; // A page size, never a claim that the full result fits one page.
  if (fieldNames?.length) inferred.fieldNames = fieldNames;
  if (explicitOperation) {
    inferred.operation = explicitOperation;
  } else if ((capabilityCatalogRequest || drawingInspectionRequest) && !explicitTable) {
    inferred.operation = "inspect";
  } else if (table === "takeoff_summary" && metricKind) {
    inferred.operation = "measure";
  } else if (table) {
    inferred.operation = "query_evidence";
  } else if (/\bmeasure\b/iu.test(message)) {
    inferred.operation = "measure";
  } else if (/\binspect\b/iu.test(message)) {
    inferred.operation = "inspect";
  } else if (/(?:有哪些|列出|查询).{0,12}(?:CAD|DWG|DXF).{0,8}(?:图纸|文件)/iu.test(message)) {
    inferred.operation = "list_drawings";
  }
  return { ...inferred, ...cadCandidateConstraintsFromMessage(message) };
}

async function selectDrawing(
  config: Record<string, unknown>,
  requestedId: string | undefined,
  drawingQuery: string | undefined,
  dataConnection: PlatformCoreDataConnectionOperations | undefined,
  sourceTypeId: string,
  sourceId: string,
  access: ReturnType<typeof projectAccessFromAgentInput> & { projectId: string },
  signal?: AbortSignal
): Promise<{ ok: true; drawing: CadDrawingBinding } | { ok: false; error: string; candidates?: CadDrawingBinding[] }> {
  const drawings = configuredDrawings(config);
  if (new Set(drawings.map((drawing) => drawing.id)).size !== drawings.length) {
    return { ok: false, error: "Configured CAD drawing IDs must be unique." };
  }
  const requested = drawingQuery ?? requestedId;
  if (!requested) {
    if (!drawings.length) {
      return { ok: false, error: "No governed CAD drawings are configured for this Agent." };
    }
    const drawingId = stringValue(config.defaultDrawingId) ?? drawings[0]?.id;
    const drawing = drawings.find((candidate) => candidate.id === drawingId);
    return drawing
      ? { ok: true, drawing }
      : { ok: false, error: "No default governed CAD drawing is configured for this Agent." };
  }
  const configured = matchDrawing(drawings, requested);
  if (configured.length === 1) return { ok: true, drawing: configured[0]! };
  if (configured.length > 1) return ambiguousDrawing(requested, configured);
  if (config.allowDiscoveredDrawings !== true) {
    return { ok: false, error: `CAD drawing ${requested} is not configured for this Agent.` };
  }
  const discovered = await discoverDrawings(
    dataConnection,
    config,
    sourceTypeId,
    sourceId,
    cadDrawingDiscoveryQuery(requested),
    numberLimit(config.maxDiscoveryRows, 100, 200),
    access,
    signal
  );
  if (!discovered.ok) return discovered;
  const matches = matchDrawing(discovered.drawings, requested);
  if (matches.length === 1) return { ok: true, drawing: matches[0]! };
  if (matches.length > 1) return ambiguousDrawing(requested, matches);
  return {
    ok: false,
    error: `No governed CAD drawing uniquely matched ${requested}.`,
    candidates: discovered.drawings.slice(0, 10)
  };
}

function configuredDrawings(config: Record<string, unknown>): CadDrawingBinding[] {
  return Array.isArray(config.drawings)
    ? config.drawings.map(recordValue).map((value) => ({
        id: stringValue(value.id) ?? "",
        name: firstStringValue(value.name, value.id) ?? "",
        objectRef: stringValue(value.objectRef) ?? "",
        ...(stringValue(value.path) ? { path: stringValue(value.path)! } : {})
      })).filter((value) => value.id && validDrawingObjectRef(value.objectRef))
    : [];
}


function matchDrawing(drawings: CadDrawingBinding[], requested: string): CadDrawingBinding[] {
  const query = normalizedDrawingSelector(requested);
  const exact = drawings.filter((drawing) => [drawing.id, drawing.name, drawing.path, drawing.objectRef, drawing.nativeDrawingId]
    .some((value) => value && normalizedDrawingSelector(value) === query));
  if (exact.length) return exact;
  return drawings.filter((drawing) => [drawing.id, drawing.name, drawing.path, drawing.objectRef]
    .some((value) => {
      if (!value) return false;
      const candidate = normalizedDrawingSelector(value);
      return candidate.includes(query) || query.includes(candidate);
    }));
}

function normalizedDrawingSelector(value: string): string {
  return value.trim().replace(/\\/gu, "/").toLocaleLowerCase();
}

function cadDrawingDiscoveryQuery(requested: string): string {
  const normalized = requested.trim().replace(/\\/gu, "/");
  const fileName = normalized.slice(normalized.lastIndexOf("/") + 1);
  return /\.(?:dwg|dxf)$/iu.test(fileName) ? fileName : requested;
}

function ambiguousDrawing(requested: string, candidates: CadDrawingBinding[]) {
  return {
    ok: false as const,
    error: `CAD drawing ${requested} matched multiple governed files; use an exact name or relative path.`,
    candidates: candidates.slice(0, 10)
  };
}

function publicDrawing(drawing: CadDrawingBinding) {
  return {
    id: drawing.id,
    name: drawing.name,
    ...(drawing.path ? { path: drawing.path } : {}),
    objectRef: drawing.objectRef,
    ...(drawing.fileId ? {
      fileId: drawing.fileId,
      sourceScope: drawing.sourceScope,
      sourceOrigin: drawing.sourceOrigin,
      ...(drawing.sourceResourceId ? { sourceResourceId: drawing.sourceResourceId } : {}),
      ...(drawing.sourceFileId ? { sourceFileId: drawing.sourceFileId } : {}),
      sourceSha256: drawing.sourceSha256
    } : {})
  };
}


function tableObjectRef(objectRef: string, table: string): string {
  // Payload metadata is an internal inspect transport, not an LLM evidence table.
  if (!CAD_TABLES.has(table) && table !== "scene_payload_chunks") throw new Error(`Unsupported CAD table ${table}.`);
  return objectRef.replace(/:table:drawings$/u, `:table:${table}`);
}

function cadEntityIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 200)
    throw new Error("CAD entityIds must contain 1 to 200 exact native entity IDs.");
  if (value.some(id => typeof id !== "string" || id.length !== 43 || !/^cad-entity:[a-f0-9]{32}$/u.test(id)))
    throw new Error("CAD entityIds must use exact cad-entity IDs returned by the selected drawing.");
  if (new Set(value).size !== value.length) throw new Error("CAD entityIds must not contain duplicates.");
  return value.slice() as string[];
}

function selectedFilters(record: Record<string, unknown>): Record<string, string | string[]> {
  const filters: Record<string, string | string[]> = Object.fromEntries([
    "layer", "entityType", "containerName", "containerType", "definitionName", "quantityScope", "metricKind",
    "calculation", "sourceUnitCode", "normalizedUnit",
    "specKind", "annotationText", "textContains", "targetEntityType", "fileName", "evidenceId",
    "layoutName", "layoutKind", "viewportNumber", "isOn", "isClipped", "handle",
    "annotationHandle", "annotationEntityId"
  ]
    .map((key) => {
      if (record[key] !== undefined && record[key] !== null && record[key] !== "" && typeof record[key] !== "string")
        throw new Error(`CAD ${key} must be a string filter; use entityIds for an entities batch.`);
      return [key, stringValue(record[key])] as const;
    })
    .filter((entry): entry is [string, string] => Boolean(entry[1])));
  if (record.entityIds !== undefined) filters.entityIds = cadEntityIds(record.entityIds);
  return filters;
}

function cadTextField(table: string): string {
  if (table === "texts" || table === "raster_texts") return "text";
  if (table === "annotation_specs") return "rawText";
  return "annotationText";
}

function connectorFilters(record: Record<string, unknown>, table: string): Record<string, string | string[]> {
  const filters: Record<string, string | string[]> = selectedFilters(record);
  if (filters.entityIds) {
    filters.entityId = filters.entityIds;
    delete filters.entityIds;
  }
  if (table === "radial_geometry_candidates" && filters.evidenceId) {
    filters.candidateId = filters.evidenceId;
    delete filters.evidenceId;
  }
  if(table === "spatial_evidence") {
    for(const [from,to] of [["layer","subjectLayer"],["entityType","subjectEntityType"],["handle","subjectHandle"]]) {
      if(filters[from]) {filters[to]=filters[from];delete filters[from];}
    }
  }
  if(table === "layers" && filters.layer) {filters.name=filters.layer;delete filters.layer;}
  if(table === "blocks" && filters.definitionName) {filters.name=filters.definitionName;delete filters.definitionName;}
  if (filters.annotationText && cadTextField(table) !== "annotationText") {
    filters[cadTextField(table)] = filters.annotationText;
    delete filters.annotationText;
  }
  if (table === "takeoff_summary" && filters.targetEntityType) {
    if (filters.entityType && filters.entityType !== filters.targetEntityType) {
      throw new Error("Conflicting entityType and targetEntityType filters for takeoff_summary.");
    }
    filters.entityType = filters.targetEntityType;
    delete filters.targetEntityType;
  }
  if (filters.metricKind) filters.metricKind = metricKindFilterValues(String(filters.metricKind));
  if (table === "quantity_primitives" || table === "takeoff_summary") {
    if (filters.evidenceId) {
      filters[table === "quantity_primitives" ? "quantityId" : "summaryId"] = filters.evidenceId;
      delete filters.evidenceId;
    }
    if (table === "quantity_primitives" && filters.metricKind) {
      filters.quantityKind = filters.metricKind;
      delete filters.metricKind;
    }
  }
  if (table === "spec_segment_candidates" || table === "spec_segments") {
    for (const [alias, field] of Object.entries({ layer: "targetLayer", entityType: "targetEntityType",
      evidenceId: table === "spec_segments" ? "segmentId" : "candidateId" })) {
      if (filters[alias]) { filters[field] = filters[alias]; delete filters[alias]; }
    }
  }
  return filters;
}

function matchesFilters(row: Record<string, string>, input: Record<string, unknown>, table?: string): boolean {
  const filters = selectedFilters(input);
  return Object.entries(filters).every(([key, expected]) => {
      const aliases = key === "layer" ? (table === "layers" ? ["name"] : ["layer", "layerName", "targetLayer", "subjectLayer"])
        : key === "definitionName" && table === "blocks" ? ["name"]
        : key === "handle" && table === "spatial_evidence" ? ["subjectHandle"]
        : key === "entityType" ? ["entityType", "subjectEntityType", "targetEntityType"]
        : key === "targetEntityType" && table === "takeoff_summary" ? ["entityType"]
        : key === "textContains" ? ["text", "plainText", "rawText", "annotationText"]
        : key === "annotationText" ? [cadTextField(table ?? "")]
        : key === "metricKind" && table === "quantity_primitives" ? ["quantityKind"]
        : key === "evidenceId" ? ["evidenceId", "summaryId", "topologyId", "entityId", "quantityId", "primitiveId", "specId", "associationId", "specTakeoffId", "specNetworkId", "candidateId", "segmentId", "referenceId", "rasterTextId", "layoutId", "viewportId"]
        : key === "entityIds" ? ["entityId"]
        : [key];
    const expectedValues = key === "metricKind"
      ? metricKindFilterValues(String(expected))
      : Array.isArray(expected) ? expected : [expected];
    return aliases.some((alias) => expectedValues.some(
      (value) => key === "textContains"
        ? row[alias]?.toLocaleLowerCase().includes(value.toLocaleLowerCase())
        : row[alias]?.trim().toLocaleLowerCase() === value.toLocaleLowerCase()
    ));
  });
}

function metricKindFilterValues(value: string): string[] {
  const normalized = value.trim().toLocaleLowerCase();
  const recognized = [
    ["length", ["length", "长度"]],
    ["area", ["area", "面积"]],
    ["count", ["count", "计数", "数量"]]
  ] as const;
  const values = recognized
    .filter(([, aliases]) => aliases.some((alias) => normalized.includes(alias)))
    .map(([metric]) => metric);
  return values.length ? values : [normalized];
}

function evidenceMetadata(responses: Array<{
  ok?:boolean;
  rowCount: number;
  rows: string[][];
  provenance: { provider: string; actionable: boolean; diagnostics?: string[] };
}>) {
  return responses.map((response) => ({
    provider: response.provenance.provider,
    actionable: response.provenance.actionable,
    status:response.ok===false?"unavailable":"available",
    rowCount: response.ok===false?null:response.rowCount,
    returnedRows: response.ok===false?null:response.rows.length,
    truncated: response.ok===false?null:response.rowCount > response.rows.length,
    diagnostics: response.provenance.diagnostics ?? []
  }));
}

function cadDecisionBoundary(evidenceScope="cad_geometry_only") {
  return {
    evidenceScope,
    standardsEvidencePresent: false,
    boqMappingEvidencePresent: false,
    professionalSemanticsApproved: false,
    finalTakeoffApproved: false,
    provisionalBoqCandidatesAllowed: true,
    graphicRoleEvidence: CAD_BOQ_SCOPE_SEMANTICS.graphicRole,
    pricingEvidence: CAD_BOQ_SCOPE_SEMANTICS.pricing,
    restrictionScope: "claims_not_supported_by_source_evidence_and_explicit_counting_rules",
    forbiddenConclusions: [
      "standard_identifier",
      "boq_code",
      "professional_classification",
      "final_takeoff_quantity"
    ],
    instruction: "Use source labels, model annotations and deterministic quantities to produce provisional BoQ rows with evidence and unresolved items. Explicit project legends and counting rules may support classification; cite their source. Distinguish source records from installed scope and component quantities. Do not invent standards, BoQ codes, classifications or final quantities. This CAD response alone does not approve installation quantities."
  };
}

function completed(input: unknown, result: Record<string, unknown>, summary: string): PlatformToolRun {
  return {
    tool: PLATFORM_AGENT_CAD_TOOL,
    call: toolCall(PLATFORM_AGENT_CAD_TOOL, input, summary),
    result: result.ok === false ? { ...result, failureSemantics:isCadPartialInspection(result)
      ?CAD_PARTIAL_INSPECTION_SEMANTICS:CAD_FAILURE_SEMANTICS } : result
  };
}

function failed(input: unknown, error: string, candidates: CadDrawingBinding[] = []): PlatformToolRun {
  return completed(input, {
    ok: false,
    kind: "agent_cad",
    failureSemantics: CAD_FAILURE_SEMANTICS,
    error,
    ...(candidates.length ? { candidates: candidates.map(publicDrawing) } : {}),
    rows: [],
    requiresHumanReview: true
  }, `Governed CAD tool failed: ${error}`);
}
