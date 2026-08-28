import { Icon } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import {
  sourceTypeIcon,
  type Source,
  type SourceType
} from "../domain/sourceCreationModel";


import { ConnectorLogo } from '../catalog/ConnectorLogo';

export function SourceWizardDiagram({ sourceType, source }: { sourceType: SourceType; source?: Source }) {
  const i18n = useI18n();
  return (
    <div className="dc-source-wizard-flow" aria-hidden="true">
      <div>
        <ConnectorLogo icon={sourceTypeIcon(sourceType.icon)} iconUrl={sourceType.iconUrl} />
        <strong>{i18n.t("dataConnection.term.source")}</strong>
      </div>
      <span />
      <div>
        <Icon icon="console" />
        <strong>{i18n.t("dataConnection.term.connectorPath")}</strong>
      </div>
      <span />
      <div>
        <Icon icon="flow-linear" />
        <strong>{i18n.t("dataConnection.term.sync")}</strong>
      </div>
      <span />
      <div>
        <Icon icon={source?.status === "ready" ? "tick-circle" : "issue"} />
        <strong>{i18n.t("dataConnection.term.foundry")}</strong>
      </div>
    </div>
  );
}

