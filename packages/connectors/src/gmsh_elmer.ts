import {createHash} from "node:crypto";
import type {DataConnectionConnectorRequest} from "#shared/data-connection";

export type Pad = {axis:number; point:number[]; box:number[]; areaMm2:number};
export type Conductor = {
  key:string; body:number; phase:"A"|"B"|"C"; original:boolean; sha256:string; start:Pad; end:Pad;
};
export type Study = {
  format:"foundry.fem.dc.v1"; projectId:string; sourceSha256:string; stepSha256:string; meshMm:number; cases:Conductor[];
};
export const hash = (data:Uint8Array|string) => createHash("sha256").update(data).digest("hex");
export function check(value:unknown, message:string): asserts value {
  if (!value) throw Error(message);
}
export function isDigest(value:unknown): value is string {
  return typeof value==="string" && /^[a-f0-9]{64}$/.test(value);
}
export function studyPin(r: DataConnectionConnectorRequest) {
  const id = r.config?.studySha256;
  check(isDigest(id) && Object.keys(r.config!).length === 1 && r.sourceId && r.projectId, "Missing project or study pin");
  return id;
}
function vector(v:number[], n:number) {
  return Array.isArray(v) && v.length===n && v.every(x => Number.isFinite(x) && Math.abs(x) <= 1e7);
}
function pad(p:Pad) {
  return p && [0,1,2].includes(p.axis) && vector(p.point,3) && vector(p.box,6) &&
    Number.isFinite(p.areaMm2) && p.areaMm2 > 0 && p.areaMm2 < 1e6 &&
    p.point.every((v,i)=>v>=p.box[i]-1e-4 && v<=p.box[i+3]+1e-4 && p.box[i+3]-p.box[i]>=0) &&
    p.box[p.axis+3]-p.box[p.axis]<1e-4;
}
export function parseStudy(data:Buffer, request:DataConnectionConnectorRequest): Study {
  check(hash(data) === studyPin(request), "Changed FEM study");
  const s:Study=JSON.parse(data.toString("utf8"));
  check(s.format==="foundry.fem.dc.v1" && s.projectId===request.projectId &&
    isDigest(s.sourceSha256) && isDigest(s.stepSha256) && [1.4,2,3].includes(s.meshMm) &&
    Array.isArray(s.cases) && s.cases.length>0 && s.cases.length<=128,"Invalid FEM study or project");
  const keys=new Set<string>(), solids=new Set<string>(), bodies=new Map<number,Conductor[]>();
  for(const c of s.cases) {
    check(typeof c.key==="string" && /^[A-Za-z0-9_-]{1,64}$/.test(c.key) && !keys.has(c.key) &&
      Number.isSafeInteger(c.body) && c.body>0 && ["A","B","C"].includes(c.phase) && typeof c.original==="boolean" &&
      isDigest(c.sha256) && !solids.has(c.sha256) && pad(c.start) && pad(c.end) &&
      c.start.point.some((x,i)=>Math.abs(x-c.end.point[i])>1e-3),"Invalid FEM conductor");
    keys.add(c.key); solids.add(c.sha256);
    bodies.set(c.body,[...bodies.get(c.body)??[],c]);
  }
  for(const group of bodies.values()) {
    const trials=group.filter(c=>!c.original);
    check(group.length===trials.length+1 && trials.length>=1 && trials.length<=6 &&
      group.every(c=>c.phase===group[0].phase) && trials.every(c=>["start","end"].every(k=>
        JSON.stringify(c[k as "start"|"end"].point)===JSON.stringify(trials[0][k as "start"|"end"].point))),
      "Mismatched phase or incomplete FEM group");
  }
  return s;
}

export function solverOutput(log:string) {
  function value(label:string) {
    const lines=log.split(/\r?\n/).filter(s=>s.includes("StatCurrentSolve:") && s.includes(label));
    check(lines.length===1, "Missing or repeated solver metric");
    const number=Number(lines[0].split(":").at(-1));
    check(Number.isFinite(number) && number>0,"Invalid solver metric");
    return number;
  }
  check(log.includes("Elmer Solver: ALL DONE") && !/WARN|ERROR|not converged/i.test(log), "Elmer did not complete cleanly");
  const ohm=value("Effective Resistance"), watts=value("Total Heating Power");
  check(Math.abs(ohm*watts/1e-6-1)<1e-7,"Unexpected 1 mV power balance");
  return {microOhm:ohm*1e6,watts};
}
