import type { CadPreviewArtifact } from '../../../shared/cad-preview/contracts';
import { readPreparedCadScene } from '../../../shared/cad-preview/cadPreparedScene';

const maxSceneBytes = 8 * 1024 * 1024;
const maxBase64Characters = 4 * Math.ceil(maxSceneBytes / 3);
const probeBytes = 32;

export function cadDrawingCacheTail(data: string, bytes: Uint8Array): Uint8Array | undefined {
  return bytes.length <= maxSceneBytes && data.length <= maxBase64Characters
    ? bytes.slice(-probeBytes) : undefined;
}

/** One recent result per login scope. Prepared scenes use the worker's size and entity limits. */
export function createCadDrawingSceneCache(lifetime: AbortSignal) {
  let entry: { key: string; data: string; tail: Uint8Array; preparedPreview?: CadPreviewArtifact } | undefined;
  const clear = () => { entry = undefined; };
  lifetime.addEventListener('abort', clear, { once: true });
  return {
    clear,
    get(key: string) { return !lifetime.aborted && entry?.key === key ? entry : undefined; },
    remember(key: string, data: string, tail: Uint8Array, preview?: CadPreviewArtifact) {
      if (!lifetime.aborted && data.length <= maxBase64Characters && tail.length > 0 && tail.length <= probeBytes) {
        const preparedPreview = preview?.data === data && readPreparedCadScene(preview) ? preview : undefined;
        entry = { key, data, tail, preparedPreview };
      }
    },
  };
}

export type CadDrawingSceneCache = ReturnType<typeof createCadDrawingSceneCache>;
