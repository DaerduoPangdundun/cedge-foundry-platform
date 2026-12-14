import { Button } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import CodeBuildHistory from "./CodeBuildHistory";
import type { CodeChecksPageProps } from "./CodeChecksPage";

type CodeTaskRunnerProps = Pick<CodeChecksPageProps,
  "building" | "builds" | "currentBranch" | "preview" | "onBuild" | "onPreview" | "onRunChecks" | "onSelect"
>;

export default function CodeTaskRunner({
  building, builds, currentBranch, preview, onBuild, onPreview, onRunChecks, onSelect
}: CodeTaskRunnerProps) {
  const i18n = useI18n();
  return (
    <section className="code-task-runner-page" aria-label={i18n.t("code.status.taskRunner")}>
      <div className="code-task-runner-page-heading">
        <div>
          <h3>{i18n.t("code.status.taskRunner")}</h3>
          <p>{i18n.t("code.checksRunner.branchContext", { branch: currentBranch?.name ?? "-" })}</p>
        </div>
        <div className="code-task-runner-page-actions">
          <Button disabled={building} icon="build" loading={building} onClick={onBuild}>{i18n.t("code.build")}</Button>
          <Button disabled={building} icon="tick-circle" loading={building} onClick={onRunChecks}>{i18n.t("code.test")}</Button>
          <Button disabled={building} icon="play" loading={building} onClick={onPreview}>{i18n.t("code.preview")}</Button>
        </div>
      </div>
      <CodeBuildHistory builds={builds} onSelect={onSelect} />
      {preview ? (
        <small>{i18n.t("code.checksRunner.executionBuild", { build: preview.buildId.slice(0, 12) })} · {i18n.t("code.checksRunner.executionDuration", { duration: preview.durationMs })}</small>
      ) : null}
    </section>
  );
}
