import {useCadNativeSdk} from "../../native/CadNativeProvider";
import { readDrawings } from "../domain/drawings";
import {drawingFileFormat,selectableDrawingFiles} from "../domain/drawingFormats";
import { record, records, text, unwrapToolResponse } from "../domain/value";

import { initialDraft, previewId } from "../domain/workspace";
import type { useCadWorkspaceState } from './useCadWorkspaceState';

type Input = Pick<ReturnType<typeof useCadWorkspaceState>, "bindings" | "filesRef" | "setFiles" | "configured" | "setDrawings" | "setSelectedDrawingId" | "files" | "setDocumentFile" | "setDocumentPages" | "setDocumentPage" | "setDocumentRotation" | "setTemplateEditingId" | "setTemplateName" | "setDraft" | "setTaskOpen" | "setDocumentOpen" | "setError" | "perform" | "taskOpen" | "copy">;

export function useCadDrawings(input: Input) {
  const {clearPreviewViewport,listFiles,runTool,uploadFile}=useCadNativeSdk();

  const { bindings, filesRef, setFiles, configured, setDrawings, setSelectedDrawingId, files, setDocumentFile, setDocumentPages, setDocumentPage, setDocumentRotation, setTemplateEditingId, setTemplateName, setDraft, setTaskOpen, setDocumentOpen, setError, perform, taskOpen, copy } = input;
  async function refresh(preferred?: string) {
    const loadedFiles:Array<{fileId:string;name:string;sha256:string;resourceId:string;sizeBytes:number}>=[];
    for(const resourceId of bindings.current.resourceIds){let cursor:string|undefined;const cursors=new Set<string>();for(let count=0;count<20;count++){const response=record(await listFiles({resourceId,limit:200,...(cursor?{cursor}:{})}));
      for(const file of records(response.items??response.files)){const fileId=text(file.fileId),name=text(file.fileName)||text(file.name),sha256=text(file.sha256);if(fileId&&name&&/^[a-f0-9]{64}$/u.test(sha256))loadedFiles.push({fileId,name,sha256,resourceId,sizeBytes:Number(file.sizeBytes??file.size??0)});}
      cursor=text(record(response.page).nextCursor)||undefined;
      if(!cursor)break;if(cursors.has(cursor)||count===19)throw new Error("The application file directory exceeds its bounded page window.");cursors.add(cursor);
    }}
    filesRef.current=loadedFiles;setFiles(selectableDrawingFiles(loadedFiles));
    const result = unwrapToolResponse(await runTool("agent.cad", {operation: "list_drawings", sourceScope: "project_file", previewFirst: false, limit: 100}));
    const discovered=readDrawings(result.result.drawings).filter(drawing=>drawingFileFormat(drawing.name)==="dwg"),extra=loadedFiles.filter(file=>drawingFileFormat(file.name)==="dwg"&&!discovered.some(drawing=>drawing.fileId===file.fileId)).map(file=>({id:file.fileId,name:file.name,sourceScope:"project_file" as const,fileId:file.fileId,sourceResourceId:file.resourceId,sourceSha256:file.sha256}));
    const loaded = [...discovered,...extra,...configured.current.filter(drawing=>drawingFileFormat(drawing.name)==="dwg")];
    setDrawings(loaded);
    setSelectedDrawingId(current => loaded.some(item => item.id === (preferred || current)) ? preferred || current : "");
    return loaded;
  }

  async function prepareDocumentFile(file:typeof files[number]){
    if(drawingFileFormat(file.name)!=="pdf"){setError("unsupported");return;}
    if(!bindings.current.tools.includes("agent.inspect_drawing_document"))throw new Error("The drawing document tool is not published for this application.");
    await clearPreviewViewport({id:previewId}).catch(()=>{});let start:number|undefined=1;const pages:Record<string,unknown>[]=[];
    for(let count=0;count<10&&start;count++){const response=unwrapToolResponse(await runTool("agent.inspect_drawing_document",{operation:"inspect",fileId:file.fileId,expectedSourceSha256:file.sha256,pageStart:start,pageLimit:50}));
      if(record(response.result.source).sourceSha256!==file.sha256||record(response.result.source).fileId!==file.fileId)throw new Error("The document source changed.");pages.push(...records(response.result.pages));const next=record(response.result.pageWindow).nextStart;start=next===null||next===undefined?undefined:Number(next);if(start&&(!Number.isSafeInteger(start)||start<=Number(record(response.result.pageWindow).start)))throw new Error("Document page directory did not advance.");}
    if(start||!pages.length||new Set(pages.map(page=>page.pageNumber)).size!==pages.length)throw new Error("Document pages are unavailable.");
    setDocumentFile(file);setDocumentPages(pages);setDocumentPage(Number(pages[0]!.pageNumber));setDocumentRotation(0);setTemplateEditingId(null);setTemplateName("");setDraft({...initialDraft,task:"evidence",scope:"document_page",outputName:file.name.replace(/\.pdf$/iu,"")});setTaskOpen(false);setDocumentOpen(true);
  }

  async function upload(file: File) {
    if (!drawingFileFormat(file.name)) {setError("unsupported"); return;}
    await perform(async () => {
      // Materialize disk-backed File data in the originating frame before the
      // opaque-frame bridge transfers it to the host's multipart request.
      const uploadBytes = await file.arrayBuffer();
      await uploadFile(new File([uploadBytes], file.name, {type:file.type,lastModified:file.lastModified}));
      const loaded = await refresh();
      const digest = await crypto.subtle.digest("SHA-256", uploadBytes);
      const sha = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("");
      if(drawingFileFormat(file.name)==="pdf"){const found=filesRef.current.find(item=>item.sha256===sha&&drawingFileFormat(item.name)==="pdf");if(!found)throw new Error("The uploaded document has no verified file binding.");await prepareDocumentFile(found);return;}
      const found = loaded.find(item => item.sourceSha256 === sha && item.name === file.name);
      if (!found) throw new Error("The uploaded drawing has no verified current-file binding.");
      setSelectedDrawingId(found.id);
      if (!taskOpen) {setDraft({...initialDraft, outputName: copy.defaultRun}); setTaskOpen(true);}
    });
  }
  return { refresh, prepareDocumentFile, upload };
}
