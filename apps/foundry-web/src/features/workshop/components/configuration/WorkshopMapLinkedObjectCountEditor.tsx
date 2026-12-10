import type { WorkshopMapPointLabelRow } from "#shared/workshop";
import { FormGroup, HTMLSelect } from "@blueprintjs/core";
import type { MapRelatedLink } from "../../../map/model/data/mapData";
import { mapLinkedEventCountRowKey } from "../../../map/model/events/mapEventLabels";
import { useI18n } from "../../../../i18n/context";

type LinkedCountRow = Extract<WorkshopMapPointLabelRow, { type: "linked-object-count" }>;

export function WorkshopMapLinkedObjectCountEditor({
  relatedLinks,
  row,
  onChange
}: {
  relatedLinks: readonly MapRelatedLink[];
  row: LinkedCountRow;
  onChange: (row: LinkedCountRow) => void;
}) {
  const i18n = useI18n();
  return <FormGroup label={i18n.t("workshop.map.geometryDisplay.linkedObjects")}>
    <HTMLSelect fill value={workshopLinkedObjectCountRowValue(row)} onChange={(event) => {
      const related = relatedLinks.find((candidate) => (
        workshopLinkedObjectCountRowValue(workshopLinkedObjectCountRow(candidate))
        === event.currentTarget.value
      ));
      if (related) onChange(workshopLinkedObjectCountRow(related));
    }}>
      {relatedLinks.map((related) => {
        const linkedRow = workshopLinkedObjectCountRow(related);
        return <option
          key={workshopLinkedObjectCountRowValue(linkedRow)}
          value={workshopLinkedObjectCountRowValue(linkedRow)}
        >
          {related.link.id} · {related.targetObjectType.id}
        </option>;
      })}
    </HTMLSelect>
  </FormGroup>;
}

export function workshopLinkedObjectCountRow(
  related: MapRelatedLink
): LinkedCountRow {
  return {
    type: "linked-object-count",
    linkTypeId: related.link.id,
    linkedObjectTypeId: related.targetObjectType.id,
    direction: related.direction
  };
}

function workshopLinkedObjectCountRowValue(row: LinkedCountRow): string {
  return mapLinkedEventCountRowKey(row);
}
