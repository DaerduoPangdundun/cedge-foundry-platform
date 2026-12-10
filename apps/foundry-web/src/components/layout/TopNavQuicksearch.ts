export interface TopNavQuicksearchCommand {
  context: string;
  keywords: readonly string[];
  title: string;
}

export const workflowLineageQuicksearchKeywords = [
  "workflow lineage",
  "lineage",
  "工作流程",
  "工作流血缘",
  "血缘"
] as const;

export function topNavQuicksearchMatches(
  command: TopNavQuicksearchCommand,
  query: string
): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [command.title, command.context, ...command.keywords]
    .join(" ")
    .toLowerCase()
    .includes(needle);
}
