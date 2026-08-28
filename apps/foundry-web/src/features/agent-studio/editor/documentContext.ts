import type { PlatformAgentRetrievalContextBinding } from "#shared/agents";
import {
  PROJECT_KNOWLEDGE_RETRIEVAL_LIMIT,
  PROJECT_KNOWLEDGE_RETRIEVAL_MAX_CONTEXT_CHARS,
  PROJECT_KNOWLEDGE_RETRIEVAL_SCORE_THRESHOLD
} from "./retrievalContextConfig";

export function createDefaultRetrievalContext(
  title: string,
  scope: Partial<Pick<PlatformAgentRetrievalContextBinding, "projectId" | "resourceId" | "resourceType">>
): PlatformAgentRetrievalContextBinding {
  return {
    contextId: "primary-long-turn-memory",
    sourceType: "long_turn_memory",
    title,
    mode: "relevant_chunks",
    ...scope,
    indexId: "platform_long_turn_memory",
    limit: PROJECT_KNOWLEDGE_RETRIEVAL_LIMIT,
    scoreThreshold: PROJECT_KNOWLEDGE_RETRIEVAL_SCORE_THRESHOLD,
    maxContextChars: PROJECT_KNOWLEDGE_RETRIEVAL_MAX_CONTEXT_CHARS
  };
}

export function documentContextDatasetId(resourceId: string): string {
  const normalized = resourceId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 96);
  return `${normalized || "chatbot"}-document-context`;
}
