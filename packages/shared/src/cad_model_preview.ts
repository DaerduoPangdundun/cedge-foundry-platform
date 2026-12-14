export const CAD_AUTHORED_PREVIEW_MEDIA_TYPE="application/vnd.cedge.cad-authored-preview+gzip";
export const CAD_AUTHORED_PREVIEW_RECEIPT_BYTES=2048;
export const CAD_IMPORTED_STEP_TOPOLOGY_CONTEXT_HEADER="x-foundry-cad-topology-context";
export const CAD_STEP_WORKBENCH_FRAME_PATH="/api/mcp/ui/step-workbench";
export const CAD_FUSED_COMPONENT_LIMIT = 100;
// The OCCT worker publishes its supported limit in the native probe.
export const CAD_ASSEMBLY_COMPONENT_LIMIT = 1000;
export const CAD_ASSEMBLY_INPUT_LIMIT = 512 * 1024;
export const CAD_ASSEMBLY_FEATURE_LIMIT = 128;
export const CAD_ASSEMBLY_FEATURE_TOOL_LIMIT = 64;

export function cadModelComponentLimit(composition?: unknown): number {
  return composition === 'assembly' ? CAD_ASSEMBLY_COMPONENT_LIMIT : CAD_FUSED_COMPONENT_LIMIT;
}

export function cadModelPartComponents<T extends {id:string}>(model:{components:readonly T[];features?:ReadonlyArray<{tools:readonly string[]}>}):readonly T[] {
  if(!model.features?.length)return model.components;
  const tools=new Set(model.features.flatMap(feature=>feature.tools));
  return model.components.filter(component=>!tools.has(component.id));
}

const record=(value:unknown):value is Record<string,unknown>=>Boolean(value&&typeof value==="object"&&!Array.isArray(value));
const finite=(value:unknown):value is number=>typeof value==="number"&&Number.isFinite(value);

export const CAD_IMPORTED_STEP_MAX_BYTES = 100 * 1024 * 1024;
export const CAD_IMPORTED_STEP_MAX_BODIES = 1200;
export const CAD_IMPORTED_STEP_BODY_ID = /^body-(?:[1-9][0-9]{0,2}|1[01][0-9]{2}|1200)$/u;
export const CAD_IMPORTED_STEP_FACE_ID = /^face-[1-9][0-9]{0,6}$/u;
export const CAD_IMPORTED_STEP_FACE_PAGE_SIZE = 64;
export const CAD_IMPORTED_STEP_FACE_MAX_OFFSET = 1_000_000;
export const CAD_STEP_CONTROL_TRIM_LOOP_LIMIT = 16;
export const CAD_STEP_CONTROL_TRIM_EDGE_LIMIT = 96;
export const CAD_IMPORTED_STEP_SHELL_FACE_LIMIT = 32;
export const CAD_IMPORTED_STEP_SHELL_MIN_METRES = 0.000001;
export const CAD_IMPORTED_STEP_DIAMETER_MIN_METRES = 0.000001;
export const CAD_IMPORTED_STEP_DIAMETER_RANGE_MIN_METRES = 0.000001;
export const CAD_IMPORTED_STEP_DIAMETER_RANGE_FACE_LIMIT = 64;
export const CAD_IMPORTED_STEP_CYLINDER_SPLIT_STATION_LIMIT = 8;
export const CAD_IMPORTED_STEP_CYLINDER_SPLIT_MIN_METRES = 0.000001;
export const CAD_IMPORTED_STEP_CYLINDER_SPLIT_FACE_LIMIT = 64;
export const CAD_IMPORTED_STEP_EDGE_ID = /^edge-[1-9][0-9]{0,6}$/u;
export const CAD_IMPORTED_STEP_EDGE_PAGE_SIZE = 32;
export const CAD_IMPORTED_STEP_EDGE_SELECTION_LIMIT = 32;
export const CAD_IMPORTED_STEP_EDGE_CONTOUR_LIMIT = 128;
export const CAD_IMPORTED_STEP_EDGE_POLYLINE_LIMIT = 65;
export const CAD_IMPORTED_STEP_EDGE_MIN_METRES = 0.000001;
export const CAD_IMPORTED_STEP_EDGE_CURVE_KINDS = ["line", "circle", "ellipse", "bspline", "bezier", "other"] as const;
export const CAD_IMPORTED_STEP_FACE_SURFACE_KINDS = ["plane", "cylinder", "cone", "sphere", "torus", "bspline", "bezier", "other"] as const;
type StepVector = [number, number, number];
type StepFace = {id:string;centerMetres:StepVector;areaM2:number};
type StepCylinderAxis = {axisStartMetres:StepVector;axisEndMetres:StepVector};
type OptionalStepCylinderAxis = StepCylinderAxis | {axisStartMetres?:never;axisEndMetres?:never};
type StepSupportOrigin = {originMetres:StepVector};
type StepAxialSupport = StepSupportOrigin & {axisDirection:StepVector};
type StepControlTrimBoundary = {loopCount:number;edgeCount:number;seamCount?:number};
type StepControlNet = {uCount:number;vCount:number;uDegree:number;vDegree:number;
  refinement?:{sourceCounts:[number,number];maxDeviationMetres:number};
  trimBoundary?:StepControlTrimBoundary;
  normalPull?:true;
  points:Array<{u:number;v:number;positionMetres:StepVector;weight:number;editable:boolean}>};
