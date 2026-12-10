import { Button } from "@blueprintjs/core";
import type { ReactNode } from "react";
import { LocalizedDialog } from "../../../components/LocalizedDialog";

export type InterfaceWizardStep = {
  label: string;
};

export function InterfaceWizardShell({
  children,
  className,
  currentStep,
  disabled = false,
  stepLabel,
  footer,
  isOpen,
  steps,
  title,
  onClose,
  onStepChange
}: {
  children: ReactNode;
  className: string;
  currentStep: number;
  disabled?: boolean;
  stepLabel: string;
  footer: ReactNode;
  isOpen: boolean;
  steps: InterfaceWizardStep[];
  title: string;
  onClose: () => void;
  onStepChange: (step: number) => void;
}) {
  return (
    <LocalizedDialog
      className={`ontology-interface-official-dialog ${className}`}
      isOpen={isOpen}
      onClose={onClose}
      title={title}
    >
      <div className="ontology-interface-official-dialog__layout">
        <aside className="ontology-interface-official-dialog__steps" aria-label={title}>
          {steps.map((item, index) => (
            <Button
              alignText="left"
              aria-current={index === currentStep ? "step" : undefined}
              className={index === currentStep ? "active" : index < currentStep ? "complete" : ""}
              disabled={disabled || index > currentStep}
              key={`${index}:${item.label}`}
              minimal
              onClick={() => onStepChange(index)}
              text={(
                <>
                  <span className="ontology-interface-official-dialog__step-number">{index + 1}</span>
                  <span>{item.label}</span>
                </>
              )}
            />
          ))}
        </aside>
        <main className="ontology-interface-official-dialog__content">
          <div className="ontology-interface-official-dialog__step-label">
            {stepLabel} {currentStep + 1}
          </div>
          <fieldset disabled={disabled} style={{ border: 0, margin: 0, minInlineSize: 0, padding: 0 }}>
            {children}
          </fieldset>
        </main>
      </div>
      <footer className="ontology-interface-official-dialog__footer">{footer}</footer>
    </LocalizedDialog>
  );
}
