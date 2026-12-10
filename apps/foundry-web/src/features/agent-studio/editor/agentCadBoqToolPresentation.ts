import type { MessageKey } from "../../../i18n";

// The configuration picker, tool details, run history and price dialog use
// these same titles while keeping the protocol tool names unchanged.
export const CAD_BOQ_TOOL_PRESENTATION = {
  "agent.cad": {
    titleKey: "agentStudio.tool.cad",
    descriptionKey: "agentStudio.tool.cadDescription",
    icon: "layout"
  },
  "agent.calculate_price": {
    titleKey: "agentStudio.priceCalculator.title",
    descriptionKey: "agentStudio.priceCalculator.description",
    icon: "calculator"
  }
} satisfies Record<string, { titleKey: MessageKey; descriptionKey: MessageKey; icon: string }>;
