import {validateSourceMemberSelection,reviewSourceMemberPublicResult} from "./cad_source_member_selection.js";
import {SOURCE_HATCH_TABLE,SOURCE_HATCH_FILTERS,validateSourceHatchSelection,projectSourceHatchPage} from "./cad_source_hatch_diagnostics.js";
import {cadTextStandardCodeFilters} from "./cad_text_standard_code.js";
import {reviewSourceAreaAnnotations,reviewSourceCableAnnotations,reviewSourceDimensionAnnotations,reviewSourcePipeAnnotations} from './cad_source_area_annotations.js';
import {reviewCadMechanicalDimensions} from './cad_mechanical_dimension_review.js';
import {reviewCadThreadedHoleAnnotations} from './cad_threaded_hole_review.js';
import {reviewCadHoleGeometry} from './cad_hole_geometry_review.js';
import {readCadExplicitModelLeaders} from './cad_model_leader_evidence.js';
import {readCadSlotAnnotations} from './cad_slot_annotations.js';
import {reviewCadSlotGeometry} from './cad_slot_geometry.js';
import {readCadSurfaceRoughnessAnnotations} from './cad_surface_roughness_review.js';
import {readCadModelEdgeContacts} from './cad_model_edge_contacts.js';
import {readCadWeldAnnotations,reviewCadWeldEdgeLengths} from './cad_weld_review.js';
import {readCadSheetMetalBendAnnotations,reviewCadBendLineGeometry} from './cad_sheet_metal_bend_review.js';
import {reviewCadRecessedHoleAnnotations} from './cad_recessed_hole_review.js';
import {readCadRadialDimensions,reviewCadRadialDimensions} from './cad_radial_dimension_review.js';
import {CAD_GEOMETRIC_TOLERANCE_TABLE,CAD_GEOMETRIC_TOLERANCE_FIELDS,CAD_GEOMETRIC_TOLERANCE_FILTERS,
  reviewCadGeometricTolerancePage} from './cad_geometric_tolerance_review.js';
import {reviewCadBendScheduleLinks,reviewCadSourceScheduleTables} from "./cad_source_schedule_tables.js";
import {reviewCadSiteParking} from "./cad_site_parking_review.js";
import {reviewCadSiteContours} from "./cad_site_contour_review.js";
import {cadSitePlantingLayersOnPage,reviewCadSitePlanting} from "./cad_site_planting_review.js";
import {cadSiteRoadLayersOnPage,reviewCadSiteRoads} from "./cad_site_road_review.js";
import {reviewCadFlangeHoles} from "./cad_flange_hole_review.js";
import {createCadModelGeometrySource,type CadModelGeometryRead} from "./cad_source_model_geometry.js";
import {beginCadLiveRead,sealCadLiveRead} from "./cad_read_provenance.js";
import {CAD_QUANTITY_COVERAGE_FIELDS,projectCadWallCandidateCoverage,projectCadWallInventoryWitness} from "./cad_quantity_coverage_projection.js";
import {cadSourceEvidenceProfile,cadSourceEvidenceSelection,projectCadSourceEvidenceWindow,projectCadSourceEvidenceBundle,
  CAD_SOURCE_EVIDENCE_WINDOW_BYTES,CAD_SOURCE_EVIDENCE_BUNDLE_MAX_ITEMS} from './cad_source_evidence.js';
import {fitsCadResultBudget,fitsCadWorkerQuantityPageBudget} from "./cad_result_budget.js";
import type {PlatformOperationContext} from "../operations/platform_operation_registry.js";
import type {CadReadRequest, CadReadResponse} from "./cad_contract.js";
import {cadSourceAuthority, withCadSourceBytes, cadDenied, CadError, type CadSourceServices} from "./cad_source.js";
import {readCadSourceViews} from './cad_source_views_read.js';
import {BUILDING_AREA_TABLE,BUILDING_WALL_TABLE,BUILDING_QUANTITY_TABLES,BuildingQuantitySelectionError,buildingQuantityBusinessProjection,queryBuildingQuantityTable} from "./quantities/building_quantity_native.js";
import {buildingQuantityFilterFields} from "./quantities/building_quantity_filters.js";
import {createBuildingQuantitySnapshotHints} from "./quantities/building_quantity_snapshot_hints.js";
import type {createCadAreaJobUnitWitness} from './cad_area_job_unit_witness.js';
const quantitySnapshotHints=new WeakMap<CadSourceServices,ReturnType<typeof createBuildingQuantitySnapshotHints>>();
export const CAD_PUBLIC_TABLES = new Set([SOURCE_HATCH_TABLE,"drawings","layers","blocks","layouts","viewports","texts","dimensions","entities","inserts","xrefs","quantity_primitives","spaces","takeoff_summary","quantity_coverage",...BUILDING_QUANTITY_TABLES]);
const QUANTITY_FIELDS = new Set(["quantityId","drawingId","entityId","sourceInstanceEntityId","handle","containerType","containerName","layer",
  "entityType","definitionName","quantityScope","quantityKind","sourceValue","sourceUnitCode","normalizedValue","normalizedUnit","calculation","geometrySource","methodVersion","evidenceJson"]);
const ENTITY_EVIDENCE_FIELDS = new Set(['entityId','handle','containerType','containerName','entityType','layer']);
const SPACE_FIELDS = new Set(['spaceId','drawingId','entityType','containerType','containerName','layer','areaRaw','areaNormalizedM2','perimeterRaw','centroidX','centroidY',
  'primaryLabel','primaryLabelHeight','labelCount','labelsJson','unitSource','methodVersion','legacySpaceId','spaceIdentityVersion','identityEvidenceJson','sourceFrameId','scopeStatus','scopeReviewJson']);
