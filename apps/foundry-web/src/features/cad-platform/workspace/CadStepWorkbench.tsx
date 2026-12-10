import {Button, Callout, Classes, Dialog, HTMLSelect, Spinner} from '@blueprintjs/core';
import {CAD_STEP_WORKBENCH_FRAME_PATH} from '#shared/cad-model-preview';
import {useEffect, useRef, useState} from 'react';
import {createPlatformMcpClient} from '../../../shared/platform-mcp';
import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
import {cadProjectDrawingIdentity} from '../modeling/cadProjectDrawingIdentity';
import {uploadCadMcpFile} from '../native/cadMcpUpload';
import {connectCadStepWorkbench, openCadStepInWorkbench} from './cadStepWorkbenchBridge';
import './CadStepWorkbench.css';

type WorkbenchProps = {
  projectId: string;
  files: readonly CadProjectDrawing[];
  selectedFile?: CadProjectDrawing;
  zh: boolean;
  onRefresh: () => void;
};

const isStep = (file: CadProjectDrawing) => /\.(?:step|stp)$/iu.test(file.name);

export function CadStepWorkbench(props: WorkbenchProps) {
  const [open, setOpen] = useState(false);
  const title = props.zh ? 'STEP 曲面编辑' : 'STEP Workbench';
  return <>
    <Button small icon="cube" text={title} onClick={() => setOpen(true)} />
    <Dialog isOpen={open} className="cad-step-workbench" title={title} icon="cube"
      canOutsideClickClose={false} onClose={() => setOpen(false)}>
      {open && <WorkbenchBody {...props} />}
    </Dialog>
  </>;
}

function WorkbenchBody({projectId, files, selectedFile, zh, onRefresh}: WorkbenchProps) {
  const [activeFile, setActiveFile] = useState(() => selectedFile && isStep(selectedFile) ? selectedFile : undefined);
  const [uploadError, setUploadError] = useState('');
  const [uploading, setUploading] = useState(false);
  const uploadRequest = useRef<AbortController>();
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => () => uploadRequest.current?.abort(), []);

  const stepFiles = files.filter(isStep);
  const fileKey = activeFile ? cadProjectDrawingIdentity(activeFile) : '';
  if (activeFile && !stepFiles.some(file => cadProjectDrawingIdentity(file) === fileKey)) stepFiles.unshift(activeFile);

  async function upload(file: File) {
    if (uploadRequest.current) return;
    setUploadError('');
    if (!/\.(?:step|stp)$/iu.test(file.name)) {
      setUploadError(zh ? '请选择 .step 或 .stp 文件。' : 'Choose a .step or .stp file.');
      return;
    }
    const request = new AbortController();
    uploadRequest.current = request;
    setUploading(true);
    try {
      const uploaded = await uploadCadMcpFile(projectId, new File([file], file.name, {type: 'model/step'}), {signal: request.signal});
      if (request.signal.aborted) return;
      setActiveFile(uploaded);
      onRefresh();
    } catch (error) {
      if (!request.signal.aborted) setUploadError(error instanceof Error ? error.message : (zh ? 'STEP 上传失败。' : 'STEP upload failed.'));
    } finally {
      if (uploadRequest.current === request) {
        uploadRequest.current = undefined;
        if (!request.signal.aborted) setUploading(false);
      }
    }
  }

  const fileLabel = zh ? '项目 STEP 文件' : 'Project STEP file';
  return <div className="cad-step-workbench-body">
    <div className="cad-step-workbench-files">
      <label>{fileLabel}<HTMLSelect aria-label={fileLabel} value={fileKey} onChange={event => {
        const key = event.currentTarget.value;
        setActiveFile(stepFiles.find(file => cadProjectDrawingIdentity(file) === key));
      }} options={[{value: '', label: zh ? '选择 STEP 文件' : 'Choose a STEP file'},
        ...stepFiles.map(file => ({value: cadProjectDrawingIdentity(file), label: file.name}))]} /></label>
      <input hidden ref={picker} type="file" accept=".step,.stp,model/step" onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void upload(file);
      }} />
      <Button small icon="upload" loading={uploading} onClick={() => picker.current?.click()}
        text={zh ? '上传到项目' : 'Upload to project'} />
    </div>
    {uploadError && <Callout intent="danger" role="alert">{uploadError}</Callout>}
    {activeFile ? <StepFrame key={`${fileKey}:${activeFile.sha256}`} projectId={projectId} file={activeFile}
      zh={zh} onSaved={onRefresh} /> : <div className="cad-step-workbench-status" role="status">
      {stepFiles.length ? (zh ? '选择一个项目文件开始编辑。' : 'Select a project file to start editing.')
        : (zh ? '项目中没有 STEP 文件。' : 'This project has no STEP files.')}
    </div>}
  </div>;
}

function StepFrame({projectId, file, zh, onSaved}: {projectId: string; file: CadProjectDrawing; zh: boolean; onSaved: () => void}) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;
  const [state, setState] = useState<{ready: boolean; error?: string}>({ready: false});
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const request = new AbortController();
    // The Apps card consumes the CAD metadata carried by the legacy Apps exchange.
    const client = createPlatformMcpClient(projectId, undefined, {protocol: 'legacy'});
    let disconnect: (() => void) | undefined;
    let startupTimer: number | undefined;
    const {signal} = request;
    void openCadStepInWorkbench(client, file, signal).then(opened => {
      signal.throwIfAborted();
      disconnect = connectCadStepWorkbench(frame, client, opened, signal, () => onSavedRef.current(), () => {
        window.clearTimeout(startupTimer);
        setState({ready: true});
      });
      startupTimer = window.setTimeout(() => {
        disconnect?.();
        setState({ready: false, error: zh ? '无法打开 STEP 编辑视口。' : 'The STEP workbench viewport did not open.'});
      }, 15000);
      frame.src = CAD_STEP_WORKBENCH_FRAME_PATH;
    }).catch(error => {
      if (!signal.aborted) setState({ready: false, error: error instanceof Error ? error.message
        : (zh ? 'STEP 预览加载失败。' : 'The STEP preview could not load.')});
    });
    return () => {
      request.abort();
      window.clearTimeout(startupTimer);
      disconnect?.();
      frame.removeAttribute('src');
      void client.dispose();
    };
  }, [attempt, file, projectId, zh]);

  return <div className="cad-step-workbench-stage" aria-busy={!state.ready && !state.error}>
    <iframe ref={frameRef} sandbox="allow-scripts" referrerPolicy="no-referrer"
      title={zh ? 'STEP 曲面视口' : 'STEP surface viewport'} hidden={!state.ready} />
    {!state.ready && <div className="cad-step-workbench-status">
      {state.error ? <Callout intent="danger" role="alert">{state.error} <Button small text={zh ? '重试' : 'Retry'} onClick={() => {
        setState({ready: false});
        setAttempt(value => value + 1);
      }} /></Callout> : <div role="status"><Spinner size={24} /><span className={Classes.TEXT_MUTED}>
        {zh ? '正在读取 STEP 实体…' : 'Reading STEP geometry…'}
      </span></div>}
    </div>}
  </div>;
}
