import * as THREE from "three";

const CHUNK_ENDPOINTS = 65_536;
type PositionAttribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
interface Source {
  id: string;
  position: PositionAttribute;
  count: number;
  color: THREE.Color;
}
interface Span { source: Source; start: number; count: number }

/** Render-only highlights: accepted source attributes, matrices and materials remain untouched. */
export function cadPopulateViewportLineHighlights(
  group: THREE.Group,
  targets: readonly THREE.LineSegments[],
  activeId: string
): {present(previewId: string, matrix: THREE.Matrix4 | null): void} {
  const sources: Source[] = [];
  const activeColor = new THREE.Color(0xe89736), selectedColor = new THREE.Color(0xd9ae62);
  for (const target of new Set(targets)) {
    const position = target.geometry.getAttribute("position");
    if (!position || !position.count) continue;
    if (position.itemSize !== 3 || position.count % 2) throw new Error("CAD line highlights require complete endpoint pairs.");
    const id = String(target.userData.componentId);
    sources.push({id, position, count: position.count, color: id === activeId ? activeColor : selectedColor});
  }
  if (!sources.length) return {present() {}};

  // One material stays reachable through the owned subtree until caller cadDisposeGroup releases it.
  const owned = new THREE.Group();
  const material = new THREE.LineBasicMaterial({
    color: 0xffffff, vertexColors: true, depthTest: true, depthWrite: false,
    transparent: true, opacity: .95, toneMapped: false
  });
  const ids = new Set(sources.map(source => source.id));
  let previewId = "";
  let preview: THREE.LineSegments | null = null;
  let disposed = false;
  const onDispose = () => {
    disposed = true;
    sources.length = 0;
    ids.clear();
    preview = null;
    previewId = "";
    // The caller collects geometry/material Sets before disposal, so detaching cannot skip a resource.
    owned.clear();
    material.removeEventListener("dispose", onDispose);
  };
  material.addEventListener("dispose", onDispose);
  group.add(owned);

  function add(spans: readonly Span[], count: number): THREE.LineSegments {
    const positions = new Float32Array(count * 3), colors = new Float32Array(count * 3);
    let cursor = 0;
    for (const {source, start, count: length} of spans) {
      for (let index = start; index < start + length; index++, cursor++) {
        const offset = cursor * 3;
        positions[offset] = source.position.getX(index);
        positions[offset + 1] = source.position.getY(index);
        positions[offset + 2] = source.position.getZ(index);
        source.color.toArray(colors, offset);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const line = new THREE.LineSegments(geometry, material);
    line.renderOrder = 12;
    owned.add(line);
    return line;
  }

  function rebuild(nextId: string) {
    // Remove before disposal so the final group traversal never releases a retired buffer twice.
    const retired = new Set<THREE.BufferGeometry>();
    for (const child of owned.children) if (child instanceof THREE.LineSegments) retired.add(child.geometry);
    owned.clear();
    for (const geometry of retired) geometry.dispose();
    preview = null;
    previewId = nextId;
    let spans: Span[] = [], count = 0;
    const flush = () => { if (count) add(spans, count); spans = []; count = 0; };
    for (const source of sources) {
      if (nextId && source.id === nextId) continue;
      for (let start = 0; start < source.count;) {
        const length = Math.min(source.count - start, CHUNK_ENDPOINTS - count);
        spans.push({source, start, count: length});
        count += length; start += length;
        if (count === CHUNK_ENDPOINTS) flush();
      }
    }
    flush();
    if (nextId) {
      const selected = sources.filter(source => source.id === nextId);
      preview = add(selected.map(source => ({source, start: 0, count: source.count})), selected.reduce((sum, source) => sum + source.count, 0));
      preview.userData.componentId = nextId;
      preview.matrixAutoUpdate = false;
    }
  }

  rebuild("");
  return {
    present(id, matrix) {
      if (disposed) return;
      const nextId = matrix && ids.has(id) ? id : "";
      if (nextId !== previewId) rebuild(nextId);
      if (preview && matrix) {
        preview.matrix.copy(matrix);
        preview.matrixWorldNeedsUpdate = true;
      }
    }
  };
}
