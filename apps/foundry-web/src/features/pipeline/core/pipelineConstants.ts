import type { MessageKey } from "../../../i18n";
import type { PipelineActionId, PipelineWelcomeActionId } from "./pipelineTypes";

export const nodeWidthPct = 18.5;
export const nodeHeightPct = 8;
export const nodeMinXPct = -18;
export const nodeMinYPct = -60;
export const nodeMaxYPct = 160;
export const minZoom = 0.55;
export const maxZoom = 1.8;
export const defaultViewport = { x: 0, y: 0, zoom: 1 };
export const pipelineWelcomeActionIds: PipelineWelcomeActionId[] = ["foundryData", "importToFoundry", "uploadLocal", "imageTable", "manualEntry"];

export const actionLabelKeys: Record<PipelineActionId, MessageKey> = {
  select: "pipeline.tool.select",
  remove: "pipeline.tool.remove",
  layout: "pipeline.tool.layout",
  text: "pipeline.tool.text",
  addData: "pipeline.tool.addData",
  parameters: "pipeline.tool.parameters",
  customFunctions: "pipeline.customFunctions.title",
  transform: "pipeline.action.transform",
  split: "pipeline.action.split",
  join: "pipeline.action.join",
  union: "pipeline.action.union",
  useLlm: "pipeline.action.useLlm",
  generate: "pipeline.action.generate",
  explain: "pipeline.action.explain",
  trainedModel: "pipeline.action.trainedModel",
  addOutput: "pipeline.action.addOutput",
  inspectOutput: "pipeline.action.inspectOutput",
  addPipelineOutput: "pipeline.action.addPipelineOutput"
};

export const transformActions: Array<{ id: PipelineActionId; icon: string; tone: string; titleKey?: MessageKey }> = [
  { id: "transform", icon: "flow-linear", tone: "blue" },
  { id: "split", icon: "layout-hierarchy", tone: "green" },
  { id: "join", icon: "git-merge", tone: "teal" },
  { id: "union", icon: "merge-columns", tone: "red" },
  { id: "useLlm", icon: "clean", tone: "purple" },
  { id: "generate", icon: "generate", tone: "purple" },
  { id: "explain", icon: "lightbulb", tone: "blue" },
  { id: "trainedModel", icon: "cube", tone: "purple", titleKey: "pipeline.action.applyModelToTable" },
  { id: "addOutput", icon: "add", tone: "gold" }
];

export const pipelineWelcomeActions: Array<{ id: PipelineWelcomeActionId; icon: string; titleKey: MessageKey; descriptionKey: MessageKey }> = [
  {
    id: "foundryData",
    icon: "download",
    titleKey: "pipeline.welcome.foundryData.title",
    descriptionKey: "pipeline.welcome.foundryData.description"
  },
  {
    id: "importToFoundry",
    icon: "database",
    titleKey: "pipeline.welcome.importToFoundry.title",
    descriptionKey: "pipeline.welcome.importToFoundry.description"
  },
  {
    id: "uploadLocal",
    icon: "upload",
    titleKey: "pipeline.welcome.uploadLocal.title",
    descriptionKey: "pipeline.welcome.uploadLocal.description"
  },
  {
    id: "imageTable",
    icon: "media",
    titleKey: "pipeline.welcome.imageTable.title",
    descriptionKey: "pipeline.welcome.imageTable.description"
  },
  {
    id: "manualEntry",
    icon: "edit",
    titleKey: "pipeline.welcome.manualEntry.title",
    descriptionKey: "pipeline.welcome.manualEntry.description"
  }
];

export const canvasToolGroups: Array<{ labelKey: MessageKey; tools: Array<{ id: PipelineActionId; icon: string; titleKey?: MessageKey }> }> = [
  {
    labelKey: "pipeline.tools",
    tools: [
      { id: "select", icon: "move", titleKey: "pipeline.tools" },
      { id: "select", icon: "select" }
    ]
  },
  { labelKey: "pipeline.tool.select", tools: [{ id: "select", icon: "locate" }] },
  { labelKey: "pipeline.tool.remove", tools: [{ id: "remove", icon: "trash" }] },
  {
    labelKey: "pipeline.tool.layout",
    tools: [
      { id: "layout", icon: "layout-auto" },
      { id: "layout", icon: "grid" }
    ]
  },
  { labelKey: "pipeline.tool.text", tools: [{ id: "text", icon: "style" }] }
];
