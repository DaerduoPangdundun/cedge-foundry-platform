import {primarySymbols} from "#shared/electrical-primary-symbols";
import {cadBlockStamp,cadInsertBlock,type CadDrawingDocument,type CadDrawingPoint} from "../cad-platform/workspace/cadProjectTools";
import {validateLinks,type Plan} from "./terminalPlan";

/** An editable point-to-point check sheet, explicitly derived from the supplied
 * pair list. It must not be treated as independent evidence for the list. */
export function connectionSheet(base:CadDrawingDocument,plan:Plan,zh:boolean):CadDrawingDocument{
 validateLinks(plan,true);
 const layer=base.layers.find(l=>l.visible&&!l.locked);
 if(!layer||base.entities.length||base.dimensions.length||base.sourceCopy)throw Error("empty");
 const pins=new Map(plan.terminals.map(t=>[t.id,t]));
 if(plan.terminals.some(t=>t.id.length>160))throw Error("tag");
 const terminal=primarySymbols.symbols.find(s=>s.key==="terminal")!;
 const stamp=cadBlockStamp(primarySymbols,terminal);
 let drawing:CadDrawingDocument={...base,displayUnit:"mm",entities:[]};
 const id=()=>"entity-"+crypto.randomUUID();
 const pitch=Math.max(.075,...plan.terminals.map(t=>.016+.005*t.id.length));
 const columns=Math.min(6,Math.max(3,Math.ceil(Math.sqrt(plan.links.length))));
 function text(anchor:CadDrawingPoint,value:string,height=.0045){
  drawing.entities.push({id:id(),layerId:layer!.id,kind:"text",anchor,text:value,height,xAxis:[1,0],yAxis:[0,1]});
 }
 text([0,.055],zh?"端子连接核对图 · 由连接表生成，待复核":"Connection check sheet · derived from pairs, unverified",.0055);
 plan.links.forEach((l,i)=>{
  const x=(i%columns)*pitch,y=-Math.floor(i/columns)*.086;
  for(const [tag,offset] of [[l.from,.025],[l.to,-.025]] as const){
   const placed=cadInsertBlock(drawing,layer!.id,[x,y+offset],stamp,zh);
   drawing=placed.document;
   drawing.entities[drawing.entities.length-placed.block.members.length].name=tag;
   text([x+.008,y+offset-.002],tag);
  }
  drawing.entities.push({id:id(),layerId:layer!.id,kind:"line",start:[x,y+.015],end:[x,y-.015]});
  text([x+.008,y-.002],pins.get(l.from)!.phase,.0045);
 });
 return drawing;
}