const TAKEOFF_SUMMARY_FIELDS = new Set(["summaryId","drawingId","drawingSourceSha256","containerType","containerName","layer","entityType","definitionName",
  "quantityScope","metricKind","sourceUnitCode","normalizedUnit","itemCount","sourceValue","normalizedValue","evidenceCount","evidenceEntityIdsJson",
  "evidenceTruncated","calculation","methodVersion","evidenceJson"]);
const TEXT_FIELDS = new Set(["drawingId","entityId","handle","containerName","entityType","layer","text","plainText","textRole","elevationMeters",
  "insertX","insertY","insertZ","height","rotation","style","styleEvidenceJson","orientationEvidenceJson"]);
const DRAWING_METADATA_FIELDS = new Set(["drawingId","fileName","format","acadVersion","encoding","sha256","unitsCode","unitSource",
  "inferredScaleToMeters","declaredScaleToMeters","unitConflictDetected","unitConflictReason","nativeScanStatus",
  "entityCount","layoutCount","layerCount","blockCount","proxyEntityCount"]);
const INSERT_METADATA_FIELDS = new Set(["drawingId","entityId","handle","containerName","layer","blockName","scaleX","scaleY","scaleZ","rotation"]);
const DIMENSION_AUDIT_TABLE = "dimension_audit";
const DIMENSION_AUDIT_FIELDS = new Set(["auditId","drawingId","dimensionEntityId","handle","layer","containerName","dimensionType",
  "annotatedValue","measuredValue","differenceRaw","deviationPct","severity","methodVersion"]);
const DIMENSION_AUDIT_FILTERS = new Set(["auditId","dimensionEntityId","handle","layer","containerName","severity"]);
function dimensionAuditAnnotation(value:unknown,record:Record<string,string>,sourceSha256:string):string {
  if (typeof value!=="string"||Buffer.byteLength(value)>65536) return cadDenied("CAD dimension audit evidence is missing or oversized.",502);
  let evidence:unknown;
  try { evidence=JSON.parse(value); } catch { return cadDenied("CAD dimension audit evidence is malformed.",502); }
  if (!evidence||typeof evidence!=="object"||Array.isArray(evidence)) return cadDenied("CAD dimension audit evidence is malformed.",502);
  const {rawOverrideText,sourceDrawingSha256,dimensionEntityId,handle,layer,methodVersion}=evidence as Record<string,unknown>;
  if (sourceDrawingSha256!==sourceSha256||dimensionEntityId!==record.dimensionEntityId||handle!==record.handle
    ||layer!==record.layer||methodVersion!==record.methodVersion||typeof rawOverrideText!=="string"||Buffer.byteLength(rawOverrideText)>32768) {
    return cadDenied("CAD dimension audit evidence does not match its source row.",502);
  }
  return rawOverrideText;
}
const PUBLIC_FIELDS = new Set(["drawingId","fileName","format","acadVersion","encoding","sha256","unitsCode","unitSource","inferredScaleToMeters","declaredScaleToMeters",
  "unitConflictDetected","unitConflictReason","entityCount","layoutCount","layerCount","blockCount","proxyEntityCount","nativeScanStatus",
  "entityId","entityType","objectId","handle","name","layer","layerName","color","flags","lineType","lineWeight","visible","definitionName","blockName",
  "containerType","containerName","layoutName","text","value","textValue","dimensionType","measurement","actualMeasurement","x","y","z","startX","startY","startZ",
  "endX","endY","endZ","centerX","centerY","centerZ","radius","length","area","volume","rotation","scaleX","scaleY","scaleZ","closed","vertexCount",
  "primitiveId","summaryId","metricKind","quantityScope","sourceUnitCode","normalizedUnit","itemCount","sourceValue","normalizedValue","evidenceCount",
  "evidenceEntityIdsJson","evidenceTruncated","calculation","count","type","status","reason","coverage","eligible","quantityEligible","quantitySource","sourceFrameId"]);
