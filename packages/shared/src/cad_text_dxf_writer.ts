import {cadDxfLiteralText,cadDxfTextFrame,type CadDxfTextGeometry} from './cad_text_dxf.js';

export type CadDxfPair = [number,string];
export type CadDxfTextWriter = {
  entities:CadDxfPair[];
  origin:readonly [number,number,number];
  worldNumber:(value:number,axis:0|1)=>number;
  handle:()=>string;
  common:(kind:string,layer:string,id?:string,owner?:string)=>CadDxfPair[];
  textStyle:()=>string;
  table:(name:string,records:CadDxfPair[][])=>string;
  section:(name:'BLOCKS')=>CadDxfPair[];
  allocateBlockName:(stem:string)=>string;
};
export type CadDxfTextBlockPlan = {
  name:string;ownerHandle:string;beginHandle:string;endHandle:string;entityHandle:string;
};
export type CadDxfTextInsertPlan = {
  handle:string;ownerHandle?:string;blockName:string;childHandle:string;
  anchor:[number,number,number];scaleX:number;scaleY:number;scaleZ:number;rotationDeg:number;
};
export type CadDxfTextPlan = {
  rootHandle:string;textHandle:string;textEntityType:'TEXT'|'MTEXT';
  textPlacement:CadDxfTextPlacement;encodedText:string;
  blocks:CadDxfTextBlockPlan[];
  inserts:CadDxfTextInsertPlan[];
  /** Entity-record handles in allocation order, including BLOCK and ENDBLK.
   * Symbol-table records remain owned by the caller's table/style callbacks. */
  physicalHandles:string[];
};
type TextPlacement={owner?:string;height:number;anchor:[number,number,number];widthFactor:number;degrees:number;multiline:boolean;referenceWidth:number;attachment?:number};
export type CadDxfTextPlacement=TextPlacement&{horizontalAlign:number;verticalAlign:number};
const p=(code:number,value:number|string):CadDxfPair=>[code,String(Object.is(value,-0)?0:value)];
const xy=(code:number,point:readonly [number,number],elevation=0):CadDxfPair[]=>[p(code,point[0]),p(code+10,point[1]),p(code+20,elevation)];

/** Append one logical plain-text object to caller-owned DXF sections. Handle
 * allocation, symbol tables and layers stay with the surrounding exporter. */
