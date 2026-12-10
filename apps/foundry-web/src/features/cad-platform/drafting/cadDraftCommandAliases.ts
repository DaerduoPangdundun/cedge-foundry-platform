/** CAD command words are accepted in command input only; Blender viewport keys stay unchanged. */
const aliases:Readonly<Record<string,readonly string[]>>={
 'draft-line':['L','LINE'],'draft-polyline':['PL','PLINE'],'draft-rectangle':['REC','RECTANG'],'draft-circle':['C','CIRCLE'],
 translate:['M','MOVE'],rotate:['RO','ROTATE'],scale:['SC','SCALE'],duplicate:['CO','CP','COPY'],
 'draft-mirror':['MI','MIRROR'],'draft-offset':['O','OFFSET'],remove:['E','ERASE'],undo:['U','UNDO'],redo:['REDO'],
 'draft-trim-wall':['TR','TRIM'],'draft-extend-wall':['EX','EXTEND'],
 'draft-array':['ARRAY'],
};
export function cadDraftCommandAliases(id:string):readonly string[]|undefined{return Object.hasOwn(aliases,id)?aliases[id]:undefined;}
