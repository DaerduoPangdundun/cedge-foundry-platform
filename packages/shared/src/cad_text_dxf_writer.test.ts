import assert from 'node:assert/strict';
import {it} from 'node:test';
import {cadAppendDxfText,type CadDxfPair,type CadDxfTextWriter} from './cad_text_dxf_writer.js';
import {cadDxfLiteralText,type CadDxfTextGeometry} from './cad_text_dxf.js';

const p=(code:number,value:string|number):CadDxfPair=>[code,String(Object.is(value,-0)?0:value)];
function fixture(changes:Partial<CadDxfTextGeometry>={}):CadDxfTextGeometry{return {text:'Plain 中文 %%c \\P',anchor:[2,3],height:.2,xAxis:[1,0],yAxis:[0,1],...changes};}
function context(){
 let next=0x100;
 const allocated:string[]=[],entities:CadDxfPair[]=[],blocks:CadDxfPair[]=[],tables=new Map<string,{owner:string;records:CadDxfPair[][]}>(),symbols=new Set<string>();
 const handle=()=>{const value=(next++).toString(16).toUpperCase();allocated.push(value);return value;};
 const writer:CadDxfTextWriter={entities,origin:[10,20,30],worldNumber:(value,axis)=>value+[10,20][axis]!,handle,
  common:(kind,layer,id=handle(),owner)=>[p(0,kind),p(5,id),...(owner?[p(330,owner)]:[]),p(100,'AcDbEntity'),p(8,layer)],
  textStyle:()=> 'TEST_FONT',
  table:(name,records)=>{let table=tables.get(name);if(!table){table={owner:handle(),records:[]};tables.set(name,table);}table.records.push(...records);return table.owner;},
  section:()=>blocks,
  allocateBlockName:stem=>{let name=stem,suffix=1;while(symbols.has(name.toUpperCase()))name=stem+'_'+suffix++;symbols.add(name.toUpperCase());return name;}
 };
 return {writer,allocated,entities,blocks,tables,symbols};
}
function records(pairs:CadDxfPair[]):CadDxfPair[][]{
 const result:CadDxfPair[][]=[];let current:CadDxfPair[]=[];
 for(const pair of pairs){if(pair[0]===0){if(current.length)result.push(current);current=[];}current.push(pair);}if(current.length)result.push(current);return result;
}
const value=(pairs:CadDxfPair[],code:number)=>pairs.find(([key])=>key===code)![1];

