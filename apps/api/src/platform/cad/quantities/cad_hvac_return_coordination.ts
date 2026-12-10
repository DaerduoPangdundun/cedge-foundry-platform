import {z} from "zod";
import {readCadHvacPlanCallouts,enclosed,type PlanXY as XY} from "./cad_hvac_plan_callouts.js";
import type {CadHvacTakeoff,HvacSelections} from "./cad_hvac_takeoff.js";

const handle=z.string().regex(/^[a-f0-9]{1,24}$/iu);
const floorLabel=z.string().regex(/^\d{1,3}(?:\/\d{1,3})?F$/u);
const handles=z.array(handle).min(1).max(12);
const size=z.tuple([z.number().int().positive().max(30000),z.number().int().positive().max(30000)]);
const detail=z.strictObject({sourceFrame:handle,sourceCaption:floorLabel,sourceNote:handle,textHandles:handles,capacityHandles:handles,opening:size,hatch:size});
const position=z.strictObject({frame:handle,caption:floorLabel,floors:z.array(z.number().int().positive()).max(2),
  unit:handle,kw:z.number().positive().nullable(),capacityLabel:handle.nullable(),placement:handle,cloud:handle,leader:handle,note:handle,noteText:z.string().min(1).max(256),
  reference:z.strictObject({caption:floorLabel,handles}).optional(),detail:detail.optional()});
export const cadHvacReturnCoordinationSchema=z.strictObject({kind:z.literal("cad-hvac-return-coordination.v1"),rows:z.array(position).min(1).max(512)});
type Row=Record<string,string>;
type Position=z.infer<typeof position>;
type Equipment={equipment:string;capacityKw:number|null;capacityLabel:string|null;frame?:string|null};
type Word={handle:string;text:string;p:XY};
const pair=(v:unknown):v is [number,number]=>Array.isArray(v)&&v.length>=2&&Number.isFinite(v[0])&&Number.isFinite(v[1]);
const unique=<T>(rows:T[])=>rows.length===1?rows[0]:undefined;
const geometry=(row:Row)=>JSON.parse(row.geometryJson??"null");
function textRuns(words:Word[],shelf:XY,length:number){
  const nearby=words.filter(w=>w.p[0]>=shelf[0]-.15*length&&w.p[0]<shelf[0]+1.62*length&&
    w.p[1]>shelf[1]-.36*length&&w.p[1]<shelf[1]+.42*length).sort((a,b)=>a.p[1]-b.p[1]||a.p[0]-b.p[0]);
  const lines:Word[][]=[];
  for(const w of nearby){
    const last=lines.at(-1);
    if(last&&Math.abs(last[0]!.p[1]-w.p[1])<=length*.0002)last.push(w);
    else lines.push([w]);
  }
  return lines.map(line=>line.sort((a,b)=>a.p[0]-b.p[0]));
}

function matchedRun(lines:Word[][],pattern:RegExp,length:number){
  const found:{match:RegExpMatchArray;handles:string[]}[]=[];
  for(const line of lines)for(let start=0;start<line.length;start++){
    let text="";
    for(let end=start;end<line.length&&end<start+8;end++){
      const w=line[end]!,prior=line[end-1];
      if(end>start&&prior&&w.p[0]-prior.p[0]>(prior.text.length+1)*length*.067)break;
      text+=w.text;
      const match=text.match(pattern);
      if(match)found.push({match,handles:line.slice(start,end+1).map(w=>w.handle)});
    }
  }
  return unique(found);
}

