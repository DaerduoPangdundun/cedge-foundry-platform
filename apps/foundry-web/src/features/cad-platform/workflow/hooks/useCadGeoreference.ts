import {useCadNativeSdk} from "../../native/CadNativeProvider";
import {useEffect} from "react";

import {record} from "../domain/value";
import {cadGeoreferenceOrigin,geoSourceKey,geoRequest,geoContextKey,geoDraftFromRegistration,matchingGeoReceipt,readGeoReceipts,retainGeoReceipt,readGeoResult,newGeoDraft,GEO_STATE_KEY,type GeoDraft,type GeoReceipt} from "../domain/georeference";
import type {useCadWorkspaceState} from "./useCadWorkspaceState";
import type {useCadSettings} from "./useCadSettings";
type Input=Pick<ReturnType<typeof useCadWorkspaceState>,"run"|"geoReceipts"|"geoDraft"|"geoInputs"|"geoResult"|"busy"|"bindings"|"activeRun"|"setGeoMode"|"setGeoResult"|"setGeoSaved"|"setGeoFailed"|"setGeoDraft"|"setBusy"|"setGeoRunning"|"setGeoPreviewNonce"|"perform">&Pick<ReturnType<typeof useCadSettings>,"saveSettings">;
export function useCadGeoreference(input:Input){
  const {runTool,openApplicationResult,downloadText}=useCadNativeSdk();

 const {run,geoReceipts,geoDraft,geoInputs,geoResult,busy,bindings,activeRun,setGeoMode,setGeoResult,setGeoSaved,setGeoFailed,setGeoDraft,setBusy,setGeoRunning,setGeoPreviewNonce,perform,saveSettings}=input;
 const geoOrigin=cadGeoreferenceOrigin(run),geoOriginKey=geoOrigin?geoSourceKey(geoOrigin):"",geoReceipt=geoOrigin?matchingGeoReceipt(geoReceipts,geoOrigin):null;
 try{geoInputs.current=geoOrigin?geoContextKey(geoOrigin,geoDraft):"";}catch{geoInputs.current="";}
 useEffect(()=>{setGeoMode("drawing");setGeoResult(null);setGeoSaved(false);setGeoFailed(false);const saved=geoOrigin?matchingGeoReceipt(geoReceipts,geoOrigin):null;setGeoDraft(saved?geoDraftFromRegistration(saved.registration):newGeoDraft());},[geoOriginKey]);
 function editGeoDraft(next:GeoDraft){setGeoMode("drawing");setGeoResult(null);setGeoSaved(false);setGeoFailed(false);setGeoDraft(next);}

async function runGeoreference(){const origin=cadGeoreferenceOrigin(activeRun.current);if(busy||!origin||!bindings.current.tools.includes("agent.georeference_drawing"))return;
    let request:ReturnType<typeof geoRequest>;try{request=geoRequest(origin,geoDraft);}catch{setGeoFailed(true);return;}const contextKey=geoContextKey(origin,geoDraft);
    setBusy(true);setGeoRunning(true);setGeoFailed(false);setGeoSaved(false);setGeoResult(null);
    try{const response=await runTool("agent.georeference_drawing",request),result=readGeoResult(response,origin,request.registration);
      if(geoInputs.current!==contextKey)throw new Error("Drawing registration inputs changed.");setGeoResult(result);
      const receipt:GeoReceipt={origin,registration:request.registration,resultId:result.resultId,resultSha256:result.resultSha256,savedAt:new Date().toISOString()};
      try{await saveSettings(GEO_STATE_KEY,value=>retainGeoReceipt(readGeoReceipts(value),receipt));setGeoSaved(true);}catch{/* The valid result may be reviewed, but saving failure is shown explicitly. */}
    }catch{setGeoFailed(true);}finally{setGeoRunning(false);setBusy(false);}
  }

async function restoreGeoreference(){const origin=cadGeoreferenceOrigin(activeRun.current),receipt=origin?matchingGeoReceipt(geoReceipts,origin):null;if(busy||!origin||!receipt)return;
    setBusy(true);setGeoFailed(false);setGeoMode("drawing");setGeoResult(null);setGeoSaved(false);
    try{const opened=record(await openApplicationResult({resultId:receipt.resultId,sha256:receipt.resultSha256}));if(opened.resultId!==receipt.resultId||opened.sha256!==receipt.resultSha256)throw new Error("Saved map seal changed.");
      const result=readGeoResult(opened,origin,receipt.registration);if(geoSourceKey(cadGeoreferenceOrigin(activeRun.current)!)!==geoSourceKey(origin))throw new Error("Drawing source changed.");setGeoDraft(geoDraftFromRegistration(receipt.registration));setGeoResult(result);setGeoSaved(true);
    }catch{setGeoFailed(true);}finally{setBusy(false);}
  }

async function exportGeoreference(){const origin=cadGeoreferenceOrigin(activeRun.current),result=geoResult;if(busy||!origin||!result)return;
    await perform(async()=>{const reopened=record(await openApplicationResult({resultId:result.resultId,sha256:result.resultSha256})),verified=readGeoResult(reopened,origin,result.registration);if(reopened.resultId!==result.resultId||reopened.sha256!==result.resultSha256||geoInputs.current!==geoContextKey(origin,geoDraft))throw new Error("Map registration changed.");
      const name=(activeRun.current?.name??"map").replace(/[/\\<>:"|?*\u0000-\u001f]/gu,"_").slice(0,90);await downloadText({fileName:`${name}-map-footprint.json`,content:JSON.stringify(verified.footprint,null,2),mimeType:"application/json"});});
  }
 function showGeoreferenceMap(){setGeoMode("map");setGeoPreviewNonce(value=>value+1);}
 return {geoOrigin,geoOriginKey,geoReceipt,editGeoDraft,runGeoreference,restoreGeoreference,exportGeoreference,showGeoreferenceMap};
}
