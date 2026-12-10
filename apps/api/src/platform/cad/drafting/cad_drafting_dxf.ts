import {cadRegionExactScalarMath as exact} from '@foundry-platform/shared/cad-region';
import {draftSplineMeasurement,draftSplineFlags} from './cad_drafting_spline.js';
import {createHash} from 'node:crypto';
import {cadValidateDxfTextGeometry,type CadDxfTextGeometry} from '@foundry-platform/shared/cad-text-dxf';
import {cadAppendDxfText,type CadDxfPair,type CadDxfTextPlan} from '@foundry-platform/shared/cad-text-dxf-writer';
import {PlatformOperationError} from '../../operations/platform_operation_registry.js';
import {CAD_DRAFTING_LIMITS,cadDraftingCreateSchema,type CadDraftingCreateInput,type CadDraftingEntity} from './cad_drafting_contract.js';

export type CadDraftingPhysicalEntity={handle:string;entityType:string;layer:string;containerType:'layout'|'block';containerName:string};
export type CadDraftingTextPlan={id:string;layer:string;geometry:CadDxfTextGeometry;plan:CadDxfTextPlan};
type DraftingRow={id:string;handle:string;entityType:string;layer:string;length:number;area:number|null;rootHandle?:string;referenceAreaErrorEstimate?:number};
const fail=(message:string):never=>{throw new PlatformOperationError('cad_drafting_invalid',message,400);};
const distance=(a:number[],b:number[])=>Math.hypot(a[0]!-b[0]!,a[1]!-b[1]!);
const cross=(a:number[],b:number[],c:number[])=> (b[0]!-a[0]!)*(c[1]!-a[1]!)-(b[1]!-a[1]!)*(c[0]!-a[0]!);
function intersects(a:number[],b:number[],c:number[],d:number[]){
  const on=(p:number[],q:number[],r:number[])=>cross(p,q,r)===0&&r[0]!>=Math.min(p[0]!,q[0]!)&&r[0]!<=Math.max(p[0]!,q[0]!)&&r[1]!>=Math.min(p[1]!,q[1]!)&&r[1]!<=Math.max(p[1]!,q[1]!);
  const u=cross(a,b,c),v=cross(a,b,d),w=cross(c,d,a),x=cross(c,d,b);
  return (u>0&&v<0||u<0&&v>0)&&(w>0&&x<0||w<0&&x>0)||on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b);
}
export function draftEntityMeasurement(entity:CadDraftingEntity){
  if(entity.kind==='text')return {length:0,area:null};
  if(entity.kind==='spline')return draftSplineMeasurement(entity);
  if(entity.kind==='line')return {length:distance(entity.start,entity.end),area:null};
  if(entity.kind==='circle')return {length:2*Math.PI*entity.radius,area:Math.PI*entity.radius**2};
  if(entity.kind==='arc'){
    const sweep=entity.endAngleDegrees-entity.startAngleDegrees;
    return {length:(sweep<0?sweep+360:sweep)*Math.PI/180*entity.radius,area:null};
  }
  let length=0,twiceArea=exact.source(0);const n=entity.points.length;
  for(let i=0;i<(entity.closed?n:n-1);i++){
    const a=entity.points[i]!,b=entity.points[(i+1)%n]!;length+=distance(a,b);
    if(entity.closed)twiceArea=exact.add(twiceArea,exact.subtract(
      exact.multiply(exact.source(a[0]!),exact.source(b[1]!)),
      exact.multiply(exact.source(b[0]!),exact.source(a[1]!))));
  }
  return {length,area:entity.closed?Math.abs(exact.number(exact.divide(twiceArea,exact.source(2)))):null};
}
export function compileDraftingDxf(value:unknown){
  const parsed=cadDraftingCreateSchema.safeParse(value);if(!parsed.success)return fail('Invalid bounded 2D drafting document.');
  const input:CadDraftingCreateInput=parsed.data;
  if(Buffer.byteLength(JSON.stringify(input),'utf8')>CAD_DRAFTING_LIMITS.inputBytes)return fail('Drawing input exceeds its bounded document budget.');
  if(new Set(input.layers).size!==input.layers.length||new Set(input.entities.map(e=>e.id)).size!==input.entities.length)return fail('Drawing layer and entity IDs must be unique.');
  const textGeometry=new Map<string,CadDxfTextGeometry>();
  for(const e of input.entities){
    if(!input.layers.includes(e.layer))return fail('Every entity must reference a declared layer.');
    if(e.kind==='text'){
      try{textGeometry.set(e.id,cadValidateDxfTextGeometry(e));}
      catch{return fail('Invalid plain text content, height, alignment or affine basis.');}
    }
    if(e.kind==='line'&&distance(e.start,e.end)<.000001||e.kind==='arc'&&e.startAngleDegrees===e.endAngleDegrees)return fail('Drawing edges must have nonzero length.');
    if(e.kind==='polyline'){
      if(e.closed&&e.points.length<3)return fail('A closed boundary requires at least three vertices.');
      const n=e.points.length,edges=e.closed?n:n-1;
      for(let i=0;i<edges;i++)if(distance(e.points[i]!,e.points[(i+1)%n]!)<.000001)return fail('Polyline edges must have nonzero length.');
      if(e.closed){
        if(draftEntityMeasurement(e).area!<.000000000001)return fail('Closed boundary area must be nonzero.');
        for(let i=0;i<n;i++)for(let j=i+1;j<n;j++)if(j!==i+1&&!(i===0&&j===n-1)&&intersects(e.points[i]!,e.points[(i+1)%n]!,e.points[j]!,e.points[(j+1)%n]!))return fail('Closed boundaries must not intersect themselves.');
      }
    }
  }
  const sections=new Map<string,CadDxfPair[]>([['HEADER',[]],['TABLES',[]],['ENTITIES',[]]]);
  const p=(code:number,v:string|number):CadDxfPair=>[code,String(Object.is(v,-0)?0:v)];
  let active=sections.get('HEADER')!;
  const pair=(code:number,v:string|number)=>active.push(p(code,v));
  pair(9,'$ACADVER');pair(1,'AC1024');pair(9,'$INSUNITS');pair(70,6);
  active=sections.get('TABLES')!;
  const layerTableHandle='10';
  pair(0,'TABLE');pair(2,'LAYER');pair(5,layerTableHandle);pair(100,'AcDbSymbolTable');pair(70,input.layers.length);
  input.layers.forEach((layer,i)=>{pair(0,'LAYER');pair(5,(0x20+i).toString(16).toUpperCase());pair(330,layerTableHandle);pair(100,'AcDbSymbolTableRecord');pair(100,'AcDbLayerTableRecord');pair(2,layer);pair(70,0);pair(62,7);pair(6,'CONTINUOUS');});pair(0,'ENDTAB');
  active=sections.get('ENTITIES')!;
  // Logical geometry handles remain identical to the existing four-kind export.
  // Text-owned symbols and block records use a disjoint allocation range.
  let nextHandle=0x100+input.entities.length;
  const handle=()=> (nextHandle++).toString(16).toUpperCase();
  const common=(kind:string,layer:string,id=handle(),owner?:string):CadDxfPair[]=>[
    p(0,kind),p(5,id),...(owner?[p(330,owner)]:[]),p(100,'AcDbEntity'),p(8,layer)
  ];
  const tables=new Map<string,{owner:string;records:CadDxfPair[][]}>();
  const table=(name:string,records:CadDxfPair[][])=>{
    let value=tables.get(name);
    if(!value){value={owner:handle(),records:[]};tables.set(name,value);}
    value.records.push(...records);
    return value.owner;
  };
  let textStyleName:string|undefined;
  const textStyle=()=>{
    if(textStyleName)return textStyleName;
    const name='CEDGE_TEXT',owner=table('STYLE',[]);
    table('STYLE',[[p(0,'STYLE'),p(5,handle()),p(330,owner),p(100,'AcDbSymbolTableRecord'),p(100,'AcDbTextStyleTableRecord'),p(2,name),p(70,0),p(40,0),p(41,1),p(50,0),p(71,0),p(42,.2),p(3,'arial.ttf'),p(4,'')]]);
    textStyleName=name;return name;
  };
  const blockNames=new Set<string>();
  const allocateBlockName=(stem:string)=>{
    let name=stem,suffix=1;
    while(blockNames.has(name.toUpperCase()))name=stem+'_'+suffix++;
    blockNames.add(name.toUpperCase());return name;
  };
  const nativeRows:CadDraftingPhysicalEntity[]=[],rootRows:CadDraftingPhysicalEntity[]=[],textPlans:CadDraftingTextPlan[]=[];
  const rows:DraftingRow[]=input.entities.map((e,i)=>{
    if(e.kind==='text'){
      const geometry=textGeometry.get(e.id)!;
      let plan:CadDxfTextPlan;
      try{
        plan=cadAppendDxfText(geometry,e.layer,{
          entities:active,origin:[0,0,0],worldNumber:value=>value,handle,common,textStyle,table,allocateBlockName,
          section:name=>{let records=sections.get(name);if(!records){records=[];sections.set(name,records);}return records;}
        });
      }catch{return fail('Text affine placement cannot be represented reliably in DXF.');}
      textPlans.push({id:e.id,layer:e.layer,geometry,plan});
      const textBlock=plan.blocks.find(block=>block.entityHandle===plan.textHandle);
      const leaf:CadDraftingPhysicalEntity={handle:plan.textHandle,entityType:plan.textEntityType,layer:e.layer,containerType:textBlock?'block':'layout',containerName:textBlock?.name??'Model'};
      nativeRows.push(leaf);
      for(const insert of plan.inserts){
        const container=plan.blocks.find(block=>block.entityHandle===insert.handle);
        nativeRows.push({handle:insert.handle,entityType:'INSERT',layer:e.layer,containerType:container?'block':'layout',containerName:container?.name??'Model'});
      }
      const root=nativeRows.find(row=>row.handle===plan.rootHandle)!;
      rootRows.push(root);
      return {id:e.id,handle:plan.textHandle,rootHandle:plan.rootHandle,entityType:plan.textEntityType,layer:e.layer,length:0,area:null};
    }
    const logicalHandle=(0x100+i).toString(16).toUpperCase();
    const entityType={line:'LINE',polyline:'LWPOLYLINE',arc:'ARC',circle:'CIRCLE',spline:'SPLINE'}[e.kind];
    active.push(...common(entityType,e.layer,logicalHandle));
    const xyz=(code:number,point:number[])=>{pair(code,point[0]!);pair(code+10,point[1]!);pair(code+20,0);};
    if(e.kind==='line'){pair(100,'AcDbLine');xyz(10,e.start);xyz(11,e.end);}
    else if(e.kind==='polyline'){pair(100,'AcDbPolyline');pair(90,e.points.length);pair(70,e.closed?1:0);for(const point of e.points){pair(10,point[0]!);pair(20,point[1]!);}}
    else if(e.kind==='spline'){
      pair(100,'AcDbSpline');pair(210,0);pair(220,0);pair(230,1);
      pair(70,draftSplineFlags(e));pair(71,e.degree);pair(72,e.knots.length);pair(73,e.controlPoints.length);pair(74,0);
      for(const knot of e.knots)pair(40,knot);
      for(const weight of e.weights??[])pair(41,weight);
      for(const point of e.controlPoints)xyz(10,point);
    }
    else{pair(100,'AcDbCircle');xyz(10,e.center);pair(40,e.radius);if(e.kind==='arc'){pair(100,'AcDbArc');pair(50,e.startAngleDegrees);pair(51,e.endAngleDegrees);}}
    const native={handle:logicalHandle,entityType,layer:e.layer,containerType:'layout' as const,containerName:'Model'};
    nativeRows.push(native);rootRows.push(native);
    return {id:e.id,handle:logicalHandle,entityType,layer:e.layer,...draftEntityMeasurement(e)};
  });
  for(const [name,value] of tables){
    sections.get('TABLES')!.push(p(0,'TABLE'),p(2,name),p(5,value.owner),p(100,'AcDbSymbolTable'),p(70,value.records.length),...value.records.flat(),p(0,'ENDTAB'));
  }
  const lines:string[]=[];
  for(const [name,records] of sections)lines.push('0','SECTION','2',name,...records.flatMap(([code,value])=>[String(code),value]),'0','ENDSEC');
  lines.push('0','EOF');
  const content=lines.join('\n')+'\n',bytes=Buffer.from(content,'utf8');
  if(bytes.length>CAD_DRAFTING_LIMITS.artifactBytes)return fail('Generated drawing exceeds its bounded export budget.');
  if(nativeRows.length>CAD_DRAFTING_LIMITS.nativeEntities)return fail('Generated drawing exceeds its native entity budget.');
  return {input,bytes,content,sha256:createHash('sha256').update(bytes).digest('hex'),rows,nativeRows,rootRows,textPlans};
}
