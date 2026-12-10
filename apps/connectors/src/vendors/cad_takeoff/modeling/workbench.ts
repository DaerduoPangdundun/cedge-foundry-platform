import type {IncomingMessage,ServerResponse} from "node:http";
import {readFile} from "node:fs/promises";
import {dirname,resolve} from "node:path";
import {createRequire} from "node:module";
import {createBoundedConnectorResponseReader} from "../../../bounded_http_response.js";
import {BUILDING_MODEL_OUTPUT_LIMIT,BUILDING_MODEL_PREVIEW_LIMIT,BUILDING_MODEL_PREVIEW_MEDIA_TYPE} from "./contract.js";
const require=createRequire(import.meta.url);
export const CAD_MODEL_WORKBENCH_PATHS=["/cad/modeling/workbench","/cad/modeling/assets/three.module.js","/cad/modeling/assets/three.core.js","/cad/modeling/assets/OrbitControls.js"];
/** Public static shell only. All geometry/data requests still require CAD bearer authorization. */
export function createCadModelWorkbenchHandler(){return async(request:IncomingMessage,response:ServerResponse):Promise<boolean>=>{
 const path=new URL(request.url??"/","http://cad.invalid").pathname;if(request.method!=="GET"||!CAD_MODEL_WORKBENCH_PATHS.includes(path))return false;
 response.setHeader("Cache-Control","no-store");
 if(path===CAD_MODEL_WORKBENCH_PATHS[0]){response.writeHead(200,{"content-type":"text/html; charset=utf-8"});response.end(HTML);return true;}
 try{
  const build=dirname(require.resolve("three"));
  const files:Record<string,string>={"three.module.js":resolve(build,"three.module.js"),"three.core.js":resolve(build,"three.core.js"),"OrbitControls.js":resolve(build,"../examples/jsm/controls/OrbitControls.js")};
  const bytes=await readFile(files[path.slice(path.lastIndexOf("/")+1)]!);response.writeHead(200,{"content-type":"text/javascript; charset=utf-8"});response.end(bytes);
 }catch{response.writeHead(503,{"content-type":"text/plain"});response.end("CAD viewport assets are not installed.");}
 return true;
};}
const HTML=String.raw`<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CAD 建模工作台</title>
<style>*{box-sizing:border-box}body{margin:0;font:14px system-ui,"Microsoft YaHei",sans-serif;color:#dfe8f4;background:#0c1220}header{height:64px;display:flex;align-items:center;justify-content:space-between;padding:0 26px;border-bottom:1px solid #273247}header strong{font-size:19px}header span{color:#98acc5;font-size:12px}.layout{display:grid;grid-template-columns:330px 1fr;height:calc(100vh - 64px)}aside{padding:20px;overflow:auto;background:#111b2c;border-right:1px solid #273247}h2{font-size:14px;margin:18px 0 12px}p{font-size:12px;line-height:1.7;color:#9caec4}label{display:block;color:#adbed2;font-size:12px;margin:12px 0 6px}input,select,textarea{width:100%;background:#0b1422;border:1px solid #34445c;border-radius:6px;padding:9px;color:#e4edf8;font:inherit}input[type=checkbox]{width:auto}input[type=file]{font-size:11px}button{background:#23334b;color:#edf4fe;border:1px solid #3c526e;border-radius:6px;padding:10px 12px;cursor:pointer}button:hover{background:#304765}button:disabled{opacity:.4;cursor:default}.primary{background:#167f86;border-color:#239da5;width:100%;font-weight:600;margin-top:16px}.row{display:flex;gap:10px}.row>div{flex:1;min-width:0}.row button{flex:1}main{position:relative;min-width:0;overflow:hidden}#viewport{height:100%;width:100%}.metrics{position:absolute;top:22px;left:24px;display:flex;gap:10px;pointer-events:none}.metric{background:#111b2ce8;border:1px solid #34445c;padding:12px 18px;border-radius:8px}.metric b{display:block;font-size:22px;margin-top:5px}#notice{position:absolute;bottom:20px;left:24px;right:24px;background:#111b2ce8;border:1px solid #34445c;border-radius:8px;padding:12px 16px;color:#aec1d8;font-size:12px;line-height:1.7}#status{font-size:12px;color:#b8c9dc;margin:10px 0;line-height:1.6;overflow-wrap:anywhere}.exports{display:flex;gap:6px;margin-top:12px}.exports button{flex:1;font-size:12px}textarea{height:180px;font:11px monospace;resize:vertical}.hidden{display:none}@media(max-width:750px){.layout{grid-template-columns:280px 1fr}header{padding:0 15px}aside{padding:12px}.metrics{left:12px;top:12px;gap:5px}.metric{padding:8px}.metric b{font-size:17px}}</style>
<script type="importmap">{"imports":{"three":"/cad/modeling/assets/three.module.js"}}</script></head><body>
<header><strong>CAD 建模工作台</strong><span>原图解析 · 参数建模 · 三维预览</span></header><div class="layout"><aside>
<h2>连接 CAD 服务</h2><label for="token">访问令牌</label><input id="token" type="password" autocomplete="off" placeholder="CAD 服务访问令牌"><button id="connect" style="width:100%;margin-top:8px">连接服务</button><div id="status" role="status">尚未连接</div>
<h2>建模方式</h2><select id="mode"><option value="sample">参数化房间示例</option><option value="source">从图纸选择墙轴</option><option value="json">编辑参数模型</option></select>
<div id="sample"><div class="row"><div><label for="length">房间长度（米）</label><input id="length" type="number" min="1" step="0.1" value="6"></div><div><label for="depth">房间宽度（米）</label><input id="depth" type="number" min="1" step="0.1" value="4"></div></div></div>
<div class="row"><div><label for="height">墙高（米）</label><input id="height" type="number" min="0.1" step="0.1" value="3"></div><div><label for="thickness">墙厚（米）</label><input id="thickness" type="number" min="0.01" step="0.01" value="0.2"></div></div>
<div id="source" class="hidden"><label for="file">DWG / DXF 图纸</label><input id="file" type="file" accept=".dwg,.dxf"><button id="upload" style="width:100%;margin-top:8px">读取图纸直线</button><label for="entity">选择模型空间直线作为墙轴</label><select id="entity"></select><button id="more" disabled style="width:100%;margin-top:8px">加载下一页直线</button><label for="scale">源图单位换算</label><select id="scale"><option value="0.001">1 源单位 = 1 毫米</option><option value="1">1 源单位 = 1 米</option><option value="0.01">1 源单位 = 1 厘米</option></select><label><input id="confirmed" type="checkbox"> 我已确认图纸单位</label><p id="source-info">支持原始模型空间直线；墙高和墙厚由上方明确输入。底标高保留源线高程。</p></div>
<div id="advanced" class="hidden"><label for="parameters">参数模型</label><textarea id="parameters" spellcheck="false"></textarea><p>参数单位为米。支持直墙、矩形楼板和闭合直线轮廓拉伸。</p></div>
<button id="generate" class="primary" disabled>生成三维模型</button><div class="exports"><button id="step" disabled>下载 STEP</button><button id="obj" disabled>下载 OBJ</button><button id="save" disabled>保存参数</button></div><p>预览用于设计核对。几何体积不等于经过专业确认的工程量；保存参数后可继续编辑。</p>
</aside><main><div id="viewport"></div><div class="metrics"><div class="metric">模型体积<b id="volume">—</b></div><div class="metric">实体数量<b id="solids">—</b></div></div><div id="notice">连接 CAD 服务后生成模型。拖动旋转，滚轮缩放，右键平移。</div></main></div>
<script type="module">
import * as THREE from 'three';import {OrbitControls} from '/cad/modeling/assets/OrbitControls.js';
// Match the platform modeling-preview relay's 8 MiB ceiling for meshes and export strings.
const CAD_MODEL_RESPONSE_MAX_BYTES=${BUILDING_MODEL_OUTPUT_LIMIT};
const CAD_MODEL_PREVIEW_LIMIT=${BUILDING_MODEL_PREVIEW_LIMIT};
const CAD_MODEL_PREVIEW_GZIP=${JSON.stringify(BUILDING_MODEL_PREVIEW_MEDIA_TYPE)};
const boundedResponses=(__CAD_MODEL_BOUNDED_RESPONSE_READER__)();
const $=id=>document.getElementById(id);let token='',last=null,source=null,sourceSession=null,rows=[],nextOffset=null;
const scene=new THREE.Scene();scene.background=new THREE.Color('#0c1220');const renderer=new THREE.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));$('viewport').append(renderer.domElement);
const camera=new THREE.PerspectiveCamera(42,1,.01,1e7);camera.up.set(0,0,1);camera.position.set(10,-12,10);const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;
scene.add(new THREE.HemisphereLight(0xdbeeff,0x243047,2.8));const light=new THREE.DirectionalLight(0xffffff,3);light.position.set(5,-8,12);scene.add(light);
const grid=new THREE.GridHelper(30,30,0x405776,0x20314a);grid.rotation.x=Math.PI/2;grid.position.z=-.23;scene.add(grid);const group=new THREE.Group();scene.add(group);
new ResizeObserver(()=>{const w=$('viewport').clientWidth,h=$('viewport').clientHeight;renderer.setSize(w,h);camera.aspect=w/h;camera.updateProjectionMatrix()}).observe($('viewport'));
renderer.setAnimationLoop(()=>{controls.update();renderer.render(scene,camera)});
const status=(text,error=false)=>{$('status').textContent=text;$('status').style.color=error?'#ffb2a4':'#a9d6d7'};
function dirty(){last=null;for(const id of ['step','obj','save'])$(id).disabled=true;$('notice').textContent='参数已更改，重新生成后可下载对应模型。'}
async function api(path,body,session=sourceSession){
  const packedPreview=typeof DecompressionStream==='function'&&['/cad/modeling/preview','/cad/transient-model'].includes(path);
  const r=await fetch(path,{method:body===undefined?'GET':'POST',
    headers:{authorization:'Bearer '+(session?.token??token),...(session?{'x-cad-source-session':session.id}:{}),
      ...(packedPreview?{accept:CAD_MODEL_PREVIEW_GZIP+', application/json'}:{}),
      ...(body instanceof FormData?{}:{'content-type':'application/json'})},
    ...(body===undefined?{}:{body:body instanceof FormData?body:JSON.stringify(body)})});
  if(r.ok&&packedPreview&&r.headers.get('content-type')===CAD_MODEL_PREVIEW_GZIP){
    const length=r.headers.get('x-cad-preview-bytes')||'', size=Number(length);
    if(!/^[1-9][0-9]{0,7}$/.test(length)||size>CAD_MODEL_PREVIEW_LIMIT){
      await r.body?.cancel();
      throw Error('CAD preview exceeds its byte limit.');
    }
    const packed=await boundedResponses.bytes(r,CAD_MODEL_RESPONSE_MAX_BYTES,'CAD modeling');
    const stream=new Response(packed).body.pipeThrough(new DecompressionStream('gzip'));
    const decoded=await boundedResponses.bytes(new Response(stream),size,'CAD modeling preview');
    if(decoded.length!==size)throw Error('CAD preview size mismatch.');
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(decoded));
  }
  const data=await boundedResponses.json(r,CAD_MODEL_RESPONSE_MAX_BYTES,'CAD modeling');
  if(!r.ok)throw Error(data.message||data.error||'CAD 请求失败');
  return data;
}
async function closeSourceSession(keepalive=false){
  const retired=sourceSession;
  sourceSession=null;source=null;rows=[];nextOffset=null;
  if(!retired)return;
  const response=await fetch('/cad/source-sessions',{method:'DELETE',keepalive,
    headers:{authorization:'Bearer '+retired.token,'x-cad-source-session':retired.id}});
  if(response.status!==204)throw Error('图纸暂存清理未完成');
}
window.addEventListener('pagehide',()=>{void closeSourceSession(true).catch(()=>undefined);});
$('connect').onclick=async()=>{token=$('token').value.trim();try{const c=await api('/cad/modeling');if(!c.ready)throw Error('建模服务尚未就绪');status('已连接 · OCCT '+c.backend.version);$('generate').disabled=false}catch(e){status(e.message,true);$('generate').disabled=true}};
function sample(){const l=Number($('length').value),d=Number($('depth').value),h=Number($('height').value),t=Number($('thickness').value);if(l<2||d<2||h<2.2)throw Error('示例房间长宽至少 2 米，墙高至少 2.2 米');const wall=(id,start,end)=>({id,kind:'wall',start,end,base:0,height:h,thickness:t});return {units:'m',components:[{id:'floor',kind:'slab',x:0,y:0,base:-.2,width:l,depth:d,height:.2},{...wall('front',[0,0],[l,0]),openings:[{kind:'door',offset:.5,width:.9,sill:0,height:2.1}]},wall('right',[l,0],[l,d]),{...wall('back',[l,d],[0,d]),openings:[{kind:'window',offset:.5,width:1,sill:1,height:1}]},wall('left',[0,d],[0,0])]}}
function render(model){for(const o of [...group.children]){o.geometry.dispose();o.material.dispose();group.remove(o)}for(const part of model.parts){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(part.vertices.flat(),3));g.setIndex(part.triangles.flat());g.computeVertexNormals();group.add(new THREE.Mesh(g,new THREE.MeshStandardMaterial({color:0x5ea9b8,metalness:.08,roughness:.65,side:THREE.DoubleSide})))}const box=new THREE.Box3().setFromObject(group),center=box.getCenter(new THREE.Vector3()),size=box.getSize(new THREE.Vector3()).length();controls.target.copy(center);camera.position.copy(center).add(new THREE.Vector3(size*.8,-size, size*.8));camera.near=Math.max(size/10000,.001);camera.far=Math.max(size*100,100);camera.updateProjectionMatrix();controls.update();$('volume').textContent=model.geometry.volumeM3.toFixed(3)+' m³';$('solids').textContent=model.geometry.solidCount;last=model;$('parameters').value=JSON.stringify(model.parameters,null,2);for(const id of ['step','obj','save'])$(id).disabled=false;$('notice').textContent='模型已生成。门窗洞口、重叠并集和导出由 CAD 建模服务计算；原图保持不变。'}
$('generate').onclick=async()=>{const button=$('generate');button.disabled=true;status('正在生成模型…');try{let model;if($('mode').value==='source'){if(!source||!$('entity').value)throw Error('请先读取图纸并选择直线');if(!$('confirmed').checked)throw Error('请确认源图单位');const item=rows[Number($('entity').value)];model=await api('/cad/transient-model',{sourceToken:source.sourceToken,sourceSha256:source.sourceSha256,selections:[{entityId:item.entityId,handle:item.handle,fingerprint:item.fingerprint}],confirmedScaleToMeters:Number($('scale').value),kind:'wall',base:0,height:Number($('height').value),thickness:Number($('thickness').value)})}else model=await api('/cad/modeling/preview',$('mode').value==='json'?JSON.parse($('parameters').value):sample());render(model);status('生成成功 · 可继续修改或导出')}catch(e){status(e.message,true)}finally{button.disabled=false}};
async function loadLines(offset=0){const data=await api('/cad/transient-preview',{sourceToken:source.sourceToken,query:{table:'entities',limit:100,offset,fieldNames:['entityId','handle','containerType','containerName','entityType','layer','geometryJson','fingerprint'],filters:{containerName:'Model',entityType:'LINE'}}});const list=data.rows.map(row=>Object.fromEntries(data.fields.map((f,i)=>[f.name,row[i]])));for(const item of list){const index=rows.length;rows.push(item);const o=document.createElement('option');o.value=String(index);o.textContent=item.handle+' · '+item.layer;$('entity').append(o)}nextOffset=data.page?.nextOffset??null;$('more').disabled=nextOffset===null;$('source-info').textContent='已列出 '+rows.length+' 条直线'+(nextOffset!==null?'，可继续加载下一页。':'。')+' 单位与建模尺寸需明确确认。';status('图纸读取完成，选择墙轴后生成模型')}
$('upload').onclick=async()=>{
  const button=$('upload'),file=$('file').files[0];
  if(!file){status('请选择 DWG 或 DXF',true);return;}
  button.disabled=true;
  try{
    await closeSourceSession();
    $('entity').replaceChildren();$('more').disabled=true;dirty();
    status('正在读取图纸…');
    const credential=token,created=await api('/cad/source-sessions',{},null);
    if(typeof created.sourceSessionId!=='string')throw Error('图纸暂存会话不可用');
    sourceSession={id:created.sourceSessionId,token:credential};
    const form=new FormData();form.append('file',file);
    source=await api('/cad/transient-sources',form);
    await loadLines();
  }catch(error){
    await closeSourceSession().catch(()=>undefined);
    status(error.message,true);
  }finally{button.disabled=false;}
};
$('more').onclick=async()=>{try{if(nextOffset!==null)await loadLines(nextOffset)}catch(e){status(e.message,true)}};
$('mode').onchange=()=>{for(const [id,value] of [['sample','sample'],['source','source'],['advanced','json']])$(id).classList.toggle('hidden',$('mode').value!==value);dirty()};
for(const id of ['length','depth','height','thickness','parameters','scale','entity'])$(id).addEventListener('input',dirty);
function download(name,content,type){const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
$('step').onclick=()=>last&&download('cad-model.step',last.step,'application/step');$('obj').onclick=()=>last&&download('cad-model.obj',last.obj,'text/plain');$('save').onclick=()=>last&&download('cad-model.parameters.json',JSON.stringify(last.parameters,null,2),'application/json');$('parameters').value=JSON.stringify(sample(),null,2);
</script></body></html>`.replace('__CAD_MODEL_BOUNDED_RESPONSE_READER__',()=>createBoundedConnectorResponseReader.toString());
