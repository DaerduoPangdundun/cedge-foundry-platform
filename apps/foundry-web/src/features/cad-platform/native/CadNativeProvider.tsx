import {createContext,useContext,useEffect,useState,type ReactNode} from 'react';
import {Spinner} from '@blueprintjs/core';
import type {CadPreviewArtifact} from '../../../shared/cad-preview/contracts';
import type {CadEvidencePreview,CadPreviewPresentation} from '../../agent-studio/editor/CadAnnotationGeometry';
import type {FreeApplicationMapPreview} from '../../free-application/drawing/freeApplicationDrawingGeoreference';
import type {FreeApplicationPendingTextDownload} from '../../free-application/downloads/freeApplicationTextDownload';
import type {FreeApplicationDrawingUnitsSource} from '../../free-application/drawing/freeApplicationDrawingUnits';
import {createCadNativeSession,type CadNativeLaunch,type NativeCadSdk} from './nativeCadSdk';

export type CadNativePreviewState={kind:'drawing';artifact:CadPreviewArtifact|CadEvidencePreview;focusHandle?:string;presentation?:CadPreviewPresentation;id:string;visible:boolean}
  |{kind:'map';artifact:FreeApplicationMapPreview;id:string;visible:boolean};
type Session={sdk:NativeCadSdk;locale:string;preview:CadNativePreviewState|null;download:FreeApplicationPendingTextDownload|null;
  drawingUnits:FreeApplicationDrawingUnitsSource|null;closeDrawingUnits:()=>void;unitsChanged:(sourceSha256:string,revision:string)=>void};
const NativeCadContext=createContext<Session|null>(null);

export function NativeCadSessionProvider({launch,projectId,locale,children}:{launch:CadNativeLaunch;projectId:string;locale:string;children:ReactNode}){
  const key=JSON.stringify([projectId,launch.binding.resourceId,launch.binding.applicationVersion,launch.artifact.sha256,locale]);
  const [binding,setBinding]=useState<{key:string;session:ReturnType<typeof createCadNativeSession>}|null>(null);
  const [preview,setPreview]=useState<CadNativePreviewState|null>(null),[download,setDownload]=useState<FreeApplicationPendingTextDownload|null>(null);
  const [drawingUnits,setDrawingUnits]=useState<FreeApplicationDrawingUnitsSource|null>(null);
  useEffect(()=>{
    let mounted=true;
    setPreview(null);setDownload(null);setDrawingUnits(null);
    const session=createCadNativeSession(launch,projectId,locale,{
      onPreview:(artifact,focusHandle,viewport,presentation)=>{if(mounted)setPreview({kind:'drawing',artifact,focusHandle,presentation,id:viewport?.id??'drawing-main',visible:true});},
      onMapPreview:(artifact,viewport)=>{if(mounted)setPreview({kind:'map',artifact,id:viewport?.id??'drawing-main',visible:true});},
      onViewportUpdate:(id,rect)=>{if(mounted)setPreview(previous=>previous?.id===id?{...previous,visible:!!rect}:previous);},
      onViewportClear:id=>{if(mounted)setPreview(previous=>previous?.id===id?null:previous);},
      onTextDownloadChange:value=>{if(mounted)setDownload(value);},
      onDrawingUnits:source=>{if(mounted)setDrawingUnits(source);}
    });
    setBinding({key,session});
    return()=>{mounted=false;session.dispose();};
  },[key]);
  if(binding?.key!==key)return <div className="cad-native-loading" role="status"><Spinner size={22}/></div>;
  return <NativeCadContext.Provider value={{sdk:binding.session.sdk,locale,preview,download,drawingUnits,
    closeDrawingUnits:()=>setDrawingUnits(null),unitsChanged:(sourceSha256,revision)=>binding.session.emitUnitsChange({sourceSha256,revision})}}>{children}</NativeCadContext.Provider>;
}

export function useCadNativeSession():Session{const session=useContext(NativeCadContext);if(!session)throw new Error('CAD workflow requires its current project session.');return session;}
export function useCadNativeSdk():NativeCadSdk{return useCadNativeSession().sdk;}
export const CadNativeProvider=NativeCadSessionProvider;
