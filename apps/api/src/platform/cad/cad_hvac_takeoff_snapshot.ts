import {createHash} from "node:crypto";
import type {DataConnectionSourcePreviewRequest} from "#shared/data-connection";
import type {CadEnginePort,CadSourcePin} from "./cad_contract.js";
import type {CadProjectUnitPolicy} from "#shared/projects";
import {CAD_HVAC_SNAPSHOT_MAX_BYTES} from "#shared/agents";
import {cadDenied} from "./cad_source.js";
import {CAD_HVAC_TAKEOFF_TABLE,HVAC_LAYERS,HVAC_MODEL,projectCadHvacTakeoff,visibleHvacInserts,
  type HvacSelections,type HvacSourceSelection} from "./quantities/cad_hvac_takeoff.js";
import {addHvacLayerCandidates,discoverHvacLayerCandidates,hvacCandidateInsertLayers,hvacCandidateLengthLayers} from "./quantities/cad_hvac_layer_candidates.js";
import {drainConnectionText} from "./quantities/cad_hvac_drain_connections.js";
import {HVAC_FRAME_LAYER} from "./quantities/cad_hvac_pipe_frames.js";
import {cadHvacTerminalCasings} from "./quantities/cad_hvac_terminal_contacts.js";
import {cadHvacRoofDefinitions} from "./quantities/cad_hvac_roof_supports.js";
import {readCadHvacBlockFaces} from "./quantities/cad_hvac_block_faces.js";
import {cadHvacCoordinationKind} from "./quantities/cad_hvac_plan_callouts.js";
import {cadHvacTitleLayer} from "./quantities/cad_hvac_sheet_scope.js";
import {packCadHvacMaterialPayload} from "./cad_hvac_snapshot_payload.js";
import {addCadHvacEnglishPlan,associateCadHvacPlanEquipmentSchedules,cadHvacVisiblePlanText,projectCadHvacEnglishPlan} from "./quantities/cad_hvac_english_plan.js";
import {addCadHvacEnglishPipes,associateCadHvacEnglishPipeSpecifications,cadHvacEnglishPipeMarks,
  discoverCadHvacEnglishPipeLayers,projectCadHvacEnglishPipes} from "./quantities/cad_hvac_english_pipes.js";
import {cadHvacEnglishBlockKind,isCadHvacAnonymousBlock,projectCadHvacEnglishBlocks,projectCadHvacNestedEnglishBlocks,
  readCadHvacBlockAliases} from "./quantities/cad_hvac_english_blocks.js";
import {discoverCadHvacEnglishPlanLayers} from "./quantities/cad_hvac_plan_layer_roles.js";
import {CadSceneResponseError} from "./transport/platform_cad_scene_response.js";

type Query = Omit<DataConnectionSourcePreviewRequest,"table"|"limit"|"offset"|"expectedSnapshotId"> & {table:string};
const maxRows=10000;
const pageSize=200;
const pipeSourceRowLimit=600;
const layerFilterLimit=20;
const fields={
  draws:["sha256","unitSource","declaredScaleToMeters","unitConflictDetected"],
  texts:["drawingId","entityId","handle","containerName","entityType","layer","plainText","insertX","insertY","insertZ","height","rotation"],
  inserts:["drawingId","entityId","handle","containerName","layer","blockName","insertX","insertY","scaleX","scaleY","rowCount","columnCount"],
  counts:["drawingId","quantityId","entityId","handle","layer","containerName","containerType","quantityScope","entityType","quantityKind",
    "sourceValue","normalizedValue","normalizedUnit","evidenceJson"],
  lengths:["drawingId","summaryId","drawingSourceSha256","containerName","containerType","layer","quantityScope","metricKind",
    "itemCount","evidenceCount","sourceValue","normalizedValue","normalizedUnit","methodVersion","evidenceJson"],
  ductGeometry:["drawingId","entityId","handle","ownerHandle","containerName","containerType","entityType","layer","geometryJson"],
};
const {indoor,outlets,outdoor,ductText,paired,notes,details,fanCoilDetail,outdoorDetail,condensateRisers,
  refrigerant,condensate,duct,ductOutline,ductOpening,refrigerantRisers,pipeFittings,ductFlanges}=HVAC_LAYERS;
const insertLayers=[indoor,outlets,outdoorDetail],textLayers=[indoor,outdoor,ductText,paired,notes,details,fanCoilDetail,outdoorDetail,condensateRisers,cadHvacTitleLayer];
const lengthLayers=[refrigerant,condensate,duct,refrigerantRisers,condensateRisers,pipeFittings,ductFlanges];

