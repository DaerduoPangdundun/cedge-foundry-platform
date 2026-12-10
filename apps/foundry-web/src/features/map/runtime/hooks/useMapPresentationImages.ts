import {useEffect,type MutableRefObject} from "react";
import type maplibregl from "maplibre-gl";
import type {MapLoadState} from "../../model/shared/mapTypes";
import type {MapPresentationImage} from "../../model/embedded/mapPresentationImages";
import {reconcileMapPresentationImages,removeMapPresentationImages} from "../displays/mapPresentationImageRuntime";

export function useMapPresentationImages(options:{images?:readonly MapPresentationImage[];loadState:MapLoadState;mapRef:MutableRefObject<maplibregl.Map|null>}):void{
  useEffect(()=>{
    const map=options.mapRef.current;if(!map||options.loadState!=="ready")return;
    const reconcile=()=>{if(map.isStyleLoaded())reconcileMapPresentationImages(map,options.images,window.location.origin);};
    reconcile();map.on("style.load",reconcile);
    return()=>{map.off("style.load",reconcile);if(map.isStyleLoaded())removeMapPresentationImages(map);};
  },[options.images,options.loadState,options.mapRef]);
}
