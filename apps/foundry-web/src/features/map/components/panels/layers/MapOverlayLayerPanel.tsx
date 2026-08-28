import { Button, Icon } from "@blueprintjs/core";
import { useI18n } from "../../../../../i18n/context";
import type { MapOverlayState } from "../../../model/overlays/mapOverlays";

export function MapOverlayLayerPanel({
  overlays,
  onOpacityChange,
  onRemove,
  onToggle
}: {
  overlays: MapOverlayState[];
  onOpacityChange: (resourceId: string, opacity: number) => void;
  onRemove: (resourceId: string) => void;
  onToggle: (resourceId: string) => void;
}) {
  const i18n = useI18n();
  if (!overlays.length) return null;
  return (
    <section className="map-application__overlay-layers">
      {overlays.map((overlay) => (
        <article key={overlay.resourceId}>
          <header>
            <Icon icon={overlay.source.type === "raster" ? "media" : "layers"} />
            <span>
              <strong>{overlay.name}</strong>
              <small>{i18n.t("map.overlayDisplayCount", {
                count: overlay.source.type === "mapbox"
                  ? overlay.source.document.layers.length
                  : overlay.displays.length
              })}</small>
            </span>
            <Button
              aria-label={i18n.t("map.toggleLayer")}
              icon={overlay.visible ? "eye-open" : "eye-off"}
              minimal
              onClick={() => onToggle(overlay.resourceId)}
            />
            <Button
              aria-label={i18n.t("map.removeLayer")}
              icon="trash"
              minimal
              onClick={() => onRemove(overlay.resourceId)}
            />
          </header>
          <label className="map-application__layer-style-label">
            <span>{i18n.t("map.opacity")}</span>
            <input
              max="1"
              min="0"
              onChange={(event) => onOpacityChange(
                overlay.resourceId,
                Number(event.currentTarget.value)
              )}
              step="0.05"
              type="range"
              value={overlay.opacity}
            />
          </label>
        </article>
      ))}
    </section>
  );
}
