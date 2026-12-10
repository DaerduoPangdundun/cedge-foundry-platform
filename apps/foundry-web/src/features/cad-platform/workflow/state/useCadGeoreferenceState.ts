import { newGeoDraft, type GeoDraft, type GeoReceipt, type GeoRunResult } from "../domain/georeference";
import { useRef, useState } from "react";

/** Owns georeference state; effectful workflow services consume its explicit fields. */
export function useCadGeoreferenceState() {
  const [shareBackground,setShareBackground]=useState(false);
  const [geoPreviewNonce,setGeoPreviewNonce]=useState(0);
  const [geoDraft,setGeoDraft]=useState<GeoDraft>(newGeoDraft);
  const [geoReceipts,setGeoReceipts]=useState<GeoReceipt[]>([]);
  const [geoResult,setGeoResult]=useState<GeoRunResult|null>(null);
  const [geoMode,setGeoMode]=useState<"drawing"|"map">("drawing");
  const [geoFailed,setGeoFailed]=useState(false);
  const [geoSaved,setGeoSaved]=useState(false);
  const [geoRunning,setGeoRunning]=useState(false);
  const geoInputs=useRef("");
  return { shareBackground, setShareBackground, geoPreviewNonce, setGeoPreviewNonce, geoDraft, setGeoDraft, geoReceipts, setGeoReceipts, geoResult, setGeoResult, geoMode, setGeoMode, geoFailed, setGeoFailed, geoSaved, setGeoSaved, geoRunning, setGeoRunning, geoInputs };
}
