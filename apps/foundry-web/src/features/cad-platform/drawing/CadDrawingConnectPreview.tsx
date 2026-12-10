import type {CadDrawingEntity,CadDrawingPoint as Point} from './cadDrawingDocument';
import type {CadDrawingPath} from './cadDrawingGeometry';
import {CadDrawingPathEditPreview} from './CadDrawingPathEditPreview';
export type CadDrawingConnectPreviewProps={entity:CadDrawingEntity;bridgeSegments:readonly {start:Point;end:Point}[];screen:(point:Point)=>Point;pathData:(path:CadDrawingPath)=>string;locale?:string};
/** A display-only overlay: existing analytic edges stay blue, genuinely new
 * bridge segments are orange. Shared endpoints do not manufacture zero edges. */
export function CadDrawingConnectPreview({entity,bridgeSegments,screen,pathData,locale='zh-CN'}:CadDrawingConnectPreviewProps){
 const width=entity.kind==='path'?entity.constantWidth??0:0,origin=screen([0,0]),unit=screen([0,1]),zoom=Math.hypot(unit[0]-origin[0],unit[1]-origin[1]);
 const bridges=bridgeSegments.map(segment=>`M${screen(segment.start).join(',')}L${screen(segment.end).join(',')}`).join(' ');
 return <g data-testid="cad-drawing-connect-preview" data-connect-preview-id={entity.id} data-new-bridge-count={bridgeSegments.length} pointerEvents="none" aria-label={locale.startsWith('zh')?'补线连接预览':'Endpoint connection preview'}>
  <CadDrawingPathEditPreview entities={[entity]} screen={screen} pathData={pathData} locale={locale}/>
  <path data-connect-new-bridges d={bridges} fill="none" stroke="#b75b18" strokeWidth={width>0?width*zoom:3} strokeLinecap="butt"/>
 </g>;
}
