import {Button, Callout, DialogBody, Spinner} from "@blueprintjs/core";
import {useEffect, useRef, useState} from "react";
import type {PlatformProjectRecord, PlatformProjectResponse} from "../../../shared/types";
import {LocalizedDialog} from "../../../components/LocalizedDialog";
import {useI18n} from "../../../i18n/context";
import {apiGet} from "../../../shared/api";
import {ProjectCadUnitsPanel} from "../../files/project/ProjectCadUnitsPanel";
import type {FreeApplicationDrawingUnitsSource} from "./freeApplicationDrawingUnits";
import "./FreeApplicationDrawingUnitsDialog.css";

/** The existing project service owns permission, CAS and unit declarations. This host only narrows its UI to one verified file. */
export function FreeApplicationDrawingUnitsDialog({source,onClose,onChanged}:{source:FreeApplicationDrawingUnitsSource;onClose:()=>void;onChanged:(sourceSha256:string,revision:string)=>void}){
  const i18n=useI18n(),[attempt,setAttempt]=useState(0),generation=useRef(0),closed=useRef(false);
  const scope=JSON.stringify([source.projectId,source.sourceResourceId,source.fileId,source.sourceSha256]);
  const currentScope=useRef(scope),pending=useRef<AbortController|null>(null);
  const [loaded,setLoaded]=useState<{scope:string;ticket:number;project:PlatformProjectRecord|null;failed:boolean}|null>(null);
  currentScope.current=scope;
  const active=loaded?.scope===scope?loaded:null;
  const isCurrent=(ticket:number,expectedScope:string)=>generation.current===ticket&&currentScope.current===expectedScope&&!closed.current;
  function close(){
    if(closed.current)return;
    closed.current=true;pending.current?.abort();onClose();
  }
  useEffect(()=>{
    const ticket=++generation.current,controller=new AbortController();closed.current=false;pending.current=controller;
    setLoaded({scope,ticket,project:null,failed:false});
    void(async()=>{
      try{
        const response=await apiGet<PlatformProjectResponse>(`/api/projects/${encodeURIComponent(source.projectId)}`,{retry:false,dedupe:false,signal:controller.signal});
        if(!isCurrent(ticket,scope)||controller.signal.aborted)return;
        if(!response.project||response.project.projectId!==source.projectId)throw new Error("Project unit scope changed");
        setLoaded({scope,ticket,project:response.project,failed:false});
      }catch{
        if(isCurrent(ticket,scope)&&!controller.signal.aborted)setLoaded({scope,ticket,project:null,failed:true});
      }
    })();
    return()=>{++generation.current;controller.abort();if(pending.current===controller)pending.current=null;};
  },[source.projectId,scope,attempt]);
  return <LocalizedDialog isOpen onClose={close} title={i18n.t("files.cadUnitsDrawingTitle")} icon="properties"
    usePortal={false} className="free-cad-drawing-units-dialog" aria-label={i18n.t("files.cadUnitsDrawingTitle")}>
    <DialogBody>
      {active?.failed?<Callout intent="danger" role="alert"><p>{i18n.t("files.loadFailed")}</p><Button onClick={()=>setAttempt(value=>value+1)} text={i18n.t("freeApplication.retry")}/></Callout>
        :!active?.project?<div role="status" className="free-cad-drawing-units-loading"><Spinner size={22}/>{i18n.t("freeApplication.loading")}</div>
          :<ProjectCadUnitsPanel key={`${scope}:${active.ticket}`} project={active.project}
            canManage={active.project.effectiveAccess?.canManageProject===true&&active.project.status!=="archived"}
            sourceDrawing={{sourceSha256:source.sourceSha256,fileName:source.fileName}} onProjectContextChange={()=>{}}
            onProjectChanged={updated=>{
              // A policy request can finish after this panel was replaced or
              // unmounted. It must not announce changes or close a new dialog.
              if(!isCurrent(active.ticket,scope))return;
              if(updated.projectId!==source.projectId)throw new Error("Project unit scope changed");
              setLoaded({...active,project:updated});closed.current=true;pending.current?.abort();
              try{onChanged(source.sourceSha256,updated.cadUnitPolicy?.revision??updated.updatedAt);}finally{onClose();}
            }}/>}
    </DialogBody>
  </LocalizedDialog>;
}
