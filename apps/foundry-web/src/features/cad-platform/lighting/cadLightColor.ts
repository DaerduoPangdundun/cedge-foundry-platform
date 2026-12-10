import {Color, MathUtils, SRGBColorSpace} from 'three';
import type {CadSceneLight} from './cadSceneLighting';

export function cadLightColor(color: Color, settings: Pick<CadSceneLight, 'color' | 'temperature'>) {
  if (settings.temperature === null) return color.set(settings.color);
  // Approximate the black-body locus in sRGB for the viewport and the scene renderer.
  const kelvin = settings.temperature / 100;
  const red = kelvin <= 66 ? 255 : 329.698727446 * (kelvin - 60) ** -.1332047592;
  const green = kelvin <= 66 ? 99.4708025861 * Math.log(kelvin) - 161.1195681661 : 288.1221695283 * (kelvin - 60) ** -.0755148492;
  const blue = kelvin >= 66 ? 255 : kelvin <= 19 ? 0 : 138.5177312231 * Math.log(kelvin - 10) - 305.0447927307;
  const unit = (channel: number) => MathUtils.clamp(channel / 255, 0, 1);
  return color.setRGB(unit(red), unit(green), unit(blue), SRGBColorSpace);
}
