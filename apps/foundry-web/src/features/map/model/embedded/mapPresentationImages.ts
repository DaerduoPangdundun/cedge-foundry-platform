import type {MapCoordinate} from "../tools/mapTools";

/** Runtime-only images. These are absent from SavedMapState and resource serialization. */
export type MapPresentationImage={id:string;url:string;coordinates:[MapCoordinate,MapCoordinate,MapCoordinate,MapCoordinate];opacity?:number};
export function parseMapPresentationImages(value:readonly MapPresentationImage[]|undefined,origin:string):MapPresentationImage[]{
  if(value===undefined)return [];
  if(!Array.isArray(value)||value.length>4)throw new Error("Too many temporary map images.");
  const images=value.map((image:MapPresentationImage)=>{
    if(!image||typeof image!=="object"||Object.keys(image).some(key=>!["id","url","coordinates","opacity"].includes(key))
      ||typeof image.id!=="string"||!/^[a-zA-Z0-9_-]{1,200}$/u.test(image.id)||typeof image.url!=="string"||image.url.length>2048)throw new Error("Invalid temporary map image.");
    const url=new URL(image.url);
    if(url.protocol!=="blob:"||url.origin!==origin)throw new Error("Temporary map images require an authorized local blob.");
    if(!Array.isArray(image.coordinates)||image.coordinates.length!==4||image.coordinates.some((p:MapCoordinate)=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)||Math.abs(p[0])>180||Math.abs(p[1])>85.0511287798066)
      ||image.opacity!==undefined&&(!Number.isFinite(image.opacity)||image.opacity<0||image.opacity>1))throw new Error("Invalid temporary map image coordinates.");
    return {id:image.id,url:image.url,coordinates:image.coordinates.map((p:MapCoordinate)=>[...p]) as MapPresentationImage["coordinates"],opacity:image.opacity??0.7};
  });
  if(new Set(images.map(image=>image.id)).size!==images.length)throw new Error("Temporary map image IDs must be unique.");return images;
}