export type CadImportedStepPlanarFace = StepFace & {outwardNormal:StepVector};
export type CadImportedStepSurfaceFace = (CadImportedStepPlanarFace & {surface:"plane"}) | (StepFace & (
  ({surface:"cylinder";radiusMetres:number;cylinderKind?:"bore"|"outer"} & OptionalStepCylinderAxis)
  | {surface:"sphere";radiusMetres:number;analyticSupport?:StepSupportOrigin} | {surface:"cone";semiAngleDegrees:number;analyticSupport?:StepAxialSupport}
  | {surface:"torus";majorRadiusMetres:number;minorRadiusMetres:number;analyticSupport?:StepAxialSupport}
  | {surface:"bspline"|"bezier";controlNet?:StepControlNet} | {surface:"other"}
));
export type CadImportedStepFaceQuery = {stepSha256:string;runtimeSha256:string;bodyId:string;offset:number;limit:number;includeCurved?:true;controlNetFaceId?:string};
export type CadImportedStepFacePage = {bodyId:string;stepSha256:string;offset:number;faces:CadImportedStepPlanarFace[];nextOffset?:number;stepCylinderRangeEdits?:true};
export type CadImportedStepAllFacePage = Omit<CadImportedStepFacePage,"faces"> & {faces:CadImportedStepSurfaceFace[];includeCurved:true};
export type CadImportedStepShellSelection = {bodyId:string;faceIds:readonly string[];thicknessMetres:number;direction:"inward"|"outward"};
export type CadImportedStepDiameterAxisRange = {startMetres:StepVector;endMetres:StepVector};
export type CadImportedStepDiameterSelection = {bodyId:string;faceId:string;diameterMetres:number;axisRange?:CadImportedStepDiameterAxisRange};
export type CadImportedStepCylinderSplitSelection = {faceId:string;cylinder:{stationsMetres:StepVector[]}};
type CadImportedStepCylinderSplitBand = StepCylinderAxis & {areaM2:number;resultFaceIds:string[]};
type CadImportedStepCylinderSplitMeasurement = StepCylinderAxis & {
  sourceFaceId:string;diameterMetres:number;cylinderKind:"bore"|"outer";
  stationsMetres:StepVector[];bands:CadImportedStepCylinderSplitBand[];
};
export type CadImportedStepEdgeQuery = Omit<CadImportedStepFaceQuery,"includeCurved"|"controlNetFaceId"> & {faceId?:string;includePolyline?:true};
export type CadImportedStepEdge = {id:string;curve:typeof CAD_IMPORTED_STEP_EDGE_CURVE_KINDS[number];lengthMetres:number;pointMetres:StepVector;polylineMetres?:StepVector[]};
export type CadImportedStepEdgePage = {bodyId:string;stepSha256:string;offset:number;edges:CadImportedStepEdge[];faceId?:string;nextOffset?:number};
export type CadImportedStepEdgeSelection = {edgeIds:readonly string[];includeTangentChain?:true};

