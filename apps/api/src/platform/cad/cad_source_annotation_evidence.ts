import {bilingualCadSourceIdentifierParts,foldCadSourceTerm} from './cad_source_terms.js';

export const linearNumber=String.raw`((?:0|[1-9][0-9]{0,14})(?:\.[0-9]{1,12})?)`;
export const gap=String.raw`[^\S\r\n]*`;

const bilingualMarkedSpecification=/^(.+?)[ \t]+(?:#[ \t]*)?([A-Z]{1,6}-?[0-9]{1,6}[A-Z]?)$/iu;
export function readBilingualSpecificationMark(label:string){
 const match=bilingualMarkedSpecification.exec(label);
 if(!match)return;
 const key=foldCadSourceTerm(match[1]!);
 if(bilingualCadSourceIdentifierParts(key).length===2)return {key,rawMark:match[2]!};
}

export function sourceAnnotationEvidence(row:Record<string,string>,sourceSha256:string,snapshotId:string,kind:string){
 if(!/^[a-f0-9]{64}$/u.test(sourceSha256)||!snapshotId||snapshotId.length>256
   ||row.drawingId!=='cad-drawing:'+sourceSha256.slice(0,32)||!/^cad-entity:[a-f0-9]{32}$/u.test(row.entityId??'')
   ||!['TEXT','MTEXT'].includes(row.entityType??'')||!row.containerName||typeof row.layer!=='string'
   ||typeof row.handle!=='string'||row.handle.length>256||Buffer.byteLength(row.text!)>32768||Buffer.byteLength(row.plainText!)>32768)
   throw Error(`Source ${kind} annotation identity or text evidence changed`);
 return {sourceSha256,sourceSnapshotId:snapshotId,sourceTable:'texts' as const,entityId:row.entityId!,handle:row.handle,
   containerName:row.containerName,layer:row.layer,rawText:row.text!,plainText:row.plainText!,
   coordinateUnitApplied:false as const,associatedObjectId:null,measurementScopeConfirmed:false as const,
   professionalQuantityApproved:false as const,quantityEligible:false as const,scopeAdditive:false as const};
}
