import * as THREE from 'three';
import type {CadMaterialPreset} from '../modeling/cadModelMaterials';

const fract = (value: number) => value - Math.floor(value);
const wrap = (index: number, count: number) => ((index % count) + count) % count;

function seed(x: number, y: number) {
  let n = Math.imul(x + 251, 374761393) + Math.imul(y + 421, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function noise(u: number, v: number, columns: number, rows = columns) {
  const x = u * columns, y = v * rows;
  const i = Math.floor(x), j = Math.floor(y);
  const fx = fract(x), fy = fract(y);
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = seed(wrap(i, columns), wrap(j, rows)), b = seed(wrap(i + 1, columns), wrap(j, rows));
  const c = seed(wrap(i, columns), wrap(j + 1, rows)), d = seed(wrap(i + 1, columns), wrap(j + 1, rows));
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(a, b, sx), THREE.MathUtils.lerp(c, d, sx), sy);
}

function tile(u: number, v: number, stagger: boolean) {
  const rows = stagger ? 8 : 4, y = v * rows, row = Math.floor(y);
  const columns = 2, x = u * columns + (stagger && row % 2 ? .5 : 0), column = Math.floor(x);
  const variation = seed(wrap(column, columns), wrap(row, rows));
  const fx = fract(x), fy = fract(y);
  const joint = Math.min(Math.min(fx, 1 - fx) * rows / columns, fy, 1 - fy);
  return {variation, joint};
}

function grain(preset: CadMaterialPreset, u: number, v: number) {
  const coarse = noise(u, v, 7) - .5;
  const fine = noise(u, v, 112) - .5;
  switch (preset) {
    case 'brick': {
      const {variation, joint} = tile(u, v, true);
      if (joint < .052) return .88 + fine * .11;
      return .46 + variation * .22 + coarse * .13 + fine * .24 + Math.min(joint * .22, .055);
    }
    case 'wood': {
      const board = u * 6, index = Math.floor(board);
      const fibres = noise(u, v, 120, 5), irregular = noise(u, v, 15, 3);
      const growth = Math.sin((u * 21 + irregular * .65) * Math.PI * 2);
      if (Math.min(fract(board), 1 - fract(board)) < .02) return .41 + fine * .1;
      return .72 + (seed(index, 3) - .5) * .23 + (fibres - .5) * .2 + growth * .065 + fine * .09;
    }
    case 'stone': {
      const {joint, variation} = tile(u, v, false);
      if (joint < .038) return .39 + fine * .15;
      const veins = Math.sin((u * 4 + v * 2 + noise(u, v, 6) * .8) * Math.PI * 2);
      return .72 + (variation - .5) * .19 + coarse * .21 + veins * .045 + fine * .21;
    }
    case 'grass': return .7 + coarse * .35 + fine * .37 + (noise(u, v, 21) - .5) * .16;
    case 'metal': return .79 + (noise(u, v, 2, 112) - .5) * .24 + coarse * .055;
    case 'concrete': return .79 + coarse * .26 + fine * .26 - (fine < -.37 ? .15 : 0);
    default: return .9 + coarse * .13 + fine * .09;
  }
}

/** Small seamless texture tiles. The shader projects them in real metres. */
export function cadArchitecturalTexturePixels(preset: CadMaterialPreset) {
  const size = 256, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const pixel = (y * size + x) * 4;
      const brightness = Math.round(255 * THREE.MathUtils.clamp(grain(preset, (x + .5) / size, (y + .5) / size), .2, 1));
      data[pixel] = brightness;
      data[pixel + 1] = brightness;
      data[pixel + 2] = brightness;
      data[pixel + 3] = 255;
    }
  }
  return {rgba: data, width: size, height: size};
}

export function cadCreateMaterialTexture(preset: CadMaterialPreset) {
  const {rgba, width, height} = cadArchitecturalTexturePixels(preset);
  const texture = new THREE.DataTexture(rgba, width, height);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
