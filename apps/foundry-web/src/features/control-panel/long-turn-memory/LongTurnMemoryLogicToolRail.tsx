import { Button } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import { useI18n } from "../../../i18n/context";
import {
  AGENT_MEMORY_LOGIC_SIDE_TOOLS,
  type LogicSideTool
} from "./longTurnMemoryLogicDemoModel";

export function LongTurnMemoryLogicToolRail({
  logicSideTool,
  setLogicSideTool
}: {
  logicSideTool: LogicSideTool;
  setLogicSideTool: Dispatch<SetStateAction<LogicSideTool>>;
}) {
  const i18n = useI18n();

  return (
    <nav className="aip-control-long-turn-logic-tool-rail" aria-label={i18n.t("aipControl.longTurnMemory.logicTools")}>
      {AGENT_MEMORY_LOGIC_SIDE_TOOLS.map((tool) => (
        <Button
          key={tool.id}
          className={logicSideTool === tool.id ? "is-active" : undefined}
          icon={tool.icon}
          minimal
          onClick={() => setLogicSideTool(tool.id)}
        >
          {i18n.t(tool.labelKey)}
        </Button>
      ))}
    </nav>
  );
}
