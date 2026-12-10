import type {CadModelComponent} from '../modeling/cadModelingContracts';
import {cadDraftQuantities,cadDraftWallFaceQuantities} from '../modeling/cadDraftQuantities';

/** Prospective geometric quantities only. Never publish candidate native volume. */
export function CadDraftDimensionImpact({before,after,locale}:{before:CadModelComponent;after:CadModelComponent;locale:string}){
 const zh=locale.startsWith('zh'),a=cadDraftQuantities(before),b=cadDraftQuantities(after);
 if(!a.ok||!b.ok)return null;
 const rows:Array<[string,number,number,string]>=[
  [zh?'平面几何面积':'Plan geometric area',a.areaM2,b.areaM2,'m²'],
  [zh?'周长':'Perimeter',a.perimeterM,b.perimeterM,'m'],
 ];
 if(before.kind==='wall'&&after.kind==='wall'){
  const x=cadDraftWallFaceQuantities(before),y=cadDraftWallFaceQuantities(after);
  if(x&&y)rows.push([zh?'单侧净墙面':'Net one-side wall face',x.netM2,y.netM2,'m²'],[zh?'洞口扣减':'Opening deduction',x.openingM2,y.openingM2,'m²']);
 }
 const number=(value:number)=>String(Number(value.toPrecision(8)));
 return <div className="cad-draft-dimension-impact" aria-label={zh?'尺寸修改数量预览':'Dimension quantity preview'}>
  <strong>{zh?'几何数量预览（尚未应用）':'Geometric quantity preview (not applied)'}</strong>
  <table><thead><tr><th>{zh?'项目':'Quantity'}</th><th>{zh?'当前':'Current'}</th><th>{zh?'修改后':'Proposed'}</th></tr></thead>
   <tbody>{rows.map(([label,current,proposed,unit])=><tr key={label}><th scope="row">{label} ({unit})</th><td>{number(current)}</td><td>{number(proposed)}</td></tr>)}</tbody>
  </table>
  <p>{zh?'仅供核对几何变化，应用成功后才更新关联标注与数量；不代表专业清单算量。':'Check geometric changes here. Linked measurements and quantities update after acceptance. Professional BoQ rules still apply.'}</p>
 </div>;
}
