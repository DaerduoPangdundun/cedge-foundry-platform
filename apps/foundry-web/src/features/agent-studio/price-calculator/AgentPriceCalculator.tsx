import { Button } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { RuntimeAgentResourceBinding } from "../model/resourceBinding";
import { calculateAgentPrices } from "../services/agentPriceCalculator";
import { PriceCalculatorDialog } from "./PriceCalculatorDialog";

export function AgentPriceCalculator({ binding, toolName = "agent.calculate_price" }: {
  binding: RuntimeAgentResourceBinding | null;
  toolName?: string;
}) {
  const i18n = useI18n();
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(false); }, [binding?.projectId, binding?.resourceId]);
  return <>
    <Button small icon="calculator" text={i18n.t("agentStudio.priceCalculator.title")} disabled={!binding}
      title={!binding ? i18n.t("agentStudio.priceCalculator.bindingRequired") : undefined} onClick={() => setOpen(true)} />
    {open && binding ? <PriceCalculatorDialog isOpen onClose={() => setOpen(false)} calculate={input => calculateAgentPrices(binding, input, toolName)} /> : null}
  </>;
}