const stepVector=(value:unknown):value is StepVector=>Array.isArray(value)&&value.length===3&&value.every(finite);
const vectorBetween=([ax,ay,az]:StepVector,[bx,by,bz]:StepVector):StepVector=>[bx-ax,by-ay,bz-az];
const stepPointDistance=(a:StepVector,b:StepVector)=>Math.hypot(...vectorBetween(a,b));

function stepAxisFrame(start:StepVector,end:StepVector){
  const [dx,dy,dz]=vectorBetween(start,end),length=Math.hypot(dx,dy,dz);
  if(!finite(length)||length<=0)return;
  const nx=dx/length,ny=dy/length,nz=dz/length;
  const project=(point:StepVector)=>{
    const [x,y,z]=vectorBetween(start,point);
    return x*nx+y*ny+z*nz;
  };
  const pointAt=(station:number):StepVector=>[start[0]+station*nx,start[1]+station*ny,start[2]+station*nz];
  return {length,project,pointAt};
}

function matchesStepTopologyPage(value:Record<string,unknown>,query:CadImportedStepFaceQuery):boolean {
  return value.protocol==="cad-imported-step.v1"&&value.bodyId===query.bodyId&&value.stepSha256===query.stepSha256&&value.offset===query.offset
    &&(value.nextOffset===undefined||value.nextOffset===query.offset+query.limit&&Number(value.nextOffset)<=CAD_IMPORTED_STEP_FACE_MAX_OFFSET);
}

function validFaceMeasurements(face:Record<string,unknown>,includeCurved?:true):boolean {
  if(face.analyticSupport!==undefined){
    const support=face.analyticSupport;
    if(!includeCurved||!record(support)||!stepVector(support.originMetres))return false;
    if(face.surface==="sphere"){
      if(support.axisDirection!==undefined)return false;
    }else if((face.surface!=="cone"&&face.surface!=="torus")||!stepVector(support.axisDirection)
      ||Math.abs(Math.hypot(...support.axisDirection)-1)>1e-8)return false;
  }
  if(face.cylinderKind!==undefined&&!(includeCurved&&face.surface==="cylinder"&&(face.cylinderKind==="bore"||face.cylinderKind==="outer")))return false;
  if(face.axisStartMetres!==undefined||face.axisEndMetres!==undefined){
    if(!includeCurved||face.surface!=="cylinder"||!stepVector(face.axisStartMetres)||!stepVector(face.axisEndMetres))return false;
    const length=Math.hypot(...vectorBetween(face.axisStartMetres,face.axisEndMetres));
    if(!finite(length)||length<=0)return false;
  }
  if(!includeCurved||face.surface==="plane")return stepVector(face.outwardNormal)&&Math.abs(Math.hypot(...face.outwardNormal)-1)<=1e-8;
  if(face.outwardNormal!==undefined)return false;
  if(face.surface==="cylinder"||face.surface==="sphere")return finite(face.radiusMetres)&&face.radiusMetres>0;
  if(face.surface==="cone")return finite(face.semiAngleDegrees)&&face.semiAngleDegrees>0&&face.semiAngleDegrees<90;
  if(face.surface==="torus")return finite(face.majorRadiusMetres)&&face.majorRadiusMetres>0&&finite(face.minorRadiusMetres)&&face.minorRadiusMetres>0;
  return CAD_IMPORTED_STEP_FACE_SURFACE_KINDS.some(surface=>surface===face.surface);
}

export function cadStepControlTrimBoundary(value:unknown):value is StepControlTrimBoundary{
  return record(value)&&finite(value.loopCount)&&Number.isInteger(value.loopCount)&&value.loopCount>=1
    &&value.loopCount<=CAD_STEP_CONTROL_TRIM_LOOP_LIMIT&&finite(value.edgeCount)&&Number.isInteger(value.edgeCount)
    &&value.edgeCount>=value.loopCount&&value.edgeCount<=CAD_STEP_CONTROL_TRIM_EDGE_LIMIT
    &&(value.seamCount===undefined||finite(value.seamCount)&&Number.isInteger(value.seamCount)&&value.seamCount>=1&&value.seamCount<=value.edgeCount);
}

export function cadStepControlRefinementCounts(sourceCounts:unknown,resultCounts:readonly [number,number],trimmed=false):boolean{
  return resultCounts.every(count=>Number.isInteger(count)&&count>=5)&&resultCounts[0]*resultCounts[1]<=256
    &&Array.isArray(sourceCounts)&&sourceCounts.length===2
    &&sourceCounts.every((count,axis)=>Number.isInteger(count)&&count>=2&&count<=resultCounts[axis]!)
    &&sourceCounts.some((count,axis)=>trimmed?count<resultCounts[axis]!:count<5);
}

