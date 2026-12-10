import { CAD_WORKFLOW_INPUTS, selectCadWorkflowFields } from "../state/cadWorkflowInputs";
import {useCadGeoreference} from "./useCadGeoreference";
import {useCadOcr} from "./useCadOcr";
import {useCadPdfIndex} from "../pdf/hooks/useCadPdfIndex";
import { useCadWorkspaceState } from './useCadWorkspaceState';
import { useCadSettings } from './useCadSettings';
import { useCadPricing } from './useCadPricing';
import { useCadHistory } from './useCadHistory';
import { useCadReview } from './useCadReview';
import { useCadDrawings } from './useCadDrawings';
import { useCadTasks } from './useCadTasks';
import { useCadPreview } from './useCadPreview';
import { useCadSelection } from './useCadSelection';
import { useCadPresentation } from './useCadPresentation';
import { useCadPlanning } from './useCadPlanning';
import { useCadSharing } from './useCadSharing';
import { useCadLifecycle } from './useCadLifecycle';

// Composition only: hooks receive the precise state and services they use.
export function useCadWorkspace({previewSuspended=false}:{previewSuspended?:boolean}={}) {
  const workspaceState = useCadWorkspaceState();
  const settings = useCadSettings({ ...selectCadWorkflowFields(workspaceState, CAD_WORKFLOW_INPUTS.useCadSettings.useCadWorkspaceState) });
  const georeference=useCadGeoreference({...selectCadWorkflowFields(workspaceState, CAD_WORKFLOW_INPUTS.useCadGeoreference.useCadWorkspaceState),...selectCadWorkflowFields(settings, CAD_WORKFLOW_INPUTS.useCadGeoreference.useCadSettings)});
  const pricing = useCadPricing({ ...selectCadWorkflowFields(workspaceState, CAD_WORKFLOW_INPUTS.useCadPricing.useCadWorkspaceState), ...selectCadWorkflowFields(settings, CAD_WORKFLOW_INPUTS.useCadPricing.useCadSettings) });
  const history = useCadHistory({ ...selectCadWorkflowFields(workspaceState, CAD_WORKFLOW_INPUTS.useCadHistory.useCadWorkspaceState), ...selectCadWorkflowFields(pricing, CAD_WORKFLOW_INPUTS.useCadHistory.useCadPricing) });
  const review = useCadReview({ ...selectCadWorkflowFields(workspaceState, CAD_WORKFLOW_INPUTS.useCadReview.useCadWorkspaceState), ...selectCadWorkflowFields(pricing, CAD_WORKFLOW_INPUTS.useCadReview.useCadPricing) });
  const ocr=useCadOcr({...selectCadWorkflowFields(workspaceState, CAD_WORKFLOW_INPUTS.useCadOcr.useCadWorkspaceState),...selectCadWorkflowFields(settings, CAD_WORKFLOW_INPUTS.useCadOcr.useCadSettings),...selectCadWorkflowFields(history, CAD_WORKFLOW_INPUTS.useCadOcr.useCadHistory),...selectCadWorkflowFields(review, CAD_WORKFLOW_INPUTS.useCadOcr.useCadReview)});
  const pdf=useCadPdfIndex({...selectCadWorkflowFields(workspaceState, CAD_WORKFLOW_INPUTS.useCadPdfIndex.useCadWorkspaceState),...selectCadWorkflowFields(ocr, CAD_WORKFLOW_INPUTS.useCadPdfIndex.useCadOcr)});
  const drawings = useCadDrawings({ ...selectCadWorkflowFields(workspaceState, CAD_WORKFLOW_INPUTS.useCadDrawings.useCadWorkspaceState) });
  const tasks = useCadTasks({ ...selectCadWorkflowFields(workspaceState, CAD_WORKFLOW_INPUTS.useCadTasks.useCadWorkspaceState), ...selectCadWorkflowFields(history, CAD_WORKFLOW_INPUTS.useCadTasks.useCadHistory) });
  const preview = useCadPreview({ ...selectCadWorkflowFields(workspaceState, CAD_WORKFLOW_INPUTS.useCadPreview.useCadWorkspaceState), ...selectCadWorkflowFields(ocr, CAD_WORKFLOW_INPUTS.useCadPreview.useCadOcr), ...selectCadWorkflowFields(pdf, CAD_WORKFLOW_INPUTS.useCadPreview.useCadPdfIndex), previewSuspended });
  const selection = useCadSelection({ ...selectCadWorkflowFields(workspaceState, CAD_WORKFLOW_INPUTS.useCadSelection.useCadWorkspaceState), ...selectCadWorkflowFields(preview, CAD_WORKFLOW_INPUTS.useCadSelection.useCadPreview), ...selectCadWorkflowFields(history, CAD_WORKFLOW_INPUTS.useCadSelection.useCadHistory), ...selectCadWorkflowFields(pricing, CAD_WORKFLOW_INPUTS.useCadSelection.useCadPricing) });
  const presentation = useCadPresentation({ ...selectCadWorkflowFields(workspaceState, CAD_WORKFLOW_INPUTS.useCadPresentation.useCadWorkspaceState), ...selectCadWorkflowFields(review, CAD_WORKFLOW_INPUTS.useCadPresentation.useCadReview), ...selectCadWorkflowFields(drawings, CAD_WORKFLOW_INPUTS.useCadPresentation.useCadDrawings), ...selectCadWorkflowFields(tasks, CAD_WORKFLOW_INPUTS.useCadPresentation.useCadTasks), ...selectCadWorkflowFields(history, CAD_WORKFLOW_INPUTS.useCadPresentation.useCadHistory) });
  const planning = useCadPlanning({ ...selectCadWorkflowFields(workspaceState, CAD_WORKFLOW_INPUTS.useCadPlanning.useCadWorkspaceState), ...selectCadWorkflowFields(presentation, CAD_WORKFLOW_INPUTS.useCadPlanning.useCadPresentation) });
  const sharing = useCadSharing({ ...selectCadWorkflowFields(workspaceState, CAD_WORKFLOW_INPUTS.useCadSharing.useCadWorkspaceState), ...selectCadWorkflowFields(history, CAD_WORKFLOW_INPUTS.useCadSharing.useCadHistory) });
  useCadLifecycle({ ...selectCadWorkflowFields(workspaceState, CAD_WORKFLOW_INPUTS.useCadLifecycle.useCadWorkspaceState), ...selectCadWorkflowFields(ocr, CAD_WORKFLOW_INPUTS.useCadLifecycle.useCadOcr), ...selectCadWorkflowFields(pdf, CAD_WORKFLOW_INPUTS.useCadLifecycle.useCadPdfIndex), ...selectCadWorkflowFields(history, CAD_WORKFLOW_INPUTS.useCadLifecycle.useCadHistory), ...selectCadWorkflowFields(review, CAD_WORKFLOW_INPUTS.useCadLifecycle.useCadReview), ...selectCadWorkflowFields(drawings, CAD_WORKFLOW_INPUTS.useCadLifecycle.useCadDrawings), ...selectCadWorkflowFields(settings, CAD_WORKFLOW_INPUTS.useCadLifecycle.useCadSettings), ...selectCadWorkflowFields(preview, CAD_WORKFLOW_INPUTS.useCadLifecycle.useCadPreview), ...selectCadWorkflowFields(selection, CAD_WORKFLOW_INPUTS.useCadLifecycle.useCadSelection), previewSuspended });
  return { ...georeference, ...ocr, ...pdf, ...workspaceState, ...settings, ...pricing, ...history, ...review, ...drawings, ...tasks, ...preview, ...selection, ...presentation, ...planning, ...sharing };
}

export type CadWorkspaceModel = ReturnType<typeof useCadWorkspace>;
