import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {test} from "node:test";
import {validateDrawingDocumentVisualMetadata, validateDrawingDocumentRegion, splitDrawingDocumentVisualParts} from "../src/index.js";
import type {DrawingDocumentVisualWorkerRequest, DrawingDocumentRegionWorkerRequest} from "../src/binary_worker.js";
const frame = {coordinateSystem: "page-points-y-up" as const, pageNumber: 1, width: 16, height: 16, rotation: 0 as const, cropBox: [0,0,16,16] as [number,number,number,number]};
const png = (width: number, height: number) => {
  const result = Buffer.alloc(33); Buffer.from([137,80,78,71,13,10,26,10]).copy(result); result.writeUInt32BE(13,8); result.write("IHDR",12); result.writeUInt32BE(width,16); result.writeUInt32BE(height,20); return result;
};
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
function visual() {
  const request: DrawingDocumentVisualWorkerRequest = {operation: "compare_visual", pairingConfirmed: true, matrix: [1,0,0,1,0,0],
    sources: ["a", "b"].map(s => ({sourceSha256: s.repeat(64), sizeBytes: 1, pageNumber: 1, expectedFrame: structuredClone(frame)})),
    excludedBounds: [], pixelTolerance: 16, registrationTolerancePixels: 0, minRegionPixels: 1, pixelsPerPagePoint: 1};
  const image = png(16,16);
  const metadata = {ok:true, schemaVersion:"drawing-document-visual-comparison.v1", frames:structuredClone(request.sources.map(s=>s.expectedFrame)),
    renderer:{name:"pymupdf",version:"1.27.2.3",imaging:"Pillow",imagingVersion:"12.3.0"}, matrix:structuredClone(request.matrix),
    bounds:[0,0,16,16], requestedBounds:[0,0,16,16], pixelWidth:16, pixelHeight:16, pixelsPerPagePoint:1, requestedPixelsPerPagePoint:1,
    renderScope:"page_overview", pixelTolerance:16, registrationTolerancePixels:0, comparablePixels:256, totalPixels:256,
    completeAtRenderResolution:true, regions:[] as Array<Record<string,unknown>>, regionCount:0, regionsTruncated:false,
    removedPixels:0,addedPixels:0,changedPixels:0,suppressedSmallRegionPixels:0,quantityEligible:false,requiresHumanReview:true,
    imageToPage:[1,0,0,-1,0,16],render:{sizeBytes:99,parts:["primary","secondary_aligned","difference"].map(role=>({role,sizeBytes:image.length,sha256:sha(image)}))}};
  return {request,metadata,image:Buffer.concat([image,image,image])};
}
test("migrated visual validator binds frames, exact density, global phase and counts before exposing render parts", () => {
  const good=visual(); validateDrawingDocumentVisualMetadata(good.metadata,good.request); splitDrawingDocumentVisualParts(good);
  for(const mutate of [
    (m:ReturnType<typeof visual>["metadata"])=>{m.frames[0]!.rotation=90 as 0;},
    (m:ReturnType<typeof visual>["metadata"])=>{m.pixelsPerPagePoint=.9;},
    (m:ReturnType<typeof visual>["metadata"])=>{m.imageToPage[4]=.25;},
    (m:ReturnType<typeof visual>["metadata"])=>{m.changedPixels=1;},
    (m:ReturnType<typeof visual>["metadata"])=>{m.totalPixels=255;}
  ]) {const f=visual(); mutate(f.metadata); assert.throws(()=>validateDrawingDocumentVisualMetadata(f.metadata,f.request));}
});
test("visual overlap union is neither mask sum nor bounding rectangle area", () => {
  const f=visual(); Object.assign(f.metadata,{removedPixels:1,addedPixels:1,changedPixels:1,regionCount:1,
    regions:[{id:"visual-region-1",bounds:[0,0,16,16],pixelBounds:[0,0,16,16],removedPixels:1,addedPixels:1,status:"changed_pixels",quantityEligible:false,requiresHumanReview:true}]});
  validateDrawingDocumentVisualMetadata(f.metadata,f.request);
  f.metadata.changedPixels=3; assert.throws(()=>validateDrawingDocumentVisualMetadata(f.metadata,f.request));
});
test("region source/frame, exact native cap, outward raster extent and PNG header remain bound", () => {
  const image=png(8,8), request:DrawingDocumentRegionWorkerRequest={operation:"region",sourceSha256:"a".repeat(64),pageNumber:1,rotation:0,expectedFrame:frame,
    roi:[1,1,9,9],maxEdge:960,maxDpi:600,pixelsPerPagePoint:1};
  const metadata={ok:true,kind:"drawing_document_region",schemaVersion:1,sourceSha256:request.sourceSha256,parserVersion:"1.27.2.3",coordinateFrame:frame,roi:request.roi,
    render:{pixelWidth:8,pixelHeight:8,sizeBytes:image.length,sha256:sha(image),scale:1,imageToPage:[1,0,0,-1,1,9],pageBounds:[1,1,9,9]}};
  validateDrawingDocumentRegion({metadata,image},request);
  for(const mutate of [
    (m:typeof metadata)=>{m.sourceSha256="b".repeat(64);},
    (m:typeof metadata)=>{m.render.imageToPage[4]=1.1;},
    (m:typeof metadata)=>{m.render.pageBounds[2]=10;},
    (m:typeof metadata)=>{m.render.scale=.5;},
    (m:typeof metadata)=>{m.render.sha256="0".repeat(64);}
  ]) {const m=structuredClone(metadata);mutate(m);assert.throws(()=>validateDrawingDocumentRegion({metadata:m,image},request));}
});
