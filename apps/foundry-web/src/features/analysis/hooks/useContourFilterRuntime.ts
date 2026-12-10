import { useEffect, useState } from "react";
import type { PlatformAuthSessionResponse } from "#shared/identity";
import { apiGet } from "../../../shared/api";
import type { ContourFilterRuntime } from "../ContourAnalysisWorkspaceModel";

export function contourFilterClock(now = new Date()): ContourFilterRuntime {
  const start = new Date(now); start.setHours(0,0,0,0);
  const next = new Date(start); next.setDate(next.getDate()+1);
  return {now:now.toISOString(),dayStart:start.toISOString(),nextDayStart:next.toISOString()};
}

export function useContourFilterRuntime(enabled: boolean, sourceVersion: unknown) {
  const [clock,setClock]=useState(()=>contourFilterClock());
  const [principal,setPrincipal]=useState<{source:unknown;userId?:string;error?:string}>({source:null});
  useEffect(()=>{
    if(!enabled) return;
    const controller=new AbortController();
    setClock(contourFilterClock());setPrincipal({source:sourceVersion});
    void apiGet<PlatformAuthSessionResponse>("/api/auth/session",{signal:controller.signal}).then(session=>{
      if(controller.signal.aborted)return;
      const userId=session.principal?.id ?? session.user?.userId;
      if(!session.authenticated || !userId)throw new Error("An authenticated user is required for dynamic filters.");
      setPrincipal({source:sourceVersion,userId});
    }).catch(error=>{if(!controller.signal.aborted)setPrincipal({source:sourceVersion,error:error instanceof Error?error.message:String(error)});});
    const timer=window.setInterval(()=>setClock(contourFilterClock()),30_000);
    return ()=>{controller.abort();window.clearInterval(timer);};
  },[enabled,sourceVersion]);
  return {values:{...clock,currentUser:principal.source===sourceVersion?principal.userId:undefined},
    error:principal.source===sourceVersion?principal.error:undefined};
}