export function cadImportedStepFacePage(value:unknown,query:CadImportedStepFaceQuery):value is CadImportedStepFacePage|CadImportedStepAllFacePage {
  if(!record(value)||value.kind!=="cad_imported_step_faces"||!matchesStepTopologyPage(value,query)
    ||value.includeCurved!==query.includeCurved||!Array.isArray(value.faces)||value.faces.length>query.limit
    ||(value.stepCylinderRangeEdits!==undefined&&value.stepCylinderRangeEdits!==true))return false;
  let previous=query.offset;
  for(const face of value.faces){
    if(!record(face)||typeof face.id!=="string"||!CAD_IMPORTED_STEP_FACE_ID.test(face.id)
      ||!stepVector(face.centerMetres)||!finite(face.areaM2)||face.areaM2<=0||!validFaceMeasurements(face,query.includeCurved))return false;
    const ordinal=Number(face.id.slice(5));
    if(ordinal<=previous||ordinal>query.offset+query.limit)return false;
    if(face.controlNet!==undefined){
      const net=face.controlNet;
      if(!query.includeCurved||query.controlNetFaceId!==face.id||(face.surface!=="bspline"&&face.surface!=="bezier")||!record(net))return false;
      const {uCount,vCount,uDegree,vDegree,points}=net;
      if(!finite(uCount)||!finite(vCount)||!Number.isInteger(uCount)||!Number.isInteger(vCount)||uCount<5||vCount<5||uCount*vCount>256
        ||!finite(uDegree)||!finite(vDegree)||!Number.isInteger(uDegree)||!Number.isInteger(vDegree)
        ||uDegree<1||uDegree>=uCount||vDegree<1||vDegree>=vCount||!Array.isArray(points)||points.length!==uCount*vCount)return false;
      if(net.normalPull!==undefined&&net.normalPull!==true)return false;
      const {refinement,trimBoundary}=net;
      const trimmed=trimBoundary!==undefined;
      if(trimmed&&!cadStepControlTrimBoundary(trimBoundary))return false;
      if(refinement!==undefined&&(!record(refinement)||!cadStepControlRefinementCounts(refinement.sourceCounts,[uCount,vCount],trimmed)
        ||!finite(refinement.maxDeviationMetres)||refinement.maxDeviationMetres<0||refinement.maxDeviationMetres>1e-8))return false;
      let hasEditable=false;
      for(const [index,point] of points.entries()){
        const u=Math.floor(index/vCount)+1,v=index%vCount+1;
        const interior=u>=3&&u<=uCount-2&&v>=3&&v<=vCount-2;
        if(!record(point)||point.u!==u||point.v!==v||!stepVector(point.positionMetres)||!finite(point.weight)||point.weight<=0
          ||typeof point.editable!=="boolean"||(trimmed?point.editable&&!interior:point.editable!==interior))return false;
        hasEditable||=point.editable;
      }
      if(!hasEditable)return false;
    }
    previous=ordinal;
  }
  return true;
}

export function cadImportedStepShellReceipt(value:unknown,selection:CadImportedStepShellSelection):boolean {
  return record(value)&&value.bodyId===selection.bodyId&&value.direction===selection.direction&&value.thicknessMetres===selection.thicknessMetres
    &&Array.isArray(value.sourceFaceIds)&&value.sourceFaceIds.length===selection.faceIds.length
    &&value.sourceFaceIds.every((id,i)=>id===selection.faceIds[i]);
}

export function cadImportedStepCylinderRangeFaceIds(value:unknown,limit=CAD_IMPORTED_STEP_DIAMETER_RANGE_FACE_LIMIT):value is string[]{
  if(!Array.isArray(value)||value.length<1||value.length>limit)return false;
  let previous=0;
  for(const id of value){
    if(typeof id!=="string"||!CAD_IMPORTED_STEP_FACE_ID.test(id))return false;
    const ordinal=Number(id.slice(5));
    if(ordinal<=previous)return false;
    previous=ordinal;
  }
  return true;
}

