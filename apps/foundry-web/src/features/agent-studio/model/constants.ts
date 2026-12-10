import type { MessageKey } from "../../../i18n";
import type { AgentTypeOption, ReferenceExample, StudioStepId } from "./types";

export const agentTypes: AgentTypeOption[] = [
  {
    id: "standard",
    titleKey: "agentStudio.type.standard.title",
    descriptionKey: "agentStudio.type.standard.description",
    rows: [
      { icon: "search", textKey: "agentStudio.type.standard.row.search" },
      { icon: "build", textKey: "agentStudio.type.standard.row.actions" },
      { icon: "application", textKey: "agentStudio.type.standard.row.usage" }
    ]
  },
  {
    id: "assist",
    titleKey: "agentStudio.type.assist.title",
    descriptionKey: "agentStudio.type.assist.description",
    rows: [
      { icon: "document", textKey: "agentStudio.type.assist.row.docs" },
      { icon: "eye-open", textKey: "agentStudio.type.assist.row.permissions" },
      { icon: "application", textKey: "agentStudio.type.assist.row.usage" }
    ]
  }
];

export const studioSteps: Array<{ id: StudioStepId; labelKey: MessageKey }> = [
  { id: "agentType", labelKey: "agentStudio.step.agentType" },
  { id: "nameLocation", labelKey: "agentStudio.step.nameLocation" }
];

export const referenceExamples: ReferenceExample[] = [
  {
    id: "transcribed-video",
    titleKey: "agentStudio.example.transcribedVideo.title",
    descriptionKey: "agentStudio.example.transcribedVideo.description",
    marketplaceProductId: "reference-qwen-multimodal-video",
    icon: "video",
    tone: "blue"
  },
  {
    id: "workshop-copilot",
    titleKey: "agentStudio.example.workshopCopilot.title",
    descriptionKey: "agentStudio.example.workshopCopilot.description",
    marketplaceProductId: "reference-workshop-copilot",
    icon: "application",
    tone: "teal"
  },
  {
    id: "function-rag",
    titleKey: "agentStudio.example.functionRag.title",
    descriptionKey: "agentStudio.example.functionRag.description",
    marketplaceProductId: "reference-function-rag",
    icon: "function",
    tone: "violet"
  }
];
