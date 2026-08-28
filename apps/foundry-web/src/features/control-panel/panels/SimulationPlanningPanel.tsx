import { Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import { SimulationSystemDraftPlanningPanelLoader } from "../../simulation/SimulationSystemDraftPlanningPanelLoader";
import "./SimulationPlanningPanel.css";

export function ControlPanelSimulationPlanning() {
  const i18n = useI18n();
  return (
    <>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("controlPanel.simulationPlanning.title")}</h1>
            <p>{i18n.t("controlPanel.simulationPlanning.subtitle")}</p>
          </div>
          <div className="control-panel-simulation-planning-header-status">
            <Tag icon="eye-open" minimal>
              {i18n.t("controlPanel.simulationPlanning.readOnly")}
            </Tag>
          </div>
        </div>
      </header>
      <div className="control-panel-home-body control-panel-simulation-planning-body">
        <SimulationSystemDraftPlanningPanelLoader />
      </div>
    </>
  );
}
