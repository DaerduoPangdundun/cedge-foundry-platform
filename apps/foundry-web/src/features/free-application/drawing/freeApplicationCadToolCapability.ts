import type {PlatformApplicationLaunchResponse} from "#shared/applications";
import type {FreeApplicationToolCapability} from "../runtime/freeApplicationToolCapabilities";
import {FreeApplicationOperationError} from "../bridge/freeApplicationErrors";
const object=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
const STALE_PAGE_ERROR="CAD parsing failed (HTTP 422): CAD page snapshot changed; restart from offset 0";

/** CAD source access is a shared professional capability, independent of a particular application's workflow. */
export function createCadToolCapability(launch:PlatformApplicationLaunchResponse):FreeApplicationToolCapability{
  const files=new Set<string>(),resources=new Set(launch.bridge.resourceIds),configured=launch.bridge.publicConfiguration?.drawings;
  const listedFiles=new Map<string,Set<string>>();
  const projectDrawings=new Set(Array.isArray(configured)?configured.map(value=>object(value).id).filter((id):id is string=>typeof id==="string"):[]);
  return {
    classifyFailure(input,result){
      // A continuation conflict is actionable only with the parser's exact sealed-page failure.
      if(result.ok===false && Number.isSafeInteger(input.offset) && Number(input.offset)>0
        && typeof input.expectedSnapshotId==="string" && /^[a-f0-9]{64}$/u.test(input.expectedSnapshotId)
        && result.error===STALE_PAGE_ERROR)return new FreeApplicationOperationError("RESULT_CHANGED","tool",409);
      return undefined;
    },
    registerFiles(resourceId,entries,reset){if(!resources.has(resourceId))throw new Error("File resource is outside this application's bindings.");const listed=reset?new Set<string>():listedFiles.get(resourceId)??new Set<string>();for(const file of entries){const name=file.fileName??file.name;if(typeof file.fileId==="string"&&typeof name==="string"&&/\.(?:dwg|dxf)$/iu.test(name))listed.add(file.fileId);}listedFiles.set(resourceId,listed);},
    validate(input){
      if(input.sourceScope!=="project_file"&&input.sourceScope!=="project")throw new Error("Choose an application drawing source.");
      if(input.operation==="list_drawings"){
        if(input.sourceScope!=="project_file"||input.previewFirst===true)throw new Error("Application drawing discovery must use its file directory.");
      }else{
        const selector=input.sourceScope==="project_file"?input.fileId:input.drawingId,available=input.sourceScope==="project_file"?new Set([...files,...[...listedFiles.values()].flatMap(ids=>[...ids])]):projectDrawings;
        if(typeof selector!=="string"||!available.has(selector))throw new Error("Drawing is outside this application's files.");
      }
    },
    filterResult(input,result){
      if(input.operation!=="list_drawings")return result;
      const rows=Array.isArray(result.drawings)?result.drawings.map(object):[],allowed=rows.filter(row=>typeof row.sourceResourceId==="string"&&resources.has(row.sourceResourceId));
      files.clear();for(const row of allowed)if(typeof row.fileId==="string")files.add(row.fileId);
      return {...result,drawings:allowed,matched:allowed.length};
    },
    dispose(){files.clear();listedFiles.clear();projectDrawings.clear();resources.clear();}
  };
}
