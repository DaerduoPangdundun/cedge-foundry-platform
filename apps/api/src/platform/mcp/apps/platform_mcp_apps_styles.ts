export const platformMcpAppsStyles = String.raw`
:root{color-scheme:light dark;--bg:var(--color-background-primary,light-dark(#fff,#17191e));--surface:var(--color-background-secondary,light-dark(#f6f7fa,#22252d));--text:var(--color-text-primary,light-dark(#1c2434,#eef1f7));--muted:var(--color-text-secondary,light-dark(#647087,#a2aec2));--line:var(--color-border-primary,light-dark(#e4e8ef,#363c48));--accent:light-dark(#4b39b5,#b8aaff);--accent-soft:light-dark(#f0edff,#352d53);--green:light-dark(#20835e,#72d6ae);font-family:var(--font-sans,Inter,"Segoe UI","Microsoft YaHei",sans-serif);font-size:13px;color:var(--text);background:var(--bg)}
*{box-sizing:border-box}body{margin:0;padding:0}button,input,select{font:inherit}button{cursor:pointer}button:disabled,select:disabled{cursor:default;opacity:.5}button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid var(--accent);outline-offset:2px}button{color:inherit}button svg{pointer-events:none}svg{width:18px;height:18px;stroke:currentColor;stroke-width:1.6;fill:none;flex:none}button:active{transform:translateY(1px)}[hidden]{display:none!important}.app{min-width:280px;max-width:1180px;margin:0 auto;background:var(--bg);overflow:hidden;border:1px solid var(--line);border-radius:14px}.topbar{display:flex;align-items:center;gap:9px;padding:14px 18px;flex-wrap:nowrap;border-bottom:1px solid var(--line)}.brand{display:flex;align-items:center;gap:9px;font-size:15px;font-weight:750;letter-spacing:.045em}.brand-mark{width:27px;height:27px;display:grid;place-items:center;background:var(--accent);color:white;border-radius:7px;font-weight:800;letter-spacing:0}.title-small{font-size:11px;font-weight:500;letter-spacing:0;color:var(--muted);margin-left:4px}.connected{margin-left:auto;white-space:nowrap;font-size:11px;color:var(--green);display:flex;align-items:center;gap:5px}.connected:before{content:"";width:5px;height:5px;border-radius:50%;background:currentColor}.icon-button{border:1px solid var(--line);background:var(--bg);padding:6px;border-radius:7px;display:inline-flex;align-items:center;justify-content:center;min-height:31px}.icon-button:hover{background:var(--surface)}.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}.project-inline{display:flex;align-items:center;gap:9px;flex:0 1 auto;max-width:480px;min-width:0;border-left:1px solid var(--line);padding-left:13px;margin-left:3px}.project-icon{display:grid;place-items:center;flex:none;width:30px;height:30px;color:var(--accent);background:var(--accent-soft);border-radius:8px}.project-icon svg{width:17px;height:17px}.project-picker{display:block;flex:0 1 auto;min-width:0;max-width:100%}.project-label-row{display:flex;align-items:center;gap:8px;min-width:0;line-height:1.3}.eyebrow{display:block;color:var(--muted);font-size:9px;white-space:nowrap}.project-scope{font-size:9px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.project-scope[data-locked=true]{color:var(--accent)}.project-select-wrap{display:inline-flex;align-items:center;gap:6px;position:relative;max-width:100%;min-width:0;padding-top:2px;border-radius:3px}.project-select-wrap:focus-within{outline:2px solid var(--accent);outline-offset:3px}.project-name{display:block;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;line-height:1.5;font-weight:600}.project-inline select{appearance:none;position:absolute;inset:0;display:block;width:100%;height:100%;min-width:0;max-width:100%;opacity:0;color:var(--text);border:0;background:var(--bg);cursor:pointer}.project-inline select:disabled{cursor:default}.project-chevron{position:static;flex:none;width:14px;height:14px;color:var(--muted);pointer-events:none}.lock{font-size:10px;color:var(--muted);white-space:nowrap}.quiet-button{border:0;padding:5px 0;background:none;color:var(--accent);font-size:11px}.navigation{display:flex;padding:0 20px;gap:25px;border-bottom:1px solid var(--line)}.tab{position:relative;border:0;background:none;color:var(--muted);padding:13px 1px;font-weight:550;white-space:nowrap}.tab[aria-selected=true]{color:var(--accent)}.tab[aria-selected=true]:after{position:absolute;content:"";left:0;right:0;bottom:-1px;height:2px;background:var(--accent)}.notice{margin:12px 20px 0;border:1px solid light-dark(#f1d39d,#725b39);background:light-dark(#fff9ed,#302a20);border-radius:8px;padding:10px 12px;font-size:12px;color:light-dark(#86600e,#e2c47f)}.error{color:light-dark(#a7283d,#ffa1ad);border-color:light-dark(#f3c9d1,#6e3640);background:light-dark(#fff4f5,#33252a)}.body{padding:18px 20px}.section-head{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:13px}.section-title{margin:0;font-size:13px;font-weight:650}.subtle{color:var(--muted);font-size:11px;line-height:1.5}.search{display:flex;align-items:center;gap:7px;border:1px solid var(--line);border-radius:7px;padding:6px 9px;max-width:215px;min-width:115px;background:var(--bg)}.search svg{width:14px;height:14px;color:var(--muted)}.search input{min-width:0;width:100%;color:var(--text);background:transparent;border:0;outline:0;font-size:11px}.filterbar{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}.chip{background:transparent;border:1px solid var(--line);border-radius:6px;padding:5px 9px;color:var(--muted);font-size:11px}.chip[aria-pressed=true]{background:var(--accent-soft);border-color:var(--accent-soft);color:var(--accent)}.resource-list{border:1px solid var(--line);border-radius:9px;overflow:hidden}.resource-row{width:100%;border:0;border-bottom:1px solid var(--line);background:var(--bg);display:flex;gap:11px;padding:13px 12px;align-items:center;text-align:left;min-height:67px}.resource-row:last-child{border-bottom:0}.resource-row:hover{background:var(--surface)}.resource-row[aria-pressed=true]{background:var(--accent-soft)}.resource-icon{width:33px;height:33px;border:1px solid var(--line);border-radius:7px;display:grid;place-items:center;color:var(--muted);background:var(--surface);flex:none}.resource-row[aria-pressed=true] .resource-icon{color:var(--accent);background:var(--bg)}.resource-label{min-width:0;flex:1}.resource-name{font-size:12px;font-weight:600;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.resource-meta{font-size:10px;color:var(--muted);margin-top:5px;display:block}.status{display:flex;align-items:center;gap:4px;font-size:10px;color:var(--muted);white-space:nowrap}.status-dot{width:5px;height:5px;border-radius:50%;background:var(--green)}.chevron{width:13px;height:13px;color:var(--muted);margin-left:3px}.empty{border:1px dashed var(--line);border-radius:9px;padding:35px 20px;text-align:center;color:var(--muted);line-height:1.8;font-size:12px}.empty svg{width:27px;height:27px;display:block;margin:0 auto 10px;color:var(--muted)}.file{padding:9px 0;border-bottom:1px solid var(--line);font-size:11px;line-height:1.5}.file:last-child{border:0}.file-name{display:flex;gap:6px;align-items:start;overflow-wrap:anywhere}.file-name svg{width:13px;height:13px;margin-top:2px}.file .subtle{font-size:10px;margin:4px 0 0 19px}.load-more{width:100%;padding:10px;margin-top:10px;border:1px solid var(--line);border-radius:7px;color:var(--accent);background:var(--bg);font-size:11px}.footer{padding:12px 20px;border-top:1px solid var(--line);display:flex;gap:10px;align-items:center;justify-content:space-between;font-size:10px;color:var(--muted);line-height:1.5}.footer-left{display:flex;align-items:center;gap:5px}.footer svg{width:12px;height:12px}.skeleton{background:var(--surface);border-radius:6px;height:64px;margin:10px 0;animation:pulse 1.4s ease-in-out infinite}@keyframes pulse{50%{opacity:.45}}.loading .content{opacity:.55;pointer-events:none}html[data-display=fullscreen] .app{max-width:none;border:0;border-radius:0;min-height:100vh}html[data-display=fullscreen] .body{padding:24px 28px}@media(max-width:540px){.topbar{padding:14px}.title-small{display:none}.connected{font-size:0;gap:0}.connected:before{width:5px;height:5px}.body{padding:14px}.topbar{padding:12px;gap:7px}.project-inline{gap:6px;padding-left:8px;margin-left:0}.project-icon{display:grid;width:24px;height:26px;border-radius:6px}.project-icon svg{width:15px;height:15px}.project-label-row{gap:4px}.eyebrow,.project-scope{font-size:8px}.project-scope{max-width:42px}.project-scope:after{content:""}.project-name{font-size:11px}.project-chevron{width:12px;height:12px}.brand-mark{width:24px;height:24px}.brand{gap:6px}.icon-button{min-height:28px;padding:5px}.icon-button svg{width:16px;height:16px}.navigation{padding:0 14px;gap:20px}.footer{padding:11px 14px;align-items:start}.status{display:none}.notice{margin-left:14px;margin-right:14px}.section-head{align-items:start}.search{max-width:165px}.brand{font-size:13px}}@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
:root{color-scheme:light;--accent:light-dark(#0f62fe,#78a9ff);--accent-soft:light-dark(#edf5ff,#203659)}
.file-list{border:1px solid var(--line);border-radius:9px;overflow:hidden}.file-row{display:flex;align-items:center;gap:12px;padding:13px 14px;min-width:0}.file-row+.file-row{border-top:1px solid var(--line)}.file-kind{flex:none;min-width:40px;height:38px;display:grid;place-items:center;background:var(--accent-soft);color:var(--accent);border-radius:6px;font-size:9px;font-weight:700;letter-spacing:.035em}.file-info{display:flex;flex-direction:column;gap:5px;min-width:0;flex:1}.file-info .file-name{display:block;font-size:12px;overflow-wrap:anywhere;line-height:1.5}.file-date{color:var(--muted);font-size:10px;white-space:nowrap}.compact-empty{padding:24px 12px;min-height:120px}.navigation{gap:24px}.tab{white-space:nowrap}.file-info .subtle{overflow-wrap:anywhere}
.file-list{max-height:420px;overflow:auto}.resource-list{max-height:440px;overflow:auto}
@media(max-width:680px){.file-date{display:none}}@media(max-width:360px){.brand>span:last-child{display:none}.navigation{gap:16px}}
.file-preview-button{flex:none;border:1px solid var(--line);background:var(--bg);color:var(--accent);border-radius:6px;padding:6px 8px;white-space:nowrap;font-size:11px}
.file-preview-button:hover:enabled{background:var(--accent-soft)}
.file-preview-button[aria-expanded=true],.file-preview-button[aria-pressed=true]{background:var(--accent-soft)}
.file-actions{display:flex;gap:6px;align-items:center;flex:none}
.file-list:has(.drawing-preview){max-height:none}
.drawing-preview{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 12px;background:var(--surface);border-block:1px solid var(--line)}
.drawing-preview-status{margin:0;font-size:12px;color:var(--muted)}
.drawing-image-actions{display:flex;align-items:center;gap:8px;width:100%}
.drawing-preview>.drawing-image-actions{flex-wrap:wrap}
.drawing-image-viewport{width:100%;min-width:0;max-height:520px;overflow:auto;border-radius:5px;background:#fff}
.drawing-image-layer{position:relative;width:min(100%,var(--drawing-fit-width));margin:auto}
.drawing-image-layer img{display:block;width:100%;height:auto}
.drawing-image-viewport.zoomed .drawing-image-layer{width:var(--drawing-zoom-width,max(150%,800px));margin:0}
.drawing-markup{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.drawing-markup.active{pointer-events:auto;touch-action:none;cursor:crosshair}
.drawing-selection,.drawing-move-target{position:absolute;min-width:3px;min-height:3px;border:2px solid #1764e8;pointer-events:none;box-shadow:0 0 0 1px #fff}
.drawing-move-target{border-style:dashed;background:#1764e81a}
.drawing-move-target.move-vertex{width:10px;height:10px;border-style:solid;border-radius:50%;transform:translate(-50%,-50%)}
.drawing-queued-marks,.drawing-queued-marks svg{position:absolute;inset:0;width:100%;height:100%;overflow:hidden;pointer-events:none}
.drawing-queued-marks svg{fill:none;stroke:#1764e8;stroke-width:2;stroke-dasharray:4 3;filter:drop-shadow(0 0 1px #fff)}
.drawing-queued-label{position:absolute;max-width:60%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
  border:1px dashed #1764e8;border-radius:3px;padding:1px 4px;background:#f8fafc;color:#164799;font-size:11px}
.drawing-queue-actions{flex-wrap:wrap;padding:8px 12px}
.drawing-queue-actions[hidden]{display:none}
.drawing-markup-controls{width:100%}
.file-download-status{font-size:11px;line-height:1.4;color:var(--green)}
html[data-view=cad-file] .topbar,html[data-view=cad-file] .navigation,html[data-view=cad-file] .footer{display:none}
html[data-view=cad-file] .app{max-width:560px;margin:0}
html[data-view=cad-file] .body{padding:0}
html[data-view=cad-file] .notice{margin:9px 12px 0}
.cad-file-card{padding:13px 14px}
.cad-file-back{margin:4px 13px 0;min-height:32px}
#cad-preview-image{display:block;width:100%;height:auto;border-top:1px solid var(--line)}
@media(max-width:540px){.cad-file-card{display:grid;grid-template-columns:40px minmax(0,1fr)}.cad-file-card .file-actions{grid-column:2;flex-wrap:wrap;margin:0}}
@media(max-width:360px){.file-row{gap:8px;flex-wrap:wrap}.file-actions{margin-left:auto}.file-info{min-width:100px}}
.file-preview-handoff{display:grid;gap:5px;padding:10px 12px;color:var(--muted);font-size:11px;border-top:1px solid var(--line)}
.file-preview-handoff textarea{display:block;width:100%;min-width:0;border:1px solid var(--line);border-radius:6px;background:var(--surface);color:var(--text);padding:6px;font:inherit;resize:vertical}
.drawing-editor{border-top:1px solid var(--line)}
.drawing-editor>summary{padding:10px 12px;color:var(--accent);font-size:12px;cursor:pointer}
.drawing-editor .step-fields[hidden]{display:none}
#cad-revision-form button{justify-self:end}
.cad-model-component-picker{display:flex;align-items:center;gap:8px;min-width:0;padding:7px 12px;color:var(--muted);font-size:11px;border-top:1px solid var(--line)}
.cad-model-component-picker select{flex:1;min-width:0;max-width:100%;min-height:32px;padding:4px;border:1px solid var(--line);border-radius:5px;background:var(--surface);color:var(--text);font:inherit}
.source-model-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(88px,1fr));gap:6px}
.source-model-fields label{display:grid;gap:3px;min-width:0}
.source-model-fields input,.source-model-fields select{width:100%;min-width:0;min-height:32px;padding:4px;border:1px solid var(--line);border-radius:5px;background:var(--surface);color:var(--text);font:inherit}
.cad-assembly-recipe{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;gap:8px;min-width:0}
.cad-replace-preview{display:flex;align-items:center;gap:6px;min-height:28px;cursor:pointer}
.cad-replace-preview input{margin:0}
#source-model-dimensions button{justify-self:end}
#cad-model-viewport-panel>[hidden],#cad-model-revision-target[hidden]{display:none!important}
.step-fields,.step-vector>div{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.step-vector>div{grid-template-columns:repeat(3,minmax(0,1fr))}
#step-edit-form label,#drawing-repair-form label,#drawing-draft-form .step-fields label,#drawing-draft-form fieldset label{display:grid;gap:3px;min-width:0}
#step-edit-form input,#step-edit-form select,#drawing-repair-form input,#drawing-repair-form select,#drawing-draft-form input[type=number],#drawing-draft-form select{width:100%;min-width:0;min-height:32px;padding:4px;border:1px solid var(--line);border-radius:5px;background:var(--surface);color:var(--text);font:inherit}
.step-vector{min-width:0;margin:0 0 6px;border:1px solid var(--line);border-radius:5px;padding:5px 7px 7px}
#step-precise-fields:not([hidden]){display:grid;gap:7px}
#step-face-distance:not([hidden]){display:grid;gap:7px}
#step-face-distance .subtle{margin:0}
[data-step-face-distance-result]{display:grid;gap:3px;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
#step-rotation:not([hidden]){display:grid;gap:7px}
#step-edge-editor{min-width:0;margin:0;padding:7px;border:1px solid var(--line);border-radius:5px}
#step-edge-editor .step-edge-list{display:grid;gap:3px;max-height:124px;overflow:auto}
#step-edge-editor .step-edge-checkbox{display:flex;align-items:center;gap:7px;min-height:28px}
#step-edge-editor input[type=checkbox]{width:auto;min-height:0;margin:0;flex:none;accent-color:var(--accent)}
#step-edge-editor .step-edge-actions{display:flex;flex-wrap:wrap;gap:6px;margin:5px 0 8px}
#step-edge-editor p{margin:0 0 4px}
#step-face-panel:not([hidden]),#step-shell:not([hidden]),#step-merge:not([hidden]),#step-edge-finish-panel:not([hidden]){display:grid;gap:5px}
#step-face-split:not([hidden]){display:grid;gap:5px}
#step-face-split button{justify-self:start}
.step-split-actions{display:flex;flex-wrap:wrap;gap:6px}
.step-split-actions:not(:has(button:not([hidden]))){display:none}
#step-face-split-polygon-points{list-style:none;padding:0;margin:0 0 6px;max-height:14rem;overflow:auto}
#step-face-split-polygon-points li{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:6px}
#step-cylinder-range,#step-cylinder-range-offsets:not([hidden]){display:grid;gap:5px}
#step-cylinder-split:not([hidden]){display:grid;gap:5px}
#step-cylinder-split-stations{list-style:none;margin:0;padding:0;max-height:14rem;overflow:auto}
#step-cylinder-split-stations li{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;gap:6px;margin-bottom:4px}
#step-profile-editor,#step-hole-editor,#step-draft-editor{min-width:0;margin:0;padding:7px;border:1px solid var(--line);border-radius:5px}
#step-profile-editor [hidden],#step-hole-editor [hidden],#step-draft-editor [hidden]{display:none!important}
#step-profile-editor p,#step-hole-editor p,#step-draft-editor p{margin:4px 0 0}
#step-draft-editor .step-draft-checkbox{display:flex;align-items:center;gap:7px;min-height:28px}
#step-draft-tangent{width:auto;min-height:0;margin:0;flex:none;accent-color:var(--accent)}
#step-shell-openings,#step-draft-targets,#step-merge-targets,#step-edge-finish-targets{list-style:none;padding:0;margin:0;max-height:112px;overflow:auto}
#step-shell-openings li,#step-draft-targets li,#step-merge-targets li,#step-edge-finish-targets li{display:flex;justify-content:space-between;align-items:center;gap:6px;padding:2px 0}
#step-edge-finish-panel [data-step-select-restored-edges]{justify-self:start}
#step-body-split:not([hidden]),#step-body-split-reference:not([hidden]){display:grid;gap:5px}
#step-body-split-measurements ul{display:grid;gap:4px;list-style:none;margin:0;padding:0}
#step-body-split-measurements li{display:flex;flex-wrap:wrap;align-items:center;gap:5px;padding:3px;border-radius:5px}
#step-body-split-measurements [data-step-current-piece]{background:var(--accent-soft)}
#step-directional-extrusion:not([hidden]),#step-directional-target-panel:not([hidden]),#step-face-alignment:not([hidden]){display:grid;gap:5px}
.step-point-finder summary{color:var(--accent);cursor:pointer;padding:4px 0}
.step-point-find-actions{display:flex;flex-wrap:wrap;align-items:end;gap:6px}
.step-point-find-matches{display:flex;flex-wrap:wrap;gap:4px;list-style:none;margin:0;padding:0}
.step-point-find-matches>li,.step-point-find-matches button{max-width:100%}
.step-point-find-matches button{white-space:normal;text-align:left}
.step-point-match-context{display:block;color:var(--muted);margin-top:2px}
#step-chamfer-setbacks [data-step-chamfer-active-support]{color:var(--green)}
#step-multi-face-offset-targets{list-style:none;padding:0;margin:0;max-height:190px;overflow:auto}
#step-multi-face-offset-targets li{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;gap:6px;padding:3px 0}
#step-multi-face-offset-targets li[data-step-active-face]{outline:1px solid var(--accent);outline-offset:-1px;border-radius:6px;background:var(--accent-soft)}
#step-shell p,#step-face-status,#step-hole-heal-help,#step-face-replace-help,#step-multi-face-offset p{margin:2px 0}
#step-face-replace-reference:not([hidden]){display:grid;gap:5px}
#step-face-replace-reference p{margin:2px 0}
#step-bounds,#step-selection,#drawing-repair-bounds{margin:2px 0}
#step-edit-form button,#drawing-repair-form button,#drawing-draft-form button[type=submit]{justify-self:end}
.drawing-repair-offset>div{grid-template-columns:repeat(2,minmax(0,1fr))}
#cad-preview-image.imported-step-image{max-height:360px;object-fit:contain;background:#fff}
.step-viewport{background:var(--raised,var(--surface));border-top:1px solid var(--line)}
.step-preview-notice{margin:0;padding:9px 12px}
.step-viewport>#cad-preview-image{border-top:0}
.step-viewport>[hidden],.step-model-frame>[hidden],.step-intent[hidden]{display:none!important}
.step-model-frame{position:relative}
html[data-step-workbench=true] .app{max-width:none;min-height:100vh;border:0;border-radius:0}
html[data-step-workbench=true] .footer{display:none}
html[data-step-workbench=true] .step-model-canvas{max-height:calc(100dvh - 110px);min-height:300px}
@media(min-width:860px){
  html[data-step-workbench=true] .app:has(.step-web-inspector){height:100dvh;display:flex;flex-direction:column}
  html[data-step-workbench=true] #content:has(>.step-web-inspector){flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,1fr) minmax(285px,340px);grid-template-rows:minmax(0,1fr);gap:10px}
  html[data-step-workbench=true] #content>:is(.step-viewport,.imported-step-image){min-width:0;align-self:start}
  html[data-step-workbench=true] .step-web-inspector{min-width:0;display:grid;align-content:start;gap:5px;overflow:auto;scrollbar-gutter:stable}
  html[data-step-workbench=true] #step-edit-form{border:1px solid var(--line);border-radius:6px;background:var(--surface)}
}
.step-model-canvas{display:block;width:100%;aspect-ratio:4/3;max-height:360px;background:var(--canvas,var(--surface));cursor:default;touch-action:none;outline-offset:-2px}
.step-model-canvas:is([data-step-placing],[data-step-split-picking],[data-step-cylinder-range-picking],[data-step-cylinder-split-picking],[data-step-normal-picking]){cursor:crosshair}
.step-model-canvas[data-step-navigating]{cursor:grabbing}
.step-model-canvas[data-step-control-hover]{cursor:grab}
.step-model-canvas[data-step-control-dragging]{cursor:grabbing}
.step-cut-outline{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.step-face-distance-overlay{position:absolute;inset:0;overflow:hidden;pointer-events:none}
.step-face-distance-overlay span{position:absolute;pointer-events:none}
[data-step-face-distance-line]{height:2px;margin-top:-1px;background:#8af1fb;transform-origin:0 50%;box-shadow:0 0 0 1px #18364d}
[data-step-face-distance-endpoint]{width:10px;height:10px;border:2px solid #18364d;border-radius:50%;background:#8af1fb;transform:translate(-50%,-50%)}
[data-step-face-distance-endpoint="second"]{width:8px;height:8px;background:#ffcc72}
[data-step-face-distance-label]{transform:translate(-50%,-50%);border-radius:4px;background:#18364d;color:#fff;padding:2px 6px;
  font-size:11px;line-height:1.3;font-variant-numeric:tabular-nums;white-space:nowrap}
.step-cut-controls{display:flex;flex-wrap:wrap;align-items:center;gap:5px 8px;padding:5px 8px 0;font-size:11px;color:var(--muted)}
.step-cut-controls button[aria-pressed="true"]{border-color:var(--accent);color:var(--accent)}
.step-view-tools{position:absolute;top:10px;right:10px;z-index:4;display:flex;align-items:flex-start;justify-content:flex-end;flex-wrap:wrap;max-width:calc(100% - 20px);gap:6px;pointer-events:none}
.step-view-tools>*{pointer-events:auto}
.step-view-tools .file-preview-button,.step-view-context .file-preview-button{min-height:32px;padding-inline:10px;font-size:12px;color:var(--text)}
.step-shading-controls{display:flex}
.step-shading-controls button:first-child{border-start-end-radius:0;border-end-end-radius:0}
.step-shading-controls button:last-child{border-start-start-radius:0;border-end-start-radius:0;margin-inline-start:-1px}
.step-shading-controls button[aria-pressed="true"],.step-shading-pie button[aria-pressed="true"]{position:relative;z-index:1;border-color:var(--accent);background:var(--accent-soft)}
.step-shading-pie{position:absolute;z-index:5;top:50%;left:50%;transform:translate(-50%,-50%);display:flex;gap:40px}
.step-shading-pie[hidden]{display:none}
.step-view-tools :is([data-step-start-face-push-pull],[data-step-start-multi-push-pull])[aria-pressed="true"]{border-color:var(--accent);color:var(--accent);background:var(--accent-soft)}
:is(.step-zoom-menu,.step-axis-menu){position:relative}
:is(.step-zoom-menu,.step-axis-menu) summary{box-sizing:border-box;display:flex;align-items:center;gap:6px;list-style:none;cursor:pointer}
:is(.step-zoom-menu,.step-axis-menu) summary::-webkit-details-marker{display:none}
:is(.step-zoom-menu,.step-axis-menu) summary::after{content:'▾';color:var(--muted)}
:is(.step-zoom-menu,.step-axis-menu)[open] summary{background:var(--accent-soft)}
.step-zoom-options{position:absolute;top:calc(100% + 5px);right:0;display:grid;gap:3px;padding:4px;background:var(--bg);border:1px solid var(--line);border-radius:8px;box-shadow:0 3px 12px #0002}
.step-zoom-options button{border-color:transparent;text-align:left}
.step-axis-menu .step-zoom-options{grid-template-columns:repeat(2,max-content)}
.step-axis-menu [data-step-view-face]{grid-column:1/-1}
.step-axis-menu [aria-pressed="true"]{background:var(--accent-soft)}
.step-view-context{position:absolute;left:10px;bottom:10px;display:flex;align-items:center;gap:5px;pointer-events:none}
.step-view-context button,.step-view-context select{pointer-events:auto}
.step-view-context [hidden]{display:none!important}
.step-gesture-hint{padding:3px 6px;border-radius:4px;background:var(--bg);color:var(--muted);font-size:11px}
.step-push-pull-handle{position:absolute;z-index:3;display:grid;place-items:center;width:36px;height:36px;padding:0;border:1px solid var(--accent);border-radius:50%;background:var(--bg);color:var(--accent);box-shadow:0 2px 8px #0003;transform:translate(-50%,-50%);touch-action:none;cursor:grab;user-select:none}
.step-push-pull-handle:active,.step-push-pull-handle[data-step-face-push-pull-dragging]{transform:translate(-50%,-50%);cursor:grabbing}
.step-push-pull-handle span{display:block;font-size:21px;line-height:1;pointer-events:none}
.step-push-pull-reading{position:absolute;right:10px;bottom:10px;z-index:2;padding:4px 7px;border:1px solid var(--line);border-radius:5px;background:var(--bg);color:var(--text);font-size:11px;font-variant-numeric:tabular-nums;pointer-events:none}
.step-viewport-status{padding:5px 8px;color:var(--muted);font-size:11px}
.step-actions{display:flex;flex-wrap:wrap;align-items:center;gap:7px;justify-content:flex-end}
.step-actions .file-download-status:empty{display:none}
.step-actions .step-description-action:enabled{background:var(--accent);border-color:var(--accent);color:var(--bg)}
.step-actions .step-description-action:hover:enabled{opacity:.88}
.step-intent{display:grid;gap:5px}
@media(pointer:coarse){:is(.step-zoom-menu,.step-axis-menu) summary{min-height:44px}}
@media(pointer:coarse){.step-push-pull-handle{width:44px;height:44px}.step-view-context [data-step-push-pull-group-mode]{min-height:44px;font-size:16px}}
@media(max-width:400px){.step-view-tools{gap:4px}.step-view-tools .file-preview-button{padding-inline:7px}.step-view-context:has([data-step-push-pull-group-mode]:not([hidden])){flex-direction:column;align-items:flex-start}}
@media(pointer:coarse){#step-edit-form input,#step-edit-form select,#drawing-repair-form input,#drawing-repair-form select,.source-model-fields input,.source-model-fields select{min-height:44px;font-size:16px}}
@media(pointer:coarse){.file-preview-button{min-height:44px;min-width:44px}.file-preview-handoff textarea{font-size:16px}}
`;
