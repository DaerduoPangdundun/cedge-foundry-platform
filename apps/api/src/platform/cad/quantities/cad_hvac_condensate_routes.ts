import {z} from "zod";
import {readDuctLine,uniqueDuctSourceRows} from "./cad_hvac_duct_surface.js";
import type {cadHvacPipeFramesSchema} from "./cad_hvac_pipe_frames.js";
import type {HvacSourceSelection} from "./cad_hvac_takeoff.js";
import {finitePipePoint,pipeDistance,pipePortIndex,visiblePipeMeasure,type PipePoint,type PipePort} from "./cad_hvac_pipe_geometry.js";
import {quantityAdd,quantityDecimal,quantityFormat} from "./quantity_decimal.js";

const handle=z.string().regex(/^[a-f0-9]{1,24}$/iu),meters=z.string().regex(/^\d+(?:\.\d{1,9})?$/u).max(30);
export const cadHvacCondensateRoutesSchema=z.strictObject({
  kind:z.literal("cad-hvac-condensate-routes.v1"),
  geometrySnapshotId:z.string().min(1).max(512),ledgerSnapshotId:z.string().min(1).max(512),
  sourceMeters:meters,routeMeters:meters,excludedArcMeters:meters,
  segments:z.array(z.strictObject({handle,frame:handle.nullable(),meters,role:z.enum(["straight","connected_arc",
    "center_rim_symbol","center_only_arc","unverified_arc"]),centerPipe:handle.optional(),rimPipe:handle.optional(),endPipes:z.tuple([handle,handle]).optional()})).min(1).max(3000),
});
type Segment=z.infer<typeof cadHvacCondensateRoutesSchema>["segments"][number];
const zero=()=>quantityDecimal("0");

/** Count drawn routes from the visible ledger. Keep symbol strokes and arcs without a proved route out of material lengths. */
export function projectCadHvacCondensateRoutes(input:{
  sha:string;scale:number;layer:string;total:string;frames:z.infer<typeof cadHvacPipeFramesSchema>;
  geometry:HvacSourceSelection;ledger:HvacSourceSelection;
}){
  const {geometry,ledger,scale,frames}=input;
  if(!(scale>0)||!Number.isFinite(scale)||geometry.rows.length>3000||ledger.rows.length>3000)return;
  const tolerance=0.00002/scale;
  const byEntity=uniqueDuctSourceRows(ledger.rows,r=>r.entityId);
  const assigned=new Map(frames.views.flatMap(v=>v.condensate.handles.map(h=>[h,v.frameHandle] as const)));
  const expected=new Set([...assigned.keys(),...frames.unassigned.condensate.handles]);
  if(!expected.size)return;
  const ports:PipePort[]=[],segments:Segment[]=[];
  const arcs:Array<{segment:Segment;center:PipePoint;radius:number;sweep:number;ends:PipePoint[];value:string}>=[];
  let total=zero(),route=zero(),excluded=zero();
  for(const row of geometry.rows.filter(r=>r.layer===input.layer)){
    const value=visiblePipeMeasure(row,byEntity,input.sha);
    if(!value)continue;
    const h=row.handle!;
    if(!expected.delete(h))return;
    const measure=quantityDecimal(value);
    total=quantityAdd(total,measure);
    const segment:Segment={handle:h,frame:assigned.get(h)??null,meters:quantityFormat(measure,9),role:"unverified_arc"};
    segments.push(segment);
    if(row.entityType==="LINE"){
      const line=readDuctLine(row);
      if(!line||Math.abs(pipeDistance(...line)*scale-Number(value))>0.00002)return;
      ports.push(...line.map(point=>({point,handle:h})));
      segment.role="straight";route=quantityAdd(route,measure);
      continue;
    }
    const a=JSON.parse(row.geometryJson??"null");
    if(row.entityType!=="ARC"||a?.type!=="ARC"||!finitePipePoint(a.center)||a.extrusion!==undefined||
      !Number.isFinite(a.radius)||a.radius<=0||!Number.isFinite(a.startAngle)||!Number.isFinite(a.endAngle))return;
    const sweep=((a.endAngle-a.startAngle)%360+360)%360;
    if(!sweep||Math.abs(a.radius*sweep*Math.PI/180*scale-Number(value))>0.00002)return;
    const ends=[a.startAngle,a.endAngle].map(angle=>[a.center[0]+a.radius*Math.cos(angle*Math.PI/180),
      a.center[1]+a.radius*Math.sin(angle*Math.PI/180),a.center[2]] as PipePoint);
    arcs.push({segment,center:a.center,radius:a.radius,sweep,ends,value});
  }
  if(expected.size||quantityFormat(total,9)!==input.total)return;
  const nearby=pipePortIndex(ports);
  const at=(p:PipePoint)=>nearby(p,tolerance).filter(e=>pipeDistance(e.point,p)<=tolerance);
  for(const arc of arcs){
    const [a,b]=arc.ends.map(p=>at(p));
    if(a?.length===1&&b?.length===1&&a[0]!.handle!==b[0]!.handle){
      arc.segment.role="connected_arc";arc.segment.endPipes=[a[0]!.handle,b[0]!.handle];route=quantityAdd(route,quantityDecimal(arc.value));continue;
    }
    if(!a?.length&&!b?.length&&Math.abs(arc.sweep-270)<0.00001){
      const centers=at(arc.center),rim=nearby(arc.center,arc.radius+tolerance).filter(p=>
        Math.abs(p.point[2]-arc.center[2])<=tolerance&&Math.abs(pipeDistance(p.point,arc.center)-arc.radius)<=tolerance);
      if(centers.length===1){
        arc.segment.centerPipe=centers[0]!.handle;
        if(rim.length===1&&rim[0]!.handle!==arc.segment.centerPipe){
          arc.segment.role="center_rim_symbol";arc.segment.rimPipe=rim[0]!.handle;
        }else arc.segment.role="center_only_arc";
      }
    }
    excluded=quantityAdd(excluded,quantityDecimal(arc.value));
  }
  return cadHvacCondensateRoutesSchema.parse({kind:"cad-hvac-condensate-routes.v1",geometrySnapshotId:geometry.snapshotId,
    ledgerSnapshotId:ledger.snapshotId,sourceMeters:quantityFormat(total,9),routeMeters:quantityFormat(route,9),
    excludedArcMeters:quantityFormat(excluded,9),segments});
}