function readDetail(row:Position,words:Word[],shelf:XY,length:number){
  const lines=textRuns(words,shelf,length),below=lines.filter(l=>l[0]!.p[1]<shelf[1]),above=lines.filter(l=>l[0]!.p[1]>shelf[1]);
  const cross=matchedRun(below,/^同(\d{1,3}(?:[、/]\d{1,3})?F)$/iu,length);
  const dims=matchedRun(below,/^下回风口需(\d{2,5})[*×](\d{2,5})\+(\d{2,5})[*×](\d{2,5})\(检修\)$/iu,length);
  if(cross&&!dims)row.reference={caption:cross.match[1]!.toUpperCase().replace("、","/"),handles:cross.handles};
  const capacity=matchedRun(above,/^(\d+(?:\.\d+)?)KW内机$/iu,length);
  if(dims&&!cross&&capacity&&Number(capacity.match[1])===row.kw){
    const [w,h,x,y]=dims.match.slice(1).map(Number) as [number,number,number,number];
    if([w,h,x,y].every(n=>n>0&&n<=30000))row.detail={sourceFrame:row.frame,sourceCaption:row.caption,sourceNote:row.note,
      textHandles:dims.handles,capacityHandles:capacity.handles,opening:[w,h],hatch:[x,y]};
  }
}

export function projectCadHvacReturnCoordination(t:CadHvacTakeoff,s:HvacSelections,scale:number,
  callouts=readCadHvacPlanCallouts(t,s,scale),equipmentRows:Equipment[]|undefined=t.terminalContacts?.rows){
  if(!callouts||!s.pipeFrames||!equipmentRows)return;
  const {frames,marks}=callouts;
  const words:Word[]=s.pipeFrames.rows.filter(r=>r.entityType==="TEXT").flatMap(r=>{
    const g=geometry(r);
    return r.handle&&g?.type==="TEXT"&&pair(g.insert)&&typeof g.text==="string"?[{handle:r.handle,text:g.text.normalize("NFKC").replace(/\s+/gu,""),p:g.insert as XY}]:[];
  });
  const inserts=new Map(s.inserts.rows.map(r=>[r.handle,r]));
  const equipment=equipmentRows.flatMap(u=>{
    const i=inserts.get(u.equipment);
    return i&&i.insertX&&i.insertY?[{u,p:[Number(i.insertX),Number(i.insertY)] as XY}]:[];
  });
  const rows:Position[]=[];
  for(const m of marks.filter(p=>p.kind==="return_air")){
    const available=equipment.filter(e=>(!e.u.frame||e.u.frame===m.frame.frame)&&m.withinFrame(e.p));
    const hits=available.map(e=>({e,hit:enclosed(e.p,m.ring,.021)}));
    const unit=unique(hits.filter(v=>v.hit===true))?.e.u;
    if(!unit||hits.some(v=>v.hit===undefined))continue;
    const row:Position={frame:m.frame.frame,caption:m.frame.caption,floors:m.frame.floors,unit:unit.equipment,kw:unit.capacityKw,
      capacityLabel:unit.capacityLabel,placement:m.root.handle!,cloud:m.cloud,leader:m.leader,note:m.note,noteText:m.text};
    if(Math.abs(m.shelfEnd[1]-m.shelf[1])<.02&&m.shelfEnd[0]>m.shelf[0])readDetail(row,words.filter(w=>m.withinFrame(w.p)),m.shelf,m.shelfEnd[0]-m.shelf[0]);
    rows.push(row);
  }
  // Several instructions on one unit cannot safely establish separate openings.
  const distinct=rows.filter(r=>rows.filter(q=>q.unit===r.unit||q.placement===r.placement&&q.cloud===r.cloud).length===1);
  const direct=distinct.filter(r=>r.detail&&!r.reference);
  for(const r of distinct){
    if(!r.reference)continue;
    const sheet=unique(frames.filter(f=>f.view.caption===r.reference!.caption));
    const source=sheet&&r.kw!==null?unique(direct.filter(p=>p.frame===sheet.view.frame&&p.kw===r.kw)):undefined;
    if(source?.detail)r.detail=source.detail;
  }
  if(distinct.length&&distinct.length<=512)return cadHvacReturnCoordinationSchema.parse({kind:"cad-hvac-return-coordination.v1",
    rows:distinct.sort((a,b)=>(a.floors[0]??Infinity)-(b.floors[0]??Infinity)||a.unit.localeCompare(b.unit))});
}
