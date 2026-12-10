type Base={id:string;position:[number,number];text:string;height:number;rotationDegrees:number;layer:string};
export type CadDraftAnnotation=(Base&{kind:'text'})|(Base&{kind:'mtext';width:number});
const invalid=():never=>{throw Error('Invalid drawing annotation.');};
const finite=(value:unknown,max:number):value is number=>typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=max;
export function cadValidateDraftAnnotation(value:unknown):CadDraftAnnotation{
  if(!value||typeof value!=='object'||Array.isArray(value))return invalid();
  const v=value as Record<string,unknown>,multiline=v.kind==='mtext';
  if(v.kind!=='text'&&!multiline)return invalid();
  const keys=['id','kind','position','text','height','rotationDegrees','layer',...(multiline?['width']:[])];
  if(Object.keys(v).length!==keys.length||Object.keys(v).some(key=>!keys.includes(key)))return invalid();
  if(typeof v.id!=='string'||!v.id.trim()||v.id.length>128||/[\u0000-\u001f\u007f]/u.test(v.id)
    ||typeof v.text!=='string'||!v.text.trim()||v.text.length>4096
    ||/[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f]/u.test(v.text)
    ||(!multiline&&/[\r\n]/u.test(v.text))||/\r(?!\n)/u.test(v.text)
    ||typeof v.layer!=='string'||!v.layer.trim()||v.layer.length>128||/[<>/\\":;?*|=\u0000-\u001f\u007f]/u.test(v.layer)
    ||!Array.isArray(v.position)||v.position.length!==2||!finite(v.position[0],100000)||!finite(v.position[1],100000)
    ||!finite(v.height,1000)||v.height<=0||!finite(v.rotationDegrees,360000)
    ||(multiline&&(!finite(v.width,100000)||v.width<=0)))return invalid();
  for(const text of [v.text,v.layer,v.id])for(const character of text){const code=character.codePointAt(0)!;if(code>=0xd800&&code<=0xdfff)return invalid();}
  const base={id:v.id,position:[v.position[0],v.position[1]] as [number,number],text:v.text,height:v.height,rotationDegrees:v.rotationDegrees,layer:v.layer};
  return multiline?{...base,kind:'mtext',width:v.width as number}:{...base,kind:'text'};
}
export function cadValidateDraftAnnotations(value:unknown):CadDraftAnnotation[]{
  if(!Array.isArray(value)||value.length>1000)return invalid();
  for(let index=0;index<value.length;index++)if(!Object.hasOwn(value,index))return invalid();
  const ids=new Set<string>();return value.map(item=>{const annotation=cadValidateDraftAnnotation(item);if(ids.has(annotation.id))return invalid();ids.add(annotation.id);return annotation;});
}