function matchesCylinderRange(axis:StepCylinderAxis,value:Record<string,unknown>,requested:CadImportedStepDiameterAxisRange):number|undefined{
  const {sourceAxisStartMetres,sourceAxisEndMetres,resultFaceIds}=value;
  if(!stepVector(sourceAxisStartMetres)||!stepVector(sourceAxisEndMetres)||!cadImportedStepCylinderRangeFaceIds(resultFaceIds))return;
  const frame=stepAxisFrame(sourceAxisStartMetres,sourceAxisEndMetres);
  if(!frame)return;
  const {length:sourceLength,project:projection,pointAt}=frame;
  const projectedStart=projection(requested.startMetres),projectedEnd=projection(requested.endMetres);
  const first=Math.min(projectedStart,projectedEnd),last=Math.max(projectedStart,projectedEnd);
  const start=projection(axis.axisStartMetres),end=projection(axis.axisEndMetres),length=end-start,tolerance=1e-8;
  if(![first,last,start,end].every(finite)||first < -tolerance||last>sourceLength+tolerance
    ||start < -tolerance||end>sourceLength+tolerance||Math.abs(start-first)>tolerance||Math.abs(end-last)>tolerance
    ||length+1e-12<CAD_IMPORTED_STEP_DIAMETER_RANGE_MIN_METRES)return;
  if(stepPointDistance(axis.axisStartMetres,pointAt(start))>tolerance||stepPointDistance(axis.axisEndMetres,pointAt(end))>tolerance)return;
  return length;
}

export function cadImportedStepDiameterReceipt(value:unknown,selection:CadImportedStepDiameterSelection):boolean {
  if(!record(value))return false;
  const {axisStartMetres,axisEndMetres,sourceDiameterMetres,diameterMetres,cylinderKind,before,after}=value;
  if(value.bodyId!==selection.bodyId||value.sourceFaceId!==selection.faceId||diameterMetres!==selection.diameterMetres
    ||!finite(sourceDiameterMetres)||sourceDiameterMetres<=0||sourceDiameterMetres===diameterMetres
    ||(cylinderKind!=="bore"&&cylinderKind!=="outer")||!stepVector(axisStartMetres)||!stepVector(axisEndMetres)
    ||axisStartMetres.every((coordinate,index)=>coordinate===axisEndMetres[index]))return false;
  if(!selection.axisRange)return true;
  if(!cadModelGeometry(before)||!cadModelGeometry(after)||before.solidCount!==1||after.solidCount!==1)return false;
  const length=matchesCylinderRange({axisStartMetres,axisEndMetres},value,selection.axisRange);
  if(length===undefined)return false;
  const expected=(cylinderKind==="bore"?-1:1)*Math.PI/4*(diameterMetres-sourceDiameterMetres)*(diameterMetres+sourceDiameterMetres)*length;
  const measured=after.volumeM3-before.volumeM3;
  return finite(expected)&&expected!==0&&Math.sign(measured)===Math.sign(expected)
    &&Math.abs(measured-expected)<=Math.max(1e-14,Math.abs(expected)*1e-5);
}