/** Read authorized native selections on the admitted CAD job lease and retain their exact pagination identities. */
export async function createCadHvacTakeoffSnapshot(input:{
  engine:CadEnginePort;
  source:CadSourcePin;
  projectUnitPolicy:CadProjectUnitPolicy|null;
  content:Buffer;
  signal:AbortSignal;
  dispatch:()=>Promise<void>;
  authorize:()=>Promise<void>;
}){
  const {engine,source,projectUnitPolicy,content,signal,dispatch,authorize}=input;
  const select=async (query:Query,optional=false,rowLimit=maxRows):Promise<HvacSourceSelection&{limited?:true}>=>{
    const records:HvacSourceSelection["rows"]=[];
    let snapshotId:string|undefined,total:number|undefined,names:string[]|undefined,byteCount=0;
    for(let offset=0;offset<maxRows+1;){
      signal.throwIfAborted();
      await dispatch();
      const result=await engine.query({fileName:source.fileName,content,projectUnitPolicy,authorize,
        query:{...query,offset,limit:pageSize,...(snapshotId?{expectedSnapshotId:snapshotId}:{})}},signal);
      signal.throwIfAborted();
      const page=result.page;
      if(result.ok!==true||result.sourceSha256!==source.sourceSha256||!page||
          page.sourceSha256!==undefined&&page.sourceSha256!==source.sourceSha256||!(/^[A-Za-z0-9_.:-]{1,512}$/u).test(page.snapshotId)||
          page.offset!==offset||page.returnedRows!==result.rows.length||result.rows.length>pageSize||
          snapshotId!==undefined&&snapshotId!==page.snapshotId||
          total!==undefined&&total!==page.totalRows||!Number.isSafeInteger(page.totalRows)||page.totalRows<offset+result.rows.length)
        return cadDenied("The HVAC takeoff source page changed.",409);
      if(page.totalRows>rowLimit){
        if(optional)return {snapshotId:page.snapshotId,rows:[],limited:true};
        return cadDenied("The HVAC takeoff selection exceeds its native snapshot budget.",413);
      }
      const columns=result.fields.map(field=>field.name);
      if(!columns.length||columns.length>100||new Set(columns).size!==columns.length||
          names&&JSON.stringify(names)!==JSON.stringify(columns)||query.fieldNames?.some(name=>!columns.includes(name)))
        return cadDenied("The HVAC takeoff source schema changed.",502);
      snapshotId=page.snapshotId;total=page.totalRows;names=columns;
      for(const cells of result.rows){
        if(cells.length!==columns.length||cells.some(cell=>typeof cell!=="string"||Buffer.byteLength(cell)>32*1024))
          return cadDenied("An HVAC source row is malformed or exceeds its budget.",502);
        byteCount+=cells.reduce((bytes,cell)=>bytes+Buffer.byteLength(cell),0);
        if(byteCount>16*1024*1024){
          if(optional)return {snapshotId,rows:[],limited:true};
          return cadDenied("The HVAC takeoff source selection exceeds its byte budget.",413);
        }
        const row=Object.fromEntries(columns.map((name,index)=>[name,cells[index]!]));
        if(row.drawingId!==undefined&&row.drawingId!==`cad-drawing:${source.sourceSha256.slice(0,32)}`||
            row.drawingSourceSha256!==undefined&&row.drawingSourceSha256!==source.sourceSha256||
            Object.entries(query.filters??{}).some(([name,filter])=>row[name]!==undefined&&
              !(Array.isArray(filter)?filter.includes(row[name]):filter===row[name])))
          return cadDenied("The HVAC takeoff row fell outside its exact source selection.",502);
        records.push(row);
      }
      const end=offset+result.rows.length;
      if(page.nextOffset===null&&end===total)return {snapshotId,rows:records};
      if(page.nextOffset!==end||end<=offset||end>=total)return cadDenied("The HVAC takeoff snapshot cannot prove full pagination.",409);
      offset=end;
    }
    return cadDenied("The HVAC takeoff selection exceeded its continuation budget.",413);
  };
  const drawing=await select({table:"drawings",fieldNames:fields.draws});
  if(drawing.rows.length!==1||drawing.rows[0]!.sha256!==source.sourceSha256)
    return cadDenied("HVAC takeoff units are not bound to its drawing.",409);
  const unit=drawing.rows[0]!,scale=Number(unit.declaredScaleToMeters);
  const scaleToMeters=unit.unitSource==="insunits"&&unit.unitConflictDetected==="false"&&Number.isFinite(scale)&&scale>0?scale:undefined;
  const coverage=await select({table:"quantity_coverage"});
  if(coverage.rows.length!==1)return cadDenied("The HVAC snapshot is missing native coverage.",409);
  const model={containerName:HVAC_MODEL},placed={...model,containerType:"layout",quantityScope:"placed_entity"};
  const inserts=await select({table:"inserts",filters:{...model,layer:insertLayers},fieldNames:fields.inserts});
  const visibleCounts=await select({table:"quantity_primitives",filters:{...placed,layer:insertLayers,entityType:"INSERT",quantityKind:"count"},fieldNames:fields.counts});
  const texts=await select({table:"texts",filters:{...model,layer:textLayers},fieldNames:fields.texts});
  const lengths=await select({table:"takeoff_summary",filters:{...placed,layer:lengthLayers,metricKind:"length"},fieldNames:fields.lengths});
  const selection:HvacSelections={inserts,visibleCounts,texts,lengths};
  if(texts.rows.some(r=>r.layer===cadHvacTitleLayer&&r.entityType==="MTEXT")){
    selection.titleFrames=await select({table:"entities",filters:{...model,containerType:"layout",layer:cadHvacTitleLayer,entityType:"LWPOLYLINE"},fieldNames:fields.ductGeometry},true);
    selection.titleInserts=await select({table:"inserts",filters:{...model,layer:cadHvacTitleLayer},fieldNames:[...fields.inserts,"rotation","attributeEvidenceJson"]},true);
    if(selection.titleFrames.rows.length&&selection.titleInserts.rows.length){
      selection.projectTitleLabels=await select({table:"entities",filters:{containerType:"block",entityType:["TEXT","MTEXT"],text:["项目名称:","项目名称：","项目名称"]},
        fieldNames:["drawingId","entityId","handle","containerType","containerName","text"]},true);
      const owners=[...new Set(selection.projectTitleLabels.rows.map(r=>r.containerName!))];
      if(owners.length&&owners.length<=32){
        selection.projectTitleTexts=await select({table:"entities",filters:{containerType:"block",containerName:owners,entityType:["TEXT","MTEXT"]},fieldNames:fields.ductGeometry},true);
        selection.projectTitleInserts=await select({table:"inserts",filters:{blockName:owners},fieldNames:fields.inserts},true);
        const parents=[...new Set(selection.projectTitleInserts.rows.map(r=>r.containerName!))];
        if(parents.length&&parents.length<=32)
          selection.projectTitleOuter=await select({table:"inserts",filters:{blockName:parents},fieldNames:fields.inserts},true);
        const links=[...selection.projectTitleInserts.rows,...(selection.projectTitleOuter?.rows??[])].map(r=>r.handle!);
        if(links.length&&links.length<=128)
          selection.projectTitleEntities=await select({table:"entities",filters:{entityType:"INSERT",handle:[...new Set(links)]},
            fieldNames:["drawingId","entityId","handle","entityType","containerName","containerType"]},true);
      }
    }
  }
  const additionalSnapshots:string[]=[];
  const visibleInserts=visibleHvacInserts(selection,source.sourceSha256).visible;
  const blockNames=[...new Set(visibleInserts
    .filter(item=>item.insert.layer===outlets).map(item=>item.insert.blockName).filter((name):name is string=>!!name))];
  if(blockNames.length&&blockNames.length<=20&&scaleToMeters){
    selection.definitions=await select({table:"entities",filters:{containerType:"block",containerName:blockNames},fieldNames:fields.ductGeometry});
  }
  if(scaleToMeters&&texts.rows.some(row=>row.layer===ductText&&row.plainText==="×")&&lengths.rows.some(row=>row.layer===duct)){
    const flangeLayer=lengths.rows.some(row=>row.layer===ductFlanges)?[ductFlanges]:[];
    const ductLayers=[duct,ductOutline,ductText,ductOpening];
    const geometryQuery={table:"entities",filters:{...model,containerType:"layout",layer:ductLayers,entityType:["LINE","ARC","TEXT"]},fieldNames:fields.ductGeometry};
    const geometry=flangeLayer.length?await select({...geometryQuery,filters:{...geometryQuery.filters,layer:[...ductLayers,...flangeLayer]}},true):
      await select(geometryQuery);
    const lengthLedger=await select({table:"quantity_primitives",filters:{...placed,layer:duct,entityType:["LINE","ARC"],quantityKind:"length"},fieldNames:fields.counts});
    selection.ductGeometry=geometry.limited?await select(geometryQuery):geometry;
    selection.ductLengthLedger=lengthLedger;
    if(flangeLayer.length&&!geometry.limited){
      selection.flangeLengthLedger=await select({table:"quantity_primitives",filters:{...placed,layer:ductFlanges,entityType:"LINE",quantityKind:"length"},fieldNames:fields.counts},true);
    }
  }
  if(scaleToMeters&&selection.definitions&&selection.ductGeometry){
    selection.outletBlocks=await select({table:"blocks",filters:{name:blockNames},fieldNames:["drawingId","name","handle","isLayout","isXref","basePointJson"]},true);
    const shapes=[...readCadHvacBlockFaces(selection.outletBlocks,selection.definitions).values()].filter(s=>s.inner);
    const faces=shapes.flatMap(s=>[...s.sides,...s.inner!]);
    if(faces.length){
      selection.outletMembers=await select({table:"quantity_primitives",filters:{...model,containerType:"layout",quantityScope:"inserted_block_definition_geometry",
        quantityKind:"length",entityType:"LINE",definitionName:shapes.map(s=>s.name),
        ...(faces.length<=20?{handle:faces.map(e=>e.row.handle!)}:{})},fieldNames:fields.counts},true);
      const name=[...new Set([outlets,duct,ductOutline,ductOpening,...faces.map(e=>e.row.layer!)])];
      selection.outletLayers=await select({table:"layers",...(name.length<=20?{filters:{name}}:{}),fieldNames:["drawingId","name","isOff","isFrozen"]},true);
    }
  }
  if(scaleToMeters&&lengths.rows.some(row=>row.layer===pipeFittings)){
    const layers=[pipeFittings,refrigerant],entityType=["LINE","LWPOLYLINE"];
    selection.pipeFittingGeometry=await select({table:"entities",filters:{...model,containerType:"layout",layer:layers,entityType},fieldNames:fields.ductGeometry},true);
    if(selection.pipeFittingGeometry.rows.length){
      selection.pipeFittingLengthLedger=await select({table:"quantity_primitives",filters:{...placed,layer:layers,entityType,quantityKind:"length"},fieldNames:fields.counts},true);
    }
  }
  if(scaleToMeters&&(lengths.rows.some(row=>row.layer===condensateRisers)||texts.rows.some(row=>row.layer===condensateRisers&&drainConnectionText(row.plainText)))){
    const layer=[condensate,condensateRisers],entityType=["LINE","CIRCLE","LWPOLYLINE"];
    selection.drainGeometry=await select({table:"entities",filters:{...model,containerType:"layout",layer,entityType},fieldNames:fields.ductGeometry},true);
    if(selection.drainGeometry.rows.length)selection.drainLedger=await select({table:"quantity_primitives",
      filters:{...placed,layer,entityType,quantityKind:"length"},fieldNames:fields.counts},true);
  }
  if(scaleToMeters&&(visibleInserts.some(v=>v.insert.layer===indoor||v.insert.layer===outdoorDetail)||[refrigerant,condensate].every(layer=>lengths.rows.some(row=>row.layer===layer&&row.normalizedUnit==="m")))){
    selection.pipeFrames=await select({table:"entities",filters:{...model,containerType:"layout",layer:HVAC_FRAME_LAYER,entityType:["LWPOLYLINE","TEXT"]},
      fieldNames:fields.ductGeometry},true);
    if(selection.pipeFrames.rows.length){
      if(selection.pipeFrames.rows.some(r=>r.entityType==="TEXT"&&/(?:室外机|外机)点位示意图/u.test(r.geometryJson??""))){
        selection.roofLedger=await select({table:"quantity_primitives",filters:{...placed,layer:HVAC_FRAME_LAYER,entityType:"LWPOLYLINE",quantityKind:"length"},
          fieldNames:fields.counts},true);
        const roofNames=[...new Set(visibleInserts.filter(v=>v.insert.layer===outdoorDetail).map(v=>v.insert.blockName!))];
        if(roofNames.length&&roofNames.length<=20){
          selection.roofBlocks=await select({table:"blocks",filters:{name:roofNames},fieldNames:["drawingId","name","handle","isLayout","isXref","basePointJson"]},true);
          const local=selection.roofBlocks.rows.filter(r=>r.isLayout==="false"&&r.isXref==="false").map(r=>r.name!);
          if(local.length){
            selection.roofBlockLines=await select({table:"entities",filters:{containerType:"block",containerName:local,entityType:"LINE"},fieldNames:fields.ductGeometry},true);
            const motifs=[...cadHvacRoofDefinitions(selection.roofBlocks,selection.roofBlockLines,.00002/scaleToMeters).values()];
            const handles=[...new Set(motifs.flatMap(b=>[...b.tabs.flatMap(t=>[t.cap,t.stem,...t.legs,t.face]),...(b.body?.sides.flat()??[])].map(e=>e.row.handle!)))];
            if(handles.length)selection.roofMembers=await select({table:"quantity_primitives",filters:{...model,containerType:"layout",quantityScope:"inserted_block_definition_geometry",
              quantityKind:"length",entityType:"LINE",definitionName:motifs.map(b=>b.name),...(handles.length<=20?{handle:handles}:{})},fieldNames:fields.counts},true);
          }
        }
        const layerNames=[...new Set([HVAC_FRAME_LAYER,paired,outdoorDetail,outdoor,refrigerantRisers,condensateRisers,"0",...(selection.roofBlockLines?.rows.map(r=>r.layer!)??[])])];
        selection.roofLayers=await select({table:"layers",filters:{name:layerNames.length<=20?layerNames:[HVAC_FRAME_LAYER,paired]},fieldNames:["drawingId","name","isOff","isFrozen"]},true);
      }
      if(visibleInserts.some(v=>v.insert.layer===indoor)&&selection.pipeFrames.rows.some(r=>r.entityType==="LWPOLYLINE")){
        const notes=await select({table:"entities",filters:{containerType:"block",layer:HVAC_FRAME_LAYER,entityType:"MTEXT"},fieldNames:fields.ductGeometry},true);
        additionalSnapshots.push(notes.snapshotId);
        const owners=[...new Set(notes.rows.filter(r=>cadHvacCoordinationKind(r.geometryJson??"")).map(r=>r.containerName!))];
        if(owners.length&&owners.length<=16){
          selection.returnNotes=notes;
          selection.returnGeometry=await select({table:"entities",filters:{containerType:"block",containerName:owners,layer:HVAC_FRAME_LAYER,
            entityType:["LEADER","LWPOLYLINE","INSERT"]},fieldNames:fields.ductGeometry},true);
          selection.returnBlocks=await select({table:"blocks",filters:{name:owners},fieldNames:["drawingId","handle","name","isXref","isLayout","basePointJson"]},true);
          selection.returnPlacements=await select({table:"quantity_primitives",filters:{...placed,definitionName:owners,layer:HVAC_FRAME_LAYER,
            entityType:"INSERT",quantityKind:"count"},fieldNames:fields.counts},true);
          selection.returnClouds=await select({table:"quantity_primitives",filters:{...model,containerType:"layout",definitionName:owners,layer:HVAC_FRAME_LAYER,
            quantityScope:"inserted_block_definition_geometry",entityType:"LWPOLYLINE",quantityKind:"length"},fieldNames:fields.counts},true);
          const symbolNames=[...new Set(selection.returnGeometry.rows.filter(r=>r.entityType==="INSERT").map(r=>JSON.parse(r.geometryJson!).name).filter((v):v is string=>typeof v==="string"&&v.length>0))];
          if(symbolNames.length&&symbolNames.length<=32&&notes.rows.some(r=>cadHvacCoordinationKind(r.geometryJson??"")==="relocation")){
            selection.coordinationSymbolBlocks=await select({table:"blocks",filters:{name:symbolNames},fieldNames:["drawingId","handle","name","isXref","isLayout","basePointJson"]},true);
            selection.coordinationSymbolLines=await select({table:"entities",filters:{containerType:"block",containerName:symbolNames},fieldNames:fields.ductGeometry},true);
            selection.coordinationSymbolLedger=await select({table:"quantity_primitives",filters:{...model,containerType:"layout",definitionName:symbolNames,
              quantityScope:["nested_insert_instance","nested_insert_definition_rollup"]},fieldNames:[...fields.counts,"definitionName"]},true);
          }
          selection.returnLayer=selection.roofLayers??await select({table:"layers",filters:{name:HVAC_FRAME_LAYER},fieldNames:["drawingId","name","isOff","isFrozen"]},true);
        }
      }
      const layer=[refrigerant,condensate],entityType=["LINE","ARC"];
      selection.pipeRouteGeometry=await select({table:"entities",filters:{...model,containerType:"layout",layer,entityType},fieldNames:fields.ductGeometry},true);
      if(selection.pipeRouteGeometry.rows.length)selection.pipeRouteLedger=await select({table:"quantity_primitives",
        filters:{...placed,layer,entityType,quantityKind:"length"},fieldNames:fields.counts},true);
      if(selection.pipeRouteLedger?.rows.length&&texts.rows.some(row=>row.layer===outdoor&&/^KT-/iu.test(row.plainText??""))){
        const symbols={layer:[refrigerantRisers,outdoor],entityType:["CIRCLE","ARC","LINE"]};
        selection.refrigerantSystemGeometry=await select({table:"entities",filters:{...model,containerType:"layout",...symbols},fieldNames:fields.ductGeometry},true);
        if(selection.refrigerantSystemGeometry.rows.length)selection.refrigerantSystemLedger=await select({table:"quantity_primitives",
          filters:{...placed,...symbols,quantityKind:"length"},fieldNames:fields.counts},true);
      }
    }
  }
  if(lengths.rows.some(row=>row.layer===refrigerant)){
    const headers=await select({table:"entities",filters:{containerType:"block",entityType:"TEXT",text:"气侧配管"},
      fieldNames:["drawingId","handle","containerName","containerType","entityType","text"]},true);
    additionalSnapshots.push(headers.snapshotId);
    const names=[...new Set(headers.rows.map(row=>row.containerName).filter((n):n is string=>!!n&&n!==HVAC_MODEL&&n.length<=256))];
    if(names.length&&names.length<=8){
      selection.sizingBlocks=await select({table:"blocks",filters:{name:names},fieldNames:["drawingId","name","handle","isLayout","isXref"]},true);
      const local=selection.sizingBlocks.rows.filter(b=>b.isLayout==="false"&&b.isXref==="false").map(b=>b.name!);
      if(local.length)selection.sizingPlacements=await select({table:"inserts",filters:{...model,blockName:local},fieldNames:fields.inserts},true);
      const placements=selection.sizingPlacements?.rows??[];
      if(placements.length&&placements.length<=32){
        const handle=placements.map(p=>p.handle!);
        selection.sizingCounts=await select({table:"quantity_primitives",filters:{...placed,entityType:"INSERT",quantityKind:"count",handle},fieldNames:fields.counts},true);
        selection.sizingGeometry=await select({table:"entities",filters:{containerType:"block",containerName:local},fieldNames:fields.ductGeometry},true);
        const name=[...new Set([...selection.sizingGeometry.rows,...placements].map(r=>r.layer!))];
        if(name.length&&name.length<=32)selection.sizingLayers=await select({table:"layers",filters:{name},fieldNames:["drawingId","name","isOff","isFrozen"]},true);
      }
    }
  }
  if(scaleToMeters&&(selection.pipeRouteGeometry?.rows.length||selection.ductGeometry?.rows.length||selection.returnNotes?.rows.length)){
    const names=[...new Set(visibleInserts.filter(v=>v.insert.layer===indoor).map(v=>v.insert.blockName!))];
    if(names.length&&names.length<=8){
      selection.terminalBlocks=await select({table:"blocks",filters:{name:names},fieldNames:["drawingId","name","handle","isLayout","isXref","basePointJson"]},true);
      const local=selection.terminalBlocks.rows.filter(b=>b.isLayout==="false"&&b.isXref==="false").map(b=>b.name!);
      if(local.length){
        selection.terminalGeometry=await select({table:"entities",filters:{containerType:"block",containerName:local},fieldNames:fields.ductGeometry},true);
        const casings=[...cadHvacTerminalCasings(selection.terminalBlocks,selection.terminalGeometry).values()];
        const faces=selection.coordinationSymbolLines?.rows.length?selection.terminalGeometry.rows.filter(r=>r.entityType==="LINE").map(r=>r.handle!):
          casings.flatMap(c=>c.sides.map(e=>e.row.handle!));
        if(faces.length){
          selection.terminalMembers=await select({table:"quantity_primitives",filters:{...model,containerType:"layout",quantityScope:"inserted_block_definition_geometry",
            quantityKind:"length",entityType:"LINE",definitionName:casings.map(c=>c.name),handle:faces},fieldNames:fields.counts},true);
          const name=[...new Set([indoor,refrigerant,condensate,...(selection.ductGeometry?[duct,ductOutline,ductOpening]:[]),...casings.flatMap(c=>c.sides.map(e=>e.row.layer!))])];
          selection.terminalLayers=await select({table:"layers",filters:{name},fieldNames:["drawingId","name","isOff","isFrozen"]},true);
        }
      }
    }
  }
  let takeoff=projectCadHvacTakeoff(source.sourceSha256,scaleToMeters,selection,source.fileName);
  {
    const needsCandidates=!takeoff.rows.length;
    const layers=await select({table:"layers",fieldNames:["drawingId","name","role","isOff","isFrozen"]},true);
    const pipeRoles=discoverCadHvacEnglishPipeLayers(layers,new Set(Object.values(HVAC_LAYERS)));
    const candidates=discoverHvacLayerCandidates(layers,pipeRoles);
    const lengthLayers=needsCandidates?hvacCandidateLengthLayers(candidates.layers):[];
    const insertLayers=needsCandidates?hvacCandidateInsertLayers(candidates.layers):[];
    const sourceLengths=lengthLayers.length?await select({table:"takeoff_summary",filters:{...placed,layer:lengthLayers,metricKind:"length"},fieldNames:fields.lengths},true):undefined;
    const sourceInserts=insertLayers.length?await select({table:"quantity_primitives",filters:{...placed,layer:insertLayers,entityType:"INSERT",quantityKind:"count"},fieldNames:fields.counts},true):undefined;
    additionalSnapshots.push(layers.snapshotId);
    if(sourceLengths)additionalSnapshots.push(sourceLengths.snapshotId);
    if(sourceInserts)additionalSnapshots.push(sourceInserts.snapshotId);
    const limited=!!(layers.limited||sourceLengths?.limited||sourceInserts?.limited);
    const definitions=discoverCadHvacEnglishPlanLayers(layers,new Set(Object.values(HVAC_LAYERS)));
    let plan:ReturnType<typeof projectCadHvacEnglishPlan>;
    if(needsCandidates&&scaleToMeters&&!layers.limited&&!definitions.limitExceeded&&(definitions.ducts.size||definitions.equipment.size)){
      const shapeLayers=[...new Set([...definitions.ducts.keys(),...definitions.outlets,...definitions.equipment])];
      const labelLayers=[...definitions.labels],entityType=["LINE","LWPOLYLINE","CIRCLE"];
      const geometry=await select({table:"entities",filters:{...model,containerType:"layout",layer:[...new Set([...shapeLayers,...labelLayers])],
        entityType:[...entityType,"TEXT","MTEXT"]},fieldNames:fields.ductGeometry},true);
      if(!geometry.limited&&geometry.rows.length>0&&geometry.rows.length<=1200){
        const ledger=await select({table:"quantity_primitives",filters:{...placed,layer:shapeLayers,entityType,quantityKind:"length"},fieldNames:fields.counts},true);
        const labels=labelLayers.length?await select({table:"texts",filters:{...model,layer:labelLayers},fieldNames:fields.texts},true):{snapshotId:layers.snapshotId,rows:[]};
        additionalSnapshots.push(geometry.snapshotId,ledger.snapshotId,labels.snapshotId);
        if(!ledger.limited&&!labels.limited&&ledger.rows.length<=1200){
          let visibleText:ReturnType<typeof cadHvacVisiblePlanText>;
          if(labels.rows.length){
            await dispatch();
            try{
              const scene=await engine.scene({fileName:source.fileName,content,projectUnitPolicy,allowPartialDisplay:true,authorize},signal);
              visibleText=cadHvacVisiblePlanText(scene,source.sourceSha256);
            }catch(error){
              signal.throwIfAborted();
              if(!(error instanceof CadSceneResponseError&&error.category==="http"&&error.httpStatus===422))throw error;
            }
          }
          plan=projectCadHvacEnglishPlan({sourceSha256:source.sourceSha256,scale:scaleToMeters,definitions,layers,geometry,ledger,texts:labels,visibleText});
        }
      }
    }
    const symbolLayers=new Map<string,"equipment"|"outlet"|"damper">([
      ...[...definitions.equipment].map(name=>[name,"equipment"] as const),
      ...[...definitions.outlets].map(name=>[name,"outlet"] as const),
      ...[...definitions.dampers].map(name=>[name,"damper"] as const)
    ]);
    if(!layers.limited&&!definitions.limitExceeded&&symbolLayers.size){
      const visibleLayers=new Set(layers.rows.filter(row=>row.isOff==="false"&&row.isFrozen==="false").map(row=>row.name));
      const readAliases=async(ids:string[])=>{
        const unique=[...new Set(ids)];
        if(!unique.length||unique.length>24)return undefined;
        const evidence=await select({table:"entities",filters:{entityType:"INSERT",entityId:unique},fieldNames:fields.ductGeometry},true);
        additionalSnapshots.push(evidence.snapshotId);
        return evidence.limited?undefined:readCadHvacBlockAliases(source.sourceSha256,evidence);
      };
      const inserts=await select({table:"inserts",filters:{...model,layer:[...symbolLayers.keys()]},fieldNames:fields.inserts},true);
      const aliases=await readAliases(inserts.limited?[]:inserts.rows.flatMap(row=>
        isCadHvacAnonymousBlock(row.blockName)&&row.entityId?[row.entityId]:[]));
      const names=[...new Set(inserts.rows.flatMap(row=>{
        const type=symbolLayers.get(row.layer!);
        return type&&row.blockName&&cadHvacEnglishBlockKind(aliases?.get(row.entityId!)?.name??row.blockName,type)?[row.blockName]:[];
      }))];
      const definitionNames=[...new Set([...names,...[...aliases?.values()??[]].map(alias=>alias.name)])];
      if(!inserts.limited&&names.length&&definitionNames.length<=24){
        const blocks=await select({table:"blocks",filters:{name:definitionNames},fieldNames:["drawingId","name","handle","isXref","isLayout"]},true);
        const members=await select({table:"quantity_primitives",filters:{...model,containerType:"layout",
          quantityScope:"inserted_block_definition_geometry",definitionName:names,quantityKind:["length","area"]},fieldNames:fields.counts},true);
        const counts=await select({table:"quantity_primitives",filters:{...placed,layer:[...symbolLayers.keys()],
          entityType:"INSERT",quantityKind:"count"},fieldNames:fields.counts},true);
        additionalSnapshots.push(inserts.snapshotId,blocks.snapshotId,members.snapshotId,counts.snapshotId);
        if(!blocks.limited&&!members.limited&&!counts.limited){
          const symbols=projectCadHvacEnglishBlocks({sourceSha256:source.sourceSha256,layers:symbolLayers,inserts,counts,definitions:blocks,aliases,
            members:{...members,rows:members.rows.filter(row=>row.layer==="0"||visibleLayers.has(row.layer))}});
          if(symbols)plan={...(plan??{kind:"cad-hvac-english-plan.v1",layersSnapshotId:layers.snapshotId,geometrySnapshotId:members.snapshotId,
            ledgerSnapshotId:counts.snapshotId,textSnapshotId:layers.snapshotId,ducts:[],equipment:[],terminals:[],unpairedDuctLines:0}),blocks:symbols};
        }
      }
      const nestedFields=[...fields.counts,"definitionName","sourceInstanceEntityId"];
      const nestedFilter={...placed,quantityScope:"nested_insert_instance",entityType:"INSERT",quantityKind:"count"};
      const candidates=await select({table:"quantity_primitives",filters:{...nestedFilter,layer:[...symbolLayers.keys()]},fieldNames:nestedFields},true);
      const definitionId=(row:Record<string,string>)=>JSON.parse(row.evidenceJson??"null")?.definitionEntityId as string|undefined;
      const nestedAliases=await readAliases(candidates.limited?[]:candidates.rows.flatMap(row=>{
        const id=isCadHvacAnonymousBlock(row.definitionName)?definitionId(row):undefined;
        return id?[id]:[];
      }));
      const candidateIds=[...new Set(candidates.rows.flatMap(row=>{
        const type=symbolLayers.get(row.layer!);
        const name=isCadHvacAnonymousBlock(row.definitionName)?nestedAliases?.get(definitionId(row)!)?.name:row.definitionName;
        return type&&name&&row.sourceInstanceEntityId&&cadHvacEnglishBlockKind(name,type)?[row.sourceInstanceEntityId]:[];
      }))];
      if(!candidates.limited&&candidateIds.length&&candidateIds.length<=24){
        const ancestors=await select({table:"quantity_primitives",filters:{...nestedFilter,sourceInstanceEntityId:candidateIds},fieldNames:nestedFields},true);
        const roots=await select({table:"inserts",filters:{...model,entityId:candidateIds},fieldNames:fields.inserts},true);
        const names=[...new Set([...ancestors.rows.map(row=>row.definitionName),...roots.rows.map(row=>row.blockName)].filter(Boolean))] as string[];
        const definitionNames=[...new Set([...names,...[...nestedAliases?.values()??[]].map(alias=>alias.name)])];
        if(!ancestors.limited&&!roots.limited&&names.length&&definitionNames.length<=24){
          const blocks=await select({table:"blocks",filters:{name:definitionNames},fieldNames:["drawingId","name","handle","isXref","isLayout"]},true);
          const rollups=await select({table:"quantity_primitives",filters:{...placed,quantityScope:"nested_insert_definition_rollup",
            sourceInstanceEntityId:candidateIds,definitionName:names,quantityKind:["length","area"]},fieldNames:nestedFields},true);
          additionalSnapshots.push(candidates.snapshotId,ancestors.snapshotId,roots.snapshotId,blocks.snapshotId,rollups.snapshotId);
          if(!blocks.limited&&!rollups.limited){
            const nested=projectCadHvacNestedEnglishBlocks({sourceSha256:source.sourceSha256,layers:symbolLayers,visibleLayers,
              roots,counts:ancestors,definitions:blocks,rollups,aliases:nestedAliases});
            if(nested){
              const direct=plan?.blocks;
              const counted=new Set(direct?.symbols.map(item=>item.insert));
              const nestedSymbols=nested.symbols.filter(item=>"nesting" in item&&!counted.has(item.nesting.root));
              if(nestedSymbols.length&&nestedSymbols.length+(direct?.symbols.length??0)<=600){
                plan={...(plan??{kind:"cad-hvac-english-plan.v1",layersSnapshotId:layers.snapshotId,geometrySnapshotId:rollups.snapshotId,
                  ledgerSnapshotId:ancestors.snapshotId,textSnapshotId:layers.snapshotId,ducts:[],equipment:[],terminals:[],unpairedDuctLines:0}),
                  blocks:{...nested,...direct,symbols:[...direct?.symbols??[],...nestedSymbols]}};
              }
            }
          }
        }
      }
    }
    if(needsCandidates){
      const classified=new Set(plan?.blocks?.symbols.map(symbol=>("nesting" in symbol?symbol.nesting.root:symbol.insert).toUpperCase()));
      const inserts=sourceInserts&&{...sourceInserts,rows:sourceInserts.rows.filter(row=>!classified.has(row.handle?.toUpperCase()??""))};
      takeoff=addHvacLayerCandidates(takeoff,{candidates:{...candidates,omitted:candidates.omitted||limited},
        lengths:sourceLengths,inserts,unitsKnown:scaleToMeters!==undefined});
    }
    if(plan?.equipment.length){
      const tables=await select({table:"entities",filters:{containerType:"layout",entityType:"ACAD_TABLE"},
        fieldNames:fields.ductGeometry},true,100);
      additionalSnapshots.push(tables.snapshotId);
      if(!tables.limited)plan=associateCadHvacPlanEquipmentSchedules(plan,source.sourceSha256,tables,
        new Set(layers.rows.filter(layer=>layer.isOff==="false"&&layer.isFrozen==="false").map(layer=>layer.name!)));
    }
    if(plan)takeoff=addCadHvacEnglishPlan(takeoff,plan,sourceLengths);
    if(!layers.limited&&pipeRoles.size){
      const names=[...pipeRoles.keys()],entityType=["LINE","LWPOLYLINE","POLYLINE","ARC","SPLINE"];
      const batches:Array<{geometry:HvacSourceSelection;ledger:HvacSourceSelection}>=[];
      let remainingGeometry=pipeSourceRowLimit,remainingLedger=pipeSourceRowLimit,pipeLimitExceeded=false;
      for(let offset=0;offset<names.length;offset+=layerFilterLimit){
        const layer=names.slice(offset,offset+layerFilterLimit);
        const geometry=await select({table:"entities",filters:{...model,containerType:"layout",layer,entityType},fieldNames:fields.ductGeometry},true,remainingGeometry);
        additionalSnapshots.push(geometry.snapshotId);
        if(geometry.limited){pipeLimitExceeded=true;break;}
        if(!geometry.rows.length)continue;
        const ledger=await select({table:"quantity_primitives",filters:{...placed,layer,entityType,quantityKind:"length"},fieldNames:fields.counts},true,remainingLedger);
        additionalSnapshots.push(ledger.snapshotId);
        if(ledger.limited){pipeLimitExceeded=true;break;}
        remainingGeometry-=geometry.rows.length;
        remainingLedger-=ledger.rows.length;
        batches.push({geometry,ledger});
      }
      const pipes=!pipeLimitExceeded&&projectCadHvacEnglishPipes({sourceSha256:source.sourceSha256,scale:scaleToMeters,roles:pipeRoles,layers,batches});
      if(pipes){
        const marks=cadHvacEnglishPipeMarks(pipes),keys=[...marks.keys()];
        const textBatches:Array<{selection:HvacSourceSelection;marks:string[]}>=[];
        for(let offset=0;offset<keys.length;offset+=layerFilterLimit){
          const batchMarks=keys.slice(offset,offset+layerFilterLimit);
          const texts=await select({table:"texts",filters:{...model,textContains:batchMarks},
            fieldNames:["drawingId","entityId","handle","entityType","containerName","layer","text","plainText"]},true,200);
          additionalSnapshots.push(texts.snapshotId);
          if(!texts.limited)textBatches.push({selection:texts,marks:batchMarks});
        }
        const visibleLayers=new Set(layers.rows.filter(layer=>layer.isOff==="false"&&layer.isFrozen==="false").map(layer=>layer.name!));
        takeoff=addCadHvacEnglishPipes(takeoff,textBatches.length?
          associateCadHvacEnglishPipeSpecifications(pipes,source.sourceSha256,marks,textBatches,visibleLayers):pipes);
      }
      if(!pipes&&(pipeLimitExceeded||batches.length)&&takeoff.openItems.length<24)
        takeoff={...takeoff,openItems:[...takeoff.openItems,"english_pipe_selection_unverified"]};
    }
  }
  await authorize();signal.throwIfAborted();
  const evidenceDigest=createHash("sha256").update(JSON.stringify([
    source,coverage.snapshotId,drawing.snapshotId,[...Object.values(selection).map(item=>item.snapshotId),...additionalSnapshots],takeoff,
  ])).digest("hex");
  const materialRecord={section:"takeoff",payloadJson:JSON.stringify(takeoff)};
  const packet={
    kind:"cad_job_evidence",source,table:CAD_HVAC_TAKEOFF_TABLE,snapshotId:`cad-hvac-takeoff-v1:${evidenceDigest}`,
    fields:[{name:"section",type:"CHAR"},{name:"payloadJson",type:"CHAR"}],
    records:[{section:"native_coverage",payloadJson:JSON.stringify(coverage.rows[0])},materialRecord],
    complete:true,candidateOnly:true,quantityEligible:false,
  };
  let bytes=Buffer.from(JSON.stringify(packet));
  if(bytes.length>CAD_HVAC_SNAPSHOT_MAX_BYTES){
    materialRecord.payloadJson=packCadHvacMaterialPayload(materialRecord.payloadJson);
    bytes=Buffer.from(JSON.stringify(packet));
  }
  if(bytes.length>CAD_HVAC_SNAPSHOT_MAX_BYTES)return cadDenied("The HVAC takeoff output exceeded its snapshot budget.",413);
  return {bytes,takeoff};
}
