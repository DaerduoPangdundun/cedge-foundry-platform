import {Button, Spinner} from '@blueprintjs/core';
import {Component, Suspense, lazy, useEffect, useState, type ComponentType, type ReactNode} from 'react';
import {useI18n} from '../../../i18n/context';
import {cadWorkspaceCopy} from '../i18n/cadWorkspaceCopy';

const failures:Record<string,string>={
  'en-US':'This view could not be loaded.',
  'zh-CN':'此视图加载失败。',
  'zh-HK':'此檢視載入失敗。',
  'ja-JP':'このビューを読み込めませんでした。',
  'de-DE':'Diese Ansicht konnte nicht geladen werden.',
  'fr-FR':'Impossible de charger cette vue.',
  'es-ES':'No se pudo cargar esta vista.',
};
type BoundaryProps={children:ReactNode;visible:boolean;failure:string;retry:string;onRetry:()=>void;close?:()=>void;closeLabel:string};
class CadViewLoadBoundary extends Component<BoundaryProps,{failed:boolean}> {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  render(){
    if(!this.state.failed)return this.props.children;
    if(!this.props.visible)return null;
    return <div className="cad-native-direct-loading" role="alert">
      <span>{this.props.failure}</span><Button onClick={this.props.onRetry}>{this.props.retry}</Button>
      {this.props.close?<Button minimal onClick={this.props.close}>{this.props.closeLabel}</Button>:null}
    </div>;
  }
}

/** Split the implementation, keeping document state and owner guards in its caller.
 * Dialogs load on first open, then remain mounted so closing still cancels their
 * existing work and reopening retains the same component/state contract.
 */
export function createCadDeferredView<P extends object>(load:()=>Promise<{default:ComponentType<P>}>):ComponentType<P> {
  const InitialView=lazy(load);
  return function CadDeferredView(props:P){
    const {locale:contextLocale}=useI18n();
    const locale='locale' in props&&typeof props.locale==='string'?props.locale:contextLocale;
    const copy=cadWorkspaceCopy(locale);
    const visible=!('isOpen' in props)||props.isOpen!==false;
    const closeValue='onClose' in props?props.onClose:undefined;
    const close=typeof closeValue==='function'?()=>{closeValue();}:undefined;
    const [opened,setOpened]=useState(visible);
    const [attempt,setAttempt]=useState(()=>({View:InitialView,sequence:0}));
    useEffect(()=>{if(visible)setOpened(true);},[visible]);
    if(!visible&&!opened)return null;
    // React's lazy props use an unresolved class/function conditional for generic
    // P. The loader and every retry above retain this exact P contract.
    const View=attempt.View as unknown as ComponentType<P>;
    const loading=visible?<div className="cad-native-direct-loading" role="status" aria-live="polite">
      <Spinner size={24}/><span>{copy.loading}</span>{close?<Button minimal onClick={close}>{copy.close}</Button>:null}
    </div>:null;
    return <CadViewLoadBoundary key={attempt.sequence} visible={visible} failure={failures[locale]??failures['en-US']} retry={copy.retry} closeLabel={copy.close} close={close}
      onRetry={()=>setAttempt(old=>({View:lazy(load),sequence:old.sequence+1}))}>
      <Suspense fallback={loading}><View {...props}/></Suspense>
    </CadViewLoadBoundary>;
  };
}
