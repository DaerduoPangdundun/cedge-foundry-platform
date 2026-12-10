import {useLayoutEffect,useMemo,useRef,useState} from 'react';
import {useCadDraftActivation} from '../modeling/useCadDraftActivation';
import {cadValid3dCursorPosition,type Cad3dCursorPosition} from '../modeling/cad3dCursor';
import type {CadPrimitiveKind} from '../modeling/cadModelingContracts';
import type {CadPrimitiveCreationOptions} from '../modeling/cadPrimitiveCreation';
import type {CadModelViewportProps} from '../viewport/cadViewportContracts';
import type {CadViewportLocalViewRequest} from '../viewport/cadViewportLocalView';

type Options={
 ownerKey:string;commandKey:string;enabled:boolean;canBegin:boolean;
 position:Cad3dCursorPosition;isCurrent:()=>boolean;beforeCreate?:()=>boolean;
 viewportOwner?:string;localView?:CadViewportLocalViewRequest;
 create:(kind:CadPrimitiveKind,options?:CadPrimitiveCreationOptions)=>Promise<boolean>;
};
type Pending={publicationToken:object};

/** New-command ownership includes selection/cursor/view intent. Publication owns
 * only the document/permission lifetime so later view/selection changes cannot retarget it. */
export function useCadPrimitiveCreation(options:Options){
 const publicationOwner=useMemo(()=>({}),[options.ownerKey,options.enabled]);
 const commandOwner=useMemo(()=>({}),[publicationOwner,options.commandKey]);
 const publication=useCadDraftActivation(publicationOwner),command=useCadDraftActivation(commandOwner);
 const live=useRef<(Options&{publicationToken:object;commandToken:object})>();
 const pending=useRef<Pending>();const [pendingView,setPendingView]=useState<Pending>();
 const [accepted,setAccepted]=useState<{publicationToken:object;members:NonNullable<CadModelViewportProps['acceptedLocalMembers']>}>();
 useLayoutEffect(()=>{const next={...options,publicationToken:publication.token,commandToken:command.token};live.current=next;return()=>{if(live.current===next)live.current=undefined;};});
 const publicationCurrent=()=>{
  const value=live.current;return value?.publicationToken===publication.token&&publication.isCurrent(publication.token)&&value.enabled&&value.isCurrent()?value:null;
 };
 const commandCurrent=()=>{const value=publicationCurrent();return value?.commandToken===command.token&&command.isCurrent(command.token)?value:null;};
 return {
  acceptedLocalMembers:accepted?.publicationToken===publication.token?accepted.members:undefined,
  canCreate:options.enabled&&options.canBegin&&cadValid3dCursorPosition(options.position)&&pendingView?.publicationToken!==publication.token,
  isCurrent:()=>Boolean(commandCurrent()),
  async create(kind:CadPrimitiveKind):Promise<boolean>{
   const start=commandCurrent();
   if(!start?.canBegin||pending.current?.publicationToken===publication.token||!cadValid3dCursorPosition(start.position))return false;
   const position:Cad3dCursorPosition=Object.freeze([start.position[0],start.position[1],start.position[2]]),request={publicationToken:publication.token};
   const local=start.localView?{ownerKey:start.localView.ownerKey,sessionId:start.localView.sessionId}:undefined;
   pending.current=request;setPendingView(request);
   try{
    if(start.beforeCreate&&start.beforeCreate()!==true)return false;
    if(!publicationCurrent())return false;
    return await start.create(kind,{position,publishGuard:()=>Boolean(publicationCurrent()),onAccepted:receipt=>{
     const current=publicationCurrent();
     if(!current||!local||current.viewportOwner!==local.ownerKey||current.localView?.ownerKey!==local.ownerKey||current.localView.sessionId!==local.sessionId)return;
     const available=new Set(receipt.model.parameters.components.map(component=>component.id));
     setAccepted(previous=>{
      const retained=previous?.publicationToken===publication.token?previous.members.filter(member=>
       member.ownerKey===local.ownerKey&&member.sessionId===local.sessionId
       &&member.provenance?.scopeId===receipt.scopeId&&member.provenance.entryId!==receipt.entryId):[];
      const ids=[...new Set([...retained.flatMap(member=>member.ids),receipt.createdId])].filter(id=>available.has(id));
      const addition=Object.freeze({
       ...local,
       ids:Object.freeze(ids),
       provenance:Object.freeze({scopeId:receipt.scopeId,entryId:receipt.entryId}),
      });
      return {publicationToken:publication.token,members:Object.freeze([...retained,addition].slice(-101))};
     });
    }});
   }catch{return false;}
   finally{if(pending.current===request){pending.current=undefined;if(publication.isCurrent(publication.token))setPendingView(undefined);}}
  },
 };
}
