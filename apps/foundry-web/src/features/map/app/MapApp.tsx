import "maplibre-gl/dist/maplibre-gl.css";
import "../../../styles/vendor/blueprint-deferred-forms.scss";
import type { MapAppProps } from "./mapAppShell";
import { MapAppView } from "./MapAppView";
import { useMapAppController } from "./useMapAppController";
import "./MapApp.css";
import "./MapLayerPanels.css";
import "./MapExplorePanels.css";
import "./MapObjectPanels.css";
import "./MapOverlayPanels.css";
import "./MapSituation.css";
import "./MapDialogs.css";

export function MapApp(props: MapAppProps) {
  return <MapAppView controller={useMapAppController(props)} />;
}
