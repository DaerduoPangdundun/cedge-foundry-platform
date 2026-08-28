import { Button, Icon } from "@blueprintjs/core";
import { useState } from "react";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/context";

export function ContourWorkspaceLearnPanel({
  datasetName,
  tableSizeLabel,
  onClose,
  onOpenJoin,
  onStartNewPathFromResult,
  onOpenSuggested,
  onShowData
}: {
  datasetName: string;
  tableSizeLabel: string;
  onClose: () => void;
  onOpenJoin: () => void;
  onStartNewPathFromResult: () => void;
  onOpenSuggested: () => void;
  onShowData: () => void;
}) {
  const i18n = useI18n();
  type LearnLessonId =
    | "startingFirstProject"
    | "importingData"
    | "uploadData"
    | "yourFirstAnalysis"
    | "introductionToBoards"
    | "dataCleaning"
    | "joiningDatasets"
    | "addNewPath"
    | "transformingData"
    | "visualizingData";
  const [selectedLesson, setSelectedLesson] = useState<LearnLessonId>("introductionToBoards");
  const lessonItems: Array<{ id: LearnLessonId; labelKey: MessageKey }> = [
    { id: "startingFirstProject", labelKey: "contourLearn.startingFirstProject" },
    { id: "importingData", labelKey: "contourLearn.importingData" },
    { id: "uploadData", labelKey: "contourLearn.uploadData" },
    { id: "yourFirstAnalysis", labelKey: "contourLearn.yourFirstAnalysis" },
    { id: "introductionToBoards", labelKey: "contourLearn.introductionToBoards" },
    { id: "dataCleaning", labelKey: "contourLearn.dataCleaning" },
    { id: "joiningDatasets", labelKey: "contourLearn.joiningDatasets" },
    { id: "addNewPath", labelKey: "contourLearn.addNewPath" },
    { id: "transformingData", labelKey: "contourLearn.transformingData" },
    { id: "visualizingData", labelKey: "contourLearn.visualizingData" }
  ];
  const selectedLessonItem = lessonItems.find((item) => item.id === selectedLesson) ?? lessonItems[4];
  const lessonTitle = i18n.t(selectedLessonItem.labelKey);
  const isJoiningLesson = selectedLesson === "joiningDatasets";
  const isNewPathLesson = selectedLesson === "addNewPath";
  const isDataCleaningLesson = selectedLesson === "dataCleaning";
  const body = isNewPathLesson
    ? i18n.t("contourLearn.newPathIntro")
    : isJoiningLesson
    ? i18n.t("contourLearn.joiningIntro")
    : isDataCleaningLesson
      ? i18n.t("contourLearn.dataCleaningIntro")
      : i18n.t("contourLearn.boardsIntro");
  const actionHint = isNewPathLesson
    ? i18n.t("contourLearn.newPathActionHint")
    : isJoiningLesson
    ? i18n.t("contourLearn.joiningActionHint")
    : i18n.t("contourLearn.boardsActionHint");
  const stepsTitle = isNewPathLesson
    ? i18n.t("contourLearn.newPathStepTitle")
    : isJoiningLesson
    ? i18n.t("contourLearn.joiningStepTitle")
    : i18n.t("contourLearn.analysisColumnTitle");
  const stepKeys: MessageKey[] = isNewPathLesson
    ? ["contourLearn.newPathStepOne", "contourLearn.newPathStepTwo", "contourLearn.newPathStepThree"]
    : isJoiningLesson
    ? ["contourLearn.joiningStepOne", "contourLearn.joiningStepTwo", "contourLearn.joiningStepThree"]
    : ["contourLearn.analysisColumnStepOne", "contourLearn.analysisColumnStepTwo", "contourLearn.analysisColumnStepThree"];
  const sectionLabel = isNewPathLesson
    ? i18n.t("contourLearn.addNewPath")
    : isJoiningLesson
      ? i18n.t("contourLearn.joiningDatasets")
      : i18n.t("contourLearn.dataCleaning");

  return (
    <section className="contour-learn-panel" aria-label={lessonTitle}>
      <aside className="contour-learn-sidebar">
        <strong>{i18n.t("contourLearn.learnTitle")}</strong>
        {lessonItems.map((item, index) => (
          <button
            aria-current={selectedLesson === item.id ? "page" : undefined}
            className={selectedLesson === item.id ? "active" : undefined}
            key={item.id}
            onClick={() => setSelectedLesson(item.id)}
            type="button"
          >
            <Icon icon={index < 4 || selectedLesson === item.id ? "tick-circle" : "circle"} size={12} />
            <span>{i18n.t(item.labelKey)}</span>
          </button>
        ))}
      </aside>
      <article className="contour-learn-content">
        <header>
          <div>
            <span>{sectionLabel}</span>
            <h2>{lessonTitle}</h2>
          </div>
          <Button aria-label={i18n.t("common.close")} icon="cross" minimal onClick={onClose} small />
        </header>
        <p>{body}</p>
        <div className="contour-learn-workspace-card">
          <div>
            <strong>{datasetName}</strong>
            <small>{tableSizeLabel}</small>
          </div>
          <div className="contour-learn-board-row">
            <span><Icon icon="automatic-updates" /> {i18n.t("contourLearn.suggestedBoard")}</span>
            <span><Icon icon="filter" /> {i18n.t("contourLearn.filterBoard")}</span>
            <span className={isJoiningLesson ? "active" : undefined}><Icon icon="series-add" /> {i18n.t("contourLearn.joinBoard")}</span>
            <span className={isNewPathLesson ? "active" : undefined}><Icon icon="flows" /> {i18n.t("contourLearn.newPathBoard")}</span>
          </div>
        </div>
        <p>{actionHint}</p>
        <section className="contour-learn-steps" aria-label={stepsTitle}>
          <h3>{stepsTitle}</h3>
          <ol>
            {stepKeys.map((key) => (
              <li key={key}>{i18n.t(key)}</li>
            ))}
          </ol>
        </section>
        <footer>
          <Button icon="panel-table" onClick={onShowData} small>{i18n.t("contourLearn.showData")}</Button>
          {isNewPathLesson ? (
            <Button icon="flows" intent="primary" onClick={onStartNewPathFromResult} small>{i18n.t("contourLearn.startNewPathFromResult")}</Button>
          ) : isJoiningLesson ? (
            <Button icon="series-add" intent="primary" onClick={onOpenJoin} small>{i18n.t("contourLearn.openJoinBoard")}</Button>
          ) : (
            <Button icon="automatic-updates" intent="primary" onClick={onOpenSuggested} small>{i18n.t("contourLearn.openSuggested")}</Button>
          )}
        </footer>
      </article>
    </section>
  );
}
