import "../../../styles/vendor/blueprint-deferred-forms.scss";
import {Button,Callout,DialogBody,DialogFooter,FormGroup,HTMLSelect,InputGroup} from '@blueprintjs/core';
import {useId,useState} from 'react';
import {LocalizedDialog} from '../../../components/LocalizedDialog';
import {comparisonLauncherCopy} from './copy';
import type {PdfCompareFile} from './pdf/domain/pdfComparison';
import type {CadWorkflowActions} from './hooks/useCadWorkflowActions';
import './Workflow.css';
export {useCadWorkflowActions,type CadWorkflowActions} from './hooks/useCadWorkflowActions';

/** Optional menu item; the desktop shell can also bind actions.openCompare directly. */
export function CadWorkflowCompareAction({actions}:{actions:CadWorkflowActions}){
  return <Button icon="comparison" disabled={actions.workspace.busy||!actions.comparisonAvailable} text={comparisonLauncherCopy(actions.workspace.locale).title} onClick={actions.openCompare}/>;
}
export function CadWorkflowActionsDialogs({actions}:{actions:CadWorkflowActions}){
  return actions.compareOpen?<CadComparisonLauncher actions={actions}/>:null;
}
function CadComparisonLauncher({actions}:{actions:CadWorkflowActions}){
  const {workspace,compareError,closeCompare,launchComparison}=actions,copy=comparisonLauncherCopy(workspace.locale),id=useId();
  const pdfs=workspace.files.filter(file=>/\.pdf$/iu.test(file.name)),key=(file:PdfCompareFile)=>JSON.stringify([file.resourceId,file.fileId]);
  const [selected,setSelected]=useState(['','']),[pages,setPages]=useState(['1','1']),[invalid,setInvalid]=useState('');
  const chosen=selected.map(value=>pdfs.find(file=>key(file)===value));
  async function submit(){
    const [a,b]=chosen,[ap,bp]=pages.map(Number);
    if(!a||!b||pages.some(value=>!value.trim())||![ap,bp].every(value=>Number.isSafeInteger(value)&&value>=1&&value<=500)){setInvalid(copy.choose);return;}
    if(key(a)===key(b)&&ap===bp){setInvalid(copy.same);return;}
    setInvalid('');await launchComparison(a,ap,b,bp);
  }
  return <LocalizedDialog isOpen usePortal={false} title={copy.title} icon="comparison" className="cad-native-workflow cad-workflow-comparison-dialog"
    isCloseButtonShown={!workspace.busy} canEscapeKeyClose={!workspace.busy} canOutsideClickClose={false} onClose={closeCompare}>
    <DialogBody>
      <p className="cad-compare-description">{copy.description}</p>
      <div className="cad-compare-source-grid">{[copy.original,copy.revision].map((label,index)=><fieldset key={index} disabled={workspace.busy}>
        <legend>{label}</legend>
        <FormGroup label={label} labelFor={`${id}-file-${index}`}>
          <HTMLSelect id={`${id}-file-${index}`} fill value={selected[index]} onChange={event=>{setInvalid('');setSelected(previous=>previous.map((value,i)=>i===index?event.target.value:value));}}>
            <option value="">{copy.select}</option>{pdfs.map(file=><option key={key(file)} value={key(file)}>{file.name}</option>)}
          </HTMLSelect>
        </FormGroup>
        <FormGroup label={copy.page} labelFor={`${id}-page-${index}`}>
          <InputGroup id={`${id}-page-${index}`} type="number" min={1} max={500} step={1} value={pages[index]} onChange={event=>{setInvalid('');setPages(previous=>previous.map((value,i)=>i===index?event.target.value:value));}}/>
        </FormGroup>
      </fieldset>)}</div>
      <p className="cad-help">{copy.hint}</p>
      {invalid||compareError?<Callout intent="danger" role="alert">{invalid||compareError}</Callout>:null}
    </DialogBody>
    <DialogFooter actions={<><Button disabled={workspace.busy} text={copy.cancel} onClick={closeCompare}/><Button intent="primary" loading={workspace.busy} disabled={workspace.busy||!chosen[0]||!chosen[1]} text={copy.open} onClick={()=>void submit()}/></>}/>
  </LocalizedDialog>;
}
