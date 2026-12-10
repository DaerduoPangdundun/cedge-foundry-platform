import {CAD_HDR_IMAGE_BYTES, CAD_HDR_IMAGE_HEIGHT, CAD_HDR_IMAGE_WIDTH} from './cadHdrFormat';

export type CadEnvironmentImage = Readonly<{name:string;width:number;height:number;data:string}>;

export function cadReadEnvironmentImage(value:unknown):CadEnvironmentImage|undefined {
  if(!value||typeof value!=='object'||Array.isArray(value))return;
  const {name,width,height,data}=value as Record<string,unknown>;
  if(typeof name!=='string'||name.length>96||!name.trim()||/[\x00-\x1f\x7f]/u.test(name)
    ||typeof width!=='number'||!Number.isInteger(width)||width<2||width>CAD_HDR_IMAGE_WIDTH
    ||typeof height!=='number'||!Number.isInteger(height)||height<2||height>CAD_HDR_IMAGE_HEIGHT
    ||typeof data!=='string'||!data.length||data.length%4||data.length>Math.ceil(CAD_HDR_IMAGE_BYTES/3)*4
    ||!/^[0-9a-z+/]+={0,2}$/iu.test(data))return;
  return {name:name.trim(),width,height,data};
}
