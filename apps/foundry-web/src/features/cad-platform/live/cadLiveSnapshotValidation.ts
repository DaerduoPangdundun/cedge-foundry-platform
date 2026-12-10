import type {CadLiveSnapshot} from "./cadLiveModelingContracts";
import {cadCameraPathSchema} from "#shared/cad-camera-path";
import {cadModelComponentLimit} from "#shared/cad-model-preview";

export function assertCadLiveSnapshot(value:CadLiveSnapshot,projectId:string,id:string):void{
  const record=(v:unknown):v is Record<string,unknown>=>Boolean(v&&typeof v==="object"&&!Array.isArray(v));
  const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
  const coordinate=(v:unknown)=>finite(v)&&Number.isFinite(Math.fround(v));
  const sequence=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
  const hash=(v:unknown)=>typeof v==="string"&&/^[a-f0-9]{64}$/u.test(v);
  const phase=(v:unknown)=>typeof v==="string"&&["waiting","validating","building","ready","failed"].includes(v);
  const date=(v:unknown)=>typeof v==="string"&&Number.isFinite(Date.parse(v));
  const invalid=(kind="response"):never=>{throw new Error(`Invalid live CAD ${kind}.`);};
  // Validate fields consumed by the read-only inspector, without duplicating native parameter rules.
  const component=(v:unknown)=>{
    if(!record(v)||typeof v.id!=="string"||!v.id||typeof v.kind!=="string"
      ||!["wall","slab","profile_extrusion","primitive"].includes(v.kind))return false;
    if(v.kind==="primitive"&&(typeof v.primitive!=="string"||!["cube","sphere","cylinder","cone","torus"].includes(v.primitive)))return false;
    const fields=v.kind==="primitive"?["size","radius","radius2","depth","minorRadius"]:["height","base",...(v.kind==="wall"?["thickness"]:[])];
    return fields.every(field=>v.kind==="primitive"&&v[field]===undefined||finite(v[field]));
  };
  if(!record(value)||!record(value.session))invalid();
  const session=value.session;
  if(session.liveSessionId!==id||session.projectId!==projectId||!sequence(session.sequence)||!phase(session.status)
    ||typeof session.title!=="string"||!date(session.expiresAt)||typeof session.viewerPath!=="string"
    ||session.modelSequence!==undefined&&(!sequence(session.modelSequence)||session.modelSequence>session.sequence)
    ||session.modelId!==undefined&&(typeof session.modelId!=="string"||!session.modelId)
    ||session.modelDigest!==undefined&&!hash(session.modelDigest)
    ||session.cameraPath!==undefined&&!cadCameraPathSchema.safeParse(session.cameraPath).success
    ||value.modelSha256!==undefined&&!hash(value.modelSha256)||!Array.isArray(value.events)||value.events.length>100)invalid();
  let previous=-1;
  for(const event of value.events){
    if(!record(event)||!sequence(event.sequence)||event.sequence<=previous||event.sequence>session.sequence
      ||!phase(event.status)||!date(event.at)||event.message!==undefined&&typeof event.message!=="string")invalid();
    previous=event.sequence;
  }
  if(value.model===undefined)return;
  const model=value.model;
  if(!record(model)||!hash(value.modelSha256)||!record(model.parameters)||model.parameters.units!=="m"
    ||!Array.isArray(model.parameters.components)||!model.parameters.components.length||model.parameters.components.length>cadModelComponentLimit(model.parameters.composition)
    ||!model.parameters.components.every(component)
    ||!record(model.geometry)||model.geometry.valid!==true||!sequence(model.geometry.solidCount)||model.geometry.solidCount<1
    ||!finite(model.geometry.volumeM3)||model.geometry.volumeM3<=0||!Array.isArray(model.geometry.boundsMetres)
    ||model.geometry.boundsMetres.length!==6||!model.geometry.boundsMetres.every(coordinate)||model.engineeringValidated!==false||('lineSegments' in model&&model.lineSegments!==undefined)
    ||!hash(model.modelDigest)||session.modelDigest!==undefined&&session.modelDigest!==model.modelDigest)invalid("model");
  const bounds=model.geometry.boundsMetres;
  if([0,1,2].some(axis=>bounds[axis]>bounds[axis+3]))invalid("model");
  for(const parts of [model.parts,model.componentMeshes]){
    if(!Array.isArray(parts)||!parts.length||parts.length>cadModelComponentLimit(model.parameters.composition))invalid("model");
    for(const part of parts){
      if(!record(part)||typeof part.id!=="string"||!/^[A-Za-z0-9_-]{1,128}$/u.test(part.id)
        ||!Array.isArray(part.vertices)||part.vertices.length<3||!Array.isArray(part.triangles)||!part.triangles.length
        ||part.vertices.some(point=>!Array.isArray(point)||point.length!==3||!point.every(coordinate))
        ||part.triangles.some(triangle=>!Array.isArray(triangle)||triangle.length!==3||triangle.some(index=>!sequence(index)||index>=part.vertices.length)))invalid("model");
    }
  }
}
