import {Button,HTMLSelect} from '@blueprintjs/core';
import {CadCommittedNumberField} from './CadCommittedNumberField';
import {CadCutArray} from './CadCutArray';
import type {CadProfile,CadSlab,CadSubtractiveCut} from './cadModelingContracts';

export function CadSubtractiveCutFields({component,locale,ownerKey,disabled,onChange}:{
  component:CadSlab|CadProfile; locale:string; ownerKey:string; disabled:boolean;
  onChange:(cuts:CadSubtractiveCut[])=>void;
}){
  const zh=locale.startsWith('zh');
  const labels=zh?{section:'布尔切削',bore:'圆孔',slot:'长圆槽',depth:'切削深度',diameter:'直径',width:'槽宽',length:'槽长',axis:'切削轴',origin:'切削起点',remove:'移除'}:
    {section:'Subtractive features',bore:'Bore',slot:'Oblong slot',depth:'Cut depth',diameter:'Diameter',width:'Slot width',length:'Slot length',axis:'Cut axis',origin:'Cut origin',remove:'Remove'};
  const cuts=component.cuts??[];
  const row=cuts.filter(cut=>cut.kind==='bore'&&cut.axis==='z').sort((a,b)=>a.origin[0]-b.origin[0]);
  const pitch=row.length===3?row[1]!.origin[0]-row[0]!.origin[0]:0;
  const linked=pitch>0 && row.every(cut=>cut.kind==='bore' && row[0]?.kind==='bore' &&
    cut.diameter===row[0].diameter && cut.depth===row[0].depth && cut.origin[1]===row[0].origin[1] && cut.origin[2]===row[0].origin[2]) &&
    Math.abs(row[2]!.origin[0]-row[1]!.origin[0]-pitch)<1e-8;
  function append(kind:CadSubtractiveCut['kind']){
    const points=component.kind==='slab'?[[component.x,component.y],[component.x+component.width,component.y+component.depth]]:component.points;
    const xs=points.map(point=>point[0]!),ys=points.map(point=>point[1]!);
    const left=Math.min(...xs),right=Math.max(...xs),bottom=Math.min(...ys),top=Math.max(...ys);
    const width=Math.max(.001,Math.min(right-left,top-bottom)/5);
    const origin:[number,number,number]=[(left+right)/2,(bottom+top)/2,component.base-.001];
    const depth=component.height+.002;
    onChange([...cuts,kind==='bore'?{kind,origin,diameter:width,axis:'z',depth}:{kind,origin,width,length:width*2,depth}]);
  }
  function replace(index:number,cut:CadSubtractiveCut){onChange(cuts.map((old,item)=>item===index?cut:old));}
  return <details className="cad-native-transform-fields" open={cuts.length>0||undefined}>
    <summary>{labels.section}</summary>
    <div className="cad-native-coordinate-pair">
      <Button small icon="add" text={labels.bore} disabled={disabled||cuts.length>=16} onClick={()=>append('bore')}/>
      <Button small icon="add" text={labels.slot} disabled={disabled||cuts.length>=16} onClick={()=>append('slot')}/>
    </div>
    {linked && <CadCommittedNumberField dimension="scale" ownerKey={ownerKey} label={zh?'三孔中心距 (mm)':'Three-bore pitch (mm)'}
      value={Number((pitch*1000).toFixed(6))} positive disabled={disabled} onCommit={mm=>{
        onChange(cuts.map(cut=>{
          const index=row.indexOf(cut);
          if(index<0)return cut;
          return {...cut,origin:[row[1]!.origin[0]+(index-1)*mm/1000,cut.origin[1],cut.origin[2]]};
        }));
      }}/>}
    {cuts.length>0&&<CadCutArray key={ownerKey} cuts={cuts} zh={zh} disabled={disabled} onChange={onChange}/>}
    {cuts.map((cut,index)=>{
      const name=`${labels[cut.kind]} ${index+1}`;
      const field=(label:string,value:number,commit:(value:number)=>void,positive=true)=><CadCommittedNumberField
        dimension="length" ownerKey={ownerKey} label={`${name} ${label} (m)`} displayLabel={label} value={value}
        positive={positive} disabled={disabled} onCommit={commit}/>;
      return <div className="cad-native-opening" key={`${cut.kind}-${index}`}>
        <div className="cad-native-opening-title"><strong>{name}</strong>
          <Button small minimal icon="cross" aria-label={`${labels.remove} ${name}`} disabled={disabled} onClick={()=>onChange(cuts.filter((_,item)=>item!==index))}/></div>
        <div className="cad-native-transform-vector"><strong>{labels.origin}</strong><div>{([0,1,2] as const).map(axis=><div key={axis}>
          {field('XYZ'[axis]!,cut.origin[axis],value=>{const origin:[number,number,number]=[...cut.origin];origin[axis]=value;replace(index,{...cut,origin});},false)}</div>)}</div></div>
        <div className="cad-native-coordinate-pair">{field(labels.depth,cut.depth,depth=>replace(index,{...cut,depth}))}
          {cut.kind==='bore'?field(labels.diameter,cut.diameter,diameter=>replace(index,{...cut,diameter})):
            <>{field(labels.width,cut.width,width=>{if(width<cut.length)replace(index,{...cut,width});})}
              {field(labels.length,cut.length,length=>{if(length>cut.width)replace(index,{...cut,length});})}</>}
        </div>
        {cut.kind==='bore'?<label>{labels.axis} <HTMLSelect aria-label={`${name} ${labels.axis}`} value={cut.axis} disabled={disabled}
          options={[{label:'X',value:'x'},{label:'Y',value:'y'},{label:'Z',value:'z'}]}
          onChange={event=>replace(index,{...cut,axis:event.currentTarget.value as typeof cut.axis})}/></label>:null}
      </div>;
    })}
  </details>;
}
