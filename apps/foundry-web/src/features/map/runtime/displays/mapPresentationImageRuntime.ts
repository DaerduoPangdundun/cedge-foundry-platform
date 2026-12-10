import type maplibregl from "maplibre-gl";
import {parseMapPresentationImages,type MapPresentationImage} from "../../model/embedded/mapPresentationImages";
import {reconcileMapImageSource} from "./mapImageSourceRuntime";

const prefix="map-presentation-image-";
/** The existing image engine receives only already authorized browser-local images, never caller URLs. */
export function reconcileMapPresentationImages(map:maplibregl.Map,images:readonly MapPresentationImage[]|undefined,origin:string):void{
  const parsed=parseMapPresentationImages(images,origin),expected=new Set<string>();
  const beforeId=map.getStyle().layers?.find(layer=>layer.id.startsWith("map-tools-"))?.id;
  for(const image of parsed){const sourceId=`${prefix}${image.id}-source`,layerId=`${prefix}${image.id}-raster`;expected.add(sourceId);expected.add(layerId);
    reconcileMapImageSource(map,{sourceId,layerId,url:image.url,coordinates:image.coordinates,opacity:image.opacity??0.7,visible:true,zoom:{min:0,max:24},
      metadata:{platformTemporaryPresentation:true},beforeId});
  }
  removeMapPresentationImages(map,expected);
}
export function removeMapPresentationImages(map:maplibregl.Map,keep:ReadonlySet<string>=new Set()):void{
  const style=map.getStyle();
  for(const layer of style.layers??[])if(layer.id.startsWith(prefix)&&!keep.has(layer.id)&&map.getLayer(layer.id))map.removeLayer(layer.id);
  for(const id of Object.keys(style.sources??{}))if(id.startsWith(prefix)&&!keep.has(id)&&map.getSource(id))map.removeSource(id);
}
