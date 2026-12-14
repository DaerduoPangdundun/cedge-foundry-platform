import { lazy, Suspense } from "react";
import type { CodeMode } from "../domain/codeTypes";
import type { CodeBranchesPageProps } from "../version-control/branches/CodeBranchesPage";
import type { CodeChecksPageProps } from "../delivery/checks/CodeChecksPage";
import type { CodeLineagePageProps } from "../lineage/CodeLineagePage";
import type { CodeRepositoryActivityPageProps } from "../activity/CodeRepositoryActivityPage";
import type { CodePullRequestsPageProps } from "../version-control/pull-requests/CodePullRequestsPage";
import type { CodeSettingsPageProps } from "../settings/CodeSettingsPage";
import { CodeWorkspaceLoadingFallback } from "./CodeWorkspaceLoadingFallback";

const LazyCodeBranchesPage = lazy(async () => {
  const module = await import("../version-control/branches/CodeBranchesPage");
  return { default: module.CodeBranchesPage };
});
const LazyCodeChecksPage = lazy(async () => {
  const module = await import("../delivery/checks/CodeChecksPage");
  return { default: module.CodeChecksPage };
});
const LazyCodePullRequestsPage = lazy(async () => {
  const module = await import("../version-control/pull-requests/CodePullRequestsPage");
  return { default: module.CodePullRequestsPage };
});
const LazyCodeSettingsPage = lazy(async () => {
  const module = await import("../settings/CodeSettingsPage");
  return { default: module.CodeSettingsPage };
});
const LazyCodeLineagePage = lazy(async () => {
  const module = await import("../lineage/CodeLineagePage");
  return { default: module.CodeLineagePage };
});
const LazyCodeRepositoryActivityPage = lazy(async () => {
  const module = await import("../activity/CodeRepositoryActivityPage");
  return { default: module.CodeRepositoryActivityPage };
});

export type CodeRepositoryModeViewProps = {
  branchesPageProps: () => CodeBranchesPageProps;
  checksPageProps: () => CodeChecksPageProps;
  lineagePageProps: () => CodeLineagePageProps;
  mode: CodeMode;
  pullRequestsPageProps: () => CodePullRequestsPageProps;
  repositoryActivityPageProps: () => CodeRepositoryActivityPageProps;
  settingsPageProps: () => CodeSettingsPageProps;
};

export function CodeRepositoryModeView({
  branchesPageProps,
  checksPageProps,
  lineagePageProps,
  mode,
  pullRequestsPageProps,
  repositoryActivityPageProps,
  settingsPageProps
}: CodeRepositoryModeViewProps) {
  let page = null;
  if (mode === "branches") page = <LazyCodeBranchesPage {...branchesPageProps()} />;
  if (mode === "pullRequests") page = <LazyCodePullRequestsPage {...pullRequestsPageProps()} />;
  if (mode === "checks") page = <LazyCodeChecksPage {...checksPageProps()} />;
  if (mode === "settings") page = <LazyCodeSettingsPage {...settingsPageProps()} />;
  if (mode === "lineage") page = <LazyCodeLineagePage {...lineagePageProps()} />;
  if (mode === "repositoryActivity") page = <LazyCodeRepositoryActivityPage {...repositoryActivityPageProps()} />;
  if (page) {
    return <Suspense fallback={<CodeWorkspaceLoadingFallback />}>{page}</Suspense>;
  }
  return null;
}
