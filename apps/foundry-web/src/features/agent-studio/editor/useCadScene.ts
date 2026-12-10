import { useEffect, useState } from "react";
import { apiFetch } from "../../../shared/api";
import { drawItemsFor, type Scene } from "./CadViewerScene";
import type { CadPreviewArtifact } from "../../../shared/cad-preview/contracts";
import type { CadEvidencePreview } from "./CadAnnotationGeometry";
import { decodeCadSceneArtifactContent } from "../../../shared/cad-preview/CadSceneArtifactContent";
import {readPreparedCadScene} from "../../../shared/cad-preview/cadPreparedScene";

const SCENE_CACHE_LIMIT = 4;
interface SceneCacheEntry {
  promise: Promise<Scene>;
  controller: AbortController;
  refs: number;
  settled: boolean;
}
const sceneCache = new Map<string, SceneCacheEntry>();

async function decodeScene(preview: CadPreviewArtifact, signal: AbortSignal): Promise<Scene> {
  return decodeCadSceneArtifactContent(preview, apiFetch, signal);
}
function pruneUnusedScenes() {
  const unused = [...sceneCache].filter(([, entry]) => entry.refs === 0 && entry.settled);
  for (const [key, entry] of unused.slice(0, Math.max(0, unused.length - SCENE_CACHE_LIMIT))) {
    if (sceneCache.get(key) === entry) sceneCache.delete(key);
  }
}
function acquireScene(key: string, preview: CadPreviewArtifact): {promise: Promise<Scene>; release(): void} {
  let entry = sceneCache.get(key);
  if (entry) {
    entry.refs++;
    sceneCache.delete(key);
    sceneCache.set(key, entry);
  } else {
    const controller = new AbortController();
    const created: SceneCacheEntry = {controller, refs: 1, settled: false, promise: decodeScene(preview, controller.signal)};
    created.promise = created.promise.then(value => {
      created.settled = true;
      pruneUnusedScenes();
      return value;
    }, error => {
      created.settled = true;
      if (sceneCache.get(key) === created) sceneCache.delete(key);
      throw error;
    });
    entry = created;
    sceneCache.set(key, entry);
  }
  const acquired = entry;
  let released = false;
  return {promise: acquired.promise, release() {
    if (released) return;
    released = true;
    acquired.refs--;
    if (acquired.refs === 0 && !acquired.settled) {
      // StrictMode and fit-key remounts may resubscribe within this same commit.
      queueMicrotask(() => {
        if (acquired.refs !== 0 || acquired.settled || sceneCache.get(key) !== acquired) return;
        sceneCache.delete(key);
        acquired.controller.abort();
      });
    } else pruneUnusedScenes();
  }};
}

export function useCadScene(preview: CadPreviewArtifact | CadEvidencePreview): { scene: Scene | null; error: string } {
  const [displayed, setDisplayed] = useState<{key: string; evidence: Scene | null; scene: Scene | null; error: string}>({key: "", evidence: null, scene: null, error: ""});
  const evidence = preview.kind === "cad_evidence_scene" ? preview.scene : null;
  const artifact = preview.kind === "cad_evidence_scene" ? null : preview;
  const prepared = artifact ? readPreparedCadScene(artifact) : undefined;
  // Host evidence is already synchronous. A null bridge would reset the same PDF page camera.
  if (evidence) drawItemsFor(evidence);
  const cacheKey = artifact ? JSON.stringify([artifact.drawingSourceSha256, artifact.version,
    artifact.payloadSha256 ?? artifact.data, artifact.payloadUrl, artifact.kind, artifact.completenessScope,
    artifact.modelEntityCount, artifact.reachableEntityCount, artifact.layerCount, artifact.blockCount,
    artifact.compressedBytes, artifact.uncompressedBytes,
    artifact.kind === "cad_partial_scene" ? artifact.partialReasonSha256 : undefined]) : "";
  useEffect(() => {
    let active = true;
    if (evidence) {
      return () => {active = false;};
    }
    setDisplayed({key: cacheKey, evidence: null, scene: null, error: ""});
    if (!artifact) return;
    const acquired = prepared ? {promise: prepared.read(), release: () => {}} : acquireScene(cacheKey, artifact);
    acquired.promise
      .then((value) => {
        if (!active) return;
        if (value.version !== artifact.version) throw new Error("CAD scene protocol does not match its artifact.");
        drawItemsFor(value);
        if (active) setDisplayed({key: cacheKey, evidence: null, scene: value, error: ""});
      })
      .catch((reason: unknown) => {
        if (active) setDisplayed({key: cacheKey, evidence: null, scene: null, error: reason instanceof Error ? reason.message : String(reason)});
      });
    return () => {
      active = false;
      acquired.release();
    };
  }, [evidence, cacheKey, prepared]);
  if (evidence) return {scene: evidence, error: ""};
  const matches = displayed.evidence === null && displayed.key === cacheKey;
  return {scene: matches ? displayed.scene : null, error: matches ? displayed.error : ""};
}

