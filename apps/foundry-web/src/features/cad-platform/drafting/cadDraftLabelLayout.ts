import type {CadDraftAnnotation} from './cadDraftAnnotations';
import {cadAlignedDimensionGeometry,type CadDraftAlignedDimension} from './cadDraftDxfDimensions';
import type {CadDraftPath} from './cadDraftGeometry';
type Point=readonly[number,number];
export type CadLabelBox={x:number;y:number;width:number;height:number};
export type CadPlacedLabel={box:CadLabelBox;fontSize:number;lines:string[];leader?:{from:Point;to:Point};overlap:boolean;hidden?:boolean};
export type CadDraftLabelLayout={notes:Map<string,CadPlacedLabel>;dimensions:Map<number,CadPlacedLabel>;unresolved:number;workChecks:number};
const pad=3,gap=4;
const intersects=(a:CadLabelBox,b:CadLabelBox)=>a.x<b.x+b.width+gap&&a.x+a.width+gap>b.x&&a.y<b.y+b.height+gap&&a.y+a.height+gap>b.y;
const contains=(outer:CadLabelBox,inner:CadLabelBox)=>inner.x>=outer.x+2&&inner.y>=outer.y+2&&inner.x+inner.width<=outer.x+outer.width-2&&inner.y+inner.height<=outer.y+outer.height-2;
function textWidth(text:string,font:number){return Array.from(text).reduce((n,c)=>n+font*(c.codePointAt(0)!>=0x2e80?1.1:/[MW]/u.test(c)?1.1:/[mw]/u.test(c)?.95:/\s/u.test(c)?.5:.75),0);}
function wrap(text:string,font:number,width:number){
 const lines:string[]=[];
 for(const original of text.split(/\r?\n/u)){
  let line='';
  for(const token of original.match(/\S+|\s+/gu)??[]){
   if(!token.trim()){if(line)line+=token;continue;}
   if(textWidth(token,font)<=width){if(line&&textWidth(line+token,font)>width){lines.push(line.trimEnd());line='';}line+=token;continue;}
   if(line){lines.push(line.trimEnd());line='';}
   for(const c of token){if(line&&textWidth(line+c,font)>width){lines.push(line);line='';}line+=c;}
  }
  lines.push(line.trimEnd());
 }
 return lines;
}
function boxAt(anchor:Point,lines:string[],font:number,center=false):CadLabelBox{
 const width=Math.max(1,...lines.map(line=>textWidth(line,font)))+2*pad;
 return {x:anchor[0]-(center?width/2:pad),y:anchor[1]-font-pad,width,height:font*(1+(lines.length-1)*1.2)+2*pad};
}
/** Small spatial index, clipped to the viewport so far-away geometry cannot
 * allocate unbounded cells. Placement also has an explicit work budget. */