export function cadImportedStepCylinderSplitReceipt(value:unknown,selection:CadImportedStepCylinderSplitSelection,
  before:unknown,after:unknown):value is CadImportedStepCylinderSplitMeasurement{
  if(!record(value)||!cadModelGeometry(before)||!cadModelGeometry(after)||before.solidCount!==1||after.solidCount!==1)return false;
  const {sourceFaceId,axisStartMetres,axisEndMetres,diameterMetres,cylinderKind,stationsMetres,bands}=value;
  const cuts=selection.cylinder.stationsMetres,positionTolerance=1e-8;
  if(sourceFaceId!==selection.faceId||!stepVector(axisStartMetres)||!stepVector(axisEndMetres)||!finite(diameterMetres)||diameterMetres<=0
    ||(cylinderKind!=="bore"&&cylinderKind!=="outer")||cuts.length<1||cuts.length>CAD_IMPORTED_STEP_CYLINDER_SPLIT_STATION_LIMIT
    ||!Array.isArray(stationsMetres)||stationsMetres.length!==cuts.length||!Array.isArray(bands)||bands.length!==cuts.length+1
    ||Math.abs(before.volumeM3-after.volumeM3)>Math.max(1e-12,before.volumeM3*1e-9)
    ||before.boundsMetres.some((bound,axis)=>Math.abs(bound-after.boundsMetres[axis]!)>positionTolerance))return false;
  const frame=stepAxisFrame(axisStartMetres,axisEndMetres);
  if(!frame)return false;
  const requested=cuts.map(frame.project).sort((a,b)=>a-b);
  const expected=[axisStartMetres,...requested.map(frame.pointAt),axisEndMetres];
  const stationDistances=[0,...requested,frame.length],ids=new Set<string>();
  let previousEnd=axisStartMetres;
  for(const [index,band] of bands.entries()){
    const lower=expected[index]!,upper=expected[index+1]!,station=index<cuts.length?stationsMetres[index]:axisEndMetres;
    const length=stationDistances[index+1]!-stationDistances[index]!;
    if(!finite(length)||length+1e-12<CAD_IMPORTED_STEP_CYLINDER_SPLIT_MIN_METRES
      ||!stepVector(station)||stepPointDistance(station,upper)>positionTolerance
      ||!record(band)||!stepVector(band.axisStartMetres)||!stepVector(band.axisEndMetres)
      ||stepPointDistance(band.axisStartMetres,lower)>positionTolerance||stepPointDistance(band.axisEndMetres,upper)>positionTolerance
      ||stepPointDistance(band.axisStartMetres,previousEnd)>positionTolerance||stepPointDistance(band.axisEndMetres,station)>positionTolerance
      ||!cadImportedStepCylinderRangeFaceIds(band.resultFaceIds,CAD_IMPORTED_STEP_CYLINDER_SPLIT_FACE_LIMIT)
      ||!finite(band.areaM2)||band.areaM2<=0)return false;
    const measuredLength=frame.project(band.axisEndMetres)-frame.project(band.axisStartMetres);
    const expectedArea=Math.PI*diameterMetres*measuredLength;
    if(measuredLength+1e-12<CAD_IMPORTED_STEP_CYLINDER_SPLIT_MIN_METRES||!finite(expectedArea)
      ||Math.abs(band.areaM2-expectedArea)>Math.max(1e-14,expectedArea*1e-6))return false;
    for(const id of band.resultFaceIds){
      if(ids.has(id)||ids.size===CAD_IMPORTED_STEP_CYLINDER_SPLIT_FACE_LIMIT)return false;
      ids.add(id);
    }
    previousEnd=band.axisEndMetres;
  }
  return true;
}

export function cadImportedStepEdgePage(value:unknown,query:CadImportedStepEdgeQuery):value is CadImportedStepEdgePage {
  if(!record(value)||value.kind!=="cad_imported_step_edges"||!matchesStepTopologyPage(value,query)
    ||value.faceId!==query.faceId||!Array.isArray(value.edges)||value.edges.length>query.limit)return false;
  let previous=query.offset;
  for(const edge of value.edges){
    if(!record(edge)||typeof edge.id!=="string"||!CAD_IMPORTED_STEP_EDGE_ID.test(edge.id)
      ||!CAD_IMPORTED_STEP_EDGE_CURVE_KINDS.some(kind=>kind===edge.curve)||!stepVector(edge.pointMetres)||!finite(edge.lengthMetres)||edge.lengthMetres<=0)return false;
    const ordinal=Number(edge.id.slice(5));
    if(ordinal<=previous||ordinal>query.offset+query.limit)return false;
    previous=ordinal;
    if(query.includePolyline){
      if(!Array.isArray(edge.polylineMetres)||edge.polylineMetres.length<2||edge.polylineMetres.length>CAD_IMPORTED_STEP_EDGE_POLYLINE_LIMIT
        ||!edge.polylineMetres.every(stepVector))return false;
    }else if(edge.polylineMetres!==undefined)return false;
  }
  return true;
}

export function cadImportedStepEdgeReceipt(value:unknown,selection:CadImportedStepEdgeSelection):boolean {
  if(!record(value)||!Array.isArray(value.sourceEdgeIds)||value.sourceEdgeIds.length!==selection.edgeIds.length
    ||!value.sourceEdgeIds.every((id,i)=>id===selection.edgeIds[i])||!Array.isArray(value.appliedEdgeIds)
    ||value.appliedEdgeIds.length>CAD_IMPORTED_STEP_EDGE_CONTOUR_LIMIT
    ||!value.appliedEdgeIds.every(id=>typeof id==="string"&&CAD_IMPORTED_STEP_EDGE_ID.test(id)))return false;
  const applied=new Set(value.appliedEdgeIds);
  return applied.size===value.appliedEdgeIds.length&&selection.edgeIds.every(id=>applied.has(id))
    &&(selection.includeTangentChain===true||applied.size===selection.edgeIds.length);
}

