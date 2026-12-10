import {useEffect,useState} from "react";
import {I18nProvider} from "../../i18n/context";
import {detectLocale} from "../../i18n/core";
import {useLocaleI18n} from "../../i18n/useLocaleI18n";
import {FreeApplicationRuntime} from "./runtime/FreeApplicationRuntime";
import {openPublicApplication} from "./sharing/freeApplicationPublicAccess";

export function PublicFreeApplicationPage(){
  const [locale]=useState(detectLocale),{i18n,ready}=useLocaleI18n(locale);
  const [app,setApp]=useState<Awaited<ReturnType<typeof openPublicApplication>>|null>(null),[failed,setFailed]=useState(false),[attempt,setAttempt]=useState(0);
  useEffect(()=>{const controller=new AbortController();let active=true;setApp(null);setFailed(false);
    const timeout=setTimeout(()=>controller.abort(),15000);
    void openPublicApplication(window.location.href,controller.signal).then(value=>{if(active){setApp(value);document.title=value.launch.application.title;}}).catch(()=>{if(active)setFailed(true);}).finally(()=>clearTimeout(timeout));
    return()=>{active=false;controller.abort();clearTimeout(timeout);};},[attempt]);
  useEffect(()=>{if(!app)return;const controller=new AbortController();let active=true;
    const timer=setInterval(()=>{void app.publicAccess.http.apiGet(`/api/free-apps/${encodeURIComponent(app.launch.binding.resourceId)}/launch?${new URLSearchParams({projectId:app.launch.binding.projectId})}`,{signal:controller.signal}).catch(()=>{if(active){setApp(null);setFailed(true);}});},30000);
    return()=>{active=false;controller.abort();clearInterval(timer);};},[app]);
  if(!ready)return <main className="free-loading" role="status"/>;
  if(failed)return <main className="free-state"><h1>{i18n.t("freeApplication.unavailable")}</h1><p>{locale.startsWith("zh")?"链接可能已过期、被撤销，或应用已经更新。请联系分享者获取新链接。":"The link may have expired, been revoked, or the application changed. Contact the publisher for a new link."}</p><button onClick={()=>setAttempt(n=>n+1)}>{i18n.t("freeApplication.retry")}</button></main>;
  if(!app)return <main className="free-loading" role="status" aria-busy="true">{i18n.t("freeApplication.loading")}</main>;
  return <I18nProvider value={i18n}><main className="free-running is-fullscreen"><FreeApplicationRuntime launch={app.launch} html={app.artifact.html} publicAccess={app.publicAccess}/></main></I18nProvider>;
}
