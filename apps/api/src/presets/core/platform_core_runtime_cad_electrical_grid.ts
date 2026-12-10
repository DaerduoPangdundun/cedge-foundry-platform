import {createHash} from "node:crypto";
type Row=Record<string,unknown>;
type Point={x:number;y:number};
type Line={id:string;handle:string;a:Point;b:Point;geometryJson:string};
type Label={value:string;attributeHandle:string;sourceEntityId:string|null;position:Row|null;coordinateStatus:string};
const text=(v:unknown)=>typeof v==="string"?v.trim():"";
const object=(v:unknown):v is Row=>!!v&&typeof v==="object"&&!Array.isArray(v);
const number=(v:unknown)=>typeof v==="number"&&Number.isFinite(v)?v:typeof v==="string"&&/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/iu.test(v.trim())&&Number.isFinite(Number(v))?Number(v):null;
const digest=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const point=(v:unknown):Point|null=>Array.isArray(v)&&typeof v[0]==="number"&&Number.isFinite(v[0])&&typeof v[1]==="number"&&Number.isFinite(v[1])?{x:v[0],y:v[1]}:null;

/** Source frame geometry only; no region is reconstructed from label centres. */
export function deriveCadElectricalFrameGrid(frame:Row,entities:Row[],blocks:Row[],sha:string){
  const fail=(reason:string)=>({status:"unresolved",reason,methodVersion:"source-frame-rectangle-and-ticks-v1",electricalConnectivityEstablished:false});
  const drawingId=`cad-drawing:${sha.slice(0,32)}`;
  if(!/^[a-f0-9]{64}$/u.test(sha)||[...entities,...blocks].some(row=>row.drawingId!==drawingId))throw Error("Mixed electrical frame geometry source");
  const matching=blocks.filter(row=>row.name==="EPLFRAME");if(matching.length!==1)return fail("frame_block_definition_not_unique");
  const block=matching[0]!,owner=text(block.handle);if(!owner||block.isXref===true||block.isXref==="true"||block.isLayout===true||block.isLayout==="true")return fail("frame_block_scope_unresolved");
  let base:unknown;try{base=JSON.parse(String(block.basePointJson));}catch{return fail("frame_block_base_point_missing");}
  const basePoint=point(base);if(!basePoint)return fail("frame_block_base_point_invalid");
  const placement=object(frame.sourcePlacement)?frame.sourcePlacement:{},px=number(placement.insertX),py=number(placement.insertY),sx=number(placement.scaleX),sy=number(placement.scaleY);
  // The current source profile has axis-aligned frames. Other rotations stay
  // unresolved until their coordinate/plane contract is independently verified.
  if(px===null||py===null||sx===null||sy===null||sx===0||sy===0||number(placement.rotation)!==0
    ||number(placement.rowCount)!==1||number(placement.columnCount)!==1)return fail("frame_transform_not_supported");
  const local=(p:Row|null):Point|null=>{if(!p)return null;const x=number(p.x),y=number(p.y);return x===null||y===null?null:{x:(x-px)/sx+basePoint.x,y:(y-py)/sy+basePoint.y};};
  const grid=object(frame.sourceGrid)?frame.sourceGrid:{},cols=Array.isArray(grid.columns)?grid.columns as Label[]:[],rows=Array.isArray(grid.rows)?grid.rows as Label[]:[];
  if(cols.length<2||rows.length<2||[cols,rows].some(labels=>labels.some(label=>!label.value||!label.attributeHandle||label.coordinateStatus!=="source_attribute_text_position"||!local(label.position))
    ||new Set(labels.map(label=>label.value)).size!==labels.length))return fail("frame_grid_labels_missing_or_ambiguous");
  const lines:Line[]=[],rectangles:Array<{id:string;handle:string;minX:number;minY:number;maxX:number;maxY:number;geometryJson:string}>=[],seen=new Set<string>();
  for(const row of entities){
    if(row.containerName!=="EPLFRAME"||row.containerType!=="block"||row.ownerHandle!==owner)return fail("frame_geometry_owner_not_established");
    const id=text(row.entityId),handle=text(row.handle);if(!id||!handle||seen.has(id))throw Error("Missing or duplicate electrical frame geometry identity");seen.add(id);
    let geometry:unknown;try{geometry=JSON.parse(String(row.geometryJson));}catch{continue;}
    if(!object(geometry))continue;
    if(row.entityType==="LINE"&&geometry.type==="LINE"){
      const a=point(geometry.start),b=point(geometry.end);if(a&&b)lines.push({id,handle,a,b,geometryJson:String(row.geometryJson)});
    }
    if(row.entityType!=="LWPOLYLINE"||geometry.type!=="LWPOLYLINE"||geometry.closed!==true||!Array.isArray(geometry.points)||geometry.points.length!==4)continue;
    const points=geometry.points;if(points.some(p=>!object(p)||typeof p.x!=="number"||!Number.isFinite(p.x)||typeof p.y!=="number"||!Number.isFinite(p.y)||p.bulge!==0))continue;
    if(points.some((p,index)=>{const next=points[(index+1)%4] as Row;return (p as Row).x!==next.x&&(p as Row).y!==next.y;}))continue;
    const xs=[...new Set(points.map(p=>(p as Row).x as number))].sort((a,b)=>a-b),ys=[...new Set(points.map(p=>(p as Row).y as number))].sort((a,b)=>a-b);
    if(xs.length!==2||ys.length!==2||new Set(points.map(p=>`${(p as Row).x},${(p as Row).y}`)).size!==4)continue;
    rectangles.push({id,handle,minX:xs[0]!,maxX:xs[1]!,minY:ys[0]!,maxY:ys[1]!,geometryJson:String(row.geometryJson)});
  }
  rectangles.sort((a,b)=>(b.maxX-b.minX)*(b.maxY-b.minY)-(a.maxX-a.minX)*(a.maxY-a.minY));const rect=rectangles[0];
  if(!rect||rectangles[1]&&(rectangles[1].maxX-rectangles[1].minX)*(rectangles[1].maxY-rectangles[1].minY)===(rect.maxX-rect.minX)*(rect.maxY-rect.minY))return fail("frame_outer_rectangle_not_unique");
  const eps=Math.max(1,rect.maxX-rect.minX,rect.maxY-rect.minY)*1e-10,close=(a:number,b:number)=>Math.abs(a-b)<=eps;
  const horizontal=lines.filter(l=>close(l.a.y,l.b.y)),vertical=lines.filter(l=>close(l.a.x,l.b.x));
  const full=horizontal.filter(l=>close(Math.min(l.a.x,l.b.x),rect.minX)&&close(Math.max(l.a.x,l.b.x),rect.maxX)&&l.a.y>rect.minY+eps&&l.a.y<rect.maxY-eps).sort((a,b)=>a.a.y-b.a.y);
  if(full.length!==2)return fail("frame_grid_top_bottom_not_unique");const bottom=full[0]!.a.y,top=full[1]!.a.y;
  const sides=vertical.filter(l=>l.a.x>rect.minX+eps&&l.a.x<rect.maxX-eps&&close(Math.min(l.a.y,l.b.y),bottom)&&close(Math.max(l.a.y,l.b.y),top)).sort((a,b)=>a.a.x-b.a.x);
  if(sides.length!==2)return fail("frame_diagram_side_borders_not_unique");const left=sides[0]!.a.x,right=sides[1]!.a.x;
  const vticks=vertical.filter(l=>l.a.x>rect.minX+eps&&l.a.x<rect.maxX-eps&&close(Math.min(l.a.y,l.b.y),top)&&close(Math.max(l.a.y,l.b.y),rect.maxY));
  if(vticks.length!==cols.length-1||new Set(vticks.map(l=>l.a.x)).size!==vticks.length)return fail("frame_column_ticks_incomplete_or_ambiguous");
  const leftTickGroups=new Map<number,Line[]>();
  for(const l of horizontal){if(l.a.y<=bottom+eps||l.a.y>=top-eps||!close(Math.min(l.a.x,l.b.x),rect.minX))continue;
    const x=Math.max(l.a.x,l.b.x);if(x<=rect.minX+eps||x>=(rect.minX+rect.maxX)/2)continue;leftTickGroups.set(x,[...(leftTickGroups.get(x)??[]),l]);}
  const validGroups=[...leftTickGroups.values()].filter(ticks=>ticks.length===rows.length-1&&new Set(ticks.map(l=>l.a.y)).size===ticks.length);
  if(validGroups.length!==1)return fail("frame_row_ticks_incomplete_or_ambiguous");const hticks=validGroups[0]!;
  if(vticks.some(l=>l.a.x<=left+eps||l.a.x>=right-eps))return fail("frame_column_ticks_outside_diagram");
  const xb=[left,...vticks.map(l=>l.a.x).sort((a,b)=>a-b),right],yb=[bottom,...hticks.map(l=>l.a.y).sort((a,b)=>a-b),top];
  const bind=(labels:Label[],boundaries:number[],axis:"x"|"y")=>{
    const used=new Set<number>(),out=[];
    for(const label of labels){const p=local(label.position)!;const index=boundaries.findIndex((v,i)=>i<boundaries.length-1&&p[axis]>v+eps&&p[axis]<boundaries[i+1]!-eps);
      if(index<0||used.has(index))return null;used.add(index);out.push({label:label.value,min:boundaries[index]!,max:boundaries[index+1]!,sourceAttributeHandle:label.attributeHandle,sourceEntityId:label.sourceEntityId});}
    return used.size===boundaries.length-1?out:null;
  };
  const columns=bind(cols,xb,"x"),rowBands=bind(rows,yb,"y");if(!columns||!rowBands)return fail("frame_grid_label_to_boundary_binding_ambiguous");
  return {status:"source_geometry_established",methodVersion:"source-frame-rectangle-and-ticks-v1",sourceSha256:sha,
    coordinateSystem:"EPLFRAME_block_coordinates",unit:"source_drawing_units",tolerance:eps,columns,rows:rowBands,
    bounds:{minX:left,maxX:right,minY:bottom,maxY:top},paperBounds:{minX:rect.minX,maxX:rect.maxX,minY:rect.minY,maxY:rect.maxY},
    transform:{insertX:px,insertY:py,scaleX:sx,scaleY:sy,rotation:0,baseX:basePoint.x,baseY:basePoint.y},
    sourceEvidence:{blockHandle:owner,frameInsertHandle:frame.sourceHandle,outerRectangle:rect,
      gridBorders:full,diagramSideBorders:sides,columnTicks:vticks,rowTicks:hticks},electricalConnectivityEstablished:false};
}

export function attachCadElectricalFrameGeometry<T extends {sourceSha256:string;sourceTitleBlocks:Row[];sourceRowsRead:number;sourceTables:string[];snapshotId:string;sourceSnapshots:Row}>(
  review:T,entities:{rows:Row[];snapshotId:string;sourceSha256:string},blocks:{rows:Row[];snapshotId:string;sourceSha256:string}){
  if(entities.sourceSha256!==review.sourceSha256||blocks.sourceSha256!==review.sourceSha256)throw Error("Mixed electrical grid source snapshots");
  return {...review,sourceTitleBlocks:review.sourceTitleBlocks.map(frame=>({...frame,sourceGridGeometry:deriveCadElectricalFrameGrid(frame,entities.rows,blocks.rows,review.sourceSha256)})),
    sourceRowsRead:review.sourceRowsRead+entities.rows.length+blocks.rows.length,sourceTables:[...review.sourceTables,"entities","blocks"],
    sourceSnapshots:{...review.sourceSnapshots,frameEntities:entities.snapshotId,blocks:blocks.snapshotId},
    snapshotId:"cad-electrical-grid:"+digest([review.snapshotId,entities.snapshotId,blocks.snapshotId,"source-frame-rectangle-and-ticks-v1"])};
}
