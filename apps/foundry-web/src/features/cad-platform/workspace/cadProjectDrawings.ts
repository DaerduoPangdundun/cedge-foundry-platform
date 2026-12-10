import {createPlatformMcpClient} from '../../../shared/platform-mcp';
import type { CadProjectDrawing } from "../modeling/cadModelingContracts";

type Page={items:Record<string,unknown>[];page:{limit:number;nextCursor:string|null};authorityFingerprint:string;requestFingerprint:string;sourceFingerprint:string};
function checkedPage(value:Page){
  if(!value||!Array.isArray(value.items)||value.items.length>100||!value.page||value.page.limit!==100||value.page.nextCursor!==null&&(typeof value.page.nextCursor!=='string'||!value.page.nextCursor||value.page.nextCursor.length>8192)
    ||[value.authorityFingerprint,value.requestFingerprint,value.sourceFingerprint].some(hash=>typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash))||value.items.some(item=>!item||typeof item!=='object'||Array.isArray(item)))throw Error('Invalid MCP project file directory page.');
  return value;
}
/** Enumerate authorized resources and generic attachments exclusively through real MCP calls. */
export async function loadCadProjectDrawings(projectId: string, signal?: AbortSignal): Promise<CadProjectDrawing[]> {
  signal?.throwIfAborted();const client=createPlatformMcpClient(projectId);
  const resources: string[] = [], seen = new Set<string>(); let cursor: string | undefined;
  try{
  for (let index = 0; index < 20; index++) {
    signal?.throwIfAborted();const page=checkedPage(await client.call<Page>('platform.projects.resources.list.v1',{limit:100,...(cursor?{cursor}:{})},{signal}));signal?.throwIfAborted();
    for (const item of page.items){if(item.projectId!==projectId||typeof item.resourceId!=='string'||!item.resourceId||typeof item.resourceType!=='string'||typeof item.status!=='string'||!item.status)throw Error('MCP resource directory does not match the selected project.');if(item.resourceType==='upload-files'&&item.status==='active')resources.push(item.resourceId);}
    cursor = page.page.nextCursor ?? undefined; if (!cursor) break;
    if (seen.has(cursor) || index === 19) throw new Error("The CAD resource directory exceeds its bounded page window."); seen.add(cursor);
  }
  const files: CadProjectDrawing[] = [];
  for (const resourceId of [...new Set(resources)]) {
    signal?.throwIfAborted();const resourceClient=createPlatformMcpClient(projectId,{resourceId,resourceType:'upload-files'});
    try{
    cursor = undefined; seen.clear();
    for (let index = 0; index < 20; index++) {
      signal?.throwIfAborted();const page=checkedPage(await resourceClient.call<Page>('platform.projects.resource.files.list.v1',{limit:100,...(cursor?{cursor}:{})},{signal}));signal?.throwIfAborted();
      for (const file of page.items){if(typeof file.fileId!=='string'||!file.fileId||typeof file.fileName!=='string'||!file.fileName||typeof file.sha256!=='string'||!/^[a-f0-9]{64}$/.test(file.sha256)||!Number.isSafeInteger(file.sizeBytes)||Number(file.sizeBytes)<0||'projectId'in file&&file.projectId!==projectId||'resourceId'in file&&file.resourceId!==resourceId)throw Error('MCP file directory returned invalid file identity.');
        files.push({ fileId: file.fileId, resourceId, name: file.fileName, sha256: file.sha256, sizeBytes: Number(file.sizeBytes) });if(files.length>5000)throw new Error('The CAD file directory exceeds its bounded page window.');}
      cursor = page.page.nextCursor ?? undefined; if (!cursor) break;
      if (seen.has(cursor) || index === 19 || files.length > 5000) throw new Error("The CAD file directory exceeds its bounded page window."); seen.add(cursor);
    }
    }finally{await resourceClient.dispose();}
  }
  return files;
  }finally{await client.dispose();}
}
