import { Button, HTMLTable, Tag } from "@blueprintjs/core";
import { ontologyScopedResourceKey } from "#shared/ontology";
import { EmptyState } from "../../../components/common";
import type { I18nApi } from "../../../i18n";
import type { LinkType, ObjectType, Selection } from "../../../shared/types";
import { buildObjectLinkRows } from "./ObjectTypeDetailModel";

export function ObjectLinksTab({
  i18n,
  objectType,
  relatedLinks,
  onSelect
}: {
  i18n: I18nApi;
  objectType: ObjectType;
  relatedLinks: LinkType[];
  onSelect: (selection: Selection) => void;
}) {
  const linkRows = buildObjectLinkRows(objectType, relatedLinks, i18n);

  return (
    <div className="detail-body">
      <HTMLTable compact interactive striped className="data-table detail-table">
        <thead>
          <tr>
            <th>{i18n.t("table.name")}</th>
            <th>{i18n.t("detail.linkDirection")}</th>
            <th>{i18n.t("table.from")}</th>
            <th>{i18n.t("table.to")}</th>
            <th>{i18n.t("table.cardinality")}</th>
            <th>{i18n.t("detail.sourceProperty")}</th>
            <th>{i18n.t("detail.targetProperty")}</th>
            <th>{i18n.t("table.status")}</th>
          </tr>
        </thead>
        <tbody>
          {linkRows.map((link) => {
            const openLink = () => onSelect({ type: "link", id: link.id, payload: link.payload });
            return (
              <tr key={ontologyScopedResourceKey(link.payload)} onClick={openLink}>
                <td>
                  <Button
                    minimal
                    small
                    text={link.name}
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      openLink();
                    }}
                  />
                </td>
                <td>{link.directionLabel}</td>
                <td>{link.from}</td>
                <td>{link.to}</td>
                <td>{link.cardinality}</td>
                <td><code>{link.sourceProperty}</code></td>
                <td><code>{link.targetProperty}</code></td>
                <td><Tag minimal>{link.status}</Tag></td>
              </tr>
            );
          })}
        </tbody>
      </HTMLTable>
      {!relatedLinks.length ? <EmptyState title={i18n.t("detail.noLinks")} description={i18n.t("detail.noLinksDescription")} /> : null}
    </div>
  );
}
