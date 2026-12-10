import type { CodeBuildRecord } from "#shared/code";
import type { CodeBranchComparison, CodeCommit } from "../core/domain.js";
import { CodeServiceError } from "../core/domain.js";
import type { CodeCommittedBranchSnapshot, RepositoryProvider } from "../repositories/repository_provider.js";
import type { PostgresCodeBranchRecord, PostgresCodeFileRecord } from "../repositories/code_persistence.js";
import { codeBuildSourceFiles, codeSourceDigest } from "../build/code_source_digest.js";
import { assertBranchName } from "./postgres_code_model.js";

const CODE_BRANCH_DIFF_MAX_BYTES = 200_000;

export function compareCommittedCodeBranchFiles(
  base: string,
  head: string,
  baseFiles: PostgresCodeFileRecord[],
  headFiles: PostgresCodeFileRecord[]
): Pick<CodeBranchComparison, "files" | "diff" | "diffTruncated"> {
  const baseByPath = new Map(baseFiles.map((file) => [file.path, file]));
  const headByPath = new Map(headFiles.map((file) => [file.path, file]));
  const paths = [...new Set([...baseByPath.keys(), ...headByPath.keys()])].sort();
  const files = paths.flatMap((path): CodeBranchComparison["files"] => {
    const baseFile = baseByPath.get(path);
    const headFile = headByPath.get(path);
    if (baseFile?.content === headFile?.content) return [];
    return [{
      path,
      status: !baseFile ? "added" : !headFile ? "deleted" : "modified",
      language: headFile?.language ?? baseFile?.language ?? "text",
      modifiedAt: headFile?.modifiedAt ?? baseFile?.modifiedAt
    }];
  });
  const { diff, truncated } = renderCodeBranchDiff(base, head, files, baseByPath, headByPath);
  return { files, diff, diffTruncated: truncated || undefined };
}

export function renderCodeBranchDiff(
  base: string,
  head: string,
  files: readonly { path: string }[],
  baseByPath: ReadonlyMap<string, PostgresCodeFileRecord>,
  headByPath: ReadonlyMap<string, PostgresCodeFileRecord>
): { diff: string; truncated: boolean } {
  const sections: string[] = [];
  let bytes = 0;
  let truncated = false;
  for (const { path } of files) {
    const baseContent = baseByPath.get(path)?.content ?? "";
    const headContent = headByPath.get(path)?.content ?? "";
    const section = [
      `diff --foundry a/${path} b/${path}`,
      `--- ${baseByPath.has(path) ? `${base}/${path}` : "/dev/null"}`,
      `+++ ${headByPath.has(path) ? `${head}/${path}` : "/dev/null"}`,
      ...baseContent.split("\n").map((line) => `-${line}`),
      ...headContent.split("\n").map((line) => `+${line}`)
    ].join("\n");
    const sectionBytes = Buffer.byteLength(section, "utf8");
    if (bytes + sectionBytes > CODE_BRANCH_DIFF_MAX_BYTES) {
      truncated = true;
      break;
    }
    sections.push(section);
    bytes += sectionBytes;
  }
  return { diff: sections.join("\n\n"), truncated };
}

export async function loadCommittedCodeBranchSnapshot(options: {
  repoId: string;
  branchName: string;
  expectedCommitHash?: string;
  branches: PostgresCodeBranchRecord[];
  listCommits: (branch: PostgresCodeBranchRecord) => Promise<CodeCommit[]>;
  listFiles: (branch: PostgresCodeBranchRecord, commit: CodeCommit) => Promise<PostgresCodeFileRecord[]>;
}): Promise<CodeCommittedBranchSnapshot> {
  const name = (options.branchName || "").trim();
  assertBranchName(name);
  const branch = options.branches.find((candidate) => candidate.name === name);
  if (!branch) throw new CodeServiceError(`branch not found: ${name}`, { status: 404 });
  const commits = await options.listCommits(branch);
  const commit = commits.sort((left, right) => right.committedAt.localeCompare(left.committedAt))[0];
  if (!commit) throw new CodeServiceError(`branch ${name} has no committed snapshot`, { status: 409 });
  if (options.expectedCommitHash && commit.hash !== options.expectedCommitHash) {
    throw new CodeServiceError(`branch ${name} changed before validation started`, { status: 409 });
  }
  return codeCommittedSnapshot(options.repoId, name, commit.hash, await options.listFiles(branch, commit));
}

export function codeCommittedSnapshot(repoId: string, branch: string, commitHash: string, records: PostgresCodeFileRecord[]): CodeCommittedBranchSnapshot {
  const files = records.map((file) => ({
    repoId,
    path: file.path,
    language: file.language,
    content: file.content,
    size: file.size,
    modifiedAt: file.modifiedAt
  }));
  return {
    repoId,
    branch,
    commitHash,
    sourceDigest: codeSourceDigest(codeBuildSourceFiles(files)),
    files
  };
}

export async function readCodeBuildSourceSnapshot(repositories: RepositoryProvider, build: CodeBuildRecord): Promise<CodeCommittedBranchSnapshot> {
  if (build.status !== "succeeded" || !build.artifact || !build.sourceCommitHash) {
    throw new CodeServiceError("This build has no committed source snapshot", { status: 409 });
  }
  const snapshot = await repositories.readArchivedCommitSnapshot(build.repoId, build.branch, build.sourceCommitHash);
  if (snapshot.sourceDigest !== build.artifact.sourceDigest) {
    throw new CodeServiceError("The archived source does not match the build", { status: 409 });
  }
  return snapshot;
}