const SELECTABLE_TABLE_FIELDS:Readonly<Partial<Record<string,ReadonlySet<string>>>>= {
  quantity_primitives:QUANTITY_FIELDS, spaces:SPACE_FIELDS, entities:ENTITY_EVIDENCE_FIELDS,
  drawings:DRAWING_METADATA_FIELDS, texts:TEXT_FIELDS, inserts:INSERT_METADATA_FIELDS,
};
const PUBLIC_TABLE_FIELDS:Readonly<Record<string,ReadonlySet<string>>>= {
  [DIMENSION_AUDIT_TABLE]:DIMENSION_AUDIT_FIELDS, texts:TEXT_FIELDS, quantity_coverage:CAD_QUANTITY_COVERAGE_FIELDS,
  [CAD_GEOMETRIC_TOLERANCE_TABLE]:CAD_GEOMETRIC_TOLERANCE_FIELDS,
  spaces:SPACE_FIELDS, quantity_primitives:QUANTITY_FIELDS, takeoff_summary:TAKEOFF_SUMMARY_FIELDS,
};
const FILTER_TABLE_FIELDS:Readonly<Record<string,ReadonlySet<string>>>= {
  [CAD_GEOMETRIC_TOLERANCE_TABLE]:CAD_GEOMETRIC_TOLERANCE_FILTERS,
  texts:new Set([...PUBLIC_FIELDS,"plainText","textContains","standardCode"]),
  spaces:new Set([...SPACE_FIELDS,'sourceMemberLayer']), takeoff_summary:TAKEOFF_SUMMARY_FIELDS,
  quantity_coverage:CAD_QUANTITY_COVERAGE_FIELDS, building_quantity_rules:new Set<string>(),
};
const QUANTITY_FILTER_FIELDS=new Set([...QUANTITY_FIELDS,'metricKind','primitiveId']);
const BUILDING_PRIMITIVE_FILTER_FIELDS=new Set([...QUANTITY_FILTER_FIELDS,'quantitySource']);
export async function queryCadSource(services: CadSourceServices, context: PlatformOperationContext, request: Extract<CadReadRequest, {action: "inspect" | "query"}>, prepared?: {source: Awaited<ReturnType<typeof cadSourceAuthority>>; content: Buffer; authorize?: () => Promise<void>;delivery?:"worker_quantity_snapshot";wallInventoryWitness?:true;areaUnits?:ReturnType<typeof createCadAreaJobUnitWitness>}) {
  const source = prepared?.source ?? await cadSourceAuthority(services, context, request, request), table = request.action === "inspect" ? "drawings" : request.table;
  const dimensionAudit = table === DIMENSION_AUDIT_TABLE && request.action === "query";
  const geometricTolerance=table===CAD_GEOMETRIC_TOLERANCE_TABLE&&request.action==='query';
  const internalQuantityPage=prepared?.delivery==="worker_quantity_snapshot";
  const areaUnits=internalQuantityPage&&table===BUILDING_AREA_TABLE?prepared.areaUnits:undefined;
  if(internalQuantityPage&&table!==BUILDING_AREA_TABLE&&table!==BUILDING_WALL_TABLE)
    return cadDenied("Worker quantity delivery requires a fixed area or wall table.",400);
  if (!dimensionAudit && !geometricTolerance && !CAD_PUBLIC_TABLES.has(table)) return cadDenied("CAD table is outside the current native business read contract.", 422);
  if (/\.pdf$/iu.test(source.file!.fileName)) return cadDenied("PDF drawings require the independent native drawing-document provider; DWG/DXF query cannot substitute for it.", 422);
  if(table===SOURCE_HATCH_TABLE&&request.action==="query")validateSourceHatchSelection(request);
  const sourceMemberSelection=request.action==='query'?validateSourceMemberSelection(table,request.filters):false;
  const evidenceProfile=cadSourceEvidenceProfile(table),selectableFields=SELECTABLE_TABLE_FIELDS[table];
  const areaMetadata=request.action==='query'&&table==='spaces'&&request.fields===undefined&&request.evidenceWindow===undefined&&request.evidenceBundleWindow===undefined;
  const delivery:ReturnType<typeof cadSourceEvidenceSelection>=request.action==='query'?cadSourceEvidenceSelection(areaMetadata?{...request,fields:[...SPACE_FIELDS].filter(name=>name!=='identityEvidenceJson')}:request,evidenceProfile,selectableFields):{};
  const selectedNativeFields=geometricTolerance?[...CAD_GEOMETRIC_TOLERANCE_FIELDS,'evidenceJson']:delivery.fields&&selectableFields
    ?[...selectableFields].filter(name=>delivery.fields!.has(name)||name===evidenceProfile?.idField)
    :undefined;
  const limit = request.action === "inspect" || delivery.window ? 1 : delivery.bundle?delivery.bundle.rowIds.length:request.limit ?? 50, offset = request.action === "query" ? request.offset ?? 0 : 0;
  // Building paths delegate to the same native quantity table. Its filter
  // names must not switch back to the generic public projection's aliases.
  const primitiveSource = table === "quantity_primitives" || table === "building_quantity_objects"
    && request.action === "query" && request.filters?.quantitySource === "quantity_primitives";
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200 || !Number.isSafeInteger(offset) || offset < 0 || offset > 1000000)
    return cadDenied("Invalid CAD row window.", 400);
  if (request.action === "query" && request.filters) {
    const entries = Object.entries(request.filters);
    const fixedSource=table===BUILDING_AREA_TABLE?"spaces":table===BUILDING_WALL_TABLE?"walls":undefined;
    const buildingObjects=table==="building_quantity_objects"||fixedSource!==undefined;
    const buildingFields=buildingObjects?buildingQuantityFilterFields(fixedSource??request.filters.quantitySource??"spec_segments"):undefined;
    if(buildingObjects&&!buildingFields||fixedSource&&request.filters.quantitySource!==undefined&&request.filters.quantitySource!==fixedSource)return cadDenied("Unsupported building quantity source selection.",400);
    // Global expansion diagnostics have their own schema: generic geometry
    // selectors could silently hide the sole partial-coverage witness.
    const allowedFields=dimensionAudit?DIMENSION_AUDIT_FILTERS:table===SOURCE_HATCH_TABLE?SOURCE_HATCH_FILTERS:primitiveSource?(table==="building_quantity_objects"?BUILDING_PRIMITIVE_FILTER_FIELDS:QUANTITY_FILTER_FIELDS):buildingObjects?new Set([...buildingFields!,"quantitySource"]):FILTER_TABLE_FIELDS[table]??PUBLIC_FIELDS;
    if(request.filters.quantitySource!==undefined&&!BUILDING_QUANTITY_TABLES.has(table))return cadDenied("Quantity source selection belongs to building quantity tables.",400);
    if (entries.length > 16 || entries.some(([key, value]) => !allowedFields.has(key) || (Array.isArray(value) ? value.length > 20 || value.some(item => typeof item !== "string" || item.length > 256) : typeof value !== "string" || value.length > 256)))
      return cadDenied("CAD filters must select bounded public business fields.", 400);
  }
  let filters=request.action==="query"?request.filters:undefined;
  if(table==="texts"&&filters) filters=cadTextStandardCodeFilters(filters);
  if(primitiveSource&&filters){
    const normalized={...filters};
    for(const [alias,canonical] of [["metricKind","quantityKind"],["primitiveId","quantityId"]] as const){
      if(Object.hasOwn(normalized,alias)){
        if(Object.hasOwn(normalized,canonical))return cadDenied("Select either the canonical quantity field or its alias, not both.",400);
        normalized[canonical]=normalized[alias]!;delete normalized[alias];
      }
    }
    filters=normalized;
  }
  if (offset > 0 && (request.action !== "query" || !request.expectedSnapshotId)) return cadDenied("CAD continuation requires its native snapshot identity.", 400);
  const quantityHintKey=request.action==="query"&&(table===BUILDING_AREA_TABLE||table===BUILDING_WALL_TABLE||
    table==="building_quantity_objects"&&(filters?.quantitySource==="spaces"||filters?.quantitySource==="walls"))
    &&typeof source.fingerprint==="string"?JSON.stringify([source.fingerprint,source.file!.fileId,source.file!.sha256]):undefined;
  let hints=quantityHintKey?quantitySnapshotHints.get(services):undefined;
  if(quantityHintKey&&!hints){hints=createBuildingQuantitySnapshotHints();quantitySnapshotHints.set(services,hints);}
  // Native transport invokes the owner's callback at its IO boundaries;
  // legacy adapters still need the owner's outer query checks as well.
  const ownerCallbackFenced=services.engine.queryAuthorization==="owner_callback_fenced";
  const queryBatch=ownerCallbackFenced&&services.engine.queryResponseOwnership==="independent"?services.engine.queryBatch?.bind(services.engine):undefined;
  const execute = async (content: Buffer) => {
    if (request.action === "query" && BUILDING_QUANTITY_TABLES.has(table)) {
      await source.assertCurrent();
      let pageLimit = limit, pinnedSnapshotId = request.expectedSnapshotId;
      for (;;) {
        let freshUnitPair=false;
        const projected = await queryBuildingQuantityTable({sourceSha256:source.file!.sha256,table,limit:pageLimit,offset,
          ...(internalQuantityPage&&table===BUILDING_WALL_TABLE?{includeWallInventoryWitness:true}:{}),
          independentQueryResponses:services.engine.queryResponseOwnership==="independent",
          ...(queryBatch&&(!areaUnits||areaUnits.needsBatch(offset,pageLimit))?{queryBatch:async queries=>{
            context.signal?.throwIfAborted();
            const result=await queryBatch({fileName:source.file!.fileName,content,projectUnitPolicy:source.units.policy,queries,
              ...(internalQuantityPage&&table===BUILDING_WALL_TABLE?{wallSnapshot:true}:{}),
              authorize:async()=>{await source.assertCurrent();await prepared?.authorize?.();}},context.signal);
            context.signal?.throwIfAborted();
            if(areaUnits&&queries[0]&&result[0]){areaUnits.accept(queries[0],result[0]);freshUnitPair=true;}
            return result;
          }}:{}),
          expectedSnapshotId:pinnedSnapshotId,...(offset>0&&quantityHintKey?{nativeSnapshotHint:hints?.get(quantityHintKey,pinnedSnapshotId)}:{}),filters,
          query:async query=>{
            const retained=areaUnits?.read(query);
            if(retained){context.signal?.throwIfAborted();return retained;}
            if(!ownerCallbackFenced){await source.assertCurrent(); await prepared?.authorize?.();}context.signal?.throwIfAborted();
            const result=await services.engine.query({fileName:source.file!.fileName,content,projectUnitPolicy:source.units.policy,query,
              authorize:async()=>{await source.assertCurrent();await prepared?.authorize?.();}},context.signal);
            if(!ownerCallbackFenced)await source.assertCurrent();context.signal?.throwIfAborted();
            return result;
          }}).catch(error=>{if(quantityHintKey)hints?.forget(quantityHintKey,pinnedSnapshotId);if(error instanceof BuildingQuantitySelectionError)throw new CadError(error.code,error.message,error.status);throw error;});
        const projection={source:source.pin!,...buildingQuantityBusinessProjection(projected)};
        if ((internalQuantityPage?fitsCadWorkerQuantityPageBudget:fitsCadResultBudget)(projection)) {
          areaUnits?.acceptPage(projection.page,freshUnitPair);
          return projection;
        }
        if (pageLimit === 1) return cadDenied("A single CAD quantity row or its coverage exceeds the response budget; select a narrower source scope.",413);
        // Re-query the complete smaller selection: page reviews must describe
        // the delivered rows, not the larger selection that exceeded the budget.
        pinnedSnapshotId ??= projected.page.snapshotId;
        pageLimit = Math.max(1, Math.floor(pageLimit / 2));
      }
    }
    let pageLimit=limit,pinnedSnapshotId=request.action==="query"?request.expectedSnapshotId:undefined;
    for(;;){
      if(!ownerCallbackFenced){await source.assertCurrent();await prepared?.authorize?.();}context.signal?.throwIfAborted();
      const result = await services.engine.query({fileName: source.file!.fileName, content, projectUnitPolicy: source.units.policy, authorize: async () => {await source.assertCurrent(); await prepared?.authorize?.();},
        query: {table, limit:pageLimit, offset, ...(pinnedSnapshotId ? {expectedSnapshotId:pinnedSnapshotId} : {}),
          ...(delivery.window||delivery.bundle?{fieldNames:[evidenceProfile!.idField,evidenceProfile!.evidenceField]}:selectedNativeFields?{fieldNames:selectedNativeFields}:{}),
          ...(filters ? {filters} : {})}}, context.signal);
      context.signal?.throwIfAborted(); if(!ownerCallbackFenced)await source.assertCurrent();
      if (result.ok !== true || result.sourceSha256 !== source.file!.sha256 || result.rows.length > pageLimit || result.fields.length > 256 || new Set(result.fields.map(field=>field.name)).size!==result.fields.length
        || result.rows.some(row => !Array.isArray(row) || row.length !== result.fields.length)) return cadDenied("CAD parser response does not match its exact source or row budget.", 502);
      const page = result.page;
      if (!page || !/^[A-Za-z0-9_.:-]{1,512}$/u.test(page.snapshotId) || page.offset !== offset || page.returnedRows !== result.rows.length
        || !Number.isSafeInteger(page.totalRows) || page.totalRows < offset + result.rows.length || page.nextOffset !== null && (!Number.isSafeInteger(page.nextOffset) || page.nextOffset <= offset || page.nextOffset !== offset + result.rows.length || page.nextOffset >= page.totalRows)
        || page.nextOffset === null && offset + result.rows.length < page.totalRows
        || pinnedSnapshotId && page.snapshotId !== pinnedSnapshotId
        || page.sourceSha256 !== undefined && page.sourceSha256 !== source.file!.sha256) return cadDenied("CAD native page identity changed or exceeded its bounded selection.", 409);
      const sourceMembershipSelection=sourceMemberSelection?reviewSourceMemberPublicResult(result,source.file!.sha256,page):undefined;
      if(delivery.window){
        const projection=projectCadSourceEvidenceWindow(evidenceProfile!,delivery.window,source.pin!,page.snapshotId,result.fields,result.rows,page.totalRows);
        if(!fitsCadResultBudget(projection))return cadDenied("Source evidence window metadata exceeds the bounded delivery budget.",413);
        await prepared?.authorize?.();context.signal?.throwIfAborted();return projection;
      }
      if(delivery.bundle){
        const projection=projectCadSourceEvidenceBundle(evidenceProfile!,delivery.bundle,source.pin!,page.snapshotId,result.fields,result.rows,page.totalRows);
        if(!fitsCadResultBudget(projection))return cadDenied('Source evidence bundle window metadata exceeds the bounded delivery budget.',413);
        await prepared?.authorize?.();context.signal?.throwIfAborted();return projection;
      }
      if(table===SOURCE_HATCH_TABLE){
        const projection=projectSourceHatchPage(result,source.pin!,page,filters);
        if(fitsCadResultBudget(projection))return projection;
        if(pageLimit===1||result.rows.length<=1)return cadDenied("Source diagnostic row exceeds the public response budget.",413);
        pinnedSnapshotId??=page.snapshotId;pageLimit=Math.max(1,Math.floor(pageLimit/2));continue;
      }
      const publicFields = PUBLIC_TABLE_FIELDS[table]??PUBLIC_FIELDS;
      const fields = result.fields.map((field, index) => ({field, index})).filter(({field}) => publicFields.has(field.name)&&(!delivery.fields||delivery.fields.has(field.name)));
      if (delivery.fields && !evidenceProfile && fields.length !== delivery.fields.size)
        return cadDenied("CAD parser did not return the requested public fields.", 502);
      if (dimensionAudit && fields.length !== DIMENSION_AUDIT_FIELDS.size) return cadDenied("CAD dimension audit schema is incomplete.", 502);
      if (result.rows.length && !fields.length) return cadDenied("This CAD table schema requires a dedicated public business projection.", 422);
      if (new Set(fields.map(({field}) => field.name)).size !== fields.length) return cadDenied("CAD parser returned duplicate field identities.", 502);
      const records = result.rows.map(row => Object.fromEntries(fields.map(({field,index}) => {
        const value = row[index]; if (typeof value !== "string" || Buffer.byteLength(value) > 32768) return cadDenied(evidenceProfile?`CAD cell exceeds the bounded business evidence budget. Retry ${table} with explicit fields excluding ${evidenceProfile.evidenceField} (include ${evidenceProfile.idField}), then use the returned evidenceWindow read arguments to read and verify the complete evidence.`:"CAD cell exceeds the bounded business evidence budget.", 413);
        return [field.name, value];
      })));
      if (dimensionAudit && records.some(record => Object.entries(filters ?? {}).some(([name, value]) =>
        !(Array.isArray(value) ? value : [value]).includes(record[name]!)))) return cadDenied("CAD dimension audit returned rows outside the exact filter.", 502);
      if (dimensionAudit) {
        const evidenceColumns=result.fields.map((field,index)=>({field,index})).filter(({field})=>field.name==="evidenceJson");
        if (evidenceColumns.length!==1) return cadDenied("CAD dimension audit evidence column is missing or ambiguous.",502);
        const evidenceIndex=evidenceColumns[0]!.index;
        for (const [index,record] of records.entries()) {
          record.annotationText=dimensionAuditAnnotation(result.rows[index]![evidenceIndex],record,source.file!.sha256);
        }
      }
      const toleranceEvidenceIndex=geometricTolerance?result.fields.findIndex(field=>field.name==='evidenceJson'):-1;
      if(geometricTolerance&&(toleranceEvidenceIndex<0||fields.length!==CAD_GEOMETRIC_TOLERANCE_FIELDS.size))
        return cadDenied('Native geometric tolerance schema is incomplete.',502);
      const geometricToleranceReview=geometricTolerance?reviewCadGeometricTolerancePage(records,result.rows.map(row=>row[toleranceEvidenceIndex]),
        source.file!.sha256,page.snapshotId,filters):undefined;
      const threadedHoleReview=table==='texts'&&!delivery.fields?reviewCadThreadedHoleAnnotations(records,source.file!.sha256,page.snapshotId):undefined;
      const recessedHoleReview=table==='texts'&&!delivery.fields?reviewCadRecessedHoleAnnotations(records,source.file!.sha256,page.snapshotId):undefined;
      const slotReview=table==='texts'&&!delivery.fields?readCadSlotAnnotations(records,source.file!.sha256,page.snapshotId):undefined;
      const surfaceReview=table==='texts'&&!delivery.fields?readCadSurfaceRoughnessAnnotations(records,source.file!.sha256,page.snapshotId):undefined;
      const weldReview=table==='texts'&&!delivery.fields?readCadWeldAnnotations(records,source.file!.sha256,page.snapshotId):undefined;
      const bendReview=table==='texts'&&!delivery.fields?readCadSheetMetalBendAnnotations(records,source.file!.sha256,page.snapshotId):undefined;
      const evidenceArguments=evidenceProfile?{table,fileId:source.pin!.fileId,sourceSha256:source.pin!.sourceSha256,
        expectedCatalogSha256:source.pin!.catalogSha256,expectedUnitPolicySha256:source.pin!.unitPolicySha256,
        expectedEngineRevision:source.pin!.engine.revision}:undefined;
      const evidenceIdIndex=evidenceProfile?result.fields.findIndex(field=>field.name===evidenceProfile.idField):-1;
      const evidenceIds:string[]=[];
      const evidenceReads=evidenceProfile&&delivery.fields&&!delivery.fields.has(evidenceProfile.evidenceField)?result.rows.map(row=>{
        const rowId=row[evidenceIdIndex];
        if(typeof rowId!=='string'||!rowId.startsWith(evidenceProfile.idPrefix)||!/^[a-f0-9]{32}$/u.test(rowId.slice(evidenceProfile.idPrefix.length)))return cadDenied('Native source row has no exact evidence selection identity.',502);
        evidenceIds.push(rowId);
        return {[evidenceProfile.idField]:rowId,operation:"platform.cad.query.v1",arguments:{...evidenceArguments,
          filters:{[evidenceProfile.idField]:rowId},evidenceWindow:{offset:0,length:CAD_SOURCE_EVIDENCE_WINDOW_BYTES,compression:"gzip"}}};
      }):undefined;
      const bundleReads=evidenceReads?Array.from({length:Math.ceil(evidenceReads.length/CAD_SOURCE_EVIDENCE_BUNDLE_MAX_ITEMS)},(_,index)=>{
        const rowIds=evidenceIds.slice(index*CAD_SOURCE_EVIDENCE_BUNDLE_MAX_ITEMS,(index+1)*CAD_SOURCE_EVIDENCE_BUNDLE_MAX_ITEMS);
        if(new Set(rowIds).size!==rowIds.length)return cadDenied('Native source evidence identities are duplicated.',502);
        return {[evidenceProfile!.idsField]:rowIds,operation:'platform.cad.query.v1',arguments:{...evidenceArguments,
          filters:{[evidenceProfile!.idField]:rowIds},evidenceBundleWindow:{offset:0,length:CAD_SOURCE_EVIDENCE_WINDOW_BYTES}}};
      }):undefined;
      if(evidenceReads&&new Set(evidenceIds).size!==evidenceReads.length)return cadDenied('Native source evidence identities are duplicated.',502);
      const coverageEvidenceIndex=table==="quantity_coverage"?result.fields.findIndex(field=>field.name==="evidenceJson"):-1;
      const wallCandidateCoverage=coverageEvidenceIndex>=0&&result.rows.length===1
        ?projectCadWallCandidateCoverage(result.rows[0]?.[coverageEvidenceIndex],source.file!.sha256):undefined;
      const wallInventoryWitness=prepared?.wallInventoryWitness&&coverageEvidenceIndex>=0&&page.offset===0&&page.totalRows===1&&result.rows.length===1
        ?projectCadWallInventoryWitness(result.rows[0]?.[coverageEvidenceIndex],source.file!.sha256):undefined;
      const scheduleGeometryIndex=table==="entities"&&!delivery.fields&&filters?.entityType==="ACAD_TABLE"
        ?result.fields.findIndex(field=>field.name==="geometryJson"):-1;
      const modelTextPage=table==="texts"&&!delivery.fields;
      const plantingLayers=table==="entities"&&!delivery.fields?cadSitePlantingLayersOnPage(records,filters):[];
      const roadLayers=table==="entities"&&!delivery.fields?cadSiteRoadLayersOnPage(records,filters):[];
      const dimensionGeometryIndex=table==='dimensions'&&!delivery.fields?result.fields.findIndex(field=>field.name==='geometryJson'):-1;
      const dimensionGeometry=dimensionGeometryIndex>=0?result.rows.map(row=>row[dimensionGeometryIndex]):[];
      const radialDimensions=table==='dimensions'&&!delivery.fields?readCadRadialDimensions(records,dimensionGeometry):[];
      const readModelGeometry:CadModelGeometryRead=async query=>{
        context.signal?.throwIfAborted();
        if(!ownerCallbackFenced){await source.assertCurrent();await prepared?.authorize?.();}
        const geometry=await services.engine.query({fileName:source.file!.fileName,content,projectUnitPolicy:source.units.policy,query,
          authorize:async()=>{await source.assertCurrent();await prepared?.authorize?.();}},context.signal);
        if(!ownerCallbackFenced)await source.assertCurrent();
        context.signal?.throwIfAborted();return geometry;
      };
      const modelGeometry=modelTextPage||plantingLayers.length||roadLayers.length||radialDimensions.length
        ?createCadModelGeometrySource(source.file!.sha256,readModelGeometry):undefined;
      const parkingReview=modelGeometry&&modelTextPage?await reviewCadSiteParking(records,source.file!.sha256,page.snapshotId,modelGeometry):undefined;
      const contourReview=modelGeometry&&modelTextPage?await reviewCadSiteContours(records,source.file!.sha256,page.snapshotId,modelGeometry):undefined;
      const flangeReview=modelGeometry&&modelTextPage?await reviewCadFlangeHoles(records,source.file!.sha256,page.snapshotId,modelGeometry):undefined;
      const plantingReview=modelGeometry&&plantingLayers.length?await reviewCadSitePlanting(plantingLayers,source.file!.sha256,modelGeometry):undefined;
      const roadReview=modelGeometry&&roadLayers.length?await reviewCadSiteRoads(roadLayers,source.file!.sha256,modelGeometry):undefined;
      const mechanicalDimensionReview=(table==='dimensions'||table==='texts')&&!delivery.fields
        ?reviewCadMechanicalDimensions(records,source.file!.sha256,page.snapshotId,table,dimensionGeometry):undefined;
      const radialDimensionReview=modelGeometry&&radialDimensions.length?await reviewCadRadialDimensions(radialDimensions,
        source.file!.sha256,page.snapshotId,modelGeometry,readModelGeometry):undefined;
      const holeAnnotations=[...(threadedHoleReview?.items??[]),...(recessedHoleReview?.items??[])];
      const edgeAnnotations=[...(surfaceReview?.items??[]),...(weldReview?.items??[]),...(bendReview?.items??[])];
      const leaderAnnotations=[...holeAnnotations,...(slotReview?.items??[]),...edgeAnnotations];
      const leaders=modelGeometry&&leaderAnnotations.length?await readCadExplicitModelLeaders(leaderAnnotations,
        source.file!.sha256,modelGeometry,readModelGeometry):undefined;
      const holeGeometry=modelGeometry&&leaders&&holeAnnotations.length?await reviewCadHoleGeometry(holeAnnotations,leaders,modelGeometry):undefined;
      const slotGeometry=modelGeometry&&leaders&&slotReview?await reviewCadSlotGeometry(slotReview.items,leaders,modelGeometry):undefined;
      const edgeContacts=modelGeometry&&leaders&&edgeAnnotations.length?await readCadModelEdgeContacts(edgeAnnotations,leaders,modelGeometry):undefined;
      const edgeContactsFor=(annotations:readonly {entityId:string|null}[])=>{
        if(!edgeContacts)return;
        const ids=new Set(annotations.map(annotation=>annotation.entityId));
        return {...edgeContacts,items:edgeContacts.items.filter(item=>ids.has(item.annotationEntityId))};
      };
      const surfaceGeometry=surfaceReview?edgeContactsFor(surfaceReview.items):undefined;
      const weldContacts=weldReview?edgeContactsFor(weldReview.items):undefined;
      const bendContacts=bendReview?edgeContactsFor(bendReview.items):undefined;
      const edgeUnits=[weldContacts,bendContacts].some(contact=>contact?.items.some(item=>item.linkedArrows.some(arrow=>'edge' in arrow)))
        ?await modelGeometry?.readDrawingUnits():undefined;
      const edgeScale=edgeUnits&&!edgeUnits.unitConflictDetected&&edgeUnits.unitSource!=='unknown'?edgeUnits.scaleToMeters:null;
      const weldGeometry=weldReview&&weldContacts?reviewCadWeldEdgeLengths(weldReview.items,weldContacts,
        edgeScale):undefined;
      const bendGeometry=bendReview&&bendContacts?reviewCadBendLineGeometry(bendReview.items,bendContacts,edgeScale):undefined;
      const bendScheduleLinks=bendReview?await reviewCadBendScheduleLinks(bendReview.items,source.file!.sha256,readModelGeometry):undefined;
      const holeGeometryFor=(annotations:readonly {entityId:string|null}[])=>{
        if(!holeGeometry)return {};
        const ids=new Set(annotations.map(annotation=>annotation.entityId));
        return {geometryReview:{...holeGeometry,items:holeGeometry.items.filter(item=>ids.has(item.annotationEntityId))}};
      };
      const projection = {source: source.pin!, table, fields: [...fields.map(({field}) => ({name: field.name, type: field.type})),
        ...(dimensionAudit ? [{name:"annotationText",type:"CHAR"}] : [])], records,
        ...(scheduleGeometryIndex>=0?{sourceScheduleTableReview:reviewCadSourceScheduleTables(records,
          result.rows.map(row=>row[scheduleGeometryIndex]),source.file!.sha256,page.snapshotId)}:{}),
        ...(table==='texts'&&!delivery.fields?{
          sourceAreaAnnotationReview:reviewSourceAreaAnnotations(records,source.file!.sha256,page.snapshotId),
          sourceDimensionAnnotationReview:reviewSourceDimensionAnnotations(records,source.file!.sha256,page.snapshotId),
          sourceCableAnnotationReview:reviewSourceCableAnnotations(records,source.file!.sha256,page.snapshotId),
          sourcePipeAnnotationReview:reviewSourcePipeAnnotations(records,source.file!.sha256,page.snapshotId),
        }:{}),
        ...(parkingReview?{sourceSiteParkingReview:parkingReview}:{}),
        ...(contourReview?{sourceSiteContourReview:contourReview}:{}),
        ...(plantingReview?{sourceSitePlantingReview:plantingReview}:{}),
        ...(roadReview?{sourceSiteRoadReview:roadReview}:{}),
        ...(flangeReview?{sourceFlangeHoleReview:flangeReview}:{}),
        ...(mechanicalDimensionReview?{sourceMechanicalDimensionReview:mechanicalDimensionReview}:{}),
        ...(radialDimensionReview?{sourceRadialDimensionReview:radialDimensionReview}:{}),
        ...(geometricToleranceReview?{sourceGeometricToleranceReview:geometricToleranceReview}:{}),
        ...(threadedHoleReview?{sourceThreadedHoleReview:{...threadedHoleReview,...holeGeometryFor(threadedHoleReview.items)}}:{}),
        ...(recessedHoleReview?{sourceRecessedHoleReview:{...recessedHoleReview,...holeGeometryFor(recessedHoleReview.items)}}:{}),
        ...(slotReview?{sourceSlotReview:{...slotReview,...(slotGeometry?{geometryReview:slotGeometry}:{})}}:{}),
        ...(surfaceReview?{sourceSurfaceRoughnessReview:{...surfaceReview,...(surfaceGeometry?{geometryReview:surfaceGeometry}:{})}}:{}),
        ...(weldReview?{sourceWeldReview:{...weldReview,...(weldGeometry?{geometryReview:{...weldGeometry,unitWitness:edgeUnits??null}}:{})}}:{}),
        ...(bendReview?{sourceSheetMetalBendReview:{...bendReview,
          ...(bendGeometry?{geometryReview:{...bendGeometry,unitWitness:edgeUnits??null}}:{}),
          ...(bendScheduleLinks?{scheduleReview:bendScheduleLinks}:{})}}:{}),
        page: {snapshotId: page.snapshotId, offset: page.offset, returnedRows: page.returnedRows, totalRows: page.totalRows, nextOffset: page.nextOffset, sourceSha256: source.file!.sha256}, candidateOnly: true, quantityEligible: false,
        coverage: {complete: page.offset === 0 && page.nextOffset === null, fieldProjection: areaMetadata?'public_source_boundary_fields':delivery.fields?"requested_public_business_fields":"public_business_fields",
          ...(wallCandidateCoverage?{wallCandidateCoverage}:{}),...(wallInventoryWitness?{wallInventoryWitness}:{}),
          ...(sourceMembershipSelection?{sourceMembershipSelection}:{}),
          ...(evidenceReads?{evidence:{field:evidenceProfile!.evidenceField,delivery:"not_requested",complete:false,readRequests:evidenceReads,bundleReadRequests:bundleReads,
            snapshotRule:`First window uses its own single-${evidenceProfile!.label} snapshot; every continuation must repeat that snapshot, compression and complete representation SHA256. Verify uncompressedBytes and uncompressedSha256 after bounded decompression.`}}:{}),
          limitations: ["not_a_formal_boq_or_price", "native_quantity_and_source_coverage_require_domain_review",
            ...(table==='spaces'?['source_bound_boundaries_not_confirmed_rooms']:[]),
            ...(dimensionAudit ? ["numeric_annotation_vs_native_measurement_requires_source_review"] : [])]}};
      if(fitsCadResultBudget(projection))return projection;
      if(pageLimit===1||result.rows.length<=1)return cadDenied("A single CAD row or its evidence exceeds the response budget; select a narrower source scope.",413);
      pinnedSnapshotId??=page.snapshotId;pageLimit=Math.max(1,Math.floor(pageLimit/2));
    }
  };
  const value = prepared ? await execute(prepared.content) : await withCadSourceBytes(source, context.signal, execute);
  await source.assertCurrent();
  if(quantityHintKey){
    const body=value as {page?:{snapshotId?:unknown};coverage?:{nativeSnapshotId?:unknown}};
    if(typeof body.page?.snapshotId==="string")hints?.remember(quantityHintKey,body.page.snapshotId,body.coverage?.nativeSnapshotId);
  }
  return {source, value};
}
export function createCadReadService(services: CadSourceServices) {
  const read=async (context: PlatformOperationContext, request: CadReadRequest): Promise<CadReadResponse> => {
    const proof=await beginCadLiveRead(context,request);
    if (request.action === "files") {
      const source = await cadSourceAuthority(services, context, request), limit = request.limit ?? 50;
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) return cadDenied("CAD file selection is limited to 100 entries.", 400);
      await source.assertCurrent();
      return sealCadLiveRead(read,services,proof,context,request,source,{kind: "cad_read", action: request.action, catalogSha256: source.snapshot.catalogSha256, unitPolicySha256: source.units.identity, engine: source.engine,
        value: {files: source.files.slice(0, limit), total: source.files.length, truncated: source.files.length > limit}});
    }
    const {source, value} = request.action==='views'?await readCadSourceViews(services,context,request,proof):await queryCadSource(services, context, request);
    return sealCadLiveRead(read,services,proof,context,request,source,{kind: "cad_read", action: request.action, catalogSha256: source.snapshot.catalogSha256, unitPolicySha256: source.units.identity, engine: source.engine, value});
  };
  return read;
}
