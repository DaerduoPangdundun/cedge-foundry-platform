import type {CadDxfTextWriter} from '#shared/cad-text-dxf-writer';
import type {CadDrawingEntity} from './cadDrawingDocument';

type PointEntity=Extract<CadDrawingEntity,{kind:'point'}>;
type PointWriter=Pick<CadDxfTextWriter,'entities'|'origin'|'worldNumber'|'handle'|'common'|'table'|'section'|'allocateBlockName'>;
const pair=(code:number,value:number|string):[number,string]=>[code,String(Object.is(value,-0)?0:value)];
const position=(x:number,y:number,z:number):[number,string][]=>[pair(10,x),pair(20,y),pair(30,z)];
function needsLayer(a:number,b:number):boolean{
 const sum=a+b,part=sum-a;
 return !Number.isFinite(sum)||(a-(sum-part))+(b-part)!==0;
}

/** Retain local displacement separately when WCS addition loses a nonzero residual. */
export function cadDrawingAppendPointDxf(entity:PointEntity,layer:string,writer:PointWriter):void{
 const [x,y]=entity.position;
 if(!needsLayer(writer.origin[0],x)&&!needsLayer(writer.origin[1],y)){
  writer.entities.push(...writer.common('POINT',layer),pair(100,'AcDbPoint'),...position(writer.worldNumber(x,0),writer.worldNumber(y,1),writer.origin[2]));
  return;
 }
 const recordOwner=writer.table('BLOCK_RECORD',[]),owner=writer.handle(),name=writer.allocateBlockName('CEDGE_POINT_'+owner);
 writer.table('BLOCK_RECORD',[[pair(0,'BLOCK_RECORD'),pair(5,owner),pair(330,recordOwner),pair(100,'AcDbSymbolTableRecord'),pair(100,'AcDbBlockTableRecord'),pair(2,name)]]);
 writer.section('BLOCKS').push(
  ...writer.common('BLOCK',layer,writer.handle(),owner),pair(100,'AcDbBlockBegin'),pair(2,name),pair(70,0),...position(0,0,0),pair(3,name),pair(1,''),
  ...writer.common('POINT',layer,writer.handle(),owner),pair(100,'AcDbPoint'),...position(x,y,0),
  ...writer.common('ENDBLK',layer,writer.handle(),owner),pair(100,'AcDbBlockEnd')
 );
 writer.entities.push(...writer.common('INSERT',layer),pair(100,'AcDbBlockReference'),pair(2,name),...position(...writer.origin),pair(41,1),pair(42,1),pair(43,1),pair(50,0));
}
