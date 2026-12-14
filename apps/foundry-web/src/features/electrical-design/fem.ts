import type {DataConnectionSource,DataConnectionSourcePreviewResponse} from "#shared/data-connection";
import type {SolidStudy} from "./solidRouting";

const digest=/^[a-f0-9]{64}$/;
export function femSource(s:DataConnectionSource,project:string) {
  const pin=s.projectBindings?.find(b=>b.origin==="configured_source"&&b.projectId===project&&b.resourceId===s.id)?.configuration?.studySha256;
  return s.kind==="gmsh-elmer"&&pin&&digest.test(pin)?{name:s.name,id:s.id,pin}:undefined;
}
export type FemSource=NonNullable<ReturnType<typeof femSource>>;
const check=(valid:unknown)=>{if(!valid)throw Error("fem")};
export function bindResistance(study:SolidStudy,source:FemSource,pages:DataConnectionSourcePreviewResponse[]){
  const bodies=new Map(study.rows.map(r=>[r.originalBody,r]));
  const strict=new Map(study.access?.strict);
  const original=new Map<number,number>(),microOhm=new Map<string,number>(),cases=new Set<string>();
  const runId=pages[0]?.page?.snapshotId;
  check(runId&&/^fem-[a-f0-9-]{36}$/.test(runId));
  let meshMm=0,tools="";
  for(const page of pages){
    check(page.ok&&!page.masked&&page.sourceId===source.id&&page.provenance?.actionable&&
      page.provenance.provider==="connector_snapshot"&&page.page&&page.page.snapshotId===runId&&page.page.sourceSha256===study.sourceSha256&&
      page.page.offset===0&&page.page.nextOffset===null&&page.rowCount===page.rows.length&&page.page.totalRows===page.rowCount);
    const fields=page.fields.map(f=>f.name);
    check(new Set(fields).size===fields.length);
    for(const row of page.rows){
      const get=(key:string)=>row[fields.indexOf(key)];
      const body=Number(get("body")),r=bodies.get(body),key=get("caseId"),sha=get("geometrySha256");
      const resistance=Number(get("microOhm")),watts=Number(get("wattsAt1mV")),h=Number(get("meshMm"));
      if(!r)throw Error("body");
      check(row.length===fields.length && !cases.has(key)&&r.phase===get("phase")&&digest.test(sha)&&digest.test(get("fieldSha256"))&&
        source.pin===get("studySha256")&&study.sourceSha256===get("sourceSha256")&&runId===get("runId")&&
        [1.4,2,3].includes(h)&&(!meshMm||meshMm===h)&&get("toolchain")&&(!tools||tools===get("toolchain"))&&
        resistance>0&&Number.isFinite(resistance)&&Math.abs(watts*resistance-1)<1e-7);
      cases.add(key);meshMm=h;tools=get("toolchain");
      if(get("original")==="true"){
        check(!original.has(body)&&(!strict.has(body)||strict.get(body)===sha));original.set(body,resistance);
      }else{
        check(get("original")==="false"&&r.choices.some(c=>c.key===key&&c.sha256===sha));
        microOhm.set(key,resistance);
      }
    }
  }
  check(original.size===bodies.size&&study.rows.every(r=>r.choices.every(c=>microOhm.has(c.key))));
  return {runId:runId!,meshMm,tools,original,microOhm};
}

export async function readResistance(projectId:string,source:FemSource,study:SolidStudy){
  const {loadDataConnectionSourcePreview}=await import("../data-connection/shared/services/dataConnectionClient");
  const pages:DataConnectionSourcePreviewResponse[]=[];
  // Seven bodies with up to six candidates each fit the shared 50-row preview limit.
  for(let i=0;i<study.rows.length;i+=7){
    const body=study.rows.slice(i,i+7).map(r=>String(r.originalBody));
    pages.push(await loadDataConnectionSourcePreview({projectId,sourceId:source.id,limit:50,fieldNames:[],filters:{body}}));
  }
  return bindResistance(study,source,pages);
}
