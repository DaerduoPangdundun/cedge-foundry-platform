import { Button, Icon, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import { dataConnectionText } from "../../i18n/dataConnectionI18n";
import {
  type ConnectionTypeCardModel
} from "../domain/sourceCreationModel";


import { ConnectorLogo } from './ConnectorLogo';

function ConnectionTypeDiagram({ nodes }: { nodes: Array<"cloud" | "agent" | "target"> }) {
  const modeClass = nodes.length === 3 ? "agent" : "direct";
  return (
    <div className={`dc-connection-type-diagram ${modeClass}`} aria-hidden="true">
      {nodes.map((node, index) => (
        <span className="dc-connection-type-diagram-node" key={`${node}-${index}`}>
          {index > 0 ? <i /> : null}
          <Icon icon={node === "cloud" ? "cloud" : node === "agent" ? "console" : "locate"} />
        </span>
      ))}
    </div>
  );
}

export function ConnectionTypeCard({
  card,
  selected,
  onSelect
}: {
  card: ConnectionTypeCardModel;
  selected: boolean;
  onSelect: () => void;
}) {
  const i18n = useI18n();
  return (
    <article className={`dc-connection-type-card ${selected ? "selected" : ""}`}>
      <label className="dc-connection-type-radio">
        <input aria-label={dataConnectionText(i18n, card.title)} checked={selected} onChange={onSelect} type="radio" />
      </label>
      <div className="dc-connection-type-card-hero">
        <ConnectionTypeDiagram nodes={card.diagram} />
        <strong>{dataConnectionText(i18n, card.title)}</strong>
        <p>{dataConnectionText(i18n, card.subtitle)}</p>
      </div>
      <div className="dc-connection-type-rows">
        {card.rows.map((row) => (
          <div className="dc-connection-type-row" key={`${card.id}-${row.icon}-${row.text}`}>
            <Icon className={`dc-connection-type-row-icon ${row.tone}`} icon={row.icon as never} />
            <span>{dataConnectionText(i18n, row.text)}</span>
          </div>
        ))}
      </div>
      <div className="dc-connection-type-requirements">
        <strong>{i18n.t("dataConnection.term.requirements")}</strong>
        <ul>
          {card.requirements.map((requirement) => <li key={requirement}>{dataConnectionText(i18n, requirement)}</li>)}
        </ul>
      </div>
      <Button fill onClick={onSelect} text={i18n.t(selected ? "dataConnection.term.selected" : "dataConnection.term.select")} />
    </article>
  );
}

