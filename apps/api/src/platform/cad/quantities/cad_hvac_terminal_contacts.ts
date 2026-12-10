import {z} from "zod";
import {readDuctHandle,readDuctLine,uniqueDuctSourceRows} from "./cad_hvac_duct_surface.js";
import {readCadHvacPlanFrame,type cadHvacPipeFramesSchema} from "./cad_hvac_pipe_frames.js";
import {pipeDistance} from "./cad_hvac_pipe_geometry.js";
import type {HvacSourceSelection} from "./cad_hvac_takeoff.js";
import {cadHvacBlockPlacementReader,readCadHvacBlockFaces as cadHvacTerminalCasings} from "./cad_hvac_block_faces.js";
export {cadHvacTerminalCasings};
import type {CadHvacTerminalPose} from "./cad_hvac_terminal_route_alignment.js";

const handle=z.string().regex(/^[0-9a-f]{1,24}$/iu),sourceId=z.string().min(1).max(512);
const contact=z.strictObject({route:handle,end:z.union([z.literal(0),z.literal(1)]),face:handle,
  penetration:z.strictObject({stationMeters:z.number().finite().positive(),insideMeters:z.number().finite().positive()}).optional(),
  casingElevationMeters:z.number().finite(),routeElevationMeters:z.number().finite()});
const item=z.strictObject({equipment:handle,capacityLabel:handle.nullable(),capacityKw:z.number().positive().nullable(),
  nearContact:z.strictObject({route:handle,end:z.union([z.literal(0),z.literal(1)]),face:handle,gapMeters:z.number().finite().positive()}).optional(),
  frame:handle.nullable(),contact:contact.nullable(),status:z.enum(["plan_contact","no_face_contact","ambiguous_contact","casing_unverified","frame_unresolved"])});
export const cadHvacTerminalContactsSchema=z.strictObject({kind:z.literal("cad-hvac-terminal-plan-contacts.v1"),
  commonDefinition:z.strictObject({name:sourceId,handle}).optional(),
  rows:z.array(item).min(1).max(1500),geometrySnapshotId:sourceId,blockSnapshotId:sourceId,memberLedgerSnapshotId:sourceId,
  layerSnapshotId:sourceId,insertSnapshotId:sourceId,placementLedgerSnapshotId:sourceId,capacitySnapshotId:sourceId});
type Source=HvacSourceSelection;
type Row=Source["rows"][number];
const near=(a:number,b:number,t:number)=>Math.abs(a-b)<=t;

