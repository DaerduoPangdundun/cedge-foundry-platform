import type {CadPreviewArtifact,CadPreviewScene as Scene} from './contracts';
import {parsePreparedCadScene2D} from './CadSceneArtifactContent';

interface PreparedScene {read(): Promise<Scene>}
const preparedScenes = new WeakMap<CadPreviewArtifact, PreparedScene>();

/** Private association with the exact admitted artifact. Release raw UTF-8 after the viewport parses it. */
export function bindPreparedCadScene(preview:CadPreviewArtifact,content:ArrayBuffer):void {
  let value: ArrayBuffer | Promise<Scene> = content;
  preparedScenes.set(Object.freeze(preview),{read(){
    if(value instanceof ArrayBuffer){
      const raw=value;
      value=Promise.resolve().then(()=>parsePreparedCadScene2D(preview,raw));
    }
    return value;
  }});
}

export function readPreparedCadScene(preview:CadPreviewArtifact):PreparedScene|undefined {
  return preparedScenes.get(preview);
}
