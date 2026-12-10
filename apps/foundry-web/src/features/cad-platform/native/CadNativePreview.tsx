import {lazy,Suspense,useState,type ReactNode} from 'react';
import {Button,Spinner} from '@blueprintjs/core';
import {useI18n} from '../../../i18n/context';
import {useCadNativeSession} from './CadNativeProvider';
const DrawingPreview=lazy(()=>import('../../agent-studio/editor/AgentRunCadPreview').then(module=>({default:module.AgentRunCadPreview})));
const MapPreview=lazy(()=>import('../../free-application/preview/FreeApplicationMapPreview').then(module=>({default:module.FreeApplicationMapPreviewView})));
const UnitsDialog=lazy(()=>import('../../free-application/drawing/FreeApplicationDrawingUnitsDialog').then(module=>({default:module.FreeApplicationDrawingUnitsDialog})));

/** Normal React children occupy the desktop drawing stage; screen rectangles never place overlays. */
export function CadNativePreview({empty,className=''}:{empty?:ReactNode;className?:string}){
  const {preview,download,drawingUnits,closeDrawingUnits,unitsChanged}=useCadNativeSession(),i18n=useI18n();
  const [sourceDetailsTarget,setSourceDetailsTarget]=useState<HTMLDivElement|null>(null);
  return <div className={`cad-native-preview ${className}`} data-native-cad-preview="true">
    {preview?.visible?<Suspense fallback={<div role="status"><Spinner size={22}/></div>}>
      {preview.kind==='map'?<MapPreview key={`map:${preview.artifact.resultId}:${preview.artifact.resultSha256}`} preview={preview.artifact}/>
        :<DrawingPreview key={preview.id} preview={preview.artifact} focusHandle={preview.focusHandle} presentation={preview.presentation} sourceDetailsTarget={sourceDetailsTarget} embedded/>}
    </Suspense>:empty??null}
    <div ref={setSourceDetailsTarget} className="cad-native-source-details" hidden={!preview?.visible||preview.kind!=='drawing'}/>
    {download?<div className="cad-native-download" role="status"><span>{download.fileName}</span><a href={download.url} download={download.fileName} rel="noopener">{i18n.t('resourceManagement.download')}</a><Button minimal icon="cross" aria-label={i18n.t('common.close')} onClick={download.dismiss}/></div>:null}
    {drawingUnits?<Suspense fallback={null}><UnitsDialog source={drawingUnits} onClose={closeDrawingUnits} onChanged={unitsChanged}/></Suspense>:null}
  </div>;
}
