/** Raw source appearance only. Color flags and DWG lineweight codes are not
 * interpreted as resolved display colors or physical widths here. */
export interface CadSurfaceSourceAppearance {
  readonly schemaVersion:"cad-dwg-common-entity-appearance-v1";
  readonly invisible:boolean;
  readonly colorIndex:number;
  readonly colorRaw:number|null;
  readonly colorRgbHex:string|null;
  readonly colorFlags:number|null;
  readonly colorName:string|null;
  readonly lineweightCode:number|null;
  readonly linetypeScale:number|null;
  readonly linetypeFlags:number|null;
  readonly linetypeHandle:string|null;
}
const invalid=Symbol("non-scalar source appearance");
function scalar(value:unknown):unknown {return value===null||["undefined","number","boolean","string"].includes(typeof value)?value:invalid;}
export function snapshotCadSurfaceAppearance(raw:{color?:unknown;invisible?:unknown;linewt?:unknown;ltype_scale?:unknown;ltype_flags?:unknown;ltype?:unknown}) {
  const color=raw.color && typeof raw.color==="object" && !Array.isArray(raw.color)?raw.color as Record<string,unknown>:undefined;
  return Object.freeze({invisible:scalar(raw.invisible),lineweight:scalar(raw.linewt),scale:scalar(raw.ltype_scale),flags:scalar(raw.ltype_flags),
    ltype:Array.isArray(raw.ltype)&&raw.ltype.length>=3&&raw.ltype.length<=4?Object.freeze(raw.ltype.map(scalar)):scalar(raw.ltype),
    color:color?Object.freeze({index:scalar(color.index),raw:scalar(color.raw),rgb:scalar(color.rgb),flag:scalar(color.flag),name:scalar(color.name),
      unknownFields:Object.freeze(Object.keys(color).filter(k=>!["index","raw","rgb","flag","name"].includes(k)).sort())}):undefined});
}
function fail(message:string):never {throw new Error(`DWG surface appearance: ${message}`);}
function integer(value:unknown,min:number,max:number):number {
  if(typeof value!=="number"||!Number.isSafeInteger(value)||value<min||value>max)fail("integer bounds");return value;
}
function optionalInteger(value:unknown,min:number,max:number):number|null {return value===undefined?null:integer(value,min,max);}
export function validateCadSurfaceAppearance(saved:ReturnType<typeof snapshotCadSurfaceAppearance>):Readonly<CadSurfaceSourceAppearance> {
  if(saved.invisible!==0&&saved.invisible!==1)fail("explicit original visibility is required");
  const color=saved.color;if(!color)fail("explicit original color is required");
  if(color.unknownFields.length)fail("unhandled original color fields");
  const index=integer(color.index,0,256),raw=optionalInteger(color.raw,-32768,65535),flags=optionalInteger(color.flag,0,65535);
  if(color.rgb!==undefined && (typeof color.rgb!=="string"||!/^[0-9A-Fa-f]{6}$/u.test(color.rgb)))fail("invalid original RGB encoding");
  if(color.name!==undefined && (typeof color.name!=="string"||Buffer.byteLength(color.name,"utf8")>1024||Buffer.from(color.name,"utf8").toString("utf8")!==color.name||/[\x00-\x1f\x7f]/u.test(color.name)))fail("invalid original color name");
  if(saved.scale!==undefined && (typeof saved.scale!=="number"||!Number.isFinite(saved.scale)||saved.scale<0||saved.scale>1e12))fail("invalid original linetype scale");
  let linetypeHandle:string|null=null;
  if(saved.ltype!==undefined){
    if(!Array.isArray(saved.ltype))fail("invalid original linetype handle");
    const absolute=integer(saved.ltype.at(-1),1,Number.MAX_SAFE_INTEGER);linetypeHandle=absolute.toString(16).toUpperCase();
  }
  return Object.freeze({schemaVersion:"cad-dwg-common-entity-appearance-v1",invisible:saved.invisible===1,colorIndex:index,colorRaw:raw,colorFlags:flags,
    colorRgbHex:typeof color.rgb==="string"?color.rgb.toUpperCase():null,colorName:typeof color.name==="string"?color.name:null,
    lineweightCode:optionalInteger(saved.lineweight,0,255),linetypeScale:typeof saved.scale==="number"?saved.scale:null,linetypeFlags:optionalInteger(saved.flags,0,0xffffffff),linetypeHandle});
}
