import type { PlatformAgentKnowledgeSourceBinding, PlatformAgentPublishSettings } from "#shared/agents";
import type { DocumentationKnowledgeSource } from "./documentationKnowledgeSources";

type KnowledgeSourceKey = Pick<PlatformAgentKnowledgeSourceBinding, "sourceType" | "sourceId">;

export type DocumentationKnowledgeSourceReferenceCopy = {
  descriptionTemplate: string;
  notepadLabel: string;
  projectLabel: string;
  projectResourceTemplate: string;
  referenceTemplate: string;
};

export type DocumentationTestPromptCopy = {
  datasetDefaultTopic: string;
  datasetDefaultTitle: string;
  datasetTemplate: string;
  notepadDefaultTopic: string;
  notepadDefaultTitle: string;
  notepadTemplate: string;
};

const defaultDocumentationReferenceCopy: DocumentationKnowledgeSourceReferenceCopy = {
  descriptionTemplate: "Description: {description}.",
  notepadLabel: "Notepad documentation",
  projectLabel: "project documentation",
  projectResourceTemplate: "Project resource: {projectId}/{resourceId}.",
  referenceTemplate: "Use {label} \"{title}\" as reference knowledge."
};

const defaultDocumentationTestPromptCopy: DocumentationTestPromptCopy = {
  datasetDefaultTopic: "the documented guidance",
  datasetDefaultTitle: "the bound documentation",
  datasetTemplate: "Using {title}, answer a user question that follows {topic}. Mention the relevant documented constraints, thresholds, or procedures if they apply.",
  notepadDefaultTopic: "the support policy",
  notepadDefaultTitle: "the bound Notepad documentation",
  notepadTemplate: "Using {title}, draft a customer support response that follows {topic}. Mention the relevant refund, tone, and escalation guidance if it applies."
};

export function sameKnowledgeSource(left: KnowledgeSourceKey, right: KnowledgeSourceKey): boolean {
  return left.sourceType === right.sourceType && left.sourceId === right.sourceId;
}

export function mergeKnowledgeSourceBindings(
  existingSources: PlatformAgentKnowledgeSourceBinding[] = [],
  incomingSources: PlatformAgentKnowledgeSourceBinding[]
): PlatformAgentKnowledgeSourceBinding[] {
  return incomingSources.reduce((current, source) => {
    const existingIndex = current.findIndex((candidate) => sameKnowledgeSource(candidate, source));
    if (existingIndex === -1) return [...current, source];
    return current.map((candidate, index) => index === existingIndex ? { ...candidate, ...source } : candidate);
  }, existingSources);
}

export function documentationKnowledgeSourceBinding(source: DocumentationKnowledgeSource): PlatformAgentKnowledgeSourceBinding {
  return {
    sourceType: source.sourceType,
    sourceId: source.datasetId,
    title: source.title,
    projectId: source.projectId,
    resourceId: source.resourceId,
    resourceType: source.resourceType,
    ...(source.description ? { description: source.description } : {}),
    ...(source.body ? { content: source.body } : {})
  };
}

export function documentationKnowledgeSourceReference(
  source: DocumentationKnowledgeSource,
  copy: DocumentationKnowledgeSourceReferenceCopy = defaultDocumentationReferenceCopy
): string {
  const label = source.sourceType === "notepad" ? copy.notepadLabel : copy.projectLabel;
  return [
    formatDocumentationReference(copy.referenceTemplate, { label, title: source.title }),
    formatDocumentationReference(copy.projectResourceTemplate, { projectId: source.projectId, resourceId: source.resourceId }),
    source.description ? formatDocumentationReference(copy.descriptionTemplate, { description: source.description }) : ""
  ].filter(Boolean).join(" ");
}

function formatDocumentationReference(template: string, values: Record<string, string>): string {
  return Object.entries(values).reduce(
    (current, [key, value]) => current.replaceAll(`{${key}}`, value),
    template
  );
}

export function documentationTestPrompt(
  settings: PlatformAgentPublishSettings,
  copy: DocumentationTestPromptCopy = defaultDocumentationTestPromptCopy
): string | null {
  const source = settings.knowledgeSources?.find((candidate) => candidate.sourceType === "notepad") ?? settings.knowledgeSources?.[0];
  if (!source) return null;
  const isNotepad = source.sourceType === "notepad";
  const title = source.title.trim() || (isNotepad ? copy.notepadDefaultTitle : copy.datasetDefaultTitle);
  const topic = source.description?.trim() || (isNotepad ? copy.notepadDefaultTopic : copy.datasetDefaultTopic);
  return source.sourceType === "notepad"
    ? formatDocumentationReference(copy.notepadTemplate, { title, topic })
    : formatDocumentationReference(copy.datasetTemplate, { title, topic });
}