export function projectCadHvacTerminalContacts(input:{
  sha:string;scale:number;nearGapMeters?:number;poses?:Map<string,CadHvacTerminalPose>;placements:{insert:Row;count:Row}[];capacities:Map<string,{label:Row;kw:number}>;
  blocks:Source;geometry:Source;members:Source;layers:Source;frames:Source;routes:Source;insertId:string;countId:string;textId:string;
  plan:z.infer<typeof cadHvacPipeFramesSchema>;network:{segments:{handle:string;meters:string;frame:string|null}[]};
}){
  const {sha,scale,placements}=input;
  if(!(scale>0)||!Number.isFinite(scale)||!placements.length||placements.length>1500||input.routes.rows.length>3000)return;
  const casings=cadHvacTerminalCasings(input.blocks,input.geometry);
  if(!casings.size)return;
  const tol=0.00002/scale,openLayers=new Set(input.layers.rows.filter(r=>r.isOff==="false"&&r.isFrozen==="false").map(r=>r.name));
  const frameRows=uniqueDuctSourceRows(input.frames.rows,r=>r.handle);
  const frames=input.plan.views.flatMap(v=>{
    const row=frameRows.get(v.frameHandle),box=row&&readCadHvacPlanFrame(row,tol);
    return box?[{handle:v.frameHandle,...box}]:[];
  });
  if(frames.length!==input.plan.views.length)return;
  const routeRows=uniqueDuctSourceRows(input.routes.rows,r=>r.handle);
  const routes=input.network.segments.flatMap(s=>{
    const r=routeRows.get(s.handle),line=r&&readDuctLine(r);
    return s.frame&&r&&openLayers.has(r.layer)&&line&&near(line[0][2],line[1][2],tol)&&near(pipeDistance(...line)*scale,Number(s.meters),0.00002)?
      [{handle:s.handle,frame:s.frame,line}]:[];
  });
  const readPlacement=cadHvacBlockPlacementReader(input);
  const rows:z.infer<typeof item>[]=[],used=new Map<string,number[]>(),definitions=new Map<string,string>();
  for(const {insert,count} of placements){
    if(!readDuctHandle(insert.handle)||!insert.entityId)return;
    const label=input.capacities.get(insert.handle!);
    const row:z.infer<typeof item>={equipment:insert.handle!,capacityLabel:label?.label.handle??null,capacityKw:label?.kw??null,
      frame:null,contact:null,status:"casing_unverified"};
    rows.push(row);
    const casing=casings.get(insert.blockName!),placement=readPlacement(insert,count,casing);
    if(!casing||!placement)continue;
    const {world,local,sx,sy}=placement;
    definitions.set(casing.handle,insert.blockName!);
    const bounds=casing.sides.flatMap(e=>e.points.map(p=>world(p).slice(0,2)));
    if(label)bounds.push([Number(label.label.insertX),Number(label.label.insertY)]);
    const possible=frames.filter(f=>bounds.every(([px,py])=>px!>f.minX+tol&&px!<f.maxX-tol&&py!>f.minY+tol&&py!<f.maxY-tol));
    if(possible.length!==1){row.status="frame_unresolved";continue;}
    row.frame=possible[0]!.handle;
    if(!placement.visible(casing.sides))continue;
    const layout=frameRows.get(row.frame);
    if(input.poses&&layout?.ownerHandle&&count.containerType==="layout"&&layout.containerType==="layout"&&
      count.containerName===layout.containerName&&insert.containerName===layout.containerName&&(!insert.ownerHandle||insert.ownerHandle===layout.ownerHandle)){
      const [left,right,bottom,top]=casing.sides,z=left.points[0][2];
      input.poses.set(row.equipment,{frame:row.frame,owner:layout.ownerHandle,definition:casing.handle,origin:world([left.at,bottom.at,z]),xCorner:world([right.at,bottom.at,z]),yCorner:world([left.at,top.at,z])});
    }
    const hits:z.infer<typeof contact>[]=[];
    const nearby:NonNullable<z.infer<typeof item>["nearContact"]>[]=[];
    for(const route of routes){
      if(route.frame!==row.frame)continue;
      const ends=route.line.map(local);
      for(const end of [0,1] as const)for(const [index,e] of casing.sides.entries()){
        const k=e.axis,j=1-k,a=ends[end]!,b=ends[1-end]!;
        const normal=tol/Math.abs(k===0?sx:sy),along=tol/Math.abs(k===0?sy:sx);
        const outward=index%2===0?-1:1;
        if(!near(a[j]!,b[j]!,along)||outward*(b[k]-e.at)<=normal||a[j]!<=e.lo+along||a[j]!>=e.hi-along)continue;
        let penetration:z.infer<typeof contact>["penetration"];
        if(!near(a[k],e.at,normal)){
          const gap=outward*(a[k]-e.at)*Math.abs(k===0?sx:sy)*scale;
          if(input.nearGapMeters&&gap>0&&gap<=input.nearGapMeters){
            nearby.push({route:route.handle,end,face:e.row.handle!,gapMeters:Number(gap.toFixed(9))});
            continue;
          }
          const opposite=casing.sides[index^1]!;
          if(outward*(a[k]-e.at)>=-normal||outward*(a[k]-opposite.at)<=normal)continue;
          const fraction=(e.at-a[k])/(b[k]-a[k]),position=a[j]!+fraction*(b[j]!-a[j]!);
          if(position<=e.lo+along||position>=e.hi-along)continue;
          const length=pipeDistance(...route.line)*scale,inside=length*fraction;
          penetration={stationMeters:Number((end===0?inside:length-inside).toFixed(9)),insideMeters:Number(inside.toFixed(9))};
        }
        hits.push({route:route.handle,end,face:e.row.handle!,casingElevationMeters:world(e.points[0])[2]*scale,
          routeElevationMeters:route.line[end][2]*scale,...(penetration?{penetration}:{})});
      }
    }
    row.status=hits.length>1?"ambiguous_contact":hits.length?"plan_contact":"no_face_contact";
    if(!hits.length&&nearby.length===1)row.nearContact=nearby[0]!;
    if(hits.length===1){
      row.contact=hits[0]!;
      const key=row.contact.route+"/"+row.contact.end,list=used.get(key)??[];
      list.push(rows.length-1);used.set(key,list);
    }
  }
  for(const indexes of used.values())if(indexes.length>1)for(const i of indexes){rows[i]!.status="ambiguous_contact";rows[i]!.contact=null;}
  const nearCounts=new Map<string,number>();
  for(const r of rows)if(r.nearContact){
    const key=r.nearContact.route+"/"+r.nearContact.end;
    nearCounts.set(key,(nearCounts.get(key)??0)+1);
  }
  for(const r of rows)if(r.nearContact){
    const key=r.nearContact.route+"/"+r.nearContact.end;
    if(used.has(key)||nearCounts.get(key)!>1)delete r.nearContact;
  }
  if(!rows.some(r=>r.contact))return;
  const shared=definitions.size===1&&rows.every(r=>r.frame!==null)?[...definitions][0]:undefined;
  return cadHvacTerminalContactsSchema.parse({kind:"cad-hvac-terminal-plan-contacts.v1",rows,blockSnapshotId:input.blocks.snapshotId,
    ...(shared?{commonDefinition:{handle:shared[0],name:shared[1]}}:{}),
    geometrySnapshotId:input.geometry.snapshotId,memberLedgerSnapshotId:input.members.snapshotId,layerSnapshotId:input.layers.snapshotId,
    insertSnapshotId:input.insertId,placementLedgerSnapshotId:input.countId,capacitySnapshotId:input.textId});
}
