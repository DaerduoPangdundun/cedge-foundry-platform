/** Resolved display scalar only. Source evidence/admission is a separate caller contract. */
export function cadIsViewportSurfaceOpacity(value:unknown):value is number|undefined{return value===undefined||typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=1;}
export function cadPinViewportSurfaceOpacity(read:()=>number|undefined):()=>void{const value=read();return()=>{if(read()!==value){const error=new Error('CAD surface opacity changed during display construction.');error.name='CadViewportDisplayConstructionInvalidatedError';throw error;}};}
