import {z} from "zod";
import {readCadHvacPlanFrame} from "./cad_hvac_pipe_frames.js";
import type {CadHvacTakeoff,HvacSelections} from "./cad_hvac_takeoff.js";

export const cadHvacTitleLayer="TH_TITLE";
const handle=z.string().regex(/^[a-f0-9]{1,24}$/iu);
const label=z.string().trim().min(1).max(128);
const field=z.strictObject({value:label,handle});
const sheet=z.strictObject({project:field,drawingSet:field,name:field,number:field,date:field.optional(),
  frame:handle,innerFrame:handle,titleBlock:handle,noteHandles:z.array(handle).max(10000)});
export const cadHvacSheetScopeSchema=z.strictObject({
  project:z.strictObject({name:label,labelHandle:handle,valueHandle:handle,placementHandles:z.array(handle).min(1).max(128)}),
  referenceSheets:z.array(sheet).min(1).max(32),
});
type Sheet=z.infer<typeof sheet>;
type Row=Record<string,string>;
const xy=(row:Row)=>[Number(row.insertX),Number(row.insertY)] as const;
const clean=(value:string)=>value.normalize("NFKC").replace(/\s+/gu,"").toLowerCase();

function placedProject(s:HvacSelections,fileName:string){
  const names=(s.projectTitleTexts?.rows??[]).flatMap(r=>{
    const g=JSON.parse(r.geometryJson??"null");
    if(!g||!Array.isArray(g.insert)||!g.insert.slice(0,2).every(Number.isFinite)||!g.text)return [];
    return [{...r,plainText:String(g.text),insertX:String(g.insert[0]),insertY:String(g.insert[1])} as Row];
  }),placements=s.projectTitleInserts?.rows??[],outer=s.projectTitleOuter?.rows??[];
  const paper=new Set(s.projectTitleEntities?.rows.filter(r=>r.containerType==="layout"&&r.containerName!=="Model").map(r=>r.handle));
  const candidates=(s.projectTitleLabels?.rows??[]).flatMap(key=>{
    const labels=names.filter(r=>r.handle===key.handle&&r.containerName===key.containerName);
    if(labels.length!==1)return [];
    const row=labels[0]!,[x,y]=xy(row);
    const fieldsBelow=names.filter(n=>n.ownerHandle===row.ownerHandle&&/[:：]$/u.test(n.plainText!)&&xy(n)[1]<y&&
      Math.abs(xy(n)[0]-x)<(y-xy(n)[1])/2).map(n=>y-xy(n)[1]);
    const depth=Math.min(...fieldsBelow);
    if(!Number.isFinite(depth)||depth<=0)return [];
    const possible=names.filter(r=>{
      const [px,py]=xy(r),name=r.plainText?.trim();
      return r.handle!==key.handle&&r.containerName===key.containerName&&name&&name.length>=3&&name.length<=128&&
        !/[：:]$/u.test(name)&&r.ownerHandle===row.ownerHandle&&Math.abs(px-x)<=depth/2&&py<y&&y-py<depth;
    });
    const matching=possible.filter(r=>clean(fileName).includes(clean(r.plainText!)));
    const answers=matching.length?matching:possible.filter(r=>/[\u3400-\u9fff]/u.test(r.plainText!)&&/(?:中心|项目|工程|大厦|广场|学校|医院|大楼|小区|厂房|园区|公馆|剧场|住宅)$/u.test(r.plainText!));
    if(answers.length!==1)return [];
    const links=new Set<string>();
    for(const ref of placements.filter(p=>p.blockName===key.containerName)){
      if(paper.has(ref.handle)){links.add(ref.handle!);continue;}
      const parents=outer.filter(p=>p.blockName===ref.containerName&&paper.has(p.handle));
      if(parents.length){links.add(ref.handle!);for(const p of parents)links.add(p.handle!);}
    }
    if(!links.size||links.size>128)return [];
    const answer=answers[0]!;
    return [{name:answer.plainText!.trim(),labelHandle:row.handle!,valueHandle:answer.handle!,placementHandles:[...links]}];
  });
  return candidates.length===1?candidates[0]:undefined;
}

