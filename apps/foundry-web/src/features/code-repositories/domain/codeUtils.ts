import type {
  FileExplorerRecord,
  FoundryCodeCheck,
  FoundryCodeFile,
  FoundryCodeProjectContext,
  FoundryCodeTreeItem
} from "../../../shared/types";

export type CodeProjectQueryContext = {
  defaultPortfolio: string;
  projectContext: FileExplorerRecord | FoundryCodeProjectContext | null;
};

export function firstFileInTree(item: FoundryCodeTreeItem | null): FoundryCodeTreeItem | null {
  if (!item) return null;
  if (item.kind === "file") return item;
  for (const child of item.children ?? []) {
    const file = firstFileInTree(child);
    if (file) return file;
  }
  return null;
}

export function firstPythonFileInTree(item: FoundryCodeTreeItem | null): FoundryCodeTreeItem | null {
  if (!item) return null;
  if (item.kind === "file" && (item.language === "python" || item.path.endsWith(".py"))) return item;
  for (const child of item.children ?? []) {
    const file = firstPythonFileInTree(child);
    if (file) return file;
  }
  return null;
}

export function updateTreeChildren(tree: FoundryCodeTreeItem | null, path: string, children: FoundryCodeTreeItem[]): FoundryCodeTreeItem | null {
  if (!tree) return tree;
  if (tree.path === path) return { ...tree, children };
  if (!tree.children?.length) return tree;
  return {
    ...tree,
    children: tree.children.map((child) => updateTreeChildren(child, path, children) ?? child)
  };
}

export function formatBytes(value?: number): string {
  if (!value) return "";
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

export function languageForPath(path: string): string | undefined {
  if (path.endsWith(".py")) return "python";
  if (path.endsWith(".json")) return "json";
  if (path.endsWith(".md")) return "markdown";
  if (path.endsWith(".sql")) return "sql";
  if (path.endsWith(".ts") || path.endsWith(".tsx")) return "typescript";
  if (path.endsWith(".js")) return "javascript";
  if (path.endsWith(".yaml") || path.endsWith(".yml")) return "yaml";
  if (path.endsWith(".css")) return "css";
  return undefined;
}

export function codeNodeIcon(item: Pick<FoundryCodeTreeItem, "kind" | "language">, expanded = false): string {
  if (item.kind === "directory") return expanded ? "folder-open" : "folder-close";
  if (item.language === "python") return "code";
  if (item.language === "json") return "properties";
  if (item.language === "markdown") return "manual";
  return "document";
}

export function monacoLanguage(file: FoundryCodeFile | null): string {
  if (!file) return "plaintext";
  if (file.language === "python") return "python";
  if (file.language === "json") return "json";
  if (file.language === "markdown") return "markdown";
  if (file.language === "typescript") return "typescript";
  if (file.language === "javascript") return "javascript";
  if (file.language === "sql") return "sql";
  if (file.language === "yaml") return "yaml";
  if (file.language === "css") return "css";
  return "plaintext";
}

export function fileName(path: string): string {
  return path.split("/").pop() || path;
}

export function shortLabel(value: string, maxLength = 34): string {
  return value.length > maxLength ? `${value.slice(0, maxLength - 1)}...` : value;
}

export function toVsCodeUri(path: string): string {
  return `vscode://file/${encodeURI(path.replace(/\\/g, "/"))}`;
}

export function starterContentForPath(path: string): string {
  if (path.endsWith(".json")) return "{\n  \n}\n";
  if (path.endsWith(".md")) return `# ${fileName(path).replace(/\.md$/i, "")}\n`;
  if (path.endsWith(".py")) return "\n";
  return "";
}

export function checkIntent(status: FoundryCodeCheck["status"]): "success" | "warning" | "danger" {
  if (status === "passing") return "success";
  if (status === "warning") return "warning";
  return "danger";
}

export function formatTime(locale: string, value?: string): string {
  if (!value) return "N/A";
  return new Date(value).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
}

export function toCodeProjectContext(
  project: FileExplorerRecord | FoundryCodeProjectContext | null,
  defaultPortfolio = "Runtime Workspace"
): FoundryCodeProjectContext | undefined {
  if (!project) return undefined;
  if ("projectId" in project) return project;
  const portfolio = project.portfolio || defaultPortfolio;
  return {
    projectId: project.id,
    name: project.name,
    portfolio,
    location: `/${portfolio}/${project.name}`,
    pathSegments: [portfolio, project.name]
  };
}

export function withProjectQuery(
  path: string,
  project: FileExplorerRecord | FoundryCodeProjectContext | null,
  defaultPortfolio?: string
): string {
  const context = toCodeProjectContext(project, defaultPortfolio);
  if (!context) return path;
  const params = new URLSearchParams({
    projectId: context.projectId,
    projectName: context.name,
    portfolio: context.portfolio
  });
  return `${path}${path.includes("?") ? "&" : "?"}${params.toString()}`;
}
