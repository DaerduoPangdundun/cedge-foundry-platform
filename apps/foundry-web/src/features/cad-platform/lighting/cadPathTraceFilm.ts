import {Matrix3, Vector3} from 'three';
import {cadDefaultSceneColorManagement, type CadSceneColorManagement} from './cadSceneLighting';

// Three's AgX and Khronos Neutral view transforms also grade the linear CPU film.
const toRec2020 = new Matrix3().fromArray([.6274,.0691,.0164, .3293,.9195,.0880, .0433,.0113,.8956]);
const fromRec2020 = new Matrix3().fromArray([1.6605,-.1246,-.0182, -.5876,1.1329,-.1006, -.0728,-.0083,1.1187]);
const inset = new Matrix3().fromArray([
  .856627153315983,.137318972929847,.11189821299995,
  .0951212405381588,.761241990602591,.0767994186031903,
  .0482516061458583,.101439036467562,.811302368396859,
]).multiply(toRec2020);
const outset = new Matrix3().fromArray([
  1.1271005818144368,-.1413297634984383,-.14132976349843826,
  -.11060664309660323,1.157823702216272,-.11060664309660294,
  -.016493938717834573,-.016493938717834257,1.2519364065950405,
]);
const clamp = (value: number) => Math.max(0, Math.min(1, value));
const linearize = (value: number) => Math.max(value, 0) ** 2.2;

function agxCurve(value: number) {
  const x = clamp((Math.log2(Math.max(value, 1e-10)) + 12.47393) / 16.499999);
  const x2 = x * x, x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + .4298 * x2 + .1191 * x - .00232;
}

function neutral(color: Vector3) {
  const min = Math.min(color.x, color.y, color.z);
  color.addScalar(-(min < .08 ? min - 6.25 * min * min : .04));
  const peak = Math.max(color.x, color.y, color.z);
  if (peak < .76) return;
  const highlight = 1 - .24 ** 2 / (peak + .24 - .76);
  const desaturate = 1 - 1 / (.15 * (peak - highlight) + 1);
  color.multiplyScalar(highlight / peak * (1 - desaturate)).addScalar(highlight * desaturate);
}

function encode(value: number) {
  const linear = clamp(value);
  return 255 * (linear <= .0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - .055);
}

export function cadPathTraceFilmPixels(film: Float32Array, samples: number,
  settings: CadSceneColorManagement = cadDefaultSceneColorManagement) {
  const out = new Uint8ClampedArray(film.length / 3 * 4);
  const value = new Vector3();
  const gain = 2 ** settings.exposure / samples;
  for (let i = 0, j = 0; i < film.length; i += 3, j += 4) {
    value.set(film[i] * gain, film[i + 1] * gain, film[i + 2] * gain);
    if (settings.viewTransform === 'agx') {
      value.applyMatrix3(inset);
      value.set(agxCurve(value.x), agxCurve(value.y), agxCurve(value.z)).applyMatrix3(outset);
      value.set(linearize(value.x), linearize(value.y), linearize(value.z)).applyMatrix3(fromRec2020);
    } else if (settings.viewTransform === 'pbrNeutral') neutral(value);
    out[j] = encode(value.x); out[j + 1] = encode(value.y); out[j + 2] = encode(value.z); out[j + 3] = 255;
  }
  return out;
}
