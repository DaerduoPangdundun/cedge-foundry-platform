import type { ComponentProps } from "react";
import {
  LogicActionSaveConfirmDialog,
  LogicActionWizardDialog,
  LogicFileDialog,
  LogicPublishDialog
} from "./longTurnMemoryLogicDialogs";
import { LongTurnMemoryAgentPickerDialogs } from "./LongTurnMemoryAgentPickerDialogs";
import { LongTurnMemoryEnterpriseSearchDialog } from "./LongTurnMemoryEnterpriseSearchDialog";
import { LongTurnMemoryOntologyReviewDialog } from "./LongTurnMemoryOntologyReviewDialog";
import "./LongTurnMemoryOverlays.css";

type LogicPublishDialogProps = ComponentProps<typeof LogicPublishDialog>;
type LogicActionWizardDialogProps = ComponentProps<typeof LogicActionWizardDialog>;
type LogicActionSaveConfirmDialogProps = ComponentProps<typeof LogicActionSaveConfirmDialog>;
type AgentPickerDialogsProps = ComponentProps<typeof LongTurnMemoryAgentPickerDialogs>;
type LogicFileDialogProps = ComponentProps<typeof LogicFileDialog>;
type EnterpriseSearchDialogProps = ComponentProps<typeof LongTurnMemoryEnterpriseSearchDialog>;
type OntologyReviewDialogProps = ComponentProps<typeof LongTurnMemoryOntologyReviewDialog>;

export function LongTurnMemoryDialogLayer({
  agentPickerDialogsProps,
  enterpriseSearchDialogProps,
  logicActionSaveConfirmDialogProps,
  logicActionWizardDialogProps,
  logicFileDialogProps,
  logicPublishDialogProps,
  ontologyReviewDialogProps
}: {
  agentPickerDialogsProps: AgentPickerDialogsProps;
  enterpriseSearchDialogProps: EnterpriseSearchDialogProps;
  logicActionSaveConfirmDialogProps: LogicActionSaveConfirmDialogProps;
  logicActionWizardDialogProps: LogicActionWizardDialogProps;
  logicFileDialogProps: LogicFileDialogProps;
  logicPublishDialogProps: LogicPublishDialogProps;
  ontologyReviewDialogProps: OntologyReviewDialogProps;
}) {
  return (
    <>
      <LogicPublishDialog {...logicPublishDialogProps} />
      <LogicActionWizardDialog {...logicActionWizardDialogProps} />
      <LogicActionSaveConfirmDialog {...logicActionSaveConfirmDialogProps} />
      <LongTurnMemoryAgentPickerDialogs {...agentPickerDialogsProps} />
      <LogicFileDialog {...logicFileDialogProps} />
      <LongTurnMemoryEnterpriseSearchDialog {...enterpriseSearchDialogProps} />
      <LongTurnMemoryOntologyReviewDialog {...ontologyReviewDialogProps} />
    </>
  );
}
