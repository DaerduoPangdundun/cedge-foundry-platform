import {envValue,PLATFORM_PUBLIC_ORIGIN_ENV_FLAG} from "../../core/runtime/runtime_env.js";
import type {CadJobCheckpoint} from "./cad_job_model.js";
import {CAD_TAKEOFF_DOWNLOAD_PATH,CAD_TAKEOFF_KIND,type CadTakeoffFinal} from "./cad_takeoff_delivery_contract.js";

export function projectCadTakeoffFinal(job:CadJobCheckpoint,revision:number):CadTakeoffFinal{
  const {source,takeoffDelivery}=job;
  if(!takeoffDelivery)throw Error("CAD takeoff Excel is unavailable");
  const {sha256,sizeBytes,mediaType}=takeoffDelivery;
  const params=new URLSearchParams({projectId:source.projectId,resourceId:source.resourceId,resourceType:source.resourceType,
    jobId:job.jobId,fileId:source.fileId,sourceSha256:source.sourceSha256,expectedCatalogSha256:source.catalogSha256,
    expectedUnitPolicySha256:source.unitPolicySha256,expectedEngineRevision:source.engine.revision,revision:String(revision)});
  const downloadPath=`${CAD_TAKEOFF_DOWNLOAD_PATH}?${params}`;
  let downloadUrl:string|undefined;
  const configured=envValue(PLATFORM_PUBLIC_ORIGIN_ENV_FLAG);
  if(configured)try{
    const url=new URL(configured);
    if(!url.username&&!url.password&&!url.search&&!url.hash&&url.pathname==="/"&&
      (url.protocol==="https:"||url.protocol==="http:"&&["localhost","127.0.0.1","[::1]"].includes(url.hostname)))downloadUrl=new URL(downloadPath,url.origin).href;
  }catch{/* The relative route is usable by the current platform host. */}
  const fileName=`${source.fileName.replace(/\.[^.]+$/u,"").replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/gu,"_").slice(0,165)}_算量.xlsx`;
  return {kind:CAD_TAKEOFF_KIND,summary:structuredClone(takeoffDelivery.summary),workbook:{fileName,sha256,sizeBytes,mediaType,downloadPath,...(downloadUrl?{downloadUrl}:{})}};
}
