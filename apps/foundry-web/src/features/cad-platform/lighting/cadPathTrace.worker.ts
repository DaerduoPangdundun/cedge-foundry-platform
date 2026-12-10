import {cadPathTraceFilmPixels} from './cadPathTraceFilm';
import {prepareCadPathTracer} from './cadPathTraceNative';
import {CadPathTraceError, cadPathTraceCamera, cadPathTraceLimits, type CadPathTraceOptions, type CadPathTraceReply,
  type CadPathTraceRequest,type CadPathTraceScene} from './cadPathTraceTypes';

const worker = self as unknown as {
  onmessage: ((message: MessageEvent<CadPathTraceRequest>) => void) | null;
  postMessage: (message: CadPathTraceReply, transfer?: Transferable[]) => void;
};

async function dicing(scene:CadPathTraceScene,options:CadPathTraceOptions) {
  if(!scene.adaptiveDisplacement)return {scene};
  try {
    const {cadBuildDisplacement}=await import('../viewport/cadBuildDisplacement');
    const {meshes,reduced}=await cadBuildDisplacement({...scene.adaptiveDisplacement,frame:{
      camera:cadPathTraceCamera(scene,options),width:options.width,height:options.height,quality:'render',
    }});
    const displaced=new Map(meshes.map(mesh=>[mesh.id,mesh]));
    const updated=scene.meshes.map(mesh=>{
      const shaped=mesh.nativeMeshId===undefined?undefined:displaced.get(mesh.nativeMeshId);
      return shaped?{...mesh,positions:shaped.positions,normals:shaped.normals,indices:shaped.indices,
        first:0,count:shaped.indices.length,faceLayout:shaped.faceLayout}:mesh;
    });
    const faces=updated.reduce((sum,mesh)=>sum+mesh.count/3,0);
    const vertices=updated.reduce((sum,mesh)=>sum+mesh.positions.length/3,0);
    return {scene:{...scene,meshes:updated,faces,vertices},subdivision:{faces,reduced}};
  } catch(cause) {
    if(cause instanceof CadPathTraceError)throw cause;
    throw new CadPathTraceError('displacementFailed');
  }
}

worker.onmessage = async ({data: {scene, options}}) => {
  worker.onmessage = null;
  try {
    if (!Number.isInteger(options.samples) || options.samples < 1 || options.samples > cadPathTraceLimits.samples ||
      !Number.isInteger(options.bounces) || options.bounces < 0 || options.bounces > cadPathTraceLimits.bounces) throw new CadPathTraceError('limit');
    if(!Number.isInteger(options.width)||options.width<1||options.width>cadPathTraceLimits.width
      ||!Number.isInteger(options.height)||options.height<1||options.height>cadPathTraceLimits.width
      ||options.width*options.height>cadPathTraceLimits.pixels)throw new CadPathTraceError('limit');
    const prepared=await dicing(scene,options);
    const tracer = await prepareCadPathTracer(prepared.scene, options);
    const {width, height} = options;
    let lastFrame = -Infinity;
    for (let sample = 0; sample < options.samples; ++sample) {
      for (let row = 0; row < height; row += 16) tracer.render(sample, row, Math.min(16, height - row));
      const completed = sample + 1;
      const done = completed === options.samples || Boolean(options.adaptive && !tracer.activePixels());
      if (done || performance.now() - lastFrame >= 250) {
        const film = done && options.denoise ? tracer.denoise() : tracer.film;
        const scale=options.adaptive ? 1 : completed;
        const pixels = cadPathTraceFilmPixels(film,scale,scene.lighting.colorManagement);
        const lightGroups=done ? tracer.lightGroups(scale,film) : undefined;
        const transfer:Transferable[]=[pixels.buffer];
        if(lightGroups)transfer.push(lightGroups.ungrouped.buffer,...lightGroups.groups.map(group=>group.film.buffer));
        worker.postMessage({kind:'frame',width,height,samples:completed,pixels,done,subdivision:prepared.subdivision,lightGroups,
          averageSamples:options.adaptive ? tracer.averageSamples() : undefined},transfer);
        lastFrame = performance.now();
      }
      if (done) break;
    }
  } catch (cause) {
    worker.postMessage({kind: 'failed', reason: cause instanceof CadPathTraceError ? cause.reason : 'engine'});
  }
};
