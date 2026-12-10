import type {ComponentProps} from 'react';
import {CadTaskDialog} from './components/CadTaskDialog';
import {DocumentPageDialog} from './components/DocumentPageDialog';
import {ResultShareDialog} from './components/ResultShareDialog';
import {ResultsDialog} from './components/ResultsDialog';
import {ToolCatalogDialog} from './components/ToolCatalogDialog';
import type {CadWorkspaceModel} from './hooks/useCadWorkspace';
import './Workflow.css';

/** Existing task, page, result, sharing and tool workflows keep their persisted identity. */
export function CadWorkflowDialogs({workspace,onCompare}:{workspace:CadWorkspaceModel;onCompare?:ComponentProps<typeof ToolCatalogDialog>['onCompare']}){
  return <div className="cad-native-workflow cad-workflow-dialogs">
    <ResultsDialog workspace={workspace}/><ToolCatalogDialog workspace={workspace} onCompare={onCompare}/>
    <ResultShareDialog workspace={workspace}/><DocumentPageDialog workspace={workspace}/><CadTaskDialog workspace={workspace}/>
  </div>;
}
