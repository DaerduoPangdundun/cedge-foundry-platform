import { mcpOAuthCopy, type McpOAuthCopy } from './mcp_oauth_i18n.js';

/** Self-contained OAuth presentation; no external assets or credential storage. */
export const mcpOAuthStyles = `
:root{--bp-intent-primary-rest:#0f62fe;--bp-intent-primary-hover:#0353e9;--bp-intent-primary-active:#002d9c;--bp-emphasis-focus-color:#0f62fe}
*{box-sizing:border-box}body{font:15px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;color:#202333;background:radial-gradient(ellipse at top,#edf5ff 0,transparent 65%),#f6f7fb;margin:0;padding:56px 20px;min-height:100vh}
main.bp6-card{max-width:620px;margin:auto;background:#fff;border:1px solid #e1e3ee;border-radius:12px;padding:32px;box-shadow:0 20px 70px #25204b0a}.oauth-header{display:flex;align-items:center;justify-content:space-between;gap:20px;margin-bottom:24px}.brand{flex-shrink:0;display:flex;align-items:center;gap:10px;font-weight:700;letter-spacing:.02em;color:#0043ce;margin-bottom:0}.brand-mark{display:grid;place-items:center;width:34px;height:34px;border-radius:6px;background:#0f62fe;color:white;font-size:20px}.brand small{display:inline;color:#85899a;font-size:12px;font-weight:500;margin-left:8px}
h1{font-size:26px;line-height:1.35;letter-spacing:-.035em;margin:0 0 16px;overflow-wrap:anywhere}p{color:#62697b;margin:12px 0}strong{color:#252a3a}.app-name{max-width:48%;font-size:12px;color:#5f6b7c;line-height:1.5;text-align:right;overflow-wrap:anywhere}.eyebrow{color:#777b8d;font-size:12px;margin-bottom:7px}.permissions{display:block;margin:18px 0;color:#0043ce;font-size:15px;font-weight:600;letter-spacing:.04em}.scope-note{font-size:13px;color:#738094;margin:10px 0 4px}.footer{border-top:1px solid #eeeef4;margin-top:28px;padding-top:18px;font-size:12px;color:#8a8e9c}
button{font:inherit;font-weight:600;padding:12px 20px;margin:18px 10px 0 0;border:1px solid transparent;border-radius:6px;background:#0f62fe;color:white;cursor:pointer;transition:background .15s}main.bp6-card .bp6-button{min-height:40px;padding:10px 20px;font-size:14px;border-radius:6px}main.bp6-card .bp6-button.bp6-intent-primary{background:#0f62fe;color:white}main.bp6-card .bp6-button.bp6-intent-primary:hover{background:#0353e9}main.bp6-card .bp6-button.bp6-intent-primary:active{background:#002d9c}button:hover{background:#0353e9}button.secondary{background:white;border-color:#dfe2ec;color:#62697b}button:disabled{opacity:.55;cursor:wait}button:focus-visible,input:focus-visible,select:focus-visible,a:focus-visible{outline:3px solid #a6c8ff;outline-offset:3px}label{display:block;margin:14px 0;font-weight:500}input,select{font:inherit;max-width:100%;padding:10px 12px;border:1px solid #d6dbe6;border-radius:8px;background:#fff}input:not([type=checkbox]){display:block;width:100%;margin-top:6px}fieldset{border:1px solid #e3e5ef;border-radius:12px;padding:16px}a{color:#0f62fe}small{display:block;overflow-wrap:anywhere}#error{color:#b4233b;font-size:13px}#error:empty{display:none}[hidden]{display:none!important}.success-icon{display:grid;place-items:center;margin:12px 0 24px;width:56px;height:56px;border-radius:50%;background:#eaf7f1;color:#23835f;font-size:28px}.status-note{font-size:13px;color:#85899a}@media(max-width:480px){body{padding:24px 12px}main.bp6-card{padding:24px;border-radius:10px}h1{font-size:23px}button{padding:12px 16px}.brand small{display:none}.oauth-header{gap:12px;align-items:flex-start}}
`;

export function mcpOAuthConsentScriptFor(copy: McpOAuthCopy) { return `
let consentBusy=false;
async function sendConsent(authorization,selection){
 if(consentBusy)return;consentBusy=true;
 const controls=Array.from(document.querySelectorAll('button,input,select')).map(element=>[element,element.disabled]);
 controls.forEach(([element])=>element.disabled=true);document.getElementById('error').textContent='';
 try{
  const cookie=document.cookie.split('; ').find(value=>value.startsWith('platform_csrf='));
  const response=await fetch('/api/mcp/oauth/consent',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json','x-platform-csrf-token':cookie?decodeURIComponent(cookie.slice(14)):'','x-cedge-ui-locale':typeof oauthLocale==='string'?oauthLocale:'zh-CN'},body:JSON.stringify({requestId:authorization.requestId,csrfToken:authorization.csrfToken,selection})});
  const result=await response.json();if(!response.ok)throw Error(result.error_description||${JSON.stringify(copy.consentFailure)});
  if(selection!==false){
   document.getElementById('return-to-client').href=result.redirectUri;
   document.getElementById('consent-content').hidden=true;document.getElementById('connection-status').hidden=false;
  }else location.assign(result.redirectUri);
 }catch(error){consentBusy=false;controls.forEach(([element,disabled])=>element.disabled=disabled);throw error;}
}
`; }

const escapePresentation = (value: string) => value.replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!));
export function mcpOAuthBrandFor(copy: McpOAuthCopy) {
  return `<div class="brand"><span class="brand-mark" aria-hidden="true">C</span><span>Cedge<small>${escapePresentation(copy.brandSubtitle)}</small></span></div>`;
}
export function mcpOAuthReturnStatusFor(copy: McpOAuthCopy) {
  return `<section id="connection-status" role="status" aria-live="polite" hidden><div class="success-icon" aria-hidden="true">✓</div><h1>${escapePresentation(copy.returnTitle)}</h1><p>${escapePresentation(copy.returnBody)}</p><p class="status-note">${escapePresentation(copy.returnNote)}</p><a id="return-to-client" class="bp6-button bp6-intent-primary" target="_blank" rel="noopener noreferrer">${escapePresentation(copy.returnButton)}</a></section>`;
}
export const mcpOAuthConsentScript = mcpOAuthConsentScriptFor(mcpOAuthCopy('zh-CN'));
