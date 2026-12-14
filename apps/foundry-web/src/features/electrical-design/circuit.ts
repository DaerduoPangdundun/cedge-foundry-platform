import {checkStudy,type RoundStudy} from "./roundStudy";
export type Point = [number, number, number];
export type Hit = [string, number, Point];
export const modes = ["direct", "XYZ", "XZY", "YXZ", "YZX", "ZXY", "ZYX"] as const;
export type Branch = {
  phase: "A"|"B"|"C"; from: string; to: string; start: Point; end: Point;
  mode: string; hits?: Hit[][]; edges?: [Point, Point][];
};
export type Design = {format:"foundry.electrical.v1"; source:string; sha256?:string; study?:RoundStudy; branches:Branch[]};
export function candidates(b:Branch) {
  return modes.map((mode,i)=>{
    const points=[b.start];
    if(mode==="direct") points.push(b.end);
    else for(const axis of mode){
      const j="XYZ".indexOf(axis), p=points[points.length-1];
      if(p[j]!==b.end[j]){
        const next:Point=[...p]; next[j]=b.end[j]; points.push(next);
      }
    }
    const length=points.slice(1).reduce((sum,p,k)=>sum+Math.hypot(...p.map((v,j)=>v-points[k][j])),0);
    return {mode,points,length,hits:b.hits?.[i]};
  });
}
export function parsePoint(s:string):Point{
  const parts=s.trim().split(/[,，\s]+/);
  if(parts.length!==3||parts.some(x=>!x||!Number.isFinite(Number(x))||Math.abs(Number(x))>1e7))throw Error("XYZ");
  return parts.map(Number) as Point;
}
function point(x:unknown){
  return Array.isArray(x)&&x.length===3&&x.every(v=>Number.isFinite(v)&&Math.abs(v)<=1e7);
}
function label(x:unknown){return typeof x==="string"&&x.trim().length>0&&x.length<=256}
export function validate(d:Design){
  if(d.format!=="foundry.electrical.v1"||!label(d.source)||(d.sha256!==undefined&&!/^[a-f0-9]{64}$/.test(d.sha256))||
    !Array.isArray(d.branches)||!d.branches.length||d.branches.length>100)throw Error("Design");
  for(const b of d.branches){
    if(!["A","B","C"].includes(b.phase)||!label(b.from)||!label(b.to)||b.from.trim()===b.to.trim()||
      !point(b.start)||!point(b.end)||b.start.join()===b.end.join()||!modes.some(m=>m===b.mode))throw Error("Branch");
    if(b.hits!==undefined&&(!Array.isArray(b.hits)||b.hits.length!==7||b.hits.some(h=>!Array.isArray(h)||h.length>200||
      h.some(row=>!Array.isArray(row)||!label(row[0])||!Number.isSafeInteger(row[1])||!point(row[2])))))throw Error("Hits");
    if(b.edges!==undefined&&(!Array.isArray(b.edges)||b.edges.length>1000||b.edges.some(e=>!Array.isArray(e)||e.length!==2||!e.every(point))))throw Error("Edges");
  }
  if(d.study!==undefined)checkStudy(d.study,d.branches,d.sha256);
  return d;
}
export function example():Design{
  return {format:"foundry.electrical.v1",source:"DEMO",branches:(["A","B","C"] as const).map((phase,i)=>({
    phase,from:"Q1:"+phase,to:"X1:"+phase,start:[i*110,0,0],end:[i*110+35,300,120],mode:"YZX"
  }))};
}
