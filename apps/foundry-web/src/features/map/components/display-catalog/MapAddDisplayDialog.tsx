import { Button, Dialog, DialogBody, DialogFooter, Icon } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import type { ObjectType } from "../../../../shared/types";
import { mapDisplayCapabilities } from "../../model/displays/mapDisplayCapabilities";
import type { MapDisplayType } from "../../model/shared/mapTypes";

export type MapAddDisplayDialogProps = {
  isOpen: boolean;
  objectType: ObjectType;
  objectTypes: readonly ObjectType[];
  onAdd: (type: MapDisplayType) => void;
  onClose: () => void;
};

export function MapAddDisplayDialog({
  isOpen,
  objectType,
  objectTypes,
  onAdd,
  onClose
}: MapAddDisplayDialogProps) {
  const i18n = useI18n();
  const capabilities = mapDisplayCapabilities(objectType, objectTypes);
  return (
    <Dialog
      className="map-add-display-dialog"
      icon="layers"
      isOpen={isOpen}
      onClose={onClose}
      title={i18n.t("map.addDisplay")}
    >
      <DialogBody>
        <h4>{i18n.t("map.availableDisplays")}</h4>
        <div className="map-add-display-dialog__catalog">
          {capabilities.map((capability) => (
            <button
              disabled={!capability.available}
              key={capability.type}
              onClick={() => capability.available && onAdd(capability.type)}
              type="button"
            >
              <Icon icon={displayIcon(capability.type)} size={22} />
              <span>
                <strong>{i18n.t(`map.display.${capability.type}`)}</strong>
                <small>{i18n.t(`map.display.${capability.type}.description`)}</small>
                {!capability.available && capability.reason ? (
                  <small className="map-add-display-dialog__reason">
                    {i18n.t(`map.display.unavailable.${capability.reason}`)}
                  </small>
                ) : null}
              </span>
            </button>
          ))}
        </div>
      </DialogBody>
      <DialogFooter actions={<Button onClick={onClose}>{i18n.t("common.cancel")}</Button>} />
    </Dialog>
  );
}

function displayIcon(type: MapDisplayType) {
  if (type === "circle") return "full-circle";
  if (type === "icon") return "map-marker";
  if (type === "heatmap") return "heat-grid";
  if (type === "line-segment") return "flows";
  if (type === "geoshape") return "polygon-filter";
  if (type === "h3-hexagon") return "polygon-filter";
  if (type === "georectified-image") return "media";
  if (type === "choropleth") return "heat-grid";
  if (type === "timeline-event") return "timeline-events";
  if (type === "track-line") return "timeline-line-chart";
  return "series-add";
}