class Boxes{
 private cells=new Map<string,Set<CadLabelBox>>();
 constructor(private viewport:CadLabelBox){}
 private keys(box:CadLabelBox){const keys:string[]=[];for(let x=Math.floor(Math.max(this.viewport.x,box.x-gap)/64);x<=Math.floor(Math.min(this.viewport.x+this.viewport.width,box.x+box.width+gap)/64);x++)for(let y=Math.floor(Math.max(this.viewport.y,box.y-gap)/64);y<=Math.floor(Math.min(this.viewport.y+this.viewport.height,box.y+box.height+gap)/64);y++)keys.push(`${x},${y}`);return keys;}
 add(box:CadLabelBox){for(const key of this.keys(box)){let values=this.cells.get(key);if(!values){values=new Set();this.cells.set(key,values);}values.add(box);}}
 near(box:CadLabelBox){const result=new Set<CadLabelBox>();for(const key of this.keys(box))for(const item of this.cells.get(key)??[])result.add(item);return result;}
}
export function cadDraftLabelLayout({annotations,dimensions,automaticDimensionStart,paths,size,screen,insets}:{annotations:readonly CadDraftAnnotation[];dimensions:readonly CadDraftAlignedDimension[];automaticDimensionStart?:number;paths:readonly CadDraftPath[];size:Point;screen:(point:Point)=>Point;insets?:Partial<Record<'top'|'bottom'|'left'|'right',number>>}):CadDraftLabelLayout{
 const result:CadDraftLabelLayout={notes:new Map(),dimensions:new Map(),unresolved:0,workChecks:0};
 const automatic=(note:CadDraftAnnotation)=>note.layer==='CEDGE_QUANTITY_LABEL'&&note.id.startsWith('cad-auto-');
 const start=automaticDimensionStart===undefined?dimensions.length:Math.max(0,Math.min(dimensions.length,automaticDimensionStart));
 if(start===dimensions.length&&!annotations.some(automatic))return result;
 const w=Number.isFinite(size[0])?Math.max(1,size[0]):1,h=Number.isFinite(size[1])?Math.max(1,size[1]):1,margin=(value:number|undefined,fallback:number)=>value!==undefined&&Number.isFinite(value)?Math.max(0,value):fallback;
 const pair=(a:number,b:number,total:number,minimum:number):[number,number]=>{const available=total-Math.min(minimum,total),factor=a+b>available?available/(a+b):1;return [a*factor,b*factor];};
 const [left,right]=pair(margin(insets?.left,w>160?56:8),margin(insets?.right,8),w,80),[top,bottom]=pair(margin(insets?.top,8),margin(insets?.bottom,8),h,24);
 const viewport:CadLabelBox={x:left,y:top,width:Math.max(1,w-left-right),height:Math.max(1,h-top-bottom)},visible:CadLabelBox={x:0,y:0,width:w,height:h},occupied=new Boxes(viewport),geometry=new Boxes(viewport),bounds=new Map<string,CadLabelBox>(),budget=500000;
 const clamp=(box:CadLabelBox):CadLabelBox=>({...box,x:Math.max(viewport.x,Math.min(box.x,viewport.x+viewport.width-box.width)),y:Math.max(viewport.y,Math.min(box.y,viewport.y+viewport.height-box.height))});
 for(const path of paths){const points=path.footprint.map(screen);if(!points.length)continue;const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);const box={x:Math.min(...xs),y:Math.min(...ys),width:Math.max(...xs)-Math.min(...xs),height:Math.max(...ys)-Math.min(...ys)};bounds.set(path.component.id,box);geometry.add(box);}
 function cost(box:CadLabelBox,index:Boxes){let value=0;for(const other of index.near(box)){if(result.workChecks>=budget)return Infinity;result.workChecks++;if(intersects(box,other))value++;}return value;}
 function place(anchor:Point,preferred:CadLabelBox,fontSize:number,lines:string[],candidates:CadLabelBox[],own?:CadLabelBox,avoidGeometry=false):CadPlacedLabel{
  let chosen=clamp(preferred),best=Infinity;
  for(const raw of candidates){if(result.workChecks>=budget)break;const box=clamp(raw);if(box.width>viewport.width||box.height>viewport.height)continue;const score=cost(box,occupied)+(avoidGeometry&&!(own&&contains(own,box))?cost(box,geometry)*2:0);if(score<best){best=score;chosen=box;}if(score===0)break;}
  const overlap=best!==0;if(overlap)result.unresolved++;occupied.add(chosen);
  const moved=Math.abs(chosen.x-preferred.x)>1||Math.abs(chosen.y-preferred.y)>1;
  const to:Point=[Math.max(chosen.x,Math.min(anchor[0],chosen.x+chosen.width)),Math.max(chosen.y,Math.min(anchor[1],chosen.y+chosen.height))];
  return {box:chosen,fontSize,lines,overlap,...(moved?{leader:{from:anchor,to}}:{})};
 }
 const dimensionData=dimensions.map((d,index)=>{const g=cadAlignedDimensionGeometry(d),anchor=screen(g.midpoint),top=screen([g.midpoint[0],g.midpoint[1]+g.height]),font=index>=start?Math.max(11,Math.min(13,Math.hypot(top[0]-anchor[0],top[1]-anchor[1]))):Math.max(11,Math.hypot(top[0]-anchor[0],top[1]-anchor[1])),lines=[`${Number(g.length.toPrecision(12))} m`],box=boxAt(anchor,lines,font,true),a=screen(g.a),origin=screen(d.start),distance=Math.hypot(a[0]-origin[0],a[1]-origin[1]);return {anchor,font,lines,box,normal:distance>0?[(a[0]-origin[0])/distance,(a[1]-origin[1])/distance] as Point:[0,-1] as Point};});
 dimensionData.slice(0,start).forEach(d=>occupied.add(d.box));
 for(const note of annotations.filter(note=>!automatic(note))){const anchor=screen(note.position),top=screen([note.position[0],note.position[1]+note.height]),font=Math.hypot(top[0]-anchor[0],top[1]-anchor[1]);const box=boxAt(anchor,note.text.split(/\r?\n/u),font);const r=-note.rotationDegrees*Math.PI/180,c=Math.cos(r),s=Math.sin(r),corners=[[box.x,box.y],[box.x+box.width,box.y],[box.x,box.y+box.height],[box.x+box.width,box.y+box.height]].map(p=>[anchor[0]+(p[0]!-anchor[0])*c-(p[1]!-anchor[1])*s,anchor[1]+(p[0]!-anchor[0])*s+(p[1]!-anchor[1])*c]);const xs=corners.map(p=>p[0]!),ys=corners.map(p=>p[1]!);occupied.add({x:Math.min(...xs),y:Math.min(...ys),width:Math.max(...xs)-Math.min(...xs),height:Math.max(...ys)-Math.min(...ys)});}
 dimensionData.forEach((d,index)=>{
  if(index<start)return;
  if(!intersects(d.box,visible)){result.dimensions.set(index,{box:d.box,fontSize:d.font,lines:d.lines,overlap:false,hidden:true});return;}
  const candidates=[d.box];for(let step=1;step<=12;step++){const distance=step*(d.font+gap*2);candidates.push({...d.box,x:d.box.x+d.normal[0]*distance,y:d.box.y+d.normal[1]*distance});for(const sign of [-1,1])candidates.push({...d.box,x:d.box.x+d.normal[0]*distance-d.normal[1]*sign*(d.box.width+gap),y:d.box.y+d.normal[1]*distance+d.normal[0]*sign*(d.box.width+gap)});}
  result.dimensions.set(index,place(d.anchor,d.box,d.font,d.lines,candidates));
 });
 for(const note of annotations.filter(automatic)){
  const anchor=screen(note.position),top=screen([note.position[0],note.position[1]+note.height]),font=Math.max(12,Math.min(14,Math.hypot(top[0]-anchor[0],top[1]-anchor[1]))),lines=wrap(note.text,font,Math.max(30,Math.min(260,viewport.width)-pad*2)),box=boxAt(anchor,lines,font),own=bounds.get(note.id.slice('cad-auto-'.length));
  if(own&&!intersects(own,visible)){result.notes.set(note.id,{box,fontSize:font,lines,overlap:false,hidden:true});continue;}
  const candidates=[box];if(own){candidates.push({...box,x:own.x+(own.width-box.width)/2,y:own.y+(own.height-box.height)/2});for(let step=0;step<12;step++){const shift=step*(font+gap);for(const sign of [-1,1])candidates.push({...box,x:own.x-box.width-gap*2,y:own.y+sign*shift},{...box,x:own.x+own.width+gap*2,y:own.y+sign*shift},{...box,x:own.x+sign*shift,y:own.y-box.height-gap*2},{...box,x:own.x+sign*shift,y:own.y+own.height+gap*2});}}
  result.notes.set(note.id,place(anchor,box,font,lines,candidates,own,true));
 }
 return result;
}
