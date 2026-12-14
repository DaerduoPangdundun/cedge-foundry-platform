import type {Branch,Point} from './circuit';
import type {StepPart} from '../cad-platform/workspace/cadProjectTools';

type Surface={vertices:Point[];triangles:Point[]};
type Sample={body:number;before:Surface;after:Surface;interface:Surface;
  originalMm:number;trialMm:number;leadMm:number;bendMm:number;angleDeg:number;overlapMm3:number};
type Instance={body:number;dx:number;nearestBody:number;gapMm:number};
export type RoundStudy={format:'round-bar.v1';stepSha256:string;outputSha256:string;solids:number;diameterMm:number;
  minPhaseMm:number;templates:Sample[];instances:Instance[]};
export const phaseNames=['A','B','C'] as const;
export const phaseColors={A:[.08,.41,.74],B:[.02,.56,.43],C:[.89,.39,.08]} as const;
export type Comparison='after'|'before'|'overlay'|'interface';
const positive=(n:number)=>Number.isFinite(n)&&n>0&&n<=1e7;
const nonnegative=(n:number)=>n===0||positive(n);
const digest=(s:string)=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
function validSurface(m:Surface){
  return Array.isArray(m?.vertices)&&m.vertices.length>2&&m.vertices.length<=60000&&
    m.vertices.every(p=>Array.isArray(p)&&p.length===3&&p.every(v=>Number.isFinite(v)&&Math.abs(v)<=1e7))&&
    Array.isArray(m.triangles)&&m.triangles.length>0&&m.triangles.length<=100000&&
    m.triangles.every(t=>Array.isArray(t)&&t.length===3&&new Set(t).size===3&&t.every(v=>Number.isInteger(v)&&v>=0&&v<m.vertices.length));
}
// A study is a frozen result attached to the imported terminal list. It is never recomputed by the line router.
export function checkStudy(s:RoundStudy,branches:Branch[],source?:string){
  if(!source||!digest(source)||s?.format!=='round-bar.v1'||!digest(s.stepSha256)||!digest(s.outputSha256)||
    !Number.isInteger(s.solids)||s.solids<3||s.solids>1200||!positive(s.diameterMm)||!nonnegative(s.minPhaseMm)||
    !Array.isArray(s.templates)||s.templates.length!==3||!Array.isArray(s.instances)||s.instances.length!==branches.length)
    throw Error('Invalid round bar study');
  const body=(v:number)=>Number.isInteger(v)&&v>=1&&v<=s.solids;
  for(const t of s.templates){
    if(!body(t.body)||![t.originalMm,t.trialMm,t.angleDeg,t.bendMm].every(positive)||!nonnegative(t.leadMm)||
      !nonnegative(t.overlapMm3)||![t.before,t.after,t.interface].every(validSurface))throw Error('Invalid template');
  }
  if(new Set(s.templates.map(t=>t.body)).size!==3)throw Error('Repeated template');
  const ids=new Set<number>();
  let cost=0;
  s.instances.forEach((row,i)=>{
    const t=s.templates[phaseNames.indexOf(branches[i].phase)];
    if(!body(row.body)||ids.has(row.body)||!body(row.nearestBody)||!nonnegative(row.gapMm)||
      !Number.isFinite(row.dx)||Math.abs(row.dx)>1e7||(row.dx===0)!==(row.body===t.body))throw Error('Invalid instance');
    ids.add(row.body);
    for(const m of [t.before,t.after,t.interface])cost+=m.vertices.length+m.triangles.length;
  });
  if(cost>1200000||s.templates.some(t=>!s.instances.some(r=>r.body===t.body&&r.dx===0)))throw Error('Invalid assembly');
}
export function studyTotals(s:RoundStudy,branches:Branch[]){
  let before=0,after=0;
  for(const b of branches){
    const t=s.templates[phaseNames.indexOf(b.phase)];
    before+=t.originalMm;after+=t.trialMm;
  }
  return {before,after,delta:before-after,gap:Math.min(...s.instances.map(x=>x.gapMm))};
}
export function studyParts(s:RoundStudy,branches:Branch[],mode:Comparison,only?:number):StepPart[]{
  const parts:StepPart[]=[];
  s.instances.forEach(({body,dx},i)=>{
    if(only!==undefined&&i!==only)return;
    const phase=branches[i].phase,t=s.templates[phaseNames.indexOf(phase)];
    function add(m:Surface,layer:string,color:Point,opacity:number){
      const id='body-'+body+'-'+layer;
      parts.push({name:id,color,opacity,mesh:{id,triangles:m.triangles,
        vertices:m.vertices.map(([x,y,z])=>[(x+dx)/1000,y/1000,z/1000])},edges3d:[],markings:[]});
    }
    if(mode==='interface'){
      if(dx===0){add(t.after,'end',[.47,.56,.65],.17);add(t.interface,'overlap',[.98,.05,.09],1);}
      return;
    }
    if(mode==='before')add(t.before,'original',[...phaseColors[phase]],1);
    else{
      if(mode==='overlay')add(t.before,'original',[.38,.45,.53],.24);
      add(t.after,'trial',[...phaseColors[phase]],1);
    }
  });
  return parts;
}
