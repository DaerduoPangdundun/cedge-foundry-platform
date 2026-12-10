import type maplibregl from "maplibre-gl";

/** One image-source renderer is shared by governed object images and temporary authorized presentations. */
export function reconcileMapImageSource(map:maplibregl.Map,options:{
  sourceId:string;layerId:string;url:string;coordinates:[[number,number],[number,number],[number,number],[number,number]];
  opacity:number;visible:boolean;zoom:{min:number;max:number};metadata?:Record<string,unknown>;beforeId?:string;
}):void{
  const source=map.getSource(options.sourceId) as maplibregl.ImageSource|undefined;
  if(source)source.updateImage({url:options.url,coordinates:options.coordinates});
  else map.addSource(options.sourceId,{type:"image",url:options.url,coordinates:options.coordinates});
  if(!map.getLayer(options.layerId))map.addLayer({id:options.layerId,type:"raster",source:options.sourceId,metadata:options.metadata,
    paint:{"raster-opacity":options.opacity,"raster-fade-duration":0}},options.beforeId);
  map.setPaintProperty(options.layerId,"raster-opacity",options.opacity);
  map.setLayerZoomRange(options.layerId,options.zoom.min,options.zoom.max);
  map.setLayoutProperty(options.layerId,"visibility",options.visible?"visible":"none");
}
