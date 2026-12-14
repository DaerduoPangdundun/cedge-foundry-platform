import type {CadDrawingDocument,CadDrawingEntity,CadDrawingPoint} from './cadDrawingDocument';
import type {CadSymbolDefinition,CadSymbolLibrary} from '#shared/cad-symbol-library';

/** The first member is the unique instance key. Geometry lives in the drawing,
 * not in a mutable catalogue. A port follows the start of its referenced line. */
export type CadDrawingBlock={
 library:string;revision:number;symbol:string;members:string[];ports:Record<string,string>;
};
export type CadBlockStamp={
 library:string;revision:number;definition:CadSymbolDefinition;scale:number;turns:number;
};
export type CadDrawingToolContext={
 readonly document:CadDrawingDocument;
 seedEmpty?:(drawing:CadDrawingDocument,label:string)=>boolean;
};
export type CadBlockInsert=(stamp?:CadBlockStamp)=>boolean;
export function cadBlockStamp(pack:CadSymbolLibrary,definition:CadSymbolDefinition,scale=1,turns=0):CadBlockStamp {
 if(!pack.symbols.includes(definition)||!Number.isFinite(scale)||scale<0.01||scale>10000||!Number.isInteger(turns)||turns<0||turns>3)throw Error('Invalid block placement');
 return {library:pack.id,revision:pack.revision,definition,scale,turns};
}

export function cadReadBlocks(raw:unknown,entities:Map<string,CadDrawingEntity>):CadDrawingBlock[]{
 if(!Array.isArray(raw)||raw.length>entities.size)throw Error('Invalid block list');
 const used=new Set<string>(),key=(s:unknown)=>typeof s==='string'&&/^[a-z][a-z0-9.-]{0,47}$/.test(s);
 return Array.from(raw,(b:CadDrawingBlock)=>{
  if(!b||Object.keys(b).length!==5||!key(b.library)||!key(b.symbol)||!Number.isSafeInteger(b.revision)||b.revision<1||
    !Array.isArray(b.members)||!b.members.length||b.members.length>128||!b.ports||typeof b.ports!=='object'||Array.isArray(b.ports))throw Error('Invalid drawing block');
  const ids=new Set(b.members),layer=entities.get(b.members[0]!)?.layerId;
  for(const id of b.members){
   const entity=entities.get(id);
   if(!entity||used.has(id)||entity.layerId!==layer||entity.kind!=='line'&&entity.kind!=='circle')throw Error('Invalid or shared block member');
   used.add(id);
  }
  const ports=Object.entries(b.ports);
  if(!ports.length||ports.length>32||new Set(Object.values(b.ports)).size!==ports.length||
     ports.some(([name,id])=>!/^[a-z0-9][a-z0-9_.-]{0,23}$/i.test(name)||!ids.has(id)||entities.get(id)?.kind!=='line'))throw Error('Invalid block port');
  return {...b,members:[...b.members],ports:{...b.ports}};
 });
}

function blockOffset(stamp:CadBlockStamp,x:number,y:number):CadDrawingPoint{
 for(let i=0;i<stamp.turns;i++)[x,y]=[y,-x];
 const unit=stamp.scale/1000;
 return [x*unit,y*unit];
}

/** Align a defined port to a real vertex before considering snaps at the insertion origin.
 * Keep the block rigid. A nearby endpoint does not imply a logical connection. */
export function cadBlockVertexSnap(stamp:CadBlockStamp,base:CadDrawingPoint,tolerance:number,
 vertices:(near:CadDrawingPoint)=>readonly {point:CadDrawingPoint}[]){
 let best:{base:CadDrawingPoint;point:CadDrawingPoint;port:string}|undefined;
 let gap=tolerance;
 for(const [port,i] of Object.entries(stamp.definition.ports)){
  const [x,y]=stamp.definition.lines[i]!;
  const [dx,dy]=blockOffset(stamp,x,y);
  const near:CadDrawingPoint=[base[0]+dx,base[1]+dy];
  for(const {point} of vertices(near)){
   const distance=Math.hypot(near[0]-point[0],near[1]-point[1]);
   if(distance>gap||best&&distance===gap)continue;
   best={base:[point[0]-dx,point[1]-dy],point,port};
   if(distance===0)return best;
   gap=distance;
  }
 }
 return best;
}

export function cadInsertBlock(doc:CadDrawingDocument,layerId:string,base:CadDrawingPoint,stamp:CadBlockStamp,zh:boolean){
 const layer=doc.layers.find(l=>l.id===layerId);
 if(!layer?.visible||layer.locked)throw Error(zh?'请选择可见且未锁定的图层':'Choose a visible, unlocked layer');
 const {definition:s,library,revision}=stamp;
 const name=s.prefix+' · '+(zh?s.zh:s.en);
 const identity=()=>({id:'entity-'+crypto.randomUUID(),layerId,name});
 const point=(x:number,y:number):CadDrawingPoint=>{
  const [dx,dy]=blockOffset(stamp,x,y);
  return [base[0]+dx,base[1]+dy];
 };
 const group:CadDrawingEntity[]=[
  ...s.lines.map(([a,b,c,d])=>({...identity(),kind:'line' as const,start:point(a,b),end:point(c,d)})),
  ...s.circles.map(([x,y,r])=>({...identity(),kind:'circle' as const,center:point(x,y),radius:r*(stamp.scale/1000)})),
 ];
 const members=group.map(e=>e.id);
 const ports=Object.fromEntries(Object.entries(s.ports).map(([key,i])=>[key,members[i]!]));
 const block={library,revision,symbol:s.key,members,ports};
 return {block,name,document:{...doc,entities:[...doc.entities,...group],blocks:[...doc.blocks??[],block]}};
}

export function cadCopyBlocks(blocks:CadDrawingBlock[]|undefined,ids:Map<string,string>):CadDrawingBlock[]{
 return (blocks??[]).filter(b=>ids.has(b.members[0]!)).map(b=>({...b,members:b.members.map(id=>ids.get(id)!),
  ports:Object.fromEntries(Object.entries(b.ports).map(([name,id])=>[name,ids.get(id)!]))}));
}

/** Expand object/box picks. Subtracting a member removes the complete instance. */
export function cadBlockPick(blocks:CadDrawingBlock[]|undefined,next:string[],previous?:readonly string[]){
 if(!blocks?.length)return next;
 const selected=new Set(next),before=new Set(previous);
 for(const {members} of blocks){
  if(!members.some(id=>selected.has(id)))continue;
  const remove=members.some(id=>before.has(id)&&!selected.has(id));
  for(const id of members)if(remove)selected.delete(id);else selected.add(id);
 }
 return Array.from(selected);
}