function attribute(insert:Row,tag:string){
  let attrs:unknown;
  try{attrs=JSON.parse(insert.attributeEvidenceJson??"null");}catch{return;}
  if(!Array.isArray(attrs))return;
  const matches=attrs.filter(a=>a&&a.tag===tag);
  if(matches.length!==1)return;
  const a=matches[0];
  if(a.duplicateDecodedTag||a.tagEncodingAmbiguous||!handle.safeParse(a.attributeHandle).success||!label.safeParse(a.value).success)return;
  return {value:String(a.value).trim(),handle:String(a.attributeHandle)};
}

export function readCadHvacSheetScope(s:HvacSelections,fileName:string){
  const project=placedProject(s,fileName);
  if(!project)return;
  const frames=(s.titleFrames?.rows??[]).flatMap(r=>{
    if(r.containerType!=="layout"||r.containerName!=="Model"||r.layer!==cadHvacTitleLayer||!r.ownerHandle)return [];
    const b=readCadHvacPlanFrame(r,1e-5);
    return b?[{...b,handle:r.handle!,owner:r.ownerHandle}]:[];
  });
  const labels=s.texts.rows.filter(r=>r.containerName==="Model"&&r.layer===cadHvacTitleLayer&&r.entityType==="MTEXT"&&label.safeParse(r.plainText).success);
  const inside=(r:Row,b:typeof frames[number])=>{const [x,y]=xy(r);return x>b.minX&&x<b.maxX&&y>b.minY&&y<b.maxY;};
  const referenceSheets:Sheet[]=[];
  for(const insert of s.titleInserts?.rows??[]){
    if(insert.containerName!=="Model"||insert.layer!==cadHvacTitleLayer||Number(insert.rotation)!==0||
      Number(insert.scaleX)<=0||Number(insert.scaleX)!==Number(insert.scaleY)||Number(insert.rowCount)>1||Number(insert.columnCount)>1)continue;
    const name=attribute(insert,"图名"),number=attribute(insert,"图号"),date=attribute(insert,"日期");
    if(!name||!number)continue;
    const [x,y]=xy(insert);
    const inners=frames.filter(b=>Math.abs(b.maxX-x)<0.01&&Math.abs(b.minY-y)<0.01);
    if(inners.length!==1)continue;
    const inner=inners[0]!,w=inner.maxX-inner.minX,h=inner.maxY-inner.minY;
    const outers=frames.filter(b=>b.owner===inner.owner&&b.minX<inner.minX&&b.maxX>inner.maxX&&b.minY<inner.minY&&b.maxY>inner.maxY&&
      b.maxX-b.minX<w*1.3&&b.maxY-b.minY<h*1.3);
    if(outers.length!==1)continue;
    const titles=labels.filter(r=>inside(r,inner)&&xy(r)[0]>inner.maxX-w*0.18);
    const pairs=titles.flatMap(title=>titles.filter(set=>set!==title&&set.plainText!.startsWith(title.plainText!)&&
      /^(?:暖通|通风空调|空调|建筑|结构|给排水|电气)?(?:图纸|施工图|设计图)$/u.test(set.plainText!.slice(title.plainText!.length))&&
      Math.abs(xy(title)[0]-xy(set)[0])<w*0.01&&Math.abs(xy(title)[1]-xy(set)[1])<h*0.25).map(set=>({title,set})));
    if(pairs.length!==1)continue;
    const {title,set}=pairs[0]!;
    const sheetName=clean(title.plainText!),projectName=clean(project.name);
    if(projectName.includes(sheetName)||sheetName.includes(projectName))continue;
    referenceSheets.push({project:{value:title.plainText!,handle:title.handle!},drawingSet:{value:set.plainText!,handle:set.handle!},
      name,number,...(date?{date}:{}),frame:outers[0]!.handle,innerFrame:inner.handle,titleBlock:insert.handle!,
      noteHandles:s.texts.rows.filter(r=>r.containerName==="Model"&&r.layer!==cadHvacTitleLayer&&inside(r,inner)).map(r=>r.handle!)});
  }
  if(!referenceSheets.length||referenceSheets.length>32||new Set(referenceSheets.map(s=>s.innerFrame)).size!==referenceSheets.length)return;
  const owners=new Set<string>();
  for(const s of referenceSheets)for(const h of s.noteHandles){if(owners.has(h))return;owners.add(h);}
  return cadHvacSheetScopeSchema.parse({project,referenceSheets});
}

