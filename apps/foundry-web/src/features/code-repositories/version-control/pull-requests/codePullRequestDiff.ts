export type PullRequestDiffLine = {
  kind: "addition" | "deletion" | "context";
  content: string;
  oldLine?: number;
  newLine?: number;
};

export type PullRequestFileDiff = {
  path: string;
  lines: PullRequestDiffLine[];
};

export function parsePullRequestDiff(diff: string): PullRequestFileDiff[] {
  const files: PullRequestFileDiff[] = [];
  let current: PullRequestFileDiff | undefined;
  let oldLine = 0;
  let newLine = 0;

  for (const rawLine of diff.split(/\r?\n/)) {
    const fileMatch = /^diff --foundry a\/(.+?) b\/(.+)$/u.exec(rawLine);
    if (fileMatch) {
      current = { path: fileMatch[2] ?? fileMatch[1] ?? "", lines: [] };
      files.push(current);
      oldLine = 0;
      newLine = 0;
      continue;
    }
    if (!current || rawLine.startsWith("--- ") || rawLine.startsWith("+++ ")) continue;
    if (rawLine.startsWith("-")) {
      oldLine += 1;
      current.lines.push({ kind: "deletion", content: rawLine.slice(1), oldLine });
      continue;
    }
    if (rawLine.startsWith("+")) {
      newLine += 1;
      current.lines.push({ kind: "addition", content: rawLine.slice(1), newLine });
      continue;
    }
    oldLine += 1;
    newLine += 1;
    current.lines.push({ kind: "context", content: rawLine, oldLine, newLine });
  }
  return files.filter((file) => file.path);
}