it('writes a direct TEXT through a plain callback context and returns its actual identity',()=>{
 const c=context(),source=fixture(),before=structuredClone(source),plan=cadAppendDxfText(source,'NOTES',c.writer);
 assert.deepEqual(plan.physicalHandles,['100']);assert.equal(plan.rootHandle,'100');assert.equal(plan.textHandle,'100');assert.equal(plan.textEntityType,'TEXT');assert.deepEqual(plan.blocks,[]);assert.deepEqual(plan.inserts,[]);
 assert.deepEqual(plan.textPlacement,{height:.2,widthFactor:1,degrees:0,anchor:[12,23,30],multiline:false,referenceWidth:0,horizontalAlign:0,verticalAlign:0});assert.equal(plan.encodedText,cadDxfLiteralText(source.text,false));assert.deepEqual(c.allocated,['100']);assert.deepEqual(source,before);
 assert.equal(value(c.entities,5),plan.textHandle);assert.equal(value(c.entities,1),plan.encodedText);assert.equal(value(c.entities,8),'NOTES');assert.equal(value(c.entities,7),'TEST_FONT');
});
it('returns exact nested block, INSERT and text associations in original allocation order',()=>{
 const c=context(),plan=cadAppendDxfText(fixture({xAxis:[1,2],yAxis:[3,-4]}),'NOTES',c.writer);
 assert.deepEqual(c.allocated,['100','101','102','103','104','105','106','107','108','109']);
 assert.deepEqual(plan.physicalHandles,['102','103','104','106','107','108','109']);assert.equal(plan.textHandle,'103');assert.equal(plan.rootHandle,'109');assert.equal(plan.blocks.length,2);assert.equal(plan.inserts.length,2);
 assert.deepEqual(plan.blocks.map(block=>[block.ownerHandle,block.beginHandle,block.endHandle,block.entityHandle]),[['101','102','104','103'],['105','106','108','107']]);
 assert.equal(plan.inserts[0]!.childHandle,plan.textHandle);assert.equal(plan.inserts[0]!.ownerHandle,plan.blocks[1]!.ownerHandle);assert.equal(plan.inserts[0]!.blockName,plan.blocks[0]!.name);assert.equal(plan.inserts[1]!.childHandle,plan.inserts[0]!.handle);assert.equal(plan.inserts[1]!.blockName,plan.blocks[1]!.name);assert.deepEqual(plan.inserts[1]!.anchor,[12,23,30]);
 const byHandle=new Map(records([...c.blocks,...c.entities]).map(record=>[value(record,5),record]));
 for(const insert of plan.inserts){const record=byHandle.get(insert.handle)!;assert.equal(value(record,2),insert.blockName);assert.deepEqual([10,20,30].map(code=>Number(value(record,code))),insert.anchor);assert.deepEqual([41,42,43,50].map(code=>Number(value(record,code))),[insert.scaleX,insert.scaleY,insert.scaleZ,insert.rotationDeg]);}
 const text=byHandle.get(plan.textHandle)!;assert.equal(Number(value(text,40)),plan.textPlacement.height);assert.equal(Number(value(text,41)),plan.textPlacement.widthFactor);assert.deepEqual([10,20,30].map(code=>Number(value(text,code))),plan.textPlacement.anchor);assert.equal(value(text,330),plan.textPlacement.owner);
});
it('keeps caller-owned block symbols unique and appends without changing prior pairs',()=>{
 const c=context();c.symbols.add('CEDGE_TEXT_101');c.entities.push(p(0,'POINT'),p(5,'F0'),p(10,123));const before=structuredClone(c.entities),plan=cadAppendDxfText(fixture({yAxis:[2,1]}),'NOTES',c.writer);
 assert.equal(plan.blocks[0]!.name,'CEDGE_TEXT_101_1');assert.deepEqual(c.entities.slice(0,before.length),before);assert.equal(c.symbols.has('CEDGE_TEXT_101_1'),true);assert.deepEqual(c.tables.get('BLOCK_RECORD')!.records.map(record=>value(record,5)),plan.blocks.map(block=>block.ownerHandle));
});
for(const attachment of [1,2,3,4,5,6,7,8,9] as const)it(`records emitted multiline placement for attachment ${attachment}`,()=>{
 const c=context(),source=fixture({text:'First\n第二行',referenceWidth:1.3,attachmentPoint:attachment,widthFactor:1.5,xAxis:[1,.2],yAxis:[2,1]}),plan=cadAppendDxfText(source,'NOTES',c.writer),text=records(c.blocks).find(record=>value(record,5)===plan.textHandle)!;
 assert.equal(plan.textEntityType,'MTEXT');assert.equal(plan.textPlacement.multiline,true);assert.equal(plan.textPlacement.attachment,attachment);assert.equal(plan.textPlacement.horizontalAlign,(attachment-1)%3);assert.equal(plan.textPlacement.verticalAlign,3-Math.floor((attachment-1)/3));assert.equal(Number(value(text,71)),attachment);assert.equal(Number(value(text,41)),plan.textPlacement.referenceWidth);assert.equal(text.filter(([code])=>code===1||code===3).map(([,raw])=>raw).join(''),plan.encodedText);
});
it('chunks only the DXF carrier and preserves Unicode scalars and literal whitespace',()=>{
 const c=context(),source=fixture({text:'  Leading  中文 😃 %%c \\P  \n  第二行  '+'A'.repeat(501),attachmentPoint:1}),plan=cadAppendDxfText(source,'NOTES',c.writer),text=records(c.blocks).find(record=>value(record,5)===plan.textHandle)!;
 const chunks=text.filter(([code])=>code===1||code===3);assert.ok(chunks.length>1);assert.equal(chunks.map(([,raw])=>raw).join(''),cadDxfLiteralText(source.text,true));assert.ok(chunks.slice(0,-1).every(([code,raw])=>code===3&&Array.from(raw).length===250));assert.equal(chunks[chunks.length-1]![0],1);assert.equal(plan.encodedText,cadDxfLiteralText(source.text,true));assert.ok(plan.encodedText.startsWith('  Leading  '));
});
