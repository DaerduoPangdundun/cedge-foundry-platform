/** New uploads and drawing selections support these two source formats only.
 * Historical CAD descriptors and DWG's internal DXF conversion are independent of this UI policy. */
export const DRAWING_UPLOAD_ACCEPT=".dwg,.pdf";
export type DrawingFileFormat="dwg"|"pdf";
export function drawingFileFormat(name:unknown):DrawingFileFormat|null{
  if(typeof name!=="string"||/[\\/\u0000-\u001f]/u.test(name))return null;
  const dot=name.lastIndexOf(".");if(dot<=0)return null;
  const extension=name.slice(dot+1).toLowerCase();return extension==="dwg"||extension==="pdf"?extension:null;
}
export function selectableDrawingFiles<T extends {name:string}>(files:readonly T[]):T[]{return files.filter(file=>drawingFileFormat(file.name)!==null);}
