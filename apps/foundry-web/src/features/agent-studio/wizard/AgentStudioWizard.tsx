import { Button, Icon, Tag } from "@blueprintjs/core";
import { useMemo } from "react";
import { useProductContextMenu } from "../../../components/layout/ProductContextActions";
import { useI18n } from "../../../i18n/context";
import { RobotAvatar } from "../components/RobotAvatar";
import { StepHeader } from "../components/StepHeader";
import { agentTypes, studioSteps } from "../model/constants";
import { studioCopy } from "../model/copy";
import type { AgentTypeId, StudioStepId } from "../model/types";

export function AgentStudioWizard({
  activeStep,
  agentDescription,
  agentName,
  projectName,
  selectedAgentType,
  onAgentDescriptionChange,
  onAgentNameChange,
  onBackHome,
  onFinishCreate,
  onSelectAgentType,
  onStepChange
}: {
  activeStep: StudioStepId;
  agentDescription: string;
  agentName: string;
  projectName: string;
  selectedAgentType: AgentTypeId;
  onAgentDescriptionChange: (description: string) => void;
  onAgentNameChange: (name: string) => void;
  onBackHome: () => void;
  onFinishCreate: () => void;
  onSelectAgentType: (agentType: AgentTypeId) => void;
  onStepChange: (step: StudioStepId) => void;
}) {
  const i18n = useI18n();
  const copy = studioCopy(i18n);
  const activeStepIndex = studioSteps.findIndex((step) => step.id === activeStep);
  const selectedAgent = useMemo(
    () => agentTypes.find((agentType) => agentType.id === selectedAgentType) ?? agentTypes[0],
    [selectedAgentType]
  );
  const selectedAgentTitle = i18n.t(selectedAgent.titleKey);
  const contextMenu = useMemo(() => (
    <div className="agent-studio-context-menu">
      <button type="button">{i18n.t("agentStudio.menuFile")} <Icon icon="caret-down" size={10} /></button>
      <button type="button">{copy.helpLabel} <Icon icon="caret-down" size={10} /></button>
      <Tag minimal>{i18n.t("agentStudio.notionalStrip")}</Tag>
    </div>
  ), [copy.helpLabel, i18n]);

  useProductContextMenu(contextMenu);

  function goNext() {
    const nextStep = studioSteps[Math.min(activeStepIndex + 1, studioSteps.length - 1)];
    onStepChange(nextStep.id);
  }

  function goBack() {
    const previousStep = studioSteps[Math.max(activeStepIndex - 1, 0)];
    onStepChange(previousStep.id);
  }

  function renderAgentTypeStep() {
    return (
      <section className="agent-studio__chooser" aria-label={copy.agentTypeTitle}>
        <StepHeader title={copy.agentTypeTitle} description={copy.agentTypeDescription} />
        <div className="agent-studio__cards">
          {agentTypes.map((agentType) => {
            const selected = agentType.id === selectedAgent.id;
            return (
              <button
                className={`agent-studio__type-card${selected ? " selected" : ""}`}
                key={agentType.id}
                onClick={() => onSelectAgentType(agentType.id)}
                type="button"
              >
                <span className={`agent-studio__radio${selected ? " selected" : ""}`} aria-hidden="true" />
                <div className="agent-studio__type-hero">
                  <span className="agent-studio__type-icon">
                    <RobotAvatar />
                  </span>
                  <h2>{i18n.t(agentType.titleKey)}</h2>
                  <p>{i18n.t(agentType.descriptionKey)}</p>
                </div>
                <div className="agent-studio__feature-list">
                  {agentType.rows.map((row) => (
                    <div className="agent-studio__feature-row" key={row.textKey}>
                      <Icon icon={row.icon as never} />
                      <span>{i18n.t(row.textKey)}</span>
                    </div>
                  ))}
                </div>
                <div className={`agent-studio__select-row${selected ? " selected" : ""}`}>
                  {selected ? <Icon icon="tick" /> : null}
                  <span>{selected ? i18n.t("agentStudio.selected") : i18n.t("agentStudio.select")}</span>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    );
  }

  function renderNameStep() {
    return (
      <section className="agent-studio__name-location">
        <StepHeader title={copy.nameTitle} description={copy.nameDescription} />

        <div className="agent-studio__name-stack">
          <section className="agent-studio__identity-card" aria-label={copy.nameLabel}>
            <span className="agent-studio__identity-avatar" aria-hidden="true">
              <Icon icon="home" />
            </span>
            <div className="agent-studio__identity-fields">
              <label className="agent-studio__identity-field">
                <span>{copy.nameLabel}</span>
                <input
                  aria-label={copy.nameLabel}
                  className="agent-studio__agent-name-input"
                  onChange={(event) => onAgentNameChange(event.currentTarget.value)}
                  value={agentName}
                />
              </label>
              <label className="agent-studio__identity-field">
                <span>{copy.descriptionLabel}</span>
                <input
                  aria-label={copy.descriptionLabel}
                  className="agent-studio__agent-description-input"
                  onChange={(event) => onAgentDescriptionChange(event.currentTarget.value)}
                  value={agentDescription}
                />
              </label>
              <Tag minimal intent="success">{selectedAgentTitle}</Tag>
            </div>
          </section>

          <section className="agent-studio__location-card" aria-label={copy.saveLocation}>
            <h2>{copy.saveLocation}</h2>
            <div className="agent-studio__location-body">
              <strong>{projectName}</strong>
              <Button disabled icon="folder-open" text={copy.selectLocation} />
            </div>
          </section>
        </div>
      </section>
    );
  }

  return (
    <section className="agent-studio" aria-label={copy.homeTitle}>
      <div className="agent-studio__shell">
        <aside className="agent-studio__sidebar">
          <button className="agent-studio__back" type="button" onClick={onBackHome}>
            <Icon icon="arrow-left" />
            <span>{copy.backHome}</span>
          </button>

          <div className="agent-studio__summary">
            <span className="agent-studio__bot-avatar">
              <RobotAvatar />
            </span>
            <div>
              <strong>{agentName}</strong>
              <small>{agentDescription || copy.noDescription}</small>
              <Tag minimal intent="success">{selectedAgentTitle}</Tag>
            </div>
          </div>

          <nav className="agent-studio__steps" aria-label={i18n.t("agentStudio.stepsAria")}>
            {studioSteps.map((step, index) => {
              const active = step.id === activeStep;
              const complete = index < activeStepIndex;
              return (
                <button
                  aria-current={active ? "step" : undefined}
                  className={`${active ? "active" : ""}${complete ? " complete" : ""}`}
                  key={step.id}
                  onClick={() => onStepChange(step.id)}
                  type="button"
                >
                  <span>{complete ? <Icon icon="tick" size={10} /> : index + 1}</span>
                  <strong>{i18n.t(step.labelKey)}</strong>
                </button>
              );
            })}
          </nav>
        </aside>

        <main className="agent-studio__main">
          <div className="agent-studio__mobile-steps" aria-label={i18n.t("agentStudio.stepsAria")}>
            {studioSteps.map((step, index) => (
              <button
                className={step.id === activeStep ? "active" : ""}
                key={step.id}
                onClick={() => onStepChange(step.id)}
                type="button"
              >
                {index + 1}
              </button>
            ))}
          </div>
          <div className="agent-studio__content">
            {activeStep === "agentType" ? renderAgentTypeStep() : renderNameStep()}
          </div>
          <footer className="agent-studio__footer">
            {activeStepIndex > 0 ? <Button onClick={goBack} text={copy.back} /> : <span aria-hidden="true" />}
            <Button
              intent="primary"
              onClick={activeStep === "agentType" ? goNext : onFinishCreate}
              text={activeStep === "agentType" ? copy.continue : copy.createAgent}
            />
          </footer>
        </main>
      </div>
    </section>
  );
}