export function cadAppendDxfText(entity:CadDxfTextGeometry,layer:string,writer:CadDxfTextWriter):CadDxfTextPlan {
  const {entities,origin,worldNumber,handle,textStyle,table,section,allocateBlockName}=writer;
  const physicalHandles:string[]=[],blockPlans:CadDxfTextBlockPlan[]=[],insertPlans:CadDxfTextInsertPlan[]=[];
  let textHandle='',textEntityType:'TEXT'|'MTEXT'='TEXT',textPlacement!:CadDxfTextPlacement,encodedText='';
  function common(kind:string,id?:string,owner?:string):CadDxfPair[] {
    const pairs=writer.common(kind,layer,id,owner),recordHandle=pairs.find(([code])=>code===5)?.[1];
    if(!recordHandle)throw Error('DXF text entity records require a handle');
    physicalHandles.push(recordHandle);
    if(kind==='TEXT'||kind==='MTEXT'){textHandle=recordHandle;textEntityType=kind;}
    return pairs;
  }
  function textPairs(placement:TextPlacement):CadDxfPair[] {
    const encoded=cadDxfLiteralText(entity.text,placement.multiline),position=[p(10,placement.anchor[0]),p(20,placement.anchor[1]),p(30,placement.anchor[2])];
    const attachment=placement.attachment??1;
    textPlacement={...placement,anchor:[...placement.anchor],horizontalAlign:placement.multiline?(attachment-1)%3:entity.horizontalAlign??0,verticalAlign:placement.multiline?3-Math.floor((attachment-1)/3):entity.verticalAlign??0};encodedText=encoded;
    if(!placement.multiline){
      return [...common('TEXT',handle(),placement.owner),p(100,'AcDbText'),...position,p(40,placement.height),p(1,encoded),p(50,placement.degrees),p(41,placement.widthFactor),p(51,0),p(7,textStyle()),p(71,0),p(72,entity.horizontalAlign??0),...position.map(([code,value])=>p(code+1,value)),p(100,'AcDbText'),p(73,entity.verticalAlign??0)];
    }
    const characters=Array.from(encoded),chunks:string[]=[];
    for(let offset=0;offset<characters.length;offset+=250)chunks.push(characters.slice(offset,offset+250).join(''));
    if(characters.length%250===0)chunks.push('');
    return [...common('MTEXT',handle(),placement.owner),p(100,'AcDbMText'),...position,p(40,placement.height),p(41,placement.referenceWidth),p(71,placement.attachment??1),p(72,1),p(7,textStyle()),p(11,1),p(21,0),p(31,0),...chunks.map((chunk,index)=>p(index===chunks.length-1?1:3,chunk))];
  }
  function insert(block:CadDxfTextBlockPlan,id?:string,owner?:string):CadDxfPair[] {
    const pairs=common('INSERT',id,owner),insertHandle=physicalHandles[physicalHandles.length-1]!;
    insertPlans.push({handle:insertHandle,...(owner?{ownerHandle:owner}:{}),blockName:block.name,childHandle:block.entityHandle,anchor:[0,0,0],scaleX:1,scaleY:1,scaleZ:1,rotationDeg:0});
    return pairs;
  }
  function captureInsertPlacement(pairs:CadDxfPair[]):void {
    const plan=insertPlans[insertPlans.length-1]!,value=(code:number)=>Number(pairs.find(([key])=>key===code)![1]);
    plan.anchor=[value(10),value(20),value(30)];plan.scaleX=value(41);plan.scaleY=value(42);plan.scaleZ=value(43);plan.rotationDeg=value(50);
  }
  const multiline=entity.text.includes('\n')||(entity.referenceWidth??0)>0||entity.attachmentPoint!==undefined;
  const xLength=Math.hypot(...entity.xAxis),yLength=Math.hypot(...entity.yAxis),determinant=entity.xAxis[0]*entity.yAxis[1]-entity.xAxis[1]*entity.yAxis[0];
  const widthFactors=[(entity.widthFactor??1)*xLength/yLength,(entity.widthFactor??1)*(xLength/yLength)];
  const widthFactor=widthFactors.find(value=>Number.isFinite(value)&&value>0),height=entity.height*yLength;
  if(!multiline&&determinant>0&&entity.xAxis[0]*entity.yAxis[0]+entity.xAxis[1]*entity.yAxis[1]===0&&widthFactor!==undefined&&Number.isFinite(height)&&height>0){
    entities.push(...textPairs({height,widthFactor,degrees:Math.atan2(entity.xAxis[1],entity.xAxis[0])*180/Math.PI,anchor:[worldNumber(entity.anchor[0],0),worldNumber(entity.anchor[1],1),origin[2]],multiline:false,referenceWidth:0}));
    return {rootHandle:textHandle,textHandle,textEntityType,textPlacement,encodedText,blocks:blockPlans,inserts:insertPlans,physicalHandles};
  }
  const frame=cadDxfTextFrame(entity),blocks=section('BLOCKS'),blockOwner=table('BLOCK_RECORD',[]);
  function block(content:(owner:string)=>CadDxfPair[]):CadDxfTextBlockPlan {
    const owner=handle(),name=allocateBlockName('CEDGE_TEXT_'+owner),start=physicalHandles.length;
    table('BLOCK_RECORD',[[p(0,'BLOCK_RECORD'),p(5,owner),p(330,blockOwner),p(100,'AcDbSymbolTableRecord'),p(100,'AcDbBlockTableRecord'),p(2,name)]]);
    blocks.push(...common('BLOCK',handle(),owner),p(100,'AcDbBlockBegin'),p(2,name),p(70,0),...xy(10,[0,0]),p(3,name),p(1,''),...content(owner),...common('ENDBLK',handle(),owner),p(100,'AcDbBlockEnd'));
    const plan={name,ownerHandle:owner,beginHandle:physicalHandles[start]!,endHandle:physicalHandles[physicalHandles.length-1]!,entityHandle:physicalHandles[start+1]!};
    blockPlans.push(plan);return plan;
  }
  const horizontal=entity.horizontalAlign??0,vertical=entity.verticalAlign??0;
  const attachment=entity.attachmentPoint??(horizontal===2?3:horizontal===1||horizontal===4?2:1);
  const baseline=vertical===3?1:vertical===2||horizontal===4?.35:0;
  const localY=multiline&&entity.attachmentPoint===undefined?frame.height*(.8+baseline):0;
  const inner=block(owner=>textPairs({owner,height:frame.height,widthFactor:1,degrees:0,anchor:[0,localY,0],multiline,referenceWidth:frame.referenceWidth,attachment}));
  const outer=block(owner=>{
    const pairs=[...insert(inner,handle(),owner),p(100,'AcDbBlockReference'),p(2,inner.name),...xy(10,[0,0]),p(41,1),p(42,1),p(43,1),p(50,frame.innerDegrees)];
    captureInsertPlacement(pairs);return pairs;
  });
  const rootStart=entities.length;
  entities.push(...insert(outer),p(100,'AcDbBlockReference'),p(2,outer.name),...xy(10,[worldNumber(entity.anchor[0],0),worldNumber(entity.anchor[1],1)],origin[2]),p(41,frame.scaleX),p(42,frame.scaleY),p(43,1),p(50,frame.outerDegrees));
  captureInsertPlacement(entities.slice(rootStart));
  return {rootHandle:insertPlans[insertPlans.length-1]!.handle,textHandle,textEntityType,textPlacement,encodedText,blocks:blockPlans,inserts:insertPlans,physicalHandles};
}
