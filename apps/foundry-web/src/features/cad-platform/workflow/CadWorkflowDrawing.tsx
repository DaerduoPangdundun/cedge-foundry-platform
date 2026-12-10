import type {ComponentProps} from 'react';
import {CadDrawingWorkspace} from './pages/CadDrawingWorkspace';
import './Workflow.css';

/** The v178 inspector uses the shared native preview directly inside its measured stage. */
export function CadWorkflowDrawing(props:ComponentProps<typeof CadDrawingWorkspace>){
  return <div className={`cad-native-workflow cad-workflow-drawing is-workspace${props.workspace.previewExpanded?' preview-expanded':''}`}><CadDrawingWorkspace {...props}/></div>;
}
