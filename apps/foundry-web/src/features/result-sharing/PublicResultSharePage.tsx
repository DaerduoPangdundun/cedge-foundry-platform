import {Suspense,useCallback,useEffect,useMemo,useRef,useState} from "react";
import {detectLocale} from "../../i18n/core";
import {I18nProvider,useI18n} from "../../i18n/context";
import {useLocaleI18n} from "../../i18n/useLocaleI18n";
import {openPublicResultShare,publicResultShareRoute,type PublicResultShareEnvelope} from "./publicResultShareModel";
import {publicResultShareRenderer,type PublicResultShareImageAccess} from "./publicResultShareCapabilities";
import {publicResultShareCopy} from "./publicResultShareCopy";
import {publicResultShareImagePath,readPublicResultShareImage} from "./publicResultShareImage";
import "./PublicResultSharePage.css";

function PublicResultShareContent(){
  const i18n=useI18n(),copy=publicResultShareCopy(i18n.locale),[route]=useState(()=>publicResultShareRoute(window.location.href));
  const [view,setView]=useState<PublicResultShareEnvelope|null>(null),[status,setStatus]=useState<"loading"|"password"|"unavailable"|"ready">(route?"loading":"unavailable"),[password,setPassword]=useState("");
  const passwordRef=useRef<string>(),controller=useRef<AbortController|null>(null),mounted=useRef(true);
  const invalidate=useCallback(()=>{if(mounted.current){controller.current?.abort();setView(null);passwordRef.current=undefined;setStatus("unavailable");}},[]);
  const imageAccess=useMemo<PublicResultShareImageAccess|undefined>(()=>route?{
    payloadUrl:publicResultShareImagePath(route),read:(url,signal)=>{
      if(!mounted.current||url!==publicResultShareImagePath(route))return Promise.reject(new Error("Shared page background is unavailable."));
      return readPublicResultShareImage(route,passwordRef.current,signal);
    },onError:invalidate
  }:undefined,[route,invalidate]);
  async function load(providedPassword=passwordRef.current){
    if(!route)return;controller.current?.abort();const request=new AbortController();controller.current=request;
    const timeout=window.setTimeout(()=>request.abort(),15_000);
    try{const result=await openPublicResultShare(route,providedPassword,request.signal);if(!mounted.current||controller.current!==request)return;
      if(result.kind==="password"){setView(null);passwordRef.current=undefined;setStatus("password");}
      else if(Date.parse(result.envelope.share.expiresAt)<=Date.now()){setView(null);passwordRef.current=undefined;setStatus("unavailable");}
      else{passwordRef.current=providedPassword;setView(result.envelope);setStatus("ready");}
    }catch{if(mounted.current&&controller.current===request){setView(null);passwordRef.current=undefined;setStatus("unavailable");}}
    finally{window.clearTimeout(timeout);if(mounted.current&&controller.current===request)setPassword("");}
  }
  useEffect(()=>{mounted.current=true;void load();return()=>{mounted.current=false;controller.current?.abort();passwordRef.current=undefined;};},[route]);
  useEffect(()=>{if(!view)return;const remaining=Date.parse(view.share.expiresAt)-Date.now();
    const timer=window.setTimeout(()=>{if(remaining<=30_000){setView(null);passwordRef.current=undefined;setStatus("unavailable");}else void load();},Math.max(0,Math.min(30_000,remaining)));
    return()=>window.clearTimeout(timer);
  },[view]);
  useEffect(()=>{
    const oldTitle=document.title;document.title=copy.title;
    const meta=document.createElement("meta");meta.name="referrer";meta.content="no-referrer";document.head.append(meta);
    // The public API additionally sends CSP/no-store headers; this page permits only same-origin UI assets and requests.
    const policy=document.createElement("meta");policy.httpEquiv="Content-Security-Policy";policy.content="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'";document.head.append(policy);
    return()=>{document.title=oldTitle;meta.remove();policy.remove();};
  },[copy.title]);
  const Renderer=view?publicResultShareRenderer(view.view.kind):null;
  return <main className="public-result-share">
    <header><h1>{view?.share.title??copy.title}</h1><span>{copy.readOnly}</span>{view?<p>{copy.expires} · {new Date(view.share.expiresAt).toLocaleString(i18n.locale)}</p>:null}</header>
    {status==="loading"?<p role="status">{copy.loading}</p>:status==="unavailable"?<p role="alert">{copy.unavailable}</p>:status==="password"?<form onSubmit={event=>{event.preventDefault();setStatus("loading");void load(password);}}>
      <p>{copy.passwordHint}</p><label>{copy.password}<input type="password" autoComplete="off" maxLength={256} value={password} onChange={event=>setPassword(event.target.value)} required/></label><button type="submit" disabled={!password}>{copy.open}</button>
    </form>:Renderer&&view?<Suspense fallback={<p role="status">{copy.loading}</p>}><Renderer payload={view.view.payload} imageAccess={imageAccess}/></Suspense>:<p role="alert">{copy.unsupported}</p>}
  </main>;
}
export function PublicResultSharePage(){const [locale]=useState(detectLocale),{i18n,ready}=useLocaleI18n(locale);return <I18nProvider value={i18n}>{ready?<PublicResultShareContent/>:<main className="public-result-share" aria-busy="true"/>}</I18nProvider>;}
