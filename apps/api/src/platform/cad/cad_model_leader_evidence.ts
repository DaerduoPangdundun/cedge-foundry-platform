import {finiteModelPoint,readCompleteCadModelPage,type CadModelGeometryRead,type CadModelGeometryRow,
  type CadModelGeometrySource} from './cad_source_model_geometry.js';

type CadLeaderAnnotation={entityId:string|null;handle:string;layer:string|null;containerName:string|null;rawText:string};
const entityId=/^cad-entity:[0-9a-f]{32}$/u;
const handle=/^[0-9a-f]{1,32}$/iu;

function readJson(text:string|undefined){
  try {return JSON.parse(text||'null');}catch{return null;}
}

function readArrow(row:CadModelGeometryRow,annotation:CadLeaderAnnotation,sha:string){
  const evidence=readJson(row.evidenceJson);
  if(evidence?.sourceDrawingSha256!==sha||evidence.methodVersion!=='source-label-and-spatial-target-candidates-v4'||
    evidence.leaderEntityId!==row.leaderEntityId||evidence.leaderHandle!==row.leaderHandle||
    evidence.annotationEntityId!==annotation.entityId||row.annotationText!==annotation.rawText||
    evidence.annotationCandidateCount!==1||!entityId.test(row.leaderEntityId??'')||!handle.test(row.leaderHandle??''))return;
  const basis=evidence.annotationSelectionBasis;
  if(basis==='source_annotation_handle'){
    if(evidence.leaderSource!=='LEADER'||typeof evidence.sourceAnnotationHandle!=='string'||
      evidence.sourceAnnotationHandle.toUpperCase()!==annotation.handle.toUpperCase())return;
  }else if(basis!=='embedded_multileader_text'||evidence.leaderSource!=='MULTILEADER'||row.leaderEntityId!==annotation.entityId)return;
  if(!Array.isArray(evidence.tip)||evidence.tip.length!==2)return;
  const tip=[...evidence.tip,evidence.tipZ];
  if(!finiteModelPoint(tip))return;
  return {leaderHandle:row.leaderHandle!,leaderEntityId:row.leaderEntityId!,basis:basis as string,tip};
}

type Arrow=NonNullable<ReturnType<typeof readArrow>>;
export type CadPlacedModelArrow=Arrow&{ownerHandle:string};

export async function readCadExplicitModelLeaders(annotations:readonly CadLeaderAnnotation[],sha:string,source:CadModelGeometrySource,read:CadModelGeometryRead){
  const modelAnnotations=annotations.filter(item=>item.containerName==='Model'&&entityId.test(item.entityId??'')&&handle.test(item.handle));
  if(!modelAnnotations.length)return;
  const annotationsById=new Map(modelAnnotations.map(item=>[item.entityId!,item]));
  const associationPage=await readCompleteCadModelPage(read,sha,{table:'leader_associations',
    filters:{containerName:'Model',annotationEntityId:[...annotationsById.keys()]},
    fieldNames:['drawingId','leaderEntityId','leaderHandle','containerName','annotationEntityId','annotationText','evidenceJson']},600);
  if(!associationPage)return;
  const arrowsByAnnotation=new Map<string,Map<string,Arrow>>();
  const conflictingLeaderIds=new Set<string>();
  for(const row of associationPage.rows){
    const annotation=annotationsById.get(row.annotationEntityId!);
    const arrow=annotation?readArrow(row,annotation,sha):undefined;
    if(!arrow)continue;
    const collection=arrowsByAnnotation.get(row.annotationEntityId!)??new Map<string,Arrow>();
    const previous=collection.get(arrow.leaderEntityId);
    if(previous&&(previous.basis!==arrow.basis||previous.leaderHandle!==arrow.leaderHandle||
        previous.tip.some((value,index)=>value!==arrow.tip[index])))conflictingLeaderIds.add(arrow.leaderEntityId);
    collection.set(arrow.leaderEntityId,arrow);
    arrowsByAnnotation.set(row.annotationEntityId!,collection);
  }
  if(!arrowsByAnnotation.size)return;
  const leaderHandles=[...new Set([...arrowsByAnnotation.values()].flatMap(collection=>[...collection.values()].map(arrow=>arrow.leaderHandle)))];
  if(leaderHandles.length>200)return;
  const leaders=await readCompleteCadModelPage(read,sha,{table:'entities',filters:{containerName:'Model',containerType:'layout',
    entityType:['LEADER','MULTILEADER'],handle:leaderHandles},
    fieldNames:['drawingId','handle','entityId','entityType','ownerHandle','containerName','containerType','layer']});
  const layers=await source.readLayers();
  const visibleLayers=new Set(layers?.rows.filter(row=>row.isOff==='false'&&row.isFrozen==='false'&&!row.name?.includes('|')).map(row=>row.name));
  const placedByAnnotation=new Map<string,CadPlacedModelArrow[]>();
  for(const [id,collection] of arrowsByAnnotation){
    const placed=[...collection.values()].flatMap(arrow=>{
      if(conflictingLeaderIds.has(arrow.leaderEntityId)||!visibleLayers.has(annotationsById.get(id)?.layer??''))return [];
      const matches=leaders?.rows.filter(row=>row.entityId===arrow.leaderEntityId&&row.handle===arrow.leaderHandle&&
        row.entityType===(arrow.basis==='source_annotation_handle'?'LEADER':'MULTILEADER'));
      const owner=matches?.length===1?matches[0]:undefined;
      return owner?.ownerHandle&&visibleLayers.has(owner.layer)?[{...arrow,ownerHandle:owner.ownerHandle}]:[];
    });
    placedByAnnotation.set(id,placed);
  }
  return {modelAnnotations,placedByAnnotation,arrowsByAnnotation,leaderAssociationSnapshotId:associationPage.snapshotId,
    leaderEntitySnapshotId:leaders?.snapshotId??null};
}
export type CadModelLeaderEvidence=NonNullable<Awaited<ReturnType<typeof readCadExplicitModelLeaders>>>;
