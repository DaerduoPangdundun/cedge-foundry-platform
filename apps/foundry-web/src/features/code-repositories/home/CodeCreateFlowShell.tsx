import { Button } from "@blueprintjs/core";
import { useMemo, useRef, type ReactNode } from "react";
import { useProductContextActions } from "../../../components/layout/ProductContextActions";
import type { I18nApi } from "../../../i18n";

export type CodeCreateFlowStep = "building" | "language" | "example" | "details";

export function CodeCreateFlowShell({
  activeStep,
  children,
  i18n,
  onClose
}: {
  activeStep: CodeCreateFlowStep;
  children: ReactNode;
  i18n: I18nApi;
  onClose: () => void;
}) {
  const handlersRef = useRef({ onClose });
  handlersRef.current = { onClose };
  const contextActions = useMemo(() => (
    <Button minimal outlined small onClick={() => handlersRef.current.onClose()}>
      {i18n.t("common.close")}
    </Button>
  ), [i18n]);

  useProductContextActions(contextActions);

  const steps: Array<{ id: CodeCreateFlowStep; label: string }> = [
    { id: "building", label: i18n.t("code.home.whatBuilding") },
    { id: "language", label: i18n.t("code.home.chooseLanguage") },
    { id: "example", label: i18n.t("code.home.orCuratedExample") },
    { id: "details", label: i18n.t("code.home.nameAndLocation") }
  ];
  const activeStepIndex = steps.findIndex((step) => step.id === activeStep);

  return (
    <div className="code-developer-home" aria-label={i18n.t("code.home.developerTools")}>
      <h1 className="code-home-visually-hidden">{i18n.t("code.home.developerTools")}</h1>
      <main className="code-developer-create-flow">
        <header className="code-create-flow-progress">
          <div className="code-create-flow-progress__title">
            <span>{i18n.t("code.home.developerTools")}</span>
            <strong>{i18n.t("code.home.newRepository")}</strong>
          </div>
          <ol aria-label={i18n.t("code.home.newRepository")}>
            {steps.map((step, index) => (
              <li
                aria-current={step.id === activeStep ? "step" : undefined}
                className={index < activeStepIndex ? "is-complete" : step.id === activeStep ? "is-active" : ""}
                key={step.id}
              >
                <span>{index + 1}</span>
                <strong>{step.label}</strong>
              </li>
            ))}
          </ol>
        </header>
        <div className="code-create-flow-stage">{children}</div>
      </main>
    </div>
  );
}