export type CadSolidGeometry={valid:true;solidCount:number;volumeM3:number;boundsMetres:number[]};
/** A native BREP face ordinal addresses a contiguous span of tessellated triangles. */
export type CadFaceLayout=Readonly<{stamp:string;ends:readonly number[]}>;

export function cadFaceLayoutStamp(value:unknown):value is string {
  return typeof value==="string"&&/^[0-9a-f]{64}$/u.test(value);
}

export function cadFaceLayout(value:unknown,triangles:number):value is CadFaceLayout {
  return record(value)&&cadFaceLayoutStamp(value.stamp)&&Array.isArray(value.ends)&&value.ends.length>0
    &&value.ends.at(-1)===triangles&&value.ends.every((end,index,ends)=>Number.isSafeInteger(end)&&end>(ends[index-1]??0));
}

export function cadFaceAtTriangle(layout:CadFaceLayout,triangle:number):number|undefined {
  if(!Number.isSafeInteger(triangle)||triangle<0||triangle>=(layout.ends.at(-1)??0))return;
  let low=0,high=layout.ends.length;
  while(low<high){
    const mid=Math.floor((low+high)/2);
    if(triangle<layout.ends[mid]!)high=mid;
    else low=mid+1;
  }
  return low;
}

export function cadModelBounds(bounds:unknown):bounds is number[] {
  return Array.isArray(bounds)&&bounds.length===6&&bounds.every(finite)&&bounds.slice(0,3).every((lower,index)=>lower<=bounds[index+3]);
}

export function cadModelGeometry(value:unknown):value is CadSolidGeometry {
  return record(value)&&value.valid===true&&Number.isSafeInteger(value.solidCount)&&Number(value.solidCount)>0
    &&finite(value.volumeM3)&&value.volumeM3>0&&cadModelBounds(value.boundsMetres);
}

export function cadModelMesh(value:unknown):boolean {
  if(!record(value)||typeof value.id!=="string"||!value.id||!Array.isArray(value.vertices)||value.vertices.length<3||!Array.isArray(value.triangles)||!value.triangles.length)return false;
  const count=value.vertices.length;
  return value.vertices.every(point=>Array.isArray(point)&&point.length===3&&point.every(finite))
    &&value.triangles.every(triangle=>Array.isArray(triangle)&&triangle.length===3&&triangle.every(index=>Number.isSafeInteger(index)&&index>=0&&index<count))
    &&(value.faceLayout===undefined||cadFaceLayout(value.faceLayout,value.triangles.length));
}

export function cadModelArtifacts(value:Record<string,unknown>):value is Record<string,unknown>&{geometry:CadSolidGeometry;step:string} {
  return cadModelGeometry(value.geometry)&&Array.isArray(value.parts)&&value.parts.length>0&&value.parts.every(cadModelMesh)
    &&Array.isArray(value.componentMeshes)&&value.componentMeshes.length>0&&value.componentMeshes.every(cadModelMesh)
    &&Array.isArray(value.components)&&value.components.length>0&&value.components.length<=cadModelComponentLimit(record(value.parameters)?value.parameters.composition:undefined)
    &&value.components.every(component=>record(component)&&cadModelGeometry(component.geometry))
    &&typeof value.step==="string"&&value.step.startsWith("ISO-10303-21;")
    &&typeof value.brep==="string"&&value.brep.length>0&&typeof value.obj==="string"&&value.obj.length>0;
}

export function matchesCadModelStep(original:CadSolidGeometry,readback:CadSolidGeometry):boolean {
  return readback.solidCount===original.solidCount&&Math.abs(readback.volumeM3-original.volumeM3)<=Math.max(1e-8,original.volumeM3*1e-7)
    &&readback.boundsMetres.every((value,index)=>Math.abs(value-original.boundsMetres[index]!)<=1e-6);
}
