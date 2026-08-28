import type { MessageKey } from "../../../../i18n";
import type {
  FoundryCodeProposal,
  FoundryCodeRepo,
  FoundryCodeRepositoryKind,
  FoundryCodeRepositoryTemplate,
  Selection
} from "../../../../shared/types";
import { matchesQuery } from "../../../../shared/utils";

export type CodeHomeCardId = "pipelines" | "functions" | "analytics" | "models" | "applications";
export type CodeHomeView = "all" | "vscode" | "learn";

export type CodeHomeCard = {
  id: CodeHomeCardId;
  titleKey: MessageKey;
  descriptionKey: MessageKey;
  icon: string;
  repositoryKind: Exclude<FoundryCodeRepositoryKind, "general">;
  repoHints: string[];
};

export const codeHomeCards: CodeHomeCard[] = [
  {
    id: "pipelines",
    titleKey: "code.home.pipelines.title",
    descriptionKey: "code.home.pipelines.description",
    icon: "flow-linear",
    repositoryKind: "pipeline",
    repoHints: ["pipeline", "transform", "python", "sql", "java"]
  },
  {
    id: "functions",
    titleKey: "code.home.functions.title",
    descriptionKey: "code.home.functions.description",
    icon: "function",
    repositoryKind: "function",
    repoHints: ["function", "workshop", "osdk", "typescript", "javascript"]
  },
  {
    id: "analytics",
    titleKey: "code.home.analytics.title",
    descriptionKey: "code.home.analytics.description",
    icon: "timeline-line-chart",
    repositoryKind: "analysis",
    repoHints: ["analytics", "analysis", "notebook", "python"]
  },
  {
    id: "models",
    titleKey: "code.home.models.title",
    descriptionKey: "code.home.models.description",
    icon: "cube",
    repositoryKind: "model",
    repoHints: ["model", "ml", "machine", "python"]
  },
  {
    id: "applications",
    titleKey: "code.home.applications.title",
    descriptionKey: "code.home.applications.description",
    icon: "applications",
    repositoryKind: "application",
    repoHints: ["app", "application", "workspace", "osdk", "typescript", "javascript"]
  }
];

export function isCodeHomeCardId(value: unknown): value is CodeHomeCardId {
  return typeof value === "string" && codeHomeCards.some((card) => card.id === value);
}

export function selectCodeHomeCard(cardId: CodeHomeCardId | null | undefined): CodeHomeCard | null {
  return cardId ? codeHomeCards.find((card) => card.id === cardId) ?? null : null;
}

export function codeHomeCardIdFromSelection(selection: Selection): CodeHomeCardId | null {
  if (selection?.type !== "projectNewResource" || !selection.payload || typeof selection.payload !== "object") return null;
  const payload = selection.payload as Record<string, unknown>;
  if (isCodeHomeCardId(payload.codeHomeCardId)) return payload.codeHomeCardId;
  if (payload.resourceType === "runtime-logic") return "functions";
  if (payload.resourceType === "data-pipeline") return "pipelines";
  return null;
}

export function codeRepositoryOpenIntentFromSelection(selection: Selection): { repoId: string; entrypoint?: string } | null {
  if (!selection?.payload || typeof selection.payload !== "object") return null;
  if (!["projectRepository", "foundryCodeRepository", "foundryFilerepository"].includes(selection.type)) return null;
  const payload = selection.payload as Record<string, unknown>;
  const repoRecord = payload.repo && typeof payload.repo === "object" && !Array.isArray(payload.repo)
    ? payload.repo as Record<string, unknown>
    : payload;
  const repoId = typeof payload.repoId === "string"
    ? payload.repoId
    : typeof repoRecord.repoId === "string"
      ? repoRecord.repoId
      : typeof selection.id === "string"
        ? selection.id.replace(/^repo-/, "")
        : "";
  if (!repoId) return null;
  const entrypoint = typeof payload.entrypoint === "string"
    ? payload.entrypoint
    : typeof repoRecord.entrypoint === "string"
      ? repoRecord.entrypoint
      : undefined;
  return { repoId, entrypoint };
}

export function filterCodeHomeCards(
  query: string,
  templates: readonly FoundryCodeRepositoryTemplate[],
  translate: (key: MessageKey) => string,
  cards: readonly CodeHomeCard[] = codeHomeCards
): CodeHomeCard[] {
  const text = query.trim().toLowerCase();
  if (!text) return [...cards];
  return cards.filter((card) => {
    const title = translate(card.titleKey).toLowerCase();
    const description = translate(card.descriptionKey).toLowerCase();
    const cardTemplates = templates.filter((template) => template.kind === card.repositoryKind);
    return title.includes(text)
      || description.includes(text)
      || card.repoHints.some((hint) => hint.includes(text))
      || cardTemplates.some((template) => [
        template.name,
        template.description,
        ...template.languages,
        ...template.tags,
        ...template.capabilities
      ].join(" ").toLowerCase().includes(text));
  });
}

export function filterCodeHomeRepos(repos: readonly FoundryCodeRepo[], query: string): FoundryCodeRepo[] {
  const text = query.trim().toLowerCase();
  const ordered = [...repos].sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
  if (!text) return ordered;
  return ordered.filter((item) => matchesQuery(text, {
    repoId: item.repoId,
    name: item.name,
    description: item.description,
    kind: item.kind,
    templateId: item.templateId,
    languages: item.languages,
    capabilities: item.capabilities,
    tags: item.tags
  }));
}

export function filterCodeHomePullRequests(
  proposals: readonly FoundryCodeProposal[],
  view: CodeHomeView,
  query: string,
  currentUserId: string | null,
  locale?: string
): FoundryCodeProposal[] {
  const text = query.trim().toLocaleLowerCase(locale);
  return proposals.filter((proposal) => {
    if (proposal.status !== "open" && proposal.status !== "blocked") return false;
    if (view === "vscode" && (!currentUserId || proposal.createdBy !== currentUserId)) return false;
    if (view === "learn") return false;
    if (!text) return true;
    return [proposal.title, proposal.createdBy, proposal.branch, proposal.proposalId]
      .some((value) => value.toLocaleLowerCase(locale).includes(text));
  });
}

export function codeHomeTemplatesForCard(
  templates: readonly FoundryCodeRepositoryTemplate[],
  card: CodeHomeCard | null
): FoundryCodeRepositoryTemplate[] {
  return card ? templates.filter((template) => template.kind === card.repositoryKind) : [];
}

export function selectInitialCodeHomeTemplate(
  templates: readonly FoundryCodeRepositoryTemplate[],
  card: CodeHomeCard
): FoundryCodeRepositoryTemplate | null {
  return templates.find((template) => template.kind === card.repositoryKind) ?? null;
}

export function selectDeveloperHomeRepo(
  repos: readonly FoundryCodeRepo[],
  defaultRepoId: string | undefined,
  card?: CodeHomeCard | null
): FoundryCodeRepo | null {
  if (!repos.length) return null;
  if (card) {
    const matched = repos.find((repo) => {
      const haystack = [
        repo.repoId,
        repo.name,
        ...(repo.capabilities ?? []),
        ...(repo.languages ?? [])
      ].join(" ").toLowerCase();
      return card.repoHints.some((hint) => haystack.includes(hint));
    });
    if (matched) return matched;
  }
  return repos.find((repo) => repo.repoId === defaultRepoId) ?? repos[0] ?? null;
}
