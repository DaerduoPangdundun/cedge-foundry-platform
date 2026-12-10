import {record} from '../../domain/value';
import type {PdfCompareFrame} from './pdfComparison';

export type PdfSheetText={id:string;text:string;bounds:number[]};
export type PdfSheetClue={kind:'drawingId'|'title'|'floor'|'level';value:string;key:string;blockId:string;bounds:number[];family?:string};
export type PdfSheetEvidence={blocks:PdfSheetText[];clues:PdfSheetClue[];textBlockCount:number;truncated:boolean;available:boolean};
export type PdfSheetPairing={status:'needs_review'|'same_id_candidate'|'conflicting_id'|'conflicting_floor';primaryIds:string[];secondaryIds:string[];primaryFloors:string[];secondaryFloors:string[]};
const normalized=(value:string)=>value.normalize('NFKC').replace(/\s+/gu,' ').trim().toUpperCase();
const normalizedId=(value:string)=>normalized(value).replace(/[‐‑‒–—−]/gu,'-');
const idLabel=/^(?:DRAWING\s*(?:NUMBER|NO\.?)|DRG\.?\s*(?:NUMBER|NO\.?)|圖紙編號|图纸编号|圖號|图号|図面番号)(?=\s|[:：]|$)/iu;
const titleLabel=/^(?:DRAWING\s*TITLE|圖紙名稱|图纸名称|圖名|图名|図面名称)(?=\s|[:：]|$)/iu;
const titleWords=/(?:\b(?:PLAN|LAYOUT|FRAMING|SECTION(?:S)?|ELEVATION(?:S)?|DETAIL(?:S)?|SCHEMATIC|DIAGRAM)\b|平面|剖面|立面|配置|断面|斷面|詳細)/iu;
const referenceWords=/(?:\b(?:REFER(?:ENCE|RED)?|SEE|CHECK|SUPERSED(?:ED|ES)|REPLAC(?:ED|ES))\b|參見|参见)/iu;
const isDrawingId=(value:string)=>value.length<=100&&/^(?=.*\d)[A-Z\d]+(?:[./_-][A-Z\d]+)+$/u.test(value)&&(/[A-Z]/u.test(value)||value.replace(/\D/gu,'').length>=5&&!/^\d{1,2}\/\d{2,4}$/u.test(value));
const hasLabel=(block:PdfSheetText,pattern:RegExp)=>block.text.split(/\r?\n/u).some(line=>{
 const value=normalizedId(line),match=value.match(pattern);if(!match||value.length>100||referenceWords.test(value))return false;
 const remainder=value.slice(match[0].length).replace(/^\s*[:：]?\s*/u,'');
 // A label is a complete native line, optionally followed by its value.
 // An instruction mentioning a drawing number must not anchor nearby notes.
 return !remainder||(pattern===idLabel?isDrawingId(remainder):titleWords.test(remainder));
});
function invalid():never{throw new Error('The native PDF page text sample is invalid. Reload both original pages.');}
const finite=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=1_000_000;
const center=(block:PdfSheetText)=>[(block.bounds[0]+block.bounds[2])/2,(block.bounds[1]+block.bounds[3])/2];
function distance(a:PdfSheetText,b:PdfSheetText,frame:Pick<PdfCompareFrame,'width'|'height'>){const x=center(a),y=center(b);return Math.hypot((x[0]-y[0])/frame.width,(x[1]-y[1])/frame.height);}
function intersectsPage(block:PdfSheetText,frame:Pick<PdfCompareFrame,'width'|'height'>){const b=block.bounds;return b[2]>0&&b[3]>0&&b[0]<frame.width&&b[1]<frame.height;}
function drawingIds(block:PdfSheetText):string[]{
 if(referenceWords.test(block.text)||/^\s*NOTES?\s*[:：]/iu.test(block.text))return [];
 return block.text.split(/\r?\n/u).flatMap(line=>{
  const value=normalizedId(line).replace(idLabel,'').replace(/^\s*[:：]?\s*/u,'');
  return isDrawingId(value)?[value]:[];
 });
}
function floorClues(block:PdfSheetText):PdfSheetClue[]{
 const value=normalized(block.text),found:PdfSheetClue[]=[],occupied:Array<[number,number]>=[];
 const add=(match:string,key:string,family='en_floor')=>{found.push({kind:'floor',value:match,key,family,blockId:block.id,bounds:block.bounds});};
 const addMatch=(match:RegExpMatchArray,key:string)=>{const start=match.index??0,end=start+match[0].length;if(occupied.some(([a,b])=>start<b&&end>a))return;occupied.push([start,end]);add(match[0],key);};
 const patterns:Array<[RegExp,string]>=[
  [/\bLOWER\s+GROUND\s+FLOOR\b|\bLG\s*\/\s*F\b/giu,'lower_ground'],
  [/\bUPPER\s+GROUND\s+FLOOR\b|\bUG\s*\/\s*F\b/giu,'upper_ground'],
  [/\bMEZZANINE(?:\s+FLOOR)?\b|\bM\s*\/\s*F\b/giu,'mezzanine'],
  [/\bROOF(?:\s+(?:FLOOR|PLAN|LEVEL))?\b|\bR\s*\/\s*F\b/giu,'roof']
 ];
 for(const [pattern,key] of patterns)for(const match of value.matchAll(pattern))addMatch(match,key);
 for(const match of value.matchAll(/\bGROUND\s+FLOOR\b|\bG\s*\/\s*F\b/giu))addMatch(match,'ground');
 for(const match of value.matchAll(/\bBASEMENT\s*(?:(?:LEVEL|FLOOR)\s*)?(\d{1,2})(?:\s+FLOOR)?\b|\bB(\d{1,2})\s*\/\s*F\b/giu))addMatch(match,`basement:${Number(match[1]??match[2])}`);
 // A title saying only BASEMENT FLOOR does not establish B1 or any numbering
 // convention. Preserve that uncertainty when comparing numbered basements.
 for(const match of value.matchAll(/\bBASEMENT\s+FLOOR\b/giu))addMatch(match,'basement:unspecified');
 const ordinalFloors=['FIRST','SECOND','THIRD','FOURTH','FIFTH','SIXTH','SEVENTH','EIGHTH','NINTH','TENTH','ELEVENTH','TWELFTH'];
 for(const match of value.matchAll(new RegExp(`\\b(${ordinalFloors.join('|')})\\s+FLOOR\\b`,'giu')))addMatch(match,`number:${ordinalFloors.indexOf(match[1])+1}`);
 for(const match of value.matchAll(/\b(\d{1,2})(?:ST|ND|RD|TH)?\s*FLOOR\b|\b(\d{1,2})\s*\/\s*F\b/giu))addMatch(match,`number:${Number(match[1]??match[2])}`);
 // Keep other language references literal; project floor naming conventions
 // cannot be inferred from nationality or translated into G/F automatically.
 for(const match of value.matchAll(/(?:地下)?\d{1,2}階|[一二三四五六七八九十百\d]+[樓楼層层]|首[層层]|夾層|夹层|天台|屋頂|屋顶/gu))add(match[0],match[0],/階/u.test(match[0])?'ja_literal':'zh_literal');
 return found;
}
function deriveClues(blocks:PdfSheetText[],frame:Pick<PdfCompareFrame,'width'|'height'>):PdfSheetClue[]{
 const visible=blocks.filter(block=>intersectsPage(block,frame)),clues:PdfSheetClue[]=[];
 for(const anchor of visible.filter(block=>hasLabel(block,idLabel))){
  const candidates=visible.flatMap(block=>drawingIds(block).map(value=>({block,value,distance:block.id===anchor.id?0:distance(anchor,block,frame)}))).filter(candidate=>candidate.distance<=.1).sort((a,b)=>a.distance-b.distance);
  // A label may identify a candidate; a reference in an unlabelled note does not.
  // An explicit inline value outranks neighbouring values. Otherwise multiple
  // distinct nearby IDs remain ambiguous rather than choosing one by distance.
  const inline=candidates.filter(candidate=>candidate.block.id===anchor.id),eligible=inline.length?inline:candidates;
  if(eligible[0]&&new Set(eligible.map(candidate=>candidate.value)).size===1){const {block,value}=eligible[0];clues.push({kind:'drawingId',value,key:value,blockId:block.id,bounds:block.bounds});}
 }
 const titles:PdfSheetText[]=[];
 for(const anchor of visible.filter(block=>hasLabel(block,titleLabel))){
  const candidates=visible.filter(block=>block.text.length>=3&&block.text.length<=500&&(!hasLabel(block,titleLabel)||block.id===anchor.id)&&!hasLabel(block,idLabel)
   &&titleWords.test(block.text)&&!referenceWords.test(block.text)&&!/^\s*NOTES?\s*[:：]/iu.test(block.text)).map(block=>({block,distance:distance(anchor,block,frame)})).filter(candidate=>candidate.distance<=.14).sort((a,b)=>a.distance-b.distance);
  if(candidates[0]&&!titles.some(block=>block.id===candidates[0].block.id))titles.push(candidates[0].block);
 }
 for(const block of titles){
  clues.push({kind:'title',value:block.text,key:normalized(block.text),blockId:block.id,bounds:block.bounds},...floorClues(block));
  for(const match of normalized(block.text).matchAll(/\bLEVEL\s*([+-]?\d+(?:\.\d+)?)\b/gu))clues.push({kind:'level',value:match[0],key:match[1],blockId:block.id,bounds:block.bounds});
 }
 return clues.filter((clue,i)=>clues.findIndex(other=>other.kind===clue.kind&&other.key===clue.key&&other.family===clue.family)===i);
}
export function readPdfSheetEvidence(value:unknown,frame:Pick<PdfCompareFrame,'width'|'height'|'pageNumber'>):PdfSheetEvidence{
 if(!finite(frame.width)||!finite(frame.height)||frame.width<=0||frame.height<=0||!Number.isSafeInteger(frame.pageNumber)||frame.pageNumber<1||frame.pageNumber>500)return invalid();
 const page=record(value),coverage=record(page.evidenceCoverage);
 if(page.textEvidence===undefined&&page.evidenceCoverage===undefined)return {blocks:[],clues:[],textBlockCount:0,truncated:true,available:false};
 if(!Number.isSafeInteger(coverage.textBlockCount)||Number(coverage.textBlockCount)<0||typeof coverage.textTruncated!=='boolean'||coverage.textExtraction!=='bounded_source_sample'
  ||!Array.isArray(page.textEvidence)||page.textEvidence.length>128||page.textEvidence.length>Number(coverage.textBlockCount)
  ||!coverage.textTruncated&&page.textEvidence.length!==coverage.textBlockCount)return invalid();
 const ids=new Set<string>();let characters=0;
 const blocks=page.textEvidence.map(value=>{const block=record(value);
  if(typeof block.id!=='string'||!new RegExp(`^page-${frame.pageNumber}-text-[1-9]\\d*$`,'u').test(block.id)||ids.has(block.id)
   ||typeof block.text!=='string'||!block.text.trim()||block.origin!=='digital_text'||!Array.isArray(block.bounds)||block.bounds.length!==4||!block.bounds.every(finite)
   ||block.bounds[0]>block.bounds[2]||block.bounds[1]>block.bounds[3])return invalid();
  ids.add(block.id);characters+=Array.from(block.text).length;
  return {id:block.id,text:block.text,bounds:[...block.bounds]};
 });
 if(characters>12000)return invalid();
 // Missing glyph mappings remain visible in the raw sample but never become
 // confident sheet/floor hints. Text bounds are whole-block bounds, not ink.
 const usable=blocks.filter(block=>!/[\u0000\uFFFD]/u.test(block.text));
 return {blocks,clues:deriveClues(usable,frame),textBlockCount:Number(coverage.textBlockCount),truncated:coverage.textTruncated,available:true};
}
export function assessPdfSheetPairing(evidence:Array<PdfSheetEvidence|undefined>):PdfSheetPairing{
 const [a,b]=evidence,ids=(e:PdfSheetEvidence|undefined)=>[...new Set(e?.clues.filter(clue=>clue.kind==='drawingId').map(clue=>clue.key)??[])],floors=(e:PdfSheetEvidence|undefined)=>[...new Set(e?.clues.filter(clue=>clue.kind==='floor').map(clue=>`${clue.family}:${clue.key}`)??[])];
 const primaryIds=ids(a),secondaryIds=ids(b),primaryFloors=floors(a),secondaryFloors=floors(b);
 const unspecifiedBasement=(a:string,b:string)=>a==='en_floor:basement:unspecified'&&/^en_floor:basement:\d+$/u.test(b)||b==='en_floor:basement:unspecified'&&/^en_floor:basement:\d+$/u.test(a);
 let status:PdfSheetPairing['status']='needs_review';
 if(primaryIds.length===1&&secondaryIds.length===1&&primaryIds[0]!==secondaryIds[0])status='conflicting_id';
 else if(primaryFloors.length===1&&secondaryFloors.length===1&&primaryFloors[0].split(':')[0]===secondaryFloors[0].split(':')[0]&&primaryFloors[0]!==secondaryFloors[0]&&!unspecifiedBasement(primaryFloors[0],secondaryFloors[0]))status='conflicting_floor';
 else if(primaryIds.length===1&&secondaryIds.length===1&&primaryIds[0]===secondaryIds[0]&&primaryFloors.length<=1&&secondaryFloors.length<=1)status='same_id_candidate';
 return {status,primaryIds,secondaryIds,primaryFloors,secondaryFloors};
}
export const pdfSheetPairingConflict=(pairing:PdfSheetPairing)=>pairing.status==='conflicting_id'||pairing.status==='conflicting_floor';
export function pdfSheetPairingReviewReady(pairing:PdfSheetPairing,note:string){return !pdfSheetPairingConflict(pairing)||Array.from(note.trim()).length>=10&&note.length<=500&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(note);}
export function pdfSheetPairingNote(pairing:PdfSheetPairing,note:string){
 if(!pdfSheetPairingReviewReady(pairing,note))throw new Error('Explain the conflicting drawing identity or floor before confirming this comparison.');
 return `Manual sheet/content review; bounded native text hints=${pairing.status}; ids=${pairing.primaryIds.join(',')||'unknown'} -> ${pairing.secondaryIds.join(',')||'unknown'}; floors=${pairing.primaryFloors.join(',')||'unknown'} -> ${pairing.secondaryFloors.join(',')||'unknown'}. ${pdfSheetPairingConflict(pairing)?'Operator exception: '+note.trim():'Page identity and floor/content correspondence explicitly checked.'}`.slice(0,1000);
}
