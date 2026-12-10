import type {CadDraftTool} from './cadDraftTypes';
/** Shared light-theme drafting symbols; geometry and node marks keep drawing tools distinct. */
export function CadDraftToolIcon({tool}:{tool:CadDraftTool}){
 return <svg className="cad-draft-cad-icon" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
  {tool==='select'?<path d="M4 2.5v14l4-4 3.2 5 2.5-1.6-3.2-5H17z" fill="currentColor" stroke="none"/>:null}
  {tool==='line'?<><path d="M4 16 16 4"/><rect x="2.5" y="14.5" width="3" height="3" fill="currentColor" stroke="none"/><rect x="14.5" y="2.5" width="3" height="3" fill="currentColor" stroke="none"/></>:null}
  {tool==='polyline'?<><path d="m3 15 5-10 5 9 4-8"/>{[[3,15],[8,5],[13,14],[17,6]].map(([x,y],i)=><rect key={i} x={x!-1.2} y={y!-1.2} width="2.4" height="2.4" fill="currentColor" stroke="none"/>)}</>:null}
  {tool==='rectangle'?<><rect x="3" y="5" width="14" height="10"/><path d="M3 8h3V5m8 10v-3h3"/></>:null}
  {tool==='circle'?<><circle cx="10" cy="10" r="6.5"/><path d="M8 10h4m-2-2v4m0-2 5-4"/></>:null}
  {tool==='box-select'?<><path d="M3 7V3h4m6 0h4v4m0 6v4h-4m-6 0H3v-4" strokeDasharray="2 2"/><path d="m7 6 1 9 2.5-3 3.5-.5z" fill="currentColor" stroke="none"/></>:null}
  {tool==='measure'?<><path d="M3 4v12m14-12v12M3 10h14m-11-3-3 3 3 3m8-6 3 3-3 3"/></>:null}
 </svg>;
}