export function cadHvacNoteGroups(texts:HvacSelections["texts"],scope:ReturnType<typeof readCadHvacSheetScope>){
  if(!scope)return [texts];
  const sourceIndex=new Map(scope.referenceSheets.flatMap((s,i)=>s.noteHandles.map(h=>[h,i+1] as const)));
  const groups=[texts,...scope.referenceSheets].map(()=>({snapshotId:texts.snapshotId,rows:[] as Row[]}));
  for(const r of texts.rows)groups[sourceIndex.get(r.handle!)??0]!.rows.push(r);
  return groups;
}

export function cadHvacSheetLabel(s:Pick<Sheet,"project"|"number">){
  return s.project.value+" "+s.number.value;
}

export function cadHvacMaterialReference(t:Pick<CadHvacTakeoff,"sheetScope"|"branchSizing">){
  const notes=t.branchSizing?.materialNotes;
  if(!notes)return [];
  const keys=new Set([notes.copperNote,...(notes.insulation?.handles??[])]);
  return t.sheetScope?.referenceSheets.filter(s=>s.noteHandles.some(h=>keys.has(h)))??[];
}

export function applyCadHvacSheetScope(t:CadHvacTakeoff,scope:z.infer<typeof cadHvacSheetScopeSchema>){
  t.sheetScope=scope;
  const byHandle=new Map(scope.referenceSheets.flatMap(s=>s.noteHandles.map(h=>[h,s] as const)));
  for(const r of t.rows){
    const sheets=[...new Set(r.sources.filter(s=>s.table==="texts").flatMap(s=>s.handles.map(h=>byHandle.get(h))).filter((s):s is Sheet=>!!s))];
    if(!sheets.length)continue;
    r.referenceSheetFrames=sheets.map(s=>s.frame);
    const parts=sheets.map(cadHvacSheetLabel).join("、");
    const scopeText="参照图 "+parts+"，本项目采用待确认。";
    if(r.id==="pipe:condensate"||r.id==="pipe:refrigerant"){
      r.name=r.id==="pipe:condensate"?"冷凝排水管":"冷媒配管路径";
      r.detail=(r.detail+" "+scopeText+"材质取自参照图。").slice(0,512);
    }else if(r.id.startsWith("pipe:copper:")){
      r.name="冷媒管（分外径）";
      r.specification=r.specification.replace("最小壁厚","参照图最小壁厚");
      r.detail=scopeText+"铜材与壁厚见参照图。局部长度按本图下游容量及配管表选径。";
    }else if(r.basis==="source_insulation_covered_length"&&r.quantity!==null){
      r.referenceScenarioMeters=Number(r.quantity);r.quantity=null;r.basis="design_note";
      r.detail=scopeText+"若该保温条款适用于全部已识别冷凝水路由，可按所列长度测算。";
    }else{
      if(r.id.startsWith("note:copper-insulation-")&&r.conditionalDrawingMeters!==undefined){
        r.referenceScenarioMeters=r.conditionalDrawingMeters;delete r.conditionalDrawingMeters;
      }
      r.detail=(scopeText+r.detail).slice(0,512);
    }
  }
}
