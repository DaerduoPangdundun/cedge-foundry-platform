import { useState } from "react";
import type { CodeChecksRunRequest, FoundryCodeBuildRecord, FoundryCodePreview } from "../../../../shared/types";
import type { ChecksRunnerStatus, ChecksRunnerTab } from "../../domain/codeTypes";
import { runCodeChecks, runCodePreview } from "../../clients/delivery/codeBuildClient";
import type { UseCodeBuildActionsOptions } from "./codeBuildActionTypes";

export function useCodeChecksRunnerActions({
  currentBranch,
  i18n,
  projectContext,
  repo,
  repoId,
  refreshChecksAndChanges,
  setBuilds,
  setChecks,
  setLineage,
  setMode,
  setNotice,
  setPreview,
  onSelect
}: UseCodeBuildActionsOptions) {
  const [checking, setChecking] = useState(false);
  const [checksRunnerStatus, setChecksRunnerStatus] = useState<ChecksRunnerStatus | null>(null);
  const [checksRunnerSummary, setChecksRunnerSummary] = useState("");
  const [checksRunnerBuild, setChecksRunnerBuild] = useState<FoundryCodeBuildRecord | null>(null);
  const [checksRunnerPreview, setChecksRunnerPreview] = useState<FoundryCodePreview | null>(null);
  const [checksRunnerTab, setChecksRunnerTab] = useState<ChecksRunnerTab>("details");

  async function handleRunChecks(
    selection: Partial<Pick<CodeChecksRunRequest, "testPath" | "testName">> = {}
  ) {
    if (!repoId) return;
    if (!projectContext) {
      setNotice(i18n.t("code.checksRunner.projectRequired"));
      return;
    }
    const checksStartedAt = Date.now();
    setChecking(true);
    setNotice(null);
    setMode("code");
    setChecksRunnerStatus("starting");
    setChecksRunnerSummary(i18n.t("code.checksRunner.startingDetail"));
    setChecksRunnerBuild(null);
    setChecksRunnerPreview(null);
    setChecksRunnerTab("output");
    try {
      const result = await runCodeChecks(repoId, { projectContext }, selection);
      const passingChecks = result.checks.filter((check) => check.status === "passing").length;
      const runnerPreview = repo?.kind === "function"
        ? await runCodePreview(repoId, { projectContext }, { buildId: result.build.buildId }).catch(() => null)
        : null;
      setBuilds((current) => [result.build, ...current.filter((build) => build.buildId !== result.build.buildId)]);
      setChecks(result.checks);
      setLineage(result.build.lineage);
      if (runnerPreview) {
        setPreview(runnerPreview);
        setChecksRunnerPreview(runnerPreview);
      }
      await refreshChecksAndChanges(repoId);
      const remainingStartTime = 900 - (Date.now() - checksStartedAt);
      if (remainingStartTime > 0) {
        await new Promise((resolve) => window.setTimeout(resolve, remainingStartTime));
      }
      setChecksRunnerStatus("complete");
      setChecksRunnerBuild(result.build);
      setChecksRunnerTab("preview");
      setChecksRunnerSummary(i18n.t("code.checksRunner.completedDetail", { passing: passingChecks, total: result.checks.length }));
      setNotice(i18n.t("code.checksRunner.completedNotice", { passing: passingChecks, total: result.checks.length }));
      onSelect({ type: "foundryCodeChecks", id: repoId, payload: result.checks });
    } catch (err) {
      const message = err instanceof Error ? err.message : i18n.t("code.buildFailed");
      const remainingStartTime = 900 - (Date.now() - checksStartedAt);
      if (remainingStartTime > 0) {
        await new Promise((resolve) => window.setTimeout(resolve, remainingStartTime));
      }
      setChecksRunnerStatus("failed");
      setChecksRunnerSummary(message);
      setNotice(message);
    } finally {
      setChecking(false);
    }
  }

  return {
    checking,
    checksRunnerBuild,
    checksRunnerPreview,
    checksRunnerStatus,
    checksRunnerSummary,
    checksRunnerTab,
    handleRunChecks,
    setChecksRunnerTab
  };
}
