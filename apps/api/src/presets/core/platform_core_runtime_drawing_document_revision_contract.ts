import {z} from "zod";
import type {DrawingDocumentRevisionRequest} from "#shared/applications";
import {pdfBoundsSchema} from "./platform_core_runtime_drawing_document_index_contract.js";

export const PDF_REVISION_LIMITS=Object.freeze({selectedRecords:50_000,signatureBytes:24*1024*1024,
 contexts:20_000,scannedRecords:2_000_000,wallTimeMs:30_000,responseBytes:128*1024,responseRows:128,manualPairs:128});
const id=z.string().min(1).max(200),sha=z.string().regex(/^[a-f0-9]{64}$/u);
export const drawingDocumentRevisionIndexReferenceSchema=z.object({sourceResourceId:id,fileId:id,expectedSourceSha256:sha,
 pageNumber:z.number().int().min(1).max(500),indexResultId:z.string().regex(/^[a-f0-9-]{36}$/iu),indexResultSha256:sha}).strict();
const coefficient=z.number().finite().min(-1000).max(1000),translation=z.number().finite().min(-1_000_000).max(1_000_000);
export const drawingDocumentRevisionAlignmentSchema=z.discriminatedUnion("mode",[
 z.object({mode:z.literal("manual_affine"),matrix:z.tuple([coefficient,coefficient,coefficient,coefficient,translation,translation]),
  confirmed:z.boolean(),note:z.string().trim().min(1).max(1000)}).strict()
  .refine(value=>Math.abs(value.matrix[0]*value.matrix[3]-value.matrix[1]*value.matrix[2])>=1e-8,"The explicit alignment matrix is singular."),
 z.object({mode:z.literal("unaligned"),note:z.string().trim().min(1).max(1000)}).strict()
]);
export const drawingDocumentRevisionOptionsSchema=z.object({secondary:drawingDocumentRevisionIndexReferenceSchema,
 sheetPairing:z.object({mode:z.literal("manual"),confirmed:z.boolean(),note:z.string().trim().min(1).max(1000)}).strict(),
 alignment:drawingDocumentRevisionAlignmentSchema,coordinateTolerance:z.number().finite().min(0).max(1).refine(value=>value===0||value>=1e-8,"Coordinate tolerance must be zero or at least 1e-8 page points."),
 kinds:z.array(z.enum(["vector","text","image","clip","context"])).min(1).max(5).optional(),bounds:pdfBoundsSchema.optional(),
 excludedBounds:z.array(pdfBoundsSchema).max(8).optional(),
 recordPairs:z.array(z.object({primaryRecordId:z.string().min(1).max(256),secondaryRecordId:z.string().min(1).max(256)}).strict()).max(PDF_REVISION_LIMITS.manualPairs).optional(),
 rowFilter:z.literal("changed_or_unpaired_v1").optional(),
 textEvidenceMode:z.literal("native_text_parts_v1").optional(),
 signatureStorageProfile:z.enum(["compact_unaligned_refs_v1","compact_aligned_signatures_v1"]).optional(),
 limit:z.number().int().min(1).max(PDF_REVISION_LIMITS.responseRows).default(64),cursor:z.string().min(1).max(2048).optional()
}).strict().superRefine((options,context)=>{
 if(options.signatureStorageProfile==="compact_unaligned_refs_v1"&&(options.alignment.mode!=="unaligned"||(options.recordPairs?.length??0)>0))context.addIssue({code:z.ZodIssueCode.custom,message:"Compact native reference storage requires explicit unaligned enumeration without manual record pairs."});
 if(options.signatureStorageProfile==="compact_aligned_signatures_v1"&&(!options.sheetPairing.confirmed||options.alignment.mode!=="manual_affine"||!options.alignment.confirmed))context.addIssue({code:z.ZodIssueCode.custom,message:"Compact native signature storage requires confirmed sheet pairing and explicit affine alignment."});
 const primary=new Set<string>(),secondary=new Set<string>();
 for(const pair of options.recordPairs??[]){if(primary.has(pair.primaryRecordId)||secondary.has(pair.secondaryRecordId))context.addIssue({code:z.ZodIssueCode.custom,message:"Manual native record pairs must be one-to-one."});primary.add(pair.primaryRecordId);secondary.add(pair.secondaryRecordId);}
});
export const drawingDocumentRevisionRequestSchema=drawingDocumentRevisionIndexReferenceSchema.extend({operation:z.literal("compare"),comparison:drawingDocumentRevisionOptionsSchema}).strict();
export function parseDrawingDocumentRevisionRequest(input:Record<string,unknown>):DrawingDocumentRevisionRequest {
 // The outer verified Agent context is server-owned, not part of compare options.
 return drawingDocumentRevisionRequestSchema.parse(Object.fromEntries(["operation","sourceResourceId","fileId","expectedSourceSha256","pageNumber","indexResultId","indexResultSha256","comparison"].map(key=>[key,input[key]])));
}
