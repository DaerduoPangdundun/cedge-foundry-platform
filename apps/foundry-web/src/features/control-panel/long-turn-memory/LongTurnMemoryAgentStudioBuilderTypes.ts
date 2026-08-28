import type { Dispatch, SetStateAction } from "react";
import type { PlatformLongTurnMemorySearchResponse } from "../../../shared/types";
import type {
  AgentBuilderSection,
  AgentBuilderToolOption,
  AgentInputVariable,
  AgentKnowledgeSource,
  AgentOntologyContext,
  AgentQueryRun,
  AgentRetrievalContextType,
  AgentStudioMode,
  AgentTestRun,
  PublishedAgentSummary
} from "./longTurnMemoryAgentDemoModel";
import type { LongTurnMemoryAgentToolCard } from "./longTurnMemoryAgentDerivedState";
import type { LongTurnMemoryRecommendationSource } from "./longTurnMemoryWorkspaceDerivedState";

type AgentQuerySource = PlatformLongTurnMemorySearchResponse["results"][number];

export type LongTurnMemoryAgentStudioBuilderProps = {
  addAgentInputVariable: () => void;
  addAgentRetrievalContext: (contextType: AgentRetrievalContextType) => void;
  agentAnswerCopied: boolean;
  agentAnswerUseful: boolean;
  agentBuilderSection: AgentBuilderSection;
  agentDraftSavedAt: string | null;
  agentInputVariables: AgentInputVariable[];
  agentInstructionText: string;
  agentInstructionToolMenuOpen: boolean;
  agentOntologyContexts: AgentOntologyContext[];
  agentPublishedAt: string | null;
  agentQueryRun: AgentQueryRun | null;
  agentQuerySourceCount: number;
  agentQuerySources: AgentQuerySource[];
  agentRetrievalContextMenuOpen: boolean;
  agentRetrievalContexts: AgentRetrievalContextType[];
  agentTemperature: number;
  agentTestPrompt: string;
  agentTestRun: AgentTestRun | null;
  agentTestRunning: boolean;
  agentTestRuns: AgentTestRun[];
  agentToolMenuOpen: boolean;
  agentVersion: string;
  configuredDatasetId: string;
  copyAgentAnswer: () => void;
  defaultAgentInstructionText: string;
  draftAgentName: string;
  enabledKnowledgeSources: AgentKnowledgeSource[];
  insertAgentInstructionTool: () => void;
  logicActionTypeApiName: string;
  logicActionTypeTitle: string;
  openAgentKnowledgePicker: () => void;
  publishedAgentSummary: PublishedAgentSummary | null;
  recommendationSources: LongTurnMemoryRecommendationSource[];
  requiredAgentVariables: AgentInputVariable[];
  runPublishedAgentTest: () => void | Promise<void>;
  selectAgentBuilderTool: (toolId: AgentBuilderToolOption["id"]) => void;
  selectedAgentToolCards: LongTurnMemoryAgentToolCard[];
  setAgentAnswerUseful: Dispatch<SetStateAction<boolean>>;
  setAgentBuilderSection: Dispatch<SetStateAction<AgentBuilderSection>>;
  setAgentInstructionToolMenuOpen: Dispatch<SetStateAction<boolean>>;
  setAgentRetrievalContextMenuOpen: Dispatch<SetStateAction<boolean>>;
  setAgentStudioMode: Dispatch<SetStateAction<AgentStudioMode>>;
  setAgentTemperature: Dispatch<SetStateAction<number>>;
  setAgentTestPrompt: Dispatch<SetStateAction<string>>;
  setAgentTestRun: Dispatch<SetStateAction<AgentTestRun | null>>;
  setAgentTestRunning: Dispatch<SetStateAction<boolean>>;
  setAgentToolMenuOpen: Dispatch<SetStateAction<boolean>>;
  updateAgentInputVariable: (id: string, patch: Partial<AgentInputVariable>) => void;
  updateAgentInstructionDraft: (value: string) => void;
};
